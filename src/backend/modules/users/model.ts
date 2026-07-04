import { t, type Static } from "elysia";

export const UserSchema = t.Object({
  id: t.String(),
  name: t.String(),
  email: t.String(),
  emailVerified: t.Boolean(),
  role: t.Union([t.Literal("admin"), t.Literal("user")]),
  mustChangeCredentials: t.Boolean(),
  bio: t.Union([t.String(), t.Null()]),
  avatarMediaId: t.Union([t.String(), t.Null()])
});
export type User = Static<typeof UserSchema>;

// Password is changed separately via the built-in change-password endpoint
export const SetupProfileBody = t.Object({
  name: t.String({ minLength: 2, maxLength: 100 }),
  email: t.String({ format: "email" }),
  bio: t.Optional(t.String({ maxLength: 500 }))
});
export type SetupProfileBody = Static<typeof SetupProfileBody>;
