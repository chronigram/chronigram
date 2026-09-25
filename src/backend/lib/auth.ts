import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";

import * as schema from "@/backend/db/schema";
import { enqueueOwnedMediaCleanup } from "@/backend/modules/media/cleanup";

import { db } from "./db";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) {
  throw new Error(
    "BETTER_AUTH_SECRET is required. Copy .env.example to .env and set it."
  );
}

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema: { ...schema }
  }),
  appName: "chronigram",
  secret,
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
  trustedOrigins: (
    process.env.TRUSTED_ORIGINS?.split(",").map(s => s.trim()) ?? [
      "http://localhost:3000"
    ]
  ).filter(Boolean)
});

export type Session = typeof auth.$Infer.Session;
