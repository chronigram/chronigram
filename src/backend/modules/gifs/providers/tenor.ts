import type { GifShareResolver } from "./types";
import { createHtmlMetaResolver } from "../http";

const TENOR_META_TAGS = [
  "twitter:image",
  "twitter:image:src",
  "og:image",
  "og:image:url"
] as const;

export const resolveTenorShareUrl: GifShareResolver =
  createHtmlMetaResolver(TENOR_META_TAGS);
