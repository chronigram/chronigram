import { createAuthClient } from "better-auth/react";

import { apiBaseURL } from "@/frontend/lib/env";

// /api/auth/* is .mount()-ed on the backend, invisible to Eden — so we use the
// Better Auth client here, not Treaty. useSession() is reactive
// (nanostores-backed); no AuthContext needed.
const baseURL = apiBaseURL;

// Keep this client config local to avoid bundling bun:sqlite.
export const authClient = createAuthClient({ baseURL });

export const { useSession, signIn, signOut, changePassword } = authClient;
