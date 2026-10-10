import type { Area } from "react-easy-crop";

import {
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_SIZE_BYTES,
  MAX_PIXELS
} from "@/shared/media";

export const WEBP_MAX_EDGE = 16383;

const EXTENSION_MAP: Record<string, string> = {
  "image/webp": ".webp",
  "image/jpeg": ".jpg",
  "image/png": ".png"
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

export async function loadImageSize(
  url: string
): Promise<{ width: number; height: number }> {
  const img = await loadImage(url);
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height
  };
}

let cachedWebpSupport: boolean | null = null;

function supportsWebpEncode(): boolean {
  if (cachedWebpSupport !== null) {
    return cachedWebpSupport;
  }
  if (typeof document === "undefined") {
    return false;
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

export function clampCropDimensions(
  w: number,
  h: number,
  maxPixels: number,
  maxEdge: number
): { width: number; height: number } {
  if (w <= 0 || h <= 0) {
    return { width: 1, height: 1 };
  }
  const scale = Math.min(
    1,
    Math.sqrt(maxPixels / (w * h)),
    maxEdge / w,
    maxEdge / h
  );
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale))
  };
}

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

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(blob), type, quality);
  });
}

export async function getCroppedFile(
  sourceUrl: string,
  pixelCrop: Area,
  sourceName: string
): Promise<File> {
  const img = await loadImage(sourceUrl);
  const { width, height } = clampCropDimensions(
    pixelCrop.width,
    pixelCrop.height,
    MAX_PIXELS,
    WEBP_MAX_EDGE
  );

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create canvas context");
  }

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);

  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    img,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    width,
    height
  );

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
      if (blob.type === "image/webp" && blob.size <= MAX_IMAGE_SIZE_BYTES) {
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
      jpegBlob.size <= MAX_IMAGE_SIZE_BYTES
    ) {
      successfulBlob = jpegBlob;
    }
  }

  if (!successfulBlob) {
    throw new Error(IMAGE_FILE_MESSAGE);
  }

  const fileName = fileNameForBlobType(sourceName, successfulBlob.type);
  return new File([successfulBlob], fileName, { type: successfulBlob.type });
}
