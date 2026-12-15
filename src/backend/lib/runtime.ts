import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { resolveDataDir } from "./paths";

export interface SecretResult {
  generated: boolean;
  path: string;
}

export interface RuntimeOptions {
  port?: number | string;
  dataDir?: string;
}

export function applyFlags(opts: RuntimeOptions = {}): void {
  if (opts.port !== undefined) {
    process.env.PORT = String(opts.port);
  }
  if (opts.dataDir !== undefined) {
    process.env.CHRONIGRAM_DATA_DIR = opts.dataDir;
  }
}

export function resolveTrustedOrigins(): string[] {
  return (
    process.env.TRUSTED_ORIGINS?.split(",").map(s => s.trim()) ?? [
      "http://localhost:3000"
    ]
  ).filter(Boolean);
}

export async function ensureSecret(
  dataDir: string = resolveDataDir()
): Promise<SecretResult> {
  const secretPath = path.join(dataDir, "secret.key");

  // Env always wins over the file
  if (
    process.env.BETTER_AUTH_SECRET &&
    process.env.BETTER_AUTH_SECRET.trim().length > 0
  ) {
    return { generated: false, path: secretPath };
  }

  // Load existing secret file if present
  try {
    const existing = await fs.readFile(secretPath, "utf-8");
    const trimmed = existing.trim();
    if (trimmed.length > 0) {
      process.env.BETTER_AUTH_SECRET = trimmed;
      return { generated: false, path: secretPath };
    }
  } catch (err: any) {
    if (err.code !== "ENOENT") {
      throw err;
    }
  }

  // Generate 32 random bytes (base64)
  const secret = randomBytes(32).toString("base64");
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(secretPath, secret + "\n", { mode: 0o600 });
  try {
    await fs.chmod(secretPath, 0o600);
  } catch {
    // Best effort on platforms that do not support POSIX file modes
  }

  process.env.BETTER_AUTH_SECRET = secret;
  return { generated: true, path: secretPath };
}

export async function prepareRuntime(
  opts: RuntimeOptions = {}
): Promise<{ secret: SecretResult }> {
  applyFlags(opts);
  const dataDir = resolveDataDir();
  const secret = await ensureSecret(dataDir);
  return { secret };
}
