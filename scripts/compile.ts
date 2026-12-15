import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import tailwind from "tailwindcss-bun-plugin";

import pkg from "../package.json";

export type CompileTarget = Extract<
  NonNullable<Parameters<typeof Bun.build>[0]["compile"]>,
  { target?: any }
>["target"];

export function compileConfig(
  target?: CompileTarget,
  version: string = pkg.version,
  outfile: string = "build/chronigram"
) {
  const compile: { outfile: string; target?: CompileTarget } = { outfile };
  if (target) {
    compile.target = target;
  }

  return {
    entrypoints: ["src/cli/cli.ts"],
    compile,
    plugins: [tailwind],
    minify: true,
    sourcemap: "linked" as const,
    bytecode: true,
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      "process.env.CHRONIGRAM_VERSION": JSON.stringify(version),
      "import.meta.env.DEV": "false"
    }
  };
}

export async function compile(
  target?: CompileTarget,
  outfile = "build/chronigram"
): Promise<void> {
  const config = compileConfig(target, pkg.version, outfile);
  await fs.mkdir(path.dirname(config.compile.outfile), { recursive: true });

  const result = await Bun.build(config);
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  const stat = await fs.stat(config.compile.outfile);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
  console.log(`Compiled binary: ${config.compile.outfile} (${sizeMb} MB)`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      target: { type: "string" },
      outfile: { type: "string" }
    }
  });

  void compile(
    values.target as CompileTarget | undefined,
    values.outfile
  ).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
