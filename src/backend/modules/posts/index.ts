import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { paginatedSchema } from "@/backend/lib/responses";

import {
  CreatePostBodySchema,
  ListPostsQuerySchema,
  PostSchema
} from "./model";
import { createPost, listPostsByAuthor } from "./service";

// /api/posts — the post surface:
//   POST /api/posts  → link owned uploads into a new post
//   GET  /api/posts  → cursor-paginated posts by author (profile grid)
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
  );
