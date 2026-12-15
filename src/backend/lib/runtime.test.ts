import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { resolveDataDir, resolveDbPath, resolveMediaDir } from "./paths";
import { applyFlags, ensureSecret, resolveTrustedOrigins } from "./runtime";
import { version } from "../commands";

describe("runtime lib", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("ensureSecret", () => {
    test("generate 0600 → reload stable → env wins", async () => {
      const tmpDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "chronigram-secret-test-")
      );
      delete process.env.BETTER_AUTH_SECRET;

      try {
        // 1. Generate 0600 on first run
        const res1 = await ensureSecret(tmpDir);
        expect(res1.generated).toBe(true);
        expect(res1.path).toBe(path.join(tmpDir, "secret.key"));
        const generatedSecret = process.env.BETTER_AUTH_SECRET ?? "";
        expect(generatedSecret.length).toBeGreaterThan(20);

        const stat1 = await fs.stat(res1.path);
        if (process.platform !== "win32") {
          expect(stat1.mode & 0o777).toBe(0o600);
        }
        const fileContent = (await fs.readFile(res1.path, "utf-8")).trim();
        expect(fileContent).toBe(generatedSecret);

        // 2. Reload stable from disk when env is unset
        delete process.env.BETTER_AUTH_SECRET;
        const res2 = await ensureSecret(tmpDir);
        expect(res2.generated).toBe(false);
        const envAfterReload = process.env as Record<
          string,
          string | undefined
        >;
        expect(envAfterReload["BETTER_AUTH_SECRET"]).toBe(generatedSecret);

        // 3. Env wins over existing file
        process.env.BETTER_AUTH_SECRET = "explicit-env-secret-value";
        const res3 = await ensureSecret(tmpDir);
        expect(res3.generated).toBe(false);
        expect(process.env.BETTER_AUTH_SECRET).toBe(
          "explicit-env-secret-value"
        );
        // File content remains unchanged
        const fileContentAfter = (await fs.readFile(res1.path, "utf-8")).trim();
        expect(fileContentAfter).toBe(generatedSecret);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("applyFlags and paths resolution", () => {
    test("default paths resolution with no env", () => {
      delete process.env.CHRONIGRAM_DATA_DIR;
      delete process.env.DATABASE_URL;
      delete process.env.STORAGE_LOCAL_DIR;

      const cwd = process.cwd();
      expect(resolveDataDir()).toBe(path.resolve(cwd, "data"));
      expect(resolveDbPath()).toBe(path.resolve(cwd, "data/chronigram.db"));
      expect(resolveMediaDir()).toBe(path.resolve(cwd, "data/media"));
    });

    test("env override for CHRONIGRAM_DATA_DIR and specific overrides", () => {
      delete process.env.DATABASE_URL;
      delete process.env.STORAGE_LOCAL_DIR;
      process.env.CHRONIGRAM_DATA_DIR = "/var/chronigram-data";

      expect(resolveDataDir()).toBe(path.resolve("/var/chronigram-data"));
      expect(resolveDbPath()).toBe(
        path.resolve("/var/chronigram-data/chronigram.db")
      );
      expect(resolveMediaDir()).toBe(
        path.resolve("/var/chronigram-data/media")
      );

      // Specific overrides take precedence over CHRONIGRAM_DATA_DIR
      process.env.DATABASE_URL = "/tmp/custom.db";
      process.env.STORAGE_LOCAL_DIR = "/tmp/custom-media";
      expect(resolveDbPath()).toBe(path.resolve("/tmp/custom.db"));
      expect(resolveMediaDir()).toBe(path.resolve("/tmp/custom-media"));
    });

    test("applyFlags maps flags to env", () => {
      delete process.env.PORT;
      delete process.env.CHRONIGRAM_DATA_DIR;

      applyFlags({ port: 4567, dataDir: "/custom/flags/dir" });

      const envAfterFlags = process.env as Record<string, string | undefined>;
      expect(envAfterFlags["PORT"]).toBe("4567");
      expect(envAfterFlags["CHRONIGRAM_DATA_DIR"]).toBe("/custom/flags/dir");
      expect(resolveDataDir()).toBe(path.resolve("/custom/flags/dir"));
    });

    test("resolveTrustedOrigins defaults, trims, and filters env entries", () => {
      delete process.env.TRUSTED_ORIGINS;
      expect(resolveTrustedOrigins()).toEqual(["http://localhost:3000"]);

      process.env.TRUSTED_ORIGINS = " https://a.example , https://b.example, ,";
      expect(resolveTrustedOrigins()).toEqual([
        "https://a.example",
        "https://b.example"
      ]);
    });
  });

  describe("command surface isolation", () => {
    test("version() touches no disk and creates no ./data in scratch cwd", async () => {
      const scratchCwd = await fs.mkdtemp(
        path.join(os.tmpdir(), "chronigram-scratch-cwd-")
      );
      const originalCwd = process.cwd();

      try {
        process.chdir(scratchCwd);
        const v = version();
        expect(typeof v).toBe("string");

        // Verify scratch directory remains completely empty
        const entries = await fs.readdir(scratchCwd);
        expect(entries).toEqual([]);
      } finally {
        process.chdir(originalCwd);
        await fs.rm(scratchCwd, { recursive: true, force: true });
      }
    });
  });
});
