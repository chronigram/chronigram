import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { storage } from "@/backend/lib/storage/storage";
import {
  ACCEPTED_IMAGE_TYPES,
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_SIZE_BYTES
} from "@/backend/modules/media/constants";
import { UploadBodySchema } from "@/backend/modules/media/model";
import { animatedGifFile, onePixelPngFile } from "@/backend/tests/helpers";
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
  test("the upload schema accepts supported MIME types and rejects bad files", () => {
    for (const type of ACCEPTED_IMAGE_TYPES) {
      expect(
        UploadBodySchema.safeParse({
          expectedUploaderId: "owner-id",
          file: new File(["image"], "image", { type })
        }).success
      ).toBe(true);
    }

    const unsupported = UploadBodySchema.safeParse({
      expectedUploaderId: "owner-id",
      file: new File(["text"], "image.txt", { type: "text/plain" })
    });
    expect(unsupported.success).toBe(false);
    if (!unsupported.success) {
      expect(unsupported.error.issues[0]?.message).toBe(IMAGE_FILE_MESSAGE);
    }

    const oversized = UploadBodySchema.safeParse({
      expectedUploaderId: "owner-id",
      file: new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], "large.png", {
        type: "image/png"
      })
    });
    expect(oversized.success).toBe(false);
    if (!oversized.success) {
      expect(oversized.error.issues[0]?.message).toBe(IMAGE_FILE_MESSAGE);
    }
  });

  test("invalid serving params use the global validation contract", async () => {
    const routeUser = await createRouteUser();
    const response = await routeRequest("/media/zz/traversal.png", {
      headers: { cookie: routeUser.cookie }
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "validation_failed",
      violations: [expect.objectContaining({ field: "shard" })]
    });
  });

  test("upload routes reject unsupported and oversized files with file violations", async () => {
    const routeUser = await createRouteUser();
    const cases = [
      new File(["text"], "image.txt", { type: "text/plain" }),
      new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], "large.png", {
        type: "image/png"
      })
    ];

    for (const file of cases) {
      const form = new FormData();
      form.set("file", file);
      form.set("expectedUploaderId", routeUser.id);
      const response = await routeRequest("/api/media", {
        method: "POST",
        headers: { cookie: routeUser.cookie },
        body: form
      });
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        code: "validation_failed",
        violations: [{ field: "file", message: IMAGE_FILE_MESSAGE }]
      });
    }
  });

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
      form.set("expectedUploaderId", routeUser.id);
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

  test("uploads require the authenticated owner id and reject mismatches before writing", async () => {
    const routeUser = await createRouteUser();

    const mismatchForm = new FormData();
    mismatchForm.set("file", onePixelPngFile());
    mismatchForm.set("expectedUploaderId", "another-user");
    const mismatch = await routeRequest("/api/media", {
      method: "POST",
      headers: { cookie: routeUser.cookie },
      body: mismatchForm
    });

    expect(mismatch.status).toBe(409);
    expect(await mismatch.json()).toMatchObject({
      code: "upload_owner_mismatch",
      message: "Not uploaded — your session changed"
    });
    expect(
      db
        .select({ id: media.id })
        .from(media)
        .where(eq(media.uploaderId, routeUser.id))
        .all()
    ).toHaveLength(0);

    const missingForm = new FormData();
    missingForm.set("file", onePixelPngFile());
    const missing = await routeRequest("/api/media", {
      method: "POST",
      headers: { cookie: routeUser.cookie },
      body: missingForm
    });
    expect(missing.status).toBe(422);

    const matchingForm = new FormData();
    matchingForm.set("file", onePixelPngFile());
    matchingForm.set("expectedUploaderId", routeUser.id);
    const matching = await routeRequest("/api/media", {
      method: "POST",
      headers: { cookie: routeUser.cookie },
      body: matchingForm
    });
    expect(matching.status).toBe(201);

    const body = (await matching.json()) as {
      path: string;
      variants: { thumb: string; small: string };
    };
    storedKeys.add(body.path);
    storedKeys.add(body.variants.thumb);
    storedKeys.add(body.variants.small);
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

  test("uploading animated GIF accepts the upload end-to-end with animated: true and no variants", async () => {
    const routeUser = await createRouteUser();
    const form = new FormData();
    form.set("file", animatedGifFile());
    form.set("expectedUploaderId", routeUser.id);
    const response = await routeRequest("/api/media", {
      method: "POST",
      headers: { cookie: routeUser.cookie },
      body: form
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      animated: boolean;
      variants: unknown;
      placeholder: unknown;
      path: string;
    };
    expect(payload.animated).toBe(true);
    expect(payload.variants).toBeNull();
    expect(payload.placeholder).toBeNull();
    expect(payload.path).toMatch(/\.gif$/);
    storedKeys.add(payload.path);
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
