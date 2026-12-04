import { z } from "zod";

import { MediaSchema } from "@/backend/modules/media/model";
import { letterboxStyleSchema } from "@/shared/media";
import { normalizedEmailSchema } from "@/shared/users";

export const CurrentUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string().nullable(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: z.enum(["admin", "user"]),
  mustChangeCredentials: z.boolean(),
  // True while onboarding is incomplete AND the active credential was chosen
  // by someone else — setup must replace it before completing.
  requiresCredentialChange: z.boolean(),
  bio: z.string().nullable(),
  avatarMediaId: z.string().nullable(),
  avatar: MediaSchema.nullable(),
  letterboxStyle: letterboxStyleSchema,
  autoEmbedGifs: z.boolean()
});
export type CurrentUser = z.infer<typeof CurrentUserSchema>;

export const PublicUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string().nullable(),
  bio: z.string().nullable(),
  avatar: MediaSchema.nullable(),
  createdAt: z.string()
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const UserSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string().nullable(),
  avatar: MediaSchema.nullable()
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const ProvisionUserInputSchema = z
  .object({
    email: normalizedEmailSchema,
    name: z.string(),
    password: z.string().optional(),
    role: z
      .union([z.enum(["admin", "user"]), z.array(z.enum(["admin", "user"]))])
      .optional(),
    authData: z
      .object({
        mustChangeCredentials: z.boolean().optional(),
        isBootstrap: z.boolean().optional()
      })
      .optional()
  })
  .strict();
export type ProvisionUserInput = z.input<typeof ProvisionUserInputSchema>;
