import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { comments, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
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

  test("creates a reply and returns the threaded shape", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });

    const root = createComment(author.id, { postId: post.id, body: "root" });

    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        postId: post.id,
        parentId: root.id,
        body: "my reply"
      })
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      body: "my reply",
      parentId: root.id,
      replyToId: null,
      deletedAt: null,
      replyCount: 0,
      author: { username: author.username }
    });
  });

  test("accepts image-only replies with mediaId and no body", async () => {
    const author = await createRouteUser();
    const postMediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "",
      mediaIds: [postMediaId]
    });
    const root = createComment(author.id, { postId: post.id, body: "root" });

    const replyMediaId = insertOwnedMedia(author.id);
    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        postId: post.id,
        parentId: root.id,
        mediaId: replyMediaId
      })
    });

    expect(response.status).toBe(201);
    const json = (await response.json()) as {
      body: string;
      media: { id: string } | null;
    };
    expect(json.body).toBe("");
    expect(json.media?.id).toBe(replyMediaId);
  });

  test("rejects request when neither body nor mediaId is provided with 422", async () => {
    const author = await createRouteUser();
    const postMediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, {
      caption: "",
      mediaIds: [postMediaId]
    });

    const response = await routeRequest("/api/comments", {
      method: "POST",
      headers: { cookie: author.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        postId: post.id
      })
    });

    expect(response.status).toBe(422);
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
      items: {
        id: string;
        body: string;
        replyCount: number;
        author: { username: string };
      }[];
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
    expect(body.items.every(item => item.replyCount === 0)).toBe(true);
    expect("replies" in body.items[0]!).toBe(false);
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

  test("accepts valid order params and rejects invalid order with 422", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });

    const base = new Date("2026-01-01T00:00:00Z").getTime();
    const olderId = crypto.randomUUID();
    const newerId = crypto.randomUUID();
    db.insert(comments)
      .values([
        {
          id: olderId,
          postId: post.id,
          authorId: author.id,
          body: "older",
          createdAt: new Date(base)
        },
        {
          id: newerId,
          postId: post.id,
          authorId: author.id,
          body: "newer",
          createdAt: new Date(base + 10000)
        }
      ])
      .run();

    // Default (no order param) returns newest first
    const defaultRes = await routeRequest(`/api/comments?post=${post.id}`, {
      headers: { cookie: author.cookie }
    });
    expect(defaultRes.status).toBe(200);
    const defaultBody = (await defaultRes.json()) as {
      items: { id: string; body: string }[];
      total: number;
    };
    expect(defaultBody.total).toBe(2);
    expect(defaultBody.items.map(item => item.id)).toEqual([newerId, olderId]);

    // order=asc returns oldest first
    const ascRes = await routeRequest(
      `/api/comments?post=${post.id}&order=asc`,
      { headers: { cookie: author.cookie } }
    );
    expect(ascRes.status).toBe(200);
    const ascBody = (await ascRes.json()) as {
      items: { id: string; body: string }[];
      total: number;
    };
    expect(ascBody.total).toBe(2);
    expect(ascBody.items.map(item => item.id)).toEqual([olderId, newerId]);

    // order=desc returns newest first
    const descRes = await routeRequest(
      `/api/comments?post=${post.id}&order=desc`,
      { headers: { cookie: author.cookie } }
    );
    expect(descRes.status).toBe(200);
    const descBody = (await descRes.json()) as {
      items: { id: string; body: string }[];
      total: number;
    };
    expect(descBody.total).toBe(2);
    expect(descBody.items.map(item => item.id)).toEqual([newerId, olderId]);

    const badRes = await routeRequest(
      `/api/comments?post=${post.id}&order=sideways`,
      { headers: { cookie: author.cookie } }
    );
    expect(badRes.status).toBe(422);
  });
});

describe("GET /api/comments/replies", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/comments/replies?parent=p1");
    expect(response.status).toBe(401);
  });

  test("lists a thread's replies with the paginated contract and author usernames", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const root = createComment(author.id, { postId: post.id, body: "root" });
    createComment(author.id, {
      postId: post.id,
      parentId: root.id,
      body: "first reply"
    });
    createComment(author.id, {
      postId: post.id,
      parentId: root.id,
      body: "second reply"
    });

    const response = await routeRequest(
      `/api/comments/replies?parent=${root.id}`,
      { headers: { cookie: author.cookie } }
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; body: string; author: { username: string } }[];
      total: number;
      nextCursor?: string;
    };
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(2);
    expect(new Set(body.items.map(item => item.body))).toEqual(
      new Set(["first reply", "second reply"])
    );

    expect(
      body.items.every(item => item.author.username === author.username)
    ).toBe(true);
    expect(body.nextCursor).toBeUndefined();
  });

  test("returns 404 for unknown parent, 400 for reply as parent, 400 for bad cursor, and 422 for missing parent or limit=51", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const root = createComment(author.id, { postId: post.id, body: "root" });
    const reply = createComment(author.id, {
      postId: post.id,
      parentId: root.id,
      body: "reply"
    });

    // 404 unknown parent
    const unknown = await routeRequest(
      "/api/comments/replies?parent=no-such-parent",
      { headers: { cookie: author.cookie } }
    );
    expect(unknown.status).toBe(404);

    // 400 reply as parent
    const replyAsParent = await routeRequest(
      `/api/comments/replies?parent=${reply.id}`,
      { headers: { cookie: author.cookie } }
    );
    expect(replyAsParent.status).toBe(400);

    // 400 bad cursor
    const badCursor = await routeRequest(
      `/api/comments/replies?parent=${root.id}&cursor=%%%`,
      { headers: { cookie: author.cookie } }
    );
    expect(badCursor.status).toBe(400);

    // 422 missing parent
    const missingParent = await routeRequest("/api/comments/replies", {
      headers: { cookie: author.cookie }
    });
    expect(missingParent.status).toBe(422);

    // 422 limit=51
    const badLimit = await routeRequest(
      `/api/comments/replies?parent=${root.id}&limit=51`,
      { headers: { cookie: author.cookie } }
    );
    expect(badLimit.status).toBe(422);
  });
});

describe("DELETE /api/comments/:commentId", () => {
  test("requires a session", async () => {
    const response = await routeRequest("/api/comments/some-id", {
      method: "DELETE"
    });
    expect(response.status).toBe(401);
  });

  test("returns 404 for an unknown comment", async () => {
    const user = await createRouteUser();
    const response = await routeRequest("/api/comments/non-existent-id", {
      method: "DELETE",
      headers: { cookie: user.cookie }
    });
    expect(response.status).toBe(404);
  });

  test("returns 403 for a non-author non-admin member", async () => {
    const author = await createRouteUser();
    const otherUser = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const comment = createComment(author.id, {
      postId: post.id,
      body: "hello"
    });

    const response = await routeRequest(`/api/comments/${comment.id}`, {
      method: "DELETE",
      headers: { cookie: otherUser.cookie }
    });
    expect(response.status).toBe(403);
  });

  test("author can delete their comment (200)", async () => {
    const author = await createRouteUser();
    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const comment = createComment(author.id, {
      postId: post.id,
      body: "delete me"
    });

    const response = await routeRequest(`/api/comments/${comment.id}`, {
      method: "DELETE",
      headers: { cookie: author.cookie }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ commentId: comment.id });
  });

  test("admin can delete another member's comment (200)", async () => {
    const author = await createRouteUser();
    const admin = await createRouteUser();
    db.update(user).set({ role: "admin" }).where(eq(user.id, admin.id)).run();

    const mediaId = insertOwnedMedia(author.id);
    const post = createPost(author.id, { caption: "", mediaIds: [mediaId] });
    const comment = createComment(author.id, {
      postId: post.id,
      body: "admin delete"
    });

    const response = await routeRequest(`/api/comments/${comment.id}`, {
      method: "DELETE",
      headers: { cookie: admin.cookie }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ commentId: comment.id });
  });
});
