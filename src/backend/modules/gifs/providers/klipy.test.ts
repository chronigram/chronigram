import { describe, expect, test } from "bun:test";

import { mockFetch } from "@/backend/tests/mock-fetch";
import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import { klipySearchProvider } from "./klipy";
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
