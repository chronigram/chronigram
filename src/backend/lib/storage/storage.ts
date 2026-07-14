// Swap point for storage backends. New drivers (S3/MinIO) plug in here via
// STORAGE_DRIVER; uploads never change.
//
// Keys are opaque, server-generated strings (e.g. "ab/<id>-thumb.webp") —
// drivers must never derive a key from a user-supplied filename.

export interface Storage {
  /** Bytes written as-is, no transformation. Resolves once durable. */
  put(
    key: string,
    data: Blob | NodeJS.TypedArray | ArrayBuffer,
    mime: string
  ): Promise<void>;

  get(key: string): Promise<Bun.BunFile | null>;

  delete(key: string): Promise<void>;

  exists(key: string): Promise<boolean>;

  /**
   * Optional. The on-disk path when the driver has one, so callers can read
   * bytes directly (Bun.Image, tests) without a response-body round-trip.
   * `null` when not filesystem-backed.
   */
  resolvePath?(key: string): string | null;
}

const driver = process.env.STORAGE_DRIVER ?? "local";

export async function createStorage(): Promise<Storage> {
  switch (driver) {
    case "local": {
      const { LocalStorage } = await import("./local");
      return new LocalStorage();
    }
    // case "s3": { ... } — extension point; the interface is the swap point.
    default:
      throw new Error(`Unknown STORAGE_DRIVER "${driver}"`);
  }
}

// Process-wide singleton — import this, not createStorage().
export const storage: Storage = await createStorage();
