import { hasDirectMediaPath, parsedDirect, parsedResolve } from "./helpers";
import type { GifProviderSpec, ParsedGifUrl } from "../types";

const MEDIA_HOSTS = new Set([
  "static.klipy.com",
  "static1.klipy.com",
  "static2.klipy.com",
  "cdn.klipy.com",
  "media.klipy.com"
]);
const SHARE_HOSTS = new Set([
  "klipy.com",
  "www.klipy.com",
  "klipy.co",
  "www.klipy.co"
]);
const SHARE_PATH = /^\/(?:gifs|ai-gifs|stickers|memes)\/.+$/i;

export const klipyProvider: GifProviderSpec = {
  id: "klipy",
  mediaHosts: MEDIA_HOSTS,
  shareHosts: SHARE_HOSTS,
  parse(url: URL): ParsedGifUrl | null {
    const host = url.hostname.toLowerCase();
    const sourceUrl = url.href;

    if (MEDIA_HOSTS.has(host)) {
      return hasDirectMediaPath(url.pathname)
        ? parsedDirect("klipy", sourceUrl)
        : null;
    }

    if (!SHARE_HOSTS.has(host)) return null;

    return SHARE_PATH.test(url.pathname)
      ? parsedResolve("klipy", sourceUrl)
      : null;
  }
};
