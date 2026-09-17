import { z } from "zod";

import { paginatedSchema } from "@/backend/lib/responses";
import {
  nameSchema,
  normalizedEmailSchema,
  newPasswordSchema
} from "@/shared/users";

export const InviteRoleSchema = z.enum(["admin", "user"]);

export const CreateInviteBodySchema = z
  .object({
    name: nameSchema,
    email: normalizedEmailSchema,
    role: InviteRoleSchema.optional(),
    // Blank → link mode (no credential; single-use invite token)
    password: newPasswordSchema.optional()
  })
  .strict();
export type CreateInviteBody = z.infer<typeof CreateInviteBodySchema>;

export const InvitedUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string()
});
export type InvitedUser = z.infer<typeof InvitedUserSchema>;

export const InviteTokenSchema = z.object({
  token: z.string(),
  expiresAt: z.string()
});
export type InviteTokenView = z.infer<typeof InviteTokenSchema>;

export const CreateInviteResultSchema = z.object({
  user: InvitedUserSchema,
  // Present iff link mode.
  invite: InviteTokenSchema.optional()
});
export type CreateInviteResult = z.infer<typeof CreateInviteResultSchema>;

// Pending = mustChangeCredentials && !hasUserSetCredentials. Mode says how the
// admin chose to onboard them; a link-mode row without expiresAt means the
// token is gone (expired and cleaned up) and only a reissue will help.
export const PendingInviteSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  mode: z.enum(["link", "password"]),
  expiresAt: z.string().optional()
});
export type PendingInvite = z.infer<typeof PendingInviteSchema>;

export const PendingInviteListSchema = paginatedSchema(PendingInviteSchema);

export const VerifyInviteQuerySchema = z.object({
  token: z.string().min(1)
});
export type VerifyInviteQuery = z.infer<typeof VerifyInviteQuerySchema>;

export const InvitePreviewSchema = z.object({
  name: z.string(),
  email: z.string(),
  expiresAt: z.string()
});
export type InvitePreview = z.infer<typeof InvitePreviewSchema>;

export const AcceptInviteBodySchema = z
  .object({
    token: z.string().min(1),
    newPassword: newPasswordSchema
  })
  .strict();
export type AcceptInviteBody = z.infer<typeof AcceptInviteBodySchema>;

export const AcceptInviteResultSchema = z.object({
  email: z.string()
});

export const RemoveInviteResultSchema = z.object({
  userId: z.string()
});
export type RemoveInviteResult = z.infer<typeof RemoveInviteResultSchema>;
