import { GIF_PICKER_PAGE_SIZE, type GifContentRating } from "@/shared/gifs";

import {
  firstAllowedMediaUrl,
  firstRendition,
  isRecord,
  readNonEmptyString
} from "./helpers";
import {
  GifProviderError,
  type GifResolverContext,
  type GifSearchContext,
  type GifSearchPage,
  type GifSearchProviderAdapter,
  type GifShareResolver
} from "./types";
import { createHtmlMetaResolver, requestGifProviderJson } from "../http";
import type { GifPickerItem } from "../model";

const KLIPY_META_TAGS = [
  "og:image",
  "og:image:url",
  "twitter:image",
  "twitter:image:src"
] as const;

const KLIPY_API_BASE = "https://api.klipy.com/api/v1";

const KLIPY_CONTENT_FILTERS: Record<GifContentRating, string> = {
  g: "high",
  pg: "medium",
  "pg-13": "low",
  off: "off"
};

type KlipyItemsResource = "gifs" | "stickers" | "static-memes";

const SHARE_RESOURCE_BY_CATEGORY = new Map<string, KlipyItemsResource>([
  ["gifs", "gifs"],
  ["ai-gifs", "gifs"],
  ["stickers", "stickers"],
  ["memes", "static-memes"]
]);

function parseKlipyShareTarget(
  sourceUrl: string
): { resource: KlipyItemsResource; slug: string } | null {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    return null;
  }

  const segments = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (segments.length !== 2) return null;

  const resource = SHARE_RESOURCE_BY_CATEGORY.get(segments[0]!.toLowerCase());
  if (!resource) return null;

  let slug: string;
  try {
    slug = decodeURIComponent(segments[1]!).trim();
  } catch {
    return null;
  }
  if (!slug || slug.includes(",") || slug.includes("/")) return null;

  return { resource, slug };
}

function buildItemsUrl(
  apiKey: string,
  resource: KlipyItemsResource,
  slug: string
): string {
  const url = new URL(
    `${KLIPY_API_BASE}/${encodeURIComponent(apiKey)}/${resource}/items`
  );
  url.searchParams.set("slugs", slug);
  return url.toString();
}

function extractShareMediaUrl(body: unknown): string | null {
  if (!isRecord(body) || body["result"] !== true) return null;
  const data = body["data"];
  if (!isRecord(data) || !Array.isArray(data["data"])) return null;

  for (const rawItem of data["data"]) {
    if (!isRecord(rawItem) || !isRecord(rawItem["file"])) continue;
    const file = rawItem["file"];
    const md = isRecord(file["md"]) ? file["md"] : null;
    const hd = isRecord(file["hd"]) ? file["hd"] : null;
    const sm = isRecord(file["sm"]) ? file["sm"] : null;

    const mediaUrl = firstAllowedMediaUrl([
      md?.["gif"],
      md?.["webp"],
      hd?.["gif"],
      hd?.["webp"],
      sm?.["gif"],
      sm?.["webp"]
    ]);
    if (mediaUrl) return mediaUrl;
  }
  return null;
}

async function resolveFromKlipyApi(
  sourceUrl: string,
  apiKey: string,
  ctx: GifResolverContext
): Promise<string | null> {
  const target = parseKlipyShareTarget(sourceUrl);
  if (!target) return null;

  try {
    const body = await requestGifProviderJson(
      buildItemsUrl(apiKey, target.resource, target.slug),
      ctx
    );
    return extractShareMediaUrl(body);
  } catch {
    return null;
  }
}

const resolveKlipyShareHtml = createHtmlMetaResolver(KLIPY_META_TAGS);

export const resolveKlipyShareUrl: GifShareResolver = async (
  sourceUrl,
  ctx
) => {
  if (ctx.apiKey) {
    const fromApi = await resolveFromKlipyApi(sourceUrl, ctx.apiKey, ctx);
    if (fromApi) return fromApi;
  }
  return resolveKlipyShareHtml(sourceUrl, ctx);
};

function readPage(cursor: string | null): number {
  const parsed = cursor === null ? 1 : Number.parseInt(cursor, 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function buildUrl(
  apiKey: string,
  path: "trending" | "search",
  page: number,
  perPage: number,
  ctx: GifSearchContext,
  query?: string
): string {
  const url = new URL(
    `${KLIPY_API_BASE}/${encodeURIComponent(apiKey)}/gifs/${path}`
  );
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("format_filter", "webp,gif");
  url.searchParams.set(
    "content_filter",
    KLIPY_CONTENT_FILTERS[ctx.contentRating]
  );
  url.searchParams.set("customer_id", ctx.customerId);
  if (query !== undefined) url.searchParams.set("q", query);
  return url.toString();
}

async function fetchPage(
  path: "trending" | "search",
  cursor: string | null,
  ctx: GifSearchContext,
  options: { query?: string; perPage?: number } = {}
): Promise<GifSearchPage> {
  const page = readPage(cursor);
  const body = await requestGifProviderJson(
    buildUrl(
      ctx.apiKey,
      path,
      page,
      options.perPage ?? GIF_PICKER_PAGE_SIZE,
      ctx,
      options.query
    ),
    ctx
  );

  if (!isRecord(body)) throw new GifProviderError("unavailable");
  // Klipy answers HTTP 200 with `result: false` for rejected/invalid keys.
  if (body["result"] === false) throw new GifProviderError("auth");

  const data = body["data"];
  if (
    body["result"] !== true ||
    !isRecord(data) ||
    !Array.isArray(data["data"])
  ) {
    throw new GifProviderError("unavailable");
  }

  const rawItems = data["data"];
  const items: GifPickerItem[] = [];
  for (const rawItem of rawItems) {
    const item = readItem(rawItem);
    if (item) items.push(item);
  }

  return {
    items,
    nextCursor: data["has_next"] === true ? String(page + 1) : null
  };
}

function readItem(raw: unknown): GifPickerItem | null {
  if (!isRecord(raw) || raw["type"] !== "gif") return null;

  const rawId = raw["id"];
  const id =
    typeof rawId === "number" && Number.isFinite(rawId)
      ? String(rawId)
      : readNonEmptyString(rawId);
  if (!id) return null;

  const file = isRecord(raw["file"]) ? raw["file"] : null;
  if (!file) return null;

  const sm = isRecord(file["sm"]) ? file["sm"] : null;
  const md = isRecord(file["md"]) ? file["md"] : null;
  const hd = isRecord(file["hd"]) ? file["hd"] : null;

  const preview = firstRendition([sm?.["webp"], sm?.["gif"]]);
  if (!preview) return null;

  const media = firstRendition([md?.["gif"], md?.["webp"], hd?.["gif"]]);
  if (!media) return null;

  return {
    id,
    title: typeof raw["title"] === "string" ? raw["title"] : "",
    preview,
    media
  };
}

export const klipySearchProvider: GifSearchProviderAdapter = {
  trending: (cursor, ctx) => fetchPage("trending", cursor, ctx),
  search: (query, cursor, ctx) => fetchPage("search", cursor, ctx, { query }),
  async verifyKey(ctx) {
    await fetchPage("trending", null, ctx, { perPage: 1 });
  }
};
