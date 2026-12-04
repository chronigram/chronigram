import { z } from "zod";

import { letterboxStyleSchema } from "./media";

export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,29}$/;
export const USERNAME_MESSAGE =
  "Username must be 3–30 chars, start with a letter, and only use lowercase letters, digits, or underscore.";
export const EMAIL_MESSAGE = "A valid email is required.";

export const normalizedUsernameSchema = z.string().trim().toLowerCase();

export function normalizeUsername(raw: string): string {
  return normalizedUsernameSchema.parse(raw);
}

export const usernameSchema = normalizedUsernameSchema.pipe(
  z.string().regex(USERNAME_PATTERN, USERNAME_MESSAGE)
);

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email(EMAIL_MESSAGE));

export const nameSchema = z
  .string()
  .min(2, "Name must be at least 2 characters.")
  .max(100, "Name must be at most 100 characters.");
export const bioSchema = z
  .string()
  .max(500, "Bio must be at most 500 characters.");
export const nullableBioSchema = bioSchema.nullable();
export const avatarMediaIdSchema = z.string();
export const nullableAvatarMediaIdSchema = avatarMediaIdSchema.nullable();

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_MIN_LENGTH_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
export const PASSWORD_MAX_LENGTH_MESSAGE = `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`;

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE);

export const setupCredentialSchema = z.object({
  currentPassword: z.string(),
  newPassword: newPasswordSchema
});

export const SetupProfileBodySchema = z
  .object({
    name: nameSchema,
    email: normalizedEmailSchema,
    username: usernameSchema,
    bio: bioSchema.optional(),
    credential: setupCredentialSchema.optional()
  })
  .strict();

export const UpdateProfileBodySchema = z
  .object({
    name: nameSchema.optional(),
    email: normalizedEmailSchema.optional(),
    username: usernameSchema.optional(),
    bio: nullableBioSchema.optional(),
    avatarMediaId: nullableAvatarMediaIdSchema.optional(),
    letterboxStyle: letterboxStyleSchema.optional(),
    autoEmbedGifs: z.boolean().optional()
  })
  .strict();

export type SetupProfileBodyInput = z.input<typeof SetupProfileBodySchema>;
export type SetupProfileBody = z.output<typeof SetupProfileBodySchema>;
export type SetupCredential = z.output<typeof setupCredentialSchema>;
export type UpdateProfileBodyInput = z.input<typeof UpdateProfileBodySchema>;
export type UpdateProfileBody = z.output<typeof UpdateProfileBodySchema>;

export type UserRole = "admin" | "user";

export function normalizeUserRole(role?: string | null): UserRole {
  return role?.split(",").includes("admin") ? "admin" : "user";
}
