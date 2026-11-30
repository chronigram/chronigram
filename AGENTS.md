# Chronigram

A self-hosted, private, shared photo timeline for families and small communities.

## Architecture

Bun fullstack monorepo. One Elysia server serves both the API and the built SPA.

```text
├── cli.ts                     # CLI entry (serve · migrate · version)
└── src/
    ├── backend/
    │   ├── commands.ts        # CLI command surface
    │   ├── server.ts          # composition root + listen
    │   ├── lib/               # cross-cutting infra
    │   └── modules/<feature>/ # index.ts routes · service.ts logic · model.ts schemas · public.ts (optional peer API)
    ├── frontend/
    │   ├── frontend.tsx       # React root (QueryClientProvider)
    │   ├── pages/<feature>/   # page + its <Route> fragment (incl. guard) · components/ · hooks/
    │   ├── api/               # Eden Treaty client + TanStack Query data hooks
    │   ├── hooks/             # hooks shared across pages
    │   └── components/ui/     # shadcn/ui primitives
    └── shared/                # contracts shared by backend and frontend
```

- Backend modules follow `index.ts` (routes) + `service.ts` (logic) + `model.ts` (Zod schemas and inferred types). Keep backend-only response schemas and service-boundary contracts in the owning module's `model.ts`; keep parsing, persistence, and contextual business rules in `service.ts`. Modules may carry additional infra files (`constants.ts` and `drain.ts` already do); media's `cleanup.ts` is the durable queue's home alongside index/service/model.
- Cross-module backend runtime imports go through the owning module's `public.ts` (added only for modules with peer consumers; never re-export peer functions from `index.ts`, and keep schemas/types in `model.ts`). Enforced by `oxlint` (`no-restricted-imports` + `import/no-cycle`), with `server.ts` and `*.test.ts` exempted.
- Put browser-safe schemas, normalization, and types in `src/shared/` only when both frontend and backend execute the same runtime contract. Shared modules are dependency leaves: they must not import from `frontend/` or `backend/`.
- Import contracts from their canonical owner: cross-runtime contracts from `shared/`, and backend-only contracts from the owning module's `model.ts`. Frontend references to backend models must be type-only.
- Infer Zod types from their canonical schemas with `z.infer`, or with explicit `z.input` and `z.output` when transforms change the type. Do not maintain parallel handwritten request or response types.
- Frontend talks to the backend through Eden Treaty, typed from the backend's exported `App`.
- Each `pages/<feature>/index.tsx` owns its route **and** its guard (e.g. `ProtectedRoute`, `AuthenticationRoute`); `Navigation.tsx` only aggregates the fragments. To add a page: create `pages/<feature>/`, export a `<feature>Routes` fragment, and spread it into `<Routes>` in `Navigation.tsx`.
- Frontend hooks are layered by scope: data hooks (TanStack Query over Eden) live in `src/frontend/api/<domain>/query|mutation/`, hooks shared across pages in `src/frontend/hooks/`, and page-local interaction hooks in `src/frontend/pages/<feature>/hooks/`.
- Extract a page-local hook when a page or component accumulates non-UI orchestration — multi-step interaction state, effects, cache choreography. Markup, early returns, and colocated skeletons stay in the component. Don't wrap for wrapping's sake: an api-layer data hook whose results feed only rendering is called directly in the component; fold queries into the page-local hook only when their results feed logic (sentinel wiring, derivations, mutations sharing the same id) and return a view model.
- Hook extractions are behavior-identical moves: the hook is called unconditionally before any early return, hook order is preserved, and pure helpers worth testing are exported next to their hook. Reference implementations: `usePostDetailActions` and `useCommentList` in `src/frontend/pages/post-detail/hooks/`.
- Errors funnel through one global `onError` into the `apiError()` contract; lists use `paginated()`.
- Entry point: `bun --hot cli.ts` (dev; fallback `bun --hot src/backend/server.ts`), `NODE_ENV=production bun cli.ts serve` (prod).

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Reuse before you build

These solved problems keep reappearing as page-local reimplementations. Check them first:

- Frontend error text: use `apiErrorMessage(err, fallback)` from `src/frontend/lib/api-error.ts` (plus `isNetworkFailure`/`fetchWithNetworkError`). Never hand-roll Eden `.value` unwrapping in a page or component.
- Backend errors: throw `notFound()`/`conflict()`/`forbidden()`/`badRequest()` from `src/backend/lib/errors`; the global `onError` serializes them into the `apiError()` contract. Lists use `paginated()`.

## Background work

- In-process background work uses internal timers started in `server.ts` `main()`, not external cron jobs.
- Durable `mediaCleanupJobs` queue: account deletion triggers `databaseHooks.user.delete.before` in `src/backend/lib/auth.ts`, which calls `enqueueOwnedMediaCleanup` (via `media/public.ts`, implemented in `src/backend/modules/media/cleanup.ts`) to record cleanup candidates in `mediaCleanupJobs`. An in-process worker (`startMediaCleanupWorker` in `src/backend/modules/media/cleanup.ts`) claims and processes jobs on an internal timer, deleting storage objects asynchronously and retrying failures with backoff. The full chain deletion → hook → `media/cleanup.ts` enqueue → jobs table → `media/cleanup.ts` worker is greppable at every hop.
- Durable queue placement: kept inside the owning feature module (`src/backend/modules/media/cleanup.ts`), not a generic `workers/` or `lib/queue/`. Near-term workloads either share this queue (story GC is a second producer calling cleanup via an expiry sweep timer) or do not need durability (host monitoring is a plain timer without retry). Revisit trigger for extracting a generic runner to `lib/queue/`: when a genuinely durable second workload appears that must survive restarts and retry with backoff (email sending, webhook delivery, transcoding).

## Database safety

- `bun test` points the app at `./data/test/chronigram.test.db` via its preload; ad-hoc `bun -e` / script files get no override and fall back to the dev database (`./data/chronigram.db`). Ad-hoc scripts must set `DATABASE_URL` (use the test path for scratch work).
- Intentional changes to the dev database are allowed: set `DATABASE_URL=./data/chronigram.db` explicitly and keep the change as narrow as possible.
- Never run `db:push` against the dev database (`drizzle.config.ts` defaults to it). Schema changes flow through `db:generate` plus boot-time `runMigrations()`.
- `db.ts` applies a default path, not a guard: opening `bun:sqlite` directly (`new Database(...)`) skips even that. The same rules apply by convention.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.

## Planning

When your AI agent supports a planning mode, write the finalized plan into `docs/plans/`.

- Name files `<timestamp>-<file_name>.md`, where `<timestamp>` is a Unix epoch in milliseconds.Example: `1783257600000-database-and-auth.md`.
- On revision, write back to the original file instead of creating a new one.
