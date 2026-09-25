import { Elysia } from "elysia";

import { authMacro, requireAdmin } from "@/backend/lib/auth-plugin";

import {
  AcceptInviteBodySchema,
  AcceptInviteResultSchema,
  CreateInviteBodySchema,
  CreateInviteResultSchema,
  InvitePreviewSchema,
  InviteTokenSchema,
  PendingInviteListSchema,
  RemoveInviteResultSchema,
  VerifyInviteQuerySchema
} from "./model";
import {
  acceptInvite,
  createInvite,
  listPendingInvites,
  reissueInvite,
  removeInvite,
  verifyInvite
} from "./service";

// /api/invites — member provisioning:
//   POST   /api/invites                  (admin)  provision or re-invite (dual-mode)
//   GET    /api/invites                  (admin)  pending members
//   POST   /api/invites/:userId/reissue  (admin)  convert (back) to link mode
//   DELETE /api/invites/:userId          (admin)  remove a pending member
//   GET    /api/invites/verify           (public) peek for the accept page
//   POST   /api/invites/accept           (public) consume token + set password
export const invitesModule = new Elysia({ prefix: "/invites" })
  .use(authMacro)
  .post(
    "/",
    async ({ session, body, request, status }) => {
      requireAdmin(session);
      return status(200, await createInvite(body, request.headers));
    },
    {
      auth: true,
      body: CreateInviteBodySchema,
      response: { 200: CreateInviteResultSchema }
    }
  )
  .get(
    "/",
    ({ session, status }) => {
      requireAdmin(session);
      return status(200, listPendingInvites());
    },
    {
      auth: true,
      response: { 200: PendingInviteListSchema }
    }
  )
  .post(
    "/:userId/reissue",
    ({ session, params, status }) => {
      requireAdmin(session);
      return status(200, reissueInvite(params.userId));
    },
    {
      auth: true,
      response: { 200: InviteTokenSchema }
    }
  )
  .delete(
    "/:userId",
    async ({ session, params, status }) => {
      requireAdmin(session);
      return status(200, await removeInvite(params.userId));
    },
    {
      auth: true,
      response: { 200: RemoveInviteResultSchema }
    }
  )
  .get(
    "/verify",
    ({ query, status }) => status(200, verifyInvite(query.token)),
    {
      query: VerifyInviteQuerySchema,
      response: { 200: InvitePreviewSchema }
    }
  )
  .post(
    "/accept",
    async ({ body, status }) => status(200, await acceptInvite(body)),
    {
      body: AcceptInviteBodySchema,
      response: { 200: AcceptInviteResultSchema }
    }
  );
