import { defineCollector } from "./types";
import type { ProcessInfo } from "../model";

export const processCollector = defineCollector<ProcessInfo>({
  key: "process",
  ttlMs: 0,
  collect() {
    const memory = process.memoryUsage();
    return {
      appVersion: process.env.CHRONIGRAM_VERSION ?? "dev",
      bunVersion: Bun.version,
      nodeEnv: process.env.NODE_ENV ?? "development",
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal
      }
    };
  }
});
