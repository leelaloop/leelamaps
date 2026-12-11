/* The map card — what tapping a pin shows on a phone (owner, 10-07).
 *
 * "I really like Zillow's map note display, with simple media display and
 * swiping between results … when swiped to the next note, it would pan to the
 * next note's location."
 *
 * A compact card at the bottom of the map: the note's photos (swipe them), its
 * name, distance, next event, price and status. Swipe the card sideways for
 * the nearest note you have not seen yet; the map glides there and its pin
 * lights. Swiping back retraces the path. Tap the card for the whole note
 * (the pin sheet, unchanged); closing that brings the card back where it was.
 *
 * Which notes: the ones on the map in the view you last chose yourself, that
 * pass every filter the map is showing — the same pins you can see, clustered
 * ones included. The card's own camera moves never change that set; a pan or
 * zoom of yours does.
 *
 * Only a real tap on a pin opens it (see wants()): every other way a note
 * opens — links, search, notifications, lists, a note you just posted — still
 * gets the full sheet, because those callers asked for the note itself.
 *
 * Gestures are the browser's own scrolling: a horizontal scroll-snap track of
 * three slides (previous, current, next), re-centred after each settle, and an
 * inner photo strip that contains its own overscroll, so paging photos never
 * changes the note. Swipe down, a tap on empty map, or Android back closes it.
 */
(function () {
    'use strict';

    // ── the page the card lives on ──────────────────────────────────────────
    // Members (index.html) and guests (preview.html — owner, 10-08: "the
    // members' card for guests") keep notes, pins and actions differently.
    // What the card asks of its page goes through H. A page may set
    // window.llMapCardHost before this script loads; whatever it leaves out
    // is the members' page, so index.html sets nothing and is unchanged.
    function defaultHost() {
        var w = window;
        return {
            note: function (id) { return (w.noteById && w.noteById.get) ? w.noteById.get(id) : null; },
            notes: function () { return w.allNoteData || []; },
            marker: function (id) {
                var mk = w.markerById && w.markerById.get && w.markerById.get(id);
                return (mk && mk.getElement) ? mk.getElement() : null;
            },
            // On the map for the card: a pin you could see (below). A page that
            // rebuilds its pins can say yes for a note whose pin is mid-rebuild.
            onMap: null,
            // A pin you could see: not hidden by a layer, not excluded, inside
            // the filter if one is on.
            shown: function (n, el) {
                if (w._llPinLayerHidden && w._llPinLayerHidden(el)) return false;
                if (el.style.display === 'none') return false;
                if (w._llNoteExcluded && w._llNoteExcluded(n.id)) return false;
                var m = w._currentMatchedIds;
                return !(m && typeof m.has === 'function' && !m.has(n.id));
            },
            // The same, for a note the card fetched from past the view: it has
            // no pin yet, so its layer is asked of the note itself (the test
            // rebuildClusterIndex uses).
            shownData: function (n) {
                if (w._eventsLayerOn && !w._eventsLayerOn() && w._noteIsEventPin && w._noteIsEventPin(n)) return false;
                if (w._scrapeLayerOn && !w._scrapeLayerOn() && w._noteIsScrapePin && w._noteIsScrapePin(n)) return false;
                if (w._llNoteExcluded && w._llNoteExcluded(n.id)) return false;
                var m = w._currentMatchedIds;
                return !(m && typeof m.has === 'function' && !m.has(n.id));
            },
            // The notes in a box past the view, for the swipe to roam into
            // (10-27). ext=0: looking ahead starts no imports — the map's own
            // load does that when it gets there.
            around: function (b) {
                return fetch('/get_notes_in_view?bounds=' + encodeURIComponent([b.s, b.w, b.n, b.e].join(','))
                             + '&limit=100&ext=0', {credentials: 'same-origin'})
                    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                    .then(function (d) { return Array.isArray(d) ? d : []; });
            },
            isPhone: function () { return !!(w._llPinSheetMode && w._llPinSheetMode()); },
            featureOn: function (f) { return !(w._featureHidden && w._featureHidden(f)); },
            signedIn: function () { return !!w.__currentUserId; },
            // What this viewer told Map Options they find interesting (10-28),
            // or null for the untouched default: the plain nearest walk.
            lean: function () {
                var p = w._interestPrefs;
                return (p && !p['default'] && p.w) ? p : null;
            },
            busy: function () {
                return !!w._lineDrawActive || !!w._dpPickLocMode || !!w._dlvPickMode
                    || !!(w.llPick && w.llPick.active());
            },
            focus: function (id, opts) { if (w._focusNote) w._focusNote(id, opts); },
            unclusterZoom: function (id) { return w._llNoteUnclusterZoom ? w._llNoteUnclusterZoom(id) : null; },
            markOpen: function (el, on) { if (w._llMarkOpen) w._llMarkOpen(el, on); },
            openFull: function (id) {
                if (!(w._openNoteMarker && w._openNoteMarker(id)) && w._focusNote) w._focusNote(id);
            },
            openMedia: function (n, m) { if (w._openNoteMediaById) w._openNoteMediaById(n.id, m.id); },
            openNote: function (nid) { if (w._openNoteInApp) w._openNoteInApp(nid); },
            openLink: function (url) {
                if (w._confirmExtLink) w._confirmExtLink(url); else w.open(url, '_blank', 'noopener');
            },
            unlock: function (n, m, done) {
                if (!w.openMediaUnlockDialog) return false;
                // Pay what you can rides along as two scalars (see
                // openMediaUnlockDialog): with it on, unlock_price is a
                // suggestion and the dialog asks for an amount.
                var ut = w._pwycTerms ? w._pwycTerms(m, 'unlock') : {on: false, floor: 0};
                w.openMediaUnlockDialog(m.id, m.unlock_type || 'password', m.unlock_price || null, function (u) {
                    if (w._revealLockedMedia) try { w._revealLockedMedia(m.id, u); } catch (e) {}
                    done();
                }, m.loops_unlock_price || null, ut.on ? 1 : 0, ut.floor);
                return true;
            },
            // The popup's 🛒 gate (_cartOverlay): signed in, not the author,
            // priced, not an auction or pool, not sold out.
            canBuy: function (n, m, pr) {
                return !(m.auction || m.pool || n.is_owner || !w.__currentUserId || pr.soldOut) && !!(pr.cash || pr.loops);
            },
            inCart: function (m) { return !!(w._cartItemsByMediaId && w._cartItemsByMediaId[m.id]); },
            buy: function (n, m, btn) { if (w._thumbToggleCart) w._thumbToggleCart(m.id, btn); },
            // 'buttons' (Going / Maybe), 'count' (the author), 'signin' (a
            // guest) or '' (nothing to show).
            rsvpMode: function (n) { return n.is_owner ? 'count' : (w.__currentUserId ? 'buttons' : ''); },
            rsvp: function (n, ev, status) { if (w._evRsvp) w._evRsvp(n.id, ev.id, status || null); },
            // Book (10-16): 'book', 'preview' (the host seeing what visitors
            // see) or '' — only where the host takes bookings (llBookable).
            bookMode: function (n) {
                if (!(w.llBookable && w.llBookable(n))) return '';
                return n.is_owner ? 'preview' : 'book';
            },
            bookServices: function (n) { return n.slot_types || []; },
            book: function (n, closeCard) {
                closeCard();
                if (w._notePlanBtn) w._notePlanBtn(n.id, !!n.is_owner, n.scheduling_mode || 'open');
            },
            // One service (10-19): a booking item's page in the band.
            bookService: function (n, stId, closeCard) {
                closeCard();
                if (w._noteBookSlot) w._noteBookSlot(n.id, stId, !!n.is_owner);
            },
            agendaNote: function (n) { var s = w._evAgendaStore && w._evAgendaStore[n.id]; return s && s.note; },
            // A searched place is not a note (10-17): what its card offers
            // belongs to the page that knows about places (index.html). A page
            // without them shows the place's name and address and no buttons.
            place: {
                has: function (act) {
                    return !!({dir: w._placeDirections, post: w._placePost, save: w._placeSaveToList}[act]);
                },
                etas: function (p, cb) { return w._placeEtas ? w._placeEtas(p, cb) : false; },
                dir: function (p) { if (w._placeDirections) w._placeDirections(p); },
                post: function (p) { if (w._placePost) w._placePost(p); },
                save: function (p) { if (w._placeSaveToList) w._placeSaveToList(p); },
                etaGo: function (p, mode) { if (w._placeEtaGo) w._placeEtaGo(p, mode); },
                // 🔎 The result pin of the place the card shows (null: none).
                light: function (p) { if (w._srLightPlacePin) w._srLightPlacePin(p); }
            },
            // 🧭 The running route (10-27): index.html's window._llRoute, read
            // when asked (it loads after this file). null: no route UI at all.
            route: function () { return w._llRoute || null; },
            // 🧭 Directions to a note (10-27). A page without _llDirectionsTo
            // (the guest map) shows no button.
            dir: {
                has: function () { return !!w._llDirectionsTo; },
                go: function (n) { if (w._llDirectionsTo) w._llDirectionsTo(n); }
            },
            signIn: function () {},
            // ♥ 🔖 ↗ on a note card's photo (owner, 11-21). A page without the
            // sheet shows no button for it.
            noteAct: {
                has: function (act) {
                    return !!({save: w.openSaveToList, share: w.openShareTo}[act]);
                },
                save: function (n, title) { if (w.openSaveToList) w.openSaveToList(n.id, title || ''); },
                share: function (n, title, img) { if (w.openShareTo) w.openShareTo({id: n.id, text: title || '', img: img || ''}); }
            },
            here: function () { return (w.userLat != null && w.userLng != null) ? {lat: w.userLat, lng: w.userLng} : null; },
            distLabel: function (km) { return w._fmtKm ? w._fmtKm(km) : ''; },
            byline: function (n) {
                var by = n.username ? '@' + n.username : '';
                if (n.created_at) {
                    var cd = new Date(n.created_at);
                    if (!isNaN(cd)) by += (by ? ' · ' : '') + cd.toLocaleDateString(window._llLocale || undefined, {month: 'short', day: 'numeric'});
                }
                return by;
            },
            glyph: function (n, size) { return w._noteMarkerHtml ? w._noteMarkerHtml(n, {size: size}) : ''; },
            img: function (url) { return w._cdnLarge ? w._cdnLarge(url) : url; },
            // Before the card opens: the full note's sheet goes, the welcome
            // pan stands down, Orient pauses.
            beforeOpen: function () {
                if (w._notePinSheetOpen && w._closeNotePinSheet) w._closeNotePinSheet();
                if (w._forfeitWelcomePan) try { w._forfeitWelcomePan(); } catch (e) {}
            },
            navSuspend: function () { return w._navModeSuspend ? !!w._navModeSuspend() : false; },
            navResume: function () { if (w._navModeResume) w._navModeResume(); },
            seen: function (id) { if (w._histNoteSeen) w._histNoteSeen(id); },
            // 🧭 What this page's "Try this" slides may offer (owner, 10-18:
            // "encourage the user to try all the different features"): rows of
            // {key, emoji, title, text, act, join?}. The members' list is the
            // feature-discovery catalog (index.html _ftTries), already minus
            // what this person has used; a page may hand its own.
            tries: function () { return w._ftTries ? (w._ftTries() || []) : []; },
            // ✏️ Questions that open a ready-made note (10-22): rows of
            // {key, emoji, title, cta, open}. The members' list is index.html
            // _ftPrompts, each tied to a built-in template.
            prompts: function () { return w._ftPrompts ? (w._ftPrompts() || []) : []; },
            markUsed: function (key) { if (w._ftMarkUsed) w._ftMarkUsed(key); },
            // A note whose items arrive separately (guests): a Promise of the
            // full note, or null when the note already has them (members).
            loadDetail: null
        };
    }
    var H = (function () {
        var d = defaultHost(), g = window.llMapCardHost || {};
        Object.keys(g).forEach(function (k) { d[k] = g[k]; });
        return d;
    })();
    // Small formatters: the members' page has them; a page that does not gets
    // the same words from these.
    var EXCH = {fixed: ['💰', 'Suggested donation'], auction: ['🏷️', 'Auction'], offer: ['🤝', 'Name your support'],
                pool: ['🤝', 'Pool'], free: ['🎁', 'Free / gift'], barter: ['🔄', 'Trade']};
    function priceLabel(v) {
        if (window._llPriceLabel) return window._llPriceLabel(v);
        var x = Number(v); return '$' + (x % 1 ? x.toFixed(2) : String(x));
    }
    function exchLabel(t) {
        if (window._exchLabel) return window._exchLabel(t);
        var e = EXCH[String(t || '').split(',')[0]]; return e ? e[0] + ' ' + e[1] : '';
    }
    function soldOut(m) {
        if (window._mediaSoldOut) return window._mediaSoldOut(m);
        return !!m && (m.stock === 0 || (m.listing_status || '') === 'sold');
    }
    function stockText(m) {
        if (window._stockLine) return window._stockLine(m).replace(/<[^>]*>/g, '');
        if (!m || m.stock == null) return '';
        return m.stock === 0 ? 'Sold out' : m.stock === 1 ? 'Last one' : m.stock <= 5 ? 'Only ' + m.stock + ' left' : m.stock + ' available';
    }
    function fmtTime(t) {
        if (window._fmtEventTime) return window._fmtEventTime(t);
        var mm = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
        if (!mm) return String(t || '');
        var h = +mm[1]; return ((h % 12) || 12) + ':' + mm[2] + ' ' + (h < 12 ? 'AM' : 'PM');
    }
    function linkTitle(m) { return window._linkTitle ? window._linkTitle(m) : String(m.title || (m.link_meta || {}).title || '').trim(); }
    function linkDesc(m) { return window._linkDesc ? window._linkDesc(m) : String(m.description || (m.link_meta || {}).description || '').trim(); }

    var FULL_FRESH_MS = 12000;   // a "full note, please" this recent is honoured
    var SHEET_REOPEN_MS = 800;   // the same note's sheet closed this recently: a refresh
    var FEATURE = 'mapcard';

    var st = {
        open: false,             // the card is showing
        why: {},                 // id -> why the app opened this note for you (setWhy)
        likeBusy: {},            // id -> a ♥ request is in flight
        hidden: false,           // set aside while the full note sheet is up
        path: [],                // note ids in the order they were shown
        i: 0,                    // index of the current note in path
        bounds: null,            // the view the pool is drawn from
        userMoving: false,       // a pan/zoom of the user's is in progress
        padded: false,           // we wrote bottom padding into the camera
        navSuspended: false,
        settleT: 0,
        recentring: false,
        markedEl: null,
        folder: null,            // the folder the current card's band is inside, or null
        // Where each band was left (10-26: "the last media library item the
        // user saw to be what shows when they open/swipe to the card again"):
        // 'note id|folder' → that page's key (pageKey). Kept while the page
        // lives, through closing and reopening the card.
        pageAt: {},
        lastScroll: 0,
        watchT: 0,
        aside: false, asideT: 0, // stepped aside for a panel over the map (llPanelUp)
        seen: {},                // id → note, for every note the card has shown
        detail: {}, pending: {}, // id → full note, for pages that send items apart (guests)
        // 🌐 Global posts (10-08): notes their authors shared widely once they
        // resonated where they are, from beyond reach_global_km. They have no
        // pin here, so the map stays.
        globals: [], gIds: {}, gKey: '', gAt: 0,
        // ✨ Interesting picks from away from this view (/api/notes/interesting).
        ints: [], iIds: {}, iKey: '', iAt: 0,
        // The special cards (owner, 10-08: "Include notifications, game
        // panels, local meets, in the cards"): one 🔔 digest per open, then a
        // rotation, one special after every SPECIAL_AFTER notes nearby.
        notif: null, notifAt: 0, notifDealt: false,
        games: null, gamesAt: 0,
        rot: 0, spData: {}, meetDone: {},
        // 🧭 The route card (10-27): its band showing every step, and the
        // projection of notes onto the route, cached per drawn route.
        rSteps: false, rMore: false, rpV: -1, rp: {},
        // 📍 A searched place's card (10-17): how long it takes to get there,
        // by travel mode, keyed by its point — asked once per place, because
        // every render of its card would otherwise ask again.
        eta: {},
        // ✍️ One-tap asks (10-22): which note asks what (decided once per
        // note, so a re-render never moves it), how many note cards since the
        // last one, and what was just answered (its thanks and tally).
        qaPlan: {}, qaSince: 2, qaDone: {},
        shifting: false,         // the stack is moving to a faraway note's area
        // 🧭 Past the view (owner, 10-27: "roam a bit farther than the
        // current screen" — then "keep going outward"): notes the card fetched
        // itself from rings around the card it is on, which the map has not
        // loaded. far: id → note; reach: the ring level (each doubles);
        // reaching: a fetch is out; reachDone: the widest ring found nothing
        // more; reachGen: bumped on a fresh start, so a late answer for the
        // old place is dropped.
        far: {}, reach: 0, reaching: false, reachDone: null, reachGen: 0, reachErrAt: 0,
        // Set by an opener that is not the map (AR, 10-09): what comes next,
        // where "here" is and what following a note means. null = the map.
        ctx: null,
        // 🔎 A search's results, swiped in the list's order (10-25: "the
        // search results should present as Zillow-style cards to swipe
        // through"): {ids, sp, notes, query, onList, gear, anchor, at}, or null.
        deck: null,
        // ⚙ Modes (owner, 11-19: "swipe the zillow-style cards for local,
        // similar, or next interesting. Also, considering search results"):
        // chips on the card switch what a swipe walks through — 'near' (the
        // nearest-unseen walk, specials and all), or a deck: 'similar' (like
        // the note you were on), 'picks' (✨ worth a look around it), 'results'
        // (the search). Each deck is kept here with where you were in it, so
        // a chip brings you back to the same card. Similar and Picks are
        // dropped on close; Results lives as long as the search (endResults).
        gear: 'near', decks: {}, gearBusy: null, gearTok: 0, gearMsg: null, gearMsgT: 0
    };
    var root = null, track = null, endHint = null;

    // ── helpers ─────────────────────────────────────────────────────────────
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    // The map evicts notes outside the fetched view (only what is on screen
    // stays loaded, 10-07), so a note the card showed a few swipes ago may be
    // gone from noteById. The card keeps its own copy: swiping back always
    // finds it, and the viewport load re-adds its pin when the map gets there.
    function noteOf(id) {
        // A guest's note arrives in two halves: the pin, then its items
        // (loadDetail). The fuller half wins once it is here.
        if (st.detail[id]) return st.detail[id];
        // AR fetches the notes around the walker itself: the map may not hold them.
        var n = H.note(id) || ((st.ctx && st.ctx.note) ? st.ctx.note(id) : null);
        if (n) st.seen[id] = n;
        return n || st.seen[id] || st.far[id] || null;
    }
    function markerEl(id) { return H.marker(id); }
    // Fetch a note's items when its page keeps them apart (guests), once; the
    // card redraws whichever slide is showing it when they land.
    function ensureDetail(id) {
        if (!H.loadDetail || id == null || st.detail[id] || st.pending[id]) return;
        st.pending[id] = true;
        Promise.resolve(H.loadDetail(id)).then(function (full) {
            delete st.pending[id];
            if (!full) return;
            st.detail[id] = full;
            if (!st.open || st.hidden) return;
            if (st.path[st.i] === id) render();
            else { var sh = sidesShown(); if (sh.prev === id || sh.next === id) renderSides(); }
        }).catch(function () { delete st.pending[id]; });
    }
    function reducedMotion() {
        try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
    }
    // Ground distance, flat-earth: fine at map-view scale, and stable whatever
    // the camera is doing (a screen projection changes as we pan).
    function dist2(a, b) {
        var k = Math.cos((a.lat + b.lat) * Math.PI / 360);
        var dx = (a.lng - b.lng) * k, dy = a.lat - b.lat;
        return dx * dx + dy * dy;
    }
    function km(a, b) {
        var R = 6371, toR = Math.PI / 180;
        var dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
        var h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
              + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.sqrt(h));
    }

    // ── which notes ─────────────────────────────────────────────────────────
    // A pin you could see: has a marker, not hidden by a layer, not excluded,
    // and inside the filter if one is on. Clustered markers are hidden only
    // because they are grouped — they count.
    function visible(n) {
        if (!n || typeof n.lat !== 'number' || typeof n.lng !== 'number') return false;
        if (H.onMap) return !!H.onMap(n);
        var el = markerEl(n.id);
        if (!el) return false;
        return H.shown(n, el);
    }
    // The members' map loads a ring around the view (VIEWPORT_CONFIG.
    // BUFFER_SIZE, 15% each side), and the card deals from it too: the next
    // card can be just past the edge (owner, 10-08: "Cards stocked with
    // slightly outside view"). The guest map loads only the view itself.
    var PAD = 0.15;
    function padded(b) {
        if (!b) return null;
        try {
            var w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
            if (!H.signedIn()) return {w: w, e: e, s: s, n: n};
            var dx = (e - w) * PAD, dy = (n - s) * PAD;
            return {w: w - dx, e: e + dx, s: Math.max(-90, s - dy), n: Math.min(90, n + dy)};
        } catch (x) { return null; }
    }
    function inBox(x, n) { return n.lat >= x.s && n.lat <= x.n && n.lng >= x.w && n.lng <= x.e; }
    function pool() {
        // Along a route the corridor is the box (routeStep): a route longer
        // than the view the stack opened on must still deal the notes further
        // along it, which the opening view's box used to drop.
        var x = routeStack() ? null : padded(st.bounds), out = [], held = {}, taken = {};
        (H.notes() || []).forEach(function (n) {
            if (!n) return;
            held[n.id] = n;
            if (x && !inBox(x, n)) return;
            if (visible(n)) { out.push(n); taken[n.id] = 1; }
        });
        // The rings the card fetched past the view. One the map holds is
        // judged by its pin; one it has not loaded has no pin yet (the map
        // loads it when the card takes it there), so it is asked by its data.
        Object.keys(st.far).forEach(function (k) {
            var n = st.far[k], h = held[n.id];
            if (taken[n.id] || !hasPlace(n)) return;
            var ok;
            if (h) ok = visible(h);
            else try { ok = H.shownData ? !!H.shownData(n) : true; } catch (e) { ok = false; }
            if (ok) out.push(h || n);
        });
        return out;
    }
    // ── what is "here" ──────────────────────────────────────────────────────
    // A special card (🔔 notifications, 🤝 Meet, 🎮 a game, the ask) has a
    // string id 'x:<kind>[:<id>]'. A remote note (✨ interesting, 🌐 global)
    // is a real note from away from this view. Neither has a pin here, so
    // neither moves the map or lights one.
    function isSpecial(id) { return typeof id === 'string'; }
    function isGlobal(id) { return id != null && !isSpecial(id) && !!st.gIds[id]; }
    function isInteresting(id) { return id != null && !isSpecial(id) && !!st.iIds[id]; }
    function isRemote(id) { return isGlobal(id) || isInteresting(id); }
    function isLocal(id) { return id != null && !isSpecial(id) && !isRemote(id); }
    function kindOf(id) {
        if (isSpecial(id)) return id.split(':')[1];
        return isInteresting(id) ? 'interesting' : isGlobal(id) ? 'global' : 'note';
    }
    // A data-id back into a path id: special ids stay strings.
    function pid(s) { return (s == null || s === '') ? null : (/^x:/.test(s) ? s : +s); }
    // 📍 The searched place this card is, or null. It is a special (no note,
    // no pin of the map's), but unlike the others it has a point right here —
    // so the stack swipes on from it to the notes nearest it, and the map
    // lifts it clear of the card.
    function placeOf(id) {
        return (isSpecial(id) && kindOf(id) === 'place') ? (st.spData[id] || null) : null;
    }
    // 🧭 The running route's card (10-27). One per stack, keyed by name.
    var ROUTE = 'x:route';
    function R() { var r = H.route && H.route(); return r && r.active() ? r : null; }
    // A stack with the route card in it deals the notes along the route.
    function routeStack() { return !st.ctx && !st.deck && st.path.indexOf(ROUTE) !== -1 && !!R(); }
    function rProj(n) {
        var r = R();
        if (!r) return null;
        var v = r.version();
        if (st.rpV !== v) { st.rpV = v; st.rp = {}; }
        if (!st.rp[n.id]) st.rp[n.id] = r.project(n.lat, n.lng) || {along: 0, dist: Infinity};
        return st.rp[n.id];
    }
    // The next note along the route from fromId (dir 1), or the one before
    // it (-1): within the corridor, ordered by how far along the line it
    // sits. The route card itself stands where you are on the line.
    function routeStep(fromId, seen, dir) {
        var r = R(), cw = r.corridor();
        var fn = fromId === ROUTE ? null : noteOf(fromId);
        var fp = fn && hasPlace(fn) ? rProj(fn) : null;
        var at = fp ? fp.along : r.here();
        var best = null, bg = Infinity;
        pool().forEach(function (n) {
            if (seen[n.id] || st.iIds[n.id] || st.gIds[n.id] || !hasPlace(n)) return;
            var p = rProj(n);
            if (!p || p.dist > cw) return;
            var gap = dir > 0 ? p.along - at : at - p.along;
            if (gap < -1) return;
            if (gap < bg) { bg = gap; best = n; }
        });
        return best ? best.id : null;
    }
    function placeId(p) {
        return 'x:place:' + Number(p.lat).toFixed(5) + ',' + Number(p.lng).toFixed(5);
    }
    function hasPlace(n) {
        return !!n && typeof n.lat === 'number' && typeof n.lng === 'number' && !n.hide_location && !n.no_location;
    }
    // Where the swipe is "from" on the map: the chain picks up again from the
    // last card with a point here — a local note, or a searched place.
    function localAnchor(id) {
        var here = function (x) { return isLocal(x) || !!placeOf(x); };
        if (here(id)) return id;
        var k = st.path.indexOf(id);
        for (var j = (k < 0 ? st.path.length : k) - 1; j >= 0; j--) if (here(st.path[j])) return st.path[j];
        return null;
    }
    // ── the special cards ───────────────────────────────────────────────────
    // At the frontier, after SPECIAL_AFTER notes in a row from around here,
    // the next card is a special, from a rotation (a kind with nothing to
    // show is skipped). 🔔 leads, once per open, while there are unread
    // ones. Right after a remote note that has a place, the card asks whether
    // to move the stack there. Pure: what was dealt is recorded in step().
    var SPECIAL_AFTER = 3;
    // 🧭 is one turn of the rotation (owner, 10-18). A guest has no other
    // specials, so their 🧭 comes at the rotation's slower pace instead of
    // after every three notes.
    var KINDS = ['notif', 'meet', 'interesting', 'try', 'prompt', 'game', 'global'];
    var GUEST_TRY_AFTER = 6;
    function nextSpecial() {
        if (st.ctx || st.i !== st.path.length - 1) return null;
        if (st.deck) return null;         // a search's cards are its results, nothing else
        if (routeStack()) return null;    // along a route: its notes, nothing else
        var cur = st.path[st.i];
        var run = 0;
        for (var j = st.path.length - 1; j >= 0 && isLocal(st.path[j]); j--) run++;
        if (!H.signedIn()) return run >= GUEST_TRY_AFTER ? specialOf('try') : null;
        if (isRemote(cur) && hasPlace(noteOf(cur)) && st.path.indexOf('x:ask:' + cur) === -1) return 'x:ask:' + cur;
        if (run < SPECIAL_AFTER) return null;
        var order = KINDS.slice(st.rot).concat(KINDS.slice(0, st.rot));
        if (!st.notifDealt) order = ['notif'].concat(order.filter(function (k) { return k !== 'notif'; }));
        for (var k = 0; k < order.length; k++) {
            var id = specialOf(order[k]);
            if (id != null) return id;
        }
        return null;
    }
    function specialOf(kind) {
        var inPath = function (id) { return st.path.indexOf(id) !== -1; };
        if (kind === 'notif') return (!st.notifDealt && st.notif && st.notif.items.length) ? 'x:notif' : null;
        if (kind === 'meet') {
            if (window._featureStage && !window._featureStage('meet')) return null;
            var m = (window._fsMeetItems || []).find(function (i) {
                return i && i.type === 'intro_match' && i.user_id != null
                    && !st.meetDone[i.user_id] && !inPath('x:meet:' + i.user_id);
            });
            if (!m) return null;
            st.spData['x:meet:' + m.user_id] = m;
            return 'x:meet:' + m.user_id;
        }
        if (kind === 'game') {
            var g = (st.games || []).find(function (p) {
                return p && p.game && (p.quests || []).length && !inPath('x:game:' + p.game.id);
            });
            if (!g) return null;
            st.spData['x:game:' + g.game.id] = g;
            return 'x:game:' + g.game.id;
        }
        if (kind === 'interesting') {
            var n = st.ints.find(function (x) { return st.iIds[x.id] && !inPath(x.id); });
            return n ? n.id : null;
        }
        if (kind === 'global') {
            var gn = st.globals.find(function (x) { return !inPath(x.id); });
            return gn ? gn.id : null;
        }
        if (kind === 'prompt') {
            var pr = nextPrompt(inPath);
            if (!pr) return null;
            st.spData['x:prompt:' + pr.key] = pr;
            return 'x:prompt:' + pr.key;
        }
        if (kind === 'try') {
            var t = nextTry(inPath);
            if (!t) return null;
            st.spData['x:try:' + t.key] = t;
            return 'x:try:' + t.key;
        }
        return null;
    }
    // ── 🧭 Try this ─────────────────────────────────────────────────────────
    // One feature at a time, the one shown longest ago (never shown first),
    // so every feature gets its turn. Per device, like the catalog's own
    // flags: ll_mctry_<key> is when it was last dealt, 'no' after "Not this
    // one", 'tried' after Try it (a guest's page has no "used" of its own).
    function tryFlag(k) { try { return localStorage.getItem('ll_mctry_' + k); } catch (e) { return 'no'; } }
    function setTryFlag(k, v) { try { localStorage.setItem('ll_mctry_' + k, String(v)); } catch (e) {} }
    // ✏️ The same pacing for a prompt: shown longest ago first;
    // ll_mcprompt_<key> = 'no' (Not now) or 'done' (answered) retires it.
    function nextPrompt(inPath) {
        var list;
        try { list = H.prompts() || []; } catch (e) { list = []; }
        var best = null, bt = Infinity;
        list.forEach(function (p) {
            if (!p || !p.key || inPath('x:prompt:' + p.key)) return;
            var f;
            try { f = localStorage.getItem('ll_mcprompt_' + p.key); } catch (e) { f = 'no'; }
            if (f === 'no' || f === 'done') return;
            var at = +f || 0;
            if (at < bt) { bt = at; best = p; }
        });
        return best;
    }
    function setPromptFlag(k, v) { try { localStorage.setItem('ll_mcprompt_' + k, String(v)); } catch (e) {} }
    function nextTry(inPath) {
        var list;
        try { list = H.tries() || []; } catch (e) { list = []; }
        var best = null, bt = Infinity;
        list.forEach(function (t) {
            if (!t || !t.key || inPath('x:try:' + t.key)) return;
            var f = tryFlag(t.key);
            if (f === 'no' || f === 'tried') return;
            var at = +f || 0;
            if (at < bt) { bt = at; best = t; }
        });
        return best;
    }
    // A special was dealt: the rotation moves past its kind.
    function dealt(id) {
        var k = kindOf(id), at = KINDS.indexOf(k);
        if (k === 'notif') st.notifDealt = true;
        if (k === 'try') setTryFlag(id.slice(6), Date.now());
        if (k === 'prompt') setPromptFlag(id.slice(9), Date.now());
        if (at !== -1) st.rot = (at + 1) % KINDS.length;
    }
    function fetchSpecials() {
        if (st.ctx) return;               // AR points at things around you
        if (st.deck) return;              // a search's cards are its results
        fetchGlobals();
        fetchInteresting();
        fetchNotifs();
        fetchGames();
    }
    function fetchInteresting() {
        var map = window.map;
        if (!map || !H.signedIn()) return;
        var c;
        try { c = map.getCenter(); } catch (e) { return; }
        var key = c.lat.toFixed(2) + ',' + c.lng.toFixed(2);
        if (key === st.iKey && Date.now() - st.iAt < 300000) { adoptInteresting(st.ints); return; }
        st.iKey = key; st.iAt = Date.now();
        var x = padded(st.bounds);
        var ex = st.path.filter(function (id) { return typeof id === 'number'; }).slice(-40);
        var q = 'lat=' + c.lat.toFixed(4) + '&lng=' + c.lng.toFixed(4) + '&n=4'
              + (x ? '&bbox=' + [x.w, x.s, x.e, x.n].map(function (v) { return v.toFixed(4); }).join(',') : '')
              + (ex.length ? '&exclude=' + ex.join(',') : '');
        fetch('/api/notes/interesting?' + q)
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d) return;
                adoptInteresting(d.notes || []);
                if (st.open && !st.hidden) renderSides();
            })
            .catch(function () {});
    }
    function adoptInteresting(list) {
        var was = st.iIds;
        // Never a note the card already shows as one from here (the stack
        // just moved to it, or the reader panned onto it).
        st.ints = list.filter(function (n) { return !st.gIds[n.id] && (st.path.indexOf(n.id) === -1 || was[n.id]); });
        st.iIds = {};
        st.ints.forEach(function (n) { st.iIds[n.id] = 1; st.seen[n.id] = n; });
        // A pick already in the path stays remote: swiping back to it must
        // never fly the map across the region.
        st.path.forEach(function (id) { if (was[id]) st.iIds[id] = 1; });
    }
    // A pick that is now in view (the reader panned there) is just a note here.
    function localizeInts() {
        var x = padded(st.bounds);
        if (!x) return;
        st.ints = st.ints.filter(function (n) {
            if (st.path.indexOf(n.id) !== -1 || !inBox(x, n) || !visible(n)) return true;
            delete st.iIds[n.id];
            return false;
        });
    }
    function fetchNotifs() {
        if (!H.signedIn() || Date.now() - st.notifAt < 60000) return;
        st.notifAt = Date.now();
        fetch('/api/notifications?unread=1&limit=4')
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d) return;
                var items = (d.items || []).filter(function (i) { return i && !i.read; }).slice(0, 4);
                st.notif = {items: items, total: Math.max(items.length, d.unread_total || 0)};
                if (st.open && !st.hidden) renderSides();
            })
            .catch(function () {});
    }
    function fetchGames() {
        if (!H.signedIn() || !window._getMyGamePanels || Date.now() - st.gamesAt < 300000) return;
        st.gamesAt = Date.now();
        Promise.resolve(window._getMyGamePanels())
            .then(function (list) { st.games = list || []; if (st.open && !st.hidden) renderSides(); })
            .catch(function () {});
    }
    function fetchGlobals() {
        var map = window.map;
        if (st.ctx || !map || !H.signedIn()) return;
        var c;
        try { c = map.getCenter(); } catch (e) { return; }
        var key = c.lat.toFixed(2) + ',' + c.lng.toFixed(2);
        if (key === st.gKey && Date.now() - st.gAt < 300000) { adoptGlobals(st.globals); return; }
        st.gKey = key; st.gAt = Date.now();
        fetch('/api/notes/cards?lat=' + c.lat.toFixed(4) + '&lng=' + c.lng.toFixed(4))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d) return;
                adoptGlobals(d.global || []);
                if (st.open && !st.hidden) renderSides();
            })
            .catch(function () {});
    }
    // The card's own copy of a remote note: the map may hold the same note
    // (it was on screen once), but only this copy says why and where.
    function remoteOf(id) {
        return st.ints.find(function (x) { return x.id === id; })
            || st.globals.find(function (x) { return x.id === id; }) || null;
    }
    function adoptGlobals(list) {
        st.globals = list; st.gIds = {};
        list.forEach(function (n) { st.gIds[n.id] = 1; st.seen[n.id] = n; });
    }

    // The nearest note to `fromId` that is not in the path (or in `also`).
    // An opener with its own idea of "next" (AR: across your view) answers
    // instead; dir is +1 for the next side, -1 for the back side at the start.
    function nearestUnseen(fromId, also, dir) {
        if (st.deck) return deckStep(fromId, dir || 1);
        if (routeStack()) {
            var rs = {};
            st.path.forEach(function (id) { rs[id] = 1; });
            if (also != null) rs[also] = 1;
            return routeStep(fromId, rs, dir || 1);
        }
        fromId = localAnchor(fromId);
        var seen = {};
        st.path.forEach(function (id) { seen[id] = 1; });
        if (also != null) seen[also] = 1;
        if (st.ctx && st.ctx.nextFrom) {
            var nx = st.ctx.nextFrom(fromId, seen, dir || 1);
            return nx == null ? null : nx;
        }
        // A searched place measures from its own point: it is where you just
        // asked to be, so the next card is the note nearest it.
        var from = noteOf(fromId) || placeOf(fromId);
        if (!from) return null;
        // 🎚 Someone who has set what they find interesting (Map Options,
        // 10-28) walks by a blend: distance in screen-diagonals, weighted by
        // their "Close to me", less the server's 0..100 score for the note
        // (`ix`, sent with each note only when they have set it). At "Close to
        // me" 2 a strong note has to be very near to jump the queue; at 0 the
        // most interesting note in reach comes next wherever it is.
        var L = H.lean ? H.lean() : null, diag = 0, nearK = 0;
        if (L) {
            try {
                var b = st.bounds;
                diag = Math.sqrt(dist2({lat: b.getSouth(), lng: b.getWest()}, {lat: b.getNorth(), lng: b.getEast()}));
            } catch (e) { diag = 0; }
            nearK = 0.5 + (+L.w.near || 0);
        }
        var best = null, bd = Infinity;
        pool().forEach(function (n) {
            // Remote picks are dealt as specials, never as the next pin.
            if (seen[n.id] || st.iIds[n.id] || st.gIds[n.id]) return;
            var d = dist2(from, n);
            if (diag > 0) d = Math.sqrt(d) / diag * nearK - (+n.ix || 0) / 100;
            if (d < bd) { bd = d; best = n; }
        });
        return best ? best.id : null;
    }
    // 🔎 The deck walks its results in their own order, one either side —
    // never "the nearest", never a special. The path is always one unbroken
    // run of the deck, so the result before the first card is the deck's
    // previous one. A note the card cannot read (any more) is passed over.
    function deckStep(fromId, dir) {
        var ids = st.deck.ids, k = ids.indexOf(fromId);
        if (k === -1) return null;
        for (var j = k + dir; j >= 0 && j < ids.length; j += dir) {
            if (isSpecial(ids[j]) || noteOf(ids[j])) return ids[j];
        }
        return null;
    }
    // "3 of 12" for a result of the deck, or null.
    function deckPos(id) {
        if (!st.deck) return null;
        var k = st.deck.ids.indexOf(id);
        return k === -1 ? null : {k: k + 1, n: st.deck.ids.length};
    }
    function deckLine(id) {
        var p = deckPos(id);
        if (!p) return '';
        return p.k < p.n ? llT('Result {k} of {n} · swipe for the next', p) : llT('The last of {n} results', p);
    }
    // ── ⚙ modes ─────────────────────────────────────────────────────────────
    var GEARS = [['near', 'Nearby'], ['similar', '≈ Similar'], ['picks', '✨ Picks'], ['results', '🔎']];
    // The note a mode starts from: the card you are on, when it is a note.
    function gearAnchor() {
        var id = st.path[st.i];
        return (id != null && !isSpecial(id) && noteOf(id)) ? id : null;
    }
    function gearsAvail() {
        var a = gearAnchor(), out = ['near'];
        if (H.signedIn()) {
            if (a != null || st.gear === 'similar') out.push('similar');
            out.push('picks');
        }
        if (st.decks.results) out.push('results');
        return out;
    }
    function syncGears() {
        var el = root && root.querySelector('.mc-gears');
        if (!el) return;
        var pill = root.querySelector('.mc-routepill');
        var av = gearsAvail();
        var off = !!st.ctx || routeStack() || st.path[st.i] === ROUTE
                  || (pill && !pill.hidden) || av.length < 2;
        el.hidden = off;
        root.classList.toggle('mc-geared', !off);
        if (off) return;
        var p = deckPos(st.path[st.i]);
        var html = GEARS.filter(function (g) { return av.indexOf(g[0]) !== -1; }).map(function (g) {
            var on = st.gear === g[0], busy = st.gearBusy === g[0];
            var label = llT(g[1]);
            if (g[0] === 'results') {
                var q = (st.decks.results && st.decks.results.query) || '';
                label = '🔎' + (q ? ' ' + q : ' ' + llT('Results'));
            }
            if (on && p) label += ' · ' + p.k + '/' + p.n;
            if (busy) label += ' …';
            return '<button type="button" role="tab" class="mc-gear' + (on ? ' on' : '') + (busy ? ' busy' : '')
                + '" data-gear="' + g[0] + '" aria-selected="' + on + '">' + esc(label) + '</button>';
        }).join('');
        if (st.gearMsg) html += '<span class="mc-gear-msg" role="status">' + esc(st.gearMsg) + '</span>';
        if (el.innerHTML !== html) el.innerHTML = html;
        var cur = el.querySelector('.mc-gear.on');
        if (cur && cur.scrollIntoView && el.scrollWidth > el.clientWidth) {
            try { el.scrollLeft = Math.max(0, cur.offsetLeft - 8); } catch (e) {}
        }
    }
    function gearSay(msg) {
        st.gearMsg = msg;
        clearTimeout(st.gearMsgT);
        st.gearMsgT = setTimeout(function () { st.gearMsg = null; syncGears(); }, 2600);
        syncGears();
    }
    // Switch what a swipe walks through, starting from the card you are on.
    // That card stays put: a deck opens on it, and the swipe goes into the new
    // stream from there.
    function shiftGear(g) {
        if (!st.open || st.hidden || st.ctx) return false;
        var cur = st.path[st.i], a = gearAnchor();
        if (g === st.gear && !(g === 'similar' && st.deck && a != null && st.deck.anchor !== a)) return true;
        if (st.deck) st.deck.at = cur;
        var tok = ++st.gearTok;
        st.gearBusy = null;
        if (g === 'near') {
            st.gear = 'near';
            st.deck = null;
            var ok = open(cur, null, null, true);
            announce('gear');
            return ok;
        }
        if (g === 'results') {
            var rd = st.decks.results;
            if (!rd) return false;
            var at = (rd.at != null && rd.ids.indexOf(rd.at) !== -1) ? rd.at : rd.ids[0];
            open(at, null, rd, true);
            announce('gear');
            return true;
        }
        // similar / picks: a deck that starts on this card.
        var saved = st.decks[g];
        if (saved && (g === 'picks' || saved.anchor === a) && saved.ids.indexOf(saved.at) !== -1) {
            open(saved.at, null, saved, true);
            announce('gear');
            return true;
        }
        var here = (a != null && noteOf(a)) || null;
        var c = here ? {lat: here.lat, lng: here.lng} : null;
        if (!c) try { var mc = window.map.getCenter(); c = {lat: mc.lat, lng: mc.lng}; } catch (e) {}
        if (g === 'similar' && a == null) return false;
        if (!c && g === 'picks') return false;
        var url = g === 'similar'
            ? '/api/notes/similar?n=20&id=' + a
            : '/api/notes/interesting?deck=1&n=20&lat=' + (+c.lat).toFixed(4) + '&lng=' + (+c.lng).toFixed(4)
              + (a != null ? '&exclude=' + a : '');
        st.gearBusy = g;
        syncGears();
        fetch(url, {credentials: 'same-origin'})
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (tok !== st.gearTok || !st.open || st.hidden) return;
                st.gearBusy = null;
                var rows = ((d && d.notes) || []).filter(function (n) { return n && n.id != null && n.id !== a; });
                if (!rows.length) {
                    gearSay(g === 'similar' ? llT('Nothing similar nearby') : llT('No picks around here yet'));
                    return;
                }
                var entries = [];
                if (a != null) entries.push({note: a, data: noteOf(a)});
                rows.forEach(function (n) { entries.push({note: n.id, data: n}); });
                var t = here ? titleOf(here).title : '';
                openDeck(entries, {gear: g, anchor: a,
                                   query: g === 'similar' && t ? llT('like “{t}”', {t: t.length > 24 ? t.slice(0, 23) + '…' : t}) : ''});
                announce('gear');
            })
            .catch(function () {
                if (tok !== st.gearTok) return;
                st.gearBusy = null;
                gearSay(llT('Couldn’t load that — try again'));
            });
        return true;
    }
    // Why a Similar or Picks card is in its deck, in the server's words.
    function deckWhy(id) {
        if (!st.deck || st.deck.gear === 'results' || id === st.deck.anchor) return '';
        var d = st.deck.notes && st.deck.notes[id];
        return (d && d.card_reason_text) ? String(d.card_reason_text) : '';
    }
    // The end of the results either way: how many there were, and the list.
    function deckEndHtml(role) {
        var n = st.deck.ids.length;
        if (st.deck.gear !== 'results') {
            return '<div class="mc-slide mc-slide-end mc-deck-end" data-role="' + role + '"><div class="mc-end-msg">'
                + esc(st.deck.gear === 'similar' ? llT('That’s everything similar') : llT('That’s all the picks'))
                + '<br><button type="button" class="mc-rbtn mc-deck-list" data-act="gear-near">'
                + esc(llT('Back to Nearby')) + '</button></div></div>';
        }
        return '<div class="mc-slide mc-slide-end mc-deck-end" data-role="' + role + '"><div class="mc-end-msg">'
            + esc(n === 1 ? llT('That’s the only result') : llT('That’s all {n} results', {n: n}))
            + (st.deck.query ? '<br><span>' + esc(llT('for “{q}”', {q: st.deck.query})) + '</span>' : '')
            + '<br><button type="button" class="mc-rbtn mc-deck-list" data-act="deck-list">☰ '
            + esc(llT('Back to the list')) + '</button></div></div>';
    }
    // What the slides either side of the current one hold. At the start of
    // the path both sides would pick the same nearest note, so the back side
    // takes the next-nearest instead.
    function neighbours() {
        var nextId = (st.i < st.path.length - 1) ? st.path[st.i + 1]
                   : (nextSpecial() || nearestUnseen(st.path[st.i]));
        var prevId = (st.i > 0) ? st.path[st.i - 1] : nearestUnseen(st.path[0], nextId, -1);
        return {prev: prevId, next: nextId};
    }

    // ── past the view ───────────────────────────────────────────────────────
    // The map holds only what is on screen (10-07), so the swipe used to stop
    // at "every note in view". Now (owner, 10-27: "keep going outward"), when
    // fewer than REACH_AHEAD unseen notes are left, the card asks for the
    // notes in a ring around the card it is on: 3×3 screens first, twice as
    // wide each time a ring brings nothing new, a step tighter again after one
    // that does — up to MAX_REACH degrees each side. The order stays nearest
    // unseen, so what is on screen still comes first and the walk spreads out.
    var REACH_AHEAD = 3, MAX_REACH = 1, FAR_CAP = 600, REACH_RETRY_MS = 15000;
    function resetReach() {
        st.far = {}; st.reach = 0; st.reaching = false; st.reachDone = null;
        st.reachErrAt = 0; st.reachGen++;
    }
    function unseenLeft() {
        var seen = {};
        st.path.forEach(function (id) { seen[id] = 1; });
        var k = 0;
        pool().forEach(function (n) { if (!seen[n.id] && !st.iIds[n.id] && !st.gIds[n.id]) k++; });
        return k;
    }
    function maybeReach() {
        // Not mid-trip to a faraway place: the view a ring is sized from is
        // the one it lands on.
        if (!st.open || st.deck || st.ctx || st.reaching || st.shifting || !H.around || routeStack()) return;
        if (st.reachErrAt && Date.now() - st.reachErrAt < REACH_RETRY_MS) return;
        var aid = localAnchor(st.path[st.i]);
        var from = aid != null ? (noteOf(aid) || placeOf(aid)) : null;
        if (!from || typeof from.lat !== 'number' || st.reachDone === aid) return;
        if (unseenLeft() >= REACH_AHEAD) return;
        reach(aid, from);
    }
    function reach(aid, from) {
        var map = window.map, b;
        try { b = map.getBounds(); } catch (e) { return; }
        if (!b) return;
        var f = 1.5 * Math.pow(2, st.reach);
        var hy = (b.getNorth() - b.getSouth()) * f, hx = (b.getEast() - b.getWest()) * f;
        var widest = hy >= MAX_REACH || hx >= MAX_REACH;
        hy = Math.min(hy, MAX_REACH); hx = Math.min(hx, MAX_REACH);
        var box = {s: Math.max(-90, from.lat - hy), n: Math.min(90, from.lat + hy),
                   w: from.lng - hx, e: from.lng + hx};
        var gen = st.reachGen, before = unseenLeft();
        st.reaching = true;
        Promise.resolve().then(function () { return H.around(box); }).then(function (list) {
            if (gen !== st.reachGen) return;
            st.reaching = false;
            (list || []).forEach(function (n) {
                if (n && n.id != null && typeof n.lat === 'number' && typeof n.lng === 'number') st.far[n.id] = n;
            });
            trimFar(from);
            if (unseenLeft() > before) {
                st.reach = Math.max(0, st.reach - 1);
            } else if (widest) {
                st.reachDone = aid;            // nothing more for miles around this card
            } else {
                st.reach++;
            }
            if (st.open && !st.hidden) renderSides();   // asks again if still short
        }).catch(function () {
            if (gen !== st.reachGen) return;
            st.reaching = false;
            st.reachErrAt = Date.now();
            if (st.open && !st.hidden) renderSides();
        });
    }
    // The fetched notes farthest from the card go first, past FAR_CAP; the
    // ones it has shown stay (st.seen keeps a copy of those anyway).
    function trimFar(from) {
        var ids = Object.keys(st.far);
        if (ids.length <= FAR_CAP) return;
        var inPath = {};
        st.path.forEach(function (id) { inPath[id] = 1; });
        ids.sort(function (a, b) { return dist2(from, st.far[a]) - dist2(from, st.far[b]); });
        ids.slice(FAR_CAP).forEach(function (id) { if (!inPath[id]) delete st.far[id]; });
    }

    // ── what a slide says ───────────────────────────────────────────────────
    function titleOf(n) {
        var text = String(n.text || '').trim() || (n.title ? '' : n.place_name) || '';
        var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        var facts = [], prose = [];
        lines.forEach(function (l) {
            var m = l.match(/^([A-Za-z][A-Za-z0-9 _\/-]{0,26}):\s+(.{1,60})$/);
            if (m) facts.push([m[1], m[2]]); else prose.push(l);
        });
        // Imported places arrive as a name then Key: value lines (Browse's rule).
        if (facts.length < 2) facts = [];
        var title = (facts.length ? prose[0] : lines[0]) || n.place_name || 'Note';
        // What follows the title — shown in the band of a note with no photos.
        var rest = (facts.length ? prose.slice(1) : lines.slice(1)).join(' ');
        // The author's own title (owner 12-03) names the note in place of its
        // first line or the place; then all of its words follow.
        if (n.title) {
            title = String(n.title);
            rest = (facts.length ? prose : lines).join(' ');
        }
        return {title: title.slice(0, 120), facts: facts.slice(0, 2), rest: rest.slice(0, 240)};
    }
    // ── the note's items (owner, 10-08: "multiple media items on a note can be
    // viewed from within the preview card … details/pricing on media items are
    // shown with the media … also include folders, tapping opens them") ──────
    //
    // The same items Browse and the popup show (Browse's _fsVisibleMedia rule),
    // one page each in the band, every page captioned with that item's own
    // title, price, stock and description. Items in a folder stay out of the top
    // level, as in the popup's strip; each folder is one page, and tapping it
    // opens the folder in place (st.folder), with a chip back out.
    var MAX_ITEMS = 12;
    function specsOf(m) {
        var sp = m.specs;
        if (typeof sp === 'string') { try { sp = JSON.parse(sp); } catch (e) { sp = null; } }
        return sp || {};
    }
    function locked(n, m) { return !!m.is_hidden && !n.is_owner; }
    function shown(n, m) {
        if (!m) return false;
        if (locked(n, m)) return true;
        var t = m.media_type;
        if (t === 'image' || t === 'video' || t === 'audio') return !!m.url;
        if (t === 'link') return !!(m.link_url || m.url);
        if (t === 'poll' || t === 'question') return true;
        if (t === 'survey') return !!m.survey;     // a form (10-21)
        if (t === 'object') return !!m.object;
        if (t === 'booking') return !!m.booking;   // a service (10-19): a page that books it
        if (t === 'text') return !!((specsOf(m).body || m.title || '').trim());
        return false;
    }
    function ordered(n, list) {
        if (window.TplItems && (n.template_fields || []).length) {
            try { list = window.TplItems.groupForm(list, n.template_fields); } catch (e) {}
        }
        // A question leads, as in Browse; otherwise the author's order (stable).
        return list.map(function (m, i) { return [m, i]; }).sort(function (a, b) {
            return ((a[0].media_type === 'question' ? 0 : 1) - (b[0].media_type === 'question' ? 0 : 1)) || (a[1] - b[1]);
        }).map(function (x) { return x[0]; });
    }
    // Archived items (10-25) stay the reader's, gathered out of the run and out
    // of their folders into ONE last page, "📦 Archived". The key can never be an
    // author's folder name (a control character), so it never meets one.
    var ARCH = String.fromCharCode(1) + 'arch';
    function archived(m) {
        if (window.llItemArchived) return window.llItemArchived(m);
        return !!(m && m.archived);
    }
    function folderLabel(name) { return name === ARCH ? LT('📦 Archived') : name; }
    function folderOf(m) { return archived(m) ? ARCH : (m.folder || null); }
    // folder == null: the top level — loose items, then one page per folder,
    // then the Archived page. folder == name: that folder's items.
    function itemsOf(n, folder) {
        var every = (n.media || []).filter(function (m) { return shown(n, m); });
        var arch = every.filter(archived);
        if (folder === ARCH) return ordered(n, arch).slice(0, MAX_ITEMS);
        var all = every.filter(function (m) { return !archived(m); });
        // A gallery's pictures stay their own pages here, so the card swipes
        // photo to photo (owner, 12-07: "posting a gallery seems to override
        // swiping between media items in the zillow-style cards"). Grouping
        // (galleries.js, 11-29) only sets the order: a gallery's members sit
        // together where its first one stood. The collage stays in the full
        // note and the profile strip.
        var gal = function (list) {
            if (!window.llGroupGalleries) return list;
            var out = [];
            window.llGroupGalleries(list, function (m) { return !locked(n, m) && window.llGalleryEligible(m); })
                .forEach(function (m) { if (m._gallery != null) out.push.apply(out, m.items); else out.push(m); });
            return out;
        };
        if (folder != null) {
            return gal(ordered(n, all.filter(function (m) { return (m.folder || '') === folder; }))).slice(0, MAX_ITEMS);
        }
        var loose = gal(ordered(n, all.filter(function (m) { return !m.folder; })));
        var names = (n.media_folders || []).slice();
        all.forEach(function (m) { if (m.folder && names.indexOf(m.folder) === -1) names.push(m.folder); });
        var folders = names.map(function (name) {
            var inside = all.filter(function (m) { return m.folder === name; });
            return inside.length ? {_folder: name, items: inside} : null;
        }).filter(Boolean);
        if (arch.length) folders.push({_folder: ARCH, items: arch});
        return loose.concat(folders).slice(0, MAX_ITEMS);
    }
    function videoPoster(url) {
        // Our private bytes route draws a frame itself (10-21).
        if (url && /^(?:https?:\/\/[^/]+)?\/api\/(?:media\/\d+\/file|att\/[\w-]+)/.test(url)) {
            return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=poster&w=800';
        }
        if (!url || url.indexOf('/video/upload/') === -1) return '';
        return url.replace('/video/upload/', '/video/upload/so_0,f_jpg,q_auto,w_800/')
                  .replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg');
    }
    function imgTag(src, eager) {
        return '<img src="' + esc(src) + '" alt="" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" draggable="false">';
    }
    // An item that is not a picture may carry one (11-29: a booking, poll,
    // passage, recording, link or object's cover). It fills the page; what
    // the page says sits over it on the folder page's scrim (.mc-pg-over).
    function coverUrl(m) { return (m && m.cover && m.cover.url) || ''; }
    function coverBg(m, eager) { var u = coverUrl(m); return u ? imgTag(H.img(u), eager) : ''; }
    // What an item costs, as the popup and lightbox word it. media.currency is
    // the payment METHODS ("leelapay,cash"), never a unit — _llPriceLabel is $.
    function itemPrice(n, m) {
        var out = {chips: [], cash: 0, loops: 0, soldOut: soldOut(m)};
        var ex = String(m.exchange_type || '');
        var cash = parseFloat(m.price) || 0, loops = parseInt(m.loops_price, 10) || 0;
        var cashOk = !window._cashDigitalAllowed || window._cashDigitalAllowed() || m.is_physical;
        var a = m.auction;
        if (a && !(!H.featureOn('auctions') && !(window._auctionStake && window._auctionStake(a, n.is_owner)))) {
            var fmt = a.is_cash ? function (v) { return '$' + (v / 100).toFixed(2); } : function (v) { return '🔄 ' + v; };
            out.chips.push({t: a.high_bid != null ? 'High bid ' + fmt(a.high_bid) : 'Starting bid ' + fmt(a.starting_bid), price: true});
        } else {
            if (cash > 0 && cashOk) {
                // Pay what you can: the stored price is a suggestion, so the
                // chip reads "$12+" and the 🛒 asks for an amount.
                out.pwyc = window._pwycTerms ? window._pwycTerms(m, 'sale') : null;
                if (out.pwyc && !out.pwyc.on) out.pwyc = null;
                out.cash = cash;
                out.chips.push({t: (out.pwyc && window._pwycLabel && window._pwycLabel(m, 'sale')) || priceLabel(cash), price: true});
            }
            if (loops > 0) { out.loops = loops; out.chips.push({t: '🔄 ' + loops + ' Loops', price: !out.cash}); }
        }
        if (ex) ex.split(',').filter(Boolean).forEach(function (e) { var l = exchLabel(e); if (l) out.chips.push({t: l}); });
        if (m.barter_wants) out.chips.push({t: 'Trade for: ' + m.barter_wants});
        if (out.soldOut) out.chips.push({t: 'Sold out', warn: true});
        else {
            var sl = stockText(m);
            if (sl) out.chips.push({t: sl, warn: /left|Last/.test(sl)});
        }
        return out;
    }
    // The 🛒 the popup strip offers (its _cartOverlay gate), not for the owner,
    // not signed out, not an auction or pool, and not once it is gone.
    // The 🛒: the members' cart (the popup's gate), or a guest's checkout —
    // whatever the page says this item can be bought through (H.canBuy/buy).
    function cartBtn(n, m, pr) {
        if (!H.canBuy(n, m, pr)) return '';
        var cashLab = pr.cash
            ? ((pr.pwyc && window._pwycLabel && window._pwycLabel(m, 'sale')) || priceLabel(pr.cash))
            : '';
        var label = [cashLab, pr.loops ? '🔄 ' + pr.loops : ''].filter(Boolean).join(' / ');
        var inCart = H.inCart(m);
        // The terms ride on the button: both the members' cart and the guest
        // checkout read them off it rather than fetching the item again.
        var pw = pr.pwyc ? (' data-pwyc="1" data-pwyc-floor="' + pr.pwyc.floor + '"'
                            + (pr.pwyc.sugg ? ' data-pwyc-sugg="' + pr.pwyc.sugg + '"' : '')) : '';
        return '<button type="button" class="mc-cart' + (inCart ? ' in-cart' : '') + '" data-price-label="' + esc(label) + '"' + pw
            + ' onclick="event.stopPropagation();window.llMapCard._buy(' + n.id + ',' + m.id + ',this)">'
            + (inCart ? 'Added' : '🛒 ' + esc(label)) + '</button>';
    }
    // The caption: the item's own title (unless its page already heads with
    // it), its price and terms, and its description.
    function capHtml(n, m, titled) {
        var pr = itemPrice(n, m);
        var title = titled ? '' : String((m.media_type === 'link' ? linkTitle(m) : m.title) || '').trim();
        var desc = String((m.media_type === 'link' ? linkDesc(m) : m.description) || '').trim();
        if (titled && (m.media_type === 'text' || m.media_type === 'poll' || m.media_type === 'question')) desc = '';
        var chips = pr.chips.map(function (c) {
            return '<span class="mc-ichip' + (c.price ? ' mc-iprice' : '') + (c.warn ? ' mc-iwarn' : '') + '">' + esc(c.t) + '</span>';
        }).join('');
        var cart = cartBtn(n, m, pr);
        // A reader's addition says whose it is and roughly how far they were
        // from this place when they added it (10-27, llMedia.creditHtml). It
        // counts towards the caption existing at all: on a photo with no
        // title and no price, the credit IS the caption.
        var by = (window.llMedia && window.llMedia.creditHtml) ? window.llMedia.creditHtml(m) : '';
        if (!title && !chips && !desc && !cart && !by) return '';
        // The 🛒 rides the title line, so the terms keep one clean row.
        return '<div class="mc-cap">'
            + (title || cart ? '<div class="mc-cap-top"><span class="mc-cap-t">' + esc(title) + '</span>' + cart + '</div>' : '')
            + (chips ? '<div class="mc-cap-row">' + chips + '</div>' : '')
            + (desc ? '<div class="mc-cap-d">' + (window._llRichText ? window._llRichText(desc) : esc(desc)) + '</div>' : '')
            + by
            + '</div>';
    }
    // One page of the band. data-act says what a tap on it does (onBandTap).
    function pageHtml(n, m, k, start) {
        var eager = k === (start || 0), glyph = H.glyph(n, 40);
        if (m._folder) {
            // Its pictures (owner 12-03): a preview of up to three of its
            // photos and videos as the gallery collage, in full colour; the
            // folder's name and count at the lower left on a shade at the foot.
            var pics = m.items.filter(function (x) {
                return (x.media_type === 'image' || x.media_type === 'video') && x.url && !locked(n, x)
                    && (x.media_type === 'image' || (window.llGalleryPoster && window.llGalleryPoster(x.url)));
            });
            var face = !pics.length ? '<div class="mc-pg-fill"></div>'
                : pics.length > 1 && window.llGalleryCollage
                ? window.llGalleryCollage({_gallery: 'dir:' + m._folder, items: pics}, {img: H.img, eager: eager})
                : imgTag(H.img(pics[0].media_type === 'video' ? window.llGalleryPoster(pics[0].url) : pics[0].url), eager);
            var fic = m._folder === ARCH ? '📦' : '📁';
            return '<div class="mc-ph mc-pg-folder' + (pics.length ? ' mc-pg-covered' : '') + '" data-act="folder" data-folder="' + esc(m._folder) + '">'
                + face
                + '<div class="mc-pg-center' + (pics.length ? '' : ' mc-pg-over') + '"><span class="mc-pg-icon">' + fic + '</span>'
                + '<span class="mc-pg-name">' + (pics.length ? fic + ' ' : '') + esc(m._folder === ARCH ? LT('Archived') : m._folder) + '</span>'
                + '<span class="mc-pg-sub">' + m.items.length + ' item' + (m.items.length === 1 ? '' : 's') + ' · Tap to open</span></div></div>';
        }
        if (m._gallery != null) {
            // Each cell is its own tap: the viewer opens on that picture and
            // pages through all of them.
            return '<div class="mc-ph mc-pg-gallery" data-act="lb" data-mid="' + m.items[0].id + '">'
                + window.llGalleryCollage(m, { img: H.img, eager: eager,
                    cell: function (x) { return 'data-act="lb" data-thumb-media-id="' + x.id + '"'; } })
                + '<span class="ll-gal-count">' + m.items.length + '</span></div>';
        }
        if (m.form) {
            var rows = (m.rows || []).slice(0, 5).map(function (r) {
                return '<div class="mc-pg-row"><b>' + esc(r.label || '') + '</b> ' + esc(r.value || r.answer || '') + '</div>';
            }).join('');
            return '<div class="mc-ph mc-pg-text" data-act="full"><div class="mc-pg-textin">' + rows + '</div></div>';
        }
        var t = m.media_type, cap;
        if (locked(n, m)) {
            var cashOk = !window._cashDigitalAllowed || window._cashDigitalAllowed();
            var lbl = m.unlock_type === 'leelapay'
                ? (cashOk ? '💳 Unlock' + (m.unlock_price ? ' · $' + parseFloat(m.unlock_price).toFixed(2) : '')
                          : (m.loops_unlock_price ? '🔄 Unlock · ' + m.loops_unlock_price + ' Loops' : '🔒 Locked'))
                : '🔑 Enter password';
            return '<div class="mc-ph mc-pg-locked" data-act="lock" data-mid="' + m.id + '" data-thumb-media-id="' + m.id + '">'
                + '<div class="mc-pg-center"><span class="mc-pg-icon">🔒</span>'
                + '<span class="mc-pg-name">' + esc(m.title || 'Locked content') + '</span>'
                + '<span class="mc-pg-btn">' + esc(lbl) + '</span></div></div>';
        }
        if (t === 'image') {
            return '<div class="mc-ph" data-act="lb" data-mid="' + m.id + '">'
                + imgTag(H.img(m.url), eager) + capHtml(n, m) + '</div>';
        }
        if (t === 'video') {
            var poster = videoPoster(m.url);
            // Autoplay on: the page is the video itself, muted, under the same
            // tap — which still opens the lightbox with sound (media-kinds.js).
            var ap = window.llMedia && window.llMedia.autoplayOn();
            return '<div class="mc-ph" data-act="lb" data-mid="' + m.id + '">'
                + (ap ? '<video src="' + esc(m.url) + '"' + (poster ? ' poster="' + esc(poster) + '"' : '')
                        + ' ' + window.llMedia.autoplayAttrs() + ' disablepictureinpicture draggable="false"></video>'
                   : poster ? imgTag(poster, eager) : '<div class="mc-ph-none">' + glyph + '</div>')
                + '<span class="mc-play" aria-hidden="true">▶</span>' + capHtml(n, m) + '</div>';
        }
        if (t === 'file' && window.llMedia) {
            // A document: its type badge, name and size (media-kinds.js); the
            // tap opens it through the gated route, never a stored address.
            return '<div class="mc-ph mc-pg-file" data-act="lb" data-mid="' + m.id + '">'
                + window.llMedia.tileInner(m, '100%', '100%') + capHtml(n, m) + '</div>';
        }
        if (t === 'audio') {
            var acv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-audio' + (acv ? ' mc-pg-covered' : '') + '" data-act="lb" data-mid="' + m.id + '">'
                + acv + '<div class="mc-pg-center' + (acv ? ' mc-pg-over' : '') + '"><span class="mc-pg-icon">🎵</span>'
                + '<audio controls preload="none" src="' + esc(m.url) + '"></audio></div>' + capHtml(n, m) + '</div>';
        }
        if (t === 'link' && window.llMedia && window.llMedia.linkPlay(m)) {
            // A link that plays (10-21): its poster here; a tap plays it in
            // the page (onBandTap 'play'). Nothing loads from the provider first.
            var plm = m.link_meta || {}, pv = window.llMedia.linkProvider(m) || {};
            var pli = coverUrl(m) ? H.img(coverUrl(m)) : plm.image;
            return '<div class="mc-ph mc-pg-link" data-act="play" data-mid="' + m.id + '">'
                + (pli ? imgTag(pli, eager)
                             : '<div class="mc-pg-fill" style="background:linear-gradient(145deg,' + esc(pv.color || '#4338ca') + ',#111827);"></div>')
                + '<span class="mc-play" aria-hidden="true">' + esc(pv.glyph || '▶') + '</span>'
                + (pv.name ? '<span class="mc-pg-host">' + esc(pv.name) + '</span>' : '') + capHtml(n, m) + '</div>';
        }
        if (t === 'link') {
            var lm = m.link_meta || {}, url = m.link_url || m.url || '';
            var host = lm.hostname || url.replace(/^https?:\/\//, '').split('/')[0];
            return '<div class="mc-ph mc-pg-link" data-act="link" data-url="' + esc(url) + '"'
                + (lm.type === 'leelamaps_note' && lm.note_id ? ' data-note="' + esc(lm.note_id) + '"' : '') + '>'
                + (coverUrl(m) ? coverBg(m, eager) : lm.image ? imgTag(lm.image, eager) : '<div class="mc-pg-fill"></div>')
                + '<span class="mc-pg-host">🔗 ' + esc(host) + '</span>' + capHtml(n, m) + '</div>';
        }
        if (t === 'text') {
            var sp = specsOf(m), tcv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-text' + (tcv ? ' mc-pg-covered' : '') + '" data-act="full">' + tcv + '<div class="mc-pg-textin">'
                + (m.title ? '<div class="mc-pg-tt">' + esc(m.title) + '</div>' : '')
                // Its hotlinks stay live here (_llRichText); a tap on one stops at the link.
                + '<div class="mc-pg-tb">' + (window._llRichText ? window._llRichText(sp.body || '') : esc(sp.body || ''))
                + '</div></div>' + capHtml(n, m, true) + '</div>';
        }
        if (t === 'poll' || t === 'question') {
            var q = (specsOf(m).question || m.title || '').trim() || (t === 'question' ? 'Question' : 'Poll');
            var votes = (m.poll && m.poll.total_voters) || 0, qcv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-text' + (qcv ? ' mc-pg-covered' : '') + '" data-act="full">' + qcv
                + '<div class="mc-pg-center' + (qcv ? ' mc-pg-over' : '') + '">'
                + '<span class="mc-pg-icon">' + (t === 'question' ? '❓' : '📊') + '</span>'
                + '<span class="mc-pg-name">' + esc(q) + '</span>'
                + '<span class="mc-pg-sub">' + (votes ? votes + ' answered' : 'Tap to answer') + '</span></div></div>';
        }
        if (t === 'survey') {
            // A form: its name and size here; the tap opens the note on it,
            // where it is filled in.
            var sv = m.survey || {}, nq = (sv.questions || []).length, scv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-text' + (scv ? ' mc-pg-covered' : '') + '" data-act="full">' + scv
                + '<div class="mc-pg-center' + (scv ? ' mc-pg-over' : '') + '">'
                + '<span class="mc-pg-icon">📋</span>'
                + '<span class="mc-pg-name">' + esc(sv.title || m.title || 'Form') + '</span>'
                + '<span class="mc-pg-sub">' + (sv.response_count != null
                    ? sv.response_count + (sv.response_count === 1 ? ' response' : ' responses')
                    : (sv.responded && !sv.multiple ? '✓ Answered' : nq + (nq === 1 ? ' question' : ' questions') + ' · Tap to answer'))
                + '</span></div></div>';
        }
        if (t === 'object') {
            cap = window.llObjectCard ? window.llObjectCard(m, 'card') : esc(m.title || '');
            var ocv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-object' + (ocv ? ' mc-pg-covered' : '') + '" data-act="full">' + ocv + '<div class="mc-pg-objin">' + cap + '</div>' + capHtml(n, m, true) + '</div>';
        }
        if (t === 'booking') {
            // A service (10-19): its page books it — the members' sheet or
            // the guest's, whichever page this card is on (H.bookService).
            var bs = m.booking, bk = [];
            if (bs.duration_mins) bk.push(window.llBookLen ? window.llBookLen(bs.duration_mins) : bs.duration_mins + ' min');
            bk.push(bs.price ? (window.llBookMoney ? window.llBookMoney(bs.price, bs.currency) : '$' + bs.price) : 'Free');
            var bcv = coverBg(m, eager);
            return '<div class="mc-ph mc-pg-text mc-pg-bk' + (bcv ? ' mc-pg-covered' : '') + '" data-act="bk" data-st="' + (+bs.id) + '">' + bcv
                + '<div class="mc-pg-center' + (bcv ? ' mc-pg-over' : '') + '">'
                + '<span class="mc-pg-icon">📅</span>'
                + '<span class="mc-pg-name">' + esc(bs.title || m.title || 'Booking') + '</span>'
                + '<span class="mc-pg-sub">' + esc(bk.join(' · ')) + '</span>'
                + '<span class="mc-pg-btn">' + (n.is_owner ? 'Preview' : 'Book') + '</span></div></div>';
        }
        return '';
    }
    // A page's key for st.pageAt: its item's id, or 'dir:' and its folder's name.
    function pageKey(m, k) {
        if (m._gallery != null) return 'gal:' + m._gallery;
        return m._folder != null ? 'dir:' + m._folder : (m.id != null ? String(m.id) : 'k' + k);
    }
    // The band of a slide. Only the current slide can be inside a folder.
    // It opens on the page it was left on (st.pageAt); restorePage scrolls
    // there once it is in the document.
    function bandHtml(n, folder) {
        var items = itemsOf(n, folder);
        if (folder != null && !items.length) { folder = null; items = itemsOf(n, null); }
        var back = folder != null
            ? '<button type="button" class="mc-fback" data-act="back">‹ ' + esc(folderLabel(folder)) + '</button>' : '';
        if (!items.length) return null;
        var many = items.length > 1;
        var mem = n.id + '|' + (folder == null ? '' : folder);
        var start = Math.max(0, items.map(pageKey).indexOf(st.pageAt[mem]));
        return '<div class="mc-media' + (folder != null ? ' mc-in-folder' : '') + '">'
            + '<div class="mc-photos' + (many ? ' mc-many' : '') + '" data-mem="' + esc(mem) + '" data-start="' + start + '">'
            + items.map(function (m, k) {
                return pageHtml(n, m, k, start).replace(/^<div /, '<div data-pk="' + esc(pageKey(m, k)) + '" ');
            }).join('') + '</div>'
            + (many ? '<div class="mc-dots">' + items.map(function (_, k) { return '<i' + (k === start ? ' class="on"' : '') + '></i>'; }).join('') + '</div>'
                      + '<span class="mc-count">' + (start + 1) + '/' + items.length + '</span>' : '')
            + back + '</div>';
    }
    // The card's own price line: one priced item reads as its price, several
    // as "from" the lowest, and the note's booking or fundraiser after that.
    function priceOf(n) {
        var cash = [], loops = [];
        (n.media || []).forEach(function (m) {
            if (!m || locked(n, m) || m.auction) return;
            var pr = itemPrice(n, m);
            if (pr.soldOut) return;
            if (pr.cash) cash.push(pr.cash); else if (pr.loops) loops.push(pr.loops);
        });
        var lab = function (v) { return window._llPriceLabel ? window._llPriceLabel(v) : '$' + v; };
        if (cash.length) return (cash.length > 1 ? 'from ' : '') + lab(Math.min.apply(null, cash));
        if (loops.length) return (loops.length > 1 ? 'from ' : '') + '🔄 ' + Math.min.apply(null, loops);
        if (n.booking_price && Number(n.booking_price) > 0) return lab(Number(n.booking_price));
        if (n.donation_goal) return '🎗 Fundraiser';
        return '';
    }
    function eventLine(n) {
        var ev = nextEvent(n);
        if (!ev) return '';
        var d = ev.next_event_date || ev.event_date || '';
        var out = '';
        if (d) {
            var dt = new Date(d.slice(0, 10) + 'T12:00:00');
            if (!isNaN(dt)) {
                var today = new Date(); today.setHours(12, 0, 0, 0);
                var days = Math.round((dt - today) / 86400000);
                out = days === 0 ? 'Today' : days === 1 ? 'Tomorrow'
                    : dt.toLocaleDateString(window._llLocale || undefined, {weekday: 'short', month: 'short', day: 'numeric'});
            }
        }
        if (ev.event_time) out += (out ? ' · ' : '') + fmtTime(ev.event_time);
        return out ? '📅 ' + out : '';
    }
    function slideHtml(id, role) {
        if (isSpecial(id)) return specialHtml(id, role);
        if (id == null) {
            if (st.deck) return deckEndHtml(role);
            // 🧭 A ring past the view is on its way, or came back empty.
            var endMsg = (st.ctx && st.ctx.endMsg)
                || (routeStack() ? ['That’s every note along your route.', 'Zoom out to see more.'] : null)
                || (st.reaching ? ['Looking a little farther…', '']
                    : st.reachDone != null && st.reachDone === localAnchor(st.path[st.i])
                    ? ['That’s every note for miles around.', 'Zoom out or move the map to see more.']
                    : ['That’s every note in view.', 'Zoom out to see more.']);
            return '<div class="mc-slide mc-slide-end" data-role="' + role + '"><div class="mc-end-msg">'
                + esc(endMsg[0]) + '<br><span>' + esc(endMsg[1]) + '</span></div></div>';
        }
        var n = noteOf(id);
        if (!n) return '<div class="mc-slide mc-slide-end" data-role="' + role + '"></div>';
        var t = titleOf(n);
        var media = bandHtml(n, role === 'cur' ? st.folder : null);
        if (!media) {
            // No items: the same band, so every card is one shape, carrying the
            // note's own words after its title instead of a picture.
            var col = n.theme_color || n.marker_color || '';
            media = '<div class="mc-media mc-media-none"' + (col ? ' style="--mc-tint:' + esc(col) + '"' : '') + '>'
                + H.glyph(n, 40)
                + (t.rest ? '<div class="mc-excerpt" data-ll-raw dir="auto" data-tr="note:' + n.id + '" data-tr-field="text" data-tr-mode="rest">' + esc(t.rest) + '</div>' : '') + '</div>';
        }
        var meta = [];
        var glob = isGlobal(id), intr = isInteresting(id);
        var rn = (glob || intr) ? (remoteOf(id) || n) : n;
        var where = rn.area || n.area || n.place_name || '';
        // A global post says so first, and says where in words (never a
        // distance: a No-location one has no point to measure from).
        if (glob) meta.push('<span class="mc-global-tag">🌐 Global post</span>' + (where ? ' · ' + esc(where) : ''));
        // A ✨ pick from away says why, in the scorer's words, and where.
        else if (intr) {
            var why = String(rn.card_reason_text || 'worth a look');
            meta.push('<span class="mc-int-tag">✨ ' + esc(why.charAt(0).toUpperCase() + why.slice(1)) + '</span>'
                      + (where ? ' · ' + esc(where) : ''));
        } else {
            var dw = deckWhy(id) || st.why[id] || '';
            if (dw && !deckWhy(id)) meta.push('<span class="mc-int-tag">✨ '
                              + esc(dw.charAt(0).toUpperCase() + dw.slice(1)) + '</span>');
            else if (dw) meta.push('<span class="mc-int-tag">' + (st.deck.gear === 'picks' ? '✨ ' : '≈ ')
                              + esc(dw.charAt(0).toUpperCase() + dw.slice(1)) + '</span>');
            var here = (st.ctx && st.ctx.here) ? st.ctx.here() : H.here();
            var dk = here ? H.distLabel(km(here, n)) : '';
            // AR: which way to turn for it, written live by AR (_turnEl).
            if (st.ctx) dk = esc(dk) + '<span class="mc-turn"></span>';
            else dk = esc(dk);
            if (dk) meta.push(dk);
        }
        // 🧭 How to get there, in the line that says how far it is: the card
        // keeps its height, and the button sits by the distance it answers.
        if (!glob && !intr && !st.ctx) {
            var rb = routeBtnHtml(n);
            if (rb) meta.push(rb);
        }
        var evl = eventLine(n);
        if (evl) meta.push(esc(evl));
        var price = priceOf(n);
        var chips = '';
        if (price) chips += '<span class="mc-chip mc-price">' + esc(price) + '</span>';
        if (n.status && (n.status.label || n.status.emoji)) {
            chips += '<span class="mc-chip">' + esc((n.status.emoji ? n.status.emoji + ' ' : '') + (n.status.label || '')) + '</span>';
        }
        t.facts.forEach(function (f) { chips += '<span class="mc-chip">' + esc(f[0] + ': ' + f[1]) + '</span>'; });
        // 🧭 A locals note says so on its card (10-28) — to its author, who was
        // told nowhere once it was posted, and to a reader, so they know why it
        // opens for them here and not from home.
        if (n.locals_only) {
            var lr = H.distLabel(n.locals_radius_km || 5);
            chips += '<span class="mc-chip mc-locals" title="' + esc(window.llT('Only people within {r} of the pin can see it', {r: lr})) + '">'
                + esc(window.llT('🧭 Locals only · {r}', {r: lr})) + '</span>';
        }
        chips += qaChips(n);
        chips += seriesChip(n);
        // Your own note: how many people opened it this week (10-22).
        if (n.is_owner && n.opens_7d > 0) {
            meta.push(esc(n.opens_7d === 1 ? LT('👀 1 person this week') : LT('👀 {n} people this week', {n: n.opens_7d})));
        }
        var by = H.byline(n);
        ensureDetail(id);
        var ask = (glob || intr || st.ctx) ? '' : qaAskHtml(n, role);
        var acts = st.ctx ? '' : actsHtml(n);
        if (acts) media = media.replace(/^<div class="mc-media/, '<div class="mc-media mc-has-acts').replace(/<\/div>$/, acts + '</div>');
        return '<div class="mc-slide' + (glob ? ' mc-global' : intr ? ' mc-remote' : '') + '" data-role="' + role + '" data-id="' + id + '">' + media
            + '<div class="mc-info">' + infoInner(n, t, meta, chips, by, ask) + '</div></div>';
    }

    // A note card's directions button: only for a note with a place to go to,
    // on a page that gives directions.
    // During a route (owner, 10-27) it is "＋ Add stop" instead — or says the
    // note is already on the route, and offers to take it off.
    function routeBtnHtml(n) {
        if (!hasPlace(n)) return '';
        var r = R();
        if (r) {
            var s = r.stopState(n);
            if (s === 'dest') return '<span class="mc-dirbtn mc-dir-on">🏁 ' + esc(LT('Your destination')) + '</span>';
            if (s === 'stop') return '<button type="button" class="mc-dirbtn mc-dir-on" data-act="nunstop">✓ '
                + esc(LT('On your route · Remove')) + '</button>';
            if (s === 'full') return '<span class="mc-dirbtn mc-dir-off">' + esc(LT('Stop limit reached')) + '</span>';
            return '<button type="button" class="mc-dirbtn" data-act="nstop">＋ ' + esc(LT('Add stop')) + '</button>';
        }
        if (!H.dir || !H.dir.has()) return '';
        return '<button type="button" class="mc-dirbtn" data-act="ndir">'
            + (window.llI ? window.llI('north') : '') + ' ' + esc(LT('Directions')) + '</button>';
    }

    // One event in several places (10-23): each venue is a note of its own and
    // the list is the festival. Tapping opens that list — every place at once.
    function seriesChip(n) {
        var sr = n && n.series;
        if (!sr || !sr.token) return '';
        var lab = LT('🎪 Part of {name}', {name: sr.name || ''})
                + (sr.places > 1 ? ' · ' + LT('{n} places', {n: sr.places}) : '');
        return '<button type="button" class="mc-chip mc-series" data-act="series" data-tok="'
             + esc(sr.token) + '">' + esc(lab) + '</button>';
    }
    function infoInner(n, t, meta, chips, by, ask) {
        return '<div class="mc-title" data-ll-raw dir="auto" data-tr="note:' + n.id + '" data-tr-field="text" data-tr-mode="title">' + esc(t.title) + '</div>'
            + (meta.length ? '<div class="mc-meta">' + meta.join(' · ') + '</div>' : '')
            + rsvpHtml(n)
            + bookHtml(n)
            + (chips ? '<div class="mc-chips">' + chips + '</div>' : '')
            + (ask || '')
            + (by ? '<div class="mc-by">' + esc(by) + '</div>' : '')
            // Its words in the reader's language (static/i18n.js, 10-15).
            + (window.llTranslate ? window.llTranslate.link('note', n.id, n.lang) : '');
    }
    // ── ♥ 🔖 ↗ quick actions (owner, 11-21) ─────────────────────────────────
    // "Quick actions on the cards for liking/saving/sharing — more important
    // than the questions". They sit on the photo's bottom-right corner, as on
    // Zillow, so the card keeps its height and the ask row stays. Like is the
    // note's own upvote (author milestones and Loops come with it); Save and
    // Share are the page's sheets, the same ones the popup's buttons open.
    var HEART = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
    function actsHtml(n) {
        if (!n || n.id == null || isSpecial(n.id) || !H.noteAct) return '';
        var b = '';
        if (!n.is_owner && H.signedIn()) {
            var on = n.my_vote === 1;
            b += '<button type="button" class="mc-act mc-like' + (on ? ' on' : '') + '" data-act="like" aria-pressed="' + on + '"'
                + ' title="' + esc(LT('Like')) + '" aria-label="' + esc(LT('Like')) + '">' + HEART + '</button>';
        }
        if (H.signedIn() && H.noteAct.has('save')) b += '<button type="button" class="mc-act" data-act="nsave" title="' + esc(LT('Save'))
            + '" aria-label="' + esc(LT('Save')) + '">' + (window.llI ? window.llI('bookmark') : '🔖') + '</button>';
        if (H.noteAct.has('share')) b += '<button type="button" class="mc-act" data-act="share" title="' + esc(LT('Share'))
            + '" aria-label="' + esc(LT('Share')) + '">' + (window.llI ? window.llI('share') : '↗') + '</button>';
        return b ? '<div class="mc-acts">' + b + '</div>' : '';
    }
    // Optimistic: the heart fills now, and the server's answer (or a failure)
    // settles it. The note object is the map's own, so the popup agrees.
    function likeToggle(id, btn) {
        var n = noteOf(id);
        if (!n || n.is_owner || st.likeBusy[id]) return;
        var was = n.my_vote === 1 ? 1 : 0, want = was ? 0 : 1;
        var paint = function (v) {
            n.my_vote = v;
            document.querySelectorAll('#llMapCard .mc-slide[data-id="' + id + '"] .mc-like').forEach(function (el) {
                el.classList.toggle('on', v === 1); el.setAttribute('aria-pressed', String(v === 1));
            });
        };
        paint(want);
        if (btn && want && !reducedMotion()) { btn.classList.remove('mc-pop'); void btn.offsetWidth; btn.classList.add('mc-pop'); }
        st.likeBusy[id] = true;
        fetch('/api/note/' + id + '/vote', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({value: want})
        }).then(function (r) { return r.ok ? r.json() : Promise.reject(r); })
          .then(function (d) {
              paint(d && d.my_vote === 1 ? 1 : 0);
              if (d && d.score != null) n.vote_score = d.score;
          })
          .catch(function () { paint(was); if (window.showToast) window.showToast(LT('Couldn’t save that — try again')); })
          .then(function () { delete st.likeBusy[id]; });
    }

    // ── ✍️ one-tap asks (owner, 10-22) ──────────────────────────────────────
    // "People these days are used to reading maps but not writing on them":
    // the first write should cost one tap, on the card already in front of
    // you. One question, two answers, about the note itself — at most one
    // card in three asks, never your own note, never one you answered (the
    // same ll_q_answered list Browse's questions keep).
    function LT(s, v) { return window.llT ? window.llT(s, v) : s.replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? v[k] : m; }); }
    var ASKS = {
        still: {q: 'Still here?', a: [['still here', '✓ Still here'], ['gone', '✗ Gone']]},
        kids:  {q: 'Good for kids?', a: [['good for kids', '👍 Yes'], ['not for kids', '👎 No']]},
        cost:  {q: 'Free or paid?', a: [['free', '🎁 Free'], ['costs money', '💲 Paid']]}
    };
    var ASK_EVERY = 3, STILL_AFTER_DAYS = 14;
    function qaAnswered() {
        try { return new Set(JSON.parse(localStorage.getItem('ll_q_answered') || '[]')); } catch (e) { return new Set(); }
    }
    function qaMark(key) {
        try {
            var a = JSON.parse(localStorage.getItem('ll_q_answered') || '[]');
            a.unshift(key);
            localStorage.setItem('ll_q_answered', JSON.stringify(a.slice(0, 500)));
        } catch (e) {}
    }
    // Which question a note would ask: whether it is still there, for an
    // older note or an import (the map's imported places go stale quietly);
    // whether it suits kids, for an event; otherwise what it costs.
    function askKey(n) {
        var age = n.created_at ? (Date.now() - Date.parse(n.created_at)) / 864e5 : 0;
        if (n.is_feed || age > STILL_AFTER_DAYS) return 'still';
        if ((n.events || []).length || eventLine(n)) return 'kids';
        return 'cost';
    }
    function askEligible(n) {
        if (!n || n.id == null || !H.signedIn() || n.is_owner || !hasPlace(n)) return null;
        var key = askKey(n);
        return qaAnswered().has(n.id + ':' + key) ? null : key;
    }
    function planned(n) { return Object.prototype.hasOwnProperty.call(st.qaPlan, n.id); }
    // Paced by the notes you actually land on: an eligible card asks only
    // once ASK_EVERY - 1 others have been current without asking. Only the
    // current card spends the turn — side slides are redrawn on timers (and
    // even just after the card closes), and pacing by drawing let those
    // redraws use it up.
    function askFor(n) {
        if (!n || n.id == null) return null;
        if (planned(n)) return st.qaPlan[n.id];
        var k = askEligible(n);
        if (k && st.qaSince >= ASK_EVERY - 1) st.qaSince = 0;
        else { k = null; st.qaSince++; }
        st.qaPlan[n.id] = k;
        return k;
    }
    // What the next card WILL ask when a swipe makes it current, so it slides
    // in already drawn — without spending the turn.
    function askPeek(n) {
        if (planned(n)) return st.qaPlan[n.id];
        var k = askEligible(n);
        return (k && st.qaSince >= ASK_EVERY - 1) ? k : null;
    }
    function qaAskHtml(n, role) {
        var done = st.qaDone[n.id];
        if (done) return '<div class="mc-ask mc-ask-done">' + esc(done) + '</div>';
        // The current card decides (and spends the turn); the next one shows
        // what it will ask; the back slide only repeats what it already asked.
        var k = role === 'cur' ? askFor(n) : role === 'next' ? askPeek(n) : (planned(n) ? st.qaPlan[n.id] : null);
        var q = k && ASKS[k];
        if (!q) return '';
        return '<div class="mc-ask"><span class="mc-ask-q">' + esc(LT(q.q)) + '</span>'
            + q.a.map(function (a) {
                return '<button type="button" class="mc-rbtn mc-ask-a" data-act="qa" data-q="' + k + '" data-a="' + esc(a[0]) + '">'
                    + esc(LT(a[1])) + '</button>';
            }).join('') + '</div>';
    }
    function answerAsk(id, k, val) {
        var n = noteOf(id), q = ASKS[k];
        if (!n || !q) return;
        var label = (q.a.find(function (a) { return a[0] === val; }) || [val, val])[1];
        st.qaDone[id] = LT('Sending…');
        render();
        fetch('/api/note/' + id + '/answer', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({question_key: k, answers: [val]})
        }).then(function (r) { return r.json().then(function (d) { return {ok: r.ok, d: d}; }); })
          .then(function (res) {
              if (!res.ok) { st.qaDone[id] = (res.d && res.d.error) || LT('That didn’t go through'); render(); return; }
              qaMark(id + ':' + k);
              var tally = res.d.tally || {};
              var others = Math.max(0, (+tally[val] || 1) - 1);
              // The note carries the new tally too, so its chip shows at once.
              n.qa = n.qa || {}; n.qa[k] = tally;
              st.qaDone[id] = others === 1 ? LT('Thanks — you and 1 other said {a}', {a: label})
                  : others ? LT('Thanks — you and {n} others said {a}', {n: others, a: label})
                  : LT('Thanks — you’re the first to say {a}', {a: label});
              render();
          })
          .catch(function () { st.qaDone[id] = LT('That didn’t go through'); render(); });
    }
    // What people said, on the note's card: two or more, and the majority.
    function qaChips(n) {
        var qa = n && n.qa;
        if (!qa) return '';
        var out = '', c = function (s) { out += '<span class="mc-chip mc-qa">' + esc(s) + '</span>'; };
        var s = qa.still;
        if (s) {
            var yes = +s['still here'] || 0, no = +s.gone || 0;
            if (no >= 2 && no > yes) c(LT('⚠ Reported gone · {n}', {n: no}));
            else if (yes >= 1 && yes >= no) c(LT('✓ Still here · {n}', {n: yes}));
        }
        var maj = function (q, yesKey, noKey, label) {
            if (!q) return;
            var y = +q[yesKey] || 0, x = +q[noKey] || 0;
            if (y >= 2 && y > x) c(LT(label));
        };
        maj(qa.kids, 'good for kids', 'not for kids', '👶 Good for kids');
        maj(qa.cost, 'free', 'costs money', '🎁 Free');
        return out;
    }

    // ── the special cards' markup ───────────────────────────────────────────
    // Each is the same frame as a note card: a band, then the info strip.
    function specialHtml(id, role) {
        var k = kindOf(id), body = '';
        if (k === 'notif') body = notifHtml();
        else if (k === 'meet') body = meetHtml(st.spData[id]);
        else if (k === 'game') body = gameHtml(st.spData[id]);
        else if (k === 'ask') body = askHtml(+id.split(':')[2]);
        else if (k === 'place') body = placeHtml(id);
        else if (k === 'try') body = tryHtml(st.spData[id]);
        else if (k === 'prompt') body = promptHtml(st.spData[id]);
        else if (k === 'route') body = routeHtml();
        if (!body) return '<div class="mc-slide mc-slide-end" data-role="' + role + '"></div>';
        return '<div class="mc-slide mc-special mc-sp-' + k + '" data-role="' + role + '" data-id="' + esc(id) + '">' + body + '</div>';
    }
    function ago(iso) {
        var t = iso ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z') : NaN;
        if (isNaN(t)) return '';
        var s = Math.max(0, Math.round((Date.now() - t) / 1000));
        return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd';
    }
    function notifHtml() {
        var d = st.notif;
        if (!d || !d.items.length) return '';
        var icons = window._NOTIF_ICONS || {};
        var rows = d.items.map(function (it) {
            return '<button type="button" class="mc-nrow" data-act="notif" data-nid="' + (+it.id) + '"'
                + (it.note_id ? ' data-note="' + (+it.note_id) + '"' : '')
                + (it.link ? ' data-link="' + esc(it.link) + '"' : '') + '>'
                + '<span class="mc-nico">' + esc(icons[it.type] || '🔔') + '</span>'
                + '<span class="mc-ntxt">' + esc(it.title || it.body || '') + '</span>'
                + '<span class="mc-nago">' + esc(ago(it.created_at)) + '</span></button>';
        }).join('');
        return '<div class="mc-media mc-sp-band mc-nlist">' + rows + '</div>'
            + '<div class="mc-info"><div class="mc-title">🔔 ' + d.total + ' new</div>'
            + '<div class="mc-sp-acts"><button type="button" class="mc-rbtn" data-act="drawer">See all</button></div></div>';
    }
    // A Meet match: never a distance and never a lit pin — its place can be a
    // deliberately coarse ~2 km cell (approx).
    function meetHtml(m) {
        if (!m) return '';
        var name = String(m.username || '');
        var av = m.avatar ? '<img class="mc-sp-av" src="' + esc(m.avatar) + '" alt="">'
                          : '<div class="mc-sp-av mc-sp-av0">' + esc((name.charAt(0) || '?').toUpperCase()) + '</div>';
        var rel = m.relationship === 'friend' ? 'Your friend, open to meeting'
                : m.relationship === 'fof' ? 'A friend of a friend, open to meeting' : 'Open to meeting people nearby';
        var tags = (m.shared_tags || []).slice(0, 4).map(function (t) {
            return '<span class="mc-chip">' + esc(typeof t === 'string' ? t : (t && (t.name || t.tag)) || '') + '</span>';
        }).join('');
        var done = st.meetDone[m.user_id];
        return '<div class="mc-media mc-sp-band mc-sp-meetband">' + av + '</div>'
            + '<div class="mc-info"><div class="mc-title">🤝 @' + esc(name) + '</div>'
            + '<div class="mc-meta">' + esc(rel) + '</div>'
            + (tags ? '<div class="mc-chips"><span class="mc-sp-lead">You both like</span>' + tags + '</div>' : '')
            + (m.meet_note ? '<div class="mc-by">' + esc(m.meet_note) + '</div>' : '')
            + (done ? '<div class="mc-meta mc-sp-done">' + esc(done) + '</div>'
                    : '<div class="mc-rsvp"><button type="button" class="mc-rbtn" data-act="hi">👋 Say hi</button>'
                      + '<button type="button" class="mc-rbtn" data-act="profile">Profile</button>'
                      + '<button type="button" class="mc-rbtn" data-act="skip">Skip</button></div>')
            + '</div>';
    }
    function gameHtml(p) {
        var g = p && p.game;
        if (!g) return '';
        var qs = p.quests || [], prog = (p.progress && p.progress.quests) || [];
        var done = prog.filter(function (q) { return (q.approved || 0) > 0; }).length;
        var pct = qs.length ? Math.round(100 * Math.min(done, qs.length) / qs.length) : 0;
        var img = g.profile_image_url || g.background_image_url || '';
        return '<div class="mc-media mc-sp-band mc-sp-gameband" style="--mc-tint:' + esc(g.theme_color || 'var(--ll-brass)') + '">'
            + (img ? '<img class="mc-sp-img" src="' + esc(H.img(img)) + '" alt="">' : '<div class="mc-sp-big">' + esc(g.emoji || '🎮') + '</div>')
            + '</div>'
            + '<div class="mc-info"><div class="mc-title">' + esc((g.emoji || '🎮') + ' ' + (g.name || 'Your game')) + '</div>'
            + '<div class="mc-meta">' + qs.length + ' quest' + (qs.length === 1 ? '' : 's') + ' · ✓ ' + done + ' done</div>'
            + '<div class="mc-sp-bar"><i style="width:' + pct + '%"></i></div>'
            + '<div class="mc-by">Your game · tap to open it</div></div>';
    }
    // After a remote note with a place (owner, 10-08: "next cards are an ask
    // about whether to shift card stack to this new location").
    function askHtml(nid) {
        var n = noteOf(nid);
        if (!n) return '';
        var rn = remoteOf(nid) || n;
        var area = rn.area || n.area || n.place_name || '';
        return '<div class="mc-media mc-sp-band mc-sp-askband"><div class="mc-sp-big">📍</div>'
            + '<div class="mc-sp-head">Explore around ' + esc(area || 'there') + '?</div></div>'
            + '<div class="mc-info"><div class="mc-title" data-ll-raw dir="auto">' + esc(titleOf(n).title) + '</div>'
            + '<div class="mc-meta">The cards can move there with you.</div>'
            + '<div class="mc-rsvp"><button type="button" class="mc-rbtn mc-sp-go" data-act="shift">Show me around there</button>'
            + '<button type="button" class="mc-rbtn" data-act="stay">Keep going here</button></div></div>';
    }
    // 📍 A place you searched for (owner, 10-17: "selecting location by
    // searching the address … add it to the zillow-style cards instead"): the
    // same frame as a note's card, carrying what the place sheet carried —
    // its name, what kind of place it is, its address, how long it takes to
    // get there, and the three things you can do with it.
    function placeHtml(id) {
        var p = st.spData[id];
        if (!p) return '';
        var cat = p.cat || p.badge || '';
        // The sheet's own three, in its own words.
        var acts = '';
        if (H.place.has('dir')) acts += '<button type="button" class="mc-rbtn mc-sp-go" data-act="dir">'
            + (window.llI ? window.llI('north') : '') + ' ' + esc(llT('Get Directions')) + '</button>';
        if (H.place.has('post')) acts += '<button type="button" class="mc-rbtn" data-act="post">'
            + (window.llI ? window.llI('compose') : '') + ' ' + esc(llT('Post a note here')) + '</button>';
        if (H.place.has('save')) acts += '<button type="button" class="mc-rbtn" data-act="save">'
            + (window.llI ? window.llI('bookmark') : '') + ' ' + esc(llT('Save')) + '</button>';
        // The name sits in the info strip, where every card carries its name;
        // the band is the place's "picture" — its pin and what kind it is.
        return '<div class="mc-media mc-sp-band mc-sp-placeband"><div class="mc-sp-big">📍</div>'
            + (cat ? '<div class="mc-chip">' + esc(cat) + '</div>' : '')
            + '</div>'
            + '<div class="mc-info"><div class="mc-title" dir="auto">' + esc(p.title) + '</div>'
            + (p.address ? '<div class="mc-meta">' + esc(p.address) + '</div>' : '')
            + etaChips(p)
            + (acts ? '<div class="mc-rsvp">' + acts + '</div>' : '')
            + '<div class="mc-by">' + esc(deckLine(id) || llT('Searched location · swipe for the notes nearest it')) + '</div></div>';
    }
    // 🧭 The running route as a card (10-27): the page writes it (H.route),
    // the card frames it — the band is its "picture" (the ETA and the next
    // turn, or every step), the info strip what you can do with it.
    function routeHtml() {
        var r = R(), h = r && r.html({steps: st.rSteps, more: st.rMore});
        if (!h) return '';
        return '<div class="mc-media mc-sp-band mc-sp-routeband">' + h.band + '</div>'
            + '<div class="mc-info">' + h.info + '</div>';
    }
    // ✏️ A question about where you are (owner, 10-22: people read maps but
    // do not write on them). A blank composer asks "what?"; this asks one
    // thing anyone might know, and the answer opens as a ready-made note.
    function promptHtml(p) {
        if (!p) return '';
        if (p.done) return '<div class="mc-media mc-sp-band mc-sp-promptband"><div class="mc-sp-big">' + esc(p.emoji || '✏️') + '</div></div>'
            + '<div class="mc-info"><div class="mc-title">' + esc(LT(p.title)) + '</div>'
            + '<div class="mc-meta mc-sp-done">' + esc(LT(p.done)) + '</div></div>';
        return '<div class="mc-media mc-sp-band mc-sp-promptband"><div class="mc-sp-big">' + esc(p.emoji || '✏️') + '</div>'
            + '<div class="mc-chip">✏️ ' + esc(LT('Know this one?')) + '</div></div>'
            + '<div class="mc-info"><div class="mc-title">' + esc(LT(p.title)) + '</div>'
            + (p.text ? '<div class="mc-meta">' + esc(LT(p.text)) + '</div>' : '')
            + '<div class="mc-rsvp"><button type="button" class="mc-rbtn mc-sp-go" data-act="answer">'
            + esc(LT('Answer it on the map')) + ' →</button></div>'
            + '<div class="mc-by">' + esc(LT('It opens as a note, ready to fill in')) + ' · '
            + '<button type="button" class="mc-notry" data-act="later">' + esc(LT('Not now')) + '</button></div></div>';
    }
    // 🧭 A feature this person hasn't tried yet (owner, 10-18): what it is in
    // one line, and the button that starts it. A guest's row may need an
    // account (join): its button is the way in instead.
    function tryHtml(t) {
        if (!t) return '';
        var T = function (s) { return window.llT ? window.llT(s) : s; };
        if (t.info) return aboutHtml(t, T);
        // The way there, in words (owner, 10-19: "highlight the button/s it
        // takes to get to them"): Try it then plays it on the real buttons.
        var way = (!t.join && t.way && t.way.length) ? t.way : null;
        var route = way ? way.map(function (w) { return T(w.word || ''); }).filter(Boolean).join(' ▸ ') : '';
        var acts = t.done
            ? '<div class="mc-meta mc-sp-done">' + esc(T(t.done)) + '</div>'
            : '<div class="mc-rsvp"><button type="button" class="mc-rbtn mc-sp-go" data-act="try">'
              + esc(T(t.join ? 'Join to try' : 'Try it')) + ' →</button>'
              + (way ? '<button type="button" class="mc-rbtn" data-act="show">' + esc(T('Show me where')) + '</button>' : '')
              + '</div>';
        return '<div class="mc-media mc-sp-band mc-sp-tryband"><div class="mc-sp-big">' + esc(t.emoji || '🧭') + '</div>'
            + '<div class="mc-chip">🧭 ' + esc(T('Try this')) + '</div></div>'
            + '<div class="mc-info"><div class="mc-title">' + esc(T(t.title || '')) + '</div>'
            + (t.text ? '<div class="mc-meta">' + esc(T(t.text)) + '</div>' : '')
            + (route ? '<div class="mc-way">' + esc(route) + '</div>' : '')
            + acts
            + '<div class="mc-by">' + esc(T('New to you'))
            + (t.done ? '' : ' · <button type="button" class="mc-notry" data-act="notry">' + esc(T('Not this one')) + '</button>')
            + '</div></div>';
    }
    // ✨ The guest's version (owner, 10-28: "logged out, the cards are showing
    // tutorial tips for logged in users — instead, it should just give info
    // about the features"): what the feature is, no walkthrough. One button:
    // open it when a guest can (cta), else join. Nothing to dismiss — the
    // rotation brings the one shown longest ago.
    function aboutHtml(t, T) {
        var btn = t.join ? T('Join free') : (t.cta && t.act ? T(t.cta) : '');
        return '<div class="mc-media mc-sp-band mc-sp-tryband mc-sp-aboutband"><div class="mc-sp-big">' + esc(t.emoji || '✨') + '</div>'
            + '<div class="mc-chip">✨ ' + esc(T('On LeelaMaps')) + '</div></div>'
            + '<div class="mc-info"><div class="mc-title">' + esc(T(t.title || '')) + '</div>'
            + (t.text ? '<div class="mc-meta mc-about">' + esc(T(t.text)) + '</div>' : '')
            + (btn ? '<div class="mc-rsvp"><button type="button" class="mc-rbtn mc-sp-go" data-act="try">'
                     + esc(btn) + ' →</button></div>' : '')
            + '</div>';
    }
    function etaKey(p) { return Number(p.lat).toFixed(5) + ',' + Number(p.lng).toFixed(5); }
    function etaLabel(sec) {
        var s = Number(sec);
        if (!isFinite(s) || s < 0) return '—';
        var mins = Math.max(1, Math.round(s / 60));
        if (window._fmtDuration) return window._fmtDuration(mins);
        if (mins < 60) return mins + ' min';
        var h = Math.floor(mins / 60), m = mins % 60;
        return m ? (h + ' hr ' + m + ' min') : (h + ' hr');
    }
    // Walk / Bike / Drive, each with the time it takes. '…' until the answer
    // lands, '—' where that mode has no route; false in the cache means there
    // was nothing to measure (no origin, or you are standing on the place),
    // and then the row is not there at all.
    function etaChips(p) {
        var modes = window._PS_ETA_MODES || [];
        if (!modes.length) return '';
        etaFetch(p);
        var got = st.eta[etaKey(p)];
        if (got === false) return '';
        return '<div class="mc-eta">' + modes.map(function (m) {
            var v = got ? got[m.k] : undefined;
            var dur = v === undefined ? '…' : v === null ? '—' : etaLabel(v.dur);
            return '<button type="button" class="ps-eta-chip' + (v === null ? ' ps-eta-miss' : '') + '"'
                + ' data-act="eta" data-mode="' + esc(m.k) + '"' + (v == null ? ' disabled' : '') + '>'
                + (window.llI ? window.llI(m.icon) : '')
                + '<span class="ps-eta-label">' + esc(llT(m.label)) + '</span>'
                + '<span class="ps-eta-dur">' + esc(dur) + '</span></button>';
        }).join('') + '</div>';
    }
    function etaFetch(p) {
        var k = etaKey(p);
        if (st.eta[k] !== undefined) return;
        var got = {};
        var started = H.place.etas(p, function (mode, dur, dist) {
            got[mode] = (dur == null) ? null : {dur: dur, dist: dist};
            var cur = (st.open && !st.hidden) ? placeOf(st.path[st.i]) : null;
            if (cur && etaKey(cur) === k) refreshInfo();
        });
        st.eta[k] = started ? got : false;
    }

    // The next event's RSVP, right on the card (owner, 10-08: "let's ensure
    // that RSVP buttons also show up in the card"). The same call the agenda
    // uses (window._evRsvp: Going asks how many, Maybe, a second tap on your
    // answer withdraws it). The author sees the count; a guest sees nothing
    // to press — RSVP needs an account, as everywhere else.
    function nextEvent(n) {
        var src = H.agendaNote(n) || n;
        if (window._noteNextEvent) return window._noteNextEvent(src);
        var when = function (e) { return e.next_event_date || e.event_date || '9999'; };
        var live = (src.events || []).filter(function (e) { return !e.is_expired; });
        return live.sort(function (a, b) { return when(a).localeCompare(when(b)); })[0] || null;
    }
    function rsvpHtml(n) {
        var ev = nextEvent(n);
        if (!ev || ev.id == null || ev.is_expired) return '';
        // A guest (10-17) takes a seat without an account: a ticket where the
        // event sells them, an RSVP where it takes them.
        if (H.rsvpMode(n) === 'guest') {
            var sells = !!(ev.ticket_price || (ev.ticket_tiers && ev.ticket_tiers.length) || ev.ticket_mode === 'sliding')
                        && (ev.ticket_card || ev.ticket_request);
            if (!sells && !ev.event_rsvp_enabled) return '';
            var full = ev.seats_left === 0;
            var left = (ev.seats_left != null && ev.seats_left > 0 && ev.seats_left <= 10)
                ? '<span class="mc-rcount">' + ev.seats_left + ' left</span>' : '';
            return '<div class="mc-rsvp">' + (full ? '<span class="mc-rcount">Full</span>'
                : '<button type="button" class="mc-rbtn" onclick="event.stopPropagation();window.llMapCard._guestEvent(' + n.id + ')">'
                  + (sells ? '🎟 Get a ticket' : '🙋 I\'m going') + '</button>' + left) + '</div>';
        }
        if (!ev.event_rsvp_enabled) return '';
        var going = ev.rsvp_going || 0, maybe = ev.rsvp_maybe || 0, my = ev.my_rsvp_status || null;
        var showCount = ev.event_rsvp_show_count !== false || n.is_owner;
        var count = (showCount && (going || maybe))
            ? '<span class="mc-rcount">✅ ' + going + (maybe ? ' · 🤔 ' + maybe : '') + '</span>' : '';
        var mode = H.rsvpMode(n);
        if (mode === 'count') return count ? '<div class="mc-rsvp">' + count + '</div>' : '';
        // A guest: answering needs an account — the button says so and opens
        // the page's sign-up.
        if (mode === 'signin') {
            return '<div class="mc-rsvp"><button type="button" class="mc-rbtn"'
                + ' onclick="event.stopPropagation();window.llMapCard._signIn(\'rsvp\')">Sign up to RSVP</button>' + count + '</div>';
        }
        if (mode !== 'buttons') return '';
        var btn = function (status, label, onLabel) {
            var on = my === status;
            return '<button type="button" class="mc-rbtn' + (on ? ' on-' + status : '') + '"'
                + ' onclick="event.stopPropagation();window.llMapCard._rsvp(' + n.id + ',' + ev.id + ',\'' + (on ? '' : status) + '\')">'
                + (on ? onLabel : label) + '</button>';
        };
        return '<div class="mc-rsvp">' + btn('going', 'Going', '✓ Going') + btn('maybe', 'Maybe', '✓ Maybe') + count + '</div>';
    }
    // Book (owner, 10-16: "booking button should properly display in
    // Zillow-style cards"): one button, and a few words on what can be booked.
    function bookHtml(n) {
        var mode = H.bookMode(n);
        if (!mode) return '';
        var sts = H.bookServices(n) || [];
        var money = window.llBookMoney || function (p) { return p ? '$' + p : 'Free'; };
        var hint = '';
        if (sts.length === 1) {
            hint = sts[0].title + ' · ' + money(sts[0].price, sts[0].currency);
        } else if (sts.length > 1) {
            var pr = sts.map(function (s) { return +s.price || 0; }).filter(Boolean);
            hint = pr.length ? llT('{n} options · from {price}',
                                   {n: sts.length, price: money(Math.min.apply(null, pr), sts[0].currency)})
                             : llT('{n} options', {n: sts.length});
        }
        if (sts.some(function (s) { return s.location_mode && s.location_mode !== 'host'; })) {
            hint += (hint ? ' · ' : '') + llT('you pick where');
        }
        return '<div class="mc-book"><button type="button" class="mc-rbtn mc-bbtn"'
            + ' onclick="event.stopPropagation();window.llMapCard._book(' + (+n.id) + ')">📅 '
            + llT(mode === 'preview' ? 'Preview booking' : 'Book') + '</button>'
            + (hint ? '<span class="mc-bhint">' + esc(hint) + '</span>' : '') + '</div>';
    }
    // Send the answer, then redraw the card's info strip once the event's
    // status has moved (Going first asks how many, so this is not one await).
    function rsvp(noteId, eventId, status) {
        var n = noteOf(noteId), ev = n && nextEvent(n);
        if (!n || !ev) return;
        var was = ev.my_rsvp_status || null;
        H.rsvp(n, ev, status || null);
        var tries = 0;
        var t = setInterval(function () {
            var e2 = n && nextEvent(n);
            if ((e2 && (e2.my_rsvp_status || null) !== was) || ++tries > 75) {
                clearInterval(t);
                if (st.open && st.path[st.i] === noteId) refreshInfo();
            }
        }, 400);
    }
    // Redraw just the current card's info strip (the band keeps its page).
    function refreshInfo() {
        var cur = curSlide(), info = cur && cur.querySelector('.mc-info');
        var id = st.path[st.i];
        if (!info || (!isSpecial(id) && !noteOf(id))) return;
        var html = slideHtml(id, 'cur');
        var tmp = document.createElement('div');
        tmp.innerHTML = html;
        var fresh = tmp.querySelector('.mc-info');
        if (fresh) info.innerHTML = fresh.innerHTML;
        // Only its words changed: the next redraw rebuilds it (keeping its
        // media) rather than trusting the HTML it was drawn from.
        cur._mcHtml = null;
    }

    // ── DOM ─────────────────────────────────────────────────────────────────
    function build() {
        if (root) return;
        root = document.createElement('div');
        root.id = 'llMapCard';
        root.setAttribute('role', 'region');
        root.setAttribute('aria-label', 'Notes on the map');
        root.setAttribute('aria-hidden', 'true');
        root.setAttribute('data-ll-surface', 'sheets');   // themed with the note sheet
        root.innerHTML = '<div class="mc-grab" aria-hidden="true"></div>'
            + '<button type="button" class="mc-x" aria-label="Close">✕</button>'
            + '<div class="mc-gears" role="tablist" aria-label="What to swipe through" hidden></div>'
            + '<button type="button" class="mc-routepill" hidden></button>'
            + '<div class="mc-track"></div>';
        document.body.appendChild(root);
        track = root.querySelector('.mc-track');
        root.querySelector('.mc-x').addEventListener('click', function (e) { e.stopPropagation(); close(); });
        root.querySelector('.mc-routepill').addEventListener('click', function (e) { e.stopPropagation(); openRoute(); });
        root.querySelector('.mc-gears').addEventListener('click', function (e) {
            var b = e.target.closest('[data-gear]');
            if (!b) return;
            e.stopPropagation();
            shiftGear(b.getAttribute('data-gear'));
        });
        // A settled swipe moves the path. scrollend where there is one; a quiet
        // spell of scroll events where there is not.
        if ('onscrollend' in window) {
            track.addEventListener('scrollend', function () { if (!st.recentring) settle(); });
        }
        track.addEventListener('scroll', function () {
            st.lastScroll = Date.now();
            if (st.recentring) return;
            clearTimeout(st.settleT);
            st.settleT = setTimeout(settle, 'onscrollend' in window ? 400 : 140);
        }, {passive: true});
        track.addEventListener('click', onTap);
        bindSwipeDown();
    }
    // ── what has loaded stays loaded ────────────────────────────────────────
    // (owner, 10-28: "media loading of next notes is slow, and resets/reloads
    // on many cues"). Every redraw used to rebuild the slides from HTML: a
    // photo half-way down the wire started over, one already showing blinked
    // out and back, and a recording playing stopped. Redraws come often — a
    // swipe, a special or a ring landing, the side checks after each glide —
    // so now a slide whose HTML has not changed is left exactly as it is, and
    // a rebuilt one takes over the old one's image/video/audio elements that
    // show the same address.
    var KEEP = 'img[src],video[src],audio[src]';
    function mediaPool(roots) {
        var pool = {};
        roots.forEach(function (r) {
            if (!r) return;
            r.querySelectorAll(KEEP).forEach(function (el) {
                var k = el.tagName + ' ' + el.getAttribute('src');
                (pool[k] = pool[k] || []).push(el);
            });
        });
        return pool;
    }
    function slideNode(html, pool) {
        var tmp = document.createElement('div');
        tmp.innerHTML = html;
        var el = tmp.firstChild;
        if (!el) return null;
        el.querySelectorAll(KEEP).forEach(function (fresh) {
            var list = pool[fresh.tagName + ' ' + fresh.getAttribute('src')];
            var old = list && list.shift();
            if (old && fresh.parentNode) fresh.parentNode.replaceChild(old, fresh);
        });
        el._mcHtml = html;
        return el;
    }
    // Lay the given roles down: a slide that would come out the same stays;
    // the rest are rebuilt from the media of the ones being replaced (any of
    // them: after a swipe the old next is the new current). Roles left out
    // are not touched. Returns the slides it built.
    function placeSlides(want) {
        var olds = {};
        track.querySelectorAll('.mc-slide').forEach(function (el) { olds[el.getAttribute('data-role')] = el; });
        var empty = !Object.keys(olds).length;
        var htmls = want.map(function (w) { return slideHtml(w[0], w[1]); });
        var redo = want.map(function (w, k) { var o = olds[w[1]]; return empty || !!(o && o._mcHtml !== htmls[k]); });
        var pool = mediaPool(want.filter(function (w, k) { return redo[k]; }).map(function (w) { return olds[w[1]]; }));
        var made = [];
        want.forEach(function (w, k) {
            if (!redo[k]) return;
            var fresh = slideNode(htmls[k], pool);
            if (!fresh) return;
            var old = olds[w[1]];
            if (old && old.parentNode === track) track.replaceChild(fresh, old);
            else track.appendChild(fresh);          // the first render: in role order
            made.push(fresh);
        });
        return made;
    }
    // The photo one card past each side is fetched before you swipe to it,
    // so the next card's band arrives already in the browser. The same
    // address the slide will ask for (bandHtml's start page), kept referenced
    // until it lands.
    var WARM_CAP = 16;
    function warmAhead(nb) {
        var ids = [];
        var cur = st.path[st.i], nx = nb.next, pv = nb.prev;
        if (nx != null && !isSpecial(nx)) {
            ids.push(nx);
            var beyond = (st.i + 2 < st.path.length) ? st.path[st.i + 2] : nearestUnseen(nx, nx, 1);
            if (beyond != null && beyond !== cur) ids.push(beyond);
        }
        if (pv != null && !isSpecial(pv)) ids.push(pv);
        st.warm = st.warm || {};
        ids.forEach(function (id) {
            if (isSpecial(id)) return;
            var n = noteOf(id);
            if (!n) return;
            var band = '';
            try { band = bandHtml(n, null) || ''; } catch (e) { return; }
            var re = /<img src="([^"]+)"[^>]*loading="eager"/g, m;
            while ((m = re.exec(band))) {
                var url = m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
                              .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
                if (st.warm[url]) continue;
                var keys = Object.keys(st.warm);
                if (keys.length >= WARM_CAP) delete st.warm[keys[0]];
                var im = new Image();
                im.decoding = 'async';
                im.src = url;
                st.warm[url] = im;
            }
        });
    }

    function render() {
        maybeReach();
        var nb = neighbours();
        var made = placeSlides([[nb.prev, 'prev'], [st.path[st.i], 'cur'], [nb.next, 'next']]);
        warmAhead(nb);
        syncRoutePill();
        syncGears();
        // The route card says the next turn itself: the banner over the map
        // would say it twice (hud.css).
        document.body.classList.toggle('mc-route-cur', st.path[st.i] === ROUTE);
        made.forEach(function (sl) {
            var strip = sl.querySelector('.mc-photos.mc-many');
            if (strip) bindPhotoDots(strip);
        });
        track.querySelectorAll('.mc-photos.mc-many').forEach(restorePage);
        if (window.llMedia) window.llMedia.autoplayWatch(track);
        recentre();
    }
    // Only the slides either side: the current one keeps its place in its
    // photos. Slides are all one width, so the track's offset still holds.
    function renderSides() {
        if (!track) return;
        maybeReach();
        var nb = neighbours();
        if (!track.querySelector('.mc-slide[data-role="cur"]')) return;
        placeSlides([[nb.prev, 'prev'], [nb.next, 'next']]).forEach(function (fresh) {
            var strip = fresh.querySelector('.mc-photos.mc-many');
            if (strip) { bindPhotoDots(strip); restorePage(strip); }
            if (window.llMedia) window.llMedia.autoplayWatch(fresh);
        });
        warmAhead(nb);
    }
    function curSlide() { return track ? track.querySelector('.mc-slide[data-role="cur"]') : null; }
    // The note ids the side slides show now (null for an end slide).
    function sidesShown() {
        var get = function (role) {
            var el = track && track.querySelector('.mc-slide[data-role="' + role + '"]');
            return pid(el && el.getAttribute('data-id'));
        };
        return {prev: get('prev'), next: get('next')};
    }
    function recentre() {
        var cur = curSlide();
        if (!cur) return;
        st.recentring = true;
        track.style.scrollSnapType = 'none';
        track.scrollLeft = cur.offsetLeft - (track.clientWidth - cur.offsetWidth) / 2;
        // Two frames: the jump must land before snapping and listening resume.
        requestAnimationFrame(function () { requestAnimationFrame(function () {
            track.style.scrollSnapType = '';
            st.recentring = false;
        }); });
    }
    function bindPhotoDots(strip) {
        var media = strip.parentNode;
        var dots = media.querySelectorAll('.mc-dots i'), count = media.querySelector('.mc-count');
        strip.addEventListener('scroll', function () {
            var k = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
            dots.forEach(function (d, j) { d.classList.toggle('on', j === k); });
            if (count) count.textContent = (k + 1) + '/' + dots.length;
            var pg = strip.children[k];
            if (pg && pg.getAttribute('data-pk')) st.pageAt[strip.getAttribute('data-mem')] = pg.getAttribute('data-pk');
        }, {passive: true});
    }
    // Back to the page the band was left on (bandHtml's data-start). A band
    // not laid out yet (the card hidden) stays put and records nothing.
    function restorePage(strip) {
        var pg = strip.children[+strip.getAttribute('data-start') || 0];
        if (pg && pg.offsetLeft) strip.scrollLeft = pg.offsetLeft;
    }

    // Which slide is in the middle once the track stops.
    function settle() {
        if (!st.open || !track) return;
        var mid = track.scrollLeft + track.clientWidth / 2, best = null, bd = Infinity;
        track.querySelectorAll('.mc-slide').forEach(function (s) {
            var c = s.offsetLeft + s.offsetWidth / 2, d = Math.abs(c - mid);
            if (d < bd) { bd = d; best = s; }
        });
        if (!best) return;
        var role = best.getAttribute('data-role');
        if (role === 'cur') return;
        var id = best.getAttribute('data-id');
        if (!id) { recentreSmooth(); return; }          // the end of what's in view
        step(role === 'next' ? 1 : -1, pid(id));
    }
    function recentreSmooth() {
        var cur = curSlide();
        if (!cur) return;
        track.scrollTo({left: cur.offsetLeft - (track.clientWidth - cur.offsetWidth) / 2,
                        behavior: reducedMotion() ? 'auto' : 'smooth'});
    }
    function step(dir, id) {
        st.folder = null;
        // A note from a ring past the view: kept with the shown ones, so
        // swiping back finds it after a fresh start drops the rings.
        if (st.far[id] && !st.seen[id]) st.seen[id] = st.far[id];
        if (dir > 0) {
            if (st.i < st.path.length - 1) st.i++;
            else { st.path.push(id); st.i = st.path.length - 1; dealt(id); }
        } else {
            if (st.i > 0) st.i--;
            else { st.path.unshift(id); st.i = 0; }
        }
        render();
        follow(true);
        announce('swipe');
    }
    // Pages that lay things out around the card (the phone's search list,
    // 10-27) hear when it moves: 'swipe' (a new card was brought in), 'open',
    // 'close'.
    function announce(why) {
        try { window.dispatchEvent(new CustomEvent('llmapcard:change', {detail: {why: why}})); } catch (e) {}
    }

    // ── the map follows ─────────────────────────────────────────────────────
    function headerBottom() {
        var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ll-under-header'));
        v = isFinite(v) && v > 0 ? v : 72;
        // 🔎 The phone's search list (and its grab strip) hangs under the
        // header (10-27): a card's pin is aimed below it, not behind it.
        if (document.body.classList.contains('sr-sheet')) {
            var g = document.getElementById('srGrab');
            var r = g && !g.hidden ? g.getBoundingClientRect() : null;
            if (r && isFinite(r.bottom) && r.bottom > v) v = r.bottom;
        }
        return v;
    }
    function moveMs(n) {
        if (reducedMotion()) return 0;
        try {
            var m = window.map, a = m.project(m.getCenter()), b = m.project([n.lng, n.lat]);
            var px = Math.hypot(b.x - a.x, b.y - a.y);
            return isFinite(px) ? Math.round(Math.min(1000, Math.max(450, 350 + px * 0.6))) : 800;
        } catch (e) { return 700; }
    }
    // The band of map the card is not covering: what every camera move of the
    // card's aims inside. Padding is stated, never inherited (docs/map-camera.md).
    function cardPad() {
        var cardTop = root.getBoundingClientRect().top;
        return {top: headerBottom(), right: 0, bottom: Math.max(0, window.innerHeight - cardTop) + 12, left: 0};
    }
    function mark(id) {
        if (st.ctx) return;               // AR lights its own pin (ctx.follow)
        var el = id == null ? null : markerEl(id);
        if (st.markedEl && st.markedEl !== el) H.markOpen(st.markedEl, false);
        st.markedEl = el;
        if (el) H.markOpen(el, true);
    }
    // always: a swipe always centres the new note. The opening tap only moves
    // the map when the pin would sit under the card or the header.
    function follow(always) {
        // A queued follow (the frame after open, a sheet closing) can land
        // after the card stepped aside for the editor: it must not write
        // padding for a card that is not there.
        if (!st.open || st.hidden || !root) return;
        var id = st.path[st.i], n = noteOf(id), map = window.map;
        // AR: the camera is where you point it — following is lighting the pin.
        if (st.ctx) { if (st.ctx.follow) try { st.ctx.follow(id); } catch (e) {} return; }
        // 📍 A searched place: its own temporary pin is the thing to see, so
        // the map lifts that point clear of the card. No pin of the map's
        // lights up — the place is not a note.
        var pl = placeOf(id);
        try { H.place.light(pl); } catch (e) {}
        if (pl && map) { mark(null); followPlace(pl, always); return; }
        if (id === ROUTE) { followRoute(always); return; }
        // A note along the route: Orient would drag the camera straight back
        // to your dot, so it waits while you look (back on the route card, or
        // closing, brings it back).
        if (routeStack() && isLocal(id) && !st.navSuspended) {
            try { st.navSuspended = H.navSuspend(); } catch (e) {}
        }
        if (!n || !map) return;
        // A global post's pin is far away (or it has none): the map stays where
        // you are, and no pin here lights up for it.
        if (!isLocal(id)) { mark(null); return; }
        mark(id);
        var pad = cardPad();
        var cardTop = window.innerHeight - pad.bottom + 12;
        var z = H.unclusterZoom(id);
        if (!always && z == null) {
            try {
                var p = map.project([n.lng, n.lat]);
                if (p.y > pad.top + 24 && p.y < cardTop - 36 && p.x > 24 && p.x < window.innerWidth - 24) return;
            } catch (e) {}
        }
        st.padded = true;
        st.padBottom = pad.bottom;
        var opts = {lat: n.lat, lng: n.lng, open: false, offset: [0, 0], padding: pad, duration: moveMs(n)};
        if (z != null) opts.zoom = z;
        H.focus(id, opts);
    }
    // 🧭 The route card: the whole line framed in the strip above the card
    // (your own dot, once under way). Orient running keeps the camera on you,
    // so it only needs to know where the card is: the padding.
    function followRoute(always) {
        var map = window.map, r = R();
        mark(null);
        if (!map || !r) return;
        if (st.navSuspended) {
            st.navSuspended = false;
            try { H.navResume(); } catch (e) {}
        }
        var pad = cardPad();
        st.padded = true;
        st.padBottom = pad.bottom;
        if (window._navModeActive) {
            try { map.setPadding(pad); } catch (e) {}
            return;
        }
        if (always) r.fit(pad);
    }
    // A place has no note to focus, so this is the camera move itself. A
    // search pick has usually just started its own flyTo down to the place
    // and an easeTo cancels a flyTo mid-air (the long-standing "panned but
    // never zoomed"), so this waits out a trip in progress.
    function followPlace(p, always) {
        var map = window.map;
        if (!map) return;
        var go = function () {
            if (!st.open || st.hidden || !root) return;
            var pad = cardPad();
            // Already clear of the card and the header: leave the camera be,
            // and write no padding (the same as a pin tap on a pin in view).
            if (!always) {
                try {
                    var q = map.project([p.lng, p.lat]);
                    if (q.y > pad.top + 24 && q.y < window.innerHeight - pad.bottom - 24
                        && q.x > 24 && q.x < window.innerWidth - 24) return;
                } catch (e) {}
            }
            st.padded = true;
            st.padBottom = pad.bottom;
            var to = {center: [p.lng, p.lat], offset: [0, 0], padding: pad, duration: 400};
            // A result across town, swiped to from a city-wide view: close
            // enough in to see which place it is, the zoom its search gave it.
            try { if (st.deck && p.zoom && map.getZoom() < p.zoom - 3) { to.zoom = Math.min(p.zoom, 16); to.duration = 700; } } catch (e) {}
            try { map.easeTo(to); } catch (e) {}
        };
        if (map.isMoving && map.isMoving()) map.once('moveend', go);
        else go();
    }

    // ── open / close ────────────────────────────────────────────────────────
    function blocked(mode) {
        var b = document.body.classList;
        return b.contains('fs-browsing') || b.contains('fly-on') || (mode !== 'ar' && b.contains('ar-on'))
            || b.contains('nm-composer') || H.busy();
    }
    // Something else owns the screen: the editor (owner, 10-08: "edit note
    // opens behind the zillow-style cards"), the reader, the place sheet, the
    // day planner, Browse. Each of them sits below the card's z-index, so the
    // card must not come back over them.
    function screenTaken() {
        if (blocked(st.ctx && st.ctx.mode)) return true;
        if (document.getElementById('noteReader')) return true;
        var ps = document.getElementById('placeSheet');
        if (ps && ps.style.display !== 'none' && ps.offsetParent !== null) return true;
        var dp = document.getElementById('dpPanel');
        if (dp && dp.classList.contains('dp-open')) return true;
        // The directions sheet (start, stops, which app) sits under the card's
        // z-index too.
        var ds = document.getElementById('directionsSheet');
        if (ds && ds.style.display !== 'none' && ds.offsetParent !== null) return true;
        return false;
    }
    // May the card open at all right now: switched on, a phone, no other mode.
    // allowedIn('ar'): the same, from inside AR (the card is AR's opener too).
    function allowed(mode) {
        // The pin-sheet test says no while AR is on (AR has no pin sheet), so
        // AR asks the plain phone question.
        var phone = (mode === 'ar' && window._llIsPhone) ? !!window._llIsPhone() : H.isPhone();
        if (!H.featureOn(FEATURE) || !phone) return false;
        if (mode === 'ar' && !document.body.classList.contains('ar-on')) return false;
        return !blocked(mode);
    }
    // Does this open belong to the card? On a phone, EVERY way a note opens —
    // a pin, a search result, History, a list, a notification, a link, a note
    // just posted — shows the card first (owner, 10-08: "let's go through all
    // the ways that notes can be opened and generally open the preview
    // slider"). The full note opens only when it was asked for:
    //  - window._llFullNote = {id, at}: the card's own tap, an event link (it
    //    lands on the event inside the full note's agenda), a desktop popup
    //    carried into phone mode;
    //  - the full note of this very note is showing, or just closed: that is a
    //    refresh while reading it (vote, RSVP, edit), not a new open.
    function wants(marker) {
        var why = function (w) { st.why = {id: marker && marker.noteId, why: w, at: Date.now()}; return w === 'card'; };
        if (!marker || marker.noteId == null) return why('no marker');
        if (!allowed()) return why('not allowed');
        var id = marker.noteId;
        var f = window._llFullNote;
        if (f && f.id === id && Date.now() - f.at < FULL_FRESH_MS) return why('full asked');
        var sm = window._notePinSheetOpen && window._notePinSheetMarker;
        if (sm && sm.noteId === id) return why('reading it');
        var c = window._llSheetClosed;
        if (c && c.id === id && Date.now() - c.at < SHEET_REOPEN_MS) return why('just closed');
        return why(noteOf(id) ? 'card' : 'no note');
    }
    // ctx (optional): an opener that is not the map — AR (10-09). Members:
    //   mode: 'ar'                       the card lives inside that mode
    //   nextFrom(fromId, seen, dir)      the next note (dir 1) / the back one (-1)
    //   follow(id)                       what showing a note does (no camera move)
    //   here()                           {lat, lng} distances are measured from
    //   openFull(id)                     the whole note
    //   onClose()                        the card went away
    //   endMsg: [line, hint]             the last slide's words
    // Anything left out is the map's own behaviour.
    function open(id, ctx, deck, fresh) {
        ctx = ctx || null;
        deck = deck || null;
        // 🔎 A result's pin or row while another mode is showing: back to the
        // results, on that one.
        if (!deck && !ctx && !fresh && st.open && !st.hidden && st.decks.results
            && (!st.deck || st.deck.gear !== 'results') && st.decks.results.ids.indexOf(id) !== -1) {
            deck = st.decks.results; fresh = true;
        }
        // A kept deck's far results may have left the map since: its own
        // copies stand in, so its first card can be found.
        if (deck && deck.notes) Object.keys(deck.notes).forEach(function (k) {
            if (!noteOf(+k)) st.seen[k] = deck.notes[k];
        });
        // An AR note may not be one the map has loaded: ctx.note supplies it.
        if (ctx && ctx.note && !noteOf(id)) { var cn = ctx.note(id); if (cn) st.seen[id] = cn; }
        // A card the stack opens ON rather than deals: a searched place
        // (openPlace registered its data before calling). Everything else
        // starts on a note, and without one there is nothing to show.
        var sp = isSpecial(id) ? (st.spData[id] || (deck && deck.sp[id]) || null) : null;
        var n = noteOf(id);
        if (!n && !sp) return false;
        // 🔎 A result of the open deck — its pin tapped, its row picked: the
        // deck moves to it rather than starting over around it.
        if (!fresh && !deck && !ctx && st.open && !st.hidden && st.deck && st.deck.ids.indexOf(id) !== -1) return deckGo(id);
        // A delayed opener still hunting for some other note (a search pick,
        // a notification) stands down: _openNoteMarkerWhenReady checks this.
        window._noteFocusToken = (window._noteFocusToken || 0) + 1;
        // Its own pin tapped again: the card is already showing it.
        if (!fresh && !deck && st.open && !st.hidden && st.path[st.i] === id && st.ctx === ctx) return true;
        // Switching between the map's card and AR's starts over cleanly.
        if (st.open && (!!st.ctx) !== (!!ctx)) close();
        build();
        if (!ctx) try { H.beforeOpen(); } catch (e) {}
        // The route card works with Orient (it keeps your dot above the card),
        // so opening on it parks nothing.
        if (!st.open && !ctx && id !== ROUTE) {
            try { st.navSuspended = H.navSuspend(); } catch (e) {}
        }
        try { st.bounds = window.map.getBounds(); } catch (e) { st.bounds = null; }
        resetReach();
        var keep = st.seen[id];
        st.seen = {}; if (keep) st.seen[id] = keep;
        if (deck) Object.keys(deck.notes).forEach(function (k) { st.seen[k] = deck.notes[k]; });
        st.ctx = ctx;
        st.deck = deck;
        st.gear = deck ? (deck.gear || 'results') : 'near';
        if (deck) st.decks[st.gear] = deck;
        root.classList.toggle('mc-ar', !!ctx);
        root.classList.toggle('mc-deck', !!deck);
        noteOf(id); st.folder = null;
        st.path = [];
        // AR deals no global posts and no picks from away (kept for the map).
        // Nor does a deck: every card of it is a result, and each is here.
        if (ctx || deck) { st.gIds = {}; st.iIds = {}; }
        else { adoptGlobals(st.globals); adoptInteresting(st.ints); }
        // The pin that was tapped is here, whatever list it is also on.
        delete st.iIds[id]; delete st.gIds[id];
        st.notifDealt = false; st.rot = 0; st.spData = {}; st.shifting = false;
        if (deck) Object.keys(deck.sp).forEach(function (k) { st.spData[k] = deck.sp[k]; });
        if (sp) {
            st.spData[id] = sp;
            // The map is still flying to the place: the view the stack deals
            // from is where it lands, not that view added to this one. A
            // deck deals from its results, wherever the map is.
            st.shifting = !deck;
        }
        fetchSpecials();
        st.path = [id]; st.i = 0; st.open = true; st.hidden = false; st.aside = false;
        root.classList.add('mc-open');
        root.style.transform = '';
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('mapcard-on');
        render();
        mark(sp ? null : id);
        // The card's height is known only once it is laid out.
        requestAnimationFrame(function () { follow(false); });
        watchScreen();
        // Mark the note read the way a pin tap always has (the marker's own
        // click handler ran already; this covers the sheet-side bookkeeping).
        if (!sp) try { H.seen(id); } catch (e) {}
        // Opened under a panel (the landing pick lands seconds after load,
        // when a menu panel may already be up): it waits aside until it closes.
        watchPanels();
        checkAside();
        announce('open');
        return true;
    }
    // 🧭 Bring the route card to the top (owner, 10-27: "'see directions' …
    // to bring directions card to the present top"). In a stack already open
    // it is a jump — to the route card if it is in the path, else it is put
    // in front of the current card, so swiping on returns to that note.
    // Otherwise the stack opens on it.
    function openRoute() {
        if (!R() || !allowed()) return false;
        st.spData[ROUTE] = {route: 1};
        if (st.open && !st.hidden && !st.ctx && !st.deck) {
            var k = st.path.indexOf(ROUTE);
            if (k !== -1) st.i = k;
            else st.path.splice(st.i, 0, ROUTE);
            st.folder = null;
            render();
            follow(true);
            announce('swipe');
            return true;
        }
        return open(ROUTE);
    }
    // The route moved on (an ETA tick): only its live figures, in place — a
    // whole redraw would scroll the step list back to the top every second.
    function routeTick() {
        var r = R();
        if (!st.open || st.hidden || !track || !r) return;
        if (st.path[st.i] === ROUTE) { var c = curSlide(); if (c) r.patch(c); }
        syncRoutePill();
    }
    // The route was redrawn (a reroute, a mode, a stop, its events): the
    // route card again, and the note cards' Add stop / On your route.
    function routeChanged(refit) {
        if (!st.open || st.hidden || !track) return;
        if (!R()) { routeGone(); return; }
        if (st.path[st.i] === ROUTE) {
            if (Date.now() - st.lastScroll > 700) render();
            if (refit) follow(true);
        } else {
            refreshInfo();
            renderSides();
        }
        syncRoutePill();
    }
    // The route ended (Exit): its card goes — and with it the stack, when it
    // was the card showing.
    function routeGone() {
        st.rSteps = st.rMore = false;
        if (!st.open) return;
        var k = st.path.indexOf(ROUTE);
        if (k === -1) { if (!st.hidden) { refreshInfo(); renderSides(); syncRoutePill(); } return; }
        if (k === st.i) { close(); return; }
        st.path.splice(k, 1);
        if (k < st.i) st.i--;
        if (!st.hidden) { render(); syncRoutePill(); }
    }
    // "12 min · See directions" over any card but the route's own.
    function syncRoutePill() {
        var el = root && root.querySelector('.mc-routepill');
        if (!el) return;
        var r = R(), show = !!r && st.open && !st.ctx && st.path[st.i] !== ROUTE;
        el.hidden = !show;
        if (show) el.textContent = '🧭 ' + r.pill();
    }
    // Open the stack on a searched place (index.html's _showPlace). Keyed by
    // its point, so the same place tapped again is the card already showing.
    function placeData(p) {
        return {
            lat: Number(p.lat), lng: Number(p.lng),
            title: String(p.title || 'Place'),
            address: String(p.address || ''),
            cat: String(p.cat || p.badge || ''),
            placeType: String(p.placeType || ''),
            badge: String(p.badge || ''),
            mbId: String(p.mbId || p.id || ''),
            zoom: isFinite(+p.zoom) && +p.zoom > 0 ? +p.zoom : null
        };
    }
    function openPlace(p) {
        if (!p || p.lat == null || p.lng == null || !allowed()) return false;
        var id = placeId(p);
        st.spData[id] = placeData(p);
        return open(id);
    }
    // 🔎 Open the stack on a search's results (index.html's _openSearchDeck):
    // entries are {note: id[, data: the note]} and {place: {lat, lng, title,
    // …}}, in the list's order. data is a note the map has not loaded (the
    // page fetched it); a note with neither is left out. Opening again always
    // starts the deck over, on its first result.
    function openDeck(entries, opts) {
        if (!entries || !entries.length || !allowed()) return false;
        opts = opts || {};
        var sp = {}, ids = [], notes = {};
        entries.forEach(function (e) {
            if (!e) return;
            if (e.place && e.place.lat != null && e.place.lng != null
                && isFinite(+e.place.lat) && isFinite(+e.place.lng)) {
                var pd = placeData(e.place), k = placeId(pd);
                if (!sp[k]) { sp[k] = pd; ids.push(k); }
            } else if (e.note != null && ids.indexOf(+e.note) === -1) {
                // Held by the deck: swiping to a far result moves the map,
                // and the viewport load there can drop a nearer one's note.
                var nd = noteOf(+e.note) || (e.data && +e.data.id === +e.note ? e.data : null);
                if (!nd) return;
                notes[+e.note] = nd;
                ids.push(+e.note);
            }
        });
        if (!ids.length) return false;
        // open() looks its first card up before it takes the deck's notes.
        Object.keys(notes).forEach(function (k) { if (!noteOf(+k)) st.seen[k] = notes[k]; });
        var gear = opts.gear || 'results';
        return open(ids[0], null, {ids: ids, sp: sp, notes: notes, query: String(opts.query || ''),
                                   onList: typeof opts.onList === 'function' ? opts.onList : null,
                                   gear: gear, anchor: opts.anchor != null ? opts.anchor : null, at: ids[0]},
                    gear !== 'results');
    }
    // The deck jumps to one of its results: the path starts again there, so
    // the cards either side are still its neighbours in the list.
    function deckGo(id) {
        if (!st.open || st.hidden || !st.deck || st.deck.ids.indexOf(id) === -1) return false;
        // Already showing it (its pin tapped again, or the camera's own focus
        // coming back round through open): nothing moves.
        if (st.path[st.i] === id) return true;
        st.path = [id]; st.i = 0; st.folder = null;
        render();
        follow(true);
        announce('swipe');
        return true;
    }
    // 🔎 The search ended (a new one, or cleared): its cards go, wherever they
    // are kept — showing, or set aside behind another mode.
    function endResults() {
        var showing = st.open && st.deck && st.deck.gear === 'results';
        delete st.decks.results;
        if (showing) close();
        else if (st.open && !st.hidden) syncGears();
    }
    function close() {
        if (!st.open) return;
        clearInterval(st.watchT);
        st.rSteps = st.rMore = false;
        document.body.classList.remove('mc-route-cur');
        st.open = false; st.hidden = false; st.aside = false;
        var ctx = st.ctx;
        st.ctx = null;
        if (st.deck) st.deck.at = st.path[st.i];
        st.deck = null;
        st.gear = 'near'; st.gearBusy = null; st.gearTok++;
        delete st.decks.similar; delete st.decks.picks;
        announce('close');
        try { H.place.light(null); } catch (e) {}
        resetReach();
        if (ctx && ctx.onClose) try { ctx.onClose(); } catch (e) {}
        if (root) {
            root.classList.remove('mc-open', 'mc-deck');
            root.setAttribute('aria-hidden', 'true');
            root.style.transform = '';
        }
        document.body.classList.remove('mapcard-on');
        if (st.markedEl) H.markOpen(st.markedEl, false);
        st.markedEl = null;
        // Padding is sticky in Mapbox: put back what we wrote, or the next
        // camera move aims everything above a card that is gone. Always, not
        // only when this open wrote some: an earlier close's reset can still
        // be waiting when the card reopens (it then stands down), and an open
        // whose pin was already in view writes none (10-09). AR's card never
        // wrote any.
        if (window.map && !ctx) {
            st.padded = false;
            unpad(3);
        }
        if (st.navSuspended) {
            st.navSuspended = false;
            try { H.navResume(); } catch (e) {}
        }
    }
    // What the card swipes through follows the screen (owner, 10-08: "should
    // update based on what's on the screen, so that if panning out from a
    // limited area then the new view will add"): notes arrive from the
    // viewport load on their own schedule, so while the card is up its sides
    // are re-checked every 1.5s and refreshed when a newly loaded note is now
    // the nearer one — never mid-swipe.
    function watchScreen() {
        clearInterval(st.watchT);
        st.watchT = setInterval(function () {
            if (!st.open) { clearInterval(st.watchT); return; }
            if (st.hidden || st.recentring || Date.now() - st.lastScroll < 700 || !track) return;
            // A page that rebuilds its pins (the guest map, every pan) leaves
            // the lit one detached: light the new one.
            var cur = st.path[st.i], el = isLocal(cur) ? markerEl(cur) : null;
            if (el && el !== st.markedEl) mark(cur);
            var nb = neighbours(), sh = sidesShown();
            if (nb.prev !== sh.prev || nb.next !== sh.next) renderSides();
        }, 1500);
    }
    // Ease the padding back to none, and see it through: a camera move that
    // starts in the same tap cuts the ease short and Mapbox keeps whatever it
    // had reached (measured: 342 → 290). Stands down if the card reopened, if
    // another mode now owns the camera, or if someone else set a bigger pad.
    function unpad(tries) {
        var map = window.map;
        if (!map || st.open || typeof map.getPadding !== 'function') return;
        var b = document.body.classList;
        if (b.contains('fs-browsing') || b.contains('ll-pin-sheet-open')) return;
        var p = map.getPadding() || {};
        if (!(p.top || p.bottom || p.left || p.right)) return;
        if ((p.bottom || 0) > (st.padBottom || 0) + 1) return;
        // Whichever comes first carries the chain on, and only once: the
        // moveend, or a timer for the moveend that never comes. An ease
        // aborted before its first frame fires nothing at all and leaves the
        // padding exactly where it started — a window resize does that
        // (phone → desktop, measured in tools/probe_map_card.py), and the
        // chain used to end there with the card's padding still on the map.
        var went = false;
        var next = function () {
            if (went) return;
            went = true;
            setTimeout(function () { unpad(tries - 1); }, 60);
        };
        var again = function () {
            if (tries > 0) { map.once('moveend', next); setTimeout(next, 900); }
            // Out of eased tries and the card's padding is still on the map:
            // set it straight, so the camera is never left aiming above a card
            // that is gone (the long-flaky "padding after a map tap"; and the
            // editor, whose own camera move cuts every ease short). Waits out
            // a move in progress; the composer writes no padding of its own.
            else (function straight(k) {
                setTimeout(function () {
                    if (st.open) return;
                    if (map.isMoving()) { if (k > 0) straight(k - 1); return; }
                    var bl = document.body.classList;
                    if (bl.contains('fs-browsing') || bl.contains('ll-pin-sheet-open')) return;
                    var q = map.getPadding() || {};
                    if (!(q.top || q.bottom || q.left || q.right)) return;
                    if ((q.bottom || 0) > (st.padBottom || 0) + 1) return;
                    try { map.setPadding({top: 0, right: 0, bottom: 0, left: 0}); } catch (e) {}
                }, 400);
            })(12);
        };
        if (map.isMoving()) { again(); return; }
        try { map.easeTo({padding: {top: 0, right: 0, bottom: 0, left: 0}, duration: 200}); } catch (e) {}
        again();
    }

    // Tap: the current card opens the whole note; a neighbour's sliver brings
    // it in, the way a swipe would.
    function onTap(e) {
        // The end of a vertical swipe, not a tap: it already did its thing.
        if (st.swipedAt && Date.now() - st.swipedAt < 400) return;
        var s = e.target.closest && e.target.closest('.mc-slide');
        if (!s) return;
        if (e.target.closest('[data-act="gear-near"]')) {
            e.stopPropagation();
            if (st.deck) {
                // From the end slide, Nearby starts on the deck's last card.
                var last = st.path[st.i];
                st.deck.at = last;
                st.gear = 'near'; st.deck = null;
                open(last, null, null, true);
                announce('gear');
            }
            return;
        }
        if (e.target.closest('[data-act="deck-list"]')) {
            e.stopPropagation();
            var onList = st.deck && st.deck.onList;
            close();
            if (onList) try { onList(); } catch (er) {}
            return;
        }
        var role = s.getAttribute('data-role');
        if (role !== 'cur') {
            var id = s.getAttribute('data-id');
            if (id) { s.scrollIntoView({inline: 'center', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth'}); }
            return;
        }
        // A drag across the words ends in a click: that was a selection (for
        // 🔍 search, index.html llSelSearch), not a tap to open.
        try {
            var _sel = window.getSelection && window.getSelection();
            if (_sel && !_sel.isCollapsed && _sel.anchorNode && s.contains(_sel.anchorNode)) return;
        } catch (er) {}
        var cid = st.path[st.i];
        if (isSpecial(cid)) { onSpecialTap(e, cid); return; }
        // ♥ 🔖 ↗ on the photo: in place, never the note or the next photo.
        var qa = e.target.closest('.mc-acts [data-act]');
        if (qa) {
            e.stopPropagation();
            var an = noteOf(cid), aa = qa.getAttribute('data-act');
            if (!an) return;
            if (aa === 'like') { likeToggle(cid, qa); return; }
            var tt = titleOf(an).title || '';
            // Both sheets are top-layer dialogs: the card stays under them.
            if (aa === 'nsave') { H.noteAct.save(an, tt); return; }
            if (aa === 'share') {
                var im = (an.media || []).find(function (m) { return m && m.media_type === 'image' && m.url; });
                H.noteAct.share(an, tt, im ? im.url : '');
            }
            return;
        }
        if (e.target.closest('.mc-acts')) return;
        // ✍️ The ask row answers in place; nothing about it opens the note.
        if (e.target.closest('.mc-ask')) {
            var qb = e.target.closest('[data-act="qa"]');
            if (qb && !st.qaDone[cid]) answerAsk(cid, qb.getAttribute('data-q'), qb.getAttribute('data-a'));
            return;
        }
        // 🧭 Directions: the sheet takes the screen, so the card goes first.
        if (e.target.closest('[data-act="ndir"]')) {
            var dn = noteOf(cid);
            close();
            if (dn) H.dir.go(dn);
            return;
        }
        // 🧭 On or off the running route, in place: the card stays.
        var sbtn = e.target.closest('[data-act="nstop"], [data-act="nunstop"]');
        if (sbtn) {
            var sn = noteOf(cid), rr = R();
            if (!sn || !rr || sbtn.disabled) return;
            var add = sbtn.getAttribute('data-act') === 'nstop';
            sbtn.disabled = true;
            sbtn.textContent = add ? LT('Adding…') : LT('Removing…');
            Promise.resolve(add ? rr.addStop(sn) : rr.removeStop(sn)).then(function () {
                if (st.open && !st.hidden) refreshInfo();
            });
            return;
        }
        var sb = e.target.closest('[data-act="series"]');
        if (sb) {
            var tok = sb.getAttribute('data-tok');
            close();
            if (window._openSharedList) window._openSharedList(tok);
            else location.href = '/list/' + encodeURIComponent(tok);   // the guest page: the list's own page
            return;
        }
        // The band views the item that was tapped; the info strip, the note.
        if (e.target.closest('audio')) return;
        var pg = e.target.closest('.mc-media [data-act]');
        if (pg && onBandTap(pg)) return;
        openFull(st.path[st.i]);
    }
    // What a tap on a page of the band does. true = handled here.
    function onBandTap(pg) {
        var id = st.path[st.i], n = noteOf(id), act = pg.getAttribute('data-act');
        if (!n) return false;
        if (act === 'folder') { openFolder(pg.getAttribute('data-folder')); return true; }
        if (act === 'back') { closeFolder(); return true; }
        var mid = +pg.getAttribute('data-mid');
        var m = (n.media || []).find(function (x) { return x.id === mid; });
        if (act === 'lb' && m) { H.openMedia(n, m); return true; }
        if (act === 'bk') { H.bookService(n, +pg.getAttribute('data-st'), close); return true; }
        if (act === 'play' && m && window.llMedia) {
            var pp = window.llMedia.linkPlay(m);
            if (!pp) return false;
            // The page becomes the player; it stays one until the card redraws.
            pg.setAttribute('data-act', 'playing');
            pg.classList.add('mc-pg-playing');
            pg.innerHTML = '<div class="mc-pg-player" onclick="event.stopPropagation();">'
                + window.llMedia.linkPlayer(pp, { autoplay: true }) + '</div>';
            return true;
        }
        if (act === 'playing') return true;
        if (act === 'link') {
            var nid = pg.getAttribute('data-note'), url = pg.getAttribute('data-url');
            if (nid) { H.openNote(+nid); return true; }
            if (url) {
                H.openLink(url);
                return true;
            }
            return false;
        }
        if (act === 'lock' && m) {
            return H.unlock(n, m, function () { if (st.open) render(); }) !== false;
        }
        return false;                     // text, polls, forms, objects: the full note
    }
    // A tap on a special: its buttons route by data-act; anywhere else on it
    // does that kind's main thing (the drawer, the game panel, the profile).
    function onSpecialTap(e, id) {
        var k = kindOf(id);
        var b = e.target.closest && e.target.closest('[data-act]');
        var act = b ? b.getAttribute('data-act') : '';
        if (k === 'notif') {
            if (act === 'notif') {
                var nid = +b.getAttribute('data-nid'), note = +b.getAttribute('data-note') || null;
                var link = b.getAttribute('data-link') || '';
                fetch('/api/notifications/read/' + nid, {method: 'POST'}).catch(function () {});
                if (st.notif) {
                    st.notif.items = st.notif.items.filter(function (i) { return i.id !== nid; });
                    st.notif.total = Math.max(0, st.notif.total - 1);
                }
                // A note's notification opens that note (its card, by the
                // card-first rule); anything else leaves the map for its surface.
                if (!note) close();
                if (window._openNotifTarget) window._openNotifTarget(link, note);
                return;
            }
            close();
            var dr = document.getElementById('notifDrawer');
            if (dr && !dr.classList.contains('nd-open') && window._toggleNotifDrawer) window._toggleNotifDrawer();
            return;
        }
        if (k === 'meet') {
            var m = st.spData[id];
            if (!m) return;
            if (act === 'hi') { if (window._sendIntroRequest) window._sendIntroRequest(m.user_id, null); meetDone(m, '👋 Hello sent'); return; }
            if (act === 'skip') { if (window._skipIntroMatch) window._skipIntroMatch(m.user_id); meetDone(m, 'Skipped'); return; }
            close();
            if (window.openProfile) window.openProfile(m.username);
            return;
        }
        if (k === 'game') {
            var p = st.spData[id];
            close();
            if (p && p.game && window._openGamePanel) window._openGamePanel(p.game.id);
            return;
        }
        if (k === 'ask') {
            if (act === 'shift') shiftTo(+id.split(':')[2]);
            else if (act === 'stay') stayHere();
            return;
        }
        if (k === 'prompt') {
            var pp = st.spData[id];
            if (!pp || !act) return;      // only its buttons: a stray tap writes nothing
            if (act === 'later') {
                setPromptFlag(pp.key, 'no');
                pp.done = 'Okay — we won’t ask that one again.';
                render();
                return;
            }
            if (act !== 'answer') return;
            setPromptFlag(pp.key, 'done');
            close();
            // A turn later, like Try it: the composer is a dialog, and the tap
            // that closed the card must not land on it.
            setTimeout(function () { try { pp.open && pp.open(); } catch (e) {} }, 0);
            return;
        }
        if (k === 'try') {
            // Only its buttons: a bare tap must never start a feature (AR
            // asks for the camera the moment it starts).
            var t = st.spData[id];
            if (!t || !act) return;
            if (act === 'notry') {
                setTryFlag(t.key, 'no');
                t.done = 'Okay — we won’t suggest that one again.';
                render();
                return;
            }
            if (act !== 'try' && act !== 'show') return;
            setTryFlag(t.key, 'tried');
            close();
            if (t.join) { H.signIn(t.key); return; }
            if (act === 'try') H.markUsed(t.key);
            // Shown the way on the real buttons, then (Try it) opened; with no
            // way to show, straight there. A turn later either way: several of
            // these open a dialog, and the tap that closed the card must not
            // land on it.
            if (t.way && t.way.length) playWay(t, act === 'try');
            else if (act === 'try') setTimeout(function () { try { t.act && t.act(); } catch (e) {} }, 0);
            return;
        }
        if (k === 'route') {
            var rr = R();
            if (!rr || !act) return;      // a bare tap on the route card does nothing
            if (act === 'steps') { st.rSteps = !st.rSteps; render(); return; }
            if (act === 'more') { st.rMore = !st.rMore; render(); return; }
            rr.act(act, b.getAttribute('data-arg'), close);
            return;
        }
        if (k === 'place') {
            var p = st.spData[id];
            if (!p || !act) return;       // a bare tap on a place does nothing
            // Directions and the composer take the whole screen (and the
            // composer closes the card anyway): the card gets out of the way
            // first. Save to a list is a modal dialog in the top layer, so
            // the card stays and is still there when the dialog is done.
            if (act === 'save') { H.place.save(p); return; }
            close();
            if (act === 'dir') H.place.dir(p);
            else if (act === 'post') H.place.post(p);
            else if (act === 'eta') H.place.etaGo(p, b.getAttribute('data-mode'));
        }
    }
    // ── 🧭 the way there, played on the real buttons (owner, 10-19) ────────
    // Each step glows its element with a label, then fans its wheel (or
    // opens what the next step lives in) and moves on. The last one is pressed
    // (a spoke's click is the wheel's own pick) or the row's act runs —
    // unless this is Show me where, which leaves it glowing for the person to
    // press. A tap anywhere during the show stops it and opens nothing; a
    // step whose button is not on screen (a wheel without that spoke, Fly
    // switched off here) skips the rest and goes straight there.
    var WAY_STEP_MS = 950, WAY_GAP_MS = 300, WAY_HOLD_MS = 8000;
    var way = null;
    function wayEl(sel) {
        var el = null;
        try { el = document.querySelector(sel); } catch (e) { return null; }
        if (!el) return null;
        var r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return null;
        return el;
    }
    function wayClear() {
        if (!way) return;
        clearTimeout(way.t);
        clearInterval(way.keep);
        if (way.el) way.el.classList.remove('mc-way-glow');
        if (way.tag) way.tag.remove();
        document.removeEventListener('pointerdown', way.onDown, true);
        way = null;
    }
    function wayGlow(el, label) {
        if (way.el) way.el.classList.remove('mc-way-glow');
        if (way.tag) way.tag.remove();
        el.classList.add('mc-way-glow');
        way.el = el; way.tag = null;
        // A spoke already wears its word; a label repeating it would only
        // sit on the ring above (measured: it covered Meet).
        if ((el.getAttribute('aria-label') || '').trim() === String(label).trim()) return;
        var tag = document.createElement('div');
        tag.className = 'mc-way-tag';
        tag.textContent = label;
        document.body.appendChild(tag);
        // Above the button (they are at the bottom), below it if no room.
        var r = el.getBoundingClientRect(), tw = tag.offsetWidth, th = tag.offsetHeight;
        var left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 8);
        var top = r.top - th - 10;
        if (top < 8) top = Math.min(r.bottom + 10, window.innerHeight - th - 8);
        tag.style.left = left + 'px'; tag.style.top = top + 'px';
        way.el = el; way.tag = tag;
    }
    function playWay(t, finish) {
        wayClear();
        var T = function (s) { return window.llT ? window.llT(s) : s; };
        var steps = t.way || [], i = 0, t0 = Date.now();
        var run = function () { try { t.act && t.act(); } catch (e) {} };
        way = {el: null, tag: null, t: 0, onDown: function () {
            // The tap that closed the card is still settling: not a stop.
            if (Date.now() - t0 > 400) wayClear();
        }};
        document.addEventListener('pointerdown', way.onDown, true);
        var me = way;
        function step() {
            if (way !== me) return;
            var s = steps[i], el = s && wayEl(s.sel);
            if (!el) {
                wayClear();
                if (finish) {
                    if (window.llFeatureDismiss) try { window.llFeatureDismiss(); } catch (e) {}
                    run();
                }
                return;
            }
            var last = i === steps.length - 1;
            wayGlow(el, T(s.say || s.word || ''));
            if (!last) {
                me.t = setTimeout(function () {
                    if (way !== me) return;
                    try {
                        if (s.fan && window.llArcFan) window.llArcFan(s.fan);
                        else if (s.open) s.open();
                    } catch (e) {}
                    i++;
                    me.t = setTimeout(step, WAY_GAP_MS);
                }, WAY_STEP_MS);
            } else if (finish) {
                me.t = setTimeout(function () {
                    if (way !== me) return;
                    wayClear();
                    if (s.pick) el.click(); else run();
                }, WAY_STEP_MS);
            } else {
                // Show me where: it stays lit for the person to press. Their
                // tap clears the glow and still lands on the button. A wheel
                // redraws itself (a badge count arriving), which replaces the
                // spoke: the glow follows its selector onto the new one.
                me.t = setTimeout(wayClear, WAY_HOLD_MS);
                me.keep = setInterval(function () {
                    if (way !== me) return;
                    var now = wayEl(s.sel);
                    if (now && now !== me.el) wayGlow(now, T(s.say || s.word || ''));
                }, 250);
            }
        }
        // The dock comes back when the card goes: wait for it.
        me.t = setTimeout(step, WAY_GAP_MS);
    }

    // Greeted or skipped: they leave the queue, and the card says so.
    function meetDone(m, label) {
        st.meetDone[m.user_id] = label;
        if (window._fsMeetForget) try { window._fsMeetForget(m.user_id); } catch (e) {}
        render();
    }
    // "Show me around there": a fresh path starting at that note, the map
    // flies there, and on arrival the view the stack deals from is set to
    // where it landed (moveend, st.shifting) rather than widened.
    function shiftTo(rid) {
        var n = noteOf(rid), map = window.map;
        if (!hasPlace(n) || !map || !root) return;
        st.seen[rid] = n;
        delete st.iIds[rid]; delete st.gIds[rid];
        st.ints = st.ints.filter(function (x) { return x.id !== rid; });
        st.globals = st.globals.filter(function (x) { return x.id !== rid; });
        st.path = [rid]; st.i = 0; st.folder = null;
        st.shifting = true;
        resetReach();
        render();
        mark(null);
        var pad = cardPad();
        st.padded = true;
        st.padBottom = pad.bottom;
        H.focus(rid, {lat: n.lat, lng: n.lng, open: false, offset: [0, 0], padding: pad, zoom: 15,
                      duration: reducedMotion() ? 0 : 1600});
    }
    // "Keep going here": on to the nearest note around here.
    function stayHere() {
        var nid = nearestUnseen(st.path[st.i]);
        if (nid != null) step(1, nid); else recentreSmooth();
    }
    // Page the current card's band to item `mid`, opening its folder first.
    function showItem(mid) {
        var n = st.open ? noteOf(st.path[st.i]) : null;
        var m = n && (n.media || []).find(function (x) { return x.id === +mid; });
        if (!m) return false;
        if (folderOf(m) !== st.folder) { st.folder = folderOf(m); render(); }
        var cur = curSlide(), strip = cur && cur.querySelector('.mc-photos');
        var pg = strip && strip.querySelector('[data-mid="' + (+mid) + '"]');
        if (!pg) return false;
        strip.scrollLeft = pg.offsetLeft;
        return true;
    }
    // A folder opens in place: the current slide's band pages its items.
    function openFolder(name) {
        if (name == null) return;
        st.folder = name;
        render();
    }
    // Back out of a folder onto the folder's own page in the top level.
    function closeFolder() {
        var name = st.folder;
        if (name == null) return false;
        st.folder = null;
        render();
        var cur = curSlide(), strip = cur && cur.querySelector('.mc-photos');
        var pg = strip && Array.prototype.find.call(strip.querySelectorAll('[data-folder]'), function (x) {
            return x.getAttribute('data-folder') === name;
        });
        if (pg) strip.scrollLeft = pg.offsetLeft;
        return true;
    }
    function openFull(id) {
        if (isSpecial(id)) return;
        // A remote note opens in the reader, never by flying across the world;
        // Browse's own "show on map" still goes there if asked.
        if (isRemote(id) && window._fsOpen) {
            var gn = noteOf(id);
            close();
            // _noFollow: Browse would otherwise glide the map to the card's point.
            if (gn) window._fsOpen(id, [Object.assign({}, gn, {_noFollow: true})], {pinless: true});
            return;
        }
        st.hidden = true;
        root.classList.remove('mc-open');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('mapcard-on');
        window._llFullNote = {id: id, at: Date.now()};
        st.sawFull = false;
        if (st.ctx && st.ctx.openFull) {
            st.ctx.openFull(id);
            // Browse never came up (nothing to open it with): the card comes back.
            setTimeout(function () { if (st.open && st.hidden && st.ctx && !st.sawFull) onSheetClosed(); }, 1500);
        }
        else H.openFull(id);
    }
    // The full sheet closed: the card comes back on the same note — unless
    // the sheet closed because something else is taking the screen (every
    // Edit path closes the sheet first, then opens the editor).
    function onSheetClosed() {
        if (!st.open || !st.hidden) return;
        // AR's full note is Browse; its closing is the whole signal.
        if (st.ctx) { reshow(); return; }
        requestAnimationFrame(function () {
            if (!st.open || !st.hidden) return;
            if (screenTaken()) { close(); return; }
            reshow();
        });
    }
    function reshow() {
        // A panel came up while the full note was over the card: wait for it.
        if (panelUp()) { stepAside(); return; }
        st.hidden = false; st.aside = false;
        root.classList.add('mc-open');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('mapcard-on');
        render();
        requestAnimationFrame(function () { follow(false); });
    }

    // A panel over the map — history, the archive, feedback, the cart, the
    // layer picker, Meet locals… (hud.js's llPanelUp list) — and the card:
    // the card steps aside while one is up and comes back on the same note
    // when it closes (owner 10-24). Before, it stayed: painted over the
    // bottom of the panels under its 9517, and taken by back first over the
    // ones above it, so back closed a card nobody was looking at. Set aside
    // the way the full note sets it aside, so isOpen() is false and back
    // reaches the panel. AR's card has no panels to give way to.
    function panelUp() { return !st.ctx && !!(window.llPanelUp && window.llPanelUp()); }
    function stepAside() {
        st.hidden = true; st.aside = true;
        root.classList.remove('mc-open');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('mapcard-on');
    }
    function checkAside() {
        if (!st.open || !root) return;
        if (!st.hidden) { if (panelUp()) stepAside(); return; }
        if (!st.aside || panelUp()) return;
        // Let the panel slide out first, and let a panel that replaces it
        // (history → archive) come up, before the card comes back.
        clearTimeout(st.asideT);
        st.asideT = setTimeout(function () {
            if (!st.open || !st.aside || panelUp()) return;
            st.aside = false;
            if (screenTaken()) { close(); return; }
            reshow();
        }, 280);
    }
    var panelsWatched = false;
    function watchPanels() {
        if (panelsWatched || !window.llPanelIds) return;
        panelsWatched = true;
        try {
            var mo = new MutationObserver(checkAside);
            window.llPanelIds.forEach(function (pid) {
                var node = document.getElementById(pid);
                if (node) mo.observe(node, {attributes: true, attributeFilter: ['class', 'style']});
            });
        } catch (e) {}
    }

    // Swipe down closes; swipe up opens the full note (owner, 11-29: "the
    // full note, be accessed by sliding up on the cards"). The track scrolls
    // sideways only (touch-action: pan-x), so a vertical drag reaches us as
    // pointer moves. Up follows the finger at a third of the distance, a lift
    // rather than a throw, then the full note takes over.
    function bindSwipeDown() {
        var y0 = null, x0 = 0, dy = 0, pid = null, sc = null;
        root.addEventListener('pointerdown', function (e) {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            // A list that scrolls (the route's steps, data-mc-scroll): a drag
            // in it scrolls it, unless it is at the top and the drag is down.
            sc = e.target.closest && e.target.closest('[data-mc-scroll]');
            if (sc && sc.scrollTop > 0) { y0 = null; return; }
            y0 = e.clientY; x0 = e.clientX; dy = 0; pid = e.pointerId;
        });
        root.addEventListener('pointermove', function (e) {
            if (y0 == null || e.pointerId !== pid) return;
            var ddy = e.clientY - y0, ddx = Math.abs(e.clientX - x0);
            if (Math.abs(ddy) > 8 && Math.abs(ddy) > ddx) {
                if (ddy < 0 && (sc && sc.scrollHeight > sc.clientHeight + 1)) { y0 = null; return; }
                if (ddy < 0 && isSpecial(st.path[st.i])) return;      // nothing fuller to open
                dy = ddy;
                root.style.transition = 'none';
                root.style.transform = 'translateY(' + (dy > 0 ? dy : Math.max(dy / 3, -60)) + 'px)';
            }
        });
        var end = function () {
            if (y0 == null) return;
            y0 = null;
            root.style.transition = '';
            if (dy) st.swipedAt = Date.now();     // the click that may follow is not a tap
            if (dy > 70) { close(); }
            else {
                root.style.transform = '';
                if (dy < -50 && st.open && !st.hidden) openFull(st.path[st.i]);
            }
            dy = 0;
        };
        root.addEventListener('pointerup', end);
        // Cancelled (the browser took the gesture): settle back, do nothing.
        root.addEventListener('pointercancel', function () { dy = 0; end(); });
    }

    // ── the map and the page around it ──────────────────────────────────────
    function wireMap() {
        // window.map is the <div id="map"> (named access) until Mapbox's map
        // replaces it, so wait for the real thing, not just a truthy value.
        var map = window.map;
        if (!map || typeof map.on !== 'function' || typeof map.getBounds !== 'function') return false;
        if (map.__llMapCardWired) return true;
        map.__llMapCardWired = true;
        // A pan or zoom of the user's redraws the pool from the new view; the
        // card's own camera moves never do (they have no originalEvent).
        var userStart = function (e) { if (e && e.originalEvent) st.userMoving = true; };
        map.on('dragstart', userStart);
        map.on('zoomstart', userStart);
        // The card's own glides widen it instead: every pin that has come into
        // view along the way is one you could see, and the chain stopping short
        // of a pin sitting right there on screen reads as broken.
        map.on('moveend', function () {
            var user = st.userMoving;
            st.userMoving = false;
            if (!st.open || st.ctx) return;
            // A pan or zoom of the reader's while the full note is up still
            // redraws what the card swipes through when it comes back.
            if (st.hidden) { if (user) { try { st.bounds = map.getBounds(); } catch (e) {} resetReach(); } return; }
            var before = neighbours();
            var shifted = st.shifting;
            try {
                var now = map.getBounds();
                // Arrived after "Show me around there": the stack deals from
                // this view now, not this view added to the old one.
                // The rings were fetched around where the card was: a view
                // of the reader's own starts them again from here.
                if (user || !st.bounds || shifted) { st.bounds = now; if (user) resetReach(); }
                else st.bounds.extend(now);
            } catch (e) {}
            st.shifting = false;
            if (user) localizeInts();
            if (shifted) { fetchInteresting(); fetchGlobals(); }
            var after = neighbours();
            if (after.prev !== before.prev || after.next !== before.next) renderSides();
            // The viewport load for where the map just arrived lands after this:
            // a note evicted while off screen gets its marker back (light it),
            // and notes newly on screen can be the next one — without a fresh
            // look the far side kept "That's every note in view" with the next
            // pin sitting right there until something else moved the map.
            var cur = st.path[st.i];
            [700, 2000, 4000].forEach(function (ms) {
                setTimeout(function () {
                    if (!(st.open && !st.hidden && st.path[st.i] === cur)) return;
                    if (isLocal(cur)) mark(cur);
                    // Short of notes once this view's load is in (a pan of
                    // the reader's starts the rings again): look farther.
                    if (ms >= 2000) maybeReach();
                    var nb = neighbours(), sh = sidesShown();
                    if (nb.prev !== sh.prev || nb.next !== sh.next) renderSides();
                }, ms);
            });
        });
        // A tap on the map that is not a pin closes the card.
        map.on('click', function (e) {
            if (!st.open || st.hidden || st.ctx) return;
            var t = e.originalEvent && e.originalEvent.target;
            if (t && t.closest && t.closest('.mapboxgl-marker')) return;
            close();
        });
        return true;
    }
    (function waitForMap(tries) {
        if (wireMap()) return;
        if (tries > 0) setTimeout(function () { waitForMap(tries - 1); }, 500);
    })(240);

    // Another full-screen mode taking over, or a sheet opened by something
    // else (a search pick, a link), closes the card.
    try {
        new MutationObserver(function () {
            if (!st.open) return;
            var b = document.body.classList;
            if (st.ctx && st.ctx.mode === 'ar') {
                // AR's card: gone when AR is; the full note it opened is
                // Browse, and Browse closing brings the card back.
                if (!b.contains('ar-on') || b.contains('fly-on')) { close(); return; }
                if (b.contains('fs-browsing')) {
                    if (!st.hidden) close();      // someone else's Browse
                    else st.sawFull = true;       // ours: the full note is up
                    return;
                }
                if (st.hidden && st.sawFull) { st.sawFull = false; onSheetClosed(); }
                return;
            }
            if (b.contains('fs-browsing') || b.contains('fly-on') || b.contains('ar-on')
                || b.contains('nm-composer')) { close(); return; }
            if (!st.hidden && b.contains('ll-pin-sheet-open')) close();
        }).observe(document.body, {attributes: true, attributeFilter: ['class']});
    } catch (e) {}

    window.llMapCard = {
        // The deck argument is the card's own (openDeck): from outside, an
        // open is a pin, a row, a link.
        open: function (id, ctx) { return open(id, ctx); },
        // Why the app opened this note on its own (index.html's launch pick):
        // said on the card itself, instead of a pill over it.
        setWhy: function (id, text) {
            if (id == null || !text) return;
            st.why[id] = String(text);
            if (st.open && st.path[st.i] === id) refreshInfo();
        },
        // 📍 A searched place (10-17), as a card in the stack.
        openPlace: openPlace,
        // 🧭 The running route (10-27): bring its card to the top, and keep
        // it in step with the page (index.html's directions).
        openRoute: openRoute,
        routeTick: routeTick,
        routeChanged: routeChanged,
        routeGone: routeGone,
        openDeck: openDeck,
        // The space around the card changed (the keyboard went, the search
        // list moved): show the current card's pin if it is now hidden.
        refollow: function () { if (st.open && !st.hidden) follow(false); },
        // The SEARCH's cards are showing (index.html's search asks this). A
        // Similar or Picks deck is not them.
        deckOpen: function () { return st.open && !!st.deck && st.deck.gear === 'results'; },
        endResults: endResults,
        gear: function () { return st.open ? st.gear : null; },
        shiftGear: shiftGear,
        // A result of the open deck (a place by its point): show it. false
        // when it is not one of them.
        deckGo: function (x) {
            if (x == null) return false;
            return deckGo(typeof x === 'object' ? placeId(x) : x);
        },
        // For probes: the open deck's results, in order.
        _deck: function () { return st.deck ? st.deck.ids.slice() : null; },
        // For probes: a swipe that lands inside the two frames of a recentre
        // is ignored, and a headless page's frames are slow — wait it out.
        _swipeState: function () { return {recentring: st.recentring, path: st.path.slice(), i: st.i}; },
        close: close,
        next: function () { var nb = neighbours(); if (nb.next != null) step(1, nb.next); },
        prev: function () { var nb = neighbours(); if (nb.prev != null) step(-1, nb.prev); },
        isOpen: function () { return st.open && !st.hidden; },
        // Set aside behind the full note it opened (it comes back on close).
        waiting: function () { return st.open && st.hidden; },
        // Page the band to one item (a search hit on a photo or comment's note).
        showItem: function (mid) { return showItem(mid); },
        _rsvp: rsvp,
        _book: function (noteId) {
            var n = noteOf(noteId);
            if (n) H.book(n, close);
        },
        _buy: function (noteId, mid, btn) {
            var n = noteOf(noteId), m = n && (n.media || []).find(function (x) { return x.id === +mid; });
            if (n && m) H.buy(n, m, btn);
        },
        _signIn: function (why) { H.signIn(why); },
        _guestEvent: function (noteId) {
            var n = noteOf(noteId), ev = n && nextEvent(n);
            if (n && ev && H.guestEvent) H.guestEvent(n, ev);
        },
        // Android back: out of an open folder first, then the card.
        back: function () {
            if (closeFolder()) return;
            if ((st.rSteps || st.rMore) && st.path[st.i] === ROUTE) { st.rSteps = st.rMore = false; render(); return; }
            close();
        },
        folder: function () { return st.folder; },
        current: function () { return st.open ? st.path[st.i] : null; },
        // The band of map the card leaves showing (Find Me frames inside it).
        pad: function () { return (st.open && !st.hidden && root) ? cardPad() : null; },
        path: function () { return st.path.slice(); },
        wants: wants,
        allowed: function () { return allowed(); },
        allowedIn: function (mode) { return allowed(mode); },
        // The opener this card belongs to: 'ar', or null for the map.
        mode: function () { return st.open && st.ctx ? (st.ctx.mode || 'other') : null; },
        // AR writes which way to turn into the current card (no re-render).
        _turnEl: function () { var c = curSlide(); return c ? c.querySelector('.mc-turn') : null; },
        _onSheetClosed: onSheetClosed,
        // For probes: the global posts the card has to deal in.
        _globalIds: function () { return st.globals.map(function (n) { return n.id; }); },
        // For probes: forget the specials' caches and ask again.
        _refetch: function () { st.notifAt = 0; st.gamesAt = 0; st.iAt = 0; st.iKey = ''; st.gAt = 0; st.gKey = ''; fetchSpecials(); },
        // For probes: what the special cards have to deal from.
        _specials: function () {
            return {ints: st.ints.map(function (n) { return n.id; }), notif: st.notif ? st.notif.items.length : null,
                    games: st.games ? st.games.length : null, rot: st.rot, notifDealt: st.notifDealt};
        },
        // For probes: why the last open went where it did.
        _why: function () { return st.why || null; },
        // Probes: forget which notes asked what, so the next card can ask.
        _qaReset: function () { st.qaPlan = {}; st.qaSince = ASK_EVERY - 1; st.qaDone = {}; },
        _qaDebug: function (id) {
            var n = id != null ? noteOf(id) : null;
            return {plan: st.qaPlan, since: st.qaSince, done: st.qaDone,
                    eligible: n ? askEligible(n) : undefined, key: n ? askKey(n) : undefined,
                    signedIn: H.signedIn(), place: n ? hasPlace(n) : undefined};
        },
        // For probes: the box the pool is drawn from.
        _bounds: function () { return st.bounds ? st.bounds.toArray() : null; },
        // For probes: why each loaded note is in the pool or not.
        _poolDebug: function () {
            return (H.notes() || []).map(function (n) {
                var el = markerEl(n.id);
                var x = padded(st.bounds);
                return {id: n.id, inBounds: !!(st.bounds && st.bounds.contains([n.lng, n.lat])),
                        inPool: !!(x && inBox(x, n)), remote: isRemote(n.id),
                        visible: visible(n), marker: !!el, display: el ? el.style.display : null,
                        vis: el ? el.style.visibility : null};
            });
        }
    };
})();
