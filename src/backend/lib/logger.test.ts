import type { LogRecord } from "@logtape/logtape";
import { describe, expect, test } from "bun:test";

import {
  createLogFormatter,
  createPrettyFormatter,
  formatDuration,
  parseEnvLogLevel,
  parseLogFormat
} from "./logger";

function makeRecord(overrides: Partial<LogRecord> = {}): LogRecord {
  return {
    category: ["app", "db"],
    level: "info",
    message: ["migrations applied"],
    rawMessage: "migrations applied",
    timestamp: new Date(2026, 0, 2, 3, 4, 5).getTime(),
    properties: {},
    ...overrides
  };
}

describe("parseEnvLogLevel", () => {
  test("maps warn alias and normalizes case", () => {
    expect(parseEnvLogLevel("warn")).toBe("warning");
    expect(parseEnvLogLevel(" WARN ")).toBe("warning");
    expect(parseEnvLogLevel("DEBUG")).toBe("debug");
    expect(parseEnvLogLevel("warning")).toBe("warning");
    expect(parseEnvLogLevel("error")).toBe("error");
  });

  test("falls back to info for missing or invalid values", () => {
    expect(parseEnvLogLevel(undefined)).toBe("info");
    expect(parseEnvLogLevel("")).toBe("info");
    expect(parseEnvLogLevel("verbose")).toBe("info");
  });
});

describe("parseLogFormat", () => {
  test("selects json only explicitly and normalizes case", () => {
    expect(parseLogFormat("json")).toBe("json");
    expect(parseLogFormat(" JSON ")).toBe("json");
    expect(parseLogFormat("pretty")).toBe("pretty");
    expect(parseLogFormat("yaml")).toBe("pretty");
    expect(parseLogFormat(undefined)).toBe("pretty");
  });
});

describe("formatDuration", () => {
  test("formats milliseconds, seconds, minutes, and hours", () => {
    expect(formatDuration(8)).toBe("8ms");
    expect(formatDuration(999)).toBe("999ms");
    expect(formatDuration(999.6)).toBe("1s");
    expect(formatDuration(19_000)).toBe("19s");
    expect(formatDuration(30_000)).toBe("30s");
    expect(formatDuration(60_000)).toBe("1m");
    expect(formatDuration(90_000)).toBe("1m 30s");
    expect(formatDuration(3_600_000)).toBe("1h");
    expect(formatDuration(8_040_000)).toBe("2h 14m");
  });
});

describe("createPrettyFormatter", () => {
  test("uses local time-only timestamps on TTY and full date on non-TTY", () => {
    const tty = createPrettyFormatter({ isTTY: true, color: false });
    expect(tty(makeRecord())).toMatch(
      /^03:04:05 INFO  \[db\] {7}migrations applied$/
    );

    const nonTTY = createPrettyFormatter({ isTTY: false, color: false });
    expect(nonTTY(makeRecord())).toBe(
      `2026-01-02 03:04:05 INFO  ${"[db]".padEnd(10)} migrations applied`
    );
  });

  test("enables ANSI colors on TTY unless NO_COLOR is set", () => {
    const originalNoColor = process.env.NO_COLOR;
    try {
      delete process.env.NO_COLOR;
      const colored = createPrettyFormatter({ isTTY: true });
      expect(colored(makeRecord())).toContain("\x1b[");

      process.env.NO_COLOR = "1";
      const plain = createPrettyFormatter({ isTTY: true });
      expect(plain(makeRecord())).not.toContain("\x1b[");

      const nonTTY = createPrettyFormatter({ isTTY: false });
      expect(nonTTY(makeRecord())).not.toContain("\x1b[");
    } finally {
      if (originalNoColor === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = originalNoColor;
    }
  });

  test("shortens category tags to compact names", () => {
    const format = createPrettyFormatter({ isTTY: false, color: false });
    const cases: Array<readonly [readonly string[], string]> = [
      [["app"], "[app]"],
      [["app", "db"], "[db]"],
      [["app", "media", "cleanup"], "[cleanup]"],
      [["app", "system", "update-checker"], "[update-checker]"],
      [["app", "http"], "[http]"]
    ];
    for (const [category, tag] of cases) {
      expect(format(makeRecord({ category }))).toContain(tag);
    }
  });

  test("omits undefined fields and skips interpolated properties", () => {
    const format = createPrettyFormatter({ isTTY: false, color: false });
    const output = format(
      makeRecord({
        message: ["hello ", "world", ""],
        rawMessage: "hello {name}",
        properties: {
          name: "world",
          extra: "kept",
          missing: undefined
        }
      })
    );

    expect(output).toContain("hello world");
    expect(output).not.toContain("name=");
    expect(output).not.toContain("missing=");
    expect(output).toContain("extra=kept");
  });

  test("preserves properties whose characters appear in the message", () => {
    const format = createPrettyFormatter({ isTTY: false, color: false });
    const output = format(
      makeRecord({
        message: ["gif status 304 retries 0 attempts 3"],
        rawMessage: "gif status 304 retries 0 attempts 3",
        properties: {
          provider: "gif",
          status: 304,
          retryCount: 0,
          attempts: 3
        }
      })
    );

    expect(output).toContain("provider=gif");
    expect(output).toContain("status=304");
    expect(output).toContain("retryCount=0");
    expect(output).toContain("attempts=3");
  });

  test("renders error stacks indented for errors and concise errors for warnings", () => {
    const format = createPrettyFormatter({ isTTY: false, color: false });
    const err = new Error("boom");

    const errorOutput = format(
      makeRecord({
        level: "error",
        message: ["unhandled error"],
        rawMessage: "unhandled error",
        properties: { err }
      })
    );
    const lines = errorOutput.split("\n");
    expect(lines[0]).toContain("ERROR");
    expect(lines[0]).toContain("unhandled error");
    expect(errorOutput).not.toContain("err=");
    expect(lines[1]).toStartWith("  Error: boom");
    expect(lines.some(line => line.startsWith("      at "))).toBe(true);

    const warningOutput = format(
      makeRecord({
        level: "warning",
        message: ["gif provider unreachable"],
        rawMessage: "gif provider unreachable",
        properties: { provider: "klipy", err }
      })
    );
    expect(warningOutput).toContain("WARN ");
    expect(warningOutput).toContain("gif provider unreachable");
    expect(warningOutput).toContain("provider=klipy");
    expect(warningOutput).toContain("err=boom");
    expect(warningOutput).not.toContain("\n");
  });
});

describe("createLogFormatter", () => {
  test("renders valid JSON lines for json format", () => {
    const format = createLogFormatter("json");
    const line = format(makeRecord({ properties: { count: 2 } }));
    const parsed = JSON.parse(line);

    expect(parsed["@timestamp"]).toMatch(/Z$/);
    expect(parsed.level).toBe("INFO");
    expect(parsed.message).toBe("migrations applied");
    expect(parsed.logger).toBe("app.db");
    expect(parsed.properties).toEqual({ count: 2 });
  });
});
