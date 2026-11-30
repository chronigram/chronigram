type CacheEntry<T> = { value: T; expiresAt: number };

export type TtlCache<T> = {
  /**
   * Resolve through the cache: serve a live entry, join a running pass, or run
   * `load` as a new pass. `forceRefresh` bypasses the cached entry.
   */
  read(forceRefresh: boolean, load: () => Promise<T> | T): Promise<T>;
  /** Drop the cached entry and stop tracking running passes. */
  reset(): void;
};

/**
 * Single-slot TTL cache with single-flight collection. The one caching contract
 * behind `defineCollector` and inner caches such as the media walk.
 */
export function createTtlCache<T>({
  ttlMs,
  joinForce = false
}: {
  ttlMs: number;
  /**
   * When true a forced read joins a pass that is already running instead of
   * starting a second one. Only safe when `load` ignores the force flag, since
   * the running pass may be reusing a cached sub-result.
   */
  joinForce?: boolean;
}): TtlCache<T> {
  let entry: CacheEntry<T> | null = null;
  let normalInFlight: Promise<T> | null = null;
  let forceInFlight: Promise<T> | null = null;
  let startOrder = 0;
  let latestForceStart = 0;

  async function start(
    forceRefresh: boolean,
    load: () => Promise<T> | T
  ): Promise<T> {
    startOrder += 1;
    const startedAt = startOrder;
    if (forceRefresh) latestForceStart = startedAt;

    const pass = (async () => {
      const value = await load();
      // A normal pass must not overwrite a force result that started later.
      if (ttlMs > 0 && (forceRefresh || latestForceStart <= startedAt)) {
        entry = { value, expiresAt: Date.now() + ttlMs };
      }
      return value;
    })();

    if (forceRefresh) forceInFlight = pass;
    else normalInFlight = pass;

    try {
      return await pass;
    } finally {
      if (forceRefresh) {
        if (forceInFlight === pass) forceInFlight = null;
      } else if (normalInFlight === pass) {
        normalInFlight = null;
      }
    }
  }

  return {
    read(forceRefresh, load) {
      const now = Date.now();
      if (!forceRefresh && ttlMs > 0 && entry && entry.expiresAt > now) {
        return Promise.resolve(entry.value);
      }

      // A force read must not join a normal pass, whose loader may have served a
      // cached sub-result. Forced passes still single-flight with each other.
      if (forceRefresh) {
        const joinable = joinForce ? normalInFlight : null;
        return forceInFlight ?? joinable ?? start(true, load);
      }
      return forceInFlight ?? normalInFlight ?? start(false, load);
    },
    reset() {
      entry = null;
      normalInFlight = null;
      forceInFlight = null;
      startOrder = 0;
      latestForceStart = 0;
    }
  };
}
