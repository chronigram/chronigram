import { z } from "zod";

import {
  GifContentRatingSchema,
  GifSearchProviderSchema,
  MAX_GIF_SEARCH_QUERY_LENGTH
} from "@/shared/gifs";

export {
  ResolveGifBodySchema,
  TestGifKeyBodySchema,
  UpdateGifSettingsBodySchema
} from "@/shared/gifs";
export type {
  ResolveGifBody,
  TestGifKeyBody,
  UpdateGifSettingsBody
} from "@/shared/gifs";

export const ResolveGifResponseSchema = z.object({ url: z.url() });
export type ResolveGifResponse = z.infer<typeof ResolveGifResponseSchema>;

export const GifPickerConfigResponseSchema = z.object({
  enabled: z.boolean(),
  provider: GifSearchProviderSchema.nullable()
});
export type GifPickerConfigResponse = z.infer<
  typeof GifPickerConfigResponseSchema
>;

const GifPickerRenditionSchema = z.object({
  url: z.url(),
  width: z.number().int().positive(),
  height: z.number().int().positive()
});
export type GifPickerRendition = z.infer<typeof GifPickerRenditionSchema>;

const GifPickerItemSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  preview: GifPickerRenditionSchema,
  media: GifPickerRenditionSchema
});
export type GifPickerItem = z.infer<typeof GifPickerItemSchema>;

export const GifPickerPageResponseSchema = z.object({
  items: z.array(GifPickerItemSchema),
  nextCursor: z.string().nullable()
});
export type GifPickerPageResponse = z.infer<typeof GifPickerPageResponseSchema>;

const GifCursorSchema = z
  .string()
  .trim()
  .regex(/^\d{1,6}$/)
  .optional();

export const GifTrendingQuerySchema = z
  .object({
    cursor: GifCursorSchema
  })
  .strict();

export const GifSearchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(MAX_GIF_SEARCH_QUERY_LENGTH),
    cursor: GifCursorSchema
  })
  .strict();

export const AdminGifSettingsResponseSchema = z.object({
  enabled: z.boolean(),
  provider: GifSearchProviderSchema,
  contentRating: GifContentRatingSchema,
  hasKlipyApiKey: z.boolean(),
  klipyApiKeyHint: z.string().nullable(),
  hasGiphyApiKey: z.boolean(),
  giphyApiKeyHint: z.string().nullable()
});
export type AdminGifSettingsResponse = z.infer<
  typeof AdminGifSettingsResponseSchema
>;

export const TestGifKeyResponseSchema = z.object({ ok: z.literal(true) });
