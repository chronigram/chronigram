import { treaty } from "@elysiajs/eden";

import type { App } from "@/backend/server";
import { fetchWithNetworkError } from "@/frontend/lib/api-error";
import { apiBaseURL } from "@/frontend/lib/env";

// apiBaseURL is "" (same-origin in dev and prod: one Bun server serves the
// SPA and the API). keepDomain preserves the empty string so Treaty emits
// relative paths (/api/...) instead of prepending https://.
// The cast covers `typeof fetch` requiring Bun's `preconnect` member — Treaty
// only ever calls the fetcher.
const eden = treaty<App>(apiBaseURL, {
  keepDomain: true,
  fetcher: fetchWithNetworkError as unknown as typeof fetch
});

export const api = eden.api;
