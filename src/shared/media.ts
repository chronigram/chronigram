import { z } from "zod";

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

export const MEDIA_VARIANTS = ["thumb", "small"] as const;
export type MediaVariant = (typeof MEDIA_VARIANTS)[number];
export const MEDIA_VARIANT_EDGES = {
  thumb: 300,
  small: 800
} as const satisfies Record<MediaVariant, number>;

export const LETTERBOX_STYLES = [
  "transparent",
  "blur",
  "black",
  "white",
  "invert"
] as const;
export const letterboxStyleSchema = z.enum(LETTERBOX_STYLES);
export type LetterboxStyle = z.infer<typeof letterboxStyleSchema>;
export const DEFAULT_LETTERBOX_STYLE: LetterboxStyle = "transparent";
