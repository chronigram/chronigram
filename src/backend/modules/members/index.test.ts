import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { BOOTSTRAP_ADMIN } from "@/backend/lib/bootstrap";
import { db } from "@/backend/lib/db";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest,
  signIn
} from "@/backend/tests/route-harness";

const invitedEmails = new Set<string>();

function cleanupInvited(email: string): void {
  db.delete(user).where(eq(user.email, email)).run();
  invitedEmails.delete(email);
}

afterAll(() => {
  for (const email of invitedEmails) cleanupInvited(email);
  cleanupRouteUsers();
});

function jsonInit(cookie: string, method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body)
  };
}

async function adminCookie(): Promise<string> {
  return signIn(BOOTSTRAP_ADMIN.email, BOOTSTRAP_ADMIN.password);
}

type MemberListBody = {
  items: {
    userId: string;
    name: string;
    email: string;
    username: string | null;
    role: string;
    status: string;
    isBootstrap: boolean;
    createdAt: string;
  }[];
  total: number;
};

async function listMembers(cookie: string): Promise<MemberListBody> {
  const response = await routeRequest("/api/members", {
    headers: { cookie }
  });
  expect(response.status).toBe(200);
  return (await response.json()) as MemberListBody;
}

describe("member routes", () => {
  test("listing, role changes, resets, and removals require an admin session", async () => {
    const anonymousList = await routeRequest("/api/members");
    expect(anonymousList.status).toBe(401);
    const anonymousPatch = await routeRequest("/api/members/no-such-user", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "admin" })
    });
    expect(anonymousPatch.status).toBe(401);
    const anonymousReset = await routeRequest(
      "/api/members/no-such-user/reset-password",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "whatever-pass" })
      }
    );
    expect(anonymousReset.status).toBe(401);
    const anonymousDelete = await routeRequest("/api/members/no-such-user", {
      method: "DELETE"
    });
    expect(anonymousDelete.status).toBe(401);

    const member = await createRouteUser();
    const memberList = await routeRequest("/api/members", {
      headers: { cookie: member.cookie }
    });
    expect(memberList.status).toBe(403);
    const memberPatch = await routeRequest("/api/members/no-such-user", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: member.cookie },
      body: JSON.stringify({ role: "admin" })
    });
    expect(memberPatch.status).toBe(403);
    const memberReset = await routeRequest(
      "/api/members/no-such-user/reset-password",
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie: member.cookie },
        body: JSON.stringify({ password: "whatever-pass" })
      }
    );
    expect(memberReset.status).toBe(403);
    const memberDelete = await routeRequest("/api/members/no-such-user", {
      method: "DELETE",
      headers: { cookie: member.cookie }
    });
    expect(memberDelete.status).toBe(403);
  });

  test("lists the whole directory with statuses, oldest first", async () => {
    const cookie = await adminCookie();
    const active = await createRouteUser();

    const pendingEmail = `members-pending-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(pendingEmail);
    const invite = await routeRequest("/api/invites", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "Members Pending", email: pendingEmail })
    });
    expect(invite.status).toBe(200);
    const pendingId = ((await invite.json()) as { user: { id: string } }).user
      .id;

    const listed = await listMembers(cookie);
    const bootstrap = listed.items.find(item => item.isBootstrap);
    expect(bootstrap?.role).toBe("admin");

    const activeRow = listed.items.find(item => item.email === active.email);
    expect(activeRow).toMatchObject({
      userId: active.id,
      username: active.username,
      role: "user",
      status: "active",
      isBootstrap: false
    });

    const pendingRow = listed.items.find(item => item.email === pendingEmail);
    expect(pendingRow).toMatchObject({
      userId: pendingId,
      username: null,
      status: "pending"
    });

    const bootstrapIndex = listed.items.findIndex(item => item.isBootstrap);
    const activeIndex = listed.items.findIndex(
      item => item.email === active.email
    );
    expect(bootstrapIndex).toBeGreaterThanOrEqual(0);
    expect(activeIndex).toBeGreaterThan(bootstrapIndex);

    cleanupInvited(pendingEmail);
  });

  test("admins can change a member's role back and forth", async () => {
    const cookie = await adminCookie();
    const member = await createRouteUser();

    const promoted = await routeRequest(
      `/api/members/${member.id}`,
      jsonInit(cookie, "PATCH", { role: "admin" })
    );
    expect(promoted.status).toBe(200);
    expect(await promoted.json()).toMatchObject({
      userId: member.id,
      role: "admin"
    });

    const demoted = await routeRequest(
      `/api/members/${member.id}`,
      jsonInit(cookie, "PATCH", { role: "user" })
    );
    expect(demoted.status).toBe(200);
    expect(await demoted.json()).toMatchObject({ role: "user" });

    // Idempotent: re-sending the current role is a no-op success.
    const repeated = await routeRequest(
      `/api/members/${member.id}`,
      jsonInit(cookie, "PATCH", { role: "user" })
    );
    expect(repeated.status).toBe(200);

    const missing = await routeRequest(
      `/api/members/${crypto.randomUUID()}`,
      jsonInit(cookie, "PATCH", { role: "admin" })
    );
    expect(missing.status).toBe(404);

    const bootstrapRow = db
      .select()
      .from(user)
      .where(eq(user.isBootstrap, true))
      .get();
    const locked = await routeRequest(
      `/api/members/${bootstrapRow!.id}`,
      jsonInit(cookie, "PATCH", { role: "user" })
    );
    expect(locked.status).toBe(409);
  });

  test("an admin can demote themselves while another admin remains", async () => {
    const cookie = await adminCookie();
    const member = await createRouteUser();

    const promoted = await routeRequest(
      `/api/members/${member.id}`,
      jsonInit(cookie, "PATCH", { role: "admin" })
    );
    expect(promoted.status).toBe(200);

    // The new admin demotes themself; the bootstrap admin keeps the instance
    // admin-managed.
    const selfDemotion = await routeRequest(
      `/api/members/${member.id}`,
      jsonInit(member.cookie, "PATCH", { role: "user" })
    );
    expect(selfDemotion.status).toBe(200);
    expect(await selfDemotion.json()).toMatchObject({ role: "user" });
  });

  test("pending invitees' roles can't be changed through the members API", async () => {
    const cookie = await adminCookie();
    const pendingEmail = `members-role-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(pendingEmail);
    const invite = await routeRequest("/api/invites", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        name: "Members Role",
        email: pendingEmail,
        role: "admin"
      })
    });
    expect(invite.status).toBe(200);
    const pendingId = ((await invite.json()) as { user: { id: string } }).user
      .id;

    // Even an admin-to-be invitee is read-only here: role changes go through
    // the invite surface, matching the UI's "Finish their invite first."
    const demotion = await routeRequest(
      `/api/members/${pendingId}`,
      jsonInit(cookie, "PATCH", { role: "user" })
    );
    expect(demotion.status).toBe(409);
    const noOp = await routeRequest(
      `/api/members/${pendingId}`,
      jsonInit(cookie, "PATCH", { role: "admin" })
    );
    expect(noOp.status).toBe(409);

    cleanupInvited(pendingEmail);
  });

  test("resetting a password re-arms the forced change end to end", async () => {
    const cookie = await adminCookie();
    const member = await createRouteUser();

    const reset = await routeRequest(
      `/api/members/${member.id}/reset-password`,
      jsonInit(cookie, "POST", { password: "temp-pass-321" })
    );
    expect(reset.status).toBe(200);
    expect(await reset.json()).toMatchObject({
      userId: member.id,
      status: "reset_pending"
    });

    // The old password is dead; the temp one signs in…
    await expect(signIn(member.email, "route-password-123")).rejects.toThrow();
    const memberCookie = await signIn(member.email, "temp-pass-321");

    // …straight into the forced-credential /setup gate.
    const current = await routeRequest("/api/users", {
      headers: { cookie: memberCookie }
    });
    expect(current.status).toBe(200);
    expect(await current.json()).toMatchObject({
      mustChangeCredentials: true,
      requiresCredentialChange: true
    });

    // The member replaces the temp password and returns to active.
    const setup = await routeRequest(
      "/api/users/setup",
      jsonInit(memberCookie, "POST", {
        name: "Route Test User",
        email: member.email,
        username: member.username,
        credential: {
          currentPassword: "temp-pass-321",
          newPassword: "chosen-pass-999"
        }
      })
    );
    expect(setup.status).toBe(200);
    expect(await setup.json()).toMatchObject({
      mustChangeCredentials: false,
      requiresCredentialChange: false
    });
    await signIn(member.email, "chosen-pass-999");

    const listed = await listMembers(cookie);
    expect(
      listed.items.find(item => item.email === member.email)
    ).toMatchObject({ status: "active", role: "user" });
  });

  test("resetting refuses unknown members, the bootstrap admin, pending invitees, and bad bodies", async () => {
    const cookie = await adminCookie();

    const missing = await routeRequest(
      `/api/members/${crypto.randomUUID()}/reset-password`,
      jsonInit(cookie, "POST", { password: "temp-pass-321" })
    );
    expect(missing.status).toBe(404);

    const bootstrapRow = db
      .select()
      .from(user)
      .where(eq(user.isBootstrap, true))
      .get();
    const locked = await routeRequest(
      `/api/members/${bootstrapRow!.id}/reset-password`,
      jsonInit(cookie, "POST", { password: "temp-pass-321" })
    );
    expect(locked.status).toBe(409);

    const pendingEmail = `members-reset-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(pendingEmail);
    const invite = await routeRequest("/api/invites", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "Members Reset", email: pendingEmail })
    });
    const pendingId = ((await invite.json()) as { user: { id: string } }).user
      .id;
    const pendingReset = await routeRequest(
      `/api/members/${pendingId}/reset-password`,
      jsonInit(cookie, "POST", { password: "temp-pass-321" })
    );
    expect(pendingReset.status).toBe(409);

    const short = await routeRequest(
      `/api/members/${pendingId}/reset-password`,
      jsonInit(cookie, "POST", { password: "short" })
    );
    expect(short.status).toBe(422);

    const strict = await routeRequest(
      `/api/members/${pendingId}/reset-password`,
      jsonInit(cookie, "POST", { password: "temp-pass-321", role: "admin" })
    );
    expect(strict.status).toBe(422);

    cleanupInvited(pendingEmail);
  });
});
