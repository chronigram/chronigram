import type { Area } from "react-easy-crop";

import {
  exportCanvasBlob,
  fileNameForBlobType,
  WEBP_MAX_EDGE
} from "@/frontend/lib/canvas";
import { IMAGE_FILE_MESSAGE, MAX_PIXELS } from "@/shared/media";

export { WEBP_MAX_EDGE, fileNameForBlobType, exportCanvasBlob };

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

  const successfulBlob = await exportCanvasBlob(canvas);
  if (!successfulBlob) {
    throw new Error(IMAGE_FILE_MESSAGE);
  }

  const fileName = fileNameForBlobType(sourceName, successfulBlob.type);
  return new File([successfulBlob], fileName, { type: successfulBlob.type });
}
