import { afterAll, describe, expect, test } from "bun:test";

import { insertOwnedMedia } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

afterAll(cleanupRouteUsers);

describe("user routes", () => {
  test("public profiles exclude private current-user fields", async () => {
    const viewer = await createRouteUser();
    const response = await routeRequest("/api/users/admin", {
      headers: { cookie: viewer.cookie }
    });

    expect(response.status).toBe(200);
    const profile = (await response.json()) as Record<string, unknown>;
    expect(profile).toEqual({
      id: expect.any(String),
      name: "Administrator",
      username: "admin",
      bio: null,
      avatar: null
    });
    for (const privateField of [
      "email",
      "emailVerified",
      "role",
      "mustChangeCredentials",
      "avatarMediaId",
      "isBootstrap"
    ]) {
      expect(privateField in profile).toBe(false);
    }
  });

  test("current-user responses include private fields and stay consistent after an avatar update", async () => {
    const routeUser = await createRouteUser();
    const mediaId = insertOwnedMedia(routeUser.id);

    const patchResponse = await patchUser(routeUser.cookie, {
      avatarMediaId: mediaId
    });
    expect(patchResponse.status).toBe(200);

    const patched = (await patchResponse.json()) as Record<string, unknown>;
    expect(patched).toMatchObject({
      id: routeUser.id,
      username: routeUser.username,
      email: routeUser.email,
      emailVerified: false,
      role: "user",
      mustChangeCredentials: false,
      avatarMediaId: mediaId,
      avatar: {
        id: mediaId,
        mimeType: "image/png"
      }
    });

    const currentResponse = await routeRequest("/api/users", {
      headers: { cookie: routeUser.cookie }
    });
    expect(currentResponse.status).toBe(200);
    expect(await currentResponse.json()).toEqual(patched);
  });

  test("setup rejects a user whose onboarding is already complete", async () => {
    const routeUser = await createRouteUser();
    const response = await routeRequest("/api/users/setup", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: routeUser.cookie
      },
      body: JSON.stringify({
        name: "Already Complete",
        email: routeUser.email,
        username: `setup_${routeUser.username}`
      })
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "conflict",
      message: "Profile setup already completed"
    });
  });

  test("competing username and email updates return conflicts instead of internal errors", async () => {
    const first = await createRouteUser();
    const second = await createRouteUser();
    const sharedUsername = `shared_${first.username.slice(5)}`;

    const usernameResponses = await Promise.all([
      patchUser(first.cookie, { username: sharedUsername }),
      patchUser(second.cookie, { username: sharedUsername })
    ]);
    expect(usernameResponses.map(response => response.status).sort()).toEqual([
      200, 409
    ]);

    const sharedEmail = `${sharedUsername}@example.test`;
    const emailResponses = await Promise.all([
      patchUser(first.cookie, { email: sharedEmail }),
      patchUser(second.cookie, { email: sharedEmail })
    ]);
    expect(emailResponses.map(response => response.status).sort()).toEqual([
      200, 409
    ]);

    const conflicts = [...usernameResponses, ...emailResponses].filter(
      response => response.status === 409
    );
    for (const response of conflicts) {
      expect(await response.json()).toMatchObject({ code: "conflict" });
    }
  });
});

function patchUser(
  cookie: string,
  body: Record<string, unknown>
): Promise<Response> {
  return routeRequest("/api/users", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      cookie
    },
    body: JSON.stringify(body)
  });
}
