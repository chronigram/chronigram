import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";

import { UserSchema, SetupProfileBody } from "./model";
import { completeProfile, toUser, type UserRow } from "./service";

// /api/users — the current user's self-service surface:
//   GET  /api/users        → current user's profile
//   POST /api/users/setup  → first-login onboarding (flips mustChangeCredentials)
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
  );
