import { describe, expect, test } from "bun:test";

import { AppError } from "@/backend/lib/errors";
import { mockFetch } from "@/backend/tests/mock-fetch";

import { GIF_USER_AGENT } from "./constants";
import {
  extractHtmlMetaImage,
  fetchSharePageHead,
  type GifPageHead
} from "./http";

const SHARE_URL = "https://tenor.com/view/cat-123";
const CDN_URL = "https://media1.tenor.com/m/abc/cat.gif";

const htmlResponse = (html: string) =>
  new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" }
  });

const redirectResponse = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

function expectHtml(head: GifPageHead): { html: string; finalUrl: string } {
  if (head.kind !== "html") {
    throw new Error(`expected an html head, received ${head.kind}`);
  }
  return head;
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

describe("fetchSharePageHead", () => {
  test("requests the page with manual redirects and a timeout", async () => {
    const { fetchImpl, calls } = mockFetch(() => htmlResponse("<html></html>"));

    await fetchSharePageHead(SHARE_URL, { fetchImpl });

    expect(calls).toHaveLength(1);
    const init = calls[0]?.init;
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = init?.headers as Record<string, string>;
    expect(headers["user-agent"]).toBe(GIF_USER_AGENT);
    expect(headers["accept"]).toContain("text/html");
  });

  test("returns the html head of a share page", async () => {
    const html = `<html><head><meta name="twitter:image" content="${CDN_URL}"></head></html>`;
    const { fetchImpl } = mockFetch(() => htmlResponse(html));

    const head = expectHtml(await fetchSharePageHead(SHARE_URL, { fetchImpl }));

    expect(head.finalUrl).toBe(SHARE_URL);
    expect(head.html).toBe(html);
    expect(extractHtmlMetaImage(head.html, ["twitter:image"])).toBe(CDN_URL);
  });

  test("stops at a redirect onto an allowed CDN asset", async () => {
    const { fetchImpl, calls } = mockFetch(() => redirectResponse(CDN_URL));

    const head = await fetchSharePageHead(SHARE_URL, { fetchImpl });

    expect(head).toEqual({ kind: "direct", mediaUrl: CDN_URL });
    expect(calls).toHaveLength(1);
  });

  test("follows a relative redirect onto another share page", async () => {
    const { fetchImpl, calls } = mockFetch((url, init) =>
      init?.redirect === "manual" && url === SHARE_URL
        ? redirectResponse("/de/view/cat-456", 301)
        : htmlResponse("<html><head></head></html>")
    );

    const head = expectHtml(await fetchSharePageHead(SHARE_URL, { fetchImpl }));

    expect(calls.map(call => call.url)).toEqual([
      SHARE_URL,
      "https://tenor.com/de/view/cat-456"
    ]);
    expect(head.finalUrl).toBe("https://tenor.com/de/view/cat-456");
  });

  test("rejects a redirect to an unlisted host", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      redirectResponse("https://evil.test/cat.gif")
    );

    const error = await expectAppError(
      fetchSharePageHead(SHARE_URL, { fetchImpl })
    );

    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Unsupported GIF redirect");
    expect(calls).toHaveLength(1);
  });

  test("rejects a redirect without a location header", async () => {
    const { fetchImpl } = mockFetch(() => new Response(null, { status: 302 }));

    const error = await expectAppError(
      fetchSharePageHead(SHARE_URL, { fetchImpl })
    );

    expect(error.status).toBe(400);
  });

  test("stops after four redirects", async () => {
    let hop = 0;
    const { fetchImpl, calls } = mockFetch(() =>
      redirectResponse(`https://tenor.com/view/cat-${++hop}`)
    );

    const error = await expectAppError(
      fetchSharePageHead(SHARE_URL, { fetchImpl })
    );

    expect(error.body.message).toBe("Too many GIF redirects");
    expect(calls).toHaveLength(5);
  });

  test("returns a direct asset served with an image content type", async () => {
    const { fetchImpl, calls } = mockFetch(
      () =>
        new Response("GIF89a", {
          status: 200,
          headers: { "content-type": "image/gif" }
        })
    );

    const head = await fetchSharePageHead(CDN_URL, { fetchImpl });

    expect(head).toEqual({ kind: "direct", mediaUrl: CDN_URL });
    expect(calls).toHaveLength(1);
  });

  test("rejects non-html and non-image responses", async () => {
    const text = mockFetch(
      () =>
        new Response("nope", {
          status: 200,
          headers: { "content-type": "text/plain" }
        })
    );
    expect(
      (await expectAppError(fetchSharePageHead(SHARE_URL, text))).status
    ).toBe(400);

    const missing = mockFetch(() => new Response(null, { status: 404 }));
    expect(
      (await expectAppError(fetchSharePageHead(SHARE_URL, missing))).status
    ).toBe(400);
  });

  test("reports an unreachable provider", async () => {
    const { fetchImpl } = mockFetch(() => {
      throw new TypeError("fetch failed");
    });

    const error = await expectAppError(
      fetchSharePageHead(SHARE_URL, { fetchImpl })
    );
    expect(error.status).toBe(400);
  });

  test("caps the head read at 64 KB and cancels the body", async () => {
    const chunk = new Uint8Array(16 * 1024).fill(0x78);
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk.slice());
      },
      cancel() {
        cancelled = true;
      }
    });
    const { fetchImpl } = mockFetch(
      () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/html" }
        })
    );

    const head = expectHtml(await fetchSharePageHead(SHARE_URL, { fetchImpl }));

    expect(head.html.length).toBe(64 * 1024);
    expect(cancelled).toBe(true);
  });

  test("caps a single oversized chunk at 64 KB", async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(100 * 1024).fill(0x78));
        controller.enqueue(encoder.encode("</head><body>more</body>"));
        controller.close();
      },
      cancel() {
        cancelled = true;
      }
    });
    const { fetchImpl } = mockFetch(
      () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/html" }
        })
    );

    const head = expectHtml(await fetchSharePageHead(SHARE_URL, { fetchImpl }));

    expect(head.html.length).toBe(64 * 1024);
    expect(cancelled).toBe(true);
  });

  test("reports an unreadable html body", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("<html><head>"));
        controller.error(new Error("stream failed"));
      }
    });
    const { fetchImpl } = mockFetch(
      () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/html" }
        })
    );

    const error = await expectAppError(
      fetchSharePageHead(SHARE_URL, { fetchImpl })
    );
    expect(error.status).toBe(400);
    expect(error.body.message).toBe("Could not read that GIF page");
  });

  test("stops reading once the head closes", async () => {
    const closing = `<html><head><meta property="og:image" content="${CDN_URL}"></head>`;
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(closing));
        controller.enqueue(encoder.encode("<body>" + "x".repeat(48 * 1024)));
        controller.close();
      },
      cancel() {
        cancelled = true;
      }
    });
    const { fetchImpl } = mockFetch(
      () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/html" }
        })
    );

    const head = expectHtml(await fetchSharePageHead(SHARE_URL, { fetchImpl }));

    expect(head.html).toBe(closing);
    expect(cancelled).toBe(true);
  });
});

describe("extractHtmlMetaImage", () => {
  const tags = ["twitter:image", "og:image"] as const;

  test("prefers earlier tags and decodes entities", () => {
    const html = [
      `<meta property="og:image" content="${CDN_URL}">`,
      `<meta name="twitter:image" content="${CDN_URL}?x=1&amp;y=2">`
    ].join("");

    expect(extractHtmlMetaImage(html, tags)).toBe(`${CDN_URL}?x=1&y=2`);
  });

  test("accepts single-quoted and unquoted attributes", () => {
    expect(
      extractHtmlMetaImage(
        `<meta name='twitter:image' content='${CDN_URL}'>`,
        tags
      )
    ).toBe(CDN_URL);
    expect(
      extractHtmlMetaImage(`<meta name=og:image content=${CDN_URL}>`, tags)
    ).toBe(CDN_URL);
  });

  test("ignores unlisted tags and unallowlisted assets", () => {
    expect(
      extractHtmlMetaImage(
        `<meta property="og:image" content="https://evil.test/cat.gif">`,
        tags
      )
    ).toBeNull();
    expect(
      extractHtmlMetaImage(
        `<meta property="og:video" content="${CDN_URL}">`,
        tags
      )
    ).toBeNull();
    expect(extractHtmlMetaImage("<html><head></head></html>", tags)).toBeNull();
  });

  test("keeps scanning past non-gif tags with the same key", () => {
    const html = [
      `<meta property="og:image" content="https://media.giphy.com/media/AbCdEf1234/200_s.png">`,
      `<meta property="og:image" content="https://evil.test/poster.gif">`,
      `<meta property="og:image" content="${CDN_URL}">`
    ].join("");

    expect(extractHtmlMetaImage(html, tags)).toBe(CDN_URL);
  });

  test("indexes both property and name on one tag", () => {
    expect(
      extractHtmlMetaImage(
        `<meta property="og:video" name="twitter:image" content="${CDN_URL}">`,
        tags
      )
    ).toBe(CDN_URL);
  });

  test("leaves malformed numeric entities intact", () => {
    const content = `${CDN_URL}?x=&#123abc;`;
    expect(
      extractHtmlMetaImage(
        `<meta name="twitter:image" content="${content}">`,
        tags
      )
    ).toBe(content);
  });
});
