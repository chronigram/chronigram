import { z } from "zod";

import { paginationQuery } from "@/backend/lib/cursor";
import { ReactionSummarySchema } from "@/backend/modules/reactions/model";
import { UserSummarySchema } from "@/backend/modules/users/model";
import { commentBodySchema } from "@/shared/comments";

export const ReplySchema = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  deletedAt: z.string().nullable(),
  parentId: z.string().nullable(),
  replyToId: z.string().nullable(),
  author: UserSummarySchema,
  reactions: z.array(ReactionSummarySchema)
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
    body: commentBodySchema
  })
  .strict();
export type CreateCommentBody = z.infer<typeof CreateCommentBodySchema>;

export const ListCommentsQuerySchema = paginationQuery().extend({
  post: z.string().min(1)
});
export type ListCommentsQuery = z.infer<typeof ListCommentsQuerySchema>;

export const ListRepliesQuerySchema = paginationQuery().extend({
  parent: z.string().min(1)
});
export type ListRepliesQuery = z.infer<typeof ListRepliesQuerySchema>;

export const DeleteCommentResultSchema = z.object({
  commentId: z.string()
});
export type DeleteCommentResult = z.infer<typeof DeleteCommentResultSchema>;
