import { Elysia } from "elysia";

import { authMacro, requireAdmin } from "@/backend/lib/auth-plugin";

import {
  RefreshSystemBodySchema,
  SystemAboutSchema,
  SystemInfoSchema
} from "./model";
import { getSystemAbout, getSystemInfo, refreshSystemInfo } from "./service";

// /api/system: admin-only host, process, and storage snapshot plus /about.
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
  .get(
    "/about",
    ({ session, status }) => {
      requireAdmin(session);
      return status(200, getSystemAbout());
    },
    {
      auth: true,
      response: { 200: SystemAboutSchema }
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
