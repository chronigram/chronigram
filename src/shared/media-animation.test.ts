import { describe, expect, test } from "bun:test";

import {
  detectAnimatedImage,
  detectAnimatedImagePrefix
} from "./media-animation";

function createPngChunk(
  type: string,
  data: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const length = data.length;
  const chunk = new Uint8Array(4 + 4 + length + 4);
  chunk[0] = (length >> 24) & 0xff;
  chunk[1] = (length >> 16) & 0xff;
  chunk[2] = (length >> 8) & 0xff;
  chunk[3] = length & 0xff;
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  // CRC at the end can be zeros for byte-sniffing
  return chunk;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((acc, a) => acc + a.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

describe("detectAnimatedImage", () => {
  test("identifies animated GIF by NETSCAPE2.0 loop marker", () => {
    const staticGif = new TextEncoder().encode(
      "GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"
    );
    expect(detectAnimatedImage(staticGif)).toBe(false);

    const animatedGif = concatBytes(
      new TextEncoder().encode("GIF89a"),
      new Uint8Array([0x21, 0xff, 0x0b]),
      new TextEncoder().encode("NETSCAPE2.0"),
      new Uint8Array([0x03, 0x01, 0x00, 0x00, 0x00, 0x3b])
    );
    expect(detectAnimatedImage(animatedGif)).toBe(true);
  });

  test("identifies animated WebP by ANIM or ANMF fourcc", () => {
    // RIFF size: 30 bytes
    // RIFF .... WEBP VP8  ....
    const staticWebP = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([20, 0, 0, 0]),
      new TextEncoder().encode("WEBPVP8 "),
      new Uint8Array([8, 0, 0, 0]),
      new Uint8Array(8) // VP8 payload
    );
    expect(detectAnimatedImage(staticWebP)).toBe(false);

    const animatedWebPWithAnim = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPANIM"),
      new Uint8Array([6, 0, 0, 0]),
      new Uint8Array(6) // ANIM payload
    );
    expect(detectAnimatedImage(animatedWebPWithAnim)).toBe(true);

    const animatedWebPWithAnmf = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPANMF"),
      new Uint8Array([6, 0, 0, 0]),
      new Uint8Array(6) // ANMF payload
    );
    expect(detectAnimatedImage(animatedWebPWithAnmf)).toBe(true);
  });

  test("identifies APNG by acTL chunk before IDAT", () => {
    const pngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
    ]);
    const ihdrChunk = createPngChunk("IHDR", new Uint8Array(13));
    const actlChunk = createPngChunk("acTL", new Uint8Array(8));
    const idatChunk = createPngChunk("IDAT", new Uint8Array(10));
    const iendChunk = createPngChunk("IEND");

    const plainPng = concatBytes(pngHeader, ihdrChunk, idatChunk, iendChunk);
    expect(detectAnimatedImage(plainPng)).toBe(false);

    const apng = concatBytes(
      pngHeader,
      ihdrChunk,
      actlChunk,
      idatChunk,
      iendChunk
    );
    expect(detectAnimatedImage(apng)).toBe(true);
  });

  test("foreign animation markers in non-matching formats do not trigger false positives", () => {
    // Static WebP whose payload contains NETSCAPE2.0 must not trigger the GIF sniffer
    const staticWebPWithNetscape = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([28, 0, 0, 0]),
      new TextEncoder().encode("WEBPVP8 "),
      new Uint8Array([16, 0, 0, 0]),
      new TextEncoder().encode("NETSCAPE2.0"),
      new Uint8Array(5)
    );
    expect(detectAnimatedImage(staticWebPWithNetscape)).toBe(false);

    // Static GIF containing ANIM / ANMF fourcc in payload must not trigger the WebP sniffer
    const staticGifWithAnim = concatBytes(
      new TextEncoder().encode("GIF89a\x01\x00\x01\x00ANIM"),
      new TextEncoder().encode("ANMF\x00\x00\x00;")
    );
    expect(detectAnimatedImage(staticGifWithAnim)).toBe(false);

    // Animated WebP with NETSCAPE2.0 in payload is still detected via WebP branch
    const animatedWebPWithNetscape = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([42, 0, 0, 0]),
      new TextEncoder().encode("WEBPANMF"),
      new Uint8Array([18, 0, 0, 0]),
      new TextEncoder().encode("NETSCAPE2.0"),
      new Uint8Array(7)
    );
    expect(detectAnimatedImage(animatedWebPWithNetscape)).toBe(true);
  });

  test("returns false for AVIF, JPEG, unknown types, and corrupt buffers", () => {
    const avifHeader = concatBytes(
      new Uint8Array([0x00, 0x00, 0x00, 0x1c]),
      new TextEncoder().encode("ftypavif"),
      new Uint8Array(16)
    );
    expect(detectAnimatedImage(avifHeader)).toBe(false);

    const jpegHeader = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46
    ]);
    expect(detectAnimatedImage(jpegHeader)).toBe(false);

    expect(detectAnimatedImage(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(detectAnimatedImage(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(0))).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(4))).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(6))).toBe(false);
  });
});

describe("detectAnimatedImagePrefix", () => {
  const pngHeader = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
  ]);
  const ihdrChunk = createPngChunk("IHDR", new Uint8Array(13));

  test("settles PNGs whose acTL or IDAT sits in the prefix", () => {
    const apngPrefix = concatBytes(
      pngHeader,
      ihdrChunk,
      createPngChunk("acTL", new Uint8Array(8))
    );
    expect(detectAnimatedImagePrefix(apngPrefix, false)).toBe(true);

    const staticPngPrefix = concatBytes(
      pngHeader,
      ihdrChunk,
      createPngChunk("IDAT", new Uint8Array(10))
    );
    expect(detectAnimatedImagePrefix(staticPngPrefix, false)).toBe(false);
  });

  test("returns null for a PNG prefix with neither acTL nor IDAT", () => {
    const headerOnly = concatBytes(pngHeader, ihdrChunk);
    expect(detectAnimatedImagePrefix(headerOnly, false)).toBeNull();
    expect(detectAnimatedImagePrefix(headerOnly, true)).toBe(false);

    const oversizedChunk = concatBytes(
      pngHeader,
      ihdrChunk,
      createPngChunk("iCCP", new Uint8Array(100))
    );
    const truncated = oversizedChunk.subarray(
      0,
      pngHeader.length + ihdrChunk.length + 16
    );
    expect(detectAnimatedImagePrefix(truncated, false)).toBeNull();
  });

  test("settles WebP prefixes at ANIM, null when the walk leaves the prefix", () => {
    const animatedPrefix = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPANIM"),
      new Uint8Array([6, 0, 0, 0]),
      new Uint8Array(6)
    );
    expect(detectAnimatedImagePrefix(animatedPrefix, false)).toBe(true);

    const simpleWebpPrefix = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([20, 0, 0, 0]),
      new TextEncoder().encode("WEBPVP8 "),
      new Uint8Array([0xe8, 0x03, 0, 0]),
      new Uint8Array(10)
    );
    expect(detectAnimatedImagePrefix(simpleWebpPrefix, false)).toBeNull();
    expect(detectAnimatedImagePrefix(simpleWebpPrefix, true)).toBe(false);

    const partialHeaderPrefix = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPVP8X"),
      new Uint8Array([10, 0, 0, 0]),
      new Uint8Array(10),
      new TextEncoder().encode("ANIM")
    );
    expect(detectAnimatedImagePrefix(partialHeaderPrefix, false)).toBeNull();
  });

  test("settles GIFs at the loop marker, null when it is absent", () => {
    const animatedGif = concatBytes(
      new TextEncoder().encode("GIF89a"),
      new Uint8Array([0x21, 0xff, 0x0b]),
      new TextEncoder().encode("NETSCAPE2.0"),
      new Uint8Array([0x03, 0x01, 0x00, 0x00, 0x00, 0x3b])
    );
    expect(detectAnimatedImagePrefix(animatedGif, false)).toBe(true);

    const staticGifPrefix = new TextEncoder().encode(
      "GIF89a\x01\x00\x01\x00\x80\x00\x00"
    );
    expect(detectAnimatedImagePrefix(staticGifPrefix, false)).toBeNull();
    expect(detectAnimatedImagePrefix(staticGifPrefix, true)).toBe(false);
  });

  test("JPEG and AVIF signatures are definitive negatives, even truncated", () => {
    expect(
      detectAnimatedImagePrefix(
        new Uint8Array([
          0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
        ]),
        false
      )
    ).toBe(false);
    expect(
      detectAnimatedImagePrefix(
        concatBytes(
          new Uint8Array([0x00, 0x00, 0x00, 0x1c]),
          new TextEncoder().encode("ftypavif"),
          new Uint8Array(16)
        ),
        false
      )
    ).toBe(false);
  });
});
