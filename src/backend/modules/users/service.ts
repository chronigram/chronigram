import { and, eq, ne } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { conflict, notFound } from "@/backend/lib/errors";

import type { User, SetupProfileBody } from "./model";

// Typed as the Drizzle row, not Better Auth's Session["user"], to keep this
// module decoupled from Better Auth's deep generics. session.user is the same
// row at runtime.
export type UserRow = typeof user.$inferSelect;

export function toUser(u: UserRow): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    emailVerified: u.emailVerified,
    role: (u.role ?? "user") as "admin" | "user",
    mustChangeCredentials: u.mustChangeCredentials ?? false,
    bio: u.bio,
    avatarMediaId: u.avatarMediaId
  };
}

// First-login profile completion: updates name/email/bio and flips mustChangeCredentials off
export function completeProfile(userId: string, body: SetupProfileBody): User {
  const clash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, body.email), ne(user.id, userId)))
    .get();
  if (clash) {
    throw conflict("Email already in use");
  }

  db.update(user)
    .set({
      name: body.name,
      email: body.email,
      bio: body.bio ?? null,
      mustChangeCredentials: false
    })
    .where(eq(user.id, userId))
    .run();

  const updated = db.select().from(user).where(eq(user.id, userId)).get();
  if (!updated) {
    throw notFound("User vanished");
  }

  return toUser(updated);
}
