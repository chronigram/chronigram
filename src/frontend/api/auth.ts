import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import type { auth } from "@/backend/lib/auth";
import { apiBaseURL } from "@/frontend/lib/env";
import { normalizeUserRole } from "@/shared/users";

const baseURL = apiBaseURL;

export const authClient = createAuthClient({
  baseURL,
  plugins: [inferAdditionalFields<typeof auth>()]
});

export const { useSession, signIn, signOut, changePassword } = authClient;

export function userIsAdmin(user?: { role?: string | null } | null): boolean {
  return normalizeUserRole(user?.role) === "admin";
}

type SessionAtomValue = {
  data: { user: { id: string } } | null;
  isPending: boolean;
};

export type SessionUserId = string | null | undefined;

const sessionAtom = authClient.$store.atoms.session as {
  get(): SessionAtomValue;
  subscribe(listener: (value: SessionAtomValue) => void): () => void;
};

function sessionUserId(value: SessionAtomValue): SessionUserId {
  if (value.isPending && value.data === null) return undefined;
  return value.data?.user.id ?? null;
}

export function getSessionUserId(): SessionUserId {
  return sessionUserId(sessionAtom.get());
}

export function subscribeSessionUserId(
  listener: (userId: SessionUserId) => void
): () => void {
  return sessionAtom.subscribe(value => listener(sessionUserId(value)));
}
