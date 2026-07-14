import { t, type Static } from "elysia";

// The route rejects anything outside this set before it reaches Bun.Image, so
// the service can assume a known-good container. (AVIF decode is Linux-unsupported
// but still listed — the route lets it through and the service surfaces the error.)
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif"
] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

// Mutable copy for Elysia's t.File({ type }), whose signature rejects `as const`
// readonly arrays. Kept in sync with ACCEPTED_IMAGE_TYPES.
export const ACCEPTED_IMAGE_TYPES_MUTABLE: string[] = [...ACCEPTED_IMAGE_TYPES];

// Enforced by the route's t.File() maxSize as bytes stream in — oversized
// uploads are rejected mid-flight, not after reading.
export const MAX_IMAGE_SIZE = "25m";

// For the original's storage key. Variants are always WebP.
const EXT_BY_MIME: Record<AcceptedImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif"
};

export function extForMime(mime: AcceptedImageType): string {
  return EXT_BY_MIME[mime];
}

const variantsSchema = t.Object({
  thumb: t.String(),
  small: t.String()
});

// The public-facing media row. Excludes uploaderId and internal bookkeeping —
// those surface through the posts/users APIs that reference media.
export const MediaSchema = t.Object({
  id: t.String(),
  path: t.String(),
  mimeType: t.String(),
  sizeBytes: t.Integer(),
  width: t.Union([t.Integer(), t.Null()]),
  height: t.Union([t.Integer(), t.Null()]),
  variants: t.Union([variantsSchema, t.Null()]),
  placeholder: t.Union([t.String(), t.Null()]),
  createdAt: t.String()
});
export type MediaResponse = Static<typeof MediaSchema>;

export const VariantSchema = variantsSchema;
export type Variants = Static<typeof variantsSchema>;

// GET /media/:shard/:name. The shard is the first 2 hex chars of the media id;
// the name is the rest of the storage key. Tight patterns prevent traversal.
export const ServeParamsSchema = t.Object({
  shard: t.String({ pattern: "^[0-9a-f]{2}$" }),
  name: t.String({ pattern: "^[0-9A-Za-z._-]+$" })
});
export type ServeParams = Static<typeof ServeParamsSchema>;

export const UploadBodySchema = t.Object({
  file: t.File({
    type: ACCEPTED_IMAGE_TYPES_MUTABLE,
    maxSize: MAX_IMAGE_SIZE,
    error: "File must be a JPEG, PNG, WebP, or AVIF image up to 25 MB"
  })
});
export type UploadBody = Static<typeof UploadBodySchema>;
