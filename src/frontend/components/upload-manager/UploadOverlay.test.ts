import { describe, expect, test } from "bun:test";

import {
  formatEtaSeconds,
  formatOverlaySummaryLabel,
  formatUploadRowStatus
} from "./UploadOverlay";

describe("formatEtaSeconds", () => {
  test("returns null for nullish, negative, or non-finite values", () => {
    expect(formatEtaSeconds()).toBeNull();
    expect(formatEtaSeconds(null)).toBeNull();
    expect(formatEtaSeconds(-1)).toBeNull();
    expect(formatEtaSeconds(-0.1)).toBeNull();
    expect(formatEtaSeconds(Number.NaN)).toBeNull();
    expect(formatEtaSeconds(Number.POSITIVE_INFINITY)).toBeNull();
  });

  test("formats sub-minute durations as seconds", () => {
    expect(formatEtaSeconds(0)).toBe("0s");
    expect(formatEtaSeconds(12.4)).toBe("12s");
    expect(formatEtaSeconds(59)).toBe("59s");
  });

  test("formats exact minutes without trailing zero seconds", () => {
    expect(formatEtaSeconds(59.6)).toBe("1m");
    expect(formatEtaSeconds(60)).toBe("1m");
    expect(formatEtaSeconds(120)).toBe("2m");
  });

  test("formats minutes and seconds when remainder is non-zero", () => {
    expect(formatEtaSeconds(65)).toBe("1m 5s");
    expect(formatEtaSeconds(125.4)).toBe("2m 5s");
  });
});

describe("formatOverlaySummaryLabel", () => {
  test("prioritizes publishing state", () => {
    expect(
      formatOverlaySummaryLabel({
        publishing: true,
        optimizingItems: [{ progress: 0.5 }],
        busy: true,
        doneCount: 1,
        totalCount: 2,
        failedCount: 0
      })
    ).toBe("Publishing post…");
  });

  test("formats single optimizing item with and without positive progress", () => {
    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [{ progress: undefined }],
        busy: true,
        doneCount: 0,
        totalCount: 1,
        failedCount: 0
      })
    ).toBe("Optimizing video…");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [{ progress: 0 }],
        busy: true,
        doneCount: 0,
        totalCount: 1,
        failedCount: 0
      })
    ).toBe("Optimizing video…");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [{ progress: 0.424 }],
        busy: true,
        doneCount: 0,
        totalCount: 1,
        failedCount: 0
      })
    ).toBe("Optimizing 42%");
  });

  test("formats multi-item optimizing without percentage", () => {
    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [{ progress: 0.4 }, { progress: 0.2 }],
        busy: true,
        doneCount: 0,
        totalCount: 2,
        failedCount: 0
      })
    ).toBe("Optimizing video…");
  });

  test("formats uploading, failed, and done states", () => {
    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: true,
        doneCount: 1,
        totalCount: 3,
        failedCount: 0
      })
    ).toBe("Uploading 1/3");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: false,
        doneCount: 1,
        totalCount: 3,
        failedCount: 2
      })
    ).toBe("2 failed");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: false,
        doneCount: 3,
        totalCount: 3,
        failedCount: 0
      })
    ).toBe("Uploaded 3");
  });
});

describe("formatUploadRowStatus", () => {
  test("formats optimizing before positive progress", () => {
    expect(
      formatUploadRowStatus({
        status: "optimizing",
        error: null,
        progress: undefined,
        etaSeconds: null
      })
    ).toEqual({ text: "Optimizing video…", progress: null });

    expect(
      formatUploadRowStatus({
        status: "optimizing",
        error: null,
        progress: 0,
        etaSeconds: 10
      })
    ).toEqual({ text: "Optimizing video…", progress: 0 });
  });

  test("formats optimizing with progress and ETA", () => {
    expect(
      formatUploadRowStatus({
        status: "optimizing",
        error: null,
        progress: 0.454,
        etaSeconds: 65
      })
    ).toEqual({ text: "Optimizing 45% · ~1m 5s", progress: 0.454 });
  });

  test("formats optimizing with progress and no ETA", () => {
    expect(
      formatUploadRowStatus({
        status: "optimizing",
        error: null,
        progress: 0.75,
        etaSeconds: null
      })
    ).toEqual({ text: "Optimizing 75%", progress: 0.75 });

    expect(
      formatUploadRowStatus({
        status: "optimizing",
        error: null,
        progress: 0.75,
        etaSeconds: -3
      })
    ).toEqual({ text: "Optimizing 75%", progress: 0.75 });
  });

  test("formats uploading with and without progress", () => {
    expect(
      formatUploadRowStatus({
        status: "uploading",
        error: null,
        progress: 0.62,
        etaSeconds: null
      })
    ).toEqual({ text: "Uploading 62%", progress: 0.62 });

    expect(
      formatUploadRowStatus({
        status: "uploading",
        error: null,
        progress: undefined,
        etaSeconds: null
      })
    ).toEqual({ text: "Uploading", progress: null });
  });

  test("formats error, queued, and done statuses", () => {
    expect(
      formatUploadRowStatus({
        status: "error",
        error: "Network upload failed",
        progress: 0.3,
        etaSeconds: 10
      })
    ).toEqual({ text: "Network upload failed", progress: null });

    expect(
      formatUploadRowStatus({
        status: "error",
        error: null,
        progress: undefined,
        etaSeconds: null
      })
    ).toEqual({ text: "Upload failed", progress: null });

    expect(
      formatUploadRowStatus({
        status: "queued",
        error: null,
        progress: undefined,
        etaSeconds: null
      })
    ).toEqual({ text: "Waiting", progress: null });

    expect(
      formatUploadRowStatus({
        status: "done",
        error: null,
        progress: 1,
        etaSeconds: null
      })
    ).toEqual({ text: "Uploaded", progress: null });
  });
});
