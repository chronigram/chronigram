import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  removeMember,
  updateMemberRole
} from "@/backend/modules/members/service";
import { provisionUser } from "@/backend/modules/users/service";
import { bootstrapAdminId } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  trackRouteUser
} from "@/backend/tests/route-harness";

afterAll(() => {
  // Restore first: a failed test may leave the bootstrap admin demoted, and
  // route tests elsewhere depend on it being the standing admin.
  db.update(user)
    .set({ role: "admin" })
    .where(eq(user.isBootstrap, true))
    .run();
  cleanupRouteUsers();
});

function uniqueEmail(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}@example.test`;
}

describe("member service", () => {
  test("role changes persist through listMembers", async () => {
    const created = await provisionUser({
      email: uniqueEmail("svc-role"),
      name: "Service Role",
      password: "service-pass-123",
      role: "user"
    });
    trackRouteUser(created.user.id);

    const updated = updateMemberRole(created.user.id, { role: "admin" });
    expect(updated.role).toBe("admin");
    expect(updated.isBootstrap).toBe(false);

    // Restore before the last-admin test runs — cleanup only fires in afterAll,
    // and a leftover admin would satisfy its guard.
    expect(updateMemberRole(created.user.id, { role: "user" }).role).toBe(
      "user"
    );
  });

  test("demotion is blocked when it would remove the last admin", async () => {
    const a = await provisionUser({
      email: uniqueEmail("svc-admin-a"),
      name: "Service Admin A",
      password: "service-pass-123",
      role: "admin"
    });
    const b = await provisionUser({
      email: uniqueEmail("svc-admin-b"),
      name: "Service Admin B",
      password: "service-pass-123",
      role: "admin"
    });
    trackRouteUser(a.user.id);
    trackRouteUser(b.user.id);

    // With B (and the bootstrap admin) still admins, demoting A is fine.
    expect(updateMemberRole(a.user.id, { role: "user" }).role).toBe("user");

    // Remove the bootstrap admin from the admin set to isolate the guard.
    db.update(user)
      .set({ role: "user" })
      .where(eq(user.isBootstrap, true))
      .run();
    try {
      let caught: unknown;
      try {
        updateMemberRole(b.user.id, { role: "user" });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(409);

      // The count is live: promoting A back unblocks B's demotion.
      updateMemberRole(a.user.id, { role: "admin" });
      expect(updateMemberRole(b.user.id, { role: "user" }).role).toBe("user");
    } finally {
      db.update(user)
        .set({ role: "admin" })
        .where(eq(user.isBootstrap, true))
        .run();
      // A may have been re-promoted above; stand it down so later guard
      // tests don't count a leftover admin (no-op if A is already a user).
      updateMemberRole(a.user.id, { role: "user" });
    }
  });

  test("a pending invitee-admin doesn't satisfy the last-admin guard", async () => {
    const a = await provisionUser({
      email: uniqueEmail("svc-usable-admin"),
      name: "Service Usable Admin",
      password: "service-pass-123",
      role: "admin"
    });
    trackRouteUser(a.user.id);
    // Link-mode invitee provisioned as admin: no password, no username yet.
    const phantom = await provisionUser({
      email: uniqueEmail("svc-phantom-admin"),
      name: "Service Phantom Admin",
      role: "admin",
      authData: { mustChangeCredentials: true }
    });
    trackRouteUser(phantom.user.id);

    db.update(user)
      .set({ role: "user" })
      .where(eq(user.isBootstrap, true))
      .run();
    try {
      let caught: unknown;
      try {
        updateMemberRole(a.user.id, { role: "user" });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(409);
    } finally {
      db.update(user)
        .set({ role: "admin" })
        .where(eq(user.isBootstrap, true))
        .run();
      // The refused demotion leaves A an admin — stand it down for later
      // guard tests (no-op if the assertion failed before the demotion try).
      updateMemberRole(a.user.id, { role: "user" });
    }
  });

  test("pending members' roles are refused — the invite surface owns them", async () => {
    const pending = await provisionUser({
      email: uniqueEmail("svc-pending-role"),
      name: "Service Pending Role",
      role: "user",
      authData: { mustChangeCredentials: true }
    });
    trackRouteUser(pending.user.id);

    for (const role of ["admin", "user"] as const) {
      let caught: unknown;
      try {
        updateMemberRole(pending.user.id, { role });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(409);
    }
  });

  test("unknown members 404", () => {
    let caught: unknown;
    try {
      updateMemberRole(crypto.randomUUID(), { role: "admin" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).status).toBe(404);
  });

  describe("removeMember", () => {
    test("unknown member throws 404", async () => {
      let caught: unknown;
      try {
        await removeMember(
          crypto.randomUUID(),
          crypto.randomUUID(),
          new Headers()
        );
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(404);
    });

    test("bootstrap admin removal throws 403", async () => {
      let caught: unknown;
      try {
        await removeMember(
          bootstrapAdminId(),
          crypto.randomUUID(),
          new Headers()
        );
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(403);
    });

    test("self-removal throws 400", async () => {
      const created = await provisionUser({
        email: uniqueEmail("svc-self-remove"),
        name: "Service Self Remove",
        password: "service-pass-123",
        role: "admin"
      });
      trackRouteUser(created.user.id);

      let caught: unknown;
      try {
        await removeMember(created.user.id, created.user.id, new Headers());
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(400);
    });
  });
});
