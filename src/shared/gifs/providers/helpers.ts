import type { GifProvider, ParsedGifUrl } from "../types";

export function hasDirectMediaPath(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return path.endsWith(".gif") || path.endsWith(".webp");
}

export function parsedDirect(
  provider: GifProvider,
  sourceUrl: string,
  mediaUrl: string = sourceUrl
): ParsedGifUrl {
  return { kind: "direct", provider, sourceUrl, mediaUrl };
}

export function parsedResolve(
  provider: GifProvider,
  sourceUrl: string
): ParsedGifUrl {
  return { kind: "resolve", provider, sourceUrl };
}
