import type { Logger } from "@logtape/logtape";
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";

import { AppError, notFound } from "./errors";
import { createHttpLogger } from "./http-logger";
import { contextLocalStorage, loggerConfigured } from "./logger";

await loggerConfigured;

interface CapturedLog {
  level: string;
  message: string;
  properties?: Record<string, unknown>;
}

function createCaptureLogger(): {
  logger: Logger;
  calls: CapturedLog[];
} {
  const calls: CapturedLog[] = [];
  const push =
    (level: string) =>
    (message: unknown, properties?: Record<string, unknown>) => {
      calls.push({
        level,
        message:
          typeof message === "string" ? message : JSON.stringify(message),
        properties
      });
    };
  const logger = {
    trace: push("trace"),
    debug: push("debug"),
    info: push("info"),
    warn: push("warning"),
    warning: push("warning"),
    error: push("error"),
    fatal: push("fatal")
  } as unknown as Logger;
  return { logger, calls };
}

function buildApp(logger: Logger, format: "pretty" | "json" = "pretty") {
  return new Elysia()
    .use(createHttpLogger({ logger, format }))
    .onError(({ error, code, set, status }) => {
      const traceId = set.headers["x-request-id"];
      if (error instanceof AppError) {
        return status(error.status, { ...error.body, traceId });
      }
      if (code === "NOT_FOUND") {
        return status(404, { traceId });
      }
      return status(500, { traceId });
    })
    .get("/health", () => ({ status: "ok" }))
    .get("/api/ok", () => ({
      requestId: contextLocalStorage.getStore()?.requestId
    }))
    .get("/api/missing", () => {
      throw notFound("Missing");
    })
    .get("/api/boom", () => {
      throw new Error("boom");
    })
    .get("/media/:shard/:name", ({ set }) => {
      Object.assign(set.headers, {
        "content-type": "video/mp4",
        "accept-ranges": "bytes",
        etag: '"test-etag"'
      });
      return new Blob([new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])], {
        type: "video/mp4"
      });
    });
}

describe("http logger plugin", () => {
  test("skips /health completely", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(new Request("http://localhost/health"));

    expect(response.status).toBe(200);
    expect(calls).toEqual([]);
  });

  test("logs /api/* concisely and propagates request id into context and headers", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(
      new Request("http://localhost/api/ok", {
        headers: {
          "x-request-id": "client-request-1",
          "user-agent": "test-agent",
          referer: "http://referrer.test"
        }
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("client-request-1");
    expect(await response.json()).toEqual({
      requestId: "client-request-1"
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe("info");
    expect(calls[0]?.message).toMatch(/^GET \/api\/ok 200 \d+ms$/);
    expect(calls[0]?.properties).toBeUndefined();
  });

  test("generates a request id when the header is missing", async () => {
    const { logger } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(new Request("http://localhost/api/ok"));

    const requestId = response.headers.get("x-request-id");
    expect(requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
  });

  test("rejects invalid, oversized, and control-character request ids", async () => {
    const { logger } = createCaptureLogger();
    const app = buildApp(logger);
    const invalid = [
      "bad id",
      "bad{id}",
      "bad/id",
      "abc\tdef",
      "abc\u0001def",
      "x".repeat(129)
    ];

    for (const header of invalid) {
      const response = await app.handle(
        new Request("http://localhost/api/ok", {
          headers: { "x-request-id": header }
        })
      );
      const requestId = response.headers.get("x-request-id");
      expect(requestId).not.toBe(header);
      expect(requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
      );
      expect(await response.json()).toEqual({ requestId });
    }

    const valid = "a".repeat(128);
    const response = await app.handle(
      new Request("http://localhost/api/ok", {
        headers: { "x-request-id": valid }
      })
    );
    expect(response.headers.get("x-request-id")).toBe(valid);
  });

  test("does not log expected 4xx AppError responses as ERROR and keeps traceId", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(
      new Request("http://localhost/api/missing", {
        headers: { "x-request-id": "trace-404" }
      })
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("x-request-id")).toBe("trace-404");
    expect(await response.json()).toMatchObject({ traceId: "trace-404" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe("info");
    expect(calls[0]?.message).toMatch(/^GET \/api\/missing 404 \d+ms$/);
    expect(calls.some(call => call.level === "error")).toBe(false);
  });

  test("logs unexpected 5xx responses at error", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(new Request("http://localhost/api/boom"));

    expect(response.status).toBe(500);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe("error");
    expect(calls[0]?.message).toMatch(/^GET \/api\/boom 500 \d+ms$/);
  });

  test("keeps structured request properties in JSON mode", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger, "json");

    const response = await app.handle(
      new Request("http://localhost/api/ok", {
        headers: {
          "x-request-id": "structured-1",
          "user-agent": "agent-x",
          referrer: "http://ref.test"
        }
      })
    );

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.message).toMatch(/^GET \/api\/ok 200 \d+ms$/);
    expect(calls[0]?.properties).toMatchObject({
      method: "GET",
      path: "/api/ok",
      status: 200,
      durationMs: expect.any(Number),
      requestId: "structured-1",
      userAgent: "agent-x",
      referrer: "http://ref.test"
    });
  });

  test("hides successful /media/* requests at info and logs failures at warn/error", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const ok = await app.handle(
      new Request("http://localhost/media/ab/thumb.webp")
    );
    expect(ok.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe("debug");
    expect(calls[0]?.message).toMatch(
      /^GET \/media\/ab\/thumb\.webp 200 \d+ms$/
    );

    const failingApp = new Elysia()
      .use(createHttpLogger({ logger, format: "pretty" }))
      .get("/media/:shard/missing", ({ status }) => status(404, "nope"))
      .get("/media/:shard/error", ({ status }) => status(500, "boom"));

    const missingResponse = await failingApp.handle(
      new Request("http://localhost/media/ab/missing")
    );
    expect(missingResponse.status).toBe(404);
    expect(calls.at(-1)?.level).toBe("warning");

    const errorResponse = await failingApp.handle(
      new Request("http://localhost/media/ab/error")
    );
    expect(errorResponse.status).toBe(500);
    expect(calls.at(-1)?.level).toBe("error");
  });

  test("preserves Range/206 Blob streaming on /media/*", async () => {
    const { logger, calls } = createCaptureLogger();
    const app = buildApp(logger);

    const response = await app.handle(
      new Request("http://localhost/media/ab/video.mp4", {
        headers: { Range: "bytes=0-1" }
      })
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-1/10");
    expect(response.headers.get("content-length")).toBe("2");
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes).toEqual(new Uint8Array([0, 1]));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe("debug");
  });
});
