import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";

export function bootstrapAdminId(): string {
  const row = db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.isBootstrap, true))
    .get();
  if (!row) throw new Error("bootstrap admin not seeded; check preload");
  return row.id;
}
