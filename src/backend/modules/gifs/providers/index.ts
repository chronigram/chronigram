import type { GifProvider, GifSearchProvider } from "@/shared/gifs";

import { giphySearchProvider, resolveGiphyShareUrl } from "./giphy";
import { klipySearchProvider, resolveKlipyShareUrl } from "./klipy";
import { resolveTenorShareUrl } from "./tenor";
import type { GifSearchProviderAdapter, GifShareResolver } from "./types";

export const GIF_SHARE_RESOLVERS = {
  tenor: resolveTenorShareUrl,
  klipy: resolveKlipyShareUrl,
  giphy: resolveGiphyShareUrl
} satisfies Record<GifProvider, GifShareResolver>;

export const GIF_SEARCH_PROVIDERS = {
  klipy: klipySearchProvider,
  giphy: giphySearchProvider
} satisfies Record<GifSearchProvider, GifSearchProviderAdapter>;
