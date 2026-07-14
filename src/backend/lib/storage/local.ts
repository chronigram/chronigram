import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Storage } from "./storage";

// Local-disk driver. Keys are shaped "{shard}/{id}-{variant}.{ext}" where shard
// is the first two hex chars of the id — avoids flat directories at scale.
export class LocalStorage implements Storage {
  private readonly root: string;

  constructor(dir = process.env.STORAGE_LOCAL_DIR ?? "./data/media") {
    this.root = path.resolve(dir);
    mkdirSync(this.root, { recursive: true });
  }

  private abs(key: string): string {
    // Keys are server-generated so this should never trip — cheap insurance
    // against a future caller bug.
    if (key.includes("..") || path.isAbsolute(key)) {
      throw new Error(`Invalid storage key: "${key}"`);
    }
    return path.join(this.root, key);
  }

  async put(
    key: string,
    data: Blob | NodeJS.TypedArray | ArrayBuffer,
    _mime: string
  ): Promise<void> {
    const abs = this.abs(key);
    mkdirSync(path.dirname(abs), { recursive: true });
    await Bun.write(abs, data);
  }

  async get(key: string): Promise<Bun.BunFile | null> {
    const file = Bun.file(this.abs(key));
    if (!(await file.exists())) return null;
    return file;
  }

  async delete(key: string): Promise<void> {
    const abs = this.abs(key);
    const file = Bun.file(abs);
    if (await file.exists()) await unlink(abs);
  }

  async exists(key: string): Promise<boolean> {
    return Bun.file(this.abs(key)).exists();
  }

  resolvePath(key: string): string | null {
    return this.abs(key);
  }
}

// rm is stable; Bun.file().delete() is experimental and version-dependent.
async function unlink(absPath: string): Promise<void> {
  const { rm } = await import("node:fs/promises");
  await rm(absPath, { force: true });
}
