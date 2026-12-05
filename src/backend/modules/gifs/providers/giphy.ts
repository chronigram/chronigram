import {
  GIF_PICKER_PAGE_SIZE,
  type GifContentRating,
  isAllowedGifMediaUrl
} from "@/shared/gifs";

import {
  firstRendition,
  isRecord,
  readNonEmptyString,
  readNonNegativeInt
} from "./helpers";
import {
  GifProviderError,
  type GifSearchContext,
  type GifSearchPage,
  type GifSearchProviderAdapter,
  type GifShareResolver
} from "./types";
import {
  GIF_REQUEST_TIMEOUT_MS,
  GIF_USER_AGENT,
  MAX_METADATA_BYTES
} from "../constants";
import {
  type BoundedText,
  cancelResponseBody,
  extractHtmlMetaImage,
  fetchSharePageHead,
  readBoundedText,
  requestGifProviderJson
} from "../http";
import type { GifPickerItem } from "../model";

const GIPHY_META_TAGS = [
  "og:image",
  "og:image:url",
  "twitter:image",
  "twitter:image:src"
] as const;

const GIPHY_OEMBED_ENDPOINT = "https://giphy.com/services/oembed";
const GIPHY_API_BASE = "https://api.giphy.com/v1/gifs";

const GIPHY_QUERY_LIMIT = 50;

const GIPHY_RATINGS: Record<GifContentRating, string | null> = {
  g: "g",
  pg: "pg",
  "pg-13": "pg-13",
  off: null
};

async function resolveFromOembed(
  sourceUrl: string,
  fetchImpl: typeof fetch
): Promise<string | null> {
  const endpoint = `${GIPHY_OEMBED_ENDPOINT}?url=${encodeURIComponent(sourceUrl)}`;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      redirect: "manual",
      headers: { accept: "application/json", "user-agent": GIF_USER_AGENT },
      signal: AbortSignal.timeout(GIF_REQUEST_TIMEOUT_MS)
    });
  } catch {
    return null;
  }

  if (response.status !== 200) {
    await cancelResponseBody(response);
    return null;
  }

  let body: BoundedText;
  try {
    body = await readBoundedText(response, { maxBytes: MAX_METADATA_BYTES });
  } catch {
    return null;
  }
  if (body.truncated) return null;

  try {
    const data: unknown = JSON.parse(body.text);
    const url = (data as { url?: unknown } | null)?.url;
    return typeof url === "string" && isAllowedGifMediaUrl(url) ? url : null;
  } catch {
    return null;
  }
}

export const resolveGiphyShareUrl: GifShareResolver = async (
  sourceUrl,
  ctx
) => {
  const head = await fetchSharePageHead(sourceUrl, ctx);
  if (head.kind === "direct") return head.mediaUrl;

  const fromMeta = extractHtmlMetaImage(head.html, GIPHY_META_TAGS);
  if (fromMeta) return fromMeta;

  return resolveFromOembed(head.finalUrl, ctx.fetchImpl ?? fetch);
};

function readOffset(cursor: string | null): number {
  const parsed = cursor === null ? 0 : Number.parseInt(cursor, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function buildUrl(
  path: "trending" | "search",
  limit: number,
  offset: number,
  ctx: GifSearchContext,
  query?: string
): string {
  const url = new URL(`${GIPHY_API_BASE}/${path}`);
  url.searchParams.set("api_key", ctx.apiKey);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));

  const rating = GIPHY_RATINGS[ctx.contentRating];
  if (rating !== null) url.searchParams.set("rating", rating);

  if (query !== undefined) {
    url.searchParams.set("q", query.slice(0, GIPHY_QUERY_LIMIT));
  }
  return url.toString();
}

async function fetchPage(
  path: "trending" | "search",
  cursor: string | null,
  ctx: GifSearchContext,
  options: { query?: string; limit?: number } = {}
): Promise<GifSearchPage> {
  const offset = readOffset(cursor);
  const body = await requestGifProviderJson(
    buildUrl(
      path,
      options.limit ?? GIF_PICKER_PAGE_SIZE,
      offset,
      ctx,
      options.query
    ),
    ctx
  );

  if (!isRecord(body)) throw new GifProviderError("unavailable");
  if (!Array.isArray(body["data"])) throw new GifProviderError("unavailable");

  const rawItems = body["data"];
  const items: GifPickerItem[] = [];
  for (const rawItem of rawItems) {
    const item = readItem(rawItem);
    if (item) items.push(item);
  }

  const pagination = isRecord(body["pagination"]) ? body["pagination"] : null;
  const totalCount = readNonNegativeInt(pagination?.["total_count"]);
  const rawCount = readNonNegativeInt(pagination?.["count"]) ?? rawItems.length;
  const nextOffset = offset + rawCount;

  return {
    items,
    nextCursor:
      rawCount > 0 && totalCount !== null && nextOffset < totalCount
        ? String(nextOffset)
        : null
  };
}

function readItem(raw: unknown): GifPickerItem | null {
  if (!isRecord(raw)) return null;

  const id = readNonEmptyString(raw["id"]);
  if (!id) return null;

  const images = isRecord(raw["images"]) ? raw["images"] : null;
  if (!images) return null;

  const fixedWidth = isRecord(images["fixed_width"])
    ? images["fixed_width"]
    : null;
  if (!fixedWidth) return null;

  const preview = firstRendition([
    {
      url: fixedWidth["webp"],
      width: fixedWidth["width"],
      height: fixedWidth["height"],
      size: fixedWidth["webp_size"]
    },
    fixedWidth
  ]);
  if (!preview) return null;

  const media = firstRendition([
    images["downsized_medium"],
    images["original"],
    fixedWidth
  ]);
  if (!media) return null;

  return {
    id,
    title: typeof raw["title"] === "string" ? raw["title"] : "",
    preview,
    media
  };
}

export const giphySearchProvider: GifSearchProviderAdapter = {
  trending: (cursor, ctx) => fetchPage("trending", cursor, ctx),
  search: (query, cursor, ctx) => fetchPage("search", cursor, ctx, { query }),
  async verifyKey(ctx) {
    await fetchPage("trending", null, ctx, { limit: 1 });
  }
};
