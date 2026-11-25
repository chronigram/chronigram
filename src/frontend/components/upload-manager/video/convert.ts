import {
  resolveFrameRate,
  TARGET_VIDEO_BITRATE,
  type DecisionResult,
  type OutputDimensions,
  type ProbeResult
} from "./policy";
import { setWasmDecoderActive } from "./tiers";

export class CopyNotPossibleError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`Copy not possible: ${reason}`);
    this.name = "CopyNotPossibleError";
    this.reason = reason;
  }
}

export interface ProgressState {
  progress: number;
  etaSeconds: number | null;
  realtimeFactor: number;
  elapsedMs: number;
}

export interface ConversionOutput {
  file: File;
  wallMs: number;
  realtimeFactor: number;
  discardedTracks: Array<{ id: number; type: string; reason: string }>;
  utilizedTracks: Array<{ id: number; type: string }>;
  warnings: string[];
}

export interface ConvertOptions {
  file: File;
  probe: ProbeResult;
  decision: DecisionResult;
  videoTrackId: number;
  audioTrackId: number | null;
  onProgress?: (state: ProgressState) => void;
  onCancelReady?: (cancel: () => void) => void;
  signal?: AbortSignal;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

export async function convertVideo(
  options: ConvertOptions
): Promise<ConversionOutput> {
  const {
    file,
    probe,
    decision,
    videoTrackId,
    audioTrackId,
    onProgress,
    onCancelReady,
    signal
  } = options;

  throwIfAborted(signal);

  const {
    Input,
    BlobSource,
    MP4,
    QTFF,
    MATROSKA,
    WEBM,
    Output,
    Mp4OutputFormat,
    BufferTarget,
    Conversion,
    Quality
  } = await import("mediabunny");

  throwIfAborted(signal);

  const isWasmDecoder =
    decision.path === "transcode" && decision.decoderTier === "wasm";
  const hevcModule = isWasmDecoder ? await import("./wasm/hevc-decoder") : null;

  throwIfAborted(signal);

  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, MATROSKA, WEBM]
  });

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target
  });

  const startTime = performance.now();
  const progressSamples: Array<{ time: number; progress: number }> = [];

  type ConversionInstance = Awaited<ReturnType<typeof Conversion.init>>;
  let conversion: ConversionInstance | null = null;
  let aborted = false;

  const onAbort = () => {
    aborted = true;
    if (conversion) {
      void conversion.cancel();
    }
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  if (isWasmDecoder && hevcModule && decision.path === "transcode") {
    const outputSize: OutputDimensions = decision.output;
    setWasmDecoderActive(true);
    hevcModule.configureWasmDecoder({ halvings: outputSize.halvings ?? 0 });
  }

  try {
    if (decision.path === "copy") {
      conversion = await Conversion.init({
        input,
        output,
        video: track => (track.id !== videoTrackId ? { discard: true } : {}),
        audio: track => (track.id !== audioTrackId ? { discard: true } : {}),
        copy: { mode: "forced" },
        showWarnings: false
      });
    } else if (decision.path === "transcode") {
      const fps = probe.video?.fps ?? 30;
      const outputSize: OutputDimensions = decision.output;
      const frameRate = resolveFrameRate(fps, decision.fpsCeiling);

      conversion = await Conversion.init({
        input,
        output,
        video: track =>
          track.id !== videoTrackId
            ? { discard: true }
            : isWasmDecoder
              ? {
                  codec: "avc",
                  ...(frameRate !== undefined && { frameRate }),
                  quality: new Quality({ bitrate: TARGET_VIDEO_BITRATE }),
                  forceTranscode: true
                }
              : {
                  codec: "avc",
                  ...(outputSize.resize && {
                    width: outputSize.width,
                    height: outputSize.height,
                    fit: "fill"
                  }),
                  ...(frameRate !== undefined && { frameRate }),
                  quality: new Quality({ bitrate: TARGET_VIDEO_BITRATE }),
                  allowTransformationMetadata: false,
                  forceTranscode: true
                },
        audio: track =>
          track.id !== audioTrackId ? { discard: true } : { codec: "aac" },
        showWarnings: false
      });
    } else {
      throw new Error(
        `Cannot convert video with decision path: ${decision.path}`
      );
    }

    if (aborted || signal?.aborted) {
      await conversion.cancel();
      throw new DOMException("Aborted", "AbortError");
    }

    // Check validity and discarded tracks
    const discardedTracks = conversion.discardedTracks.map(d => ({
      id: d.track.id,
      type: d.track.type,
      reason: d.reason
    }));
    const utilizedTracks = conversion.utilizedTracks.map(t => ({
      id: t.id,
      type: t.type
    }));

    const videoDiscarded = conversion.discardedTracks.find(
      d => d.track.id === videoTrackId
    );
    if (decision.path === "copy" && videoDiscarded?.reason === "cannot_copy") {
      throw new CopyNotPossibleError(videoDiscarded.reason);
    }
    if (!conversion.isValid || videoDiscarded) {
      const reason = videoDiscarded?.reason ?? "conversion_invalid";
      throw new Error(`Video track discarded or conversion invalid: ${reason}`);
    }

    const warnings: string[] = [];
    const audioDiscarded = conversion.discardedTracks.find(
      d => d.track.id === audioTrackId && d.reason !== "discarded_by_user"
    );
    if (audioDiscarded) {
      warnings.push(
        `Audio track ${audioTrackId} was discarded: ${audioDiscarded.reason}`
      );
    }

    if (onCancelReady) {
      const activeConversion = conversion;
      onCancelReady(() => {
        void activeConversion.cancel();
      });
    }

    conversion.onProgress = (progress: number) => {
      const now = performance.now();
      const elapsedMs = now - startTime;
      progressSamples.push({ time: now, progress });

      // Smooth over 5 seconds
      while (
        progressSamples.length > 1 &&
        progressSamples[0] &&
        now - progressSamples[0].time > 5000
      ) {
        progressSamples.shift();
      }

      let etaSeconds: number | null = null;
      const oldest = progressSamples[0];
      if (oldest) {
        const dt = (now - oldest.time) / 1000;
        const dp = progress - oldest.progress;

        if (dt > 0.5 && dp > 0) {
          const rate = dp / dt;
          etaSeconds = Math.max(0, Math.round((1 - progress) / rate));
        } else if (progress > 0.05 && elapsedMs > 1000) {
          const rate = progress / (elapsedMs / 1000);
          etaSeconds = Math.max(0, Math.round((1 - progress) / rate));
        }
      }

      const duration = probe.duration > 0 ? probe.duration : 1;
      const processedSeconds = progress * duration;
      const realtimeFactor =
        elapsedMs > 0 ? processedSeconds / (elapsedMs / 1000) : 0;

      if (onProgress) {
        onProgress({
          progress,
          etaSeconds,
          realtimeFactor: Number(realtimeFactor.toFixed(2)),
          elapsedMs: Math.round(elapsedMs)
        });
      }
    };

    await conversion.execute();

    throwIfAborted(signal);

    const buffer = target.buffer;
    if (!buffer) {
      throw new Error("Conversion output buffer is empty");
    }

    const wallMs = Math.round(performance.now() - startTime);
    const duration = probe.duration > 0 ? probe.duration : 1;
    const realtimeFactor = Number((duration / (wallMs / 1000)).toFixed(2));

    const outputFile = new File([buffer], "video.mp4", {
      type: "video/mp4"
    });

    return {
      file: outputFile,
      wallMs,
      realtimeFactor,
      discardedTracks,
      utilizedTracks,
      warnings
    };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (isWasmDecoder) {
      setWasmDecoderActive(false);
      hevcModule?.configureWasmDecoder({});
    }
    input.dispose();
  }
}
