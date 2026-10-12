import type { MediaView } from "@/backend/modules/media/model";

export function variantWidthPx(
  media: Pick<MediaView, "width" | "height">,
  edge: number
): number | null {
  if (!media.width || !media.height) return null;
  return Math.round((edge * media.width) / Math.max(media.width, media.height));
}

export function naturalCoverHeightPx(
  media: Pick<MediaView, "width" | "height">,
  columnWidthPx: number,
  viewportHeightPx: number
): number {
  if (!media.width || !media.height) return columnWidthPx;
  return Math.min(
    (columnWidthPx * media.height) / media.width,
    viewportHeightPx * 0.75
  );
}

const DIVIDER_PX = 52;
const HEADER_PX = 40;
const CARD_GAP_PX = 12;
const CAPTION_LINE_PX = 20;
const AVG_CHAR_PX = 7;
const REACTION_ROW_PX = 28;
const CLAMP_TOGGLE_PX = 31;

function captionLineCount(caption: string, columnWidthPx: number): number {
  const charsPerLine = Math.max(1, Math.floor(columnWidthPx / AVG_CHAR_PX));
  return caption
    .split("\n")
    .reduce(
      (sum, segment) =>
        sum + Math.max(1, Math.ceil(segment.length / charsPerLine)),
      0
    );
}

export function timelineItemChromePx(
  item: { author: { username: string | null }; caption: string },
  hasDivider: boolean,
  columnWidthPx: number
): number {
  const dividerPx = hasDivider ? DIVIDER_PX : 0;
  if (!item.caption) {
    return dividerPx + HEADER_PX + CARD_GAP_PX * 2 + REACTION_ROW_PX;
  }
  const lines = captionLineCount(item.caption, columnWidthPx);
  const captionPx =
    Math.min(lines, 3) * CAPTION_LINE_PX + (lines > 3 ? CLAMP_TOGGLE_PX : 0);
  return dividerPx + HEADER_PX + CARD_GAP_PX * 3 + captionPx + REACTION_ROW_PX;
}
