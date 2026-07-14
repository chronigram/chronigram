import { Elysia, status, type ResolveHandler } from "elysia";

import { ErrorCode } from "@/shared/errors";

import { auth, type Session } from "./auth";
import { apiError } from "./responses";

// Returns null (not throw) on no/invalid cookie — don't "fix" the try/catch.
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

// `.mount` over `.all`: Elysia consumes the body to build context, so Better
// Auth's later request.json() would throw "Body already used".
// sign-up must register before .mount so the router shadows it with 403.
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

// `{ auth: true }`. The gate runs in `transform`, not `resolve`: `resolve`
// compiles to beforeHandle (after body validation), so unauthed+malformed got
// 422 — leaking validation rules. MacroToContext only types the handler from
// `resolve`, never `transform`, so transform does the work (gate + inject) and
// resolve re-surfaces it for the `({ session })` type. The casts are required
// because the macro types model neither.
export const authMacro = new Elysia({ name: "auth.macro" }).macro({
  auth: {
    transform: async ({ request }) => {
      const session = await resolveSession(request);
      if (!session) {
        return status(
          401,
          apiError(ErrorCode.UNAUTHORIZED, "Authentication required")
        ) as unknown as void;
      }
      return { session } as unknown as void;
    },
    resolve: (({ session }: { session: Session }): { session: Session } => ({
      session
    })) as unknown as ResolveHandler<any, any, { session: Session }>
  }
});
