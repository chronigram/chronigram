import { expect, test } from "bun:test";

import {
  ACCEPTED_IMAGE_TYPES,
  ACCEPTED_POST_MEDIA_ACCEPT,
  ACCEPTED_VIDEO_TYPES,
  CLIENT_ACCEPTED_IMAGE_TYPES,
  CLIENT_ACCEPTED_VIDEO_TYPES,
  CLIENT_IMAGE_TYPES_ACCEPT,
  CLIENT_VIDEO_EXTENSIONS,
  HEIC_IMAGE_EXTENSIONS,
  HEIC_IMAGE_TYPES,
  MAX_TRANSCODE_DURATION_S
} from "./media";

test("server ACCEPTED_IMAGE_TYPES stays strictly JPEG, PNG, GIF, WebP, and AVIF", () => {
  expect(ACCEPTED_IMAGE_TYPES).toEqual([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif"
  ]);
  for (const heicType of HEIC_IMAGE_TYPES) {
    expect(ACCEPTED_IMAGE_TYPES as readonly string[]).not.toContain(heicType);
  }
});

test("CLIENT_ACCEPTED_IMAGE_TYPES includes server image types plus HEIC/HEIF", () => {
  for (const mime of ACCEPTED_IMAGE_TYPES) {
    expect(CLIENT_ACCEPTED_IMAGE_TYPES as readonly string[]).toContain(mime);
  }
  for (const mime of HEIC_IMAGE_TYPES) {
    expect(CLIENT_ACCEPTED_IMAGE_TYPES as readonly string[]).toContain(mime);
  }
});

test("CLIENT_IMAGE_TYPES_ACCEPT includes all client image MIME types and HEIC extensions", () => {
  const parts = CLIENT_IMAGE_TYPES_ACCEPT.split(",");
  for (const mime of CLIENT_ACCEPTED_IMAGE_TYPES) {
    expect(parts).toContain(mime);
  }
  for (const ext of HEIC_IMAGE_EXTENSIONS) {
    expect(parts).toContain(ext);
  }
});

test("ACCEPTED_POST_MEDIA_ACCEPT includes HEIC MIME types and extensions", () => {
  const parts = ACCEPTED_POST_MEDIA_ACCEPT.split(",");
  for (const mime of CLIENT_ACCEPTED_IMAGE_TYPES) {
    expect(parts).toContain(mime);
  }
  for (const ext of HEIC_IMAGE_EXTENSIONS) {
    expect(parts).toContain(ext);
  }
});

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
