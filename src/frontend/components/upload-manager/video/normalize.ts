import {
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE
} from "@/shared/media";

import { probeVideoCapabilities } from "./capabilities";
import { captureVideo } from "./capture";
import {
  convertVideo,
  CopyNotPossibleError,
  type ProgressState
} from "./convert";
import {
  decideCannotCopy,
  decidePath,
  REJECT_MESSAGES,
  type DecisionResult,
  type RejectReason
} from "./policy";
import { probeVideo, type ProbeDetails } from "./probe";
import {
  getCapabilitySnapshot,
  initVideoTiers,
  readDevVideoOverrides,
  setWasmEncoderEnabled
} from "./tiers";
import { runPlaybackTrial } from "./trial";

export class VideoPolicyError extends Error {
  readonly reason: RejectReason;

  constructor(reason: RejectReason, message?: string) {
    super(message ?? REJECT_MESSAGES[reason]);
    this.name = "VideoPolicyError";
    this.reason = reason;
  }
}

export function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  if (err instanceof Error) {
    return err.name === "AbortError" || err.name === "ConversionCanceledError";
  }
  return false;
}

export interface AcquiredNativeVideo {
  video: HTMLVideoElement;
  release: () => void;
}

export type NativeVideoAcquireFn = (file: File) => Promise<AcquiredNativeVideo>;

export interface NormalizeVideoOptions {
  file: File;
  probe?: ProbeDetails | null;
  acquireNativeVideoElement?: NativeVideoAcquireFn;
  onStage?: (stage: "optimizing") => void;
  onProgress?: (progress: ProgressState) => void;
  signal?: AbortSignal;
}

export interface NormalizeVideoResult {
  file: File;
  didOptimize: boolean;
  duration: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

function toMp4FileName(originalName: string): string {
  const lastDot = originalName.lastIndexOf(".");
  const baseName = lastDot > 0 ? originalName.slice(0, lastDot) : originalName;
  return `${baseName || "video"}.mp4`;
}

export async function normalizeVideoForUpload(
  options: NormalizeVideoOptions
): Promise<NormalizeVideoResult> {
  const {
    file,
    probe: passedProbe,
    acquireNativeVideoElement,
    onStage,
    onProgress,
    signal
  } = options;

  throwIfAborted(signal);

  const probe = passedProbe ?? (await probeVideo(file, signal));
  throwIfAborted(signal);

  const caps = await probeVideoCapabilities();
  throwIfAborted(signal);

  const overrides = readDevVideoOverrides();

  let nativePlayback: boolean | "untested" = acquireNativeVideoElement
    ? "untested"
    : false;
  const buildSnapshot = () =>
    getCapabilitySnapshot(caps, {
      webcodecsDecodes: probe.video?.canDecodeNative ?? false,
      nativePlayback
    });

  let decision = decidePath(probe, buildSnapshot(), overrides);

  if (decision.path === "direct") {
    return {
      file,
      didOptimize: false,
      duration: probe.duration
    };
  }

  if (decision.path === "reject") {
    throw new VideoPolicyError(decision.reason);
  }

  onStage?.("optimizing");
  await initVideoTiers(caps, overrides);
  throwIfAborted(signal);

  const acquiredRef: { current: AcquiredNativeVideo | null } = {
    current: null
  };

  const ensureAcquired = async (): Promise<HTMLVideoElement> => {
    if (!acquiredRef.current) {
      if (!acquireNativeVideoElement) {
        throw new Error(
          "Native video element acquisition callback is not available"
        );
      }
      acquiredRef.current = await acquireNativeVideoElement(file);
      throwIfAborted(signal);
    }
    return acquiredRef.current.video;
  };

  const resolveTrialIfNeeded = async (
    currentDecision: DecisionResult,
    cannotCopy = false
  ): Promise<DecisionResult> => {
    if (currentDecision.path !== "needs-trial") {
      return currentDecision;
    }
    const videoEl = await ensureAcquired();
    const trialResult = await runPlaybackTrial(videoEl, signal);
    throwIfAborted(signal);
    nativePlayback = trialResult.ok;
    const nextOverrides = cannotCopy
      ? { ...overrides, cannotCopy: true }
      : overrides;
    return decidePath(probe, buildSnapshot(), nextOverrides);
  };

  try {
    decision = await resolveTrialIfNeeded(decision);
    if (decision.path === "reject") {
      throw new VideoPolicyError(decision.reason);
    }

    const videoTrackId = probe.primaryVideoTrackId;
    if (videoTrackId === null) {
      throw new VideoPolicyError("no-video");
    }

    const executeDecision = async (
      currentDecision: DecisionResult
    ): Promise<File> => {
      if (currentDecision.path === "copy") {
        try {
          const out = await convertVideo({
            file,
            probe,
            decision: currentDecision,
            videoTrackId,
            audioTrackId: currentDecision.audioTrackId,
            onProgress,
            signal
          });
          return out.file;
        } catch (err) {
          if (err instanceof CopyNotPossibleError) {
            let fallback = decideCannotCopy(probe, buildSnapshot(), overrides);
            fallback = await resolveTrialIfNeeded(fallback, true);
            if (fallback.path === "reject") {
              throw new VideoPolicyError(fallback.reason);
            }
            if (fallback.path !== "transcode") {
              throw err;
            }
            return await executeDecision(fallback);
          }
          throw err;
        }
      }

      if (currentDecision.path === "transcode") {
        setWasmEncoderEnabled(currentDecision.encoderTier === "wasm");
        if (currentDecision.decoderTier === "native") {
          const videoEl = await ensureAcquired();
          const out = await captureVideo({
            file,
            probe,
            decision: currentDecision,
            videoTrackId,
            audioTrackId: currentDecision.audioTrackId,
            video: videoEl,
            onProgress,
            signal
          });
          return out.file;
        }
        const out = await convertVideo({
          file,
          probe,
          decision: currentDecision,
          videoTrackId,
          audioTrackId: currentDecision.audioTrackId,
          onProgress,
          signal
        });
        return out.file;
      }

      throw new Error(`Unexpected decision path: ${currentDecision.path}`);
    };

    const rawOutputFile = await executeDecision(decision);
    throwIfAborted(signal);

    if (rawOutputFile.size > MAX_VIDEO_SIZE_BYTES) {
      const sizeMb = (rawOutputFile.size / (1024 * 1024)).toFixed(1);
      throw new Error(
        `${VIDEO_PAYLOAD_TOO_LARGE_MESSAGE} after optimization (${sizeMb} MB).`
      );
    }

    const outputFile = new File([rawOutputFile], toMp4FileName(file.name), {
      type: "video/mp4"
    });

    return {
      file: outputFile,
      didOptimize: true,
      duration: probe.duration
    };
  } finally {
    setWasmEncoderEnabled(false);
    acquiredRef.current?.release();
  }
}
