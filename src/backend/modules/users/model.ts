import { t, type Static } from "elysia";

import { MediaSchema } from "@/backend/modules/media/model";

import { USERNAME_PATTERN } from "./constants";

export const CurrentUserSchema = t.Object({
  id: t.String(),
  name: t.String(),
  username: t.Union([t.String(), t.Null()]),
  email: t.String(),
  emailVerified: t.Boolean(),
  role: t.Union([t.Literal("admin"), t.Literal("user")]),
  mustChangeCredentials: t.Boolean(),
  bio: t.Union([t.String(), t.Null()]),
  avatarMediaId: t.Union([t.String(), t.Null()]),
  avatar: t.Union([MediaSchema, t.Null()])
});
export type CurrentUser = Static<typeof CurrentUserSchema>;

export const PublicUserSchema = t.Object({
  id: t.String(),
  name: t.String(),
  username: t.Union([t.String(), t.Null()]),
  bio: t.Union([t.String(), t.Null()]),
  avatar: t.Union([MediaSchema, t.Null()])
});
export type PublicUser = Static<typeof PublicUserSchema>;

// Password is changed via the built-in change-password endpoint.
export const SetupProfileBody = t.Object({
  name: t.String({ minLength: 2, maxLength: 100 }),
  email: t.String({ format: "email" }),
  username: t.String({ pattern: USERNAME_PATTERN }),
  bio: t.Optional(t.String({ maxLength: 500 }))
});
export type SetupProfileBody = Static<typeof SetupProfileBody>;

export const UpdateProfileBody = t.Object({
  name: t.Optional(t.String({ minLength: 2, maxLength: 100 })),
  email: t.Optional(t.String({ format: "email" })),
  username: t.Optional(t.String({ pattern: USERNAME_PATTERN })),
  bio: t.Optional(t.Union([t.String({ maxLength: 500 }), t.Null()])),
  avatarMediaId: t.Optional(t.Union([t.String(), t.Null()]))
});
export type UpdateProfileBody = Static<typeof UpdateProfileBody>;
