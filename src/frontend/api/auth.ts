import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { apiBaseURL } from "@/frontend/lib/env";

// /api/auth/* is .mount()-ed on the backend, invisible to Eden — so we use the
// Better Auth client here, not Treaty. useSession() is reactive
// (nanostores-backed); no AuthContext needed.
const baseURL = apiBaseURL;

// Keep profile fields out of the auth session; they come from /api/users.
// Keep this client config local to avoid bundling bun:sqlite.
export const authClient = createAuthClient({
  baseURL,
  plugins: [
    inferAdditionalFields({
      user: {
        mustChangeCredentials: { type: "boolean", required: false },
        isBootstrap: { type: "boolean", required: false }
      }
    })
  ]
});

export const { useSession, signIn, signOut, changePassword } = authClient;
