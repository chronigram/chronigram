import { readdir, stat, statfs } from "node:fs/promises";
import path from "node:path";

import {
  resolveDataDir,
  resolveDbPath,
  resolveMediaDir
} from "@/backend/lib/paths";

import { createTtlCache, type TtlCache } from "./cache";
import { defineCollector, type SystemCollector } from "./types";
import type { StorageInfo } from "../model";

type MediaScan = {
  mediaBytes: number;
  tempBytes: number;
  mediaFileCount: number;
  scannedAt: string;
};

type VolumeInfo = NonNullable<StorageInfo["volume"]>;

// I/O-heavy recursive walk: cache for 10 minutes; forceRefresh bypasses it.
const MEDIA_SCAN_TTL_MS = 10 * 60_000;

function isEnoent(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: string }).code === "ENOENT"
  );
}

export async function sumDatabaseBytes(dbPath: string): Promise<number> {
  if (dbPath === ":memory:") return 0;

  const sizes = await Promise.all(
    ["", "-wal", "-shm"].map(async suffix => {
      try {
        return (await stat(`${dbPath}${suffix}`)).size;
      } catch (err) {
        if (isEnoent(err)) return 0;
        throw err;
      }
    })
  );
  return sizes.reduce((total, size) => total + size, 0);
}

export async function walkMediaDir(mediaDir: string): Promise<MediaScan> {
  let mediaBytes = 0;
  let tempBytes = 0;
  let mediaFileCount = 0;

  const pending: { dir: string; temp: boolean }[] = [
    { dir: mediaDir, temp: false }
  ];

  while (pending.length > 0) {
    const current = pending.pop()!;
    let entries;
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch (err) {
      if (isEnoent(err)) continue;
      throw err;
    }

    await Promise.all(
      entries.map(async entry => {
        if (entry.isSymbolicLink()) return;
        const fullPath = path.join(current.dir, entry.name);

        if (entry.isDirectory()) {
          const isTemp =
            !current.temp && current.dir === mediaDir
              ? entry.name === ".tmp"
              : current.temp;
          pending.push({ dir: fullPath, temp: isTemp });
          return;
        }
        if (!entry.isFile()) return;

        try {
          const size = (await stat(fullPath)).size;
          if (current.temp) {
            tempBytes += size;
          } else {
            mediaBytes += size;
            mediaFileCount += 1;
          }
        } catch (err) {
          if (!isEnoent(err)) throw err;
        }
      })
    );
  }

  return {
    mediaBytes,
    tempBytes,
    mediaFileCount,
    scannedAt: new Date().toISOString()
  };
}

async function readVolumeStats(
  mediaDir: string,
  dataDir: string
): Promise<VolumeInfo | null> {
  for (const dir of [mediaDir, dataDir]) {
    try {
      const stats = await statfs(dir);
      return {
        totalBytes: stats.blocks * stats.bsize,
        availableBytes: stats.bavail * stats.bsize,
        usedBytes: Math.max(0, (stats.blocks - stats.bfree) * stats.bsize)
      };
    } catch {
      // Try the next directory, then degrade to null.
    }
  }
  return null;
}

const scanCaches = new Map<string, TtlCache<MediaScan>>();

function scanCache(mediaDir: string): TtlCache<MediaScan> {
  let cache = scanCaches.get(mediaDir);
  if (!cache) {
    // `joinForce`: a running walk is already fresh work, so a rescan joins it
    // instead of starting a second recursive pass over the media directory.
    cache = createTtlCache<MediaScan>({
      ttlMs: MEDIA_SCAN_TTL_MS,
      joinForce: true
    });
    scanCaches.set(mediaDir, cache);
  }
  return cache;
}

export async function getMediaScan(
  mediaDir: string,
  forceRefresh: boolean
): Promise<MediaScan | null> {
  if ((process.env.STORAGE_DRIVER ?? "local") !== "local") return null;

  return scanCache(mediaDir).read(forceRefresh, () => walkMediaDir(mediaDir));
}

export function resetMediaScanCacheForTest(): void {
  scanCaches.clear();
}

const storageCollectorBase = defineCollector<StorageInfo>({
  key: "storage",
  ttlMs: 0,
  async collect({ forceRefresh }) {
    const dataDir = resolveDataDir();
    const dbPath = resolveDbPath();
    const mediaDir = resolveMediaDir();

    const [databaseBytes, volume, mediaScan] = await Promise.all([
      sumDatabaseBytes(dbPath),
      readVolumeStats(mediaDir, dataDir),
      getMediaScan(mediaDir, forceRefresh)
    ]);

    return {
      driver: process.env.STORAGE_DRIVER ?? "local",
      chronigram: {
        totalBytes:
          databaseBytes +
          (mediaScan?.mediaBytes ?? 0) +
          (mediaScan?.tempBytes ?? 0),
        databaseBytes,
        mediaBytes: mediaScan?.mediaBytes ?? null,
        tempBytes: mediaScan?.tempBytes ?? null,
        mediaFileCount: mediaScan?.mediaFileCount ?? null,
        scannedAt: mediaScan?.scannedAt ?? null
      },
      volume,
      paths: { dataDir, dbPath, mediaDir }
    };
  }
});

export const storageCollector: SystemCollector<StorageInfo> = {
  ...storageCollectorBase,
  resetForTest() {
    storageCollectorBase.resetForTest();
    resetMediaScanCacheForTest();
  }
};
