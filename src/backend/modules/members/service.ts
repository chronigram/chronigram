import { isAPIError } from "better-auth/api";
import { asc, eq } from "drizzle-orm";

import { profiles, user } from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import {
  badRequest,
  conflict,
  forbidden,
  notFound
} from "@/backend/lib/errors";
import type { Paginated } from "@/backend/lib/responses";
import { paginated } from "@/backend/lib/responses";
import { revokeInviteTokens } from "@/backend/modules/invites/service";
import { isOnboarded } from "@/backend/modules/users/service";
import {
  normalizeUserRole,
  PASSWORD_MAX_LENGTH_MESSAGE,
  PASSWORD_MIN_LENGTH_MESSAGE
} from "@/shared/users";

import type {
  Member,
  MemberRole,
  MemberStatus,
  RemoveMemberResult,
  ResetMemberPasswordBody,
  UpdateMemberBody
} from "./model";

type UserRow = typeof user.$inferSelect;
type MemberRow = { user: UserRow; username: string | null };

function memberRole(row: Pick<UserRow, "role">): MemberRole {
  return normalizeUserRole(row.role);
}

function memberStatus(
  row: Pick<UserRow, "mustChangeCredentials">,
  username: string | null
): MemberStatus {
  if (!(row.mustChangeCredentials ?? false)) return "active";
  return isOnboarded(username) ? "reset_pending" : "pending";
}

function fetchMemberRow(userId: string): MemberRow {
  const row = db
    .select({ user, username: profiles.username })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.id, userId))
    .get();
  if (!row) throw notFound("Member not found");
  return row;
}

function toMember(row: MemberRow): Member {
  return {
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    username: row.username,
    role: memberRole(row.user),
    status: memberStatus(row.user, row.username),
    isBootstrap: row.user.isBootstrap ?? false,
    createdAt: row.user.createdAt.toISOString()
  };
}

function countOtherAdmins(excludeUserId: string): number {
  const rows = db
    .select({
      id: user.id,
      role: user.role,
      mustChangeCredentials: user.mustChangeCredentials,
      username: profiles.username
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .all();
  return rows.filter(
    row =>
      row.id !== excludeUserId &&
      normalizeUserRole(row.role) === "admin" &&
      memberStatus(row, row.username) !== "pending"
  ).length;
}

export function listMembers(): Paginated<Member> {
  const rows = db
    .select({ user, username: profiles.username })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .orderBy(asc(user.createdAt))
    .all();

  const items = rows.map(toMember);
  return paginated(items, { total: items.length });
}

export function updateMemberRole(
  userId: string,
  input: UpdateMemberBody
): Member {
  const target = fetchMemberRow(userId);
  if (target.user.isBootstrap) {
    throw conflict("The bootstrap admin's role can't be changed");
  }
  if (memberStatus(target.user, target.username) === "pending") {
    throw conflict(
      "This member hasn't finished setup — set their role when inviting instead"
    );
  }

  const currentRole = memberRole(target.user);
  if (currentRole === input.role) {
    return toMember(target);
  }
  if (currentRole === "admin" && countOtherAdmins(target.user.id) === 0) {
    throw conflict("This instance needs at least one admin");
  }

  db.update(user).set({ role: input.role }).where(eq(user.id, userId)).run();
  return toMember(fetchMemberRow(userId));
}

export async function resetMemberPassword(
  userId: string,
  input: ResetMemberPasswordBody,
  headers: Headers
): Promise<Member> {
  const target = fetchMemberRow(userId);
  if (target.user.isBootstrap) {
    throw conflict("The bootstrap admin's password can't be reset here");
  }
  if (memberStatus(target.user, target.username) === "pending") {
    throw conflict(
      "This member hasn't finished setup — resend their invite instead"
    );
  }

  revokeInviteTokens(userId);
  try {
    await auth.api.setUserPassword({
      body: { userId, newPassword: input.password },
      headers
    });
  } catch (error) {
    if (isAPIError(error)) {
      const code = error.body?.code;
      if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
        throw badRequest("Invalid password", [
          {
            field: "password",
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

  db.update(user)
    .set({ mustChangeCredentials: true, hasUserSetCredentials: false })
    .where(eq(user.id, userId))
    .run();

  return toMember(fetchMemberRow(userId));
}

// Deletion → hook → jobs table → worker:
// Calls Better Auth removeUser to guarantee the databaseHooks.user.delete.before
// cleanup-enqueue hook fires and enqueues media cleanup jobs before SQLite cascade deletes.
export async function removeMember(
  userId: string,
  actorId: string,
  headers: Headers
): Promise<RemoveMemberResult> {
  const target = fetchMemberRow(userId);
  if (target.user.isBootstrap) {
    throw forbidden("The bootstrap admin cannot be removed");
  }
  if (userId === actorId) {
    throw badRequest("You cannot remove yourself");
  }

  await auth.api.removeUser({
    body: { userId },
    headers
  });

  return { userId };
}
