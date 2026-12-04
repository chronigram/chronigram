import { isAllowedGifMediaUrl } from "@/shared/gifs";

import type { GifShareResolver } from "./types";
import {
  type BoundedText,
  cancelResponseBody,
  extractHtmlMetaImage,
  fetchSharePageHead,
  GIF_REQUEST_TIMEOUT_MS,
  GIF_USER_AGENT,
  MAX_METADATA_BYTES,
  readBoundedText
} from "../http";

const GIPHY_META_TAGS = [
  "og:image",
  "og:image:url",
  "twitter:image",
  "twitter:image:src"
] as const;

const GIPHY_OEMBED_ENDPOINT = "https://giphy.com/services/oembed";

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
