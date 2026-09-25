import { Elysia } from "elysia";

import { authMacro, requireAdmin } from "@/backend/lib/auth-plugin";

import {
  MemberListSchema,
  MemberSchema,
  RemoveMemberResultSchema,
  ResetMemberPasswordBodySchema,
  UpdateMemberBodySchema
} from "./model";
import {
  listMembers,
  removeMember,
  resetMemberPassword,
  updateMemberRole
} from "./service";

// /api/members — the admin member-management surface:
//   GET    /api/members                        (admin)  full member directory
//   PATCH  /api/members/:userId                (admin)  change a member's role
//   POST   /api/members/:userId/reset-password (admin)  set a temp password
//   DELETE /api/members/:userId                (admin)  remove a member and cleanup their media
export const membersModule = new Elysia({ prefix: "/members" })
  .use(authMacro)
  .get(
    "/",
    ({ session, status }) => {
      requireAdmin(session);
      return status(200, listMembers());
    },
    {
      auth: true,
      response: { 200: MemberListSchema }
    }
  )
  .patch(
    "/:userId",
    ({ session, params, body, status }) => {
      requireAdmin(session);
      return status(200, updateMemberRole(params.userId, body));
    },
    {
      auth: true,
      body: UpdateMemberBodySchema,
      response: { 200: MemberSchema }
    }
  )
  .post(
    "/:userId/reset-password",
    async ({ session, params, body, request, status }) => {
      requireAdmin(session);
      return status(
        200,
        await resetMemberPassword(params.userId, body, request.headers)
      );
    },
    {
      auth: true,
      body: ResetMemberPasswordBodySchema,
      response: { 200: MemberSchema }
    }
  )
  // Deletion → hook → jobs table → worker:
  // Calls removeMember which delegates to Better Auth removeUser to guarantee the
  // databaseHooks.user.delete.before cleanup-enqueue hook fires.
  .delete(
    "/:userId",
    async ({ session, params, request, status }) => {
      requireAdmin(session);
      return status(
        200,
        await removeMember(params.userId, session.user.id, request.headers)
      );
    },
    {
      auth: true,
      response: { 200: RemoveMemberResultSchema }
    }
  );
