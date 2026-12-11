# LeelaMaps

Flask app (single large module `leelamaps.py`, plus `templates/`, `static/`,
`event_import.py`) served by gunicorn (gevent-websocket worker) on a unix
socket behind nginx. SQLite database `leelamaps.db` (WAL mode).

## Layout on this server

| Path | Role |
|---|---|
| `~/leelamaps` | **Production.** Live DB. systemd unit `leelamaps.service`. Git repo (origin of truth). |
| `~/leelamaps-staging` | Staging. Own DB/.env/venv. `leelamaps-staging.service`. Git clone of `~/leelamaps`. |
| `~/leelamaps-classic` | Legacy. Its `leelamaps.db` is a **symlink to the prod DB** — do not run code there. |
| `~/leelamaps old` | Dec 2025 archive. Not deployed. |

## Workflow

1. Develop and commit in `~/leelamaps-staging` (branch off `main`).
2. `venv/bin/python3 -m py_compile leelamaps.py` before any restart.
3. `sudo systemctl restart leelamaps-staging` and test.
4. Deploy: in `~/leelamaps`, back up the DB to `backups/pre-deploy/`, then
   `git pull ~/leelamaps-staging main` (or push from staging), then
   `sudo systemctl restart leelamaps`.

gunicorn only loads code at restart: editing files in prod changes nothing
until a restart, and then everything goes live at once.

## Rules

- Never write to the prod DB directly or run migrations/seed scripts against it
  without a fresh backup in `backups/manual/`.
- Never commit `.env*`, `*.db*`, `fcm-service-account.json`, `vapid_keys.json`
  (see `.gitignore`).
- Don't hardcode personal email addresses; owner mail goes to `OWNER_EMAIL`
  (falls back to `ADMIN_EMAIL`, then `FROM_EMAIL`) via `_owner_inbox()`.
- Schema changes: Flask-Migrate (`venv/bin/flask db migrate` / `db upgrade`).
- `static/_gen/` is generated build output (hashed bundles) and is not tracked.
- Nightly gzipped DB backups land in `backups/nightly/` (written by root).
