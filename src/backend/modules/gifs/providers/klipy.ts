import type { GifShareResolver } from "./types";
import { createHtmlMetaResolver } from "../http";

const KLIPY_META_TAGS = [
  "og:image",
  "og:image:url",
  "twitter:image",
  "twitter:image:src"
] as const;

export const resolveKlipyShareUrl: GifShareResolver =
  createHtmlMetaResolver(KLIPY_META_TAGS);
