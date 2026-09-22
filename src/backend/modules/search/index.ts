import { Elysia } from "elysia";

import { authMacro } from "@/backend/lib/auth-plugin";
import { paginatedSchema } from "@/backend/lib/responses";
import { PublicUserSchema } from "@/backend/modules/users/model";

import { SearchQuerySchema } from "./model";
import { searchUsers } from "./service";

export const searchModule = new Elysia({ prefix: "/search" })
  .use(authMacro)
  .get("/", ({ query }) => searchUsers(query.q ?? ""), {
    auth: true,
    query: SearchQuerySchema,
    response: paginatedSchema(PublicUserSchema)
  });
