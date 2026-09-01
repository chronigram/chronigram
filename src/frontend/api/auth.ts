import { createAuthClient } from "better-auth/react";

import { apiBaseURL } from "@/frontend/lib/env";

// /api/auth/* is .mount()-ed on the backend, invisible to Eden — so we use the
// Better Auth client here, not Treaty. useSession() is reactive
// (nanostores-backed); no AuthContext needed.
const baseURL = apiBaseURL;

// Keep this client config local to avoid bundling bun:sqlite.
export const authClient = createAuthClient({ baseURL });

export const { useSession, signIn, signOut, changePassword } = authClient;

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
