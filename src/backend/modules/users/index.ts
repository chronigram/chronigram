import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import {
  SetupProfileBodySchema,
  UpdateProfileBodySchema
} from "@/shared/users";

import { CurrentUserSchema, PublicUserSchema } from "./model";
import {
  completeProfile,
  getCurrentUser,
  getUserByUsername,
  updateProfile
} from "./service";

// /api/users — the user surface:
//   GET   /api/users             → current user's profile
//   POST  /api/users/setup       → first-login onboarding (flips mustChangeCredentials)
//   GET   /api/users/:username   → public profile lookup (auth-required)
//   PATCH /api/users             → edit the current user's profile
export const usersModule = new Elysia({ prefix: "/users" })
  .use(authMacro)
  .get("/", ({ session }) => getCurrentUser(session.user.id), {
    auth: true,
    response: CurrentUserSchema
  })
  .post(
    "/setup",
    ({ session, body, status }) =>
      status(200, completeProfile(session.user.id, body)),
    {
      auth: true,
      body: SetupProfileBodySchema,
      response: { 200: CurrentUserSchema }
    }
  )
  .get("/:username", ({ params }) => getUserByUsername(params.username), {
    auth: true,
    response: PublicUserSchema
  })
  .patch(
    "/",
    ({ session, body, status }) =>
      status(200, updateProfile(session.user.id, body)),
    {
      auth: true,
      body: UpdateProfileBodySchema,
      response: { 200: CurrentUserSchema }
    }
  );
