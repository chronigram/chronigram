import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { profiles } from "@/backend/db/schema";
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
      avatarMediaId: null
    });
  });
});
