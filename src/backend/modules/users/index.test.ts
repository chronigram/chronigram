import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { insertOwnedMedia } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

afterAll(cleanupRouteUsers);

describe("user routes", () => {
  test("authentication runs before request body validation", async () => {
    const response = await patchUser("", { email: "not-an-email" });
    expect(response.status).toBe(401);
  });

  test("PATCH normalizes input and rejects malformed or unknown fields", async () => {
    const routeUser = await createRouteUser();
    const normalizedUsername = `normalized_${routeUser.username.slice(5)}`;
    const normalizedEmail = `${normalizedUsername}@example.test`;
    const response = await patchUser(routeUser.cookie, {
      username: `  ${normalizedUsername.toUpperCase()}  `,
      email: `  ${normalizedEmail.toUpperCase()}  `
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      username: normalizedUsername,
      email: normalizedEmail
    });

    const malformed = await patchUser(routeUser.cookie, {
      email: "not-an-email",
      unknown: true
    });
    expect(malformed.status).toBe(422);
    const error = (await malformed.json()) as {
      code: string;
      violations: { field: string; message: string }[];
    };
    expect(error.code).toBe("validation_failed");
    expect(error.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "email" }),
        expect.objectContaining({ field: "root" })
      ])
    );
  });

  test("setup persists schema-normalized profile fields", async () => {
    const routeUser = await createRouteUser();
    // Invited-member shape: credential already self-chosen, profile pending.
    db.update(user)
      .set({ mustChangeCredentials: true, hasUserSetCredentials: true })
      .where(eq(user.id, routeUser.id))
      .run();
    const username = `setup_${routeUser.username.slice(5)}`;
    const email = `${username}@example.test`;
    const response = await routeRequest("/api/users/setup", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: routeUser.cookie
      },
      body: JSON.stringify({
        name: "Setup User",
        email: `  ${email.toUpperCase()}  `,
        username: `  ${username.toUpperCase()}  `,
        bio: "ready"
      })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      email,
      username,
      bio: "ready",
      mustChangeCredentials: false
    });
  });

  test("reserved assignments conflict while the bootstrap admin retains admin", async () => {
    const routeUser = await createRouteUser();
    const reserved = await patchUser(routeUser.cookie, { username: "ADMIN" });
    expect(reserved.status).toBe(409);
    expect(await reserved.json()).toMatchObject({
      violations: [{ field: "username", message: "Username is reserved" }]
    });
  });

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
      avatar: null,
      createdAt: expect.any(String)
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

  test("autoEmbedGifs defaults on and survives a round trip", async () => {
    const routeUser = await createRouteUser();

    const current = (await (
      await routeRequest("/api/users", {
        headers: { cookie: routeUser.cookie }
      })
    ).json()) as Record<string, unknown>;
    expect(current.autoEmbedGifs).toBe(true);

    const patchResponse = await patchUser(routeUser.cookie, {
      autoEmbedGifs: false
    });
    expect(patchResponse.status).toBe(200);
    expect(await patchResponse.json()).toMatchObject({ autoEmbedGifs: false });

    const reread = (await (
      await routeRequest("/api/users", {
        headers: { cookie: routeUser.cookie }
      })
    ).json()) as Record<string, unknown>;
    expect(reread.autoEmbedGifs).toBe(false);

    const invalid = await patchUser(routeUser.cookie, { autoEmbedGifs: "no" });
    expect(invalid.status).toBe(422);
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
