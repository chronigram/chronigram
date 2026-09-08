import { expect, test } from "bun:test";

import { formatRelativeTime } from "./string";

const NOW = new Date("2026-09-04T12:00:00Z");

test("formatRelativeTime scales seconds up to weeks", () => {
  expect(formatRelativeTime("2026-09-04T11:59:45Z", NOW)).toBe("15s");
  expect(formatRelativeTime("2026-09-04T11:30:00Z", NOW)).toBe("30m");
  expect(formatRelativeTime("2026-09-04T07:00:00Z", NOW)).toBe("5h");
  expect(formatRelativeTime("2026-09-02T12:00:00Z", NOW)).toBe("2d");
  expect(formatRelativeTime("2026-08-29T12:00:00Z", NOW)).toBe("6d");
  expect(formatRelativeTime("2026-08-28T12:00:00Z", NOW)).toBe("1w");
  expect(formatRelativeTime("2026-08-21T12:00:00Z", NOW)).toBe("2w");
});

test("formatRelativeTime clamps future timestamps to zero", () => {
  expect(formatRelativeTime("2026-09-04T12:01:00Z", NOW)).toBe("0s");
});

test("formatRelativeTime switches weeks to years past 365 days", () => {
  expect(formatRelativeTime("2025-09-05T12:00:00Z", NOW)).toBe("52w");
  expect(formatRelativeTime("2025-09-04T12:00:00Z", NOW)).toBe("1y");
  expect(formatRelativeTime("2024-09-04T12:00:00Z", NOW)).toBe("2y");
});
