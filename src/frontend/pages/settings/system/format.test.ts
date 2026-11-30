import { describe, expect, test } from "bun:test";

import {
  formatAppVersion,
  formatBytes,
  formatFileCount,
  formatPercent,
  formatRelativeScanTime,
  formatUptime,
  percentOf
} from "./format";

describe("formatBytes", () => {
  test("formats each unit with sensible precision", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(12.2 * 1024 ** 2)).toBe("12.2 MB");
    expect(formatBytes(4.81 * 1024 ** 3)).toBe("4.81 GB");
    expect(formatBytes(3840 * 1024 ** 3)).toBe("3.75 TB");
  });

  test("handles unavailable values", () => {
    expect(formatBytes(null)).toBe("Unavailable");
  });
});

describe("formatAppVersion", () => {
  test("keeps dev and already-prefixed versions unprefixed", () => {
    expect(formatAppVersion("dev")).toBe("dev");
    expect(formatAppVersion("0.1.0")).toBe("v0.1.0");
    expect(formatAppVersion("v1.2.3")).toBe("v1.2.3");
  });
});

describe("formatFileCount", () => {
  test("pluralizes file counts", () => {
    expect(formatFileCount(0)).toBe("0 files");
    expect(formatFileCount(1)).toBe("1 file");
    expect(formatFileCount(2)).toBe("2 files");
  });
});

describe("formatUptime", () => {
  test("renders days, hours, and minutes", () => {
    expect(formatUptime(14 * 86400 + 6 * 3600 + 22 * 60)).toBe("14d 6h 22m");
    expect(formatUptime(5 * 3600 + 9 * 60)).toBe("5h 9m");
    expect(formatUptime(42)).toBe("0m");
  });
});

describe("formatPercent", () => {
  test("renders one decimal by default and supports rounding", () => {
    expect(formatPercent(18.44)).toBe("18.4%");
    expect(formatPercent(42.7, 0)).toBe("43%");
    expect(formatPercent(null)).toBe("N/A");
  });

  test("clamps part/total ratios", () => {
    expect(percentOf(50, 200)).toBe(25);
    expect(percentOf(300, 200)).toBe(100);
    expect(percentOf(50, 0)).toBe(0);
  });
});

describe("formatRelativeScanTime", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");

  test("renders fresh and relative ages", () => {
    expect(formatRelativeScanTime("2026-11-30T11:59:40.000Z", now)).toBe(
      "just now"
    );
    expect(formatRelativeScanTime("2026-11-30T11:57:00.000Z", now)).toBe(
      "3m ago"
    );
    expect(formatRelativeScanTime("2026-11-30T09:00:00.000Z", now)).toBe(
      "3h ago"
    );
    expect(formatRelativeScanTime("2026-11-28T12:00:00.000Z", now)).toBe(
      "2d ago"
    );
  });

  test("handles null and invalid timestamps", () => {
    expect(formatRelativeScanTime(null, now)).toBe("never");
    expect(formatRelativeScanTime("not-a-date", now)).toBe("never");
  });
});
