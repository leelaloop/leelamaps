# LeelaMaps

A social map: people drop notes (photos, galleries, polls, audio, links,
bookings, items for sale) on places, follow each other, message, and browse
what's nearby. Live at [leelamaps.com](https://leelamaps.com).

## Stack

- Python / Flask, one large module (`leelamaps.py`)
- Flask-SQLAlchemy on SQLite (WAL), Flask-Migrate for schema changes
- Flask-SocketIO over gunicorn's gevent-websocket worker for live updates
- Jinja templates in `templates/`, front-end JS/CSS in `static/`
- Mapbox GL for the map, Cloudinary for media, Stripe (optional) for payments

## Run locally

```bash
python3 -m venv venv
venv/bin/pip install -r requirements.txt
cp .env.example .env        # set FLASK_SECRET_KEY at least
venv/bin/flask --app leelamaps db upgrade
venv/bin/python3 leelamaps.py
```

`start.sh` is the production gunicorn command (unix socket behind nginx).

## Other files

- `event_import.py` - pulls public event feeds onto the map
- `seed_data.py` - creates the data-source bot accounts and their notes
- `taxsale.py` - county tax-deed sale listings
- `outreach.py` - CAN-SPAM-safe helpers for invitation email

## License

MIT, see [LICENSE](LICENSE).
