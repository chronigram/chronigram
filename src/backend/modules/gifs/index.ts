import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";

import { ResolveGifBodySchema, ResolveGifResponseSchema } from "./model";
import { resolveGifShareUrl } from "./service";

// /api/gifs: external GIF provider integrations (share-link resolution now,
// future picker endpoints later). Local upload and storage stay in media/.
export const gifsModule = new Elysia({ prefix: "/gifs" })
  .use(authMacro)
  .post(
    "/resolve",
    async ({ body }) => ({ url: await resolveGifShareUrl(body.url) }),
    {
      auth: true,
      body: ResolveGifBodySchema,
      response: { 200: ResolveGifResponseSchema }
    }
  );
