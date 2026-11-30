import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  getMediaScan,
  resetMediaScanCacheForTest,
  storageCollector,
  sumDatabaseBytes,
  walkMediaDir
} from "./storage";

let root = "";

async function scratchDir(name: string): Promise<string> {
  const dir = path.join(root, name);
  await mkdir(dir, { recursive: true });
  return dir;
}

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "chronigram-system-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

beforeEach(() => {
  resetMediaScanCacheForTest();
});

describe("sumDatabaseBytes", () => {
  test("sums the database, WAL, and SHM files", async () => {
    const dir = await scratchDir("db");
    const dbPath = path.join(dir, "chronigram.db");
    await writeFile(dbPath, "a".repeat(10));
    await writeFile(`${dbPath}-wal`, "b".repeat(5));
    await writeFile(`${dbPath}-shm`, "c".repeat(2));

    expect(await sumDatabaseBytes(dbPath)).toBe(17);
  });

  test("returns 0 for an in-memory database and missing files", async () => {
    expect(await sumDatabaseBytes(":memory:")).toBe(0);

    const dir = await scratchDir("db-missing");
    expect(await sumDatabaseBytes(path.join(dir, "absent.db"))).toBe(0);
  });
});

describe("walkMediaDir", () => {
  test("separates media from .tmp files and skips symlinks", async () => {
    const mediaDir = await scratchDir("walk");
    await mkdir(path.join(mediaDir, "nested", ".tmp"), { recursive: true });
    await mkdir(path.join(mediaDir, ".tmp"), { recursive: true });

    await writeFile(path.join(mediaDir, "a.bin"), "a".repeat(100));
    await writeFile(path.join(mediaDir, "nested", "b.bin"), "b".repeat(50));
    await writeFile(
      path.join(mediaDir, "nested", ".tmp", "c.bin"),
      "c".repeat(40)
    );
    await writeFile(path.join(mediaDir, ".tmp", "upload.part"), "d".repeat(30));
    await symlink(mediaDir, path.join(mediaDir, "loop"));

    const scan = await walkMediaDir(mediaDir);
    expect(scan.mediaBytes).toBe(190);
    expect(scan.tempBytes).toBe(30);
    expect(scan.mediaFileCount).toBe(3);
    expect(Number.isNaN(Date.parse(scan.scannedAt))).toBe(false);
  });

  test("tolerates a missing directory", async () => {
    const scan = await walkMediaDir(path.join(root, "does-not-exist"));
    expect(scan).toMatchObject({
      mediaBytes: 0,
      tempBytes: 0,
      mediaFileCount: 0
    });
  });
});

describe("getMediaScan", () => {
  test("caches the walk until forceRefresh", async () => {
    const mediaDir = await scratchDir("cached");
    await writeFile(path.join(mediaDir, "one.bin"), "a".repeat(10));

    const first = await getMediaScan(mediaDir, false);
    expect(first?.mediaBytes).toBe(10);

    await writeFile(path.join(mediaDir, "two.bin"), "b".repeat(5));
    const cached = await getMediaScan(mediaDir, false);
    expect(cached?.mediaBytes).toBe(10);

    const refreshed = await getMediaScan(mediaDir, true);
    expect(refreshed?.mediaBytes).toBe(15);
  });

  test("single-flights concurrent scans", async () => {
    const mediaDir = await scratchDir("inflight");
    await writeFile(path.join(mediaDir, "one.bin"), "a".repeat(10));

    const first = getMediaScan(mediaDir, false);
    const second = getMediaScan(mediaDir, false);
    const [a, b] = await Promise.all([first, second]);

    expect(a).toBe(b);
    expect(a?.mediaBytes).toBe(10);
  });

  test("keys cached and in-flight scans by media directory", async () => {
    const first = await scratchDir("keyed-first");
    const second = await scratchDir("keyed-second");
    await writeFile(path.join(first, "one.bin"), "a".repeat(10));
    await writeFile(path.join(second, "one.bin"), "b".repeat(20));

    const [firstScan, secondScan] = await Promise.all([
      getMediaScan(first, false),
      getMediaScan(second, false)
    ]);

    expect(firstScan?.mediaBytes).toBe(10);
    expect(secondScan?.mediaBytes).toBe(20);
    expect((await getMediaScan(first, false))?.mediaBytes).toBe(10);
  });

  test("storageCollector.resetForTest clears the media scan cache", async () => {
    const mediaDir = await scratchDir("collector-reset");
    await writeFile(path.join(mediaDir, "one.bin"), "a".repeat(10));
    expect((await getMediaScan(mediaDir, false))?.mediaBytes).toBe(10);

    await writeFile(path.join(mediaDir, "two.bin"), "b".repeat(5));
    storageCollector.resetForTest();

    expect((await getMediaScan(mediaDir, false))?.mediaBytes).toBe(15);
  });
});
