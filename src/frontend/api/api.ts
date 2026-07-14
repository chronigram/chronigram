import { treaty } from "@elysiajs/eden";

import type { App } from "@/backend/server";
import { apiBaseURL } from "@/frontend/lib/env";

// "" = same-origin in prod (Bun serves the SPA); explicit host in dev where the
// browser origin differs from the API port.
const eden = treaty<App>(apiBaseURL);

export const api = eden.api;
