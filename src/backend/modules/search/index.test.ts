import { afterAll, describe, expect, test } from "bun:test";

import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

afterAll(() => {
  cleanupRouteUsers();
});

describe("search routes", () => {
  test("GET /api/search requires an authenticated session", async () => {
    const anonymous = await routeRequest("/api/search");
    expect(anonymous.status).toBe(401);
  });

  test("GET /api/search returns 200 with paginated public users for authenticated user", async () => {
    const user = await createRouteUser();
    const response = await routeRequest("/api/search", {
      headers: { cookie: user.cookie }
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; name: string; username: string | null }[];
      total: number;
    };

    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.total).toBe("number");
    expect(body.items.some(u => u.username === user.username)).toBe(true);
  });

  test("GET /api/search?q=... filters users matching the query", async () => {
    const user = await createRouteUser();
    const response = await routeRequest(`/api/search?q=${user.username}`, {
      headers: { cookie: user.cookie }
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; name: string; username: string | null }[];
      total: number;
    };

    expect(body.items.length).toBeGreaterThanOrEqual(1);
    expect(body.items[0]?.username).toBe(user.username);
  });
});
