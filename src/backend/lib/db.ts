import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";

import * as schema from "@/backend/db/schema";

import { getLogger } from "./logger";
import { registerShutdown } from "./shutdown";

const dbPath = process.env.DATABASE_URL ?? "./data/chronigram.db";

mkdirSync(path.dirname(dbPath), { recursive: true });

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
export function runMigrations(): void {
  migrate(db, { migrationsFolder: "./drizzle" });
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
