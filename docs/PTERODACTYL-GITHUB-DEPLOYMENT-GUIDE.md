# Hosting any project on Pterodactyl using GitHub

A complete deployment guide: from a project folder on your computer to a
running process on a Pterodactyl panel, with GitHub carrying the code.

Written for someone who has deployed before *nothing*. Every claim that matters
has been checked against the Pterodactyl panel and Wings source, because the
common internet advice on several of these points is wrong.

---

## Contents

1. [Understanding the hosting process](#1-understanding-the-hosting-process)
2. [What exactly to put in the GitHub repository](#2-what-exactly-to-put-in-the-github-repository)
3. [What must never be uploaded](#3-what-must-never-be-uploaded)
4. [Creating the repository](#4-creating-the-repository)
5. [Setting up the server in Pterodactyl](#5-setting-up-the-server-in-pterodactyl)
6. [Connecting GitHub to Pterodactyl: three methods](#6-connecting-github-to-pterodactyl-three-methods)
7. [The directory layout inside the server](#7-the-directory-layout-inside-the-server)
8. [Installing dependencies, per language](#8-installing-dependencies-per-language)
9. [Startup configuration](#9-startup-configuration)
10. [Starting the server and troubleshooting](#10-starting-the-server-and-troubleshooting)
11. [Updating a deployed project](#11-updating-a-deployed-project)
12. [Resource planning](#12-resource-planning)
13. [Final checklist](#13-final-checklist)

---

## 1. Understanding the hosting process

### What is Pterodactyl Panel?

Pterodactyl is **two programs**, and confusing them causes most beginner
problems:

| Piece | What it is | Where it runs |
| --- | --- | --- |
| **Panel** | A PHP/MySQL web application — the website with the login, the server list, the console, the file manager | A normal web server |
| **Wings** | A Go daemon that actually creates Docker containers, runs your process, streams its console | On every **node** (the machine that has the CPU and RAM) |

The Panel never runs your code. It stores configuration in a database and asks
Wings to do things. When you press **Start**, the Panel tells Wings, Wings starts
a Docker container, and your process runs inside it.

```
you (browser)  →  Panel (website)  →  Wings (daemon)  →  Docker container  →  your code
```

### What is a Pterodactyl "server"?

Not a physical machine. A **server** in Pterodactyl is a *record* describing one
container:

- which Docker image to run
- how much memory, CPU and disk it may use
- which **allocation** (IP + port) is exposed to the internet
- which startup command to run
- a set of environment variables
- a directory on the node that holds your files

Every server is isolated. Two servers on the same node **cannot** reach each
other on `127.0.0.1`. This single fact breaks most naive multi-service setups.

### What is GitHub, and what is a repository?

GitHub hosts **Git repositories**: versioned folders of code. A repository is
just a directory tree plus its history. You can also download it as a ZIP.

The important distinction for this guide:

- **GitHub stores code.**
- **Pterodactyl runs a copy of that code inside a container.**

GitHub is not a host. It never runs your project.

### How GitHub connects to Pterodactyl

There is **no built-in "deploy from GitHub" button** in Pterodactyl 1.x. The
connection is always one of:

1. you download a ZIP and upload its contents, or
2. a script downloads the repository **inside the install container**, or
3. a script runs `git pull` — but only if Git exists in the runtime image *and*
   the shell is reachable.

The third is where most tutorials go wrong; see
[Method B](#method-b--git-clone).

### Manual upload vs. download-from-GitHub

| | Manual upload (ZIP / SFTP) | Download from GitHub |
| --- | --- | --- |
| Who does the work | you, every time | the server, automatically |
| Repeatable | no | yes, byte-for-byte |
| Survives "Reinstall" | yes (files are kept) | yes, it re-downloads |
| Good for | one-off scripts, binaries, your own edits | anything from a repository |
| Bad for | keeping a server in sync | local changes you made in the file manager |

The professional answer: **automate the download, keep secrets out of the
repository, and never hand-edit files you can regenerate.**

### How a project actually runs

The lifecycle of a server is:

1. **Create** — the Panel writes the server record.
2. **Install** — Wings runs the egg's *install script* in a throwaway container.
   Only `/mnt/server` (which is your server directory) is kept.
3. **Start** — Wings starts the *runtime* container from the egg's Docker image
   and executes the *startup command*.
4. **Run** — your process inherits the egg's variables as environment variables.

Two containers, two different images, and only one of them keeps files. This is
the mental model everything else depends on.

---

## 2. What exactly to put in the GitHub repository

### The short answer

Upload the **contents** of your project folder — not the folder itself, and not
individual hand-picked files.

The test is simple: *if someone clones the repository, is the top level their
project root?* If the first thing inside is `project/`, the structure is wrong.

```
✅ correct                      ❌ wrong
project/                        project/
├── package.json                └── my-bot/
├── src/                            ├── package.json
└── .gitignore                      └── src/
```

The wrong one still runs — but only if the startup command knows about the extra
level, and every command in every tutorial will then be wrong. Fix it now.

### A realistic Node.js repository

```
my-bot/
├── .github/
│   └── workflows/ci.yml          optional: automated tests
├── src/
│   ├── index.ts                  the entry point
│   ├── commands/
│   └── config/
├── assets/
│   └── logo.png                  small; large media belongs in releases
├── tests/
├── package.json                  MANDATORY
├── package-lock.json             MANDATORY for reproducible installs
├── tsconfig.json                 if TypeScript
├── .env.example                  MANDATORY (template, no real values)
├── .gitignore                    MANDATORY
├── README.md                     strongly recommended
└── LICENSE                       optional
```

### A realistic Python repository

```
my-app/
├── app/
│   ├── __init__.py
│   └── main.py                   entry point
├── tests/
├── requirements.txt              MANDATORY
├── .env.example
├── .gitignore
└── README.md
```

### Mandatory vs. optional

| File | Needed when | Notes |
| --- | --- | --- |
| Source code | always | the actual project |
| `package.json` | Node.js | declares the start script and dependencies |
| `package-lock.json` | Node.js | without it every install differs |
| `requirements.txt` | Python (pip) | without it the install cannot know what to fetch |
| `.gitignore` | always | see section 3 |
| `.env.example` | always, if you use env vars | documents *names*, never values |
| `README.md` | always | future-you will not remember the start command |
| `tsconfig.json` / `pyproject.toml` | if the language uses it | build configuration |
| `Dockerfile` | **only** for Docker-based eggs | a normal Pterodactyl server does not read it |
| `LICENSE` | public repos | optional for private |

> **`Dockerfile` is not magic on Pterodactyl.** Pterodactyl does not build your
> Dockerfile. It either runs the image named in the egg, or your build image must
> already exist in a registry. A Dockerfile in the repo is useful only if you
> intend to publish an image.

### Do not commit generated output

`dist/`, `build/`, `.next/`, `out/`, `__pycache__/`, `*.pyc` — these are
*rebuilt inside the server*. Committing them creates drift: the moment someone
edits a source file, the committed build is stale and the server runs old code
while the repository looks current.

**Exception:** if the server cannot build (no compiler in the runtime image, no
dev dependencies allowed by the host), committing the build output is a
deliberate trade-off. Document it in the README.

---

## 3. What must never be uploaded

### The four never-evers

| Never commit | Why |
| --- | --- |
| `.env` | it holds real secrets; git history is forever and public forks inherit it |
| `node_modules/` | 100–700 MB, machine-specific, rebuildable from the lockfile |
| `venv/`, `.venv/` | absolute paths baked in; broken in any container |
| Bot tokens, API keys, database URLs | anyone with the repo can impersonate you |

A leaked **Discord bot token** means anyone can run your bot. A leaked
**database URL** means anyone can read and delete your data. Rotating them is
the only fix — deleting the commit is not enough, because clones exist.

### A proper `.gitignore`

Start from GitHub's templates
([github/gitignore](https://github.com/github/gitignore)) — here is an
everything version:

```gitignore
# --- secrets (the most important lines in this file) ---
.env
.env.*
!.env.example
*.pem
*.key
secrets/

# --- Node.js ---
node_modules/
npm-debug.log*
.yarn/
.pnpm-store/

# --- build output ---
dist/
build/
out/
.next/
*.tsbuildinfo

# --- Python ---
__pycache__/
*.py[cod]
.venv/
venv/
*.egg-info/

# --- editors and OS ---
.vscode/
.idea/
.DS_Store
Thumbs.db

# --- local databases and logs ---
*.sqlite
*.db
logs/
*.log
```

Notes on the two subtle lines:

- `.env.*` catches `.env.local`, `.env.production`, …
- `!.env.example` **re-includes** the template, so you can still commit it.
  Order matters: a later `!` rule overrides an earlier ignore.

### Verify before your first push

```bash
git status --ignored --short | head -40   # see what is ignored
git check-ignore -v .env                  # confirm .env is ignored
```

If `.env` was already committed once, ignoring it now changes nothing — the file
is still in history. Either rewrite history (`git filter-repo`) or, more
sensibly, **rotate every secret in it**.

### Managing environment variables safely

The pattern that scales:

| Environment | Where values live |
| --- | --- |
| Your laptop | `.env` (ignored by git) |
| GitHub | **nowhere** — only `.env.example` with empty or fake values |
| Pterodactyl | the server's **Startup variables** |

On Pterodactyl, panel variables are injected as real environment variables, so
**most projects need no `.env` at all on the server**. Never upload secrets
through the file manager when the Startup tab already accepts them: file manager
uploads are visible in the file listing, and some hosts include files in
backups and support tickets.

---

## 4. Creating the repository

### 4.1 Create an account

[github.com/signup](https://github.com/signup). Enable two-factor
authentication — your repo is the keys to your deployment.

### 4.2 Create a repository

**New repository** → name it → choose visibility → **do not** tick
"Add a README" if you are about to push an existing folder (it creates a
conflict on the first push).

**Public vs. private:**

| | Public | Private |
| --- | --- | --- |
| Anyone can read and clone | yes | no |
| Server can clone without credentials | **yes** | **no** |
| Free | yes | yes |

This matters directly: if your Pterodactyl installer runs `git clone`, a
**private** repo needs a credential inside the container — see
[Method B](#method-b--git-clone). For a first deployment, public is materially
simpler.

### 4.3 Upload method 1 — the website

Good for a handful of files, or when you have no Git installed.

1. Open the repository → **Add file → Upload files**.
2. Drag **the contents** of your project folder (not the folder).
3. **Important:** the browser cannot upload empty directories, and it will not
   upload files your `.gitignore` excludes — which is what you want.
4. Write a commit message → **Commit changes**.

For a large tree this is painful. Use Git.

### 4.4 Upload method 2 — Git commands (recommended)

```bash
cd /path/to/my-project
git init
git add .
git status                # ← READ THIS before committing
```

`git status` is the safety check. If you see `.env` or `node_modules/` in the
list, fix `.gitignore` **now** and re-run `git add .`.

```bash
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/<user>/<repo>.git
git push -u origin main
```

### 4.5 Verify the upload

- The repository's top level shows `package.json` (or `requirements.txt`) — not
  a single nested folder.
- `.env` is **absent**; `.env.example` is present.
- `node_modules/` is absent.
- The file count looks plausible, not suspiciously small.

```bash
git ls-files | wc -l          # how many files are tracked
git ls-files | grep -i node_modules   # should print nothing
```

### 4.6 Copy the repository URL

Green **Code** button → HTTPS → copy. It ends in `.git`:

```
https://github.com/user/repo.git
```

### 4.7 The ZIP download option

**Code → Download ZIP** gives you `repo-main.zip`. Useful for manual uploads.
The ZIP contains a **single top-level folder** — this is the source of the
nested-folder mistake in [Method A](#method-a--zip-upload).

### 4.8 Managing updates

```bash
git add .
git commit -m "describe the change"
git push
```

That is the entire workflow. Section 11 covers getting those changes onto the
server.

---

## 5. Setting up the server in Pterodactyl

### 5.1 Log in

`https://panel.example.com` → your account. Administrators additionally get an
**Admin** area (cogs icon, top right); ordinary users do not.

### 5.2 Create or obtain a server

- **Server owner** (you, if a host gave you a server): it already exists in your
  list. You can create more only if your limits allow.
- **Administrator**: **Admin → Servers → Create New**.

Admin-only fields: node, allocation pool, resource limits, egg, Docker image.
Server-owner fields: startup variables, files, backups, SFTP, and **Reinstall**
(`settings.reinstall` is a server permission, not an admin one).

> **The "owner id field is required" error.** On the creation form, *Server
> Owner*, *Node* and *Allocation* are **search boxes**, not dropdowns. The script
> sets `minimumInputLength: 2`, so clicking them shows an empty field and there
> is no list to browse. If you submit without typing, the panel reports *"There
> was an error validating the data provided. The owner id field is required."*
>
> Type at least two characters of the user's email, then choose the result. If
> nothing matches, the page's AJAX (`/admin/users/accounts.json`) is failing —
> usually blocked JavaScript, or the panel has no other user to select.
>
> Note also that **egg variables cannot be set on this form.** Create the server
> first, then fill them on the server's **Startup** tab.
>
> **MongoDB, Redis and friends.** The panel's per-server **Databases** feature is
> MySQL/MariaDB only — it provisions databases by issuing MySQL statements
> (`DatabaseRepositoryInterface::createDatabase`/`createUser`), and there is no
> engine selector. A non-MySQL database must run as **its own server with its own
> egg**, which gives it its own port, so your app reaches it at the **node's IP**,
> never `127.0.0.1`. See [`HOST-MONGODB-PTERODACTYL.md`](HOST-MONGODB-PTERODACTYL.md).

### 5.3 Choose the egg

An **egg** is the recipe: Docker images, install script, startup command,
variables. Choose one matching your language:

| Your project | Image family |
| --- | --- |
| Node.js / TypeScript / Discord bot | `ghcr.io/pterodactyl/yolks:nodejs_22` |
| Python | `ghcr.io/pterodactyl/yolks:python_3.12` |
| Java | `ghcr.io/pterodactyl/yolks:java_21` |
| Go (prebuilt binary) | `ghcr.io/pterodactyl/yolks:go_1.23` |

If your host has no suitable egg, an administrator must import one — an
ordinary user cannot edit eggs. See section 6, Method C.

### 5.4 Understand Docker images

The image is the **operating system + language runtime** your process sees.
It is not your code, and it is not updatable from inside.

- The tag must exist. `nodejs_debian_22` looks plausible and does not exist;
  the published tag is `nodejs_22`.
- **Anything you install at runtime with `apt`/`apk` disappears on restart.**
  If you need a system package, it must be in the image.
- The image must contain a user named `container` with home `/home/container`.
  All official yolks do; a random `ubuntu:latest` does not and will fail.

Custom images require a registry and an admin to add them to the egg.

### 5.5 Startup command

This is the command Wings runs on every start. It is **not a shell** — more on
that in section 9. Basic shapes:

```bash
# Node.js
node src/index.js

# Node.js built project
NODE_ENV=production node dist/index.js

# Python
python3 app/main.py
```

### 5.6 Configure variables

**Startup** tab. These become environment variables. Set secrets here, never in
a committed file. Most eggs mark required ones; an empty required variable is
the most common cause of an instant exit.

### 5.7 Memory, CPU, disk

| Resource | What it does | Trap |
| --- | --- | --- |
| **Memory** | hard cgroup limit; exceeding it = OOM kill | a Node build can need 2× the runtime figure |
| **CPU** | `100%` = one full core | `0` means unlimited on most setups |
| **Disk** | plan limit, enforced by the Panel | `node_modules` + build output is easily 1 GB |

### 5.8 Startup settings

In the egg (admin-only):

| Setting | Meaning |
| --- | --- |
| `config.startup.done` | the console string that means "started" — if it never matches, the server shows *starting* forever even when healthy |
| `config.stop` | how to stop: `^C` (Ctrl-C) or `command:stop` |
| `config.startup` crash detection | Wings restarts on an unexpected exit |

The `done` string is a real footgun. It must be a string your app actually
prints.

---

## 6. Connecting GitHub to Pterodactyl: three methods

### Method A — ZIP upload

The simplest, least repeatable.

1. **Code → Download ZIP**.
2. Extract locally.
3. **Open the extracted folder** — do not upload the folder.
4. File manager → **Upload** → select the files inside.
5. Confirm `package.json` sits in `/` (the server root), not `/repo-main/`.

**The trap:** the ZIP contains `repo-main/`. Uploading the folder yields
`/repo-main/package.json`, and `node apps/bot/dist/index.js` fails with
`MODULE_NOT_FOUND`. To fix, select everything inside the folder — including
dotfiles like `.env.example`, which your file manager may hide.

**Upload limit:** uploads go to Wings, not PHP, so `upload_max_filesize` is
irrelevant. The real cap is on the node:

```yaml
# /etc/pterodactyl/config.yml
api:
  upload_limit: 100     # megabytes, per file, default
```

Changing it requires node/root access; a server owner cannot.

Use A when: one file, a binary, a quick fix, or no Git in the image.

### Method B — `git clone`

**The critical correction:** in Pterodactyl, the console is **not a shell**.
Wings writes what you type to the **stdin of your running process**:

```go
// wings, environment/docker/container.go
func (e *Environment) SendCommand(c string) error {
    ...
    _, err := e.stream.Conn.Write([]byte(c + "\n"))
```

So typing `git clone …` in the console sends the text to *your running app*. If
it is a Discord bot, it appears in chat as an unknown command. Nothing clones.

`git clone` therefore works only in three situations:

1. **Inside the install script** — this is the normal, correct method.
2. In an image whose **entrypoint is a shell** (`bash`, `sh`). Some generic
   eggs start a shell instead of an app; then the console really is a terminal.
   Ordinary application eggs (Node, Python, Java) do not.
3. With a custom egg you wrote. Admin-only.

**Method B done properly — download during install:**

In the egg's install script (admin-only), which runs in a throwaway container
that *does* have `git`:

```bash
#!/bin/bash
set -euo pipefail

cd /mnt/server

rm -rf /tmp/src
git clone --depth 1 --branch "${GIT_BRANCH:-main}" "${GIT_REPO}" /tmp/src
cp -a /tmp/src/. /mnt/server/
rm -rf /tmp/src

npm ci --include=dev --no-audit --no-fund
npm run build
```

`cp -a /tmp/src/.` with the trailing `/.` copies the **contents**, avoiding the
nested folder. The Yolk install images (`installers:alpine`) already contain
`git`, `curl` and `wget`.

**Private repositories:** never put a token in the script (it is readable by any
admin and ends up in exports). Use one of:

- a **deploy key** (read-only SSH key) installed in the container, or
- a GitHub **fine-grained token** stored as an egg variable with the value
  hidden, so it is a server secret rather than a literal in the script, or
- make the artifact public (a release asset) and `curl` it.

A token in a URL (`https://user:token@github.com/...`) leaks into logs.

**To get the updated code**, use **Reinstall** — it re-runs the install script.
Files are preserved except what the script overwrites.

### Method C — automated deployment

Does Pterodactyl support GitHub deployment out of the box? **No.** There is no
webhook receiver, no deploy key management, no build pipeline in Panel 1.x.

What actually exists:

| Approach | How | Notes |
| --- | --- | --- |
| **Reinstall button** | re-runs the install script, which re-clones | simplest real "deploy"; server-owner permission |
| **Scheduled restart** | Panel schedule, every N hours | does not fetch new code |
| **`git pull` in a shell-entrypoint image** | type it in the console | only if the image starts a shell |
| **Custom egg + `pull` step** | install script fetches on every start | doubles start time; guard it |
| **GitHub Actions → registry** | CI builds an image, you point the egg at it | needs admin + a registry |

A common safe middle ground: keep `GIT_BRANCH` as a **release branch** and press
**Reinstall** when you merge into it. You control *when* production changes,
and you never hand-edit files on the server.

**Webhooks into Pterodactyl do not exist** natively. Anything that claims
otherwise is a third-party integration layered on the Panel API.

### Comparing the three

| | A: ZIP | B: clone in install script | C: automation |
| --- | --- | --- | --- |
| Beginner difficulty | easy | medium | hard |
| Repeatable | no | **yes** | yes |
| Needs admin (egg edit) | no | **yes** | yes |
| Needs shell in console | no | no | often |
| Private repo | fine (you upload) | needs key/token | needs key |
| Recommended for | one-off files | **most projects** | teams with CI |

**Recommendation:** if you have admin access, use **Method B** — it is
repeatable, it needs no console shell, and **Reinstall** becomes your deploy
button. If you are only a server owner, use **Method A** and keep the ZIP
handy; you cannot edit eggs, so B is not available to you.

---

## 7. The directory layout inside the server

What you should see in the file manager, project root at `/`:

```
/                                ← the server root = /home/container
├── src/                         your code
├── node_modules/                created by npm install — never uploaded
├── package.json                 MUST be here, at the root
├── package-lock.json
├── .env                         optional; prefer Startup variables
├── logs/                        created at runtime
└── .gitignore  README.md
```

Rules:

1. **The project root is the server root.** Not `/project/`, not
   `/repo-main/`.
2. `package.json` belongs next to the code that uses it.
3. The entry point path in the startup command is **relative to the root** —
   `node src/index.js`, not `node /home/container/src/index.js`.
4. Configuration via environment variables, not committed files.
5. `node_modules/` is generated **inside** the server and must never be
   uploaded (different CPU architecture, different OS).

### Diagnosing a wrong structure

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Cannot find module '/home/container/index.js'` | entry file is elsewhere | check the real path; adjust the startup command |
| `npm ERR! enoent Could not read package.json` | `package.json` is one level down | move contents up: `mv repo-main/* .` and `mv repo-main/.[!.]* .` |
| `MODULE_NOT_FOUND` for a dependency | `npm install` never ran, or ran in the wrong directory | run it in the root, or Reinstall |
| Startup works but logs show an old version | stale committed `dist/` | rebuild, and stop committing build output |

Fixing the nested folder without a shell — use the **file manager**:

1. Enter `repo-main/`.
2. Select all (**Ctrl/Cmd-A**), **Move** → destination `/`.
3. Confirm the files are at `/`, then delete the empty `repo-main/`.

---

## 8. Installing dependencies, per language

Never mix these commands. Pick your language's column and stop.

### A. Node.js

| Command | Use it when |
| --- | --- |
| `npm install` | normal; updates the lockfile |
| `npm ci` | **deployments** — exact lockfile install, fails loudly if they disagree |
| `npm install --include=dev` | the build needs dev dependencies (TypeScript, bundlers) |
| `npm install --omit=dev` | runtime only, nothing to build |

`npm ci` is the correct deployment command: it is faster, deterministic, and it
refuses to silently install a different version than the lockfile. It requires
`package-lock.json` to exist and be in sync.

**In practice:** you usually need dev dependencies to build
(`tsc`, `vite`, `next`), then only production dependencies to run. So deploy
with `npm ci --include=dev` unless your image pre-builds.

`node_modules/` is always created on the server, never uploaded.

**Node version:** the image decides. Match it to your project — a project using
ESM-only APIs may fail on an old image. Check with `node -v` in the install log
or console.

**Startup commands:**

```bash
node src/index.js                       # plain JS
NODE_ENV=production node dist/index.js  # built/compiled
npm start                               # runs package.json's "start" script
```

### B. Python

```bash
pip install -r requirements.txt
```

**Virtual environments inside a container:** Pterodactyl already isolates your
process, and `/` is ephemeral — only the server directory persists. So a
`venv/` inside `/home/container` survives restarts but:

- it is architecture-specific: never upload it, always create it on the server
- it makes commands longer (`venv/bin/python`)
- the simplest reliable form is a plain `pip install` into the image's Python

If you use one anyway:

```bash
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python app/main.py
```

**Python version:** from the image (`python_3.11`, `python_3.12`, …). A project
using `match` needs ≥3.10; pinned `numpy` wheels may not exist for a new minor.

**Startup:**

```bash
python3 app/main.py
python3 -m app
```

Long-running web apps need a real server (`gunicorn`, `uvicorn`), not
`flask run` in production.

### C. Other languages

**Java** — the egg or install script downloads a `.jar`; run it with
`java -Xms128M -Xmx{{SERVER_MEMORY}}M -jar server.jar`. Use `{{SERVER_MEMORY}}`
rather than a hardcoded heap so the JVM respects the allocation. Java 17+ is
required by modern Spring/Lavalink builds.

**Go** — ship a **prebuilt Linux binary** and run `./app`. Building inside the
server needs the Go toolchain in the image; cross-compile locally instead
(`GOOS=linux GOARCH=amd64 go build`). Go binaries are static, so this is one of
the easiest deployments.

**PHP** — usually a web app behind Nginx. Or a CLI worker with
`php artisan queue:work --no-interaction`. `composer install
--no-dev --optimize-autoloader` is the production form. PHP's `public/` must be
the web root, never the project root.

**Rust / C++** — build on the server only if the image has `cargo`/`gcc` and you
have RAM for it; otherwise upload the release binary. Compiling can use far more
memory than running.

---

## 9. Startup configuration

### The startup string is not always a shell

Wings does not execute the startup string itself — it passes it to the image's
**entrypoint**, and the two official families handle it differently. This is
measured behaviour, not theory:

| Entrypoint style | Example image | `KEY=value cmd` | pipe `\|` | `&&` |
| --- | --- | --- | --- | --- |
| `eval ${STARTUP}` | `nodejs_22` | ✅ | ✅ | ✅ |
| `exec env ${PARSED}` | `java_21` | ✅ | ❌ `env: 'ECHO': No such file` | ⚠️ mangled across lines |

Both expand `{{VAR}}` → `${VAR}` first, so **variable expansion works
everywhere** and a leading assignment (`NODE_ENV=production node app.js`) always
works.

But on the `exec env` images, `A && B` is torn apart and `cmd | filter` fails
outright. So the safe rule is:

> **Do not put shell logic in the startup command.** Variable expansion and one
> leading `KEY=value` are portable; pipes, `&&`, redirects and `if` are not.
> Put those in a `start.sh` in your repository and run `bash start.sh`.

Two placeholder syntaxes exist and they are not interchangeable:

| Where | Syntax | Replaced by |
| --- | --- | --- |
| **Startup command** | `{{VAR}}` | the daemon, per start |
| **Install script** | `$VAR` / `${VAR}` | the shell, at install time |
| Configuration files (egg parser) | `{{env.VAR}}` | the Panel |

And these are **injected by Wings** and must never be declared as egg variables:
`SERVER_MEMORY`, `SERVER_IP`, `SERVER_PORT`, `STARTUP`, `TZ`, `P_SERVER_LOCATION`,
`P_SERVER_UUID`, `P_SERVER_ALLOCATION_LIMIT`, `USER`, `HOME`. Declaring one as an
egg variable makes the Panel **reject the egg on import with a bare 500**.

### The allocation port vs. the internal port

This is the single most misunderstood part of Pterodactyl networking.

- **Allocation** = the IP:port the Panel exposes to the internet.
- `SERVER_PORT` = that port, injected into every container.
- Your app's internal port is whatever you make it.

They only match if you make them match. Bind explicitly:

```bash
# Node.js — read the injected port, bind all interfaces
const port = process.env.PORT ?? process.env.SERVER_PORT ?? 3000;
server.listen(port, '0.0.0.0');
```

```python
# Python
import os
port = int(os.environ.get("PORT") or os.environ.get("SERVER_PORT") or 3000)
app.run(host="0.0.0.0", port=port)
```

**Two rules that cause most "it runs but I cannot reach it" failures:**

1. **Bind `0.0.0.0`, not `127.0.0.1`.** A process bound to loopback is
   unreachable from outside the container no matter what the firewall says.
2. **Use the allocation port, not a guess.** `3000` works only if `3000` is your
   allocation. With one allocation you get one public port; a second service
   needs a second allocation (admin-assigned).

### The working directory

Always `/home/container`, and it is already the default. Never `cd` inside the
startup command — use an absolute path in the command, or a wrapper script:

```bash
node /home/container/apps/bot/dist/index.js
```

### Practical examples

```bash
# Discord bot, TypeScript, built output
NODE_ENV=production node apps/bot/dist/index.js

# Discord bot, plain JS
node src/index.js

# Web app on the allocated port, HTTP only
node server.js

# Python worker with no public port
python3 -m app.worker

# Java with a heap tied to the allocation
java -Xms128M -Xmx{{SERVER_MEMORY}}M -jar server.jar

# Generic: re-run the install script's build every start (slow — use sparingly)
bash start.sh
```

---

## 10. Starting the server and troubleshooting

### Start and read the log

Press **Start**, then watch **Console**. Read it as a timeline:

1. image pull / container create
2. entrypoint output (Node version, working directory)
3. **your** process output
4. exit or ready

The **Install** log is a separate stream, shown while installing. If the console
is empty, the install is what failed — open the Install log, not the console.

### First check the process is even yours

If the last line is not from your code, your startup command never reached it.
That usually means a bad path in the command, or an image whose entrypoint
replaced it.

### Error → cause → fix

| Console output | Cause | Fix |
| --- | --- | --- |
| `Error: Cannot find module '/home/container/index.js'` | wrong entry path | fix the path in the startup command |
| `npm ERR! enoent ENOENT: no such file or directory, open '/home/container/package.json'` | wrong directory, or no files | check `package.json` is at `/` |
| `Error: Cannot find module 'express'` | dependencies never installed | `npm ci --include=dev` in the root |
| `SyntaxError: Cannot use import statement outside a module` | ESM without `"type": "module"` | add it to `package.json`, or rename to `.cjs` |
| `ModuleNotFoundError: No module named 'app'` | wrong working directory / no `__init__.py` | run from the root; add `__init__.py` |
| `EACCES: permission denied` | unreadable file or a binary without `+x` | `chmod +x` via the file manager |
| `EADDRINUSE: address already in use :::3000` | two processes on one port | stop the other process; or use the allocated port |
| listens, but unreachable from outside | bound to `127.0.0.1` | bind `0.0.0.0` |
| `Killed` / `signal SIGKILL` with no error | OOM — the memory limit | raise memory or reduce usage |
| exits instantly, no output at all | empty required variable | fill the Startup tab |
| `env: 'ECHO': No such file or directory` | a pipe in the startup command on an `exec env` image (Java) | move the logic into `start.sh` |
| only the first half of `A && B` ran | `&&` in the startup command | same — use a wrapper script |
| `npm: not found` in the Install log | install image has no Node | use a `nodejs_*` install image |
| `<VAR>: unbound variable` in the Install log | install script under `set -u` | give every variable a default |
| `Could not resolve host` | no DNS/egress from the node | node network, or a firewall on the host |
| server stuck on *installing* | install script exited non-zero | read the Install log; it names the failing line |
| server stuck on *starting* (logs healthy) | `config.startup.done` never matches | the egg's ready string is wrong — admin fix |
| crash loop on restart | genuine startup error | **do not raise the restart limit**; fix the error it prints |

### Permission errors, properly

Files inside the container are owned by the `container` user. If you uploaded
with root over SFTP, your process may be unable to write. Fix ownership with the
file manager or by recreating the file as the container user. Avoid `chmod 777`
— it hides the real problem and is a security hole.

### Install failures, methodically

1. Open the **Install** log, not the console.
2. Find the **first** error, not the last line.
3. Check in this order: did the download/clone succeed → did dependency
   installation succeed → did the build succeed → does the expected artifact
   exist.
4. Fix the cause and **Reinstall** — the install container is disposable, so
   re-running is free.

---

## 11. Updating a deployed project

### The safe order

```
edit → commit → push → (verify build) → deploy to server → restart → check logs
```

### Updating, by method

| Method | How to deploy the update |
| --- | --- |
| **A: ZIP** | upload the changed files over the old ones, then restart |
| **B: clone in install script** | press **Reinstall**, then **Start** |
| **C: automation** | merge to the tracked branch, then trigger your pipeline |

**Reinstall is the deploy button** for Method B. It re-runs the install script
and **does not delete your files** — Wings only removes what the script itself
overwrites. Uploaded config and the server directory survive. Deleting the
*server* is what removes everything.

### Dependencies

- New entries in `package.json`/`requirements.txt` → reinstall, do not restart.
- Never copy `node_modules` between machines or images.

### Backups — do this before every deploy

1. **Panel → Backups → Create Backup**, or
2. File manager → select the config files → **Compress** and download the zip,
   or
3. SFTP the directory down.

Keep the database in a separate provider's backup too if you use Postgres/MySQL —
Pterodactyl backups cover **files**, not an external database.

### Not losing configuration

| Config type | Where it lives | Survives Reinstall? | Survives server delete? |
| --- | --- | --- | --- |
| Startup variables (secrets) | Panel database | ✅ yes | ❌ no |
| Files you uploaded | server directory | ✅ yes | ❌ no |
| Files the install script writes | server directory | ⚠️ if the script overwrites | ❌ no |
| `node_modules` | server directory | replaced | ❌ |
| Database data (external) | elsewhere | ✅ | ✅ |

Two rules:

1. **Secrets in Startup variables, not files.** A reinstall regenerates files;
   it does not touch variables.
2. **Anything the install script overwrites must come from the repository** —
   never edit those files on the server expecting them to persist.

---

## 12. Resource planning

Ranges that reflect ordinary use. Real usage depends on the project, the
dependency count, and whether you build on the server — measure, do not guess.

| Project | RAM | Disk | CPU | Notes |
| --- | --- | --- | --- | --- |
| Small Node/Python script | 256–512 MB | 1 GB | 50–100 % | no build step, few deps |
| Discord bot (small guilds) | 512 MB–1 GB | 1–2 GB | 100 % | Node + discord.js ≈ 150–300 MB idle |
| Discord bot with a dashboard | 1–2 GB | 2–4 GB | 100 % | Next.js build alone wants ~1 GB |
| Python app (Flask/FastAPI) | 512 MB–1 GB | 1–2 GB | 100 % | more with pandas/scientific deps |
| Web app (Node + frontend build) | 1–2 GB | 2–4 GB | 100–200 % | the **build** is the peak, not runtime |
| Java app (JVM) | 1–2 GB | 2 GB | 100 % | heap ≤ ~75 % of the allocation |
| Larger app / database-backed | 2–4 GB | 4–10 GB | 200 % | plus the database elsewhere |

Practical notes:

- **Build-time resources exceed run-time resources.** A 300 MB Node service can
  need 1.5 GB to `npm ci` + build. If the host bills for peak, plan for the peak.
- **`node_modules` is the disk hog** — 200–700 MB for a typical app, more with
  native modules.
- **Network:** no per-server quota on most hosts. Outbound must reach `npm`,
  `pypi`, GitHub and your APIs; some hosts block egress — ask before you choose
  a database provider.
- **CPU `0`** = unlimited on most setups. `100` = one core.
- **Ask your host** for their node's CPU/steal profile before assuming a limit.

---

## 13. Final checklist

**Repository**

- [ ] Project root is the repository root (no nested `project/` level)
- [ ] `package.json` or `requirements.txt` at the top level
- [ ] Lockfile committed (`package-lock.json` / pinned `requirements.txt`)
- [ ] `.gitignore` covers `.env`, `node_modules/`, `venv/`, build output
- [ ] `.env.example` committed with names but no real values
- [ ] **No secrets in the repository or its history**
- [ ] `README.md` says how to install and start it
- [ ] Visibility chosen deliberately (private needs credentials to clone)

**Server**

- [ ] Correct egg for the language
- [ ] Docker image tag exists and matches the runtime version
- [ ] Memory/disk sized for **build**, not just runtime
- [ ] Allocation assigned; you know its port
- [ ] All required Startup variables filled
- [ ] No secret committed in a file instead of a variable

**Deployment**

- [ ] Files at `/`, not in a subfolder
- [ ] Dependencies installed on the server, not uploaded
- [ ] Build completed (if the project is compiled)
- [ ] Startup command path is correct and relative to `/`
- [ ] App binds `0.0.0.0` and uses the allocated port

**Verification**

- [ ] Console reaches your app's own output
- [ ] No error in the last 20 lines
- [ ] The ready/`done` string appears (or the panel would still say *starting*)
- [ ] Reachable from outside if it serves a port
- [ ] Reinstall tested once, and the server still runs afterwards

---

## References

- Pterodactyl Panel — <https://github.com/pterodactyl/panel>
- Pterodactyl Wings — <https://github.com/pterodactyl/wings>
- Yolks (Docker images) — <https://github.com/pterodactyl/yolks>
- Egg install scripts — <https://pterodactyl.io/community/config/eggs/creating_a_custom_egg.html>
- Community eggs — <https://pterodactyl.io/community/config/eggs/creating_a_custom_egg.html> and <https://github.com/pterodactyl/generic-eggs>
- GitHub `.gitignore` templates — <https://github.com/github/gitignore>

### Version notes

- Written against **Panel 1.11.x** and **Wings 1.11.x**. Paths and behaviours
  were verified in that source.
- **Panel 2.0** (beta) replaces nests with tags and moves egg import to the egg
  catalog. The concepts hold; the menus differ.
- `ghcr.io/ptero-eggs/installers:*` is the newer image namespace; older panels
  and eggs use `ghcr.io/pterodactyl/installers:*`. Both work; use whichever the
  egg declares.
