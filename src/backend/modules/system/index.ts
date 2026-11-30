import { Elysia } from "elysia";

import { authMacro, requireAdmin } from "@/backend/lib/auth-plugin";

import { RefreshSystemBodySchema, SystemInfoSchema } from "./model";
import { getSystemInfo, refreshSystemInfo } from "./service";

// /api/system: admin-only host, process, and storage snapshot.
export const systemModule = new Elysia({ prefix: "/system" })
  .use(authMacro)
  .get(
    "/",
    async ({ session, status }) => {
      requireAdmin(session);
      return status(200, await getSystemInfo());
    },
    {
      auth: true,
      response: { 200: SystemInfoSchema }
    }
  )
  .post(
    "/refresh",
    async ({ session, body, status }) => {
      requireAdmin(session);
      return status(200, await refreshSystemInfo(body?.collectors));
    },
    {
      auth: true,
      body: RefreshSystemBodySchema,
      response: { 200: SystemInfoSchema }
    }
  );
