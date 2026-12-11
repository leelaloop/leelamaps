#!/usr/bin/env python3
"""
seed_data.py — Import open community-resource data into LeelaMaps.

Usage (run from the leelamaps directory):
  python3 seed_data.py                                      # whole world
  python3 seed_data.py --bbox 34,-118,35,-117               # LA area
  python3 seed_data.py --only hackerspaces seed_libraries   # specific categories
  python3 seed_data.py --skip fruit_trees                   # skip one
  python3 seed_data.py --max-fruit 500                      # limit fruit-tree imports
  python3 seed_data.py --list                               # list available categories

Data sources used:
  • OpenStreetMap via Overpass API  — CC BY-SA, openstreetmap.org
  • Falling Fruit                   — CC BY-SA, fallingfruit.org
"""

import sys, os, time, argparse, secrets
import requests
from datetime import datetime

# ── Bootstrap app ─────────────────────────────────────────────────────────────
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from leelamaps import app, db, User, Note, NotificationSettings  # noqa: E402

# ── Bot account definitions ───────────────────────────────────────────────────
# Bots never log in through the UI; the password only has to exist.
# Set BOT_PASSWORD in .env, or a random one is used.
BOT_PASSWORD = os.environ.get('BOT_PASSWORD') or secrets.token_urlsafe(24)

BOTS = {
    'fruitmap': {
        'bio': '🍎 Urban fruit trees, nut trees & foraging spots — data from Falling Fruit (fallingfruit.org). '
               'Add your own finds by posting a note!',
        'emoji': '🍎', 'color': '#f59e0b',
    },
    'seedkeeper': {
        'bio': '🌱 Seed banks, seed libraries, and county seed-share programs. '
               'Borrow seeds, grow food, return seeds.',
        'emoji': '🌱', 'color': '#10b981',
    },
    'compostmap': {
        'bio': '♻️ Community compost drop-off sites and organic waste recycling points. '
               'Keep food scraps out of the landfill.',
        'emoji': '♻️', 'color': '#84cc16',
    },
    'earthbuilds': {
        'bio': '🏠 Earthen architecture — cob, adobe, rammed earth, mud brick, straw bale, '
               'and other natural building traditions around the world.',
        'emoji': '🏠', 'color': '#d97706',
    },
    'hackermap': {
        'bio': '💻 Hackerspaces, makerspaces, fab labs, and community tech workshops. '
               'Places to build, learn, and collaborate.',
        'emoji': '💻', 'color': '#6366f1',
    },
    'gardenmap': {
        'bio': '🌿 Community gardens, allotments, and shared growing spaces open to local growers.',
        'emoji': '🌿', 'color': '#22c55e',
    },
    'repairmap': {
        'bio': '🔧 Repair cafes, fix-it clinics, and tool-lending libraries. '
               'Fix things, fight planned obsolescence.',
        'emoji': '🔧', 'color': '#f97316',
    },
    'foodforest': {
        'bio': '🌳 Food forests and edible landscape parks — perennial polyculture in your city.',
        'emoji': '🌳', 'color': '#15803d',
    },
    'watermap': {
        'bio': '💧 Public drinking water fountains, natural springs, and community water sources.',
        'emoji': '💧', 'color': '#0ea5e9',
    },
    'mutualaid': {
        'bio': '🤝 Community fridges, little free libraries, free stores, give-boxes, '
               'and mutual-aid hubs.',
        'emoji': '🤝', 'color': '#ec4899',
    },
}

HEADERS = {
    'User-Agent': 'LeelaMaps/1.0 community-data-seeder '
                  '(https://leelamaps.com; hello@leelamaps.com)',
}


# ── Helpers ───────────────────────────────────────────────────────────────────

def _get_or_create_bot(username):
    cfg = BOTS[username]
    user = User.query.filter_by(username=username).first()
    if user:
        print(f'  ✓ @{username} already exists (id={user.id})')
        return user
    user = User(
        username=username,
        email=f'{username}@leelamaps.bot',
        bio=cfg['bio'],
        tier='free',
        is_admin=False,
        is_banned=False,
        created_at=datetime.utcnow(),
        last_seen=datetime.utcnow(),
    )
    user.set_password(BOT_PASSWORD)
    db.session.add(user)
    db.session.flush()                              # get user.id without committing
    db.session.add(NotificationSettings(
        user_id=user.id,
        in_app_enabled=False,
        email_enabled=False,
        push_enabled=False,
    ))
    db.session.commit()
    print(f'  ✓ Created @{username} (id={user.id})')
    return user


def _exists(user_id, lat, lng, tol=0.0001):
    """True if a note from this bot already sits within tol degrees."""
    return Note.query.filter(
        Note.user_id == user_id,
        Note.lat.between(lat - tol, lat + tol),
        Note.lng.between(lng - tol, lng + tol),
    ).first() is not None


def _add(user, lat, lng, text, emoji, color, address=None, place_name=None):
    note = Note(
        user_id=user.id,
        lat=round(lat, 7), lng=round(lng, 7),
        text=text,
        privacy='public',
        emoji=emoji,
        marker_color=color,
        allow_comments=True,
        address=address,
        place_name=(place_name or '')[:200] if place_name else None,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )
    db.session.add(note)


def _bbox_str(bbox):
    sw_lat, sw_lng, ne_lat, ne_lng = bbox
    return f'{sw_lat},{sw_lng},{ne_lat},{ne_lng}'


# Continental chunks used when the caller asks for a world-wide bbox.
# Overpass times out on single world-wide queries for dense tags.
_CONTINENTS = [
    ('N America',      14, -170,  75,  -50),
    ('S America',     -60,  -85,  15,  -30),
    ('Europe',         34,  -25,  75,   50),
    ('Africa',        -40,  -20,  40,   55),
    ('Middle East',    14,   25,  45,   75),
    ('S+SE Asia',     -12,   60,  40,  140),
    ('NE Asia',        35,  100,  80,  180),
    ('Oceania',       -55,  110,  10,  180),
]

def _is_world(bbox):
    sw_lat, sw_lng, ne_lat, ne_lng = bbox
    return sw_lat <= -80 and sw_lng <= -170 and ne_lat >= 80 and ne_lng >= 170


def _overpass(ql, timeout=90, retries=1):
    """POST an Overpass QL query, return elements list (empty on error).
    Retries once on timeout or server overload with a longer wait."""
    for attempt in range(retries + 1):
        try:
            r = requests.post(
                'https://overpass-api.de/api/interpreter',
                data={'data': ql},
                headers=HEADERS,
                timeout=timeout + 20,
            )
            r.raise_for_status()
            ct = r.headers.get('content-type', '')
            if 'json' not in ct:
                body = r.text[:200]
                if 'Too Many Requests' in body or 'rate_limited' in body or 'overloaded' in body.lower():
                    if attempt < retries:
                        print(f' [rate-limited, waiting 30s]', end='', flush=True)
                        time.sleep(30)
                        continue
                print(f'    ⚠ Overpass returned non-JSON ({ct[:40]}): {body}')
                return []
            data = r.json()
            remark = data.get('remark', '')
            if 'runtime error' in remark or 'timeout' in remark.lower():
                if attempt < retries:
                    print(f' [runtime error, waiting 20s]', end='', flush=True)
                    time.sleep(20)
                    continue
                print(f'    ⚠ Overpass remark: {remark[:120]}')
                return []
            return data.get('elements', [])
        except requests.exceptions.Timeout:
            if attempt < retries:
                print(f' [timeout, waiting 20s]', end='', flush=True)
                time.sleep(20)
                continue
            print(f'    ⚠ Overpass timed out after {timeout}s')
            return []
        except Exception as exc:
            print(f'    ⚠ Overpass error: {exc}')
            return []
    return []


def _overpass_chunked(ql_template, bbox, timeout=75, chunk_sleep=5):
    """Run ql_template (with {bbox} placeholder) per continental chunk when bbox is world-wide.
    Returns combined deduplicated element list (by osm type+id).
    chunk_sleep: seconds to wait between continental requests (polite rate-limiting)."""
    if not _is_world(bbox):
        return _overpass(ql_template.format(bbox=_bbox_str(bbox)), timeout=timeout)
    seen_ids = set()
    all_elements = []
    for region_name, sw_lat, sw_lng, ne_lat, ne_lng in _CONTINENTS:
        region_bbox = (sw_lat, sw_lng, ne_lat, ne_lng)
        ql = ql_template.format(bbox=_bbox_str(region_bbox))
        print(f'    … {region_name}', end='', flush=True)
        els = _overpass(ql, timeout=timeout, retries=1)
        new = [e for e in els if (e['type'], e.get('id')) not in seen_ids]
        for e in new:
            seen_ids.add((e['type'], e.get('id')))
        all_elements.extend(new)
        print(f' ({len(new)} new)', flush=True)
        time.sleep(chunk_sleep)
    return all_elements


def _latlon(el):
    if el['type'] == 'node':
        return el.get('lat'), el.get('lon')
    c = el.get('center', {})
    return c.get('lat'), c.get('lon')


def _name(el):
    t = el.get('tags', {})
    return t.get('name') or t.get('alt_name') or t.get('operator') or ''


def _addr(el):
    t = el.get('tags', {})
    parts = [t.get(k) for k in
             ('addr:housenumber', 'addr:street', 'addr:city', 'addr:state')
             if t.get(k)]
    return ', '.join(parts) or None


def _website(t):
    return t.get('website') or t.get('url') or t.get('contact:website') or ''


def _hours(t):
    return t.get('opening_hours') or ''


def _commit_batch(n, label='records', every=25):
    if n % every == 0:
        db.session.commit()
        print(f'    … {n} {label} imported')


# ── Importer functions ────────────────────────────────────────────────────────

def import_hackerspaces(user, bbox):
    print('  Querying OSM — hackerspaces, makerspaces, fab labs…')
    ql = f"""[out:json][timeout:90];(
  node["amenity"~"^(hackerspace|makerspace)$"]({_bbox_str(bbox)});
  way["amenity"~"^(hackerspace|makerspace)$"]({_bbox_str(bbox)});
  node["name"~"hackerspace|makerspace|fab.?lab|techshop|hacklab",i]({_bbox_str(bbox)});
);out center tags;"""
    elements = _overpass(ql)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng):
            continue
        t = el.get('tags', {})
        name = _name(el) or 'Hackerspace'
        kind = ('Makerspace' if any(k in name.lower() for k in ('maker', 'fablab', 'fab lab'))
                else 'Hackerspace')
        lines = [f'💻 **{name}** — {kind}']
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        if t.get('email') or t.get('contact:email'):
            lines.append(f'✉️ {t.get("email") or t.get("contact:email")}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '💻', '#6366f1', _addr(el), name)
        n += 1
        _commit_batch(n, 'hackerspaces')
    db.session.commit()
    print(f'  ✓ {n} hackerspaces / makerspaces')


def import_seed_libraries(user, bbox):
    print('  Querying OSM — seed libraries, seed banks, seed swaps…')
    ql = f"""[out:json][timeout:90];(
  node["seed_library"="yes"]({_bbox_str(bbox)});
  way["seed_library"="yes"]({_bbox_str(bbox)});
  node["amenity"="seed_library"]({_bbox_str(bbox)});
  node["name"~"seed.?(library|bank|exchange|swap|share)",i]({_bbox_str(bbox)});
  way["name"~"seed.?(library|bank|exchange|swap|share)",i]({_bbox_str(bbox)});
);out center tags;"""
    elements = _overpass(ql)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng):
            continue
        t = el.get('tags', {})
        name = _name(el) or 'Seed Library'
        is_lib = t.get('amenity') == 'library' or 'library' in name.lower()
        lines = [f'🌱 **{name}**']
        if is_lib:
            lines.append('Public library seed-share program — borrow seeds, grow food, return seeds.')
        else:
            lines.append('Community seed bank / exchange.')
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '🌱', '#10b981', _addr(el), name)
        n += 1
        _commit_batch(n, 'seed libraries')
    db.session.commit()
    print(f'  ✓ {n} seed libraries / banks')


def import_compost(user, bbox):
    print('  Querying OSM — compost drop-offs, organic recycling…')
    # Regex-free: only exact key=value lookups so Overpass can use its index
    ql_t = """[out:json][timeout:75];(
  node["amenity"="recycling"]["recycling:organic"="yes"]({bbox});
  node["amenity"="recycling"]["recycling:compost"="yes"]({bbox});
  node["amenity"="recycling"]["recycling:garden_waste"="yes"]({bbox});
  node["amenity"="recycling"]["recycling:food_waste"="yes"]({bbox});
  node["amenity"="recycling"]["recycling:green_waste"="yes"]({bbox});
  node["amenity"="recycling"]["recycling:leaves"="yes"]({bbox});
  way["amenity"="recycling"]["recycling:organic"="yes"]({bbox});
  way["amenity"="recycling"]["recycling:compost"="yes"]({bbox});
  way["amenity"="recycling"]["recycling:garden_waste"="yes"]({bbox});
  way["amenity"="recycling"]["recycling:food_waste"="yes"]({bbox});
  node["amenity"="compost"]({bbox});
  way["amenity"="compost"]({bbox});
  node["landuse"="compost"]({bbox});
  way["landuse"="compost"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_t, bbox)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng):
            continue
        t = el.get('tags', {})
        name = _name(el) or 'Compost Drop-off'
        accepts = [label for key, label in [
            ('recycling:organic',      'organic / food scraps'),
            ('recycling:compost',      'finished compost'),
            ('recycling:garden_waste', 'garden / yard waste'),
        ] if t.get(key) == 'yes']
        lines = [f'♻️ **{name}**']
        if accepts:
            lines.append(f'Accepts: {", ".join(accepts)}')
        if t.get('operator'):
            lines.append(f'Operated by: {t["operator"]}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '♻️', '#84cc16', _addr(el), name)
        n += 1
        _commit_batch(n, 'compost sites')
    db.session.commit()
    print(f'  ✓ {n} compost sites')


def import_earthen_buildings(user, bbox):
    print('  Querying OSM — cob, adobe, rammed earth, earthships…')
    # Split into two fast indexed queries (no regex) to avoid timeouts
    ql_material = """[out:json][timeout:75];(
  node["building:material"="adobe"]({bbox});
  way["building:material"="adobe"]({bbox});
  node["building:material"="cob"]({bbox});
  way["building:material"="cob"]({bbox});
  node["building:material"="rammed_earth"]({bbox});
  way["building:material"="rammed_earth"]({bbox});
  node["building:material"="mudbrick"]({bbox});
  way["building:material"="mudbrick"]({bbox});
  node["building:material"="mud_brick"]({bbox});
  way["building:material"="mud_brick"]({bbox});
  node["building:material"="straw_bale"]({bbox});
  way["building:material"="straw_bale"]({bbox});
  node["building:material"="earth"]({bbox});
  way["building:material"="earth"]({bbox});
  node["wall"="adobe"]({bbox});
  way["wall"="adobe"]({bbox});
  node["wall"="cob"]({bbox});
  way["wall"="cob"]({bbox});
  node["wall"="rammed_earth"]({bbox});
  way["wall"="rammed_earth"]({bbox});
  node["wall"="mudbrick"]({bbox});
  way["wall"="mudbrick"]({bbox});
  node["building"="adobe"]({bbox});
  way["building"="adobe"]({bbox});
  node["building"="cob"]({bbox});
  way["building"="cob"]({bbox});
  node["building"="earthship"]({bbox});
  way["building"="earthship"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_material, bbox)
    LABELS = {
        'earth': 'Earthen', 'adobe': 'Adobe', 'cob': 'Cob',
        'rammed_earth': 'Rammed Earth', 'mudbrick': 'Mud Brick',
        'mud_brick': 'Mud Brick', 'mud': 'Mud', 'clay': 'Clay',
        'straw_bale': 'Straw Bale', 'earthship': 'Earthship',
    }
    n = 0
    seen = set()
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        key = (round(lat, 5), round(lng, 5))
        if key in seen or _exists(user.id, lat, lng):
            continue
        seen.add(key)
        t = el.get('tags', {})
        name = _name(el) or 'Natural Building'
        mat = t.get('building:material') or t.get('wall') or 'earth'
        label = LABELS.get(mat.lower(), mat.replace('_', ' ').title())
        btype = t.get('building', '')
        lines = [f'🏠 **{name}** — {label} construction']
        if btype and btype not in ('yes', 'true'):
            lines.append(f'Building type: {btype}')
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if t.get('architect'):
            lines.append(f'Architect: {t["architect"]}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '🏠', '#d97706', _addr(el), name)
        n += 1
        _commit_batch(n, 'earthen buildings')
    db.session.commit()
    print(f'  ✓ {n} earthen / natural buildings')


def import_community_gardens(user, bbox):
    print('  Querying OSM — community gardens, allotments…')
    # Regex-free: exact key=value only — Overpass can index these efficiently
    ql_t = """[out:json][timeout:75];(
  node["leisure"="garden"]["garden:type"="community"]({bbox});
  way["leisure"="garden"]["garden:type"="community"]({bbox});
  relation["leisure"="garden"]["garden:type"="community"]({bbox});
  node["landuse"="allotments"]({bbox});
  way["landuse"="allotments"]({bbox});
  relation["landuse"="allotments"]({bbox});
  node["leisure"="garden"]["garden:type"="forest_garden"]({bbox});
  way["leisure"="garden"]["garden:type"="forest_garden"]({bbox});
  node["leisure"="garden"]["access"="yes"]({bbox});
  way["leisure"="garden"]["access"="yes"]({bbox});
  node["leisure"="garden"]["access"="public"]({bbox});
  way["leisure"="garden"]["access"="public"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_t, bbox)
    n = 0
    seen = set()
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        key = (round(lat, 4), round(lng, 4))
        if key in seen or _exists(user.id, lat, lng):
            continue
        seen.add(key)
        t = el.get('tags', {})
        name = _name(el) or 'Community Garden'
        is_allot = t.get('landuse') == 'allotments'
        lines = [f'🌿 **{name}**',
                 'Allotment / community plots' if is_allot else 'Community garden']
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        if t.get('access'):
            lines.append(f'Access: {t["access"]}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '🌿', '#22c55e', _addr(el), name)
        n += 1
        _commit_batch(n, 'gardens')
    db.session.commit()
    print(f'  ✓ {n} community gardens / allotments')


def import_repair_cafes(user, bbox):
    print('  Querying OSM — repair cafes, fix-it clinics, tool libraries…')
    ql = f"""[out:json][timeout:90];(
  node["amenity"="repair_cafe"]({_bbox_str(bbox)});
  node["amenity"="tool_library"]({_bbox_str(bbox)});
  node["name"~"repair.?cafe|fix.?it|fixit|fixers",i]({_bbox_str(bbox)});
  node["name"~"tool.?(library|lending|share|sharing)",i]({_bbox_str(bbox)});
  way["amenity"="repair_cafe"]({_bbox_str(bbox)});
);out center tags;"""
    elements = _overpass(ql)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng):
            continue
        t = el.get('tags', {})
        name = _name(el) or 'Repair Cafe'
        is_tool = ('tool' in name.lower() or t.get('amenity') == 'tool_library')
        emoji_use = '🛠️' if is_tool else '🔧'
        lines = [f'{emoji_use} **{name}**']
        lines.append('Community tool-lending library.' if is_tool
                     else 'Volunteer repair workshop — bring broken things, leave fixed!')
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), emoji_use, '#f97316', _addr(el), name)
        n += 1
        _commit_batch(n, 'repair cafes')
    db.session.commit()
    print(f'  ✓ {n} repair cafes / tool libraries')


def import_food_forests(user, bbox):
    print('  Querying OSM — food forests, edible landscapes…')
    # Exact key=value lookups only — regex name searches time out at continental scale
    ql_t = """[out:json][timeout:75];(
  way["leisure"="garden"]["garden:type"="food_forest"]({bbox});
  node["leisure"="garden"]["garden:type"="food_forest"]({bbox});
  relation["leisure"="garden"]["garden:type"="food_forest"]({bbox});
  way["leisure"="garden"]["garden:type"="forest_garden"]({bbox});
  node["leisure"="garden"]["garden:type"="forest_garden"]({bbox});
  relation["leisure"="garden"]["garden:type"="forest_garden"]({bbox});
  way["landuse"="forest"]["produce"="yes"]({bbox});
  way["landuse"="forest"]["produce"="fruit"]({bbox});
  way["landuse"="forest"]["produce"="nuts"]({bbox});
  node["landuse"="meadow"]["produce"="fruit"]({bbox});
  way["landuse"="meadow"]["produce"="fruit"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_t, bbox)
    n = 0
    seen = set()
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        key = (round(lat, 4), round(lng, 4))
        if key in seen or _exists(user.id, lat, lng):
            continue
        seen.add(key)
        t = el.get('tags', {})
        name = _name(el) or 'Food Forest'
        lines = [f'🌳 **{name}**',
                 'Food forest / edible landscape — perennial polyculture, open to the community.']
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if t.get('access'):
            lines.append(f'Access: {t["access"]}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), '🌳', '#15803d', _addr(el), name)
        n += 1
        _commit_batch(n, 'food forests')
    db.session.commit()
    print(f'  ✓ {n} food forests')


def import_mutual_aid(user, bbox):
    print('  Querying OSM — community fridges, little free libraries, free stores…')
    # Exact amenity tag lookups only — no regex, so Overpass index is used
    ql_t = """[out:json][timeout:75];(
  node["amenity"="community_fridge"]({bbox});
  node["amenity"="food_sharing"]({bbox});
  node["amenity"="give_box"]({bbox});
  node["amenity"="public_bookcase"]({bbox});
  node["amenity"="book_sharing_box"]({bbox});
  way["amenity"="public_bookcase"]({bbox});
  node["amenity"="library"]["library"="booksharing"]({bbox});
  node["amenity"="library"]["library"="book_sharing"]({bbox});
  node["social_facility"="food_bank"]({bbox});
  node["social_facility"="community_fridge"]({bbox});
  node["social_facility"="soup_kitchen"]({bbox});
  way["social_facility"="food_bank"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_t, bbox)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng):
            continue
        t = el.get('tags', {})
        name = _name(el)
        amenity = t.get('amenity', '')
        nm = (name or '').lower()
        if 'fridge' in nm or 'fridge' in amenity:
            emoji_use, sub, color = '🧊', 'Community Fridge — free food, open to all', '#0ea5e9'
            name = name or 'Community Fridge'
        elif 'bookcase' in amenity or 'book_sharing' in amenity or 'library' in nm:
            emoji_use, sub, color = '📚', 'Little Free Library — take a book, leave a book', '#8b5cf6'
            name = name or 'Little Free Library'
        elif 'free store' in nm or 'free shop' in nm:
            emoji_use, sub, color = '🎁', 'Free Store — everything is free, take what you need', '#ec4899'
            name = name or 'Free Store'
        elif 'give_box' in amenity:
            emoji_use, sub, color = '📦', 'Give Box — leave what you don\'t need, take what you do', '#ec4899'
            name = name or 'Give Box'
        else:
            emoji_use, sub, color = '🤝', 'Mutual Aid Hub', '#ec4899'
            name = name or 'Mutual Aid Space'
        lines = [f'{emoji_use} **{name}**', sub]
        if t.get('description'):
            lines.append(t['description'][:200])
        if _website(t):
            lines.append(f'🌐 {_website(t)}')
        if _hours(t):
            lines.append(f'🕐 {_hours(t)}')
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), emoji_use, color, _addr(el), name)
        n += 1
        _commit_batch(n, 'mutual aid spots')
    db.session.commit()
    print(f'  ✓ {n} mutual aid / sharing spaces')


def import_water_sources(user, bbox):
    print('  Querying OSM — public drinking water, springs, wells…')
    ql_t = """[out:json][timeout:60];(
  node["amenity"="drinking_water"]({bbox});
  node["natural"="spring"]["drinking_water"!="no"]({bbox});
  node["man_made"="water_well"]["drinking_water"="yes"]({bbox});
  node["man_made"="water_tap"]["drinking_water"!="no"]({bbox});
);out center tags;"""
    elements = _overpass_chunked(ql_t, bbox)
    n = 0
    for el in elements:
        lat, lng = _latlon(el)
        if not lat:
            continue
        if _exists(user.id, lat, lng, tol=0.00005):
            continue
        t = el.get('tags', {})
        name = _name(el)
        nat = t.get('natural', '')
        mm  = t.get('man_made', '')
        if nat == 'spring':
            emoji_use, sub = '🌊', 'Natural Spring'
            name = name or 'Natural Spring'
        elif mm == 'water_well':
            emoji_use, sub = '🪣', 'Water Well'
            name = name or 'Water Well'
        else:
            emoji_use, sub = '💧', 'Public Drinking Water'
            name = name or 'Drinking Water'
        lines = [f'{emoji_use} **{name}** — {sub}']
        if t.get('fee') == 'no' or t.get('fee') == 'free':
            lines.append('Free')
        if t.get('description'):
            lines.append(t['description'][:100])
        lines.append('Source: OpenStreetMap — openstreetmap.org')
        _add(user, lat, lng, '\n'.join(lines), emoji_use, '#0ea5e9', _addr(el), name)
        n += 1
        _commit_batch(n, 'water sources', every=50)
    db.session.commit()
    print(f'  ✓ {n} water sources')


def import_fruit_trees(user, bbox, max_results=2000):
    """Fruit trees and foraging spots via the Falling Fruit API."""
    print('  Querying Falling Fruit API — urban foraging spots…')
    sw_lat, sw_lng, ne_lat, ne_lng = bbox

    # Fetch type names once
    type_names = {}
    try:
        tr = requests.get('https://fallingfruit.org/api/0.3/types.json',
                          headers=HEADERS, timeout=20)
        if tr.ok:
            for item in tr.json():
                en = item.get('en_name') or item.get('name', '')
                type_names[item['id']] = en
    except Exception as exc:
        print(f'    ⚠ Could not fetch Falling Fruit type list: {exc}')

    # Fetch locations in the bounding box
    try:
        r = requests.get(
            'https://fallingfruit.org/api/0.3/locations.json',
            params={
                'bounds': f'{sw_lat},{sw_lng},{ne_lat},{ne_lng}',
                'muni': 'false',
                'count': 'false',
            },
            headers=HEADERS,
            timeout=45,
        )
        r.raise_for_status()
        locations = r.json()
    except Exception as exc:
        print(f'    ⚠ Falling Fruit error: {exc}')
        return

    if isinstance(locations, dict) and 'error' in locations:
        print(f'    ⚠ Falling Fruit returned error: {locations["error"]}')
        return

    print(f'    Found {len(locations)} locations — importing up to {max_results}…')
    n = 0
    for loc in locations[:max_results]:
        lat = loc.get('lat') or loc.get('latitude')
        lng = loc.get('lng') or loc.get('longitude')
        if not lat or not lng:
            continue
        if _exists(user.id, float(lat), float(lng), tol=0.00005):
            continue
        type_ids  = loc.get('type_ids') or []
        labels    = [type_names.get(tid, 'Plant') for tid in type_ids if tid in type_names]
        heading   = ', '.join(labels) if labels else 'Foraging Spot'
        desc      = (loc.get('description') or '').strip()
        access    = loc.get('access') or ''
        ff_id     = loc.get('id')
        lines = [f'🍎 **{heading}**']
        if desc:
            lines.append(desc[:200])
        if access:
            lines.append(f'Access: {access}')
        if ff_id:
            lines.append(f'🔗 fallingfruit.org/locations/{ff_id}')
        lines.append('Source: Falling Fruit — fallingfruit.org  (CC BY-SA)')
        place = (desc or heading)[:200]
        _add(user, float(lat), float(lng), '\n'.join(lines), '🍎', '#f59e0b',
             None, place)
        n += 1
        _commit_batch(n, 'fruit trees', every=50)
    db.session.commit()
    print(f'  ✓ {n} fruit trees / foraging spots')


# ── Registry ──────────────────────────────────────────────────────────────────
IMPORTERS = [
    # (key, label, bot_account, function)
    ('hackerspaces',     '💻 Hackerspaces & Makerspaces',        'hackermap',  import_hackerspaces),
    ('seed_libraries',   '🌱 Seed Libraries & Banks',            'seedkeeper', import_seed_libraries),
    ('compost',          '♻️ Compost Sites',                     'compostmap', import_compost),
    ('earthen_buildings','🏠 Earthen & Natural Buildings',       'earthbuilds', import_earthen_buildings),
    ('community_gardens','🌿 Community Gardens & Allotments',    'gardenmap',  import_community_gardens),
    ('repair_cafes',     '🔧 Repair Cafes & Tool Libraries',     'repairmap',  import_repair_cafes),
    ('food_forests',     '🌳 Food Forests',                      'foodforest', import_food_forests),
    ('mutual_aid',       '🤝 Mutual Aid & Free Sharing Spaces',  'mutualaid',  import_mutual_aid),
    ('water_sources',    '💧 Public Water Sources',              'watermap',   import_water_sources),
    ('fruit_trees',      '🍎 Fruit Trees (Falling Fruit)',       'fruitmap',   import_fruit_trees),
]

ALL_KEYS = [k for k, *_ in IMPORTERS]


# ── CLI ───────────────────────────────────────────────────────────────────────
if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='Seed LeelaMaps with open community-resource data.',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument(
        '--bbox', default='-90,-180,90,180',
        help='SW_LAT,SW_LNG,NE_LAT,NE_LNG  e.g. 34,-118,35,-117  (default: whole world)',
    )
    parser.add_argument(
        '--only', nargs='+', metavar='CATEGORY', choices=ALL_KEYS,
        help='Import only these categories.',
    )
    parser.add_argument(
        '--skip', nargs='+', metavar='CATEGORY', choices=ALL_KEYS,
        help='Skip these categories.',
    )
    parser.add_argument(
        '--max-fruit', type=int, default=2000,
        help='Maximum Falling Fruit records to import per run (default 2000).',
    )
    parser.add_argument(
        '--list', action='store_true',
        help='List available category keys and exit.',
    )
    args = parser.parse_args()

    if args.list:
        print('Available categories (use with --only / --skip):')
        for key, label, bot, _ in IMPORTERS:
            print(f'  {key:<22}  {label}  →  @{bot}')
        sys.exit(0)

    try:
        parts = [float(x) for x in args.bbox.split(',')]
        if len(parts) != 4:
            raise ValueError
        bbox = tuple(parts)
    except (ValueError, AttributeError):
        print('ERROR: --bbox must be SW_LAT,SW_LNG,NE_LAT,NE_LNG')
        sys.exit(1)

    print()
    print('🗺  LeelaMaps Data Seeder')
    print(f'   Bounding box : {bbox[0]},{bbox[1]} → {bbox[2]},{bbox[3]}')
    selected = [(k, lbl, bot, fn) for k, lbl, bot, fn in IMPORTERS
                if (not args.only or k in args.only)
                and (not args.skip or k not in args.skip)]
    print(f'   Categories   : {", ".join(k for k, *_ in selected)}')
    print()

    with app.app_context():
        for key, label, bot_name, fn in selected:
            print(f'── {label}')
            user = _get_or_create_bot(bot_name)
            try:
                if key == 'fruit_trees':
                    fn(user, bbox, args.max_fruit)
                else:
                    fn(user, bbox)
            except Exception as exc:
                print(f'  ⚠ Unhandled error: {exc}')
                db.session.rollback()
            print()
            time.sleep(8)   # polite gap between categories — avoids Overpass rate-limiting

    print('✅  Done!')
