import { isAPIError } from "better-auth/api";
import { and, asc, eq, isNull, like } from "drizzle-orm";

import {
  account,
  inviteTombstones,
  profiles,
  user,
  verification
} from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import { badRequest, conflict, notFound } from "@/backend/lib/errors";
import { getLogger } from "@/backend/lib/logger";
import type { Paginated } from "@/backend/lib/responses";
import { paginated } from "@/backend/lib/responses";
import {
  isOnboarded,
  markCredentialsUserSet,
  provisionUser
} from "@/backend/modules/users/service";
import { INVITE_TTL_MS } from "@/shared/invites";
import {
  PASSWORD_MAX_LENGTH_MESSAGE,
  PASSWORD_MIN_LENGTH_MESSAGE
} from "@/shared/users";

import {
  type AcceptInviteBody,
  type CreateInviteBody,
  type CreateInviteResult,
  type InvitePreview,
  type InviteTokenView,
  type PendingInvite,
  type RemoveInviteResult
} from "./model";

// An invite IS a pre-issued password-reset token: same security object
// ("bearer may set this user's password"), same single-use atomic consume and
// expiry mechanics in Better Auth's verification table. Real reset tokens can
// only exist for onboarded users once password-reset email ships, so the
// LIKE-scoped revocations below never touch them.
const RESET_PASSWORD_IDENTIFIER_PREFIX = "reset-password:";
const log = getLogger(["app", "invites"]);

export function hashInviteToken(token: string): string {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

function isInviteTombstoned(token: string): boolean {
  const tokenHash = hashInviteToken(token);
  const row = db
    .select({ tokenHash: inviteTombstones.tokenHash })
    .from(inviteTombstones)
    .where(eq(inviteTombstones.tokenHash, tokenHash))
    .get();
  return row !== undefined;
}

function recordInviteTombstone(token: string, userId: string): void {
  try {
    const tokenHash = hashInviteToken(token);
    db.insert(inviteTombstones)
      .values({
        tokenHash,
        userId
      })
      .run();
  } catch (error) {
    log.warn("failed to record invite tombstone", { userId, error });
  }
}

type UserRow = typeof user.$inferSelect;

// Accepts the admin plugin's createUser result too: its UserWithRole type
// omits the additionalFields columns, which this projection doesn't need.
function toInvitedUser(row: Pick<UserRow, "id" | "name" | "email">) {
  return { id: row.id, name: row.name, email: row.email };
}

function applyProfile(target: UserRow, input: CreateInviteBody): UserRow {
  const changes = {
    name: input.name,
    ...(input.role === undefined ? {} : { role: input.role })
  };
  db.update(user).set(changes).where(eq(user.id, target.id)).run();
  return { ...target, ...changes };
}

export function revokeInviteTokens(userId: string): void {
  db.delete(verification)
    .where(
      and(
        like(verification.identifier, `${RESET_PASSWORD_IDENTIFIER_PREFIX}%`),
        eq(verification.value, userId)
      )
    )
    .run();
}

function fetchUserWithUsername(
  userId: string
): { user: UserRow; username: string | null } | null {
  return (
    db
      .select({ user, username: profiles.username })
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(eq(user.id, userId))
      .get() ?? null
  );
}

function mintInviteToken(userId: string): InviteTokenView {
  revokeInviteTokens(userId);
  const token = crypto.randomUUID().replaceAll("-", "");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  db.insert(verification)
    .values({
      id: crypto.randomUUID(),
      identifier: `${RESET_PASSWORD_IDENTIFIER_PREFIX}${token}`,
      value: userId,
      expiresAt,
      createdAt: now,
      updatedAt: now
    })
    .run();
  return { token, expiresAt: expiresAt.toISOString() };
}

function findInviteToken(
  token: string
): { row: typeof verification.$inferSelect; user: UserRow } | null {
  const row = db
    .select()
    .from(verification)
    .where(
      eq(verification.identifier, `${RESET_PASSWORD_IDENTIFIER_PREFIX}${token}`)
    )
    .get();
  if (!row) return null;
  const target = db.select().from(user).where(eq(user.id, row.value)).get();
  if (!target) return null;
  return { row, user: target };
}

function hasCredentialAccount(userId: string): boolean {
  const row = db
    .select({ id: account.id })
    .from(account)
    .where(
      and(eq(account.userId, userId), eq(account.providerId, "credential"))
    )
    .get();
  return row !== undefined;
}

export async function createInvite(
  input: CreateInviteBody,
  headers: Headers
): Promise<CreateInviteResult> {
  const existing = db
    .select({ user, username: profiles.username })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.email, input.email))
    .get();

  if (existing) {
    if (
      !existing.user.mustChangeCredentials ||
      isOnboarded(existing.username)
    ) {
      throw conflict("Email in use", [
        { field: "email", message: "A member with this email already exists" }
      ]);
    }

    const reinvited = applyProfile(existing.user, input);

    if (input.password === undefined) {
      const invite = convertToLinkMode(existing.user);
      return { user: toInvitedUser(reinvited), invite };
    }

    revokeInviteTokens(existing.user.id);
    await auth.api.setUserPassword({
      body: { userId: existing.user.id, newPassword: input.password },
      headers
    });
    return { user: toInvitedUser(reinvited) };
  }

  const created = await provisionUser({
    email: input.email,
    name: input.name,
    ...(input.password === undefined ? {} : { password: input.password }),
    ...(input.role === undefined ? {} : { role: input.role }),
    authData: { mustChangeCredentials: true }
  });

  const invited = toInvitedUser(created.user);
  if (input.password !== undefined) {
    return { user: invited };
  }
  return { user: invited, invite: mintInviteToken(created.user.id) };
}

export function reissueInvite(userId: string): InviteTokenView {
  const found = fetchUserWithUsername(userId);
  if (!found) throw notFound("Member not found");
  const target = found.user;
  if (target.isBootstrap) {
    // Link conversion would delete the only credential; an expired token
    // then strands the account, whose row still blocks the admin123 reseed.
    throw conflict("The bootstrap admin can't be re-invited");
  }
  if (isOnboarded(found.username) || !target.mustChangeCredentials) {
    throw conflict("This member already completed setup");
  }
  return convertToLinkMode(target);
}

function convertToLinkMode(target: UserRow): InviteTokenView {
  if (!(target.hasUserSetCredentials ?? false)) {
    db.delete(account)
      .where(
        and(eq(account.userId, target.id), eq(account.providerId, "credential"))
      )
      .run();
  }
  return mintInviteToken(target.id);
}

// Cascades clear the rest; tokens carry no FK. Hard delete via Better Auth so lifecycle hooks run.
export async function removeInvite(
  userId: string
): Promise<RemoveInviteResult> {
  const found = fetchUserWithUsername(userId);
  if (!found) throw notFound("Member not found");
  const target = found.user;
  if (target.isBootstrap) {
    throw conflict("The bootstrap admin can't be removed");
  }
  if (isOnboarded(found.username) || !target.mustChangeCredentials) {
    throw conflict("This member already completed setup");
  }
  if (target.hasUserSetCredentials ?? false) {
    throw conflict("This member already set their password");
  }
  revokeInviteTokens(target.id);
  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteUser(target.id);
  return { userId: target.id };
}

export function listPendingInvites(): Paginated<PendingInvite> {
  const rows = db
    .select({ user, token: verification })
    .from(user)
    .leftJoin(
      verification,
      and(
        like(verification.identifier, `${RESET_PASSWORD_IDENTIFIER_PREFIX}%`),
        eq(verification.value, user.id)
      )
    )
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(
      and(
        eq(user.mustChangeCredentials, true),
        eq(user.isBootstrap, false),
        isNull(profiles.username)
      )
    )
    .orderBy(asc(user.createdAt))
    .all();

  const seen = new Set<string>();
  const items: PendingInvite[] = [];
  for (const row of rows) {
    if (seen.has(row.user.id)) continue;
    if (row.user.hasUserSetCredentials ?? false) continue;
    seen.add(row.user.id);
    items.push({
      userId: row.user.id,
      name: row.user.name,
      email: row.user.email,
      mode: hasCredentialAccount(row.user.id) ? "password" : "link",
      ...(row.token ? { expiresAt: row.token.expiresAt.toISOString() } : {})
    });
  }
  return paginated(items, { total: items.length });
}

export function verifyInvite(token: string): InvitePreview {
  const found = findInviteToken(token);
  if (found) {
    if (found.row.expiresAt.getTime() <= Date.now()) {
      throw notFound("Invite not found or expired");
    }
    if (!found.user.mustChangeCredentials) {
      // The member finished onboarding; a lingering link must not be a takeover
      // path to their account.
      revokeInviteTokens(found.user.id);
      throw conflict("This invite was already used");
    }
    return {
      name: found.user.name,
      email: found.user.email,
      expiresAt: found.row.expiresAt.toISOString()
    };
  }

  if (isInviteTombstoned(token)) {
    throw conflict("This invite was already used");
  }
  throw notFound("Invite not found or expired");
}

export async function acceptInvite(
  input: AcceptInviteBody
): Promise<{ email: string }> {
  const found = findInviteToken(input.token);
  if (found) {
    if (found.row.expiresAt.getTime() <= Date.now()) {
      throw notFound("Invite not found or expired");
    }
    if (!found.user.mustChangeCredentials) {
      revokeInviteTokens(found.user.id);
      throw conflict("This invite was already used");
    }
  } else {
    if (isInviteTombstoned(input.token)) {
      throw conflict("This invite was already used");
    }
    throw notFound("Invite not found or expired");
  }

  try {
    // Atomic single-use consume; creates the credential account (none exists
    // in link mode) or overwrites a temp one.
    await auth.api.resetPassword({
      body: { token: input.token, newPassword: input.newPassword }
    });
  } catch (error) {
    if (isAPIError(error)) {
      const code = error.body?.code;
      if (code === "INVALID_TOKEN") {
        if (isInviteTombstoned(input.token)) {
          throw conflict("This invite was already used");
        }
        throw notFound("Invite not found or expired");
      }
      if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
        throw badRequest("Invalid new password", [
          {
            field: "newPassword",
            message:
              code === "PASSWORD_TOO_SHORT"
                ? PASSWORD_MIN_LENGTH_MESSAGE
                : PASSWORD_MAX_LENGTH_MESSAGE
          }
        ]);
      }
    }
    throw error;
  }

  markCredentialsUserSet(found.user.id);
  recordInviteTombstone(input.token, found.user.id);
  return { email: found.user.email };
}
