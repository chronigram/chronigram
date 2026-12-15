import { getLogger } from "@/backend/lib/logger";
import { compareSemver, parseSemver } from "@/backend/lib/semver";
import type { ParsedSemver } from "@/backend/lib/semver";
import { registerShutdown } from "@/backend/lib/shutdown";

import { ReleaseManifestSchema } from "./model";
import type { ReleaseManifestEntry, UpdateStatus } from "./model";

const log = getLogger(["app", "system", "update-checker"]);

const GITHUB_REPO = "chronigram/chronigram";
const MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_REPO}/release-manifest/manifest.json`;
const UPDATE_CHECK_INITIAL_DELAY_MS = 5_000;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_CHECK_INITIAL_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];
const UPDATE_CHECK_TIMEOUT_MS = 10_000;

interface ReleaseCandidate {
  version: ParsedSemver;
  releaseUrl: string | null;
}

function sanitizeReleaseUrl(raw: string): string | null {
  if (!raw) {
    return null;
  }
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "github.com" ||
      url.port !== "" ||
      !url.pathname.startsWith(`/${GITHUB_REPO}/`)
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function toCandidate(
  entry: ReleaseManifestEntry | null,
  allowPrerelease: boolean
): ReleaseCandidate | null {
  if (!entry) {
    return null;
  }
  const version = parseSemver(entry.version);
  if (!version) {
    return null;
  }
  if (!allowPrerelease && version.prerelease.length > 0) {
    return null;
  }
  return { version, releaseUrl: sanitizeReleaseUrl(entry.releaseUrl) };
}

function retryAfterDelayMs(response: Response, now: () => Date): number | null {
  const retryAfter = response.headers.get("Retry-After")?.trim() ?? "";
  if (!retryAfter) {
    return null;
  }
  const retryAfterSeconds = Number(retryAfter);
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    return retryAfterSeconds * 1000;
  }
  const retryAfterDateMs = Date.parse(retryAfter);
  if (!Number.isNaN(retryAfterDateMs)) {
    return Math.max(0, retryAfterDateMs - now().getTime());
  }
  return null;
}

export interface UpdateCheckerOptions {
  version?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  initialDelayMs?: number;
  intervalMs?: number;
  retryDelaysMs?: readonly number[];
  timeoutMs?: number;
}

interface UpdateChecker {
  getStatus(): UpdateStatus;
  checkOnce(): Promise<UpdateStatus>;
  start(): () => void;
}

export function createUpdateChecker(
  options: UpdateCheckerOptions = {}
): UpdateChecker {
  const versionInput =
    options.version ?? process.env.CHRONIGRAM_VERSION ?? "dev";
  const parsedCurrent = parseSemver(versionInput);
  const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
  const nowFn = options.now ?? (() => new Date());
  const initialDelayMs =
    options.initialDelayMs ?? UPDATE_CHECK_INITIAL_DELAY_MS;
  const intervalMs = options.intervalMs ?? UPDATE_CHECK_INTERVAL_MS;
  const retryDelaysMs =
    options.retryDelaysMs ?? UPDATE_CHECK_INITIAL_RETRY_DELAYS_MS;
  const timeoutMs = options.timeoutMs ?? UPDATE_CHECK_TIMEOUT_MS;
  const isPrereleaseChannel =
    parsedCurrent !== null && parsedCurrent.prerelease.length > 0;

  let status: UpdateStatus = { status: "unavailable" };
  let etag: string | null = null;
  let initialFailureCount = 0;
  let lastLoggedVersion: string | null = null;
  let stopRunner: (() => void) | null = null;

  const failureDelayMs = (response?: Response): number => {
    let plannedDelay: number;
    if (
      status.status === "unavailable" &&
      initialFailureCount < retryDelaysMs.length
    ) {
      plannedDelay = retryDelaysMs[initialFailureCount] ?? intervalMs;
      initialFailureCount++;
    } else {
      plannedDelay = intervalMs;
    }
    if (
      response &&
      (response.status === 403 ||
        response.status === 429 ||
        response.status === 503)
    ) {
      const retryAfterDelay = retryAfterDelayMs(response, nowFn);
      if (retryAfterDelay !== null) {
        plannedDelay = Math.max(
          plannedDelay,
          Math.min(retryAfterDelay, intervalMs)
        );
      }
    }
    return plannedDelay;
  };

  const performCheck = async (
    shutdownSignal?: AbortSignal
  ): Promise<{ status: UpdateStatus; nextDelayMs: number }> => {
    if (!parsedCurrent) {
      return { status, nextDelayMs: intervalMs };
    }
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `chronigram/${parsedCurrent.raw}`
    };
    if (etag !== null && status.status !== "unavailable") {
      headers["If-None-Match"] = etag;
    }
    try {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = shutdownSignal
        ? AbortSignal.any([shutdownSignal, timeoutSignal])
        : timeoutSignal;
      const response = await fetchFn(MANIFEST_URL, { headers, signal });
      if (shutdownSignal?.aborted) {
        return { status, nextDelayMs: intervalMs };
      }
      if (response.status === 304) {
        if (status.status !== "unavailable") {
          status = { ...status, checkedAt: nowFn().toISOString() };
          initialFailureCount = 0;
          log.debug("update check not modified", {
            version: parsedCurrent.raw
          });
          return { status, nextDelayMs: intervalMs };
        }
        etag = null;
        log.warn("update check returned 304 without a cached status", {
          version: parsedCurrent.raw
        });
        return { status, nextDelayMs: failureDelayMs() };
      }
      if (response.status === 404) {
        log.debug("release manifest not found", {
          version: parsedCurrent.raw
        });
        return { status, nextDelayMs: intervalMs };
      }
      if (!response.ok) {
        log.warn("update check failed", {
          version: parsedCurrent.raw,
          httpStatus: response.status
        });
        return { status, nextDelayMs: failureDelayMs(response) };
      }
      const payload: unknown = await response.json();
      if (shutdownSignal?.aborted) {
        return { status, nextDelayMs: intervalMs };
      }
      const manifest = ReleaseManifestSchema.parse(payload);
      let candidate: ReleaseCandidate | null;
      if (isPrereleaseChannel) {
        const stableCandidate = toCandidate(manifest.releases.stable, true);
        const prereleaseCandidate = toCandidate(
          manifest.releases.prerelease,
          true
        );
        if (stableCandidate && prereleaseCandidate) {
          candidate =
            compareSemver(
              stableCandidate.version,
              prereleaseCandidate.version
            ) >= 0
              ? stableCandidate
              : prereleaseCandidate;
        } else {
          candidate = stableCandidate ?? prereleaseCandidate;
        }
      } else {
        candidate = toCandidate(manifest.releases.stable, false);
      }
      if (!candidate) {
        log.debug("no eligible release found", {
          version: parsedCurrent.raw
        });
        return { status, nextDelayMs: intervalMs };
      }
      const checkedAt = nowFn().toISOString();
      etag = response.headers.get("ETag");
      initialFailureCount = 0;
      if (compareSemver(candidate.version, parsedCurrent) > 0) {
        status = {
          status: "available",
          latestVersion: candidate.version.raw,
          releaseUrl: candidate.releaseUrl,
          checkedAt
        };
        if (candidate.version.raw !== lastLoggedVersion) {
          lastLoggedVersion = candidate.version.raw;
          log.info("update available", {
            currentVersion: parsedCurrent.raw,
            latestVersion: candidate.version.raw,
            releaseUrl: candidate.releaseUrl
          });
        }
      } else {
        status = { status: "up-to-date", checkedAt };
        log.debug("up to date", {
          version: parsedCurrent.raw,
          latestVersion: candidate.version.raw
        });
      }
      return { status, nextDelayMs: intervalMs };
    } catch (err) {
      if (shutdownSignal?.aborted) {
        return { status, nextDelayMs: intervalMs };
      }
      log.warn("update check failed", {
        version: parsedCurrent.raw,
        err
      });
      return { status, nextDelayMs: failureDelayMs() };
    }
  };

  return {
    getStatus: () => status,
    checkOnce: async () => {
      const result = await performCheck();
      return result.status;
    },
    start: () => {
      if (!parsedCurrent) {
        log.debug("update checker skipped for non-release version", {
          version: versionInput
        });
        return () => {};
      }
      if (stopRunner) {
        stopRunner();
      }
      const controller = new AbortController();
      let localTimer: Timer | null = null;
      const scheduleNext = (delayMs: number): void => {
        if (controller.signal.aborted) {
          return;
        }
        localTimer = setTimeout(() => {
          localTimer = null;
          void runOnce();
        }, delayMs);
        if (localTimer.unref) {
          localTimer.unref();
        }
      };
      const runOnce = async (): Promise<void> => {
        const result = await performCheck(controller.signal);
        if (!controller.signal.aborted) {
          scheduleNext(result.nextDelayMs);
        }
      };
      scheduleNext(initialDelayMs);
      const stop = (): void => {
        if (stopRunner === stop) {
          stopRunner = null;
        }
        if (localTimer) {
          clearTimeout(localTimer);
          localTimer = null;
        }
        controller.abort();
      };
      stopRunner = stop;
      return stop;
    }
  };
}

let activeChecker: UpdateChecker | null = null;
let stopActiveChecker: (() => void) | null = null;

export function getUpdateStatus(): UpdateStatus {
  return activeChecker?.getStatus() ?? { status: "unavailable" };
}

export function startUpdateChecker(): () => void {
  if (stopActiveChecker) {
    stopActiveChecker();
  }
  const checker = createUpdateChecker();
  activeChecker = checker;
  const stop = checker.start();
  const unregister = registerShutdown("update-checker", stop);
  const cleanup = (): void => {
    stop();
    unregister();
    if (stopActiveChecker === cleanup) {
      stopActiveChecker = null;
      activeChecker = null;
    }
  };
  stopActiveChecker = cleanup;
  return cleanup;
}
