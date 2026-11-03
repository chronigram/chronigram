import path from "node:path";

export function resolveDataDir(): string {
  return path.resolve(process.env.CHRONIGRAM_DATA_DIR ?? "./data");
}

export function resolveDbPath(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL === ":memory:"
      ? ":memory:"
      : path.resolve(process.env.DATABASE_URL);
  }
  return path.join(resolveDataDir(), "chronigram.db");
}

export function resolveMediaDir(): string {
  if (process.env.STORAGE_LOCAL_DIR) {
    return path.resolve(process.env.STORAGE_LOCAL_DIR);
  }
  return path.join(resolveDataDir(), "media");
}
