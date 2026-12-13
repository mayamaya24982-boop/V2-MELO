# Deploying MELO on Pterodactyl

MELO is **four** components. Pterodactyl gives each server its own container, so
they cannot talk over `localhost` — that single fact drives most of this guide.

| Component | Pterodactyl? | Egg |
| --- | --- | --- |
| Lavalink 4.3 (audio node, Java) | yes | `deploy/pterodactyl/egg-lavalink.json` |
| MELO bot (Node ≥ 20) | yes | `deploy/pterodactyl/egg-melo-bot.json` |
| Dashboard (Next.js) | yes | `deploy/pterodactyl/egg-melo-dashboard.json` |
| Postgres | **no** — use a managed DB or the DB host | — |

> **Do not run Postgres inside Pterodactyl.** Eggs can hold a database, but you
> lose backups, point-in-time recovery and upgrades. Use a managed Postgres
> (Neon, Supabase, Railway) or a plain `postgres` container on another host.

---

## 0. Before you start

You need, from the [Discord Developer Portal](https://discord.com/developers/applications):

- `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
- OAuth2 redirect URL, set **exactly** to `https://<Dashboard's PUBLIC_URL>/api/auth/callback`
  (verified at `apps/dashboard/src/app/api/auth/login/route.ts:19` — a trailing
  slash or `http` instead of `https` is the most common login failure)

Generate the secrets now and save them — you will paste the *same* values into
two servers (bot + dashboard):

```bash
openssl rand -base64 48   # SESSION_SECRET
openssl rand -hex 32      # ENCRYPTION_KEY
openssl rand -hex 32      # BOT_BRIDGE_SECRET
openssl rand -hex 16      # LAVALINK_PASSWORD
```

---

## 1. Import the eggs

Admin → Nests → *Import Egg*, once per file in `deploy/pterodactyl/`.

If your panel already has an official **Lavalink** egg, use it instead — only
the `application.yml` in `deploy/pterodactyl/lavalink/` matters.

---

## 2. Lavalink first

Create a server from the Lavalink egg. Then:

1. Edit `application.yml` (File Manager). Set:
   - `server.port` → your allocated port (the egg injects `${SERVER_PORT}`)
   - `lavalink.server.password` → your `LAVALINK_PASSWORD`
2. Note the **host IP and port**. Other servers reach it at
   `<node-ip>:<allocated-port>`, **not** `127.0.0.1`.
3. Start it and confirm the console reaches `Started Launcher`.

### When YouTube blocks you

`ytmsearch` (MELO's default) needs the youtube-plugin, which the config declares.
If you see `Sign in to confirm you're not a bot`, you have two honest options:

- set the bot's `DEFAULT_SEARCH_SOURCE=scsearch` (SoundCloud — works without
  plugins), or
- provide a poToken/visitorData to the youtube plugin.

MELO does **not** ship a browser in the container, so the plugin uses remote
clients only (`MUSIC`, `ANDROID_VR`, `WEB`, `WEBEMBEDDED`).

---

## 3. Bot server

Create a server from **MELO Bot**, Node.js 22 image.

### Install

Point `Git Repository` at your repo, or upload the files. The install script runs:

```
npm install --include=dev
npm run build:packages
npm run build --workspace @melo/bot
```

> The **dev** dependencies are required — `tsc` is a devDependency and the bot is
> TypeScript. Do not strip them.

### Variables (the ones that matter)

| Variable | Value |
| --- | --- |
| `DISCORD_TOKEN` | bot token |
| `DISCORD_CLIENT_ID` | application id |
| `DATABASE_URL` | `postgres://…?sslmode=require` — **not** localhost |
| `DATABASE_SSL` | `true` for managed providers |
| `LAVALINK_HOST` | Lavalink **node IP** |
| `LAVALINK_PORT` | Lavalink allocation |
| `LAVALINK_PASSWORD` | must equal Lavalink's |
| `PUBLIC_URL` | dashboard's public HTTPS URL |
| `SESSION_SECRET` / `ENCRYPTION_KEY` / `BOT_BRIDGE_SECRET` | same as dashboard |
| `BOT_HTTP_PORT` | `8787` (must be reachable by the dashboard) |
| `DISCORD_DEV_GUILD_ID` | optional — instant command registration |

Pterodactyl's variables are injected as real environment variables, and
`config/env.ts` only fills gaps from a `.env` file (`if (!(key in process.env))`),
so panel variables always win. You never need to create a `.env`.

### Migrate the database

From the server console:

```bash
node apps/bot/dist/scripts/migrate.js          # apply
node apps/bot/dist/scripts/migrate.js --status # verify
```

`db:migrate` only needs `DATABASE_URL`. It deliberately does **not** validate
Discord credentials, so you can provision the schema before the bot is configured.

### Register slash commands

```bash
npm run register:commands
```

Global commands can take up to an hour to appear. Set `DISCORD_DEV_GUILD_ID` to
make them instant in one guild while testing.

### Start

Startup string: `NODE_ENV=production node apps/bot/dist/index.js`

Expected console, in order:

```
{"msg":"starting MELO"}
{"msg":"database ready"}
{"module":"bridge","port":8787,"msg":"bridge server listening"}
{"msg":"logged into Discord"}
{"msg":"MELO is ready"}
```

> **Crash loop = bad token.** The bot exits immediately if Discord rejects the
> token (`ECONNRESET` / `invalid token`). Fix the token rather than raising the
> restart limit.

---

## 4. Dashboard server

Create a server from **MELO Dashboard**, Node.js 22.

Install script builds shared packages then Next:

```
npm install --include=dev
npm run build:packages
npm run build --workspace @melo/dashboard
```

Then set the same `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY` and
`BOT_BRIDGE_SECRET`, plus:

| Variable | Value |
| --- | --- |
| `PUBLIC_URL` | this dashboard's public HTTPS URL |
| `BOT_INTERNAL_URL` | `http://<bot-node-ip>:8787` — **not** `127.0.0.1` |
| `SERVER_PORT` | the port Pterodactyl allocated to this server |
| `NEXT_PUBLIC_WS_URL` | optional; `wss://<dashboard-host>` to force the socket URL |

Startup string: `NODE_ENV=production node apps/dashboard/server.js`

`NODE_ENV=production` is **not optional**: without it the custom server boots
Next in dev mode and ignores the built bundle. The server also resolves `.next`
from its own file location, so it works from any working directory.

---

## 5. Verify

```bash
# Lavalink up
curl -s http://<lavalink-ip>:<port>/version

# Bot bridge up (unsigned route)
curl -s http://<bot-ip>:8787/health

# Dashboard + DB
curl -s https://<dashboard-host>/api/health
# → {"ok":true,"database":{"connected":true,...},"bridge":"online"}
```

`bridge: "offline"` in that response means the dashboard cannot reach
`BOT_INTERNAL_URL` — usually a firewall rule or a `127.0.0.1` left in the config.

Then in Discord: `/play never gonna give you up`. If the card appears but no
audio plays, the fault is Lavalink (check its console), not the bot.

---

## 6. The networking trap

Each Pterodactyl server is isolated. The bot's bridge listens on `0.0.0.0:8787`
(`apps/bot/src/services/bridge-server.ts:96`) with **no CORS layer** — every route
except `/health` is HMAC-signed, but it is still an exposed surface.

- Preferred: put bot, dashboard and Lavalink on the **same node/VLAN** and reach
  each other by private IP.
- If they must cross the public internet, front the bridge with a reverse proxy
  that allowlists the dashboard's IP and terminates TLS, and set
  `LAVALINK_SECURE=true` for Lavalink.
- Never expose `BOT_BRIDGE_SECRET` to the browser — the dashboard proxies all
  bridge calls server-side and the browser only ever holds the session cookie.

---

## 7. Updating

Pterodactyl has no deploy hook. From the server console:

```bash
git pull
npm install --include=dev
npm run build:packages
npm run build --workspace @melo/bot        # or @melo/dashboard
node apps/bot/dist/scripts/migrate.js
```

Then restart. `eb`/Wings will stop the old process first; migrations are
idempotent (`IF NOT EXISTS`), so restart order does not matter.

---

## What was verified

Everything above was exercised against a clean copy of the repo, not assumed:

- `npm install --include=dev` → `npm run build:packages` → bot build → **exit 0**
- dashboard build with no secrets present → **exit 0**
- bot startup reaches `database ready` → `bridge server listening` → then fails
  only on the fake Discord token, as expected
- dashboard launched **from the repo root** in production mode → `200` on `/`,
  `/api/health` returns `{"ok":true,"database":{"connected":true}}`
- `migrate.js` runs with **only** `DATABASE_URL` set

Two bugs were found and fixed during this verification:

1. `db:migrate` required `DISCORD_TOKEN` because it called the full config
   validator. Now it reads `DATABASE_URL` directly.
2. The dashboard looked for `.next` relative to `process.cwd()`, so
   `node apps/dashboard/server.js` from the repo root failed with
   *"Could not find a production build"*. It now resolves its own directory.

## What was not verified

No real Discord token or Lavalink node was available, so audio playback, voice
connections and OAuth login are untested end to end. The first live test should be
`/play` in a guild with the bot and Lavalink both healthy.
