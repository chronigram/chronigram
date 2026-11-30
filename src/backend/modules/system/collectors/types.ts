import { getLogger } from "@/backend/lib/logger";

import { createTtlCache } from "./cache";
import type { SystemCollectorKey } from "../model";

const log = getLogger(["app", "system"]);

export type CollectorContext = {
  forceRefresh: boolean;
};

export type SystemCollector<T> = {
  readonly key: SystemCollectorKey;
  readonly ttlMs: number;
  readonly collect: (ctx: CollectorContext) => Promise<T>;
  resetForTest(): void;
};

type CollectorDefinition<T> = {
  key: SystemCollectorKey;
  ttlMs: number;
  collect: (ctx: CollectorContext) => Promise<T> | T;
};

// To add a collector: create `collectors/<name>.ts`, define it here, register it
// in `collectors/index.ts`, then add its schema to `model.ts` and a section
// component on the frontend. `ttlMs: 0` means collect on every request.
export function defineCollector<T>({
  key,
  ttlMs,
  collect
}: CollectorDefinition<T>): SystemCollector<T> {
  const cache = createTtlCache<T>({ ttlMs });

  return {
    key,
    ttlMs,
    collect: ctx => cache.read(ctx.forceRefresh, () => collect(ctx)),
    resetForTest: () => cache.reset()
  };
}

// One failing collector must not take down the whole snapshot: log and null it.
export async function runCollector<T>(
  collector: SystemCollector<T>,
  ctx: CollectorContext
): Promise<T | null> {
  try {
    return await collector.collect(ctx);
  } catch (err) {
    log.error("system collector failed", {
      collector: collector.key,
      err
    });
    return null;
  }
}
