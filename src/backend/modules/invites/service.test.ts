import { expect, test } from "bun:test";
import { and, eq, like } from "drizzle-orm";

import { account, user, verification } from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { BOOTSTRAP_ADMIN } from "@/backend/lib/bootstrap";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { bootstrapAdminId } from "@/backend/tests/helpers";
import { signIn } from "@/backend/tests/route-harness";
import { INVITE_TTL_MS } from "@/shared/invites";

import {
  acceptInvite,
  createInvite,
  listPendingInvites,
  reissueInvite,
  removeInvite,
  verifyInvite
} from "./service";

const RESET_PREFIX = "reset-password:";

function cleanupUser(email: string): void {
  db.delete(user).where(eq(user.email, email)).run();
}

async function adminHeaders(): Promise<Headers> {
  const cookie = await signIn(BOOTSTRAP_ADMIN.email, BOOTSTRAP_ADMIN.password);
  return new Headers({ cookie });
}

async function signInWorks(email: string, password: string): Promise<boolean> {
  try {
    await auth.api.signInEmail({ body: { email, password } });
    return true;
  } catch {
    return false;
  }
}

function tokenRowsFor(userId: string): number {
  return db
    .select()
    .from(verification)
    .where(like(verification.identifier, `${RESET_PREFIX}%`))
    .all()
    .filter(row => row.value === userId).length;
}

function freshEmail(tag: string): string {
  return `invite-${tag}-${crypto.randomUUID()}@example.test`;
}

test("createInvite in link mode provisions a credential-less member with a token", async () => {
  const email = freshEmail("link");
  const result = await createInvite(
    { name: "Link Member", email },
    await adminHeaders()
  );
  try {
    expect(result.invite).toBeDefined();
    expect(result.invite?.token).toHaveLength(32);
    const ttl = new Date(result.invite!.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(INVITE_TTL_MS - 60_000);
    expect(ttl).toBeLessThanOrEqual(INVITE_TTL_MS);

    const row = db.select().from(user).where(eq(user.id, result.user.id)).get();
    expect(row?.mustChangeCredentials).toBe(true);
    expect(row?.hasUserSetCredentials ?? false).toBe(false);
    expect(
      db.select().from(account).where(eq(account.userId, result.user.id)).all()
    ).toHaveLength(0);
    expect(tokenRowsFor(result.user.id)).toBe(1);
  } finally {
    cleanupUser(email);
  }
});

test("createInvite in password mode provisions a temp credential without a token", async () => {
  const email = freshEmail("password");
  const result = await createInvite(
    { name: "Password Member", email, password: "temp-pass-123" },
    await adminHeaders()
  );
  try {
    expect(result.invite).toBeUndefined();
    expect(rowMustChange(result.user.id)).toBe(true);
    expect(
      db
        .select()
        .from(account)
        .where(eq(account.userId, result.user.id))
        .all()
        .filter(a => a.providerId === "credential")
    ).toHaveLength(1);
    expect(tokenRowsFor(result.user.id)).toBe(0);
    expect(await signInWorks(email, "temp-pass-123")).toBe(true);
  } finally {
    cleanupUser(email);
  }
});

test("re-inviting a pending email reissues and revokes the previous token", async () => {
  const email = freshEmail("reissue");
  const first = await createInvite(
    { name: "Reissued Member", email },
    await adminHeaders()
  );
  const second = await createInvite(
    { name: "Reissued Member", email },
    await adminHeaders()
  );
  try {
    expect(second.user.id).toBe(first.user.id);
    expect(second.invite?.token).not.toBe(first.invite?.token);
    expect(() => verifyInvite(first.invite!.token)).toThrow(AppError);
    expect(verifyInvite(second.invite!.token).email).toBe(email);
  } finally {
    cleanupUser(email);
  }
});

test("re-inviting a pending email applies the submitted name and role", async () => {
  const email = freshEmail("reapply");
  const first = await createInvite(
    { name: "First Name", email },
    await adminHeaders()
  );
  const second = await createInvite(
    { name: "Second Name", email, role: "admin" },
    await adminHeaders()
  );
  try {
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.name).toBe("Second Name");
    const row = db.select().from(user).where(eq(user.id, first.user.id)).get();
    expect(row?.name).toBe("Second Name");
    expect(row?.role).toBe("admin");

    // Omitted role keeps the stored one instead of resetting it.
    await createInvite({ name: "Third Name", email }, await adminHeaders());
    const reread = db
      .select()
      .from(user)
      .where(eq(user.id, first.user.id))
      .get();
    expect(reread?.name).toBe("Third Name");
    expect(reread?.role).toBe("admin");
  } finally {
    cleanupUser(email);
  }
});

test("re-inviting with a password converts a pending member to a temp credential", async () => {
  const email = freshEmail("convert");
  const first = await createInvite(
    { name: "Converted Member", email },
    await adminHeaders()
  );
  const second = await createInvite(
    { name: "Converted Member", email, password: "new-temp-456" },
    await adminHeaders()
  );
  try {
    expect(second.user.id).toBe(first.user.id);
    expect(second.invite).toBeUndefined();
    expect(() => verifyInvite(first.invite!.token)).toThrow(AppError);
    expect(await signInWorks(email, "new-temp-456")).toBe(true);
  } finally {
    cleanupUser(email);
  }
});

test("re-inviting without a password disables the temp credential", async () => {
  const email = freshEmail("unlink");
  await createInvite(
    { name: "Unlinked Member", email, password: "temp-pass-123" },
    await adminHeaders()
  );
  const second = await createInvite(
    { name: "Unlinked Member", email },
    await adminHeaders()
  );
  try {
    expect(second.invite).toBeDefined();
    // Modes are exclusive: the temp password no longer signs in.
    expect(await signInWorks(email, "temp-pass-123")).toBe(false);
    expect(
      db
        .select()
        .from(account)
        .where(
          and(
            eq(account.userId, second.user.id),
            eq(account.providerId, "credential")
          )
        )
        .all()
    ).toHaveLength(0);
    expect(verifyInvite(second.invite!.token).email).toBe(email);
    expect(
      listPendingInvites().items.find(invite => invite.email === email)?.mode
    ).toBe("link");
  } finally {
    cleanupUser(email);
  }
});

test("reissue never deletes a credential the member chose themselves", async () => {
  const email = freshEmail("keepchosen");
  const issued = await createInvite(
    { name: "Kept Choice", email },
    await adminHeaders()
  );
  await acceptInvite({
    token: issued.invite!.token,
    newPassword: "chosen-pass-456"
  });
  try {
    const reissued = reissueInvite(issued.user.id);
    expect(verifyInvite(reissued.token).email).toBe(email);
    expect(await signInWorks(email, "chosen-pass-456")).toBe(true);
    expect(
      db
        .select()
        .from(account)
        .where(
          and(
            eq(account.userId, issued.user.id),
            eq(account.providerId, "credential")
          )
        )
        .all()
    ).toHaveLength(1);
  } finally {
    cleanupUser(email);
  }
});

test("createInvite rejects an onboarded email with a conflict", async () => {
  const email = freshEmail("done");
  await createInvite(
    { name: "Done Member", email, password: "temp-pass-123" },
    await adminHeaders()
  );
  try {
    db.update(user)
      .set({ mustChangeCredentials: false })
      .where(eq(user.email, email))
      .run();
    await expect(
      createInvite({ name: "Done Member", email }, await adminHeaders())
    ).rejects.toMatchObject({ status: 409 });
  } finally {
    cleanupUser(email);
  }
});

test("verifyInvite peeks without consuming the token", async () => {
  const email = freshEmail("peek");
  const result = await createInvite(
    { name: "Peek Member", email },
    await adminHeaders()
  );
  try {
    const preview = verifyInvite(result.invite!.token);
    expect(preview).toMatchObject({ name: "Peek Member", email });
    expect(verifyInvite(result.invite!.token).email).toBe(email);
  } finally {
    cleanupUser(email);
  }
});

test("verifyInvite rejects unknown and expired tokens", async () => {
  const email = freshEmail("expired");
  const result = await createInvite(
    { name: "Expired Member", email },
    await adminHeaders()
  );
  try {
    expect(() => verifyInvite("0".repeat(32))).toThrow(AppError);

    db.update(verification)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(
        eq(verification.identifier, `${RESET_PREFIX}${result.invite!.token}`)
      )
      .run();
    let thrown: AppError | undefined;
    try {
      verifyInvite(result.invite!.token);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(404);
  } finally {
    cleanupUser(email);
  }
});

test("verifyInvite revokes a finished member's lingering token", async () => {
  const email = freshEmail("finished");
  const result = await createInvite(
    { name: "Finished Member", email },
    await adminHeaders()
  );
  try {
    db.update(user)
      .set({ mustChangeCredentials: false })
      .where(eq(user.id, result.user.id))
      .run();

    let thrown: AppError | undefined;
    try {
      verifyInvite(result.invite!.token);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(409);
    expect(tokenRowsFor(result.user.id)).toBe(0);
  } finally {
    cleanupUser(email);
  }
});

test("acceptInvite sets a self-chosen credential and keeps onboarding pending", async () => {
  const email = freshEmail("accept");
  const result = await createInvite(
    { name: "Accept Member", email },
    await adminHeaders()
  );
  const accepted = await acceptInvite({
    token: result.invite!.token,
    newPassword: "chosen-pass-456"
  });
  try {
    expect(accepted.email).toBe(email);
    expect(await signInWorks(email, "chosen-pass-456")).toBe(true);

    const row = db.select().from(user).where(eq(user.id, result.user.id)).get();
    expect(row?.mustChangeCredentials).toBe(true);
    expect(row?.hasUserSetCredentials).toBe(true);

    // Single use: the consumed token is gone.
    await expect(
      acceptInvite({
        token: result.invite!.token,
        newPassword: "another-pass-789"
      })
    ).rejects.toMatchObject({ status: 404 });

    // Accepted-but-incomplete members are not invitable.
    expect(
      listPendingInvites().items.find(invite => invite.email === email)
    ).toBeUndefined();
  } finally {
    cleanupUser(email);
  }
});

test("listPendingInvites reports mode and expiry per member", async () => {
  const linkEmail = freshEmail("list-link");
  const passwordEmail = freshEmail("list-password");
  const link = await createInvite(
    { name: "List Link", email: linkEmail },
    await adminHeaders()
  );
  await createInvite(
    { name: "List Password", email: passwordEmail, password: "temp-pass-123" },
    await adminHeaders()
  );
  try {
    const items = listPendingInvites().items;
    const linkItem = items.find(invite => invite.email === linkEmail);
    const passwordItem = items.find(invite => invite.email === passwordEmail);
    expect(linkItem).toMatchObject({
      userId: link.user.id,
      mode: "link",
      expiresAt: expect.any(String)
    });
    expect(passwordItem).toMatchObject({ mode: "password" });
    expect(passwordItem?.expiresAt).toBeUndefined();
  } finally {
    cleanupUser(linkEmail);
    cleanupUser(passwordEmail);
  }
});

test("reissueInvite rejects unknown and completed members", async () => {
  const email = freshEmail("reissue-done");
  const result = await createInvite(
    { name: "Reissue Done", email },
    await adminHeaders()
  );
  try {
    expect(() => reissueInvite("no-such-user")).toThrow(AppError);

    db.update(user)
      .set({ mustChangeCredentials: false })
      .where(eq(user.id, result.user.id))
      .run();
    let thrown: AppError | undefined;
    try {
      reissueInvite(result.user.id);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(409);
  } finally {
    cleanupUser(email);
  }
});

test("removeInvite deletes a pending member and their tokens", async () => {
  const email = freshEmail("remove");
  const result = await createInvite(
    { name: "Removed Member", email },
    await adminHeaders()
  );
  try {
    expect(removeInvite(result.user.id)).toEqual({ userId: result.user.id });
    expect(
      db.select().from(user).where(eq(user.id, result.user.id)).get()
    ).toBeUndefined();
    expect(tokenRowsFor(result.user.id)).toBe(0);
    expect(() => verifyInvite(result.invite!.token)).toThrow(AppError);
  } finally {
    cleanupUser(email);
  }
});

test("removeInvite refuses the bootstrap admin", () => {
  const id = bootstrapAdminId();
  let thrown: AppError | undefined;
  try {
    removeInvite(id);
  } catch (e) {
    thrown = e as AppError;
  }
  expect(thrown?.status).toBe(409);
  expect(
    db.select({ id: user.id }).from(user).where(eq(user.id, id)).get()
  ).toBeDefined();
});

test("reissueInvite refuses the bootstrap admin and keeps their credential", () => {
  const id = bootstrapAdminId();
  let thrown: AppError | undefined;
  try {
    reissueInvite(id);
  } catch (e) {
    thrown = e as AppError;
  }
  expect(thrown?.status).toBe(409);
  expect(
    db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, id), eq(account.providerId, "credential")))
      .get()
  ).toBeDefined();
  expect(tokenRowsFor(id)).toBe(0);
});

test("listPendingInvites excludes the bootstrap admin", () => {
  const items = listPendingInvites().items;
  expect(
    items.find(invite => invite.userId === bootstrapAdminId())
  ).toBeUndefined();
});

test("removeInvite deletes a temp-password member and cascades their credential", async () => {
  const email = freshEmail("remove-pw");
  const result = await createInvite(
    { name: "Removed Password Member", email, password: "temp-pass-123" },
    await adminHeaders()
  );
  try {
    removeInvite(result.user.id);
    expect(
      db.select().from(user).where(eq(user.id, result.user.id)).get()
    ).toBeUndefined();
    expect(
      db.select().from(account).where(eq(account.userId, result.user.id)).all()
    ).toHaveLength(0);
    expect(await signInWorks(email, "temp-pass-123")).toBe(false);
  } finally {
    cleanupUser(email);
  }
});

test("a removed email can be invited again from scratch", async () => {
  const email = freshEmail("reinvite");
  const first = await createInvite(
    { name: "First Invite", email },
    await adminHeaders()
  );
  removeInvite(first.user.id);
  const second = await createInvite(
    { name: "Second Invite", email },
    await adminHeaders()
  );
  try {
    expect(second.user.id).not.toBe(first.user.id);
    expect(verifyInvite(second.invite!.token).email).toBe(email);
  } finally {
    cleanupUser(email);
  }
});

test("removeInvite rejects unknown, completed, and accepted members", async () => {
  let thrown: AppError | undefined;
  try {
    removeInvite("no-such-user");
  } catch (e) {
    thrown = e as AppError;
  }
  expect(thrown?.status).toBe(404);

  const doneEmail = freshEmail("remove-done");
  const done = await createInvite(
    { name: "Removed Done", email: doneEmail },
    await adminHeaders()
  );
  try {
    db.update(user)
      .set({ mustChangeCredentials: false })
      .where(eq(user.id, done.user.id))
      .run();
    thrown = undefined;
    try {
      removeInvite(done.user.id);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(409);
  } finally {
    cleanupUser(doneEmail);
  }

  const acceptedEmail = freshEmail("remove-accepted");
  const accepted = await createInvite(
    { name: "Removed Accepted", email: acceptedEmail },
    await adminHeaders()
  );
  await acceptInvite({
    token: accepted.invite!.token,
    newPassword: "chosen-pass-456"
  });
  try {
    thrown = undefined;
    try {
      removeInvite(accepted.user.id);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(409);
  } finally {
    cleanupUser(acceptedEmail);
  }
});

function rowMustChange(userId: string): boolean | null | undefined {
  return db.select().from(user).where(eq(user.id, userId)).get()
    ?.mustChangeCredentials;
}
