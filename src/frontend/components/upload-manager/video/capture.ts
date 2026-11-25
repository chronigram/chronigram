import type { ConversionOutput, ProgressState } from "./convert";
import {
  TARGET_VIDEO_BITRATE,
  type DecisionResult,
  type ProbeResult
} from "./policy";

export interface CaptureStats {
  droppedFrames: number;
  fpsSkipped: number;
  backpressurePauses: number;
  playbackRate: number;
  visibilityHiddenDuringCapture: boolean;
}

export interface CaptureOutput extends ConversionOutput {
  capture: CaptureStats;
}

export interface CaptureOptions {
  file: File;
  probe: ProbeResult;
  decision: DecisionResult;
  videoTrackId: number;
  audioTrackId: number | null;
  video: HTMLVideoElement;
  playbackRate?: number;
  onProgress?: (progress: ProgressState) => void;
  onStatsUpdate?: (stats: CaptureStats) => void;
  onCancelReady?: (cancel: () => void) => void;
  signal?: AbortSignal;
}

const LOADEDDATA_TIMEOUT_MS = 8000;

export async function captureVideo(
  options: CaptureOptions
): Promise<CaptureOutput> {
  const {
    file,
    probe,
    decision,
    videoTrackId,
    audioTrackId,
    video,
    playbackRate,
    onProgress,
    onStatsUpdate,
    onCancelReady,
    signal
  } = options;

  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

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
    VideoSampleSource,
    EncodedAudioPacketSource,
    EncodedPacketSink,
    EncodedPacket,
    VideoSample,
    ConversionCanceledError
  } = await import("mediabunny");

  const startTime = performance.now();
  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, MATROSKA, WEBM]
  });

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target
  });

  let visibilityHiddenDuringCapture =
    typeof document !== "undefined" && Boolean(document.hidden);
  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && document.hidden) {
      visibilityHiddenDuringCapture = true;
      emitStats();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  const originalPlaybackRate = video.playbackRate;
  const videoAbort = new AbortController();

  let droppedFrames = 0;
  let fpsSkipped = 0;
  let backpressurePauses = 0;
  const effectivePlaybackRate = playbackRate ?? 1;
  const fpsCeiling: number | null =
    decision.path === "transcode" ? decision.fpsCeiling : null;

  const emitStats = () => {
    if (onStatsUpdate) {
      onStatsUpdate({
        droppedFrames,
        fpsSkipped,
        backpressurePauses,
        playbackRate: effectivePlaybackRate,
        visibilityHiddenDuringCapture
      });
    }
  };

  let isCanceled = false;
  let rvfcHandle: number | null = null;
  let cancelReject: ((reason?: unknown) => void) | null = null;

  const createCancelError = () => {
    try {
      return new ConversionCanceledError();
    } catch {
      const err = new Error("Conversion canceled");
      err.name = "ConversionCanceledError";
      return err;
    }
  };

  const triggerCancel = () => {
    if (isCanceled) return;
    isCanceled = true;
    videoAbort.abort();
    try {
      video.pause();
    } catch {
      // Ignore pause error
    }
    if (
      rvfcHandle !== null &&
      typeof video.cancelVideoFrameCallback === "function"
    ) {
      video.cancelVideoFrameCallback(rvfcHandle);
      rvfcHandle = null;
    }
    emitStats();
    if (cancelReject) {
      const rejectFn = cancelReject;
      cancelReject = null;
      void output.cancel().finally(() => {
        rejectFn(createCancelError());
      });
    }
  };

  if (signal) {
    if (signal.aborted) {
      input.dispose();
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", triggerCancel, { once: true });
  }

  if (onCancelReady) {
    onCancelReady(triggerCancel);
  }

  try {
    // 1. Audio setup
    let audioSource: InstanceType<typeof EncodedAudioPacketSource> | null =
      null;
    if (audioTrackId !== null) {
      const audioTracks = await input.getAudioTracks();
      const chosenTrack = audioTracks.find(t => t.id === audioTrackId);
      if (chosenTrack) {
        const codec = await chosenTrack.getCodec();
        if (codec !== "aac") {
          throw new Error(
            `Native capture requires aac audio or none; found ${codec}`
          );
        }
        audioSource = new EncodedAudioPacketSource("aac");
        output.addAudioTrack(audioSource);
      }
    }

    if (isCanceled) {
      throw createCancelError();
    }

    // 2. Video source setup
    const videoSource = new VideoSampleSource({
      codec: "avc",
      bitrate: TARGET_VIDEO_BITRATE
    });
    output.addVideoTrack(videoSource);

    // 3. Start output muxer
    await output.start();

    // 4. Pipe AAC audio packets before video playback starts
    if (audioSource && audioTrackId !== null) {
      const audioTracks = await input.getAudioTracks();
      const chosenTrack = audioTracks.find(t => t.id === audioTrackId);
      if (chosenTrack) {
        const firstTimestamp =
          (await input.getFirstTimestamp()) ?? probe.firstTimestamp ?? 0;
        const sink = new EncodedPacketSink(chosenTrack);
        const decoderConfig = await chosenTrack.getDecoderConfig();
        let isFirst = true;

        for await (const packet of sink.packets()) {
          if (isCanceled) {
            throw createCancelError();
          }
          const restampedTs = packet.timestamp - firstTimestamp;
          const restampedPacket = new EncodedPacket(
            packet.data,
            packet.type,
            restampedTs,
            packet.duration,
            packet.sequenceNumber,
            packet.byteLength,
            packet.sideData
          );
          await audioSource.add(
            restampedPacket,
            isFirst && decoderConfig ? { decoderConfig } : undefined
          );
          isFirst = false;
        }
      }
    }

    if (isCanceled) {
      throw createCancelError();
    }

    // 5. Calculate dimensions and prepare canvas
    if (video.readyState < 2 || video.videoWidth === 0) {
      await new Promise<void>((resolve, reject) => {
        if (isCanceled || videoAbort.signal.aborted) {
          reject(createCancelError());
          return;
        }
        if (video.readyState >= 2 && video.videoWidth > 0) {
          resolve();
          return;
        }
        const cleanup = () => {
          clearTimeout(timer);
          video.removeEventListener("loadeddata", onLoaded);
          videoAbort.signal.removeEventListener("abort", onAbort);
        };
        const timer = setTimeout(() => {
          cleanup();
          resolve();
        }, LOADEDDATA_TIMEOUT_MS);
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onAbort = () => {
          cleanup();
          reject(createCancelError());
        };
        video.addEventListener("loadeddata", onLoaded, {
          signal: videoAbort.signal
        });
        videoAbort.signal.addEventListener("abort", onAbort, { once: true });
      });
    }

    if (isCanceled) {
      throw createCancelError();
    }

    const isPortraitVideo = video.videoHeight > video.videoWidth;
    const isPortraitDecision =
      decision.path === "transcode" &&
      decision.output.height > decision.output.width;
    let codedWidth: number;
    let codedHeight: number;
    if (decision.path === "transcode") {
      if (isPortraitVideo === isPortraitDecision) {
        codedWidth = decision.output.width;
        codedHeight = decision.output.height;
      } else {
        codedWidth = decision.output.height;
        codedHeight = decision.output.width;
      }
    } else {
      codedWidth = Math.floor(video.videoWidth / 2) * 2;
      codedHeight = Math.floor(video.videoHeight / 2) * 2;
    }

    const canvas = document.createElement("canvas");
    canvas.width = codedWidth;
    canvas.height = codedHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("Failed to create 2D canvas context for native capture");
    }

    // 6. Playback and capture variables
    let lastPresentedFrames: number | null = null;
    let lastMediaTime: number | null = null;
    let lastProgressEmitMs = 0;
    let heldFrame: { rgba: Uint8Array; ts: number } | null = null;
    let durationsSum = 0;
    let framesCount = 0;
    let addingPromise: Promise<void> | null = null;
    let isEnded = false;

    const firstTimestamp =
      (await input.getFirstTimestamp()) ?? probe.firstTimestamp ?? 0;

    if (isCanceled) {
      throw createCancelError();
    }

    // Execute playback inside a controlled promise
    await new Promise<void>((resolve, reject) => {
      cancelReject = reject;
      if (isCanceled) {
        cancelReject = null;
        reject(createCancelError());
        return;
      }

      const onEnded = async () => {
        if (isEnded || isCanceled) return;
        isEnded = true;

        if (
          rvfcHandle !== null &&
          typeof video.cancelVideoFrameCallback === "function"
        ) {
          video.cancelVideoFrameCallback(rvfcHandle);
          rvfcHandle = null;
        }

        try {
          if (addingPromise !== null) {
            await addingPromise;
          }

          if (heldFrame !== null) {
            const avgDuration =
              framesCount > 0 ? durationsSum / framesCount : 1 / 30;
            const lastSample = new VideoSample(heldFrame.rgba, {
              format: "RGBA",
              codedWidth,
              codedHeight,
              timestamp: heldFrame.ts,
              duration: avgDuration
            });
            await videoSource.add(lastSample);
            lastSample.close();
          }

          videoSource.close();
          if (audioSource) {
            audioSource.close();
          }

          await output.finalize();
          cancelReject = null;
          resolve();
        } catch (err) {
          cancelReject = null;
          reject(err);
        }
      };

      const onVideoError = () => {
        cancelReject = null;
        const err =
          video.error ?? new Error("Native video element reported error");
        reject(err);
      };

      video.addEventListener(
        "ended",
        () => {
          void onEnded();
        },
        { once: true, signal: videoAbort.signal }
      );
      video.addEventListener("error", onVideoError, {
        once: true,
        signal: videoAbort.signal
      });

      const scheduleNext = async () => {
        if (
          !isEnded &&
          !isCanceled &&
          typeof video.requestVideoFrameCallback === "function"
        ) {
          rvfcHandle = video.requestVideoFrameCallback(onFrame);
          try {
            await video.play();
          } catch {
            // Ignore play error
          }
        }
      };

      const onFrame = async (
        _now: DOMHighResTimeStamp,
        meta: VideoFrameCallbackMetadata
      ) => {
        if (isCanceled || isEnded) return;

        try {
          // Pause immediately on every frame to freeze the media playback clock.
          // Reading pixels on the main thread takes 30-70ms; keeping the clock running
          // causes the compositor to drop intermediate frames.
          video.pause();

          if (
            lastPresentedFrames !== null &&
            meta.presentedFrames > lastPresentedFrames + 1
          ) {
            droppedFrames += meta.presentedFrames - lastPresentedFrames - 1;
          }
          lastPresentedFrames = meta.presentedFrames;

          // Guard against duplicate frames on paused resumes
          if (lastMediaTime !== null && meta.mediaTime <= lastMediaTime) {
            await scheduleNext();
            return;
          }
          lastMediaTime = meta.mediaTime;

          const currentTs = Math.max(0, meta.mediaTime - firstTimestamp);

          // Frame rate ceiling: keep the first frame of each slot and skip the
          // rest. Checking before the readback avoids getImageData on frames
          // the encoder would never see.
          if (
            fpsCeiling !== null &&
            heldFrame !== null &&
            Math.floor(currentTs * fpsCeiling) ===
              Math.floor(heldFrame.ts * fpsCeiling)
          ) {
            fpsSkipped++;
            emitStats();
            await scheduleNext();
            return;
          }

          ctx.drawImage(video, 0, 0, codedWidth, codedHeight);
          const imgData = ctx.getImageData(0, 0, codedWidth, codedHeight);
          const currentRgba = new Uint8Array(
            imgData.data.buffer,
            imgData.data.byteOffset,
            imgData.data.byteLength
          );

          if (addingPromise !== null) {
            backpressurePauses++;
            await addingPromise;
          }

          if (heldFrame !== null) {
            const duration = Math.max(0.001, currentTs - heldFrame.ts);
            durationsSum += duration;
            framesCount++;

            const sample = new VideoSample(heldFrame.rgba, {
              format: "RGBA",
              codedWidth,
              codedHeight,
              timestamp: heldFrame.ts,
              duration
            });

            addingPromise = (async () => {
              try {
                await videoSource.add(sample);
              } finally {
                sample.close();
                addingPromise = null;
              }
            })();
            await addingPromise;
          }

          heldFrame = { rgba: currentRgba, ts: currentTs };
          emitStats();

          const nowMs = performance.now();
          if (
            onProgress &&
            probe.duration > 0 &&
            (nowMs - lastProgressEmitMs >= 250 || video.ended)
          ) {
            lastProgressEmitMs = nowMs;
            const progress = Math.min(
              1,
              Math.max(0, video.currentTime / probe.duration)
            );
            const elapsedMs = performance.now() - startTime;
            const etaSeconds =
              progress > 0.05
                ? Math.round((elapsedMs / progress - elapsedMs) / 1000)
                : null;
            const realtimeFactor =
              elapsedMs > 0
                ? Number((video.currentTime / (elapsedMs / 1000)).toFixed(2))
                : 0;

            onProgress({
              progress,
              etaSeconds,
              realtimeFactor,
              elapsedMs: Math.round(elapsedMs)
            });
          }

          if (video.ended) {
            void onEnded();
            return;
          }

          // Yield one macrotask while still paused so pending React renders
          // and encoder callbacks run with the clock frozen.
          await new Promise<void>(resolve => setTimeout(resolve, 0));

          if (
            !isEnded &&
            !isCanceled &&
            typeof video.requestVideoFrameCallback === "function"
          ) {
            rvfcHandle = video.requestVideoFrameCallback(onFrame);
            try {
              await video.play();
            } catch {
              // Ignore play error
            }
          }
        } catch (err) {
          try {
            video.pause();
          } catch {
            // Ignore pause error
          }
          if (
            rvfcHandle !== null &&
            typeof video.cancelVideoFrameCallback === "function"
          ) {
            video.cancelVideoFrameCallback(rvfcHandle);
            rvfcHandle = null;
          }
          emitStats();
          cancelReject = null;
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };

      video.playbackRate = effectivePlaybackRate;
      video.currentTime = 0;

      if (typeof video.requestVideoFrameCallback !== "function") {
        cancelReject = null;
        reject(
          new Error(
            "requestVideoFrameCallback is not supported on HTMLVideoElement"
          )
        );
        return;
      }

      rvfcHandle = video.requestVideoFrameCallback(onFrame);

      video.play().catch(err => {
        if (
          isCanceled ||
          isEnded ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        cancelReject = null;
        reject(
          new Error(
            `Failed to start native video playback: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      });
    });

    if (isCanceled) {
      throw createCancelError();
    }

    const buffer = target.buffer;
    if (!buffer) {
      throw new Error("Capture output buffer is empty");
    }

    const wallMs = Math.round(performance.now() - startTime);
    const duration = probe.duration > 0 ? probe.duration : 1;
    const realtimeFactor = Number((duration / (wallMs / 1000)).toFixed(2));

    const outputFile = new File([buffer], "video.mp4", {
      type: "video/mp4"
    });

    const utilizedTracks = [{ id: videoTrackId, type: "video" }];
    if (audioTrackId !== null) {
      utilizedTracks.push({ id: audioTrackId, type: "audio" });
    }

    const discardedTracks: Array<{ id: number; type: string; reason: string }> =
      [];
    if (probe.audio?.tracks) {
      for (const t of probe.audio.tracks) {
        if (t.id !== audioTrackId) {
          discardedTracks.push({
            id: t.id,
            type: "audio",
            reason: "discarded_by_user"
          });
        }
      }
    }

    return {
      file: outputFile,
      wallMs,
      realtimeFactor,
      discardedTracks,
      utilizedTracks,
      warnings: [],
      capture: {
        droppedFrames,
        fpsSkipped,
        backpressurePauses,
        playbackRate: effectivePlaybackRate,
        visibilityHiddenDuringCapture
      }
    };
  } finally {
    emitStats();
    signal?.removeEventListener("abort", triggerCancel);
    videoAbort.abort();
    if (
      rvfcHandle !== null &&
      typeof video.cancelVideoFrameCallback === "function"
    ) {
      try {
        video.cancelVideoFrameCallback(rvfcHandle);
      } catch {
        // Ignore rvfc cleanup errors
      }
      rvfcHandle = null;
    }
    try {
      video.pause();
      video.currentTime = 0;
      video.playbackRate = originalPlaybackRate;
    } catch {
      // Ignore pause, rewind, and playback rate restore errors
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    input.dispose();
  }
}
