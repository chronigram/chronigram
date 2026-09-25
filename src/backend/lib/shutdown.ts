import { dispose } from "@logtape/logtape";
import type { Logger } from "@logtape/logtape";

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

export async function runShutdownHooks(log: Logger): Promise<void> {
  // Snapshot hooks before iterating so self-unregistering hooks do not skip subsequent hooks during shutdown.
  for (const { name, fn } of [...hooks]) {
    try {
      await fn();
    } catch (err) {
      log.error("shutdown hook failed", { hook: name, err });
    }
  }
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
  onShutdown: () => Promise<void>;
  timeoutMs: number;
  log: Logger;
}

const SHUTDOWN_SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];

// 128 + signum: SIGINT -> 130, SIGTERM -> 143
function exitCodeFor(signal: NodeJS.Signals): number {
  const signum = signal === "SIGINT" ? 2 : signal === "SIGTERM" ? 15 : 0;
  return 128 + signum;
}

export function installSignalHandlers(opts: SignalHandlerOptions): void {
  const { stop, onShutdown, timeoutMs, log } = opts;

  const handler = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      log.warn("second signal received, forcing exit", { signal });
      process.off(signal, handler);
      process.exit(exitCodeFor(signal));
    }
    shuttingDown = true;

    log.info("shutdown signal received", { signal });

    const graceful = (async () => {
      // Bun server.stop() drains in-flight requests without cancelling them.
      await stop();
      await onShutdown();
      log.info("shutdown complete");
      // dispose sinks LAST — load-bearing once a Disposable sink is added.
      await dispose();
    })();

    const timer = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error("shutdown timeout")),
        timeoutMs
      ).unref();
    });

    Promise.race([graceful, timer])
      .then(() => {
        for (const sig of SHUTDOWN_SIGNALS) process.off(sig, handler);
        process.exit(0);
      })
      .catch(() => {
        log.error("shutdown timeout exceeded, forcing exit", { timeoutMs });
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
