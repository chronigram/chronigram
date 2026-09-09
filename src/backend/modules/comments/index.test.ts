import { afterAll, describe, expect, test } from "bun:test";

import { insertOwnedMedia } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

import { createComment } from "./service";
import { createPost } from "../posts/service";

afterAll(() => {
  cleanupRouteUsers();
});

describe("POST /api/comments", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ postId: "p1", body: "hi" })
    });
    expect(response.status).toBe(401);
  });

  test("creates a comment, trimming the body, and echoes the author", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });

    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ postId: post.id, body: "  looks great  " })
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      body: "looks great",
      author: { username: author.username }
    });
  });

  test("rejects blank and over-long bodies", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });

    const blank = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ postId: post.id, body: "   " })
    });
    expect(blank.status).toBe(422);

    const overLong = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ postId: post.id, body: "x".repeat(1001) })
    });
    expect(overLong.status).toBe(422);
  });

  test("returns 404 for an unknown post", async () => {
    const author = await createRouteUser();
    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({ postId: "no-such-post", body: "hi" })
    });
    expect(response.status).toBe(404);
  });
});

describe("GET /api/comments", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/comments?post=p1");
    expect(response.status).toBe(401);
  });

  test("lists a post's comments with the paginated contract", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    createComment(author.id, { postId: post.id, body: "first" });
    createComment(author.id, { postId: post.id, body: "second" });

    const response = await routeRequest(`/api/comments?post=${post.id}`, {
      headers: { cookie: author.cookie }
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; body: string; author: { username: string } }[];
      total: number;
      nextCursor?: string;
    };
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(2);
    expect(new Set(body.items.map(item => item.body))).toEqual(
      new Set(["first", "second"])
    );
    expect(
      body.items.every(item => item.author.username === author.username)
    ).toBe(true);
    expect(body.nextCursor).toBeUndefined();
  });

  test("returns 404 for an unknown post, 400 for a malformed cursor, and 422 for a bad limit", async () => {
    const author = await createRouteUser();

    const unknown = await routeRequest("/api/comments?post=no-such-post", {
      headers: { cookie: author.cookie }
    });
    expect(unknown.status).toBe(404);

    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const badCursor = await routeRequest(
      `/api/comments?post=${post.id}&cursor=%%%`,
      { headers: { cookie: author.cookie } }
    );
    expect(badCursor.status).toBe(400);

    const badLimit = await routeRequest(
      `/api/comments?post=${post.id}&limit=51`,
      { headers: { cookie: author.cookie } }
    );
    expect(badLimit.status).toBe(422);
  });
});
