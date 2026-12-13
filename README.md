# MELO

**Your Music. Your Space. Your Sound.**

A Discord-native music bot: Lavalink 4.3 audio, 15-band equalizer and effect
studio, lyrics, playlists, fair-queue, and a companion dashboard.

```
apps/bot        Discord bot (Lavalink gateway, commands, Components V2 UI)
apps/dashboard  Companion web dashboard (Next.js)
packages/shared Types, filters, protocol, emoji, utils
packages/db     Postgres / PGlite data layer with migrations
database        SQL migrations
tests           Vitest suites (unit + PGlite integration)
docs            Design system notes
```

## Quick start

```bash
npm install
cp .env.example .env          # fill in Discord / Lavalink / Postgres values
npm run build                 # compile all workspaces
npm run db:migrate            # apply database/migrations
npm run register:commands     # publish slash commands
npm run start:bot             # start the bot
npm test                      # vitest
npm run typecheck             # tsc across bot + packages + dashboard
```

The bot needs a Lavalink 4.x node (`LAVALINK_*` in `.env`) and a Postgres
database (`DATABASE_URL`); PGlite works for tests and local development.

## Documentation

* [`docs/DESIGN.md`](docs/DESIGN.md) — how the MELO visual language is built
  inside Discord (Components V2 cards, artwork, typography, motion, and the
  honesty rules for effects, latency and premium).
* [`docs/HOST-BOT-STEP-BY-STEP.md`](docs/HOST-BOT-STEP-BY-STEP.md) — **start
  here to get the bot online**: Discord app, database, importing the egg,
  install, start, then music.
* [`docs/PTERODACTYL-GITHUB-DEPLOYMENT-GUIDE.md`](docs/PTERODACTYL-GITHUB-DEPLOYMENT-GUIDE.md)
  — the general deployment guide: hosting **any** project on Pterodactyl from a
  GitHub repository (repo layout, secrets, the three transfer methods,
  dependencies per language, ports, troubleshooting, updates, resources).
* [`docs/HOST-MONGODB-PTERODACTYL.md`](docs/HOST-MONGODB-PTERODACTYL.md) — hosting
  **MongoDB** on Pterodactyl: the `MongoDB` egg, why the built-in Databases tab
  cannot do it, the container-to-container port problem, creating the admin user,
  clean shutdowns, backups, and troubleshooting.
* [`docs/DEPLOY-PTERODACTYL.md`](docs/DEPLOY-PTERODACTYL.md) — the reference:
  every egg variable, per-server networking, updating, and troubleshooting.
