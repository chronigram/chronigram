import { describe, expect, test } from "bun:test";

import { mockFetch } from "@/backend/tests/mock-fetch";
import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import { klipySearchProvider, resolveKlipyShareUrl } from "./klipy";
import { GifProviderError, type GifSearchContext } from "./types";

const CTX: GifSearchContext = {
  apiKey: "test-key",
  contentRating: "pg",
  customerId: "deadbeefdeadbeef"
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const url = (file: string) => `https://static.klipy.com/ii/${file}`;

function rendition(
  file: string,
  overrides: Partial<{
    url: string;
    width: unknown;
    height: unknown;
    size: unknown;
  }> = {}
) {
  return { url: url(file), width: 220, height: 220, size: 1_000, ...overrides };
}

function klipyItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 8041071659142944,
    slug: "hello",
    title: "Hello",
    type: "gif",
    file: {
      hd: { gif: rendition("hd.gif"), webp: rendition("hd.webp") },
      md: { gif: rendition("md.gif"), webp: rendition("md.webp") },
      sm: { gif: rendition("sm.gif"), webp: rendition("sm.webp") }
    },
    ...overrides
  };
}

function pageResponse(
  items: unknown[],
  options: { hasNext?: boolean; result?: boolean } = {}
) {
  return {
    result: options.result ?? true,
    data: {
      data: items,
      current_page: 1,
      per_page: 24,
      has_next: options.hasNext ?? false
    }
  };
}

async function expectProviderError(
  promise: Promise<unknown>,
  kind: "auth" | "unavailable"
) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GifProviderError);
    expect((error as GifProviderError).kind).toBe(kind);
    return;
  }
  throw new Error("expected the call to reject");
}

describe("klipySearchProvider.trending", () => {
  test("sends the documented params and prefers webp previews plus gif media", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([klipyItem()], { hasNext: true }))
    );

    const page = await klipySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    const requestUrl = new URL(calls[0]!.url);
    expect(requestUrl.origin + requestUrl.pathname).toBe(
      "https://api.klipy.com/api/v1/test-key/gifs/trending"
    );
    expect(requestUrl.searchParams.get("page")).toBe("1");
    expect(requestUrl.searchParams.get("per_page")).toBe("24");
    expect(requestUrl.searchParams.get("format_filter")).toBe("webp,gif");
    expect(requestUrl.searchParams.get("content_filter")).toBe("medium");
    expect(requestUrl.searchParams.get("customer_id")).toBe(CTX.customerId);
    expect(requestUrl.searchParams.get("q")).toBeNull();

    expect(calls[0]?.init?.headers).toMatchObject({
      accept: "application/json",
      "user-agent": "Chronigram/1.0"
    });
    expect(page).toEqual({
      items: [
        {
          id: "8041071659142944",
          title: "Hello",
          preview: { url: url("sm.webp"), width: 220, height: 220 },
          media: { url: url("md.gif"), width: 220, height: 220 }
        }
      ],
      nextCursor: "2"
    });
  });

  test("maps content ratings to content_filter and cursors to pages", async () => {
    const ratings = [
      ["g", "high"],
      ["pg", "medium"],
      ["pg-13", "low"],
      ["off", "off"]
    ] as const;

    for (const [contentRating, expected] of ratings) {
      const { fetchImpl, calls } = mockFetch(() =>
        jsonResponse(pageResponse([]))
      );
      await klipySearchProvider.trending("3", {
        ...CTX,
        contentRating,
        fetchImpl
      });

      const params = new URL(calls[0]!.url).searchParams;
      expect(params.get("content_filter")).toBe(expected);
      expect(params.get("page")).toBe("3");
    }
  });

  test("falls back to small gif previews and md webp media", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(
        pageResponse([
          klipyItem({
            file: {
              hd: { gif: rendition("hd.gif") },
              md: {
                gif: rendition("md.gif", { size: MAX_IMAGE_SIZE_BYTES + 1 }),
                webp: rendition("md.webp")
              },
              sm: { gif: rendition("sm.gif") }
            }
          })
        ])
      )
    );

    const page = await klipySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    expect(page.items[0]?.preview.url).toBe(url("sm.gif"));
    expect(page.items[0]?.media.url).toBe(url("md.webp"));
  });

  test("drops non-gif items, disallowed hosts, and unusable renditions", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(
        pageResponse([
          klipyItem({ type: "sticker" }),
          klipyItem({ id: "" }),
          klipyItem({
            file: {
              md: { gif: rendition("md.gif") },
              sm: {
                webp: rendition("sm.webp", { url: "https://evil.test/sm.webp" })
              }
            }
          }),
          klipyItem({
            file: {
              md: { gif: rendition("md.gif") },
              sm: { webp: rendition("sm.webp", { width: 0 }) }
            }
          }),
          klipyItem({
            file: {
              md: {
                gif: rendition("md.gif", { size: MAX_IMAGE_SIZE_BYTES + 1 })
              },
              sm: { webp: rendition("sm.webp") }
            }
          }),
          "# not an object"
        ])
      )
    );

    const page = await klipySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });

    expect(page.items).toHaveLength(0);
    expect(page.nextCursor).toBeNull();
  });

  test("accepts string ids", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(pageResponse([klipyItem({ id: "item-1" })]))
    );

    const page = await klipySearchProvider.trending(null, {
      ...CTX,
      fetchImpl
    });
    expect(page.items[0]?.id).toBe("item-1");
  });
});

describe("klipySearchProvider.search", () => {
  test("sends the trimmed query and cursor page", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([]))
    );

    await klipySearchProvider.search("funny cats", "2", {
      ...CTX,
      fetchImpl
    });

    const requestUrl = new URL(calls[0]!.url);
    expect(requestUrl.pathname).toBe("/api/v1/test-key/gifs/search");
    expect(requestUrl.searchParams.get("q")).toBe("funny cats");
    expect(requestUrl.searchParams.get("page")).toBe("2");
  });

  test("encodes the API key inside the path", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([]))
    );

    await klipySearchProvider.trending(null, {
      ...CTX,
      apiKey: "key/with space",
      fetchImpl
    });

    expect(new URL(calls[0]!.url).pathname).toBe(
      "/api/v1/key%2Fwith%20space/gifs/trending"
    );
  });
});

describe("klipySearchProvider.verifyKey", () => {
  test("uses a single-item trending request", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(pageResponse([]))
    );

    await klipySearchProvider.verifyKey({ ...CTX, fetchImpl });

    const params = new URL(calls[0]!.url).searchParams;
    expect(params.get("per_page")).toBe("1");
    expect(params.get("page")).toBe("1");
  });
});

describe("klipySearchProvider failures", () => {
  test("maps 401 and 403 to auth failures", async () => {
    for (const status of [401, 403]) {
      const { fetchImpl } = mockFetch(() =>
        jsonResponse({ message: "nope" }, status)
      );
      await expectProviderError(
        klipySearchProvider.verifyKey({ ...CTX, fetchImpl }),
        "auth"
      );
    }
  });

  test("maps result:false to an auth failure", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse({ result: false, message: "Invalid API key" })
    );

    await expectProviderError(
      klipySearchProvider.trending(null, { ...CTX, fetchImpl }),
      "auth"
    );
  });

  test("rejects a 200 envelope that is not a strict success payload", async () => {
    const bodies = [
      {},
      { result: true },
      { result: "true", data: { data: [] } },
      { result: true, data: [] },
      { result: true, data: {} },
      { result: true, data: { data: null } }
    ];

    for (const body of bodies) {
      const { fetchImpl } = mockFetch(() => jsonResponse(body));

      await expectProviderError(
        klipySearchProvider.trending(null, { ...CTX, fetchImpl }),
        "unavailable"
      );
      await expectProviderError(
        klipySearchProvider.verifyKey({ ...CTX, fetchImpl }),
        "unavailable"
      );
    }
  });

  test("maps other statuses, transport errors, and bad JSON to unavailable", async () => {
    const failures: Array<() => Response | Promise<Response>> = [
      () => jsonResponse({ message: "boom" }, 500),
      () => {
        throw new Error("socket closed");
      },
      () => new Response("not json", { status: 200 })
    ];

    for (const handler of failures) {
      const { fetchImpl } = mockFetch(handler);
      await expectProviderError(
        klipySearchProvider.trending(null, { ...CTX, fetchImpl }),
        "unavailable"
      );
    }
  });
});

describe("resolveKlipyShareUrl", () => {
  const htmlResponse = (html: string) =>
    new Response(html, {
      status: 200,
      headers: { "content-type": "text/html" }
    });

  const itemsResponse = (items: unknown[]) =>
    jsonResponse({ result: true, data: { data: items } });

  const ogImageHtml = (mediaUrl: string) =>
    `<html><head><meta property="og:image" content="${mediaUrl}"></head></html>`;

  test("maps share paths to items endpoints without scraping HTML", async () => {
    const cases = [
      {
        share: "https://klipy.com/gifs/anya-anya-forger-anime-4",
        resource: "gifs",
        slug: "anya-anya-forger-anime-4"
      },
      {
        share: "https://klipy.com/ai-gifs/dream-cat-9",
        resource: "gifs",
        slug: "dream-cat-9"
      },
      {
        share: "https://klipy.com/stickers/wave-b6c8f",
        resource: "stickers",
        slug: "wave-b6c8f"
      },
      {
        share: "https://klipy.com/memes/drake-123",
        resource: "static-memes",
        slug: "drake-123"
      }
    ] as const;

    for (const { share, resource, slug } of cases) {
      const { fetchImpl, calls } = mockFetch(() =>
        itemsResponse([klipyItem()])
      );

      await expect(
        resolveKlipyShareUrl(share, { apiKey: "test-key", fetchImpl })
      ).resolves.toBe(url("md.gif"));

      expect(calls).toHaveLength(1);
      const requestUrl = new URL(calls[0]!.url);
      expect(requestUrl.origin + requestUrl.pathname).toBe(
        `https://api.klipy.com/api/v1/test-key/${resource}/items`
      );
      expect(requestUrl.searchParams.get("slugs")).toBe(slug);
    }
  });

  test("encodes the API key inside the items path", async () => {
    const { fetchImpl, calls } = mockFetch(() => itemsResponse([klipyItem()]));

    await resolveKlipyShareUrl("https://klipy.com/gifs/hello", {
      apiKey: "key/with space",
      fetchImpl
    });

    expect(new URL(calls[0]!.url).pathname).toBe(
      "/api/v1/key%2Fwith%20space/gifs/items"
    );
  });

  test("ignores trailing slashes and query params on share URLs", async () => {
    const { fetchImpl, calls } = mockFetch(() => itemsResponse([klipyItem()]));

    await expect(
      resolveKlipyShareUrl(
        "https://klipy.com/gifs/anya-anya-forger-anime-4/?utm_source=copy",
        { apiKey: "test-key", fetchImpl }
      )
    ).resolves.toBe(url("md.gif"));

    const requestUrl = new URL(calls[0]!.url);
    expect(requestUrl.pathname).toBe("/api/v1/test-key/gifs/items");
    expect(requestUrl.searchParams.get("slugs")).toBe(
      "anya-anya-forger-anime-4"
    );
  });

  test("picks renditions in md, hd, sm priority without needing dimensions", async () => {
    const { fetchImpl } = mockFetch(() =>
      itemsResponse([
        {
          type: "sticker",
          file: {
            hd: { gif: { url: url("hd.gif"), size: 1_000 } },
            md: {
              gif: { url: url("md.gif"), size: 1_000 },
              webp: { url: url("md.webp"), size: 1_000 }
            },
            sm: { gif: { url: url("sm.gif"), size: 1_000 } }
          }
        }
      ])
    );

    await expect(
      resolveKlipyShareUrl("https://klipy.com/stickers/wave", {
        apiKey: "test-key",
        fetchImpl
      })
    ).resolves.toBe(url("md.gif"));
  });

  test("skips oversized and disallowed-host renditions", async () => {
    const { fetchImpl } = mockFetch(() =>
      itemsResponse([
        klipyItem({
          type: "meme",
          file: {
            md: {
              gif: rendition("md.gif", { size: MAX_IMAGE_SIZE_BYTES + 1 }),
              webp: rendition("md.webp", { url: "https://evil.test/md.webp" })
            },
            hd: { gif: rendition("hd.gif") }
          }
        })
      ])
    );

    await expect(
      resolveKlipyShareUrl("https://klipy.com/memes/drake", {
        apiKey: "test-key",
        fetchImpl
      })
    ).resolves.toBe(url("hd.gif"));
  });

  test("falls back to sm renditions as a last resort", async () => {
    const { fetchImpl } = mockFetch(() =>
      itemsResponse([
        { file: { sm: { webp: { url: url("sm.webp"), size: 1_000 } } } }
      ])
    );

    await expect(
      resolveKlipyShareUrl("https://klipy.com/gifs/hello", {
        apiKey: "test-key",
        fetchImpl
      })
    ).resolves.toBe(url("sm.webp"));
  });

  test("falls back across md webp, hd webp, and sm gif renditions", async () => {
    const cases = [
      {
        file: {
          md: { webp: { url: url("md.webp"), size: 1_000 } },
          hd: { gif: { url: url("hd.gif"), size: 1_000 } }
        },
        expected: url("md.webp")
      },
      {
        file: {
          hd: { webp: { url: url("hd.webp"), size: 1_000 } },
          sm: { gif: { url: url("sm.gif"), size: 1_000 } }
        },
        expected: url("hd.webp")
      },
      {
        file: { sm: { gif: { url: url("sm.gif"), size: 1_000 } } },
        expected: url("sm.gif")
      }
    ];

    for (const { file, expected } of cases) {
      const { fetchImpl } = mockFetch(() => itemsResponse([{ file }]));

      await expect(
        resolveKlipyShareUrl("https://klipy.com/gifs/hello", {
          apiKey: "test-key",
          fetchImpl
        })
      ).resolves.toBe(expected);
    }
  });

  test("falls back to HTML metadata when no API key is provided", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      htmlResponse(ogImageHtml(url("hd.gif")))
    );

    await expect(
      resolveKlipyShareUrl("https://klipy.com/gifs/hello", { fetchImpl })
    ).resolves.toBe(url("hd.gif"));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://klipy.com/gifs/hello");
  });

  test("falls back to HTML for unmapped share paths", async () => {
    const unmapped = [
      "https://klipy.com/gifs/anya-anya-forger-anime-4/extra",
      "https://klipy.com/gifs/hello,world",
      "https://klipy.com/gifs/a%2Fb",
      "https://klipy.com/gifs/%ZZ",
      "https://klipy.com/constructor/hello"
    ];

    for (const share of unmapped) {
      const { fetchImpl, calls } = mockFetch(requestUrl =>
        requestUrl.startsWith("https://api.klipy.com")
          ? itemsResponse([klipyItem()])
          : htmlResponse(ogImageHtml(url("hd.gif")))
      );

      await expect(
        resolveKlipyShareUrl(share, { apiKey: "test-key", fetchImpl })
      ).resolves.toBe(url("hd.gif"));

      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(share);
    }
  });

  test("falls back to HTML when the items API fails", async () => {
    const apiFailures: Array<() => Response> = [
      () => jsonResponse({ result: false, message: "Invalid API key" }),
      () => jsonResponse({ message: "nope" }, 401),
      () => jsonResponse({ message: "nope" }, 403),
      () => jsonResponse({ message: "boom" }, 500),
      () => jsonResponse({ result: true }),
      () => jsonResponse({ result: true, data: { data: [] } }),
      () => {
        throw new Error("socket closed");
      }
    ];

    for (const apiFailure of apiFailures) {
      const { fetchImpl, calls } = mockFetch(requestUrl =>
        requestUrl.startsWith("https://api.klipy.com")
          ? apiFailure()
          : htmlResponse(ogImageHtml(url("hd.gif")))
      );

      await expect(
        resolveKlipyShareUrl("https://klipy.com/gifs/hello", {
          apiKey: "test-key",
          fetchImpl
        })
      ).resolves.toBe(url("hd.gif"));

      expect(calls).toHaveLength(2);
      expect(calls[0]?.url).toBe(
        "https://api.klipy.com/api/v1/test-key/gifs/items?slugs=hello"
      );
      expect(calls[1]?.url).toBe("https://klipy.com/gifs/hello");
    }
  });

  test("falls back to HTML when the API returns only non-GIF assets", async () => {
    const { fetchImpl, calls } = mockFetch(requestUrl =>
      requestUrl.startsWith("https://api.klipy.com")
        ? itemsResponse([
            klipyItem({
              type: "meme",
              file: {
                md: { gif: { url: url("md.jpg"), size: 1_000 } },
                sm: { gif: { url: url("sm.png"), size: 1_000 } }
              }
            })
          ])
        : htmlResponse(ogImageHtml(url("hd.gif")))
    );

    await expect(
      resolveKlipyShareUrl("https://klipy.com/memes/drake", {
        apiKey: "test-key",
        fetchImpl
      })
    ).resolves.toBe(url("hd.gif"));

    expect(calls).toHaveLength(2);
  });
});
