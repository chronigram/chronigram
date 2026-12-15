import { withContext, type Logger } from "@logtape/logtape";
import { Elysia } from "elysia";

import { getLogger, logFormat, type LogFormat } from "./logger";

const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

interface RequestContext {
  requestId: string;
  startTime: number;
}

interface HttpLoggerOptions {
  logger?: Logger;
  format?: LogFormat;
}

type RequestLogLevel = "debug" | "info" | "warn" | "error";

function escapeLogMessage(message: string): string {
  return message.replaceAll("{", "{{").replaceAll("}", "}}");
}

function levelForRequest(path: string, status: number): RequestLogLevel {
  if (status >= 500) return "error";
  if (path.startsWith("/media/")) return status >= 400 ? "warn" : "debug";
  return "info";
}

function logWithLevel(
  log: Logger,
  level: RequestLogLevel,
  message: string,
  properties?: Record<string, unknown>
): void {
  const escaped = escapeLogMessage(message);
  if (level === "debug") {
    if (properties) log.debug(escaped, properties);
    else log.debug(escaped);
  } else if (level === "info") {
    if (properties) log.info(escaped, properties);
    else log.info(escaped);
  } else if (level === "warn") {
    if (properties) log.warn(escaped, properties);
    else log.warn(escaped);
  } else {
    if (properties) log.error(escaped, properties);
    else log.error(escaped);
  }
}

export function createHttpLogger(options: HttpLoggerOptions = {}): Elysia {
  const log = options.logger ?? getLogger(["app", "http"]);
  const format = options.format ?? logFormat;
  const requestContexts = new WeakMap<Request, RequestContext>();

  const contextFor = (request: Request): RequestContext => {
    let context = requestContexts.get(request);
    if (!context) {
      const header = request.headers.get(REQUEST_ID_HEADER)?.trim() ?? "";
      context = {
        requestId: REQUEST_ID_PATTERN.test(header)
          ? header
          : crypto.randomUUID(),
        startTime: performance.now()
      };
      requestContexts.set(request, context);
    }
    return context;
  };

  const logRequest = (
    request: Request,
    status: number,
    durationMs: number,
    context: RequestContext
  ): void => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/health") return;

    const method = request.method;
    const roundedMs = Math.round(durationMs);
    const level = levelForRequest(path, status);
    const message = `${method} ${path} ${status} ${roundedMs}ms`;

    if (format === "json") {
      const properties: Record<string, unknown> = {
        method,
        path,
        status,
        durationMs: roundedMs,
        requestId: context.requestId
      };
      const userAgent = request.headers.get("user-agent");
      if (userAgent) properties.userAgent = userAgent;
      const referrer =
        request.headers.get("referrer") ?? request.headers.get("referer");
      if (referrer) properties.referrer = referrer;
      logWithLevel(log, level, message, properties);
    } else {
      logWithLevel(log, level, message);
    }
  };

  return new Elysia({ name: "chronigram-http-logger" })
    .onRequest(({ request, set }) => {
      const context = contextFor(request);
      set.headers[REQUEST_ID_HEADER] = context.requestId;
    })
    .wrap(handle => {
      const run = handle as unknown as (request: Request) => Promise<Response>;
      return async (request: Request) => {
        const context = contextFor(request);
        const response = await withContext(
          { requestId: context.requestId },
          () => run(request)
        );
        logRequest(
          request,
          response.status,
          performance.now() - context.startTime,
          context
        );
        return response;
      };
    })
    .as("global");
}
