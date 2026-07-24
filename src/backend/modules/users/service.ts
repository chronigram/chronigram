import { SQLiteError } from "bun:sqlite";
import { and, eq, ne } from "drizzle-orm";

import { profiles, user, type Profile } from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import { AppError, badRequest, conflict, notFound } from "@/backend/lib/errors";
import type { MediaView } from "@/backend/modules/media/model";
import {
  findOwnedMediaView,
  getMediaView
} from "@/backend/modules/media/service";
import { BOOTSTRAP_ADMIN_USERNAME } from "@/shared/bootstrap";
import { normalizeEmail } from "@/shared/users";

import { RESERVED_USERNAMES, USERNAME_PATTERN } from "./constants";
import {
  type SetupProfileBody,
  type UpdateProfileBody,
  type CurrentUser,
  type PublicUser
} from "./model";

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

export type UserRow = typeof user.$inferSelect;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type AccountUpdate = {
  name?: string;
  email?: string;
  mustChangeCredentials?: boolean;
};
type ProfileUpdate = Pick<Profile, "username" | "bio" | "avatarMediaId">;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsernameForAssignment(raw: string): string {
  const username = normalizeUsername(raw);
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
  avatar?: MediaView | null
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
    avatar: avatar ?? null
  };
}

export function toPublicUser(
  row: UserRow,
  profile: Profile,
  avatar?: MediaView | null
): PublicUser {
  return {
    id: row.id,
    name: row.name,
    username: profile.username,
    bio: profile.bio,
    avatar: avatar ?? null
  };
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
  return toCurrentUser(
    row,
    profile,
    profile.avatarMediaId ? getMediaView(profile.avatarMediaId) : null
  );
}

function assertEmailAvailable(email: string, userId: string): void {
  const normalizedEmail = normalizeEmail(email);
  const clash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, normalizedEmail), ne(user.id, userId)))
    .get();

  if (clash) {
    throw conflict("Email in use", [
      { field: "email", message: "Email already in use" }
    ]);
  }
}

function assertUsernameAvailable(username: string, userId: string): void {
  const clash = db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(and(eq(profiles.username, username), ne(profiles.userId, userId)))
    .get();

  if (clash) {
    throw conflict("Username taken", [
      { field: "username", message: "Username already taken" }
    ]);
  }
}

function prepareProfileUpdate(
  current: Profile,
  userId: string,
  body: Pick<UpdateProfileBody, "username" | "bio" | "avatarMediaId">
): Partial<ProfileUpdate> {
  const update: Partial<ProfileUpdate> = {};

  if (body.username !== undefined) {
    const normalized = normalizeUsername(body.username);
    // The bootstrap profile may retain its reserved system-owned username.
    const username =
      normalized === current.username
        ? current.username
        : validateUsernameForAssignment(body.username);
    assertUsernameAvailable(username, userId);
    update.username = username;
  }

  if (body.bio !== undefined) update.bio = body.bio;

  if (body.avatarMediaId !== undefined) {
    if (
      body.avatarMediaId !== null &&
      !findOwnedMediaView(body.avatarMediaId, userId)
    ) {
      throw badRequest("Invalid avatar", [
        {
          field: "avatarMediaId",
          message: "Avatar media not found or not owned by you"
        }
      ]);
    }
    update.avatarMediaId = body.avatarMediaId;
  }

  return update;
}

function updateAccountRecord(
  tx: Transaction,
  userId: string,
  current: UserRow,
  update: AccountUpdate
): void {
  const values: Partial<UserRow> = {};

  if (update.name !== undefined) values.name = update.name;
  if (update.mustChangeCredentials !== undefined) {
    values.mustChangeCredentials = update.mustChangeCredentials;
  }
  if (update.email !== undefined) {
    const email = normalizeEmail(update.email);
    values.email = email;
    if (email !== normalizeEmail(current.email)) values.emailVerified = false;
  }

  if (Object.keys(values).length === 0) return;

  const updatedRows = tx
    .update(user)
    .set(values)
    .where(eq(user.id, userId))
    .returning({ id: user.id })
    .all();
  if (updatedRows.length !== 1) throw notFound("User vanished");
}

function updateProfileRecord(
  tx: Transaction,
  userId: string,
  update: Partial<ProfileUpdate>
): void {
  if (Object.keys(update).length === 0) return;

  const updatedRows = tx
    .update(profiles)
    .set(update)
    .where(eq(profiles.userId, userId))
    .returning({ userId: profiles.userId })
    .all();
  if (updatedRows.length !== 1) {
    throw new Error(`Profile invariant violated for user ${userId}`);
  }
}

function translateUniqueConstraint(error: unknown): never {
  if (error instanceof AppError) throw error;
  if (
    error instanceof SQLiteError &&
    error.code?.startsWith("SQLITE_CONSTRAINT")
  ) {
    if (error.message.includes("user.email")) {
      throw conflict("Email in use", [
        { field: "email", message: "Email already in use" }
      ]);
    }
    if (error.message.includes("profiles.username")) {
      throw conflict("Username taken", [
        { field: "username", message: "Username already taken" }
      ]);
    }
  }
  throw error;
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
    email: normalizeEmail(input.email),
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

  const username = validateUsernameForAssignment(body.username);
  const email = normalizeEmail(body.email);
  assertEmailAvailable(email, userId);
  assertUsernameAvailable(username, userId);

  try {
    db.transaction(tx => {
      updateAccountRecord(tx, userId, currentUser, {
        name: body.name,
        email,
        mustChangeCredentials: false
      });
      updateProfileRecord(tx, userId, {
        username,
        bio: body.bio ?? null
      });
    });
  } catch (error) {
    translateUniqueConstraint(error);
  }

  return fetchUser(userId);
}

// Update editable account/profile fields without changing onboarding state.
export function updateProfile(
  userId: string,
  body: UpdateProfileBody
): CurrentUser {
  const accountUpdate: AccountUpdate = {};

  const currentProfile = requireProfile(userId);
  const currentUser = db.select().from(user).where(eq(user.id, userId)).get();
  if (!currentUser) throw notFound("User vanished");

  if (body.name !== undefined) accountUpdate.name = body.name;

  if (body.email !== undefined) {
    const email = normalizeEmail(body.email);
    assertEmailAvailable(email, userId);
    accountUpdate.email = email;
  }

  const profileUpdate = prepareProfileUpdate(currentProfile, userId, body);

  if (
    Object.keys(accountUpdate).length === 0 &&
    Object.keys(profileUpdate).length === 0
  ) {
    return fetchUser(userId);
  }

  try {
    db.transaction(tx => {
      updateAccountRecord(tx, userId, currentUser, accountUpdate);
      updateProfileRecord(tx, userId, profileUpdate);
    });
  } catch (error) {
    translateUniqueConstraint(error);
  }

  return fetchUser(userId);
}

// Usernames are stored lowercase; missing usernames are 404.
export function getUserByUsername(rawUsername: string): PublicUser {
  const username = normalizeUsername(rawUsername);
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
    result.profile.avatarMediaId
      ? getMediaView(result.profile.avatarMediaId)
      : null
  );
}

export function getCurrentUser(userId: string): CurrentUser {
  return fetchUser(userId);
}
