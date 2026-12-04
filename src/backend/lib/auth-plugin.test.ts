import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { profiles, user } from "@/backend/db/schema";
import { BOOTSTRAP_ADMIN } from "@/backend/lib/bootstrap";
import { db } from "@/backend/lib/db";
import { uniqueUsername } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  routeRequest,
  signIn,
  trackRouteUser
} from "@/backend/tests/route-harness";

afterAll(cleanupRouteUsers);

describe("admin auth routes", () => {
  test("admin create-user uses the global strict request contract", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const response = await routeRequest("/api/auth/admin/create-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({
        email: "invalid",
        name: "Invalid User",
        unknown: true
      })
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "validation_failed",
      violations: expect.arrayContaining([
        expect.objectContaining({ field: "email" }),
        expect.objectContaining({ field: "root" })
      ])
    });
  });

  test("admin create-user retains the explicit supported-role check", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const response = await routeRequest("/api/auth/admin/create-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({
        email: `${uniqueUsername()}@example.test`,
        name: "Invalid Role",
        role: "owner"
      })
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "validation_failed",
      message: "Unsupported user role"
    });
  });

  test("admin provisioning creates the application-owned profile row", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const email = `${uniqueUsername()}@example.test`;
    const response = await routeRequest("/api/auth/admin/create-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({
        email,
        password: "route-password-123",
        name: "Admin Provisioned",
        role: "user"
      })
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { id: string } };
    trackRouteUser(body.user.id);

    expect(
      db.select().from(profiles).where(eq(profiles.userId, body.user.id)).get()
    ).toEqual({
      userId: body.user.id,
      username: null,
      bio: null,
      avatarMediaId: null,
      letterboxStyle: "transparent",
      autoEmbedGifs: true
    });
  });

  test("raw better-auth admin endpoints are closed to everyone", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const bootstrapId = db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.isBootstrap, true))
      .get()!.id;

    // set-role is the dangerous one: raw, it demotes even the bootstrap admin.
    const setRole = await routeRequest("/api/auth/admin/set-role", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ userId: bootstrapId, role: "user" })
    });
    expect(setRole.status).toBe(403);
    expect(
      db
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, bootstrapId))
        .get()!.role
    ).toContain("admin");

    const banUser = await routeRequest("/api/auth/admin/ban-user", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ userId: bootstrapId })
    });
    expect(banUser.status).toBe(403);

    const removeUser = await routeRequest("/api/auth/admin/remove-user", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ userId: bootstrapId })
    });
    expect(removeUser.status).toBe(403);
    expect(
      db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, bootstrapId))
        .get()
    ).toBeDefined();

    // The shadow covers every method, not just POST.
    const listUsers = await routeRequest("/api/auth/admin/list-users", {
      headers: { cookie: adminCookie }
    });
    expect(listUsers.status).toBe(403);

    // And without any session — the shadow never resolves one.
    const anonymous = await routeRequest("/api/auth/admin/set-role", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: bootstrapId, role: "user" })
    });
    expect(anonymous.status).toBe(403);
  });
});
