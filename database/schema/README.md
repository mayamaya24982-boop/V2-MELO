# MELO Database Schema

PostgreSQL 16 is the source of truth. All DDL lives in
[`../migrations`](../migrations) so that the runtime, tests and production all
apply the exact same statements.

## Entity map

```
users ─┬─< playlists ─< playlist_tracks
       │             └< playlist_collaborators >─ users
       ├─< favourites
       ├─< listening_history
       ├─< eq_presets (owner_id, nullable for guild presets)
       ├─< saved_queues
       ├─< bookmarks
       ├─< track_notes
       ├─< shortcuts
       ├─< user_prefs   (1:1)
       └─< dashboard_sessions

guilds ─┬─ guild_configs (1:1)
        ├─< eq_presets
        └─< audit_logs

lyrics_cache / discovery_cache / session_restore — operational caches
```

## Conventions

| Rule | Detail |
| --- | --- |
| IDs | Discord snowflakes for users/guilds (TEXT), UUID v4 for content |
| Time | `TIMESTAMPTZ`, always UTC |
| Durations | `BIGINT` milliseconds |
| JSON | `JSONB` for flexible payloads (bands, effects, queue snapshots) |
| Ownership | Every personal row carries `user_id`; every query filters on it |
| Cascades | Deleting a user removes their content; playlists cascade to tracks |
| Indexes | Cover every dashboard read path (`user_id, played_at DESC` etc.) |

## Privacy guarantees enforced by the data layer

1. `playlists` are private unless `is_public = true`; the API refuses to list
   another user's private playlist even with a known UUID.
2. `playlist_tracks` are only readable through an authorised playlist.
3. `eq_presets` are scoped to `owner_id` (personal) or `guild_id` (shared).
4. `listening_history` is never exposed server-wide — only aggregate,
   anonymised counts are used for server statistics.
5. Dashboard sessions are stored so they can be revoked at any time.

## Migration workflow

```bash
npm run db:migrate     # applies pending files in database/migrations
npm run db:status      # prints applied vs pending
```

Migrations are idempotent-safe (`IF NOT EXISTS`) and tracked in
`schema_migrations`. In production run the migration once per deploy from the
bot service start command (`node dist/index.js` runs migrations on boot only
when `MELO_RUN_MIGRATIONS=true`, recommended for Render).

## Backup strategy (Render)

- Render PostgreSQL daily automated backups (retained per plan).
- `scripts/backup.sh` performs logical `pg_dump` exports for off-platform copies.
- Restores: `pg_restore`/`psql` against a fresh instance, then re-run migrations.
- Caches (`lyrics_cache`, `discovery_cache`) are disposable and excluded.
