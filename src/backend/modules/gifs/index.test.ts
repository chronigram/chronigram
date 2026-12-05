import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { gifPickerSettings, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { mockFetch } from "@/backend/tests/mock-fetch";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest,
  type RouteUser
} from "@/backend/tests/route-harness";

import { GIF_SETTINGS_ID } from "./constants";
import { clearGifSearchCache } from "./service";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const klipyPage = () => ({
  result: true,
  data: {
    data: [
      {
        id: 1,
        title: "Cat",
        type: "gif",
        file: {
          sm: {
            webp: {
              url: "https://static.klipy.com/ii/1-sm.webp",
              width: 220,
              height: 220,
              size: 500
            }
          },
          md: {
            gif: {
              url: "https://static.klipy.com/ii/1-md.gif",
              width: 480,
              height: 480,
              size: 2_000
            }
          }
        }
      }
    ],
    has_next: false
  }
});

const klipyVerifyOk = () =>
  jsonResponse({
    result: true,
    data: { data: [], current_page: 1, per_page: 1, has_next: false }
  });

function seedEnabledSettings(
  overrides: Partial<typeof gifPickerSettings.$inferInsert> = {}
) {
  db.insert(gifPickerSettings)
    .values({
      id: GIF_SETTINGS_ID,
      enabled: true,
      provider: "klipy",
      klipyApiKey: "klipy-secret-1234",
      contentRating: "pg",
      ...overrides
    })
    .run();
}

async function createAdmin(): Promise<RouteUser> {
  const admin = await createRouteUser();
  db.update(user).set({ role: "admin" }).where(eq(user.id, admin.id)).run();
  return admin;
}

function get(path: string, cookie?: string): Promise<Response> {
  return routeRequest(path, {
    headers: cookie ? { cookie } : {}
  });
}

function sendJson(
  path: string,
  method: "PATCH" | "POST",
  body: unknown,
  cookie?: string
): Promise<Response> {
  return routeRequest(path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

async function withFetch<T>(
  fetchImpl: typeof fetch,
  run: () => Promise<T>
): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

afterEach(() => {
  db.delete(gifPickerSettings).run();
  clearGifSearchCache();
});

afterAll(() => {
  cleanupRouteUsers();
});

function postResolve(body: unknown, cookie?: string): Promise<Response> {
  return routeRequest("/api/gifs/resolve", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

describe("POST /api/gifs/resolve", () => {
  test("requires a session", async () => {
    const response = await postResolve({
      url: "https://media.tenor.com/a.gif"
    });
    expect(response.status).toBe(401);
  });

  test("returns direct CDN links unchanged", async () => {
    const member = await createRouteUser();

    const response = await postResolve(
      { url: "https://media1.tenor.com/m/abc/cat.gif" },
      member.cookie
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://media1.tenor.com/m/abc/cat.gif"
    });
  });

  test("maps giphy share ids to the CDN without a network call", async () => {
    const member = await createRouteUser();

    const response = await postResolve(
      { url: "https://giphy.com/gifs/funny-cat-AbCdEf1234" },
      member.cookie
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
  });

  test("rejects unsupported and malformed links", async () => {
    const member = await createRouteUser();

    for (const body of [
      { url: "https://example.com/a.gif" },
      { url: "http://media.tenor.com/a.gif" },
      { url: "not a url" },
      { url: "https://media.tenor.com/a.gif", extra: true }
    ]) {
      expect((await postResolve(body, member.cookie)).status).toBe(422);
    }
  });
});

describe("GET /api/gifs/config", () => {
  test("requires a session", async () => {
    expect((await get("/api/gifs/config")).status).toBe(401);
  });

  test("reports the picker as unavailable by default", async () => {
    const member = await createRouteUser();

    const response = await get("/api/gifs/config", member.cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ enabled: false, provider: null });
  });

  test("reports the active provider when enabled with a key", async () => {
    const member = await createRouteUser();
    seedEnabledSettings({
      provider: "giphy",
      giphyApiKey: "giphy-secret-5678"
    });

    const response = await get("/api/gifs/config", member.cookie);

    expect(await response.json()).toEqual({ enabled: true, provider: "giphy" });
  });
});

describe("GET /api/gifs/trending", () => {
  test("requires a session", async () => {
    expect((await get("/api/gifs/trending")).status).toBe(401);
  });

  test("rejects browsing while the picker is disabled", async () => {
    const member = await createRouteUser();

    const response = await get("/api/gifs/trending", member.cookie);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      message: "GIF picker is not enabled"
    });
  });

  test("returns the provider page", async () => {
    const member = await createRouteUser();
    seedEnabledSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    const response = await withFetch(fetchImpl, () =>
      get("/api/gifs/trending?cursor=2", member.cookie)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          id: "1",
          title: "Cat",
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
    expect(new URL(calls[0]!.url).searchParams.get("page")).toBe("2");
  });

  test("rejects empty, non-numeric, and oversized cursors", async () => {
    const member = await createRouteUser();
    seedEnabledSettings();

    for (const cursor of ["", "abc", "1.5", "-1", "1234567"]) {
      expect(
        (await get(`/api/gifs/trending?cursor=${cursor}`, member.cookie)).status
      ).toBe(422);
    }

    expect(
      (await get("/api/gifs/trending?cursor=2&extra=1", member.cookie)).status
    ).toBe(422);
  });
});

describe("GET /api/gifs/search", () => {
  test("requires a session", async () => {
    expect((await get("/api/gifs/search?q=cats")).status).toBe(401);
  });

  test("requires a non-empty query within the limit", async () => {
    const member = await createRouteUser();

    expect((await get("/api/gifs/search", member.cookie)).status).toBe(422);
    expect((await get("/api/gifs/search?q=", member.cookie)).status).toBe(422);
    expect(
      (await get(`/api/gifs/search?q=${"x".repeat(101)}`, member.cookie)).status
    ).toBe(422);
  });

  test("rejects empty and non-numeric cursors", async () => {
    const member = await createRouteUser();
    seedEnabledSettings();

    for (const cursor of ["", "abc", "1234567"]) {
      expect(
        (await get(`/api/gifs/search?q=cats&cursor=${cursor}`, member.cookie))
          .status
      ).toBe(422);
    }
  });

  test("returns search results with the query forwarded", async () => {
    const member = await createRouteUser();
    seedEnabledSettings();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(klipyPage()));

    const response = await withFetch(fetchImpl, () =>
      get("/api/gifs/search?q=funny%20cats", member.cookie)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ nextCursor: null });
    expect(new URL(calls[0]!.url).searchParams.get("q")).toBe("funny cats");
  });
});

describe("/api/gifs/settings", () => {
  test("requires a session", async () => {
    expect((await get("/api/gifs/settings")).status).toBe(401);
    expect(
      (
        await sendJson(
          "/api/gifs/settings",
          "PATCH",
          { enabled: false, provider: "klipy", contentRating: "pg" },
          undefined
        )
      ).status
    ).toBe(401);
    expect(
      (
        await sendJson(
          "/api/gifs/settings/test",
          "POST",
          { provider: "klipy" },
          undefined
        )
      ).status
    ).toBe(401);
  });

  test("rejects non-admins", async () => {
    const member = await createRouteUser();

    expect((await get("/api/gifs/settings", member.cookie)).status).toBe(403);
    expect(
      (
        await sendJson(
          "/api/gifs/settings",
          "PATCH",
          { enabled: false, provider: "klipy", contentRating: "pg" },
          member.cookie
        )
      ).status
    ).toBe(403);
    expect(
      (
        await sendJson(
          "/api/gifs/settings/test",
          "POST",
          { provider: "klipy" },
          member.cookie
        )
      ).status
    ).toBe(403);
  });

  test("returns masked settings to admins", async () => {
    const admin = await createAdmin();
    seedEnabledSettings({ klipyApiKey: "klipy-secret-1234" });

    const response = await get("/api/gifs/settings", admin.cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: true,
      provider: "klipy",
      contentRating: "pg",
      hasKlipyApiKey: true,
      klipyApiKeyHint: "••••1234",
      hasGiphyApiKey: false,
      giphyApiKeyHint: null
    });
  });

  test("validates the settings body", async () => {
    const admin = await createAdmin();

    for (const body of [
      { enabled: "yes", provider: "tenor", contentRating: "r" },
      {
        enabled: false,
        provider: "klipy",
        contentRating: "pg",
        unknownField: true
      }
    ]) {
      const response = await sendJson(
        "/api/gifs/settings",
        "PATCH",
        body,
        admin.cookie
      );
      expect(response.status).toBe(422);
    }
  });

  test("rejects enabling without a key", async () => {
    const admin = await createAdmin();
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const response = await withFetch(fetchImpl, () =>
      sendJson(
        "/api/gifs/settings",
        "PATCH",
        { enabled: true, provider: "klipy", contentRating: "pg" },
        admin.cookie
      )
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      violations: [{ field: "klipyApiKey" }]
    });
    expect(calls).toHaveLength(0);
  });

  test("validates and saves a new key", async () => {
    const admin = await createAdmin();
    const { fetchImpl, calls } = mockFetch(klipyVerifyOk);

    const response = await withFetch(fetchImpl, () =>
      sendJson(
        "/api/gifs/settings",
        "PATCH",
        {
          enabled: true,
          provider: "klipy",
          contentRating: "pg",
          klipyApiKey: "klipy-secret-1234"
        },
        admin.cookie
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      enabled: true,
      hasKlipyApiKey: true,
      klipyApiKeyHint: "••••1234"
    });
    expect(new URL(calls[0]!.url).searchParams.get("per_page")).toBe("1");
  });

  test("clears saved keys and disables the picker", async () => {
    const admin = await createAdmin();
    seedEnabledSettings({ klipyApiKey: "klipy-secret-1234" });

    const response = await sendJson(
      "/api/gifs/settings",
      "PATCH",
      {
        enabled: false,
        provider: "klipy",
        contentRating: "off",
        clearKlipyApiKey: true
      },
      admin.cookie
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: false,
      provider: "klipy",
      contentRating: "off",
      hasKlipyApiKey: false,
      klipyApiKeyHint: null,
      hasGiphyApiKey: false,
      giphyApiKeyHint: null
    });
  });
});

describe("POST /api/gifs/settings/test", () => {
  test("rejects unknown fields", async () => {
    const admin = await createAdmin();

    const response = await sendJson(
      "/api/gifs/settings/test",
      "POST",
      { provider: "klipy", apiKey: "typed-key-1234", extra: true },
      admin.cookie
    );

    expect(response.status).toBe(422);
  });

  test("rejects when neither a saved nor a typed key exists", async () => {
    const admin = await createAdmin();

    const response = await sendJson(
      "/api/gifs/settings/test",
      "POST",
      { provider: "klipy" },
      admin.cookie
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      violations: [{ field: "apiKey" }]
    });
  });

  test("verifies a typed key without saving it", async () => {
    const admin = await createAdmin();
    const { fetchImpl } = mockFetch(klipyVerifyOk);

    const response = await withFetch(fetchImpl, () =>
      sendJson(
        "/api/gifs/settings/test",
        "POST",
        { provider: "klipy", apiKey: "typed-key-1234" },
        admin.cookie
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(
      db
        .select()
        .from(gifPickerSettings)
        .where(eq(gifPickerSettings.id, GIF_SETTINGS_ID))
        .get()
    ).toBeUndefined();
  });

  test("reports a rejected key inline", async () => {
    const admin = await createAdmin();
    const { fetchImpl } = mockFetch(() => jsonResponse({}, 403));

    const response = await withFetch(fetchImpl, () =>
      sendJson(
        "/api/gifs/settings/test",
        "POST",
        { provider: "giphy", apiKey: "wrong-key-1234" },
        admin.cookie
      )
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      message: "Giphy rejected that API key",
      violations: [{ field: "apiKey" }]
    });
  });
});
