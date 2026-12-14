import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { readdirSync } from "node:fs";
import path from "node:path";

import { media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { storage } from "@/backend/lib/storage/storage";
import {
  ACCEPTED_IMAGE_TYPES,
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_SIZE_BYTES
} from "@/backend/modules/media/constants";
import { UploadBodySchema } from "@/backend/modules/media/model";
import { app } from "@/backend/server";
import { animatedGifFile, onePixelPngFile } from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest,
  type RouteUser
} from "@/backend/tests/route-harness";
import { ErrorCode } from "@/shared/errors";
import { MAX_VIDEO_SIZE_BYTES, VIDEO_FILE_MESSAGE } from "@/shared/media";

const fixturesDir = path.resolve(import.meta.dir, "fixtures/video");
const storedKeys = new Set<string>();

afterAll(async () => {
  cleanupRouteUsers();
  await Promise.all([...storedKeys].map(key => storage.delete(key)));
});

function listTempFiles(): string[] {
  try {
    return readdirSync(storage.getTempDir());
  } catch {
    return [];
  }
}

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
      message: "Not uploaded. Your session changed"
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
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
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

describe("POST /api/media/video route", () => {
  test("unauthenticated request returns 401", async () => {
    const file = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const bytes = await file.arrayBuffer();

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        "content-type": "video/mp4",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(401);
  });

  test("h264.mp4 upload gives 201 with kind video, avc1 codec, ~3000ms duration, 1280x720, and stored file", async () => {
    const user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const bytes = await file.arrayBuffer();

    const beforeTempCount = listTempFiles().length;

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as any;
    storedKeys.add(body.path);

    expect(body.kind).toBe("video");
    expect(body.mimeType).toBe("video/mp4");
    expect(body.codec).toMatch(/^avc1\./);
    expect(Math.abs(body.durationMs - 3000)).toBeLessThan(500);
    expect(body.width).toBe(1280);
    expect(body.height).toBe(720);
    expect(body.rotation).toBe(0);
    expect(body.animated).toBe(false);
    expect(body.variants).toBeNull();
    expect(body.placeholder).toBeNull();
    expect(body.path).toMatch(/^[0-9a-f]{2}\/[0-9a-f-]+\.mp4$/);

    // Verify row in database
    const row = db.select().from(media).where(eq(media.id, body.id)).get();
    expect(row).toBeDefined();
    expect(row?.kind).toBe("video");
    expect(row?.durationMs).toBe(body.durationMs);

    // Verify file in storage
    expect(await storage.exists(body.path)).toBe(true);

    // Verify no temp file left behind
    const afterTempCount = listTempFiles().length;
    expect(afterTempCount).toBe(beforeTempCount);
  });

  test("h264-aac.mov upload gives 201 with video/quicktime mime and mov extension", async () => {
    const user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "h264-aac.mov"));
    const bytes = await file.arrayBuffer();

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/quicktime",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as any;
    storedKeys.add(body.path);

    expect(body.kind).toBe("video");
    expect(body.mimeType).toBe("video/quicktime");
    expect(body.path).toMatch(/\.mov$/);
    expect(await storage.exists(body.path)).toBe(true);
  });

  test("rot90.mp4 upload gives 201 with width 720, height 1280, rotation 270", async () => {
    const user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "rot90.mp4"));
    const bytes = await file.arrayBuffer();

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as any;
    storedKeys.add(body.path);

    expect(body.kind).toBe("video");
    expect(body.width).toBe(720);
    expect(body.height).toBe(1280);
    expect(body.rotation).toBe(270);
    expect(await storage.exists(body.path)).toBe(true);
  });

  test("hevc.mp4 upload gives 415 UNSUPPORTED_MEDIA, leaving no row, temp, or stored file", async () => {
    const user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "hevc.mp4"));
    const bytes = await file.arrayBuffer();

    const beforeMediaCount = db.select().from(media).all().length;
    const beforeTempCount = listTempFiles().length;

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(415);
    const body = (await response.json()) as any;
    expect(body.code).toBe(ErrorCode.UNSUPPORTED_MEDIA);
    expect(body.message).toContain("HEVC");

    const afterMediaCount = db.select().from(media).all().length;
    expect(afterMediaCount).toBe(beforeMediaCount);

    const afterTempCount = listTempFiles().length;
    expect(afterTempCount).toBe(beforeTempCount);
  });

  test("garbage.bin upload gives 415 UNSUPPORTED_MEDIA, leaving no row, temp, or stored file", async () => {
    const user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "garbage.bin"));
    const bytes = await file.arrayBuffer();

    const beforeMediaCount = db.select().from(media).all().length;
    const beforeTempCount = listTempFiles().length;

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "application/octet-stream",
        "content-length": bytes.byteLength.toString()
      },
      body: bytes
    });

    expect(response.status).toBe(415);
    const body = (await response.json()) as any;
    expect(body.code).toBe(ErrorCode.UNSUPPORTED_MEDIA);

    const afterMediaCount = db.select().from(media).all().length;
    expect(afterMediaCount).toBe(beforeMediaCount);

    const afterTempCount = listTempFiles().length;
    expect(afterTempCount).toBe(beforeTempCount);
  });

  test("Content-Length header above limit rejects with 413 before reading body", async () => {
    const user = await createRouteUser();

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": (MAX_VIDEO_SIZE_BYTES + 100).toString()
      },
      body: new Uint8Array([1, 2, 3])
    });

    expect(response.status).toBe(413);
    const body = (await response.json()) as any;
    expect(body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
  });

  test("missing body rejects with 415 UNSUPPORTED_MEDIA and VIDEO_FILE_MESSAGE", async () => {
    const user = await createRouteUser();

    const response = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4"
      }
    });

    expect(response.status).toBe(415);
    const body = (await response.json()) as any;
    expect(body.code).toBe(ErrorCode.UNSUPPORTED_MEDIA);
    expect(body.message).toBe(VIDEO_FILE_MESSAGE);
  });
});

describe("GET /media/:shard/:name range requests for stored video", () => {
  let server: ReturnType<typeof Bun.serve>;
  let baseUrl: string;
  let user: RouteUser;
  let videoKey: string;
  let videoBytes: Uint8Array<ArrayBuffer>;

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      routes: {
        "/media/*": req => app.fetch(req)
      },
      fetch: app.fetch
    });
    baseUrl = `http://localhost:${server.port}`;

    user = await createRouteUser();
    const file = Bun.file(path.join(fixturesDir, "h264.mp4"));
    videoBytes = new Uint8Array(await file.arrayBuffer());

    const uploadRes = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": videoBytes.byteLength.toString()
      },
      body: videoBytes
    });

    expect(uploadRes.status).toBe(201);
    const body = (await uploadRes.json()) as { path: string };
    videoKey = body.path;
    storedKeys.add(videoKey);
  });

  afterAll(() => {
    server?.stop(true);
  });

  test("Range: bytes=0-1 Safari probe gives 206, content-length: 2, no transfer-encoding, exact 2 bytes, and strong ETag", async () => {
    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: "bytes=0-1"
      }
    });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(
      `bytes 0-1/${videoBytes.byteLength}`
    );
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-length")).toBe("2");
    expect(response.headers.get("transfer-encoding")).toBeNull();
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    expect(etag).not.toMatch(/^W\//);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(2);
    expect(bytes).toEqual(new Uint8Array(videoBytes.subarray(0, 2)));
  });

  test("Range: bytes=0-1 through app.fetch directly pins Elysia handleFile 206 slicing", async () => {
    const response = await routeRequest(`/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: "bytes=0-1"
      }
    });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(
      `bytes 0-1/${videoBytes.byteLength}`
    );
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-length")).toBe("2");
    expect(response.headers.get("content-type")).toBe("video/mp4");
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    expect(etag).not.toMatch(/^W\//);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(2);
    expect(bytes).toEqual(new Uint8Array(videoBytes.subarray(0, 2)));
  });

  test("Range: bytes=0-99 gives 206, content-range: bytes 0-99/<size>, accept-ranges: bytes, content-type: video/mp4, and 100 body bytes", async () => {
    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: "bytes=0-99"
      }
    });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(
      `bytes 0-99/${videoBytes.byteLength}`
    );
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-type")).toBe("video/mp4");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(100);
    expect(bytes).toEqual(new Uint8Array(videoBytes.subarray(0, 100)));
  });

  test("Range: bytes=-500 gives 206 with the correct start offset", async () => {
    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: "bytes=-500"
      }
    });

    const startOffset = videoBytes.byteLength - 500;
    const endOffset = videoBytes.byteLength - 1;

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(
      `bytes ${startOffset}-${endOffset}/${videoBytes.byteLength}`
    );
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-type")).toBe("video/mp4");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(500);
    expect(bytes).toEqual(
      new Uint8Array(videoBytes.subarray(startOffset, endOffset + 1))
    );
  });

  test("no Range gives 200 with the full body and the ETag", async () => {
    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie
      }
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(videoBytes.byteLength);
    expect(bytes).toEqual(videoBytes);
  });

  test("matching If-None-Match together with Range gives 304", async () => {
    const fullRes = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie
      }
    });
    const etag = fullRes.headers.get("etag");
    expect(etag).toBeTruthy();

    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: "bytes=0-99",
        "If-None-Match": etag!
      }
    });

    expect(response.status).toBe(304);
    const bytes = await response.arrayBuffer();
    expect(bytes.byteLength).toBe(0);
  });

  test("a range past the end gives 416", async () => {
    const response = await fetch(`${baseUrl}/media/${videoKey}`, {
      headers: {
        cookie: user.cookie,
        Range: `bytes=${videoBytes.byteLength + 100}-${videoBytes.byteLength + 200}`
      }
    });

    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe(
      `bytes */${videoBytes.byteLength}`
    );
  });
});

describe("POST /api/media/:id/poster route", () => {
  test("unauthenticated request returns 401", async () => {
    const user = await createRouteUser();
    const videoFile = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const videoRes = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": videoFile.size.toString()
      },
      body: await videoFile.arrayBuffer()
    });
    expect(videoRes.status).toBe(201);
    const videoMedia = (await videoRes.json()) as any;
    storedKeys.add(videoMedia.path);

    const form = new FormData();
    form.set("file", onePixelPngFile());

    const response = await routeRequest(`/api/media/${videoMedia.id}/poster`, {
      method: "POST",
      body: form
    });
    expect(response.status).toBe(401);
  });

  test("attaches variants and placeholder to a video row", async () => {
    const user = await createRouteUser();
    const videoFile = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const videoRes = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": videoFile.size.toString()
      },
      body: await videoFile.arrayBuffer()
    });
    expect(videoRes.status).toBe(201);
    const videoMedia = (await videoRes.json()) as any;
    storedKeys.add(videoMedia.path);

    const form = new FormData();
    form.set("file", onePixelPngFile());

    const response = await routeRequest(`/api/media/${videoMedia.id}/poster`, {
      method: "POST",
      headers: { cookie: user.cookie },
      body: form
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as any;

    expect(body.id).toBe(videoMedia.id);
    expect(body.kind).toBe("video");
    expect(body.variants).not.toBeNull();
    expect(body.variants.thumb).toMatch(/\.webp$/);
    expect(body.variants.small).toMatch(/\.webp$/);
    expect(typeof body.placeholder).toBe("string");
    expect(body.placeholder.length).toBeGreaterThan(0);

    storedKeys.add(body.variants.thumb);
    storedKeys.add(body.variants.small);

    // Verify variants in storage
    expect(await storage.exists(body.variants.thumb)).toBe(true);
    expect(await storage.exists(body.variants.small)).toBe(true);

    // Verify database row
    const row = db
      .select()
      .from(media)
      .where(eq(media.id, videoMedia.id))
      .get();
    expect(row).toBeDefined();
    expect(row?.variants).toEqual(body.variants);
    expect(row?.placeholder).toBe(body.placeholder);
  });

  test("403 for a non-owner", async () => {
    const owner = await createRouteUser();
    const nonOwner = await createRouteUser();

    const videoFile = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const videoRes = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "video/mp4",
        "content-length": videoFile.size.toString()
      },
      body: await videoFile.arrayBuffer()
    });
    expect(videoRes.status).toBe(201);
    const videoMedia = (await videoRes.json()) as any;
    storedKeys.add(videoMedia.path);

    const form = new FormData();
    form.set("file", onePixelPngFile());

    const response = await routeRequest(`/api/media/${videoMedia.id}/poster`, {
      method: "POST",
      headers: { cookie: nonOwner.cookie },
      body: form
    });

    expect(response.status).toBe(403);
  });

  test("409 on second call", async () => {
    const user = await createRouteUser();
    const videoFile = Bun.file(path.join(fixturesDir, "h264.mp4"));
    const videoRes = await routeRequest("/api/media/video", {
      method: "POST",
      headers: {
        cookie: user.cookie,
        "content-type": "video/mp4",
        "content-length": videoFile.size.toString()
      },
      body: await videoFile.arrayBuffer()
    });
    expect(videoRes.status).toBe(201);
    const videoMedia = (await videoRes.json()) as any;
    storedKeys.add(videoMedia.path);

    const form1 = new FormData();
    form1.set("file", onePixelPngFile());

    const res1 = await routeRequest(`/api/media/${videoMedia.id}/poster`, {
      method: "POST",
      headers: { cookie: user.cookie },
      body: form1
    });
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as any;
    storedKeys.add(body1.variants.thumb);
    storedKeys.add(body1.variants.small);

    const form2 = new FormData();
    form2.set("file", onePixelPngFile());

    const res2 = await routeRequest(`/api/media/${videoMedia.id}/poster`, {
      method: "POST",
      headers: { cookie: user.cookie },
      body: form2
    });
    expect(res2.status).toBe(409);
  });

  test("400 on an image-kind row", async () => {
    const user = await createRouteUser();
    const imgId = insertRouteMedia(user.id);
    storedKeys.add(mediaKey(imgId));

    const form = new FormData();
    form.set("file", onePixelPngFile());

    const response = await routeRequest(`/api/media/${imgId}/poster`, {
      method: "POST",
      headers: { cookie: user.cookie },
      body: form
    });

    expect(response.status).toBe(400);
  });

  test("404 on nonexistent media ID", async () => {
    const user = await createRouteUser();
    const form = new FormData();
    form.set("file", onePixelPngFile());

    const response = await routeRequest(`/api/media/nonexistent-id/poster`, {
      method: "POST",
      headers: { cookie: user.cookie },
      body: form
    });

    expect(response.status).toBe(404);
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
