import { z } from "zod";

import { MediaSchema } from "@/backend/modules/media/model";
import {
  captionSchema,
  MAX_MEDIA_PER_POST,
  POST_MEDIA_MESSAGE
} from "@/shared/posts";

import { MAX_PAGE_SIZE } from "./constants";

export const PostSchema = z.object({
  id: z.string(),
  caption: z.string(),
  createdAt: z.string(),
  mediaCount: z.int(),
  cover: MediaSchema
});
export type PostView = z.infer<typeof PostSchema>;

export const PostAuthorSchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string().nullable(),
  avatar: MediaSchema.nullable()
});
export type PostAuthor = z.infer<typeof PostAuthorSchema>;

export const PostDetailSchema = z.object({
  id: z.string(),
  caption: z.string(),
  createdAt: z.string(),
  author: PostAuthorSchema,
  media: z.array(MediaSchema)
});
export type PostDetailView = z.infer<typeof PostDetailSchema>;

export const GetPostParamsSchema = z
  .object({
    id: z.string().min(1)
  })
  .strict();
export type GetPostParams = z.infer<typeof GetPostParamsSchema>;

export const CreatePostBodySchema = z
  .object({
    caption: captionSchema,
    mediaIds: z
      .array(z.string())
      .min(1, POST_MEDIA_MESSAGE)
      .max(MAX_MEDIA_PER_POST, POST_MEDIA_MESSAGE)
      .refine(ids => new Set(ids).size === ids.length, {
        message: "Photos must be unique within a post"
      })
  })
  .strict();
export type CreatePostBody = z.infer<typeof CreatePostBodySchema>;

export const ListPostsQuerySchema = z.object({
  author: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional()
});
export type ListPostsQuery = z.infer<typeof ListPostsQuerySchema>;
