import { isAllowedGifMediaUrl } from "@/shared/gifs";
import { MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import type { GifPickerRendition } from "../model";

type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAllowedMediaUrl(candidate: unknown): string | null {
  if (!isRecord(candidate)) return null;

  const url = candidate["url"];
  if (typeof url !== "string" || !isAllowedGifMediaUrl(url)) return null;

  const bytes = readByteSize(candidate["size"]);
  if (bytes !== null && bytes > MAX_IMAGE_SIZE_BYTES) return null;

  return url;
}

function readRendition(candidate: unknown): GifPickerRendition | null {
  if (!isRecord(candidate)) return null;

  const url = readAllowedMediaUrl(candidate);
  if (!url) return null;

  const width = readPositiveInt(candidate["width"]);
  const height = readPositiveInt(candidate["height"]);
  if (!width || !height) return null;

  return { url, width, height };
}

export function firstRendition(
  candidates: readonly unknown[]
): GifPickerRendition | null {
  for (const candidate of candidates) {
    const rendition = readRendition(candidate);
    if (rendition) return rendition;
  }
  return null;
}

export function firstAllowedMediaUrl(
  candidates: readonly unknown[]
): string | null {
  for (const candidate of candidates) {
    const url = readAllowedMediaUrl(candidate);
    if (url) return url;
  }
  return null;
}

export function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

export function readNonNegativeInt(value: unknown): number | null {
  const numeric = toNumber(value);
  if (numeric === null || numeric < 0) return null;
  return Math.trunc(numeric);
}

function readPositiveInt(value: unknown): number | null {
  const numeric = toNumber(value);
  if (numeric === null) return null;
  const int = Math.trunc(numeric);
  return int > 0 ? int : null;
}

function readByteSize(value: unknown): number | null {
  const numeric = toNumber(value);
  if (numeric === null || numeric < 0) return null;
  return numeric;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
