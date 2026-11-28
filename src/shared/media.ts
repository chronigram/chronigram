import { z } from "zod";

export const MEDIA_KINDS = ["image", "video"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif"
] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

export const HEIC_IMAGE_TYPES = [
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence"
] as const;
export type HeicImageType = (typeof HEIC_IMAGE_TYPES)[number];

export const HEIC_IMAGE_EXTENSIONS = [".heic", ".heif"] as const;

export const CLIENT_ACCEPTED_IMAGE_TYPES = [
  ...ACCEPTED_IMAGE_TYPES,
  ...HEIC_IMAGE_TYPES
] as const;
export type ClientAcceptedImageType =
  (typeof CLIENT_ACCEPTED_IMAGE_TYPES)[number];

export const HEIC_CONVERSION_FAILED_MESSAGE =
  "Could not read this HEIC image. Try converting it to JPEG or PNG and uploading again.";

export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const;
export type AcceptedVideoType = (typeof ACCEPTED_VIDEO_TYPES)[number];

export const CLIENT_ACCEPTED_VIDEO_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska"
] as const;
export type ClientAcceptedVideoType =
  (typeof CLIENT_ACCEPTED_VIDEO_TYPES)[number];

export const CLIENT_VIDEO_EXTENSIONS = [
  ".mp4",
  ".mov",
  ".webm",
  ".mkv"
] as const;

export const MAX_TRANSCODE_DURATION_S = 180;

export const DEFAULT_DECODABLE_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp"
] as const;

export const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
export const IMAGE_FILE_MESSAGE =
  "File must be a JPEG, PNG, GIF, WebP, or AVIF image up to 25 MB";

export const MAX_VIDEO_SIZE_BYTES = 512 * 1024 * 1024;
export const VIDEO_FILE_MESSAGE =
  "File must be a video in MP4, MOV, WebM, or MKV format up to 512 MB";
export const VIDEO_PAYLOAD_TOO_LARGE_MESSAGE = "Video exceeds the 512 MB limit";
export const VIDEO_NOT_READABLE_MESSAGE =
  "Videos must be an MP4 or QuickTime (MOV) file.";
export const VIDEO_NO_VIDEO_TRACK_MESSAGE =
  "File does not contain a video track.";
export const VIDEO_WEBCODECS_SLOW_WARNING =
  "Your browser doesn't support WebCodecs for this video. Optimizing it may take longer.";
export const VIDEO_TOO_LONG_MESSAGE =
  "Videos that need optimization must be 3 minutes or shorter. Trim it and try again.";
export const VIDEO_UNDECODABLE_MESSAGE =
  "This browser can't read this video's format. Try another browser, or upload from another device.";
export const VIDEO_NO_ENCODER_MESSAGE =
  "This browser can't optimize videos. Try another browser, or upload from another device.";
export const VIDEO_AUDIO_UNSUPPORTED_MESSAGE =
  "This browser can't convert this video's sound. Try another browser, or upload from another device.";

export function formatVideoCodecErrorMessage(codec?: string | null): string {
  const detected = codec ? ` This one is ${codec.toUpperCase()}.` : "";
  return `Videos must be H.264 in an MP4 or MOV file.${detected} On iPhone: Settings, Camera, Formats, Most Compatible.`;
}

export function formatVideoAudioCodecErrorMessage(
  codec?: string | null
): string {
  const detected = codec ? ` Detected audio codec: ${codec}.` : "";
  return `Audio track must be AAC or none.${detected}`;
}

export const VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE =
  "Video must have valid positive dimensions and duration.";

// Reject decompression bombs before allocating a pixel buffer.
export const MAX_PIXELS = 6144 * 6144;
export const MAX_IMAGE_MEGAPIXELS = Math.round(MAX_PIXELS / 1_000_000);

export const ACCEPTED_IMAGE_TYPES_ACCEPT = ACCEPTED_IMAGE_TYPES.join(",");
export const CLIENT_IMAGE_TYPES_ACCEPT = [
  ...CLIENT_ACCEPTED_IMAGE_TYPES,
  ...HEIC_IMAGE_EXTENSIONS
].join(",");
export const ACCEPTED_POST_MEDIA_ACCEPT = [
  ...CLIENT_ACCEPTED_IMAGE_TYPES,
  ...HEIC_IMAGE_EXTENSIONS,
  ...CLIENT_ACCEPTED_VIDEO_TYPES,
  ...CLIENT_VIDEO_EXTENSIONS
].join(",");

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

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
