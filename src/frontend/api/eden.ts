import { treaty } from "@elysiajs/eden";

import type { App } from "@/backend/server";
import { fetchWithNetworkError } from "@/frontend/lib/api-error";
import { apiBaseURL } from "@/frontend/lib/env";

// "" = same-origin in prod (Bun serves the SPA); explicit host in dev where the
// browser origin differs from the API port. The cast covers `typeof fetch`
// requiring Bun's `preconnect` member — Treaty only ever calls the fetcher.
const eden = treaty<App>(apiBaseURL, {
  fetcher: fetchWithNetworkError as unknown as typeof fetch
});

export const api = eden.api;
