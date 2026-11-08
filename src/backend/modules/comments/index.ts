import { Elysia } from "elysia";

import { authMacro, sessionIsAdmin } from "@/backend/lib/auth-plugin";
import { paginatedSchema } from "@/backend/lib/responses";

import {
  CommentSchema,
  CreateCommentBodySchema,
  DeleteCommentResultSchema,
  ListCommentsQuerySchema,
  ListRepliesQuerySchema,
  ReplySchema
} from "./model";
import {
  createComment,
  deleteComment,
  listComments,
  listReplies
} from "./service";

// /api/comments — the comment surface:
//   POST   /api/comments             → comment on a post
//   GET    /api/comments             → cursor-paginated comments for a post (newest first; ?order=asc for oldest first)
//   GET    /api/comments/replies     → cursor-paginated replies for a thread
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
    ({ session, query }) =>
      listComments(
        query.post,
        {
          cursor: query.cursor,
          limit: query.limit,
          order: query.order
        },
        session.user.id
      ),
    {
      auth: true,
      query: ListCommentsQuerySchema,
      response: paginatedSchema(CommentSchema)
    }
  )
  .get(
    "/replies",
    ({ session, query }) =>
      listReplies(
        query.parent,
        {
          cursor: query.cursor,
          limit: query.limit
        },
        session.user.id
      ),
    {
      auth: true,
      query: ListRepliesQuerySchema,
      response: paginatedSchema(ReplySchema)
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
