import { describe, expect, it } from "bun:test";
import { EncodedPacket, type VideoSample } from "mediabunny";

import {
  decodeHevcKeyframeToI420,
  loadLibde265,
  MAX_REORDER_PICS,
  PresentationOrderBuffer,
  WasmHevcDecoder
} from "./hevc-decoder";

function createFakeImage(ptsMicros: bigint, fill = 128) {
  let deleted = false;
  const yPlane = {
    width: 2,
    height: 2,
    stride: 2,
    bytes: new Uint8Array(4).fill(fill)
  };
  const uvPlane = {
    width: 1,
    height: 1,
    stride: 1,
    bytes: new Uint8Array([fill])
  };
  return {
    pts: ptsMicros,
    colorPrimaries: 1,
    transferCharacteristics: 1,
    matrixCoefficients: 1,
    isFullRange: false,
    getImagePlane(channel: number) {
      return channel === 0 ? yPlane : uvPlane;
    },
    getBitsPerPixel() {
      return 8;
    },
    delete() {
      deleted = true;
    },
    get isDeleted() {
      return deleted;
    }
  };
}

function createFakeLibde265Decoder(
  picturesPerDecode: Array<Array<ReturnType<typeof createFakeImage>>>
) {
  let decodeIdx = 0;
  let currentQueue: Array<ReturnType<typeof createFakeImage>> = [];
  let deleted = false;
  return {
    pushNal() {},
    pushEndOfFrame() {},
    decode() {
      currentQueue.push(...(picturesPerDecode[decodeIdx++] ?? []));
      return { error: 0, more: false };
    },
    getNextPicture() {
      return currentQueue.shift() ?? null;
    },
    flushData() {
      currentQueue.push(...(picturesPerDecode[decodeIdx++] ?? []));
      return 0;
    },
    delete() {
      deleted = true;
    },
    get deleted() {
      return deleted;
    }
  };
}

describe("PresentationOrderBuffer", () => {
  it("reorders VA-API B-frame pattern with maxDelay 1", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>(1);
    const inputs = [0, 100, 33, 67, 200, 133];
    const emitted: number[] = [];

    for (const ts of inputs) {
      for (const item of buffer.push({ timestamp: ts })) {
        emitted.push(item.timestamp);
      }
    }

    for (const item of buffer.flush()) {
      emitted.push(item.timestamp);
    }

    expect(emitted).toEqual([0, 33, 67, 100, 133, 200]);
    expect(buffer.maxBuffered).toBe(2);
    expect(buffer.maxReorderDepth).toBe(1);
  });

  it("reorders VA-API B-frame pattern with MAX_REORDER_PICS default", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>();
    const inputs = [0, 100, 33, 67, 200, 133];
    const emitted: number[] = [];

    for (const ts of inputs) {
      for (const item of buffer.push({ timestamp: ts })) {
        emitted.push(item.timestamp);
      }
    }

    for (const item of buffer.flush()) {
      emitted.push(item.timestamp);
    }

    expect(emitted).toEqual([0, 33, 67, 100, 133, 200]);
    expect(buffer.maxBuffered).toBe(5);
    expect(buffer.maxReorderDepth).toBe(1);
  });

  it("handles a no-reorder stream preserving order without unnecessary delay", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>(2);
    const inputs = [0, 33, 67, 100, 133, 167];
    const emitted: number[] = [];

    for (const ts of inputs) {
      for (const item of buffer.push({ timestamp: ts })) {
        emitted.push(item.timestamp);
      }
    }

    expect(emitted).toEqual([0, 33, 67, 100]);

    for (const item of buffer.flush()) {
      emitted.push(item.timestamp);
    }

    expect(emitted).toEqual([0, 33, 67, 100, 133, 167]);
    expect(buffer.maxBuffered).toBe(3);
    expect(buffer.maxReorderDepth).toBe(0);
  });

  it("handles deeper reorder streams with MAX_REORDER_PICS = 4", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>(
      MAX_REORDER_PICS
    );
    const inputs = [0, 99, 66, 33, 198, 165, 132];
    const emitted: number[] = [];

    for (const ts of inputs) {
      for (const item of buffer.push({ timestamp: ts })) {
        emitted.push(item.timestamp);
      }
    }

    for (const item of buffer.flush()) {
      emitted.push(item.timestamp);
    }

    expect(emitted).toEqual([0, 33, 66, 99, 132, 165, 198]);
    expect(buffer.maxReorderDepth).toBe(2);
  });

  it("flush drains the remaining tail and subsequent flush returns empty", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>(4);
    buffer.push({ timestamp: 10 });
    buffer.push({ timestamp: 20 });

    const firstFlush = buffer.flush();
    expect(firstFlush.map(x => x.timestamp)).toEqual([10, 20]);

    const secondFlush = buffer.flush();
    expect(secondFlush).toEqual([]);
  });

  it("correctly tracks high-water mark across pushes and flushes", () => {
    const buffer = new PresentationOrderBuffer<{ timestamp: number }>(2);
    expect(buffer.maxBuffered).toBe(0);

    buffer.push({ timestamp: 1 });
    expect(buffer.maxBuffered).toBe(1);

    buffer.push({ timestamp: 2 });
    expect(buffer.maxBuffered).toBe(2);

    buffer.push({ timestamp: 3 });
    expect(buffer.maxBuffered).toBe(3);

    buffer.push({ timestamp: 4 });
    expect(buffer.maxBuffered).toBe(3);

    buffer.flush();
    expect(buffer.maxBuffered).toBe(3);
  });

  it("closeAll drains all buffered items and invokes onClose in order", () => {
    const closed: number[] = [];
    const buffer = new PresentationOrderBuffer<{
      timestamp: number;
      close: () => void;
    }>(4);

    buffer.push({ timestamp: 30, close: () => closed.push(30) });
    buffer.push({ timestamp: 10, close: () => closed.push(10) });
    buffer.push({ timestamp: 20, close: () => closed.push(20) });

    buffer.closeAll(item => item.close());

    expect(closed).toEqual([10, 20, 30]);
    expect(buffer.drain()).toEqual([]);
  });
});

describe("WasmHevcDecoder resource cleanup", () => {
  it("close() closes buffered VideoSamples and deletes underlying decoder", async () => {
    const img1 = createFakeImage(1_000_000n);
    const img2 = createFakeImage(2_000_000n);
    const fakeLibDecoder = createFakeLibde265Decoder([[img1, img2]]);

    const emitted: VideoSample[] = [];
    const decoder = new WasmHevcDecoder();
    Object.assign(decoder, {
      decoder: fakeLibDecoder,
      onSample: (s: VideoSample) => emitted.push(s)
    });

    await decoder.decode(
      new EncodedPacket(new Uint8Array([0, 0, 0, 1, 0]), "key", 1, 0.033)
    );

    // Only 2 pictures pushed and MAX_REORDER_PICS = 4, so both remain in reorderBuffer
    expect(emitted).toHaveLength(0);
    expect(img1.isDeleted).toBe(true);
    expect(img2.isDeleted).toBe(true);

    const internal = decoder as unknown as {
      reorderBuffer: PresentationOrderBuffer<VideoSample>;
      packetDurations: Map<bigint, number>;
    };
    const closedTimestamps: number[] = [];
    const origCloseAll = internal.reorderBuffer.closeAll.bind(
      internal.reorderBuffer
    );
    internal.reorderBuffer.closeAll = onClose => {
      origCloseAll(sample => {
        closedTimestamps.push(sample.timestamp);
        onClose(sample);
      });
    };

    await decoder.close();

    expect(closedTimestamps).toEqual([1, 2]);
    expect(internal.packetDurations.size).toBe(0);
    expect(fakeLibDecoder.deleted).toBe(true);
  });

  it("closes failing sample, remaining batch samples, and buffered samples when emitSample throws", async () => {
    const img1 = createFakeImage(1_000_000n);
    const img2 = createFakeImage(2_000_000n);
    const img3 = createFakeImage(3_000_000n);
    const img4 = createFakeImage(4_000_000n);
    const img5 = createFakeImage(5_000_000n);
    const fakeLibDecoder = createFakeLibde265Decoder([
      [img1, img2, img3, img4, img5]
    ]);

    const seenSamples: VideoSample[] = [];
    const closedSamples: number[] = [];

    const decoder = new WasmHevcDecoder();
    Object.assign(decoder, {
      decoder: fakeLibDecoder,
      onSample: (s: VideoSample) => {
        seenSamples.push(s);
        // Throw on the first emitted sample during push (ts=1), leaving rest in reorderBuffer
        throw new Error("downstream sink failure");
      }
    });

    // Wrap reorderBuffer.push to track every VideoSample created
    const internal = decoder as unknown as {
      reorderBuffer: PresentationOrderBuffer<VideoSample>;
    };
    const origPush = internal.reorderBuffer.push.bind(internal.reorderBuffer);
    internal.reorderBuffer.push = sample => {
      const origClose = sample.close.bind(sample);
      sample.close = () => {
        closedSamples.push(sample.timestamp);
        origClose();
      };
      return origPush(sample);
    };

    await expect(
      decoder.decode(
        new EncodedPacket(new Uint8Array([0, 0, 0, 1, 0]), "key", 1, 0.033)
      )
    ).rejects.toThrow("downstream sink failure");

    // Failing sample (ts=1) plus buffered samples (ts=2,3,4,5) must all be closed
    expect(seenSamples).toHaveLength(1);
    expect(closedSamples.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(internal.reorderBuffer.drain()).toEqual([]);
  });

  it("closes remaining samples in flush batch when emitSample throws mid-flush", async () => {
    const img1 = createFakeImage(1_000_000n);
    const img2 = createFakeImage(2_000_000n);
    const img3 = createFakeImage(3_000_000n);
    const fakeLibDecoder = createFakeLibde265Decoder([[img1, img2, img3]]);

    const closedSamples: number[] = [];
    let emitCount = 0;

    const decoder = new WasmHevcDecoder();
    Object.assign(decoder, {
      decoder: fakeLibDecoder,
      onSample: (s: VideoSample) => {
        emitCount++;
        if (emitCount === 1) {
          s.close();
          return;
        }
        throw new Error("flush sink failure");
      }
    });

    const internal = decoder as unknown as {
      reorderBuffer: PresentationOrderBuffer<VideoSample>;
    };
    const origPush = internal.reorderBuffer.push.bind(internal.reorderBuffer);
    internal.reorderBuffer.push = sample => {
      const origClose = sample.close.bind(sample);
      sample.close = () => {
        closedSamples.push(sample.timestamp);
        origClose();
      };
      return origPush(sample);
    };

    await expect(decoder.flush()).rejects.toThrow("flush sink failure");

    expect(closedSamples.sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(internal.reorderBuffer.drain()).toEqual([]);
  });
});

describe("loadLibde265", () => {
  it("resets cached promise on failure so subsequent calls retry", async () => {
    const p1 = loadLibde265();
    await expect(p1).rejects.toThrow();

    const p2 = loadLibde265();
    expect(p2).not.toBe(p1);
    await expect(p2).rejects.toThrow();
  });
});

describe("decodeHevcKeyframeToI420", () => {
  it("decodes the HEVC fixture keyframe", async () => {
    const { Input, BufferSource, MP4, EncodedPacketSink } =
      await import("mediabunny");
    const bytes = await Bun.file(
      "src/backend/modules/media/fixtures/video/hevc.mp4"
    ).arrayBuffer();
    const input = new Input({
      source: new BufferSource(bytes),
      formats: [MP4]
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("no video track");
      const config = await track.getDecoderConfig();
      const packet = await new EncodedPacketSink(track).getFirstKeyPacket();
      if (!packet) throw new Error("no keyframe");

      const res = await decodeHevcKeyframeToI420({
        packetData: packet.data,
        description: config?.description,
        loadModule: async () => {
          const modulePath = [
            "..",
            "..",
            "..",
            "..",
            "..",
            "..",
            "node_modules",
            "@yume-chan",
            "libde265",
            "libde265.mjs"
          ].join("/");
          const mod = (await import(/* @vite-ignore */ modulePath)) as {
            default: (o: unknown) => Promise<never>;
          };
          return mod.default({
            wasmBinary: await Bun.file(
              "node_modules/@yume-chan/libde265/libde265.wasm"
            ).arrayBuffer()
          });
        }
      });
      expect(res.width).toBeGreaterThan(0);
      expect(res.height).toBeGreaterThan(0);
      let max = 0;
      for (let i = 0; i < res.width * res.height; i++) {
        max = Math.max(max, res.data[i] ?? 0);
      }
      expect(max).toBeGreaterThan(0);
    } finally {
      input.dispose();
    }
  });
});
