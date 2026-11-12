import { z } from "zod";

import { MEDIA_KINDS, MEDIA_VARIANTS, type MediaVariant } from "@/shared/media";

import {
  ACCEPTED_IMAGE_TYPES,
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_SIZE_BYTES,
  type AcceptedImageType
} from "./constants";

const EXT_BY_MIME: Record<AcceptedImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif"
};

export function extForMime(mime: AcceptedImageType): string {
  return EXT_BY_MIME[mime];
}

const variantsSchema = z.object(
  Object.fromEntries(
    MEDIA_VARIANTS.map(v => [v, z.string()] as const)
  ) as Record<MediaVariant, z.ZodString>
);

export const MediaSchema = z.object({
  id: z.string(),
  path: z.string(),
  mimeType: z.string(),
  sizeBytes: z.int(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  kind: z.enum(MEDIA_KINDS),
  durationMs: z.int().nullable(),
  codec: z.string().nullable(),
  rotation: z.int().nullable(),
  animated: z.boolean(),
  variants: variantsSchema.nullable(),
  placeholder: z.string().nullable(),
  createdAt: z.string()
});
export type MediaView = z.infer<typeof MediaSchema>;

export const VariantSchema = variantsSchema;
export type Variants = z.infer<typeof variantsSchema>;

export const ServeParamsSchema = z
  .object({
    shard: z.string().regex(/^[0-9a-f]{2}$/),
    name: z.string().regex(/^[0-9A-Za-z._-]+$/)
  })
  .strict();
export type ServeParams = z.infer<typeof ServeParamsSchema>;

export const UploadBodySchema = z
  .object({
    expectedUploaderId: z.string(),
    file: z
      .file(IMAGE_FILE_MESSAGE)
      .mime([...ACCEPTED_IMAGE_TYPES], IMAGE_FILE_MESSAGE)
      .max(MAX_IMAGE_SIZE_BYTES, IMAGE_FILE_MESSAGE)
  })
  .strict();
export type UploadBody = z.infer<typeof UploadBodySchema>;

export const PosterParamsSchema = z
  .object({
    id: z.string().min(1)
  })
  .strict();

export const PosterBodySchema = z
  .object({
    file: z
      .file(IMAGE_FILE_MESSAGE)
      .mime([...ACCEPTED_IMAGE_TYPES], IMAGE_FILE_MESSAGE)
      .max(MAX_IMAGE_SIZE_BYTES, IMAGE_FILE_MESSAGE)
  })
  .strict();

export const MediaCapabilitiesSchema = z.object({
  decodableImageTypes: z.array(z.enum(ACCEPTED_IMAGE_TYPES))
});
export type MediaCapabilities = z.infer<typeof MediaCapabilitiesSchema>;

export type MediaCleanupCandidate = {
  mediaId: string;
  objectKeys: string[];
};

export type MediaCleanupResult = {
  processed: number;
  completed: number;
  retried: number;
  cancelled: number;
};
