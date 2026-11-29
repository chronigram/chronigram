import { afterEach, beforeEach, expect, test, spyOn } from "bun:test";

import {
  _resetForTesting,
  dismissCrash,
  getSnapshot,
  isMutedScriptError,
  reportCrash,
  startGlobalErrorReporting,
  subscribe
} from "./global-errors";

const originalWindow = globalThis.window;

let consoleErrorSpy: ReturnType<typeof spyOn>;

beforeEach(() => {
  consoleErrorSpy = spyOn(console, "error").mockImplementation(() => {});
  _resetForTesting();
});

afterEach(() => {
  _resetForTesting();
  consoleErrorSpy.mockRestore();
  globalThis.window = originalWindow;
});

test("subscriber notification: notifies on reportCrash and dismissCrash, and stops after unsubscribe", () => {
  let callCount = 0;
  const unsubscribe = subscribe(() => {
    callCount += 1;
  });

  expect(getSnapshot()).toBeNull();
  expect(callCount).toBe(0);

  reportCrash(new Error("first crash"));
  expect(callCount).toBe(1);
  const snap1 = getSnapshot();
  expect(snap1?.message).toBe("Error: first crash");
  expect(snap1?.occurrences).toBe(1);

  dismissCrash();
  expect(callCount).toBe(2);
  expect(getSnapshot()).toBeNull();

  unsubscribe();
  reportCrash(new Error("second crash"));
  expect(callCount).toBe(2);
  expect(getSnapshot()?.message).toBe("Error: second crash");
});

test("dedup / occurrence counting per D4: same error increments count without changing key", () => {
  reportCrash(new TypeError("crypto.randomUUID is not a function"));
  const snap1 = getSnapshot();
  expect(snap1).not.toBeNull();
  const initialKey = snap1!.key;
  expect(snap1!.message).toBe("TypeError: crypto.randomUUID is not a function");
  expect(snap1!.occurrences).toBe(1);

  reportCrash(new TypeError("crypto.randomUUID is not a function"));
  const snap2 = getSnapshot();
  expect(snap2!.key).toBe(initialKey);
  expect(snap2!.occurrences).toBe(2);

  reportCrash(new TypeError("crypto.randomUUID is not a function"));
  const snap3 = getSnapshot();
  expect(snap3!.key).toBe(initialKey);
  expect(snap3!.occurrences).toBe(3);

  // A different error creates a new crash entry with occurrences reset to 1
  reportCrash(new Error("something else broke"));
  const snap4 = getSnapshot();
  expect(snap4!.key).not.toBe(initialKey);
  expect(snap4!.message).toBe("Error: something else broke");
  expect(snap4!.occurrences).toBe(1);

  // Dismiss clears the store
  dismissCrash();
  expect(getSnapshot()).toBeNull();

  // Subsequent occurrence starts count at 1 again
  reportCrash(new TypeError("crypto.randomUUID is not a function"));
  const snap5 = getSnapshot();
  expect(snap5!.occurrences).toBe(1);
});

test("ensures detail always includes error name and message when stack omits them (Safari/WebKit/Firefox)", () => {
  const err = new TypeError("crypto.randomUUID is not a function");
  // Simulate WebKit/Safari stack which only contains stack frames without name/message
  err.stack =
    "handleSelect@http://localhost/app.js:202:20\nexecuteDispatch@http://localhost/app.js:19116:9";

  reportCrash(err);
  const snap = getSnapshot();
  expect(snap?.message).toBe("TypeError: crypto.randomUUID is not a function");
  expect(snap?.detail).toBe(
    "TypeError: crypto.randomUUID is not a function\nhandleSelect@http://localhost/app.js:202:20\nexecuteDispatch@http://localhost/app.js:19116:9"
  );
});

test("always logs to console.error first on reportCrash", () => {
  const err = new Error("logged error");
  reportCrash(err);
  expect(consoleErrorSpy).toHaveBeenCalledWith(err);
});

test("handles non-Error objects, strings, and missing errors gracefully", () => {
  reportCrash("plain string failure");
  expect(getSnapshot()?.message).toBe("plain string failure");

  reportCrash({ message: "custom obj error", stack: "custom stack" });
  const objSnap = getSnapshot();
  expect(objSnap?.message).toBe("custom obj error");
  expect(objSnap?.detail).toBe("custom obj error\ncustom stack");

  reportCrash(null);
  expect(getSnapshot()?.message).toBe("Unknown error");

  reportCrash(undefined);
  expect(getSnapshot()?.message).toBe("Unknown error");
});

test("listener wiring: ErrorEvent dispatches through window error listener", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  const err = new Error("event error");
  const event = new ErrorEvent("error", { error: err });
  window.dispatchEvent(event);

  const snapshot = getSnapshot();
  expect(snapshot?.message).toBe("Error: event error");
  expect(snapshot?.occurrences).toBe(1);
});

test("listener wiring: ErrorEvent falls back to event.message when error is undefined", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  const event = new ErrorEvent("error", {
    message: "Uncaught runtime failure",
    filename: "http://localhost/app.js",
    lineno: 42,
    colno: 7
  });
  window.dispatchEvent(event);

  const snapshot = getSnapshot();
  expect(snapshot?.message).toBe("Uncaught runtime failure");
  expect(snapshot?.occurrences).toBe(1);
});

test("listener wiring: muted 'Script error.' event is ignored entirely", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  const event = new ErrorEvent("error", {
    message: "Script error.",
    filename: "",
    lineno: 0,
    colno: 0
  });
  window.dispatchEvent(event);

  expect(getSnapshot()).toBeNull();
  expect(consoleErrorSpy).not.toHaveBeenCalled();
});

test("listener wiring: muted 'Script error' variants are ignored regardless of case and whitespace", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  for (const message of [
    "Script error",
    "  Script error.  ",
    "sCrIpT eRrOr",
    "\nscript error.\t"
  ]) {
    window.dispatchEvent(
      new ErrorEvent("error", {
        message,
        filename: "",
        lineno: 0,
        colno: 0
      })
    );
  }

  expect(getSnapshot()).toBeNull();
  expect(consoleErrorSpy).not.toHaveBeenCalled();
});

test("listener wiring: 'Script error.' message with a real error object is still reported", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  const event = new ErrorEvent("error", {
    message: "Script error.",
    error: new Error("Script error.")
  });
  window.dispatchEvent(event);

  expect(getSnapshot()?.message).toBe("Error: Script error.");
  expect(getSnapshot()?.occurrences).toBe(1);
});

test("listener wiring: 'Script error.' message with filename or position is still reported", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  window.dispatchEvent(
    new ErrorEvent("error", {
      message: "Script error.",
      filename: "http://localhost/app.js",
      lineno: 0,
      colno: 0
    })
  );
  expect(getSnapshot()?.message).toBe("Script error.");
  dismissCrash();

  window.dispatchEvent(
    new ErrorEvent("error", {
      message: "Script error.",
      lineno: 12
    })
  );
  expect(getSnapshot()?.message).toBe("Script error.");
  dismissCrash();

  window.dispatchEvent(
    new ErrorEvent("error", {
      message: "Script error.",
      colno: 3
    })
  );
  expect(getSnapshot()?.message).toBe("Script error.");
});

test("isMutedScriptError: true only for the full muted-error signature", () => {
  const muted = new ErrorEvent("error", {
    message: "Script error.",
    filename: "",
    lineno: 0,
    colno: 0
  });
  expect(isMutedScriptError(muted)).toBe(true);
  expect(isMutedScriptError(new ErrorEvent("error"))).toBe(false);
  expect(isMutedScriptError(new ErrorEvent("error", { message: "boom" }))).toBe(
    false
  );
  expect(
    isMutedScriptError(new ErrorEvent("error", { message: "Script error" }))
  ).toBe(true);
  expect(
    isMutedScriptError(
      new ErrorEvent("error", { message: "Script error.", lineno: 1 })
    )
  ).toBe(false);
  expect(
    isMutedScriptError(
      new ErrorEvent("error", { message: "Script error.", colno: 1 })
    )
  ).toBe(false);
  expect(
    isMutedScriptError(
      new ErrorEvent("error", {
        message: "Script error.",
        filename: "http://localhost/app.js"
      })
    )
  ).toBe(false);

  expect(
    isMutedScriptError(
      new ErrorEvent("error", {
        message: "Script error.",
        error: new Error("Script error.")
      })
    )
  ).toBe(false);

  // Falsy thrown values are real errors, not muted ones (`== null`, not `!`).
  for (const thrown of [0, "", false]) {
    expect(
      isMutedScriptError(
        new ErrorEvent("error", { message: "Script error.", error: thrown })
      )
    ).toBe(false);
  }

  // A genuine same-origin error must never be treated as muted.
  expect(
    isMutedScriptError(
      new ErrorEvent("error", {
        message: "Error: real failure",
        filename: "http://localhost/app.js",
        lineno: 10,
        colno: 2
      })
    )
  ).toBe(false);
});

test("listener wiring: unhandledrejection calls preventDefault and reports reason", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  startGlobalErrorReporting();

  const rejectionEvent = new Event("unhandledrejection", { cancelable: true });
  Object.defineProperty(rejectionEvent, "reason", {
    value: new Error("unhandled rejection boom")
  });

  const dispatched = window.dispatchEvent(rejectionEvent);
  // dispatchEvent returns false when preventDefault is called on a cancelable event
  expect(dispatched).toBe(false);
  expect(rejectionEvent.defaultPrevented).toBe(true);

  const snapshot = getSnapshot();
  expect(snapshot?.message).toBe("Error: unhandled rejection boom");
  expect(snapshot?.occurrences).toBe(1);
});

test("double-start guard: calling startGlobalErrorReporting multiple times registers listeners once", () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;

  startGlobalErrorReporting();
  startGlobalErrorReporting();

  const err = new Error("single notification test");
  window.dispatchEvent(new ErrorEvent("error", { error: err }));

  // Should have triggered once (occurrences: 1, not 2)
  expect(getSnapshot()?.occurrences).toBe(1);
});
