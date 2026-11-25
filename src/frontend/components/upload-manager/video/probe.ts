import {
  chooseAudioTrack,
  type AudioProbeInfo,
  type AudioTrackInfo,
  type ProbeResult,
  type VideoProbeInfo
} from "./policy";

export interface ProbeDetails extends ProbeResult {
  probeMs: number;
  primaryVideoTrackId: number | null;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

export async function probeVideo(
  file: File,
  signal?: AbortSignal
): Promise<ProbeDetails> {
  throwIfAborted(signal);
  const start = performance.now();
  const { Input, BlobSource, MP4, QTFF, MATROSKA, WEBM } =
    await import("mediabunny");
  throwIfAborted(signal);

  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, MATROSKA, WEBM]
  });

  try {
    const mimeType = await input.getMimeType();
    throwIfAborted(signal);
    const duration = await input.computeDuration();
    throwIfAborted(signal);
    let firstTimestamp = 0;
    try {
      firstTimestamp = await input.getFirstTimestamp();
    } catch {
      // Ignored
    }
    throwIfAborted(signal);

    const primaryVideo = await input.getPrimaryVideoTrack();
    throwIfAborted(signal);
    let video: VideoProbeInfo | null = null;
    let primaryVideoTrackId: number | null = null;

    if (primaryVideo) {
      primaryVideoTrackId = primaryVideo.id;
      const codec = await primaryVideo.getCodec();
      throwIfAborted(signal);
      const codecParameterString = await primaryVideo.getCodecParameterString();
      throwIfAborted(signal);
      const codedWidth = await primaryVideo.getCodedWidth();
      throwIfAborted(signal);
      const codedHeight = await primaryVideo.getCodedHeight();
      throwIfAborted(signal);
      const displayWidth = await primaryVideo.getDisplayWidth();
      throwIfAborted(signal);
      const displayHeight = await primaryVideo.getDisplayHeight();
      throwIfAborted(signal);
      const rotation = await primaryVideo.getRotation();
      throwIfAborted(signal);
      const fpsMetrics = await primaryVideo.computeFrameRateMetrics();
      throwIfAborted(signal);
      const fps = fpsMetrics?.bestGuessFrameRate ?? 30;
      const hdr = await primaryVideo.hasHighDynamicRange();
      throwIfAborted(signal);
      const colorSpace = await primaryVideo.getColorSpace();
      throwIfAborted(signal);
      const canDecodeNative = await primaryVideo.canDecode();
      throwIfAborted(signal);

      video = {
        codec,
        codecParameterString,
        codedWidth,
        codedHeight,
        displayWidth,
        displayHeight,
        rotation,
        fps,
        hdr,
        colorSpace,
        canDecodeNative
      };
    }

    const audioTracks = await input.getAudioTracks();
    throwIfAborted(signal);
    let audio: AudioProbeInfo | null = null;
    if (audioTracks.length > 0) {
      const tracks: AudioTrackInfo[] = [];
      for (const t of audioTracks) {
        const codec = await t.getCodec();
        throwIfAborted(signal);
        const channels = await t.getNumberOfChannels();
        throwIfAborted(signal);
        const sampleRate = await t.getSampleRate();
        throwIfAborted(signal);
        tracks.push({
          id: t.id,
          codec,
          channels,
          sampleRate
        });
      }
      const chosen = chooseAudioTrack(tracks);
      audio = {
        tracks,
        chosenTrackId: chosen?.id ?? null,
        chosenCodec: chosen?.codec ?? null
      };
    }

    const bitrate = duration > 0 ? (file.size * 8) / duration : 0;
    const probeMs = Math.round(performance.now() - start);

    return {
      duration,
      mimeType,
      firstTimestamp,
      fileSize: file.size,
      fileType: file.type,
      bitrate,
      video,
      audio,
      probeMs,
      primaryVideoTrackId
    };
  } finally {
    input.dispose();
  }
}
