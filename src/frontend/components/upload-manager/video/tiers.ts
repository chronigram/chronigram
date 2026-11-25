import type { DeviceCapabilities } from "./capabilities";
import {
  WASM_QP,
  WASM_SPEED,
  type CapabilitySnapshot,
  type VideoOverrides
} from "./policy";

export type { VideoOverrides } from "./policy";

let wasmDecoderActive = false;
let wasmEncoderEnabled = false;
let codersRegistered = false;
let registerPromise: Promise<void> | null = null;

export function getWasmDecoderActive(): boolean {
  return wasmDecoderActive;
}

export function setWasmDecoderActive(active: boolean): void {
  wasmDecoderActive = active;
}

export function getWasmEncoderEnabled(): boolean {
  return wasmEncoderEnabled;
}

export function setWasmEncoderEnabled(enabled: boolean): void {
  wasmEncoderEnabled = enabled;
}

function readLocalStorageItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readDevVideoOverrides(): VideoOverrides {
  if (!import.meta.env.DEV) {
    return {};
  }
  if (typeof window === "undefined") {
    return {};
  }

  const overrides: VideoOverrides = {};
  const params = new URLSearchParams(window.location.search);

  const decoder =
    params.get("videoDecoder") ??
    readLocalStorageItem("chronigram.videoDecoder");
  if (decoder === "webcodecs" || decoder === "native" || decoder === "wasm") {
    overrides.decoder = decoder;
  }

  const encoder =
    params.get("videoEncoder") ??
    readLocalStorageItem("chronigram.videoEncoder");
  if (encoder === "webcodecs" || encoder === "wasm") {
    overrides.encoder = encoder;
  }

  const forceTranscode =
    params.get("videoForceTranscode") ??
    readLocalStorageItem("chronigram.videoForceTranscode");
  if (forceTranscode === "1" || forceTranscode === "true") {
    overrides.forceTranscode = true;
  }

  return overrides;
}

export async function initVideoTiers(
  caps: DeviceCapabilities,
  overrides: VideoOverrides = {}
): Promise<void> {
  wasmEncoderEnabled =
    Boolean(caps.webAssembly) &&
    (!caps.nativeAvcEncode1080 || overrides.encoder === "wasm");

  if (!caps.webAssembly) {
    return;
  }

  const { configureWasmEncoder, WasmH264Encoder } =
    await import("./wasm/h264-encoder");
  configureWasmEncoder({
    quantizationParameter: WASM_QP,
    kbps: 0,
    speed: WASM_SPEED
  });

  if (!codersRegistered) {
    if (!registerPromise) {
      registerPromise = (async () => {
        const [{ registerDecoder, registerEncoder }, { WasmHevcDecoder }] =
          await Promise.all([
            import("mediabunny"),
            import("./wasm/hevc-decoder")
          ]);
        if (!codersRegistered) {
          registerEncoder(WasmH264Encoder);
          registerDecoder(WasmHevcDecoder);
          codersRegistered = true;
        }
      })().finally(() => {
        registerPromise = null;
      });
    }
    await registerPromise;
  }
}

export function getCapabilitySnapshot(
  deviceCaps: DeviceCapabilities,
  perFile: {
    webcodecsDecodes: boolean;
    nativePlayback?: boolean | "untested";
  }
): CapabilitySnapshot {
  return {
    webcodecsDecodes: perFile.webcodecsDecodes,
    nativePlayback: perFile.nativePlayback ?? false,
    wasm: Boolean(deviceCaps.webAssembly),
    webcodecsEncodesAvc: deviceCaps.nativeAvcEncode1080,
    webcodecsAudio: deviceCaps.canEncodeAudioAac && deviceCaps.hasAudioDecoder
  };
}
