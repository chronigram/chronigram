import { z } from "zod";

import { UserSummarySchema } from "@/backend/modules/users/model";
import { reactionEmojiSchema } from "@/shared/reactions";

export const targetTypeSchema = z.enum(["post", "comment"]);
export type TargetType = z.infer<typeof targetTypeSchema>;

export const CreateReactionBodySchema = z
  .object({
    targetType: targetTypeSchema,
    targetId: z.string().min(1),
    emoji: reactionEmojiSchema
  })
  .strict();
export type CreateReactionBody = z.infer<typeof CreateReactionBodySchema>;

export const RemoveReactionQuerySchema = z
  .object({
    targetType: targetTypeSchema,
    targetId: z.string().min(1),
    emoji: reactionEmojiSchema
  })
  .strict();
export type RemoveReactionQuery = z.infer<typeof RemoveReactionQuerySchema>;

export const ListReactionGroupsQuerySchema = z
  .object({
    targetType: targetTypeSchema,
    targetId: z.string().min(1)
  })
  .strict();
export type ListReactionGroupsQuery = z.infer<
  typeof ListReactionGroupsQuerySchema
>;

export const ReactionSummarySchema = z.object({
  emoji: reactionEmojiSchema,
  count: z.int(),
  reactedByViewer: z.boolean()
});
export type ReactionSummary = z.infer<typeof ReactionSummarySchema>;

export const ReactionMutationResultSchema = z.object({
  targetType: targetTypeSchema,
  targetId: z.string(),
  reactions: z.array(ReactionSummarySchema)
});
export type ReactionMutationResult = z.infer<
  typeof ReactionMutationResultSchema
>;

export const ReactionGroupSchema = z.object({
  emoji: reactionEmojiSchema,
  count: z.int(),
  users: z.array(UserSummarySchema)
});
export type ReactionGroup = z.infer<typeof ReactionGroupSchema>;

export const ReactionGroupsResultSchema = z.object({
  targetType: targetTypeSchema,
  targetId: z.string(),
  groups: z.array(ReactionGroupSchema)
});
export type ReactionGroupsResult = z.infer<typeof ReactionGroupsResultSchema>;
