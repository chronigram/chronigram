<p>
  <img src="public/logo.svg" alt="Chronigram logo" width="56" height="56" />&nbsp;&nbsp;<picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logotype-dark.svg" />
    <img src="public/logotype.svg" alt="Chronigram" height="56" />
  </picture>
</p>

### Self-hosted, private, shared photo and video timeline for families and small communities.

Chronigram is invite-only, with no public sign-up, no algorithms, and no tracking agenda layered on top of your photos. You run one service, keep your data on your own disk, and share a chronological feed with the people you invite.

[Website](https://chronigram.pages.dev) · [Documentation](https://chronigram.pages.dev/docs) · [Releases](https://github.com/chronigram/chronigram/releases)

![Chronigram profile page](docs/screenshots/profile.webp)

## Quickstart

The recommended way to deploy Chronigram is with Docker Compose:

```bash
mkdir chronigram && cd chronigram
curl -fsSLO https://raw.githubusercontent.com/chronigram/chronigram/main/compose.yaml
docker compose up -d
```

### First login

The first boot seeds a bootstrap admin. Open `http://localhost:3000` and sign in with:

- Email: `admin@chronigram.local`
- Password: `admin123`

You will be prompted to set your own name, email, and password upon signing in.

> [!WARNING]
> Default credentials remain active until replaced. Change them immediately upon first login. Anyone who can reach your instance can log in until you complete this step.

## Documentation

Full self-hosting and administration documentation is at [chronigram.pages.dev/docs](https://chronigram.pages.dev/docs):

- **Getting Started**: [Quickstart](https://chronigram.pages.dev/docs/getting-started/quickstart) · [First login](https://chronigram.pages.dev/docs/getting-started/first-login)
- **Deployment**: [Docker](https://chronigram.pages.dev/docs/deployment/docker) · [Single binary](https://chronigram.pages.dev/docs/deployment/single-binary) · [systemd](https://chronigram.pages.dev/docs/deployment/systemd) · [Reverse proxy](https://chronigram.pages.dev/docs/deployment/reverse-proxy)
- **Configuration**: [Environment variables](https://chronigram.pages.dev/docs/configuration/environment-variables) · [CLI](https://chronigram.pages.dev/docs/configuration/cli)
- **Operations**: [Data and backups](https://chronigram.pages.dev/docs/operations/data-and-backups) · [Upgrading](https://chronigram.pages.dev/docs/operations/upgrading) · [Monitoring and cleanup](https://chronigram.pages.dev/docs/operations/monitoring-and-cleanup)
- **Using Chronigram**: [Invites and members](https://chronigram.pages.dev/docs/using-chronigram/invites-and-members) · [Media and posting](https://chronigram.pages.dev/docs/using-chronigram/media-and-posting) · [GIF picker](https://chronigram.pages.dev/docs/using-chronigram/gif-picker)

## Development

### Quick start

```bash
bun install
bun dev
```

The first boot creates `data/chronigram.db`, applies migrations, and seeds a bootstrap admin. No manual DB setup is required.

> **`BETTER_AUTH_SECRET` is optional on first run** (auto-generated in `<dataDir>/secret.key` if unset). Copy `.env.example` to `.env` and set it explicitly if you prefer a specific secret or want to keep sessions valid across data directory wipes.

### Schema layout (`src/backend/db/`)

| File             | Owned by                                  | Edit it?           |
| ---------------- | ----------------------------------------- | ------------------ |
| `schema.ts`      | You (hand-written domain tables)          | **Yes**            |
| `schema/auth.ts` | `bun run auth:generate` (Better Auth CLI) | **No (generated)** |

**Do not hand-edit `schema/auth.ts`.** It is overwritten on every regeneration. If you need a new column on the `user` table (or any Better Auth table), add it as an `additionalField` in `src/backend/lib/auth.ts`, then run:

```bash
bun run auth:generate   # regenerates schema/auth.ts
bun run db:generate --name <descriptive_name>   # emits a new migration
```

Hand-edits to `schema/auth.ts` are silently dropped the next time anyone runs `auth:generate`.

## License

Licensed under [AGPL-3.0](./LICENSE).
