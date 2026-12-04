export type GifProvider = "tenor" | "klipy" | "giphy";

export type ParsedGifUrl =
  | {
      kind: "direct";
      provider: GifProvider;
      sourceUrl: string;
      mediaUrl: string;
    }
  | { kind: "resolve"; provider: GifProvider; sourceUrl: string };

export interface GifProviderSpec {
  readonly id: GifProvider;
  readonly mediaHosts: ReadonlySet<string>;
  readonly shareHosts: ReadonlySet<string>;
  parse(url: URL): ParsedGifUrl | null;
}
