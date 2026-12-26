import { describe, expect, test } from "bun:test";

import {
  buildPushCommand,
  buildUndoCommand,
  bumpVersion,
  formatSemver,
  isPrerelease,
  parseReleaseArgs,
  parseSemver,
  planChangelogUpdate,
  updatePackageJsonVersion
} from "./release";

describe("parseSemver and formatSemver", () => {
  test("parses valid stable versions", () => {
    expect(parseSemver("0.1.0")).toEqual({ major: 0, minor: 1, patch: 0 });
    expect(parseSemver("1.2.3")).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(parseSemver("10.20.30")).toEqual({
      major: 10,
      minor: 20,
      patch: 30
    });
  });

  test("parses valid rc and other prerelease versions", () => {
    expect(parseSemver("0.2.0-rc1")).toEqual({
      major: 0,
      minor: 2,
      patch: 0,
      prerelease: "rc1"
    });
    expect(parseSemver("0.2.0-rc12")).toEqual({
      major: 0,
      minor: 2,
      patch: 0,
      prerelease: "rc12"
    });
    expect(parseSemver("1.0.0-alpha.1")).toEqual({
      major: 1,
      minor: 0,
      patch: 0,
      prerelease: "alpha.1"
    });
  });

  test("rejects invalid semver strings and leading v", () => {
    expect(parseSemver("")).toBeNull();
    expect(parseSemver("v0.1.0")).toBeNull();
    expect(parseSemver("0.1")).toBeNull();
    expect(parseSemver("01.2.3")).toBeNull();
    expect(parseSemver("0.1.0-")).toBeNull();
    expect(parseSemver("0.1.0-rc..1")).toBeNull();
    expect(parseSemver("0.1.0+build1")).toBeNull();
    expect(parseSemver("not-a-version")).toBeNull();
  });

  test("formats stable and prerelease versions", () => {
    expect(formatSemver({ major: 0, minor: 1, patch: 0 })).toBe("0.1.0");
    expect(
      formatSemver({ major: 0, minor: 2, patch: 0, prerelease: "rc1" })
    ).toBe("0.2.0-rc1");
  });
});

describe("isPrerelease", () => {
  test("matches release.yml hyphen rule", () => {
    expect(isPrerelease("0.1.0")).toBe(false);
    expect(isPrerelease("v0.1.0")).toBe(false);
    expect(isPrerelease("0.2.0-rc1")).toBe(true);
    expect(isPrerelease("v0.2.0-rc1")).toBe(true);
    expect(isPrerelease("1.0.0-beta.2")).toBe(true);
  });
});

describe("bumpVersion", () => {
  test("bumps patch, minor, and major from stable", () => {
    expect(bumpVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(bumpVersion("0.1.9", "minor")).toBe("0.2.0");
    expect(bumpVersion("0.1.9", "major")).toBe("1.0.0");
  });

  test("bumps patch, minor, and major from a prerelease", () => {
    expect(bumpVersion("0.2.0-rc1", "patch")).toBe("0.2.1");
    expect(bumpVersion("0.2.0-rc1", "minor")).toBe("0.3.0");
    expect(bumpVersion("0.2.0-rc1", "major")).toBe("1.0.0");
  });

  test("bumps rc from stable using patch or minor base", () => {
    expect(bumpVersion("0.1.0", "rc", "patch")).toBe("0.1.1-rc1");
    expect(bumpVersion("0.1.0", "rc", "minor")).toBe("0.2.0-rc1");
    expect(bumpVersion("0.1.0", "rc")).toBe("0.1.1-rc1");
  });

  test("increments rc from existing -rcN prerelease", () => {
    expect(bumpVersion("0.2.0-rc1", "rc")).toBe("0.2.0-rc2");
    expect(bumpVersion("0.2.0-rc9", "rc")).toBe("0.2.0-rc10");
  });

  test("graduates prerelease to stable", () => {
    expect(bumpVersion("0.2.0-rc1", "graduate")).toBe("0.2.0");
    expect(bumpVersion("1.0.0-alpha.1", "graduate")).toBe("1.0.0");
  });

  test("throws when graduating a stable version", () => {
    expect(() => bumpVersion("0.1.0", "graduate")).toThrow(/not a pre-release/);
  });

  test("throws when incrementing rc on a non-rc prerelease", () => {
    expect(() => bumpVersion("0.2.0-alpha1", "rc")).toThrow(
      /non-rc pre-release/
    );
  });

  test("throws on invalid current version", () => {
    expect(() => bumpVersion("v0.1.0", "patch")).toThrow(/Invalid current/);
  });
});

describe("updatePackageJsonVersion", () => {
  test("replaces only the version value while preserving formatting and trailing newline", () => {
    const raw = `{
  "name": "chronigram",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "bun --hot cli.ts"
  }
}
`;
    const updated = updatePackageJsonVersion(raw, "0.2.0-rc1");
    expect(updated).toBe(`{
  "name": "chronigram",
  "version": "0.2.0-rc1",
  "private": true,
  "scripts": {
    "dev": "bun --hot cli.ts"
  }
}
`);
  });

  test("preserves absence of trailing newline", () => {
    const raw = '{\n  "name": "chronigram",\n  "version": "0.1.0"\n}';
    const updated = updatePackageJsonVersion(raw, "0.1.1");
    expect(updated).toBe('{\n  "name": "chronigram",\n  "version": "0.1.1"\n}');
  });

  test("throws on invalid target version or missing version field", () => {
    expect(() =>
      updatePackageJsonVersion('{\n  "version": "0.1.0"\n}\n', "v0.1.1")
    ).toThrow(/Invalid target semver/);
    expect(() =>
      updatePackageJsonVersion('{\n  "name": "chronigram"\n}\n', "0.1.1")
    ).toThrow(/Could not find "version" field/);
  });
});

describe("parseReleaseArgs", () => {
  test("parses default empty args", () => {
    expect(parseReleaseArgs([])).toEqual({
      dryRun: false,
      skipChecks: false,
      fullChecks: false,
      help: false
    });
  });

  test("parses positional target and flags in any order", () => {
    expect(parseReleaseArgs(["patch", "--dry-run", "--skip-checks"])).toEqual({
      target: "patch",
      dryRun: true,
      skipChecks: true,
      fullChecks: false,
      help: false
    });
    expect(parseReleaseArgs(["--full-checks", "0.2.0-rc1"])).toEqual({
      target: "0.2.0-rc1",
      dryRun: false,
      skipChecks: false,
      fullChecks: true,
      help: false
    });
    expect(parseReleaseArgs(["-h"])).toEqual({
      dryRun: false,
      skipChecks: false,
      fullChecks: false,
      help: true
    });
    expect(parseReleaseArgs(["--help"])).toEqual({
      dryRun: false,
      skipChecks: false,
      fullChecks: false,
      help: true
    });
  });

  test("rejects unknown flags, extra positional args, and conflicting check flags", () => {
    expect(() => parseReleaseArgs(["--bogus"])).toThrow(/Unknown flag/);
    expect(() => parseReleaseArgs(["patch", "minor"])).toThrow(
      /Unexpected extra argument/
    );
    expect(() => parseReleaseArgs(["--skip-checks", "--full-checks"])).toThrow(
      /Cannot combine/
    );
  });
});

describe("buildPushCommand and buildUndoCommand", () => {
  test("formats commands when pushing branch and tag (bump commit, hotfix, or unpushed commits)", () => {
    expect(buildPushCommand("main", "v0.1.1", true)).toBe(
      "git push origin main v0.1.1"
    );
    expect(buildPushCommand("hotfix/v0.1.0", "v0.1.1", true)).toBe(
      "git push origin hotfix/v0.1.0 v0.1.1"
    );
    expect(buildPushCommand("main", "v0.1.0", true)).toBe(
      "git push origin main v0.1.0"
    );
    expect(buildUndoCommand("v0.1.1", true)).toBe(
      "git tag -d v0.1.1 && git reset --hard HEAD~1"
    );
  });

  test("formats commands when pushing tag only (keep without unpushed commits)", () => {
    expect(buildPushCommand("main", "v0.1.0", false)).toBe(
      "git push origin v0.1.0"
    );
    expect(buildUndoCommand("v0.1.0", false)).toBe("git tag -d v0.1.0");
  });
});

describe("planChangelogUpdate", () => {
  const withUnreleased = `# Changelog

## [Unreleased]

### Added

- Initial release.
`;

  test("skips changelog updates for prereleases", () => {
    expect(
      planChangelogUpdate(withUnreleased, {
        targetVersion: "0.1.0-rc6",
        date: "2026-12-26"
      })
    ).toEqual({ kind: "skip-prerelease" });
  });

  test("promotes non-empty Unreleased section on stable release", () => {
    const plan = planChangelogUpdate(withUnreleased, {
      targetVersion: "0.1.0",
      date: "2026-12-26"
    });
    expect(plan.kind).toBe("promote");
    if (plan.kind === "promote") {
      expect(plan.date).toBe("2026-12-26");
      expect(plan.updatedContent).toContain("## [0.1.0] - 2026-12-26");
      expect(plan.updatedContent).toContain(
        "[0.1.0]: https://github.com/chronigram/chronigram/releases/tag/v0.1.0"
      );
    }
  });

  test("reuses an existing non-empty version section without rewriting", () => {
    const alreadyStamped = `# Changelog

## [Unreleased]

## [0.1.0] - 2026-12-26

### Added

- Initial release.
`;
    expect(
      planChangelogUpdate(alreadyStamped, {
        targetVersion: "0.1.0",
        date: "2026-12-26"
      })
    ).toEqual({ kind: "existing-section" });
  });

  test("reports missing entries when file is absent or Unreleased is empty", () => {
    expect(
      planChangelogUpdate(null, {
        targetVersion: "0.1.0",
        date: "2026-12-26"
      }).kind
    ).toBe("missing-entries");

    expect(
      planChangelogUpdate("# Changelog\n\n## [Unreleased]\n", {
        targetVersion: "0.1.0",
        date: "2026-12-26"
      }).kind
    ).toBe("missing-entries");
  });
});
