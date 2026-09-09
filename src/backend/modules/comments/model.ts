import { z } from "zod";

import { UserSummarySchema } from "@/backend/modules/users/model";
import { commentBodySchema } from "@/shared/comments";

import { MAX_PAGE_SIZE } from "./constants";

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

export const ListCommentsQuerySchema = z.object({
  post: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional()
});
export type ListCommentsQuery = z.infer<typeof ListCommentsQuerySchema>;
