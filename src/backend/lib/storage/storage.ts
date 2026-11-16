import { LocalStorage } from "./local";

// Storage backend boundary: STORAGE_DRIVER selects drivers without changing
// upload logic. Keys are opaque and server-generated, never client filenames.

export interface Storage {
  // Writes bytes unchanged and resolves only when durable.
  put(
    key: string,
    data: Blob | NodeJS.TypedArray | ArrayBuffer,
    mime: string
  ): Promise<void>;

  // Returns a backend-neutral response body.
  get(key: string): Promise<StorageObject | null>;

  delete(key: string): Promise<void>;

  exists(key: string): Promise<boolean>;

  getTempPath(filename: string): string;

  getTempDir(): string;

  moveFromTemp(tempPath: string, destKey: string): Promise<void>;
}

export type StorageObject = {
  body: Blob | ReadableStream<Uint8Array>;
  // Complete HTTP ETag value, including required quotes.
  etag: string;
  contentType?: string;
};

export function createStorage(): Storage {
  const driver = process.env.STORAGE_DRIVER ?? "local";
  switch (driver) {
    case "local": {
      return new LocalStorage();
    }
    // case "s3": { ... } — extension point.
    default:
      throw new Error(`Unknown STORAGE_DRIVER "${driver}"`);
  }
}

// Application-wide singleton; callers should not construct separate drivers.
export const storage: Storage = createStorage();
