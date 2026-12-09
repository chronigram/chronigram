import type { Area } from "react-easy-crop";

import { MAX_PIXELS } from "@/shared/media";

import type { AspectRatioMode } from "./constants";

export type CropStatusInput = {
  mode: AspectRatioMode;
  zoom: number;
  croppedAreaPixels: Area | null;
  mediaSize: { width: number; height: number } | null;
};

export type AnimatedCropStatus =
  | "none"
  | "preserved"
  | "flattened-crop"
  | "flattened-oversized";

export function isFullFrame(
  area: Area,
  mediaSize: { width: number; height: number } | null
): boolean {
  if (!mediaSize || mediaSize.width <= 0 || mediaSize.height <= 0) {
    return false;
  }
  const eps = 2;
  return (
    Math.abs(area.x) <= eps &&
    Math.abs(area.y) <= eps &&
    Math.abs(area.width - mediaSize.width) <= eps &&
    Math.abs(area.height - mediaSize.height) <= eps
  );
}

export function isPristine(crop: CropStatusInput): boolean {
  if (crop.mode !== "original" || crop.zoom > 1.01) {
    return false;
  }
  if (crop.croppedAreaPixels === null) {
    return true;
  }
  return isFullFrame(crop.croppedAreaPixels, crop.mediaSize);
}

export function shouldShowReset(crop: CropStatusInput): boolean {
  return !isPristine(crop);
}

export function getAnimatedCropStatus(
  animated: boolean | undefined,
  crop: CropStatusInput
): AnimatedCropStatus {
  if (!animated) {
    return "none";
  }
  if (
    crop.mediaSize &&
    crop.mediaSize.width * crop.mediaSize.height > MAX_PIXELS
  ) {
    return "flattened-oversized";
  }
  if (isPristine(crop)) {
    return "preserved";
  }
  return "flattened-crop";
}

export function shouldShowCropResetButton(
  crop: CropStatusInput,
  animatedStatus: AnimatedCropStatus
): boolean {
  return animatedStatus !== "flattened-crop" && shouldShowReset(crop);
}
