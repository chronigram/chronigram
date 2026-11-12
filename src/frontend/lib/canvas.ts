import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

export const WEBP_MAX_EDGE = 16383;

const EXTENSION_MAP: Record<string, string> = {
  "image/webp": ".webp",
  "image/jpeg": ".jpg",
  "image/png": ".png"
};

export type ImageDataLike = {
  data: ArrayLike<number>;
};

export function fileNameForBlobType(name: string, type: string): string {
  const ext = EXTENSION_MAP[type] ?? ".jpg";
  const base = name.split("/").pop()?.split("\\").pop()?.trim() ?? "";
  const lastDot = base.lastIndexOf(".");
  let nameWithoutExt = base;
  if (lastDot > 0) {
    nameWithoutExt = base.slice(0, lastDot);
  } else if (lastDot === 0) {
    nameWithoutExt = "";
  }
  const finalBase = nameWithoutExt.trim() || "photo";
  return `${finalBase}${ext}`;
}

export function isBlankFrame(imageData: ImageDataLike): boolean {
  const data = imageData.data;
  const totalPixels = Math.floor(data.length / 4);
  if (totalPixels === 0) return true;

  // Sample up to 1000 evenly spaced pixels
  const sampleCount = Math.min(totalPixels, 1000);
  const step = Math.max(1, Math.floor(totalPixels / sampleCount));

  for (let i = 0; i < totalPixels; i += step) {
    const alphaIndex = i * 4 + 3;
    if ((data[alphaIndex] ?? 0) > 0) {
      return false;
    }
  }
  return true;
}

let cachedWebpSupport: boolean | null = null;

export function supportsWebpEncode(): boolean {
  if (cachedWebpSupport !== null) {
    return cachedWebpSupport;
  }
  if (typeof document === "undefined") {
    return true;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    cachedWebpSupport = canvas
      .toDataURL("image/webp")
      .startsWith("data:image/webp");
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), type, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function exportCanvasBlob(
  canvas: HTMLCanvasElement,
  maxSizeBytes: number = MAX_IMAGE_SIZE_BYTES
): Promise<Blob | null> {
  let successfulBlob: Blob | null = null;

  if (supportsWebpEncode()) {
    const webpQualities = [0.9, 0.8, 0.65];
    for (const quality of webpQualities) {
      const blob = await canvasToBlob(canvas, "image/webp", quality);
      if (!blob) {
        continue;
      }
      if (blob.type === "image/png") {
        // Spec-level silent fallback on Safari/iOS: quality is ignored for PNG, skip to JPEG
        break;
      }
      if (blob.type === "image/webp" && blob.size <= maxSizeBytes) {
        successfulBlob = blob;
        break;
      }
    }
  }

  if (!successfulBlob) {
    const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.85);
    if (
      jpegBlob &&
      jpegBlob.type === "image/jpeg" &&
      jpegBlob.size <= maxSizeBytes
    ) {
      successfulBlob = jpegBlob;
    }
  }

  return successfulBlob;
}
