import { describe, expect, test } from "bun:test";

import {
  formatEtaSeconds,
  formatOverlaySummaryLabel,
  formatPostRowStatus,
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

  test("formats failed posts when idle and prioritizes other states", () => {
    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: false,
        doneCount: 2,
        totalCount: 2,
        failedCount: 0,
        failedPostCount: 1
      })
    ).toBe("Post failed");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: false,
        doneCount: 2,
        totalCount: 2,
        failedCount: 0,
        failedPostCount: 2
      })
    ).toBe("2 posts failed");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: false,
        doneCount: 1,
        totalCount: 3,
        failedCount: 2,
        failedPostCount: 2
      })
    ).toBe("2 failed");

    expect(
      formatOverlaySummaryLabel({
        publishing: false,
        optimizingItems: [],
        busy: true,
        doneCount: 1,
        totalCount: 3,
        failedCount: 0,
        failedPostCount: 2
      })
    ).toBe("Uploading 1/3");

    expect(
      formatOverlaySummaryLabel({
        publishing: true,
        optimizingItems: [],
        busy: true,
        doneCount: 1,
        totalCount: 2,
        failedCount: 0,
        failedPostCount: 1
      })
    ).toBe("Publishing post…");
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

describe("formatPostRowStatus", () => {
  test("formats single-media waiting states from the item", () => {
    const waiting = { status: "waiting" as const, error: null };

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "queued",
          error: null,
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Waiting", progress: null, isError: false });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "optimizing",
          error: null,
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Optimizing video…", progress: null, isError: false });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "optimizing",
          error: null,
          progress: 0,
          etaSeconds: 10
        }
      ])
    ).toEqual({ text: "Optimizing video…", progress: 0, isError: false });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "optimizing",
          error: null,
          progress: 0.454,
          etaSeconds: 65
        }
      ])
    ).toEqual({
      text: "Optimizing 45% · ~1m 5s",
      progress: 0.454,
      isError: false
    });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "uploading",
          error: null,
          progress: 0.62,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Uploading 62%", progress: 0.62, isError: false });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "uploading",
          error: null,
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Uploading", progress: null, isError: false });
  });

  test("formats single-media publishing, published, blocked, and failed states", () => {
    const doneItem = {
      status: "done" as const,
      error: null,
      progress: 1,
      etaSeconds: null
    };

    expect(
      formatPostRowStatus({ status: "publishing", error: null }, [doneItem])
    ).toEqual({ text: "Publishing…", progress: null, isError: false });

    expect(
      formatPostRowStatus({ status: "published", error: null }, [doneItem])
    ).toEqual({ text: "Post published", progress: null, isError: false });

    expect(
      formatPostRowStatus({ status: "blocked", error: null }, [
        {
          status: "error",
          error: "Network upload failed",
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({
      text: "Network upload failed",
      progress: null,
      isError: true
    });

    expect(
      formatPostRowStatus({ status: "blocked", error: null }, [
        {
          status: "error",
          error: null,
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Upload failed", progress: null, isError: true });

    expect(
      formatPostRowStatus({ status: "failed", error: "Server exploded" }, [
        doneItem
      ])
    ).toEqual({ text: "Server exploded", progress: null, isError: true });

    expect(
      formatPostRowStatus({ status: "failed", error: null }, [doneItem])
    ).toEqual({ text: "Not published", progress: null, isError: true });
  });

  test("formats multi-media waiting states on the header without progress", () => {
    const waiting = { status: "waiting" as const, error: null };

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "optimizing",
          error: null,
          progress: 0.5,
          etaSeconds: 65
        },
        {
          status: "queued",
          error: null,
          progress: undefined,
          etaSeconds: null
        }
      ])
    ).toEqual({
      text: "Optimizing 50% · ~1m 5s",
      progress: null,
      isError: false
    });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "optimizing",
          error: null,
          progress: 0.5,
          etaSeconds: 65
        },
        {
          status: "optimizing",
          error: null,
          progress: 0.2,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Optimizing video…", progress: null, isError: false });

    expect(
      formatPostRowStatus(waiting, [
        {
          status: "done",
          error: null,
          progress: 1,
          etaSeconds: null
        },
        {
          status: "done",
          error: null,
          progress: 1,
          etaSeconds: null
        },
        {
          status: "uploading",
          error: null,
          progress: 0.5,
          etaSeconds: null
        }
      ])
    ).toEqual({ text: "Uploading 2/3", progress: null, isError: false });
  });

  test("formats multi-media blocked, publishing, published, and failed states", () => {
    const doneItem = {
      status: "done" as const,
      error: null,
      progress: 1,
      etaSeconds: null
    };
    const errorItem = {
      status: "error" as const,
      error: "Network upload failed",
      progress: undefined,
      etaSeconds: null
    };

    expect(
      formatPostRowStatus({ status: "blocked", error: null }, [
        errorItem,
        errorItem,
        doneItem
      ])
    ).toEqual({ text: "2 failed", progress: null, isError: true });

    expect(
      formatPostRowStatus({ status: "blocked", error: null }, [
        errorItem,
        doneItem
      ])
    ).toEqual({ text: "1 failed", progress: null, isError: true });

    expect(
      formatPostRowStatus({ status: "publishing", error: null }, [
        doneItem,
        doneItem
      ])
    ).toEqual({ text: "Publishing…", progress: null, isError: false });

    expect(
      formatPostRowStatus({ status: "published", error: null }, [
        doneItem,
        doneItem
      ])
    ).toEqual({ text: "Post published", progress: null, isError: false });

    expect(
      formatPostRowStatus({ status: "failed", error: "Server exploded" }, [
        doneItem,
        doneItem
      ])
    ).toEqual({ text: "Server exploded", progress: null, isError: true });

    expect(
      formatPostRowStatus({ status: "failed", error: null }, [
        doneItem,
        doneItem
      ])
    ).toEqual({ text: "Not published", progress: null, isError: true });
  });

  test("falls back for zero-item posts", () => {
    expect(formatPostRowStatus({ status: "waiting", error: null }, [])).toEqual(
      {
        text: "Waiting for uploads…",
        progress: null,
        isError: false
      }
    );

    expect(
      formatPostRowStatus({ status: "publishing", error: null }, [])
    ).toEqual({ text: "Publishing…", progress: null, isError: false });
  });
});
