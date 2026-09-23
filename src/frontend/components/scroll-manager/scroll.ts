import type { NavigationType } from "react-router";

export type ScrollPositions = Record<string, number>; // location.key -> scrollY

export type ScrollAction =
  | { type: "top" }
  | { type: "restore"; y: number }
  | { type: "none" };

export const SCROLL_STORAGE_KEY = "chronigram:scroll-positions";

// PUSH/REPLACE -> top; POP -> restore if we have a position for the key,
// else none. "none" covers both initial load (key "default", nothing saved)
// and back-beyond-app-start.
export function nextScrollAction(input: {
  navigationType: NavigationType;
  key: string;
  positions: ScrollPositions;
}): ScrollAction {
  if (input.navigationType === "PUSH" || input.navigationType === "REPLACE") {
    return { type: "top" };
  }

  if (input.navigationType === "POP") {
    const savedY = input.positions[input.key];
    if (typeof savedY === "number" && Number.isFinite(savedY)) {
      return { type: "restore", y: savedY };
    }
  }

  return { type: "none" };
}

// Merges a scroll position for an outgoing/current key into the positions map
export function recordScrollPosition(
  positions: ScrollPositions,
  key: string,
  y: number
): ScrollPositions {
  return {
    ...positions,
    [key]: Math.max(0, Math.round(y))
  };
}

// Safe JSON round-trip for sessionStorage; corrupt/missing data -> {}.
export function loadScrollPositions(
  storage: Pick<Storage, "getItem">
): ScrollPositions {
  try {
    const raw = storage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const positions: ScrollPositions = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        positions[key] = Math.max(0, Math.round(val));
      }
    }
    return positions;
  } catch {
    return {};
  }
}

export function saveScrollPositions(
  storage: Pick<Storage, "setItem">,
  positions: ScrollPositions
): void {
  try {
    storage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // Ignore storage quota or access errors
  }
}
