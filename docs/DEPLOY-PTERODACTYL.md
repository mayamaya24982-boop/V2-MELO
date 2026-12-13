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

> **New to this?** Read
> [`HOST-BOT-STEP-BY-STEP.md`](./HOST-BOT-STEP-BY-STEP.md) instead — it walks
> through the Discord app, the database and the first successful start in order.
> This document is the reference for all the details.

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

> **Validate before you import:** `npm run validate:eggs`. It checks the files
> against the rules the Panel actually enforces (reserved variable names,
> published Docker tags, install-container tooling, startup placeholders) and is
> also run by `npm test`.

> **Reserved names.** Pterodactyl refuses any egg variable named
> `SERVER_MEMORY`, `SERVER_IP`, `SERVER_PORT`, `ENV`, `HOME`, `USER`, `STARTUP`,
> `SERVER_UUID` or `UUID` (`EggVariable::RESERVED_ENV_NAMES`). These eggs declare
> none of them — Pterodactyl injects those values itself. If you copy variables
> from an older egg, delete any `SERVER_PORT` entry or the whole import fails.

### The one variable you must set: `GIT_REPO`

The install script has to get the source from somewhere. Set **`GIT_REPO`** on
the *Startup* tab before you press Install:

```
GIT_REPO   = https://github.com/mayamaya24982-boop/V2-MELO.git
GIT_BRANCH = main
```

> **`GIT_BRANCH` must contain the code you want to run.** It defaults to `main`,
> which now includes `deploy/` and the dashboard `server.js` fix. Only change it
> if you forked MELO and deploy from your own branch.

If it is empty and you have not uploaded the repository yourself, install fails
immediately with `ERROR: no package.json in /mnt/server` — the server never
boots, which looks like "the egg is broken". Use a **public** repo URL (or a URL
with a token) so the container can clone it without prompting for credentials.

If your panel already has an official **Lavalink** egg, use it instead — only
the `application.yml` in `deploy/pterodactyl/lavalink/` matters.

---

## 2. Lavalink first

Create a server from the Lavalink egg. Then:

1. The egg **generates `application.yml` during install**, with `server.port`
   already set to the port Pterodactyl allocated and `lavalink.server.password`
   set from your `LAVALINK_PASSWORD`. You do not need to edit anything.
   (It only regenerates if `application.yml` is absent, so your edits stick.)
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
| `BOT_HTTP_PORT` | leave `0` — binds the port Pterodactyl allocated (`SERVER_PORT`), the only one reachable from outside |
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

**Automatic — nothing to do.** The bot reconciles global commands with the code
on every startup (`apps/bot/src/services/command-sync.ts`). It reads Discord's
current list once and only writes when something differs, so a restart with no
code change costs a single GET.

The manual command still exists for pushing definitions without a restart. It
uses the same code path, so the two can never disagree:

```bash
npm run register:commands
```

Global commands can take up to an hour to appear the first time. Set
`DISCORD_DEV_GUILD_ID` to make them instant in one guild while testing.

Command registration is **global only**. Guilds the bot joins inherit the
commands automatically, so no per-guild registration exists to get out of sync.

### Start

Startup string: `NODE_ENV=production node apps/bot/dist/index.js`

Expected console, in order:

```
{"msg":"starting MELO"}
{"msg":"database ready"}
{"module":"bridge","port":<bot-allocation>,"msg":"bridge server listening"}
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
| `BOT_INTERNAL_URL` | `http://<bot-node-ip>:<bot-allocation>` — **not** `127.0.0.1`, **not** `:8787` |
| `SERVER_PORT` | *not set by you* — Pterodactyl injects it; the server reads it automatically |
| `NEXT_PUBLIC_WS_URL` | optional; **build-time only** — reinstall after changing it |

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
curl -s http://<bot-ip>:<bot-allocation>/health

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

Each Pterodactyl server is isolated, and Wings routes **only the port(s)
allocated to that server**. A bridge on the default `8787` is unreachable from a
dashboard container — which is why `BOT_HTTP_PORT` defaults to `0` and resolves
to `SERVER_PORT` (`apps/bot/src/config/env.ts`). Point `BOT_INTERNAL_URL` at
`http://<bot-node-ip>:<bot-allocation>`, never at `:8787`.

The bridge listens on `0.0.0.0` with **no CORS layer** — every route except
`/health` is HMAC-signed, but it is still an exposed surface.

- Preferred: put bot, dashboard and Lavalink on the **same node/VLAN** and reach
  each other by private IP.
- If they must cross the public internet, front the bridge with a reverse proxy
  that allowlists the dashboard's IP and terminates TLS.

  > **`LAVALINK_SECURE` is not the TLS switch you may expect.** It makes the
  > bot speak `https://` to Lavalink directly, and lavalink-client refuses to
  > start unless the port is **443**. Pterodactyl gives you an arbitrary
  > allocation, so `LAVALINK_SECURE=true` plus your allocated port stops the
  > bot from booting at all. Leave it `false` and let Wings/reverse-proxy
  > handle TLS.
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

The egg files are additionally checked by `deploy/pterodactyl/validate-eggs.mjs`
(`npm run validate:eggs`), and the **install scripts were executed for real**
against a clean directory — clone → `npm ci` → `build:packages` → build — with
`apps/bot/dist/index.js` and `apps/dashboard/.next/BUILD_ID` produced. The
Lavalink install script was run with every variable unset; it still emits a
valid `application.yml` bound to the right port.

Bugs found and fixed during verification:

1. `db:migrate` required `DISCORD_TOKEN` because it called the full config
   validator. Now it reads `DATABASE_URL` directly.
2. The dashboard looked for `.next` relative to `process.cwd()`, so
   `node apps/dashboard/server.js` from the repo root failed with
   *"Could not find a production build"*. It now resolves its own directory.
3. Egg image tags (`nodejs_debian_22`, `nodejs_20`) did not exist → replaced
   with published tags.
4. `SERVER_PORT` was declared as an egg variable, which Pterodactyl rejects on
   import → removed from every egg.
5. The bot/dashboard install container had no Node.js, so `npm` did not exist
   during install → install now runs in the `nodejs_22` yolk.
6. The Lavalink plugin coordinate did not exist and `sources.youtube` was
   `true` alongside the plugin → corrected both.
7. Install scripts used `set -e` without defaults, so any unset variable aborted
   the install → every reference is now `${VAR:-default}`.
8. The bridge bound `8787`, a port Wings does not route → `BOT_HTTP_PORT=0`
   now resolves to the server's allocated `SERVER_PORT`.
9. `output: 'standalone'` duplicated the app and `node_modules` under
   `.next/standalone` (66 MB of dead weight against Pterodactyl's disk quota,
   since the custom server never reads it) → removed.

---

## Troubleshooting

Symptom → cause → fix. These are the failures this egg set actually had.

### Import shows a bare "500 SERVER ERROR" page

This is the exact symptom of a **reserved variable name**. It is not a bug in
your panel, and the stack trace is hidden on purpose.

The chain is:

1. `EggVariable::$validationRules` has `notIn:SERVER_MEMORY,SERVER_IP,SERVER_PORT,…`
2. the model rejects the row and throws `DataValidationException`
3. that exception's `getStatusCode()` is **hardcoded to `500`**

So a reserved name never shows a friendly message — it shows the same blank
error page as a crash. The usual culprit is `SERVER_PORT`, which people add
believing the server needs to be told its port. It does not: Wings injects
`SERVER_PORT` into every container itself.

Fix: delete the offending variable and re-import. `npm run validate:eggs` names
the file and the variable before you upload anything.

> If your eggs already have no reserved names and you still see a 500, the panel
> log is the only place with the answer:
> `tail -50 /var/www/pterodactyl/storage/logs/laravel-*.log`

### "Image not found" / server never starts, no console output

→ The `docker_images` tags must be tags `pterodactyl/yolks` actually publishes.
`nodejs_debian_22` and `nodejs_20` **do not exist**; the published Debian tags
are `nodejs_22` and `nodejs_20_debian`. `npm run validate:eggs` checks every tag
against the published list.

### Install fails with `npm: not found`

→ The install container has no Node.js. The bot and dashboard eggs use
`ghcr.io/pterodactyl/yolks:nodejs_22` as the **install** container precisely
because it ships node, npm, git and ffmpeg. The bare
`ghcr.io/pterodactyl/installers:alpine` image only has git/curl/wget and cannot
build a Node project.

### Install fails with `<VAR>: unbound variable`

→ An egg variable the script reads was never set, and the script runs under
`set -u`. All such references use `${VAR:-default}` so they cannot abort.

### Lavalink dies on startup: "Could not resolve placeholder" / plugin errors

→ The plugin coordinate was wrong. Lavalink 4 resolves
`dev.lavalink.youtube:youtube-plugin` — **not** `dev.arbjerg.lavalink:plugin-youtube`,
which does not exist. Also make sure `lavalink.server.sources.youtube` is
`false` while the plugin is installed.

### The bot goes offline immediately: "If secure is true, then the port must be 443"

→ `LAVALINK_SECURE=true` is set while `LAVALINK_PORT` is a Pterodactyl
allocation (anything other than `443`). lavalink-client rejects that pair in its
constructor, before any network activity.

**Fix:** set `LAVALINK_SECURE=false` and restart. Lavalink itself speaks plain
HTTP; Wings and your reverse proxy are what terminate TLS.

This is no longer fatal — the bot logs `LAVALINK CONFIG PROBLEM` and
`AUDIO DISABLED`, then starts anyway so that every non-music command keeps
working. If you see those two lines, music is off until the variable is fixed.

### Lavalink starts but the bot cannot connect

→ The bot cannot reach it. Check, in order:

1. `LAVALINK_HOST` / `LAVALINK_PORT` point at the node's **public** IP and the
   allocated port — `127.0.0.1` is a different container.
2. `LAVALINK_PASSWORD` on the bot equals `lavalink.server.password` in
   `application.yml`.
3. `LAVALINK_SECURE` must be `false` unless you front Lavalink with a reverse
   proxy on port **443**. With `true` and any other port the bot logs
   `If secure is true, then the port must be 443` and, since this fix, starts
   without audio rather than exiting.

### The bot logs "lavalink rejected the connection" every few seconds

```
{"module":"lavalink","node":"melo-main","reason":{"code":1000,
 "reason":"proxy-close:lavalink-error"},"msg":"lavalink node disconnected"}
{"module":"lavalink","node":"melo-main","msg":"lavalink node connected"}
```

→ Repeating `connected` / `disconnected` pairs with `code 1000` and
`lavalink-error` mean Lavalink **accepted the socket and then refused it**.
The bot now names this instead of printing the raw reason.

1. **A password mismatch is the cause almost every time.** `LAVALINK_PASSWORD`
   on the bot must equal `lavalink.server.password` in `application.yml` —
   exactly, including case and trailing whitespace. Copy them side by side.
2. If they match, Lavalink itself is unhealthy — restart the **Lavalink** server
   and read *its* console, not the bot's.

The reconnect loop is now bounded to 8 attempts inside a 60-second window, so a
permanent failure reports `Unable to connect after 8 attempts` and stops instead
of retrying forever.

### Dashboard cannot reach the bot ("bridge unreachable" / network error)

→ Wings only routes the port(s) allocated to a server. If the bot listened on
`8787`, nothing outside its container can reach it. Set `BOT_HTTP_PORT=0` (the
default) so the bridge binds the bot's allocated port, and set the dashboard's
`BOT_INTERNAL_URL` to `http://<bot-node-ip>:<bot-allocation>`.

### Dashboard loads but the build is stale after a config change

→ `NEXT_PUBLIC_*` variables are inlined at **build** time. Change them, then
reinstall (or rebuild) the dashboard server.

## What was not verified

No real Discord token or Lavalink node was available, so audio playback, voice
connections and OAuth login are untested end to end. The first live test should be
`/play` in a guild with the bot and Lavalink both healthy.
