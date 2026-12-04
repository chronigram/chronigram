import { badRequest } from "@/backend/lib/errors";
import { isAllowedGifMediaUrl, parseGifUrl } from "@/shared/gifs";

import { GIF_SHARE_RESOLVERS } from "./providers";

interface ResolveGifDeps {
  fetchImpl?: typeof fetch;
}

export async function resolveGifShareUrl(
  rawUrl: string,
  deps?: ResolveGifDeps
): Promise<string> {
  const parsed = parseGifUrl(rawUrl);
  if (!parsed) throw badRequest("Unsupported GIF link");
  if (parsed.kind === "direct") return parsed.mediaUrl;

  const resolved = await GIF_SHARE_RESOLVERS[parsed.provider](
    parsed.sourceUrl,
    { fetchImpl: deps?.fetchImpl }
  );
  if (!resolved || !isAllowedGifMediaUrl(resolved)) {
    throw badRequest("Could not find a GIF at that link");
  }

  return resolved;
}
