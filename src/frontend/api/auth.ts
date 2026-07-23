import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { apiBaseURL } from "@/frontend/lib/env";

// /api/auth/* is .mount()-ed on the backend, invisible to Eden — so we use the
// Better Auth client here, not Treaty. useSession() is reactive
// (nanostores-backed); no AuthContext needed.
const baseURL = apiBaseURL;

// knows about mustChangeCredentials / isBootstrap (drives the auth gate).
// Duplicated rather than imported to avoid pulling bun:sqlite into the browser
// bundle.
export const authClient = createAuthClient({
  baseURL,
  plugins: [
    inferAdditionalFields({
      user: {
        mustChangeCredentials: { type: "boolean", required: false },
        isBootstrap: { type: "boolean", required: false },
        bio: { type: "string", required: false, defaultValue: null },
        avatarMediaId: { type: "string", required: false, defaultValue: null },
        username: { type: "string", required: false, defaultValue: null }
      }
    })
  ]
});

export const { useSession, signIn, signOut, changePassword } = authClient;
