import { describe, expect, test } from "bun:test";

import {
  computeCpuUsagePercent,
  parseCgroupMemory,
  parseOsRelease,
  parseProcMeminfo,
  resetCpuSamplerForTest,
  sampleCpuUsage
} from "./host";

describe("parseOsRelease", () => {
  test("reads and unquotes PRETTY_NAME", () => {
    const content = [
      'NAME="Fedora Linux"',
      'PRETTY_NAME="Fedora Linux 44 (Server Edition)"',
      "ID=fedora"
    ].join("\n");
    expect(parseOsRelease(content)).toBe("Fedora Linux 44 (Server Edition)");
  });

  test("accepts unquoted values and ignores missing or empty ones", () => {
    expect(parseOsRelease("PRETTY_NAME=Alpine Linux v3.21")).toBe(
      "Alpine Linux v3.21"
    );
    expect(parseOsRelease("PRETTY_NAME='Alpine Linux v3.21'")).toBe(
      "Alpine Linux v3.21"
    );
    expect(parseOsRelease(`PRETTY_NAME='Fedora "Server" Edition'`)).toBe(
      'Fedora "Server" Edition'
    );
    expect(parseOsRelease('PRETTY_NAME=""')).toBeNull();
    expect(parseOsRelease("NAME=Debian")).toBeNull();
  });
});

describe("parseProcMeminfo", () => {
  test("converts kB values to bytes", () => {
    const content = [
      "MemTotal:       16384000 kB",
      "MemFree:         1024000 kB",
      "MemAvailable:    8192000 kB"
    ].join("\n");

    expect(parseProcMeminfo(content)).toEqual({
      totalBytes: 16_384_000 * 1024,
      availableBytes: 8_192_000 * 1024
    });
  });

  test("returns null when MemAvailable is absent", () => {
    expect(parseProcMeminfo("MemTotal: 1000 kB")).toBeNull();
  });
});

describe("parseCgroupMemory", () => {
  test("reports the capped limit and subtracts inactive_file", () => {
    expect(
      parseCgroupMemory({
        max: "1073741824\n",
        current: "402653184",
        stat: "anon 300000000\ninactive_file 134217728\nactive_file 1000"
      })
    ).toEqual({
      totalBytes: 1_073_741_824,
      usedBytes: 268_435_456,
      availableBytes: 805_306_368,
      source: "cgroup"
    });
  });

  test("treats memory.max=max as uncapped", () => {
    expect(parseCgroupMemory({ max: "max", current: "1024" })).toBeNull();
  });

  test("allows zero current usage and clamps stale inactive_file", () => {
    expect(
      parseCgroupMemory({
        max: "1024",
        current: "0",
        stat: "inactive_file 999"
      })
    ).toMatchObject({ usedBytes: 0, availableBytes: 1024 });

    expect(
      parseCgroupMemory({
        max: "1024",
        current: "100",
        stat: "inactive_file 999"
      })
    ).toMatchObject({ usedBytes: 0, availableBytes: 1024 });
  });

  test("returns null for unreadable inputs", () => {
    expect(parseCgroupMemory({ max: null, current: "10" })).toBeNull();
    expect(parseCgroupMemory({ max: "1024", current: null })).toBeNull();
  });

  test("rejects empty, non-integer, and out-of-range values", () => {
    expect(parseCgroupMemory({ max: "1024", current: "" })).toBeNull();
    expect(parseCgroupMemory({ max: "1024", current: "  \n" })).toBeNull();
    expect(parseCgroupMemory({ max: "", current: "10" })).toBeNull();
    expect(parseCgroupMemory({ max: "1024", current: "12.5" })).toBeNull();
    expect(parseCgroupMemory({ max: "12.5", current: "10" })).toBeNull();
    expect(parseCgroupMemory({ max: "1024", current: "-1" })).toBeNull();
    expect(parseCgroupMemory({ max: "0", current: "10" })).toBeNull();
  });
});

describe("computeCpuUsagePercent", () => {
  test("computes a rounded delta percentage", () => {
    expect(
      computeCpuUsagePercent(
        { total: 1000, idle: 800 },
        { total: 1100, idle: 850 }
      )
    ).toBe(50);
  });

  test("clamps deltas to 0..100", () => {
    expect(
      computeCpuUsagePercent(
        { total: 1000, idle: 800 },
        { total: 1100, idle: 750 }
      )
    ).toBe(100);

    expect(
      computeCpuUsagePercent(
        { total: 1000, idle: 800 },
        { total: 1100, idle: 950 }
      )
    ).toBe(0);
  });

  test("returns null when no ticks elapsed", () => {
    expect(
      computeCpuUsagePercent(
        { total: 1000, idle: 800 },
        { total: 1000, idle: 800 }
      )
    ).toBeNull();
  });
});

describe("sampleCpuUsage", () => {
  test("seeds a baseline, guards sub-500ms reads, and keeps the last value", () => {
    resetCpuSamplerForTest();
    const t0 = 1000;

    expect(
      sampleCpuUsage(t0, { total: 1000, idle: 800, timestampMs: t0 })
    ).toBeNull();

    expect(
      sampleCpuUsage(t0 + 100, {
        total: 1100,
        idle: 850,
        timestampMs: t0 + 100
      })
    ).toBeNull();

    expect(
      sampleCpuUsage(t0 + 600, {
        total: 1200,
        idle: 900,
        timestampMs: t0 + 600
      })
    ).toBe(50);

    expect(
      sampleCpuUsage(t0 + 700, {
        total: 2200,
        idle: 1900,
        timestampMs: t0 + 700
      })
    ).toBe(50);
  });

  test("keeps the last reading when no ticks elapsed", () => {
    resetCpuSamplerForTest();
    const t0 = 1000;

    sampleCpuUsage(t0, { total: 1000, idle: 800, timestampMs: t0 });
    expect(
      sampleCpuUsage(t0 + 600, {
        total: 1200,
        idle: 900,
        timestampMs: t0 + 600
      })
    ).toBe(50);

    expect(
      sampleCpuUsage(t0 + 1200, {
        total: 1200,
        idle: 900,
        timestampMs: t0 + 1200
      })
    ).toBe(50);
  });
});
