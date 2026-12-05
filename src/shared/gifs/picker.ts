import { z } from "zod";

import type { GifContentRating, GifSearchProvider } from "./types";

export const GIF_SEARCH_PROVIDERS_LIST = [
  "klipy",
  "giphy"
] as const satisfies readonly GifSearchProvider[];

export const GifSearchProviderSchema = z.enum(GIF_SEARCH_PROVIDERS_LIST);

export const GIF_CONTENT_RATINGS = [
  "g",
  "pg",
  "pg-13",
  "off"
] as const satisfies readonly GifContentRating[];

export const GifContentRatingSchema = z.enum(GIF_CONTENT_RATINGS);

export const GIF_SEARCH_PLACEHOLDERS: Record<GifSearchProvider, string> = {
  klipy: "Search KLIPY",
  giphy: "Search GIPHY"
};

export const GIF_PICKER_PAGE_SIZE = 24;
export const MAX_GIF_SEARCH_QUERY_LENGTH = 100;

export const UpdateGifSettingsBodySchema = z
  .object({
    enabled: z.boolean(),
    provider: GifSearchProviderSchema,
    contentRating: GifContentRatingSchema,
    klipyApiKey: z.string().trim().max(512).optional(),
    giphyApiKey: z.string().trim().max(512).optional(),
    clearKlipyApiKey: z.boolean().optional(),
    clearGiphyApiKey: z.boolean().optional()
  })
  .strict();
export type UpdateGifSettingsBody = z.infer<typeof UpdateGifSettingsBodySchema>;

export const TestGifKeyBodySchema = z
  .object({
    provider: GifSearchProviderSchema,
    apiKey: z.string().trim().min(1).max(512).optional(),
    contentRating: GifContentRatingSchema.optional()
  })
  .strict();
export type TestGifKeyBody = z.infer<typeof TestGifKeyBodySchema>;
