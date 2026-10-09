function hasByteSequence(bytes: Uint8Array, target: number[]): boolean {
  if (bytes.length < target.length) return false;
  outer: for (let i = 0; i <= bytes.length - target.length; i++) {
    for (let j = 0; j < target.length; j++) {
      if (bytes[i + j] !== target[j]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

// "NETSCAPE2.0" loop marker
const GIF_NETSCAPE_LOOP = [
  0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30
];

function isAnimatedGif(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  const isGif =
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61;
  if (!isGif) return false;

  return hasByteSequence(bytes, GIF_NETSCAPE_LOOP);
}

function isAnimatedWebP(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (
    bytes[0] !== 0x52 || // 'R'
    bytes[1] !== 0x49 || // 'I'
    bytes[2] !== 0x46 || // 'F'
    bytes[3] !== 0x46 || // 'F'
    bytes[8] !== 0x57 || // 'W'
    bytes[9] !== 0x45 || // 'E'
    bytes[10] !== 0x42 || // 'B'
    bytes[11] !== 0x50 // 'P'
  ) {
    return false;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkType = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    if (chunkType === "ANIM" || chunkType === "ANMF") {
      return true;
    }
    const chunkSize = view.getUint32(offset + 4, true);
    const paddedSize = chunkSize + (chunkSize & 1);
    if (offset + 8 + paddedSize <= offset) {
      break;
    }
    offset += 8 + paddedSize;
  }

  return false;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isAnimatedPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const chunkType = String.fromCharCode(
      view.getUint8(offset + 4),
      view.getUint8(offset + 5),
      view.getUint8(offset + 6),
      view.getUint8(offset + 7)
    );
    if (chunkType === "acTL") {
      return true;
    }
    if (chunkType === "IDAT" || chunkType === "IEND") {
      return false;
    }
    const nextOffset = offset + 8 + length + 4;
    if (nextOffset <= offset || nextOffset > bytes.length) {
      break;
    }
    offset = nextOffset;
  }

  return false;
}

export function detectAnimatedImage(bytes: Uint8Array, mime: string): boolean {
  switch (mime) {
    case "image/gif":
      return isAnimatedGif(bytes);
    case "image/webp":
      return isAnimatedWebP(bytes);
    case "image/png":
      return isAnimatedPng(bytes);
    default:
      return false;
  }
}
