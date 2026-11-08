import { z } from "zod";

import { paginationQuery } from "@/backend/lib/cursor";
import { MediaSchema } from "@/backend/modules/media/model";
import { ReactionSummarySchema } from "@/backend/modules/reactions/model";
import { UserSummarySchema } from "@/backend/modules/users/model";
import { COMMENT_MESSAGE, MAX_COMMENT_LENGTH } from "@/shared/comments";

export const ReplySchema = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  deletedAt: z.string().nullable(),
  parentId: z.string().nullable(),
  replyToId: z.string().nullable(),
  author: UserSummarySchema,
  reactions: z.array(ReactionSummarySchema),
  media: MediaSchema.nullable()
});
export type ReplyView = z.infer<typeof ReplySchema>;

export const CommentSchema = ReplySchema.extend({
  replyCount: z.number()
});
export type CommentView = z.infer<typeof CommentSchema>;

export const CreateCommentBodySchema = z
  .object({
    postId: z.string().min(1),
    parentId: z.string().min(1).optional(),
    body: z.string().trim().max(MAX_COMMENT_LENGTH, COMMENT_MESSAGE).optional(),
    mediaId: z.string().min(1).optional()
  })
  .strict()
  .refine(
    data => Boolean((data.body && data.body.trim().length > 0) || data.mediaId),
    {
      message: "Comment must have either text or an image",
      path: ["body"]
    }
  );
export type CreateCommentBody = z.infer<typeof CreateCommentBodySchema>;

export const ListCommentsQuerySchema = paginationQuery().extend({
  post: z.string().min(1),
  order: z.enum(["asc", "desc"]).optional()
});
export type ListCommentsQuery = z.infer<typeof ListCommentsQuerySchema>;
export type CommentOrder = NonNullable<ListCommentsQuery["order"]>;

export const ListRepliesQuerySchema = paginationQuery().extend({
  parent: z.string().min(1)
});
export type ListRepliesQuery = z.infer<typeof ListRepliesQuerySchema>;

export const DeleteCommentResultSchema = z.object({
  commentId: z.string()
});
export type DeleteCommentResult = z.infer<typeof DeleteCommentResultSchema>;
