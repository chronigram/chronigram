import { z } from "zod";

import { giphyProvider } from "./providers/giphy";
import { klipyProvider } from "./providers/klipy";
import { tenorProvider } from "./providers/tenor";
import type { GifProvider, GifProviderSpec, ParsedGifUrl } from "./types";

export type {
  GifContentRating,
  GifProvider,
  GifProviderSpec,
  GifSearchProvider,
  ParsedGifUrl
} from "./types";
export * from "./picker";

export const GIF_PROVIDERS = {
  tenor: tenorProvider,
  klipy: klipyProvider,
  giphy: giphyProvider
} satisfies Record<GifProvider, GifProviderSpec>;

const PROVIDER_SPECS: readonly GifProviderSpec[] = Object.values(GIF_PROVIDERS);

function parseHttpsUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return null;
  }

  return url;
}

function findProvider(url: URL): GifProviderSpec | null {
  const host = url.hostname.toLowerCase();
  return (
    PROVIDER_SPECS.find(
      spec => spec.mediaHosts.has(host) || spec.shareHosts.has(host)
    ) ?? null
  );
}

export function parseGifUrl(raw: string): ParsedGifUrl | null {
  const url = parseHttpsUrl(raw);
  if (!url) return null;
  return findProvider(url)?.parse(url) ?? null;
}

export function isAllowedGifMediaUrl(raw: string): boolean {
  const parsed = parseGifUrl(raw);
  if (parsed?.kind !== "direct" || parsed.mediaUrl !== parsed.sourceUrl) {
    return false;
  }

  const spec = GIF_PROVIDERS[parsed.provider];
  const source = parseHttpsUrl(raw);
  const media = parseHttpsUrl(parsed.mediaUrl);
  if (!source || !media) return false;

  return (
    spec.mediaHosts.has(source.hostname.toLowerCase()) &&
    spec.mediaHosts.has(media.hostname.toLowerCase())
  );
}

export const ResolveGifBodySchema = z
  .object({ url: z.url() })
  .strict()
  .refine(value => parseGifUrl(value.url) !== null, {
    message: "Unsupported GIF link",
    path: ["url"]
  });
export type ResolveGifBody = z.infer<typeof ResolveGifBodySchema>;
