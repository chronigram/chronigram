import { expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import path from "node:path";

import { media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { getLogger } from "@/backend/lib/logger";
import { LocalStorage } from "@/backend/lib/storage/local";
import type { Storage, StorageObject } from "@/backend/lib/storage/storage";
import {
  animatedGifBlob,
  animatedWebpBlob,
  bootstrapAdminId,
  onePixelGifBlob,
  onePixelPngBlob,
  oversizedDimensionsPngBlob
} from "@/backend/tests/helpers";

import {
  findMediaViewByStorageKey,
  findOwnedMediaView,
  getMediaView,
  uploadMedia,
  uploadVideoMedia
} from "./service";

// Same STORAGE_LOCAL_DIR the service singleton resolved to.
const storage = new LocalStorage();

const uploaderId = bootstrapAdminId();

class TrackingStorage implements Storage {
  readonly objects = new Map<string, Blob>();
  readonly deleted: string[] = [];
  private writes = 0;

  constructor(private readonly failAtWrite?: number) {}

  async put(
    key: string,
    data: Blob | NodeJS.TypedArray | ArrayBuffer,
    mime: string
  ): Promise<void> {
    this.writes++;
    if (this.writes === this.failAtWrite) {
      throw new Error("injected storage failure");
    }
    this.objects.set(
      key,
      data instanceof Blob ? data : new Blob([], { type: mime })
    );
  }

  async get(key: string): Promise<StorageObject | null> {
    const body = this.objects.get(key);
    return body ? { body, etag: `"${key}"` } : null;
  }

  async delete(key: string): Promise<void> {
    this.deleted.push(key);
    this.objects.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    return this.objects.has(key);
  }

  getTempDir(): string {
    return "/tmp";
  }

  getTempPath(filename: string): string {
    return `/tmp/${filename}`;
  }

  async moveFromTemp(tempPath: string, destKey: string): Promise<void> {
    const file = Bun.file(tempPath);
    const bytes = await file.arrayBuffer();
    this.objects.set(destKey, new Blob([bytes]));
    const { rm } = await import("node:fs/promises");
    await rm(tempPath, { force: true });
  }
}

test("uploadMedia writes the original + two WebP variants and a media row", async () => {
  const result = await uploadMedia(uploaderId, {
    file: onePixelPngBlob(),
    mimeType: "image/png"
  });

  try {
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
    const thumbObject = await storage.get(result.variants!.thumb);
    const thumbBytes = new Uint8Array(
      await new Response(thumbObject!.body).arrayBuffer()
    );
    expect(String.fromCharCode(...thumbBytes.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...thumbBytes.slice(8, 12))).toBe("WEBP");

    const row = db.select().from(media).where(eq(media.id, result.id)).get();
    expect(row).toBeDefined();
    expect(row!.path).toBe(result.path);
    expect(row!.variants).toEqual(result.variants);
    expect(row!.placeholder).toBe(result.placeholder);
    expect(row!.uploaderId).toBe(uploaderId);
  } finally {
    db.delete(media).where(eq(media.id, result.id)).run();
    await Promise.all([
      storage.delete(result.path),
      storage.delete(result.variants!.thumb),
      storage.delete(result.variants!.small)
    ]);
  }
});

test("uploadMedia rejects a non-image payload with badRequest", async () => {
  const file = new Blob([new TextEncoder().encode("definitely not an image")], {
    type: "image/png"
  });

  expect(
    uploadMedia(uploaderId, { file, mimeType: "image/png" })
  ).rejects.toThrow(/Unsupported or corrupt image/);
});

test("uploadMedia rejects an unsupported format with a friendly message", async () => {
  const OriginalImage = Bun.Image;
  try {
    // @ts-expect-error mocking for test
    Bun.Image = class MockImage {
      metadata() {
        return Promise.reject(
          new Error(
            "Image: format not supported on this machine (HEIC/AVIF/TIFF require the OS codec)"
          )
        );
      }
    };

    const file = new Blob([new Uint8Array([0, 1, 2])], { type: "image/avif" });
    await expect(
      uploadMedia(uploaderId, { file, mimeType: "image/avif" })
    ).rejects.toThrow(
      "This server can't decode image/avif images. Try a JPEG, PNG, GIF, or WebP."
    );
  } finally {
    Bun.Image = OriginalImage;
  }
});

test("uploadMedia rejects an image over the pixel cap with a megapixel hint", async () => {
  await expect(
    uploadMedia(uploaderId, {
      file: oversizedDimensionsPngBlob(),
      mimeType: "image/png"
    })
  ).rejects.toThrow(/megapixels/);
});

test("uploadMedia removes written objects when a later storage write fails", async () => {
  const failingStorage = new TrackingStorage(3);

  await expect(
    uploadMedia(
      uploaderId,
      { file: onePixelPngBlob(), mimeType: "image/png" },
      { storage: failingStorage }
    )
  ).rejects.toThrow("injected storage failure");

  expect(failingStorage.objects.size).toBe(0);
  expect(failingStorage.deleted).toHaveLength(2);
});

test("uploadMedia removes every object when database insertion fails", async () => {
  const trackingStorage = new TrackingStorage();

  await expect(
    uploadMedia(
      crypto.randomUUID(),
      { file: onePixelPngBlob(), mimeType: "image/png" },
      { storage: trackingStorage }
    )
  ).rejects.toThrow();

  expect(trackingStorage.objects.size).toBe(0);
  expect(trackingStorage.deleted).toHaveLength(3);
});

test("uploadMedia logs a warning when a rollback delete fails", async () => {
  const failingStorage = new TrackingStorage(3);
  failingStorage.delete = async (key: string) => {
    throw new Error(`delete failed: ${key}`);
  };
  const log = getLogger(["app", "media"]);
  const warnings: Array<{
    message: unknown;
    properties?: Record<string, unknown>;
  }> = [];
  const spy = spyOn(log, "warn").mockImplementation(((
    message: unknown,
    properties?: Record<string, unknown>
  ) => {
    warnings.push({ message, properties });
  }) as typeof log.warn);

  try {
    await expect(
      uploadMedia(
        uploaderId,
        { file: onePixelPngBlob(), mimeType: "image/png" },
        { storage: failingStorage }
      )
    ).rejects.toThrow("injected storage failure");

    expect(warnings).toHaveLength(2);
    for (const warning of warnings) {
      expect(warning.message).toBe("failed to delete rolled-back media object");
      expect(warning.properties?.key).toBeString();
      expect(warning.properties?.err).toBeInstanceOf(Error);
      expect(warning.properties).not.toHaveProperty("error");
    }
  } finally {
    spy.mockRestore();
  }
});

test("uploadVideoMedia logs a warning when a rollback delete fails", async () => {
  const failingStorage = new TrackingStorage();
  const rollbackError = new Error("rollback delete failed");
  failingStorage.delete = async () => {
    throw rollbackError;
  };
  const file = Bun.file(path.join(import.meta.dir, "fixtures/video/h264.mp4"));
  const log = getLogger(["app", "media"]);
  const warnings: Array<{
    message: unknown;
    properties?: Record<string, unknown>;
  }> = [];
  const spy = spyOn(log, "warn").mockImplementation(((
    message: unknown,
    properties?: Record<string, unknown>
  ) => {
    warnings.push({ message, properties });
  }) as typeof log.warn);

  try {
    let thrown: unknown;
    try {
      await uploadVideoMedia(crypto.randomUUID(), file.stream(), file.size, {
        storage: failingStorage
      });
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).not.toContain("rollback delete failed");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toBe(
      "failed to delete rolled-back media object"
    );
    expect(warnings[0]?.properties?.key).toBeString();
    expect(warnings[0]?.properties?.err).toBe(rollbackError);
    expect(warnings[0]?.properties).not.toHaveProperty("error");
  } finally {
    spy.mockRestore();
  }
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

test("static GIF upload generates variants and placeholder with animated: false", async () => {
  const trackingStorage = new TrackingStorage();
  const result = await uploadMedia(
    uploaderId,
    { file: onePixelGifBlob(), mimeType: "image/gif" },
    { storage: trackingStorage }
  );

  try {
    expect(result.animated).toBe(false);
    expect(result.variants).not.toBeNull();
    expect(result.variants?.thumb).toBeString();
    expect(result.variants?.small).toBeString();
    expect(result.placeholder).toBeString();
    expect(trackingStorage.objects.size).toBe(3); // original + thumb + small
  } finally {
    db.delete(media).where(eq(media.id, result.id)).run();
  }
});

test("animated GIF upload skips variants and placeholder with animated: true", async () => {
  const trackingStorage = new TrackingStorage();
  const result = await uploadMedia(
    uploaderId,
    { file: animatedGifBlob(), mimeType: "image/gif" },
    { storage: trackingStorage }
  );

  try {
    expect(result.animated).toBe(true);
    expect(result.variants).toBeNull();
    expect(result.placeholder).toBeNull();
    expect(trackingStorage.objects.size).toBe(1); // original only
  } finally {
    db.delete(media).where(eq(media.id, result.id)).run();
  }
});

test("animated WebP upload skips variants and placeholder with animated: true without decoding errors", async () => {
  const trackingStorage = new TrackingStorage();
  const result = await uploadMedia(
    uploaderId,
    { file: animatedWebpBlob(), mimeType: "image/webp" },
    { storage: trackingStorage }
  );

  try {
    expect(result.animated).toBe(true);
    expect(result.variants).toBeNull();
    expect(result.placeholder).toBeNull();
    expect(trackingStorage.objects.size).toBe(1); // original only
  } finally {
    db.delete(media).where(eq(media.id, result.id)).run();
  }
});

test("mislabeled animated WebP (declared image/png) is detected as animated and skips variants", async () => {
  const trackingStorage = new TrackingStorage();
  const file = new Blob([await animatedWebpBlob().arrayBuffer()], {
    type: "image/png"
  });
  const result = await uploadMedia(
    uploaderId,
    { file, mimeType: "image/png" },
    { storage: trackingStorage }
  );

  try {
    expect(result.animated).toBe(true);
    expect(result.variants).toBeNull();
    expect(result.placeholder).toBeNull();
    expect(result.mimeType).toBe("image/png");
    expect(result.path).toMatch(/\.png$/);
    expect(trackingStorage.objects.size).toBe(1); // original only
  } finally {
    db.delete(media).where(eq(media.id, result.id)).run();
  }
});
