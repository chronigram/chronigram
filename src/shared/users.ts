import { z } from "zod";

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

export const SetupProfileBodySchema = z
  .object({
    name: nameSchema,
    email: normalizedEmailSchema,
    username: usernameSchema,
    bio: bioSchema.optional()
  })
  .strict();

export const UpdateProfileBodySchema = z
  .object({
    name: nameSchema.optional(),
    email: normalizedEmailSchema.optional(),
    username: usernameSchema.optional(),
    bio: nullableBioSchema.optional(),
    avatarMediaId: nullableAvatarMediaIdSchema.optional()
  })
  .strict();

export type SetupProfileBodyInput = z.input<typeof SetupProfileBodySchema>;
export type SetupProfileBody = z.output<typeof SetupProfileBodySchema>;
export type UpdateProfileBodyInput = z.input<typeof UpdateProfileBodySchema>;
export type UpdateProfileBody = z.output<typeof UpdateProfileBodySchema>;
