import {
  isAllowedGifMediaUrl,
  parseGifUrl,
  type ParsedGifUrl
} from "@/shared/gifs";
import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

interface GifTokenMatch {
  rawToken: string;
  start: number;
  end: number;
  parsed: ParsedGifUrl;
}

interface PastedGifExtraction {
  nextBody: string;
  nextCursor: number;
  restoreBody: string;
  restoreToken: string;
  parsed: ParsedGifUrl;
}

interface WhitespaceGifExtraction {
  nextBody: string;
  nextCursor: number;
  restoreToken: string;
  restoreIndex: number;
  parsed: ParsedGifUrl;
}

interface SubmitGifExtraction {
  strippedBody: string;
  parsed: ParsedGifUrl;
}

function extractFirstGifToken(text: string): GifTokenMatch | null {
  for (const match of text.matchAll(/\S+/g)) {
    let start = match.index;
    let end = start + match[0].length;

    while (start < end && (text[start] === "(" || text[start] === "[")) {
      start += 1;
    }

    while (end > start) {
      const ch = text[end - 1];
      if (ch === "." || ch === "," || ch === "!" || ch === "?") {
        end -= 1;
        continue;
      }
      if (ch === ")" || ch === "]") {
        const open = ch === ")" ? "(" : "[";
        let openCount = 0;
        let closeCount = 0;
        for (let i = start; i < end; i += 1) {
          if (text[i] === open) openCount += 1;
          else if (text[i] === ch) closeCount += 1;
        }
        if (closeCount > openCount) {
          end -= 1;
          continue;
        }
      }
      break;
    }

    const rawToken = text.slice(start, end);
    const parsed = parseGifUrl(rawToken);
    if (parsed) {
      return { rawToken, start, end, parsed };
    }
  }
  return null;
}

export function applyPastedGifExtraction(
  body: string,
  selectionStart: number,
  selectionEnd: number,
  pastedText: string,
  maxLength: number
): PastedGifExtraction | null {
  const match = extractFirstGifToken(pastedText);
  if (!match) return null;

  const before = body.slice(0, selectionStart);
  const after = body.slice(selectionEnd);
  const restoreBody = (before + pastedText + after).slice(0, maxLength);

  const pasteBefore = pastedText.slice(0, match.start);
  const pasteAfter = pastedText.slice(match.end);
  let left = before + pasteBefore;
  let right = pasteAfter + after;

  if (left.endsWith(" ") && right.startsWith(" ")) {
    right = right.replace(/^ +/, "");
  } else if (left.length === 0 && right.startsWith(" ")) {
    right = right.replace(/^ +/, "");
  } else if (
    right.length === 0 &&
    before.length === 0 &&
    pasteBefore.endsWith(" ")
  ) {
    left = left.replace(/ +$/, "");
  }

  const nextBody = (left + right).slice(0, maxLength);
  const nextCursor = Math.min(left.length, nextBody.length);

  return {
    nextBody,
    nextCursor,
    restoreBody,
    restoreToken: match.rawToken,
    parsed: match.parsed
  };
}

export function applyWhitespaceGifExtraction(
  prevBody: string,
  nextBody: string,
  cursor: number
): WhitespaceGifExtraction | null {
  if (
    nextBody.length !== prevBody.length + 1 ||
    cursor < 1 ||
    cursor > nextBody.length
  ) {
    return null;
  }

  const insertedChar = nextBody[cursor - 1];
  if (insertedChar !== " " && insertedChar !== "\n") {
    return null;
  }

  if (prevBody !== nextBody.slice(0, cursor - 1) + nextBody.slice(cursor)) {
    return null;
  }

  const tokenEnd = cursor - 1;
  if (tokenEnd === 0 || /\s/.test(nextBody[tokenEnd - 1] ?? "")) {
    return null;
  }

  let tokenStart = tokenEnd;
  while (tokenStart > 0 && !/\s/.test(nextBody[tokenStart - 1] ?? "")) {
    tokenStart -= 1;
  }

  const match = extractFirstGifToken(nextBody.slice(tokenStart, tokenEnd));
  if (!match) return null;

  const urlStart = tokenStart + match.start;
  const urlEnd = tokenStart + match.end;
  const before = nextBody.slice(0, urlStart);
  const trailingPunct = nextBody.slice(urlEnd, tokenEnd);
  const after = nextBody.slice(cursor);

  let strippedBody: string;
  let nextCursor: number;

  if (trailingPunct.length > 0) {
    const left = before + trailingPunct + insertedChar;
    strippedBody = left + after;
    nextCursor = left.length;
  } else if (before.length === 0) {
    const right = after.replace(/^ +/, "");
    strippedBody = right;
    nextCursor = 0;
  } else if (insertedChar === "\n") {
    const left = before.endsWith("\n")
      ? before
      : before.endsWith(" ")
        ? `${before.slice(0, -1)}\n`
        : `${before}\n`;
    strippedBody = left + after;
    nextCursor = left.length;
  } else {
    const left =
      before.endsWith(" ") || before.endsWith("\n") ? before : `${before} `;
    const right = after.startsWith(" ") ? after.slice(1) : after;
    strippedBody = left + right;
    nextCursor = left.length;
  }

  return {
    nextBody: strippedBody,
    nextCursor,
    restoreToken: match.rawToken,
    restoreIndex: nextCursor,
    parsed: match.parsed
  };
}

export function applySubmitGifExtraction(
  body: string
): SubmitGifExtraction | null {
  const match = extractFirstGifToken(body);
  if (!match) return null;

  const left = body.slice(0, match.start);
  let right = body.slice(match.end);
  if (left.endsWith(" ") && right.startsWith(" ")) {
    right = right.replace(/^ +/, "");
  }

  return {
    strippedBody: (left + right).trim(),
    parsed: match.parsed
  };
}

export function restoreGifToken(
  currentBody: string,
  expectedBody: string,
  restoreToken: string,
  restoreIndex: number,
  maxLength: number,
  restoreBody?: string
): string {
  if (currentBody === expectedBody) {
    if (restoreBody !== undefined) {
      return restoreBody.slice(0, maxLength);
    }
    const before = currentBody.slice(0, restoreIndex);
    const after = currentBody.slice(restoreIndex);
    const leading = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const trailing = after.length > 0 && !/^\s/.test(after) ? " " : "";
    return `${before}${leading}${restoreToken}${trailing}${after}`.slice(
      0,
      maxLength
    );
  }

  const sep = currentBody.length > 0 && !/\s$/.test(currentBody) ? " " : "";
  return `${currentBody}${sep}${restoreToken}`.slice(0, maxLength);
}

function sniffGifImageType(bytes: Uint8Array): {
  mimeType: "image/gif" | "image/webp";
  fileName: "gif.gif" | "gif.webp";
} | null {
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: "image/gif", fileName: "gif.gif" };
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", fileName: "gif.webp" };
  }

  return null;
}

async function readLimitedBytes(
  response: Response,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error("GIF exceeds the 25 MB limit");
    }
    return new Uint8Array(buffer);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("GIF exceeds the 25 MB limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function fetchGifAsFile(
  parsed: ParsedGifUrl,
  options: {
    resolveUrl: (url: string, signal: AbortSignal) => Promise<string>;
    signal: AbortSignal;
    fetchImpl?: (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<Response>;
  }
): Promise<File> {
  const mediaUrl =
    parsed.kind === "direct"
      ? parsed.mediaUrl
      : await options.resolveUrl(parsed.sourceUrl, options.signal);

  if (!isAllowedGifMediaUrl(mediaUrl)) {
    throw new Error("Unsupported GIF link");
  }

  const init: RequestInit = {
    mode: "cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: options.signal
  };

  let response: Response;
  try {
    response = options.fetchImpl
      ? await options.fetchImpl(mediaUrl, init)
      : await globalThis.fetch(mediaUrl, init);
  } catch (err) {
    if (
      options.signal.aborted ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw err;
    }
    if (err instanceof TypeError) {
      throw new Error("Could not download GIF");
    }
    throw err;
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Could not download GIF");
  }

  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_IMAGE_SIZE_BYTES
    ) {
      await response.body?.cancel();
      throw new Error("GIF exceeds the 25 MB limit");
    }
  }

  const bytes = await readLimitedBytes(response, MAX_IMAGE_SIZE_BYTES);
  const detected = sniffGifImageType(bytes);
  if (!detected) {
    throw new Error("Link did not return a GIF or WebP image");
  }

  return new File([bytes], detected.fileName, { type: detected.mimeType });
}
