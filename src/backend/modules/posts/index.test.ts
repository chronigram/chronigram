import { afterAll, describe, expect, test } from "bun:test";

import { insertOwnedMedia } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

import { createPost } from "./service";

afterAll(() => {
  cleanupRouteUsers();
});

describe("POST /api/posts", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caption: "", mediaIds: ["m1"] })
    });
    expect(response.status).toBe(401);
  });

  test("creates a post from owned uploads", async () => {
    const author = await createRouteUser();
    const first = insertOwnedMedia(author.id);
    const second = insertOwnedMedia(author.id);

    const response = await routeRequest("/api/posts", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        caption: "route caption",
        mediaIds: [first, second]
      })
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      caption: "route caption",
      mediaCount: 2,
      cover: { id: first }
    });
  });

  test("rejects an empty media list with field violations", async () => {
    const author = await createRouteUser();
    const response = await routeRequest("/api/posts", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ caption: "", mediaIds: [] })
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "validation_failed",
      violations: [expect.objectContaining({ field: "mediaIds" })]
    });
  });

  test("rejects media uploaded by another user", async () => {
    const author = await createRouteUser();
    const other = await createRouteUser();
    const theirs = insertOwnedMedia(other.id);

    const response = await routeRequest("/api/posts", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ caption: "", mediaIds: [theirs] })
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "validation_failed",
      violations: [
        { field: "mediaIds", message: "All photos must be uploaded by you" }
      ]
    });
  });
});

describe("GET /api/posts/:id", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts/some-id");
    expect(response.status).toBe(401);
  });

  test("returns full detail with the author and ordered media", async () => {
    const author = await createRouteUser();
    const first = insertOwnedMedia(author.id);
    const second = insertOwnedMedia(author.id);
    const created = createPost(author.id, {
      caption: "route detail",
      mediaIds: [first, second]
    });

    const response = await routeRequest(`/api/posts/${created.id}`, {
      headers: { cookie: author.cookie }
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: created.id,
      caption: "route detail",
      author: { username: author.username },
      media: [{ id: first }, { id: second }]
    });
  });

  test("returns 404 for an unknown id", async () => {
    const author = await createRouteUser();
    const response = await routeRequest("/api/posts/no-such-post", {
      headers: { cookie: author.cookie }
    });
    expect(response.status).toBe(404);
  });
});

describe("GET /api/posts", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts?author=someone");
    expect(response.status).toBe(401);
  });

  test("lists a profile's posts with the paginated contract", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    createPost(author.id, { caption: "grid me", mediaIds: [mediaId] });

    const response = await routeRequest(
      `/api/posts?author=${author.username}`,
      { headers: { cookie: author.cookie } }
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; caption: string; mediaCount: number }[];
      total: number;
      nextCursor?: string;
    };
    expect(body.total).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      caption: "grid me",
      mediaCount: 1
    });
    expect(body.nextCursor).toBeUndefined();
  });

  test("chains cursor pages when a profile has more posts than the limit", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    // Created within the same second, so ordering falls to the id tiebreaker —
    // assert page chaining, not caption order.
    const created = [
      createPost(author.id, { caption: "p1", mediaIds: [mediaId] }),
      createPost(author.id, { caption: "p2", mediaIds: [mediaId] }),
      createPost(author.id, { caption: "p3", mediaIds: [mediaId] })
    ].map(view => view.id);

    const first = await routeRequest(
      `/api/posts?author=${author.username}&limit=2`,
      { headers: { cookie: author.cookie } }
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      items: { id: string }[];
      total: number;
      nextCursor?: string;
    };
    expect(firstBody.items).toHaveLength(2);
    expect(firstBody.total).toBe(3);
    expect(typeof firstBody.nextCursor).toBe("string");

    const second = await routeRequest(
      `/api/posts?author=${author.username}&limit=2&cursor=${firstBody.nextCursor}`,
      { headers: { cookie: author.cookie } }
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as {
      items: { id: string }[];
      nextCursor?: string;
    };
    expect(secondBody.items).toHaveLength(1);
    expect(secondBody.nextCursor).toBeUndefined();

    const paged = [...firstBody.items, ...secondBody.items].map(
      item => item.id
    );
    expect(paged).toHaveLength(3);
    expect(new Set(paged)).toEqual(new Set(created));
  });

  test("returns 404 for an unknown author", async () => {
    const author = await createRouteUser();
    const response = await routeRequest("/api/posts?author=nobody_here", {
      headers: { cookie: author.cookie }
    });
    expect(response.status).toBe(404);
  });

  test("returns 400 for a malformed cursor and 422 for a bad limit", async () => {
    const author = await createRouteUser();

    const badCursor = await routeRequest(
      `/api/posts?author=${author.username}&cursor=%%%`,
      { headers: { cookie: author.cookie } }
    );
    expect(badCursor.status).toBe(400);

    const badLimit = await routeRequest(
      `/api/posts?author=${author.username}&limit=51`,
      { headers: { cookie: author.cookie } }
    );
    expect(badLimit.status).toBe(422);
  });
});
