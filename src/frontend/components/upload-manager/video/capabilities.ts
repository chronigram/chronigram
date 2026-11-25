import { TARGET_VIDEO_BITRATE } from "./policy";

export interface DeviceCapabilities {
  ua: string;
  isSecureContext: boolean;
  crossOriginIsolated: boolean;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  webAssembly: boolean;
  offscreenCanvas: boolean;
  requestVideoFrameCallback: boolean;
  hasVideoDecoder: boolean;
  hasVideoEncoder: boolean;
  hasAudioDecoder: boolean;
  hasAudioEncoder: boolean;
  hasVideoFrame: boolean;
  hevcMainSupported: boolean | null;
  hevcMain10Supported: boolean | null;
  hevcCanPlayTypeMain: string;
  hevcCanPlayTypeMain10: string;
  mediaCapsMain: {
    supported: boolean;
    smooth: boolean;
    powerEfficient: boolean;
  } | null;
  mediaCapsMain10: {
    supported: boolean;
    smooth: boolean;
    powerEfficient: boolean;
  } | null;
  canEncodeAudioAac: boolean;
  nativeAvcEncode1080: boolean;
  nativeAvcEncode720: boolean;
}

const AVC_PROFILES = ["avc1.640028", "avc1.4D4028", "avc1.42E028"] as const;

let cachedCapabilitiesPromise: Promise<DeviceCapabilities> | null = null;

export function resetVideoCapabilitiesCache(): void {
  cachedCapabilitiesPromise = null;
}

export function probeVideoCapabilities(): Promise<DeviceCapabilities> {
  if (!cachedCapabilitiesPromise) {
    cachedCapabilitiesPromise = runCapabilityProbe().catch(err => {
      cachedCapabilitiesPromise = null;
      throw err;
    });
  }
  return cachedCapabilitiesPromise;
}

async function runCapabilityProbe(): Promise<DeviceCapabilities> {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isSec =
    typeof isSecureContext !== "undefined" ? isSecureContext : false;
  const crossIso =
    typeof crossOriginIsolated !== "undefined" ? crossOriginIsolated : false;
  const hardwareConcurrency =
    typeof navigator !== "undefined" && "hardwareConcurrency" in navigator
      ? navigator.hardwareConcurrency
      : null;
  const deviceMemory =
    typeof navigator !== "undefined" && "deviceMemory" in navigator
      ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory ??
        null)
      : null;
  const webAssembly = typeof WebAssembly !== "undefined";
  const offscreenCanvas = typeof OffscreenCanvas !== "undefined";
  const requestVideoFrameCallback =
    typeof HTMLVideoElement !== "undefined" &&
    "requestVideoFrameCallback" in HTMLVideoElement.prototype;

  const hasVideoDecoder = typeof VideoDecoder !== "undefined";
  const hasVideoEncoder = typeof VideoEncoder !== "undefined";
  const hasAudioDecoder = typeof AudioDecoder !== "undefined";
  const hasAudioEncoder = typeof AudioEncoder !== "undefined";
  const hasVideoFrame = typeof VideoFrame !== "undefined";

  let hevcMainSupported: boolean | null = null;
  let hevcMain10Supported: boolean | null = null;
  if (hasVideoDecoder) {
    try {
      const res = await VideoDecoder.isConfigSupported({
        codec: "hvc1.1.6.L123.B0"
      });
      hevcMainSupported = res.supported ?? false;
    } catch {
      hevcMainSupported = false;
    }
    try {
      const res = await VideoDecoder.isConfigSupported({
        codec: "hvc1.2.4.L153.B0"
      });
      hevcMain10Supported = res.supported ?? false;
    } catch {
      hevcMain10Supported = false;
    }
  }

  let hevcCanPlayTypeMain = "";
  let hevcCanPlayTypeMain10 = "";
  if (typeof document !== "undefined") {
    try {
      const v = document.createElement("video");
      hevcCanPlayTypeMain = v.canPlayType(
        'video/mp4; codecs="hvc1.1.6.L123.B0"'
      );
      hevcCanPlayTypeMain10 = v.canPlayType(
        'video/mp4; codecs="hvc1.2.4.L153.B0"'
      );
    } catch {
      // Ignored
    }
  }

  let mediaCapsMain: DeviceCapabilities["mediaCapsMain"] = null;
  let mediaCapsMain10: DeviceCapabilities["mediaCapsMain10"] = null;
  if (
    typeof navigator !== "undefined" &&
    navigator.mediaCapabilities?.decodingInfo
  ) {
    try {
      const res = await navigator.mediaCapabilities.decodingInfo({
        type: "file",
        video: {
          contentType: 'video/mp4; codecs="hvc1.1.6.L123.B0"',
          width: 1920,
          height: 1080,
          bitrate: 10_000_000,
          framerate: 30
        }
      });
      mediaCapsMain = {
        supported: res.supported,
        smooth: res.smooth,
        powerEfficient: res.powerEfficient
      };
    } catch {
      // Ignored
    }
    try {
      const res = await navigator.mediaCapabilities.decodingInfo({
        type: "file",
        video: {
          contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
          width: 1920,
          height: 1080,
          bitrate: 10_000_000,
          framerate: 30
        }
      });
      mediaCapsMain10 = {
        supported: res.supported,
        smooth: res.smooth,
        powerEfficient: res.powerEfficient
      };
    } catch {
      // Ignored
    }
  }

  let canEncodeAudioAac = false;
  if (hasAudioEncoder) {
    try {
      const { canEncodeAudio } = await import("mediabunny");
      canEncodeAudioAac = await canEncodeAudio("aac");
    } catch {
      // Ignored
    }
  }

  // Ask VideoEncoder directly: mediabunny's canEncodeVideo answers true
  // once a custom WASM encoder registers (probe contamination), so it can
  // never back the nativeAvcEncode* signals.
  const nativeAvcEncode = async (
    width: number,
    height: number
  ): Promise<boolean> => {
    if (typeof VideoEncoder === "undefined") {
      return false;
    }
    for (const codec of AVC_PROFILES) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: TARGET_VIDEO_BITRATE,
          framerate: 30
        });
        if (res.supported) {
          return true;
        }
      } catch {
        // Try next profile
      }
    }
    return false;
  };
  const nativeAvcEncode1080 = await nativeAvcEncode(1920, 1080);
  const nativeAvcEncode720 = await nativeAvcEncode(1280, 720);

  return {
    ua,
    isSecureContext: isSec,
    crossOriginIsolated: crossIso,
    hardwareConcurrency,
    deviceMemory,
    webAssembly,
    offscreenCanvas,
    requestVideoFrameCallback,
    hasVideoDecoder,
    hasVideoEncoder,
    hasAudioDecoder,
    hasAudioEncoder,
    hasVideoFrame,
    hevcMainSupported,
    hevcMain10Supported,
    hevcCanPlayTypeMain,
    hevcCanPlayTypeMain10,
    mediaCapsMain,
    mediaCapsMain10,
    canEncodeAudioAac,
    nativeAvcEncode1080,
    nativeAvcEncode720
  };
}
