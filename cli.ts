import { parseArgs } from "node:util";

import { migrate, serve, version } from "./src/backend/commands";

export type CliCommand = "serve" | "migrate" | "version" | "help";

export interface ParsedCliArgs {
  command: CliCommand;
  port?: number;
  dataDir?: string;
}

export function parseCliArgs(args: string[]): ParsedCliArgs {
  const { values, positionals } = parseArgs({
    args,
    options: {
      port: { type: "string", short: "p" },
      "data-dir": { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" }
    },
    allowPositionals: true,
    strict: true
  });

  if (values.version) {
    return { command: "version" };
  }
  if (values.help) {
    return { command: "help" };
  }

  if (positionals.length > 1) {
    throw new Error(`Unexpected positional argument: "${positionals[1]}"`);
  }

  const sub = positionals[0];
  let command: CliCommand = "serve";
  if (sub) {
    if (
      sub === "serve" ||
      sub === "migrate" ||
      sub === "version" ||
      sub === "help"
    ) {
      command = sub;
    } else {
      throw new Error(`Unknown command: "${sub}"`);
    }
  }

  let port: number | undefined;
  if (values.port !== undefined) {
    port = Number(values.port);
    if (
      Number.isNaN(port) ||
      port <= 0 ||
      port > 65535 ||
      !Number.isInteger(port)
    ) {
      throw new Error(`Invalid port: "${values.port}"`);
    }
  }

  return {
    command,
    port,
    dataDir: values["data-dir"]
  };
}

export function printUsage(): void {
  console.log(`Usage: chronigram [command] [options]

Commands:
  serve                 Start the Chronigram server (default)
  migrate               Run database migrations and exit
  version               Print version and exit

Options:
  -p, --port <port>     Port to listen on (default: 3000)
      --data-dir <dir>  Directory for database and media (default: ./data)
  -v, --version         Print version and exit
  -h, --help            Show this help message`);
}

export async function run(
  args: string[] = process.argv.slice(2)
): Promise<void> {
  let parsed: ParsedCliArgs;
  try {
    parsed = parseCliArgs(args);
  } catch (err: any) {
    console.error(err?.message ?? "Failed to parse arguments");
    console.error("");
    printUsage();
    process.exit(1);
  }

  if (parsed.command === "help") {
    printUsage();
    return;
  }

  if (parsed.command === "version") {
    console.log(version());
    return;
  }

  if (parsed.command === "migrate") {
    await migrate({ dataDir: parsed.dataDir });
    return;
  }

  if (parsed.command === "serve") {
    await serve({ port: parsed.port, dataDir: parsed.dataDir });
    return;
  }
}

if (import.meta.main) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
