import { describe, expect, test } from "bun:test";

import { mockFetch } from "@/backend/tests/mock-fetch";
import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import { giphySearchProvider } from "./giphy";
import { GifProviderError, type GifSearchContext } from "./types";

const CTX: GifSearchContext = {
  apiKey: "giphy-test-key",
  contentRating: "pg",
  customerId: "deadbeefdeadbeef"
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const mediaUrl = (file: string) =>
  `https://media.giphy.com/media/AbCdEf1234/${file}`;

async function expectUnavailable(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GifProviderError);
    expect((error as GifProviderError).kind).toBe("unavailable");
    return;
  }
  throw new Error("expected the call to reject");
}

function image(
  file: string,
  overrides: Partial<{
    url: string;
    width: unknown;
    height: unknown;
    size: unknown;
    webp: unknown;
    webp_size: unknown;
  }> = {}
) {
  return {
    url: mediaUrl(file),
    width: "200",
    height: "150",
    size: "1000",
    webp: mediaUrl(file.replace(/\.gif$/, ".webp")),
    ...overrides
  };
}

function giphyItem(overrides: Record<string, unknown> = {}) {
  return {
    id: "AbCdEf1234",
    title: "Funny cat",
    images: {
      original: image("giphy.gif", { width: "480", height: "270" }),
      downsized_medium: image("200w.gif", { width: "480", height: "270" }),
      fixed_width: image("200w.gif")
    },
    ...overrides
  };
}

function pageResponse(
  items: unknown[],
  pagination: { total_count: number; count: number; offset: number }
) {
  return { data: items, pagination };
}

describe("giphySearchProvider.trending", () => {
  test("sends documented params and prefers webp previews plus downsized media", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(
        pageResponse([giphyItem()], {
          total_count: 100,
          count: 24,
          offset: 0
        })
      )
    );

    const page = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    const requestUrl = new URL(calls[0]!.url);
    expect(requestUrl.origin + requestUrl.pathname).toBe(
      "https://api.giphy.com/v1/gifs/trending"
    );
    expect(requestUrl.searchParams.get("api_key")).toBe(CTX.apiKey);
    expect(requestUrl.searchParams.get("limit")).toBe("24");
    expect(requestUrl.searchParams.get("offset")).toBe("0");
    expect(requestUrl.searchParams.get("rating")).toBe("pg");
    expect(requestUrl.searchParams.get("q")).toBeNull();

    expect(calls[0]?.init?.headers).toMatchObject({
      accept: "application/json",
      "user-agent": "Chronigram/1.0"
    });
    expect(page).toEqual({
      items: [
        {
          id: "AbCdEf1234",
          title: "Funny cat",
          preview: {
            url: mediaUrl("200w.webp"),
            width: 200,
            height: 150
          },
          media: {
            url: mediaUrl("200w.gif"),
            width: 480,
            height: 270
          }
        }
      ],
      nextCursor: "24"
    });
  });

  test("maps content ratings, omitting the filter for off", async () => {
    const ratings = [
      ["g", "g"],
      ["pg", "pg"],
      ["pg-13", "pg-13"],
      ["off", null]
    ] as const;

    for (const [contentRating, expected] of ratings) {
      const { fetchImpl, calls } = mockFetch(() =>
        jsonResponse(pageResponse([], { total_count: 0, count: 0, offset: 0 }))
      );
      await giphySearchProvider.trending(null, {
        ...CTX,
        contentRating,
        fetchImpl
      });

      expect(new URL(calls[0]!.url).searchParams.get("rating")).toBe(expected);
    }
  });

  test("walks offsets and stops on the final page", async () => {
    const { fetchImpl, calls } = mockFetch(() => {
      return jsonResponse(
        pageResponse([giphyItem()], {
          total_count: 28,
          count: 24,
          offset: 24
        })
      );
    });

    const page = await giphySearchProvider.trending("24", {
      ...CTX,
      fetchImpl
    });

    expect(new URL(calls[0]!.url).searchParams.get("offset")).toBe("24");
    expect(page.nextCursor).toBeNull();

    const first = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });
    expect(first.nextCursor).toBe("24");
  });

  test("falls back to original media and skips oversized renditions", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(
        pageResponse(
          [
            giphyItem({
              images: {
                original: image("giphy.gif", {
                  width: "480",
                  height: "270",
                  size: "2000"
                }),
                downsized_medium: image("200w.gif", {
                  size: String(MAX_IMAGE_SIZE_BYTES + 1)
                }),
                fixed_width: image("200w.gif")
              }
            }),
            giphyItem({
              id: "NoUsableMedia",
              images: {
                original: image("giphy.gif", {
                  size: String(MAX_IMAGE_SIZE_BYTES + 1)
                }),
                downsized_medium: image("200w.gif", { width: "0" }),
                fixed_width: { url: mediaUrl("200w.gif") }
              }
            })
          ],
          { total_count: 2, count: 2, offset: 0 }
        )
      )
    );

    const page = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.media.url).toBe(mediaUrl("giphy.gif"));
  });

  test("drops items without an allowlisted preview or fixed_width", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(
        pageResponse(
          [
            giphyItem({
              images: {
                fixed_width: image("200w.gif", {
                  webp: "https://evil.test/200w.webp",
                  url: "https://evil.test/200w.gif"
                })
              }
            }),
            giphyItem({ images: { original: image("giphy.gif") } }),
            giphyItem({ id: "" }),
            "not an item"
          ],
          { total_count: 4, count: 4, offset: 0 }
        )
      )
    );

    const page = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });
    expect(page.items).toHaveLength(0);
  });

  test("stops paging when a page reports zero items", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(pageResponse([], { total_count: 100, count: 0, offset: 24 }))
    );

    const page = await giphySearchProvider.trending("24", {
      ...CTX,
      fetchImpl
    });

    expect(page).toEqual({ items: [], nextCursor: null });
  });

  test("falls back to the fixed_width gif when the webp preview is unusable", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(
        pageResponse(
          [
            giphyItem({
              images: {
                original: image("giphy.gif", { width: "480", height: "270" }),
                downsized_medium: image("200w.gif"),
                fixed_width: image("200w.gif", {
                  webp: "https://evil.test/200w.webp"
                })
              }
            }),
            giphyItem({
              id: "OversizedWebp",
              images: {
                original: image("giphy.gif", { width: "480", height: "270" }),
                downsized_medium: image("200w.gif"),
                fixed_width: image("200w.gif", {
                  webp_size: String(MAX_IMAGE_SIZE_BYTES + 1)
                })
              }
            })
          ],
          { total_count: 2, count: 2, offset: 0 }
        )
      )
    );

    const page = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    expect(page.items.map(item => item.preview.url)).toEqual([
      mediaUrl("200w.gif"),
      mediaUrl("200w.gif")
    ]);
  });

  test("accepts zero-count pagination without a next cursor", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(pageResponse([], { total_count: 0, count: 0, offset: 0 }))
    );

    const page = await giphySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });
    expect(page).toEqual({ items: [], nextCursor: null });
  });
});

describe("giphySearchProvider.search", () => {
  test("sends the query truncated to Giphy's 50-character limit", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([], { total_count: 0, count: 0, offset: 0 }))
    );

    await giphySearchProvider.search("x".repeat(80), null, {
      ...CTX,
      fetchImpl
    });

    const requestUrl = new URL(calls[0]!.url);
    expect(requestUrl.pathname).toBe("/v1/gifs/search");
    expect(requestUrl.searchParams.get("q")).toHaveLength(50);
  });
});

describe("giphySearchProvider.verifyKey", () => {
  test("uses a limit=1 trending request", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([], { total_count: 0, count: 0, offset: 0 }))
    );

    await giphySearchProvider.verifyKey({ ...CTX, fetchImpl });

    const params = new URL(calls[0]!.url).searchParams;
    expect(params.get("limit")).toBe("1");
    expect(params.get("offset")).toBe("0");
  });
});

describe("giphySearchProvider failures", () => {
  test("rejects a 200 envelope without a data array", async () => {
    for (const body of [{}, { data: null }, { data: {} }]) {
      const { fetchImpl } = mockFetch(() => jsonResponse(body));

      await expectUnavailable(
        giphySearchProvider.trending(null, { ...CTX, fetchImpl })
      );
      await expectUnavailable(
        giphySearchProvider.verifyKey({ ...CTX, fetchImpl })
      );
    }
  });

  test("maps 401 and 403 to auth failures", async () => {
    for (const status of [401, 403]) {
      const { fetchImpl } = mockFetch(() =>
        jsonResponse({ message: "Forbidden" }, status)
      );
      await expect(
        giphySearchProvider.verifyKey({ ...CTX, fetchImpl })
      ).rejects.toBeInstanceOf(GifProviderError);
    }
  });

  test("maps other statuses, transport errors, and bad JSON to unavailable", async () => {
    const failures: Array<() => Response | Promise<Response>> = [
      () => jsonResponse({ message: "boom" }, 500),
      () => {
        throw new Error("socket closed");
      },
      () => new Response("<html>", { status: 200 })
    ];

    for (const handler of failures) {
      const { fetchImpl } = mockFetch(handler);
      try {
        await giphySearchProvider.trending(null, { ...CTX, fetchImpl });
        throw new Error("expected the call to reject");
      } catch (error) {
        expect(error).toBeInstanceOf(GifProviderError);
        expect((error as GifProviderError).kind).toBe("unavailable");
      }
    }
  });
});
