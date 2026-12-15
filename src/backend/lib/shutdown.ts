import { dispose } from "@logtape/logtape";
import type { Logger } from "@logtape/logtape";

import { formatDuration, logFormat } from "./logger";

// Module-level (not a closure) so a second signal on a later tick still sees a
// shutdown in progress and forces exit.
let shuttingDown = false;

interface ShutdownHook {
  name: string;
  fn: () => Promise<void> | void;
}

const hooks: ShutdownHook[] = [];

export function registerShutdown(
  name: string,
  fn: () => Promise<void> | void
): () => void {
  if (hooks.some(h => h.name === name)) {
    // console directly: registration may run before loggers are ready
    console.warn(`[shutdown] duplicate shutdown hook "${name}" registered`);
    return () => {};
  }
  hooks.push({ name, fn });
  return () => {
    const index = hooks.findIndex(h => h.name === name);
    if (index !== -1) {
      hooks.splice(index, 1);
    }
  };
}

type ShutdownPhaseReporter = (phase: string) => void;

export async function runShutdownHooks(
  log: Logger,
  onPhase?: ShutdownPhaseReporter
): Promise<string[]> {
  // Snapshot hooks before iterating so self-unregistering hooks do not skip
  // subsequent hooks; reverse order stops workers before SQLite closes.
  const failedHooks: string[] = [];
  for (const { name, fn } of [...hooks].reverse()) {
    onPhase?.(`hook:${name}`);
    try {
      await fn();
    } catch (err) {
      log.error("shutdown hook failed", { hook: name, err });
      failedHooks.push(name);
    }
  }
  return failedHooks;
}

// For testing only: isolates test hooks from background hooks (e.g. sqlite).
export function clearShutdownHooksForTesting(): () => void {
  const saved = [...hooks];
  hooks.length = 0;
  return () => {
    hooks.length = 0;
    hooks.push(...saved);
  };
}

interface SignalHandlerOptions {
  stop: () => Promise<unknown>;
  onShutdown: (onPhase: ShutdownPhaseReporter) => Promise<string[] | void>;
  timeoutMs: number;
  log: Logger;
  startedAt: number;
}

const SHUTDOWN_SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];

// 128 + signum: SIGINT -> 130, SIGTERM -> 143
function exitCodeFor(signal: NodeJS.Signals): number {
  const signum = signal === "SIGINT" ? 2 : signal === "SIGTERM" ? 15 : 0;
  return 128 + signum;
}

export function installSignalHandlers(opts: SignalHandlerOptions): void {
  const { stop, onShutdown, timeoutMs, log, startedAt } = opts;
  shuttingDown = false;

  const handler = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      log.warn("second {signal} received, forcing exit", { signal });
      process.off(signal, handler);
      process.exit(exitCodeFor(signal));
      return;
    }
    shuttingDown = true;

    const shutdownStart = performance.now();
    let currentPhase = "draining http server";
    let failedHooks: string[] = [];
    let timedOut = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    log.info("shutting down ({signal}), draining requests...", { signal });

    const graceful = (async () => {
      // Bun server.stop() drains in-flight requests without cancelling them.
      await stop();
      const hookFailures = await onShutdown(phase => {
        currentPhase = phase;
      });
      failedHooks = hookFailures ?? [];
      const durationMs = Math.round(performance.now() - shutdownStart);
      const uptimeMs = Math.max(0, Date.now() - startedAt);
      const completionProps =
        logFormat === "json" ? { signal, durationMs, uptimeMs } : undefined;
      if (failedHooks.length === 0) {
        const message = `Chronigram stopped cleanly in ${formatDuration(durationMs)} (uptime ${formatDuration(uptimeMs)})`;
        if (completionProps) log.info(message, completionProps);
        else log.info(message);
      } else {
        log.warn(
          `Chronigram stopped with errors in ${formatDuration(durationMs)} (uptime ${formatDuration(uptimeMs)})`,
          completionProps
            ? { ...completionProps, failedHooks }
            : { failedHooks }
        );
      }
      currentPhase = "flushing logs";
      // dispose sinks LAST — load-bearing once a Disposable sink is added.
      await dispose();
    })();

    const timer = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        reject(new Error("shutdown timeout"));
      }, timeoutMs);
      timeoutHandle.unref?.();
    });

    Promise.race([graceful, timer])
      .then(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        for (const sig of SHUTDOWN_SIGNALS) process.off(sig, handler);
        process.exit(0);
      })
      .catch(err => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (timedOut) {
          log.error(
            "shutdown timed out after {timeoutMs}ms during {phase}, forcing exit",
            { timeoutMs, phase: currentPhase }
          );
        } else {
          log.error("shutdown failed", { err });
        }
        for (const sig of SHUTDOWN_SIGNALS) process.off(sig, handler);
        process.exit(1);
      });
  };

  // off before on: avoids stacking handlers when Bun --hot re-evaluates this module.
  for (const sig of SHUTDOWN_SIGNALS) {
    process.off(sig, handler);
    process.on(sig, handler);
  }
}
