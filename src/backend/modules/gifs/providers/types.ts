export type GifResolverContext = { fetchImpl?: typeof fetch };

export type GifShareResolver = (
  sourceUrl: string,
  ctx: GifResolverContext
) => Promise<string | null>;
