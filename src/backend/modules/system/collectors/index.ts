import { hostCollector } from "./host";
import { processCollector } from "./process";
import { storageCollector } from "./storage";
import type { CollectorContext, SystemCollector } from "./types";
import { runCollector } from "./types";
import type { SystemCollectorKey, SystemInfo } from "../model";

// Declarative registry. Add a new collector here, then extend `SystemInfoSchema`
// and `collectSystemInfo` with its section. To add a field to an existing
// section: collect it in that section's collector, add it to the section's Zod
// schema in `model.ts`, then render it with `<MetricRow />` in `*Section.tsx`.
// The `satisfies` guard makes a missing registration a typecheck error whenever
// `SystemCollectorKeySchema` gains a key.
const SYSTEM_COLLECTORS = {
  host: hostCollector,
  process: processCollector,
  storage: storageCollector
} satisfies Record<SystemCollectorKey, SystemCollector<unknown>>;

export async function collectSystemInfo(
  ctx: CollectorContext,
  only?: readonly SystemCollectorKey[]
): Promise<SystemInfo> {
  const forceFor = (key: SystemCollectorKey) =>
    ctx.forceRefresh && (only == null || only.includes(key));

  const [host, process, storage] = await Promise.all([
    runCollector(SYSTEM_COLLECTORS.host, { forceRefresh: forceFor("host") }),
    runCollector(SYSTEM_COLLECTORS.process, {
      forceRefresh: forceFor("process")
    }),
    runCollector(SYSTEM_COLLECTORS.storage, {
      forceRefresh: forceFor("storage")
    })
  ]);

  return { collectedAt: new Date().toISOString(), host, process, storage };
}
