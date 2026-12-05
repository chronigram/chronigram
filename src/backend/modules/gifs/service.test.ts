import { beforeEach, describe, expect, test } from "bun:test";

import { gifPickerSettings } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { mockFetch } from "@/backend/tests/mock-fetch";

import { GIF_SETTINGS_ID } from "./constants";
import { resolveGifShareUrl } from "./service";

const CDN_URL = "https://media1.tenor.com/m/abc/cat.gif";
const KLIPY_CDN_URL = "https://cdn.klipy.com/ii/abc.gif";
const KLIPY_SHARE_URL = "https://klipy.com/gifs/funny-cat";
const KLIPY_ITEMS_URL = "https://api.klipy.com/api/v1/saved-key/gifs/items";
const OEMBED_PREFIX = "https://giphy.com/services/oembed";

const isOembed = (url: string) => url.startsWith(OEMBED_PREFIX);

const htmlResponse = (html: string) =>
  new Response(html, {
    status: 200,
    headers: { "content-type": "text/html" }
  });

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });

const challengeResponse = () =>
  new Response("<title>Just a moment...</title>", {
    status: 403,
    headers: { "cf-mitigated": "challenge" }
  });

const klipyItemsOk = () =>
  jsonResponse({
    result: true,
    data: {
      data: [
        {
          type: "gif",
          file: { md: { gif: { url: KLIPY_CDN_URL, size: 1_000 } } }
        }
      ]
    }
  });

function seedGifSettings(
  overrides: Partial<typeof gifPickerSettings.$inferInsert> = {}
) {
  db.insert(gifPickerSettings)
    .values({
      id: GIF_SETTINGS_ID,
      enabled: false,
      provider: "klipy",
      klipyApiKey: "saved-key",
      contentRating: "pg",
      ...overrides
    })
    .run();
}

async function expectBadRequest(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error("expected the call to throw");
}

describe("resolveGifShareUrl", () => {
  beforeEach(() => {
    db.delete(gifPickerSettings).run();
  });

  test("returns direct CDN links without a network call", async () => {
    const { fetchImpl, calls } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    await expect(
      resolveGifShareUrl("https://c.tenor.com/m/abc/cat.webp", { fetchImpl })
    ).resolves.toBe("https://c.tenor.com/m/abc/cat.webp");
    await expect(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat-AbCdEf1234", {
        fetchImpl
      })
    ).resolves.toBe("https://media.giphy.com/media/AbCdEf1234/giphy.gif");
    expect(calls).toHaveLength(0);
  });

  test("reads the twitter:image on a tenor share page", async () => {
    const { fetchImpl } = mockFetch(() =>
      htmlResponse(
        `<html><head><meta name="twitter:image" content="${CDN_URL}"><meta property="og:image" content="https://media.tenor.com/AAAAd/max.gif"></head></html>`
      )
    );

    await expect(
      resolveGifShareUrl("https://tenor.com/view/cat-123", { fetchImpl })
    ).resolves.toBe(CDN_URL);
  });

  test("falls back to the klipy og:image when no API key is saved", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      htmlResponse(
        `<html><head><meta property="og:image" content="${KLIPY_CDN_URL}"></head></html>`
      )
    );

    await expect(
      resolveGifShareUrl(KLIPY_SHARE_URL, { fetchImpl })
    ).resolves.toBe(KLIPY_CDN_URL);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(KLIPY_SHARE_URL);
  });

  test("resolves klipy share links through the saved API key while the picker is off", async () => {
    seedGifSettings({ klipyApiKey: "saved-key", enabled: false });
    const { fetchImpl, calls } = mockFetch(url =>
      url.startsWith("https://api.klipy.com")
        ? klipyItemsOk()
        : challengeResponse()
    );

    await expect(
      resolveGifShareUrl(KLIPY_SHARE_URL, { fetchImpl })
    ).resolves.toBe(KLIPY_CDN_URL);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${KLIPY_ITEMS_URL}?slugs=funny-cat`);
  });

  test("uses the saved klipy key even when the picker provider is giphy", async () => {
    seedGifSettings({
      klipyApiKey: "saved-key",
      giphyApiKey: "giphy-key",
      provider: "giphy",
      enabled: true
    });
    const { fetchImpl, calls } = mockFetch(url =>
      url.startsWith("https://api.klipy.com")
        ? klipyItemsOk()
        : challengeResponse()
    );

    await expect(
      resolveGifShareUrl(KLIPY_SHARE_URL, { fetchImpl })
    ).resolves.toBe(KLIPY_CDN_URL);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${KLIPY_ITEMS_URL}?slugs=funny-cat`);
  });

  test("rejects the link when the klipy API and HTML fallback both fail", async () => {
    seedGifSettings({ klipyApiKey: "saved-key" });
    const { fetchImpl, calls } = mockFetch(() => challengeResponse());

    const error = await expectBadRequest(
      resolveGifShareUrl(KLIPY_SHARE_URL, { fetchImpl })
    );
    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Could not find a GIF at that link");
    expect(calls.map(call => call.url)).toEqual([
      `${KLIPY_ITEMS_URL}?slugs=funny-cat`,
      KLIPY_SHARE_URL
    ]);
  });

  test("falls back to the giphy oembed endpoint with manual redirects", async () => {
    const { fetchImpl, calls } = mockFetch(url =>
      isOembed(url)
        ? jsonResponse({
            url: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
          })
        : htmlResponse("<html><head></head></html>")
    );

    await expect(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat", { fetchImpl })
    ).resolves.toBe("https://media.giphy.com/media/AbCdEf1234/giphy.gif");
    expect(calls[1]?.url).toBe(
      `${OEMBED_PREFIX}?url=https%3A%2F%2Fgiphy.com%2Fgifs%2Ffunny-cat`
    );
    for (const call of calls) {
      expect(call.init?.redirect).toBe("manual");
    }
  });

  test("uses the redirect target for the giphy oembed lookup", async () => {
    const { fetchImpl, calls } = mockFetch(url => {
      if (isOembed(url)) {
        return jsonResponse({
          url: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
        });
      }
      if (url === "https://gph.is/2abcXYZ") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://giphy.com/gifs/funny-cat" }
        });
      }
      return htmlResponse("<html><head></head></html>");
    });

    await expect(
      resolveGifShareUrl("https://gph.is/2abcXYZ", { fetchImpl })
    ).resolves.toBe("https://media.giphy.com/media/AbCdEf1234/giphy.gif");
    expect(calls.map(call => call.url)).toEqual([
      "https://gph.is/2abcXYZ",
      "https://giphy.com/gifs/funny-cat",
      `${OEMBED_PREFIX}?url=https%3A%2F%2Fgiphy.com%2Fgifs%2Ffunny-cat`
    ]);
  });

  test("rejects an oembed redirect response", async () => {
    const { fetchImpl } = mockFetch(url =>
      isOembed(url)
        ? new Response(null, {
            status: 302,
            headers: {
              location: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
            }
          })
        : htmlResponse("<html><head></head></html>")
    );

    const error = await expectBadRequest(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat", { fetchImpl })
    );
    expect(error.status).toBe(400);
  });

  test("rejects an oversized oembed body", async () => {
    const { fetchImpl } = mockFetch(url =>
      isOembed(url)
        ? jsonResponse({
            url: "https://media.giphy.com/media/AbCdEf1234/giphy.gif",
            pad: "x".repeat(96 * 1024)
          })
        : htmlResponse("<html><head></head></html>")
    );

    const error = await expectBadRequest(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat", { fetchImpl })
    );
    expect(error.status).toBe(400);
  });

  test("rejects an unreadable oembed body", async () => {
    const { fetchImpl } = mockFetch(url =>
      isOembed(url)
        ? new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("{"));
                controller.error(new Error("stream failed"));
              }
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        : htmlResponse("<html><head></head></html>")
    );

    const error = await expectBadRequest(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat", { fetchImpl })
    );
    expect(error.status).toBe(400);
  });

  test("rejects an oembed url outside the allowlist", async () => {
    const { fetchImpl } = mockFetch(url =>
      isOembed(url)
        ? jsonResponse({ url: "https://evil.test/cat.gif" })
        : htmlResponse("<html><head></head></html>")
    );

    const error = await expectBadRequest(
      resolveGifShareUrl("https://giphy.com/gifs/funny-cat", { fetchImpl })
    );
    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Could not find a GIF at that link");
  });

  test("rejects a page without a usable image", async () => {
    const { fetchImpl } = mockFetch(() =>
      htmlResponse("<html><head></head></html>")
    );

    const error = await expectBadRequest(
      resolveGifShareUrl("https://tenor.com/view/cat-123", { fetchImpl })
    );
    expect(error.status).toBe(400);
  });

  test("rejects unsupported links", async () => {
    const { fetchImpl } = mockFetch(() => {
      throw new Error("should not fetch");
    });

    const error = await expectBadRequest(
      resolveGifShareUrl("https://example.com/a.gif", { fetchImpl })
    );
    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Unsupported GIF link");
  });
});
