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

function hasGifSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

function isAnimatedGif(bytes: Uint8Array, complete: boolean): boolean | null {
  if (!hasGifSignature(bytes)) return false;
  if (hasByteSequence(bytes, GIF_NETSCAPE_LOOP)) return true;

  return complete ? false : null;
}

function hasWebpSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // 'R'
    bytes[1] === 0x49 && // 'I'
    bytes[2] === 0x46 && // 'F'
    bytes[3] === 0x46 && // 'F'
    bytes[8] === 0x57 && // 'W'
    bytes[9] === 0x45 && // 'E'
    bytes[10] === 0x42 && // 'B'
    bytes[11] === 0x50 // 'P'
  );
}

function isAnimatedWebP(bytes: Uint8Array, complete: boolean): boolean | null {
  if (!hasWebpSignature(bytes)) {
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
    const nextOffset = offset + 8 + paddedSize;
    if (nextOffset <= offset) {
      return false;
    }
    if (nextOffset > bytes.length) {
      return complete ? false : null;
    }
    offset = nextOffset;
  }

  return complete ? false : null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function isAnimatedPng(bytes: Uint8Array, complete: boolean): boolean | null {
  if (!hasPngSignature(bytes)) return false;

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
    if (nextOffset <= offset) {
      return false;
    }
    if (nextOffset > bytes.length) {
      return complete ? false : null;
    }
    offset = nextOffset;
  }

  return complete ? false : null;
}

function detectAnimatedImageInternal(
  bytes: Uint8Array,
  complete: boolean
): boolean | null {
  const gif = isAnimatedGif(bytes, complete);
  if (gif !== false) return gif;
  const webp = isAnimatedWebP(bytes, complete);
  if (webp !== false) return webp;
  return isAnimatedPng(bytes, complete);
}

export function detectAnimatedImage(bytes: Uint8Array): boolean {
  return detectAnimatedImageInternal(bytes, true) ?? false;
}

export function detectAnimatedImagePrefix(
  bytes: Uint8Array,
  complete: boolean
): boolean | null {
  return detectAnimatedImageInternal(bytes, complete);
}
