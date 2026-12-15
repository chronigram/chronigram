import { openapi } from "@elysia/openapi";
import { elysiaLogger } from "@logtape/elysia";
import { isAPIError as isBetterAuthAPIError } from "better-auth/api";
import { Elysia, type ValidationError } from "elysia";
import { z } from "zod";

import { ErrorCode } from "@/shared/errors";
import { MAX_VIDEO_SIZE_BYTES } from "@/shared/media";

import { authPlugin } from "./lib/auth-plugin";
import { seedBootstrapAdmin } from "./lib/bootstrap";
import { runMigrations } from "./lib/db";
import { AppError } from "./lib/errors";
import { getLogger, loggerConfigured } from "./lib/logger";
import { mapElysiaValidation } from "./lib/map-validation";
import { resolveDataDir, resolveDbPath, resolveMediaDir } from "./lib/paths";
import { publicAssetRoutes } from "./lib/public-assets";
import { apiError } from "./lib/responses";
import { installSignalHandlers, runShutdownHooks } from "./lib/shutdown";
import { commentsModule } from "./modules/comments";
import { gifsModule } from "./modules/gifs";
import { invitesModule } from "./modules/invites";
import { mediaModule, mediaServeModule } from "./modules/media";
import { probeImageDecodeSupport } from "./modules/media/capabilities";
import {
  startMediaCleanupWorker,
  startOrphanMediaSweep
} from "./modules/media/cleanup";
import { membersModule } from "./modules/members";
import { postsModule } from "./modules/posts";
import { reactionsModule } from "./modules/reactions";
import { searchModule } from "./modules/search";
import { systemModule } from "./modules/system";
import { initSystemCollectors } from "./modules/system/service";
import { startUpdateChecker } from "./modules/system/update-checker";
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
  .use(gifsModule)
  .use(searchModule)
  .use(systemModule);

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
  .get("/health", () => ({
    status: "ok",
    version: process.env.CHRONIGRAM_VERSION ?? "dev"
  }))
  .use(api)
  .use(mediaServeModule)
  .use(
    openapi({
      enabled: process.env.NODE_ENV !== "production",
      mapJsonSchema: { zod: z.toJSONSchema }
    })
  );

export interface StartServerOptions {
  secretNotice?: string;
}

export async function startServer(
  opts?: StartServerOptions
): Promise<ReturnType<typeof Bun.serve>> {
  // Order: logger → migrations → seed (schema must be live before seeding).
  await loggerConfigured;
  await runMigrations();
  await seedBootstrapAdmin();
  initSystemCollectors();
  startUpdateChecker();
  const capabilities = await probeImageDecodeSupport();
  const mediaLog = getLogger(["app", "media"]);
  const probeSummary = Object.entries(capabilities)
    .map(([type, ok]) => `${type.replace("image/", "")}=${ok}`)
    .join(", ");
  mediaLog.info(`image decode capabilities probed: ${probeSummary}`);
  // Deletion → hook → jobs table → worker: start in-process background worker
  startMediaCleanupWorker();
  startOrphanMediaSweep();

  const port = Number(process.env.PORT ?? 3000);
  const version = process.env.CHRONIGRAM_VERSION ?? "dev";
  const dataDir = resolveDataDir();
  const dbPath = resolveDbPath();
  const mediaDir = resolveMediaDir();

  const tlsCert = process.env.CHRONIGRAM_TLS_CERT;
  const tlsKey = process.env.CHRONIGRAM_TLS_KEY;

  const openApiRoutes: Record<
    string,
    (req: Request) => Response | Promise<Response>
  > =
    process.env.NODE_ENV !== "production"
      ? {
          "/openapi": (req): Response | Promise<Response> => app.fetch(req),
          "/openapi/*": (req): Response | Promise<Response> => app.fetch(req)
        }
      : {};

  const server = Bun.serve({
    port,
    maxRequestBodySize: MAX_VIDEO_SIZE_BYTES + 1024 * 1024,
    ...(tlsCert && tlsKey
      ? { tls: { cert: Bun.file(tlsCert), key: Bun.file(tlsKey) } }
      : {}),
    routes: {
      "/health": (req): Response | Promise<Response> => app.fetch(req),
      "/api/*": (req): Response | Promise<Response> => app.fetch(req),
      "/media/*": (req): Response | Promise<Response> => app.fetch(req),

      ...openApiRoutes,
      ...publicAssetRoutes,

      "/*": index
    },
    fetch: app.fetch,
    development: process.env.NODE_ENV !== "production"
  });

  log.info("listening", {
    url: server.url,
    port: server.port,
    version,
    env: process.env.NODE_ENV ?? "development",
    dataDir,
    dbPath,
    mediaDir
  });

  if (opts?.secretNotice) {
    log.warn(
      `BETTER_AUTH_SECRET was unset; generated random secret key written to ${opts.secretNotice}. In production, set the BETTER_AUTH_SECRET environment variable.`
    );
  }

  // A second signal or a SHUTDOWN_TIMEOUT overrun force-exits (handled in
  // installSignalHandlers).
  installSignalHandlers({
    stop: () => server.stop(),
    onShutdown: () => runShutdownHooks(log),
    timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT ?? 10_000),
    log
  });

  return server;
}

if (import.meta.main) {
  void startServer().catch(err => {
    log.error("server failed to start", { err });
    process.exit(1);
  });
}

export type App = typeof app;
