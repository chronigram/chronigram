import { afterAll, describe, expect, test } from "bun:test";

import { insertOwnedMedia } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

import { createPost } from "../posts/service";

afterAll(() => {
  cleanupRouteUsers();
});

describe("reactions routes", () => {
  test("requires a session for POST, DELETE, and GET", async () => {
    const postRes = await routeRequest("/api/reactions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetType: "post",
        targetId: "p1",
        emoji: "❤️"
      })
    });
    expect(postRes.status).toBe(401);

    const deleteRes = await routeRequest(
      `/api/reactions?targetType=post&targetId=p1&emoji=${encodeURIComponent("❤️")}`,
      {
        method: "DELETE"
      }
    );
    expect(deleteRes.status).toBe(401);

    const getRes = await routeRequest(
      "/api/reactions?targetType=post&targetId=p1",
      {
        method: "GET"
      }
    );
    expect(getRes.status).toBe(401);
  });

  test("rejects invalid emojis with 422", async () => {
    const user = await createRouteUser();
    const mediaId = insertOwnedMedia(user.id);
    const post = createPost(user.id, { caption: "", mediaIds: [mediaId] });

    const response = await routeRequest("/api/reactions", {
      method: "POST",
      headers: { cookie: user.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        targetType: "post",
        targetId: post.id,
        emoji: "🚀"
      })
    });
    expect(response.status).toBe(422);
  });

  test("returns 201 with authoritative summaries on add, and 200 on delete", async () => {
    const user = await createRouteUser();
    const mediaId = insertOwnedMedia(user.id);
    const post = createPost(user.id, { caption: "", mediaIds: [mediaId] });

    // Add reaction
    const addRes = await routeRequest("/api/reactions", {
      method: "POST",
      headers: { cookie: user.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        targetType: "post",
        targetId: post.id,
        emoji: "❤️"
      })
    });
    expect(addRes.status).toBe(201);
    const addData = await addRes.json();
    expect(addData).toEqual({
      targetType: "post",
      targetId: post.id,
      reactions: [{ emoji: "❤️", count: 1, reactedByViewer: true }]
    });

    // Delete reaction
    const deleteRes = await routeRequest(
      `/api/reactions?targetType=post&targetId=${post.id}&emoji=${encodeURIComponent("❤️")}`,
      {
        method: "DELETE",
        headers: { cookie: user.cookie }
      }
    );
    expect(deleteRes.status).toBe(200);
    const deleteData = await deleteRes.json();
    expect(deleteData).toEqual({
      targetType: "post",
      targetId: post.id,
      reactions: []
    });
  });

  test("returns 404 when deleting a reaction that does not exist", async () => {
    const user = await createRouteUser();
    const mediaId = insertOwnedMedia(user.id);
    const post = createPost(user.id, { caption: "", mediaIds: [mediaId] });

    const deleteRes = await routeRequest(
      `/api/reactions?targetType=post&targetId=${post.id}&emoji=${encodeURIComponent("❤️")}`,
      {
        method: "DELETE",
        headers: { cookie: user.cookie }
      }
    );
    expect(deleteRes.status).toBe(404);
  });

  test("GET /api/reactions returns groups shape with users", async () => {
    const user = await createRouteUser();
    const mediaId = insertOwnedMedia(user.id);
    const post = createPost(user.id, { caption: "", mediaIds: [mediaId] });

    await routeRequest("/api/reactions", {
      method: "POST",
      headers: { cookie: user.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        targetType: "post",
        targetId: post.id,
        emoji: "😂"
      })
    });

    const getRes = await routeRequest(
      `/api/reactions?targetType=post&targetId=${post.id}`,
      {
        method: "GET",
        headers: { cookie: user.cookie }
      }
    );
    expect(getRes.status).toBe(200);
    const getData = await getRes.json();
    expect(getData).toMatchObject({
      targetType: "post",
      targetId: post.id,
      groups: [
        {
          emoji: "😂",
          count: 1,
          users: [
            {
              id: user.id,
              username: user.username,
              name: "Route Test User"
            }
          ]
        }
      ]
    });
  });
});
