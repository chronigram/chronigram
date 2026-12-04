import { describe, expect, test } from "bun:test";

import {
  GIF_PROVIDERS,
  isAllowedGifMediaUrl,
  parseGifUrl,
  ResolveGifBodySchema
} from "./index";

describe("parseGifUrl tenor", () => {
  test("accepts direct media urls with their query string intact", () => {
    expect(
      parseGifUrl("https://media1.tenor.com/m/abc/cat.gif?itemid=1")
    ).toEqual({
      kind: "direct",
      provider: "tenor",
      sourceUrl: "https://media1.tenor.com/m/abc/cat.gif?itemid=1",
      mediaUrl: "https://media1.tenor.com/m/abc/cat.gif?itemid=1"
    });
    expect(parseGifUrl("https://c.tenor.com/abc/cat.webp")?.kind).toBe(
      "direct"
    );
  });

  test("rejects media hosts without a gif or webp path", () => {
    expect(parseGifUrl("https://media.tenor.com/abc")).toBeNull();
    expect(parseGifUrl("https://media.tenor.com/abc.gif.html")).toBeNull();
  });

  test("routes view and short share paths through the resolver", () => {
    for (const raw of [
      "https://tenor.com/view/cat-123",
      "https://www.tenor.com/view/cat-123",
      "https://tenor.com/de/view/cat-123",
      "https://tenor.com/AbCdEf.gif"
    ]) {
      expect(parseGifUrl(raw)).toEqual({
        kind: "resolve",
        provider: "tenor",
        sourceUrl: raw
      });
    }
  });

  test("rejects unrecognised tenor pages", () => {
    expect(parseGifUrl("https://tenor.com/")).toBeNull();
    expect(parseGifUrl("https://tenor.com/search/cats")).toBeNull();
  });
});

describe("parseGifUrl klipy", () => {
  test("accepts direct media urls", () => {
    expect(parseGifUrl("https://static.klipy.com/ii/abc.gif")?.kind).toBe(
      "direct"
    );
    expect(parseGifUrl("https://cdn.klipy.com/ii/abc.webp")?.kind).toBe(
      "direct"
    );
    expect(parseGifUrl("https://static.klipy.com/ii/abc.png")).toBeNull();
  });

  test("routes share paths through the resolver", () => {
    for (const raw of [
      "https://klipy.com/gifs/funny-cat",
      "https://klipy.com/ai-gifs/funny-cat",
      "https://klipy.co/stickers/cat",
      "https://www.klipy.com/memes/cat"
    ]) {
      expect(parseGifUrl(raw)).toEqual({
        kind: "resolve",
        provider: "klipy",
        sourceUrl: raw
      });
    }
    expect(parseGifUrl("https://klipy.com/")).toBeNull();
  });
});

describe("parseGifUrl giphy", () => {
  test("accepts CDN media urls", () => {
    expect(
      parseGifUrl("https://media.giphy.com/media/abc/giphy.gif")?.kind
    ).toBe("direct");
    expect(
      parseGifUrl("https://media3.giphy.com/media/abc/giphy.webp")?.kind
    ).toBe("direct");
    expect(parseGifUrl("https://media.giphy.com/media/abc")).toBeNull();
  });

  test("maps share ids straight to the CDN", () => {
    expect(parseGifUrl("https://giphy.com/gifs/funny-cat-AbCdEf1234")).toEqual({
      kind: "direct",
      provider: "giphy",
      sourceUrl: "https://giphy.com/gifs/funny-cat-AbCdEf1234",
      mediaUrl: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
    expect(parseGifUrl("https://giphy.com/stickers/AbCdEf1234")).toMatchObject({
      mediaUrl: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
  });

  test("maps i.giphy.com ids to the CDN", () => {
    expect(parseGifUrl("https://i.giphy.com/AbCdEf1234")).toMatchObject({
      kind: "direct",
      mediaUrl: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
    expect(parseGifUrl("https://i.giphy.com/media/AbCdEf1234")).toMatchObject({
      kind: "direct",
      mediaUrl: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
    expect(parseGifUrl("https://i.giphy.com/AbCdEf1234.gif")).toMatchObject({
      kind: "direct",
      mediaUrl: "https://i.giphy.com/AbCdEf1234.gif"
    });
  });

  test("rejects ambiguous i.giphy.com paths", () => {
    for (const raw of [
      "https://i.giphy.com/abc",
      "https://i.giphy.com/media/AbCdEf1234/other",
      "https://i.giphy.com/AbCdEf1234/giphy.mp4",
      "https://i.giphy.com/AbCdEf1234/200_s.png"
    ]) {
      expect(parseGifUrl(raw)).toBeNull();
    }
  });

  test("rejects non-gif assets on every media host", () => {
    for (const raw of [
      "https://media.giphy.com/media/AbCdEf1234/giphy.mp4",
      "https://media.giphy.com/media/AbCdEf1234/200_s.png",
      "https://media3.giphy.com/media/AbCdEf1234/giphy.jpg",
      "https://i.giphy.com/AbCdEf1234.mp4",
      "https://i.giphy.com/AbCdEf1234.png"
    ]) {
      expect(parseGifUrl(raw)).toBeNull();
      expect(isAllowedGifMediaUrl(raw)).toBe(false);
    }
  });

  test("routes opaque share paths through the resolver", () => {
    for (const raw of [
      "https://giphy.com/gifs/abc",
      "https://giphy.com/stickers/short-slug",
      "https://gph.is/2abcXYZ",
      "https://gph.is/g/2abcXYZ",
      "https://gph.is/2abcXYZ/"
    ]) {
      expect(parseGifUrl(raw)).toEqual({
        kind: "resolve",
        provider: "giphy",
        sourceUrl: raw
      });
    }
    expect(parseGifUrl("https://giphy.com/")).toBeNull();
    expect(parseGifUrl("https://gph.is/")).toBeNull();
  });
});

describe("parseGifUrl allowlists", () => {
  test("rejects non-https, credentials, ports, and lookalike hosts", () => {
    for (const raw of [
      "http://tenor.com/view/cat",
      "ftp://tenor.com/view/cat",
      "https://user:pass@tenor.com/view/cat",
      "https://user@tenor.com/view/cat",
      "https://tenor.com:8443/view/cat",
      "https://tenor.com.evil.test/view/cat",
      "https://evil-tenor.com/view/cat",
      "https://media.tenor.com.evil.test/a.gif",
      "javascript:alert(1)",
      "not a url"
    ]) {
      expect(parseGifUrl(raw)).toBeNull();
    }
  });

  test("lowercases the hostname before matching", () => {
    expect(parseGifUrl("HTTPS://MEDIA.TENOR.COM/a.gif")?.kind).toBe("direct");
  });

  test("registers every provider in the declarative registry", () => {
    expect(Object.keys(GIF_PROVIDERS).sort()).toEqual([
      "giphy",
      "klipy",
      "tenor"
    ]);
  });
});

describe("isAllowedGifMediaUrl", () => {
  test("accepts direct CDN urls only", () => {
    expect(isAllowedGifMediaUrl("https://media.tenor.com/a.gif")).toBe(true);
    expect(isAllowedGifMediaUrl("https://media1.tenor.com/a.gif")).toBe(true);
    expect(isAllowedGifMediaUrl("https://tenor.com/view/cat")).toBe(false);
    expect(isAllowedGifMediaUrl("https://example.com/a.gif")).toBe(false);
  });

  test("rejects share pages and id rewrites that are not final CDN urls", () => {
    expect(isAllowedGifMediaUrl("https://giphy.com/gifs/cat-AbCdEf1234")).toBe(
      false
    );
    expect(isAllowedGifMediaUrl("https://i.giphy.com/AbCdEf1234")).toBe(false);
    expect(isAllowedGifMediaUrl("https://i.giphy.com/media/AbCdEf1234")).toBe(
      false
    );
    expect(parseGifUrl("https://i.giphy.com/AbCdEf1234")).toMatchObject({
      mediaUrl: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
  });
});

describe("ResolveGifBodySchema", () => {
  test("accepts supported links only", () => {
    expect(
      ResolveGifBodySchema.safeParse({ url: "https://tenor.com/view/cat" })
        .success
    ).toBe(true);
    expect(
      ResolveGifBodySchema.safeParse({ url: "http://tenor.com/view/cat" })
        .success
    ).toBe(false);
    expect(
      ResolveGifBodySchema.safeParse({ url: "https://example.com/a.gif" })
        .success
    ).toBe(false);
  });

  test("rejects unknown keys", () => {
    const result = ResolveGifBodySchema.safeParse({
      url: "https://tenor.com/view/cat",
      extra: true
    });
    expect(result.success).toBe(false);
  });
});
