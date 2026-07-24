import { and, eq, or, sql } from "drizzle-orm";

import { media, type Media, type MediaVariants } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { badRequest } from "@/backend/lib/errors";
import { storage } from "@/backend/lib/storage/storage";

import { extForMime, type AcceptedImageType, type MediaView } from "./model";

// Decompression-bomb guard. The check runs at decode, before any pixel buffer is allocated.
const MAX_PIXELS = 4096 * 4096;

// Generated on every upload.
const VARIANTS = {
  thumb: { edge: 300, quality: 80 },
  small: { edge: 800, quality: 82 }
} as const;

export type UploadInput = {
  file: Blob;
  mimeType: AcceptedImageType;
};

// Build a sharded storage key: first 2 hex chars of the id form the shard dir,
// keeping any single directory from going flat with tens of thousands of files.
function storageKey(id: string, name: string): string {
  const shard = id.slice(0, 2);
  return `${shard}/${name}`;
}

// Upload → decode → store original + WebP variants + placeholder → row.
export async function uploadMedia(
  uploaderId: string,
  input: UploadInput
): Promise<MediaView> {
  const { file, mimeType } = input;

  // The constructor only records settings; decode runs when a terminal
  // (.metadata/.bytes/.placeholder) is awaited.
  const img = new Bun.Image(file, { maxPixels: MAX_PIXELS, autoOrient: true });

  // Cheaper than any pixel work; also the decode failure point for bad input.
  let meta;
  try {
    meta = await img.metadata();
  } catch (err) {
    throw badRequest(
      `Unsupported or corrupt image: ${(err as Error).message ?? "decode failed"}`
    );
  }

  const id = crypto.randomUUID();
  const ext = extForMime(mimeType);
  const originalKey = storageKey(id, `${id}.${ext}`);

  await storage.put(originalKey, file, mimeType);

  const variants: MediaVariants = {
    thumb: storageKey(id, `${id}-thumb.webp`),
    small: storageKey(id, `${id}-small.webp`)
  };
  await storeVariant(
    img,
    variants.thumb,
    VARIANTS.thumb.edge,
    VARIANTS.thumb.quality
  );
  await storeVariant(
    img,
    variants.small,
    VARIANTS.small.edge,
    VARIANTS.small.quality
  );

  // ThumbHash placeholder of the *source* — transforms are ignored, so the
  // aspect ratio and average colour are correct.
  const placeholder = await img.placeholder();

  const sizeBytes = file.size;

  const row = db
    .insert(media)
    .values({
      id,
      uploaderId,
      path: originalKey,
      mimeType,
      sizeBytes,
      width: meta.width,
      height: meta.height,
      variants,
      placeholder
    })
    .returning()
    .get();

  return toMediaView(row);
}

async function storeVariant(
  img: Bun.Image,
  key: string,
  edge: number,
  quality: number
): Promise<void> {
  // WebP is byte-identical across platforms; AVIF/HEIC encode reject with
  // ERR_IMAGE_FORMAT_UNSUPPORTED on Linux. If a future path targets .avif(),
  // catch that and fall back to .webp().
  const bytes = await img
    .resize(edge, edge, { fit: "inside" })
    .webp({ quality })
    .bytes();
  await storage.put(key, bytes, "image/webp");
}

function toMediaView(row: Media): MediaView {
  return {
    id: row.id,
    path: row.path,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    variants: row.variants,
    placeholder: row.placeholder,
    createdAt: row.createdAt.toISOString()
  };
}

// Public reads return serialized views, never Drizzle rows.
export function getMediaView(mediaId: string): MediaView | null {
  const row = db.select().from(media).where(eq(media.id, mediaId)).get();
  return row ? toMediaView(row) : null;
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

// Keyed by extension so the Storage driver stays MIME-agnostic; the serve
// route resolves content-type here.
const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif"
};

export function contentTypeForKey(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}
