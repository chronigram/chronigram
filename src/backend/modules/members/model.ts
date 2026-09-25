import { z } from "zod";

import { paginatedSchema } from "@/backend/lib/responses";
import { newPasswordSchema } from "@/shared/users";

export const MemberRoleSchema = z.enum(["admin", "user"]);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

export const MemberStatusSchema = z.enum([
  "active",
  "pending",
  "reset_pending"
]);
export type MemberStatus = z.infer<typeof MemberStatusSchema>;

export const MemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  username: z.string().nullable(),
  role: MemberRoleSchema,
  status: MemberStatusSchema,
  isBootstrap: z.boolean(),
  createdAt: z.string()
});
export type Member = z.infer<typeof MemberSchema>;

export const MemberListSchema = paginatedSchema(MemberSchema);

export const UpdateMemberBodySchema = z
  .object({
    role: MemberRoleSchema
  })
  .strict();
export type UpdateMemberBody = z.infer<typeof UpdateMemberBodySchema>;

export const ResetMemberPasswordBodySchema = z
  .object({
    password: newPasswordSchema
  })
  .strict();
export type ResetMemberPasswordBody = z.infer<
  typeof ResetMemberPasswordBodySchema
>;

export const RemoveMemberResultSchema = z.object({
  userId: z.string()
});
export type RemoveMemberResult = z.infer<typeof RemoveMemberResultSchema>;
