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

export const ACCEPTED_IMAGE_TYPES_ACCEPT = ACCEPTED_IMAGE_TYPES.join(",");
