import { afterAll, describe, expect, test } from "bun:test";

import { media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { storage } from "@/backend/lib/storage/storage";
import { onePixelPngFile } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";

const storedKeys = new Set<string>();

afterAll(async () => {
  cleanupRouteUsers();
  await Promise.all([...storedKeys].map(key => storage.delete(key)));
});

describe("media routes", () => {
  test("upload failures remove objects written earlier in the request", async () => {
    const routeUser = await createRouteUser();
    const originalPut = storage.put;
    const originalDelete = storage.delete;
    const written: string[] = [];
    const deleted: string[] = [];
    let writeCount = 0;

    storage.put = async (key, data, mime) => {
      writeCount++;
      if (writeCount === 3) throw new Error("injected route storage failure");
      await originalPut.call(storage, key, data, mime);
      written.push(key);
    };
    storage.delete = async key => {
      deleted.push(key);
      await originalDelete.call(storage, key);
    };

    try {
      const form = new FormData();
      form.set("file", onePixelPngFile());
      const response = await routeRequest("/api/media", {
        method: "POST",
        headers: { cookie: routeUser.cookie },
        body: form
      });

      expect(response.status).toBe(500);
      expect(written).toHaveLength(2);
      expect(deleted).toEqual([...written].reverse());
      for (const key of written) {
        expect(await storage.exists(key)).toBe(false);
      }
    } finally {
      storage.put = originalPut;
      storage.delete = originalDelete;
      await Promise.all(written.map(key => storage.delete(key)));
    }
  });

  test("authenticated requests return 404 for unknown media keys", async () => {
    const routeUser = await createRouteUser();
    const response = await routeRequest(
      "/media/ab/not-in-the-media-table.png",
      { headers: { cookie: routeUser.cookie } }
    );

    expect(response.status).toBe(404);
  });

  test("authenticated users can read valid media with private revalidation caching", async () => {
    const owner = await createRouteUser();
    const viewer = await createRouteUser();
    const mediaId = insertRouteMedia(owner.id);
    const key = mediaKey(mediaId);
    const bytes = new TextEncoder().encode("route-media");
    await storage.put(key, bytes, "image/png");
    storedKeys.add(key);

    const response = await routeRequest(`/media/${key}`, {
      headers: { cookie: viewer.cookie }
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "private, max-age=0, must-revalidate"
    );
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });
});

function insertRouteMedia(ownerId: string): string {
  const id = crypto.randomUUID();
  db.insert(media)
    .values({
      id,
      uploaderId: ownerId,
      path: mediaKey(id),
      mimeType: "image/png",
      sizeBytes: 11,
      width: 1,
      height: 1,
      variants: null,
      placeholder: null
    })
    .run();
  return id;
}

function mediaKey(id: string): string {
  return `${id.slice(0, 2)}/${id}.png`;
}
