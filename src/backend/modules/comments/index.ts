import { Elysia } from "elysia";

import { authMacro, sessionIsAdmin } from "@/backend/lib/auth-plugin";
import { paginatedSchema } from "@/backend/lib/responses";

import {
  CommentSchema,
  CreateCommentBodySchema,
  DeleteCommentResultSchema,
  ListCommentsQuerySchema
} from "./model";
import { createComment, deleteComment, listComments } from "./service";

// /api/comments — the comment surface:
//   POST   /api/comments             → comment on a post
//   GET    /api/comments             → cursor-paginated comments for a post
//   DELETE /api/comments/:commentId  → delete a comment or reply
export const commentsModule = new Elysia({ prefix: "/comments" })
  .use(authMacro)
  .post(
    "/",
    ({ session, body, status }) =>
      status(201, createComment(session.user.id, body)),
    {
      auth: true,
      body: CreateCommentBodySchema,
      response: { 201: CommentSchema }
    }
  )
  .get(
    "/",
    ({ query }) =>
      listComments(query.post, {
        cursor: query.cursor,
        limit: query.limit
      }),
    {
      auth: true,
      query: ListCommentsQuerySchema,
      response: paginatedSchema(CommentSchema)
    }
  )
  .delete(
    "/:commentId",
    ({ session, params, status }) =>
      status(
        200,
        deleteComment(
          { id: session.user.id, isAdmin: sessionIsAdmin(session) },
          params.commentId
        )
      ),
    {
      auth: true,
      response: { 200: DeleteCommentResultSchema }
    }
  );
