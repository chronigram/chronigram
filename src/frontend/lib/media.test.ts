import { expect, test } from "bun:test";

import { mediaAspectRatio, mediaHeight, mediaUrl } from "./media";

test("mediaUrl prefixes key with /media/", () => {
  expect(mediaUrl("abcd/1234.webp")).toBe("/media/abcd/1234.webp");
});

test("mediaAspectRatio returns width / height when both exist", () => {
  expect(mediaAspectRatio({ width: 1920, height: 1080 })).toBe("1920 / 1080");
  expect(mediaAspectRatio({ width: 400, height: 400 })).toBe("400 / 400");
});

test("mediaAspectRatio falls back to 1 / 1 when dimensions are missing or 0", () => {
  expect(mediaAspectRatio({ width: null, height: null })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 500, height: null })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: null, height: 500 })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 0, height: 500 })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 500, height: 0 })).toBe("1 / 1");
});

test("mediaAspectRatio honors custom fallback", () => {
  expect(mediaAspectRatio({ width: null, height: null }, "4 / 3")).toBe(
    "4 / 3"
  );
});

test("mediaHeight caps height at maxHeight (default 240)", () => {
  expect(mediaHeight({ height: 1080 })).toBe(240);
  expect(mediaHeight({ height: 240 })).toBe(240);
  expect(mediaHeight({ height: 1080 }, 300)).toBe(300);
});

test("mediaHeight preserves small heights without upscaling", () => {
  expect(mediaHeight({ height: 120 })).toBe(120);
  expect(mediaHeight({ height: 60 })).toBe(60);
});

test("mediaHeight falls back to maxHeight when height is missing or 0", () => {
  expect(mediaHeight({ height: null })).toBe(240);
  expect(mediaHeight({ height: undefined })).toBe(240);
  expect(mediaHeight({ height: 0 })).toBe(240);
  expect(mediaHeight({ height: null }, 180)).toBe(180);
});
