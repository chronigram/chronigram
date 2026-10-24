import { runMigrations } from "@/backend/lib/db";
import { loggerConfigured } from "@/backend/lib/logger";
import { type Storage } from "@/backend/lib/storage/storage";

import { processMediaCleanupBatch, pruneMediaCleanupJobs } from "./cleanup";
import type { MediaCleanupResult } from "./model";

export async function drainMediaCleanup(options?: {
  batchSize?: number;
  storage?: Storage;
}): Promise<MediaCleanupResult> {
  await loggerConfigured;

  let totalProcessed = 0;
  let totalCompleted = 0;
  let totalRetried = 0;
  let totalCancelled = 0;

  while (true) {
    const result = await processMediaCleanupBatch({
      limit: options?.batchSize,
      storage: options?.storage
    });
    if (result.processed === 0) {
      break;
    }
    totalProcessed += result.processed;
    totalCompleted += result.completed;
    totalRetried += result.retried;
    totalCancelled += result.cancelled;
  }

  pruneMediaCleanupJobs();

  return {
    processed: totalProcessed,
    completed: totalCompleted,
    retried: totalRetried,
    cancelled: totalCancelled
  };
}

if (import.meta.main) {
  await runMigrations();
  const result = await drainMediaCleanup();
  if (result.retried > 0) {
    process.exit(1);
  }
  process.exit(0);
}
