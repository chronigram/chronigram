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
  thumb: { edge: 300, quality: 80 },
  small: { edge: 800, quality: 82 }
} as const;
