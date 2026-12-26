import { parseArgs } from "node:util";

const DEFAULT_REPO = "chronigram/chronigram";
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEADING_RE = /^## \[([^\]]+)\](?:\s+-\s+.*)?\s*$/;
const REF_LINK_RE = /^\[([^\]]+)\]:\s+\S+/;

function normalizeVersionKey(version: string): string {
  const trimmed = version.trim();
  if (trimmed.toLowerCase() === "unreleased") {
    return "unreleased";
  }
  return trimmed.startsWith("v") ? trimmed.slice(1) : trimmed;
}

function findHeadingLineIndex(lines: string[], targetKey: string): number {
  for (let i = 0; i < lines.length; i++) {
    const match = HEADING_RE.exec(lines[i] ?? "");
    if (!match?.[1]) {
      continue;
    }
    const key = normalizeVersionKey(match[1]);
    if (key === targetKey) {
      return i;
    }
  }
  return -1;
}

function findSectionEndIndex(lines: string[], startIndex: number): number {
  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("## ") || REF_LINK_RE.test(line)) {
      return i;
    }
  }
  return lines.length;
}

export function formatLocalDate(now: Date = new Date()): string {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function extractChangelogSection(
  markdown: string,
  version: string
): string | null {
  const targetKey = normalizeVersionKey(version);
  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const headingIdx = findHeadingLineIndex(lines, targetKey);
  if (headingIdx === -1) {
    return null;
  }

  const endIdx = findSectionEndIndex(lines, headingIdx + 1);
  return lines
    .slice(headingIdx + 1, endIdx)
    .join("\n")
    .trim();
}

export interface PromoteChangelogOptions {
  version: string;
  date: string;
  repo?: string;
}

export function promoteUnreleasedChangelog(
  markdown: string,
  options: PromoteChangelogOptions
): string {
  const version = options.version.startsWith("v")
    ? options.version.slice(1)
    : options.version;
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid target semver: "${options.version}"`);
  }
  if (!DATE_RE.test(options.date)) {
    throw new Error(
      `Invalid release date: "${options.date}" (expected YYYY-MM-DD)`
    );
  }
  const repo = (options.repo ?? DEFAULT_REPO).trim() || DEFAULT_REPO;

  const hasTrailingNewline = markdown.endsWith("\n");
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  if (hasTrailingNewline && lines[lines.length - 1] === "") {
    lines.pop();
  }

  const unreleasedIdx = findHeadingLineIndex(lines, "unreleased");
  if (unreleasedIdx === -1) {
    throw new Error('Could not find "## [Unreleased]" heading in CHANGELOG.md');
  }
  if (findHeadingLineIndex(lines, version) !== -1) {
    throw new Error(`CHANGELOG.md already contains a [${version}] section`);
  }

  const unreleasedEnd = findSectionEndIndex(lines, unreleasedIdx + 1);
  const unreleasedBody = lines
    .slice(unreleasedIdx + 1, unreleasedEnd)
    .join("\n")
    .trim();
  if (unreleasedBody.length === 0) {
    throw new Error(
      'CHANGELOG.md "## [Unreleased]" section is empty; add entries before releasing'
    );
  }

  let previousVersion: string | null = null;
  for (let i = unreleasedEnd; i < lines.length; i++) {
    const match = HEADING_RE.exec(lines[i] ?? "");
    if (match?.[1]) {
      const key = normalizeVersionKey(match[1]);
      if (key !== "unreleased") {
        previousVersion = key;
        break;
      }
    }
  }

  const beforeUnreleased = lines.slice(0, unreleasedIdx);
  const afterUnreleased = lines.slice(unreleasedEnd);

  // Separate trailing reference link definitions (if any) from the body
  let refStart = afterUnreleased.length;
  while (refStart > 0) {
    const line = afterUnreleased[refStart - 1] ?? "";
    if (line.trim() === "" || REF_LINK_RE.test(line)) {
      refStart--;
    } else {
      break;
    }
  }

  const bodyAfter = afterUnreleased.slice(0, refStart);
  const existingRefs = afterUnreleased
    .slice(refStart)
    .filter(line => REF_LINK_RE.test(line))
    .filter(line => {
      const match = REF_LINK_RE.exec(line);
      const key = match?.[1] ? normalizeVersionKey(match[1]) : "";
      return key !== "unreleased" && key !== version;
    });

  const unreleasedLink = `[unreleased]: https://github.com/${repo}/compare/v${version}...HEAD`;
  const versionLink = previousVersion
    ? `[${version}]: https://github.com/${repo}/compare/v${previousVersion}...v${version}`
    : `[${version}]: https://github.com/${repo}/releases/tag/v${version}`;

  const nextLines: string[] = [
    ...beforeUnreleased,
    "## [Unreleased]",
    "",
    `## [${version}] - ${options.date}`,
    "",
    ...unreleasedBody.split("\n")
  ];

  const trimmedBodyAfter = bodyAfter.join("\n").trim();
  if (trimmedBodyAfter.length > 0) {
    nextLines.push("", ...trimmedBodyAfter.split("\n"));
  }

  nextLines.push("", unreleasedLink, versionLink, ...existingRefs);

  return `${nextLines.join("\n")}\n`;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      file: { type: "string", default: "CHANGELOG.md" }
    }
  });

  const [command, version] = positionals;
  if (command !== "extract" || !version) {
    throw new Error(
      "Usage: bun scripts/changelog.ts extract <version> [--file CHANGELOG.md]"
    );
  }

  const filePath = values.file ?? "CHANGELOG.md";
  const file = Bun.file(filePath);
  if (!(await file.exists())) {
    process.exit(1);
  }

  const section = extractChangelogSection(await file.text(), version);
  if (section === null || section.length === 0) {
    process.exit(1);
  }

  process.stdout.write(`${section}\n`);
}

if (import.meta.main) {
  void main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exit(1);
  });
}
