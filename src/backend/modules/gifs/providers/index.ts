import type { GifProvider } from "@/shared/gifs";

import { resolveGiphyShareUrl } from "./giphy";
import { resolveKlipyShareUrl } from "./klipy";
import { resolveTenorShareUrl } from "./tenor";
import type { GifShareResolver } from "./types";

export const GIF_SHARE_RESOLVERS = {
  tenor: resolveTenorShareUrl,
  klipy: resolveKlipyShareUrl,
  giphy: resolveGiphyShareUrl
} satisfies Record<GifProvider, GifShareResolver>;
