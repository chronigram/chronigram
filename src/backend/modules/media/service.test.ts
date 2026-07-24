import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { LocalStorage } from "@/backend/lib/storage/local";
import { bootstrapAdminId } from "@/backend/tests/helpers";

import {
  findMediaViewByStorageKey,
  findOwnedMediaView,
  getMediaView,
  uploadMedia
} from "./service";

// Round-trip an upload through the real local Storage driver and the media pipeline.

// Smallest input Bun.Image will decode (avoids a binary fixture).
function onePixelPng(): Blob {
  const base64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  return new Blob([Buffer.from(base64, "base64")], { type: "image/png" });
}

// Same STORAGE_LOCAL_DIR the service singleton resolved to.
const storage = new LocalStorage();

const uploaderId = bootstrapAdminId();

afterAll(() => {
  // The user row is owned by the seed, not cleaned here.
  db.delete(media).where(eq(media.uploaderId, uploaderId)).run();
});

test("uploadMedia writes the original + two WebP variants and a media row", async () => {
  const result = await uploadMedia(uploaderId, {
    file: onePixelPng(),
    mimeType: "image/png"
  });

  expect(result.mimeType).toBe("image/png");
  expect(result.width).toBe(1);
  expect(result.height).toBe(1);
  expect(result.placeholder).toMatch(/^data:image\/png;base64,/);
  expect(result.variants).not.toBeNull();
  expect(result.variants?.thumb).toMatch(/-thumb\.webp$/);
  expect(result.variants?.small).toMatch(/-small\.webp$/);

  expect(await storage.exists(result.path)).toBe(true);
  expect(await storage.exists(result.variants!.thumb)).toBe(true);
  expect(await storage.exists(result.variants!.small)).toBe(true);

  // Magic bytes: RIFF....WEBP
  const thumbBytes = await (await storage.get(result.variants!.thumb))!.bytes();
  expect(String.fromCharCode(...thumbBytes.slice(0, 4))).toBe("RIFF");
  expect(String.fromCharCode(...thumbBytes.slice(8, 12))).toBe("WEBP");

  const row = db.select().from(media).where(eq(media.id, result.id)).get();
  expect(row).toBeDefined();
  expect(row!.path).toBe(result.path);
  expect(row!.variants).toEqual(result.variants);
  expect(row!.placeholder).toBe(result.placeholder);
  expect(row!.uploaderId).toBe(uploaderId);
});

test("uploadMedia rejects a non-image payload with badRequest", async () => {
  const file = new Blob([new TextEncoder().encode("definitely not an image")], {
    type: "image/png"
  });

  expect(
    uploadMedia(uploaderId, { file, mimeType: "image/png" })
  ).rejects.toThrow(/Unsupported or corrupt image/);
});

test("media read functions return serialized views and enforce ownership", () => {
  const id = crypto.randomUUID();
  const path = `ab/${id}.png`;
  const variants = {
    thumb: `ab/${id}-thumb.webp`,
    small: `ab/${id}-small.webp`
  };

  db.insert(media)
    .values({
      id,
      uploaderId,
      path,
      mimeType: "image/png",
      sizeBytes: 10,
      width: 1,
      height: 1,
      variants,
      placeholder: null
    })
    .run();

  try {
    const view = getMediaView(id);
    expect(view).toMatchObject({
      id,
      path,
      mimeType: "image/png",
      sizeBytes: 10,
      width: 1,
      height: 1,
      variants,
      placeholder: null
    });
    expect(view?.createdAt).toBeString();

    expect(findOwnedMediaView(id, uploaderId)?.id).toBe(id);
    expect(findOwnedMediaView(id, "not-the-owner")).toBeNull();
    expect(findMediaViewByStorageKey(path)?.id).toBe(id);
    expect(findMediaViewByStorageKey(variants.thumb)?.id).toBe(id);
    expect(findMediaViewByStorageKey(variants.small)?.id).toBe(id);
    expect(findMediaViewByStorageKey("ab/not-a-known-media-object.png")).toBe(
      null
    );
  } finally {
    db.delete(media).where(eq(media.id, id)).run();
  }
});
