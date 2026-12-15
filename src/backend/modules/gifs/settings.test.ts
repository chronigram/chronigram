import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";

import { gifPickerSettings } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { getLogger } from "@/backend/lib/logger";
import { mockFetch } from "@/backend/tests/mock-fetch";

import { GIF_SETTINGS_ID } from "./constants";
import {
  clearGifSearchCache,
  getAdminGifSettings,
  getPublicGifConfig,
  testGifKey,
  updateGifSettings
} from "./service";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const klipyOk = () =>
  jsonResponse({
    result: true,
    data: { data: [], current_page: 1, per_page: 1, has_next: false }
  });

function seedSettings(
  overrides: Partial<typeof gifPickerSettings.$inferInsert> = {}
) {
  db.insert(gifPickerSettings)
    .values({
      id: GIF_SETTINGS_ID,
      enabled: false,
      provider: "klipy",
      klipyApiKey: null,
      giphyApiKey: null,
      contentRating: "pg",
      ...overrides
    })
    .run();
}

function storedRow() {
  return db
    .select()
    .from(gifPickerSettings)
    .where(eq(gifPickerSettings.id, GIF_SETTINGS_ID))
    .get();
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

describe("read settings", () => {
  test("falls back to safe defaults before the row exists", () => {
    expect(getAdminGifSettings()).toEqual({
      enabled: false,
      provider: "klipy",
      contentRating: "pg",
      hasKlipyApiKey: false,
      klipyApiKeyHint: null,
      hasGiphyApiKey: false,
      giphyApiKeyHint: null
    });
    expect(getPublicGifConfig()).toEqual({ enabled: false, provider: null });
  });

  test("masks saved keys with a last-4 hint only when long enough", () => {
    seedSettings({
      enabled: true,
      provider: "giphy",
      klipyApiKey: "klipy-secret-1234",
      giphyApiKey: "short"
    });

    expect(getAdminGifSettings()).toEqual({
      enabled: true,
      provider: "giphy",
      contentRating: "pg",
      hasKlipyApiKey: true,
      klipyApiKeyHint: "••••1234",
      hasGiphyApiKey: true,
      giphyApiKeyHint: null
    });
    expect(getPublicGifConfig()).toEqual({ enabled: true, provider: "giphy" });
  });

  test("reports the picker as unavailable when disabled or the active key is missing", () => {
    seedSettings({ enabled: false, klipyApiKey: "klipy-secret-1234" });
    expect(getPublicGifConfig()).toEqual({ enabled: false, provider: null });

    db.delete(gifPickerSettings).run();
    seedSettings({
      enabled: true,
      provider: "giphy",
      klipyApiKey: "klipy-secret-1234"
    });
    expect(getPublicGifConfig()).toEqual({ enabled: false, provider: null });
  });
});

describe("updateGifSettings", () => {
  test("validates and persists the key before enabling", async () => {
    const { fetchImpl, calls } = mockFetch(klipyOk);

    const result = await updateGifSettings(
      {
        enabled: true,
        provider: "klipy",
        contentRating: "pg-13",
        klipyApiKey: "klipy-secret-1234"
      },
      { fetchImpl }
    );

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.hostname).toBe("api.klipy.com");
    expect(url.searchParams.get("per_page")).toBe("1");
    expect(url.searchParams.get("content_filter")).toBe("low");

    const row = storedRow();
    expect(row).toMatchObject({
      enabled: true,
      provider: "klipy",
      contentRating: "pg-13",
      klipyApiKey: "klipy-secret-1234"
    });
    expect(result).toMatchObject({
      enabled: true,
      hasKlipyApiKey: true,
      klipyApiKeyHint: "••••1234"
    });
  });

  test("keeps the saved key when a blank replacement is submitted", async () => {
    seedSettings({ klipyApiKey: "klipy-secret-1234" });
    const { fetchImpl } = mockFetch(klipyOk);

    const result = await updateGifSettings(
      {
        enabled: true,
        provider: "klipy",
        contentRating: "pg",
        klipyApiKey: ""
      },
      { fetchImpl }
    );

    expect(result.hasKlipyApiKey).toBe(true);
    expect(storedRow()?.klipyApiKey).toBe("klipy-secret-1234");
  });

  test("clears a saved key explicitly without a provider call", async () => {
    seedSettings({ klipyApiKey: "klipy-secret-1234" });
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const result = await updateGifSettings(
      {
        enabled: false,
        provider: "klipy",
        contentRating: "pg",
        clearKlipyApiKey: true
      },
      { fetchImpl }
    );

    expect(calls).toHaveLength(0);
    expect(result.hasKlipyApiKey).toBe(false);
    expect(storedRow()?.klipyApiKey).toBeNull();
  });

  test("clears a key instead of verifying one sent alongside the clear flag", async () => {
    seedSettings({ klipyApiKey: "klipy-secret-1234" });
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const result = await updateGifSettings(
      {
        enabled: false,
        provider: "klipy",
        contentRating: "pg",
        klipyApiKey: "replacement-key-5678",
        clearKlipyApiKey: true
      },
      { fetchImpl }
    );

    expect(calls).toHaveLength(0);
    expect(result.hasKlipyApiKey).toBe(false);
    expect(storedRow()?.klipyApiKey).toBeNull();
  });

  test("simply persists provider/rating changes while disabled", async () => {
    seedSettings({ giphyApiKey: "giphy-secret-5678" });
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const result = await updateGifSettings(
      { enabled: false, provider: "giphy", contentRating: "off" },
      { fetchImpl }
    );

    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({
      enabled: false,
      provider: "giphy",
      contentRating: "off"
    });
  });

  test("refuses to enable the active provider without an API key", async () => {
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const error = await expectAppError(
      updateGifSettings(
        { enabled: true, provider: "klipy", contentRating: "pg" },
        { fetchImpl }
      )
    );

    expect(error.status).toBe(400);
    expect(error.body.violations).toEqual([
      {
        field: "klipyApiKey",
        message: "API key is required to enable the GIF picker"
      }
    ]);
    expect(calls).toHaveLength(0);
    expect(storedRow()).toBeUndefined();
  });

  test("refuses to switch providers while enabled if the new provider has no key", async () => {
    seedSettings({ enabled: true, klipyApiKey: "klipy-secret-1234" });
    const { fetchImpl, calls } = mockFetch(klipyOk);

    const error = await expectAppError(
      updateGifSettings(
        { enabled: true, provider: "giphy", contentRating: "pg" },
        { fetchImpl }
      )
    );

    expect(error.status).toBe(400);
    expect(error.body.violations?.[0]?.field).toBe("giphyApiKey");
    expect(calls).toHaveLength(0);
    expect(storedRow()).toMatchObject({ enabled: true, provider: "klipy" });
  });

  test("rejects a key the provider refuses and persists nothing", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse({ message: "Invalid API key" }, 403)
    );

    const error = await expectAppError(
      updateGifSettings(
        {
          enabled: true,
          provider: "klipy",
          contentRating: "pg",
          klipyApiKey: "wrong-key-1234"
        },
        { fetchImpl }
      )
    );

    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Klipy rejected that API key");
    expect(error.body.violations?.[0]?.field).toBe("klipyApiKey");
    expect(storedRow()).toBeUndefined();
  });

  test("rejects an unreachable provider and persists nothing", async () => {
    const { fetchImpl } = mockFetch(() => {
      throw new Error("connection refused");
    });

    const error = await expectAppError(
      updateGifSettings(
        {
          enabled: true,
          provider: "giphy",
          contentRating: "pg",
          giphyApiKey: "giphy-secret-5678"
        },
        { fetchImpl }
      )
    );

    expect(error.status).toBe(400);
    expect(error.body.violations?.[0]?.field).toBe("giphyApiKey");
    expect(storedRow()).toBeUndefined();
  });

  test("validates a newly submitted key for the inactive provider too", async () => {
    seedSettings({ enabled: true, klipyApiKey: "klipy-secret-1234" });

    const { fetchImpl, calls } = mockFetch(url => {
      if (url.includes("api.klipy.com")) return klipyOk();
      return jsonResponse({ message: "Forbidden" }, 403);
    });

    const error = await expectAppError(
      updateGifSettings(
        {
          enabled: true,
          provider: "klipy",
          contentRating: "pg",
          giphyApiKey: "giphy-wrong-5678"
        },
        { fetchImpl }
      )
    );

    expect(calls).toHaveLength(2);
    expect(error.body.violations?.[0]?.field).toBe("giphyApiKey");
    expect(storedRow()).toMatchObject({
      enabled: true,
      klipyApiKey: "klipy-secret-1234",
      giphyApiKey: null
    });
  });
});

describe("testGifKey", () => {
  test("verifies a typed key", async () => {
    const { fetchImpl, calls } = mockFetch(klipyOk);

    await expect(
      testGifKey({ provider: "klipy", apiKey: "typed-key-1234" }, { fetchImpl })
    ).resolves.toEqual({ ok: true });

    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/v1/typed-key-1234/gifs/trending");
    expect(url.searchParams.get("per_page")).toBe("1");
  });

  test("verifies the saved key when none is typed", async () => {
    seedSettings({ giphyApiKey: "giphy-saved-5678" });
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse({ data: [], pagination: { total_count: 0, count: 0 } })
    );

    await expect(
      testGifKey({ provider: "giphy", contentRating: "g" }, { fetchImpl })
    ).resolves.toEqual({ ok: true });

    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/v1/gifs/trending");
    expect(url.searchParams.get("api_key")).toBe("giphy-saved-5678");
    expect(url.searchParams.get("rating")).toBe("g");
  });

  test("rejects when there is nothing to test", async () => {
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const error = await expectAppError(
      testGifKey({ provider: "klipy" }, { fetchImpl })
    );

    expect(error.status).toBe(400);
    expect(error.body.violations?.[0]?.field).toBe("apiKey");
    expect(calls).toHaveLength(0);
  });

  test("reports a rejected key as a validation error", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse({ message: "Forbidden" }, 401)
    );

    const error = await expectAppError(
      testGifKey({ provider: "giphy", apiKey: "wrong-key-1234" }, { fetchImpl })
    );

    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Giphy rejected that API key");
    expect(error.body.violations?.[0]?.field).toBe("apiKey");
  });

  test("reports an unreachable provider as 502", async () => {
    const { fetchImpl } = mockFetch(() => {
      throw new Error("offline");
    });

    const error = await expectAppError(
      testGifKey({ provider: "klipy", apiKey: "some-key-1234" }, { fetchImpl })
    );

    expect(error.status).toBe(502);
    expect(error.body.message).toBe("Could not reach GIF provider");
  });

  test("logs a warning without the API key when the provider is unreachable", async () => {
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
        testGifKey(
          { provider: "klipy", apiKey: "typed-super-secret-key" },
          { fetchImpl }
        )
      );
      expect(error.status).toBe(502);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.message).toBe("gif provider unreachable");
      expect(warnings[0]?.properties?.provider).toBe("klipy");
      expect(warnings[0]?.properties?.operation).toBe("test-key");
      expect(warnings[0]?.properties?.err).toBeInstanceOf(Error);
      expect(warnings[0]?.properties).not.toHaveProperty("apiKey");
      const serialized = JSON.stringify(
        warnings[0]?.properties,
        (_key, value: unknown) =>
          value instanceof Error
            ? { message: value.message, stack: value.stack }
            : value
      );
      expect(serialized).not.toContain("typed-super-secret-key");
    } finally {
      spy.mockRestore();
    }
  });

  test("logs a warning when settings update cannot reach the provider", async () => {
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
        updateGifSettings(
          {
            enabled: true,
            provider: "giphy",
            contentRating: "pg",
            giphyApiKey: "giphy-super-secret-key"
          },
          { fetchImpl }
        )
      );
      expect(error.status).toBe(400);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.message).toBe("gif provider unreachable");
      expect(warnings[0]?.properties?.provider).toBe("giphy");
      expect(warnings[0]?.properties?.operation).toBe("update-settings");
      expect(warnings[0]?.properties?.err).toBeInstanceOf(Error);
      expect(warnings[0]?.properties).not.toHaveProperty("apiKey");
      const serialized = JSON.stringify(
        warnings[0]?.properties,
        (_key, value: unknown) =>
          value instanceof Error
            ? { message: value.message, stack: value.stack }
            : value
      );
      expect(serialized).not.toContain("giphy-super-secret-key");
    } finally {
      spy.mockRestore();
    }
  });
});
