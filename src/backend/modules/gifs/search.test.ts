import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHmac } from "node:crypto";

import { gifPickerSettings } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { getLogger } from "@/backend/lib/logger";
import { mockFetch } from "@/backend/tests/mock-fetch";

import {
  GIF_CACHE_MAX_ENTRIES,
  GIF_SEARCH_TTL_MS,
  GIF_SETTINGS_ID,
  GIF_TRENDING_TTL_MS
} from "./constants";
import {
  clearGifSearchCache,
  getGifTrending,
  searchGifs,
  updateGifSettings
} from "./service";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

function klipyItem(id: number) {
  return {
    id,
    title: `GIF ${id}`,
    type: "gif",
    file: {
      sm: {
        webp: {
          url: `https://static.klipy.com/ii/${id}-sm.webp`,
          width: 220,
          height: 220,
          size: 500
        }
      },
      md: {
        gif: {
          url: `https://static.klipy.com/ii/${id}-md.gif`,
          width: 480,
          height: 480,
          size: 2_000
        }
      }
    }
  };
}

function klipyPage(items = [klipyItem(1)]) {
  return {
    result: true,
    data: { data: items, current_page: 1, per_page: 24, has_next: false }
  };
}

function giphyPage() {
  return {
    data: [
      {
        id: "AbCdEf1234",
        title: "Cat",
        images: {
          fixed_width: {
            url: "https://media.giphy.com/media/AbCdEf1234/200w.gif",
            webp: "https://media.giphy.com/media/AbCdEf1234/200w.webp",
            width: "200",
            height: "150"
          },
          downsized_medium: {
            url: "https://media.giphy.com/media/AbCdEf1234/200w.gif",
            width: "480",
            height: "270",
            size: "2000"
          }
        }
      }
    ],
    pagination: { total_count: 1, count: 1, offset: 0 }
  };
}

function seedSettings(
  overrides: Partial<typeof gifPickerSettings.$inferInsert> = {}
) {
  db.insert(gifPickerSettings)
    .values({
      id: GIF_SETTINGS_ID,
      enabled: true,
      provider: "klipy",
      klipyApiKey: "klipy-secret-1234",
      giphyApiKey: null,
      contentRating: "pg",
      ...overrides
    })
    .run();
}

async function expectAppError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error("expected the call to throw");
}

beforeEach(() => {
  db.delete(gifPickerSettings).run();
  clearGifSearchCache();
});

describe("getGifTrending", () => {
  test("returns the provider page and sends an opaque customer id", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    const page = await getGifTrending("user-42", null, { fetchImpl });

    const expectedCustomerId = createHmac(
      "sha256",
      process.env.BETTER_AUTH_SECRET ?? "chronigram"
    )
      .update("user-42")
      .digest("hex")
      .slice(0, 16);

    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get("customer_id")).toBe(expectedCustomerId);
    expect(calls[0]!.url).not.toContain("user-42");

    expect(page).toEqual({
      items: [
        {
          id: "1",
          title: "GIF 1",
          preview: {
            url: "https://static.klipy.com/ii/1-sm.webp",
            width: 220,
            height: 220
          },
          media: {
            url: "https://static.klipy.com/ii/1-md.gif",
            width: 480,
            height: 480
          }
        }
      ],
      nextCursor: null
    });
  });

  test("refuses to browse while the picker is disabled or unkeyed", async () => {
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const disabled = await expectAppError(
      getGifTrending("user-1", null, { fetchImpl })
    );
    expect(disabled.status).toBe(400);
    expect(disabled.body.message).toBe("GIF picker is not enabled");

    seedSettings({ klipyApiKey: null });
    const unkeyed = await expectAppError(
      getGifTrending("user-1", null, { fetchImpl })
    );
    expect(unkeyed.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test("serves Giphy when it is the active provider", async () => {
    seedSettings({ provider: "giphy", giphyApiKey: "giphy-secret-5678" });
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(giphyPage()));

    const page = await getGifTrending("user-1", null, { fetchImpl });

    const url = new URL(calls[0]!.url);
    expect(url.hostname).toBe("api.giphy.com");
    expect(url.searchParams.get("api_key")).toBe("giphy-secret-5678");
    expect(url.searchParams.get("rating")).toBe("pg");
    expect(page.items[0]?.id).toBe("AbCdEf1234");
  });
});

describe("searchGifs", () => {
  test("sends the query and dedupes identical cache keys", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    await searchGifs("user-1", "cats", null, { fetchImpl });
    await searchGifs("user-1", "cats", null, { fetchImpl });
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).searchParams.get("q")).toBe("cats");

    await searchGifs("user-1", "dogs", null, { fetchImpl });
    await searchGifs("user-1", "cats", "2", { fetchImpl });
    expect(calls).toHaveLength(3);
  });
});

describe("gif provider logging", () => {
  test("logs a warning without leaking the API key when the provider is unreachable", async () => {
    seedSettings({ klipyApiKey: "klipy-super-secret-key" });
    const { fetchImpl } = mockFetch(() => {
      throw new Error("offline");
    });
    const log = getLogger(["app", "gifs"]);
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
      const error = await expectAppError(
        getGifTrending("user-1", null, { fetchImpl })
      );
      expect(error.status).toBe(502);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.message).toBe("gif provider unreachable");
      expect(warnings[0]?.properties?.provider).toBe("klipy");
      expect(warnings[0]?.properties?.operation).toBe("trending");
      expect(warnings[0]?.properties?.err).toBeInstanceOf(Error);
      expect(warnings[0]?.properties).not.toHaveProperty("apiKey");
      const serialized = JSON.stringify(
        warnings[0]?.properties,
        (_key, value: unknown) =>
          value instanceof Error
            ? { message: value.message, stack: value.stack }
            : value
      );
      expect(serialized).not.toContain("klipy-super-secret-key");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("search cache", () => {
  test("serves trending hits for five minutes", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    let current = 0;
    const deps = { fetchImpl, now: () => current };

    await getGifTrending("user-1", null, deps);
    current = GIF_TRENDING_TTL_MS - 1;
    await getGifTrending("user-1", null, deps);
    expect(calls).toHaveLength(1);

    current = GIF_TRENDING_TTL_MS;
    await getGifTrending("user-1", null, deps);
    expect(calls).toHaveLength(2);
  });

  test("expires search hits after two minutes", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    let current = 0;
    const deps = { fetchImpl, now: () => current };

    await searchGifs("user-1", "cats", null, deps);
    current = GIF_SEARCH_TTL_MS - 1;
    await searchGifs("user-1", "cats", null, deps);
    expect(calls).toHaveLength(1);

    current = GIF_SEARCH_TTL_MS;
    await searchGifs("user-1", "cats", null, deps);
    expect(calls).toHaveLength(2);
  });

  test("keeps pages separate per cursor", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    await getGifTrending("user-1", null, { fetchImpl });
    await getGifTrending("user-1", "2", { fetchImpl });
    await getGifTrending("user-1", "2", { fetchImpl });
    expect(calls).toHaveLength(2);
  });

  test("does not collide when the query contains the old separator", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    await searchGifs("user-1", "cats:2", null, { fetchImpl });
    await searchGifs("user-1", "cats", "2", { fetchImpl });
    expect(calls).toHaveLength(2);
  });

  test("clearGifSearchCache forces a refetch", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    await getGifTrending("user-1", null, { fetchImpl });
    clearGifSearchCache();
    await getGifTrending("user-1", null, { fetchImpl });
    expect(calls).toHaveLength(2);
  });

  test("a settings write clears the cache", async () => {
    seedSettings({ klipyApiKey: "old-key-1234" });
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    await getGifTrending("user-1", null, { fetchImpl });
    expect(calls).toHaveLength(1);

    await updateGifSettings(
      {
        enabled: true,
        provider: "klipy",
        contentRating: "pg",
        klipyApiKey: "new-key-1234"
      },
      { fetchImpl }
    );
    // One validation call plus the refetched trending page.
    expect(calls).toHaveLength(2);

    await getGifTrending("user-1", null, { fetchImpl });
    expect(calls).toHaveLength(3);
    expect(new URL(calls[2]!.url).pathname).toBe(
      "/api/v1/new-key-1234/gifs/trending"
    );
  });

  test(`evicts the least recently used page past ${GIF_CACHE_MAX_ENTRIES} entries`, async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    const deps = { fetchImpl, now: () => 0 };
    for (let index = 0; index <= GIF_CACHE_MAX_ENTRIES; index += 1) {
      await searchGifs("user-1", `q${index}`, null, deps);
    }
    expect(calls).toHaveLength(129);

    // q0 was the oldest and got evicted; q1 survives.
    await searchGifs("user-1", "q1", null, deps);
    expect(calls).toHaveLength(129);
    await searchGifs("user-1", "q0", null, deps);
    expect(calls).toHaveLength(130);
  });

  test("does not cache upstream failures", async () => {
    seedSettings();
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse({ message: "boom" }, 500)
    );

    const first = await expectAppError(
      getGifTrending("user-1", null, { fetchImpl })
    );
    expect(first.status).toBe(502);
    expect(first.body.message).toBe("Could not reach GIF provider");

    const second = await expectAppError(
      getGifTrending("user-1", null, { fetchImpl })
    );
    expect(second.status).toBe(502);
    expect(calls).toHaveLength(2);
  });
});
