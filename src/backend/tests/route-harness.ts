import { eq } from "drizzle-orm";

import { profiles, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { provisionUser } from "@/backend/modules/users/service";
import { app } from "@/backend/server";
import { uniqueUsername } from "@/backend/tests/helpers";

export type RouteUser = {
  id: string;
  email: string;
  username: string;
  cookie: string;
};

const routeUserIds = new Set<string>();

export async function createRouteUser(): Promise<RouteUser> {
  const username = uniqueUsername();
  const email = `${username}@example.test`;
  const password = "route-password-123";
  const created = await provisionUser({
    email,
    password,
    name: "Route Test User",
    role: "user"
  });
  const id = created.user.id;
  routeUserIds.add(id);

  db.update(profiles).set({ username }).where(eq(profiles.userId, id)).run();

  return {
    id,
    email,
    username,
    cookie: await signIn(email, password)
  };
}

export function trackRouteUser(id: string): void {
  routeUserIds.add(id);
}

export function cleanupRouteUsers(): void {
  for (const id of routeUserIds) {
    db.delete(user).where(eq(user.id, id)).run();
  }
  routeUserIds.clear();
}

export function routeRequest(
  path: string,
  init?: RequestInit
): Promise<Response> {
  return app.handle(new Request(`http://localhost${path}`, init));
}

export async function signIn(email: string, password: string): Promise<string> {
  const response = await routeRequest("/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000"
    },
    body: JSON.stringify({ email, password })
  });
  if (!response.ok) {
    throw new Error(`Test sign-in failed with status ${response.status}`);
  }

  const sessionCookie = response.headers
    .getSetCookie()
    .find(value => value.startsWith("better-auth.session_token="));
  if (!sessionCookie) throw new Error("Test sign-in did not set a session");
  return sessionCookie.split(";", 1)[0]!;
}
