import { expect, test } from "bun:test";

import { decodeKeysetCursor, encodeKeysetCursor } from "./cursor";
import { AppError } from "./errors";

test("round-trips a keyset cursor", () => {
  const encoded = encodeKeysetCursor(
    new Date("2026-01-01T00:00:00Z"),
    "post-1"
  );
  expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(decodeKeysetCursor(encoded)).toEqual({ c: 1767225600, i: "post-1" });
});

test("rejects malformed cursors", () => {
  for (const raw of [
    "!!!",
    "not-base64url-json",
    "e30=",
    "eyJjIjoiYTIiLCJpIjoieCJ9"
  ]) {
    let thrown: unknown;
    try {
      decodeKeysetCursor(raw);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).status).toBe(400);
  }
});
