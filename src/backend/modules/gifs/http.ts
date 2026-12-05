import { badRequest } from "@/backend/lib/errors";
import { isAllowedGifMediaUrl, parseGifUrl } from "@/shared/gifs";

import {
  GIF_REQUEST_TIMEOUT_MS,
  GIF_USER_AGENT,
  MAX_METADATA_BYTES
} from "./constants";
import {
  GifProviderError,
  type GifResolverContext,
  type GifShareResolver
} from "./providers/types";

const MAX_REDIRECTS = 4;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const IMAGE_CONTENT_TYPES = new Set(["image/gif", "image/webp"]);
const HTML_ACCEPT = "text/html,application/xhtml+xml";
const JSON_ACCEPT = "application/json";
const HTML_HEAD_CLOSE = /<\/head>/i;

const META_TAG = /<meta\b[^>]*>/gi;
const ATTRIBUTE = /([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">"
};

export type GifPageHead =
  | { kind: "direct"; mediaUrl: string }
  | { kind: "html"; finalUrl: string; html: string };

export async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    return;
  }
}

export async function requestGifProviderJson(
  url: string,
  ctx: GifResolverContext
): Promise<unknown> {
  const fetchImpl = ctx.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      redirect: "manual",
      headers: { accept: JSON_ACCEPT, "user-agent": GIF_USER_AGENT },
      signal: AbortSignal.timeout(GIF_REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new GifProviderError("unavailable");
  }

  if (response.status === 401 || response.status === 403) {
    await cancelResponseBody(response);
    throw new GifProviderError("auth");
  }

  if (response.status !== 200) {
    await cancelResponseBody(response);
    throw new GifProviderError("unavailable");
  }

  try {
    return await response.json();
  } catch {
    throw new GifProviderError("unavailable");
  }
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(#[0-9]+|#x[0-9a-f]+|[a-z]+);/gi,
    (match, code: string) => {
      if (code.startsWith("#")) {
        const digits = code.slice(1);
        const codePoint =
          digits[0]?.toLowerCase() === "x"
            ? Number.parseInt(digits.slice(1), 16)
            : Number.parseInt(digits, 10);
        if (
          !Number.isInteger(codePoint) ||
          codePoint <= 0 ||
          codePoint > 0x10ffff
        ) {
          return match;
        }
        return String.fromCodePoint(codePoint);
      }
      return NAMED_ENTITIES[code.toLowerCase()] ?? match;
    }
  );
}

function readAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase();
    if (!name || name in attrs) continue;
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function contentTypeHeader(response: Response): string {
  return (response.headers.get("content-type") ?? "")
    .split(";", 1)[0]!
    .trim()
    .toLowerCase();
}

function resolveLocation(location: string, base: string): string | null {
  try {
    return new URL(location, base).href;
  } catch {
    return null;
  }
}

export interface BoundedText {
  text: string;
  truncated: boolean;
}

export async function readBoundedText(
  response: Response,
  options: { maxBytes: number; stopAt?: (text: string) => boolean }
): Promise<BoundedText> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", truncated: false };

  const decoder = new TextDecoder();
  let text = "";
  let bytesRead = 0;
  let truncated = false;

  try {
    while (bytesRead < options.maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;

      const remaining = options.maxBytes - bytesRead;
      const slice =
        value.byteLength > remaining ? value.subarray(0, remaining) : value;
      if (slice.byteLength < value.byteLength) truncated = true;

      bytesRead += slice.byteLength;
      text += decoder.decode(slice, { stream: true });

      if (truncated || options.stopAt?.(text)) break;
    }

    if (!truncated && bytesRead >= options.maxBytes) {
      truncated = !(await reader.read()).done;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {}
  }

  return { text: text + decoder.decode(), truncated };
}

async function readHeadHtml(response: Response): Promise<string> {
  const { text } = await readBoundedText(response, {
    maxBytes: MAX_METADATA_BYTES,
    stopAt: current => HTML_HEAD_CLOSE.test(current)
  });
  return text;
}

export async function fetchSharePageHead(
  startUrl: string,
  ctx: GifResolverContext
): Promise<GifPageHead> {
  const fetchImpl = ctx.fetchImpl ?? fetch;
  let currentUrl = startUrl;
  let redirects = 0;

  while (true) {
    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        redirect: "manual",
        headers: { accept: HTML_ACCEPT, "user-agent": GIF_USER_AGENT },
        signal: AbortSignal.timeout(GIF_REQUEST_TIMEOUT_MS)
      });
    } catch {
      throw badRequest("Could not reach that GIF link");
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      await cancelResponseBody(response);
      if (!location) throw badRequest("Unsupported GIF redirect");
      if (redirects === MAX_REDIRECTS)
        throw badRequest("Too many GIF redirects");

      const nextUrl = resolveLocation(location, currentUrl);
      const next = nextUrl ? parseGifUrl(nextUrl) : null;
      if (!next) throw badRequest("Unsupported GIF redirect");
      if (next.kind === "direct")
        return { kind: "direct", mediaUrl: next.mediaUrl };

      redirects += 1;
      currentUrl = next.sourceUrl;
      continue;
    }

    if (response.status !== 200) {
      await cancelResponseBody(response);
      throw badRequest("Could not find a GIF at that link");
    }

    const contentType = contentTypeHeader(response);
    if (
      isAllowedGifMediaUrl(currentUrl) &&
      IMAGE_CONTENT_TYPES.has(contentType)
    ) {
      await cancelResponseBody(response);
      return { kind: "direct", mediaUrl: currentUrl };
    }

    if (!contentType.startsWith("text/html")) {
      await cancelResponseBody(response);
      throw badRequest("Could not find a GIF at that link");
    }

    try {
      return {
        kind: "html",
        finalUrl: currentUrl,
        html: await readHeadHtml(response)
      };
    } catch {
      throw badRequest("Could not read that GIF page");
    }
  }
}

export function extractHtmlMetaImage(
  html: string,
  tagPriority: readonly string[]
): string | null {
  const candidates = new Map<string, string[]>();
  for (const match of html.matchAll(META_TAG)) {
    const attrs = readAttributes(match[0]);
    const content = attrs["content"]?.trim();
    if (!content || !isAllowedGifMediaUrl(content)) continue;

    for (const key of metaKeys(attrs)) {
      const values = candidates.get(key);
      if (values) {
        values.push(content);
      } else {
        candidates.set(key, [content]);
      }
    }
  }

  for (const tag of tagPriority) {
    const candidate = candidates.get(tag.toLowerCase())?.[0];
    if (candidate) return candidate;
  }
  return null;
}

function metaKeys(attrs: Record<string, string>): string[] {
  const keys = new Set<string>();
  for (const key of [attrs["property"], attrs["name"]]) {
    if (key) keys.add(key.toLowerCase());
  }
  return [...keys];
}

export function createHtmlMetaResolver(
  tagPriority: readonly string[]
): GifShareResolver {
  return async (sourceUrl, ctx) => {
    const head = await fetchSharePageHead(sourceUrl, ctx);
    return head.kind === "direct"
      ? head.mediaUrl
      : extractHtmlMetaImage(head.html, tagPriority);
  };
}
