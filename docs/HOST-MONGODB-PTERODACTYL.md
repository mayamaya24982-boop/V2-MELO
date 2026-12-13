# Hosting MongoDB on Pterodactyl

For MELO, and for any other project that needs MongoDB on a Pterodactyl node you
control.

> **Read this first.** MELO's application code is written for **PostgreSQL**, not
> MongoDB. Hosting MongoDB here gives you a working, secure, backed-up database
> — it does **not** make MELO run on it. Connecting MELO to this database is a
> separate code change; see [Using it from MELO](#9-using-it-from-melo) at the end.

**Legend:** 🛡️ = panel administrator only · 👤 = server owner can do it

---

## 1. Why not use the built-in "Databases" tab

Pterodactyl has a per-server **Databases** feature, which looks like the obvious
place to add MongoDB. It cannot host MongoDB:

- every **Database Host** is reached through **PDO** over MySQL/MariaDB — the
  panel creates databases and users by issuing MySQL statements
  (`app/Contracts/Repository/DatabaseRepositoryInterface.php`,
  `createDatabase()` / `createUser()`)
- the field labels are *Host*, *Port*, *Username* — there is no engine selector

So MongoDB is hosted as its own **server** with its own egg, exactly like a game
server. The catch: it gets its **own container and its own port**, so your bot
cannot reach it over `127.0.0.1`. Section 5 covers this.

---

## 2. 🛡️ Import the egg

The egg ships in this repository: `deploy/pterodactyl/egg-mongodb.json`.

1. **Admin → Nests → Create Nest**, name it `Databases`.
2. Open the new nest → **Import Egg** → upload `egg-mongodb.json`.
3. Confirm the Docker images were imported:
   - `MongoDB 8` → `ghcr.io/pterodactyl/yolks:mongodb_8`
   - `MongoDB 7` → `ghcr.io/pterodactyl/yolks:mongodb_7`

The MongoDB yolk is the **official `mongo:8-noble` image** with a `container`
user added (`mongodb/8/Dockerfile`), so `mongod` and `mongosh` are both present.

> Importing an egg with a **reserved variable name** (`SERVER_PORT`, `SERVER_IP`,
> `USER`, `HOME`, `STARTUP`, `TZ`, …) fails with a bare **HTTP 500 "SERVER
> ERROR"**, not a useful message. This egg declares only `MONGO_PASSWORD`. If you
> edit it, run `node deploy/pterodactyl/validate-eggs.mjs` afterwards.

---

## 3. 🛡️ Create the server

**Admin → Servers → Create New.**

| Field | Value | Why |
| --- | --- | --- |
| Server Name | `mongo` | anything |
| Server Owner | **type 2+ characters of an email** | the field is an AJAX search box, not a list — see the deployment guide |
| Node | the node that runs your bot | keeps the database close |
| Default Allocation | a free allocation **on port 27017** | this becomes `SERVER_PORT`; `27017` keeps connection strings readable |
| Memory | `1024` MB | MongoDB's WiredTiger cache wants headroom |
| Disk | `3000` MB+ | your data plus indexes |
| CPU Limit | `100` % | |
| Nest → Egg | `Databases` → `MongoDB` | |
| Docker Image | `MongoDB 8` | |

Open the server → **Startup** tab → set **MongoDB Password** to a long random
value (`openssl rand -base64 32`). Then go back to the console and start it.

You should see MongoDB's own structured log end with:

```
{"msg":"Waiting for connections","attr":{"port":27017,...}}
```

That line is the egg's **done marker** (matching is case-insensitive). If the
server sits on *starting* forever, expand [Troubleshooting](#8-troubleshooting).

---

## 4. 👤 Create the admin user

`--auth` in the startup command makes MongoDB reject unauthenticated clients, so
the first user must be created over the **local** socket before any client
connects. From the server's **Console**:

```js
use admin
db.createUser({
  user: "melo",
  pwd: "<the MONGO_PASSWORD you set>",
  roles: [
    { role: "userAdminAnyDatabase", db: "admin" },
    { role: "readWrite", db: "melo" }
  ]
})
```

One line at a time; the console is not a shell, it is `mongosh`'s stdin.
`userAdminAnyDatabase` + `readWrite` on one database is enough for an
application and is far better than `root`.

Verify:

```js
db.auth("melo", "<password>")   // → { ok: 1 }
```

> If you get `command createUser requires authentication`, the console is
> already authenticated or `--auth` is not active. Check the Startup tab that
> `--auth` is really in the startup command.

---

## 5. 👤 Connect your app — the port problem

This is where most people get stuck, and it is not a MongoDB problem.

Your app and MongoDB are **separate containers** with separate network
namespaces. Inside the bot's container, `127.0.0.1:27017` is the **bot's own**
loopback — nothing is listening there. You must use the **node's real address**:

```
mongodb://melo:<password>@<node-ip>:27017/melo?authSource=admin
```

Find `<node-ip>` from the **Allocation**'s IP in the server panel (the same one
you SSH/SFTP to). Put it in your project's `.env`:

```dotenv
MONGODB_URI=mongodb://melo:password@203.0.113.10:27017/melo?authSource=admin
```

`authSource=admin` is **required** — the user was created in the `admin`
database, not in `melo`. Omitting it gives `Authentication failed`.

### Security: do not skip this

`--bind_ip 0.0.0.0` makes MongoDB reachable from the internet on that port. It is
protected by authentication, but it is still internet-facing. Prefer one of:

1. **Firewall the port** to your bot's node IP only:
   ```bash
   # on the node
   ufw allow from <bot-node-ip> to any port 27017 proto tcp
   ufw deny 27017/tcp
   ```
2. **Use a private network** between the two servers if your host offers one
   (many providers give a second, private interface).
3. **Hosted MongoDB instead** (Atlas free tier) — no port to expose at all.

Never leave `--auth` off on a public port. MongoDB's default is **no
authentication**; an exposed `mongod` is one of the most commonly ransomed
databases on the internet.

---

## 6. Stops, restarts and data safety

| Action | Effect on your data |
| --- | --- |
| Stop / Restart | none — see below |
| **Reinstall** | none. The panel only re-runs the install script, which creates `mongodb/` and touches nothing else |
| Delete server | **everything is deleted**, including `mongodb/` |
| Node rebuild | data survives, it lives on the node's disk under `/var/lib/pterodactyl/volumes/<uuid>` |

Why the egg stops cleanly — this is worth knowing because most MongoDB eggs get
it wrong:

- the startup command runs `mongod` in the **foreground**, so `mongod` is the
  container's main process
- `config.stop` is `^TERM`. The panel's
  `EggConfigurationService::convertStopToNewFormat()` only turns a stop value
  into a **signal** when it starts with `^`. A value like `SIGTERM` falls through
  to `type = command` and Wings writes the literal text `SIGTERM` into the
  process's **stdin**, which MongoDB never reads — the server then hangs until
  Wings force-kills it, and MongoDB can be killed mid-write
- with `^TERM`, Wings sends a real `SIGTERM`; MongoDB flushes and exits

Do not add `--fork` to the startup command. It would leave `bash` as PID 1, the
`eval`'d shell exits immediately, and the signal lands on the wrong process.

---

## 7. Backups

MongoDB has no egg-level backup button, but the panel's **Backups** tab copies
`/home/container` — which includes `mongodb/`. Two caveats:

1. Back up while the server is **stopped**, or take a `mongodump` with
   `mongosh`/`mongodump` so the files are consistent. Copying live WiredTiger
   files can produce a backup that will not start.
2. Prefer `mongodump` into a directory inside `/home/container`, then let the
   panel back that up:

   ```bash
   mongodump --uri="mongodb://melo:<password>@127.0.0.1:27017/melo?authSource=admin" \
             --out /home/container/dump-$(date +%F)
   ```

   Restore with `mongorestore --uri=... /home/container/dump-2026-01-01`.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Server stuck on **starting** forever | `--logpath` sends the log to a file, so the console never prints the done marker | remove `--logpath`; the egg already does not use it |
| `Authentication failed` from your app | `authSource` missing or wrong | append `?authSource=admin` |
| `connect ECONNREFUSED 127.0.0.1:27017` | the app is trying the local loopback | use the node IP from the allocation |
| `connect ETIMEDOUT <node-ip>:27017` | firewall / security group blocks the port | allow the bot node's IP; check `ufw status` on the node |
| `Address already in use` in console | something else on that port, or two `mongod` | change the allocation port, or stop the duplicate |
| `Data directory ... not found` | install script never ran | **Reinstall** the server |
| Console is silent after start | you edited the startup and kept `--logpath` | see the first row |
| Egg import gives **500 SERVER ERROR** | a variable name is reserved | rename it; `validate-eggs.mjs` catches this |
| Reinstall wiped the DB | it did not — you likely started a *new* server | check `mongodb/` over SFTP; data is under `/home/container/mongodb` |

---

## 9. Using it from MELO

Not yet possible without a code change. MELO's data layer is PostgreSQL:

| Current state | Count |
| --- | --- |
| SQL statements in `packages/db` | 70 |
| Positional `$1…` parameters | 245 |
| Postgres-only constructs | `ON CONFLICT` upserts ×11, `RETURNING`, `::jsonb`, `interval`, `ARRAY[]` |
| Schema features | `JSONB` ×8, `UUID` ×10, `TIMESTAMPTZ` ×28, `gen_random_uuid()` |

The architecture does make a port contained rather than scattered: every query
goes through one `SqlClient` interface and a `MeloDatabase` facade, and the
dashboard issues **zero** raw SQL of its own. A port would replace
`packages/db` (~1,900 lines) and its PGlite-backed test harness, translate
`ON CONFLICT` into `bulkWrite`/`findOneAndUpdate`, and drop the schema's foreign
keys and cascades into application code.

That work is tracked separately; this document only covers hosting the database.

---

## References

- Panel egg internals: `EggConfigurationService::convertStopToNewFormat()`,
  `EggVariable::RESERVED_ENV_NAMES` (pterodactyl/panel v1.11.11)
- Wings stop path: `environment/docker/power.go` `Stop()`/`Terminate()`,
  `environment/docker/container.go` `SendCommand()` (wings v1.11.13)
- MongoDB yolk: `pterodactyl/yolks` → `mongodb/8/Dockerfile` (`mongo:8-noble`),
  CI matrix builds tags `mongodb_7`, `mongodb_8`
- [MongoDB: enable access control](https://www.mongodb.com/docs/manual/tutorial/enable-authentication/)
- [MongoDB: backup with mongodump](https://www.mongodb.com/docs/database-tools/mongodump/)
