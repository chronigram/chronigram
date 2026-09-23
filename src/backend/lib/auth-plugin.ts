import { isAPIError } from "better-auth/api";
import { Elysia, status, type ResolveHandler } from "elysia";
import { z } from "zod";

import { createInvite } from "@/backend/modules/invites/service";
import { ErrorCode } from "@/shared/errors";
import { normalizedEmailSchema, normalizeUserRole } from "@/shared/users";

import { auth, type Session } from "./auth";
import { forbidden } from "./errors";
import { apiError } from "./responses";

const AdminCreateUserBodySchema = z
  .object({
    email: normalizedEmailSchema,
    password: z.string().optional(),
    name: z.string(),
    role: z.union([z.string(), z.array(z.string())]).optional()
  })
  .strict();

export function sessionIsAdmin(session: Session): boolean {
  return normalizeUserRole(session.user.role) === "admin";
}

export function requireAdmin(session: Session): void {
  if (!sessionIsAdmin(session)) {
    throw forbidden("Admin role required");
  }
}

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
// sign-up and the /admin/* catch-all must register before .mount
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
  // Keep Better Auth's public admin path, but route creation through the
  // application-owned provisioning flow so every user gets a profile row.
  .post(
    "/admin/create-user",
    async ({ request, body }) => {
      const session = await resolveSession(request);
      if (!session) {
        return status(
          401,
          apiError(ErrorCode.UNAUTHORIZED, "Authentication required")
        );
      }
      if (!sessionIsAdmin(session)) {
        return status(403, apiError(ErrorCode.FORBIDDEN, "Forbidden"));
      }

      const roles = body.role
        ? Array.isArray(body.role)
          ? body.role
          : [body.role]
        : [];
      if (roles.some(role => role !== "admin" && role !== "user")) {
        return status(
          400,
          apiError(ErrorCode.VALIDATION_FAILED, "Unsupported user role")
        );
      }

      try {
        return await createInvite(
          {
            name: body.name,
            email: body.email,
            ...(roles.length > 0 ? { role: roles[0] as "admin" | "user" } : {}),
            ...(body.password === undefined ? {} : { password: body.password })
          },
          request.headers
        );
      } catch (error) {
        if (!isAPIError(error)) throw error;
        return status(
          error.statusCode,
          error.body ?? { message: error.message }
        );
      }
    },
    { body: AdminCreateUserBodySchema }
  )
  // Every other Better Auth admin endpoint (set-role, ban-user, remove-user,
  // impersonate-user, …) bypasses the members module's guards — including the
  // bootstrap admin's immortality — so close the whole surface. Unconditional
  // 403, like the sign-up shadow: no session resolution for a dead surface.
  .all("/admin/*", ({ status }) =>
    status(
      403,
      apiError(
        ErrorCode.FORBIDDEN,
        "This surface is closed. Manage members via /api/members and /api/invites."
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
