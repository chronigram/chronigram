import type { Area, Point } from "react-easy-crop";

import { getCroppedFile } from "@/frontend/components/crop/crop-image";
import {
  isPristine,
  type CropStatusInput
} from "@/frontend/components/crop/crop-status";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/image/reencode";
import {
  isVideoFile,
  validatePickedImageFile,
  validateVideoFile
} from "@/frontend/components/upload-manager/queue/manager";
import type { DeviceCapabilities } from "@/frontend/components/upload-manager/video/capabilities";
import {
  decidePath,
  needsSlowOptimizationWarning,
  REJECT_MESSAGES,
  type VideoOverrides
} from "@/frontend/components/upload-manager/video/policy";
import type { ProbeDetails } from "@/frontend/components/upload-manager/video/probe";
import { getCapabilitySnapshot } from "@/frontend/components/upload-manager/video/tiers";
import { MAX_PIXELS, type MediaKind } from "@/shared/media";
import {
  detectAnimatedImage,
  detectAnimatedImagePrefix
} from "@/shared/media-animation";
import { MAX_MEDIA_PER_POST } from "@/shared/posts";

export type CropState = CropStatusInput & {
  crop: Point;
  interacted?: boolean;
};

export type SelectedImage = {
  id: string;
  kind: MediaKind;
  originalFile: File;
  previewUrl: string;
  posterUrl?: string | null;
  posterFile?: File | null;
  duration?: number;
  probing?: boolean;
  animated?: boolean;
  videoProbe?: ProbeDetails | null;
  slowOptimizeWarning?: boolean;
  crop: CropState;
};

export type RejectedFile = {
  name: string;
  reason: string;
};

export function createInitialCropState(
  mediaSize: { width: number; height: number } | null = null
): CropState {
  return {
    mode: "original",
    zoom: 1,
    crop: { x: 0, y: 0 },
    croppedAreaPixels: null,
    mediaSize,
    interacted: false
  };
}

export function createInitialSelectedImage(
  file: File,
  options: {
    id: string;
    previewUrl: string;
    isVideo: boolean;
    isHeic: boolean;
  }
): SelectedImage {
  const { id, previewUrl, isVideo, isHeic } = options;
  return {
    id,
    kind: isVideo ? "video" : "image",
    originalFile: file,
    previewUrl,
    posterUrl: null,
    duration: undefined,
    probing: isVideo || isHeic ? true : undefined,
    crop: createInitialCropState()
  };
}

export function isVideoItem(image?: SelectedImage | null): boolean {
  return image?.kind === "video";
}

export function nextSelectedIndexAfterRemove(
  currentIndex: number,
  removeIndex: number,
  nextLength: number
): number {
  if (nextLength <= 0) {
    return 0;
  }
  const adjusted =
    removeIndex !== -1 && removeIndex < currentIndex
      ? currentIndex - 1
      : currentIndex;
  return Math.max(0, Math.min(adjusted, nextLength - 1));
}

export function evaluatePickedVideoPolicy(
  probe: ProbeDetails,
  deviceCaps: DeviceCapabilities,
  overrides: VideoOverrides = {}
) {
  const snapshot = getCapabilitySnapshot(deviceCaps, {
    webcodecsDecodes: probe.video?.canDecodeNative ?? false,
    nativePlayback: "untested"
  });
  const decision = decidePath(probe, snapshot, overrides);

  if (decision.path === "reject") {
    return {
      ok: false as const,
      reason: REJECT_MESSAGES[decision.reason]
    };
  }

  return {
    ok: true as const,
    slowOptimizeWarning: needsSlowOptimizationWarning(
      probe,
      snapshot,
      decision
    ),
    duration:
      Number.isFinite(probe.duration) && probe.duration > 0
        ? probe.duration
        : undefined,
    mediaSize:
      probe.video &&
      probe.video.displayWidth > 0 &&
      probe.video.displayHeight > 0
        ? {
            width: probe.video.displayWidth,
            height: probe.video.displayHeight
          }
        : null
  };
}

export function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  if (err instanceof Error) {
    return err.name === "AbortError" || err.name === "ConversionCanceledError";
  }
  return false;
}

const ANIMATION_SNIFF_PREFIX_BYTES = 64 * 1024;

export async function sniffAnimatedImage(file: File): Promise<boolean> {
  const prefix = new Uint8Array(
    await file.slice(0, ANIMATION_SNIFF_PREFIX_BYTES).arrayBuffer()
  );
  const prefixResult = detectAnimatedImagePrefix(
    prefix,
    file.size <= ANIMATION_SNIFF_PREFIX_BYTES
  );
  if (prefixResult !== null) {
    return prefixResult;
  }
  const buf = await file.arrayBuffer();
  return detectAnimatedImage(new Uint8Array(buf));
}

type FilterSelectedFilesResult = {
  accepted: File[];
  rejected: RejectedFile[];
};

export function filterSelectedFiles(
  incomingFiles: File[],
  currentCount: number,
  maxMedia: number = MAX_MEDIA_PER_POST
): FilterSelectedFilesResult {
  const rejected: RejectedFile[] = [];
  const accepted: File[] = [];
  for (const file of incomingFiles) {
    if (currentCount + accepted.length >= maxMedia) {
      break;
    }
    const isVideo = isVideoFile(file);
    const reason = isVideo
      ? validateVideoFile(file)
      : validatePickedImageFile(file);
    if (reason) {
      rejected.push({ name: file.name, reason });
      continue;
    }
    accepted.push(file);
  }
  return { accepted, rejected };
}

type ResolveUploadFileInput = {
  image: SelectedImage;
  mediaSize: { width: number; height: number };
  decodable: ReadonlySet<string>;
  cropFile?: (
    sourceUrl: string,
    pixelCrop: Area,
    sourceName: string
  ) => Promise<File>;
  reencode?: (file: File, decodable: ReadonlySet<string>) => Promise<File>;
};

export async function resolveUploadFile({
  image,
  mediaSize,
  decodable,
  cropFile = getCroppedFile,
  reencode = ensureServerDecodable
}: ResolveUploadFileInput): Promise<File> {
  if (isVideoItem(image)) {
    return image.originalFile;
  }

  const effectiveCrop: CropState = image.crop.mediaSize
    ? image.crop
    : { ...image.crop, mediaSize };
  const pristine = isPristine(effectiveCrop);
  const isOversized = mediaSize.width * mediaSize.height > MAX_PIXELS;
  const isDecodable = decodable.has(image.originalFile.type);

  if (pristine && !isDecodable) {
    return await reencode(image.originalFile, decodable);
  }

  if (pristine && !isOversized) {
    return image.originalFile;
  }

  if (pristine && isOversized) {
    const fullFrameArea: Area = {
      x: 0,
      y: 0,
      width: mediaSize.width,
      height: mediaSize.height
    };
    return await cropFile(
      image.previewUrl,
      fullFrameArea,
      image.originalFile.name
    );
  }

  const cropArea: Area = image.crop.croppedAreaPixels ?? {
    x: 0,
    y: 0,
    width: mediaSize.width,
    height: mediaSize.height
  };
  return await cropFile(image.previewUrl, cropArea, image.originalFile.name);
}
