import { CLIENT_ACCEPTED_VIDEO_TYPES } from "@/shared/media";

export function mediaUrl(key: string): string {
  return `/media/${key}`;
}

export function mediaAspectRatio(
  media: { width?: number | null; height?: number | null },
  fallback = "1 / 1"
): string {
  if (!media.width || !media.height) return fallback;
  return `${media.width} / ${media.height}`;
}

export function mediaHeight(
  media: { height?: number | null },
  maxHeight = 240
): number {
  return media.height ? Math.min(media.height, maxHeight) : maxHeight;
}

/**
 * A <video> picks its decoder from the MIME type of its object URL, and some
 * pickers hand over files with no usable type. Files that already carry an
 * accepted type are returned as is; anything else is relabelled as MP4 so the
 * element gets a decodable URL.
 */
export function toVideoBlob(file: File): Blob {
  if ((CLIENT_ACCEPTED_VIDEO_TYPES as readonly string[]).includes(file.type)) {
    return file;
  }
  const lower = file.name.toLowerCase();
  const fallbackType = lower.endsWith(".webm")
    ? "video/webm"
    : lower.endsWith(".mkv")
      ? "video/x-matroska"
      : "video/mp4";
  return new Blob([file], { type: fallbackType });
}
