import {
  ACCEPTED_VIDEO_TYPES,
  MAX_TRANSCODE_DURATION_S,
  VIDEO_AUDIO_UNSUPPORTED_MESSAGE,
  VIDEO_NO_ENCODER_MESSAGE,
  VIDEO_NO_VIDEO_TRACK_MESSAGE,
  VIDEO_TOO_LONG_MESSAGE,
  VIDEO_UNDECODABLE_MESSAGE
} from "@/shared/media";

export const MAX_DURATION_S = MAX_TRANSCODE_DURATION_S;
export const MAX_LONG_EDGE = 1920;
export const MAX_SHORT_EDGE = 1080;
export const MAX_FPS = 60;
export const FPS_TOLERANCE = 1;

export const TARGET_VIDEO_BITRATE = 6_000_000;
export const WASM_QP = 28;
export const WASM_SPEED = 10;

export type DecoderTier = "webcodecs" | "native" | "wasm";
export type EncoderTier = "webcodecs" | "wasm";

export type RejectReason =
  | "no-video"
  | "too-long"
  | "undecodable-source"
  | "no-h264-encoder"
  | "audio-unsupported"
  | "forced-tier-unavailable";

export const REJECT_MESSAGES: Record<RejectReason, string> = {
  "too-long": VIDEO_TOO_LONG_MESSAGE,
  "undecodable-source": VIDEO_UNDECODABLE_MESSAGE,
  "no-h264-encoder": VIDEO_NO_ENCODER_MESSAGE,
  "audio-unsupported": VIDEO_AUDIO_UNSUPPORTED_MESSAGE,
  "no-video": VIDEO_NO_VIDEO_TRACK_MESSAGE,
  "forced-tier-unavailable": "The forced tier isn't available in this browser."
};

export interface VideoProbeInfo {
  codec: string | null;
  codecParameterString?: string | null;
  codedWidth: number;
  codedHeight: number;
  displayWidth: number;
  displayHeight: number;
  rotation?: number;
  fps: number;
  hdr?: boolean;
  colorSpace?: VideoColorSpaceInit;
  canDecodeNative?: boolean;
}

export interface AudioTrackInfo {
  id: number;
  codec: string | null;
  channels?: number;
  sampleRate?: number;
}

export interface AudioProbeInfo {
  tracks: AudioTrackInfo[];
  chosenTrackId: number | null;
  chosenCodec: string | null;
}

export interface ProbeResult {
  duration: number;
  mimeType?: string;
  firstTimestamp?: number;
  fileSize?: number;
  fileType?: string;
  bitrate?: number;
  video: VideoProbeInfo | null;
  audio: AudioProbeInfo | null;
}

export interface CapabilitySnapshot {
  webcodecsDecodes: boolean;
  nativePlayback: boolean | "untested";
  wasm: boolean;
  webcodecsEncodesAvc: boolean;
  webcodecsAudio: boolean;
}

export interface VideoOverrides {
  decoder?: DecoderTier;
  encoder?: EncoderTier;
  forceTranscode?: boolean;
  cannotCopy?: boolean;
}

export interface OutputDimensions {
  width: number;
  height: number;
  scale: number;
  resize: boolean;
  halvings?: number;
}

export type DecisionResult =
  | {
      path: "direct";
    }
  | {
      path: "copy";
      audioTrackId: number | null;
    }
  | {
      path: "needs-trial";
      reasons: string[];
    }
  | {
      path: "transcode";
      decoderTier: DecoderTier;
      encoderTier: EncoderTier;
      reasons: string[];
      output: OutputDimensions;
      fpsCeiling: number;
      audioTrackId: number | null;
      transcodeAudio: boolean;
    }
  | {
      path: "reject";
      reason: RejectReason;
    };

export function isDirectContainerMime(mimeType?: string | null): boolean {
  if (!mimeType) {
    return false;
  }
  const base = mimeType.split(";")[0]?.trim().toLowerCase();
  if (!base) {
    return false;
  }
  return (ACCEPTED_VIDEO_TYPES as readonly string[]).includes(base);
}

export function roundEven(n: number): number {
  return Math.round(n / 2) * 2;
}

export function chooseAudioTrack(
  tracks: AudioTrackInfo[]
): AudioTrackInfo | null {
  if (!tracks || tracks.length === 0) {
    return null;
  }
  const aacTrack = tracks.find(t => t.codec?.toLowerCase() === "aac");
  if (aacTrack) {
    return aacTrack;
  }
  return tracks[0] ?? null;
}

export function resolveFrameRate(
  sourceFps: number,
  ceiling: number
): number | undefined {
  return sourceFps > ceiling + FPS_TOLERANCE ? ceiling : undefined;
}

export function calculateOutputDimensions(options: {
  displayWidth: number;
  displayHeight: number;
  codedWidth?: number;
  codedHeight?: number;
  decoderTier: DecoderTier;
}): OutputDimensions {
  const { displayWidth, displayHeight, codedWidth, codedHeight, decoderTier } =
    options;

  if (decoderTier === "wasm") {
    let w = codedWidth ?? displayWidth;
    let h = codedHeight ?? displayHeight;
    let halvings = 0;
    while (Math.max(w, h) > MAX_LONG_EDGE || Math.min(w, h) > MAX_SHORT_EDGE) {
      w = Math.floor(w / 2);
      h = Math.floor(h / 2);
      halvings++;
    }
    w = roundEven(w);
    h = roundEven(h);
    const scale = Math.pow(0.5, halvings);
    return {
      width: w,
      height: h,
      scale,
      resize: halvings > 0,
      halvings
    };
  }

  const longEdge = Math.max(displayWidth, displayHeight);
  const shortEdge = Math.min(displayWidth, displayHeight);
  const scale = Math.min(
    1,
    MAX_LONG_EDGE / longEdge,
    MAX_SHORT_EDGE / shortEdge
  );

  if (scale < 1) {
    return {
      width: roundEven(displayWidth * scale),
      height: roundEven(displayHeight * scale),
      scale,
      resize: true
    };
  }

  return {
    width: roundEven(displayWidth),
    height: roundEven(displayHeight),
    scale: 1,
    resize: false
  };
}

export function decidePath(
  probe: ProbeResult,
  caps: CapabilitySnapshot,
  overrides?: VideoOverrides
): DecisionResult {
  // 1. No video track: reject no-video
  if (!probe.video) {
    return { path: "reject", reason: "no-video" };
  }

  // 2. Check compliance and direct container eligibility
  const isAvc = probe.video.codec?.toLowerCase() === "avc";
  const audioTracks = probe.audio?.tracks ?? [];
  const chosenAudioTrack = chooseAudioTrack(audioTracks);
  const isAacAudio =
    !chosenAudioTrack || chosenAudioTrack.codec?.toLowerCase() === "aac";

  const dw = probe.video.displayWidth;
  const dh = probe.video.displayHeight;
  const longEdge = Math.max(dw, dh);
  const shortEdge = Math.min(dw, dh);
  const fpsCeiling = MAX_FPS;
  const isWithinDimensions =
    longEdge <= MAX_LONG_EDGE && shortEdge <= MAX_SHORT_EDGE;
  const isWithinFps = probe.video.fps <= fpsCeiling + FPS_TOLERANCE;
  const isCompliant = isAvc && isAacAudio && isWithinDimensions && isWithinFps;
  const isDirectContainer = isDirectContainerMime(probe.mimeType);

  // 3. Overrides forcing transcode or disallowing copy
  const forcesTranscode = Boolean(
    overrides?.forceTranscode ||
    overrides?.cannotCopy ||
    overrides?.decoder ||
    overrides?.encoder
  );

  // 4. Compliant MP4/MOV direct uploads have no duration cap
  if (isDirectContainer && isCompliant && !forcesTranscode) {
    return { path: "direct" };
  }

  // 5. Client remux/transcode paths enforce MAX_DURATION_S
  if (probe.duration > MAX_DURATION_S) {
    return { path: "reject", reason: "too-long" };
  }

  // 6. Compliant MKV/WebM stream-copy remux into MP4
  if (isCompliant && !forcesTranscode) {
    return {
      path: "copy",
      audioTrackId: chosenAudioTrack?.id ?? null
    };
  }

  // 7. Transcode
  const reasons: string[] = [];
  if (overrides?.cannotCopy) {
    reasons.push("cannot-copy");
  } else if (
    overrides?.forceTranscode ||
    overrides?.decoder ||
    overrides?.encoder
  ) {
    reasons.push("forced");
  }
  if (!isAvc) {
    reasons.push(`codec:${probe.video.codec ?? "unknown"}`);
  }
  if (!isWithinDimensions) {
    reasons.push("resolution");
  }
  if (!isWithinFps) {
    reasons.push("fps");
  }
  if (chosenAudioTrack && !isAacAudio) {
    reasons.push(`audio:${chosenAudioTrack.codec ?? "unknown"}`);
  }
  if (reasons.length === 0) {
    reasons.push("transcode");
  }

  // Decoder tier selection
  let decoderTier: DecoderTier;
  if (overrides?.decoder) {
    const forced = overrides.decoder;
    let available = false;
    if (forced === "webcodecs") {
      available = Boolean(caps.webcodecsDecodes);
    } else if (forced === "native") {
      if (caps.nativePlayback === "untested") {
        return { path: "needs-trial", reasons };
      }
      available = caps.nativePlayback === true;
    } else if (forced === "wasm") {
      available =
        probe.video.codec?.toLowerCase() === "hevc" && Boolean(caps.wasm);
    }
    if (!available) {
      return { path: "reject", reason: "forced-tier-unavailable" };
    }
    decoderTier = forced;
  } else {
    if (caps.webcodecsDecodes) {
      decoderTier = "webcodecs";
    } else if (caps.nativePlayback === true) {
      decoderTier = "native";
    } else if (caps.nativePlayback === "untested") {
      return { path: "needs-trial", reasons };
    } else if (probe.video.codec?.toLowerCase() === "hevc" && caps.wasm) {
      decoderTier = "wasm";
    } else {
      return { path: "reject", reason: "undecodable-source" };
    }
  }

  // Encoder tier selection
  let encoderTier: EncoderTier;
  if (overrides?.encoder) {
    const forced = overrides.encoder;
    let available = false;
    if (forced === "webcodecs") {
      available = Boolean(caps.webcodecsEncodesAvc);
    } else if (forced === "wasm") {
      available = Boolean(caps.wasm);
    }
    if (!available) {
      return { path: "reject", reason: "forced-tier-unavailable" };
    }
    encoderTier = forced;
  } else {
    if (caps.webcodecsEncodesAvc) {
      encoderTier = "webcodecs";
    } else if (caps.wasm) {
      encoderTier = "wasm";
    } else {
      return { path: "reject", reason: "no-h264-encoder" };
    }
  }

  // Audio compatibility check
  let transcodeAudio = false;
  if (chosenAudioTrack && !isAacAudio) {
    if (caps.webcodecsAudio && decoderTier !== "native") {
      transcodeAudio = true;
    } else {
      return { path: "reject", reason: "audio-unsupported" };
    }
  }

  const output = calculateOutputDimensions({
    displayWidth: probe.video.displayWidth,
    displayHeight: probe.video.displayHeight,
    codedWidth: probe.video.codedWidth,
    codedHeight: probe.video.codedHeight,
    decoderTier
  });

  return {
    path: "transcode",
    decoderTier,
    encoderTier,
    reasons,
    output,
    fpsCeiling,
    audioTrackId: chosenAudioTrack?.id ?? null,
    transcodeAudio
  };
}

export function decideCannotCopy(
  probe: ProbeResult,
  caps: CapabilitySnapshot,
  overrides?: VideoOverrides
): DecisionResult {
  return decidePath(probe, caps, { ...overrides, cannotCopy: true });
}

export function needsSlowOptimizationWarning(
  _probe: ProbeResult,
  caps: CapabilitySnapshot,
  decision: DecisionResult
): boolean {
  if (
    decision.path === "direct" ||
    decision.path === "copy" ||
    decision.path === "reject"
  ) {
    return false;
  }
  if (decision.path === "transcode") {
    return decision.decoderTier === "wasm" || decision.encoderTier === "wasm";
  }
  return !caps.webcodecsEncodesAvc;
}
