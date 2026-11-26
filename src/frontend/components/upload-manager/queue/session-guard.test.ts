import { expect, test } from "bun:test";

import type { SessionUserId } from "@/frontend/api/auth";

import { createUploadSessionGuard } from "./session-guard";

function guardHarness(initial: SessionUserId) {
  let listener: ((userId: SessionUserId) => void) | undefined;
  let subscriptions = 0;
  let clears = 0;
  const start = createUploadSessionGuard({
    subscribe: nextListener => {
      subscriptions += 1;
      listener = nextListener;
      nextListener(initial);
      return () => {};
    },
    clearUploads: () => {
      clears += 1;
    }
  });

  return {
    start,
    emit(userId: SessionUserId) {
      listener?.(userId);
    },
    counts: () => ({ subscriptions, clears })
  };
}

test("initial anonymous or pending sessions becoming authenticated do not clear", () => {
  for (const initial of [undefined, null]) {
    const harness = guardHarness(initial);
    harness.start();
    harness.emit("owner-a");
    expect(harness.counts().clears).toBe(0);
  }
});

test("sign-out and account switches each clear once", () => {
  const signOut = guardHarness("owner-a");
  signOut.start();
  signOut.emit(null);
  expect(signOut.counts().clears).toBe(1);

  const switchAccount = guardHarness("owner-a");
  switchAccount.start();
  switchAccount.emit("owner-b");
  expect(switchAccount.counts().clears).toBe(1);
});

test("identical identities do not clear and starting twice subscribes once", () => {
  const harness = guardHarness("owner-a");
  harness.start();
  harness.start();
  harness.emit("owner-a");
  harness.emit("owner-a");

  expect(harness.counts()).toEqual({ subscriptions: 1, clears: 0 });
});
