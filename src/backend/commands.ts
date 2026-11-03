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
  await runMigrations();
}

export function version(): string {
  return process.env.CHRONIGRAM_VERSION ?? "dev";
}
