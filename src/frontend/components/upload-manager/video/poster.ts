import {
  exportCanvasBlob,
  fileNameForBlobType,
  isBlankFrame
} from "@/frontend/lib/canvas";
import { toVideoBlob } from "@/frontend/lib/media";

export { isBlankFrame };

export function calculatePosterSeekTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, duration / 2);
}

type CapturePosterOptions = {
  timeoutMs?: number;
  createVideoElement?: () => HTMLVideoElement;
  createCanvasElement?: () => HTMLCanvasElement;
  requestAnimationFrame?: (callback: () => void) => number | void;
  maxAttempts?: number;
  rvfcTimeoutMs?: number;
  playWallCapMs?: number;
  maxPlaySeekAdvance?: number;
  now?: () => number;
  wasmFallback?:
    | ((file: File, duration?: number) => Promise<VideoPosterResult>)
    | false;
};

const MAX_ATTEMPTS = 6;
const RVFC_TIMEOUT_MS = 150;

function nextPaintSignal(
  video: HTMLVideoElement,
  options?: CapturePosterOptions
): Promise<void> {
  if (typeof (video as any).requestVideoFrameCallback === "function") {
    const timeoutMs = options?.rvfcTimeoutMs ?? RVFC_TIMEOUT_MS;
    return new Promise<void>(resolve => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let handle: number | undefined;

      const done = () => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        if (
          handle !== undefined &&
          typeof (video as any).cancelVideoFrameCallback === "function"
        ) {
          try {
            (video as any).cancelVideoFrameCallback(handle);
          } catch {
            // Ignore cancellation errors
          }
        }
        resolve();
      };

      try {
        handle = (video as any).requestVideoFrameCallback(() => done());
      } catch {
        // If requestVideoFrameCallback throws, fallback to timer
      }
      timer = setTimeout(() => done(), timeoutMs);
    });
  }

  const raf =
    options?.requestAnimationFrame ??
    (typeof (video as any).requestAnimationFrame === "function"
      ? (video as any).requestAnimationFrame.bind(video)
      : typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : typeof window !== "undefined" &&
            typeof window.requestAnimationFrame === "function"
          ? window.requestAnimationFrame.bind(window)
          : (cb: () => void) => setTimeout(cb, 16));

  return new Promise<void>(resolve => {
    raf(() => resolve());
  });
}

type VideoMetadata = {
  width: number;
  height: number;
  duration: number;
};

export type VideoPosterResult = {
  poster: File | null;
  meta: VideoMetadata | null;
};

export async function captureVideoPoster(
  file: File,
  options: CapturePosterOptions = {}
): Promise<VideoPosterResult> {
  if (typeof document === "undefined" && !options.createVideoElement) {
    return { poster: null, meta: null };
  }

  const timeoutMs = options.timeoutMs ?? 8000;
  let url: string | null = null;
  let video: HTMLVideoElement | null = null;
  let result: VideoPosterResult = { poster: null, meta: null };

  try {
    url = URL.createObjectURL(toVideoBlob(file));
    video = options.createVideoElement
      ? options.createVideoElement()
      : document.createElement("video");

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";

    let meta: VideoMetadata | null = null;

    const capturePromise = new Promise<VideoPosterResult>(resolve => {
      if (!video) {
        resolve({ poster: null, meta: null });
        return;
      }

      video.onloadedmetadata = () => {
        if (!video) return;
        meta = {
          width: video.videoWidth,
          height: video.videoHeight,
          duration: video.duration
        };
        video.currentTime = calculatePosterSeekTime(video.duration);
      };

      video.onseeked = async () => {
        if (!video) {
          resolve({ poster: null, meta });
          return;
        }

        try {
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (width <= 0 || height <= 0) {
            resolve({ poster: null, meta });
            return;
          }

          if (meta) {
            meta.width = width;
            meta.height = height;
          } else {
            meta = {
              width,
              height,
              duration: video.duration
            };
          }

          const canvas = options.createCanvasElement
            ? options.createCanvasElement()
            : document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ poster: null, meta });
            return;
          }

          const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
          const playWallCapMs = options.playWallCapMs ?? 500;
          const maxPlaySeekAdvance = options.maxPlaySeekAdvance ?? 1.0;
          const getNow = options.now ?? (() => Date.now());

          let isBlank = true;
          let played = false;
          let playStartTime = 0;
          let seekTargetTime = video.currentTime;

          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            ctx.drawImage(video, 0, 0, width, height);
            const imageData = ctx.getImageData(0, 0, width, height);
            if (!isBlankFrame(imageData)) {
              isBlank = false;
              if (
                (played || !video.paused) &&
                typeof video.pause === "function"
              ) {
                try {
                  video.pause();
                } catch {
                  // Ignore pause error
                }
              }
              break;
            }

            if (attempt === 0) {
              // First draw came back blank: kick muted playback so the
              // decoder presents a frame, then retry on paint signals.
              played = true;
              playStartTime = getNow();
              seekTargetTime = video.currentTime;
              if (typeof video.play === "function") {
                try {
                  const playPromise = video.play();
                  if (playPromise && typeof playPromise.catch === "function") {
                    playPromise.catch(() => {
                      // Autoplay may be blocked; keep retrying anyway
                    });
                  }
                } catch {
                  // Ignore play error
                }
              }
            } else if (played) {
              const elapsedWallTime = getNow() - playStartTime;
              const advancedTime = video.currentTime - seekTargetTime;
              if (
                elapsedWallTime >= playWallCapMs ||
                advancedTime > maxPlaySeekAdvance
              ) {
                if (typeof video.pause === "function") {
                  try {
                    video.pause();
                  } catch {
                    // Ignore pause error
                  }
                }
                resolve({ poster: null, meta });
                return;
              }
            }

            if (attempt < maxAttempts - 1) {
              await nextPaintSignal(video, options);
            }
          }

          if (isBlank) {
            // Firefox Android cannot expose hw-decoded frames to canvas at
            // all (Mozilla bug 1479947); accepted known issue, no poster.
            if (
              (played || !video.paused) &&
              typeof video.pause === "function"
            ) {
              try {
                video.pause();
              } catch {
                // Ignore pause error
              }
            }
            resolve({ poster: null, meta });
            return;
          }

          const blob = await exportCanvasBlob(canvas);
          if (!blob) {
            resolve({ poster: null, meta });
            return;
          }

          const fileName = fileNameForBlobType(file.name, blob.type);
          const poster = new File([blob], fileName, { type: blob.type });
          resolve({ poster, meta });
        } catch {
          if (video && typeof video.pause === "function") {
            try {
              video.pause();
            } catch {
              // Ignore pause error
            }
          }
          resolve({ poster: null, meta });
        }
      };

      video.onerror = () => {
        if (typeof video?.pause === "function") {
          try {
            video.pause();
          } catch {
            // Ignore pause error
          }
        }
        resolve({ poster: null, meta: null });
      };
      video.src = url!;
    });

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<VideoPosterResult>(resolve => {
      timeoutId = setTimeout(() => {
        resolve({ poster: null, meta });
      }, timeoutMs);
    });

    result = await Promise.race([capturePromise, timeoutPromise]);
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  } catch {
    result = { poster: null, meta: null };
  } finally {
    if (url) {
      URL.revokeObjectURL(url);
    }
    if (video) {
      if (typeof video.pause === "function") {
        try {
          video.pause();
        } catch {
          // Ignore pause error
        }
      }
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.removeAttribute("src");
        video.load?.();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  if (result.poster !== null) {
    return result;
  }

  const shouldRunWasmFallback =
    options.wasmFallback !== false &&
    (typeof options.wasmFallback === "function" ||
      (typeof document !== "undefined" && !options.createVideoElement));

  if (!shouldRunWasmFallback) {
    return result;
  }

  try {
    const fallback =
      typeof options.wasmFallback === "function"
        ? options.wasmFallback
        : (await import("./wasm-poster")).captureVideoPosterWasm;
    const wasmResult = await fallback(file, result.meta?.duration);
    if (wasmResult.poster) {
      return {
        poster: wasmResult.poster,
        meta: result.meta ?? wasmResult.meta
      };
    }
  } catch {
    // WASM poster fallback is best-effort
  }

  return result;
}
