import { clampCropDimensions } from "@/frontend/components/crop/crop-image";
import {
  exportCanvasBlob,
  fileNameForBlobType,
  WEBP_MAX_EDGE
} from "@/frontend/lib/canvas";
import {
  HEIC_CONVERSION_FAILED_MESSAGE,
  HEIC_IMAGE_EXTENSIONS,
  HEIC_IMAGE_TYPES,
  MAX_PIXELS
} from "@/shared/media";

export interface LibheifImage {
  get_width(): number;
  get_height(): number;
  is_primary?: () => boolean;
  has_alpha_channel?: () => boolean;
  display(
    imageData: ImageData,
    callback: (displayData: ImageData | null | undefined) => void
  ): void;
  free(): void;
}

interface LibheifDecoder {
  decoder?: unknown;
  decode(data: Uint8Array): LibheifImage[];
}

export interface LibheifModule {
  HeifDecoder: new () => LibheifDecoder;
  heif_context_free?: (ctx: unknown) => void;
}

interface NativeDecodedImage {
  width: number;
  height: number;
  close?: () => void;
}

interface ConvertHeicResult {
  file: File;
  width: number;
  height: number;
}

interface ConvertHeicOptions {
  signal?: AbortSignal;
  displayTimeoutMs?: number;
  decodeNative?: (
    file: File
  ) => Promise<CanvasImageSource & NativeDecodedImage>;
  loadLibheif?: () => Promise<LibheifModule>;
  exportCanvas?: (canvas: HTMLCanvasElement) => Promise<Blob | null>;
}

const DEFAULT_DISPLAY_TIMEOUT_MS = 30_000;
const MAX_DECODE_PIXELS = 100_000_000;
const MAX_DECODE_EDGE = 16_384;

const HEIC_FTYP_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1"
]);

function createAbortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  return err instanceof Error && err.name === "AbortError";
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

export function isHeicFile(file: Pick<File, "name" | "type">): boolean {
  const mime = file.type.toLowerCase();
  if ((HEIC_IMAGE_TYPES as readonly string[]).includes(mime)) {
    return true;
  }
  const name = file.name.toLowerCase();
  return HEIC_IMAGE_EXTENSIONS.some(ext => name.endsWith(ext));
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0
  );
}

export function isHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (readFourCC(bytes, 4) !== "ftyp") return false;

  const boxSize =
    (((bytes[0] ?? 0) << 24) |
      ((bytes[1] ?? 0) << 16) |
      ((bytes[2] ?? 0) << 8) |
      (bytes[3] ?? 0)) >>>
    0;

  const end = boxSize === 0 ? bytes.length : Math.min(boxSize, bytes.length);
  if (end < 12) return false;

  const majorBrand = readFourCC(bytes, 8);
  if (HEIC_FTYP_BRANDS.has(majorBrand)) {
    return true;
  }

  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (HEIC_FTYP_BRANDS.has(readFourCC(bytes, offset))) {
      return true;
    }
  }

  return false;
}

export function createCachedLoader<T>(
  loader: () => Promise<T>
): () => Promise<T> {
  let cached: Promise<T> | null = null;
  return () => {
    if (!cached) {
      cached = Promise.resolve()
        .then(loader)
        .catch(err => {
          cached = null;
          throw err;
        });
    }
    return cached;
  };
}

const defaultLoadLibheif = createCachedLoader<LibheifModule>(async () => {
  const url = ["", "vendor", "image", "libheif-bundle.mjs"].join("/");
  const mod = (await import(/* @vite-ignore */ url)) as { default?: unknown };
  const candidate = mod.default ?? mod;
  const resolved =
    typeof candidate === "function"
      ? await (candidate as () => Promise<LibheifModule> | LibheifModule)()
      : (candidate as LibheifModule);

  if (!resolved || typeof resolved.HeifDecoder !== "function") {
    throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
  }
  return resolved;
});

let wasmQueue: Promise<unknown> = Promise.resolve();

function enqueueWasmTask<T>(
  task: () => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  throwIfAborted(signal);

  const run = async (): Promise<T> => {
    throwIfAborted(signal);
    return await task();
  };

  const turn = wasmQueue.then(run, run);
  wasmQueue = turn.catch(() => {});

  if (!signal) {
    return turn;
  }

  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }
    const onAbort = () => reject(createAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    turn.then(
      value => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      err => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

async function renderAndExportSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  sourceName: string,
  exportCanvas: (canvas: HTMLCanvasElement) => Promise<Blob | null>,
  signal?: AbortSignal
): Promise<ConvertHeicResult> {
  throwIfAborted(signal);

  const { width, height } = clampCropDimensions(
    sourceWidth,
    sourceHeight,
    MAX_PIXELS,
    WEBP_MAX_EDGE
  );

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
    }

    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);

    const blob = await exportCanvas(canvas);
    throwIfAborted(signal);
    if (!blob) {
      throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
    }

    return {
      file: new File([blob], fileNameForBlobType(sourceName, blob.type), {
        type: blob.type
      }),
      width,
      height
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function displayLibheifImage(
  image: LibheifImage,
  imageData: ImageData,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ImageData> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    const finishResolve = (data: ImageData) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      finishReject(createAbortError());
    };

    const timer = setTimeout(() => {
      finishReject(new Error(HEIC_CONVERSION_FAILED_MESSAGE));
    }, timeoutMs);

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      image.display(imageData, displayData => {
        if (!displayData) {
          finishReject(new Error(HEIC_CONVERSION_FAILED_MESSAGE));
          return;
        }
        finishResolve(displayData);
      });
    } catch {
      finishReject(new Error(HEIC_CONVERSION_FAILED_MESSAGE));
    }
  });
}

export async function convertHeicFile(
  file: File,
  options: ConvertHeicOptions = {}
): Promise<ConvertHeicResult> {
  const {
    signal,
    displayTimeoutMs = DEFAULT_DISPLAY_TIMEOUT_MS,
    exportCanvas = exportCanvasBlob
  } = options;
  throwIfAborted(signal);

  const decodeNative =
    options.decodeNative ??
    (typeof createImageBitmap === "function"
      ? (input: File) =>
          createImageBitmap(input, { imageOrientation: "from-image" })
      : undefined);

  if (decodeNative) {
    let bitmap: (CanvasImageSource & NativeDecodedImage) | null = null;
    try {
      bitmap = await decodeNative(file);
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        throw createAbortError();
      }
      bitmap = null;
    }

    if (bitmap) {
      try {
        if (
          Number.isFinite(bitmap.width) &&
          Number.isFinite(bitmap.height) &&
          bitmap.width > 0 &&
          bitmap.height > 0
        ) {
          return await renderAndExportSource(
            bitmap,
            bitmap.width,
            bitmap.height,
            file.name,
            exportCanvas,
            signal
          );
        }
      } finally {
        bitmap.close?.();
      }
    }
  }

  const header = new Uint8Array(
    await file
      .slice(0, 64)
      .arrayBuffer()
      .catch(err => {
        if (signal?.aborted || isAbortError(err)) {
          throw createAbortError();
        }
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      })
  );
  throwIfAborted(signal);
  if (!isHeicBytes(header)) {
    throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
  }

  const loadLibheif = options.loadLibheif ?? defaultLoadLibheif;

  return enqueueWasmTask(async () => {
    let libheif: LibheifModule;
    try {
      libheif = await loadLibheif();
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        throw createAbortError();
      }
      throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
    }
    throwIfAborted(signal);

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        throw createAbortError();
      }
      throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
    }
    throwIfAborted(signal);
    if (bytes.byteLength === 0) {
      throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
    }

    const decoder = new libheif.HeifDecoder();
    let images: LibheifImage[] = [];
    let srcCanvas: HTMLCanvasElement | null = null;
    try {
      try {
        images = decoder.decode(bytes);
      } catch {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }
      if (!images || images.length === 0) {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }

      const primary = images.find(img => img.is_primary?.()) ?? images[0];
      if (!primary) {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }

      const width = primary.get_width();
      const height = primary.get_height();
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0 ||
        width > MAX_DECODE_EDGE ||
        height > MAX_DECODE_EDGE ||
        width * height > MAX_DECODE_PIXELS
      ) {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }

      srcCanvas = document.createElement("canvas");
      srcCanvas.width = width;
      srcCanvas.height = height;
      const srcCtx = srcCanvas.getContext("2d");
      if (!srcCtx) {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }

      const imageData = srcCtx.createImageData(width, height);
      const displayed = await displayLibheifImage(
        primary,
        imageData,
        displayTimeoutMs,
        signal
      );
      throwIfAborted(signal);
      srcCtx.putImageData(displayed, 0, 0);

      const { width: outW, height: outH } = clampCropDimensions(
        width,
        height,
        MAX_PIXELS,
        WEBP_MAX_EDGE
      );
      const needsDownscale = outW !== width || outH !== height;
      const hasAlpha = primary.has_alpha_channel?.() ?? false;

      let blob: Blob | null;
      if (!needsDownscale && !hasAlpha) {
        blob = await exportCanvas(srcCanvas);
      } else {
        const targetCanvas = document.createElement("canvas");
        targetCanvas.width = outW;
        targetCanvas.height = outH;
        try {
          const targetCtx = targetCanvas.getContext("2d");
          if (!targetCtx) {
            throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
          }

          targetCtx.fillStyle = "#fff";
          targetCtx.fillRect(0, 0, outW, outH);
          targetCtx.imageSmoothingQuality = "high";
          targetCtx.drawImage(srcCanvas, 0, 0, outW, outH);

          srcCanvas.width = 0;
          srcCanvas.height = 0;

          blob = await exportCanvas(targetCanvas);
        } finally {
          targetCanvas.width = 0;
          targetCanvas.height = 0;
        }
      }

      throwIfAborted(signal);
      if (!blob) {
        throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
      }

      return {
        file: new File([blob], fileNameForBlobType(file.name, blob.type), {
          type: blob.type
        }),
        width: outW,
        height: outH
      };
    } finally {
      if (srcCanvas) {
        srcCanvas.width = 0;
        srcCanvas.height = 0;
      }
      for (const img of images) {
        try {
          img.free();
        } catch {
          // Ignore individual handle free errors during cleanup
        }
      }
      if (decoder.decoder && typeof libheif.heif_context_free === "function") {
        try {
          libheif.heif_context_free(decoder.decoder);
        } catch {
          // Ignore context free errors during cleanup
        }
        decoder.decoder = null;
      }
    }
  }, signal);
}
