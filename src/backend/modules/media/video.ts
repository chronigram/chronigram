import { FilePathSource, Input, MP4, QTFF } from "mediabunny";
import { rm } from "node:fs/promises";

import { payloadTooLarge, unsupportedMedia } from "@/backend/lib/errors";
import {
  ACCEPTED_VIDEO_TYPES,
  formatVideoAudioCodecErrorMessage,
  formatVideoCodecErrorMessage,
  VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE,
  VIDEO_NO_VIDEO_TRACK_MESSAGE,
  VIDEO_NOT_READABLE_MESSAGE,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE,
  type AcceptedVideoType
} from "@/shared/media";

export interface RawVideoFacts {
  canRead: boolean;
  mimeType: string | null;
  durationSeconds: number | null;
  videoTrackPresent: boolean;
  videoCodec: string | null;
  codecString: string | null;
  displayWidth: number | null;
  displayHeight: number | null;
  rotation: number | null;
  audioTrackPresent: boolean;
  audioCodec: string | null;
}

export interface ValidatedVideoFacts {
  mimeType: AcceptedVideoType;
  ext: "mp4" | "mov";
  width: number;
  height: number;
  durationMs: number;
  codec: string;
  rotation: number;
}

export async function readVideoFacts(path: string): Promise<RawVideoFacts> {
  const input = new Input({
    source: new FilePathSource(path),
    formats: [MP4, QTFF]
  });

  try {
    const canRead = await input.canRead();
    if (!canRead) {
      return {
        canRead: false,
        mimeType: null,
        durationSeconds: null,
        videoTrackPresent: false,
        videoCodec: null,
        codecString: null,
        displayWidth: null,
        displayHeight: null,
        rotation: null,
        audioTrackPresent: false,
        audioCodec: null
      };
    }

    const rawMime = await input.getMimeType();
    let durationSeconds: number | null = null;
    try {
      durationSeconds = await input.getDurationFromMetadata();
    } catch {
      durationSeconds = null;
    }

    const video = await input.getPrimaryVideoTrack();
    let codecString: string | null = null;
    if (video) {
      try {
        codecString = await video.getCodecParameterString();
      } catch {
        codecString = null;
      }
    }

    const audio = await input.getPrimaryAudioTrack();

    return {
      canRead: true,
      mimeType: rawMime,
      durationSeconds,
      videoTrackPresent: video !== null,
      videoCodec: video?.codec ?? null,
      codecString,
      displayWidth: video?.displayWidth ?? null,
      displayHeight: video?.displayHeight ?? null,
      rotation: video?.rotation ?? 0,
      audioTrackPresent: audio !== null,
      audioCodec: audio?.codec ?? null
    };
  } finally {
    input.dispose();
  }
}

export function validateVideoFacts(facts: RawVideoFacts): ValidatedVideoFacts {
  // 1. Not readable as MP4 or MOV: reject.
  if (!facts.canRead || !facts.mimeType) {
    throw unsupportedMedia(VIDEO_NOT_READABLE_MESSAGE);
  }
  const containerMime = (facts.mimeType.split(";")[0]?.trim() ??
    "") as AcceptedVideoType;
  if (!ACCEPTED_VIDEO_TYPES.includes(containerMime)) {
    throw unsupportedMedia(VIDEO_NOT_READABLE_MESSAGE);
  }
  const ext = containerMime === "video/quicktime" ? "mov" : "mp4";

  // 2. No video track: reject.
  if (!facts.videoTrackPresent || !facts.videoCodec) {
    throw unsupportedMedia(VIDEO_NO_VIDEO_TRACK_MESSAGE);
  }

  // 3. Video codec is not "avc": reject, naming the detected codec.
  if (facts.videoCodec !== "avc") {
    throw unsupportedMedia(formatVideoCodecErrorMessage(facts.videoCodec));
  }

  // 4. Audio track present and its codec is not "aac": reject.
  if (facts.audioTrackPresent && facts.audioCodec !== "aac") {
    throw unsupportedMedia(formatVideoAudioCodecErrorMessage(facts.audioCodec));
  }

  // 5. Duration is not a positive finite number, or display dimensions are not positive: reject.
  if (
    facts.durationSeconds === null ||
    !Number.isFinite(facts.durationSeconds) ||
    facts.durationSeconds <= 0 ||
    facts.displayWidth === null ||
    !Number.isFinite(facts.displayWidth) ||
    facts.displayWidth <= 0 ||
    facts.displayHeight === null ||
    !Number.isFinite(facts.displayHeight) ||
    facts.displayHeight <= 0
  ) {
    throw unsupportedMedia(VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE);
  }

  return {
    mimeType: containerMime,
    ext,
    width: Math.round(facts.displayWidth),
    height: Math.round(facts.displayHeight),
    durationMs: Math.round(facts.durationSeconds * 1000),
    codec: facts.codecString ?? "avc1",
    rotation: facts.rotation ?? 0
  };
}

export async function streamToFileWithLimit(
  stream: ReadableStream<Uint8Array>,
  destPath: string,
  maxBytes: number
): Promise<number> {
  const file = Bun.file(destPath);
  const writer = file.writer();
  let bytesWritten = 0;
  const reader = stream.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesWritten += value.byteLength;
      if (bytesWritten > maxBytes) {
        await reader.cancel();
        throw payloadTooLarge(VIDEO_PAYLOAD_TOO_LARGE_MESSAGE);
      }
      writer.write(value);
    }
    await writer.flush();
    return bytesWritten;
  } catch (err) {
    await rm(destPath, { force: true });
    throw err;
  } finally {
    await writer.end();
  }
}
