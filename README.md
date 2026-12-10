<p align="center">
  <img src="public/logo.svg" alt="Chronigram logo" width="72" height="72" />
</p>

# chronigram

A self-hosted, private, shared photo timeline for families and small communities.

## Deploy

### Docker

The recommended way to deploy Chronigram is with Docker Compose:

```bash
mkdir chronigram && cd chronigram
curl -fsSLO https://raw.githubusercontent.com/chronigram/chronigram/main/compose.yaml
docker compose up -d
```

The downloaded `compose.yaml` pulls the published `ghcr.io/chronigram/chronigram:latest` image and persists state to a `./data` bind mount.

If running behind a reverse proxy (e.g. Caddy, Traefik, Nginx), uncomment and set `TRUSTED_ORIGINS` (e.g. `https://photos.example.com`) in `compose.yaml`.

#### Data & backups

The `./data` directory holds the SQLite database (`chronigram.db`), media uploads (`media/`), and the auto-generated auth secret (`secret.key`). Files are root-owned on the host because the container runs without a `USER` directive. You can create a backup without `sudo` via tar inside a temporary container:

```bash
docker run --rm -v "$PWD/data:/data:ro" -v "$PWD:/backup" alpine \
  tar czf /backup/chronigram-$(date +%F).tar.gz -C /data .
```

#### Upgrading

To upgrade a Compose deployment:

```bash
docker compose pull && docker compose up -d
```

Your data survives untouched in `./data`, and database migrations run automatically on boot.

#### Plain Docker Run

Alternatively, run the container directly with `docker run`:

```bash
docker run -d \
  --name chronigram \
  -p 3000:3000 \
  -v "$PWD/data:/data" \
  -e TRUSTED_ORIGINS=https://photos.example.com \
  ghcr.io/chronigram/chronigram:latest
```

#### Deploying from source

To deploy from a pre-release checkout or custom fork, use `compose.prod.yaml` to build the image locally instead of pulling from GHCR:

```bash
docker compose -f compose.prod.yaml up -d --build
```

Run this from a dedicated deployment checkout rather than your local development checkout; otherwise `./data` would bind mount your dev database and files.

### Single Binary

Download the compiled binary for your platform from the [Releases](https://github.com/chronigram/chronigram/releases) page.

```bash
chmod +x chronigram-linux-x64
./chronigram-linux-x64
```

On first run:

- Database migrations run automatically at boot.
- If `BETTER_AUTH_SECRET` is unset, a 32-byte secret is automatically generated and saved to `<dataDir>/secret.key` (with permissions `0600`).
- By default, data is stored in `./data` and the server listens on `http://localhost:3000`.

#### Configuration Options

```bash
# Custom port and data directory
./chronigram --port 8080 --data-dir /var/lib/chronigram

# Run migrations only without starting the server
./chronigram migrate --data-dir /var/lib/chronigram

# Check version
./chronigram version
```

Environment variables can also be used:

- `CHRONIGRAM_DATA_DIR`: base path for database and media (default: `./data`).
- `PORT`: port to listen on (default: `3000`).
- `BETTER_AUTH_SECRET`: secret key for authentication sessions (if unset, `<dataDir>/secret.key` is used).
- `TRUSTED_ORIGINS`: comma-separated allowed origins (e.g. `https://photos.example.com`).
- `DATABASE_URL`: overrides the database file path (default: `<dataDir>/chronigram.db`).
- `STORAGE_LOCAL_DIR`: overrides the media storage directory (default: `<dataDir>/media`).

#### systemd service

To run the binary as a systemd service (Linux), create a dedicated user and
data directory, then install the unit file:

```bash
sudo useradd --system --user-group --home-dir /var/lib/chronigram --shell /usr/sbin/nologin chronigram
sudo mkdir -p /var/lib/chronigram
sudo chown chronigram:chronigram /var/lib/chronigram
sudo install -m 755 chronigram-linux-x64 /usr/local/bin/chronigram

curl -fsSLO https://raw.githubusercontent.com/chronigram/chronigram/main/contrib/chronigram.service
sudo cp chronigram.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chronigram
```

The unit pins data to `/var/lib/chronigram`, runs as the `chronigram` user,
and restarts automatically on failure. View logs with
`journalctl -u chronigram -f`. If your binary lives somewhere other than
`/usr/local/bin/chronigram`, adjust `ExecStart` in the unit file.

To set environment variables (e.g. `TRUSTED_ORIGINS` behind a reverse proxy,
or `PORT`), use a drop-in instead of editing the unit:

```bash
sudo systemctl edit chronigram
```

```ini
[Service]
Environment=TRUSTED_ORIGINS=https://photos.example.com
```

Upgrading under systemd: replace `/usr/local/bin/chronigram` (e.g. `sudo install -m 755 chronigram-linux-x64 /usr/local/bin/chronigram`) and run
`sudo systemctl restart chronigram` — migrations run automatically on boot.

#### Upgrading

To upgrade: replace the binary and restart. Embedded database migrations run automatically on boot. If running under systemd, restart with `sudo systemctl restart chronigram`.

#### Health Probes

`GET /health` returns `200 OK` with JSON `{"status": "ok", "version": "<version>"}` without authentication. Useful for load balancer or container uptime checks.

#### Platform Notes

- **macOS**: Binaries are ad-hoc code signed. On first launch, macOS Gatekeeper may prompt you: right-click the binary in Finder and select "Open", or run `xattr -d com.apple.quarantine <binary>` in Terminal.
- **Windows**: Windows x64 binaries are currently experimental.

### First login

The first boot seeds a bootstrap admin. Open `http://localhost:3000` and sign in with:

- Email: `admin@chronigram.local`
- Password: `admin123`

You will be prompted to set your own name, email, and password upon signing in.

> [!WARNING]
> Default credentials remain active until replaced. Change them immediately upon first login. Anyone who can reach your instance can log in until you complete this step.

## Development

### Quick start

```bash
bun install
bun dev
```

The first boot creates `data/chronigram.db`, applies migrations, and seeds a
bootstrap admin. No manual DB setup.

> **`BETTER_AUTH_SECRET` is optional on first run** (auto-generated in `<dataDir>/secret.key` if unset). Copy `.env.example` to `.env` and set it explicitly if you prefer a specific secret or want to keep sessions valid across data directory wipes.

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
