import { describe, expect, test } from "bun:test";

import { defineCollector, runCollector } from "./types";

describe("defineCollector", () => {
  test("caches by TTL and bypasses it on forceRefresh", async () => {
    let calls = 0;
    const collector = defineCollector<number>({
      key: "host",
      ttlMs: 60_000,
      collect: () => {
        calls += 1;
        return calls;
      }
    });

    expect(await collector.collect({ forceRefresh: false })).toBe(1);
    expect(await collector.collect({ forceRefresh: false })).toBe(1);
    expect(calls).toBe(1);

    expect(await collector.collect({ forceRefresh: true })).toBe(2);
    expect(await collector.collect({ forceRefresh: false })).toBe(2);
    expect(calls).toBe(2);
  });

  test("expires cached values after the TTL", async () => {
    let calls = 0;
    const collector = defineCollector<number>({
      key: "host",
      ttlMs: 5,
      collect: () => {
        calls += 1;
        return calls;
      }
    });

    expect(await collector.collect({ forceRefresh: false })).toBe(1);
    await Bun.sleep(20);
    expect(await collector.collect({ forceRefresh: false })).toBe(2);
  });

  test("single-flights concurrent collection", async () => {
    let calls = 0;
    let release!: (value: number) => void;
    const collector = defineCollector<number>({
      key: "process",
      ttlMs: 0,
      collect: () => {
        calls += 1;
        return new Promise<number>(resolve => {
          release = resolve;
        });
      }
    });

    const first = collector.collect({ forceRefresh: false });
    const second = collector.collect({ forceRefresh: false });
    expect(calls).toBe(1);

    release(7);
    await expect(first).resolves.toBe(7);
    await expect(second).resolves.toBe(7);
    expect(calls).toBe(1);
  });

  test("does not cache ttlMs: 0 collectors", async () => {
    let calls = 0;
    const collector = defineCollector<number>({
      key: "storage",
      ttlMs: 0,
      collect: () => {
        calls += 1;
        return calls;
      }
    });

    expect(await collector.collect({ forceRefresh: false })).toBe(1);
    expect(await collector.collect({ forceRefresh: false })).toBe(2);
  });

  test("does not coalesce forceRefresh onto a non-force in-flight pass", async () => {
    let calls = 0;
    let releaseNormal!: (value: string) => void;
    const collector = defineCollector<string>({
      key: "storage",
      ttlMs: 0,
      collect: ctx => {
        calls += 1;
        if (ctx.forceRefresh) return "fresh";
        return new Promise<string>(resolve => {
          releaseNormal = resolve;
        });
      }
    });

    const normal = collector.collect({ forceRefresh: false });
    const force = collector.collect({ forceRefresh: true });

    await expect(force).resolves.toBe("fresh");
    expect(calls).toBe(2);

    releaseNormal("cached");
    await expect(normal).resolves.toBe("cached");
  });

  test("single-flights concurrent forceRefresh passes", async () => {
    let calls = 0;
    let release!: (value: number) => void;
    const collector = defineCollector<number>({
      key: "storage",
      ttlMs: 0,
      collect: () => {
        calls += 1;
        return new Promise<number>(resolve => {
          release = resolve;
        });
      }
    });

    const first = collector.collect({ forceRefresh: true });
    const second = collector.collect({ forceRefresh: true });
    expect(calls).toBe(1);

    release(9);
    await expect(first).resolves.toBe(9);
    await expect(second).resolves.toBe(9);
  });

  test("shares an in-flight forceRefresh pass with normal reads", async () => {
    let calls = 0;
    let release!: (value: number) => void;
    const collector = defineCollector<number>({
      key: "storage",
      ttlMs: 0,
      collect: () => {
        calls += 1;
        return new Promise<number>(resolve => {
          release = resolve;
        });
      }
    });

    const force = collector.collect({ forceRefresh: true });
    const normal = collector.collect({ forceRefresh: false });
    expect(calls).toBe(1);

    release(5);
    await expect(force).resolves.toBe(5);
    await expect(normal).resolves.toBe(5);
  });

  test("does not let a late normal result overwrite a force cache entry", async () => {
    let releaseNormal!: () => void;
    const collector = defineCollector<string>({
      key: "host",
      ttlMs: 60_000,
      collect: ctx => {
        if (ctx.forceRefresh) return "fresh";
        return new Promise<string>(resolve => {
          releaseNormal = () => resolve("stale");
        });
      }
    });

    const normal = collector.collect({ forceRefresh: false });
    await expect(collector.collect({ forceRefresh: true })).resolves.toBe(
      "fresh"
    );

    releaseNormal();
    await expect(normal).resolves.toBe("stale");
    await expect(collector.collect({ forceRefresh: false })).resolves.toBe(
      "fresh"
    );
  });
});

describe("runCollector", () => {
  test("isolates a throwing collector as null", async () => {
    const collector = defineCollector<number>({
      key: "process",
      ttlMs: 0,
      collect: () => {
        throw new Error("boom");
      }
    });

    await expect(
      runCollector(collector, { forceRefresh: false })
    ).resolves.toBeNull();
  });

  test("passes through successful values", async () => {
    const collector = defineCollector<number>({
      key: "process",
      ttlMs: 0,
      collect: () => 42
    });

    await expect(
      runCollector(collector, { forceRefresh: false })
    ).resolves.toBe(42);
  });
});
