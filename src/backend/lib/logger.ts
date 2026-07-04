import {
  configure,
  getConsoleSink,
  jsonLinesFormatter,
  getLogger,
  isLogLevel,
  type LogLevel
} from "@logtape/logtape";
import { AsyncLocalStorage } from "node:async_hooks";

// Drives per-request context propagation (requestId) so every
// record emitted while handling a request carries the same correlation id
export const contextLocalStorage = new AsyncLocalStorage<
  Record<string, unknown>
>();

const envLevel = process.env.LOG_LEVEL;
const logLevel: LogLevel = envLevel && isLogLevel(envLevel) ? envLevel : "info";

// JSON lines to stdout preserves request-scoped fields and error stacks
// friendly to journald/Docker/log
const consoleSink = getConsoleSink({
  formatter: jsonLinesFormatter
});

export const loggerConfigured = configure({
  sinks: { console: consoleSink },
  contextLocalStorage,
  loggers: [
    {
      category: ["logtape", "meta"],
      sinks: ["console"],
      lowestLevel: "warning"
    },
    { category: ["elysia"], sinks: ["console"], lowestLevel: logLevel },
    { category: ["app"], sinks: ["console"], lowestLevel: logLevel }
  ]
});

export { getLogger };
