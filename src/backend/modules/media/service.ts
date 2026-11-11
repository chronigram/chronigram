import { and, eq, inArray, or, sql } from "drizzle-orm";
import { rm } from "node:fs/promises";

import { media, type Media, type MediaVariants } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { badRequest, payloadTooLarge } from "@/backend/lib/errors";
import { storage, type Storage } from "@/backend/lib/storage/storage";
import {
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE
} from "@/shared/media";

import { detectAnimatedImage } from "./animation";
import {
  MAX_IMAGE_MEGAPIXELS,
  MAX_PIXELS,
  VARIANTS,
  type AcceptedImageType
} from "./constants";
import { extForMime, type MediaView } from "./model";
import {
  readVideoFacts,
  streamToFileWithLimit,
  validateVideoFacts,
  type ValidatedVideoFacts
} from "./video";

type UploadInput = {
  file: Blob;
  mimeType: AcceptedImageType;
};

type UploadDependencies = {
  storage?: Storage;
};

// Shard by the ID prefix to avoid large flat directories.
function storageKey(id: string, name: string): string {
  const shard = id.slice(0, 2);
  return `${shard}/${name}`;
}

export async function uploadMedia(
  uploaderId: string,
  input: UploadInput,
  dependencies: UploadDependencies = {}
): Promise<MediaView> {
  const { file, mimeType } = input;
  const mediaStorage = dependencies.storage ?? storage;

  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const isAnimated = detectAnimatedImage(fileBytes);

  // Bun.Image does no work until a terminal is awaited.
  const img = new Bun.Image(file, { maxPixels: MAX_PIXELS, autoOrient: true });

  // Metadata is the cheapest terminal and surfaces invalid input first.
  let meta;
  try {
    meta = await img.metadata();
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("maxPixels")) {
      throw badRequest(
        `Image is too large — the maximum is about ${MAX_IMAGE_MEGAPIXELS} megapixels. Resize or crop it and try again.`
      );
    }
    if (message.includes("format not supported")) {
      throw badRequest(
        `This server can't decode ${mimeType} images — try a JPEG, PNG, GIF, or WebP.`
      );
    }
    throw badRequest(
      `Unsupported or corrupt image: ${message || "decode failed"}`
    );
  }

  const id = crypto.randomUUID();
  const ext = extForMime(mimeType);
  const originalKey = storageKey(id, `${id}.${ext}`);
  const variants: MediaVariants | null = isAnimated
    ? null
    : {
        thumb: storageKey(id, `${id}-thumb.webp`),
        small: storageKey(id, `${id}-small.webp`)
      };
  let placeholder: string | null = null;
  const writtenKeys: string[] = [];

  try {
    await mediaStorage.put(originalKey, file, mimeType);
    writtenKeys.push(originalKey);

    if (variants) {
      await storeVariant(
        mediaStorage,
        img,
        variants.thumb,
        VARIANTS.thumb.edge,
        VARIANTS.thumb.quality
      );
      writtenKeys.push(variants.thumb);

      await storeVariant(
        mediaStorage,
        img,
        variants.small,
        VARIANTS.small.edge,
        VARIANTS.small.quality
      );
      writtenKeys.push(variants.small);

      // placeholder() uses the source, preserving its aspect ratio and colour.
      placeholder = await img.placeholder();
    }

    const row = db
      .insert(media)
      .values({
        id,
        uploaderId,
        path: originalKey,
        mimeType,
        sizeBytes: file.size,
        width: meta.width,
        height: meta.height,
        kind: "image",
        animated: isAnimated,
        variants,
        placeholder
      })
      .returning()
      .get();

    return toMediaView(row);
  } catch (error) {
    await Promise.allSettled(
      writtenKeys.reverse().map(key => mediaStorage.delete(key))
    );
    throw error;
  }
}

export async function uploadVideoMedia(
  uploaderId: string,
  stream: ReadableStream<Uint8Array>,
  contentLength: number | null,
  dependencies: UploadDependencies = {}
): Promise<MediaView> {
  if (
    contentLength !== null &&
    !Number.isNaN(contentLength) &&
    contentLength > MAX_VIDEO_SIZE_BYTES
  ) {
    throw payloadTooLarge(VIDEO_PAYLOAD_TOO_LARGE_MESSAGE);
  }

  const mediaStorage = dependencies.storage ?? storage;
  const id = crypto.randomUUID();
  const tempPath = mediaStorage.getTempPath(id);

  const bytesWritten = await streamToFileWithLimit(
    stream,
    tempPath,
    MAX_VIDEO_SIZE_BYTES
  );

  let facts: ValidatedVideoFacts;
  try {
    const rawFacts = await readVideoFacts(tempPath);
    facts = validateVideoFacts(rawFacts);
  } catch (err) {
    await rm(tempPath, { force: true });
    throw err;
  }

  const originalKey = storageKey(id, `${id}.${facts.ext}`);
  try {
    await mediaStorage.moveFromTemp(tempPath, originalKey);
  } catch (err) {
    await rm(tempPath, { force: true });
    throw err;
  }

  try {
    const row = db
      .insert(media)
      .values({
        id,
        uploaderId,
        path: originalKey,
        mimeType: facts.mimeType,
        sizeBytes: bytesWritten,
        width: facts.width,
        height: facts.height,
        kind: "video",
        durationMs: facts.durationMs,
        codec: facts.codec,
        rotation: facts.rotation,
        animated: false,
        variants: null,
        placeholder: null
      })
      .returning()
      .get();

    return toMediaView(row);
  } catch (err) {
    await mediaStorage.delete(originalKey);
    throw err;
  }
}

async function storeVariant(
  mediaStorage: Storage,
  img: Bun.Image,
  key: string,
  edge: number,
  quality: number
): Promise<void> {
  // WebP is cross-platform; Bun rejects AVIF/HEIC encoding on Linux.
  const bytes = await img
    .resize(edge, edge, { fit: "inside" })
    .webp({ quality })
    .bytes();
  await mediaStorage.put(key, bytes, "image/webp");
}

export function toMediaView(row: Media): MediaView {
  return {
    id: row.id,
    path: row.path,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    kind: row.kind,
    durationMs: row.durationMs,
    codec: row.codec,
    rotation: row.rotation,
    animated: Boolean(row.animated),
    variants: row.variants,
    placeholder: row.placeholder,
    createdAt: row.createdAt.toISOString()
  };
}

// Module reads expose serialized views, never Drizzle rows.
export function getMediaView(mediaId: string): MediaView | null {
  const row = db.select().from(media).where(eq(media.id, mediaId)).get();
  return row ? toMediaView(row) : null;
}

export function getMediaViews(mediaIds: string[]): Map<string, MediaView> {
  const unique = [...new Set(mediaIds)];
  if (unique.length === 0) return new Map();
  const rows = db.select().from(media).where(inArray(media.id, unique)).all();
  return new Map(rows.map(row => [row.id, toMediaView(row)]));
}

export function findOwnedMediaView(
  mediaId: string,
  ownerId: string
): MediaView | null {
  const row = db
    .select()
    .from(media)
    .where(and(eq(media.id, mediaId), eq(media.uploaderId, ownerId)))
    .get();
  return row ? toMediaView(row) : null;
}

export function findMediaViewByStorageKey(key: string): MediaView | null {
  const row = db
    .select()
    .from(media)
    .where(
      or(
        eq(media.path, key),
        sql`json_extract(${media.variants}, '$.thumb') = ${key}`,
        sql`json_extract(${media.variants}, '$.small') = ${key}`
      )
    )
    .get();
  return row ? toMediaView(row) : null;
}
