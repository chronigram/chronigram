import { applyFlags, prepareRuntime, type RuntimeOptions } from "./lib/runtime";

export async function serve(opts: RuntimeOptions = {}): Promise<void> {
  const { secret } = await prepareRuntime(opts);
  const { startServer } = await import("./server");
  await startServer({
    secretNotice: secret.generated ? secret.path : undefined
  });
}

export async function migrate(opts: RuntimeOptions = {}): Promise<void> {
  applyFlags(opts);
  const { runMigrations } = await import("./lib/db");
  const { runShutdownHooks } = await import("./lib/shutdown");
  const { dispose } = await import("@logtape/logtape");
  const { getLogger, loggerConfigured } = await import("./lib/logger");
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
