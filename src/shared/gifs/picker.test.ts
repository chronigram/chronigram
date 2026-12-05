import { describe, expect, test } from "bun:test";

import {
  GIF_CONTENT_RATINGS,
  GIF_PICKER_PAGE_SIZE,
  GIF_SEARCH_PLACEHOLDERS,
  GIF_SEARCH_PROVIDERS_LIST,
  GifContentRatingSchema,
  GifSearchProviderSchema,
  MAX_GIF_SEARCH_QUERY_LENGTH,
  TestGifKeyBodySchema,
  UpdateGifSettingsBodySchema
} from "./picker";

const VALID_SETTINGS = {
  enabled: true,
  provider: "klipy",
  contentRating: "pg"
} as const;

describe("picker constants", () => {
  test("lists the two live search providers", () => {
    expect([...GIF_SEARCH_PROVIDERS_LIST]).toEqual(["klipy", "giphy"]);
    expect(GifSearchProviderSchema.options).toEqual(["klipy", "giphy"]);
  });

  test("lists every unified content rating", () => {
    expect([...GIF_CONTENT_RATINGS]).toEqual(["g", "pg", "pg-13", "off"]);
    expect(GifContentRatingSchema.options).toEqual(["g", "pg", "pg-13", "off"]);
  });

  test("has a provider-specific search placeholder", () => {
    expect(GIF_SEARCH_PLACEHOLDERS).toEqual({
      klipy: "Search KLIPY",
      giphy: "Search GIPHY"
    });
  });

  test("pins the picker page size and query limit", () => {
    expect(GIF_PICKER_PAGE_SIZE).toBe(24);
    expect(MAX_GIF_SEARCH_QUERY_LENGTH).toBe(100);
  });
});

describe("UpdateGifSettingsBodySchema", () => {
  test("accepts the minimal settings body", () => {
    expect(UpdateGifSettingsBodySchema.safeParse(VALID_SETTINGS).success).toBe(
      true
    );
  });

  test("accepts key replacements and clear flags", () => {
    const result = UpdateGifSettingsBodySchema.safeParse({
      ...VALID_SETTINGS,
      provider: "giphy",
      contentRating: "pg-13",
      klipyApiKey: "  klipy-key  ",
      giphyApiKey: "giphy-key",
      clearKlipyApiKey: false,
      clearGiphyApiKey: true
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.klipyApiKey).toBe("klipy-key");
    expect(result.data.clearGiphyApiKey).toBe(true);
  });

  test("rejects unknown providers, ratings, and missing fields", () => {
    for (const body of [
      { ...VALID_SETTINGS, provider: "tenor" },
      { ...VALID_SETTINGS, contentRating: "r" },
      { enabled: true, provider: "klipy" },
      { enabled: "yes", provider: "klipy", contentRating: "pg" }
    ]) {
      expect(UpdateGifSettingsBodySchema.safeParse(body).success).toBe(false);
    }
  });

  test("keeps empty keys representable for keep-existing semantics", () => {
    const result = UpdateGifSettingsBodySchema.safeParse({
      ...VALID_SETTINGS,
      klipyApiKey: "   "
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.klipyApiKey).toBe("");
  });

  test("rejects API keys above the provider limit", () => {
    expect(
      UpdateGifSettingsBodySchema.safeParse({
        ...VALID_SETTINGS,
        klipyApiKey: "k".repeat(513)
      }).success
    ).toBe(false);
  });

  test("rejects unknown fields", () => {
    for (const body of [
      { ...VALID_SETTINGS, extra: true },
      { ...VALID_SETTINGS, klipyKey: "typo" }
    ]) {
      expect(UpdateGifSettingsBodySchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("TestGifKeyBodySchema", () => {
  test("accepts a typed key or the saved key", () => {
    expect(
      TestGifKeyBodySchema.safeParse({ provider: "klipy", apiKey: "abc" })
        .success
    ).toBe(true);
    expect(TestGifKeyBodySchema.safeParse({ provider: "giphy" }).success).toBe(
      true
    );
  });

  test("rejects a blank typed key", () => {
    expect(
      TestGifKeyBodySchema.safeParse({ provider: "klipy", apiKey: "   " })
        .success
    ).toBe(false);
  });

  test("rejects unsupported providers and ratings", () => {
    expect(
      TestGifKeyBodySchema.safeParse({ provider: "tenor", apiKey: "abc" })
        .success
    ).toBe(false);
    expect(
      TestGifKeyBodySchema.safeParse({
        provider: "klipy",
        contentRating: "r"
      }).success
    ).toBe(false);
  });

  test("rejects unknown fields", () => {
    expect(
      TestGifKeyBodySchema.safeParse({
        provider: "klipy",
        apiKey: "abc",
        extra: true
      }).success
    ).toBe(false);
  });
});
