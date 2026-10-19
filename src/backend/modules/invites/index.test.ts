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

function inviteBody(init?: RequestInit): Promise<Response> {
  return routeRequest("/api/invites", init);
}

describe("invite routes", () => {
  test("issuing and listing require an admin session", async () => {
    const anonymous = await routeRequest("/api/invites");
    expect(anonymous.status).toBe(401);

    const member = await createRouteUser();
    const memberPost = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: member.cookie
      },
      body: JSON.stringify({
        name: "Blocked Member",
        email: `blocked-${crypto.randomUUID()}@example.test`
      })
    });
    expect(memberPost.status).toBe(403);

    const memberList = await routeRequest("/api/invites", {
      headers: { cookie: member.cookie }
    });
    expect(memberList.status).toBe(403);
  });

  test("admins can issue a link invite and see it pending", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `route-link-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(email);

    const response = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ name: "Route Link", email })
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      user: { id: string };
      invite?: { token: string; expiresAt: string };
    };
    expect(body.invite?.token).toHaveLength(32);

    const list = await routeRequest("/api/invites", {
      headers: { cookie: adminCookie }
    });
    expect(list.status).toBe(200);
    const listed = (await list.json()) as {
      items: { email: string; mode: string }[];
    };
    expect(listed.items).toContainEqual(
      expect.objectContaining({ email, mode: "link" })
    );

    cleanupInvited(email);
  });

  test("verify and accept stay public for the invited member", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `route-accept-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(email);

    const response = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ name: "Route Accept", email })
    });
    const { invite } = (await response.json()) as {
      invite: { token: string };
    };

    const verify = await routeRequest(
      `/api/invites/verify?token=${invite.token}`
    );
    expect(verify.status).toBe(200);
    expect(await verify.json()).toMatchObject({ email });

    const accept = await routeRequest("/api/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: invite.token,
        newPassword: "chosen-pass-456"
      })
    });
    expect(accept.status).toBe(200);
    expect(await accept.json()).toMatchObject({ email });

    const reused = await routeRequest("/api/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: invite.token,
        newPassword: "another-pass-789"
      })
    });
    expect(reused.status).toBe(409);

    const verifyReused = await routeRequest(
      `/api/invites/verify?token=${invite.token}`
    );
    expect(verifyReused.status).toBe(409);

    const verifyMissing = await routeRequest(
      "/api/invites/verify?token=unknown-token-that-does-not-exist"
    );
    expect(verifyMissing.status).toBe(404);

    const acceptMissing = await routeRequest("/api/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: "unknown-token-that-does-not-exist",
        newPassword: "another-pass-789"
      })
    });
    expect(acceptMissing.status).toBe(404);

    cleanupInvited(email);
  });

  test("reissue converts a temp-password member to link mode", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `route-reissue-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(email);

    const created = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({
        name: "Route Reissue",
        email,
        password: "temp-pass-123"
      })
    });
    const { user } = (await created.json()) as { user: { id: string } };

    const response = await routeRequest(`/api/invites/${user.id}/reissue`, {
      method: "POST",
      headers: { cookie: adminCookie }
    });
    expect(response.status).toBe(200);
    const token = (await response.json()) as { token: string };
    expect(token.token).toHaveLength(32);

    // The minted token verifies publicly — the member can now use a link…
    const verify = await routeRequest(
      `/api/invites/verify?token=${token.token}`
    );
    expect(verify.status).toBe(200);
    expect(await verify.json()).toMatchObject({ email });

    // …and exclusively so: the temp password no longer signs in.
    await expect(signIn(email, "temp-pass-123")).rejects.toThrow();

    cleanupInvited(email);
  });

  test("removing a pending member requires an admin session", async () => {
    const anonymous = await routeRequest("/api/invites/no-such-user", {
      method: "DELETE"
    });
    expect(anonymous.status).toBe(401);

    const member = await createRouteUser();
    const memberDelete = await routeRequest("/api/invites/no-such-user", {
      method: "DELETE",
      headers: { cookie: member.cookie }
    });
    expect(memberDelete.status).toBe(403);
  });

  test("admins can remove a pending member and their invite link dies", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `route-remove-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(email);

    const created = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ name: "Route Remove", email })
    });
    const { user: invited, invite } = (await created.json()) as {
      user: { id: string };
      invite: { token: string };
    };

    const missing = await routeRequest(`/api/invites/${crypto.randomUUID()}`, {
      method: "DELETE",
      headers: { cookie: adminCookie }
    });
    expect(missing.status).toBe(404);

    const response = await routeRequest(`/api/invites/${invited.id}`, {
      method: "DELETE",
      headers: { cookie: adminCookie }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ userId: invited.id });

    // Gone from the pending list and from the database…
    const list = await routeRequest("/api/invites", {
      headers: { cookie: adminCookie }
    });
    const listed = (await list.json()) as { items: { email: string }[] };
    expect(listed.items.find(item => item.email === email)).toBeUndefined();
    expect(
      db.select().from(user).where(eq(user.email, email)).get()
    ).toBeUndefined();

    // …and the link no longer verifies.
    const verify = await routeRequest(
      `/api/invites/verify?token=${invite.token}`
    );
    expect(verify.status).toBe(404);

    cleanupInvited(email);
  });

  test("accept enforces the password contract", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `route-short-${crypto.randomUUID()}@example.test`;
    invitedEmails.add(email);

    const response = await inviteBody({
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ name: "Route Short", email })
    });
    const { invite } = (await response.json()) as {
      invite: { token: string };
    };

    const short = await routeRequest("/api/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invite.token, newPassword: "short" })
    });
    expect(short.status).toBe(422);

    cleanupInvited(email);
  });
});
