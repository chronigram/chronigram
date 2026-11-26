import type { Decoder, MainModule } from "@yume-chan/libde265";
import {
  CustomVideoDecoder,
  type EncodedPacket,
  type VideoCodec,
  type VideoSample
} from "mediabunny";

import { getWasmDecoderActive } from "../tiers";
import { libde265ImageToI420 } from "../yuv";

export interface WasmDecoderConfig {
  halvings?: number;
}

let activeDecoderConfig: WasmDecoderConfig = {};

export function configureWasmDecoder(config: WasmDecoderConfig = {}): void {
  activeDecoderConfig = config;
}

export const MAX_REORDER_PICS = 4;

/** Reorders decoded frames by presentation timestamp up to `maxDelay` depth. */
export class PresentationOrderBuffer<T extends { timestamp: number }> {
  private queue: T[] = [];
  private highWaterMark = 0;
  private maxObservedReorderDepth = 0;

  constructor(private readonly maxDelay: number = MAX_REORDER_PICS) {}

  push(item: T): T[] {
    let insertIdx = this.queue.length;
    for (let i = 0; i < this.queue.length; i++) {
      const existing = this.queue[i];
      if (existing && item.timestamp < existing.timestamp) {
        insertIdx = i;
        break;
      }
    }
    const reorderDepth = this.queue.length - insertIdx;
    this.maxObservedReorderDepth = Math.max(
      this.maxObservedReorderDepth,
      reorderDepth
    );

    this.queue.splice(insertIdx, 0, item);
    this.highWaterMark = Math.max(this.highWaterMark, this.queue.length);

    const toEmitCount = Math.max(0, this.queue.length - this.maxDelay);
    return this.queue.splice(0, toEmitCount);
  }

  drain(): T[] {
    return this.queue.splice(0);
  }

  flush(): T[] {
    return this.drain();
  }

  closeAll(onClose: (item: T) => void): void {
    for (const item of this.drain()) {
      onClose(item);
    }
  }

  get maxBuffered(): number {
    return this.highWaterMark;
  }

  get maxReorderDepth(): number {
    return this.maxObservedReorderDepth;
  }
}

let libde265Promise: Promise<MainModule> | null = null;

export async function loadLibde265(): Promise<MainModule> {
  if (!libde265Promise) {
    const url = ["", "vendor", "video", "libde265.mjs"].join("/");
    libde265Promise = (async () => {
      const mod = (await import(/* @vite-ignore */ url)) as {
        default: (options: unknown) => Promise<MainModule>;
      };
      return mod.default({
        locateFile: (f: string) => "/vendor/video/" + f
      });
    })().catch(err => {
      libde265Promise = null;
      throw err;
    });
  }
  return libde265Promise;
}

function mapPrimaries(code: number): VideoColorPrimaries {
  switch (code) {
    case 1:
      return "bt709";
    case 5:
      return "bt470bg";
    case 6:
      return "smpte170m";
    case 9:
      return "bt2020" as VideoColorPrimaries;
    case 12:
      return "smpte432" as VideoColorPrimaries;
    default:
      return "bt709";
  }
}

function mapTransfer(code: number): VideoTransferCharacteristics {
  switch (code) {
    case 1:
    case 14:
    case 15:
      return "bt709";
    case 6:
      return "smpte170m";
    case 8:
      return "linear" as VideoTransferCharacteristics;
    case 13:
      return "iec61966-2-1";
    case 16:
      return "pq" as VideoTransferCharacteristics;
    case 18:
      return "hlg" as VideoTransferCharacteristics;
    default:
      return "bt709";
  }
}

function mapMatrix(code: number): VideoMatrixCoefficients {
  switch (code) {
    case 0:
      return "rgb";
    case 1:
      return "bt709";
    case 5:
      return "bt470bg";
    case 6:
      return "smpte170m";
    case 9:
      return "bt2020-ncl" as VideoMatrixCoefficients;
    default:
      return "bt709";
  }
}

function parseHvcC(desc: AllowSharedBufferSource): {
  nalLengthSize: number;
  parameterSets: Uint8Array[];
} {
  const bytes =
    desc instanceof Uint8Array
      ? desc
      : desc instanceof ArrayBuffer
        ? new Uint8Array(desc)
        : ArrayBuffer.isView(desc)
          ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
          : null;

  if (!bytes || bytes.length < 23) {
    return { nalLengthSize: 4, parameterSets: [] };
  }

  // Low two bits of byte 21 give lengthSizeMinusOne
  const nalLengthSize = ((bytes[21] ?? 3) & 0x03) + 1;
  const parameterSets: Uint8Array[] = [];
  const numOfArrays = bytes[22] ?? 0;
  let offset = 23;

  for (let a = 0; a < numOfArrays && offset + 3 <= bytes.length; a++) {
    const numNalus = ((bytes[offset + 1] ?? 0) << 8) | (bytes[offset + 2] ?? 0);
    offset += 3;

    for (let n = 0; n < numNalus && offset + 2 <= bytes.length; n++) {
      const nalLen = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
      offset += 2;

      if (offset + nalLen <= bytes.length) {
        parameterSets.push(bytes.subarray(offset, offset + nalLen));
        offset += nalLen;
      }
    }
  }

  return { nalLengthSize, parameterSets };
}

export interface HevcKeyframeResult {
  data: Uint8Array;
  width: number;
  height: number;
  colorSpace: VideoColorSpaceInit;
}

/** Decodes a single HEVC keyframe packet to packed I420 using libde265 WASM. */
export async function decodeHevcKeyframeToI420(options: {
  packetData: Uint8Array;
  description?: AllowSharedBufferSource;
  loadModule?: () => Promise<MainModule>;
}): Promise<HevcKeyframeResult> {
  const mod = await (options.loadModule ?? loadLibde265)();
  const { nalLengthSize, parameterSets } = options.description
    ? parseHvcC(options.description)
    : { nalLengthSize: 4, parameterSets: [] };

  const decoder = new mod.Decoder();
  try {
    for (const ps of parameterSets) {
      decoder.pushNal(ps, 0n);
    }

    const data = options.packetData;
    let offset = 0;
    while (offset + nalLengthSize <= data.length) {
      let nalLen = 0;
      for (let b = 0; b < nalLengthSize; b++) {
        nalLen = (nalLen << 8) | (data[offset + b] ?? 0);
      }
      offset += nalLengthSize;
      if (offset + nalLen > data.length) break;
      decoder.pushNal(data.subarray(offset, offset + nalLen), 0n);
      offset += nalLen;
    }
    decoder.pushEndOfFrame();

    let result = decoder.decode();
    let image = decoder.getNextPicture();
    while (!image && result.more) {
      result = decoder.decode();
      image = decoder.getNextPicture();
    }
    if (!image) {
      decoder.flushData();
      image = decoder.getNextPicture();
    }
    if (!image) {
      throw new Error("libde265 did not produce a picture for keyframe packet");
    }

    try {
      const colorSpace: VideoColorSpaceInit = {
        primaries: mapPrimaries(image.colorPrimaries),
        transfer: mapTransfer(image.transferCharacteristics),
        matrix: mapMatrix(image.matrixCoefficients),
        fullRange: image.isFullRange
      };
      const packed = libde265ImageToI420(image, 0);
      return {
        data: packed.data,
        width: packed.width,
        height: packed.height,
        colorSpace
      };
    } finally {
      image.delete();
    }
  } finally {
    decoder.delete();
  }
}

/** Custom Mediabunny decoder backed by libde265 WASM for HEVC streams. */
export class WasmHevcDecoder extends CustomVideoDecoder {
  private decoder: Decoder | null = null;
  private nalLengthSize = 4;
  private packetDurations = new Map<bigint, number>();
  private reorderBuffer = new PresentationOrderBuffer<VideoSample>(
    MAX_REORDER_PICS
  );
  private lastEmittedTimestamp = -Infinity;

  static override supports(codec: VideoCodec): boolean {
    return codec === "hevc" && getWasmDecoderActive();
  }

  override async init(): Promise<void> {
    const mod = await loadLibde265();
    this.decoder = new mod.Decoder();

    if (this.config.description) {
      this.parseHvcC(this.config.description);
    }
  }

  private parseHvcC(desc: AllowSharedBufferSource): void {
    const { nalLengthSize, parameterSets } = parseHvcC(desc);
    this.nalLengthSize = nalLengthSize;
    if (this.decoder) {
      for (const nalData of parameterSets) {
        this.decoder.pushNal(nalData, 0n);
      }
    }
  }

  override async decode(packet: EncodedPacket): Promise<void> {
    if (!this.decoder) {
      throw new Error("WasmHevcDecoder not initialized");
    }

    const pts = BigInt(Math.round(packet.timestamp * 1e6));
    this.packetDurations.set(pts, packet.duration);

    const data = packet.data;
    let offset = 0;
    while (offset + this.nalLengthSize <= data.length) {
      let nalLen = 0;
      for (let b = 0; b < this.nalLengthSize; b++) {
        nalLen = (nalLen << 8) | (data[offset + b] ?? 0);
      }
      offset += this.nalLengthSize;

      if (offset + nalLen <= data.length) {
        const nal = data.subarray(offset, offset + nalLen);
        this.decoder.pushNal(nal, pts);
        offset += nalLen;
      } else {
        break;
      }
    }

    this.decoder.pushEndOfFrame();
    let result = this.decoder.decode();
    await this.drainPictures();
    while (result.more) {
      result = this.decoder.decode();
      await this.drainPictures();
    }
  }

  private async drainPictures(): Promise<void> {
    if (!this.decoder) return;
    const { VideoSample } = await import("mediabunny");

    while (true) {
      const image = this.decoder.getNextPicture();
      if (!image) break;

      let timestamp: number;
      let duration: number;
      let colorSpace: VideoColorSpaceInit;
      let buffer: Uint8Array;
      let width: number;
      let height: number;

      try {
        const pts = image.pts;
        duration = this.packetDurations.get(pts) ?? 1 / 30;
        this.packetDurations.delete(pts);
        timestamp = Number(pts) / 1e6;

        colorSpace = {
          primaries: mapPrimaries(image.colorPrimaries),
          transfer: mapTransfer(image.transferCharacteristics),
          matrix: mapMatrix(image.matrixCoefficients),
          fullRange: image.isFullRange
        };

        const halvings = activeDecoderConfig.halvings ?? 0;
        ({
          data: buffer,
          width,
          height
        } = libde265ImageToI420(image, halvings));
      } finally {
        image.delete();
      }

      const sample = new VideoSample(buffer, {
        format: "I420",
        codedWidth: width,
        codedHeight: height,
        timestamp,
        duration,
        colorSpace
      });

      this.emitBatch(this.reorderBuffer.push(sample));
    }
  }

  private emitBatch(samples: VideoSample[]): void {
    for (let i = 0; i < samples.length; i++) {
      try {
        this.emitSample(samples[i]!);
      } catch (err) {
        for (let j = i; j < samples.length; j++) {
          samples[j]!.close();
        }
        this.reorderBuffer.closeAll(s => s.close());
        throw err;
      }
    }
  }

  private emitSample(sample: VideoSample): void {
    if (sample.timestamp <= this.lastEmittedTimestamp) {
      throw new Error(
        `PresentationOrderBuffer guard failed: timestamp went backwards or duplicate (${sample.timestamp} <= ${this.lastEmittedTimestamp})`
      );
    }
    this.lastEmittedTimestamp = sample.timestamp;
    this.onSample(sample);
  }

  override async flush(): Promise<void> {
    if (this.decoder) {
      this.decoder.flushData();
      await this.drainPictures();
      this.emitBatch(this.reorderBuffer.flush());
    }
  }

  override async close(): Promise<void> {
    this.reorderBuffer.closeAll(s => s.close());
    this.packetDurations.clear();
    if (this.decoder) {
      this.decoder.delete();
      this.decoder = null;
    }
  }
}
