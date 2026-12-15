import { eq } from "drizzle-orm";
import { createHmac } from "node:crypto";

import { gifPickerSettings } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError, badRequest } from "@/backend/lib/errors";
import { getLogger } from "@/backend/lib/logger";
import { ErrorCode } from "@/shared/errors";
import {
  type GifContentRating,
  type GifSearchProvider,
  isAllowedGifMediaUrl,
  parseGifUrl
} from "@/shared/gifs";

import {
  GIF_CACHE_MAX_ENTRIES,
  GIF_SEARCH_TTL_MS,
  GIF_SETTINGS_ID,
  GIF_TRENDING_TTL_MS
} from "./constants";
import type {
  AdminGifSettingsResponse,
  GifPickerConfigResponse,
  GifPickerPageResponse,
  TestGifKeyBody,
  UpdateGifSettingsBody
} from "./model";
import { GIF_SEARCH_PROVIDERS, GIF_SHARE_RESOLVERS } from "./providers";
import { GifProviderError } from "./providers/types";

const log = getLogger(["app", "gifs"]);

interface ResolveGifDeps {
  fetchImpl?: typeof fetch;
}

type GifServiceDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
};

export async function resolveGifShareUrl(
  rawUrl: string,
  deps?: ResolveGifDeps
): Promise<string> {
  const parsed = parseGifUrl(rawUrl);
  if (!parsed) throw badRequest("Unsupported GIF link");
  if (parsed.kind === "direct") return parsed.mediaUrl;

  const apiKey =
    parsed.provider === "klipy" ? getStoredGifSettings().klipyApiKey : null;
  const resolved = await GIF_SHARE_RESOLVERS[parsed.provider](
    parsed.sourceUrl,
    { fetchImpl: deps?.fetchImpl, apiKey }
  );
  if (!resolved || !isAllowedGifMediaUrl(resolved)) {
    throw badRequest("Could not find a GIF at that link");
  }

  return resolved;
}

type StoredGifSettings = {
  enabled: boolean;
  provider: GifSearchProvider;
  klipyApiKey: string | null;
  giphyApiKey: string | null;
  contentRating: GifContentRating;
};

const DEFAULT_SETTINGS: StoredGifSettings = {
  enabled: false,
  provider: "klipy",
  klipyApiKey: null,
  giphyApiKey: null,
  contentRating: "pg"
};

const PROVIDER_LABELS: Record<GifSearchProvider, string> = {
  klipy: "Klipy",
  giphy: "Giphy"
};

const PROVIDER_KEY_FIELDS: Record<
  GifSearchProvider,
  "klipyApiKey" | "giphyApiKey"
> = {
  klipy: "klipyApiKey",
  giphy: "giphyApiKey"
};

function getStoredGifSettings(): StoredGifSettings {
  const row = db
    .select()
    .from(gifPickerSettings)
    .where(eq(gifPickerSettings.id, GIF_SETTINGS_ID))
    .get();
  if (!row) return { ...DEFAULT_SETTINGS };

  return {
    enabled: row.enabled,
    provider: row.provider,
    klipyApiKey: row.klipyApiKey,
    giphyApiKey: row.giphyApiKey,
    contentRating: row.contentRating
  };
}

function activeApiKey(
  settings: StoredGifSettings,
  provider: GifSearchProvider = settings.provider
): string | null {
  return provider === "klipy" ? settings.klipyApiKey : settings.giphyApiKey;
}

function formatKeyHint(key: string | null): string | null {
  if (!key || key.length < 8) return null;
  return `••••${key.slice(-4)}`;
}

export function getAdminGifSettings(): AdminGifSettingsResponse {
  const settings = getStoredGifSettings();
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    contentRating: settings.contentRating,
    hasKlipyApiKey: Boolean(settings.klipyApiKey),
    klipyApiKeyHint: formatKeyHint(settings.klipyApiKey),
    hasGiphyApiKey: Boolean(settings.giphyApiKey),
    giphyApiKeyHint: formatKeyHint(settings.giphyApiKey)
  };
}

export function getPublicGifConfig(): GifPickerConfigResponse {
  const settings = getStoredGifSettings();
  if (!settings.enabled || !activeApiKey(settings)) {
    return { enabled: false, provider: null };
  }
  return { enabled: true, provider: settings.provider };
}

function resolveNextApiKey(
  current: string | null,
  replacement: string | undefined,
  clear: boolean | undefined
): string | null {
  if (clear) return null;
  if (replacement) return replacement;
  return current;
}

function createGifCustomerId(userId: string): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? "chronigram";
  return createHmac("sha256", secret).update(userId).digest("hex").slice(0, 16);
}

async function verifyProviderKey(
  provider: GifSearchProvider,
  apiKey: string,
  contentRating: GifContentRating,
  deps?: GifServiceDeps
): Promise<void> {
  await GIF_SEARCH_PROVIDERS[provider].verifyKey({
    apiKey,
    contentRating,
    customerId: createGifCustomerId("settings"),
    fetchImpl: deps?.fetchImpl
  });
}

function isAuthFailure(error: unknown): boolean {
  return error instanceof GifProviderError && error.kind === "auth";
}

function keyRejected(
  provider: GifSearchProvider,
  field: string = PROVIDER_KEY_FIELDS[provider]
): AppError {
  return badRequest(`${PROVIDER_LABELS[provider]} rejected that API key`, [
    { field, message: "Check the key and try again" }
  ]);
}

function providerUnreachable(provider: GifSearchProvider): AppError {
  return badRequest(
    `Could not reach ${PROVIDER_LABELS[provider]} to validate the API key`,
    [
      {
        field: PROVIDER_KEY_FIELDS[provider],
        message: "Try again in a moment"
      }
    ]
  );
}

export async function updateGifSettings(
  body: UpdateGifSettingsBody,
  deps?: GifServiceDeps
): Promise<AdminGifSettingsResponse> {
  const current = getStoredGifSettings();

  const next: StoredGifSettings = {
    enabled: body.enabled,
    provider: body.provider,
    contentRating: body.contentRating,
    klipyApiKey: resolveNextApiKey(
      current.klipyApiKey,
      body.klipyApiKey,
      body.clearKlipyApiKey
    ),
    giphyApiKey: resolveNextApiKey(
      current.giphyApiKey,
      body.giphyApiKey,
      body.clearGiphyApiKey
    )
  };

  const activeKey = activeApiKey(next);
  if (next.enabled && !activeKey) {
    throw badRequest(
      "Enter an API key for the selected provider before enabling the GIF picker",
      [
        {
          field: PROVIDER_KEY_FIELDS[next.provider],
          message: "API key is required to enable the GIF picker"
        }
      ]
    );
  }

  const verifications = new Map<GifSearchProvider, string>();
  if (next.enabled && activeKey) verifications.set(next.provider, activeKey);
  if (body.klipyApiKey && !body.clearKlipyApiKey) {
    verifications.set("klipy", body.klipyApiKey);
  }
  if (body.giphyApiKey && !body.clearGiphyApiKey) {
    verifications.set("giphy", body.giphyApiKey);
  }

  for (const [provider, apiKey] of verifications) {
    try {
      await verifyProviderKey(provider, apiKey, next.contentRating, deps);
    } catch (err) {
      if (isAuthFailure(err)) throw keyRejected(provider);
      log.warn("gif provider unreachable", {
        provider,
        operation: "update-settings",
        err
      });
      throw providerUnreachable(provider);
    }
  }

  const now = new Date();
  const row = {
    enabled: next.enabled,
    provider: next.provider,
    klipyApiKey: next.klipyApiKey,
    giphyApiKey: next.giphyApiKey,
    contentRating: next.contentRating,
    updatedAt: now
  };

  db.insert(gifPickerSettings)
    .values({ id: GIF_SETTINGS_ID, ...row })
    .onConflictDoUpdate({
      target: gifPickerSettings.id,
      set: row
    })
    .run();

  clearGifSearchCache();
  return getAdminGifSettings();
}

export async function testGifKey(
  body: TestGifKeyBody,
  deps?: GifServiceDeps
): Promise<{ ok: true }> {
  const settings = getStoredGifSettings();
  const apiKey = body.apiKey ?? activeApiKey(settings, body.provider);
  if (!apiKey) {
    throw badRequest("Enter an API key for the selected provider", [
      { field: "apiKey", message: "No saved API key for this provider" }
    ]);
  }

  try {
    await verifyProviderKey(
      body.provider,
      apiKey,
      body.contentRating ?? settings.contentRating,
      deps
    );
  } catch (err) {
    if (isAuthFailure(err)) throw keyRejected(body.provider, "apiKey");
    log.warn("gif provider unreachable", {
      provider: body.provider,
      operation: "test-key",
      err
    });
    throw new AppError(502, ErrorCode.INTERNAL, "Could not reach GIF provider");
  }

  return { ok: true };
}

type GifSearchKind = "trending" | "search";

type CacheEntry = {
  value: GifPickerPageResponse;
  expiresAt: number;
};

const searchCache = new Map<string, CacheEntry>();

export function clearGifSearchCache(): void {
  searchCache.clear();
}

function cacheKey(
  provider: GifSearchProvider,
  contentRating: GifContentRating,
  kind: GifSearchKind,
  query: string,
  cursor: string | null
): string {
  return JSON.stringify([provider, contentRating, kind, query, cursor]);
}

function readCachedPage(
  key: string,
  now: number
): GifPickerPageResponse | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    searchCache.delete(key);
    return null;
  }

  searchCache.delete(key);
  searchCache.set(key, entry);
  return entry.value;
}

function writeCachedPage(
  key: string,
  value: GifPickerPageResponse,
  ttlMs: number,
  now: number
): void {
  if (!searchCache.has(key) && searchCache.size >= GIF_CACHE_MAX_ENTRIES) {
    const oldest = searchCache.keys().next();
    if (!oldest.done) searchCache.delete(oldest.value);
  }
  searchCache.set(key, { value, expiresAt: now + ttlMs });
}

async function loadPage(
  kind: GifSearchKind,
  userId: string,
  query: string,
  cursor: string | null,
  deps?: GifServiceDeps
): Promise<GifPickerPageResponse> {
  const settings = getStoredGifSettings();
  const apiKey = activeApiKey(settings);
  if (!settings.enabled || !apiKey) {
    throw badRequest("GIF picker is not enabled");
  }

  const now = deps?.now?.() ?? Date.now();
  const key = cacheKey(
    settings.provider,
    settings.contentRating,
    kind,
    query,
    cursor
  );
  const cached = readCachedPage(key, now);
  if (cached) return cached;

  const provider = GIF_SEARCH_PROVIDERS[settings.provider];
  const ctx = {
    apiKey,
    contentRating: settings.contentRating,
    customerId: createGifCustomerId(userId),
    fetchImpl: deps?.fetchImpl
  };

  let page: GifPickerPageResponse;
  try {
    page =
      kind === "trending"
        ? await provider.trending(cursor, ctx)
        : await provider.search(query, cursor, ctx);
  } catch (err) {
    log.warn("gif provider unreachable", {
      provider: settings.provider,
      operation: kind,
      err
    });
    throw new AppError(502, ErrorCode.INTERNAL, "Could not reach GIF provider");
  }

  writeCachedPage(
    key,
    page,
    kind === "trending" ? GIF_TRENDING_TTL_MS : GIF_SEARCH_TTL_MS,
    now
  );
  return page;
}

export function getGifTrending(
  userId: string,
  cursor: string | null,
  deps?: GifServiceDeps
): Promise<GifPickerPageResponse> {
  return loadPage("trending", userId, "", cursor, deps);
}

export function searchGifs(
  userId: string,
  query: string,
  cursor: string | null,
  deps?: GifServiceDeps
): Promise<GifPickerPageResponse> {
  return loadPage("search", userId, query, cursor, deps);
}
