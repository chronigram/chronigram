import { expect, test } from "bun:test";

import {
  ACCEPTED_POST_MEDIA_ACCEPT,
  ACCEPTED_VIDEO_TYPES,
  CLIENT_ACCEPTED_VIDEO_TYPES,
  CLIENT_VIDEO_EXTENSIONS,
  MAX_TRANSCODE_DURATION_S
} from "./media";

test("server ACCEPTED_VIDEO_TYPES stays strictly MP4 and MOV", () => {
  expect(ACCEPTED_VIDEO_TYPES).toEqual(["video/mp4", "video/quicktime"]);
});

test("CLIENT_ACCEPTED_VIDEO_TYPES includes MP4, MOV, WebM, and MKV", () => {
  expect(CLIENT_ACCEPTED_VIDEO_TYPES).toEqual([
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "video/x-matroska"
  ]);
});

test("ACCEPTED_POST_MEDIA_ACCEPT includes all client video MIME types and extensions", () => {
  const parts = ACCEPTED_POST_MEDIA_ACCEPT.split(",");
  for (const mime of CLIENT_ACCEPTED_VIDEO_TYPES) {
    expect(parts).toContain(mime);
  }
  for (const ext of CLIENT_VIDEO_EXTENSIONS) {
    expect(parts).toContain(ext);
  }
});

test("MAX_TRANSCODE_DURATION_S is 180 seconds", () => {
  expect(MAX_TRANSCODE_DURATION_S).toBe(180);
});
