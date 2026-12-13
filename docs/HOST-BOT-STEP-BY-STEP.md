# Hosting the MELO bot on Pterodactyl — step by step

A complete walkthrough that takes you from *nothing* to **a bot that is online in
Discord**. Follow it in order.

**Scope:** this guide gets the **bot working**. The dashboard is optional and is
covered at the end, because the bot does not need it. Music needs Lavalink,
which comes after the bot is online — see [Step 8](#step-8--music-lavalink).

---

## What you need first

| Requirement | Notes |
| --- | --- |
| Pterodactyl **1.x** panel, admin access | Wings node with at least one free allocation |
| A **Discord application** | [discord.com/developers/applications](https://discord.com/developers/applications) |
| A **PostgreSQL database** | The bot does **not** use the panel's database. See Step 2. |
| ~1.5 GB free disk on the node | `node_modules` is large; the build needs dev dependencies |

> **Pterodactyl cannot run Postgres for you.** Create a free database first
> (Neon, Supabase, or a VPS you control). It must be reachable **from the node**,
> so `localhost` in the connection string will not work — use a real hostname.
>
> Want to self-host a database inside Pterodactyl instead? That works for
> **MongoDB** (its own server + egg), not for MELO's Postgres. See
> [`HOST-MONGODB-PTERODACTYL.md`](HOST-MONGODB-PTERODACTYL.md).

---

## Step 1 — Create the Discord application

1. Open the [Developer Portal](https://discord.com/developers/applications) → **New Application**.
2. **Bot** tab → **Reset Token** → copy it. This is `DISCORD_TOKEN`.
   Treat it like a password; if it leaks, reset it immediately.
3. **General Information** → copy **Application ID**. This is `DISCORD_CLIENT_ID`.
4. **Bot** tab → enable **Message Content Intent** (required for chat commands).
5. **OAuth2 → URL Generator**:
   - Scopes: **`bot`** and **`applications.commands`** — *both*, ticked together
   - Bot permissions: `View Channels`, `Send Messages`, `Embed Links`,
     `Read Message History`, `Connect`, `Speak`, `Use External Emojis`
   - Open the generated URL and add the bot to your server.

Keep the token, the application ID, and the invite URL somewhere handy.

> ### `applications.commands` is not optional — this is the #1 cause of "no slash commands"
>
> A URL built with only `scope=bot` adds the bot to your server but **never
> grants it permission to publish commands there**. The bot runs, logs in, looks
> perfectly healthy, and `/play` does not exist. Nothing in the bot's logs can
> detect this, because the bot itself is fine.
>
> Check your invite URL. It must contain:
>
> ```
> scope=bot%20applications.commands
> ```
>
> If it says only `scope=bot`, **re-invite the bot with both scopes ticked**. The
> same server, same token, same bot — only the authorisation is repaired. You do
> not need to remove the bot first, and you do not need to reinstall anything.
>
> Symptom that confirms it: the server's command list shows **another**
> application's commands but not MELO's.

---

## Step 2 — Create the Postgres database

Pick one:

**Option A — a managed provider (easiest)**

- [Neon](https://neon.tech) or [Supabase](https://supabase.com) → create a project →
  copy the connection string.
- It looks like `postgresql://user:pass@host/db?sslmode=require`.
- Set `DATABASE_SSL=true` for these providers.

**Option B — your own Postgres**

```bash
sudo -u postgres psql <<'SQL'
CREATE USER melo WITH PASSWORD 'a-long-password';
CREATE DATABASE melo OWNER melo;
SQL
```

Connection string: `postgresql://melo:a-long-password@<server-ip>:5432/melo`

> You do **not** need to create any tables. The bot runs its migrations on first
> boot and prints `database ready`.

---

## Step 3 — Generate the three secrets

Run this **anywhere** (your laptop, the panel's console, any Linux box):

```bash
echo "SESSION_SECRET=$(openssl rand -base64 48)"
echo "ENCRYPTION_KEY=$(openssl rand -hex 32)"
echo "BOT_BRIDGE_SECRET=$(openssl rand -hex 32)"
```

Copy all three — you will paste them in Step 5. Do not skip this: the bot
refuses to start if `SESSION_SECRET`, `ENCRYPTION_KEY` or `BOT_BRIDGE_SECRET`
are missing or too short.

---

## Step 4 — Import the bot egg

1. Download **`deploy/pterodactyl/egg-melo-bot.json`** from the repo.
   Use the **raw** file, not a page saved from the browser.
2. Panel → **Admin → Nests**.
3. If you have no suitable nest, click **Create New** and name it `MELO`.
4. Click **Import Egg**:
   - **Egg File** → the JSON you downloaded
   - **Associated Nest** → your nest
   - **Import**
5. You should land on the egg's page with *"Successfully imported this Egg"*.

> A bare **500 SERVER ERROR** here means a reserved variable name. The current
> files do not have one — re-download them rather than uploading an old copy.
> Run `npm run validate:eggs` to check before uploading.

---

## Step 5 — Create the server

**Admin → Servers → Create New**, then fill in:

| Field | Value |
| --- | --- |
| **Server Name** | `MELO` |
| **Server Owner** | **type your email — it is a search box, not a dropdown** (see below) |
| **Node** | your node |
| **Default Allocation** | any free allocation — this becomes the bot's bridge port |
| **Memory** | `1024` MB minimum (`2048` if you plan to use the dashboard) |
| **Disk** | `3000` MB minimum |
| **CPU Limit** | `100` % |
| **Nest → Egg** | `MELO` → `MELO Bot` |
| **Docker Image** | `ghcr.io/pterodactyl/yolks:nodejs_22` |

> ### The Server Owner field looks empty and refuses to submit
>
> This is the most common first stumbling block, and it is not a bug.
>
> *Server Owner* is a **search box**, not a dropdown. The panel's script sets
> `minimumInputLength: 2` and only then queries `/admin/users/accounts.json`, so:
>
> - clicking it shows **nothing** — there is no list to open
> - submitting with it untouched sends no `owner_id`, and the panel answers
>   *"There was an error validating the data provided. **The owner id field is
>   required.**"*
>
> **Type at least two characters of a user's email address**, then pick the user
> from the results. The field must show a name and email address before you
> submit.
>
> The same widget is used for *Node* and *Allocation*. If a dropdown appears
> completely empty, check these in order:
>
> 1. Are you typing at least 2 characters? (Most common by far.)
> 2. Does the panel have more than one user? A broken admin role on your only
>    account can hide it from the list.
> 3. Is the page's JavaScript blocked — an aggressive mobile browser privacy
>    mode, a script blocker, or no network access to the panel itself? The list
>    is loaded by AJAX, so with JS off every one of these fields stays empty.
> 4. If only one account exists and it still does not appear, create a second
>    user in **Admin → Users** and use it as the owner.
>
> A server **must** have an owner. There is no "unowned" server in Pterodactyl.

Click **Create Server** — the panel creates the server, but with the egg's
default variables. You cannot set egg variables on the creation form.

### Step 5b — Fill the startup variables

Open the new server (the panel takes you to it), then **Startup** tab.
**Only these are mandatory:**

| Variable | Value |
| --- | --- |
| `DISCORD_TOKEN` | from Step 1 |
| `DISCORD_CLIENT_ID` | from Step 1 |
| `DATABASE_URL` | from Step 2 |
| `DATABASE_SSL` | `true` for Neon/Supabase, `false` for your own Postgres |
| `LAVALINK_HOST` | **you do not have this yet** — put `127.0.0.1` for now, fixed in Step 8 |
| `LAVALINK_PASSWORD` | any string, e.g. `changeme-please` — reused in Step 8 |
| `SESSION_SECRET` | from Step 3 |
| `ENCRYPTION_KEY` | from Step 3 |
| `BOT_BRIDGE_SECRET` | from Step 3 |
| `PUBLIC_URL` | `https://example.com` is fine for now (only used for dashboard links) |

Also check:

| Variable | Correct value | Why |
| --- | --- | --- |
| `GIT_REPO` | `https://github.com/mayamaya24982-boop/V2-MELO.git` | the install clones this |
| `GIT_BRANCH` | `main` | the deployment files are merged into `main` |
| `BOT_HTTP_PORT` | `0` | binds the port Pterodactyl allocated |
| `NODE_ENV` | `production` | leave alone |
| `DEFAULT_SEARCH_SOURCE` | `ytmsearch` | switch to `scsearch` if YouTube blocks the node |

> **`GIT_BRANCH` must be `main`** (or your own branch if you forked and
> customised MELO). The egg and the code it builds are both on `main`; pointing
> this at a branch that does not exist makes the install fail with
> `ERROR: no package.json in /mnt/server`.

---

## Step 6 — Run the install

The panel starts installing immediately. Open the server → **Console**, and switch
the log dropdown to **Install** (or wait on the "Installing" screen).

You will see, over roughly 3–8 minutes:

```
Cloning https://github.com/... (branch ...)
Installing dependencies...
Building shared packages...
Building the bot...
Install complete.
```

**Success looks like:** `Install complete.` and the server reaching
**Installed** / a green state. `apps/bot/dist/index.js` now exists.

If it stops early, read [Install problems](#install-problems) — the same four
causes account for almost every failure.

---

## Step 7 — Start the bot

Press **Start**. Watch the **Console** for these lines, in this order:

```
starting MELO
database ready            ← migrations applied
logged into Discord
MELO is ready             ← Pterodactyl marks the server "running" here
bridge server listening   ← the dashboard bridge, on the allocated port
```

**The bot is working when you see `MELO is ready`.** Go to Discord and type
`/play` — the command list should appear.

**You no longer need to register commands by hand.** On every boot the bot
reconciles Discord's global command list with the commands in the code, so a
deploy that adds, changes or removes a command fixes itself. Look for one of:

```
slash commands synchronised                       {"registered":38,"created":["newcmd"],…}
slash commands already in sync — no request sent   {"commands":38}
```

The second line means nothing changed, so no API request was made — that is the
normal path after a restart.

Two things worth knowing:

- **Global propagation is not instant.** On a *first* registration Discord can
  take up to an hour to show commands in a server. This is Discord's cache, not
  a bug; restarting the bot does not speed it up.
- **New servers need nothing.** When the bot joins a server it inherits the
  global commands automatically — there is no per-server registration and no
  command to run. The console logs `joined new guild …` with the guild ID.

If `/play` still does not appear after an hour, run the diagnostic. It only
reads — it never registers or deletes anything — and it tells you which of the
five causes you actually have:

```bash
npm run commands:inspect
```

Expected output when everything is correct:

```
── identity ─────────────────────────────────────────────
  token belongs to application : 123456789012345678
  DISCORD_CLIENT_ID is         : 123456789012345678
  ✓ they match

── global commands (these are what every server inherits) ─
  registered globally: 37
  in code: 37
  ✓ Discord matches the code exactly

  ✓ DISCORD_DEV_GUILD_ID is empty — global registration only, which is correct for production.
```

Reading the result:

| What it says | What it means | Fix |
| --- | --- | --- |
| `registered globally: 0` | never registered | restart the bot, look for `slash commands synchronised` |
| `missing from Discord` > 0 | code has commands Discord does not | restart, or `npm run register:commands` |
| `MISMATCH` on the two ids | token and `DISCORD_CLIENT_ID` are different applications | set `DISCORD_CLIENT_ID` to the token's id |
| `DISCORD_DEV_GUILD_ID is set to …` | commands were only registered in **one** server | **clear that variable and restart** |
| everything ✓ but `/play` absent | Discord's own cache | wait up to 1 h; re-inviting does **not** help |
| `Could not reach the Discord API` | network, not auth | check outbound HTTPS/443 from the node |

> **The dev-guild trap.** `DISCORD_DEV_GUILD_ID` publishes commands to **one**
> server for instant testing. While it is set, every other server gets nothing
> from it, which looks exactly like "the bot works but commands are missing".
> Leave it **empty** in production. This is the single most common cause.

> You cannot type this into the Pterodactyl **Console** — that writes to the
> running bot's stdin, not a shell. Use a **scheduled task**, or SSH into the node
> and run it inside the container.

If all else fails, run the manual sync once and read the error it prints:

> **Console** tab → type `npm run register:commands` → Enter.

Set `DISCORD_DEV_GUILD_ID` to your server's ID to publish commands to that one
server instantly while testing.

At this point **the bot is online**. Music does not work yet — that is Step 8.

---

## Step 8 — Music (Lavalink)

The bot tolerates a missing Lavalink node: it stays online and `/play` reports
that no audio node is available. You add Lavalink when you want audio.

### 8a. Create a second server

**Admin → Servers → Create New**:

| Field | Value |
| --- | --- |
| **Server Name** | `MELO Lavalink` |
| **Memory** | `1024` MB |
| **Disk** | `2000` MB |
| **Nest → Egg** | `MELO` → `Lavalink 4` |
| **Docker Image** | `ghcr.io/pterodactyl/yolks:java_21` |
| **Default Allocation** | **note the port** — call it `<LAVA_PORT>` |

Set the egg variables:

| Variable | Value |
| --- | --- |
| `LAVALINK_VERSION` | `4.3.0` (or `latest`) |
| `LAVALINK_PASSWORD` | **exactly** what you put in the bot's `LAVALINK_PASSWORD` |

Install it, then **Start**. The egg writes `application.yml` for you, already
bound to `<LAVA_PORT>` with your password. Success looks like:

```
Lavalink is ready to accept connections.
```

### 8b. Point the bot at it

Pterodactyl runs each server in its own container, so the bot cannot use
`127.0.0.1`. Edit the **bot's** startup variables:

| Variable | Value |
| --- | --- |
| `LAVALINK_HOST` | your **node's public IP** (the same address you open the panel on) |
| `LAVALINK_PORT` | `<LAVA_PORT>` |
| `LAVALINK_PASSWORD` | the same password |
| `LAVALINK_SECURE` | `false` |

Restart the bot. `lavalink node connected` in its console means audio works.

> If it stays disconnected: the port is not open in the node's firewall. Open
> `<LAVA_PORT>` **TCP** on the node's host and at your hosting provider.

---

## Install problems

Four causes account for nearly every failed install. Match the console output.

| Console says | Cause | Fix |
| --- | --- | --- |
| `npm: not found` | install ran in an image without Node | use the current egg — it installs in `nodejs_22` |
| `ERROR: no package.json in /mnt/server` | `GIT_REPO` empty or not cloneable | set a public `GIT_REPO`; private repos need a token in the URL |
| `ERROR: apps/bot/dist/index.js was not produced` | the build failed above this line | scroll up — the real error is earlier |
| `<VAR>: unbound variable` | an egg variable was empty | set every variable from Step 5 |

---

## Start problems

| Console says | Cause | Fix |
| --- | --- | --- |
| `Invalid MELO environment configuration: … DISCORD_TOKEN` | token empty or too short | re-paste `DISCORD_TOKEN` |
| `Invalid … SESSION_SECRET` | secret shorter than 24 chars | regenerate with Step 3 |
| `database migration failed` | `DATABASE_URL` unreachable / wrong SSL | test the string from the node; set `DATABASE_SSL` correctly |
| `An invalid token was provided` | token reset or copied wrong | reset the token in the portal and update the variable |
| exits instantly, no output | wrong startup command | it must be `NODE_ENV=production node apps/bot/dist/index.js` |
| `database ready` then silence | Discord connection blocked | the node must allow outbound HTTPS to `discord.com` |

**Do not raise the restart limit to "fix" a crash loop.** A crash loop is a
config error, and the console already tells you which one.

---

## Adding files to your server

Every server has its own **File Manager** at **Server → Files**. There are five
ways to put a file there, and they are not interchangeable.

### 1. Upload from your computer

**Files → Upload** (the cloud icon), then drag files in or pick them.

Files go **straight to Wings**, not through PHP — so PHP's
`upload_max_filesize` is irrelevant here. The real limit is Wings' own config:

```yaml
# /etc/pterodactyl/config.yml  on the node
api:
  upload_limit: 100   # megabytes, per file
```

Above that you get a *"File is too large to upload"* error. Raise it **on the
node** and restart Wings — changing anything in the panel has no effect.

Uploading into a folder that already has a file of the same name **overwrites**
it silently. There is no prompt.

### 2. Create an empty file and edit it

Best for `.env` files, JSON and small configs.

1. **Files → New File** → type the name, e.g. `.env` → **Create**
   (In most browsers you can cancel the editor that opens.)
2. Click the file's name → the editor opens → paste your content → **Save**.

> **MELO note:** you rarely need a `.env` on Pterodactyl. Panel startup
> variables are injected as real environment variables, and the bot only fills
> *gaps* from `.env` (`loadDotEnv` skips any key already set). So **panel
> variables always win** and a `.env` cannot override them — verified. Use the
> Startup tab, not a `.env`.

### 3. Download a file straight from a URL

The fastest route for a jar or an archive, and it runs on the node so it is not
limited by your connection.

1. **Files** → click the **Pull File** button (globe icon).
2. **URL** → e.g.
   `https://github.com/lavalink-devs/Lavalink/releases/download/4.3.0/Lavalink.jar`
3. **File name** → must include the extension, e.g. `Lavalink.jar`.
4. **Directory** → `/` for the server root.
5. **Pull**.

The download happens asynchronously; watch the file appear in the list.

> The URL must be publicly reachable from the node. A GitHub *release* link
> works; a browser-saved page or a link behind a login does not.

### 4. SFTP — for many files, or folders

**Server → Settings → SFTP Details** shows the host, port (`2022` by default),
username and a launcher command. The username is the long string such as
`admin.<server-uuid>`, not your email.

```bash
sftp -P 2022 admin.abc123@<node-ip>
put ./my-plugin.jar /plugins/
put -r ./config/ /config/
```

Use the password from the panel, not your account password, unless you have
uploaded SSH keys.

SFTP is the only practical way to upload a **directory tree** — the web uploader
accepts files only. To move a whole tree without SFTP, zip it, upload the
archive with **File Manager → ... → Compress/Decompress**.

### 5. Via the install script

If a file should exist on *every* server built from an egg, do not upload it —
put it in the egg's install script. That is how the Lavalink egg writes its
`application.yml`, and it is why the file is correct on every install.

### Which one for MELO?

| Goal | Method |
| --- | --- |
| Change a config value for the bot | **Startup variables** — not a file |
| Upload a Lavalink plugin jar | **Pull File**, into `/plugins/` |
| Bring your own `application.yml` | Upload it **before** first install |
| Change many files | **SFTP** |
| Make it permanent for all servers | the **egg's install script** |

> **The `application.yml` trap.** The Lavalink egg only writes its config when
> the file does **not** exist:
>
> ```bash
> if [ -f application.yml ]; then
>   echo "Keeping the existing application.yml"
> ```
>
> So uploading your own is supported — but if you want the generated one back,
> **delete** `application.yml` and run **Reinstall**. Reinstall does not wipe
> files (`server/install.go`: *"does not touch any existing files … other than
> what the script modifies"*), so your uploads survive it. Only **deleting the
> server** removes everything.

## Optional — the dashboard

Skip this unless you want the web UI. It is a **separate server** and needs the
same `DATABASE_URL`.

1. Import `egg-melo-dashboard.json`, create a server with
   ≥ `2048` MB memory and `4000` MB disk.
2. Set its variables: the same `DATABASE_URL`, `DISCORD_CLIENT_ID`,
   `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY`,
   `BOT_BRIDGE_SECRET`.
3. Set `BOT_INTERNAL_URL` to `http://<node-ip>:<bot-allocation>` — the bot's
   allocation from Step 5, **not** `:8787`.
4. Set `PUBLIC_URL` to the dashboard's public URL.
5. In the Discord portal → **OAuth2 → Redirects**, add:
   `https://<your-dashboard-url>/api/auth/callback`
6. Open that URL in a browser: Node's `http` cannot do HTTPS, so use Nginx with
   a certificate in front of it. Never put your Discord client secret on a
   plain-HTTP address.

Full details and the networking caveats: [`docs/DEPLOY-PTERODACTYL.md`](./DEPLOY-PTERODACTYL.md).

---

## Updating the bot

Open the server → **Startup** → change `GIT_BRANCH` if needed → then use the
panel's **Reinstall** button. Reinstalling keeps the database; it only rebuilds
the code.

---

## Quick checklist

- [ ] Discord app created, bot invited, **Message Content Intent** on
- [ ] Postgres created, connection string tested from the node
- [ ] `SESSION_SECRET`, `ENCRYPTION_KEY`, `BOT_BRIDGE_SECRET` generated
- [ ] Bot egg imported (no 500)
- [ ] Server created with `nodejs_22`, `GIT_REPO`/`GIT_BRANCH` set
- [ ] Install reached `Install complete.`
- [ ] Console shows `MELO is ready`
- [ ] `/play` appears in Discord (else run `npm run register:commands`)
- [ ] *Music:* Lavalink server running, `LAVALINK_HOST` = node IP, port open
- [ ] *Optional:* dashboard behind HTTPS with the OAuth redirect registered
