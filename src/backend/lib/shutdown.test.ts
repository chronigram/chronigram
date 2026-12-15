import type { Logger } from "@logtape/logtape";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";

import {
  clearShutdownHooksForTesting,
  installSignalHandlers,
  registerShutdown,
  runShutdownHooks
} from "./shutdown";

interface CapturedLog {
  level: string;
  message: string;
  properties?: Record<string, unknown>;
}

function createCaptureLogger(): {
  logger: Logger;
  calls: CapturedLog[];
} {
  const calls: CapturedLog[] = [];
  const push =
    (level: string) =>
    (message: unknown, properties?: Record<string, unknown>) => {
      calls.push({
        level,
        message:
          typeof message === "string" ? message : JSON.stringify(message),
        properties
      });
    };
  const logger = {
    trace: push("trace"),
    debug: push("debug"),
    info: push("info"),
    warn: push("warning"),
    warning: push("warning"),
    error: push("error"),
    fatal: push("fatal")
  } as unknown as Logger;
  return { logger, calls };
}

const dummyLogger = createCaptureLogger().logger;

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 1000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("timed out waiting for condition");
    }
    await Bun.sleep(5);
  }
}

function captureProcess(): {
  handlers: Map<string, (signal: NodeJS.Signals) => void>;
  exitCodes: number[];
  restore: () => void;
} {
  const handlers = new Map<string, (signal: NodeJS.Signals) => void>();
  const exitCodes: number[] = [];
  const onSpy = spyOn(process, "on").mockImplementation(((
    event: string,
    listener: (signal: NodeJS.Signals) => void
  ) => {
    handlers.set(event, listener);
    return process;
  }) as typeof process.on);
  const offSpy = spyOn(process, "off").mockImplementation(
    (() => process) as typeof process.off
  );
  const exitSpy = spyOn(process, "exit").mockImplementation(((
    code?: number
  ) => {
    exitCodes.push(code ?? 0);
    return undefined as never;
  }) as typeof process.exit);

  return {
    handlers,
    exitCodes,
    restore: () => {
      onSpy.mockRestore();
      offSpy.mockRestore();
      exitSpy.mockRestore();
    }
  };
}

describe("shutdown hooks", () => {
  let restoreHooks: () => void;

  beforeEach(() => {
    restoreHooks = clearShutdownHooksForTesting();
  });

  afterEach(() => {
    restoreHooks?.();
  });

  test("disposer removes its hook", async () => {
    let called = false;
    const dispose = registerShutdown("test-disposer-removes", () => {
      called = true;
    });

    dispose();
    await runShutdownHooks(dummyLogger);

    expect(called).toBe(false);
  });

  test("executes hooks in LIFO order", async () => {
    const executed: string[] = [];
    registerShutdown("test-lifo-a", () => {
      executed.push("A");
    });
    registerShutdown("test-lifo-b", () => {
      executed.push("B");
    });
    registerShutdown("test-lifo-c", () => {
      executed.push("C");
    });

    await runShutdownHooks(dummyLogger);

    expect(executed).toEqual(["C", "B", "A"]);
  });

  test("self-unregistering hook does not starve other hooks", async () => {
    const executed: string[] = [];
    let disposeA: () => void = () => {};

    disposeA = registerShutdown("test-self-unregister-a", () => {
      disposeA();
      executed.push("A");
    });

    const disposeB = registerShutdown("test-self-unregister-b", () => {
      executed.push("B");
    });

    await runShutdownHooks(dummyLogger);

    expect(executed).toEqual(["B", "A"]);

    disposeB();
  });

  test("duplicate-name rejection returns a no-op disposer", async () => {
    const executed: string[] = [];
    const disposeA = registerShutdown("test-duplicate-name", () => {
      executed.push("A");
    });

    const originalWarn = console.warn;
    let warnMsg = "";
    console.warn = (msg: unknown) => {
      warnMsg = String(msg);
    };

    let disposeDup: () => void = () => {};
    try {
      disposeDup = registerShutdown("test-duplicate-name", () => {
        executed.push("DUP");
      });
    } finally {
      console.warn = originalWarn;
    }

    expect(warnMsg).toContain('duplicate shutdown hook "test-duplicate-name"');

    // Calling the second disposer must be a no-op and NOT remove A.
    disposeDup();

    await runShutdownHooks(dummyLogger);

    expect(executed).toEqual(["A"]);

    disposeA();
  });

  test("logs and returns failed hook names while continuing remaining hooks", async () => {
    const { logger, calls } = createCaptureLogger();
    const phases: string[] = [];
    const executed: string[] = [];

    registerShutdown("test-fail-healthy", () => {
      executed.push("healthy");
    });
    registerShutdown("test-fail-broken", () => {
      executed.push("broken");
      throw new Error("cleanup failed");
    });

    const failed = await runShutdownHooks(logger, phase => {
      phases.push(phase);
    });

    expect(executed).toEqual(["broken", "healthy"]);
    expect(failed).toEqual(["test-fail-broken"]);
    expect(phases).toEqual(["hook:test-fail-broken", "hook:test-fail-healthy"]);
    const failure = calls.find(
      call => call.level === "error" && call.message === "shutdown hook failed"
    );
    expect(failure?.properties).toMatchObject({
      hook: "test-fail-broken",
      err: expect.any(Error)
    });
  });
});

describe("signal handlers", () => {
  let restoreHooks: () => void;

  beforeEach(() => {
    restoreHooks = clearShutdownHooksForTesting();
  });

  afterEach(() => {
    restoreHooks?.();
  });

  test("logs shutdown start and clean summary with duration and uptime", async () => {
    const { logger, calls } = createCaptureLogger();
    const proc = captureProcess();
    let stopCalled = false;

    try {
      installSignalHandlers({
        stop: async () => {
          stopCalled = true;
        },
        onShutdown: async () => [],
        timeoutMs: 1000,
        log: logger,
        startedAt: Date.now() - 5_000
      });

      proc.handlers.get("SIGINT")!("SIGINT");
      await waitUntil(() => proc.exitCodes.length > 0);

      expect(stopCalled).toBe(true);
      expect(proc.exitCodes).toEqual([0]);

      const start = calls.find(call =>
        call.message.startsWith("shutting down ({signal})")
      );
      expect(start?.level).toBe("info");
      expect(start?.message).toBe(
        "shutting down ({signal}), draining requests..."
      );
      expect(start?.properties).toEqual({ signal: "SIGINT" });

      const summary = calls.find(call =>
        call.message.startsWith("Chronigram stopped cleanly")
      );
      expect(summary?.level).toBe("info");
      expect(summary?.message).toMatch(
        /^Chronigram stopped cleanly in \d+(ms|s) \(uptime 5s\)$/
      );
      expect(summary?.properties).toBeUndefined();
    } finally {
      proc.restore();
    }
  });

  test("logs a warning summary naming failed hooks", async () => {
    const { logger, calls } = createCaptureLogger();
    const proc = captureProcess();
    registerShutdown("test-signal-healthy", () => {});
    registerShutdown("test-signal-broken", () => {
      throw new Error("hook failed");
    });

    try {
      installSignalHandlers({
        stop: async () => {},
        onShutdown: onPhase => runShutdownHooks(logger, onPhase),
        timeoutMs: 1000,
        log: logger,
        startedAt: Date.now() - 2_000
      });

      proc.handlers.get("SIGTERM")!("SIGTERM");
      await waitUntil(() => proc.exitCodes.length > 0);

      expect(proc.exitCodes).toEqual([0]);
      const failure = calls.find(
        call =>
          call.level === "error" && call.message === "shutdown hook failed"
      );
      expect(failure?.properties).toMatchObject({
        hook: "test-signal-broken",
        err: expect.any(Error)
      });

      const summary = calls.find(call =>
        call.message.startsWith("Chronigram stopped with errors")
      );
      expect(summary?.level).toBe("warning");
      expect(summary?.properties).toEqual({
        failedHooks: ["test-signal-broken"]
      });
    } finally {
      proc.restore();
    }
  });

  test("reports the hung hook phase when shutdown times out", async () => {
    const { logger, calls } = createCaptureLogger();
    const proc = captureProcess();
    registerShutdown("test-signal-hung", () => new Promise<void>(() => {}));

    try {
      installSignalHandlers({
        stop: async () => {},
        onShutdown: onPhase => runShutdownHooks(logger, onPhase),
        timeoutMs: 20,
        log: logger,
        startedAt: Date.now()
      });

      proc.handlers.get("SIGINT")!("SIGINT");
      await waitUntil(() => proc.exitCodes.length > 0);

      expect(proc.exitCodes).toEqual([1]);
      const timeout = calls.find(
        call =>
          call.level === "error" && call.message.includes("shutdown timed out")
      );
      expect(timeout?.message).toBe(
        "shutdown timed out after {timeoutMs}ms during {phase}, forcing exit"
      );
      expect(timeout?.properties).toEqual({
        timeoutMs: 20,
        phase: "hook:test-signal-hung"
      });
    } finally {
      proc.restore();
    }
  });

  test("second signal forces exit with the signal exit code", async () => {
    const { logger, calls } = createCaptureLogger();
    const proc = captureProcess();
    let releaseStop!: () => void;
    const stopPromise = new Promise<void>(resolve => {
      releaseStop = resolve;
    });

    try {
      installSignalHandlers({
        stop: () => stopPromise,
        onShutdown: async () => [],
        timeoutMs: 5000,
        log: logger,
        startedAt: Date.now()
      });

      const handler = proc.handlers.get("SIGINT")!;
      handler("SIGINT");
      await waitUntil(() =>
        calls.some(
          call =>
            call.message === "shutting down ({signal}), draining requests..."
        )
      );

      handler("SIGINT");
      await waitUntil(() => proc.exitCodes.length >= 1);
      expect(proc.exitCodes[0]).toBe(130);

      const second = calls.find(
        call =>
          call.level === "warning" &&
          call.message === "second {signal} received, forcing exit"
      );
      expect(second?.properties).toEqual({ signal: "SIGINT" });

      releaseStop();
      await waitUntil(() => proc.exitCodes.length >= 2);
      expect(proc.exitCodes).toEqual([130, 0]);
    } finally {
      proc.restore();
    }
  });
});
