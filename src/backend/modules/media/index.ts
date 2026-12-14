import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { AppError, notFound, unsupportedMedia } from "@/backend/lib/errors";
import { storage } from "@/backend/lib/storage/storage";
import { ErrorCode } from "@/shared/errors";
import { VIDEO_FILE_MESSAGE } from "@/shared/media";

import { getDecodableImageTypes } from "./capabilities";
import { MEDIA_CACHE_CONTROL, type AcceptedImageType } from "./constants";
import {
  MediaCapabilitiesSchema,
  MediaSchema,
  PosterBodySchema,
  PosterParamsSchema,
  ServeParamsSchema,
  UploadBodySchema
} from "./model";
import {
  attachVideoPoster,
  findMediaViewByStorageKey,
  uploadMedia,
  uploadVideoMedia
} from "./service";

//   GET  /api/media/capabilities → probed decodable image formats
//   POST /api/media              → multipart upload → image pipeline
//   POST /api/media/video        → raw binary stream → video ingest
//   POST /api/media/:id/poster   → multipart upload → poster variants
//   GET  /media/:shard/:name     → stream a stored object (original or variant)

// Serving lives outside /api (raw bytes, not JSON).
export const mediaModule = new Elysia({ prefix: "/media" })
  .use(authMacro)
  .get(
    "/capabilities",
    () => ({
      decodableImageTypes: getDecodableImageTypes()
    }),
    {
      auth: true,
      response: { 200: MediaCapabilitiesSchema }
    }
  )
  .post(
    "/",
    async ({ session, body, status }) => {
      if (body.expectedUploaderId !== session.user.id) {
        throw new AppError(
          409,
          ErrorCode.UPLOAD_OWNER_MISMATCH,
          "Not uploaded. Your session changed"
        );
      }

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
  )
  .post(
    "/video",
    async ({ session, request, status }) => {
      const contentLengthHeader = request.headers.get("content-length");
      const contentLength = contentLengthHeader
        ? Number(contentLengthHeader)
        : null;

      if (!request.body) {
        throw unsupportedMedia(VIDEO_FILE_MESSAGE);
      }

      const media = await uploadVideoMedia(
        session.user.id,
        request.body,
        contentLength
      );
      return status(201, media);
    },
    {
      auth: true,
      response: { 201: MediaSchema }
    }
  )
  .post(
    "/:id/poster",
    async ({ session, params, body, status }) => {
      const media = await attachVideoPoster(params.id, session.user.id, {
        file: body.file,
        mimeType: body.file.type as AcceptedImageType
      });
      return status(200, media);
    },
    {
      auth: true,
      params: PosterParamsSchema,
      body: PosterBodySchema,
      response: { 200: MediaSchema }
    }
  );

// mediaServeModule: top-level (not under /api), raw bytes, not JSON.
export const mediaServeModule = new Elysia().use(authMacro).get(
  "/media/:shard/:name",
  async ({ params, request, set }) => {
    const key = `${params.shard}/${params.name}`;
    const media = findMediaViewByStorageKey(key);
    if (!media) throw notFound("Media not found");

    const object = await storage.get(key);
    if (!object) throw notFound("Media not found");

    const contentType =
      object.contentType ??
      (key === media.path ? media.mimeType : "image/webp");
    const headers = {
      "content-type": contentType,
      "cache-control": MEDIA_CACHE_CONTROL,
      "x-content-type-options": "nosniff",
      etag: object.etag
    };

    if (etagMatches(request.headers.get("if-none-match"), object.etag)) {
      return new Response(null, { status: 304, headers });
    }

    // Return Blob directly to keep 206 Range slicing (elysiajs/elysia#1868).
    if (object.body instanceof Blob) {
      Object.assign(set.headers, headers);
      return object.body;
    }

    return new Response(object.body, { headers });
  },
  {
    auth: true,
    params: ServeParamsSchema
  }
);

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;

  const weakValue = (value: string): string => value.trim().replace(/^W\//, "");
  return ifNoneMatch
    .split(",")
    .some(
      candidate =>
        candidate.trim() === "*" || weakValue(candidate) === weakValue(etag)
    );
}
