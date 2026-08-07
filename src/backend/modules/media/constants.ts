export const MEDIA_CACHE_CONTROL = "private, max-age=0, must-revalidate";

// MIME validation precedes decoding. Bun.Image cannot decode AVIF on Linux,
// so the service surfaces that failure.
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif"
] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

export const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
export const IMAGE_FILE_MESSAGE =
  "File must be a JPEG, PNG, WebP, or AVIF image up to 25 MB";

// Reject decompression bombs before allocating a pixel buffer.
export const MAX_PIXELS = 4096 * 4096;

export const VARIANTS = {
  thumb: { edge: 300, quality: 80 },
  small: { edge: 800, quality: 82 }
} as const;
