import {
  CustomVideoEncoder,
  type VideoCodec,
  type VideoSample
} from "mediabunny";

import { getWasmEncoderEnabled } from "../tiers";
import { highBitDepthToI420, nv12ToI420 } from "../yuv";

export interface WasmEncoderConfig {
  quantizationParameter?: number;
  kbps?: number;
  speed?: number;
}

let activeEncoderConfig: WasmEncoderConfig = {};

export function configureWasmEncoder(config: WasmEncoderConfig = {}): void {
  activeEncoderConfig = config;
}

interface PendingFrameAck {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

/** Custom Mediabunny encoder backed by an off-thread h264-mp4-encoder Worker. */
export class WasmH264Encoder extends CustomVideoEncoder {
  private worker: Worker | null = null;
  private recordedTimings: Array<{ timestamp: number; duration: number }> = [];
  private firstFrameKind: "yuv" | "rgba" | null = null;
  private firstColorSpace: VideoColorSpaceInit | null = null;
  private pendingFrameAcks: PendingFrameAck[] = [];
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: unknown) => void) | null = null;
  private finalizeResolve: ((buf: ArrayBuffer) => void) | null = null;
  private finalizeReject: ((err: unknown) => void) | null = null;

  static override supports(codec: VideoCodec): boolean {
    return codec === "avc" && getWasmEncoderEnabled();
  }

  private rejectPending(err: Error): void {
    const readyReject = this.readyReject;
    this.readyResolve = null;
    this.readyReject = null;
    readyReject?.(err);

    for (const ack of this.pendingFrameAcks.splice(0)) {
      ack.reject(err);
    }

    const finalizeReject = this.finalizeReject;
    this.finalizeResolve = null;
    this.finalizeReject = null;
    finalizeReject?.(err);
  }

  private handleWorkerFailure(err: Error): void {
    this.rejectPending(err);
    this.onError?.(err);
  }

  override async init(): Promise<void> {
    this.worker = new Worker("/vendor/video/h264-worker.js");

    this.worker.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;

      if (data.type === "ready") {
        const resolve = this.readyResolve;
        this.readyResolve = null;
        this.readyReject = null;
        resolve?.();
      } else if (data.type === "frame-done") {
        const ack = this.pendingFrameAcks.shift();
        ack?.resolve();
      } else if (data.type === "result") {
        const resolve = this.finalizeResolve;
        this.finalizeResolve = null;
        this.finalizeReject = null;
        resolve?.(data.buffer);
      } else if (data.type === "error") {
        const message =
          typeof data.message === "string"
            ? data.message
            : "WASM H.264 worker error";
        this.handleWorkerFailure(new Error(message));
      }
    };

    this.worker.onerror = (event: ErrorEvent) => {
      const err =
        event.error instanceof Error
          ? event.error
          : new Error(event.message || "WASM H.264 worker error");
      this.handleWorkerFailure(err);
    };

    this.worker.onmessageerror = () => {
      this.handleWorkerFailure(new Error("WASM H.264 worker message error"));
    };

    const frameRate = Math.round(this.config.framerate ?? 30);
    const qp = activeEncoderConfig.quantizationParameter ?? 28;
    const kbps = activeEncoderConfig.kbps ?? 0;
    const speed = activeEncoderConfig.speed ?? 10;
    const groupOfPictures = Math.round(2 * frameRate);

    await new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      this.worker!.postMessage({
        type: "init",
        width: this.config.width,
        height: this.config.height,
        frameRate,
        quantizationParameter: qp,
        kbps,
        speed,
        groupOfPictures
      });
    });
  }

  override async encode(
    sample: VideoSample,
    _options?: VideoEncoderEncodeOptions
  ): Promise<void> {
    if (!this.worker) {
      throw new Error("WasmH264Encoder not initialized");
    }

    this.recordedTimings.push({
      timestamp: sample.timestamp,
      duration: sample.duration
    });

    if (!this.firstColorSpace && sample.colorSpace) {
      this.firstColorSpace = sample.colorSpace;
    }

    const width = sample.codedWidth;
    const height = sample.codedHeight;
    const format = sample.format;

    let kind: "yuv" | "rgba";
    let buffer: ArrayBuffer;

    if (format === "I420") {
      kind = "yuv";
      const yuvBytes = new Uint8Array((width * height * 3) / 2);
      sample.copyTo(yuvBytes);
      buffer = yuvBytes.buffer as ArrayBuffer;
    } else if (format === "NV12") {
      kind = "yuv";
      const nv12Bytes = new Uint8Array((width * height * 3) / 2);
      sample.copyTo(nv12Bytes);
      const i420Bytes = nv12ToI420(nv12Bytes, width, height);
      buffer = i420Bytes.buffer as ArrayBuffer;
    } else if (format === "I420P10" || format === "I420P12") {
      kind = "yuv";
      const highBytes = new Uint8Array(width * height * 3);
      sample.copyTo(highBytes);
      const bitDepth = format === "I420P10" ? 10 : 12;
      const i420Bytes = highBitDepthToI420(highBytes, width, height, bitDepth);
      buffer = i420Bytes.buffer as ArrayBuffer;
    } else {
      kind = "rgba";
      const rgbaBytes = new Uint8Array(width * height * 4);
      sample.copyTo(rgbaBytes, { format: "RGBA" });
      buffer = rgbaBytes.buffer as ArrayBuffer;
    }

    if (!this.firstFrameKind) {
      this.firstFrameKind = kind;
    }

    let resolveAck!: () => void;
    let rejectAck!: (err: unknown) => void;
    const ackPromise = new Promise<void>((resolve, reject) => {
      resolveAck = resolve;
      rejectAck = reject;
    });
    // Prevent unhandled rejection if a later error rejects queued acks before they are awaited
    ackPromise.catch(() => {});
    this.pendingFrameAcks.push({
      promise: ackPromise,
      resolve: resolveAck,
      reject: rejectAck
    });

    try {
      this.worker.postMessage({ type: "frame", kind, buffer }, [buffer]);
    } catch (err) {
      this.pendingFrameAcks.pop();
      throw err;
    }

    // Keep at most 2 frames in flight
    while (this.pendingFrameAcks.length >= 2) {
      await this.pendingFrameAcks[0]!.promise;
    }
  }

  override async flush(): Promise<void> {
    if (!this.worker) return;

    while (this.pendingFrameAcks.length > 0) {
      await this.pendingFrameAcks[0]!.promise;
    }

    const mp4Buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      this.finalizeResolve = resolve;
      this.finalizeReject = reject;
      this.worker!.postMessage({ type: "finalize" });
    });

    const { BufferSource, EncodedPacket, EncodedPacketSink, Input, MP4 } =
      await import("mediabunny");

    const input = new Input({
      source: new BufferSource(mp4Buffer),
      formats: [MP4]
    });

    try {
      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack) {
        throw new Error("No video track found in WASM encoder MP4 output");
      }

      const decoderConfig = await videoTrack.getDecoderConfig();
      if (!decoderConfig) {
        throw new Error("Failed to get decoderConfig from WASM encoder output");
      }

      if (this.firstFrameKind === "rgba") {
        decoderConfig.colorSpace = {
          primaries: "bt709",
          transfer: "bt709",
          matrix: "smpte170m",
          fullRange: false
        };
      } else {
        decoderConfig.colorSpace = this.firstColorSpace ?? {
          primaries: "bt709",
          transfer: "bt709",
          matrix: "bt709",
          fullRange: false
        };
      }

      const sink = new EncodedPacketSink(videoTrack);
      let packetIndex = 0;
      let lastTimestamp = -Infinity;

      for await (const pkt of sink.packets()) {
        if (packetIndex >= this.recordedTimings.length) {
          throw new Error(
            `Packet count exceeded frame count: ${packetIndex} >= ${this.recordedTimings.length}`
          );
        }

        const timing = this.recordedTimings[packetIndex]!;
        if (timing.timestamp < lastTimestamp) {
          throw new Error(
            `Timestamp went backwards: ${timing.timestamp} < ${lastTimestamp}`
          );
        }
        lastTimestamp = timing.timestamp;

        const reStamped = new EncodedPacket(
          pkt.data,
          pkt.type,
          timing.timestamp,
          timing.duration
        );

        this.onPacket(
          reStamped,
          packetIndex === 0 ? { decoderConfig } : undefined
        );
        packetIndex++;
      }

      if (packetIndex !== this.recordedTimings.length) {
        throw new Error(
          `WASM encoder produced ${packetIndex} packets for ${this.recordedTimings.length} frames`
        );
      }
    } finally {
      input.dispose();
    }
  }

  override async close(): Promise<void> {
    this.rejectPending(new Error("WasmH264Encoder closed"));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
