import { expect, test } from "bun:test";

import {
  naturalCoverHeightPx,
  timelineItemChromePx,
  variantWidthPx
} from "./dimensions";

test("landscape variants are edge-wide", () => {
  expect(variantWidthPx({ width: 1792, height: 1024 }, 300)).toBe(300);
  expect(variantWidthPx({ width: 1792, height: 1024 }, 800)).toBe(800);
});

test("portrait variants are narrower than the edge", () => {
  expect(variantWidthPx({ width: 1344, height: 1792 }, 300)).toBe(225);
  expect(variantWidthPx({ width: 1344, height: 1792 }, 800)).toBe(600);
  expect(variantWidthPx({ width: 896, height: 1200 }, 800)).toBe(597);
});

test("upscaled small originals follow the same geometry", () => {
  expect(variantWidthPx({ width: 474, height: 528 }, 800)).toBe(718);
});

test("unknown dimensions cannot be described", () => {
  expect(variantWidthPx({ width: null, height: null }, 300)).toBeNull();
  expect(variantWidthPx({ width: 100, height: null }, 300)).toBeNull();
});

test("timeline chrome: plain captionless item", () => {
  const item = { author: { username: "u" }, caption: "" };
  expect(timelineItemChromePx(item, false, 512)).toBe(92);
});

test("timeline chrome: avatar floor applies without a username", () => {
  const item = { author: { username: null }, caption: "" };
  expect(timelineItemChromePx(item, false, 512)).toBe(92);
  expect(timelineItemChromePx(item, true, 512)).toBe(144);
});

test("timeline chrome: divider without caption", () => {
  const item = { author: { username: "u" }, caption: "" };
  expect(timelineItemChromePx(item, true, 512)).toBe(144);
});

test("timeline chrome: single-line caption with and without divider", () => {
  const item = { author: { username: "u" }, caption: "shipwreck" };
  expect(timelineItemChromePx(item, false, 512)).toBe(124);
  expect(timelineItemChromePx(item, true, 512)).toBe(176);
});

test("timeline chrome: hard newlines each take a line", () => {
  const item = { author: { username: "u" }, caption: "a\nb" };
  expect(timelineItemChromePx(item, false, 512)).toBe(40 + 36 + 40 + 28);
});

test("timeline chrome: long captions wrap by estimated chars per line", () => {
  // 512px column → floor(512 / 7) = 73 chars per line; 150 chars → 3 lines.
  const item = { author: { username: "u" }, caption: "x".repeat(150) };
  expect(timelineItemChromePx(item, false, 512)).toBe(164);
  expect(timelineItemChromePx(item, true, 512)).toBe(216);
});

test("timeline chrome: clamped caption over three lines includes clamp toggle height", () => {
  const item = { author: { username: "u" }, caption: "a\nb\nc\nd" };
  expect(timelineItemChromePx(item, false, 512)).toBe(195);
  expect(timelineItemChromePx(item, true, 512)).toBe(247);
});

test("natural cover height follows the aspect ratio under the cap", () => {
  // 4:5 at a 500px column → 625px, below the 675px cap (900px viewport).
  expect(naturalCoverHeightPx({ width: 4, height: 5 }, 500, 900)).toBe(625);
});

test("natural cover height caps tall ratios at 75% of the viewport", () => {
  // 9:16 at a 450px column → 800px by ratio, clamped to 600px (800px viewport).
  expect(naturalCoverHeightPx({ width: 9, height: 16 }, 450, 800)).toBe(600);
});

test("natural cover height falls back to the column without dims", () => {
  expect(naturalCoverHeightPx({ width: null, height: null }, 412, 800)).toBe(
    412
  );
});
