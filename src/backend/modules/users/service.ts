import { isAPIError } from "better-auth/api";
import { SQLiteError } from "bun:sqlite";
import { and, eq, inArray, ne } from "drizzle-orm";

import { profiles, user, type Profile } from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import { AppError, badRequest, conflict, notFound } from "@/backend/lib/errors";
import type { MediaView } from "@/backend/modules/media/model";
import {
  findOwnedMediaView,
  getMediaView,
  getMediaViews,
  retireUnreferencedMedia
} from "@/backend/modules/media/public";
import { BOOTSTRAP_ADMIN_USERNAME } from "@/shared/bootstrap";
import {
  normalizeUsername,
  normalizeUserRole,
  PASSWORD_MAX_LENGTH_MESSAGE,
  PASSWORD_MIN_LENGTH_MESSAGE,
  SetupProfileBodySchema,
  type SetupCredential,
  type SetupProfileBody,
  UpdateProfileBodySchema,
  type UpdateProfileBody,
  usernameSchema
} from "@/shared/users";

import { RESERVED_USERNAMES } from "./constants";
import {
  ProvisionUserInputSchema,
  type CurrentUser,
  type ProvisionUserInput,
  type PublicUser,
  type UserSummary
} from "./model";

type ProvisionedUser = Awaited<ReturnType<typeof auth.api.createUser>>;

type UserRow = typeof user.$inferSelect;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type AccountUpdate = {
  name?: string;
  email?: string;
  mustChangeCredentials?: boolean;
  hasUserSetCredentials?: boolean;
};
type ProfileUpdate = Pick<
  Profile,
  "username" | "bio" | "avatarMediaId" | "letterboxStyle" | "autoEmbedGifs"
>;

export function validateUsernameForAssignment(raw: string): string {
  const result = usernameSchema.safeParse(raw);
  if (!result.success) {
    throw badRequest("Invalid username", [
      {
        field: "username",
        message: result.error.issues[0]?.message ?? "Username is invalid"
      }
    ]);
  }
  const username = result.data;
  if (RESERVED_USERNAMES.has(username)) {
    throw conflict("Invalid username", [
      { field: "username", message: "Username is reserved" }
    ]);
  }
  return username;
}

function toCurrentUser(
  row: UserRow,
  profile: Profile,
  avatar?: MediaView | null
): CurrentUser {
  const mustChangeCredentials = row.mustChangeCredentials ?? false;
  return {
    id: row.id,
    name: row.name,
    username: profile.username,
    email: row.email,
    emailVerified: row.emailVerified,
    role: normalizeUserRole(row.role),
    mustChangeCredentials,
    requiresCredentialChange:
      mustChangeCredentials && !(row.hasUserSetCredentials ?? false),
    bio: profile.bio,
    avatarMediaId: profile.avatarMediaId,
    avatar: avatar ?? null,
    letterboxStyle: profile.letterboxStyle,
    autoEmbedGifs: profile.autoEmbedGifs
  };
}

function toPublicUser(
  row: UserRow,
  profile: Profile,
  avatar?: MediaView | null
): PublicUser {
  return {
    id: row.id,
    name: row.name,
    username: profile.username,
    bio: profile.bio,
    avatar: avatar ?? null,
    createdAt: row.createdAt.toISOString()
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
  const clash = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, email), ne(user.id, userId)))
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

// The bootstrap profile may retain its reserved system-owned username.
function resolveUsername(current: Profile, submitted: string): string {
  return current.username !== null &&
    normalizeUsername(submitted) === current.username
    ? current.username
    : validateUsernameForAssignment(submitted);
}

function prepareProfileUpdate(
  current: Profile,
  userId: string,
  body: Pick<
    UpdateProfileBody,
    "username" | "bio" | "avatarMediaId" | "letterboxStyle" | "autoEmbedGifs"
  >
): Partial<ProfileUpdate> {
  const update: Partial<ProfileUpdate> = {};

  if (body.username !== undefined) {
    const username = resolveUsername(current, body.username);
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

  if (body.letterboxStyle !== undefined) {
    update.letterboxStyle = body.letterboxStyle;
  }

  if (body.autoEmbedGifs !== undefined) {
    update.autoEmbedGifs = body.autoEmbedGifs;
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
  if (update.hasUserSetCredentials !== undefined) {
    values.hasUserSetCredentials = update.hasUserSetCredentials;
  }
  if (update.email !== undefined) {
    values.email = update.email;
    if (update.email !== current.email) values.emailVerified = false;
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
  const parsedInput = ProvisionUserInputSchema.parse(input);
  if (
    (options.bootstrap === true) !==
    (parsedInput.authData?.isBootstrap === true)
  ) {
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
    email: parsedInput.email,
    name: parsedInput.name,
    ...(parsedInput.password === undefined
      ? {}
      : { password: parsedInput.password }),
    ...(parsedInput.role === undefined ? {} : { role: parsedInput.role }),
    ...(parsedInput.authData === undefined
      ? {}
      : { data: parsedInput.authData })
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
    // Remove the auth user on profile failure via Better Auth.
    try {
      const ctx = await auth.$context;
      await ctx.internalAdapter.deleteUser(created.user.id);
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

export function isOnboarded(username: string | null): boolean {
  return username !== null;
}

// Flip hasUserSetCredentials as soon as the user chooses their own credential,
// outside any later transaction, so a failed profile write can't strand the
// retry on "replace a credential that was already replaced".
export function markCredentialsUserSet(userId: string): void {
  const updatedRows = db
    .update(user)
    .set({ hasUserSetCredentials: true })
    .where(eq(user.id, userId))
    .returning({ id: user.id })
    .all();
  if (updatedRows.length !== 1) throw notFound("User vanished");
}

function mapChangePasswordError(error: unknown): never {
  if (isAPIError(error)) {
    const code = error.body?.code;
    switch (code) {
      case "INVALID_PASSWORD":
        throw badRequest("Current password is incorrect", [
          { field: "currentPassword", message: "Current password is incorrect" }
        ]);
      case "PASSWORD_TOO_SHORT":
      case "PASSWORD_TOO_LONG":
        throw badRequest("Invalid new password", [
          {
            field: "newPassword",
            message:
              code === "PASSWORD_TOO_SHORT"
                ? PASSWORD_MIN_LENGTH_MESSAGE
                : PASSWORD_MAX_LENGTH_MESSAGE
          }
        ]);
      case "CREDENTIAL_ACCOUNT_NOT_FOUND":
        throw badRequest("No password is set on this account yet", [
          {
            field: "currentPassword",
            message: "No password is set on this account yet"
          }
        ]);
    }
  }
  throw error;
}

// Complete onboarding: replace a not-self-chosen credential (if any), then
// commit profile + clear mustChangeCredentials in one transaction. The
// credential step runs first and commits nothing on failure, so setup stays
// retriable; 409 remains "already completed" only.
export async function completeProfile(
  userId: string,
  body: SetupProfileBody,
  headers: Headers
): Promise<CurrentUser> {
  const parsedBody = SetupProfileBodySchema.parse(body);
  const currentProfile = requireProfile(userId);
  const currentUser = db.select().from(user).where(eq(user.id, userId)).get();
  if (!currentUser) throw notFound("User vanished");
  if (!currentUser.mustChangeCredentials) {
    throw conflict("Profile setup already completed");
  }
  const requiresCredentialChange =
    currentUser.mustChangeCredentials && !currentUser.hasUserSetCredentials;

  const username = resolveUsername(currentProfile, parsedBody.username);
  assertEmailAvailable(parsedBody.email, userId);
  assertUsernameAvailable(username, userId);

  if (requiresCredentialChange) {
    await replaceCredential(userId, parsedBody.credential, headers);
  } else if (parsedBody.credential !== undefined) {
    throw badRequest("Credentials are already set", [
      {
        field: "newPassword",
        message: "Your password is already set; nothing to change here"
      }
    ]);
  }

  try {
    db.transaction(tx => {
      updateAccountRecord(tx, userId, currentUser, {
        name: parsedBody.name,
        email: parsedBody.email,
        mustChangeCredentials: false
      });
      updateProfileRecord(tx, userId, {
        username,
        bio: parsedBody.bio ?? null
      });
    });
  } catch (error) {
    translateUniqueConstraint(error);
  }

  return fetchUser(userId);
}

async function replaceCredential(
  userId: string,
  credential: SetupCredential | undefined,
  headers: Headers
): Promise<void> {
  if (!credential) {
    throw badRequest("A new password is required to complete setup", [
      {
        field: "newPassword",
        message: "Choose a password to replace the one you were given"
      }
    ]);
  }
  // A credential the member didn't choose (bootstrap default, provisioned
  // temp password) must not survive onboarding by being re-entered.
  if (credential.newPassword === credential.currentPassword) {
    throw badRequest("New password must differ from the current password", [
      {
        field: "newPassword",
        message: "New password must differ from the current password"
      }
    ]);
  }
  try {
    await auth.api.changePassword({
      body: {
        currentPassword: credential.currentPassword,
        newPassword: credential.newPassword,
        revokeOtherSessions: false
      },
      headers
    });
  } catch (error) {
    mapChangePasswordError(error);
  }
  markCredentialsUserSet(userId);
}

// Update editable account/profile fields without changing onboarding state.
export function updateProfile(
  userId: string,
  body: UpdateProfileBody
): CurrentUser {
  const result = UpdateProfileBodySchema.safeParse(body);
  if (!result.success) {
    throw badRequest(
      "Invalid profile update",
      result.error.issues.map(issue => ({
        field: issue.path.join(".") || "root",
        message: issue.message
      }))
    );
  }
  const parsedBody = result.data;
  const accountUpdate: AccountUpdate = {};

  const currentProfile = requireProfile(userId);
  const currentUser = db.select().from(user).where(eq(user.id, userId)).get();
  if (!currentUser) throw notFound("User vanished");

  if (parsedBody.name !== undefined) accountUpdate.name = parsedBody.name;

  if (parsedBody.email !== undefined) {
    assertEmailAvailable(parsedBody.email, userId);
    accountUpdate.email = parsedBody.email;
  }

  const profileUpdate = prepareProfileUpdate(
    currentProfile,
    userId,
    parsedBody
  );

  const previousAvatarMediaId =
    parsedBody.avatarMediaId !== undefined &&
    parsedBody.avatarMediaId !== currentProfile.avatarMediaId
      ? currentProfile.avatarMediaId
      : null;

  if (
    Object.keys(accountUpdate).length === 0 &&
    Object.keys(profileUpdate).length === 0
  ) {
    return fetchUser(userId);
  }

  try {
    // PATCH /api/users → media/cleanup.ts enqueue → jobs table → media/cleanup.ts worker:
    db.transaction(tx => {
      updateAccountRecord(tx, userId, currentUser, accountUpdate);
      updateProfileRecord(tx, userId, profileUpdate);
      if (previousAvatarMediaId) {
        retireUnreferencedMedia(tx, previousAvatarMediaId);
      }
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

// Missing users are simply absent from the map. Callers decide how to handle that
export function getUserSummaries(userIds: string[]): Map<string, UserSummary> {
  const unique = [...new Set(userIds)];
  const rows: { user: UserRow; profile: Profile | null }[] = unique.length
    ? db
        .select({ user, profile: profiles })
        .from(user)
        .leftJoin(profiles, eq(profiles.userId, user.id))
        .where(inArray(user.id, unique))
        .all()
    : [];

  const avatarIds = rows
    .map(row => row.profile?.avatarMediaId)
    .filter((id): id is string => Boolean(id));
  const avatarById = getMediaViews(avatarIds);

  const summaries = new Map<string, UserSummary>();
  for (const row of rows) {
    const avatarId = row.profile?.avatarMediaId ?? null;
    summaries.set(row.user.id, {
      id: row.user.id,
      name: row.user.name,
      username: row.profile?.username ?? null,
      avatar: avatarId ? (avatarById.get(avatarId) ?? null) : null
    });
  }
  return summaries;
}
