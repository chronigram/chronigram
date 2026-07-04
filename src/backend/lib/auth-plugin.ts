import { Elysia } from "elysia";

import { ErrorCode } from "@/shared/errors";

import { auth, type Session } from "./auth";
import { apiError } from "./responses";

// Returns null on no/invalid cookie rather than throwing, so callers can turn
// that into a clean 401. Don't "fix" the try/catch to throw.
export async function resolveSession(
  request: Request
): Promise<Session | null> {
  const cookieHeader = request.headers.get("cookie") ?? "";
  try {
    const session = await auth.api.getSession({
      headers: new Headers({ cookie: cookieHeader })
    });
    return session ?? null;
  } catch {
    return null;
  }
}

// /api/auth/* — Better Auth's HTTP handler is mounted via `.mount`, which hands
// it the raw Request untouched. Do NOT switch to `.all('/*', ({ request }) =>
// auth.handler(request))`: Elysia reads the body to build context, so by the
// time Better Auth calls request.json() it throws "Body already used".
//
// Closed registration: the `/sign-up/*` route is registered FIRST, so the
// router matches it before the mount and returns 403. This is preferred over a
// `user.create.before` DB hook — that fires identically for public sign-up and
// admin createUser and would also block the invite path. Route-shadowing leaves
// /api/auth/admin/* untouched.
export const authPlugin = new Elysia({ name: "auth", prefix: "/auth" })
  .all("/sign-up/*", ({ status }) =>
    status(
      403,
      apiError(
        ErrorCode.FORBIDDEN,
        "Registration is closed. Ask an admin to provision your account."
      )
    )
  )
  .mount(auth.handler);

// Opt into auth on any route via `{ auth: true }`. Resolves the session off
// the request cookie; 401s with our error contract when absent, otherwise
// exposes `session` to the handler.
export const authMacro = new Elysia({ name: "auth.macro" }).macro({
  auth: {
    async resolve({ status, request }) {
      const session = await resolveSession(request);
      if (!session) {
        return status(
          401,
          apiError(ErrorCode.UNAUTHORIZED, "Authentication required")
        );
      }
      return { session };
    }
  }
});
