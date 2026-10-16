import { describe, expect, test } from "bun:test";

import {
  formatAbsoluteDateTime,
  formatMonthYear,
  formatRelativeTime,
  formatTimelineDate,
  timelineDayKey
} from "./date";

// Midday-UTC samples stay on the same calendar day for any timezone within
// UTC±11, so these assertions hold regardless of the machine's locale.
describe("timelineDayKey", () => {
  test("keys the local calendar day", () => {
    expect(timelineDayKey("2027-03-05T12:00:00Z")).toBe(
      timelineDayKey("2027-03-05T12:00:00Z")
    );
    expect(timelineDayKey("2027-03-05T12:00:00Z")).not.toBe(
      timelineDayKey("2027-03-06T12:00:00Z")
    );
  });

  test("pads month and day", () => {
    expect(timelineDayKey("2027-01-02T12:00:00Z")).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    );
  });
});

describe("formatTimelineDate", () => {
  const now = new Date(2027, 2, 10, 9, 0, 0);

  test("labels today and yesterday relative to now", () => {
    expect(formatTimelineDate("2027-03-10T12:00:00Z", now)).toBe("Today");
    expect(formatTimelineDate("2027-03-09T12:00:00Z", now)).toBe("Yesterday");
  });

  test("rolls across month and year boundaries", () => {
    const aprilFirst = new Date(2027, 3, 1, 9, 0, 0);
    expect(formatTimelineDate("2027-04-01T12:00:00Z", aprilFirst)).toBe(
      "Today"
    );
    expect(formatTimelineDate("2027-03-31T12:00:00Z", aprilFirst)).toBe(
      "Yesterday"
    );

    const newYear = new Date(2028, 0, 1, 9, 0, 0);
    expect(formatTimelineDate("2027-12-31T12:00:00Z", newYear)).toBe(
      "Yesterday"
    );
  });

  test("falls back to a long absolute date for older days", () => {
    const label = formatTimelineDate("2027-03-01T12:00:00Z", now);
    expect(label).not.toBe("Today");
    expect(label).not.toBe("Yesterday");
    expect(label).toContain("2027");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-09-04T12:00:00Z");

  test("scales seconds up to weeks", () => {
    expect(formatRelativeTime("2026-09-04T11:59:45Z", now)).toBe("15s");
    expect(formatRelativeTime("2026-09-04T11:30:00Z", now)).toBe("30m");
    expect(formatRelativeTime("2026-09-04T07:00:00Z", now)).toBe("5h");
    expect(formatRelativeTime("2026-09-02T12:00:00Z", now)).toBe("2d");
    expect(formatRelativeTime("2026-08-29T12:00:00Z", now)).toBe("6d");
    expect(formatRelativeTime("2026-08-28T12:00:00Z", now)).toBe("1w");
    expect(formatRelativeTime("2026-08-21T12:00:00Z", now)).toBe("2w");
  });

  test("clamps future timestamps to zero", () => {
    expect(formatRelativeTime("2026-09-04T12:01:00Z", now)).toBe("0s");
  });

  test("switches weeks to years past 365 days", () => {
    expect(formatRelativeTime("2025-09-05T12:00:00Z", now)).toBe("52w");
    expect(formatRelativeTime("2025-09-04T12:00:00Z", now)).toBe("1y");
    expect(formatRelativeTime("2024-09-04T12:00:00Z", now)).toBe("2y");
  });
});

describe("formatAbsoluteDateTime", () => {
  test("formats an ISO timestamp to a date-time string", () => {
    const formatted = formatAbsoluteDateTime("2026-10-11T14:30:00Z");
    expect(formatted).toContain("2026");
    expect(formatted.length).toBeGreaterThan(10);
  });
});

describe("formatMonthYear", () => {
  test("formats an ISO timestamp to month and year", () => {
    const formatted = formatMonthYear("2023-06-15T12:00:00Z");
    expect(formatted).toContain("2023");
    expect(formatted.toLowerCase()).toContain("june");
  });
});
