import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { errorSchema, paginatedSchema } from "@/backend/lib/responses";

import {
  CreatePostBodySchema,
  DeletePostResultSchema,
  GetPostParamsSchema,
  ListPostsQuerySchema,
  PostDetailSchema,
  PostSchema,
  TimelineItemSchema,
  TimelineQuerySchema,
  UpdatePostBodySchema
} from "./model";
import {
  createPost,
  deletePost,
  getPost,
  listPostsByAuthor,
  listTimeline,
  updatePostLetterbox
} from "./service";

// /api/posts — the post surface:
//   POST   /api/posts          → link owned uploads into a new post
//   GET    /api/posts          → cursor-paginated posts by author (profile grid)
//   GET    /api/posts/timeline → cursor-paginated all-member feed (home)
//   GET    /api/posts/:id      → full detail (media, author) for /p/:postId
//   PATCH  /api/posts/:id      → update post letterbox style
//   DELETE /api/posts/:id      → delete post and retire unreferenced media
export const postsModule = new Elysia({ prefix: "/posts" })
  .use(authMacro)
  .post(
    "/",
    ({ session, body, status }) =>
      status(201, createPost(session.user.id, body)),
    {
      auth: true,
      body: CreatePostBodySchema,
      response: { 201: PostSchema }
    }
  )
  .get(
    "/",
    ({ session, query }) =>
      listPostsByAuthor(
        query.author,
        {
          cursor: query.cursor,
          limit: query.limit
        },
        session.user.id
      ),
    {
      auth: true,
      query: ListPostsQuerySchema,
      response: paginatedSchema(PostSchema)
    }
  )
  .get(
    "/timeline",
    ({ session, query }) =>
      listTimeline(
        { cursor: query.cursor, limit: query.limit },
        session.user.id
      ),
    {
      auth: true,
      query: TimelineQuerySchema,
      response: paginatedSchema(TimelineItemSchema)
    }
  )
  .get("/:id", ({ session, params }) => getPost(params.id, session.user.id), {
    auth: true,
    params: GetPostParamsSchema,
    response: {
      200: PostDetailSchema,
      404: errorSchema
    }
  })
  .patch(
    "/:id",
    ({ session, params, body, status }) =>
      status(200, updatePostLetterbox(session.user.id, params.id, body)),
    {
      auth: true,
      params: GetPostParamsSchema,
      body: UpdatePostBodySchema,
      response: { 200: PostSchema }
    }
  )
  .delete(
    "/:id",
    ({ session, params, status }) =>
      status(200, deletePost(session.user.id, params.id)),
    {
      auth: true,
      params: GetPostParamsSchema,
      response: { 200: DeletePostResultSchema }
    }
  );
