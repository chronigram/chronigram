import {
  configure,
  getConsoleSink,
  getLogger,
  isLogLevel,
  jsonLinesFormatter,
  type LogLevel,
  type LogRecord,
  type TextFormatter
} from "@logtape/logtape";
import { AsyncLocalStorage } from "node:async_hooks";
import { inspect } from "node:util";

// Drives per-request context propagation (requestId) so every
// record emitted while handling a request carries the same correlation id
export const contextLocalStorage = new AsyncLocalStorage<
  Record<string, unknown>
>();

export type LogFormat = "pretty" | "json";

export function parseEnvLogLevel(raw?: string): LogLevel {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) return "info";
  const candidate = normalized === "warn" ? "warning" : normalized;
  return isLogLevel(candidate) ? candidate : "info";
}

export function parseLogFormat(raw?: string): LogFormat {
  return raw?.trim().toLowerCase() === "json" ? "json" : "pretty";
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0ms";
  const roundedMs = Math.round(ms);
  if (roundedMs < 1000) return `${roundedMs}ms`;
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0)
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

const ANSI_RESET = "\x1b[0m";
const ANSI_DIM = "\x1b[2m";
const LEVEL_LABELS: Record<LogLevel, string> = {
  trace: "TRACE",
  debug: "DEBUG",
  info: "INFO ",
  warning: "WARN ",
  error: "ERROR",
  fatal: "FATAL"
};
const LEVEL_COLORS: Record<LogLevel, string | null> = {
  trace: null,
  debug: "\x1b[36m",
  info: "\x1b[32m",
  warning: "\x1b[33m",
  error: "\x1b[31m",
  fatal: "\x1b[35m"
};

interface PrettyFormatterOptions {
  isTTY?: boolean;
  color?: boolean;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

function formatTimestamp(timestamp: number, isTTY: boolean): string {
  const date = new Date(timestamp);
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  if (isTTY) return time;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}`;
}

function categoryTag(category: readonly string[]): string {
  const name =
    category.length === 0
      ? "app"
      : category.length === 1
        ? category[0]!
        : category[category.length - 1]!;
  return `[${name}]`;
}

function renderValue(value: unknown, color: boolean): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  if (value === undefined) return "undefined";
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return String(value);
  }
  return inspect(value, {
    colors: color,
    depth: 4,
    breakLength: Infinity,
    compact: true
  });
}

function renderMessage(record: LogRecord, color: boolean): string {
  let rendered = "";
  for (let i = 0; i < record.message.length; i += 1) {
    const part = record.message[i];
    if (i % 2 === 0)
      rendered += typeof part === "string" ? part : String(part ?? "");
    else rendered += renderValue(part, color);
  }
  return rendered;
}

// Returns null when the template interpolates every property via {*}.
function collectInterpolatedKeys(record: LogRecord): Set<string> | null {
  if (typeof record.rawMessage !== "string") return new Set();
  const raw = record.rawMessage;
  const keys = new Set<string>();
  let i = 0;
  while (i < raw.length) {
    if (raw[i] !== "{") {
      i += 1;
      continue;
    }
    if (raw[i + 1] === "{") {
      i += 2;
      continue;
    }
    const end = raw.indexOf("}", i + 1);
    if (end === -1) {
      i += 1;
      continue;
    }
    const token = raw.slice(i + 1, end).trim();
    if (token === "*") return null;
    const root = token.match(/^[^.[]+/)?.[0]?.trim();
    if (root) keys.add(root);
    i = end + 1;
  }
  return keys;
}

function formatStringValue(value: string): string {
  return value.length > 0 && /^[^\s"'\\]+$/.test(value)
    ? value
    : JSON.stringify(value);
}

function formatInlineValue(value: unknown, color: boolean): string {
  if (typeof value === "string") return formatStringValue(value);
  if (value instanceof Error) return formatStringValue(value.message);
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return String(value);
  }
  return inspect(value, {
    colors: color,
    depth: 4,
    breakLength: Infinity,
    compact: true
  });
}

function formatErrorBlock(err: unknown): string {
  if (err instanceof Error) {
    const text =
      err.stack && err.stack.length > 0
        ? err.stack
        : `${err.name}: ${err.message}`;
    return text
      .split("\n")
      .map(line => `  ${line}`)
      .join("\n");
  }
  return `  ${formatInlineValue(err, false)}`;
}

function shouldColorize(isTTY: boolean): boolean {
  const noColor = process.env.NO_COLOR;
  return isTTY && !(noColor && noColor.length > 0);
}

export function createPrettyFormatter(
  options: PrettyFormatterOptions = {}
): TextFormatter {
  const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
  const color = options.color ?? shouldColorize(isTTY);

  return record => {
    const timestampRaw = formatTimestamp(record.timestamp, isTTY);
    const timestamp = color
      ? `${ANSI_DIM}${timestampRaw}${ANSI_RESET}`
      : timestampRaw;

    const levelRaw = LEVEL_LABELS[record.level];
    const levelColor = LEVEL_COLORS[record.level];
    const level =
      color && levelColor ? `${levelColor}${levelRaw}${ANSI_RESET}` : levelRaw;

    const tagRaw = `${categoryTag(record.category).padEnd(10)} `;
    const tag = color ? `${ANSI_DIM}${tagRaw}${ANSI_RESET}` : tagRaw;

    const message = renderMessage(record, color);
    let line = `${timestamp} ${level} ${tag}${message}`;

    const interpolated = collectInterpolatedKeys(record);
    const inlineProps: string[] = [];
    let errorBlock = "";
    if (interpolated !== null) {
      for (const [key, value] of Object.entries(record.properties)) {
        if (value === undefined || interpolated.has(key)) continue;
        if (key === "err" || key === "error") {
          if (record.level === "error" || record.level === "fatal") {
            const block = formatErrorBlock(value);
            errorBlock = errorBlock ? `${errorBlock}\n${block}` : block;
          } else {
            const text = value instanceof Error ? value.message : String(value);
            inlineProps.push(`${key}=${formatStringValue(text)}`);
          }
          continue;
        }
        inlineProps.push(`${key}=${formatInlineValue(value, color)}`);
      }
    }

    if (inlineProps.length > 0) line += ` ${inlineProps.join(" ")}`;
    if (errorBlock) line += `\n${errorBlock}`;
    return line;
  };
}

export function createLogFormatter(
  format: LogFormat,
  options?: PrettyFormatterOptions
): TextFormatter {
  return format === "json"
    ? jsonLinesFormatter
    : createPrettyFormatter(options);
}

const logLevel = parseEnvLogLevel(process.env.LOG_LEVEL);
export const logFormat: LogFormat = parseLogFormat(process.env.LOG_FORMAT);

const consoleSink = getConsoleSink({
  formatter: createLogFormatter(logFormat)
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
    { category: ["app"], sinks: ["console"], lowestLevel: logLevel }
  ]
});

export { getLogger };
