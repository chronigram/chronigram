import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { parseCliArgs } from "./cli";
import { version } from "./commands";
import pkg from "../../package.json";
import { compileConfig } from "../../scripts/compile";
import { runSmoke } from "../../scripts/smoke";

describe("CLI entry and arg parsing", () => {
  describe("parseCliArgs table tests", () => {
    const tableCases = [
      {
        args: [],
        expected: { command: "serve", port: undefined, dataDir: undefined }
      },
      {
        args: ["serve"],
        expected: { command: "serve", port: undefined, dataDir: undefined }
      },
      {
        args: ["migrate"],
        expected: { command: "migrate", port: undefined, dataDir: undefined }
      },
      {
        args: ["version"],
        expected: { command: "version", port: undefined, dataDir: undefined }
      },
      {
        args: ["--version"],
        expected: { command: "version", port: undefined, dataDir: undefined }
      },
      {
        args: ["-v"],
        expected: { command: "version", port: undefined, dataDir: undefined }
      },
      {
        args: ["--help"],
        expected: { command: "help", port: undefined, dataDir: undefined }
      },
      {
        args: ["-h"],
        expected: { command: "help", port: undefined, dataDir: undefined }
      },
      {
        args: ["serve", "--port", "4000"],
        expected: { command: "serve", port: 4000, dataDir: undefined }
      },
      {
        args: ["-p", "4000"],
        expected: { command: "serve", port: 4000, dataDir: undefined }
      },
      {
        args: ["--data-dir", "/tmp/custom"],
        expected: {
          command: "serve",
          port: undefined,
          dataDir: "/tmp/custom"
        }
      },
      {
        args: ["migrate", "--data-dir", "/tmp/custom"],
        expected: {
          command: "migrate",
          port: undefined,
          dataDir: "/tmp/custom"
        }
      },
      {
        args: ["serve", "-p", "5000", "--data-dir", "/tmp/both"],
        expected: { command: "serve", port: 5000, dataDir: "/tmp/both" }
      }
    ];

    for (const { args, expected } of tableCases) {
      test(`parseCliArgs([${args.map(a => `"${a}"`).join(", ")}])`, () => {
        expect(parseCliArgs(args)).toEqual(expected as any);
      });
    }

    test("unknown command throws", () => {
      expect(() => parseCliArgs(["unknown"])).toThrow(/Unknown command/);
    });

    test("invalid port throws", () => {
      expect(() => parseCliArgs(["--port", "not-a-number"])).toThrow(
        /Invalid port/
      );
      expect(() => parseCliArgs(["--port", "0"])).toThrow(/Invalid port/);
      expect(() => parseCliArgs(["--port", "70000"])).toThrow(/Invalid port/);
    });

    test("multiple positional args throw", () => {
      expect(() => parseCliArgs(["serve", "extra"])).toThrow(
        /Unexpected positional argument/
      );
    });

    test("CLI process exit 1 and usage on unknown command", () => {
      const proc = Bun.spawnSync([
        process.execPath,
        "src/cli/cli.ts",
        "unknown"
      ]);
      expect(proc.exitCode).toBe(1);
      const out = proc.stdout.toString() + proc.stderr.toString();
      expect(out).toContain("Unknown command");
      expect(out).toContain("Usage: chronigram");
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

        const entries = await fs.readdir(scratchCwd);
        expect(entries).toEqual([]);
      } finally {
        process.chdir(originalCwd);
        await fs.rm(scratchCwd, { recursive: true, force: true });
      }
    });
  });

  test.skipIf(process.env.COMPILE_SMOKE !== "1")(
    "real entry compile smoke (html + tailwind + bytecode)",
    async () => {
      const tmpDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "chronigram-smoke-build-")
      );
      const binPath = path.join(tmpDir, "chronigram");

      try {
        // 1. Build real src/cli/cli.ts entry using shared compileConfig()
        const config = compileConfig(undefined, pkg.version, binPath);
        const buildResult = await Bun.build(config);
        expect(buildResult.success).toBe(true);

        // 2. Execute the unified smoke test suite
        await expect(runSmoke(binPath)).resolves.toBeUndefined();
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    },
    60000
  );
});
