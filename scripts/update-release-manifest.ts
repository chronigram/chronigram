import { parseArgs } from "node:util";

import { compareSemver, parseSemver } from "@/backend/lib/semver";
import type { ParsedSemver } from "@/backend/lib/semver";
import { ReleaseManifestSchema } from "@/backend/modules/system/model";
import type { ReleaseManifestEntry } from "@/backend/modules/system/model";

interface MergeReleaseManifestInput {
  tag: string;
  repo?: string;
  publishedAt: string;
  updatedAt?: string;
}

const DEFAULT_REPO = "chronigram/chronigram";
const REPO_RE = /^[^/\s]+\/[^/\s]+$/;

function existingEntryVersion(raw: unknown): ParsedSemver | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const version = (raw as Record<string, unknown>)["version"];
  return typeof version === "string" ? parseSemver(version) : null;
}

export function mergeReleaseManifest(
  existing: Record<string, unknown> | null,
  input: MergeReleaseManifestInput
): { manifest: Record<string, unknown>; changed: boolean } {
  const parsed = parseSemver(input.tag);
  if (!parsed) {
    throw new Error(`Invalid semver tag: "${input.tag}"`);
  }
  const repo = (input.repo ?? DEFAULT_REPO).trim();
  if (!REPO_RE.test(repo)) {
    throw new Error(`Invalid repo: "${repo}" (expected <owner>/<repo>)`);
  }
  const entry: ReleaseManifestEntry = {
    version: parsed.raw,
    releaseUrl: `https://github.com/${repo}/releases/tag/v${parsed.raw}`,
    publishedAt: input.publishedAt
  };

  const existingManifest = existing ?? {};
  const existingReleasesRaw = existingManifest["releases"];
  const existingReleases: Record<string, unknown> =
    typeof existingReleasesRaw === "object" && existingReleasesRaw !== null
      ? (existingReleasesRaw as Record<string, unknown>)
      : {};
  const existingStable = existingReleases["stable"] ?? null;
  const existingPrerelease = existingReleases["prerelease"] ?? null;
  const existingStableVersion = existingEntryVersion(existingStable);
  const existingPrereleaseVersion = existingEntryVersion(existingPrerelease);

  let nextStable: unknown = existingStable;
  let nextPrerelease: unknown = existingPrerelease;

  if (parsed.prerelease.length === 0) {
    if (
      existingStableVersion &&
      compareSemver(parsed, existingStableVersion) <= 0
    ) {
      return { manifest: existingManifest, changed: false };
    }
    nextStable = entry;
    if (
      existingPrereleaseVersion &&
      compareSemver(parsed, existingPrereleaseVersion) >= 0
    ) {
      nextPrerelease = null;
    }
  } else {
    if (
      existingStableVersion &&
      compareSemver(parsed, existingStableVersion) <= 0
    ) {
      return { manifest: existingManifest, changed: false };
    }
    if (
      existingPrereleaseVersion &&
      compareSemver(parsed, existingPrereleaseVersion) <= 0
    ) {
      return { manifest: existingManifest, changed: false };
    }
    nextPrerelease = entry;
  }

  const preserved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(existingManifest)) {
    if (key !== "schemaVersion" && key !== "updatedAt" && key !== "releases") {
      preserved[key] = value;
    }
  }

  const merged: Record<string, unknown> = {
    schemaVersion: 1,
    updatedAt: input.updatedAt ?? input.publishedAt,
    releases: { stable: nextStable, prerelease: nextPrerelease },
    ...preserved
  };
  ReleaseManifestSchema.parse(merged);
  return { manifest: merged, changed: true };
}

function trimmedFlag(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      file: { type: "string" },
      tag: { type: "string" },
      repo: { type: "string" },
      "published-at": { type: "string" },
      "dry-run": { type: "boolean", default: false }
    }
  });

  const file = trimmedFlag(values.file);
  const tag = trimmedFlag(values.tag);
  if (!file || !tag) {
    throw new Error(
      "Usage: bun scripts/update-release-manifest.ts --file <path> --tag <tag> [--repo <owner/repo>] [--published-at <iso>] [--dry-run]"
    );
  }
  const repo =
    trimmedFlag(values.repo) ??
    trimmedFlag(process.env.GITHUB_REPOSITORY) ??
    DEFAULT_REPO;
  const publishedAt =
    trimmedFlag(values["published-at"]) ?? new Date().toISOString();
  const dryRun = values["dry-run"] === true;

  const fileHandle = Bun.file(file);
  let existing: Record<string, unknown> | null = null;
  if (await fileHandle.exists()) {
    const parsedExisting: unknown = JSON.parse(await fileHandle.text());
    if (
      typeof parsedExisting !== "object" ||
      parsedExisting === null ||
      Array.isArray(parsedExisting)
    ) {
      throw new Error(`Existing manifest at ${file} must be a JSON object`);
    }
    existing = parsedExisting as Record<string, unknown>;
  }

  const result = mergeReleaseManifest(existing, { tag, repo, publishedAt });
  if (!result.changed) {
    console.log(`manifest unchanged for ${tag}; skipping write.`);
    return;
  }
  const rendered = `${JSON.stringify(result.manifest, null, 2)}\n`;
  if (dryRun) {
    process.stdout.write(rendered);
    return;
  }
  await Bun.write(file, rendered);
  console.log(`manifest updated for ${tag}.`);
}

if (import.meta.main) {
  void main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exit(1);
  });
}
