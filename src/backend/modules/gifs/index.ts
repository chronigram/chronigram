import { Elysia } from "elysia";

import { authMacro, requireAdmin } from "@/backend/lib/auth-plugin";

import {
  AdminGifSettingsResponseSchema,
  GifPickerConfigResponseSchema,
  GifPickerPageResponseSchema,
  GifSearchQuerySchema,
  GifTrendingQuerySchema,
  ResolveGifBodySchema,
  ResolveGifResponseSchema,
  TestGifKeyBodySchema,
  TestGifKeyResponseSchema,
  UpdateGifSettingsBodySchema
} from "./model";
import {
  getAdminGifSettings,
  getGifTrending,
  getPublicGifConfig,
  resolveGifShareUrl,
  searchGifs,
  testGifKey,
  updateGifSettings
} from "./service";

// /api/gifs: external GIF provider integrations.
//   POST   /api/gifs/resolve        (member) share-link -> CDN media URL
//   GET    /api/gifs/config         (member) picker availability snapshot
//   GET    /api/gifs/trending       (member) trending page
//   GET    /api/gifs/search         (member) search page
//   GET    /api/gifs/settings       (admin)  masked settings
//   PATCH  /api/gifs/settings       (admin)  update settings + validate keys
//   POST   /api/gifs/settings/test  (admin)  validate a key without saving
// Local upload and storage stay in media/.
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
  )
  .get("/config", ({ status }) => status(200, getPublicGifConfig()), {
    auth: true,
    response: { 200: GifPickerConfigResponseSchema }
  })
  .get(
    "/trending",
    async ({ session, query, status }) =>
      status(200, await getGifTrending(session.user.id, query.cursor ?? null)),
    {
      auth: true,
      query: GifTrendingQuerySchema,
      response: { 200: GifPickerPageResponseSchema }
    }
  )
  .get(
    "/search",
    async ({ session, query, status }) =>
      status(
        200,
        await searchGifs(session.user.id, query.q, query.cursor ?? null)
      ),
    {
      auth: true,
      query: GifSearchQuerySchema,
      response: { 200: GifPickerPageResponseSchema }
    }
  )
  .get(
    "/settings",
    ({ session, status }) => {
      requireAdmin(session);
      return status(200, getAdminGifSettings());
    },
    {
      auth: true,
      response: { 200: AdminGifSettingsResponseSchema }
    }
  )
  .patch(
    "/settings",
    async ({ session, body, status }) => {
      requireAdmin(session);
      return status(200, await updateGifSettings(body));
    },
    {
      auth: true,
      body: UpdateGifSettingsBodySchema,
      response: { 200: AdminGifSettingsResponseSchema }
    }
  )
  .post(
    "/settings/test",
    async ({ session, body, status }) => {
      requireAdmin(session);
      return status(200, await testGifKey(body));
    },
    {
      auth: true,
      body: TestGifKeyBodySchema,
      response: { 200: TestGifKeyResponseSchema }
    }
  );
