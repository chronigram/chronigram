import type { Logger } from "@logtape/logtape";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  clearShutdownHooksForTesting,
  registerShutdown,
  runShutdownHooks
} from "./shutdown";

const dummyLogger = {
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {}
} as unknown as Logger;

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

  test("self-unregistering hook does not starve later hooks", async () => {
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

    expect(executed).toEqual(["A", "B"]);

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
});
