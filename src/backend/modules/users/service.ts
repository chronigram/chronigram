import { and, eq, ne } from "drizzle-orm";

import { media, user, type Media } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { badRequest, conflict, notFound } from "@/backend/lib/errors";
import { toMedia } from "@/backend/modules/media/service";

import { RESERVED_USERNAMES, USERNAME_PATTERN } from "./constants";
import {
  type User,
  type SetupProfileBody,
  type UpdateProfileBody
} from "./model";

// Drizzle row type, intentionally not Better Auth's Session["user"] — same row
// at runtime, but avoids coupling this module to Better Auth's deep generics.
export type UserRow = typeof user.$inferSelect;

// Lowercases, validates against USERNAME_PATTERN and RESERVED_USERNAMES.
export function validateUsername(raw: string): string {
  const username = raw.trim().toLowerCase();
  if (!new RegExp(USERNAME_PATTERN).test(username)) {
    throw badRequest("Invalid username", [
      {
        field: "username",
        message:
          "Username must be 3–30 chars, start with a letter, and only use lowercase letters, digits, or underscore."
      }
    ]);
  }
  if (RESERVED_USERNAMES.has(username)) {
    throw badRequest("Invalid username", [
      { field: "username", message: "Username is reserved" }
    ]);
  }
  return username;
}

export function toUser(row: UserRow, avatarRow?: Media | null): User {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    emailVerified: row.emailVerified,
    role: (row.role ?? "user") as "admin" | "user",
    mustChangeCredentials: row.mustChangeCredentials ?? false,
    bio: row.bio,
    avatarMediaId: row.avatarMediaId,
    avatar: avatarRow ? toMedia(avatarRow) : null
  };
}

// Returns null when no avatar is set or the media row is missing (avatarMediaId has no DB FK).
function loadAvatar(avatarMediaId: string | null): Media | null {
  if (!avatarMediaId) return null;
  return (
    db.select().from(media).where(eq(media.id, avatarMediaId)).get() ?? null
  );
}

function fetchUser(id: string): User {
  const row = db.select().from(user).where(eq(user.id, id)).get();
  if (!row) throw notFound("User vanished");
  return toUser(row, loadAvatar(row.avatarMediaId));
}

// First-login completion; flips mustChangeCredentials off.
export function completeProfile(userId: string, body: SetupProfileBody): User {
  const username = validateUsername(body.username);

  const usernameClash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.username, username), ne(user.id, userId)))
    .get();
  if (usernameClash)
    throw conflict("Username taken", [
      { field: "username", message: "Username already taken" }
    ]);

  const emailClash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, body.email), ne(user.id, userId)))
    .get();
  if (emailClash)
    throw conflict("Email in use", [
      { field: "email", message: "Email already in use" }
    ]);

  db.update(user)
    .set({
      name: body.name,
      email: body.email,
      username,
      bio: body.bio ?? null,
      mustChangeCredentials: false
    })
    .where(eq(user.id, userId))
    .run();

  return fetchUser(userId);
}

// Patches any subset of editable fields; mustChangeCredentials is untouched.
export function updateProfile(userId: string, body: UpdateProfileBody): User {
  const set: Partial<UserRow> = {};

  if (body.name !== undefined) set.name = body.name;

  if (body.email !== undefined) {
    const clash = db
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.email, body.email), ne(user.id, userId)))
      .get();
    if (clash)
      throw conflict("Email in use", [
        { field: "email", message: "Email already in use" }
      ]);
    set.email = body.email;
  }

  if (body.username !== undefined) {
    const username = validateUsername(body.username);
    const clash = db
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.username, username), ne(user.id, userId)))
      .get();
    if (clash)
      throw conflict("Username taken", [
        { field: "username", message: "Username already taken" }
      ]);
    set.username = username;
  }

  if (body.bio !== undefined) set.bio = body.bio;

  if (body.avatarMediaId !== undefined) {
    // null clears; setting requires an existing media row owned by the user (no DB FK enforces ownership).
    if (body.avatarMediaId !== null) {
      const owned = db
        .select({ id: media.id })
        .from(media)
        .where(
          and(eq(media.id, body.avatarMediaId), eq(media.uploaderId, userId))
        )
        .get();
      if (!owned)
        throw badRequest("Invalid avatar", [
          {
            field: "avatarMediaId",
            message: "Avatar media not found or not owned by you"
          }
        ]);
    }
    set.avatarMediaId = body.avatarMediaId;
  }

  if (Object.keys(set).length === 0) return fetchUser(userId);

  db.update(user).set(set).where(eq(user.id, userId)).run();

  return fetchUser(userId);
}

// Case-insensitive (usernames are stored lowercased); 404 when missing.
export function getUserByUsername(rawUsername: string): User {
  const username = rawUsername.trim().toLowerCase();
  const row = db.select().from(user).where(eq(user.username, username)).get();
  if (!row || row.username === null) throw notFound("User not found");
  return toUser(row, loadAvatar(row.avatarMediaId));
}
