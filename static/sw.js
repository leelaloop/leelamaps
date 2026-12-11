// Leela Maps Service Worker — offline maps + push notifications
//
// CACHE_SHELL is NOT set by hand any more. The /sw.js route (leelamaps.py,
// service_worker) replaces the line below with 'leelamaps-shell-<digest of
// every file under static/>' as it serves this file, so any static change
// renames the shell cache: the browser sees a changed worker, installs it, and
// activate drops the old cache. Pages load CSS/JS through static_url(), whose
// ?v=<content hash> makes a changed file a new URL besides. (Scale plan W3
// #19; until 09-26 this was bumped by hand and forgotten often enough to keep
// returning visitors on old files.)
//
// It still matters after a run of deploys for a reason that is not about
// /static/: the navigation handler answers with the cached '/' shell once a
// load passes NAV_TIMEOUT, so a visitor can sit a deploy behind. A static
// change renames the cache and drops that stale shell too.
const CACHE_SHELL  = 'leelamaps-shell-SERVED-BY-THE-ROUTE';
const CACHE_NOTES  = 'leelamaps-notes-v2';
// v4 drops every entry the ignoreSearch bug poisoned: a browser that cached
// one suggest response was answering every later search with it, and the fix
// above cannot un-poison a cache it no longer writes to.
const CACHE_CDN    = 'leelamaps-cdn-v4';
const CACHE_TILES  = 'leelamaps-tiles-v2';
// E5: explicit "Download this area" packs. Never auto-trimmed.
const CACHE_OFFLINE = 'leelamaps-offline-v1';
// W3 #20: the page's own code, as /static/_gen/<sha256>.js. Not in CACHE_SHELL:
// that one is dropped whenever any static file changes, and the page code
// changes with nearly every deploy on its own. Named by content, so an entry
// is never stale; the page says which ones it still uses (LL_GEN_KEEP below)
// and the rest are deleted.
const CACHE_GEN    = 'leelamaps-gen-v1';
const ALL_CACHES   = [CACHE_SHELL, CACHE_NOTES, CACHE_CDN, CACHE_TILES, CACHE_OFFLINE, CACHE_GEN];

// Max tiles to keep so storage doesn't grow unbounded (~50 MB at ~100 KB/tile)
const MAX_TILE_ENTRIES = 500;
// Each /get_notes_in_view answer is keyed by its exact bbox URL, so every pan
// leaves another entry behind and nothing ever removed them. They are a pure
// offline fallback (the handler is network-first), so a handful is plenty.
const MAX_NOTE_ENTRIES = 60;

// The api.mapbox.com paths that are QUERIES rather than assets — what they
// return depends on the query string, so they must never be served from a
// cache matched with ignoreSearch (see the fetch handler).
const MAPBOX_QUERY_API =
    /^\/(search|geocoding|directions|directions-matrix|isochrone|matching|optimized-trips|tilequery)\//;

// What install fetches. Kept deliberately small, because install runs while the
// page that triggered it is still loading its map — anything added here is
// bandwidth taken from the basemap, on exactly the connections that have none
// to spare.
//
// Gone from this list, and why:
//   '/'                       the navigation handler already caches the document
//                             on every successful fetch, so install was asking
//                             for the whole ~1 MB page a second time.
//   icon-512 / maskable-512   522 KB of install-prompt artwork between them.
//                             Nothing the running app paints; the OS asks for
//                             them when it needs them, by which time they are
//                             an ordinary cached fetch.
const SHELL_URLS = [
    '/static/manifest.json',
    '/static/icon-72.png',
    '/static/icon-192.png',
    '/static/icon-maskable-192.png',
    '/static/apple-touch-icon.png',
];

// Mapbox GL assets needed for the map to render when offline
const MAPBOX_TOKEN = 'pk.eyJ1IjoibGVlbGFtYXBzIiwiYSI6ImNsejBydXFoaDEyemMybXB2NndrODd2OGQifQ.kR8nV7vqbEZJiz4Yow8LhQ';
// This named streets-v12 only, while the app has opened on satellite-streets-v12
// for as long as it has had a default — so the one asset whose absence costs you
// the whole basemap was being precached in a flavour nobody ever asks for, and
// the real one was never held at all. Both are listed now: satellite is the
// default, and streets is what a slow link opens on (#llMapWarm in index.html).
function _styleUrls(id) {
    const b = `https://api.mapbox.com/styles/v1/mapbox/${id}`;
    const at = `?access_token=${MAPBOX_TOKEN}`;
    return [`${b}${at}`, `${b}/sprite.json${at}`, `${b}/sprite.png${at}`,
            `${b}/sprite@2x.json${at}`, `${b}/sprite@2x.png${at}`];
}
const MAPBOX_PRECACHE = [
    ..._styleUrls('satellite-streets-v12'),
    ..._styleUrls('streets-v12'),
    'https://api.mapbox.com/mapbox-gl-js/v3.1.2/mapbox-gl.js',
    'https://api.mapbox.com/mapbox-gl-js/v3.1.2/mapbox-gl.css',
];

const CDN_ORIGINS = [
    'api.mapbox.com',
    'events.mapbox.com',
    'unpkg.com',
    'cdn.socket.io',
    'cdn.jsdelivr.net',
];

// Mapbox tile hostname patterns
const TILE_HOSTS = [
    'a.tiles.mapbox.com',
    'b.tiles.mapbox.com',
    'c.tiles.mapbox.com',
    'd.tiles.mapbox.com',
];

// ── Install ──────────────────────────────────────────────────────────────────
self.addEventListener('install', (e) => {
    // Only the shell here. The Mapbox set — two styles and their sprites, the
    // heaviest thing this worker ever stores — used to be fetched right here,
    // which is the worst possible moment: install fires during the first load,
    // so it was competing for bandwidth with the very basemap request it exists
    // to make faster next time. It waits for LL_PRECACHE_NOW now, which the page
    // sends once the map is actually up.
    e.waitUntil(
        caches.open(CACHE_SHELL).then(cache =>
            Promise.all(SHELL_URLS.map(url =>
                cache.add(url).catch(() => {})
            ))
        ).catch(() => {})
    );
    self.skipWaiting();
});


// The offline basemap, filled once the viewer has an online one. Idempotent and
// cheap to repeat: anything already held is skipped, so a page that sends this
// on every load costs one cache lookup per URL and no network.
function _precacheMapbox() {
    return caches.open(CACHE_CDN).then(cache =>
        Promise.all(MAPBOX_PRECACHE.map(url => {
            const req = new Request(url, { mode: 'cors' });
            return cache.match(req, { ignoreSearch: true })
                .then(hit => hit ? null : cache.add(req).catch(() => {}))
                .catch(() => {});
        }))
    ).catch(() => {});
}

// ── Activate ─────────────────────────────────────────────────────────────────
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys.filter(k => !ALL_CACHES.includes(k))
                    .map(k => caches.delete(k).catch(() => {}))
            )
        ).catch(() => {})
    );
    self.clients.claim();
});

// ── Trim tile cache to MAX_TILE_ENTRIES ───────────────────────────────────────
async function _trimCache(name, max) {
    const cache = await caches.open(name);
    const keys  = await cache.keys();
    if (keys.length > max) {
        const toDelete = keys.slice(0, keys.length - max);
        await Promise.all(toDelete.map(k => cache.delete(k).catch(() => {})));
    }
}
async function _trimTileCache()  { return _trimCache(CACHE_TILES, MAX_TILE_ENTRIES); }
async function _trimNotesCache() { return _trimCache(CACHE_NOTES, MAX_NOTE_ENTRIES); }

// ── Background Sync ───────────────────────────────────────────────────────────
// The page lists the /static/_gen/ files it loaded; any other entry is from an
// older deploy and goes. An empty list prunes nothing (inline page, or none yet).
self.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'LL_PRECACHE_NOW') { e.waitUntil(_precacheMapbox()); return; }
    if (d.type !== 'LL_GEN_KEEP' || !Array.isArray(d.paths) || !d.paths.length) return;
    const keep = new Set(d.paths);
    e.waitUntil(caches.open(CACHE_GEN).then(cache => cache.keys().then(keys =>
        Promise.all(keys.filter(k => !keep.has(new URL(k.url).pathname)).map(k => cache.delete(k)))
    )).catch(() => {}));
});

self.addEventListener('sync', (e) => {
    if (e.tag === 'offline-notes') {
        e.waitUntil(
            clients.matchAll({ type: 'window' }).then(list =>
                list.forEach(c => c.postMessage({ type: 'FLUSH_OFFLINE_QUEUE' }))
            )
        );
    }
});

// ── Fetch ─────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    const { hostname, pathname } = url;

    // Pass-through: sockets, Stripe, Cloudinary, Mapbox telemetry
    if (pathname.startsWith('/socket.io'))           return;
    if (hostname.includes('stripe.com'))             return;
    if (hostname.includes('cloudinary'))             return;
    if (hostname === 'events.mapbox.com')            return;

    // ── Mapbox vector/raster tiles — offline region first, then opportunistic ─
    if (TILE_HOSTS.some(h => hostname === h) ||
        (hostname === 'api.mapbox.com' && (
            pathname.includes('/tiles/') ||
            pathname.includes('/raster/v1/') ||
            pathname.match(/\/v4\/[^/]+\/\d+\/\d+\/\d+/)
        ))
    ) {
        e.respondWith(
            // ignoreSearch: a tile is identified by its path; the query is only the
            // access token, so matching on it silently orphaned every stored tile
            // the moment that token rotated. Offline packs (E5) are never trimmed;
            // opportunistic CACHE_TILES still caps. Cache miss → network (online
            // fallback). Fetch reject stays a network error so Mapbox can retry.
            caches.open(CACHE_OFFLINE).then(off =>
                off.match(req, { ignoreSearch: true }).then(offHit => {
                    if (offHit) return offHit;
                    return caches.open(CACHE_TILES).then(cache =>
                        cache.match(req, { ignoreSearch: true }).then(hit => {
                            if (hit) return hit;
                            return fetch(req).then(res => {
                                if (res.ok) {
                                    cache.put(req, res.clone()).then(() => _trimTileCache()).catch(() => {});
                                }
                                return res;
                            });
                        })
                    );
                })
            )
        );
        return;
    }

    // ── Mapbox style / sprites / glyphs / JS / CSS — stale-while-revalidate ──
    if (hostname === 'api.mapbox.com') {
        // …but NOT the APIs that answer a question. Everything below is keyed
        // by its query string — the search term, the coordinates, the profile —
        // and the branch beneath this one matches with ignoreSearch, which
        // throws exactly that away. So the first /search/searchbox/v1/suggest
        // response a browser ever cached was returned for every search made
        // afterwards, for the life of the cache: one place, for every query,
        // addresses or otherwise. Reported that way, and reproduced against the
        // Cache API itself — asking for "35th terr" with ignoreSearch returns
        // "ANSWER FOR: calendar court".
        //
        // These are not assets and they are never stale-servable: a search
        // answer that is not about what you typed is worse than no answer.
        if (MAPBOX_QUERY_API.test(pathname)) return;   // straight to the network
        e.respondWith(
            caches.open(CACHE_CDN).then(cache =>
                // ignoreSearch matters most here: Mapbox asks for the style as
                // `...streets-v12?sdk=js-3.1.2&access_token=...`, while the precache
                // stored it with no sdk parameter — so the one asset whose failure
                // costs you the whole basemap was precached under a URL that could
                // never match. It also stops the cache keeping a separate copy of
                // every style for every SDK version we have ever shipped.
                cache.match(req, { ignoreSearch: true }).then(hit => {
                    const fetchAndCache = fetch(req).then(res => {
                        if (res.ok) cache.put(req, res.clone()).catch(() => {});
                        return res;
                    }).catch(err => {
                        // Anything stale beats nothing; otherwise let a failure be a
                        // failure, so the caller is able to retry it.
                        if (hit) return hit;
                        throw err;
                    });
                    // Serve stale immediately, revalidate in background
                    return hit || fetchAndCache;
                })
            )
        );
        return;
    }

    // ── Other CDN assets — cache-first ────────────────────────────────────────
    if (CDN_ORIGINS.some(o => hostname.includes(o))) {
        e.respondWith(
            caches.open(CACHE_CDN).then(cache =>
                cache.match(req).then(hit => {
                    if (hit) return hit;
                    return fetch(req).then(res => {
                        if (res.ok) cache.put(req, res.clone()).catch(() => {});
                        return res;
                    }).catch(() => new Response('', { status: 503 }));
                })
            )
        );
        return;
    }

    // ── Same-origin only beyond this point ───────────────────────────────────
    if (hostname !== self.location.hostname) return;

    // Notes viewport API — network-first, stale cache fallback
    if (pathname === '/get_notes_in_view') {
        e.respondWith(
            caches.open(CACHE_NOTES).then(cache =>
                fetch(req).then(res => {
                    if (res.ok) cache.put(req, res.clone())
                        .then(() => _trimNotesCache()).catch(() => {});
                    return res;
                }).catch(() =>
                    cache.match(req).then(hit =>
                        hit || new Response('[]', {
                            headers: { 'Content-Type': 'application/json' },
                        })
                    )
                )
            )
        );
        return;
    }

    // Our private bytes (10-21): photos, video, recordings, documents and
    // attachments stream through /api/media/<id>/file and /api/att/<key>.
    // Left to the browser: it sends Range for a video, and keeps its own cache
    // by the Cache-Control the route sets — the branch below would answer an
    // image with a JSON 503 when offline.
    if (/^\/api\/(?:media\/\d+\/file|att\/)/.test(pathname)) return;

    // Other API calls — network-first, 503 on failure (no stale risk)
    if (pathname.startsWith('/api/') || pathname.startsWith('/get_') ||
        pathname.startsWith('/post_') || pathname.startsWith('/update_') ||
        pathname.startsWith('/delete_')) {
        e.respondWith(
            fetch(req).catch(() =>
                new Response(JSON.stringify({ error: 'offline' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json' },
                })
            )
        );
        return;
    }

    // Static assets — cache-first
    // Interface language catalogs (/i18n/<lang>.js?v=<version>) are scripts, and
    // versioned like static files — cache-first by the full URL. Left to the
    // page branch below, a slow catalog would have been answered after three
    // seconds with the cached HTML shell, in a <script> tag.
    if (pathname.startsWith('/i18n/')) {
        e.respondWith(
            caches.open(CACHE_SHELL).then(cache =>
                cache.match(req).then(hit => hit || fetch(req).then(res => {
                    if (res.ok) cache.put(req, res.clone()).catch(() => {});
                    return res;
                }))
            )
        );
        return;
    }

    if (pathname.startsWith('/static/')) {
        e.respondWith(
            caches.open(pathname.startsWith('/static/_gen/') ? CACHE_GEN : CACHE_SHELL).then(cache =>
                cache.match(req).then(hit => {
                    if (hit) return hit;
                    // One retry before giving up. A dropped fetch here used to
                    // become an empty 503 — for hud.css that is the whole UI
                    // unstyled until the next reload (09-26, on a phone hotspot).
                    return fetch(req)
                        .catch(() => new Promise(r => setTimeout(r, 700)).then(() => fetch(req)))
                        .then(res => {
                            if (res.ok) cache.put(req, res.clone()).catch(() => {});
                            return res;
                        }).catch(() => new Response('', { status: 503 }));
                })
            )
        );
        return;
    }

    // Main app pages — network-first, cached shell as offline fallback.
    //
    // The race matters more than the caching does. A phone whose radio has just
    // woken up can leave a navigation hanging for as long as the platform's own
    // timeout allows, and until that fetch settles the browser goes on showing
    // the PREVIOUS document — so someone tapping reload to escape a wedged page
    // sees the wedged page, for as long as it takes, and reasonably concludes it
    // cannot be refreshed. This page has no other way out: html/body are
    // overflow:hidden, so iOS Safari offers no pull-to-refresh, and the app
    // ships no reload control of its own. Three seconds is longer than any
    // healthy load and far shorter than the platform's patience; past it we
    // answer with the shell already sitting in the cache.
    const NAV_TIMEOUT = 3000;
    e.respondWith(
        caches.open(CACHE_SHELL).then(cache =>
            new Promise((resolve, reject) => {
                let settled = false;
                const t = setTimeout(function() {
                    if (settled) return;
                    // Only pre-empt the network when we actually hold a shell.
                    // Replacing a slow page with no page would be a downgrade.
                    cache.match(new Request('/')).then(function(hit) {
                        if (hit && !settled) { settled = true; resolve(hit); }
                    }).catch(function() {});
                }, NAV_TIMEOUT);
                fetch(req).then(function(res) {
                    clearTimeout(t);
                    if (res.ok) cache.put(req, res.clone()).catch(function() {});
                    if (!settled) { settled = true; resolve(res); }
                }).catch(function(err) {
                    clearTimeout(t);
                    if (!settled) { settled = true; reject(err); }
                });
            }).catch(() =>
                cache.match(new Request('/')).then(hit =>
                    hit || new Response(
                        '<!doctype html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#667eea;">' +
                        '<div style="text-align:center;padding:32px;color:white;">' +
                        '<div style="font-size:64px;">🗺️</div>' +
                        '<h2 style="margin:16px 0 8px;">LeelaMaps is offline</h2>' +
                        '<p style="opacity:0.8;">Your cached map will appear once the app has loaded once with a connection.</p>' +
                        '</div></body></html>',
                        { headers: { 'Content-Type': 'text/html' } }
                    )
                )
            )
        )
    );
});

// ── Push notifications ────────────────────────────────────────────────────────
self.addEventListener('push', (e) => {
    let data = {};
    try { data = e.data.json(); } catch(err) {}
    const title = data.title || 'Leela Maps';
    const options = {
        body: data.body || '',
        icon: '/static/icon-192.png',
        badge: '/static/icon-72.png',
        data: { url: data.url || '/' },
        vibrate: [200, 100, 200],
    };
    e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    // Push payloads carry a RELATIVE url ('/', '/note/5'), but WindowClient.url is
    // always absolute — comparing them directly never matched, so every tap fell
    // through to openWindow(). In the Android TWA that drops the user into a Chrome
    // tab instead of the app they already had open. Resolve first, then prefer an
    // existing window: focus it, and navigate it if it's on a different page.
    const target = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
    e.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
            for (const c of list) {
                let sameOrigin = false;
                try { sameOrigin = new URL(c.url).origin === target.origin; } catch (err) {}
                if (!sameOrigin || !('focus' in c)) continue;
                if (c.url === target.href || typeof c.navigate !== 'function') return c.focus();
                return c.navigate(target.href)
                    .then(nc => (nc || c).focus())
                    .catch(() => c.focus());
            }
            if (clients.openWindow) return clients.openWindow(target.href);
        }).catch(() => {})
    );
});
