// Single-frame H.264 decoder over the OpenH264 WASM module shipped by
// @enaium/openh264-kmp. Only the .wasm is used: the package glue compiles the
// module synchronously and base64-encodes every frame, so we instantiate the
// binary ourselves and read planes straight out of linear memory.

interface OpenH264Exports {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  ok_alloc(size: number): number;
  ok_free(ptr: number): void;
  ok_decoder_create(): number;
  ok_decoder_destroy(dec: number): void;
  ok_decoder_decode(
    dec: number,
    bufPtr: number,
    len: number,
    pts: bigint
  ): number;
  ok_decoder_flush(dec: number): number;
  ok_decoder_frame_ready(dec: number): number;
  ok_decoder_frame_width(dec: number): number;
  ok_decoder_frame_height(dec: number): number;
  ok_decoder_frame_plane(
    dec: number,
    planeIdx: number,
    outStridePtr: number
  ): number;
}

export type WasmSource = string | Uint8Array | ArrayBuffer;

export interface Annexb {
  nalLengthSize: number;
  parameterSets: Uint8Array[];
}

export interface AvcKeyframeResult {
  data: Uint8Array;
  width: number;
  height: number;
}

const START_CODE = new Uint8Array([0, 0, 0, 1]);

function buildImports(getExports: () => OpenH264Exports): WebAssembly.Imports {
  const view = () => new DataView(getExports().memory.buffer);
  return {
    env: {
      emscripten_notify_memory_growth() {}
    },
    wasi_snapshot_preview1: {
      fd_write(_fd: number, iovs: number, iovsLen: number, written: number) {
        const dv = view();
        let total = 0;
        for (let i = 0; i < iovsLen; i++) {
          total += dv.getUint32(iovs + i * 8 + 4, true);
        }
        dv.setUint32(written, total, true);
        return 0;
      },
      fd_close() {
        return 0;
      },
      fd_seek() {
        return 0;
      },
      clock_time_get(_clock: number, _precision: bigint, out: number) {
        view().setBigUint64(
          out,
          BigInt(Math.floor(performance.now() * 1e6)),
          true
        );
        return 0;
      }
    }
  };
}

async function instantiate(source: WasmSource): Promise<OpenH264Exports> {
  let exports: OpenH264Exports | null = null;
  const imports = buildImports(() => {
    if (!exports) throw new Error("OpenH264 module not ready");
    return exports;
  });

  let instance: WebAssembly.Instance;
  if (typeof source === "string") {
    let streamed: WebAssembly.WebAssemblyInstantiatedSource | null = null;
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        streamed = await WebAssembly.instantiateStreaming(
          fetch(source),
          imports
        );
      } catch {
        // Wrong MIME type or no streaming support: use the buffer path.
      }
    }
    if (streamed) {
      instance = streamed.instance;
    } else {
      const res = await fetch(source);
      if (!res.ok) {
        throw new Error(`OpenH264 wasm fetch failed: HTTP ${res.status}`);
      }
      const result = await WebAssembly.instantiate(
        await res.arrayBuffer(),
        imports
      );
      instance = result.instance;
    }
  } else {
    const result = (await WebAssembly.instantiate(
      source as BufferSource,
      imports
    )) as unknown as WebAssembly.WebAssemblyInstantiatedSource;
    instance = result.instance;
  }

  exports = instance.exports as unknown as OpenH264Exports;
  exports._initialize?.();
  return exports;
}

let defaultPromise: Promise<OpenH264Exports> | null = null;

// The URL is built from parts so Bun's bundler does not try to resolve it.
const DEFAULT_WASM_URL = ["", "vendor", "video", "openh264.wasm"].join("/");

async function loadOpenH264(wasmSource?: WasmSource): Promise<OpenH264Exports> {
  if (wasmSource !== undefined) {
    return instantiate(wasmSource);
  }
  if (!defaultPromise) {
    const pending = instantiate(DEFAULT_WASM_URL);
    defaultPromise = pending;
    pending.catch(() => {
      if (defaultPromise === pending) defaultPromise = null;
    });
    return pending;
  }
  return defaultPromise;
}

function toBytes(desc: AllowSharedBufferSource): Uint8Array {
  if (desc instanceof Uint8Array) return desc;
  if (ArrayBuffer.isView(desc)) {
    return new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength);
  }
  return new Uint8Array(desc);
}

/** Parses an ISO BMFF avcC box into NAL length size and SPS/PPS parameter sets. */
export function parseAvcC(description: AllowSharedBufferSource): Annexb {
  const bytes = toBytes(description);
  if (bytes.length < 7) {
    throw new Error("avcC description too short");
  }
  const nalLengthSize = ((bytes[4] ?? 3) & 0x03) + 1;
  const parameterSets: Uint8Array[] = [];
  let offset = 5;
  const numSps = (bytes[offset++] ?? 0) & 0x1f;
  for (let i = 0; i < numSps && offset + 2 <= bytes.length; i++) {
    const len = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    offset += 2;
    if (offset + len > bytes.length) break;
    parameterSets.push(bytes.subarray(offset, offset + len));
    offset += len;
  }
  const numPps = bytes[offset++] ?? 0;
  for (let i = 0; i < numPps && offset + 2 <= bytes.length; i++) {
    const len = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    offset += 2;
    if (offset + len > bytes.length) break;
    parameterSets.push(bytes.subarray(offset, offset + len));
    offset += len;
  }
  return { nalLengthSize, parameterSets };
}

function isAnnexB(data: Uint8Array): boolean {
  return (
    (data[0] === 0 && data[1] === 0 && data[2] === 1) ||
    (data[0] === 0 && data[1] === 0 && data[2] === 0 && data[3] === 1)
  );
}

/** Converts length-prefixed AVC packet bytes and parameter sets into Annex B. */
export function avcPacketToAnnexB(
  packetData: Uint8Array,
  nalLengthSize: number,
  parameterSets: Uint8Array[]
): Uint8Array {
  if (parameterSets.length === 0 && isAnnexB(packetData)) {
    return packetData;
  }
  const chunks: Uint8Array[] = [];
  for (const ps of parameterSets) {
    chunks.push(START_CODE, ps);
  }
  let offset = 0;
  while (offset + nalLengthSize <= packetData.length) {
    let nalLen = 0;
    for (let b = 0; b < nalLengthSize; b++) {
      nalLen = nalLen * 256 + (packetData[offset + b] ?? 0);
    }
    offset += nalLengthSize;
    if (nalLen === 0 || offset + nalLen > packetData.length) break;
    chunks.push(START_CODE, packetData.subarray(offset, offset + nalLen));
    offset += nalLen;
  }
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let w = 0;
  for (const c of chunks) {
    out.set(c, w);
    w += c.length;
  }
  return out;
}

/** Decodes a single AVC keyframe packet to packed I420 using OpenH264 WASM. */
export async function decodeAvcKeyframeToI420(options: {
  packetData: Uint8Array;
  description?: AllowSharedBufferSource;
  wasmSource?: WasmSource;
}): Promise<AvcKeyframeResult> {
  const exports = await loadOpenH264(options.wasmSource);

  let nalLengthSize = 4;
  let parameterSets: Uint8Array[] = [];
  if (options.description) {
    ({ nalLengthSize, parameterSets } = parseAvcC(options.description));
  }
  const annexB = avcPacketToAnnexB(
    options.packetData,
    nalLengthSize,
    parameterSets
  );

  const dec = exports.ok_decoder_create();
  if (!dec) throw new Error("OpenH264 decoder creation failed");
  let inPtr = 0;
  let stridePtr = 0;
  try {
    inPtr = exports.ok_alloc(annexB.length);
    if (!inPtr) throw new Error("OpenH264 input allocation failed");
    new Uint8Array(exports.memory.buffer).set(annexB, inPtr);
    exports.ok_decoder_decode(dec, inPtr, annexB.length, 0n);
    exports.ok_free(inPtr);
    inPtr = 0;

    if (exports.ok_decoder_frame_ready(dec) === 0) {
      exports.ok_decoder_flush(dec);
    }
    if (exports.ok_decoder_frame_ready(dec) === 0) {
      throw new Error("OpenH264 did not produce a frame for keyframe packet");
    }

    const width = exports.ok_decoder_frame_width(dec);
    const height = exports.ok_decoder_frame_height(dec);
    const cw = Math.ceil(width / 2);
    const ch = Math.ceil(height / 2);
    const out = new Uint8Array(width * height + 2 * cw * ch);

    stridePtr = exports.ok_alloc(4);
    if (!stridePtr) throw new Error("OpenH264 stride allocation failed");
    const planes = [
      { w: width, h: height, dest: 0 },
      { w: cw, h: ch, dest: width * height },
      { w: cw, h: ch, dest: width * height + cw * ch }
    ];
    for (const [p, plane] of planes.entries()) {
      const planePtr = exports.ok_decoder_frame_plane(dec, p, stridePtr);
      // Memory may have grown during the call: take fresh views.
      const stride = new DataView(exports.memory.buffer).getUint32(
        stridePtr,
        true
      );
      const mem = new Uint8Array(exports.memory.buffer);
      for (let row = 0; row < plane.h; row++) {
        const src = planePtr + row * stride;
        out.set(mem.subarray(src, src + plane.w), plane.dest + row * plane.w);
      }
    }

    return {
      data: out,
      width,
      height
    };
  } finally {
    if (inPtr) exports.ok_free(inPtr);
    if (stridePtr) exports.ok_free(stridePtr);
    exports.ok_decoder_destroy(dec);
  }
}
