import { MEDIA_VARIANT_EDGES, type MediaVariant } from "@/shared/media";

export {
  ACCEPTED_IMAGE_TYPES,
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_SIZE_BYTES
} from "@/shared/media";
export type { AcceptedImageType } from "@/shared/media";

export const MEDIA_CACHE_CONTROL = "private, max-age=0, must-revalidate";

// Reject decompression bombs before allocating a pixel buffer.
export const MAX_PIXELS = 4096 * 4096;

export const VARIANTS = {
  thumb: { edge: MEDIA_VARIANT_EDGES.thumb, quality: 80 },
  small: { edge: MEDIA_VARIANT_EDGES.small, quality: 82 }
} as const satisfies Record<MediaVariant, { edge: number; quality: number }>;
