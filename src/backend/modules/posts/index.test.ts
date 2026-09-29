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

describe("GET /api/posts/timeline", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts/timeline");
    expect(response.status).toBe(401);
  });

  test("lists every member's posts with author summaries", async () => {
    const first = await createRouteUser();
    const second = await createRouteUser();
    const firstMedia = insertOwnedMedia(first.id);
    const secondMediaA = insertOwnedMedia(second.id);
    const secondMediaB = insertOwnedMedia(second.id);
    const firstPost = createPost(first.id, {
      caption: "feed one",
      mediaIds: [firstMedia]
    });
    const secondPost = createPost(second.id, {
      caption: "feed two",
      mediaIds: [secondMediaA, secondMediaB]
    });

    const response = await routeRequest("/api/posts/timeline", {
      headers: { cookie: first.cookie }
    });

    // A 200 here also proves /timeline isn't captured by the /:id route.
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: {
        id: string;
        caption: string;
        author: { username: string };
      }[];
      total: number;
    };
    const mine = body.items.filter(item =>
      [firstPost.id, secondPost.id].includes(item.id)
    );
    expect(mine).toHaveLength(2);
    expect(body.total).toBeGreaterThanOrEqual(2);
    expect(mine.find(item => item.id === firstPost.id)).toMatchObject({
      caption: "feed one",
      author: { username: first.username }
    });
    expect(mine.find(item => item.id === secondPost.id)).toMatchObject({
      caption: "feed two",
      author: { username: second.username }
    });
  });

  test("chains cursor pages without repeats until exhausted", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    // Created within the same second, so ordering falls to the id tiebreaker —
    // assert page chaining, not caption order.
    const created = [
      createPost(author.id, { caption: "t1", mediaIds: [mediaId] }),
      createPost(author.id, { caption: "t2", mediaIds: [mediaId] }),
      createPost(author.id, { caption: "t3", mediaIds: [mediaId] })
    ].map(view => view.id);

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const path = `/api/posts/timeline?limit=2${cursor ? `&cursor=${cursor}` : ""}`;
      const response = await routeRequest(path, {
        headers: { cookie: author.cookie }
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        items: { id: string }[];
        nextCursor?: string;
      };
      seen.push(...body.items.map(item => item.id));
      cursor = body.nextCursor;
      pages += 1;
    } while (cursor && pages < 50);

    expect(cursor).toBeUndefined();
    expect(new Set(seen).size).toBe(seen.length);
    for (const id of created) expect(seen).toContain(id);
  });
});

describe("DELETE /api/posts/:id", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts/some-id", {
      method: "DELETE"
    });
    expect(response.status).toBe(401);
  });

  test("author gets 200 { postId } and follow-up GET returns 404", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "route delete",
      mediaIds: [mediaId]
    });

    const response = await routeRequest(`/api/posts/${post.id}`, {
      method: "DELETE",
      headers: { cookie: author.cookie }
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ postId: post.id });

    const getResponse = await routeRequest(`/api/posts/${post.id}`, {
      headers: { cookie: author.cookie }
    });
    expect(getResponse.status).toBe(404);
  });

  test("returns 403 for another member", async () => {
    const author = await createRouteUser();
    const other = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "not yours",
      mediaIds: [mediaId]
    });

    const response = await routeRequest(`/api/posts/${post.id}`, {
      method: "DELETE",
      headers: { cookie: other.cookie }
    });

    expect(response.status).toBe(403);
  });
});

describe("PATCH /api/posts/:id", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/posts/some-id", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ letterboxStyle: "black" })
    });
    expect(response.status).toBe(401);
  });

  test("author updates letterbox style and follow-up GET reflects it", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "route patch",
      mediaIds: [mediaId]
    });
    expect(post.letterboxStyle).toBe("transparent");

    const response = await routeRequest(`/api/posts/${post.id}`, {
      method: "PATCH",
      headers: {
        cookie: author.cookie,
        "content-type": "application/json"
      },
      body: JSON.stringify({ letterboxStyle: "invert" })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: post.id,
      letterboxStyle: "invert",
      mediaCount: 1,
      cover: { id: mediaId }
    });

    const getResponse = await routeRequest(`/api/posts/${post.id}`, {
      headers: { cookie: author.cookie }
    });
    expect(getResponse.status).toBe(200);
    expect(await getResponse.json()).toMatchObject({
      letterboxStyle: "invert"
    });
  });

  test("rejects invalid enum value with 422", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "invalid patch",
      mediaIds: [mediaId]
    });

    const response = await routeRequest(`/api/posts/${post.id}`, {
      method: "PATCH",
      headers: {
        cookie: author.cookie,
        "content-type": "application/json"
      },
      body: JSON.stringify({ letterboxStyle: "invalid-style" })
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "validation_failed"
    });
  });

  test("rejects non-author with 403", async () => {
    const author = await createRouteUser();
    const other = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "not your post",
      mediaIds: [mediaId]
    });

    const response = await routeRequest(`/api/posts/${post.id}`, {
      method: "PATCH",
      headers: {
        cookie: other.cookie,
        "content-type": "application/json"
      },
      body: JSON.stringify({ letterboxStyle: "white" })
    });

    expect(response.status).toBe(403);
  });

  test("returns 404 for missing post", async () => {
    const author = await createRouteUser();

    const response = await routeRequest("/api/posts/non-existent-id", {
      method: "PATCH",
      headers: {
        cookie: author.cookie,
        "content-type": "application/json"
      },
      body: JSON.stringify({ letterboxStyle: "white" })
    });

    expect(response.status).toBe(404);
  });
});
