import { hasDirectMediaPath, parsedDirect, parsedResolve } from "./helpers";
import type { GifProviderSpec, ParsedGifUrl } from "../types";

const MEDIA_HOSTS = new Set([
  "media.giphy.com",
  "media0.giphy.com",
  "media1.giphy.com",
  "media2.giphy.com",
  "media3.giphy.com",
  "media4.giphy.com",
  "i.giphy.com"
]);
const SHARE_HOSTS = new Set(["giphy.com", "www.giphy.com", "gph.is"]);

const SHARE_ID_PATH = /^\/(?:gifs|stickers)\/(?:.*-)?([a-z0-9]{10,26})\/?$/i;
const SHARE_PAGE_PATH = /^\/(?:gifs|stickers)\/.+$/i;
const SHORT_PAGE_PATH = /^\/(?:g\/)?[a-z0-9_-]+\/?$/i;
const I_GIPHY_ID_PATH = /^\/(?:media\/)?([a-z0-9]{10,26})\/?$/i;

function mediaUrlForId(id: string): string {
  return `https://media.giphy.com/media/${id}/giphy.gif`;
}

export const giphyProvider: GifProviderSpec = {
  id: "giphy",
  mediaHosts: MEDIA_HOSTS,
  shareHosts: SHARE_HOSTS,
  parse(url: URL): ParsedGifUrl | null {
    const host = url.hostname.toLowerCase();
    const sourceUrl = url.href;

    if (MEDIA_HOSTS.has(host)) {
      if (hasDirectMediaPath(url.pathname)) {
        return parsedDirect("giphy", sourceUrl);
      }
      if (host !== "i.giphy.com") return null;

      const id = I_GIPHY_ID_PATH.exec(url.pathname)?.[1];
      return id ? parsedDirect("giphy", sourceUrl, mediaUrlForId(id)) : null;
    }

    if (host === "gph.is") {
      return SHORT_PAGE_PATH.test(url.pathname)
        ? parsedResolve("giphy", sourceUrl)
        : null;
    }

    if (!SHARE_HOSTS.has(host)) return null;

    const id = SHARE_ID_PATH.exec(url.pathname)?.[1];
    if (id) return parsedDirect("giphy", sourceUrl, mediaUrlForId(id));

    return SHARE_PAGE_PATH.test(url.pathname)
      ? parsedResolve("giphy", sourceUrl)
      : null;
  }
};
