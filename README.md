# chronigram

A self-hosted, private, shared photo timeline for families and small communities.

## Quick start

```bash
bun install
bun dev
```

The first boot creates `data/chronigram.db`, applies migrations, and seeds a
bootstrap admin. No manual DB setup.

> **`BETTER_AUTH_SECRET` is required.** Copy `.env.example` to `.env` and set it
> (any random 32+ char string; e.g. `openssl rand -base64 32`).

### Schema layout (`src/backend/db/`)

| File             | Owned by                                  | Edit it?           |
| ---------------- | ----------------------------------------- | ------------------ |
| `schema.ts`      | You (hand-written domain tables)          | **Yes**            |
| `schema/auth.ts` | `bun run auth:generate` (Better Auth CLI) | **No — generated** |

**Do not hand-edit `schema/auth.ts`.** It is overwritten on every regeneration.
If you need a new column on the `user` table (or any Better Auth table), add it
as an `additionalField` in `src/backend/lib/auth.ts`, then run:

```bash
bun run auth:generate   # regenerates schema/auth.ts
bun run db:generate --name <descriptive_name>   # emits a new migration
```

Hand-edits to `schema/auth.ts` are silently dropped the next time anyone runs
`auth:generate`.
