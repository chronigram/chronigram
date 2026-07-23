import { and, eq, isNotNull, ne } from "drizzle-orm";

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

// Bypasses Better Auth's createUser so profile-edit tests can run on throwaway rows.
export function insertTestUser(handle: string): string {
  const id = crypto.randomUUID();
  db.insert(user)
    .values({
      id,
      name: "Test User",
      email: `${handle}@example.test`,
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      username: handle
    })
    .run();
  return id;
}

// Test cleanup; skips the bootstrap admin (isBootstrap = true).
export function deleteUsersWithUsername(username: string): void {
  db.delete(user)
    .where(and(eq(user.username, username), ne(user.isBootstrap, true)))
    .run();
}

export function isUsernameTaken(rawUsername: string): boolean {
  const username = rawUsername.trim().toLowerCase();
  const row = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.username, username), isNotNull(user.username)))
    .get();
  return Boolean(row);
}
