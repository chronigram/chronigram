import { afterAll, describe, expect, test } from "bun:test";

import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

afterAll(() => {
  cleanupRouteUsers();
});

function postResolve(body: unknown, cookie?: string): Promise<Response> {
  return routeRequest("/api/gifs/resolve", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

describe("POST /api/gifs/resolve", () => {
  test("requires a session", async () => {
    const response = await postResolve({
      url: "https://media.tenor.com/a.gif"
    });
    expect(response.status).toBe(401);
  });

  test("returns direct CDN links unchanged", async () => {
    const member = await createRouteUser();

    const response = await postResolve(
      { url: "https://media1.tenor.com/m/abc/cat.gif" },
      member.cookie
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://media1.tenor.com/m/abc/cat.gif"
    });
  });

  test("maps giphy share ids to the CDN without a network call", async () => {
    const member = await createRouteUser();

    const response = await postResolve(
      { url: "https://giphy.com/gifs/funny-cat-AbCdEf1234" },
      member.cookie
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://media.giphy.com/media/AbCdEf1234/giphy.gif"
    });
  });

  test("rejects unsupported and malformed links", async () => {
    const member = await createRouteUser();

    for (const body of [
      { url: "https://example.com/a.gif" },
      { url: "http://media.tenor.com/a.gif" },
      { url: "not a url" },
      { url: "https://media.tenor.com/a.gif", extra: true }
    ]) {
      expect((await postResolve(body, member.cookie)).status).toBe(422);
    }
  });
});
