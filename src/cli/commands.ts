import {
  applyFlags,
  prepareRuntime,
  type RuntimeOptions
} from "@/backend/lib/runtime";

export async function serve(opts: RuntimeOptions = {}): Promise<void> {
  const { secret } = await prepareRuntime(opts);
  const { startServer } = await import("@/backend/server");
  await startServer({
    secretNotice: secret.generated ? secret.path : undefined
  });
}

export async function migrate(opts: RuntimeOptions = {}): Promise<void> {
  applyFlags(opts);
  const { runMigrations } = await import("@/backend/lib/db");
  const { runShutdownHooks } = await import("@/backend/lib/shutdown");
  const { dispose } = await import("@logtape/logtape");
  const { getLogger, loggerConfigured } = await import("@/backend/lib/logger");
  await loggerConfigured;
  try {
    await runMigrations();
  } finally {
    await runShutdownHooks(getLogger(["app"]));
    await dispose();
  }
}

export function version(): string {
  return process.env.CHRONIGRAM_VERSION ?? "dev";
}
