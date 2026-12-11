"""Public-event ingestion — pull free, legally-obtainable event listings and
normalise them into the shape a LeelaMaps note expects.

── On Facebook ──────────────────────────────────────────────────────────────
There is deliberately no Facebook adapter here. Meta removed public event
search from the Graph API years ago: `/search?type=event` is gone, and
`/{page-id}/events` only answers for Pages you administer with an approved
Page token. There is no supported way to ask "what public events are near
this point". The only remaining route is scraping facebook.com, which
violates their Terms of Service, so this module does not do it. Everything
below is either an open standard, an explicitly public API, or a feed the
publisher chose to make machine-readable.

── Sources ──────────────────────────────────────────────────────────────────
  ics          Any iCalendar feed. No key, no signup, no rate limit beyond
               politeness. This is the deep well: venues, universities,
               libraries, city governments, museums and promoters publish
               .ics/webcal feeds precisely so they can be read by machines.
  jsonld       schema.org/Event markup embedded in a public web page. Widely
               deployed because it is what search engines read. Respect the
               site's robots.txt and terms — see fetch_jsonld's note.
               Songkick metro pages are JSON-LD. No metered Discovery/NPS APIs.
  openagenda   Unkeyed OpenAgenda public JSON export
               (`/agendas/{uid}/events.json`). Licence Ouverte. Not schema.org
               JSON-LD and not the keyed REST API v2 — never send a `key`.
  gtfs         Static GTFS zip (`stops.txt` lat/lon). Agency dump, not
               GTFS-Realtime and not the Mobility Database API (keyed).
  trails       Tokenless trails GeoJSON / FeatureServer LineString. Not NPS.

Every adapter returns the same normalised dict so the materialiser that turns
these into notes never has to know where one came from:

    source        str   adapter name, e.g. 'ics'
    external_id   str   stable id within that source — the dedup key
    title         str
    description   str | None
    venue         str | None
    address       str | None
    lat, lng      float | None    (None → the caller geocodes `address`)
    start_date    str            'YYYY-MM-DD', local wall-clock at the venue
    start_time    str | None     'HH:MM', None for all-day
    end_time      str | None     'HH:MM'
    url           str | None     canonical page for the event
    image         str | None
    price         float | None
    currency      str | None
    tz            str | None     IANA name the wall-clock times are in, when known
"""

import csv
import hashlib
import html as html_lib
import io
import json
import re
import time
import zipfile
from datetime import datetime, timedelta, timezone

import requests

USER_AGENT = 'LeelaMaps event importer (+https://leelamaps.com)'
HTTP_TIMEOUT = 20


# ── iCalendar ────────────────────────────────────────────────────────────────

def _ics_unfold(text):
    """RFC 5545 line folding: a line beginning with a space or tab continues the
    previous one. Undo it before anything tries to parse a property, or long
    SUMMARYs and DESCRIPTIONs arrive truncated at column 75."""
    out = []
    for raw in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        if raw[:1] in (' ', '\t') and out:
            out[-1] += raw[1:]
        else:
            out.append(raw)
    return out


def _ics_unescape(v):
    # Order matters: unescape the backslash last or it eats the ones we just wrote
    return (v.replace('\\n', '\n').replace('\\N', '\n')
             .replace('\\,', ',').replace('\\;', ';').replace('\\\\', '\\'))


def _ics_prop(line):
    """'DTSTART;TZID=Europe/London:20260814T190000' →
       ('DTSTART', {'TZID': 'Europe/London'}, '20260814T190000')

    Split on the first colon that is not inside a quoted parameter value —
    parameters may legally contain a colon inside double quotes, and splitting
    naively there produced properties whose value was half a parameter."""
    name_params, colon, value = '', False, ''
    in_quotes = False
    for i, ch in enumerate(line):
        if ch == '"':
            in_quotes = not in_quotes
        elif ch == ':' and not in_quotes:
            name_params, value, colon = line[:i], line[i + 1:], True
            break
    if not colon:
        return None, {}, ''
    bits = name_params.split(';')
    name = bits[0].upper()
    params = {}
    for p in bits[1:]:
        if '=' in p:
            k, v = p.split('=', 1)
            params[k.upper()] = v.strip('"')
    return name, params, value


def _ics_datetime(value, params, default_tz=None):
    """Return (date 'YYYY-MM-DD', time 'HH:MM' or None, tz name or None).

    Three shapes in the wild: a bare date (all-day), a floating/zoned local
    datetime, and a UTC datetime with a Z suffix. Local wall-clock is what a
    note stores, so a zoned value is used as-is; a UTC one is converted into the
    feed's declared timezone when it gave us one, and otherwise left in UTC and
    labelled as such rather than silently presented as local time."""
    value = value.strip()
    if params.get('VALUE') == 'DATE' or (len(value) == 8 and value.isdigit()):
        try:
            d = datetime.strptime(value[:8], '%Y%m%d')
        except ValueError:
            return None, None, None
        return d.strftime('%Y-%m-%d'), None, None

    m = re.match(r'^(\d{8})T(\d{6})(Z?)$', value)
    if not m:
        return None, None, None
    stamp, is_utc = m.group(1) + m.group(2), bool(m.group(3))
    try:
        dt = datetime.strptime(stamp, '%Y%m%d%H%M%S')
    except ValueError:
        return None, None, None

    tz = params.get('TZID') or (None if is_utc else default_tz)
    if is_utc:
        target = params.get('TZID') or default_tz
        if target:
            try:
                from zoneinfo import ZoneInfo
                dt = dt.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(target))
                tz = target
            except Exception:
                tz = 'UTC'
        else:
            tz = 'UTC'
    return dt.strftime('%Y-%m-%d'), dt.strftime('%H:%M'), tz


def parse_ics(text, source_url=None, limit=200, skip_past=True):
    """Parse VEVENTs out of an iCalendar document."""
    lines = _ics_unfold(text)
    feed_tz = None
    for ln in lines:
        n, _p, v = _ics_prop(ln)
        if n == 'X-WR-TIMEZONE' and v.strip():
            feed_tz = v.strip()
            break

    events, cur, depth = [], None, []
    for ln in lines:
        name, params, value = _ics_prop(ln)
        if name == 'BEGIN':
            depth.append(value.strip().upper())
            if value.strip().upper() == 'VEVENT':
                cur = {}
            continue
        if name == 'END':
            ended = value.strip().upper()
            if depth:
                depth.pop()
            if ended == 'VEVENT' and cur is not None:
                ev = _ics_finish(cur, source_url, feed_tz)
                if ev:
                    events.append(ev)
                cur = None
            continue
        # VALARM and VTIMEZONE both carry properties that collide with the
        # event's own (DTSTART, DESCRIPTION) — only read the VEVENT's level.
        if cur is None or (depth and depth[-1] != 'VEVENT'):
            continue
        if name == 'ATTACH':
            # setdefault below keeps only the first of a repeated property, and
            # ATTACH is where a feed puts the PDF flyer *and* the poster image.
            cur.setdefault('_ATTACH', []).append((params, value))
        if name:
            cur.setdefault(name, (params, value))

    today = datetime.utcnow().strftime('%Y-%m-%d')
    if skip_past:
        events = [e for e in events if e['start_date'] >= today]
    events.sort(key=lambda e: (e['start_date'], e['start_time'] or ''))
    return events[:limit]


_ICS_IMG_EXT_RE = re.compile(r'\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)', re.I)


def _ics_image(cur):
    """The picture a calendar attached to an event, when it gave us one.

    Two places it hides. RFC 7986 added IMAGE for exactly this purpose. Older
    feeds use ATTACH, which is also where the PDF flyer goes — so the declared
    media type has to be read rather than assumed, and only falls back to the
    URL's shape when the feed declared no FMTTYPE at all.

    URIs only. ATTACH may legally inline the bytes as base64 (VALUE=BINARY),
    and a megabyte of data: URL is not something to put in a media library.
    """
    _params, value = cur.get('IMAGE', ({}, ''))
    v = (value or '').strip()
    if v.lower().startswith(('http://', 'https://')):
        return v
    for params, value in cur.get('_ATTACH', []):
        v = (value or '').strip()
        if not v.lower().startswith(('http://', 'https://')):
            continue
        fmt = (params.get('FMTTYPE') or '').lower()
        if fmt.startswith('image/') or (not fmt and _ICS_IMG_EXT_RE.search(v)):
            return v
    return None


def _ics_finish(cur, source_url, feed_tz):
    def get(name):
        return cur.get(name, ({}, ''))[1]

    dt_params, dt_value = cur.get('DTSTART', ({}, ''))
    start_date, start_time, tz = _ics_datetime(dt_value, dt_params, feed_tz)
    if not start_date:
        return None
    end_time = end_date = None
    if 'DTEND' in cur:
        ep, ev = cur['DTEND']
        end_date, end_time, _etz = _ics_datetime(ev, ep, feed_tz)
        # An all-day DTEND is exclusive: a one-day event ends "the next day".
        if end_date and not end_time and not start_time:
            try:
                end_date = (datetime.strptime(end_date, '%Y-%m-%d') - timedelta(days=1)).strftime('%Y-%m-%d')
            except ValueError:
                end_date = None
    elif 'DURATION' in cur and start_time:
        end_date, end_time = _ics_add_duration_full(start_date, start_time, get('DURATION'))
    # The day it ends on, kept only when it is a later day (events pick an
    # end, 10-09): a weekend retreat stays one event, Friday to Sunday.
    if not end_date or end_date <= start_date:
        end_date = None

    title = _ics_unescape(get('SUMMARY')).strip()
    if not title:
        return None

    lat = lng = None
    geo = get('GEO')
    if geo and ';' in geo:
        try:
            a, b = geo.split(';', 1)
            lat, lng = float(a), float(b)
        except ValueError:
            lat = lng = None

    uid = get('UID').strip() or f"{title}|{start_date}|{start_time or ''}"
    return {
        'source': 'ics',
        'external_id': uid[:190],
        'title': title[:200],
        'description': (_ics_unescape(get('DESCRIPTION')).strip() or None),
        'venue': (_ics_unescape(get('LOCATION')).strip()[:300] or None),
        'address': (_ics_unescape(get('LOCATION')).strip()[:500] or None),
        'lat': lat, 'lng': lng,
        'start_date': start_date, 'start_time': start_time, 'end_time': end_time,
        'end_date': end_date,
        'url': (get('URL').strip() or source_url or None),
        'image': _ics_image(cur), 'price': None, 'currency': None, 'tz': tz,
    }


def _ics_add_duration_full(date_s, time_s, dur):
    """DURATION is an ISO-8601 period like PT2H30M / P1DT1H → (end date, end time)."""
    m = re.match(r'^[+-]?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$', (dur or '').strip())
    if not m:
        return None, None
    w, d, h, mi, s = (int(x) if x else 0 for x in m.groups())
    try:
        base = datetime.strptime(f'{date_s} {time_s}', '%Y-%m-%d %H:%M')
    except ValueError:
        return None, None
    end = base + timedelta(weeks=w, days=d, hours=h, minutes=mi, seconds=s)
    return end.strftime('%Y-%m-%d'), end.strftime('%H:%M')


def _ics_add_duration(date_s, time_s, dur):
    """The end time alone (see _ics_add_duration_full for the date)."""
    return _ics_add_duration_full(date_s, time_s, dur)[1]


class NotACalendar(ValueError):
    """The URL answered, but with something that is not iCalendar."""


def _http_get(url, session=None, timeout=HTTP_TIMEOUT, retries=4):
    """GET with 429 backoff. Raises the last HTTPError / RequestException."""
    last = None
    for attempt in range(retries):
        try:
            r = (session or requests).get(url, timeout=timeout,
                                          headers={'User-Agent': USER_AGENT})
            if r.status_code == 429:
                last = r
                time.sleep(min(30, 2 ** attempt))
                continue
            return r
        except requests.Timeout as e:
            last = e
            time.sleep(1.5 * (attempt + 1))
        except requests.RequestException as e:
            last = e
            time.sleep(1.0 * (attempt + 1))
    if last is not None and hasattr(last, 'raise_for_status'):
        last.raise_for_status()
        return last
    raise last if isinstance(last, Exception) else RuntimeError('GET failed')


def fetch_ics(url, limit=200, skip_past=True, session=None):
    """Read an iCalendar feed. webcal:// is just https with a different label."""
    if url.startswith('webcal://'):
        url = 'https://' + url[len('webcal://'):]
    r = _http_get(url, session=session, timeout=HTTP_TIMEOUT)
    r.raise_for_status()
    body = r.text
    # A dead ?ical=1 parameter usually 200s with the ordinary HTML page, and an
    # empty calendar and a wrong URL both parse to zero events. Distinguishing
    # them matters: one means "nothing on at this venue", the other means the
    # source is misconfigured and will never produce anything.
    if 'BEGIN:VCALENDAR' not in body:
        ctype = (r.headers.get('content-type') or '?').split(';')[0]
        raise NotACalendar(
            f'{url} returned {ctype} with no VCALENDAR — not an iCalendar feed')
    return parse_ics(body, source_url=url, limit=limit, skip_past=skip_past)


# ── schema.org/Event JSON-LD ─────────────────────────────────────────────────

_LD_RE = re.compile(
    r'<script[^>]+type\s*=\s*["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.S | re.I)


# schema.org Event subtypes whose names do not say "Event".
_LD_EVENT_TYPES = ('festival', 'hackathon')


def _ld_is_event(node):
    t = node.get('@type') or node.get('type') or ''
    types = [t] if isinstance(t, str) else list(t or [])
    return any('event' in str(x).lower() or str(x).lower().rsplit('/', 1)[-1] in _LD_EVENT_TYPES
               for x in types)


def _ld_walk(node, out, parent=None):
    """schema.org graphs nest events under @graph, itemListElement, subEvent…
    Walk everything and collect whatever declares itself an Event, as
    (event, parent) — parent being the event it is a subEvent of, so a
    festival's sessions keep the festival they belong to."""
    if isinstance(node, list):
        for n in node:
            _ld_walk(n, out, parent)
        return
    if not isinstance(node, dict):
        return
    is_ev = _ld_is_event(node)
    if is_ev:
        out.append((node, parent))
    for key in ('@graph', 'itemListElement', 'subEvent', 'item', 'events', 'mainEntity'):
        if key in node:
            _ld_walk(node[key], out, node if (is_ev and key == 'subEvent') else parent)


def _ld_series(parent):
    """The festival a session belongs to, as {'key', 'name'} — from the event it
    was nested under, or its own superEvent (a dict, or a bare @id/URL)."""
    if isinstance(parent, list):
        parent = parent[0] if parent else None
    if isinstance(parent, str):
        return {'key': parent[:180], 'name': None} if parent.strip() else None
    if not isinstance(parent, dict):
        return None
    name = _ld_text(parent.get('name'))
    key = parent.get('@id') or _ld_text(parent.get('url')) or name
    if not key:
        return None
    return {'key': str(key)[:180], 'name': (str(name)[:200] if name else None)}


def _ld_place(loc):
    """One schema.org location → (venue, address, lat, lng)."""
    venue = _ld_text(loc.get('name')) if isinstance(loc, dict) else _ld_text(loc)
    addr, lat, lng = None, None, None
    if isinstance(loc, dict):
        a = loc.get('address')
        if isinstance(a, dict):
            addr = ', '.join(str(a[k]) for k in
                             ('streetAddress', 'addressLocality', 'addressRegion', 'postalCode')
                             if a.get(k))
        elif isinstance(a, str):
            addr = a
        geo = loc.get('geo') or {}
        if isinstance(geo, dict):
            try:
                lat = float(geo.get('latitude'))
                lng = float(geo.get('longitude'))
            except (TypeError, ValueError):
                lat = lng = None
    return venue, addr, lat, lng


def _ld_text(v):
    if isinstance(v, dict):
        return v.get('name') or v.get('@value') or None
    if isinstance(v, list) and v:
        return _ld_text(v[0])
    return v if isinstance(v, str) else None


def _ld_split_dt(value):
    """ISO-8601 → (date, time). Offsets are kept as wall-clock: schema.org
    startDate carries the venue's local time, which is exactly what a note
    stores, so shifting it to UTC would move every evening gig by hours."""
    if not isinstance(value, str) or len(value) < 10:
        return None, None
    date_s = value[:10]
    try:
        datetime.strptime(date_s, '%Y-%m-%d')
    except ValueError:
        return None, None
    m = re.match(r'^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})', value)
    return date_s, (f'{m.group(1)}:{m.group(2)}' if m else None)


def parse_jsonld(html, source_url=None, limit=200, skip_past=True):
    raw_nodes = []
    for block in _LD_RE.findall(html or ''):
        try:
            raw_nodes.append(json.loads(block.strip()))
        except (ValueError, TypeError):
            continue          # one malformed block must not lose the rest
    found = []
    for n in raw_nodes:
        _ld_walk(n, found)
    # An umbrella — a festival whose own sessions carry their dates — is the
    # list the sessions go into, not a pin of its own: its one location (often
    # the town, or the first stage) would be a second, vaguer pin for the same
    # thing.
    umbrellas = {id(p) for e, p in found
                 if p is not None and _ld_split_dt(e.get('startDate'))[0]}

    out, seen = [], set()
    for e, parent in found:
        if id(e) in umbrellas:
            continue
        title = _ld_text(e.get('name'))
        start_date, start_time = _ld_split_dt(e.get('startDate'))
        if not title or not start_date:
            continue
        _ed, end_time = _ld_split_dt(e.get('endDate'))
        end_date = _ed if (_ed and _ed > start_date) else None
        series = _ld_series(parent) or _ld_series(e.get('superEvent'))

        # A session with no location of its own is at its festival's.
        loc = e.get('location') or (parent.get('location') if isinstance(parent, dict) else None) or {}
        places = [loc]
        if isinstance(loc, list):
            # Several places for one event: a pin at each, all in one list.
            # An online stream beside a real venue is not a place.
            real = [x for x in loc if x and not (isinstance(x, dict) and 'virtual' in
                                                  str(x.get('@type') or '').lower())]
            places = real or loc[:1] or [{}]

        price = currency = None
        offers = e.get('offers')
        if isinstance(offers, list):
            offers = offers[0] if offers else None
        if isinstance(offers, dict):
            try:
                price = float(offers.get('price'))
            except (TypeError, ValueError):
                price = None
            currency = offers.get('priceCurrency') or None

        img = e.get('image')
        if isinstance(img, list):
            img = img[0] if img else None
        if isinstance(img, dict):
            img = img.get('url')

        url = _ld_text(e.get('url')) or source_url
        ext = str(e.get('@id') or url or '') + '|' + start_date
        if parent is not None and not (e.get('@id') or _ld_text(e.get('url'))):
            # Sessions that name no id or page of their own all fall back to the
            # festival page's URL — two on one day would be one listing.
            ext += '|' + str(title)[:60] + '|' + (start_time or '')
        if len(places) > 1 and not series:
            # One event in several places: the event itself is the list.
            series = {'key': ext[:180], 'name': str(title)[:200]}
        for i, place in enumerate(places):
            pext = ext + (f'|loc{i}' if len(places) > 1 else '')
            if pext in seen:
                continue
            seen.add(pext)
            venue, addr, lat, lng = _ld_place(place)
            out.append({
                'source': 'jsonld', 'external_id': pext[:190], 'title': str(title)[:200],
                'description': (_ld_text(e.get('description')) or None),
                'venue': (str(venue)[:300] if venue else None),
                'address': (str(addr)[:500] if addr else None),
                'lat': lat, 'lng': lng,
                'end_date': end_date,
                'start_date': start_date, 'start_time': start_time, 'end_time': end_time,
                'url': url, 'image': img if isinstance(img, str) else None,
                'price': price, 'currency': currency, 'tz': None,
                'series': series,
            })

    today = datetime.utcnow().strftime('%Y-%m-%d')
    if skip_past:
        out = [e for e in out if e['start_date'] >= today]
    out.sort(key=lambda e: (e['start_date'], e['start_time'] or ''))
    return out[:limit]


class RobotsDisallowed(ValueError):
    """robots.txt forbids fetching this JSON-LD page."""


def _robots_path(url):
    from urllib.parse import urlparse
    p = urlparse(url)
    path = p.path or '/'
    return path + (('?' + p.query) if p.query else '')


def _robots_rule_re(pattern):
    """robots.txt Allow/Disallow pattern → regex. `*` wildcard, `$` end."""
    out = ['^']
    for ch in (pattern or ''):
        if ch == '*':
            out.append('.*')
        elif ch == '$':
            out.append('$')
        else:
            out.append(re.escape(ch))
    return re.compile(''.join(out))


def robots_allows(url, robots_text, user_agent=USER_AGENT):
    """True if robots.txt permits GET of `url` for this UA (or User-agent: *).

    Longest matching Allow/Disallow wins; Allow beats Disallow at equal length.
    Empty Disallow is ignored (allow all). `*` and `$` in patterns are honoured.
    """
    groups = []  # [(ua, rules_list)]
    pending_uas = []
    current_rules = None
    for raw in (robots_text or '').splitlines():
        line = raw.split('#', 1)[0].strip()
        if not line or ':' not in line:
            continue
        key, val = line.split(':', 1)
        key, val = key.strip().lower(), val.strip()
        if key == 'user-agent':
            ua = (val or '*').lower()
            if current_rules is not None and current_rules:
                pending_uas, current_rules = [], None
            if current_rules is None:
                current_rules = []
                pending_uas = [ua]
                groups.append((ua, current_rules))
            else:
                pending_uas.append(ua)
                groups.append((ua, current_rules))
            continue
        if current_rules is None:
            continue
        if key in ('allow', 'disallow'):
            current_rules.append((key, val))

    ua_l = (user_agent or '').lower()
    star_rules, ours_rules = [], []
    seen_star, seen_ours = set(), set()
    for ua, rules in groups:
        rid = id(rules)
        if ua == '*' and rid not in seen_star:
            star_rules.extend(rules); seen_star.add(rid)
        elif ua and ua in ua_l and rid not in seen_ours:
            ours_rules.extend(rules); seen_ours.add(rid)
    rules = ours_rules or star_rules
    if not rules:
        return True

    path = _robots_path(url)
    best_kind, best_len = None, -1
    for kind, pat in rules:
        if pat == '':
            continue
        try:
            rx = _robots_rule_re(pat)
        except re.error:
            continue
        if not rx.search(path):
            continue
        plen = len(pat)
        if plen > best_len or (plen == best_len and kind == 'allow'):
            best_kind, best_len = kind, plen
    if best_kind is None:
        return True
    return best_kind == 'allow'


_ROBOTS_CACHE = {}


def _robots_allows_url(url, session=None):
    """Fetch robots.txt for the host. Fail-open on transport errors / missing file.

    Cached per netloc so catalog-scale JSON-LD publish does not GET robots.txt
    once per metro on the same Songkick host."""
    from urllib.parse import urlparse, urljoin
    p = urlparse(url)
    if not p.scheme or not p.netloc:
        return True
    cached = _ROBOTS_CACHE.get(p.netloc)
    if cached is not None:
        return robots_allows(url, cached, USER_AGENT) if cached != '' else True
    robots_url = urljoin(f'{p.scheme}://{p.netloc}', '/robots.txt')
    try:
        r = (session or requests).get(robots_url, timeout=8,
                                      headers={'User-Agent': USER_AGENT})
        if r.status_code >= 400:
            _ROBOTS_CACHE[p.netloc] = ''
            return True
        _ROBOTS_CACHE[p.netloc] = r.text or ''
        return robots_allows(url, _ROBOTS_CACHE[p.netloc], USER_AGENT)
    except Exception:
        _ROBOTS_CACHE[p.netloc] = ''
        return True


def fetch_jsonld(url, limit=200, skip_past=True, session=None):
    """Read schema.org/Event markup from a public page.

    This reads the same bytes the site serves to any browser and to Google,
    which is what the markup is published for. It is still the operator's call
    whether a given site's terms allow it — check before adding one, and do not
    point this at a site that has asked not to be crawled. robots.txt is
    honoured here (ICS subscriptions are a publisher-chosen feed; JSON-LD is
    a page fetch)."""
    if not _robots_allows_url(url, session=session):
        raise RobotsDisallowed(f'{url} is disallowed by robots.txt')
    r = _http_get(url, session=session, timeout=HTTP_TIMEOUT)
    r.raise_for_status()
    return parse_jsonld(r.text, source_url=url, limit=limit, skip_past=skip_past)


# ── OpenStreetMap amenities (Overpass) ───────────────────────────────────────
# POIs, not events: the same normalised dict with start_date None. The
# materialiser reads that as "this is a place, not a happening" — no event
# fields, never auto-archived.
#
# OSM data is ODbL: attribution is required, share-alike applies to derived
# databases. Every element carries its openstreetmap.org URL and the
# description ends with the attribution line — keep both.

# Public Overpass instances, tried in order. The main one 504s under load as a
# matter of routine — a mirror answering is the common case, not the exception.
OVERPASS_URLS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    # Slow (~50 s for a 1° box) but up when the three above 500/504 together,
    # which they did all morning on 2026-10-09.
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
OSM_ATTRIBUTION = 'Data © OpenStreetMap contributors (ODbL)'

# amenity tag → (emoji, fallback title)
OSM_AMENITIES = {
    'toilets':                ('🚻', 'Public restroom'),
    'drinking_water':         ('🚰', 'Drinking water'),
    'bench':                  ('🪑', 'Bench'),
    'library':                ('📚', 'Library'),
    'charging_station':       ('🔌', 'EV charging'),
    'bicycle_repair_station': ('🔧', 'Bike repair station'),
    'recycling':              ('♻️', 'Recycling point'),
}

# tourism=* (not amenity=*) — camping sibling layer. Keep OSM_AMENITIES unchanged.
OSM_TOURISM = {
    'camp_site':    ('⛺', 'Campground'),
    'caravan_site': ('🚐', 'Caravan site'),
}

# Emergency layer. Separate maps rather than more OSM_AMENITIES rows: every key
# in OSM_AMENITIES is an Amenities-layer kind (/api/amenities/nearby reads it),
# and a hospital is not a bench. Only parsed when the source asks for them
# (`emergency=True`), so the restroom/camping sources never start pinning ERs.
# Not amenity=shelter — in OSM that is overwhelmingly bus stops and picnic
# pavilions (162 of them around Gainesville), not somewhere to ride out a storm.
OSM_EMERGENCY_AMENITY = {
    'hospital':     ('🏥', 'Hospital'),
    'fire_station': ('🚒', 'Fire station'),
    'police':       ('👮', 'Police station'),
    'food_bank':    ('🍞', 'Food bank'),
}
OSM_EMERGENCY_TAG = {                      # emergency=*
    'defibrillator':     ('⚡', 'AED (defibrillator)'),
    'ambulance_station': ('🚑', 'Ambulance station'),
}
OSM_SOCIAL_FACILITY = {                    # social_facility=*
    'food_bank':    ('🍞', 'Food bank'),
    'soup_kitchen': ('🍲', 'Free meals'),
    'shelter':      ('🏠', 'Shelter'),
}
OSM_HEALTHCARE = {                         # healthcare=*
    'urgent_care': ('🏥', 'Urgent care'),
}

# tag → human line, for the handful of tags a visitor actually cares about
_OSM_DETAIL_TAGS = [
    ('opening_hours', 'Hours: {}'),
    ('fee',           'Fee: {}'),
    ('wheelchair',    'Wheelchair: {}'),
    ('operator',      'Run by {}'),
    ('bottle',        'Bottle filling: {}'),
    ('changing_table', 'Changing table: {}'),
    ('defibrillator:location', 'Where: {}'),
    ('phone',         'Phone: {}'),
]


def _osm_emergency_kind(tags):
    """(emoji, fallback title) for an emergency-layer feature, or None."""
    for key, table in (('emergency', OSM_EMERGENCY_TAG),
                       ('social_facility', OSM_SOCIAL_FACILITY),
                       ('amenity', OSM_EMERGENCY_AMENITY),
                       ('healthcare', OSM_HEALTHCARE)):
        if tags.get(key) in table:
            return table[tags[key]]
    return None


def fetch_overpass(lat, lng, radius_km=20, amenities=None, tourism=None, limit=500, session=None,
                   emergency=False):
    """OSM POIs within radius_km via public Overpass (scheduled import only).

    amenity=* (toilets/water/…) and/or tourism=* (camp_site/caravan_site), or
    with emergency=True the emergency-layer kinds (hospitals, fire, police,
    AEDs, food banks, shelters).
    Never call this per page view / moveend.
    """
    amenity_keys = [a for a in (amenities or []) if a in OSM_AMENITIES]
    tourism_keys = [t for t in (tourism or []) if t in OSM_TOURISM]
    if emergency and lat is not None and lng is not None:
        around = f'around:{int(float(radius_km) * 1000)},{lat},{lng}'
        parts = ''
        for key, table in (('amenity', OSM_EMERGENCY_AMENITY),
                           ('emergency', OSM_EMERGENCY_TAG),
                           ('social_facility', OSM_SOCIAL_FACILITY),
                           ('healthcare', OSM_HEALTHCARE)):
            alt = '|'.join(sorted(table))
            parts += (f'node["{key}"~"^({alt})$"]({around});'
                      f'way["{key}"~"^({alt})$"]({around});')
        return _overpass_post(f'[out:json][timeout:25];({parts});out center tags {int(limit)};',
                              limit=limit, session=session, emergency=True)
    if not amenity_keys and not tourism_keys:
        if amenities is None and tourism is None:
            amenity_keys = ['toilets', 'drinking_water']
        else:
            return []
    if lat is None or lng is None:
        return []
    around = f'around:{int(float(radius_km) * 1000)},{lat},{lng}'
    parts = ''.join(
        f'node["amenity"="{k}"]({around});way["amenity"="{k}"]({around});'
        for k in amenity_keys)
    parts += ''.join(
        f'node["tourism"="{k}"]({around});way["tourism"="{k}"]({around});'
        for k in tourism_keys)
    query = f'[out:json][timeout:25];({parts});out center tags {int(limit)};'
    return _overpass_post(query, limit=limit, session=session)


def overpass_json(query, session=None, timeout=60):
    """The raw Overpass answer for a query, from the first mirror that gives one."""
    last_err = None
    for endpoint in OVERPASS_URLS:
        try:
            r = (session or requests).post(endpoint, data={'data': query},
                                           timeout=timeout, headers={'User-Agent': USER_AGENT})
            r.raise_for_status()
            data = r.json()
            # A query that runs out of time still answers 200, with no elements
            # and a remark. That is a failure, not "nothing here".
            remark = (data.get('remark') or '') if isinstance(data, dict) else ''
            if 'runtime error' in remark.lower():
                raise RuntimeError(f'Overpass: {remark[:200]}')
            return data
        except Exception as e:                     # noqa: BLE001 — try the next mirror
            last_err = e
    raise last_err if last_err is not None else RuntimeError('no Overpass endpoints configured')


def _overpass_post(query, limit=500, session=None, emergency=False):
    return parse_overpass(overpass_json(query, session=session), limit=limit, emergency=emergency)


def _osm_image(tags):
    """A picture for an OSM feature, when the mappers left one.

    `image` is a plain URL. `wikimedia_commons` is a page name — 'File:X.jpg' —
    and Special:FilePath resolves one to the file itself at a given width. That
    is a documented redirect rather than an API call, so it costs no key, no
    quota, and no extra request from us at import time.

    Deliberately not mapillary: that one needs a key, and the point of this
    pipeline is that it asks nothing of anybody's billing.
    """
    from urllib.parse import quote
    direct = (tags.get('image') or '').strip()
    if direct.lower().startswith(('http://', 'https://')):
        return direct
    commons = (tags.get('wikimedia_commons') or '').strip()
    if commons.lower().startswith('file:'):
        name = commons[5:].strip().replace(' ', '_')
        if name:
            return ('https://commons.wikimedia.org/wiki/Special:FilePath/'
                    + quote(name, safe='') + '?width=800')
    return None


def parse_overpass(payload, limit=500, emergency=False):
    out = []
    for el in (payload or {}).get('elements', []):
        tags = el.get('tags') or {}
        amenity = tags.get('amenity')
        tourism = tags.get('tourism')
        kind = _osm_emergency_kind(tags) if emergency else None
        if kind:
            emoji, fallback = kind
        elif emergency:
            continue
        elif amenity in OSM_AMENITIES:
            emoji, fallback = OSM_AMENITIES[amenity]
        elif tourism in OSM_TOURISM:
            emoji, fallback = OSM_TOURISM[tourism]
        else:
            continue
        # ways carry their centroid under 'center'; nodes are their own point
        lat = el.get('lat', (el.get('center') or {}).get('lat'))
        lng = el.get('lon', (el.get('center') or {}).get('lon'))
        if lat is None or lng is None:
            continue
        details = [tpl.format(tags[key]) for key, tpl in _OSM_DETAIL_TAGS if tags.get(key)]
        if emergency and amenity == 'hospital' and tags.get('emergency') in ('yes', 'no'):
            details.insert(0, 'Emergency room: ' + ('yes' if tags['emergency'] == 'yes' else 'no'))
        details.append(OSM_ATTRIBUTION)
        osm_url = f"https://www.openstreetmap.org/{el.get('type')}/{el.get('id')}"
        out.append({
            'source': 'overpass',
            'external_id': f"{el.get('type')}/{el.get('id')}",
            'title': (tags.get('name') or fallback)[:200],
            'description': '\n'.join(details),
            'venue': None, 'address': None,
            'lat': float(lat), 'lng': float(lng),
            'start_date': None, 'start_time': None, 'end_time': None,
            'url': osm_url, 'image': _osm_image(tags), 'price': None, 'currency': None,
            'tz': None, 'emoji': emoji,
        })
    return out[:limit]


# ── CivicClerk (city meeting agendas) ────────────────────────────────────────
# Gainesville moved its meetings off Legistar to CivicClerk, which publishes an
# open OData API: Events (meetings) and Meetings/{agendaId} (the agenda tree,
# and after the meeting each item's recorded vote). One meeting becomes one
# dated listing; its substantive items ride along as `agenda_items` for the
# civic hook to turn into a text item + a community poll each.
#
# Its timestamps end in "Z" but are local wall-clock times — a Commission
# meeting at 10 a.m. is "T10:00:00Z" — so they are read as America/New_York.

CIVICCLERK_TZ = 'America/New_York'
CIVICCLERK_HTTP_TIMEOUT = 40
# Sections whose items are decisions or discussions worth a community view.
_CC_SECTION_RE = re.compile(r'resolution|ordinance|public hearing|business discussion|consent|'
                            r'planning petition|quasi-judicial|new business|old business', re.I)
# Items that are procedure, ceremony or housekeeping — never a poll.
_CC_SKIP_RE = re.compile(r'minutes|appointment|proclamation|recognition|break\b|public comment|'
                         r'call to order|adjournment|invocation|pledge|roll call|updates?\b|'
                         r'history moment|member comment|commission comment|next meeting|'
                         r'adoption of the agenda|upcoming items', re.I)


def _cc_text(v, cap=None):
    t = re.sub(r'<[^>]+>', ' ', str(v or ''))
    t = html_lib.unescape(t)
    t = re.sub(r'\s+', ' ', t).replace('\u200b', '').strip()
    return t[:cap] if cap else t


def _cc_item_name(raw):
    return re.sub(r'\s*\((?:B|NB)\)\s*$', '', _cc_text(raw)).strip()


def _cc_outcome(votes):
    """'Approve as recommended on first reading — passed 5–0 (Yes: …)' or None.
    Counted from the named votes rather than trusting passFail's sign."""
    lines = []
    for v in (votes or []):
        yes, no = v.get('yesVotes') or [], v.get('noVotes') or []
        if not yes and not no:
            continue
        verdict = 'passed' if len(yes) > len(no) else 'failed'
        line = f"{_cc_text(v.get('motionName')) or 'Motion'} — {verdict} {len(yes)}–{len(no)}"
        if no:
            line += f" (No: {', '.join(no)})"
        lines.append(line)
    return '; '.join(lines) or None


def parse_civicclerk_items(meeting):
    """The agenda tree → the items worth a poll, in agenda order."""
    out = []

    def walk(items, section, section_outcome=None):
        for it in items or []:
            name = _cc_item_name(it.get('agendaObjectItemName'))
            kids = it.get('childItems') or []
            if kids:
                # A consent agenda is voted as one block: the vote is recorded
                # on the section, and it is every item's outcome.
                walk(kids, name or section,
                     _cc_outcome(it.get('minutesItemVotes')) or section_outcome)
                continue
            if not name or not section or not _CC_SECTION_RE.search(section):
                continue
            if _CC_SKIP_RE.search(name) or len(name) < 6:
                continue
            recs = it.get('recommendedActions') or []
            rec = '; '.join(_cc_text(r.get('text') if isinstance(r, dict) else r)
                            for r in recs if r) or None
            out.append({
                'id': it.get('id'),
                'name': name[:240],
                'section': section[:120],
                'description': _cc_text(it.get('agendaObjectItemDescription'), 600) or None,
                'recommended': (rec or '')[:400] or None,
                'fiscal': _cc_text(it.get('fiscalImpactSummary'), 300) or None,
                'outcome': (_cc_outcome(it.get('minutesItemVotes'))
                            or (f'Adopted with the consent agenda — {section_outcome}'
                                if section_outcome and 'consent' in section.lower() else None)),
            })
    walk(meeting.get('items') or [], '')
    return out


def _cc_local(dt_s):
    """CivicClerk's '2026-10-01T10:00:00Z' (local wall time) → (date, 'HH:MM', utc_iso)."""
    try:
        from zoneinfo import ZoneInfo
        naive = datetime.strptime(str(dt_s)[:19], '%Y-%m-%dT%H:%M:%S')
        utc = naive.replace(tzinfo=ZoneInfo(CIVICCLERK_TZ)).astimezone(ZoneInfo('UTC'))
        return naive.date().isoformat(), naive.strftime('%H:%M'), utc.replace(tzinfo=None).isoformat()
    except Exception:
        return None, None, None


def parse_civicclerk_event(ev, meeting, portal_base, address=None):
    start_date, start_time, start_utc = _cc_local(ev.get('startDateTime'))
    if not start_date:
        return None
    loc = ev.get('eventLocation') or {}
    venue = ', '.join(x for x in (_cc_text(loc.get('address1')), _cc_text(loc.get('address2'))) if x) or None
    items = parse_civicclerk_items(meeting or {}) if meeting else []
    portal = f"{portal_base.rstrip('/')}/event/{ev.get('id')}/overview"
    desc = ('A public meeting of the City of Gainesville. Each agenda item below has an '
            'unofficial community poll — nothing here is sent to the City. To be heard, '
            'send a written comment through the City\'s meeting page or speak at the meeting.')
    sig = '|'.join(f"{i['id']}:{i['name']}:{i.get('outcome') or ''}" for i in items)
    return {
        'source': 'civicclerk',
        'external_id': f"cc:{ev.get('id')}",
        'title': (_cc_text(ev.get('eventName')) or 'City meeting')[:200],
        'description': desc,
        'venue': venue,
        'address': address or venue,
        'lat': None, 'lng': None,
        'start_date': start_date, 'start_time': start_time, 'end_time': None,
        'url': portal, 'image': None, 'price': None, 'currency': None,
        'tz': CIVICCLERK_TZ,
        'agenda_items': items,
        'agenda_sig': hashlib.sha256(sig.encode('utf-8')).hexdigest()[:16] if items else None,
        'starts_utc': start_utc,
    }


def fetch_civicclerk(api_base, portal_base, bodies=None, days_ahead=30, days_back=14,
                     address=None, limit=60, session=None):
    """Meetings of the named bodies from days_back ago to days_ahead out, each
    with its parsed agenda. Past meetings stay in range so their recorded votes
    (minutesItemVotes) reach the notes after the meeting."""
    now = datetime.utcnow()
    lo = (now - timedelta(days=days_back)).strftime('%Y-%m-%dT00:00:00Z')
    hi = (now + timedelta(days=days_ahead)).strftime('%Y-%m-%dT23:59:59Z')
    sess = session or requests
    hdr = {'User-Agent': USER_AGENT, 'Accept': 'application/json'}
    r = sess.get(f"{api_base.rstrip('/')}/v1/Events", timeout=CIVICCLERK_HTTP_TIMEOUT, headers=hdr,
                 params={'$filter': f'startDateTime ge {lo} and startDateTime le {hi}',
                         '$orderby': 'startDateTime', '$top': '200'})
    r.raise_for_status()
    wanted = {b.strip().lower() for b in (bodies or []) if b}
    out = []
    for ev in (r.json() or {}).get('value') or []:
        name = _cc_text(ev.get('eventName')).lower()
        cat = _cc_text(ev.get('categoryName')).lower()
        if wanted and name not in wanted and cat not in wanted:
            continue
        meeting = None
        if (ev.get('agendaId') or 0) > 0:
            try:
                mr = sess.get(f"{api_base.rstrip('/')}/v1/Meetings/{int(ev['agendaId'])}",
                              timeout=CIVICCLERK_HTTP_TIMEOUT, headers=hdr)
                mr.raise_for_status()
                meeting = mr.json()
            except Exception:                   # noqa: BLE001 — a meeting without its agenda is still a meeting
                meeting = None
        rec = parse_civicclerk_event(ev, meeting, portal_base, address=address)
        if rec:
            out.append(rec)
        if len(out) >= limit:
            break
    return out


# ── GeoJSON (city open-data portals) ─────────────────────────────────────────
# Socrata and ArcGIS Open Data both export FeatureCollection GeoJSON, which
# covers most "the city publishes a map of X" datasets. Licensing varies by
# portal (usually public domain / CC0) — check the dataset page when adding one.

_GJ_TITLE_KEYS = ['name', 'NAME', 'title', 'site_name', 'facility', 'facility_name',
                  'label', 'location_name', 'park_name', 'station_name']
_GJ_TRAIL_TITLE_KEYS = ['trail_name', 'TRAIL_NAME', 'TrailName', 'TRAILNAME',
                        'trailname', 'TRAIL', 'Trail']
_GJ_DESC_KEYS = ['description', 'DESCRIPTION', 'notes', 'details', 'address',
                 'ADDRESS', 'location', 'amenities']
# City open-data portals name a photo column a dozen ways and agree on none of
# them. Cheap to look for, and a wrong guess is now a link chip rather than a
# broken tile, so the list can afford to be generous.
_GJ_IMAGE_KEYS = ['image', 'IMAGE', 'image_url', 'imageUrl', 'img', 'img_url',
                  'photo', 'PHOTO', 'photo_url', 'photoUrl', 'picture',
                  'thumbnail', 'thumb', 'thumbnail_url', 'media_url']


def _gj_image(props):
    """The first property that looks like a picture URL."""
    for k in _GJ_IMAGE_KEYS:
        v = props.get(k)
        if isinstance(v, str) and v.strip().lower().startswith(('http://', 'https://')):
            return v.strip()
    return None

TRAILS_LIMIT = 300
TRAILS_ATTRIBUTION = 'City open data (imported trails GeoJSON)'
TRAILS_HTTP_TIMEOUT = 40


class TrailsForbidden(ValueError):
    """NPS Data API and keyed portals are not used."""


def _trails_guard_url(url):
    u = (url or '').strip()
    low = u.lower()
    if not u:
        raise TrailsForbidden('A trails GeoJSON URL is required')
    if 'nps.gov' in low or 'irmaservices.nps' in low:
        raise TrailsForbidden('NPS Data API is not used')
    if any(tok in low for tok in ('access_token=', 'api_key=', 'apikey=', 'token=')):
        raise TrailsForbidden('Keyed trail portals are not used')
    return u


def _downsample_line(pts, max_pts=400):
    if not isinstance(pts, list) or len(pts) < 2:
        return []
    clean = []
    for p in pts:
        if not isinstance(p, (list, tuple)) or len(p) < 2:
            continue
        try:
            clean.append([float(p[0]), float(p[1])])
        except (TypeError, ValueError):
            continue
    if len(clean) < 2:
        return []
    if len(clean) <= max_pts:
        return clean
    step = (len(clean) - 1) / float(max_pts - 1)
    out = [clean[int(round(i * step))] for i in range(max_pts - 1)]
    out.append(clean[-1])
    return out


def _gj_line_geom(geom, max_pts=400):
    """Return (lat, lng, geojson_geometry) for LineString / MultiLineString."""
    gtype = (geom or {}).get('type')
    coords = (geom or {}).get('coordinates') or []
    if gtype == 'LineString':
        pts = _downsample_line(coords, max_pts)
        if len(pts) < 2:
            return None
        mid = pts[len(pts) // 2]
        return float(mid[1]), float(mid[0]), {'type': 'LineString', 'coordinates': pts}
    if gtype == 'MultiLineString':
        parts = []
        budget = max(20, max_pts // max(1, min(len(coords), 8)))
        for part in coords:
            d = _downsample_line(part, budget)
            if len(d) >= 2:
                parts.append(d)
        if not parts:
            return None
        longest = max(parts, key=len)
        mid = longest[len(longest) // 2]
        return (float(mid[1]), float(mid[0]),
                {'type': 'MultiLineString', 'coordinates': parts})
    return None


def fetch_geojson(url, limit=500, title_key=None, session=None, lines=False, shape=None):
    r = (session or requests).get(url, timeout=HTTP_TIMEOUT,
                                  headers={'User-Agent': USER_AGENT})
    r.raise_for_status()
    return parse_geojson(r.json(), source_url=url, limit=limit, title_key=title_key,
                         lines=lines, shape=shape)


def fetch_trails(url, limit=TRAILS_LIMIT, title_key=None, session=None):
    """Tokenless trails GeoJSON / FeatureServer. Never NPS. Never moveend."""
    url = _trails_guard_url(url)
    r = (session or requests).get(url, timeout=TRAILS_HTTP_TIMEOUT,
                                  headers={'User-Agent': USER_AGENT})
    r.raise_for_status()
    return parse_geojson(r.json(), source_url=url, limit=limit, title_key=title_key,
                         lines=True, source='trails')


def _gj_title_case(t):
    """'ST MADELEINE COMMUNITY OUTREACH' → 'St Madeleine Community Outreach'.

    Only for a string that is all capitals: a portal that already wrote 'UF
    Health' or 'McDonald' knows its own name better than str.title() does."""
    if not t or t != t.upper():
        return t
    keep = ('UF', 'VA', 'USA', 'YMCA', 'NE', 'NW', 'SE', 'SW', 'II', 'III', 'AME', 'CME')
    return ' '.join(w if w in keep else w.capitalize() for w in t.split())


def _gj_shape(rec, props, shape):
    """Per-source presentation, from the source's params (all optional):

      emoji_by:   {"field": "type", "map": {"EMS Response": "🚑"}}
      title_case: true — un-shout an ALL CAPS portal's names
      desc:       [["phone", "Phone: {}"], ["webpage", "{}"]] — replaces the
                  generic description guess with lines the source chose
      flag_lines: {"field": "flag", "map": {"NV": "Unverified listing."}}
      note:       one line appended to every row (provenance, call-ahead)

    This is what lets one GeoJSON adapter carry a county fire-station layer
    and a state food-pantry list without a parser for each."""
    if not shape:
        return rec
    eb = shape.get('emoji_by') or {}
    if eb.get('field'):
        emoji = (eb.get('map') or {}).get(str(props.get(eb['field']) or '').strip())
        if emoji:
            rec['emoji'] = emoji
    if shape.get('title_case'):
        rec['title'] = _gj_title_case(rec['title'])
    lines = []
    if shape.get('desc'):
        for key, tpl in shape['desc']:
            v = str(props.get(key) or '').strip()
            if v and shape.get('title_case') and v == v.upper() and not v.startswith('http'):
                # 'FOOD PANTRY' → 'Food pantry'; 'HARVEST FOOD EVERY MONDAY 10AM'
                # → 'Harvest food every monday 10am'. Sentence case, not title
                # case: these are phrases, not names.
                v = '; '.join(part.strip().capitalize() for part in v.split(';'))
            if v:
                lines.append(tpl.format(v))
    elif rec.get('description'):
        lines.append(rec['description'])
    fl = shape.get('flag_lines') or {}
    if fl.get('field'):
        extra = (fl.get('map') or {}).get(str(props.get(fl['field']) or '').strip())
        if extra:
            lines.append(extra)
    if shape.get('note'):
        lines.append(shape['note'])
    rec['description'] = '\n'.join(lines)[:1500] or None
    if shape.get('address_from'):
        parts = [str(props.get(k) or '').strip() for k in shape['address_from']]
        if shape.get('title_case'):
            parts = [_gj_title_case(p) for p in parts]
        addr = ', '.join(p for p in parts if p)
        if addr:
            rec['address'] = addr
    return rec


def parse_geojson(payload, source_url=None, limit=500, title_key=None,
                  lines=False, source='geojson', shape=None):
    feats = (payload or {}).get('features') or []
    out = []
    title_keys = ([title_key] if title_key else [])
    if lines:
        title_keys = title_keys + _GJ_TRAIL_TITLE_KEYS + _GJ_TITLE_KEYS
    else:
        title_keys = title_keys + _GJ_TITLE_KEYS
    for i, f in enumerate(feats):
        geom = f.get('geometry') or {}
        gtype = geom.get('type')
        lat = lng = None
        line_geom = None
        if gtype == 'Point':
            coords = geom.get('coordinates') or []
            if len(coords) < 2:
                continue
            try:
                lng, lat = float(coords[0]), float(coords[1])
            except (TypeError, ValueError):
                continue
        elif lines and gtype in ('LineString', 'MultiLineString'):
            parsed = _gj_line_geom(geom)
            if not parsed:
                continue
            lat, lng, line_geom = parsed
        else:
            continue                      # polygons stay later; Point-only default
        props = f.get('properties') or {}
        title = None
        for k in title_keys:
            if k and props.get(k):
                title = str(props[k]).strip()
                break
        if not title:
            continue                      # a pin with no name is noise, skip it
        desc = None
        for k in _GJ_DESC_KEYS + (['park_name', 'surface', 'difficulty'] if lines else []):
            if props.get(k) and str(props[k]).strip() != title:
                desc = str(props[k]).strip()[:500]
                break
        ext = str(f.get('id') or props.get('id') or props.get('objectid')
                  or props.get('OBJECTID') or f'{lat:.6f},{lng:.6f}|{title}')
        rec = {
            'source': source, 'external_id': ext[:190], 'title': title[:200],
            'description': desc, 'venue': None,
            'address': (str(props.get('address') or props.get('ADDRESS')
                            or props.get('park_name') or '') or None),
            'lat': lat, 'lng': lng,
            'start_date': None, 'start_time': None, 'end_time': None,
            'url': source_url, 'image': _gj_image(props), 'price': None, 'currency': None,
            'tz': None,
        }
        if line_geom:
            rec['geometry'] = line_geom
            rec['emoji'] = '🥾'
            rec['attribution'] = TRAILS_ATTRIBUTION
        out.append(_gj_shape(rec, props, shape))
    return out[:limit]


# ── GTFS static stops (agency zip) ───────────────────────────────────────────
# Download the published zip, read stops.txt only. Never GTFS-RT (often keyed).
# Never Mobility Database API tokens. Discover URLs from agency sites / the
# Mobility CSV; do not call api.mobilitydatabase.org.

GTFS_STOP_LIMIT = 800
GTFS_ZIP_TIMEOUT = 90
GTFS_ATTRIBUTION = 'Agency GTFS static (imported stops.txt)'


class GtfsForbidden(ValueError):
    """GTFS-RT and Mobility API tokens are not used."""


def _gtfs_guard_url(url):
    u = (url or '').strip().lower()
    if not u:
        raise GtfsForbidden('A GTFS zip URL is required')
    if 'api.mobilitydatabase.org' in u or '/v1/feeds' in u:
        raise GtfsForbidden('Mobility Database API tokens are not used')
    if any(tok in u for tok in ('access_token=', 'api_key=', 'apikey=', 'gtfs-rt',
                                'gtfsrt', 'tripupdates', 'vehiclepositions',
                                'realtime', 'gtfs_rt')):
        raise GtfsForbidden('GTFS-Realtime and keyed URLs are not used')
    return (url or '').strip()


def fetch_gtfs(url, limit=GTFS_STOP_LIMIT, session=None):
    """GET a static GTFS zip and return stop pins. Never GTFS-RT."""
    url = _gtfs_guard_url(url)
    r = (session or requests).get(url, timeout=GTFS_ZIP_TIMEOUT,
                                  headers={'User-Agent': USER_AGENT})
    r.raise_for_status()
    return parse_gtfs_zip(r.content, source_url=url, limit=limit)


def parse_gtfs_zip(blob, source_url=None, limit=GTFS_STOP_LIMIT):
    """Parse stops.txt from a GTFS zip (optionally nested)."""
    if not blob:
        return []
    try:
        z = zipfile.ZipFile(io.BytesIO(blob))
    except zipfile.BadZipFile:
        return []
    names = z.namelist()
    stop_name = None
    for n in names:
        base = n.replace('\\', '/').rstrip('/').split('/')[-1].lower()
        if base == 'stops.txt':
            stop_name = n
            break
    if not stop_name:
        return []
    raw = z.read(stop_name)
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('latin-1', errors='replace')
    return parse_gtfs_stops(text, source_url=source_url, limit=limit)


def parse_gtfs_stops(text, source_url=None, limit=GTFS_STOP_LIMIT):
    """stops.txt → undated place dicts. Prefers stations; skips entrances."""
    limit = int(limit or GTFS_STOP_LIMIT)
    rows = list(csv.DictReader(io.StringIO(text or '')))
    stations, stops = [], []
    for row in rows:
        loc = str(row.get('location_type') or '').strip()
        if loc in ('2', '3', '4'):
            continue
        name = (row.get('stop_name') or '').strip()
        if not name:
            continue
        try:
            lat = float(row.get('stop_lat'))
            lng = float(row.get('stop_lon'))
        except (TypeError, ValueError):
            continue
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            continue
        sid = (row.get('stop_id') or '').strip() or f'{lat:.5f},{lng:.5f}'
        rec = {
            'source': 'gtfs',
            'external_id': sid[:190],
            'title': name[:200],
            'description': GTFS_ATTRIBUTION,
            'venue': name[:200],
            'address': (row.get('stop_desc') or '').strip() or None,
            'lat': lat, 'lng': lng,
            'start_date': None, 'start_time': None, 'end_time': None,
            'url': source_url, 'image': None, 'price': None, 'currency': None,
            'tz': None, 'emoji': '🚉',
            'attribution': GTFS_ATTRIBUTION,
        }
        if loc == '1':
            stations.append(rec)
        else:
            stops.append(rec)
    out = stations + stops
    return out[:limit]


# ── OpenAgenda public JSON (unkeyed) ─────────────────────────────────────────
# GET https://openagenda.com/agendas/{uid}/events.json — Licence Ouverte.
# This is a publisher JSON export, not schema.org JSON-LD in HTML, and not
# api.openagenda.com/v2 (that API requires a key and is forbidden here).


class OpenAgendaForbidden(ValueError):
    """Keyed API v2 URLs are not used."""


def _oa_text(v):
    if isinstance(v, str):
        return v.strip() or None
    if isinstance(v, dict):
        for lang in ('fr', 'en', 'es', 'de', 'it', 'nl', 'eu', 'ca'):
            t = v.get(lang)
            if isinstance(t, str) and t.strip():
                return t.strip()
        for t in v.values():
            if isinstance(t, str) and t.strip():
                return t.strip()
    return None


def _oa_float(v):
    try:
        if v is None or v == '':
            return None
        return float(v)
    except (TypeError, ValueError):
        return None


def _oa_hhmm(v):
    if not isinstance(v, str) or len(v) < 4:
        return None
    m = re.match(r'^(\d{1,2}):(\d{2})', v.strip())
    if not m:
        return None
    return f'{int(m.group(1)):02d}:{m.group(2)}'


def _oa_guard_url(url):
    """Reject keyed API v2. Catalog `key=` is stripped later, never sent."""
    u = (url or '').strip()
    low = u.lower()
    if 'api.openagenda.com/v2' in low:
        raise OpenAgendaForbidden(
            'OpenAgenda API v2 is keyed; use unkeyed /agendas/{uid}/events.json')
    return u


def parse_openagenda(payload, source_url=None, limit=200, skip_past=True):
    """Normalise an OpenAgenda events.json object (or JSON string)."""
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except (ValueError, TypeError):
            return []
    if not isinstance(payload, dict):
        return []
    rows = payload.get('events') or []
    today = datetime.utcnow().strftime('%Y-%m-%d')
    out, seen = [], set()
    for e in rows:
        if not isinstance(e, dict):
            continue
        title = _oa_text(e.get('title'))
        start_date = e.get('firstDate') if isinstance(e.get('firstDate'), str) else None
        if not title or not start_date or len(start_date) < 10:
            continue
        start_date = start_date[:10]
        try:
            datetime.strptime(start_date, '%Y-%m-%d')
        except ValueError:
            continue
        if skip_past and start_date < today:
            continue
        uid = e.get('uid')
        ext = str(uid) if uid is not None else f"{title}|{start_date}"
        if ext in seen:
            continue
        seen.add(ext)
        loc = e.get('location') if isinstance(e.get('location'), dict) else {}
        lat = _oa_float(e.get('latitude'))
        lng = _oa_float(e.get('longitude'))
        if lat is None:
            lat = _oa_float(loc.get('latitude'))
        if lng is None:
            lng = _oa_float(loc.get('longitude'))
        venue = (e.get('locationName') or loc.get('name') or None)
        if isinstance(venue, str):
            venue = venue.strip() or None
        addr_parts = [
            e.get('address') or loc.get('address'),
            e.get('city') or loc.get('city'),
        ]
        address = ', '.join(p.strip() for p in addr_parts if isinstance(p, str) and p.strip()) or None
        img = e.get('image') or e.get('thumbnail')
        if isinstance(img, dict):
            img = img.get('base') or img.get('filename') or None
        if not (isinstance(img, str) and img.startswith(('http://', 'https://'))):
            img = None
        tz = loc.get('timezone') or e.get('timezone') or 'Europe/Paris'
        if not isinstance(tz, str) or not tz.strip():
            tz = 'Europe/Paris'
        desc = _oa_text(e.get('description')) or _oa_text(e.get('longDescription'))
        out.append({
            'source': 'openagenda',
            'external_id': ext[:190],
            'title': title[:200],
            'description': (desc[:4000] if desc else None),
            'venue': (venue[:300] if venue else None),
            'address': (address[:500] if address else None),
            'lat': lat, 'lng': lng,
            'start_date': start_date,
            'start_time': _oa_hhmm(e.get('firstTimeStart')),
            'end_time': _oa_hhmm(e.get('firstTimeEnd')),
            'url': (e.get('canonicalUrl') or e.get('permalink') or source_url),
            'image': img,
            'price': None, 'currency': None,
            'tz': tz,
        })
        if len(out) >= limit:
            break
    out.sort(key=lambda x: (x['start_date'], x['start_time'] or ''))
    return out[:limit]


def fetch_openagenda(url, limit=200, skip_past=True, session=None):
    """Page through the public unkeyed JSON export until `limit` upcoming events.

    Never calls API v2. Strips a `key=` query if a catalog URL included one.
    """
    url = _oa_guard_url(url)
    from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

    def page_url(offset, page_limit):
        p = urlparse(url)
        q = {k: v for k, v in parse_qsl(p.query, keep_blank_values=True)
             if k.lower() != 'key'}
        q['limit'] = str(page_limit)
        q['offset'] = str(offset)
        # Unkeyed public export accepts relative[]=upcoming (not API v2).
        if skip_past and 'relative[]' not in q:
            q['relative[]'] = 'upcoming'
        return urlunparse((p.scheme, p.netloc, p.path, p.params, urlencode(q), ''))

    collected, offset, total = [], 0, None
    page_limit = min(300, max(int(limit or 200), 20))
    while len(collected) < limit:
        r = _http_get(page_url(offset, page_limit), session=session, timeout=HTTP_TIMEOUT)
        r.raise_for_status()
        try:
            payload = r.json()
        except (ValueError, TypeError) as e:
            raise ValueError(f'OpenAgenda export was not JSON: {e}') from e
        if not isinstance(payload, dict):
            raise ValueError('OpenAgenda export was not a JSON object')
        remaining = limit - len(collected)
        batch = parse_openagenda(payload, source_url=url, limit=remaining,
                                 skip_past=skip_past)
        have = {e['external_id'] for e in collected}
        for ev in batch:
            if ev['external_id'] in have:
                continue
            collected.append(ev)
            have.add(ev['external_id'])
            if len(collected) >= limit:
                break
        total = payload.get('total')
        n_raw = len(payload.get('events') or [])
        offset += n_raw if n_raw else page_limit
        if n_raw == 0:
            break
        if isinstance(total, int) and offset >= total:
            break
        if n_raw < page_limit and not isinstance(total, int):
            break
        if offset > 8000:
            break
    collected.sort(key=lambda e: (e['start_date'], e['start_time'] or ''))
    return collected[:limit]


# ── Campus gazetteers ────────────────────────────────────────────────────────
# A campus calendar says where an event is the way people there say it —
# "Little Hall", "NPB 2205", "Reitz North Lawn" — and a street geocoder cannot
# place a building or a room. A gazetteer is a small file of a campus's own
# names (docs/gazetteer_<name>.json, built by tools/build_gazetteer_*.py from
# OpenStreetMap). Matching is by whole words, longest name wins, so "McCarty
# Hall A" beats "McCarty" and "Reitz Union Grand Ballroom" finds the Union.

_GAZ_CACHE = {}
_GAZ_PREFIX_RE = re.compile(
    r"^(?:gainesville\s*,?\s*fla?\.?\s*,?\s*|university of florida\s*,?\s*)+")
_GAZ_ONLINE_RE = re.compile(r'\b(?:online|zoom|virtual|webinar|livestream|ms teams|microsoft teams)\b')


def gaz_norm(text):
    """Lowercase, one kind of apostrophe and ampersand, punctuation to spaces."""
    s = (text or '').lower().replace('&amp;', '&').replace('’', "'").replace('`', "'")
    s = s.replace('\\,', ',').replace('\\;', ';')
    s = re.sub(r"[^a-z0-9&'. ]+", ' ', s)          # hyphens too: "Center-Exploration Room"
    s = re.sub(r'\s+', ' ', s).strip(' .,-')
    return s


def load_gazetteer(path):
    """The file's places and codes, indexed for matching; None if unreadable
    (tests copy the app without docs/, and a missing file must mean 'no
    campus matches', never a crash in the nightly import)."""
    if path in _GAZ_CACHE:
        return _GAZ_CACHE[path]
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        _GAZ_CACHE[path] = None
        return None
    by_name = {p['n']: p for p in data.get('places', [])}
    keys = {}
    for p in data.get('places', []):
        for k in p.get('k', []):
            prev = keys.get(k)
            # Two places claiming one key: the UF-numbered one wins.
            if prev is None or (p.get('uf') and not prev.get('uf')):
                keys[k] = p
    codes = {c: by_name[n] for c, n in (data.get('codes') or {}).items() if n in by_name}
    # Longest first, so the first whole-word hit is the most specific name.
    ordered = sorted(keys, key=len, reverse=True)
    g = {'keys': keys, 'ordered': ordered, 'codes': codes}
    _GAZ_CACHE[path] = g
    return g


# Another city named in the location ("Athens, Ga.", "East Hampton, N.Y. /
# Maidstone Club"): an away game or a trip. Such a string must never reach a
# campus gazetteer, where one of its words could match a building at home.
_GAZ_STATES = {
    'al', 'ala', 'ak', 'az', 'ariz', 'ar', 'ark', 'ca', 'calif', 'co', 'colo', 'ct', 'conn',
    'de', 'del', 'fl', 'fla', 'ga', 'hi', 'id', 'il', 'ill', 'in', 'ind', 'ia', 'iowa', 'ks',
    'kan', 'ky', 'la', 'me', 'md', 'ma', 'mass', 'mi', 'mich', 'mn', 'minn', 'ms', 'miss',
    'mo', 'mt', 'mont', 'ne', 'neb', 'nv', 'nev', 'nh', 'nj', 'nm', 'ny', 'nc', 'nd', 'oh',
    'ohio', 'ok', 'okla', 'or', 'ore', 'pa', 'penn', 'ri', 'sc', 'sd', 'tn', 'tenn', 'tx',
    'tex', 'ut', 'vt', 'va', 'wa', 'wash', 'wv', 'wi', 'wis', 'wy', 'the bahamas', 'bahamas',
    'mexico', 'canada', 'puerto rico', 'dc',
}


def gaz_elsewhere(text):
    """True when the location names a city other than Gainesville."""
    # Split on the ORIGINAL commas and slashes — gaz_norm turns them to spaces.
    raw = (text or '').lower().replace('\\,', ',').replace('&amp;', '&')
    segs = [re.sub(r'[^a-z ]+', '', x).strip() for x in re.split(r'[,/]', raw)]
    for i, seg in enumerate(segs):
        if seg in _GAZ_STATES and i > 0 and segs[i - 1] and segs[i - 1] != 'gainesville':
            return True
    return False


def gazetteer_place(text, gaz):
    """(lat, lng, name) for a campus location string, or None."""
    if not gaz or not text or gaz_elsewhere(text):
        return None
    # A room code leads in capitals ("NPB 2205", "FLG Courtyard"). Read from
    # the original case, so an ordinary first word ("And", "Lit") never is one.
    m = re.match(r'\s*([A-Z]{2,5})(?=[\s\d\-,]|$)', text)
    if m and m.group(1).lower() in gaz['codes']:
        p = gaz['codes'][m.group(1).lower()]
        return p['lat'], p['lng'], p['n']
    s = _GAZ_PREFIX_RE.sub('', gaz_norm(text))
    if not s:
        return None
    padded = f' {s} '
    for k in gaz['ordered']:
        if f' {k} ' in padded or padded.startswith(f' {k},') or f' {k},' in padded or f' {k}.' in padded:
            p = gaz['keys'][k]
            return p['lat'], p['lng'], p['n']
    return None


def looks_online(text):
    """An event whose location is a video call, not a place."""
    return bool(_GAZ_ONLINE_RE.search(gaz_norm(text)))


# ── Registry ─────────────────────────────────────────────────────────────────

ADAPTERS = {
    'ics': fetch_ics,
    'jsonld': fetch_jsonld,
    'overpass': fetch_overpass,
    'geojson': fetch_geojson,
    'openagenda': fetch_openagenda,
}


# First-metro catalog (Gainesville / north-central FL). Seeded by
# `python leelamaps.py seed-events`. Live-checked 2026-09-14.
# Visit Gainesville's public iCal is text/calendar; the site's robots.txt
# Disallow `/*?*ical=` targets crawler query spam — this URL is the calendar
# subscription the page itself publishes. JSON-LD on /events/ had no Event nodes.
GAINESVILLE_EVENT_SEEDS = [
    {
        'name': 'Visit Gainesville',
        'adapter': 'ics',
        'url': 'https://www.visitgainesville.com/events/?ical=1',
        'emoji': '🎟️',
        'default_lat': 29.6516,
        'default_lng': -82.3248,
        'verified': '2026-09-14: HTTP 200 text/calendar, VEVENTs with LOCATION (no GEO)',
    },
]
