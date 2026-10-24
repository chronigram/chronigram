import { fromTypes, openapi } from "@elysia/openapi";
import { elysiaLogger } from "@logtape/elysia";
import { isAPIError as isBetterAuthAPIError } from "better-auth/api";
import { Elysia, type ValidationError } from "elysia";
import { z } from "zod";

import { ErrorCode } from "@/shared/errors";

import { authPlugin } from "./lib/auth-plugin";
import { seedBootstrapAdmin } from "./lib/bootstrap";
import { runMigrations } from "./lib/db";
import { AppError } from "./lib/errors";
import { getLogger, loggerConfigured } from "./lib/logger";
import { mapElysiaValidation } from "./lib/map-validation";
import { apiError } from "./lib/responses";
import { installSignalHandlers, runShutdownHooks } from "./lib/shutdown";
import { commentsModule } from "./modules/comments";
import { invitesModule } from "./modules/invites";
import { mediaModule, mediaServeModule } from "./modules/media";
import { probeImageDecodeSupport } from "./modules/media/capabilities";
import { startMediaCleanupWorker } from "./modules/media/cleanup";
import { membersModule } from "./modules/members";
import { postsModule } from "./modules/posts";
import { reactionsModule } from "./modules/reactions";
import { searchModule } from "./modules/search";
import { usersModule } from "./modules/users";
import index from "../../public/index.html";

const log = getLogger(["app"]);

const api = new Elysia({ prefix: "/api" })
  .use(authPlugin)
  .use(usersModule)
  .use(invitesModule)
  .use(membersModule)
  .use(mediaModule)
  .use(postsModule)
  .use(commentsModule)
  .use(reactionsModule)
  .use(searchModule);

export const app = new Elysia()
  // context: true propagates a requestId onto every log record for the request.
  .use(elysiaLogger({ context: true }))
  .onError(({ error, code, status, set }) => {
    // Prefer the x-request-id logtape set (it generates one if missing) over
    // the raw request header, so every error response is traceable.
    const traceId = set.headers["x-request-id"];

    if (code === "VALIDATION") {
      return status(
        422,
        apiError(ErrorCode.VALIDATION_FAILED, "Request validation failed", {
          violations: mapElysiaValidation(error as ValidationError),
          traceId
        })
      );
    }

    if (error instanceof AppError) {
      return status(error.status, { ...error.body, traceId });
    }

    if (isBetterAuthAPIError(error)) {
      return status(error.statusCode, error.body ?? { message: error.message });
    }

    if (code === "NOT_FOUND") {
      return status(404, apiError(ErrorCode.NOT_FOUND, "Not found"));
    }

    log.error("unhandled error", { err: error, traceId });

    return status(
      500,
      apiError(ErrorCode.INTERNAL, "Something went wrong", { traceId })
    );
  })
  .use(api)
  .use(mediaServeModule)
  .use(
    openapi({
      mapJsonSchema: { zod: z.toJSONSchema },
      references: fromTypes(
        process.env.NODE_ENV === "production"
          ? "dist/server.d.ts"
          : "src/backend/server.ts"
      )
    })
  );

async function main(): Promise<void> {
  // Order: logger → migrations → seed (schema must be live before seeding).
  await loggerConfigured;
  await runMigrations();
  await seedBootstrapAdmin();
  const capabilities = await probeImageDecodeSupport();
  const mediaLog = getLogger(["app", "media"]);
  const probeSummary = Object.entries(capabilities)
    .map(([type, ok]) => `${type.replace("image/", "")}=${ok}`)
    .join(", ");
  mediaLog.info(`image decode capabilities probed: ${probeSummary}`);
  // Deletion → hook → jobs table → worker: start in-process background worker
  startMediaCleanupWorker();

  const port = Number(process.env.PORT ?? 3000);
  const server = Bun.serve({
    port,
    routes: {
      "/api/*": (req): Response | Promise<Response> => app.fetch(req),
      "/media/*": (req): Response | Promise<Response> => app.fetch(req),

      // Static assets in public/ referenced by index.html. Bun.file resolves
      // relative to cwd, which is the repo root in both dev and prod.
      "/favicon.ico": () => new Response(Bun.file("public/favicon.ico")),
      "/favicon-32x32.png": () =>
        new Response(Bun.file("public/favicon-32x32.png")),
      "/favicon-16x16.png": () =>
        new Response(Bun.file("public/favicon-16x16.png")),
      "/apple-touch-icon.png": () =>
        new Response(Bun.file("public/apple-touch-icon.png")),
      "/android-chrome-192x192.png": () =>
        new Response(Bun.file("public/android-chrome-192x192.png")),
      "/android-chrome-512x512.png": () =>
        new Response(Bun.file("public/android-chrome-512x512.png")),
      "/site.webmanifest": () =>
        new Response(Bun.file("public/site.webmanifest")),
      "/letterbox-preview.jpg": () =>
        new Response(Bun.file("public/letterbox-preview.jpg")),

      "/*": index
    },
    fetch: app.fetch,
    development: process.env.NODE_ENV !== "production"
  });

  log.info("listening", {
    url: server.url,
    port: server.port,
    env: process.env.NODE_ENV ?? "development"
  });

  // A second signal or a SHUTDOWN_TIMEOUT overrun force-exits (handled in
  // installSignalHandlers).
  installSignalHandlers({
    stop: () => server.stop(),
    onShutdown: () => runShutdownHooks(log),
    timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT ?? 10_000),
    log
  });
}

if (import.meta.main) {
  await main();
}

export type App = typeof app;
