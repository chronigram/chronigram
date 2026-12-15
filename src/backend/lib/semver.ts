const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const NUMERIC_IDENTIFIER_RE = /^\d+$/;
const PREFIXED_IDENTIFIER_RE = /^([A-Za-z-]+)(\d+)$/;

export interface ParsedSemver {
  raw: string;
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(input: string): ParsedSemver | null {
  if (typeof input !== "string") {
    return null;
  }
  const trimmed = input.trim();
  const withoutPrefix = trimmed.startsWith("v") ? trimmed.slice(1) : trimmed;
  const match = SEMVER_RE.exec(withoutPrefix);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const prereleaseText = match[4];
  const prerelease = prereleaseText ? prereleaseText.split(".") : [];
  const raw = prereleaseText
    ? `${major}.${minor}.${patch}-${prereleaseText}`
    : `${major}.${minor}.${patch}`;
  return { raw, major, minor, patch, prerelease };
}

export function compareSemver(a: ParsedSemver, b: ParsedSemver): -1 | 0 | 1 {
  if (a.major !== b.major) {
    return a.major < b.major ? -1 : 1;
  }
  if (a.minor !== b.minor) {
    return a.minor < b.minor ? -1 : 1;
  }
  if (a.patch !== b.patch) {
    return a.patch < b.patch ? -1 : 1;
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) {
    return 0;
  }
  if (a.prerelease.length === 0) {
    return 1;
  }
  if (b.prerelease.length === 0) {
    return -1;
  }
  const sharedLength = Math.min(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < sharedLength; index++) {
    const aId = a.prerelease[index] ?? "";
    const bId = b.prerelease[index] ?? "";
    if (aId === bId) {
      continue;
    }
    const aNumeric = NUMERIC_IDENTIFIER_RE.test(aId);
    const bNumeric = NUMERIC_IDENTIFIER_RE.test(bId);
    if (aNumeric && bNumeric) {
      const aValue = Number(aId);
      const bValue = Number(bId);
      if (aValue !== bValue) {
        return aValue < bValue ? -1 : 1;
      }
      continue;
    }
    if (aNumeric) {
      return -1;
    }
    if (bNumeric) {
      return 1;
    }
    const aMatch = PREFIXED_IDENTIFIER_RE.exec(aId);
    const bMatch = PREFIXED_IDENTIFIER_RE.exec(bId);
    if (aMatch && bMatch && aMatch[1] === bMatch[1]) {
      const aValue = Number(aMatch[2]);
      const bValue = Number(bMatch[2]);
      if (aValue !== bValue) {
        return aValue < bValue ? -1 : 1;
      }
      continue;
    }
    return aId < bId ? -1 : 1;
  }
  if (a.prerelease.length === b.prerelease.length) {
    return 0;
  }
  return a.prerelease.length > b.prerelease.length ? 1 : -1;
}
