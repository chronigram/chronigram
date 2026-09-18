import type { PostCoverShape } from "./types";

const PAGE_PADDING_REM = 2;
const SM_REM = 40;
const TIMELINE_COLUMN_REM = 32;
const GRID_COLUMN_REM = 64;
const GRID_GAPS_BELOW_SM_REM = 0.5;
const GRID_GAPS_AT_SM_REM = 1;

export const TIMELINE_COLUMN_PX = (TIMELINE_COLUMN_REM - PAGE_PADDING_REM) * 16;

const gridTileSlot = (container: string, gapsRem: number) =>
  `calc((${container} - ${PAGE_PADDING_REM + gapsRem}rem) / 3)`;

const columnSlot = (container: string) =>
  `calc(${container} - ${PAGE_PADDING_REM}rem)`;

export const SIZES_BY_SHAPE: Record<PostCoverShape, string> = {
  square: [
    `(min-width: ${GRID_COLUMN_REM}rem) ${gridTileSlot(`${GRID_COLUMN_REM}rem`, GRID_GAPS_AT_SM_REM)}`,
    `(min-width: ${SM_REM}rem) ${gridTileSlot("100vw", GRID_GAPS_AT_SM_REM)}`,
    gridTileSlot("100vw", GRID_GAPS_BELOW_SM_REM)
  ].join(", "),
  natural: [
    `(min-width: ${TIMELINE_COLUMN_REM}rem) ${columnSlot(`${TIMELINE_COLUMN_REM}rem`)}`,
    columnSlot("100vw")
  ].join(", ")
};
