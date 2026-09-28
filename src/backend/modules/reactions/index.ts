import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";

import {
  CreateReactionBodySchema,
  ListReactionGroupsQuerySchema,
  ReactionGroupsResultSchema,
  ReactionMutationResultSchema,
  RemoveReactionQuerySchema
} from "./model";
import { addReaction, listReactionGroups, removeReaction } from "./service";

export const reactionsModule = new Elysia({ prefix: "/reactions" })
  .use(authMacro)
  .post(
    "/",
    ({ session, body, status }) =>
      status(201, addReaction(session.user.id, body)),
    {
      auth: true,
      body: CreateReactionBodySchema,
      response: { 201: ReactionMutationResultSchema }
    }
  )
  .delete(
    "/",
    ({ session, query, status }) =>
      status(200, removeReaction(session.user.id, query)),
    {
      auth: true,
      query: RemoveReactionQuerySchema,
      response: { 200: ReactionMutationResultSchema }
    }
  )
  .get(
    "/",
    ({ query }) => listReactionGroups(query.targetType, query.targetId),
    {
      auth: true,
      query: ListReactionGroupsQuerySchema,
      response: { 200: ReactionGroupsResultSchema }
    }
  );
