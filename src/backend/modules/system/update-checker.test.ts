import { describe, expect, test } from "bun:test";

import {
  createUpdateChecker,
  getUpdateStatus,
  startUpdateChecker
} from "./update-checker";
import type { UpdateCheckerOptions } from "./update-checker";

const FIXED_NOW = new Date("2026-01-01T00:00:00.000Z");
const MANIFEST_URL =
  "https://raw.githubusercontent.com/chronigram/chronigram/release-manifest/manifest.json";

interface RecordedCall {
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal | null;
  at: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2_000
): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error("waitFor timed out");
    }
    await sleep(2);
  }
}

// raw.githubusercontent.com serves manifest.json as text/plain; the checker must
// parse the body regardless of content-type.
function manifestResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      ...(init.headers ?? {})
    }
  });
}

function manifestEntry(
  version: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    version,
    releaseUrl: `https://github.com/chronigram/chronigram/releases/tag/v${version}`,
    publishedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  };
}

function manifestPayload(
  releases: { stable?: unknown; prerelease?: unknown },
  extra: Record<string, unknown> = {}
) {
  return {
    schemaVersion: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
    releases: {
      stable: releases.stable ?? null,
      prerelease: releases.prerelease ?? null
    }
  };
}

function mockFetch(
  handler: (index: number, call: RecordedCall) => Response | Promise<Response>
) {
  const calls: RecordedCall[] = [];
  const fetchMock = (async (
    input: unknown,
    init?: { headers?: Record<string, string>; signal?: AbortSignal | null }
  ) => {
    const call: RecordedCall = {
      url: String(input),
      headers: init?.headers ?? {},
      signal: init?.signal ?? null,
      at: Date.now()
    };
    calls.push(call);
    return handler(calls.length - 1, call);
  }) as unknown as typeof fetch;
  return { calls, fetchMock };
}

function queuedFetch(items: readonly (Response | Error)[]) {
  return mockFetch(index => {
    const item = items[Math.min(index, items.length - 1)];
    if (!item) {
      throw new Error("mock fetch queue empty");
    }
    if (item instanceof Error) {
      throw item;
    }
    return item;
  });
}

function makeChecker(
  fetchMock: typeof fetch,
  overrides: UpdateCheckerOptions = {}
) {
  return createUpdateChecker({
    version: "0.1.0",
    fetch: fetchMock,
    now: () => FIXED_NOW,
    ...overrides
  });
}

function recordedAt(calls: readonly RecordedCall[], index: number): number {
  const call = calls[index];
  if (!call) {
    throw new Error(`no recorded call at index ${index}`);
  }
  return call.at;
}

const UP_TO_DATE_PAYLOAD = manifestPayload({ stable: manifestEntry("0.1.0") });

describe("channel detection and candidate selection", () => {
  test("dev builds make no fetch calls and stay unavailable", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("9.9.9") }))
    );
    const checker = makeChecker(fetchMock, { version: "dev" });
    expect(checker.getStatus()).toEqual({ status: "unavailable" });
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    expect(calls).toHaveLength(0);
  });

  test("non-SemVer builds make no fetch calls and stay unavailable", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("9.9.9") }))
    );
    const checker = makeChecker(fetchMock, { version: "nightly-build" });
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    expect(calls).toHaveLength(0);
  });

  test("defaults to the env version and stays quiet when it is unset", async () => {
    const saved = process.env.CHRONIGRAM_VERSION;
    delete process.env.CHRONIGRAM_VERSION;
    try {
      const { calls, fetchMock } = mockFetch(() =>
        manifestResponse(manifestPayload({ stable: manifestEntry("9.9.9") }))
      );
      const checker = createUpdateChecker({ fetch: fetchMock });
      expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
      expect(calls).toHaveLength(0);
    } finally {
      if (saved === undefined) {
        delete process.env.CHRONIGRAM_VERSION;
      } else {
        process.env.CHRONIGRAM_VERSION = saved;
      }
    }
  });

  test("stable build reads releases.stable and reports an available update", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }), {
        headers: { ETag: '"v1"' }
      })
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({
      status: "available",
      latestVersion: "0.1.1",
      releaseUrl:
        "https://github.com/chronigram/chronigram/releases/tag/v0.1.1",
      checkedAt: FIXED_NOW.toISOString()
    });
    expect(calls[0]?.url).toBe(MANIFEST_URL);
  });

  test("stable build reports up-to-date for equal and older releases", async () => {
    for (const version of ["0.1.0", "0.0.9"]) {
      const { fetchMock } = mockFetch(() =>
        manifestResponse(manifestPayload({ stable: manifestEntry(version) }))
      );
      const checker = makeChecker(fetchMock);
      expect(await checker.checkOnce()).toEqual({
        status: "up-to-date",
        checkedAt: FIXED_NOW.toISOString()
      });
    }
  });

  test("stable build stays quiet when releases.stable is null", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: null }))
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    expect(checker.getStatus()).toEqual({ status: "unavailable" });
  });

  test("stable build rejects a prerelease version placed in releases.stable", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("0.2.0-rc1") }))
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });

  test("stable build rejects an invalid version placed in releases.stable", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("nightly") }))
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });

  test("stable build ignores a newer prerelease when stable is null", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload({
          stable: null,
          prerelease: manifestEntry("0.2.0-rc1")
        })
      )
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });

  test("stable build ignores a newer prerelease when stable matches current", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload({
          stable: manifestEntry("0.1.0"),
          prerelease: manifestEntry("0.2.0-rc1")
        })
      )
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({
      status: "up-to-date",
      checkedAt: FIXED_NOW.toISOString()
    });
  });

  test("prerelease build picks the highest of stable and prerelease", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload({
          stable: manifestEntry("0.0.9"),
          prerelease: manifestEntry("0.1.0-rc10")
        })
      )
    );
    const checker = makeChecker(fetchMock, { version: "0.1.0-rc3" });
    expect(await checker.checkOnce()).toEqual({
      status: "available",
      latestVersion: "0.1.0-rc10",
      releaseUrl:
        "https://github.com/chronigram/chronigram/releases/tag/v0.1.0-rc10",
      checkedAt: FIXED_NOW.toISOString()
    });
    expect(calls[0]?.url).toBe(MANIFEST_URL);
  });

  test("prerelease build detects graduation when prerelease is null", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload({
          stable: manifestEntry("0.1.0"),
          prerelease: null
        })
      )
    );
    const checker = makeChecker(fetchMock, { version: "0.1.0-rc3" });
    const status = await checker.checkOnce();
    expect(status.status).toBe("available");
    if (status.status === "available") {
      expect(status.latestVersion).toBe("0.1.0");
    }
  });

  test("prerelease build detects graduation when stable is newer than prerelease", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload({
          stable: manifestEntry("0.1.0"),
          prerelease: manifestEntry("0.1.0-rc10")
        })
      )
    );
    const checker = makeChecker(fetchMock, { version: "0.1.0-rc3" });
    const status = await checker.checkOnce();
    expect(status.status).toBe("available");
    if (status.status === "available") {
      expect(status.latestVersion).toBe("0.1.0");
    }
  });

  test("prerelease build reports up-to-date when it is already highest", async () => {
    for (const version of ["0.1.0-rc2", "0.1.0-rc3"]) {
      const { fetchMock } = mockFetch(() =>
        manifestResponse(
          manifestPayload({
            stable: null,
            prerelease: manifestEntry(version)
          })
        )
      );
      const checker = makeChecker(fetchMock, { version: "0.1.0-rc3" });
      expect(await checker.checkOnce()).toEqual({
        status: "up-to-date",
        checkedAt: FIXED_NOW.toISOString()
      });
    }
  });

  test("ignores unknown top-level keys in the manifest", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse(
        manifestPayload(
          { stable: manifestEntry("0.1.1") },
          { notices: [{ id: "n1" }] }
        )
      )
    );
    const checker = makeChecker(fetchMock);
    const status = await checker.checkOnce();
    expect(status.status).toBe("available");
    if (status.status === "available") {
      expect(status.latestVersion).toBe("0.1.1");
    }
  });

  test("rejects a wrong schemaVersion without losing last-known-good status", async () => {
    const wrongVersion = {
      ...manifestPayload({ stable: manifestEntry("0.1.2") }),
      schemaVersion: 2
    };
    const { fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") })),
      manifestResponse(wrongVersion)
    ]);
    const checker = makeChecker(fetchMock);
    const available = await checker.checkOnce();
    expect(available.status).toBe("available");
    expect(await checker.checkOnce()).toEqual(available);
    expect(checker.getStatus()).toEqual(available);
  });

  test("a wrong schemaVersion from scratch stays unavailable", async () => {
    const { fetchMock } = mockFetch(() =>
      manifestResponse({
        ...manifestPayload({ stable: manifestEntry("9.9.9") }),
        schemaVersion: 999
      })
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });
});

describe("request headers and ETag caching", () => {
  test("sends manifest headers with the normalized current version", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, { version: "v0.1.0" });
    await checker.checkOnce();
    expect(calls[0]?.headers["User-Agent"]).toBe("chronigram/0.1.0");
    expect(calls[0]?.headers["Accept"]).toBe("application/json");
    expect(calls[0]?.headers["X-GitHub-Api-Version"]).toBeUndefined();
    expect(calls[0]?.headers["If-None-Match"]).toBeUndefined();
  });

  test("sends If-None-Match after caching an ETag and 304 refreshes checkedAt", async () => {
    let currentNow = FIXED_NOW;
    const { calls, fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }), {
        headers: { ETag: '"v1"' }
      }),
      new Response(null, { status: 304 })
    ]);
    const checker = makeChecker(fetchMock, { now: () => currentNow });
    expect(await checker.checkOnce()).toEqual({
      status: "available",
      latestVersion: "0.1.1",
      releaseUrl:
        "https://github.com/chronigram/chronigram/releases/tag/v0.1.1",
      checkedAt: FIXED_NOW.toISOString()
    });

    currentNow = new Date("2026-01-01T06:00:00.000Z");
    expect(await checker.checkOnce()).toEqual({
      status: "available",
      latestVersion: "0.1.1",
      releaseUrl:
        "https://github.com/chronigram/chronigram/releases/tag/v0.1.1",
      checkedAt: "2026-01-01T06:00:00.000Z"
    });
    expect(calls[1]?.headers["If-None-Match"]).toBe('"v1"');
  });

  test("a later 200 without ETag clears the cached ETag", async () => {
    const { calls, fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }), {
        headers: { ETag: '"v1"' }
      }),
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") })),
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }))
    ]);
    const checker = makeChecker(fetchMock);
    await checker.checkOnce();
    await checker.checkOnce();
    expect(calls[1]?.headers["If-None-Match"]).toBe('"v1"');
    await checker.checkOnce();
    expect(calls[2]?.headers["If-None-Match"]).toBeUndefined();
  });

  test("does not send If-None-Match while status is still unavailable", async () => {
    const { calls, fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: null }), {
        headers: { ETag: '"empty-etag"' }
      }),
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }))
    ]);
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    const status = await checker.checkOnce();
    expect(status.status).toBe("available");
    expect(calls[1]?.headers["If-None-Match"]).toBeUndefined();
  });

  test("a bare 304 without prior status stays unavailable without throwing", async () => {
    const { fetchMock } = mockFetch(() => new Response(null, { status: 304 }));
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });
});

describe("failure retention", () => {
  test("keeps the last known good status on 5xx, network, and JSON errors", async () => {
    let currentNow = FIXED_NOW;
    const { calls, fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }), {
        headers: { ETag: '"v1"' }
      }),
      new Response("boom", { status: 500 }),
      new Error("network down"),
      new Response("{not json", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" }
      })
    ]);
    const checker = makeChecker(fetchMock, { now: () => currentNow });
    const available = await checker.checkOnce();
    expect(available.status).toBe("available");

    currentNow = new Date("2026-01-02T00:00:00.000Z");
    expect(await checker.checkOnce()).toEqual(available);
    expect(calls[1]?.headers["If-None-Match"]).toBe('"v1"');
    expect(await checker.checkOnce()).toEqual(available);
    expect(await checker.checkOnce()).toEqual(available);
    expect(checker.getStatus()).toEqual(available);
  });

  test("keeps the last known good status on rate limit responses", async () => {
    const { fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") })),
      new Response("rate limited", {
        status: 403,
        headers: { "Retry-After": "3600" }
      }),
      new Response("rate limited", {
        status: 429,
        headers: { "Retry-After": "3600" }
      })
    ]);
    const checker = makeChecker(fetchMock);
    const available = await checker.checkOnce();
    expect(await checker.checkOnce()).toEqual(available);
    expect(await checker.checkOnce()).toEqual(available);
  });

  test("404 keeps unavailable cleanly without throwing", async () => {
    const { fetchMock } = mockFetch(
      () => new Response("not found", { status: 404 })
    );
    const checker = makeChecker(fetchMock);
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    expect(checker.getStatus()).toEqual({ status: "unavailable" });
  });

  test("404 preserves a previously available status", async () => {
    const { fetchMock } = queuedFetch([
      manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") })),
      new Response("not found", { status: 404 })
    ]);
    const checker = makeChecker(fetchMock);
    const available = await checker.checkOnce();
    expect(await checker.checkOnce()).toEqual(available);
  });

  test("malformed payload shapes keep unavailable without throwing", async () => {
    const empty = mockFetch(() => manifestResponse({}));
    expect(await makeChecker(empty.fetchMock).checkOnce()).toEqual({
      status: "unavailable"
    });

    const missingUrl = mockFetch(() =>
      manifestResponse({
        schemaVersion: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        releases: {
          stable: { version: "0.1.1", publishedAt: "2026-01-01T00:00:00.000Z" },
          prerelease: null
        }
      })
    );
    const checker = makeChecker(missingUrl.fetchMock, {
      version: "0.1.0-rc1"
    });
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
  });

  test("request timeout settles as unavailable instead of hanging", async () => {
    let aborted = false;
    const { fetchMock } = mockFetch(
      (_index, call) =>
        new Promise<Response>((_resolve, reject) => {
          call.signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(
                new DOMException("The operation was aborted", "AbortError")
              );
            },
            { once: true }
          );
        })
    );
    const checker = makeChecker(fetchMock, { timeoutMs: 10 });
    expect(await checker.checkOnce()).toEqual({ status: "unavailable" });
    expect(aborted).toBe(true);
  });

  test("sanitizes non-GitHub and non-HTTPS release urls to null", async () => {
    const cases: Array<Record<string, unknown>> = [
      {
        releaseUrl:
          "http://github.com/chronigram/chronigram/releases/tag/v0.1.1"
      },
      { releaseUrl: "https://evil.example/releases/v0.1.1" },
      {
        releaseUrl:
          "https://github.com:8443/chronigram/chronigram/releases/tag/v0.1.1"
      },
      {
        releaseUrl: "https://github.com/other/repo/releases/tag/v0.1.1"
      },
      { releaseUrl: "not a url" },
      { releaseUrl: "" }
    ];
    for (const overrides of cases) {
      const { fetchMock } = mockFetch(() =>
        manifestResponse(
          manifestPayload({ stable: manifestEntry("0.1.1", overrides) })
        )
      );
      const checker = makeChecker(fetchMock);
      expect(await checker.checkOnce()).toEqual({
        status: "available",
        latestVersion: "0.1.1",
        releaseUrl: null,
        checkedAt: FIXED_NOW.toISOString()
      });
    }
  });
});

describe("polling lifecycle", () => {
  test("runs the first check after the initial delay, not immediately", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 25,
      intervalMs: 60_000
    });
    const stop = checker.start();
    try {
      expect(calls).toHaveLength(0);
      await waitFor(() => calls.length >= 1);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("dev checker start schedules nothing and stop is a no-op", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: manifestEntry("9.9.9") }))
    );
    const checker = makeChecker(fetchMock, {
      version: "dev",
      initialDelayMs: 1,
      intervalMs: 10
    });
    const stop = checker.start();
    try {
      await sleep(30);
      expect(calls).toHaveLength(0);
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
    } finally {
      stop();
    }
  });

  test("retries initial failures with backoff before settling on the interval", async () => {
    const { calls, fetchMock } = mockFetch(
      () => new Response("boom", { status: 500 })
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [40, 80],
      intervalMs: 300
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 4);
      const firstGap = recordedAt(calls, 1) - recordedAt(calls, 0);
      const secondGap = recordedAt(calls, 2) - recordedAt(calls, 1);
      const settledGap = recordedAt(calls, 3) - recordedAt(calls, 2);
      // Lower bounds only: timers do not fire early, upper bounds flake under load.
      expect(firstGap).toBeGreaterThanOrEqual(20);
      expect(secondGap).toBeGreaterThanOrEqual(40);
      expect(settledGap).toBeGreaterThanOrEqual(150);
    } finally {
      stop();
    }
  });

  test("a successful check resets to the steady interval", async () => {
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? new Response("boom", { status: 500 })
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [10],
      intervalMs: 120
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 3);
      const settledGap = recordedAt(calls, 2) - recordedAt(calls, 1);
      expect(settledGap).toBeGreaterThanOrEqual(60);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("404 polls on the steady interval instead of failure backoff", async () => {
    const { calls, fetchMock } = mockFetch(
      () => new Response("not found", { status: 404 })
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [5_000],
      intervalMs: 25
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 2, 1_000);
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
    } finally {
      stop();
    }
  });

  test("a 200 with no eligible candidate polls on the steady interval", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(manifestPayload({ stable: null }))
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [5_000],
      intervalMs: 25
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 2, 1_000);
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
    } finally {
      stop();
    }
  });

  test("Retry-After on 403 extends the next poll beyond the retry delay", async () => {
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? new Response("rate limited", {
            status: 403,
            headers: { "Retry-After": "3600" }
          })
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [5],
      intervalMs: 60
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 2);
      const gap = recordedAt(calls, 1) - recordedAt(calls, 0);
      expect(gap).toBeGreaterThanOrEqual(40);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("Retry-After on 429 extends the next poll beyond the retry delay", async () => {
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? new Response("rate limited", {
            status: 429,
            headers: { "Retry-After": "3600" }
          })
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [5],
      intervalMs: 60
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 2);
      const gap = recordedAt(calls, 1) - recordedAt(calls, 0);
      expect(gap).toBeGreaterThanOrEqual(40);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("Retry-After on 503 extends the next poll beyond the retry delay", async () => {
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? new Response("unavailable", {
            status: 503,
            headers: { "Retry-After": "3600" }
          })
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [5],
      intervalMs: 60
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 2);
      const gap = recordedAt(calls, 1) - recordedAt(calls, 0);
      expect(gap).toBeGreaterThanOrEqual(40);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("whitespace-only Retry-After falls through to the retry delay", async () => {
    const fakeHeaders = {
      get: (name: string) =>
        name.toLowerCase() === "retry-after" ? "   " : null
    };
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? ({
            status: 403,
            ok: false,
            headers: fakeHeaders,
            json: async () => ({})
          } as unknown as Response)
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [10],
      intervalMs: 3_000
    });
    const stop = checker.start();
    try {
      // Deadline proves the gap stayed well below the 3s interval.
      await waitFor(() => calls.length >= 2, 1_000);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("trimmed Retry-After delta seconds schedules between retry and interval", async () => {
    const fakeHeaders = {
      get: (name: string) =>
        name.toLowerCase() === "retry-after" ? " 1 " : null
    };
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? ({
            status: 429,
            ok: false,
            headers: fakeHeaders,
            json: async () => ({})
          } as unknown as Response)
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [10],
      intervalMs: 3_000
    });
    const stop = checker.start();
    try {
      // Deadline proves the gap stayed well below the 3s interval clamp.
      await waitFor(() => calls.length >= 2, 2_000);
      const gap = recordedAt(calls, 1) - recordedAt(calls, 0);
      expect(gap).toBeGreaterThanOrEqual(500);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("Retry-After HTTP-date schedules between retry and interval", async () => {
    const retryAfterDate = new Date(FIXED_NOW.getTime() + 1_000).toUTCString();
    const { calls, fetchMock } = mockFetch(index =>
      index === 0
        ? new Response("rate limited", {
            status: 403,
            headers: { "Retry-After": retryAfterDate }
          })
        : manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [10],
      intervalMs: 3_000
    });
    const stop = checker.start();
    try {
      // Deadline proves the gap stayed well below the 3s interval clamp.
      await waitFor(() => calls.length >= 2, 2_000);
      const gap = recordedAt(calls, 1) - recordedAt(calls, 0);
      expect(gap).toBeGreaterThanOrEqual(500);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stop();
    }
  });

  test("stop cancels a pending poll", async () => {
    const { calls, fetchMock } = mockFetch(() =>
      manifestResponse(UP_TO_DATE_PAYLOAD)
    );
    const checker = makeChecker(fetchMock, { initialDelayMs: 20 });
    const stop = checker.start();
    stop();
    await sleep(50);
    expect(calls).toHaveLength(0);
  });

  test("stop aborts an in-flight request and schedules no retry", async () => {
    let aborted = false;
    const { calls, fetchMock } = mockFetch(
      (_index, call) =>
        new Promise<Response>((_resolve, reject) => {
          call.signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(
                new DOMException("The operation was aborted", "AbortError")
              );
            },
            { once: true }
          );
        })
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      retryDelaysMs: [1],
      intervalMs: 10
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 1);
      stop();
      await waitFor(() => aborted);
      await sleep(40);
      expect(calls).toHaveLength(1);
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
    } finally {
      stop();
    }
  });

  test("a second start replaces the first run and its stop handle cannot cancel the new run", async () => {
    const firstFetchGate: {
      resolve: ((response: Response) => void) | null;
    } = { resolve: null };
    const { calls, fetchMock } = mockFetch(index => {
      if (index === 0) {
        return new Promise<Response>(resolve => {
          firstFetchGate.resolve = resolve;
        });
      }
      return manifestResponse(UP_TO_DATE_PAYLOAD);
    });
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 5,
      retryDelaysMs: [5],
      intervalMs: 30
    });
    const stopFirst = checker.start();
    let stopSecond: (() => void) | null = null;
    try {
      await waitFor(() => calls.length >= 1);
      stopSecond = checker.start();
      stopFirst();
      const resolveFirst = firstFetchGate.resolve;
      if (!resolveFirst) {
        throw new Error("first fetch never started");
      }
      resolveFirst(
        manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }))
      );
      await waitFor(() => calls.length >= 4);
      expect(calls[0]?.signal?.aborted).toBe(true);
      expect(calls[1]?.signal?.aborted).toBe(false);
      expect(checker.getStatus().status).toBe("up-to-date");
      stopSecond?.();
      const callsAfterStop = calls.length;
      await sleep(80);
      expect(calls).toHaveLength(callsAfterStop);
      expect(checker.getStatus().status).toBe("up-to-date");
    } finally {
      stopFirst();
      stopSecond?.();
    }
  });

  test("stop during an in-flight fetch does not mutate status when the fetch later resolves", async () => {
    const fetchGate: {
      resolve: ((response: Response) => void) | null;
    } = { resolve: null };
    const { calls, fetchMock } = mockFetch(
      () =>
        new Promise<Response>(resolve => {
          fetchGate.resolve = resolve;
        })
    );
    const checker = makeChecker(fetchMock, {
      initialDelayMs: 1,
      intervalMs: 10
    });
    const stop = checker.start();
    try {
      await waitFor(() => calls.length >= 1);
      stop();
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
      const resolve = fetchGate.resolve;
      if (!resolve) {
        throw new Error("fetch never started");
      }
      resolve(
        manifestResponse(manifestPayload({ stable: manifestEntry("0.1.1") }))
      );
      await sleep(50);
      expect(checker.getStatus()).toEqual({ status: "unavailable" });
      expect(calls).toHaveLength(1);
    } finally {
      stop();
    }
  });

  test("stop during in-flight JSON decoding does not mutate status or etag", async () => {
    let currentNow = FIXED_NOW;
    const jsonGate: {
      resolve: ((payload: unknown) => void) | null;
    } = { resolve: null };
    let jsonStarted = false;
    const { calls, fetchMock } = mockFetch(index => {
      if (index === 0) {
        return manifestResponse(
          manifestPayload({ stable: manifestEntry("0.1.1") }),
          { headers: { ETag: '"v1"' } }
        );
      }
      if (index === 1) {
        const gated = {
          status: 200,
          ok: true,
          headers: new Headers({ ETag: '"late-etag"' }),
          json: () => {
            jsonStarted = true;
            return new Promise<unknown>(resolve => {
              jsonGate.resolve = resolve;
            });
          }
        };
        return gated as unknown as Response;
      }
      return manifestResponse(
        manifestPayload({ stable: manifestEntry("0.1.1") })
      );
    });
    const checker = makeChecker(fetchMock, {
      now: () => currentNow,
      initialDelayMs: 1,
      intervalMs: 10
    });
    const available = await checker.checkOnce();
    expect(available.status).toBe("available");
    const stop = checker.start();
    try {
      await waitFor(() => jsonStarted);
      stop();
      currentNow = new Date("2026-01-02T00:00:00.000Z");
      const resolve = jsonGate.resolve;
      if (!resolve) {
        throw new Error("json decode never started");
      }
      resolve(manifestPayload({ stable: manifestEntry("0.1.2") }));
      await sleep(50);
      expect(checker.getStatus()).toEqual(available);
      expect(calls).toHaveLength(2);
      await checker.checkOnce();
      expect(calls[2]?.headers["If-None-Match"]).toBe('"v1"');
    } finally {
      stop();
    }
  });
});

describe("module singleton", () => {
  test("returns unavailable before start and supports replacement cleanup", () => {
    expect(getUpdateStatus()).toEqual({ status: "unavailable" });
    const stopFirst = startUpdateChecker();
    try {
      expect(getUpdateStatus()).toEqual({ status: "unavailable" });
      const stopSecond = startUpdateChecker();
      try {
        expect(getUpdateStatus()).toEqual({ status: "unavailable" });
      } finally {
        stopSecond();
      }
    } finally {
      stopFirst();
    }
    expect(getUpdateStatus()).toEqual({ status: "unavailable" });
  });
});
