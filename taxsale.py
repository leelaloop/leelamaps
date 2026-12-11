"""Tax-sale listings: pure helpers (no Flask, no DB), so they can be tested alone.

A listing is a property offered at a tax certificate or tax deed sale. This
module owns the three rules that must not drift between the importer, the map
route and the admin view:

  * what a CSV row has to look like to be accepted (parse_csv),
  * when a listing stops being offered (effective_status / is_archived), and
  * how a listing is shown on the map (listing_item / county_item).

Archiving is decided at read time from the sale's own end time, the same way
Note.archive_after and status_expires_at work: there is no sweeper to forget to
run, and a row whose sale has passed simply stops being returned.
"""
import csv
import hashlib
import io
import json
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

SALE_TYPES = ('deed', 'certificate')
STATUSES = ('upcoming', 'open', 'sold', 'cancelled', 'redeemed', 'ended')
# Once a listing is in one of these it is no longer offered, whatever the clock says.
TERMINAL = frozenset({'sold', 'cancelled', 'redeemed', 'ended'})

MAX_ROWS = 2000
MAX_CSV_BYTES = 1_000_000

CSV_FIELDS = (
    'parcel_id', 'sale_id', 'address', 'lat', 'lng', 'sale_type',
    'opening_bid', 'assessed_value', 'taxes_owed', 'other_liens',
    'owner_of_record', 'legal_description',
    'auction_start', 'auction_end', 'registration_deadline',
    'platform_url', 'deposit_rules', 'payment_deadline', 'redemption_note',
    'status', 'source_url', 'notes',
)

_SALE_TYPE_ALIASES = {
    'deed': 'deed', 'tax deed': 'deed', 'tax_deed': 'deed', 'taxdeed': 'deed',
    'certificate': 'certificate', 'tax certificate': 'certificate',
    'tax_certificate': 'certificate', 'cert': 'certificate', 'lien': 'certificate',
    'tax lien': 'certificate',
}


def _clean(v, limit=None):
    s = (v or '').strip() if isinstance(v, str) else ('' if v is None else str(v).strip())
    return s[:limit] if limit else s


def parse_money(v):
    """'$1,234.50' -> 1234.5; blank or unreadable -> None."""
    s = _clean(v).replace('$', '').replace(',', '')
    if not s:
        return None
    try:
        n = float(s)
    except ValueError:
        return None
    return n if n >= 0 else None


def parse_when(v, tz_name='America/New_York'):
    """A date or date-time -> naive UTC datetime, or None.

    A value with an offset ('...-05:00', '...Z') is converted. A bare local time
    is read as the county's own zone: a clerk's '10:00 a.m.' means Eastern time
    in Alachua, not the server's."""
    s = _clean(v)
    if not s:
        return None
    s = re.sub(r'\s+', ' ', s).replace('Z', '+00:00')
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=ZoneInfo(tz_name))
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def safe_url(v):
    """http(s) only. A javascript: or data: link in a field that ends up in an
    href survives HTML escaping, so the scheme is the check."""
    s = _clean(v, 600)
    return s if s.lower().startswith(('http://', 'https://')) else ''


def fingerprint(fields):
    """Stable hash of a normalized row; an unchanged row is skipped on re-import."""
    blob = json.dumps(fields, sort_keys=True, default=str, separators=(',', ':'))
    return hashlib.sha1(blob.encode('utf-8')).hexdigest()


def parse_csv(text, tz_name='America/New_York'):
    """CSV text -> (rows, errors).

    rows are normalized dicts ready to upsert; errors are human strings naming
    the CSV line, so a person fixing a spreadsheet can find the row. A bad row
    never blocks a good one."""
    if len(text.encode('utf-8', 'ignore')) > MAX_CSV_BYTES:
        return [], [f'File is over {MAX_CSV_BYTES // 1000} KB']
    reader = csv.DictReader(io.StringIO(text.lstrip('﻿')))
    if not reader.fieldnames:
        return [], ['No header row']
    reader.fieldnames = [(h or '').strip().lower().replace(' ', '_') for h in reader.fieldnames]
    if 'parcel_id' not in reader.fieldnames:
        return [], ['Header must include parcel_id']
    rows, errors = [], []
    for n, raw in enumerate(reader, start=2):          # line 1 is the header
        if n - 1 > MAX_ROWS:
            errors.append(f'Stopped at {MAX_ROWS} rows')
            break
        if not any((v or '').strip() for v in raw.values() if isinstance(v, str)):
            continue
        r = {k: _clean(raw.get(k)) for k in CSV_FIELDS}
        parcel = r['parcel_id'][:64]
        if not parcel:
            errors.append(f'Line {n}: parcel_id is required')
            continue
        stype = _SALE_TYPE_ALIASES.get(r['sale_type'].lower())
        if not stype:
            errors.append(f'Line {n}: sale_type must be deed or certificate (got "{r["sale_type"]}")')
            continue
        status = (r['status'] or 'upcoming').lower()
        if status not in STATUSES:
            errors.append(f'Line {n}: status must be one of {", ".join(STATUSES)} (got "{r["status"]}")')
            continue
        lat = lng = None
        if r['lat'] or r['lng']:
            try:
                lat, lng = float(r['lat']), float(r['lng'])
            except ValueError:
                errors.append(f'Line {n}: lat/lng must be numbers')
                continue
            if not (-90 <= lat <= 90 and -180 <= lng <= 180):
                errors.append(f'Line {n}: lat/lng out of range')
                continue
        if lat is None and not r['address']:
            errors.append(f'Line {n}: needs an address or lat and lng')
            continue
        start = parse_when(r['auction_start'], tz_name)
        end = parse_when(r['auction_end'], tz_name)
        if r['auction_start'] and start is None or r['auction_end'] and end is None:
            errors.append(f'Line {n}: dates must look like 2026-12-08 10:00')
            continue
        if status in ('upcoming', 'open') and start is None and end is None:
            errors.append(f'Line {n}: an upcoming sale needs auction_start or auction_end')
            continue
        row = {
            'parcel_id': parcel,
            'sale_id': r['sale_id'][:64],
            'address': r['address'][:300],
            'lat': lat, 'lng': lng,
            'sale_type': stype,
            'opening_bid': parse_money(r['opening_bid']),
            'assessed_value': parse_money(r['assessed_value']),
            'taxes_owed': parse_money(r['taxes_owed']),
            'other_liens': r['other_liens'][:300],
            'owner_of_record': r['owner_of_record'][:200],
            'legal_description': r['legal_description'][:1000],
            'auction_start': start, 'auction_end': end,
            'registration_deadline': parse_when(r['registration_deadline'], tz_name),
            'platform_url': safe_url(r['platform_url']),
            'deposit_rules': r['deposit_rules'][:600],
            'payment_deadline': r['payment_deadline'][:300],
            'redemption_note': r['redemption_note'][:600],
            'status': status,
            'source_url': safe_url(r['source_url']),
            'notes': r['notes'][:1000],
        }
        for url_field in ('platform_url', 'source_url'):
            if r[url_field] and not row[url_field]:
                errors.append(f'Line {n}: {url_field} must start with http:// or https://')
                break
        else:
            rows.append(row)
    return rows, errors


def effective_status(status, auction_start, auction_end, now=None):
    """The status to show now. Stored 'upcoming' becomes 'open' while the sale
    runs and 'ended' once it is over; a stored terminal status always wins."""
    now = now or datetime.utcnow()
    if status in TERMINAL:
        return status
    end = auction_end or (auction_start + timedelta(days=1) if auction_start else None)
    if end and now > end:
        return 'ended'
    if auction_start and auction_start <= now:
        return 'open'
    return status if status in STATUSES else 'upcoming'


def is_archived(status, auction_start, auction_end, now=None):
    return effective_status(status, auction_start, auction_end, now) in TERMINAL


# ── Display ──────────────────────────────────────────────────────────────────

def money(n):
    if n is None:
        return ''
    return f'${n:,.0f}' if float(n).is_integer() else f'${n:,.2f}'


def when_local(dt, tz_name='America/New_York'):
    """Naive-UTC datetime -> 'Tue Dec 8, 10:00 AM EST' in the county's zone."""
    if not dt:
        return ''
    loc = dt.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(tz_name))
    return f"{loc.strftime('%a %b')} {loc.day}, {loc.strftime('%I:%M %p %Z').lstrip('0')}"


DISCLAIMER = ('Sold as-is. A sale notice is not a title search; tax deed buyers may take '
              'title subject to other liens or need a quiet-title action. Verify everything '
              'with the clerk or tax collector before bidding.')

_STATUS_LABEL = {
    'upcoming': 'Upcoming', 'open': 'Sale in progress', 'sold': 'Sold',
    'cancelled': 'Cancelled', 'redeemed': 'Redeemed by owner', 'ended': 'Ended',
}


def listing_item(l, county, tz_name='America/New_York', now=None):
    """A listing as the /api/ext response shape: {lat, lng, title, description,
    emoji, color, source_url, extra}. The owner of record is stored for the
    admin view but deliberately not shown on the public pin."""
    st = effective_status(l.status, l.auction_start, l.auction_end, now)
    kind = 'Tax deed sale' if l.sale_type == 'deed' else 'Tax certificate sale'
    title = l.address or f'Parcel {l.parcel_id}'
    bits = [kind]
    if l.opening_bid is not None:
        bits.append(f'opening bid {money(l.opening_bid)}')
    if l.auction_start:
        bits.append(when_local(l.auction_start, tz_name))
    rows = [f'🏷️ {_STATUS_LABEL.get(st, st)} · {kind}, {county}']
    if l.auction_start:
        rows.append(f'📅 Sale: {when_local(l.auction_start, tz_name)}')
    if l.auction_end:
        rows.append(f'⏳ Ends: {when_local(l.auction_end, tz_name)}')
    if l.registration_deadline:
        rows.append(f'📝 Register/deposit by: {when_local(l.registration_deadline, tz_name)}')
    money_bits = [(lbl, money(v)) for lbl, v in (
        ('Opening bid', l.opening_bid), ('Assessed value', l.assessed_value),
        ('Taxes owed', l.taxes_owed)) if v is not None]
    if money_bits:
        rows.append('💲 ' + ' · '.join(f'{a}: {b}' for a, b in money_bits))
    for emoji, label, val in (('🧾', 'Other liens', l.other_liens),
                              ('🔑', 'Deposit', l.deposit_rules),
                              ('💵', 'Payment', l.payment_deadline),
                              ('↩️', 'Redemption', l.redemption_note),
                              ('🗺️', 'Legal', l.legal_description),
                              ('📌', 'Notes', l.notes)):
        if val:
            rows.append(f'{emoji} {label}: {val}')
    rows.append(f'🔢 Parcel {l.parcel_id}')
    rows.append(f'⚠️ {DISCLAIMER}')
    if l.last_verified:
        rows.append(f'🔍 Last checked {l.last_verified.strftime("%b %d, %Y")} — confirm before relying on this')
    links = []
    if l.platform_url:
        links.append({'label': 'Bid / auction page', 'url': l.platform_url})
    return {
        'lat': l.lat, 'lng': l.lng, 'title': title,
        'description': ' · '.join(bits),
        'emoji': '🔨' if l.sale_type == 'deed' else '🧾', 'color': '#b45309',
        'source_url': l.source_url or l.platform_url or None,
        'extra': {'rows': rows, 'links': links, 'kind': 'taxsale', 'status': st},
    }


ALERT_REMINDER_DAYS = 3        # "coming up soon" window before a sale starts


def alerts_due(listing, sub_confirmed_at, already, now=None):
    """Which alert, if any, a confirmed subscriber is owed for one listing.

    `already` is the set of kinds already sent for this (subscriber, listing).
    A listing that is over or closed is never mentioned. 'new' only covers
    listings that appeared after the person confirmed, so signing up does not
    dump the whole backlog on them; 'reminder' is the one nudge shortly before
    the sale starts, for anything still open to bid on."""
    now = now or datetime.utcnow()
    if is_archived(listing.status, listing.auction_start, listing.auction_end, now):
        return None
    if listing.auction_start and now < listing.auction_start <= now + timedelta(days=ALERT_REMINDER_DAYS):
        return None if 'reminder' in already else 'reminder'
    if 'new' not in already and listing.created_at and listing.created_at >= sub_confirmed_at \
            and listing.auction_start and listing.auction_start > now:
        return 'new'
    return None


_ALERT_KIND_LABEL = {'new': 'New listing', 'reminder': 'Coming up soon'}


def alert_digest(county, state, tz_name, items, info, now=None):
    """(subject, body) for one subscriber's alert: every listing they are owed
    in one email, so a busy week is one message rather than ten.
    items = [(listing, kind), ...]. The footer (postal address, unsubscribe)
    is added by outreach.build_message, not here."""
    info = info or {}
    n = len(items)
    first = items[0][0]
    subject = (f'Tax sale alert: {first.address or "Parcel " + first.parcel_id} ({county} County)'
               if n == 1 else f'Tax sale alert: {n} listings in {county} County')
    lines = [f'Tax sales in {county} County, {state} that you asked to hear about:', '']
    for l, kind in items:
        kind_name = 'Tax deed sale' if l.sale_type == 'deed' else 'Tax certificate sale'
        lines.append(f'• {_ALERT_KIND_LABEL.get(kind, kind)}: {l.address or "Parcel " + l.parcel_id}')
        head = kind_name + (f' · opening bid {money(l.opening_bid)}' if l.opening_bid is not None else '')
        lines.append(f'  {head}')
        if l.auction_start:
            lines.append(f'  Sale: {when_local(l.auction_start, tz_name)}')
        if l.registration_deadline:
            lines.append(f'  Register or deposit by: {when_local(l.registration_deadline, tz_name)}')
        lines.append(f'  Parcel: {l.parcel_id}')
        link = safe_url(l.platform_url) or safe_url(l.source_url)
        if link:
            lines.append(f'  Details and bidding: {link}')
        lines.append('')
    how = [(lbl, info.get(k)) for lbl, k in (('How to bid', 'how_to'), ('Payment', 'payment'),
                                              ('Questions', 'phone'), ('Email', 'email')) if info.get(k)]
    if how:
        lines.append(f'About bidding in {county} County:')
        lines += [f'  {a}: {b}' for a, b in how]
        lines.append('')
    lines.append(DISCLAIMER)
    return subject, '\n'.join(lines)


def county_item(src, info, n_listings, alerts_url=None):
    """The county's 'where and when to get more' card, pinned at its office.
    info is the source's offline-info dict; every key is optional."""
    info = info or {}
    rows = []
    if n_listings:
        rows.append(f'🔨 {n_listings} listing(s) on the map in this county')
    else:
        rows.append('ℹ️ No sale listings are loaded for this county right now. '
                    'Check the official calendar or contact the office below.')
    for emoji, label, key in (('🏢', 'Office', 'office'), ('📍', 'Address', 'address'),
                              ('📞', 'Phone', 'phone'), ('✉️', 'Email', 'email'),
                              ('🕐', 'Hours', 'hours'), ('🗓️', 'When', 'when'),
                              ('📋', 'How to buy', 'how_to'), ('💵', 'Payment', 'payment'),
                              ('❓', 'Ask for', 'ask_for'), ('📌', 'Note', 'note')):
        if info.get(key):
            rows.append(f'{emoji} {label}: {info[key]}')
    rows.append(f'⚠️ {DISCLAIMER}')
    if info.get('checked_on'):
        rows.append(f'🔍 Office details last checked {info["checked_on"]}')
    links = [{'label': l.get('label', 'Link'), 'url': safe_url(l.get('url'))}
             for l in (info.get('links') or []) if safe_url(l.get('url'))]
    official = links[0]['url'] if links else None      # "View source" stays the official page
    if alerts_url and safe_url(alerts_url):
        links.insert(0, {'label': f'Email me about {src.county} County sales', 'url': alerts_url})
    return {
        'lat': src.center_lat, 'lng': src.center_lng,
        'title': f'{src.county} County, {src.state}: tax sales',
        'description': 'Where, when and how to buy; offline sources',
        'emoji': '🏛️', 'color': '#92400e',
        'source_url': official,
        'extra': {'rows': rows, 'links': links, 'kind': 'taxsale-county'},
    }
