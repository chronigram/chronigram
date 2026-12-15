import { eq, sql } from "drizzle-orm";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

import {
  comments,
  media,
  mediaCleanupJobs,
  postMedia,
  profiles
} from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { formatDuration, getLogger, logFormat } from "@/backend/lib/logger";
import { registerShutdown } from "@/backend/lib/shutdown";
import { storage, type Storage } from "@/backend/lib/storage/storage";

import {
  CLEANUP_BATCH_SIZE,
  CLEANUP_ENQUEUE_DELAY_MS,
  CLEANUP_INITIAL_RETRY_DELAY_MS,
  CLEANUP_LEASE_DURATION_MS,
  CLEANUP_MAX_BACKOFF_MS,
  CLEANUP_POLL_INTERVAL_MS,
  CLEANUP_PRUNE_BATCH_SIZE,
  CLEANUP_RETENTION_MS,
  CLEANUP_SWEEP_INITIAL_DELAY_MS,
  CLEANUP_SWEEP_INTERVAL_MS,
  CLEANUP_SWEEP_ORPHAN_AGE_MS,
  CLEANUP_SWEEP_TEMP_FILE_AGE_MS
} from "./constants";
import type { MediaCleanupCandidate, MediaCleanupResult } from "./model";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const cleanupLog = getLogger(["app", "media", "cleanup"]);

function validateStorageKey(key: unknown): string {
  if (typeof key !== "string" || key.trim() === "") {
    throw new Error("Invalid storage key: empty or not a string");
  }
  if (key.includes("..") || path.isAbsolute(key) || key.startsWith("/")) {
    throw new Error(`Invalid storage key: "${key}"`);
  }
  return key;
}

function extractMediaKeys(row: {
  id: string;
  path: string;
  variants: Record<string, string | null> | null;
}): string[] {
  const keys = new Set<string>();
  keys.add(validateStorageKey(row.path));

  if (row.variants) {
    for (const variantKey of Object.values(row.variants)) {
      if (variantKey != null) {
        keys.add(validateStorageKey(variantKey));
      }
    }
  }

  if (keys.size === 0) {
    throw new Error(`Media ${row.id} has no valid storage keys`);
  }

  return Array.from(keys);
}

function upsertCleanupJob(
  tx: Transaction,
  mediaId: string,
  objectKeys: string[],
  notBefore: Date,
  now: Date
): void {
  tx.insert(mediaCleanupJobs)
    .values({
      id: crypto.randomUUID(),
      mediaId,
      objectKeys,
      state: "pending",
      attempts: 0,
      notBefore,
      leaseUntil: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null
    })
    .onConflictDoUpdate({
      target: mediaCleanupJobs.mediaId,
      set: {
        objectKeys: sql`excluded.object_keys`,
        state: "pending",
        attempts: 0,
        notBefore: sql`excluded.not_before`,
        leaseUntil: null,
        lastError: null,
        updatedAt: sql`excluded.updated_at`,
        completedAt: null
      }
    })
    .run();
}

// Deletion → hook → jobs table → worker:
// Record cleanup candidates in mediaCleanupJobs before user deletion cascades owned media rows.
export function enqueueOwnedMediaCleanup(
  ownerId: string,
  options?: { enqueueDelayMs?: number }
): MediaCleanupCandidate[] {
  const rows = db
    .select()
    .from(media)
    .where(eq(media.uploaderId, ownerId))
    .all();

  const now = new Date();
  const notBefore = new Date(
    now.getTime() + (options?.enqueueDelayMs ?? CLEANUP_ENQUEUE_DELAY_MS)
  );

  const candidates: MediaCleanupCandidate[] = [];

  db.transaction(tx => {
    for (const row of rows) {
      const objectKeys = extractMediaKeys(row);
      candidates.push({ mediaId: row.id, objectKeys });
      upsertCleanupJob(tx, row.id, objectKeys, notBefore, now);
    }
  });

  cleanupLog.info("cleanup enqueued before account deletion", {
    ownerId,
    jobCount: candidates.length
  });

  return candidates;
}

// Avatar replace/remove or post deletion → jobs table → worker:
// Record cleanup candidate in mediaCleanupJobs and delete unreferenced media row.
export function retireUnreferencedMedia(
  tx: Transaction,
  mediaId: string,
  options?: { enqueueDelayMs?: number; now?: Date }
): MediaCleanupCandidate | null {
  const mediaRow = tx.select().from(media).where(eq(media.id, mediaId)).get();

  if (!mediaRow) {
    return null;
  }

  const postRef = tx
    .select({ mediaId: postMedia.mediaId })
    .from(postMedia)
    .where(eq(postMedia.mediaId, mediaId))
    .get();

  if (postRef) {
    return null;
  }

  const profileRef = tx
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.avatarMediaId, mediaId))
    .get();

  if (profileRef) {
    return null;
  }

  const commentRef = tx
    .select({ id: comments.id })
    .from(comments)
    .where(eq(comments.mediaId, mediaId))
    .get();

  if (commentRef) {
    return null;
  }

  const objectKeys = extractMediaKeys(mediaRow);
  const now = options?.now ?? new Date();
  const notBefore = new Date(
    now.getTime() + (options?.enqueueDelayMs ?? CLEANUP_ENQUEUE_DELAY_MS)
  );

  upsertCleanupJob(tx, mediaRow.id, objectKeys, notBefore, now);

  tx.delete(media).where(eq(media.id, mediaId)).run();

  cleanupLog.info("unreferenced media retired and cleanup enqueued", {
    mediaId
  });

  return { mediaId: mediaRow.id, objectKeys };
}

export async function processMediaCleanupBatch(options?: {
  limit?: number;
  storage?: Storage;
  now?: Date;
}): Promise<MediaCleanupResult> {
  const limit = options?.limit ?? CLEANUP_BATCH_SIZE;
  const mediaStorage = options?.storage ?? storage;
  const currentTime = options?.now ?? new Date();
  const nowSec = Math.floor(currentTime.getTime() / 1000);
  const leaseUntilSec = Math.floor(
    (currentTime.getTime() + CLEANUP_LEASE_DURATION_MS) / 1000
  );

  // Claim eligible jobs in a short SQLite transaction.
  const { reclaimed, claimedRows } = db.transaction(tx => {
    // 1. Reclaim expired processing leases back to pending.
    const expiredRows = tx.all<{ id: string; media_id: string }>(sql`
      UPDATE media_cleanup_jobs
      SET state = 'pending',
          lease_until = NULL,
          updated_at = ${nowSec}
      WHERE state = 'processing' AND lease_until <= ${nowSec}
      RETURNING id, media_id;
    `);

    // 2. Claim pending jobs up to limit.
    const claimed = tx.all<{
      id: string;
      media_id: string;
      object_keys: string;
      state: string;
      attempts: number;
      not_before: number;
      lease_until: number | null;
      last_error: string | null;
      created_at: number;
      updated_at: number;
      completed_at: number | null;
    }>(sql`
      UPDATE media_cleanup_jobs
      SET state = 'processing',
          lease_until = ${leaseUntilSec},
          updated_at = ${nowSec}
      WHERE id IN (
        SELECT id FROM media_cleanup_jobs
        WHERE state = 'pending' AND not_before <= ${nowSec}
        ORDER BY not_before ASC
        LIMIT ${limit}
      )
      RETURNING *;
    `);

    return { reclaimed: expiredRows, claimedRows: claimed };
  });

  for (const r of reclaimed) {
    cleanupLog.warn("processing lease reclaimed after a crash", {
      jobId: r.id,
      mediaId: r.media_id
    });
  }

  let completed = 0;
  let retried = 0;
  let cancelled = 0;

  for (const job of claimedRows) {
    // Check if the media row still exists in the database.
    const existingMedia = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, job.media_id))
      .get();

    if (existingMedia) {
      db.update(mediaCleanupJobs)
        .set({
          state: "cancelled",
          leaseUntil: null,
          updatedAt: new Date()
        })
        .where(eq(mediaCleanupJobs.id, job.id))
        .run();

      cleanupLog.warn("job cancelled because media row still exists", {
        jobId: job.id,
        mediaId: job.media_id
      });
      cancelled++;
      continue;
    }

    let keys: string[] = [];
    let failedKey: string | null = null;
    let deletionError: unknown = null;

    // Malformed keys deliberately ride the retry pipeline: there is no
    // terminal "failed" state, and retries can't fix corruption — they keep
    // the job visible (lastError, drain's non-zero exit) instead of silently
    // completing or getting pruned. Empty strings are rejected to mirror
    // validateStorageKey at enqueue: [""] must never target a storage root.
    try {
      const parsed =
        typeof job.object_keys === "string"
          ? JSON.parse(job.object_keys)
          : job.object_keys;
      if (
        Array.isArray(parsed) &&
        parsed.length > 0 &&
        parsed.every(k => typeof k === "string" && k.length > 0)
      ) {
        keys = parsed;
      } else {
        deletionError = new Error(
          `Malformed object_keys: expected non-empty string[], got ${JSON.stringify(parsed)}`
        );
      }
    } catch (err) {
      deletionError = err;
    }

    if (!deletionError) {
      for (const key of keys) {
        try {
          await mediaStorage.delete(key);
        } catch (err) {
          failedKey = key;
          deletionError = err;
          break;
        }
      }
    }

    const jobNow = new Date();

    if (!deletionError) {
      db.update(mediaCleanupJobs)
        .set({
          state: "completed",
          leaseUntil: null,
          lastError: null,
          completedAt: jobNow,
          updatedAt: jobNow
        })
        .where(eq(mediaCleanupJobs.id, job.id))
        .run();
      completed++;
    } else {
      const nextAttempts = job.attempts + 1;
      const baseBackoff = Math.min(
        CLEANUP_INITIAL_RETRY_DELAY_MS * Math.pow(2, nextAttempts - 1),
        CLEANUP_MAX_BACKOFF_MS
      );
      const jitter = Math.random() * 0.2 * baseBackoff;
      const backoffMs = Math.min(
        Math.round(baseBackoff + jitter),
        CLEANUP_MAX_BACKOFF_MS
      );
      const notBefore = new Date(jobNow.getTime() + backoffMs);
      const errorMsg = String(
        deletionError instanceof Error ? deletionError.message : deletionError
      ).slice(0, 1000);

      db.update(mediaCleanupJobs)
        .set({
          state: "pending",
          attempts: nextAttempts,
          notBefore,
          leaseUntil: null,
          lastError: errorMsg,
          updatedAt: jobNow
        })
        .where(eq(mediaCleanupJobs.id, job.id))
        .run();

      cleanupLog.warn("retry scheduled", {
        jobId: job.id,
        mediaId: job.media_id,
        attempt: nextAttempts,
        failedKey,
        backoffMs,
        err: deletionError
      });
      retried++;
    }
  }

  if (claimedRows.length > 0) {
    cleanupLog.info("processed cleanup batch", {
      processed: claimedRows.length,
      completed,
      retried,
      cancelled
    });
  }

  return {
    processed: claimedRows.length,
    completed,
    retried,
    cancelled
  };
}

export function pruneMediaCleanupJobs(options?: {
  retentionMs?: number;
  limit?: number;
  now?: Date;
}): number {
  const retentionMs = options?.retentionMs ?? CLEANUP_RETENTION_MS;
  const limit = options?.limit ?? CLEANUP_PRUNE_BATCH_SIZE;
  const currentTime = options?.now ?? new Date();
  const cutoffSec = Math.floor((currentTime.getTime() - retentionMs) / 1000);

  const pruned = db.all<{ id: string }>(sql`
    DELETE FROM media_cleanup_jobs
    WHERE id IN (
      SELECT id FROM media_cleanup_jobs
      WHERE (state = 'completed' AND COALESCE(completed_at, updated_at) <= ${cutoffSec})
         OR (state = 'cancelled' AND updated_at <= ${cutoffSec})
      LIMIT ${limit}
    )
    RETURNING id;
  `);

  return pruned.length;
}

// Deletion → hook → jobs table → worker:
// In-process worker claiming and processing eligible mediaCleanupJobs on a timer.
export function startMediaCleanupWorker(options?: {
  pollIntervalMs?: number;
  batchSize?: number;
  storage?: Storage;
}): () => void {
  const pollIntervalMs = options?.pollIntervalMs ?? CLEANUP_POLL_INTERVAL_MS;
  const batchSize = options?.batchSize ?? CLEANUP_BATCH_SIZE;
  const workerStorage = options?.storage ?? storage;

  const startMessage = `media cleanup worker started (poll: ${formatDuration(pollIntervalMs)}, batch: ${batchSize})`;
  if (logFormat === "json") {
    cleanupLog.info(startMessage, { pollIntervalMs, batchSize });
  } else {
    cleanupLog.info(startMessage);
  }

  // Run one batch immediately at startup.
  processMediaCleanupBatch({ limit: batchSize, storage: workerStorage })
    .then(() => pruneMediaCleanupJobs())
    .catch(err => cleanupLog.error("initial cleanup batch error", { err }));

  const timer = setInterval(async () => {
    try {
      await processMediaCleanupBatch({
        limit: batchSize,
        storage: workerStorage
      });
      pruneMediaCleanupJobs();
    } catch (err) {
      cleanupLog.error("cleanup worker batch error", { err });
    }
  }, pollIntervalMs);

  if (timer.unref) timer.unref();

  const stop = () => {
    clearInterval(timer);
    cleanupLog.info("media cleanup worker stopped");
  };

  const unregister = registerShutdown("media-cleanup-worker", stop);
  return () => {
    stop();
    unregister();
  };
}

async function sweepStaleTempFiles(options?: {
  now?: Date;
  tempFileAgeMs?: number;
  storage?: Storage;
  tempDir?: string;
}): Promise<string[]> {
  const currentTime = options?.now ?? new Date();
  const tempFileAgeMs =
    options?.tempFileAgeMs ?? CLEANUP_SWEEP_TEMP_FILE_AGE_MS;
  const mediaStorage = options?.storage ?? storage;

  const targetDir = options?.tempDir ?? mediaStorage.getTempDir();

  const deleted: string[] = [];
  try {
    const entries = await readdir(targetDir);
    for (const entry of entries) {
      const filePath = path.join(targetDir, entry);
      try {
        const fileStat = await stat(filePath);
        if (fileStat.isFile()) {
          const ageMs = currentTime.getTime() - fileStat.mtimeMs;
          if (ageMs >= tempFileAgeMs) {
            await rm(filePath, { force: true });
            deleted.push(entry);
            cleanupLog.info("stale temp file removed", {
              filename: entry,
              ageMs
            });
          }
        }
      } catch (err) {
        cleanupLog.warn("failed to clean temp file", { filePath, err });
      }
    }
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      cleanupLog.warn("failed to read temp directory", { targetDir, err });
    }
  }

  return deleted;
}

interface SweepOptions {
  now?: Date;
  orphanAgeMs?: number;
  tempFileAgeMs?: number;
  storage?: Storage;
}

interface SweepOrphanMediaResult {
  retiredMediaIds: string[];
  deletedTempFiles: string[];
}

// Hourly sweep deletes unreferenced media of any kind older than 48 hours,
// plus stale upload temp files older than 1 hour.
export async function sweepOrphanMedia(
  options?: SweepOptions
): Promise<SweepOrphanMediaResult> {
  const now = options?.now ?? new Date();
  const orphanAgeMs = options?.orphanAgeMs ?? CLEANUP_SWEEP_ORPHAN_AGE_MS;
  const cutoffSec = Math.floor((now.getTime() - orphanAgeMs) / 1000);

  // 1. Select unreferenced media older than 48 hours
  const candidates = db.all<{ id: string }>(sql`
    SELECT id FROM media
    WHERE created_at <= ${cutoffSec}
      AND NOT EXISTS (SELECT 1 FROM post_media WHERE post_media.media_id = media.id)
      AND NOT EXISTS (SELECT 1 FROM comments WHERE comments.media_id = media.id)
      AND NOT EXISTS (SELECT 1 FROM profiles WHERE profiles.avatar_media_id = media.id)
    LIMIT ${CLEANUP_BATCH_SIZE}
  `);

  const retiredMediaIds: string[] = [];
  for (const candidate of candidates) {
    try {
      const retired = db.transaction(tx => {
        return retireUnreferencedMedia(tx, candidate.id, { now });
      });
      if (retired) {
        retiredMediaIds.push(candidate.id);
      }
    } catch (err) {
      cleanupLog.error("failed to retire orphan media", {
        mediaId: candidate.id,
        err
      });
    }
  }

  // 2. Clean stale temp files older than 1 hour in <storage root>/.tmp/
  const deletedTempFiles = await sweepStaleTempFiles({
    now,
    tempFileAgeMs: options?.tempFileAgeMs,
    storage: options?.storage
  });

  if (retiredMediaIds.length > 0 || deletedTempFiles.length > 0) {
    cleanupLog.info("orphan media sweep completed", {
      retiredCount: retiredMediaIds.length,
      deletedTempCount: deletedTempFiles.length
    });
  }

  return { retiredMediaIds, deletedTempFiles };
}

// In-process timer: runs shortly after boot, then every hour, and stops on shutdown.
export function startOrphanMediaSweep(options?: {
  intervalMs?: number;
  initialDelayMs?: number;
  orphanAgeMs?: number;
  tempFileAgeMs?: number;
  storage?: Storage;
}): () => void {
  const intervalMs = options?.intervalMs ?? CLEANUP_SWEEP_INTERVAL_MS;
  const initialDelayMs =
    options?.initialDelayMs ?? CLEANUP_SWEEP_INITIAL_DELAY_MS;
  const sweepStorage = options?.storage ?? storage;

  const startMessage = `orphan media sweep started (interval: ${formatDuration(intervalMs)}, delay: ${formatDuration(initialDelayMs)})`;
  if (logFormat === "json") {
    cleanupLog.info(startMessage, { intervalMs, initialDelayMs });
  } else {
    cleanupLog.info(startMessage);
  }

  let initialTimer: Timer | null = null;
  const runSweep = async () => {
    try {
      await sweepOrphanMedia({
        now: new Date(),
        orphanAgeMs: options?.orphanAgeMs,
        tempFileAgeMs: options?.tempFileAgeMs,
        storage: sweepStorage
      });
    } catch (err) {
      cleanupLog.error("orphan media sweep error", { err });
    }
  };

  if (initialDelayMs > 0) {
    initialTimer = setTimeout(() => {
      initialTimer = null;
      void runSweep();
    }, initialDelayMs);
    if (initialTimer.unref) initialTimer.unref();
  } else {
    void runSweep();
  }

  const timer = setInterval(() => {
    void runSweep();
  }, intervalMs);

  if (timer.unref) timer.unref();

  const stop = () => {
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    clearInterval(timer);
    cleanupLog.info("orphan media sweep stopped");
  };

  const unregister = registerShutdown("orphan-media-sweep", stop);
  return () => {
    stop();
    unregister();
  };
}
