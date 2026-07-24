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
}

export type StorageObject = {
  body: Blob | ReadableStream<Uint8Array>;
  // Complete HTTP ETag value, including required quotes.
  etag: string;
  contentType?: string;
};

const driver = process.env.STORAGE_DRIVER ?? "local";

export async function createStorage(): Promise<Storage> {
  switch (driver) {
    case "local": {
      const { LocalStorage } = await import("./local");
      return new LocalStorage();
    }
    // case "s3": { ... } — extension point.
    default:
      throw new Error(`Unknown STORAGE_DRIVER "${driver}"`);
  }
}

// Application-wide singleton; callers should not construct separate drivers.
export const storage: Storage = await createStorage();
