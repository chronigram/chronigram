// Pure YUV plane manipulation and color space conversions

export interface PlaneInfo {
  width: number;
  height: number;
  bytes: Uint8Array;
  stride: number;
}

export interface Libde265ImageLike {
  getImagePlane(channel: number): PlaneInfo;
  getBitsPerPixel(channel: number): number;
}

export function packPlane(
  bytes: Uint8Array,
  stride: number,
  width: number,
  height: number
): Uint8Array {
  if (stride === width) {
    return bytes.slice(0, width * height);
  }

  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const srcOffset = y * stride;
    const destOffset = y * width;
    out.set(bytes.subarray(srcOffset, srcOffset + width), destOffset);
  }
  return out;
}

export function nv12ToI420(
  nv12: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const uvWidth = Math.ceil(width / 2);
  const uvHeight = Math.ceil(height / 2);
  const yLen = width * height;
  const uvLen = uvWidth * uvHeight;
  const out = new Uint8Array(yLen + 2 * uvLen);

  // Copy Y plane directly
  out.set(nv12.subarray(0, yLen), 0);

  // Deinterleave UV into separate U and V planes
  const uvSrc = nv12.subarray(yLen);
  const uDest = yLen;
  const vDest = yLen + uvLen;

  for (let i = 0; i < uvLen; i++) {
    out[uDest + i] = uvSrc[i * 2] ?? 128;
    out[vDest + i] = uvSrc[i * 2 + 1] ?? 128;
  }

  return out;
}

export function highBitDepthToI420(
  bytes: Uint8Array,
  width: number,
  height: number,
  bitDepth: 10 | 12
): Uint8Array {
  const uvWidth = Math.ceil(width / 2);
  const uvHeight = Math.ceil(height / 2);
  const totalSamples = width * height + 2 * (uvWidth * uvHeight);
  const out = new Uint8Array(totalSamples);
  const shift = bitDepth - 8;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < totalSamples; i++) {
    const sample16 = view.getUint16(i * 2, true);
    out[i] = sample16 >> shift;
  }

  return out;
}

function halvePlane(
  src: Uint8Array,
  srcOffset: number,
  srcW: number,
  srcH: number,
  dst: Uint8Array,
  dstOffset: number,
  dstW: number,
  dstH: number,
  fallback: number
): void {
  for (let ny = 0; ny < dstH; ny++) {
    const y0 = ny * 2;
    const y1 = Math.min(y0 + 1, srcH - 1);
    for (let nx = 0; nx < dstW; nx++) {
      const x0 = nx * 2;
      const x1 = Math.min(x0 + 1, srcW - 1);
      const p00 = src[srcOffset + y0 * srcW + x0] ?? fallback;
      const p01 = src[srcOffset + y0 * srcW + x1] ?? fallback;
      const p10 = src[srcOffset + y1 * srcW + x0] ?? fallback;
      const p11 = src[srcOffset + y1 * srcW + x1] ?? fallback;
      dst[dstOffset + ny * dstW + nx] = Math.round((p00 + p01 + p10 + p11) / 4);
    }
  }
}

export function halveI420(
  i420: Uint8Array,
  width: number,
  height: number
): { data: Uint8Array; width: number; height: number } {
  const newW = Math.max(1, Math.floor(width / 2));
  const newH = Math.max(1, Math.floor(height / 2));

  const srcCW = Math.ceil(width / 2);
  const srcCH = Math.ceil(height / 2);
  const newCW = Math.max(1, Math.ceil(newW / 2));
  const newCH = Math.max(1, Math.ceil(newH / 2));

  const srcYLen = width * height;
  const srcULen = srcCW * srcCH;
  const srcUOffset = srcYLen;
  const srcVOffset = srcYLen + srcULen;

  const newYLen = newW * newH;
  const newULen = newCW * newCH;
  const newUOffset = newYLen;
  const newVOffset = newYLen + newULen;

  const out = new Uint8Array(newYLen + 2 * newULen);

  halvePlane(i420, 0, width, height, out, 0, newW, newH, 0);
  halvePlane(
    i420,
    srcUOffset,
    srcCW,
    srcCH,
    out,
    newUOffset,
    newCW,
    newCH,
    128
  );
  halvePlane(
    i420,
    srcVOffset,
    srcCW,
    srcCH,
    out,
    newVOffset,
    newCW,
    newCH,
    128
  );

  return { data: out, width: newW, height: newH };
}

export function halveI420Multiple(
  i420: Uint8Array,
  width: number,
  height: number,
  times: number
): { data: Uint8Array; width: number; height: number } {
  let currentData = i420;
  let currentW = width;
  let currentH = height;
  for (let i = 0; i < times; i++) {
    const halved = halveI420(currentData, currentW, currentH);
    currentData = halved.data;
    currentW = halved.width;
    currentH = halved.height;
  }
  return { data: currentData, width: currentW, height: currentH };
}

function packImagePlane(
  plane: PlaneInfo,
  bpp: number,
  dest: Uint8Array,
  destOffset: number
): void {
  const { width, height, bytes, stride } = plane;
  if (bpp > 8) {
    const shift = bpp - 8;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sample = view.getUint16(y * stride + x * 2, true);
        dest[destOffset + y * width + x] = sample >> shift;
      }
    }
    return;
  }

  for (let y = 0; y < height; y++) {
    const srcRow = bytes.subarray(y * stride, y * stride + width);
    dest.set(srcRow, destOffset + y * width);
  }
}

export function libde265ImageToI420(
  image: Libde265ImageLike,
  halvings = 0
): { data: Uint8Array; width: number; height: number } {
  const yPlane = image.getImagePlane(0);
  const uPlane = image.getImagePlane(1);
  const vPlane = image.getImagePlane(2);

  const width = yPlane.width;
  const height = yPlane.height;
  const uvWidth = uPlane.width;
  const uvHeight = uPlane.height;

  const yLen = width * height;
  const uvLen = uvWidth * uvHeight;
  const packed = new Uint8Array(yLen + 2 * uvLen);

  packImagePlane(yPlane, image.getBitsPerPixel(0), packed, 0);
  packImagePlane(uPlane, image.getBitsPerPixel(1), packed, yLen);
  packImagePlane(vPlane, image.getBitsPerPixel(2), packed, yLen + uvLen);

  if (halvings > 0) {
    return halveI420Multiple(packed, width, height, halvings);
  }

  return { data: packed, width, height };
}
