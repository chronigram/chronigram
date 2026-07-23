import { and, eq, ne } from "drizzle-orm";

import {
  media,
  profiles,
  user,
  type Media,
  type Profile
} from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import { badRequest, conflict, notFound } from "@/backend/lib/errors";
import { toMedia } from "@/backend/modules/media/service";
import { BOOTSTRAP_ADMIN_USERNAME } from "@/shared/bootstrap";

import { RESERVED_USERNAMES, USERNAME_PATTERN } from "./constants";
import {
  type SetupProfileBody,
  type UpdateProfileBody,
  type CurrentUser,
  type PublicUser
} from "./model";

// Keep this row type separate from Better Auth's Session["user"]: auth and
// profile data have different owners.
export type UserRow = typeof user.$inferSelect;

export type ProvisionUserInput = {
  email: string;
  name: string;
  password?: string;
  role?: "admin" | "user" | ("admin" | "user")[];
  authData?: {
    mustChangeCredentials?: boolean;
    isBootstrap?: boolean;
  };
};

export type ProvisionedUser = Awaited<ReturnType<typeof auth.api.createUser>>;

// Normalize and enforce format and reserved-name rules.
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

export function toCurrentUser(
  row: UserRow,
  profile: Profile,
  avatarRow?: Media | null
): CurrentUser {
  return {
    id: row.id,
    name: row.name,
    username: profile.username,
    email: row.email,
    emailVerified: row.emailVerified,
    role: (row.role ?? "user") as "admin" | "user",
    mustChangeCredentials: row.mustChangeCredentials ?? false,
    bio: profile.bio,
    avatarMediaId: profile.avatarMediaId,
    avatar: avatarRow ? toMedia(avatarRow) : null
  };
}

export function toPublicUser(
  row: UserRow,
  profile: Profile,
  avatarRow?: Media | null
): PublicUser {
  return {
    id: row.id,
    name: row.name,
    username: profile.username,
    bio: profile.bio,
    avatar: avatarRow ? toMedia(avatarRow) : null
  };
}

// The FK prevents new dangling references; tolerate legacy missing media as null.
function loadAvatar(avatarMediaId: string | null): Media | null {
  if (!avatarMediaId) return null;
  return (
    db.select().from(media).where(eq(media.id, avatarMediaId)).get() ?? null
  );
}

function requireProfile(id: string): Profile {
  const profile = db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, id))
    .get();
  if (!profile) {
    throw new Error(`Profile invariant violated for user ${id}`);
  }
  return profile;
}

function fetchUser(id: string): CurrentUser {
  const row = db.select().from(user).where(eq(user.id, id)).get();
  if (!row) throw notFound("User vanished");
  const profile = requireProfile(id);
  return toCurrentUser(row, profile, loadAvatar(profile.avatarMediaId));
}

// Auth owns user creation; this flow enforces the auth/profile pair.
export async function provisionUser(
  input: ProvisionUserInput,
  options: {
    bootstrap?: boolean;
    bootstrapUsername?: typeof BOOTSTRAP_ADMIN_USERNAME;
  } = {}
): Promise<ProvisionedUser> {
  if ((options.bootstrap === true) !== (input.authData?.isBootstrap === true)) {
    throw new Error("Bootstrap provisioning requires the bootstrap marker");
  }
  if (
    options.bootstrap &&
    options.bootstrapUsername !== BOOTSTRAP_ADMIN_USERNAME
  ) {
    throw new Error(
      `Bootstrap provisioning requires username ${BOOTSTRAP_ADMIN_USERNAME}`
    );
  }
  if (!options.bootstrap && options.bootstrapUsername !== undefined) {
    throw new Error("Only bootstrap provisioning may set a username");
  }

  const body = {
    email: input.email,
    name: input.name,
    ...(input.password === undefined ? {} : { password: input.password }),
    ...(input.role === undefined ? {} : { role: input.role }),
    ...(input.authData === undefined ? {} : { data: input.authData })
  };

  const created = await auth.api.createUser({ body });

  try {
    // Insert an empty row first; only bootstrap fills the reserved username.
    db.insert(profiles).values({ userId: created.user.id }).run();
    if (options.bootstrap) {
      db.update(profiles)
        .set({ username: options.bootstrapUsername })
        .where(eq(profiles.userId, created.user.id))
        .run();
    }
  } catch (error) {
    // Remove the auth user on profile failure; admin removal requires a session.
    try {
      db.delete(user).where(eq(user.id, created.user.id)).run();
    } catch (cleanupError) {
      throw new Error(
        `Failed to create profile for user ${created.user.id}; auth-user cleanup also failed`,
        { cause: cleanupError }
      );
    }
    throw error;
  }

  return created;
}

// Complete onboarding and clear mustChangeCredentials.
export function completeProfile(
  userId: string,
  body: SetupProfileBody
): CurrentUser {
  requireProfile(userId);
  const currentUser = db.select().from(user).where(eq(user.id, userId)).get();
  if (!currentUser) throw notFound("User vanished");
  if (!currentUser.mustChangeCredentials) {
    throw conflict("Profile setup already completed");
  }

  const username = validateUsername(body.username);

  const emailClash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, body.email), ne(user.id, userId)))
    .get();
  if (emailClash)
    throw conflict("Email in use", [
      { field: "email", message: "Email already in use" }
    ]);

  db.transaction(tx => {
    const usernameClash = tx
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(and(eq(profiles.username, username), ne(profiles.userId, userId)))
      .get();
    if (usernameClash)
      throw conflict("Username taken", [
        { field: "username", message: "Username already taken" }
      ]);

    tx.update(user)
      .set({
        name: body.name,
        email: body.email,
        mustChangeCredentials: false
      })
      .where(eq(user.id, userId))
      .run();
    if (
      !tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).get()
    ) {
      throw notFound("User vanished");
    }

    tx.update(profiles)
      .set({ username, bio: body.bio ?? null })
      .where(eq(profiles.userId, userId))
      .run();
    if (
      !tx
        .select({ userId: profiles.userId })
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .get()
    ) {
      throw new Error(`Profile invariant violated for user ${userId}`);
    }
  });

  return fetchUser(userId);
}

// Update editable account/profile fields without changing onboarding state.
export function updateProfile(
  userId: string,
  body: UpdateProfileBody
): CurrentUser {
  const userSet: Partial<UserRow> = {};
  const profileSet: Partial<Profile> = {};

  const currentProfile = requireProfile(userId);

  if (body.name !== undefined) userSet.name = body.name;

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
    userSet.email = body.email;
  }

  if (body.username !== undefined) {
    const normalizedUsername = body.username.trim().toLowerCase();
    // Retain bootstrap's existing reserved name; reject assigning it elsewhere.
    const username =
      normalizedUsername === currentProfile.username
        ? currentProfile.username
        : validateUsername(body.username);
    const clash = db
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(and(eq(profiles.username, username), ne(profiles.userId, userId)))
      .get();
    if (clash)
      throw conflict("Username taken", [
        { field: "username", message: "Username already taken" }
      ]);
    profileSet.username = username;
  }

  if (body.bio !== undefined) profileSet.bio = body.bio;

  if (body.avatarMediaId !== undefined) {
    // null clears; non-null avatars must belong to the user.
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
    profileSet.avatarMediaId = body.avatarMediaId;
  }

  if (
    Object.keys(userSet).length === 0 &&
    Object.keys(profileSet).length === 0
  ) {
    return fetchUser(userId);
  }

  db.transaction(tx => {
    if (Object.keys(userSet).length > 0) {
      tx.update(user).set(userSet).where(eq(user.id, userId)).run();
      if (
        !tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).get()
      ) {
        throw notFound("User vanished");
      }
    }
    if (Object.keys(profileSet).length > 0) {
      tx.update(profiles)
        .set(profileSet)
        .where(eq(profiles.userId, userId))
        .run();
      if (
        !tx
          .select({ userId: profiles.userId })
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .get()
      ) {
        throw new Error(`Profile invariant violated for user ${userId}`);
      }
    }
  });

  return fetchUser(userId);
}

// Usernames are stored lowercase; missing usernames are 404.
export function getUserByUsername(rawUsername: string): PublicUser {
  const username = rawUsername.trim().toLowerCase();
  const result = db
    .select({ row: user, profile: profiles })
    .from(profiles)
    .innerJoin(user, eq(profiles.userId, user.id))
    .where(eq(profiles.username, username))
    .get();
  if (!result) throw notFound("User not found");
  return toPublicUser(
    result.row,
    result.profile,
    loadAvatar(result.profile.avatarMediaId)
  );
}

export function getCurrentUser(userId: string): CurrentUser {
  return fetchUser(userId);
}
