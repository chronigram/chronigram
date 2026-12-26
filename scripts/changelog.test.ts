import { describe, expect, test } from "bun:test";

import {
  extractChangelogSection,
  formatLocalDate,
  promoteUnreleasedChangelog
} from "./changelog";

const INITIAL_CHANGELOG = `# Changelog

All notable changes to Chronigram will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial release features.
- Single-binary CLI and Docker Compose deployment.
`;

describe("formatLocalDate", () => {
  test("formats local calendar date as YYYY-MM-DD", () => {
    const d = new Date(2026, 0, 5, 12, 30, 0);
    expect(formatLocalDate(d)).toBe("2026-01-05");
  });
});

describe("extractChangelogSection", () => {
  const sample = `# Changelog

## [Unreleased]

### Added

- Upcoming feature.

## [0.2.0] - 2026-02-01

### Added

- Feature B.

### Fixed

- Bug fix with \`$PORT\` handling.

## [0.1.0] - 2026-01-01

### Added

- Initial release.

[unreleased]: https://github.com/chronigram/chronigram/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/chronigram/chronigram/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/chronigram/chronigram/releases/tag/v0.1.0
`;

  test("extracts a version section with or without leading v", () => {
    const expected = `### Added

- Feature B.

### Fixed

- Bug fix with \`$PORT\` handling.`;
    expect(extractChangelogSection(sample, "0.2.0")).toBe(expected);
    expect(extractChangelogSection(sample, "v0.2.0")).toBe(expected);
  });

  test("stops before trailing reference links on the last section", () => {
    expect(extractChangelogSection(sample, "0.1.0")).toBe(
      "### Added\n\n- Initial release."
    );
  });

  test("extracts Unreleased case-insensitively and handles empty sections", () => {
    expect(extractChangelogSection(sample, "Unreleased")).toBe(
      "### Added\n\n- Upcoming feature."
    );
    expect(extractChangelogSection(sample, "unreleased")).toBe(
      "### Added\n\n- Upcoming feature."
    );

    const emptyUnreleased =
      "# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-01-01\n\n- Init.\n";
    expect(extractChangelogSection(emptyUnreleased, "Unreleased")).toBe("");
  });

  test("returns null when a version section does not exist", () => {
    expect(extractChangelogSection(sample, "0.1.0-rc5")).toBeNull();
    expect(extractChangelogSection(sample, "9.9.9")).toBeNull();
  });
});

describe("promoteUnreleasedChangelog", () => {
  test("promotes first stable release and adds release tag link", () => {
    const promoted = promoteUnreleasedChangelog(INITIAL_CHANGELOG, {
      version: "0.1.0",
      date: "2026-12-26"
    });

    expect(promoted).toBe(`# Changelog

All notable changes to Chronigram will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-26

### Added

- Initial release features.
- Single-binary CLI and Docker Compose deployment.

[unreleased]: https://github.com/chronigram/chronigram/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/chronigram/chronigram/releases/tag/v0.1.0
`);
  });

  test("promotes subsequent release and updates compare links", () => {
    const existing = `# Changelog

## [Unreleased]

### Fixed

- Fixed avatar cropping on Safari.

## [0.1.0] - 2026-12-26

### Added

- Initial release.

[unreleased]: https://github.com/chronigram/chronigram/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/chronigram/chronigram/releases/tag/v0.1.0
`;

    const promoted = promoteUnreleasedChangelog(existing, {
      version: "0.1.1",
      date: "2027-01-03",
      repo: "example/chronigram"
    });

    expect(promoted).toBe(`# Changelog

## [Unreleased]

## [0.1.1] - 2027-01-03

### Fixed

- Fixed avatar cropping on Safari.

## [0.1.0] - 2026-12-26

### Added

- Initial release.

[unreleased]: https://github.com/example/chronigram/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/example/chronigram/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/chronigram/chronigram/releases/tag/v0.1.0
`);
  });

  test("throws when Unreleased is missing, empty, or version already exists", () => {
    expect(() =>
      promoteUnreleasedChangelog("# Changelog\n", {
        version: "0.1.0",
        date: "2026-12-26"
      })
    ).toThrow(/Unreleased/);

    expect(() =>
      promoteUnreleasedChangelog("# Changelog\n\n## [Unreleased]\n\n", {
        version: "0.1.0",
        date: "2026-12-26"
      })
    ).toThrow(/empty/);

    expect(() =>
      promoteUnreleasedChangelog(
        "# Changelog\n\n## [Unreleased]\n\n- A.\n\n## [0.1.0] - 2026-12-26\n\n- Init.\n",
        {
          version: "0.1.0",
          date: "2026-12-26"
        }
      )
    ).toThrow(/already contains/);
  });
});
