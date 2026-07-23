import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { provisionUser } from "@/backend/modules/users/service";
import {
  BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_ADMIN_USERNAME
} from "@/shared/bootstrap";

import { db } from "./db";
import { getLogger } from "./logger";

// Hardcoded bootstrap admin (the DB never keeps this password).
// Intentionally NOT an env var;
// override by editing this constant before building.
export const BOOTSTRAP_ADMIN = {
  email: BOOTSTRAP_ADMIN_EMAIL,
  name: "Administrator",
  username: BOOTSTRAP_ADMIN_USERNAME,
  password: "admin123"
} as const;

const log = getLogger(["app", "bootstrap"]);

// Idempotent bootstrap seeds. Guarded by isBootstrap to prevent creating additional
// admin accounts with the known default password on subsequent boots.
export async function seedBootstrapAdmin(): Promise<void> {
  const existing = db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.isBootstrap, true))
    .get();

  if (existing) {
    log.info("bootstrap admin already present, skipping seed");
    return;
  }

  await provisionUser(
    {
      email: BOOTSTRAP_ADMIN.email,
      name: BOOTSTRAP_ADMIN.name,
      password: BOOTSTRAP_ADMIN.password,
      role: "admin",
      authData: { mustChangeCredentials: true, isBootstrap: true }
    },
    { bootstrap: true, bootstrapUsername: BOOTSTRAP_ADMIN.username }
  );

  log.info("bootstrap admin created", { email: BOOTSTRAP_ADMIN.email });
}
