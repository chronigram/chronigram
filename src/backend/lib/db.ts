import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { MigrationMeta } from "drizzle-orm/migrator";
import type { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { migrationsManifest } from "@/backend/db/migrations.generated";
import * as schema from "@/backend/db/schema";

import { getLogger } from "./logger";
import { resolveDbPath } from "./paths";
import { registerShutdown } from "./shutdown";

interface MigratableDatabase {
  dialect: SQLiteSyncDialect;
  session: Parameters<SQLiteSyncDialect["migrate"]>[1];
}

const dbPath = resolveDbPath();

if (dbPath !== ":memory:") {
  mkdirSync(path.dirname(dbPath), { recursive: true });
}

// One handle for the whole process — bun:sqlite serializes writes internally,
// so a pool would add coordination cost without benefit.
const sqlite = new Database(dbPath);

// Set per-connection: journal_mode/synchronous persist on the DB file, but
// foreign_keys/busy_timeout are connection-scoped and must be re-applied every
// boot. Don't trim these as "redundant on restart."
sqlite.run("PRAGMA journal_mode = WAL;");
sqlite.run("PRAGMA foreign_keys = ON;");
sqlite.run("PRAGMA synchronous = NORMAL;");
sqlite.run("PRAGMA busy_timeout = 5000;");

export const db = drizzle(sqlite, { schema });

const log = getLogger(["app", "db"]);

// Applied at boot (see server.ts) so deploys need no manual migration step.
export async function runMigrations(): Promise<void> {
  // Sanity: manifest is generated from the journal; only hand-edits can desync it.
  const tags = new Set(migrationsManifest.map(m => m.tag));
  if (tags.size === 0 || tags.size !== migrationsManifest.length) {
    throw new Error("migrations manifest is empty or has duplicate tags");
  }
  const entries: MigrationMeta[] = migrationsManifest.map(m => ({
    sql: m.sql.split("--> statement-breakpoint"),
    bps: m.breakpoints,
    folderMillis: m.when,
    hash: createHash("sha256").update(m.sql).digest("hex")
  }));
  const migratable = db as unknown as MigratableDatabase;
  await migratable.dialect.migrate(entries, migratable.session, {
    migrationsFolder: "",
    migrationsTable: "__drizzle_migrations"
  });
  log.info("migrations applied");
}

// WAL checkpoint + close on shutdown so SIGTERM mid-request leaves SQLite
// consistent. Checkpoint is wrapped: if it throws, we still close below.
registerShutdown("sqlite", () => {
  try {
    sqlite.run("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch (err) {
    log.warn("wal checkpoint failed during shutdown", { err });
  }
  sqlite.close(false);
  log.info("sqlite closed");
});
