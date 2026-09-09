import { z } from "zod";

import { paginationQuery } from "@/backend/lib/cursor";
import { UserSummarySchema } from "@/backend/modules/users/model";
import { commentBodySchema } from "@/shared/comments";

export const CommentSchema = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  author: UserSummarySchema
});
export type CommentView = z.infer<typeof CommentSchema>;

export const CreateCommentBodySchema = z
  .object({
    postId: z.string().min(1),
    body: commentBodySchema
  })
  .strict();
export type CreateCommentBody = z.infer<typeof CreateCommentBodySchema>;

export const ListCommentsQuerySchema = paginationQuery().extend({
  post: z.string().min(1)
});
export type ListCommentsQuery = z.infer<typeof ListCommentsQuerySchema>;
