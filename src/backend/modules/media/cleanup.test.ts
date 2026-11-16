import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { existsSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  comments,
  media,
  mediaCleanupJobs,
  postMedia,
  posts,
  profiles,
  user
} from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { BOOTSTRAP_ADMIN } from "@/backend/lib/bootstrap";
import { db } from "@/backend/lib/db";
import { LocalStorage } from "@/backend/lib/storage/local";
import type { Storage, StorageObject } from "@/backend/lib/storage/storage";
import { updateProfile } from "@/backend/modules/users/service";
import {
  bootstrapAdminId,
  insertOwnedMedia,
  insertTestUser,
  uniqueUsername
} from "@/backend/tests/helpers";
import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest,
  signIn,
  trackRouteUser
} from "@/backend/tests/route-harness";

import {
  enqueueOwnedMediaCleanup,
  processMediaCleanupBatch,
  pruneMediaCleanupJobs,
  retireUnreferencedMedia,
  startMediaCleanupWorker,
  startOrphanMediaSweep,
  sweepOrphanMedia
} from "./cleanup";

class MemoryStorage implements Storage {
  readonly objects = new Map<string, Blob>();
  readonly deleted: string[] = [];
  failKeyOnDelete: string | null = null;

  async put(
    key: string,
    data: Blob | NodeJS.TypedArray | ArrayBuffer,
    mime: string
  ): Promise<void> {
    this.objects.set(
      key,
      data instanceof Blob ? data : new Blob([data], { type: mime })
    );
  }

  async get(key: string): Promise<StorageObject | null> {
    const body = this.objects.get(key);
    return body ? { body, etag: `"${key}"` } : null;
  }

  async delete(key: string): Promise<void> {
    if (this.failKeyOnDelete && key === this.failKeyOnDelete) {
      throw new Error(`Injected storage delete error for key: ${key}`);
    }
    this.deleted.push(key);
    this.objects.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    return this.objects.has(key);
  }

  getTempDir(): string {
    return "/tmp";
  }

  getTempPath(filename: string): string {
    return `/tmp/${filename}`;
  }

  async moveFromTemp(tempPath: string, destKey: string): Promise<void> {
    const file = Bun.file(tempPath);
    const bytes = await file.arrayBuffer();
    this.objects.set(destKey, new Blob([bytes]));
    const { rm } = await import("node:fs/promises");
    await rm(tempPath, { force: true });
  }
}

describe("Media Cleanup Service", () => {
  beforeEach(() => {
    db.delete(mediaCleanupJobs).run();
  });

  afterAll(() => {
    cleanupRouteUsers();
    db.delete(mediaCleanupJobs).run();
  });

  test("enqueue captures the original plus all variants exactly once", () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = crypto.randomUUID();
    const origKey = `ab/${mediaId}.png`;
    const thumbKey = `ab/${mediaId}-thumb.webp`;
    const smallKey = `ab/${mediaId}-small.webp`;

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: userId,
        path: origKey,
        mimeType: "image/png",
        sizeBytes: 100,
        variants: { thumb: thumbKey, small: smallKey }
      })
      .run();

    const candidates = enqueueOwnedMediaCleanup(userId);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.mediaId).toBe(mediaId);
    expect(candidates[0]!.objectKeys.sort()).toEqual(
      [origKey, thumbKey, smallKey].sort()
    );

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job).toBeDefined();
    expect(job!.state).toBe("pending");
    expect(job!.attempts).toBe(0);
    const storedKeys = (
      typeof job!.objectKeys === "string"
        ? JSON.parse(job!.objectKeys)
        : job!.objectKeys
    ) as string[];
    expect(storedKeys.sort()).toEqual([origKey, thumbKey, smallKey].sort());
  });

  test("repeated enqueue for the same media ID is idempotent and reactivates a cancelled job", () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = insertOwnedMedia(userId);

    enqueueOwnedMediaCleanup(userId);

    // Manually mark cancelled with attempts and error
    db.update(mediaCleanupJobs)
      .set({
        state: "cancelled",
        attempts: 4,
        lastError: "previously aborted"
      })
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .run();

    // Re-enqueue
    const candidates = enqueueOwnedMediaCleanup(userId);
    expect(candidates).toHaveLength(1);

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job).toBeDefined();
    expect(job!.state).toBe("pending");
    expect(job!.attempts).toBe(0);
    expect(job!.lastError).toBeNull();
    expect(job!.leaseUntil).toBeNull();
  });

  test("a job is cancelled without touching storage when its media row still exists", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = insertOwnedMedia(userId);
    const origKey = `ab/${mediaId}.png`;

    // Enqueue with 0ms delay so it's immediately eligible
    enqueueOwnedMediaCleanup(userId, { enqueueDelayMs: 0 });

    const memStorage = new MemoryStorage();
    await memStorage.put(origKey, new Blob(["hello"]), "image/png");

    const result = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(Date.now() + 1000)
    });

    expect(result.cancelled).toBe(1);
    expect(memStorage.deleted).toHaveLength(0);
    expect(await memStorage.exists(origKey)).toBe(true);

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job!.state).toBe("cancelled");
  });

  test("successful processing removes every object and marks the job completed", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = crypto.randomUUID();
    const origKey = `ab/${mediaId}.png`;
    const thumbKey = `ab/${mediaId}-thumb.webp`;

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: userId,
        path: origKey,
        mimeType: "image/png",
        sizeBytes: 50,
        variants: { thumb: thumbKey, small: thumbKey }
      })
      .run();

    enqueueOwnedMediaCleanup(userId, { enqueueDelayMs: 0 });

    // Simulate account deletion cascading the media row away
    db.delete(media).where(eq(media.id, mediaId)).run();

    const memStorage = new MemoryStorage();
    await memStorage.put(origKey, new Blob(["original"]), "image/png");
    await memStorage.put(thumbKey, new Blob(["thumb"]), "image/webp");

    const result = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(Date.now() + 1000)
    });

    expect(result.completed).toBe(1);
    expect(await memStorage.exists(origKey)).toBe(false);
    expect(await memStorage.exists(thumbKey)).toBe(false);

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job!.state).toBe("completed");
    expect(job!.completedAt).not.toBeNull();
    expect(job!.leaseUntil).toBeNull();
  });

  test("missing objects are successful", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = insertOwnedMedia(userId);

    enqueueOwnedMediaCleanup(userId, { enqueueDelayMs: 0 });
    db.delete(media).where(eq(media.id, mediaId)).run();

    const memStorage = new MemoryStorage();
    // Do not put the object in memStorage — simulate missing object

    const result = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(Date.now() + 1000)
    });

    expect(result.completed).toBe(1);
    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job!.state).toBe("completed");
  });

  test("partial storage failure retains retryable work, increments attempts, and later succeeds", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = crypto.randomUUID();
    const origKey = `ab/${mediaId}.png`;
    const thumbKey = `ab/${mediaId}-thumb.webp`;

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: userId,
        path: origKey,
        mimeType: "image/png",
        sizeBytes: 50,
        variants: { thumb: thumbKey, small: thumbKey }
      })
      .run();

    enqueueOwnedMediaCleanup(userId, { enqueueDelayMs: 0 });
    db.delete(media).where(eq(media.id, mediaId)).run();

    const memStorage = new MemoryStorage();
    await memStorage.put(origKey, new Blob(["orig"]), "image/png");
    await memStorage.put(thumbKey, new Blob(["thumb"]), "image/webp");

    // Inject failure on deleting thumbKey
    memStorage.failKeyOnDelete = thumbKey;

    const baseTime = new Date();
    const result1 = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(baseTime.getTime() + 1000)
    });

    expect(result1.retried).toBe(1);

    const jobAfterFailure = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(jobAfterFailure!.state).toBe("pending");
    expect(jobAfterFailure!.attempts).toBe(1);
    expect(jobAfterFailure!.lastError).toContain(
      "Injected storage delete error"
    );
    expect(jobAfterFailure!.leaseUntil).toBeNull();
    // notBefore must be backed off into the future
    expect(jobAfterFailure!.notBefore.getTime()).toBeGreaterThan(
      baseTime.getTime()
    );

    // Now fix storage and advance past notBefore
    memStorage.failKeyOnDelete = null;
    const futureTime = new Date(jobAfterFailure!.notBefore.getTime() + 5000);

    const result2 = await processMediaCleanupBatch({
      storage: memStorage,
      now: futureTime
    });

    expect(result2.completed).toBe(1);
    const finalJob = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(finalJob!.state).toBe("completed");
    expect(finalJob!.lastError).toBeNull();
  });

  test("corrupted or malformed object_keys is treated as retryable failure instead of silent completion", async () => {
    const memStorage = new MemoryStorage();
    const nowSec = Math.floor(Date.now() / 1000);

    // Case 1: unparseable JSON string
    const id1 = crypto.randomUUID();
    db.run(sql`
      INSERT INTO media_cleanup_jobs (id, media_id, object_keys, state, attempts, not_before, created_at, updated_at)
      VALUES (${id1}, ${crypto.randomUUID()}, '{not-valid-json', 'pending', 0, ${nowSec - 10}, ${nowSec}, ${nowSec})
    `);

    const result1 = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date()
    });

    expect(result1.completed).toBe(0);
    expect(result1.retried).toBe(1);

    const job1 = db
      .select({
        state: mediaCleanupJobs.state,
        attempts: mediaCleanupJobs.attempts,
        lastError: mediaCleanupJobs.lastError
      })
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, id1))
      .get();
    expect(job1!.state).toBe("pending");
    expect(job1!.attempts).toBe(1);
    expect(job1!.lastError).not.toBeNull();
    expect(memStorage.deleted).toEqual([]);

    // Clear jobs before next case
    db.delete(mediaCleanupJobs).run();

    // Case 2: empty string key [""] (storage root guard)
    const id2 = crypto.randomUUID();
    db.run(sql`
      INSERT INTO media_cleanup_jobs (id, media_id, object_keys, state, attempts, not_before, created_at, updated_at)
      VALUES (${id2}, ${crypto.randomUUID()}, '[""]', 'pending', 0, ${nowSec - 10}, ${nowSec}, ${nowSec})
    `);

    const result2 = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date()
    });

    expect(result2.completed).toBe(0);
    expect(result2.retried).toBe(1);

    const job2 = db
      .select({
        state: mediaCleanupJobs.state,
        attempts: mediaCleanupJobs.attempts,
        lastError: mediaCleanupJobs.lastError
      })
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, id2))
      .get();
    expect(job2!.state).toBe("pending");
    expect(job2!.attempts).toBe(1);
    expect(job2!.lastError).toContain("Malformed object_keys");
    expect(memStorage.deleted).toEqual([]);
  });

  test("expired processing leases are reclaimed; unexpired leases are not", async () => {
    const nowSec = Math.floor(Date.now() / 1000);

    // Job 1: expired lease
    const id1 = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: id1,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/1.png"],
        state: "processing",
        attempts: 0,
        notBefore: new Date((nowSec - 100) * 1000),
        leaseUntil: new Date((nowSec - 10) * 1000)
      })
      .run();

    // Job 2: active lease
    const id2 = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: id2,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/2.png"],
        state: "processing",
        attempts: 0,
        notBefore: new Date((nowSec - 100) * 1000),
        leaseUntil: new Date((nowSec + 300) * 1000)
      })
      .run();

    // Run batch with limit 0 (so only lease reclamation runs)
    await processMediaCleanupBatch({
      limit: 0,
      now: new Date(nowSec * 1000)
    });

    const job1 = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, id1))
      .get();
    const job2 = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, id2))
      .get();

    expect(job1!.state).toBe("pending");
    expect(job1!.leaseUntil).toBeNull();

    expect(job2!.state).toBe("processing");
    expect(job2!.leaseUntil).not.toBeNull();
  });

  test("completed and cancelled jobs older than the retention period are pruned", () => {
    const now = new Date();
    const oldDate = new Date(now.getTime() - 35 * 86400 * 1000); // 35 days ago
    const recentDate = new Date(now.getTime() - 2 * 86400 * 1000); // 2 days ago

    const oldCompletedId = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: oldCompletedId,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/old1.png"],
        state: "completed",
        notBefore: oldDate,
        createdAt: oldDate,
        updatedAt: oldDate,
        completedAt: oldDate
      })
      .run();

    const oldCancelledId = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: oldCancelledId,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/old2.png"],
        state: "cancelled",
        notBefore: oldDate,
        createdAt: oldDate,
        updatedAt: oldDate
      })
      .run();

    const recentCompletedId = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: recentCompletedId,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/recent.png"],
        state: "completed",
        notBefore: recentDate,
        createdAt: recentDate,
        updatedAt: recentDate,
        completedAt: recentDate
      })
      .run();

    const pendingId = crypto.randomUUID();
    db.insert(mediaCleanupJobs)
      .values({
        id: pendingId,
        mediaId: crypto.randomUUID(),
        objectKeys: ["ab/pending.png"],
        state: "pending",
        notBefore: oldDate,
        createdAt: oldDate,
        updatedAt: oldDate
      })
      .run();

    const prunedCount = pruneMediaCleanupJobs({
      retentionMs: 30 * 86400 * 1000,
      now
    });
    expect(prunedCount).toBeGreaterThanOrEqual(2);

    const oldComp = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, oldCompletedId))
      .get();
    const oldCanc = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, oldCancelledId))
      .get();
    const recentComp = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, recentCompletedId))
      .get();
    const pendingJob = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.id, pendingId))
      .get();

    expect(oldComp).toBeUndefined();
    expect(oldCanc).toBeUndefined();
    expect(recentComp).toBeDefined();
    expect(pendingJob).toBeDefined();
  });
});

describe("Account Deletion & Media Cleanup Integration", () => {
  beforeEach(() => {
    db.delete(mediaCleanupJobs).run();
  });

  afterAll(() => {
    cleanupRouteUsers();
  });

  test("Admin removal through Better Auth deletes user, cascades references, creates cleanup jobs, and cleans storage", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const targetUser = await createRouteUser();
    const otherUser = await createRouteUser();

    const localStorage = new LocalStorage();

    // Create 2 media items owned by targetUser
    const mediaId1 = crypto.randomUUID();
    const key1 = `ab/${mediaId1}.png`;
    await localStorage.put(key1, new Blob(["media 1"]), "image/png");

    const mediaId2 = crypto.randomUUID();
    const key2 = `ab/${mediaId2}.png`;
    await localStorage.put(key2, new Blob(["media 2"]), "image/png");

    db.insert(media)
      .values([
        {
          id: mediaId1,
          uploaderId: targetUser.id,
          path: key1,
          mimeType: "image/png",
          sizeBytes: 10
        },
        {
          id: mediaId2,
          uploaderId: targetUser.id,
          path: key2,
          mimeType: "image/png",
          sizeBytes: 10
        }
      ])
      .run();

    // Create a post owned by targetUser referencing mediaId1
    const postId = crypto.randomUUID();
    db.insert(posts)
      .values({
        id: postId,
        authorId: targetUser.id,
        caption: "Test post"
      })
      .run();
    db.insert(postMedia)
      .values({
        postId,
        mediaId: mediaId1,
        position: 0
      })
      .run();

    // Set otherUser avatar to mediaId2 (FK ON DELETE SET NULL)
    db.update(profiles)
      .set({ avatarMediaId: mediaId2 })
      .where(eq(profiles.userId, otherUser.id))
      .run();

    // Perform account removal as admin via members module endpoint
    const response = await routeRequest(`/api/members/${targetUser.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: adminCookie
      }
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ userId: targetUser.id });

    // Assert DB state after deletion:
    // User is gone
    const deletedUser = db
      .select()
      .from(user)
      .where(eq(user.id, targetUser.id))
      .get();
    expect(deletedUser).toBeUndefined();

    // Profile is gone
    const deletedProfile = db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, targetUser.id))
      .get();
    expect(deletedProfile).toBeUndefined();

    // Post and post_media are cascaded away
    const postRow = db.select().from(posts).where(eq(posts.id, postId)).get();
    expect(postRow).toBeUndefined();

    const postMediaRow = db
      .select()
      .from(postMedia)
      .where(eq(postMedia.postId, postId))
      .get();
    expect(postMediaRow).toBeUndefined();

    // Owned media rows are cascaded away
    const mediaRows = db
      .select()
      .from(media)
      .where(inArray(media.id, [mediaId1, mediaId2]))
      .all();
    expect(mediaRows).toHaveLength(0);

    // Other user profile avatarMediaId is set to NULL by foreign key
    const otherProfile = db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, otherUser.id))
      .get();
    expect(otherProfile!.avatarMediaId).toBeNull();

    // Cleanup jobs exist for both media
    const jobs = db
      .select()
      .from(mediaCleanupJobs)
      .where(inArray(mediaCleanupJobs.mediaId, [mediaId1, mediaId2]))
      .all();
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      expect(job.state).toBe("pending");
    }

    // Now run worker / drain to process jobs
    // Advance time past the 60s enqueue delay
    const drainResult = await processMediaCleanupBatch({
      storage: localStorage,
      now: new Date(Date.now() + 120_000)
    });
    expect(drainResult.completed).toBe(2);

    // Objects are removed from storage
    expect(await localStorage.exists(key1)).toBe(false);
    expect(await localStorage.exists(key2)).toBe(false);
  });

  test("A forced enqueue failure prevents user deletion", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const targetUser = await createRouteUser();

    // Insert media with invalid key containing path traversal
    const badMediaId = crypto.randomUUID();
    db.insert(media)
      .values({
        id: badMediaId,
        uploaderId: targetUser.id,
        path: "../invalid/escape.png",
        mimeType: "image/png",
        sizeBytes: 10
      })
      .run();

    // Attempt deletion
    const response = await routeRequest(`/api/members/${targetUser.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: adminCookie
      }
    });

    // Better Auth catches the hook error and returns failure (500)
    expect(response.status).not.toBe(200);

    // User and media rows still exist in database
    const userRow = db
      .select()
      .from(user)
      .where(eq(user.id, targetUser.id))
      .get();
    expect(userRow).toBeDefined();

    const mediaRow = db
      .select()
      .from(media)
      .where(eq(media.id, badMediaId))
      .get();
    expect(mediaRow).toBeDefined();

    // Clean up invalid media row so subsequent tests aren't affected
    db.delete(media).where(eq(media.id, badMediaId)).run();
  });

  test("A storage outage does not restore the user or expose deleted media; jobs succeed after storage recovers", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );

    const targetUser = await createRouteUser();
    const mediaId = crypto.randomUUID();
    const key = `ab/${mediaId}.png`;

    const memStorage = new MemoryStorage();
    await memStorage.put(key, new Blob(["bytes"]), "image/png");

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: targetUser.id,
        path: key,
        mimeType: "image/png",
        sizeBytes: 10
      })
      .run();

    // Remove user
    const res = await routeRequest(`/api/members/${targetUser.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: adminCookie
      }
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ userId: targetUser.id });

    // User is committed deleted
    expect(
      db.select().from(user).where(eq(user.id, targetUser.id)).get()
    ).toBeUndefined();

    // Simulate storage outage during batch run
    memStorage.failKeyOnDelete = key;
    const batch1 = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(Date.now() + 120_000)
    });
    expect(batch1.retried).toBe(1);

    // User is NOT restored
    expect(
      db.select().from(user).where(eq(user.id, targetUser.id)).get()
    ).toBeUndefined();

    // Storage recovers
    memStorage.failKeyOnDelete = null;
    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();

    const batch2 = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(job!.notBefore.getTime() + 5000)
    });
    expect(batch2.completed).toBe(1);
    expect(await memStorage.exists(key)).toBe(false);
  });

  test("Anonymous and non-admin callers retain Better Auth's existing authorization behavior for account removal", async () => {
    const targetUser = await createRouteUser();
    const regularUser = await createRouteUser();
    const bootstrapId = bootstrapAdminId();

    // 1. Anonymous caller -> 401
    const anonRes = await routeRequest(`/api/members/${targetUser.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000"
      }
    });
    expect(anonRes.status).toBe(401);

    // 2. Non-admin caller -> 403
    const nonAdminRes = await routeRequest(`/api/members/${targetUser.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: regularUser.cookie
      }
    });
    expect(nonAdminRes.status).toBe(403);

    // 3. Attempting to remove bootstrap admin -> 403 (immortal admin)
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const bootRes = await routeRequest(`/api/members/${bootstrapId}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: adminCookie
      }
    });
    expect(bootRes.status).toBe(403);

    // 4. Admin attempting self-removal -> 400 (cannot remove yourself)
    const secondAdminEmail = `${uniqueUsername()}@example.test`;
    const secondAdmin = await auth.api.createUser({
      body: {
        email: secondAdminEmail,
        password: "adminpassword123",
        name: "Second Admin",
        role: "admin"
      }
    });
    const secondAdminCookie = await signIn(
      secondAdminEmail,
      "adminpassword123"
    );
    const selfRes = await routeRequest(`/api/members/${secondAdmin.user.id}`, {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: secondAdminCookie
      }
    });
    expect(selfRes.status).toBe(400);

    // Clean up secondAdmin
    db.delete(user).where(eq(user.id, secondAdmin.user.id)).run();

    // Bootstrap admin is still alive
    const bootRow = db
      .select()
      .from(user)
      .where(eq(user.id, bootstrapId))
      .get();
    expect(bootRow).toBeDefined();
  });

  test("Better Auth admin surface is closed: POST /api/auth/admin/remove-user returns 403 even for admin", async () => {
    const adminCookie = await signIn(
      BOOTSTRAP_ADMIN.email,
      BOOTSTRAP_ADMIN.password
    );
    const targetUser = await createRouteUser();

    const res = await routeRequest("/api/auth/admin/remove-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: adminCookie
      },
      body: JSON.stringify({ userId: targetUser.id })
    });

    expect(res.status).toBe(403);

    // Clean up targetUser
    db.delete(user).where(eq(user.id, targetUser.id)).run();
  });

  test("A simulated failure after enqueue but before user deletion leaves media bytes intact and produces a cancelled job", async () => {
    const targetUser = await createRouteUser();
    const mediaId = crypto.randomUUID();
    const key = `ab/${mediaId}.png`;

    const memStorage = new MemoryStorage();
    await memStorage.put(key, new Blob(["bytes"]), "image/png");

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: targetUser.id,
        path: key,
        mimeType: "image/png",
        sizeBytes: 10
      })
      .run();

    // Enqueue cleanup jobs (as hook would do)
    enqueueOwnedMediaCleanup(targetUser.id, { enqueueDelayMs: 0 });

    // But user deletion failed/aborted — user and media still exist in DB.
    // Worker runs:
    const result = await processMediaCleanupBatch({
      storage: memStorage,
      now: new Date(Date.now() + 1000)
    });

    // The job is cancelled because the media row still exists
    expect(result.cancelled).toBe(1);

    // Media bytes in storage remain completely intact
    expect(await memStorage.exists(key)).toBe(true);
    expect(memStorage.deleted).toHaveLength(0);

    // Job in DB is marked cancelled
    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job!.state).toBe("cancelled");
  });

  test("Restarting between database deletion and cleanup still processes the pending job", async () => {
    const targetUser = await createRouteUser();
    const mediaId = crypto.randomUUID();
    const key = `ab/${mediaId}.png`;

    const memStorage = new MemoryStorage();
    await memStorage.put(key, new Blob(["restart test bytes"]), "image/png");

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: targetUser.id,
        path: key,
        mimeType: "image/png",
        sizeBytes: 10
      })
      .run();

    // Enqueue jobs
    enqueueOwnedMediaCleanup(targetUser.id, { enqueueDelayMs: 0 });

    // User and media deleted from DB
    db.delete(media).where(eq(media.id, mediaId)).run();
    db.delete(user).where(eq(user.id, targetUser.id)).run();

    // Pending job is persisted in database.
    // Simulate server restart cycle: start → stop → start → stop.
    // First worker start and stop:
    const stopWorker1 = startMediaCleanupWorker({
      pollIntervalMs: 60_000,
      storage: memStorage
    });
    stopWorker1();

    // Second worker start: verify no duplicate shutdown hook warning was emitted.
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
      origWarn(...args);
    };

    let stopWorker2: () => void = () => {};
    try {
      stopWorker2 = startMediaCleanupWorker({
        pollIntervalMs: 60_000,
        storage: memStorage
      });
    } finally {
      console.warn = origWarn;
    }

    expect(warnings.some(w => w.includes("duplicate shutdown hook"))).toBe(
      false
    );

    // Allow the second worker startup batch Promise to resolve
    await new Promise(resolve => setTimeout(resolve, 50));
    stopWorker2();

    // The pending job was processed and completed by the second worker
    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job!.state).toBe("completed");
    expect(await memStorage.exists(key)).toBe(false);
  });

  test("retireUnreferencedMedia returns null if media row does not exist", () => {
    const result = db.transaction(tx => {
      return retireUnreferencedMedia(tx, "non-existent-media-id");
    });
    expect(result).toBeNull();
  });

  test("retireUnreferencedMedia returns null if referenced by postMedia", () => {
    const userA = insertTestUser(uniqueUsername());
    trackRouteUser(userA);
    const mediaId = insertOwnedMedia(userA);
    const postId = crypto.randomUUID();

    db.insert(posts)
      .values({ id: postId, authorId: userA, caption: "Post" })
      .run();
    db.insert(postMedia).values({ postId, mediaId, position: 0 }).run();

    try {
      const result = db.transaction(tx => {
        return retireUnreferencedMedia(tx, mediaId);
      });
      expect(result).toBeNull();

      const row = db.select().from(media).where(eq(media.id, mediaId)).get();
      expect(row).toBeDefined();
    } finally {
      db.delete(postMedia).where(eq(postMedia.postId, postId)).run();
      db.delete(posts).where(eq(posts.id, postId)).run();
      db.delete(media).where(eq(media.id, mediaId)).run();
    }
  });

  test("retireUnreferencedMedia returns null if referenced by another profile", () => {
    const userA = insertTestUser(uniqueUsername());
    const userB = insertTestUser(uniqueUsername());
    trackRouteUser(userA);
    trackRouteUser(userB);
    const mediaId = insertOwnedMedia(userA);

    db.update(profiles)
      .set({ avatarMediaId: mediaId })
      .where(eq(profiles.userId, userB))
      .run();

    try {
      const result = db.transaction(tx => {
        return retireUnreferencedMedia(tx, mediaId);
      });
      expect(result).toBeNull();

      const row = db.select().from(media).where(eq(media.id, mediaId)).get();
      expect(row).toBeDefined();
    } finally {
      db.update(profiles)
        .set({ avatarMediaId: null })
        .where(eq(profiles.userId, userB))
        .run();
      db.delete(media).where(eq(media.id, mediaId)).run();
    }
  });

  test("retireUnreferencedMedia returns null if referenced by a comment", () => {
    const userA = insertTestUser(uniqueUsername());
    trackRouteUser(userA);
    const mediaId = insertOwnedMedia(userA);
    const postMediaId = insertOwnedMedia(userA);
    const postId = crypto.randomUUID();
    const commentId = crypto.randomUUID();

    db.insert(posts)
      .values({ id: postId, authorId: userA, caption: "Post" })
      .run();
    db.insert(postMedia)
      .values({ postId, mediaId: postMediaId, position: 0 })
      .run();
    db.insert(comments)
      .values({
        id: commentId,
        postId,
        authorId: userA,
        body: "has media",
        mediaId
      })
      .run();

    try {
      const result = db.transaction(tx => {
        return retireUnreferencedMedia(tx, mediaId);
      });
      expect(result).toBeNull();

      const row = db.select().from(media).where(eq(media.id, mediaId)).get();
      expect(row).toBeDefined();
    } finally {
      db.delete(comments).where(eq(comments.id, commentId)).run();
      db.delete(postMedia).where(eq(postMedia.postId, postId)).run();
      db.delete(posts).where(eq(posts.id, postId)).run();
      db.delete(media).where(eq(media.id, mediaId)).run();
      db.delete(media).where(eq(media.id, postMediaId)).run();
    }
  });

  test("retireUnreferencedMedia rolls back media deletion and job upsert on transaction error", () => {
    const userA = insertTestUser(uniqueUsername());
    trackRouteUser(userA);
    const mediaId = insertOwnedMedia(userA);

    try {
      expect(() => {
        db.transaction(tx => {
          retireUnreferencedMedia(tx, mediaId);
          throw new Error("simulated transaction abort");
        });
      }).toThrow("simulated transaction abort");

      const row = db.select().from(media).where(eq(media.id, mediaId)).get();
      expect(row).toBeDefined();

      const job = db
        .select()
        .from(mediaCleanupJobs)
        .where(eq(mediaCleanupJobs.mediaId, mediaId))
        .get();
      expect(job).toBeUndefined();
    } finally {
      db.delete(media).where(eq(media.id, mediaId)).run();
    }
  });

  test("end-to-end: updateProfile replaces avatar and processMediaCleanupBatch deletes original and variants from storage", async () => {
    const targetUser = await createRouteUser();
    const oldMediaId = crypto.randomUUID();
    const newMediaId = insertOwnedMedia(targetUser.id);

    const origKey = `ab/${oldMediaId}.png`;
    const thumbKey = `ab/${oldMediaId}-thumb.webp`;
    const smallKey = `ab/${oldMediaId}-small.webp`;

    const memStorage = new MemoryStorage();
    await memStorage.put(origKey, new Blob(["original"]), "image/png");
    await memStorage.put(thumbKey, new Blob(["thumb"]), "image/webp");
    await memStorage.put(smallKey, new Blob(["small"]), "image/webp");

    db.insert(media)
      .values({
        id: oldMediaId,
        uploaderId: targetUser.id,
        path: origKey,
        mimeType: "image/png",
        sizeBytes: 100,
        variants: { thumb: thumbKey, small: smallKey }
      })
      .run();

    updateProfile(targetUser.id, { avatarMediaId: oldMediaId });

    // Replace avatar
    const updated = updateProfile(targetUser.id, {
      avatarMediaId: newMediaId
    });
    expect(updated.avatarMediaId).toBe(newMediaId);

    // Old media row is deleted from DB
    const oldRow = db
      .select()
      .from(media)
      .where(eq(media.id, oldMediaId))
      .get();
    expect(oldRow).toBeUndefined();

    // Job is pending
    const jobBefore = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(jobBefore?.state).toBe("pending");
    expect(jobBefore?.objectKeys).toEqual([origKey, thumbKey, smallKey]);

    // Objects still exist before delay
    expect(await memStorage.exists(origKey)).toBe(true);
    expect(await memStorage.exists(thumbKey)).toBe(true);
    expect(await memStorage.exists(smallKey)).toBe(true);

    // Run past the delay
    const pastDelay = new Date(Date.now() + 120_000);
    const result = await processMediaCleanupBatch({
      storage: memStorage,
      now: pastDelay
    });
    expect(result.completed).toBe(1);

    // Objects are deleted from storage
    expect(await memStorage.exists(origKey)).toBe(false);
    expect(await memStorage.exists(thumbKey)).toBe(false);
    expect(await memStorage.exists(smallKey)).toBe(false);

    // Job is marked completed
    const jobAfter = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(jobAfter?.state).toBe("completed");
  });
});

describe("Orphan Media Sweep", () => {
  beforeEach(() => {
    db.delete(mediaCleanupJobs).run();
  });

  afterAll(() => {
    cleanupRouteUsers();
    db.delete(mediaCleanupJobs).run();
  });

  test("an old orphan is retired", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = crypto.randomUUID();
    const origKey = `ab/${mediaId}.mp4`;
    const thumbKey = `ab/${mediaId}-thumb.webp`;
    const smallKey = `ab/${mediaId}-small.webp`;

    const now = new Date();
    // 50 hours old (> 48 hours)
    const oldCreatedAt = new Date(now.getTime() - 50 * 60 * 60 * 1000);

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: userId,
        path: origKey,
        mimeType: "video/mp4",
        sizeBytes: 1024,
        kind: "video",
        durationMs: 3500,
        codec: "avc1.64001f",
        variants: { thumb: thumbKey, small: smallKey },
        createdAt: oldCreatedAt
      })
      .run();

    const result = await sweepOrphanMedia({ now });
    expect(result.retiredMediaIds).toContain(mediaId);

    // Media row is deleted
    const mediaRow = db.select().from(media).where(eq(media.id, mediaId)).get();
    expect(mediaRow).toBeUndefined();

    // Cleanup job is enqueued
    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job).toBeDefined();
    expect(job!.state).toBe("pending");
    const storedKeys = (
      typeof job!.objectKeys === "string"
        ? JSON.parse(job!.objectKeys)
        : job!.objectKeys
    ) as string[];
    expect(storedKeys.sort()).toEqual([origKey, thumbKey, smallKey].sort());
  });

  test("a recent orphan is kept", async () => {
    const userId = insertTestUser(uniqueUsername());
    trackRouteUser(userId);
    const mediaId = crypto.randomUUID();
    const origKey = `ab/${mediaId}.png`;

    const now = new Date();
    // 2 hours old (< 48 hours)
    const recentCreatedAt = new Date(now.getTime() - 2 * 60 * 60 * 1000);

    db.insert(media)
      .values({
        id: mediaId,
        uploaderId: userId,
        path: origKey,
        mimeType: "image/png",
        sizeBytes: 500,
        createdAt: recentCreatedAt
      })
      .run();

    try {
      const result = await sweepOrphanMedia({ now });
      expect(result.retiredMediaIds).not.toContain(mediaId);

      // Media row is kept
      const mediaRow = db
        .select()
        .from(media)
        .where(eq(media.id, mediaId))
        .get();
      expect(mediaRow).toBeDefined();

      // No cleanup job created
      const job = db
        .select()
        .from(mediaCleanupJobs)
        .where(eq(mediaCleanupJobs.mediaId, mediaId))
        .get();
      expect(job).toBeUndefined();
    } finally {
      db.delete(media).where(eq(media.id, mediaId)).run();
    }
  });

  test("each of the three reference types protects its media", async () => {
    const userA = insertTestUser(uniqueUsername());
    const userB = insertTestUser(uniqueUsername());
    trackRouteUser(userA);
    trackRouteUser(userB);

    const now = new Date();
    const oldCreatedAt = new Date(now.getTime() - 50 * 60 * 60 * 1000);

    // 1. Post media reference
    const postMediaId = crypto.randomUUID();
    db.insert(media)
      .values({
        id: postMediaId,
        uploaderId: userA,
        path: `ab/${postMediaId}.png`,
        mimeType: "image/png",
        sizeBytes: 100,
        createdAt: oldCreatedAt
      })
      .run();

    const postId = crypto.randomUUID();
    db.insert(posts)
      .values({ id: postId, authorId: userA, caption: "Test post" })
      .run();
    db.insert(postMedia)
      .values({ postId, mediaId: postMediaId, position: 0 })
      .run();

    // 2. Comment media reference
    const commentMediaId = crypto.randomUUID();
    db.insert(media)
      .values({
        id: commentMediaId,
        uploaderId: userA,
        path: `ab/${commentMediaId}.png`,
        mimeType: "image/png",
        sizeBytes: 100,
        createdAt: oldCreatedAt
      })
      .run();

    const commentId = crypto.randomUUID();
    db.insert(comments)
      .values({
        id: commentId,
        postId,
        authorId: userA,
        body: "Comment with media",
        mediaId: commentMediaId
      })
      .run();

    // 3. Profile avatar reference
    const avatarMediaId = crypto.randomUUID();
    db.insert(media)
      .values({
        id: avatarMediaId,
        uploaderId: userA,
        path: `ab/${avatarMediaId}.png`,
        mimeType: "image/png",
        sizeBytes: 100,
        createdAt: oldCreatedAt
      })
      .run();

    db.update(profiles)
      .set({ avatarMediaId })
      .where(eq(profiles.userId, userB))
      .run();

    try {
      const result = await sweepOrphanMedia({ now });
      expect(result.retiredMediaIds).not.toContain(postMediaId);
      expect(result.retiredMediaIds).not.toContain(commentMediaId);
      expect(result.retiredMediaIds).not.toContain(avatarMediaId);

      // All three media rows still exist
      const remaining = db
        .select({ id: media.id })
        .from(media)
        .where(inArray(media.id, [postMediaId, commentMediaId, avatarMediaId]))
        .all();
      expect(remaining.map(r => r.id).sort()).toEqual(
        [postMediaId, commentMediaId, avatarMediaId].sort()
      );
    } finally {
      db.update(profiles)
        .set({ avatarMediaId: null })
        .where(eq(profiles.userId, userB))
        .run();
      db.delete(comments).where(eq(comments.id, commentId)).run();
      db.delete(postMedia).where(eq(postMedia.postId, postId)).run();
      db.delete(posts).where(eq(posts.id, postId)).run();
      db.delete(media)
        .where(inArray(media.id, [postMediaId, commentMediaId, avatarMediaId]))
        .run();
    }
  });

  test("a stale temp file is removed", async () => {
    const localStorage = new LocalStorage();
    const tempDir = localStorage.getTempDir();
    const staleFilename = `stale-upload-${crypto.randomUUID()}.tmp`;
    const stalePath = path.join(tempDir, staleFilename);

    writeFileSync(stalePath, "stale temp content");

    const now = new Date();
    // Make it 2 hours old (> 1 hour)
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    utimesSync(stalePath, twoHoursAgo, twoHoursAgo);

    expect(existsSync(stalePath)).toBe(true);

    const result = await sweepOrphanMedia({ now, storage: localStorage });
    expect(result.deletedTempFiles).toContain(staleFilename);
    expect(existsSync(stalePath)).toBe(false);
  });

  test("a fresh temp file is kept", async () => {
    const localStorage = new LocalStorage();
    const tempDir = localStorage.getTempDir();
    const freshFilename = `fresh-upload-${crypto.randomUUID()}.tmp`;
    const freshPath = path.join(tempDir, freshFilename);

    writeFileSync(freshPath, "fresh temp content");

    const now = new Date();
    // 5 minutes old (< 1 hour)
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
    utimesSync(freshPath, fiveMinutesAgo, fiveMinutesAgo);

    try {
      expect(existsSync(freshPath)).toBe(true);

      const result = await sweepOrphanMedia({ now, storage: localStorage });
      expect(result.deletedTempFiles).not.toContain(freshFilename);
      expect(existsSync(freshPath)).toBe(true);
    } finally {
      if (existsSync(freshPath)) {
        rmSync(freshPath, { force: true });
      }
    }
  });

  test("startOrphanMediaSweep starts, can be stopped cleanly, and registers shutdown hook", async () => {
    const localStorage = new LocalStorage();
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
      origWarn(...args);
    };

    let stopSweep: (() => void) | undefined;
    try {
      stopSweep = startOrphanMediaSweep({
        intervalMs: 60_000,
        initialDelayMs: 0,
        storage: localStorage
      });
    } finally {
      console.warn = origWarn;
    }

    expect(warnings.some(w => w.includes("duplicate shutdown hook"))).toBe(
      false
    );
    expect(typeof stopSweep).toBe("function");

    // Allow the immediate runSweep() to complete
    await new Promise(resolve => setTimeout(resolve, 50));
    stopSweep();
  });
});
