import { afterAll, describe, expect, test } from "bun:test";

import { BOOTSTRAP_ADMIN } from "@/backend/lib/bootstrap";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest,
  signIn
} from "@/backend/tests/route-harness";

import type { SystemAbout, SystemInfo } from "./model";

afterAll(() => {
  cleanupRouteUsers();
});

describe("system routes", () => {
  test("rejects unauthenticated requests", async () => {
    expect((await routeRequest("/api/system")).status).toBe(401);
    expect((await routeRequest("/api/system/about")).status).toBe(401);
    expect(
      (
        await routeRequest("/api/system/refresh", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({})
        })
      ).status
    ).toBe(401);
  });

  test("rejects non-admin members", async () => {
    const member = await createRouteUser();

    expect(
      (
        await routeRequest("/api/system", {
          headers: { cookie: member.cookie }
        })
      ).status
    ).toBe(403);

    expect(
      (
        await routeRequest("/api/system/about", {
          headers: { cookie: member.cookie }
        })
      ).status
    ).toBe(403);

    expect(
      (
        await routeRequest("/api/system/refresh", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: member.cookie
          },
          body: JSON.stringify({})
        })
      ).status
    ).toBe(403);
  });

  test("returns version and unavailable update status for admins", async () => {
    const cookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const response = await routeRequest("/api/system/about", {
      headers: { cookie }
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as SystemAbout;
    expect(typeof body.version).toBe("string");
    expect(body.version.length).toBeGreaterThan(0);
    expect(body.update).toEqual({ status: "unavailable" });
  });

  test("returns a full snapshot for admins", async () => {
    const cookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const response = await routeRequest("/api/system", {
      headers: { cookie }
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as SystemInfo;
    expect(Number.isNaN(Date.parse(body.collectedAt))).toBe(false);
    expect(body.host?.os.name.length).toBeGreaterThan(0);
    expect(["cgroup", "host"]).toContain(body.host?.memory.source ?? "");
    expect(body.process?.pid).toBeGreaterThan(0);
    expect(body.process?.bunVersion.length).toBeGreaterThan(0);
    expect(body.storage?.chronigram.databaseBytes).toBeGreaterThanOrEqual(0);
    expect(body.storage?.paths.dataDir.length).toBeGreaterThan(0);
  });

  test("refresh accepts an omitted body and named collectors", async () => {
    const cookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const all = await routeRequest("/api/system/refresh", {
      method: "POST",
      headers: { cookie }
    });
    expect(all.status).toBe(200);
    expect(((await all.json()) as SystemInfo).collectedAt).toBeTruthy();

    const storage = await routeRequest("/api/system/refresh", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ collectors: ["storage"] })
    });
    expect(storage.status).toBe(200);
    expect(((await storage.json()) as SystemInfo).storage).not.toBeNull();
  });

  test("rejects invalid collector keys", async () => {
    const cookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const response = await routeRequest("/api/system/refresh", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ collectors: ["nope"] })
    });
    expect(response.status).toBe(422);
  });
});
