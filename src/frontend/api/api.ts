import { treaty } from "@elysiajs/eden";

import type { App } from "@/backend/server";

// "" = same-origin in prod (Bun serves the SPA); explicit host in dev where the
// browser origin differs from the API port.
const baseURL = import.meta.env.DEV ? "http://localhost:3000" : "";

const eden = treaty<App>(baseURL);

export const api = eden.api;
