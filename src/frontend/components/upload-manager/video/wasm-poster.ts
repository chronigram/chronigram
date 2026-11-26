import { exportCanvasBlob, fileNameForBlobType } from "@/frontend/lib/canvas";

import type { VideoPosterResult } from "./poster";

const DEFAULT_TARGET_WIDTH = 800;

function isCanvasBlank(canvas: HTMLCanvasElement): boolean {
  const probe = document.createElement("canvas");
  probe.width = 32;
  probe.height = 32;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return false;
  }
  ctx.drawImage(canvas, 0, 0, 32, 32);
  const data = ctx.getImageData(0, 0, 32, 32).data;
  let anyAlpha = false;
  let anyColor = false;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) > 0) {
      anyAlpha = true;
      if (
        (data[i] ?? 0) > 0 ||
        (data[i + 1] ?? 0) > 0 ||
        (data[i + 2] ?? 0) > 0
      ) {
        anyColor = true;
        break;
      }
    }
  }
  return !anyAlpha || !anyColor;
}

/**
 * Renders packed RGBA pixels onto a 2D canvas with track rotation applied,
 * scaled down to at most `targetWidth` (never upscaled).
 */
export function renderRgbaToPosterCanvas(
  rgba: Uint8ClampedArray<ArrayBuffer>,
  codedWidth: number,
  codedHeight: number,
  rotation: number,
  targetWidth = DEFAULT_TARGET_WIDTH
): HTMLCanvasElement {
  const src = document.createElement("canvas");
  src.width = codedWidth;
  src.height = codedHeight;
  const srcCtx = src.getContext("2d");
  if (!srcCtx) {
    throw new Error("Could not get 2d context");
  }
  srcCtx.putImageData(new ImageData(rgba, codedWidth, codedHeight), 0, 0);

  const rot = ((Math.round(rotation) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const displayW = swap ? codedHeight : codedWidth;
  const displayH = swap ? codedWidth : codedHeight;
  const outW = Math.max(1, Math.min(targetWidth, displayW));
  const outH = Math.max(1, Math.round((displayH / displayW) * outW));

  const dst = document.createElement("canvas");
  dst.width = outW;
  dst.height = outH;
  const ctx = dst.getContext("2d");
  if (!ctx) {
    throw new Error("Could not get 2d context");
  }
  ctx.imageSmoothingQuality = "high";
  switch (rot) {
    case 90:
      ctx.translate(outW, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(src, 0, 0, outH, outW);
      break;
    case 180:
      ctx.translate(outW, outH);
      ctx.rotate(Math.PI);
      ctx.drawImage(src, 0, 0, outW, outH);
      break;
    case 270:
      ctx.translate(0, outH);
      ctx.rotate((3 * Math.PI) / 2);
      ctx.drawImage(src, 0, 0, outH, outW);
      break;
    default:
      ctx.drawImage(src, 0, 0, outW, outH);
  }
  return dst;
}

/**
 * Extracts a single poster frame by demuxing one keyframe with mediabunny and
 * decoding it with OpenH264 (AVC) or libde265 (HEVC) WASM, bypassing <video>
 * hardware canvas readback.
 */
export async function captureVideoPosterWasm(
  file: File,
  duration?: number,
  options: { targetWidth?: number } = {}
): Promise<VideoPosterResult> {
  if (typeof document === "undefined") {
    return { poster: null, meta: null };
  }

  try {
    const { Input, BlobSource, MP4, QTFF, MATROSKA, WEBM, EncodedPacketSink } =
      await import("mediabunny");
    const input = new Input({
      source: new BlobSource(file),
      formats: [MP4, QTFF, MATROSKA, WEBM]
    });

    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) {
        return { poster: null, meta: null };
      }

      const codec = track.codec;
      const rotation = await track.getRotation();
      const config = await track.getDecoderConfig();
      const trackDuration =
        duration && Number.isFinite(duration) && duration > 0
          ? duration
          : await input.computeDuration();
      const targetTime =
        Number.isFinite(trackDuration) && trackDuration > 0
          ? Math.min(1, trackDuration / 2)
          : 0;

      const sink = new EncodedPacketSink(track);
      const packet =
        (await sink.getKeyPacket(targetTime)) ??
        (await sink.getFirstKeyPacket());
      if (!packet) {
        return { poster: null, meta: null };
      }

      let decoded: {
        data: Uint8Array;
        width: number;
        height: number;
        colorSpace?: VideoColorSpaceInit;
      };

      if (codec === "avc") {
        const { decodeAvcKeyframeToI420 } =
          await import("./wasm/openh264-decoder");
        const avc = await decodeAvcKeyframeToI420({
          packetData: packet.data,
          description: config?.description
        });
        const colorSpace = await track.getColorSpace();
        decoded = { ...avc, colorSpace };
      } else if (codec === "hevc") {
        const { decodeHevcKeyframeToI420 } =
          await import("./wasm/hevc-decoder");
        decoded = await decodeHevcKeyframeToI420({
          packetData: packet.data,
          description: config?.description
        });
      } else {
        return { poster: null, meta: null };
      }

      const rot = ((Math.round(rotation) % 360) + 360) % 360;
      const swap = rot === 90 || rot === 270;
      const displayW = swap ? decoded.height : decoded.width;
      const displayH = swap ? decoded.width : decoded.height;
      const meta =
        displayW > 0 && displayH > 0
          ? {
              width: displayW,
              height: displayH,
              duration: Number.isFinite(trackDuration) ? trackDuration : 0
            }
          : null;

      const { i420ToRgba } = await import("./yuv");
      const rgba = i420ToRgba(
        decoded.data,
        decoded.width,
        decoded.height,
        decoded.colorSpace
      );
      const canvas = renderRgbaToPosterCanvas(
        rgba,
        decoded.width,
        decoded.height,
        rotation,
        options.targetWidth ?? DEFAULT_TARGET_WIDTH
      );
      if (isCanvasBlank(canvas)) {
        return { poster: null, meta };
      }

      const blob = await exportCanvasBlob(canvas);
      if (!blob) {
        return { poster: null, meta };
      }

      const fileName = fileNameForBlobType(file.name, blob.type);
      const poster = new File([blob], fileName, { type: blob.type });
      return { poster, meta };
    } finally {
      input.dispose();
    }
  } catch {
    return { poster: null, meta: null };
  }
}
