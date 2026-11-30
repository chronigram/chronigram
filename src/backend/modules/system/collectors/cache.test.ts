import { describe, expect, test } from "bun:test";

import { createTtlCache } from "./cache";

describe("createTtlCache", () => {
  test("serves a live entry without running the loader again", async () => {
    let loads = 0;
    const cache = createTtlCache<number>({ ttlMs: 60_000 });

    expect(await cache.read(false, () => (loads += 1))).toBe(1);
    expect(await cache.read(false, () => (loads += 1))).toBe(1);
    expect(loads).toBe(1);
  });

  test("expires entries and never caches ttlMs: 0", async () => {
    let loads = 0;
    const expiring = createTtlCache<number>({ ttlMs: 5 });
    expect(await expiring.read(false, () => (loads += 1))).toBe(1);
    await Bun.sleep(20);
    expect(await expiring.read(false, () => (loads += 1))).toBe(2);

    let uncached = 0;
    const disabled = createTtlCache<number>({ ttlMs: 0 });
    expect(await disabled.read(false, () => (uncached += 1))).toBe(1);
    expect(await disabled.read(false, () => (uncached += 1))).toBe(2);
  });

  test("bypasses a live entry on a forced read", async () => {
    let loads = 0;
    const cache = createTtlCache<number>({ ttlMs: 60_000 });

    expect(await cache.read(false, () => (loads += 1))).toBe(1);
    expect(await cache.read(true, () => (loads += 1))).toBe(2);
    expect(await cache.read(false, () => (loads += 1))).toBe(2);
  });

  test("single-flights concurrent passes", async () => {
    let loads = 0;
    let release!: (value: number) => void;
    const cache = createTtlCache<number>({ ttlMs: 0 });
    const load = () => {
      loads += 1;
      return new Promise<number>(resolve => {
        release = resolve;
      });
    };

    const first = cache.read(false, load);
    const second = cache.read(false, load);
    expect(loads).toBe(1);

    release(7);
    await expect(first).resolves.toBe(7);
    await expect(second).resolves.toBe(7);
    expect(loads).toBe(1);
  });

  test("starts an isolated pass for a forced read by default", async () => {
    let loads = 0;
    let releaseNormal!: (value: string) => void;
    const cache = createTtlCache<string>({ ttlMs: 0 });

    const normal = cache.read(false, () => {
      loads += 1;
      return new Promise<string>(resolve => {
        releaseNormal = resolve;
      });
    });
    const forced = cache.read(true, () => {
      loads += 1;
      return Promise.resolve("fresh");
    });

    await expect(forced).resolves.toBe("fresh");
    expect(loads).toBe(2);

    releaseNormal("stale");
    await expect(normal).resolves.toBe("stale");
  });

  test("joins a running pass when joinForce is set", async () => {
    let loads = 0;
    let release!: (value: string) => void;
    const cache = createTtlCache<string>({ ttlMs: 0, joinForce: true });

    const normal = cache.read(false, () => {
      loads += 1;
      return new Promise<string>(resolve => {
        release = resolve;
      });
    });
    const forced = cache.read(true, () => {
      loads += 1;
      return Promise.resolve("second");
    });

    release("single");
    await expect(normal).resolves.toBe("single");
    await expect(forced).resolves.toBe("single");
    expect(loads).toBe(1);
  });

  test("does not let a late normal pass overwrite a newer forced result", async () => {
    let releaseNormal!: (value: string) => void;
    const cache = createTtlCache<string>({ ttlMs: 60_000 });

    const normal = cache.read(false, () => {
      return new Promise<string>(resolve => {
        releaseNormal = resolve;
      });
    });
    await expect(cache.read(true, () => "fresh")).resolves.toBe("fresh");

    releaseNormal("stale");
    await expect(normal).resolves.toBe("stale");
    expect(await cache.read(false, () => "reloaded")).toBe("fresh");
  });

  test("reset drops the cached entry", async () => {
    let loads = 0;
    const cache = createTtlCache<number>({ ttlMs: 60_000 });

    expect(await cache.read(false, () => (loads += 1))).toBe(1);
    cache.reset();
    expect(await cache.read(false, () => (loads += 1))).toBe(2);
  });
});
