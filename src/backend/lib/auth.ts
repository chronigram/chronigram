import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";

import * as schema from "@/backend/db/schema";
import { enqueueOwnedMediaCleanup } from "@/backend/modules/media/public";

import { db } from "./db";
import { getLogger, parseEnvLogLevel } from "./logger";
import { resolveTrustedOrigins } from "./runtime";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) {
  throw new Error(
    "BETTER_AUTH_SECRET is required. Copy .env.example to .env and set it."
  );
}

const authLog = getLogger(["app", "auth"]);

const activeLogLevel = parseEnvLogLevel(process.env.LOG_LEVEL);
const betterAuthLogLevel =
  activeLogLevel === "trace" || activeLogLevel === "debug"
    ? "debug"
    : activeLogLevel === "info"
      ? "info"
      : activeLogLevel === "warning"
        ? "warn"
        : "error";

function writeBetterAuthLog(
  level: string,
  message: string,
  args: unknown[]
): void {
  const escaped = message.replaceAll("{", "{{").replaceAll("}", "}}");
  const err = args.find((arg): arg is Error => arg instanceof Error);
  const remainingArgs = args.filter(arg => !(arg instanceof Error));
  const properties: Record<string, unknown> = {};
  if (err) properties.err = err;
  if (remainingArgs.length > 0) properties.args = remainingArgs;
  const props = Object.keys(properties).length > 0 ? properties : undefined;

  if (level === "debug") authLog.debug(escaped, props);
  else if (level === "info" || level === "success")
    authLog.info(escaped, props);
  else if (level === "warn") authLog.warn(escaped, props);
  else authLog.error(escaped, props);
}

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema: { ...schema }
  }),
  appName: "chronigram",
  secret,
  logger: {
    level: betterAuthLogLevel,
    disableColors: true,
    log(level, message, ...args) {
      writeBetterAuthLog(level, message, args);
    }
  },
  emailAndPassword: {
    enabled: true,
    // Closed registration: /api/auth/sign-up/* is shadowed in auth-plugin.ts
    // (403). New users arrive only via the admin plugin's createUser endpoint.
    requireEmailVerification: false
  },
  // Extra columns on `user`; the CLI reads these when generating schema/auth.ts.
  user: {
    additionalFields: {
      // Forces a name/email/password change on first login (true on the seeded
      // admin; setup/profile flips it to false).
      mustChangeCredentials: {
        type: "boolean",
        required: false,
        defaultValue: false
      },
      // Stable marker for the seeded bootstrap admin. seedBootstrapAdmin()
      // idempotency keys on this — NOT email — because setup/profile changes
      // the email. Never exposed or mutated after seeding.
      isBootstrap: {
        type: "boolean",
        required: false,
        defaultValue: false
      },
      // Flipped by setup/accept-invite when the member chooses their own
      // credential. While mustChangeCredentials is true, false means the
      // password is admin-chosen (bootstrap default or temp) and setup
      // must replace it.
      hasUserSetCredentials: {
        type: "boolean",
        required: false,
        defaultValue: false
      }
    }
  },
  plugins: [admin()],
  databaseHooks: {
    user: {
      delete: {
        before: async user => {
          // Deletion → hook → jobs table → worker:
          // Capture cleanup metadata before Better Auth deletion cascades owned media rows.
          enqueueOwnedMediaCleanup(user.id);
        }
      }
    }
  },
  trustedOrigins: resolveTrustedOrigins()
});

export type Session = typeof auth.$Infer.Session;
