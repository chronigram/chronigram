import { hasDirectMediaPath, parsedDirect, parsedResolve } from "./helpers";
import type { GifProviderSpec, ParsedGifUrl } from "../types";

const MEDIA_HOSTS = new Set([
  "media.tenor.com",
  "media1.tenor.com",
  "c.tenor.com"
]);
const SHARE_HOSTS = new Set(["tenor.com", "www.tenor.com"]);
const VIEW_PATH = /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?view\/.+$/i;
const SHORT_PATH = /^\/[a-z0-9_-]+\.gif$/i;

export const tenorProvider: GifProviderSpec = {
  id: "tenor",
  mediaHosts: MEDIA_HOSTS,
  shareHosts: SHARE_HOSTS,
  parse(url: URL): ParsedGifUrl | null {
    const host = url.hostname.toLowerCase();
    const sourceUrl = url.href;

    if (MEDIA_HOSTS.has(host)) {
      return hasDirectMediaPath(url.pathname)
        ? parsedDirect("tenor", sourceUrl)
        : null;
    }

    if (!SHARE_HOSTS.has(host)) return null;

    return VIEW_PATH.test(url.pathname) || SHORT_PATH.test(url.pathname)
      ? parsedResolve("tenor", sourceUrl)
      : null;
  }
};
