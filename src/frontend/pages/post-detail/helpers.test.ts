import { describe, expect, test } from "bun:test";

import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import {
  applyPastedGifExtraction,
  applySubmitGifExtraction,
  applyWhitespaceGifExtraction,
  fetchGifAsFile,
  restoreGifToken
} from "./helpers";

const TENOR_SHARE = "https://tenor.com/view/cat-123";
const TENOR_CDN = "https://media.tenor.com/abc/cat.gif";
const GIPHY_DIRECT = "https://giphy.com/gifs/cat-AbCdEf123456";
const GIPHY_CDN = "https://media.giphy.com/media/AbCdEf123456/giphy.gif";

const GIF89A_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50
]);

describe("applyPastedGifExtraction", () => {
  test("strips standalone pasted URL into empty body", () => {
    const res = applyPastedGifExtraction("", 0, 0, TENOR_SHARE, 1000);
    expect(res).toEqual({
      nextBody: "",
      nextCursor: 0,
      restoreBody: TENOR_SHARE,
      restoreToken: TENOR_SHARE,
      parsed: { kind: "resolve", provider: "tenor", sourceUrl: TENOR_SHARE }
    });
  });

  test("collapses duplicate spaces when pasted mid-sentence", () => {
    const res = applyPastedGifExtraction(
      "hello world",
      6,
      6,
      `${TENOR_SHARE} `,
      1000
    );
    expect(res?.nextBody).toBe("hello world");
    expect(res?.nextCursor).toBe(6);
    expect(res?.restoreBody).toBe(`hello ${TENOR_SHARE} world`);
  });

  test("preserves surrounding text inside pasted string", () => {
    const res = applyPastedGifExtraction(
      "",
      0,
      0,
      `look ${TENOR_SHARE} cool`,
      1000
    );
    expect(res?.nextBody).toBe("look cool");
    expect(res?.nextCursor).toBe(5);
  });

  test("extracts bare URL from surrounding brackets and trailing punctuation", () => {
    const pasted = `look (${TENOR_SHARE})!`;
    const res = applyPastedGifExtraction("", 0, 0, pasted, 1000);
    expect(res?.nextBody).not.toContain(TENOR_SHARE);
    expect(res?.nextBody).toContain("look");
    expect(res?.nextBody).toContain("!");
    expect(res?.restoreBody).toBe(pasted);
    expect(res?.restoreToken).toBe(TENOR_SHARE);
    expect(res?.parsed).toEqual({
      kind: "resolve",
      provider: "tenor",
      sourceUrl: TENOR_SHARE
    });
  });

  test("returns null for plain text without a GIF URL", () => {
    expect(applyPastedGifExtraction("hi", 2, 2, " there", 1000)).toBeNull();
  });
});

describe("applyWhitespaceGifExtraction", () => {
  test("handles standalone URL followed by space", () => {
    const res = applyWhitespaceGifExtraction(
      TENOR_SHARE,
      `${TENOR_SHARE} `,
      TENOR_SHARE.length + 1
    );
    expect(res?.nextBody).toBe("");
    expect(res?.nextCursor).toBe(0);
  });

  test("handles standalone URL followed by newline", () => {
    const res = applyWhitespaceGifExtraction(
      TENOR_SHARE,
      `${TENOR_SHARE}\n`,
      TENOR_SHARE.length + 1
    );
    expect(res?.nextBody).toBe("");
    expect(res?.nextCursor).toBe(0);
  });

  test("handles trailing space after prefix and URL", () => {
    const prev = `mood ${TENOR_SHARE}`;
    const next = `${prev} `;
    const res = applyWhitespaceGifExtraction(prev, next, next.length);
    expect(res?.nextBody).toBe("mood ");
    expect(res?.nextCursor).toBe(5);
  });

  test("handles newline after space-separated prefix and URL", () => {
    const prev = `mood ${TENOR_SHARE}`;
    const next = `${prev}\n`;
    const res = applyWhitespaceGifExtraction(prev, next, next.length);
    expect(res?.nextBody).toBe("mood\n");
    expect(res?.nextCursor).toBe(5);
  });

  test("handles newline after newline-separated prefix and URL", () => {
    const prev = `mood\n${TENOR_SHARE}`;
    const next = `${prev}\n`;
    const res = applyWhitespaceGifExtraction(prev, next, next.length);
    expect(res?.nextBody).toBe("mood\n");
    expect(res?.nextCursor).toBe(5);
  });

  test("collapses space when typed mid-sentence", () => {
    const prev = `mood ${TENOR_SHARE} world`;
    const cursor = `mood ${TENOR_SHARE} `.length;
    const next = `mood ${TENOR_SHARE}  world`;
    const res = applyWhitespaceGifExtraction(prev, next, cursor);
    expect(res?.nextBody).toBe("mood world");
    expect(res?.nextCursor).toBe(5);
  });

  test("ignores deletions and multi-character edits", () => {
    expect(
      applyWhitespaceGifExtraction(`${TENOR_SHARE} `, TENOR_SHARE, 10)
    ).toBeNull();
    expect(
      applyWhitespaceGifExtraction(
        "",
        `${TENOR_SHARE} `,
        TENOR_SHARE.length + 1
      )
    ).toBeNull();
  });
});

describe("applySubmitGifExtraction", () => {
  test("extracts GIF URL and trims remaining text", () => {
    expect(applySubmitGifExtraction(`mood ${TENOR_SHARE} cool`)).toEqual({
      strippedBody: "mood cool",
      parsed: { kind: "resolve", provider: "tenor", sourceUrl: TENOR_SHARE }
    });
    expect(applySubmitGifExtraction(TENOR_SHARE)?.strippedBody).toBe("");
    expect(applySubmitGifExtraction("just text")).toBeNull();
  });

  test("extracts bare URL from surrounding brackets and trailing punctuation", () => {
    const res = applySubmitGifExtraction(`look (${TENOR_SHARE})!`);
    expect(res?.strippedBody).not.toContain(TENOR_SHARE);
    expect(res?.strippedBody).toContain("look");
    expect(res?.strippedBody).toContain("!");
    expect(res?.parsed).toEqual({
      kind: "resolve",
      provider: "tenor",
      sourceUrl: TENOR_SHARE
    });
  });
});

describe("restoreGifToken", () => {
  test("restores exact restoreBody when body is unchanged", () => {
    expect(
      restoreGifToken(
        "look cool",
        "look cool",
        TENOR_SHARE,
        5,
        1000,
        `look ${TENOR_SHARE} cool`
      )
    ).toBe(`look ${TENOR_SHARE} cool`);
  });

  test("restores token at restoreIndex when body is unchanged without restoreBody", () => {
    expect(
      restoreGifToken("mood world", "mood world", TENOR_SHARE, 5, 1000)
    ).toBe(`mood ${TENOR_SHARE} world`);
  });

  test("appends token with space when user kept typing", () => {
    expect(
      restoreGifToken("mood more text", "mood ", TENOR_SHARE, 5, 1000)
    ).toBe(`mood more text ${TENOR_SHARE}`);
  });
});

describe("fetchGifAsFile", () => {
  test("fetches direct GIF URL without calling resolver and sniffs image/gif", async () => {
    let resolverCalls = 0;
    const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];

    const file = await fetchGifAsFile(
      {
        kind: "direct",
        provider: "giphy",
        sourceUrl: GIPHY_DIRECT,
        mediaUrl: GIPHY_CDN
      },
      {
        resolveUrl: async () => {
          resolverCalls += 1;
          return TENOR_CDN;
        },
        signal: new AbortController().signal,
        fetchImpl: async (input, init) => {
          fetchCalls.push({ url: String(input), init });
          return new Response(GIF89A_BYTES, { status: 200 });
        }
      }
    );

    expect(resolverCalls).toBe(0);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.url).toBe(GIPHY_CDN);
    expect(fetchCalls[0]?.init?.mode).toBe("cors");
    expect(fetchCalls[0]?.init?.credentials).toBe("omit");
    expect(fetchCalls[0]?.init?.referrerPolicy).toBe("no-referrer");
    expect(file.type).toBe("image/gif");
    expect(file.name).toBe("gif.gif");
  });

  test("resolves opaque share URL and sniffs image/webp", async () => {
    const file = await fetchGifAsFile(
      { kind: "resolve", provider: "tenor", sourceUrl: TENOR_SHARE },
      {
        resolveUrl: async () => "https://media.tenor.com/abc/cat.webp",
        signal: new AbortController().signal,
        fetchImpl: async () => new Response(WEBP_BYTES, { status: 200 })
      }
    );

    expect(file.type).toBe("image/webp");
    expect(file.name).toBe("gif.webp");
  });

  test("rejects disallowed resolved URLs", async () => {
    await expect(
      fetchGifAsFile(
        { kind: "resolve", provider: "tenor", sourceUrl: TENOR_SHARE },
        {
          resolveUrl: async () => "https://evil.example/cat.gif",
          signal: new AbortController().signal,
          fetchImpl: async () => new Response(GIF89A_BYTES, { status: 200 })
        }
      )
    ).rejects.toThrow("Unsupported GIF link");
  });

  test("rejects payloads with non-GIF/WebP magic bytes", async () => {
    await expect(
      fetchGifAsFile(
        {
          kind: "direct",
          provider: "tenor",
          sourceUrl: TENOR_CDN,
          mediaUrl: TENOR_CDN
        },
        {
          resolveUrl: async () => TENOR_CDN,
          signal: new AbortController().signal,
          fetchImpl: async () =>
            new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
              status: 200
            })
        }
      )
    ).rejects.toThrow("Link did not return a GIF or WebP image");
  });

  test("rejects responses declaring content-length above MAX_IMAGE_SIZE_BYTES", async () => {
    await expect(
      fetchGifAsFile(
        {
          kind: "direct",
          provider: "tenor",
          sourceUrl: TENOR_CDN,
          mediaUrl: TENOR_CDN
        },
        {
          resolveUrl: async () => TENOR_CDN,
          signal: new AbortController().signal,
          fetchImpl: async () =>
            new Response(GIF89A_BYTES, {
              status: 200,
              headers: { "content-length": String(MAX_IMAGE_SIZE_BYTES + 1) }
            })
        }
      )
    ).rejects.toThrow("GIF exceeds the 25 MB limit");
  });

  test("cancels chunked stream exceeding MAX_IMAGE_SIZE_BYTES without content-length", async () => {
    let cancelled = false;
    const chunkSize = 9 * 1024 * 1024;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(chunkSize));
      },
      cancel() {
        cancelled = true;
      }
    });

    await expect(
      fetchGifAsFile(
        {
          kind: "direct",
          provider: "tenor",
          sourceUrl: TENOR_CDN,
          mediaUrl: TENOR_CDN
        },
        {
          resolveUrl: async () => TENOR_CDN,
          signal: new AbortController().signal,
          fetchImpl: async () => new Response(stream, { status: 200 })
        }
      )
    ).rejects.toThrow("GIF exceeds the 25 MB limit");
    expect(cancelled).toBe(true);
  });

  test("maps non-abort TypeError to friendly download error and preserves AbortError", async () => {
    await expect(
      fetchGifAsFile(
        {
          kind: "direct",
          provider: "tenor",
          sourceUrl: TENOR_CDN,
          mediaUrl: TENOR_CDN
        },
        {
          resolveUrl: async () => TENOR_CDN,
          signal: new AbortController().signal,
          fetchImpl: async () => {
            throw new TypeError("Failed to fetch");
          }
        }
      )
    ).rejects.toThrow("Could not download GIF");

    const controller = new AbortController();
    const abortErr = new DOMException("Aborted", "AbortError");
    controller.abort(abortErr);

    try {
      await fetchGifAsFile(
        {
          kind: "direct",
          provider: "tenor",
          sourceUrl: TENOR_CDN,
          mediaUrl: TENOR_CDN
        },
        {
          resolveUrl: async () => TENOR_CDN,
          signal: controller.signal,
          fetchImpl: async () => {
            throw abortErr;
          }
        }
      );
      expect.unreachable();
    } catch (err) {
      expect(err).toBe(abortErr);
    }
  });
});
