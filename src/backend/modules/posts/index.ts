import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { errorSchema, paginatedSchema } from "@/backend/lib/responses";

import {
  CreatePostBodySchema,
  GetPostParamsSchema,
  ListPostsQuerySchema,
  PostDetailSchema,
  PostSchema
} from "./model";
import { createPost, getPost, listPostsByAuthor } from "./service";

// /api/posts — the post surface:
//   POST /api/posts     → link owned uploads into a new post
//   GET  /api/posts     → cursor-paginated posts by author (profile grid)
//   GET  /api/posts/:id → full detail (media, author) for /p/:postId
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
    ({ query }) =>
      listPostsByAuthor(query.author, {
        cursor: query.cursor,
        limit: query.limit
      }),
    {
      auth: true,
      query: ListPostsQuerySchema,
      response: paginatedSchema(PostSchema)
    }
  )
  .get("/:id", ({ params }) => getPost(params.id), {
    auth: true,
    params: GetPostParamsSchema,
    response: {
      200: PostDetailSchema,
      404: errorSchema
    }
  });
