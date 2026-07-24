import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { notFound } from "@/backend/lib/errors";
import { storage } from "@/backend/lib/storage/storage";

import {
  MediaSchema,
  ServeParamsSchema,
  UploadBodySchema,
  type AcceptedImageType
} from "./model";
import {
  contentTypeForKey,
  findMediaViewByStorageKey,
  uploadMedia
} from "./service";

//   POST /api/media          → multipart upload → image pipeline
//   GET  /media/:shard/:name → stream a stored object (original or variant)

// Serving lives outside /api (raw bytes, not JSON).
export const mediaModule = new Elysia({ prefix: "/media" }).use(authMacro).post(
  "/",
  async ({ session, body, status }) => {
    const media = await uploadMedia(session.user.id, {
      file: body.file,
      mimeType: body.file.type as AcceptedImageType
    });
    return status(201, media);
  },
  {
    auth: true,
    body: UploadBodySchema,
    response: { 201: MediaSchema }
  }
);

// mediaServeModule: top-level (not under /api) — raw bytes, not JSON.
export const mediaServeModule = new Elysia().use(authMacro).get(
  "/media/:shard/:name",
  async ({ params }) => {
    const key = `${params.shard}/${params.name}`;
    if (!findMediaViewByStorageKey(key)) throw notFound("Media not found");

    const file = await storage.get(key);
    if (!file) throw notFound("Media not found");

    const contentType = contentTypeForKey(key);
    // Bun.serve() auto-derives an ETag from the BunFile and answers
    // If-None-Match with 304. Keys are never overwritten, so a year-long
    // immutable cache is safe.
    return new Response(file, {
      headers: {
        "content-type": contentType,
        "cache-control": "public, max-age=31536000, immutable"
      }
    });
  },
  {
    auth: true,
    params: ServeParamsSchema
  }
);
