import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { type MigrationMeta, readMigrationFiles } from "drizzle-orm/migrator";
import type { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { migrationsManifest } from "@/backend/db/migrations.generated";

import { renderManifestModule } from "./gen-migrations";

interface MigratableDatabase {
  dialect: SQLiteSyncDialect;
  session: Parameters<SQLiteSyncDialect["migrate"]>[1];
}

function getManifestEntries(): MigrationMeta[] {
  return migrationsManifest.map(m => ({
    sql: m.sql.split("--> statement-breakpoint"),
    bps: m.breakpoints,
    folderMillis: m.when,
    hash: createHash("sha256").update(m.sql).digest("hex")
  }));
}

describe("embedded migrations", () => {
  test("G1 — loader equivalence (the canary)", () => {
    const migrationsFolder = path.resolve(import.meta.dir, "../../../drizzle");
    const upstreamEntries = readMigrationFiles({ migrationsFolder });
    const manifestEntries = getManifestEntries();

    expect(manifestEntries.length).toBeGreaterThan(0);
    expect(manifestEntries).toEqual(upstreamEntries);
  });

  test("G2 — applied-state equivalence", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "chronigram-test-g2-")
    );
    const pathA = path.join(tmpDir, "db-a.sqlite");
    const pathB = path.join(tmpDir, "db-b.sqlite");

    const sqliteA = new Database(pathA);
    const sqliteB = new Database(pathB);

    try {
      const migrationsFolder = path.resolve(
        import.meta.dir,
        "../../../drizzle"
      );
      // DB A via upstream migrate
      const dbA = drizzle(sqliteA);
      migrate(dbA, {
        migrationsFolder,
        migrationsTable: "__drizzle_migrations"
      });

      // DB B via manifest path
      const dbB = drizzle(sqliteB);
      const migratableB = dbB as unknown as MigratableDatabase;
      const manifestEntries = getManifestEntries();
      await migratableB.dialect.migrate(manifestEntries, migratableB.session, {
        migrationsFolder: "",
        migrationsTable: "__drizzle_migrations"
      });

      const rowsA = sqliteA
        .query("SELECT hash, created_at FROM __drizzle_migrations ORDER BY id")
        .all();
      const rowsB = sqliteB
        .query("SELECT hash, created_at FROM __drizzle_migrations ORDER BY id")
        .all();

      expect(rowsB).toEqual(rowsA);
    } finally {
      sqliteA.close();
      sqliteB.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("G3 — upgrade continuity + idempotence", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "chronigram-test-g3-")
    );
    const dbPath = path.join(tmpDir, "db-c.sqlite");
    const sqlite = new Database(dbPath);

    try {
      const db = drizzle(sqlite);
      const migratable = db as unknown as MigratableDatabase;
      const manifestEntries = getManifestEntries();
      expect(manifestEntries.length).toBeGreaterThanOrEqual(2);

      // Apply truncated entries (all but the last migration)
      const truncated = manifestEntries.slice(0, -1);
      await migratable.dialect.migrate(truncated, migratable.session, {
        migrationsFolder: "",
        migrationsTable: "__drizzle_migrations"
      });

      const initialRows = sqlite
        .query<{ id: number; hash: string; created_at: number }, []>(
          "SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY id"
        )
        .all();
      expect(initialRows).toHaveLength(truncated.length);

      // Full manifest run: applies exactly one new row (the last migration)
      await migratable.dialect.migrate(manifestEntries, migratable.session, {
        migrationsFolder: "",
        migrationsTable: "__drizzle_migrations"
      });

      const upgradedRows = sqlite
        .query<{ id: number; hash: string; created_at: number }, []>(
          "SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY id"
        )
        .all();
      expect(upgradedRows).toHaveLength(manifestEntries.length);

      const lastEntry = manifestEntries[manifestEntries.length - 1];
      const lastRow = upgradedRows[upgradedRows.length - 1];
      expect(lastEntry).toBeDefined();
      expect(lastRow).toBeDefined();
      expect(lastRow!.hash).toBe(lastEntry!.hash);
      expect(Number(lastRow!.created_at)).toBe(lastEntry!.folderMillis);

      // Second full manifest run: applies nothing (idempotence)
      await migratable.dialect.migrate(manifestEntries, migratable.session, {
        migrationsFolder: "",
        migrationsTable: "__drizzle_migrations"
      });

      const idempotentRows = sqlite
        .query<{ id: number; hash: string; created_at: number }, []>(
          "SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY id"
        )
        .all();
      expect(idempotentRows).toEqual(upgradedRows);
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("G4 — manifest freshness", () => {
    const rendered = renderManifestModule();
    const manifestPath = path.resolve(
      import.meta.dir,
      "migrations.generated.ts"
    );
    const onDisk = fs.readFileSync(manifestPath, "utf-8");

    expect(rendered, "run: bun src/backend/db/gen-migrations.ts").toBe(onDisk);
  });

  test.skipIf(process.env.COMPILE_SMOKE !== "1")(
    "G5 — compile smoke",
    async () => {
      const tmpDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "chronigram-smoke-")
      );
      const emptyCwd = fs.mkdtempSync(
        path.join(os.tmpdir(), "chronigram-empty-cwd-")
      );
      const dbPath = path.join(tmpDir, "smoke.db");
      const entryPath = path.join(tmpDir, "entry.ts");
      const dbModulePath = path.resolve(import.meta.dir, "../lib/db.ts");

      fs.writeFileSync(
        entryPath,
        `process.env.DATABASE_URL = ${JSON.stringify(dbPath)};
const { runMigrations } = await import(${JSON.stringify(dbModulePath)});
await runMigrations();
`
      );

      try {
        const buildResult = await Bun.build({
          entrypoints: [entryPath],
          compile: true,
          outdir: tmpDir
        });

        expect(buildResult.success).toBe(true);
        const binPath = buildResult.outputs[0]?.path;
        expect(binPath).toBeDefined();

        const proc = Bun.spawnSync([binPath!], {
          cwd: emptyCwd
        });

        if (proc.exitCode !== 0) {
          console.error("G5 compile smoke stderr:", proc.stderr.toString());
          console.error("G5 compile smoke stdout:", proc.stdout.toString());
        }
        expect(proc.exitCode).toBe(0);

        const sqlite = new Database(dbPath);
        try {
          const rows = sqlite
            .query("SELECT id FROM __drizzle_migrations")
            .all();
          expect(rows).toHaveLength(migrationsManifest.length);
        } finally {
          sqlite.close();
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        fs.rmSync(emptyCwd, { recursive: true, force: true });
      }
    },
    30000
  );
});
