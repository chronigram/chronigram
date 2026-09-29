import { z } from "zod";

import { paginationQuery } from "@/backend/lib/cursor";
import { MediaSchema } from "@/backend/modules/media/model";
import { ReactionSummarySchema } from "@/backend/modules/reactions/model";
import { UserSummarySchema } from "@/backend/modules/users/model";
import { letterboxStyleSchema } from "@/shared/media";
import {
  captionSchema,
  MAX_MEDIA_PER_POST,
  POST_MEDIA_MESSAGE
} from "@/shared/posts";

export const PostSchema = z.object({
  id: z.string(),
  caption: z.string(),
  createdAt: z.string(),
  letterboxStyle: letterboxStyleSchema,
  mediaCount: z.int(),
  cover: MediaSchema,
  reactions: z.array(ReactionSummarySchema)
});
export type PostView = z.infer<typeof PostSchema>;

export const PostDetailSchema = z.object({
  id: z.string(),
  caption: z.string(),
  createdAt: z.string(),
  letterboxStyle: letterboxStyleSchema,
  author: UserSummarySchema,
  media: z.array(MediaSchema),
  reactions: z.array(ReactionSummarySchema)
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

export const UpdatePostBodySchema = z
  .object({
    letterboxStyle: letterboxStyleSchema
  })
  .strict();
export type UpdatePostBody = z.infer<typeof UpdatePostBodySchema>;

export const ListPostsQuerySchema = paginationQuery().extend({
  author: z.string().min(1)
});
export type ListPostsQuery = z.infer<typeof ListPostsQuerySchema>;

export const TimelineItemSchema = PostSchema.extend({
  author: UserSummarySchema
});
export type TimelineItemView = z.infer<typeof TimelineItemSchema>;

export const TimelineQuerySchema = paginationQuery();
export type TimelineQuery = z.infer<typeof TimelineQuerySchema>;

export const DeletePostResultSchema = z.object({
  postId: z.string()
});
export type DeletePostResult = z.infer<typeof DeletePostResultSchema>;
