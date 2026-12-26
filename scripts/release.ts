import path from "node:path";
import { stdin, stdout } from "node:process";
import readline from "node:readline/promises";

import {
  extractChangelogSection,
  formatLocalDate,
  promoteUnreleasedChangelog
} from "./changelog";

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

export type BumpKind = "patch" | "minor" | "major" | "rc" | "graduate";

export interface ReleaseCliArgs {
  target?: string;
  dryRun: boolean;
  skipChecks: boolean;
  fullChecks: boolean;
  help: boolean;
}

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const RC_PRERELEASE_RE = /^rc([1-9]\d*)$/;

export function parseSemver(input: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(input);
  if (!match) {
    return null;
  }
  const [, majorStr, minorStr, patchStr, prerelease] = match;
  const parsed: ParsedSemver = {
    major: Number(majorStr),
    minor: Number(minorStr),
    patch: Number(patchStr)
  };
  if (prerelease !== undefined) {
    parsed.prerelease = prerelease;
  }
  return parsed;
}

export function formatSemver(v: ParsedSemver): string {
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.prerelease ? `${base}-${v.prerelease}` : base;
}

export function isPrerelease(version: string): boolean {
  return version.includes("-");
}

export function bumpVersion(
  current: string,
  kind: BumpKind,
  rcBase: "patch" | "minor" = "patch"
): string {
  const parsed = parseSemver(current);
  if (!parsed) {
    throw new Error(`Invalid current semver: "${current}"`);
  }

  switch (kind) {
    case "patch":
      return formatSemver({
        major: parsed.major,
        minor: parsed.minor,
        patch: parsed.patch + 1
      });
    case "minor":
      return formatSemver({
        major: parsed.major,
        minor: parsed.minor + 1,
        patch: 0
      });
    case "major":
      return formatSemver({
        major: parsed.major + 1,
        minor: 0,
        patch: 0
      });
    case "graduate":
      if (!parsed.prerelease) {
        throw new Error(
          `Cannot graduate stable version "${current}": not a pre-release`
        );
      }
      return formatSemver({
        major: parsed.major,
        minor: parsed.minor,
        patch: parsed.patch
      });
    case "rc": {
      if (parsed.prerelease) {
        const rcMatch = RC_PRERELEASE_RE.exec(parsed.prerelease);
        if (!rcMatch) {
          throw new Error(
            `Cannot increment rc for non-rc pre-release "${current}"`
          );
        }
        return formatSemver({
          major: parsed.major,
          minor: parsed.minor,
          patch: parsed.patch,
          prerelease: `rc${Number(rcMatch[1]) + 1}`
        });
      }
      if (rcBase === "minor") {
        return formatSemver({
          major: parsed.major,
          minor: parsed.minor + 1,
          patch: 0,
          prerelease: "rc1"
        });
      }
      return formatSemver({
        major: parsed.major,
        minor: parsed.minor,
        patch: parsed.patch + 1,
        prerelease: "rc1"
      });
    }
  }
}

export function updatePackageJsonVersion(
  rawJson: string,
  nextVersion: string
): string {
  if (!parseSemver(nextVersion)) {
    throw new Error(`Invalid target semver: "${nextVersion}"`);
  }

  const versionFieldRe = /^([ \t]*"version"\s*:\s*)"[^"]*"/m;
  if (!versionFieldRe.test(rawJson)) {
    throw new Error('Could not find "version" field in package.json');
  }

  const updated = rawJson.replace(versionFieldRe, `$1"${nextVersion}"`);
  const parsed = JSON.parse(updated) as { version?: unknown };
  if (parsed.version !== nextVersion) {
    throw new Error(
      "Updated package.json version did not match expected value"
    );
  }
  return updated;
}

export function parseReleaseArgs(args: string[]): ReleaseCliArgs {
  const result: ReleaseCliArgs = {
    dryRun: false,
    skipChecks: false,
    fullChecks: false,
    help: false
  };

  for (const arg of args) {
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--dry-run") {
      result.dryRun = true;
    } else if (arg === "--skip-checks") {
      result.skipChecks = true;
    } else if (arg === "--full-checks") {
      result.fullChecks = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (result.target === undefined) {
      result.target = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  if (result.skipChecks && result.fullChecks) {
    throw new Error("Cannot combine --skip-checks and --full-checks");
  }

  return result;
}

export function buildUndoCommand(tag: string, createdCommit: boolean): string {
  if (createdCommit) {
    return `git tag -d ${tag} && git reset --hard HEAD~1`;
  }
  return `git tag -d ${tag}`;
}

export function buildPushCommand(
  branch: string,
  tag: string,
  pushBranch: boolean
): string {
  if (pushBranch) {
    return `git push origin ${branch} ${tag}`;
  }
  return `git push origin ${tag}`;
}

const DEFAULT_REPO = "chronigram/chronigram";

export type ChangelogPlan =
  | { kind: "skip-prerelease" }
  | { kind: "existing-section" }
  | { kind: "promote"; date: string; updatedContent: string }
  | { kind: "missing-entries"; reason: string };

export function planChangelogUpdate(
  rawChangelog: string | null,
  options: { targetVersion: string; date: string; repo?: string }
): ChangelogPlan {
  if (isPrerelease(options.targetVersion)) {
    return { kind: "skip-prerelease" };
  }
  if (rawChangelog === null) {
    return { kind: "missing-entries", reason: "CHANGELOG.md not found" };
  }

  const existingSection = extractChangelogSection(
    rawChangelog,
    options.targetVersion
  );
  if (existingSection !== null) {
    if (existingSection.length > 0) {
      return { kind: "existing-section" };
    }
    return {
      kind: "missing-entries",
      reason: `CHANGELOG.md [${options.targetVersion}] section is empty`
    };
  }

  const unreleasedSection = extractChangelogSection(rawChangelog, "Unreleased");
  if (unreleasedSection === null) {
    return {
      kind: "missing-entries",
      reason: 'CHANGELOG.md has no "## [Unreleased]" section'
    };
  }
  if (unreleasedSection.length === 0) {
    return {
      kind: "missing-entries",
      reason: `CHANGELOG.md has no entries under [Unreleased] or [${options.targetVersion}]`
    };
  }

  return {
    kind: "promote",
    date: options.date,
    updatedContent: promoteUnreleasedChangelog(rawChangelog, {
      version: options.targetVersion,
      date: options.date,
      repo: options.repo
    })
  };
}

function deriveGitHubRepo(remoteUrl: string): string {
  const trimmed = remoteUrl.trim();
  const match =
    /^(?:https?:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/]+)\/([^/]+?)(?:\.git)?$/.exec(
      trimmed
    );
  if (!match) {
    return DEFAULT_REPO;
  }
  const [, owner, repo] = match;
  return `${owner}/${repo}`;
}

function deriveGitHubActionsUrl(remoteUrl: string): string {
  return `https://github.com/${deriveGitHubRepo(remoteUrl)}/actions/workflows/release.yml`;
}

function printHelp(): void {
  console.log(`Usage: bun run release [target] [options]

Targets:
  patch          Bump patch version (e.g. 0.1.0 -> 0.1.1)
  minor          Bump minor version (e.g. 0.1.0 -> 0.2.0)
  major          Bump major version (e.g. 0.1.0 -> 1.0.0)
  rc             Start or increment pre-release (e.g. 0.2.0-rc1 -> 0.2.0-rc2)
  graduate       Strip pre-release suffix (e.g. 0.2.0-rc1 -> 0.2.0)
  keep           Tag current package.json version without creating a commit
  X.Y.Z          Explicit semver (optional leading "v" is stripped)
  (omitted)      Interactive version selection menu

Options:
  --dry-run      Run checks and print planned actions without modifying git or package.json
  --skip-checks  Skip local verification checks
  --full-checks  Run COMPILE_SMOKE=1 bun test and bun run build in addition to fast checks
  -h, --help     Show this help message`);
}

interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function runCaptured(
  cmd: string[],
  options: { trim?: boolean } = {}
): CommandResult {
  const trim = options.trim ?? true;
  const proc = Bun.spawnSync(cmd, {
    stdout: "pipe",
    stderr: "pipe"
  });
  const rawStdout = proc.stdout.toString();
  return {
    exitCode: proc.exitCode,
    stdout: trim ? rawStdout.trim() : rawStdout.trimEnd(),
    stderr: proc.stderr.toString().trim()
  };
}

function runInherited(
  cmd: string[],
  extraEnv?: Record<string, string>
): number {
  const proc = Bun.spawnSync(cmd, {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env
  });
  return proc.exitCode;
}

function requireGit(
  args: string[],
  errorMessage: string,
  options?: { trim?: boolean }
): string {
  const res = runCaptured(["git", ...args], options);
  if (res.exitCode !== 0) {
    const details = res.stderr || res.stdout;
    throw new Error(details ? `${errorMessage}: ${details}` : errorMessage);
  }
  return res.stdout;
}

function tagExistsLocally(tag: string): boolean {
  const res = runCaptured([
    "git",
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/tags/${tag}`
  ]);
  return res.exitCode === 0;
}

function tagExistsOnOrigin(tag: string): boolean {
  const res = runCaptured([
    "git",
    "ls-remote",
    "--tags",
    "origin",
    `refs/tags/${tag}`
  ]);
  if (res.exitCode !== 0) {
    throw new Error(
      `Failed to query origin tags for ${tag}: ${res.stderr || res.stdout}`
    );
  }
  return res.stdout.length > 0;
}

async function confirm(
  rl: readline.Interface,
  prompt: string
): Promise<boolean> {
  try {
    const answer = (await rl.question(`${prompt} [y/N] `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } catch {
    return false;
  }
}

async function promptRcBase(
  rl: readline.Interface,
  current: string
): Promise<"patch" | "minor"> {
  const patchRc = bumpVersion(current, "rc", "patch");
  const minorRc = bumpVersion(current, "rc", "minor");
  console.log("\nSelect pre-release base:");
  console.log(`  1) patch (${patchRc})`);
  console.log(`  2) minor (${minorRc})`);
  const answer = (await rl.question("Choose [1/2]: ")).trim().toLowerCase();
  if (answer === "1" || answer === "patch") {
    return "patch";
  }
  if (answer === "2" || answer === "minor") {
    return "minor";
  }
  throw new Error(`Invalid rc base selection: "${answer}"`);
}

interface MenuOption {
  label: string;
  value?: string;
}

interface ResolvedTarget {
  version: string;
  parsed: ParsedSemver;
}

function toResolvedTarget(version: string): ResolvedTarget {
  const parsed = parseSemver(version);
  if (!parsed) {
    throw new Error(`Invalid target semver: "${version}"`);
  }
  return { version, parsed };
}

async function promptInteractiveVersion(
  rl: readline.Interface,
  current: string,
  currentParsed: ParsedSemver,
  currentTagExists: boolean
): Promise<ResolvedTarget> {
  const options: MenuOption[] = [];

  if (!currentTagExists) {
    options.push({
      label: `keep current (${current}, tag only)`,
      value: current
    });
  }

  if (currentParsed.prerelease) {
    if (RC_PRERELEASE_RE.test(currentParsed.prerelease)) {
      const nextRc = bumpVersion(current, "rc");
      options.push({ label: `rc (${nextRc})`, value: nextRc });
    }
    const graduated = bumpVersion(current, "graduate");
    options.push({ label: `graduate (${graduated})`, value: graduated });
    const nextPatch = bumpVersion(current, "patch");
    options.push({ label: `patch (${nextPatch})`, value: nextPatch });
    const nextMinor = bumpVersion(current, "minor");
    options.push({ label: `minor (${nextMinor})`, value: nextMinor });
    const nextMajor = bumpVersion(current, "major");
    options.push({ label: `major (${nextMajor})`, value: nextMajor });
  } else {
    const nextPatch = bumpVersion(current, "patch");
    options.push({ label: `patch (${nextPatch})`, value: nextPatch });
    const nextMinor = bumpVersion(current, "minor");
    options.push({ label: `minor (${nextMinor})`, value: nextMinor });
    const patchRc = bumpVersion(current, "rc", "patch");
    options.push({ label: `rc patch (${patchRc})`, value: patchRc });
    const minorRc = bumpVersion(current, "rc", "minor");
    options.push({ label: `rc minor (${minorRc})`, value: minorRc });
    const nextMajor = bumpVersion(current, "major");
    options.push({ label: `major (${nextMajor})`, value: nextMajor });
  }

  options.push({ label: "custom (enter explicit semver)" });

  console.log(`\nCurrent version: ${current}`);
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    if (opt) {
      console.log(`  ${i + 1}) ${opt.label}`);
    }
  }

  const choice = (
    await rl.question(`Select release target [1-${options.length}]: `)
  ).trim();
  const idx = Number(choice) - 1;
  const selected = Number.isInteger(idx) ? options[idx] : undefined;
  if (!selected) {
    throw new Error(`Invalid selection: "${choice}"`);
  }

  if (selected.value !== undefined) {
    return selected.value === current
      ? { version: current, parsed: currentParsed }
      : toResolvedTarget(selected.value);
  }

  const raw = (
    await rl.question("Enter version (e.g. 0.2.0 or 0.2.0-rc1): ")
  ).trim();
  const stripped = raw.startsWith("v") ? raw.slice(1) : raw;
  const parsed = parseSemver(stripped);
  if (!parsed) {
    throw new Error(`Invalid semver: "${raw}"`);
  }
  return { version: stripped, parsed };
}

async function resolveTargetVersion(
  rl: readline.Interface,
  current: string,
  currentParsed: ParsedSemver,
  targetArg: string | undefined,
  currentTagExists: boolean
): Promise<ResolvedTarget> {
  if (!targetArg) {
    return promptInteractiveVersion(
      rl,
      current,
      currentParsed,
      currentTagExists
    );
  }

  if (targetArg === "keep") {
    return { version: current, parsed: currentParsed };
  }

  if (
    targetArg === "patch" ||
    targetArg === "minor" ||
    targetArg === "major" ||
    targetArg === "graduate"
  ) {
    return toResolvedTarget(bumpVersion(current, targetArg));
  }

  if (targetArg === "rc") {
    if (isPrerelease(current)) {
      return toResolvedTarget(bumpVersion(current, "rc"));
    }
    const rcBase = await promptRcBase(rl, current);
    return toResolvedTarget(bumpVersion(current, "rc", rcBase));
  }

  const stripped = targetArg.startsWith("v") ? targetArg.slice(1) : targetArg;
  const parsed = parseSemver(stripped);
  if (!parsed) {
    throw new Error(
      `Invalid release target "${targetArg}". Expected patch, minor, major, rc, graduate, keep, or a valid semver.`
    );
  }
  return { version: stripped, parsed };
}

function runLocalChecks(fullChecks: boolean): void {
  const checks: Array<{
    label: string;
    cmd: string[];
    env?: Record<string, string>;
  }> = [
    { label: "typecheck", cmd: ["bun", "run", "typecheck"] },
    { label: "lint", cmd: ["bun", "run", "lint"] },
    { label: "fmt:check", cmd: ["bun", "run", "fmt:check"] }
  ];

  if (fullChecks) {
    checks.push({
      label: "test (COMPILE_SMOKE=1)",
      cmd: ["bun", "test"],
      env: { COMPILE_SMOKE: "1" }
    });
    checks.push({ label: "build", cmd: ["bun", "run", "build"] });
  } else {
    checks.push({ label: "test", cmd: ["bun", "test"] });
  }

  console.log("\nRunning local verification checks...");
  for (const check of checks) {
    console.log(`\n> ${check.label}: ${check.cmd.join(" ")}`);
    const exitCode = runInherited(check.cmd, check.env);
    if (exitCode !== 0) {
      throw new Error(
        `Local check "${check.label}" failed with exit code ${exitCode}. No files were modified.`
      );
    }
  }
  console.log("\nAll local checks passed.");
}

async function main(): Promise<void> {
  const cli = parseReleaseArgs(process.argv.slice(2));
  if (cli.help) {
    printHelp();
    return;
  }

  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    // 1. Git preconditions
    const insideRepo = runCaptured([
      "git",
      "rev-parse",
      "--is-inside-work-tree"
    ]);
    if (insideRepo.exitCode !== 0 || insideRepo.stdout !== "true") {
      throw new Error("Not inside a git repository.");
    }

    const repoRoot = requireGit(
      ["rev-parse", "--show-toplevel"],
      "Failed to determine repository root"
    );
    process.chdir(repoRoot);

    const branch = requireGit(
      ["rev-parse", "--abbrev-ref", "HEAD"],
      "Failed to determine current git branch"
    );
    if (branch === "HEAD") {
      throw new Error(
        "Detached HEAD is not allowed. Switch to main or a hotfix/* branch."
      );
    }

    if (branch === "main") {
      // Allowed automatically.
    } else if (branch.startsWith("hotfix/")) {
      console.log(
        `Warning: releasing from hotfix branch "${branch}". Remember: hotfix branches are for code-only fixes only; schema migrations must fix forward on main.`
      );
      const ok = await confirm(rl, "Continue on this hotfix branch?");
      if (!ok) {
        console.log("Aborted.");
        return;
      }
    } else {
      throw new Error(
        `Releases are only allowed from "main" or "hotfix/*" (current branch: "${branch}").`
      );
    }

    const status = requireGit(
      ["status", "--porcelain"],
      "Failed to check git working tree status",
      { trim: false }
    );
    if (status.length > 0) {
      throw new Error(
        `Working tree is not clean. Commit or stash changes first:\n${status}`
      );
    }

    console.log("Fetching tags from origin...");
    requireGit(["fetch", "origin", "--tags"], "git fetch origin --tags failed");

    const remoteBranchCheck = runCaptured([
      "git",
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/remotes/origin/${branch}`
    ]);
    const remoteBranchExists = remoteBranchCheck.exitCode === 0;
    let ahead = 0;

    if (remoteBranchExists) {
      const counts = requireGit(
        ["rev-list", "--left-right", "--count", `origin/${branch}...HEAD`],
        "Failed to compare local branch with origin"
      );
      const parts = counts.split(/\s+/);
      const behind = Number(parts[0] ?? 0);
      ahead = Number(parts[1] ?? 0);

      if (behind > 0) {
        throw new Error(
          `Local branch "${branch}" is ${behind} commit(s) behind origin/${branch}. Pull or rebase before releasing.`
        );
      }
      if (ahead > 0) {
        console.log(
          `Note: local branch "${branch}" is ${ahead} unpushed commit(s) ahead of origin/${branch}.`
        );
        const ok = await confirm(rl, "Continue with unpushed commits?");
        if (!ok) {
          console.log("Aborted.");
          return;
        }
      }
    }

    // 2. Context display
    const latestTagRes = runCaptured([
      "git",
      "describe",
      "--tags",
      "--abbrev=0",
      "--match",
      "v*"
    ]);
    if (latestTagRes.exitCode === 0 && latestTagRes.stdout.length > 0) {
      const latestTag = latestTagRes.stdout;
      const log = requireGit(
        ["log", "--oneline", `${latestTag}..HEAD`],
        "Failed to list commits since latest tag"
      );
      console.log(`\nCommits since ${latestTag}:`);
      console.log(log || "  (none)");
    } else {
      const log = requireGit(
        ["log", "--oneline", "-n", "10"],
        "Failed to list recent commits"
      );
      console.log("\nNo previous v* tag found. Recent commits:");
      console.log(log || "  (none)");
    }

    // 3. Resolve target version
    const packageJsonPath = path.join(repoRoot, "package.json");
    const rawPackageJson = await Bun.file(packageJsonPath).text();
    const pkg = JSON.parse(rawPackageJson) as { version?: unknown };
    const currentParsed =
      typeof pkg.version === "string" ? parseSemver(pkg.version) : null;
    if (typeof pkg.version !== "string" || !currentParsed) {
      throw new Error(
        `Invalid or missing "version" in package.json: ${String(pkg.version)}`
      );
    }
    const currentVersion = pkg.version;

    const currentTag = `v${currentVersion}`;
    let currentTagExists: boolean | undefined;
    if (!cli.target) {
      currentTagExists =
        tagExistsLocally(currentTag) || tagExistsOnOrigin(currentTag);
    }

    const { version: targetVersion, parsed: targetParsed } =
      await resolveTargetVersion(
        rl,
        currentVersion,
        currentParsed,
        cli.target,
        currentTagExists ?? false
      );

    // 0.1.x guardrail for jumping to 1.0.0+
    if (currentParsed.major === 0 && targetParsed.major >= 1) {
      console.log(
        "\nNotice: 1.0.0 is deferred until real deployments have upgraded across migrations without hand-holding and the config/env surface settles."
      );
      const ok = await confirm(
        rl,
        `Are you sure you want to release ${targetVersion}?`
      );
      if (!ok) {
        console.log("Aborted.");
        return;
      }
    }

    const targetTag = `v${targetVersion}`;
    const alreadyVerifiedUnused =
      targetTag === currentTag && currentTagExists === false;
    if (!alreadyVerifiedUnused) {
      if (tagExistsLocally(targetTag)) {
        throw new Error(`Tag "${targetTag}" already exists locally.`);
      }
      if (tagExistsOnOrigin(targetTag)) {
        throw new Error(`Tag "${targetTag}" already exists on origin.`);
      }
    }

    // 4. Local verification checks
    if (cli.skipChecks) {
      console.log("\nSkipping local verification checks (--skip-checks).");
    } else {
      runLocalChecks(cli.fullChecks);
    }

    // 5. Review checklist & confirm
    const remoteUrlRes = runCaptured(["git", "remote", "get-url", "origin"]);
    const remoteRepo =
      remoteUrlRes.exitCode === 0
        ? deriveGitHubRepo(remoteUrlRes.stdout)
        : DEFAULT_REPO;
    const changelogPath = path.join(repoRoot, "CHANGELOG.md");
    const changelogFile = Bun.file(changelogPath);
    const rawChangelog = (await changelogFile.exists())
      ? await changelogFile.text()
      : null;
    const changelogPlan = planChangelogUpdate(rawChangelog, {
      targetVersion,
      date: formatLocalDate(),
      repo: remoteRepo
    });

    const bumpPackageJson = targetVersion !== currentVersion;
    const updateChangelog = changelogPlan.kind === "promote";
    const createdCommit = bumpPackageJson || updateChangelog;
    const pushBranch = createdCommit || ahead > 0 || !remoteBranchExists;
    const prerelease = isPrerelease(targetVersion);
    const channelDescription = prerelease
      ? "pre-release (skips :latest, marks GitHub prerelease)"
      : "stable (promotes :latest + GitHub Latest)";
    const changelogDescription =
      changelogPlan.kind === "skip-prerelease"
        ? "skipped (pre-release)"
        : changelogPlan.kind === "existing-section"
          ? `using existing [${targetVersion}] section`
          : changelogPlan.kind === "promote"
            ? `promote [Unreleased] -> [${targetVersion}] - ${changelogPlan.date}`
            : `warning: ${changelogPlan.reason} (GitHub Release will fall back to auto-generated notes)`;

    console.log("\nRelease Summary");
    console.log("---------------");
    console.log(`  Branch:    ${branch}`);
    console.log(
      `  Version:   ${
        bumpPackageJson
          ? `${currentVersion} -> ${targetVersion}`
          : `${currentVersion} (unchanged)`
      }`
    );
    console.log(`  Tag:       ${targetTag}`);
    console.log(`  Channel:   ${channelDescription}`);
    console.log(`  Changelog: ${changelogDescription}`);
    console.log(
      `  Commit:    ${createdCommit ? `release ${targetTag}` : "none (tag only)"}`
    );

    if (cli.dryRun) {
      console.log("\nDry run complete. No changes made.");
      return;
    }

    const proceed = await confirm(
      rl,
      "\nProceed with version update and tagging?"
    );
    if (!proceed) {
      console.log("Aborted.");
      return;
    }

    // 6. Mutate & tag
    if (createdCommit) {
      const filesToStage: string[] = [];
      if (bumpPackageJson) {
        const updatedJson = updatePackageJsonVersion(
          rawPackageJson,
          targetVersion
        );
        await Bun.write(packageJsonPath, updatedJson);
        filesToStage.push("package.json");
      }
      if (changelogPlan.kind === "promote") {
        await Bun.write(changelogPath, changelogPlan.updatedContent);
        filesToStage.push("CHANGELOG.md");
      }
      requireGit(
        ["add", ...filesToStage],
        `git add ${filesToStage.join(" ")} failed`
      );
      const commitExit = runInherited([
        "git",
        "commit",
        "-m",
        `release ${targetTag}`
      ]);
      if (commitExit !== 0) {
        throw new Error(`git commit failed with code ${commitExit}`);
      }
    }

    const tagExit = runInherited([
      "git",
      "tag",
      "-a",
      targetTag,
      "-m",
      `Chronigram ${targetTag}`
    ]);
    if (tagExit !== 0) {
      if (createdCommit) {
        console.error(
          "\nA release commit was already created locally. To roll it back:"
        );
        console.error("  git reset --hard HEAD~1");
      }
      throw new Error(`git tag -a ${targetTag} failed with code ${tagExit}`);
    }

    // 7. Push prompt & recovery hints
    console.log(`\nRelease ${targetTag} is ready locally.`);
    const pushTargetLabel = pushBranch
      ? createdCommit
        ? "commit and tag"
        : "branch and tag"
      : "tag";
    const pushNow = await confirm(rl, `Push ${pushTargetLabel} to origin now?`);

    if (pushNow) {
      const pushArgs = pushBranch
        ? ["push", "origin", branch, targetTag]
        : ["push", "origin", targetTag];
      const pushExit = runInherited(["git", ...pushArgs]);
      if (pushExit !== 0) {
        console.error("\nTo retry pushing:");
        console.error(`  ${buildPushCommand(branch, targetTag, pushBranch)}`);
        console.error("\nTo undo locally:");
        console.error(`  ${buildUndoCommand(targetTag, createdCommit)}`);
        throw new Error(
          `git ${pushArgs.join(" ")} failed with code ${pushExit}`
        );
      }

      const actionsUrl =
        remoteUrlRes.exitCode === 0
          ? deriveGitHubActionsUrl(remoteUrlRes.stdout)
          : `https://github.com/${DEFAULT_REPO}/actions/workflows/release.yml`;

      console.log(`\nPushed ${targetTag} to origin.`);
      console.log(`Monitor release workflow: ${actionsUrl}`);
      console.log("\nIf CI fails:");
      console.log(
        "  - Transient failure: re-run failed jobs in GitHub Actions."
      );
      console.log(
        `  - Code fix needed: fix forward with "bun run release patch", or (if no GitHub Release was published) delete the tag ("git push origin :refs/tags/${targetTag} && git tag -d ${targetTag}") and re-run "bun run release keep".`
      );
    } else {
      console.log("\nTo push when ready:");
      console.log(`  ${buildPushCommand(branch, targetTag, pushBranch)}`);
      console.log("\nTo undo locally:");
      console.log(`  ${buildUndoCommand(targetTag, createdCommit)}`);
    }
  } finally {
    rl.close();
  }
}

if (import.meta.main) {
  void main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exit(1);
  });
}
