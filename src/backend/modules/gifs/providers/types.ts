import type { GifContentRating } from "@/shared/gifs";

import type { GifPickerPageResponse } from "../model";

export type GifResolverContext = {
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
};

export type GifShareResolver = (
  sourceUrl: string,
  ctx: GifResolverContext
) => Promise<string | null>;

export type GifSearchContext = {
  apiKey: string;
  contentRating: GifContentRating;
  customerId: string;
  fetchImpl?: typeof fetch;
};

export type GifSearchPage = GifPickerPageResponse;

export type GifSearchProviderAdapter = {
  trending(
    cursor: string | null,
    ctx: GifSearchContext
  ): Promise<GifSearchPage>;
  search(
    query: string,
    cursor: string | null,
    ctx: GifSearchContext
  ): Promise<GifSearchPage>;
  verifyKey(ctx: GifSearchContext): Promise<void>;
};

type GifProviderFailure = "auth" | "unavailable";

export class GifProviderError extends Error {
  readonly kind: GifProviderFailure;

  constructor(kind: GifProviderFailure, message?: string) {
    super(
      message ??
        (kind === "auth"
          ? "GIF provider rejected the API key"
          : "Could not reach GIF provider")
    );
    this.name = "GifProviderError";
    this.kind = kind;
  }
}
