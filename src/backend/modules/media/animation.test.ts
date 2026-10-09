import { describe, expect, test } from "bun:test";

import { detectAnimatedImage } from "./animation";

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
    expect(detectAnimatedImage(staticGif, "image/gif")).toBe(false);

    const animatedGif = concatBytes(
      new TextEncoder().encode("GIF89a"),
      new Uint8Array([0x21, 0xff, 0x0b]),
      new TextEncoder().encode("NETSCAPE2.0"),
      new Uint8Array([0x03, 0x01, 0x00, 0x00, 0x00, 0x3b])
    );
    expect(detectAnimatedImage(animatedGif, "image/gif")).toBe(true);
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
    expect(detectAnimatedImage(staticWebP, "image/webp")).toBe(false);

    const animatedWebPWithAnim = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPANIM"),
      new Uint8Array([6, 0, 0, 0]),
      new Uint8Array(6) // ANIM payload
    );
    expect(detectAnimatedImage(animatedWebPWithAnim, "image/webp")).toBe(true);

    const animatedWebPWithAnmf = concatBytes(
      new TextEncoder().encode("RIFF"),
      new Uint8Array([30, 0, 0, 0]),
      new TextEncoder().encode("WEBPANMF"),
      new Uint8Array([6, 0, 0, 0]),
      new Uint8Array(6) // ANMF payload
    );
    expect(detectAnimatedImage(animatedWebPWithAnmf, "image/webp")).toBe(true);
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
    expect(detectAnimatedImage(plainPng, "image/png")).toBe(false);

    const apng = concatBytes(
      pngHeader,
      ihdrChunk,
      actlChunk,
      idatChunk,
      iendChunk
    );
    expect(detectAnimatedImage(apng, "image/png")).toBe(true);
  });

  test("returns false for AVIF, JPEG, unknown types, and corrupt buffers", () => {
    expect(detectAnimatedImage(new Uint8Array([1, 2, 3]), "image/avif")).toBe(
      false
    );
    expect(
      detectAnimatedImage(new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg")
    ).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(0), "image/gif")).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(4), "image/webp")).toBe(false);
    expect(detectAnimatedImage(new Uint8Array(6), "image/png")).toBe(false);
  });
});
