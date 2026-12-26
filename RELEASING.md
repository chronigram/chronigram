# Releasing Chronigram

Maintainer guide for cutting and publishing Chronigram releases.

## Cutting a Release

Use the interactive release helper from a clean checkout on `main` (or a `hotfix/*` branch):

```bash
bun run release
```

Or pass a target directly:

```bash
bun run release patch          # 0.1.0 -> 0.1.1
bun run release minor          # 0.1.0 -> 0.2.0
bun run release rc             # 0.1.0 -> prompt patch/minor rc1, or 0.2.0-rc1 -> 0.2.0-rc2
bun run release graduate       # 0.2.0-rc2 -> 0.2.0
bun run release keep           # tag current package.json version without a bump commit
bun run release 0.2.0-rc1      # explicit semver
```

Useful flags:

- `--dry-run`: run preconditions, version resolution, and local checks without modifying `package.json`, committing, tagging, or pushing.
- `--full-checks`: run `COMPILE_SMOKE=1 bun test` and `bun run build` in addition to the default fast checks (`typecheck`, `lint`, `fmt:check`, `bun test`).
- `--skip-checks`: skip local verification checks.
- `-h`, `--help`: show CLI usage.

### What `bun run release` Does

1. Verifies git preconditions: clean working tree, `main` (or confirmed `hotfix/*`), `git fetch origin --tags`, branch not behind `origin`, and target tag `vX.Y.Z` unused locally and on `origin`.
2. Displays commits since the previous `v*` tag to help choose the right bump.
3. Runs local verification checks before mutating any file.
4. Prints a release summary and asks for confirmation before editing `package.json` (and promoting `## [Unreleased]` in `CHANGELOG.md` on stable releases), committing `release vX.Y.Z` (skipped when no files change), and creating annotated tag `vX.Y.Z`.
5. Prompts `Push ... to origin now? [y/N]`. If declined (or if push fails), prints the exact `git push` and local undo commands.

## Changelog

User- and operator-facing changes are maintained in `CHANGELOG.md` under `## [Unreleased]` following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/):

- Add concise entries for notable features, bug fixes, security fixes, and upgrade notes as changes land; omit internal refactors.
- Stable releases (`vX.Y.Z`) automatically stamp `## [Unreleased]` into `## [X.Y.Z] - YYYY-MM-DD` and update comparison links during `bun run release` (or reuse an existing `## [X.Y.Z]` section if already stamped).
- Pre-releases (`vX.Y.Z-rcN`) leave `CHANGELOG.md` untouched and fall back to GitHub's auto-generated release notes.

## Versioning & Channels

- **Pre-1.0 (`0.1.x`)**: `1.0.0` is deferred until real deployments have upgraded across migrations without hand-holding and the config/env surface settles.
- **Stable (`vX.Y.Z`)**: publishes versioned GHCR multi-arch image (`ghcr.io/chronigram/chronigram:vX.Y.Z`), promotes `:latest` after all builds and smoke tests pass, and publishes a GitHub Release marked as Latest.
- **Pre-release (`vX.Y.Z-rcN`)**: publishes the versioned GHCR image, skips `:latest`, and marks the GitHub Release as Pre-release. Graduate to stable with `bun run release graduate`.
- **Hotfix branches (`hotfix/*`)**: allowed for code-only fixes when `main` has unreleased work. Never put schema migrations on a hotfix branch; fix forward on `main` instead.

## Automated Pipeline

Pushing a `v*` tag triggers `.github/workflows/release.yml`:

1. **`verify`**: confirms `package.json` matches the tag and runs `typecheck`, `lint`, `fmt:check`, `COMPILE_SMOKE=1 bun test`, and `bun run build`.
2. **Parallel builds**: compiles 5 standalone binaries (`linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`, `windows-x64`; x64 uses `-baseline` for broad CPU compatibility) and builds native `amd64`/`arm64` Docker images pushed to GHCR by digest.
3. **`docker-merge` & `compose-smoke`**: merges digests into the versioned multi-arch manifest and boots it with `compose.yaml` to verify `/health` and version.
4. **Publish**: promotes `:latest` (stable releases only) and creates the GitHub Release with standalone binaries, `SHA256SUMS`, and the matching `CHANGELOG.md` section (falling back to auto-generated release notes when no entry exists, such as for pre-releases).

## If CI Fails After Pushing

- **Transient failure** (runner/network flake): re-run failed jobs in GitHub Actions.
- **Code fix needed before a GitHub Release is published**: delete the remote and local tag, commit the fix, and re-tag the same version:
  ```bash
  git push origin :refs/tags/vX.Y.Z && git tag -d vX.Y.Z
  # commit fix
  bun run release keep
  ```
- **Code fix needed after a GitHub Release is already published**: never overwrite a published tag. Commit the fix and cut the next patch version with `bun run release patch`.
