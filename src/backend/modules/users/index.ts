import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";

import { SetupProfileBody, UpdateProfileBody, UserSchema } from "./model";
import {
  completeProfile,
  getUserByUsername,
  toUser,
  updateProfile,
  type UserRow
} from "./service";

// /api/users — the user surface:
//   GET   /api/users             → current user's profile
//   POST  /api/users/setup       → first-login onboarding (flips mustChangeCredentials)
//   GET   /api/users/:username   → public profile lookup (auth-required)
//   PATCH /api/users             → edit the current user's profile
export const usersModule = new Elysia({ prefix: "/users" })
  .use(authMacro)
  .get("/", ({ session }) => toUser(session.user as UserRow), {
    auth: true,
    response: UserSchema
  })
  .post(
    "/setup",
    ({ session, body, status }) =>
      status(200, completeProfile(session.user.id, body)),
    {
      auth: true,
      body: SetupProfileBody,
      response: { 200: UserSchema }
    }
  )
  .get("/:username", ({ params }) => getUserByUsername(params.username), {
    auth: true,
    response: UserSchema
  })
  .patch(
    "/",
    ({ session, body, status }) =>
      status(200, updateProfile(session.user.id, body)),
    {
      auth: true,
      body: UpdateProfileBody,
      response: { 200: UserSchema }
    }
  );
