export type AspectRatioMode = "original" | "1:1" | "4:5" | "16:9";

export const RATIO_OPTIONS: { label: string; mode: AspectRatioMode }[] = [
  { label: "Original", mode: "original" },
  { label: "1:1", mode: "1:1" },
  { label: "4:5", mode: "4:5" },
  { label: "16:9", mode: "16:9" }
];

export function aspectForMode(
  mode: AspectRatioMode,
  mediaSize?: { width: number; height: number } | null
): number {
  if (mode === "original") {
    return mediaSize && mediaSize.height > 0
      ? mediaSize.width / mediaSize.height
      : 1;
  }
  if (mode === "1:1") {
    return 1;
  }
  if (mode === "4:5") {
    return 4 / 5;
  }
  if (mode === "16:9") {
    return 16 / 9;
  }
  return 1;
}
