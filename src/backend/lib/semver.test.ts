import { describe, expect, test } from "bun:test";

import { compareSemver, parseSemver } from "./semver";

function parseOrThrow(value: string) {
  const parsed = parseSemver(value);
  if (!parsed) {
    throw new Error(`expected valid semver: ${value}`);
  }
  return parsed;
}

function expectChain(chain: readonly string[]): void {
  let previous: string | null = null;
  for (const version of chain) {
    const parsed = parseOrThrow(version);
    expect(compareSemver(parsed, parsed)).toBe(0);
    if (previous !== null) {
      const previousParsed = parseOrThrow(previous);
      expect(compareSemver(previousParsed, parsed)).toBe(-1);
      expect(compareSemver(parsed, previousParsed)).toBe(1);
    }
    previous = version;
  }
}

describe("parseSemver", () => {
  test("parses stable versions with an empty prerelease list", () => {
    expect(parseSemver("0.1.0")).toEqual({
      raw: "0.1.0",
      major: 0,
      minor: 1,
      patch: 0,
      prerelease: []
    });
    expect(parseSemver("10.20.30")).toEqual({
      raw: "10.20.30",
      major: 10,
      minor: 20,
      patch: 30,
      prerelease: []
    });
  });

  test("strips a leading v, trims whitespace, and ignores build metadata", () => {
    expect(parseSemver("v0.1.0-rc3")).toEqual({
      raw: "0.1.0-rc3",
      major: 0,
      minor: 1,
      patch: 0,
      prerelease: ["rc3"]
    });
    expect(parseSemver(" 0.2.0 ")).toEqual({
      raw: "0.2.0",
      major: 0,
      minor: 2,
      patch: 0,
      prerelease: []
    });
    expect(parseSemver("v0.1.0-rc3+build.5")).toEqual({
      raw: "0.1.0-rc3",
      major: 0,
      minor: 1,
      patch: 0,
      prerelease: ["rc3"]
    });
    expect(parseSemver("0.1.0+build1")?.raw).toBe("0.1.0");
  });

  test("splits dot-separated prerelease identifiers", () => {
    expect(parseSemver("1.0.0-alpha.1")?.prerelease).toEqual(["alpha", "1"]);
    expect(parseSemver("1.0.0-rc.2")?.prerelease).toEqual(["rc", "2"]);
  });

  test("rejects dev and malformed versions", () => {
    const invalid = [
      "dev",
      "",
      "   ",
      "v",
      "0.1",
      "1.0.0.0",
      "01.2.3",
      "0.1.0-",
      "0.1.0-rc..1",
      "0.1.0+",
      "not-a-version",
      "-1.0.0"
    ];
    for (const value of invalid) {
      expect(parseSemver(value)).toBeNull();
    }
  });
});

describe("compareSemver", () => {
  test("orders rc releases numerically, then stable, then later releases", () => {
    expectChain([
      "0.1.0-rc3",
      "0.1.0-rc4",
      "0.1.0-rc10",
      "0.1.0",
      "0.1.1",
      "0.2.0-rc1",
      "0.2.0"
    ]);
  });

  test("does not order rc3 above rc10 like strict lexicographic SemVer", () => {
    expect(
      compareSemver(parseOrThrow("0.1.0-rc3"), parseOrThrow("0.1.0-rc10"))
    ).toBe(-1);
    expect(
      compareSemver(parseOrThrow("0.1.0-rc10"), parseOrThrow("0.1.0-rc3"))
    ).toBe(1);
  });

  test("preserves standard SemVer prerelease precedence", () => {
    expectChain([
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0"
    ]);
  });

  test("ignores build metadata when comparing", () => {
    expect(
      compareSemver(
        parseOrThrow("0.1.0+build.1"),
        parseOrThrow("0.1.0+build.2")
      )
    ).toBe(0);
  });

  test("orders a longer prerelease above a matching prefix", () => {
    expect(
      compareSemver(parseOrThrow("1.0.0-alpha"), parseOrThrow("1.0.0-alpha.1"))
    ).toBe(-1);
  });
});
