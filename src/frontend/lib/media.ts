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
