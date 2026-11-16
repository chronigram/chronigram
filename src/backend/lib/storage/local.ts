import { mkdirSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import path from "node:path";

import type { Storage, StorageObject } from "./storage";
import { resolveMediaDir } from "../paths";

// Sharded keys keep large media collections out of a single directory.
export class LocalStorage implements Storage {
  private readonly root: string;

  constructor(dir = resolveMediaDir()) {
    this.root = path.resolve(dir);
    mkdirSync(this.root, { recursive: true });
  }

  private abs(key: string): string {
    // Keys should be server-generated; reject traversal if a caller violates
    // that boundary.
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

  async get(key: string): Promise<StorageObject | null> {
    const file = Bun.file(this.abs(key));
    if (!(await file.exists())) return null;
    // Metadata avoids hashing bytes; weak marks that tradeoff. Remote drivers
    // may use native ETags.
    const etag = `W/"${file.size.toString(16)}-${file.lastModified.toString(16)}"`;
    return { body: file, etag };
  }

  async delete(key: string): Promise<void> {
    const abs = this.abs(key);
    const file = Bun.file(abs);
    if (await file.exists()) await rm(abs, { force: true });
  }

  async exists(key: string): Promise<boolean> {
    return Bun.file(this.abs(key)).exists();
  }

  getTempDir(): string {
    const tmpDir = path.join(this.root, ".tmp");
    mkdirSync(tmpDir, { recursive: true });
    return tmpDir;
  }

  getTempPath(filename: string): string {
    if (filename.includes("..") || path.isAbsolute(filename)) {
      throw new Error(`Invalid temp filename: "${filename}"`);
    }
    return path.join(this.getTempDir(), filename);
  }

  async moveFromTemp(tempPath: string, destKey: string): Promise<void> {
    const dest = this.abs(destKey);
    mkdirSync(path.dirname(dest), { recursive: true });
    await rename(tempPath, dest);
  }
}
