/* Booking (owner, 10-16).
 *
 * "booking should be its own panel accessed by the note settings; booking
 *  should also be an option within a profile; booking button should properly
 *  display in Zillow-style cards, full note, etc; booking should have the
 *  option for the customer to select a location"
 *
 * One setup component, mounted in two places:
 *   - the note form's own section #nmSecBooking (⚙ → Booking). Draft mode:
 *     nothing is saved until the note is, and the whole setup rides on the
 *     note save as `body.booking` — so a new note keeps its services;
 *   - a stand-alone <dialog> for a note that is already posted (⋯ → Booking…,
 *     the Location Planner, the Live Profile sheet), saved straight through
 *     PUT /api/note/<id>/booking.
 *
 *   llBooking.loadForForm(note)   fill the form's panel from a note
 *   llBooking.resetForm()         a new note: bookings off
 *   llBooking.payloadIfDirty()    the form's setup, or null when untouched
 *   llBooking.summary()           one line for the ⚙ menu row
 *   llBooking.openDialog(noteId)  the stand-alone panel
 *
 * And the one client reading of "does this note take bookings" (the server
 * sends `bookable`; the fallback is the same rule for old payloads):
 *   llBookable(note)
 *
 * Server: _apply_booking / _booking_signal in leelamaps.py.
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function toast(m) { (window.showToast || window._showToast || function () {})(m); }

    // ── The one bookable rule, client side ─────────────────────────────────
    window.llBookable = function (n) {
        if (!n) return false;
        if (typeof n.bookable === 'boolean') return n.bookable;
        if ((n.scheduling_mode || 'open') === 'closed') return false;
        return !!((n.slot_types && n.slot_types.length) || n.booking_capacity
                  || n.booking_price || n.loops_booking_price);
    };

    // The note a Book tap is about, wherever it came from: the map's notes,
    // Browse's global/interesting ones, a profile list, the reader. The visit
    // flow used to read only noteById, so a note the map never loaded lost
    // its services and opened a blank strip.
    var _bookCache = new Map();
    window._llBookNoteSync = function (id) {
        id = +id;
        return (window.noteById && window.noteById.get && window.noteById.get(id)) || _bookCache.get(id) || null;
    };
    window._llRememberNote = function (n) { if (n && n.id) _bookCache.set(+n.id, n); };
    // Bring the page's copy of a note up to date with its booking: services,
    // the bookable flag, and the library (each service is a card there). The
    // object is updated in place, so whatever already holds it sees the change.
    window._llRefreshBooking = function (id) {
        id = +id;
        return fetch('/api/note/' + id + '?full=1').then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                var f = j && (j.note || j);
                if (!f || f.id !== id) return;
                var n = window._llBookNoteSync(id);
                var keys = ['slot_types', 'bookable', 'scheduling_mode', 'booking_capacity', 'booking_price', 'media'];
                if (n) keys.forEach(function (k) { if (k in f) n[k] = f[k]; });
                else _bookCache.set(id, f);
            }).catch(function () {});
    };
    window._llWithBookNote = function (id, cb) {
        var n = window._llBookNoteSync(id);
        if (n) return cb(n);
        fetch('/api/note/' + (+id) + '?full=1').then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                if (j && j.note) { _bookCache.set(+id, j.note); cb(j.note); }
                else toast('Could not open booking for this note');
            }).catch(function () { toast('Could not open booking for this note'); });
    };

    // Where a service happens (per service, owner 10-16).
    var WHERE = [
        ['host', '📍', 'My place'],
        ['customer', '🗺', 'They pick'],
        ['either', '↔', 'Either']
    ];
    window.llBookWhere = function (lm) {
        for (var i = 0; i < WHERE.length; i++) if (WHERE[i][0] === lm) return WHERE[i];
        return WHERE[0];
    };
    var CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'MXN', 'INR'];
    // A service lasts any number of days, hours and minutes (owner 12-03),
    // up to BK_MAX_MINS — the server holds the same bound.
    var BK_MAX_MINS = 30 * 1440;
    function lenParts(m) {
        m = Math.max(0, Math.round(+m || 0));
        return {d: Math.floor(m / 1440), h: Math.floor(m % 1440 / 60), m: m % 60};
    }
    function lenLabel(m) {
        m = +m || 60;
        var p = lenParts(m), out = [];
        if (p.d) out.push(p.d + (p.d === 1 ? ' day' : ' days'));
        if (p.h) out.push(p.h + (p.h === 1 ? ' hr' : ' hrs'));
        if (p.m) out.push(p.m + ' min');
        return out.join(' ') || m + ' min';
    }
    function money(p, cur) {
        if (!p) return 'Free';
        var sym = {USD: '$', EUR: '€', GBP: '£', CAD: 'C$', AUD: 'A$', MXN: 'MX$', INR: '₹'}[cur || 'USD'];
        var s = (+p % 1 ? (+p).toFixed(2) : String(+p));
        return sym ? sym + s : s + ' ' + cur;
    }
    window.llBookMoney = money;
    window.llBookLen = lenLabel;

    // ── State ↔ note ───────────────────────────────────────────────────────
    function fromNote(n) {
        n = n || {};
        var svcs = (n.slot_types || n.services || []).map(function (s) {
            return {id: s.id || null, title: s.title || '', duration_mins: s.duration_mins || 60,
                    price: s.price || null, currency: (s.currency || 'USD').toUpperCase(),
                    loops_price: s.loops_price || null, capacity: s.capacity || null,
                    location_mode: s.location_mode || 'host',
                    deposit_kind: s.deposit_kind || null,
                    deposit_value: s.deposit_value || null,
                    balance_mode: s.balance_mode || 'host',
                    checkout_modes: (s.checkout_modes
                        ? String(s.checkout_modes).split(',').filter(Boolean) : null),
                    // The item it is an option of (11-30), and its picture.
                    item_id: s.item_id || null, item_title: s.item_title || '',
                    item_desc: s.item_desc || '',
                    cover: s.cover || null,
                    addons: (s.addons || []).map(function (a) {
                        return {name: a.name || '', price: a.price || null, per_person: !!a.per_person};
                    })};
        });
        var items = itemsFrom(svcs);
        // The old note-level price is a 'Visit' service now: saving the panel
        // moves it there (the server retires the note-level copy).
        if (!svcs.length && (n.booking_price || n.loops_booking_price)) {
            var _vi = newItem();
            items.push(_vi);
            svcs.push({id: null, title: 'Visit', duration_mins: n.booking_window_mins || 60,
                       price: n.booking_price || null, currency: (n.booking_currency || 'USD').toUpperCase(),
                       loops_price: n.loops_booking_price || null, capacity: null,
                       location_mode: n.is_live_profile ? 'customer' : 'host', item: _vi.key});
        }
        var mode = n.scheduling_mode || 'open';
        return {
            enabled: mode !== 'closed' && !!(svcs.length || n.booking_capacity),
            mode: mode === 'closed' ? 'open' : mode,
            share: !!n.share_availability,
            cap: n.booking_capacity || null,
            win: n.booking_window_mins || 60,
            services: svcs,
            items: items,
            isProfile: !!n.is_live_profile,
            onProfile: n.show_on_profile !== false,
            dirty: false
        };
    }
    // ── Booking items (11-30) ──────────────────────────────────────────────
    // A booking item holds one or more options — "Massage": 30 / 60 / 90 min —
    // each a service of its own. st.items is the list of items, in order:
    // {key, id (its library row, once saved), title (the host's own name, ''
    // for none), cover}; every service names its item by key in s.item.
    var _itemSeq = 0;
    function newItem() { return {key: 'n' + (++_itemSeq), id: null, title: '', desc: '', cover: null}; }
    function itemsFrom(svcs) {
        var items = [], by = {};
        svcs.forEach(function (s) {
            var key = s.item_id ? 'i' + s.item_id : null;
            var it = key && by[key];
            if (!it) {
                it = key ? {key: key, id: s.item_id, title: '', desc: s.item_desc || '', cover: s.cover || null,
                            _t: s.item_title || ''} : newItem();
                if (key) by[key] = it;
                items.push(it);
            }
            s.item = it.key;
        });
        // The item's own name: what it reads as, unless that is only its
        // first option's label read back (an item the host left unnamed).
        items.forEach(function (it) {
            var first = svcs.filter(function (s) { return s.item === it.key; })[0];
            var t = String(it._t || '').trim();
            it.title = (t && first && t.toLowerCase() !== String(first.title || '').trim().toLowerCase()) ? t : '';
            delete it._t;
        });
        return items;
    }
    function itemOf(st, key) {
        for (var i = 0; i < (st.items || []).length; i++) if (st.items[i].key === key) return st.items[i];
        return null;
    }
    function itemOptions(st, key) {
        return st.services.filter(function (s) { return s.item === key; });
    }
    // What an item reads as: its own name, else its first option's.
    function itemName(st, key) {
        var it = itemOf(st, key), opts = itemOptions(st, key);
        return String((it && it.title) || (opts[0] && opts[0].title) || '').trim();
    }
    // Rows left without a name are dropped, and "on" with nothing to book is
    // saved as off — a half-filled panel must never fail the note's own save.
    function payload(st) {
        var named = st.services.filter(function (s) { return (s.title || '').trim(); });
        // Options go in their items' order, so the server lays the items out
        // in that order too (an item sits where its first option does).
        var _ord = {};
        (st.items || []).forEach(function (it, k) { _ord[it.key] = k; });
        named = named.map(function (s, i) { return [s, i]; }).sort(function (a, b) {
            var x = _ord[a[0].item], y = _ord[b[0].item];
            x = x == null ? 1e9 : x; y = y == null ? 1e9 : y;
            return (x - y) || (a[1] - b[1]);
        }).map(function (p) { return p[0]; });
        var _used = {};
        named.forEach(function (s) { if (s.item) _used[s.item] = 1; });
        var on = !!st.enabled && !!(named.length || st.cap);
        var out = {
            enabled: on,
            scheduling_mode: on ? st.mode : 'closed',
            share_availability: !!st.share,
            booking_capacity: st.cap ? +st.cap : null,
            booking_window_mins: +st.win || 60,
            items: (st.items || []).filter(function (it) { return _used[it.key]; }).map(function (it) {
                var o = {key: it.key, id: it.id || null, title: String(it.title || '').trim(),
                         desc: String(it.desc || '').trim()};
                // Only when the picture was changed here (note-form.js).
                if (it._coverTouched) o.cover_media_id = it.cover ? it.cover.id : null;
                return o;
            }),
            services: named.map(function (s) {
                return {id: s.id || null, title: (s.title || '').trim(), item: s.item || null,
                        duration_mins: +s.duration_mins || 60,
                        price: s.price ? +s.price : null, currency: s.currency || 'USD',
                        loops_price: s.loops_price ? +s.loops_price : null,
                        capacity: s.capacity ? +s.capacity : null,
                        location_mode: s.location_mode || 'host',
                        // A deposit only means anything on a cash price.
                        deposit_kind: (s.price && s.deposit_kind && s.deposit_value)
                            ? s.deposit_kind : null,
                        deposit_value: (s.price && s.deposit_kind && s.deposit_value)
                            ? +s.deposit_value : null,
                        balance_mode: s.balance_mode || 'host',
                        // Only when the host touched it here. The note form's
                        // panel is filled from a note payload, which carries
                        // the PUBLICLY offered ways to pay — so sending it back
                        // unconditionally would overwrite what the host set
                        // with what a stranger is shown. Same rule as
                        // show_on_profile below, for the same reason.
                        checkout_modes: (s._cmTouched && s.checkout_modes
                                         && s.checkout_modes.length)
                            ? s.checkout_modes : undefined,
                        addons: (s.addons || []).filter(function (a) { return (a.name || '').trim(); })
                            .map(function (a) {
                                return {name: a.name.trim(), price: a.price ? +a.price : 0, per_person: !!a.per_person};
                            })};
            })
        };
        // Only when changed here: the note form's state is read from a note
        // that does not carry it, and must not put a hidden note back.
        if (st.visTouched) out.show_on_profile = st.onProfile !== false;
        return out;
    }
    function problem(st) {
        if (!st.enabled) return '';
        if (!st.services.length && !st.cap) return 'Add a service, or switch bookings off.';
        for (var i = 0; i < st.services.length; i++) {
            if (!(st.services[i].title || '').trim()) return 'Give every service a name.';
        }
        return '';
    }
    // A new service: an option of item `key`, else the one option of an item
    // of its own (the ⚙ panel's "＋ Add a service").
    function newService(st, key) {
        if (!key) {
            var it = newItem();
            (st.items = st.items || []).push(it);
            key = it.key;
        }
        return {id: null, title: st.services.length ? '' : 'Visit', duration_mins: +st.win || 60,
                price: null, currency: 'USD', loops_price: null, capacity: null,
                deposit_kind: null, deposit_value: null, balance_mode: 'host',
                location_mode: st.isProfile ? 'customer' : 'host', item: key};
    }
    function summaryOf(st) {
        if (!st || !st.enabled) return '';
        var bits = [st.mode === 'by_request' ? llT('You approve') : llT('Instant')];
        var n = st.services.length;
        if (n) bits.push(llT(n === 1 ? '{n} service' : '{n} services', {n: n}));
        var prices = st.services.map(function (s) { return +s.price || 0; }).filter(Boolean);
        if (prices.length) {
            var lo = money(Math.min.apply(null, prices), st.services[0].currency);
            bits.push(prices.length < n ? llT('free – {price}', {price: lo}) : llT('from {price}', {price: lo}));
        }
        if (st.services.some(function (s) { return s.location_mode !== 'host'; })) bits.push(llT('they can choose where'));
        if (st.services.some(function (s) { return s.deposit_kind && s.deposit_value; })) bits.push(llT('deposit'));
        return bits.join(' · ');
    }

    // ── Styles ─────────────────────────────────────────────────────────────
    var CSS = ''
        + '.bk{font-size:13px;color:inherit;}'
        + '.bk-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0 10px;cursor:pointer;}'
        + '.bk-switch b{display:block;font-size:14px;}'
        + '.bk-switch small{display:block;font-size:11.5px;opacity:.7;margin-top:2px;}'
        + '.bk-switch input{width:44px;height:24px;flex-shrink:0;accent-color:#0d9488;}'
        + '.bk-sec{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;opacity:.65;margin:12px 0 6px;}'
        + '.bk-seg{display:flex;gap:4px;padding:3px;border-radius:10px;background:rgba(127,127,127,.12);}'
        + '.bk-seg button{flex:1;border:none;border-radius:8px;padding:7px 6px;font-size:12.5px;font-weight:700;background:transparent;color:inherit;cursor:pointer;min-height:0!important;min-width:0!important;opacity:.75;}'
        + '.bk-seg button.on{background:var(--ll-panel,#fff);opacity:1;box-shadow:0 1px 3px rgba(0,0,0,.15);color:#0f766e;}'
        + 'body.dark .bk-seg button.on{background:#273044;color:#5eead4;}'
        + '.bk-hint{font-size:11.5px;line-height:1.45;color:#b45309;margin:6px 2px 0;}'
        + 'body.dark .bk-hint{color:#fbbf24;}'
        + '.bk-svc{border:1.5px solid rgba(127,127,127,.25);border-radius:12px;padding:10px;margin-bottom:8px;}'
        + '.bk-svc-top{display:flex;gap:6px;align-items:center;}'
        + '.bk-in{width:100%;box-sizing:border-box;padding:8px 9px;border:1.5px solid rgba(127,127,127,.3);border-radius:8px;font-size:13px;background:transparent;color:inherit;font-family:inherit;min-width:0;}'
        + 'body.dark .bk-in{background:#1a1f2e;border-color:#334155;}'
        + 'select.bk-in{padding:7px 6px;}'
        + '.bk-del{border:none;background:transparent;color:#dc2626;font-size:15px;cursor:pointer;padding:4px 6px;min-height:0!important;min-width:0!important;}'
        + '.bk-grid{display:grid;grid-template-columns:1fr 1.4fr;gap:6px 8px;margin:8px 0;}'
        + '.bk-grid label{display:flex;flex-direction:column;gap:3px;font-size:11px;font-weight:600;opacity:.85;}'
        + '.bk-grid .bk-len-l{grid-column:1/-1;}'
        + '.bk-len{display:flex;gap:6px;}'
        + '.bk-len-u{flex:1;display:flex;align-items:center;gap:4px;min-width:0;}'
        + '.bk-len-u input{flex:1;min-width:0;width:100%;}'
        + '.bk-len-u small{font-size:11px;font-weight:600;opacity:.75;}'
        + '.bk-len.bad input{border-color:#dc2626!important;}'
        + '.bk-money{display:flex;gap:4px;}'
        + '.bk-money .bk-in:first-child{flex:1;}'
        + '.bk-money select{width:72px;flex-shrink:0;}'
        + '.bk-wl{font-size:11px;font-weight:600;opacity:.85;margin:2px 0 4px;}'
        + '.bk-seg[data-seg=location_mode] button{white-space:nowrap;font-size:12px;padding:7px 2px;}'
        + '.bk-add{width:100%;border:1.5px dashed rgba(13,148,136,.6);border-radius:10px;background:transparent;color:#0f766e;font-size:13px;font-weight:700;padding:9px;cursor:pointer;min-height:0!important;}'
        + 'body.dark .bk-add{color:#5eead4;}'
        + '.bk-adv{margin-top:12px;}'
        + '.bk-adv summary{cursor:pointer;font-size:12.5px;font-weight:700;opacity:.8;padding:4px 0;}'
        + '.bk-set{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;font-size:12.5px;}'
        + '.bk-set .bk-in{width:110px;}'
        + '.bk-links{display:flex;flex-direction:column;gap:2px;margin-top:12px;border-top:1px solid rgba(127,127,127,.18);padding-top:8px;}'
        + '.bk-link{display:flex;align-items:center;justify-content:space-between;width:100%;border:none;background:transparent;color:inherit;font-size:13px;font-weight:600;padding:8px 2px;cursor:pointer;text-align:left;min-height:0!important;}'
        + '.bk-link small{opacity:.6;font-weight:500;margin-left:6px;}'
        + '.bk-err{color:#dc2626;font-size:12.5px;min-height:1em;margin-top:8px;}'
        + '.bk-dlg{width:94%;max-width:460px;max-height:calc(100dvh - 40px);border:none;border-radius:18px;padding:0;box-shadow:0 12px 48px rgba(0,0,0,.28);overflow:hidden;'
        +   'background:var(--ll-panel,#fff);color:var(--ll-paper,#111827);}'
        + '.bk-dlg[open]{display:flex;flex-direction:column;}'
        + 'body.dark .bk-dlg{background:#111827;color:#e5e7eb;}'
        + '.bk-dh{background:#0f766e;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;}'
        + '.bk-dh b{font-size:15px;font-weight:800;}'
        + '.bk-dh small{display:block;font-size:11.5px;opacity:.85;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:300px;}'
        + '.bk-db{padding:10px 18px 4px;overflow-y:auto;flex:1;}'
        + '.bk-df{padding:10px 18px 16px;display:flex;gap:8px;flex-shrink:0;border-top:1px solid rgba(127,127,127,.15);}'
        + '.bk-btn{flex:1;border:none;border-radius:10px;padding:11px;font-size:14px;font-weight:700;cursor:pointer;background:#0f766e;color:#fff;min-height:0!important;}'
        + '.bk-btn.ghost{background:transparent;color:inherit;border:1.5px solid rgba(127,127,127,.3);}'
        + '.bk-btn[disabled]{opacity:.55;cursor:default;}'
        + '.bk-pays{margin:8px 0 2px;}'
        + '.bk-pay{display:flex;align-items:center;gap:6px;font-size:12px;padding:3px 0;cursor:pointer;}'
        + '.bk-pay-off{opacity:.45;cursor:default;}'
        + '.bk-dep{margin:8px 0 2px;}'
        + '.bk-dep-row{display:flex;gap:6px;align-items:center;}'
        + '.bk-dep-row .bk-in{flex:1;min-width:0;}'
        + '.bk-dep-row .bk-seg{flex:0 0 auto;}'
        + '.bk-dep-note{font-size:11px;opacity:.8;margin:5px 0 2px;line-height:1.35;}'
        + '.bk-adds{margin:8px 0 2px;}'
        + '.bk-add-row{display:grid;grid-template-columns:1fr 84px auto auto;gap:6px;align-items:center;margin-bottom:5px;}'
        + '.bk-add-row label{display:flex;align-items:center;gap:3px;font-size:11px;font-weight:600;white-space:nowrap;opacity:.85;}'
        + '.bk-add-more{border:none;background:transparent;color:#0f766e;font-size:12px;font-weight:700;padding:4px 0;cursor:pointer;min-height:0!important;}'
        + 'body.dark .bk-add-more{color:#5eead4;}'
        + '.bk-iname{font-size:14px;font-weight:700;margin-bottom:8px;}'
        + '.bk-idesc{display:block;width:100%;box-sizing:border-box;min-height:52px;resize:vertical;font:inherit;font-size:13px;line-height:1.35;margin-bottom:8px;}'
        + '.llo-desc{font-size:12px;line-height:1.35;opacity:.8;margin-top:3px;white-space:pre-line;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;word-break:break-word;}'
        + '.llo-page .llo-desc{-webkit-line-clamp:6;max-width:34em;margin:6px auto 0;}'
        + '.bk-opt{border:1.5px solid rgba(127,127,127,.25);border-radius:12px;margin-bottom:8px;}'
        + '.bk-opt>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px;cursor:pointer;font-size:13px;font-weight:700;}'
        + '.bk-opt>summary::-webkit-details-marker{display:none;}'
        + '.bk-opt>summary small{font-weight:500;opacity:.7;}'
        + '.bk-opt[open]>summary{display:none;}'
        + '.bk-opt>.bk-svc{border:none;margin:0;}'
        + '.bk-ihead{font-size:12px;font-weight:800;margin:10px 2px 6px;opacity:.8;}';
    CSS += ''
        + '.bk-chips{display:flex;flex-direction:column;gap:6px;margin:14px 0 4px;}'
        + '.bk-chips-h{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;opacity:.65;}'
        + '.bk-chip{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:10px 12px;border:1.5px solid rgba(13,148,136,.35);border-radius:12px;background:rgba(13,148,136,.07);color:inherit;cursor:pointer;font-family:inherit;min-height:0!important;}'
        + '.bk-chip b{font-size:13.5px;}'
        + '.bk-chip small{font-size:11.5px;opacity:.75;text-align:right;}'
        + '.bk-chip.alt{justify-content:center;border-style:dashed;background:transparent;font-size:12.5px;font-weight:600;}'
        // A booking item's options, as rows on its card (11-30).
        + '.llo-opts{display:flex;flex-direction:column;gap:5px;margin-top:8px;width:100%;max-width:340px;}'
        + '.llo-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:8px 11px;border:1.5px solid rgba(253,158,2,.45);border-radius:10px;background:rgba(253,158,2,.08);color:inherit;font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-align:left;min-height:0!important;}'
        + '.llo-opt small{font-weight:500;font-size:11.5px;opacity:.8;white-space:nowrap;}'
        + '.llo-bk-many{align-items:flex-start;}'
        + '.llo-bk-many .llo-sub{white-space:normal;}';
    function ensureCss() {
        if (document.getElementById('bkCss')) return;
        var st = document.createElement('style');
        st.id = 'bkCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    // ── The editor ─────────────────────────────────────────────────────────
    // ctx: {st, inForm, noteId, title, onChange}
    function seg(name, val, opts, idx) {
        return '<div class="bk-seg" role="radiogroup" data-seg="' + name + '"' + (idx != null ? ' data-i="' + idx + '"' : '') + '>'
            + opts.map(function (o) {
                return '<button type="button" role="radio" aria-checked="' + (o[0] === val) + '" data-v="' + o[0] + '"'
                    + (o[0] === val ? ' class="on"' : '') + '>' + o[1] + '</button>';
            }).join('') + '</div>';
    }
    // Length as days / hours / minutes boxes (owner 12-03), in place of a
    // fixed list that stopped at 8 hours.
    function lenInputs(v) {
        var p = lenParts(v || 60);
        function box(k, val, max, unit, aria) {
            return '<span class="bk-len-u"><input class="bk-in" data-len="' + k + '" type="number" min="0" max="' + max
                + '" step="1" inputmode="numeric" placeholder="0" aria-label="' + esc(llT(aria)) + '" value="' + (val || '') + '">'
                + '<small>' + esc(llT(unit)) + '</small></span>';
        }
        return '<div class="bk-len">' + box('d', p.d, 30, 'days', 'Days') + box('h', p.h, 23, 'hrs', 'Hours')
            + box('m', p.m, 59, 'min', 'Minutes') + '</div>';
    }
    function curOptions(v) {
        var C = CURRENCIES.slice();
        if (v && C.indexOf(v) < 0) C.push(v);
        return C.map(function (c) { return '<option' + (c === v ? ' selected' : '') + '>' + c + '</option>'; }).join('');
    }
    function serviceHtml(s, i, isProfile, alone, asOption) {
        var where = WHERE.map(function (w) { return [w[0], w[1] + ' ' + w[2]]; });
        // `alone`: the library card holding this one service (10-19). Its ✕
        // is the tile's two-tap remove, and putting the card away unnamed
        // drops it, so the card carries no delete of its own.
        return '<div class="bk-svc" data-i="' + i + '">'
            + '<div class="bk-svc-top"><input class="bk-in" data-sf="title" maxlength="80" placeholder="'
            + esc(asOption ? llT('Option — e.g. 60 min') : llT('Name it — e.g. 1-hour lesson')) + '"'
            + (asOption ? ' aria-label="' + esc(llT('Option')) + '"' : '') + ' value="' + esc(s.title) + '">'
            + (alone ? '' : '<button type="button" class="bk-del" data-act="del" aria-label="'
               + esc(asOption ? llT('Remove this option') : llT('Remove this service')) + '">✕</button>') + '</div>'
            + '<div class="bk-grid">'
            + '<label class="bk-len-l">Length' + lenInputs(s.duration_mins) + '</label>'
            + '<label>Price each<span class="bk-money"><input class="bk-in" data-sf="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Free" value="' + esc(s.price || '') + '">'
            + '<select class="bk-in" data-sf="currency">' + curOptions(s.currency) + '</select></span></label>'
            + '<label>Spots per time<input class="bk-in" data-sf="capacity" type="number" min="1" step="1" inputmode="numeric" placeholder="No limit" value="' + esc(s.capacity || '') + '"></label>'
            + '<label>Price in Loops<input class="bk-in" data-sf="loops_price" type="number" min="0" step="1" inputmode="numeric" placeholder="—" value="' + esc(s.loops_price || '') + '"></label>'
            + '</div>'
            + modesHtml(s, i)
            + depositHtml(s, i)
            + (isProfile ? ''
               : '<div class="bk-wl">Where</div>' + seg('location_mode', s.location_mode || 'host', where, i))
            + addonsHtml(s, i)
            + '</div>';
    }
    // How this one may be paid (owner 10-19). The booking route used to take
    // the client's word for it — alone among the money routes — so this is both
    // a host control and the thing that closes that hole. 'Directly with you'
    // is the old 'message' checkout, which existed only as a silent fallback.
    var PAY_WAYS = [
        ['leelapay', '💳', 'Card & wallets'],
        ['loops', '🔄', 'Loops'],
        ['message', '🤝', 'Directly with you']
    ];
    function serviceModes(s) {
        if (s.checkout_modes && s.checkout_modes.length) return s.checkout_modes;
        var implied = [];
        if (s.price) implied.push('leelapay');
        if (s.loops_price) implied.push('loops');
        implied.push('message');
        return implied;
    }
    function modesHtml(s, i) {
        if (!s.price && !s.loops_price) return '';     // nothing to pay
        var on = serviceModes(s);
        return '<div class="bk-pays"><div class="bk-wl">' + llT('Ways to pay') + '</div>'
            + PAY_WAYS.map(function (w) {
                var dis = (w[0] === 'leelapay' && !s.price) || (w[0] === 'loops' && !s.loops_price);
                return '<label class="bk-pay' + (dis ? ' bk-pay-off' : '') + '">'
                    + '<input type="checkbox" data-cm="' + w[0] + '"'
                    + (on.indexOf(w[0]) >= 0 && !dis ? ' checked' : '')
                    + (dis ? ' disabled' : '') + '>'
                    + '<span>' + w[1] + ' ' + llT(w[2]) + '</span></label>';
            }).join('')
            + '</div>';
    }
    // Part of the price up front, and who collects the rest (owner 10-19).
    // Only on a cash price: Loops pay in full, and a booking that takes no
    // money has nothing to take part of.
    function depositHtml(s, i) {
        if (!s.price) return '';
        var cur = s.currency || 'USD';
        var sym = money(1, cur).replace(/1(\.00)?$/, '') || '$';
        var kind = s.deposit_kind || 'pct';
        var on = !!(s.deposit_kind && s.deposit_value);
        var h = '<div class="bk-dep">'
            + '<div class="bk-wl">' + llT('Deposit') + '</div>'
            + '<div class="bk-dep-row">'
            + '<input class="bk-in" data-sf="deposit_value" type="number" min="0" step="0.01"'
            + ' inputmode="decimal" placeholder="' + llT('No deposit') + '"'
            + ' value="' + esc(s.deposit_value || '') + '">'
            + seg('deposit_kind', kind, [['pct', '%'], ['fixed', sym]], i)
            + '</div>';
        if (on) {
            h += '<div class="bk-wl">' + llT('The rest') + '</div>'
               + seg('balance_mode', s.balance_mode || 'host', [
                   ['host', '🤝 ' + llT('They pay you')],
                   ['platform', '💳 ' + llT('Charge it here')]], i)
               + '<div class="bk-dep-note">' + esc(depositWords(s)) + '</div>';
        }
        return h + '</div>';
    }
    // The same two numbers the booker will be shown. The server splits again
    // from the real total (party size, add-ons) with the same rule — this is
    // the one-person preview, so a host can see what they just set up.
    function depositWords(s) {
        var cents = Math.round((+s.price || 0) * 100);
        var dep = s.deposit_kind === 'fixed'
            ? Math.round((+s.deposit_value || 0) * 100)
            : Math.round(cents * Math.max(0, Math.min(100, +s.deposit_value || 0)) / 100);
        dep = Math.max(dep, 50);
        if (!dep || dep >= cents) return llT('That is the whole price — they pay it all up front.');
        var bal = cents - dep;
        var d = money(dep / 100, s.currency), b = money(bal / 100, s.currency);
        return (s.balance_mode === 'platform')
            ? llT('They pay {dep} now; {bal} is charged here when you mark it done.', {dep: d, bal: b})
            : llT('They pay {dep} now; {bal} they settle with you.', {dep: d, bal: b});
    }
    // Extras a booker can tick on top — a second hour, a lesson for the guests.
    function addonsHtml(s, i) {
        var A = s.addons || [];
        return '<div class="bk-adds">'
            + (A.length ? '<div class="bk-wl">Add-ons</div>' : '')
            + A.map(function (a, j) {
                return '<div class="bk-add-row" data-j="' + j + '">'
                    + '<input class="bk-in" data-af="name" maxlength="60" placeholder="e.g. Second hour" value="' + esc(a.name) + '">'
                    + '<input class="bk-in" data-af="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Price" value="' + esc(a.price || '') + '">'
                    + '<label><input type="checkbox" data-af="per_person"' + (a.per_person ? ' checked' : '') + '> each</label>'
                    + '<button type="button" class="bk-del" data-act="deladd" aria-label="Remove this add-on">✕</button></div>';
            }).join('')
            + (A.length < 10 ? '<button type="button" class="bk-add-more" data-act="addadd">＋ Add-on</button>' : '')
            + '</div>';
    }
    // The note form in library mode: each service is an item there (10-19).
    function libMode(ctx) { return !!(ctx && ctx.inForm && document.body.classList.contains('nm-lib')); }
    function render(mount, ctx) {
        ensureCss();
        var st = ctx.st;
        if (ctx.onlyItem != null) {
            // One booking item, in the note's library (11-30): its name, then
            // its options — one open to edit, the rest a line each — and
            // "＋ Add an option".
            var it = itemOf(st, ctx.onlyItem);
            var opts = itemOptions(st, ctx.onlyItem);
            if (!it || !opts.length) { mount.innerHTML = ''; mount._bkCtx = ctx; return; }
            if (!opts.some(function (o) { return o._open; })) opts[opts.length - 1]._open = true;
            var oh = '<div class="bk bk-item">'
                + '<input class="bk-in bk-iname" data-if="title" maxlength="200" placeholder="'
                + esc(llT('Name it — e.g. Massage')) + '" value="' + esc(it.title || '') + '">'
                + '<textarea class="bk-in bk-idesc" data-if="desc" maxlength="1000" rows="2" aria-label="'
                + esc(llT('Description')) + '" placeholder="'
                + esc(llT('Describe it — what\'s included, what to bring')) + '">' + esc(it.desc || '') + '</textarea>'
                + (opts.length > 1 ? '<div class="bk-wl">' + esc(llT('Options')) + '</div>' : '');
            opts.forEach(function (o) {
                var i = st.services.indexOf(o);
                var body = serviceHtml(o, i, st.isProfile, opts.length === 1, true);
                if (opts.length === 1) { oh += body; return; }
                oh += '<details class="bk-opt" data-i="' + i + '"' + (o._open ? ' open' : '') + '>'
                    + '<summary><span>' + esc(String(o.title || '').trim() || llT('Unnamed option')) + '</span>'
                    + '<small>' + esc(serviceLine(o)) + ' ›</small></summary>' + body + '</details>';
            });
            oh += '<button type="button" class="bk-add" data-act="addopt">＋ ' + esc(llT('Add an option')) + '</button>'
                + '<div class="bk-err" aria-live="polite"></div></div>';
            mount.innerHTML = oh;
            if (!mount._bkBound) bind(mount);
            mount._bkCtx = ctx;
            return;
        }
        var lib = libMode(ctx);
        var h = '<div class="bk">'
            + '<label class="bk-switch"><span><b>Take bookings</b><small>'
            + (st.isProfile ? 'People can book time with you' : 'People can book a time here') + '</small></span>'
            + '<input type="checkbox" data-f="enabled"' + (st.enabled ? ' checked' : '') + '></label>';
        if (st.enabled) {
            var anyChoice = st.services.some(function (s) { return s.location_mode !== 'host'; });
            h += '<div class="bk-sec">Approval</div>'
                + seg('mode', st.mode, [['open', 'Instant'], ['by_request', 'I approve each']])
                + (anyChoice && st.mode === 'open'
                    ? '<div class="bk-hint">Someone can choose where to meet — you may want to approve each booking.</div>' : '')
                + '<div class="bk-sec">What can be booked</div>'
                + (st.isProfile ? '<div class="bk-hint" style="color:inherit;opacity:.75;margin:0 2px 8px">'
                    + llT('🗺 They choose where to meet — your profile pin is where you are, never a place to meet.') + ' '
                    + llT('For a place of your own, take bookings on a note there; it shows on your profile.') + '</div>' : '')
                + (lib
                    // Each service is an item in the library: listed there,
                    // edited there, and added from here or the ＋ menu.
                    ? '<div class="bk-hint" style="color:inherit;opacity:.75;margin:0 2px 8px">'
                      + esc(st.services.length
                            ? llT(st.services.length === 1 ? '{n} service — in the library' : '{n} services — in the library',
                                  {n: st.services.length})
                            : llT('Nothing to book yet — add a service.')) + '</div>'
                      + '<button type="button" class="bk-add" data-act="libadd">＋ Add a service</button>'
                    : st.services.map(function (s, i) {
                        // An item's name above its options, when it has more
                        // than one or a name of its own (11-30).
                        var prev = st.services[i - 1];
                        var head = '';
                        if (s.item && (!prev || prev.item !== s.item)) {
                            var _it = itemOf(st, s.item);
                            if ((_it && _it.title) || itemOptions(st, s.item).length > 1)
                                head = '<div class="bk-ihead">📅 ' + esc(itemName(st, s.item)) + '</div>';
                        }
                        return head + serviceHtml(s, i, st.isProfile);
                    }).join('')
                      + '<button type="button" class="bk-add" data-act="add">＋ Add a service</button>')
                + '<details class="bk-adv"' + (st.cap || st.share ? ' open' : '') + '><summary>More</summary>'
                + '<div class="bk-set"><span>Most people here at once<br><small style="opacity:.65">across every service</small></span>'
                + '<input class="bk-in" data-f="cap" type="number" min="1" step="1" inputmode="numeric" placeholder="No limit" value="' + esc(st.cap || '') + '"></div>'
                + '<div class="bk-set"><span>Start times every</span><select class="bk-in" data-f="win">'
                + [15, 30, 60].concat([15, 30, 60].indexOf(+st.win) < 0 ? [+st.win] : []).map(function (m) {
                    return '<option value="' + m + '"' + (m === +st.win ? ' selected' : '') + '>' + lenLabel(m) + '</option>';
                }).join('') + '</select></div>'
                + '<label class="bk-set"><span>Show visitors when I\'m busy</span><input type="checkbox" data-f="share"' + (st.share ? ' checked' : '') + '></label>'
                + (st.isProfile ? '' : '<label class="bk-set"><span>List it on my profile</span><input type="checkbox" data-f="onProfile"' + (st.onProfile !== false ? ' checked' : '') + '></label>')
                + '</details>';
        }
        h += '<div class="bk-links">'
            + '<button type="button" class="bk-link" data-go="hours">Open hours<span>›</span></button>'
            + '<button type="button" class="bk-link" data-go="terms">Contract<span>›</span></button>'
            + '<button type="button" class="bk-link" data-go="split">Payment split<span>›</span></button>'
            + (ctx.noteId && !ctx.inForm ? '<button type="button" class="bk-link" data-go="calendar">Requests &amp; calendar<span>›</span></button>' : '')
            + '</div><div class="bk-err" aria-live="polite"></div></div>';
        mount.innerHTML = h;
        if (!mount._bkBound) bind(mount);
        mount._bkCtx = ctx;
    }
    function changed(mount, rerender) {
        var ctx = mount._bkCtx;
        ctx.st.dirty = true;
        if (rerender) render(mount, ctx);
        var e = mount.querySelector('.bk-err'); if (e) e.textContent = '';
        if (ctx.onChange) ctx.onChange(ctx.st);
    }
    function bind(mount) {
        mount._bkBound = true;
        mount.addEventListener('click', function (ev) {
            var ctx = mount._bkCtx; if (!ctx) return;
            var st = ctx.st;
            var b = ev.target.closest('button'); if (!b || !mount.contains(b)) return;
            var sg = b.closest('[data-seg]');
            if (sg && b.dataset.v) {
                var _sn = sg.dataset.seg;
                if (_sn === 'mode') st.mode = b.dataset.v;
                else if (_sn === 'deposit_kind' || _sn === 'balance_mode') {
                    st.services[+sg.dataset.i][_sn] = b.dataset.v;
                } else st.services[+sg.dataset.i].location_mode = b.dataset.v;
                changed(mount, true);
                return;
            }
            if (b.dataset.act === 'addopt') {
                var _k = ctx.onlyItem;
                var _os = itemOptions(st, _k);
                var _last = _os[_os.length - 1];
                var ns = newService(st, _k);
                // An option is named for its length until the host names it.
                if (_last) {
                    ns.duration_mins = _last.duration_mins; ns.currency = _last.currency;
                    ns.location_mode = _last.location_mode;
                }
                ns.title = lenLabel(ns.duration_mins); ns._autoLabel = true;
                _os.forEach(function (o) { o._open = false; });
                ns._open = true;
                st.services.splice(_last ? st.services.indexOf(_last) + 1 : st.services.length, 0, ns);
                changed(mount, true);
                var _ins = mount.querySelector('details[open] [data-sf="title"]');
                if (_ins) { try { _ins.focus(); _ins.select(); } catch (e) {} }
                return;
            }
            if (b.dataset.act === 'libadd') {
                if (window._nfOpenService) window._nfOpenService(-1);
                return;
            }
            if (b.dataset.act === 'add') {
                st.services.push(newService(st));
                changed(mount, true);
                var ins = mount.querySelectorAll('[data-sf="title"]');
                if (ins.length) ins[ins.length - 1].focus();
                return;
            }
            if (b.dataset.act === 'del') {
                var _gone = st.services.splice(+b.closest('.bk-svc').dataset.i, 1)[0];
                // An item left with no options goes with its last one.
                if (_gone && _gone.item && !itemOptions(st, _gone.item).length)
                    st.items = (st.items || []).filter(function (x) { return x.key !== _gone.item; });
                changed(mount, true);
                return;
            }
            if (b.dataset.act === 'addadd') {
                var sv = st.services[+b.closest('.bk-svc').dataset.i];
                (sv.addons = sv.addons || []).push({name: '', price: null, per_person: false});
                changed(mount, true);
                var rows = b.closest('.bk-svc').parentNode
                    .querySelectorAll('.bk-svc[data-i="' + st.services.indexOf(sv) + '"] [data-af="name"]');
                if (rows.length) rows[rows.length - 1].focus();
                return;
            }
            if (b.dataset.act === 'deladd') {
                var sv2 = st.services[+b.closest('.bk-svc').dataset.i];
                sv2.addons.splice(+b.closest('.bk-add-row').dataset.j, 1);
                changed(mount, true);
                return;
            }
            if (b.dataset.go) go(ctx, b.dataset.go);
        });
        // One option open at a time in an item card: opening one folds the rest.
        mount.addEventListener('toggle', function (ev) {
            var ctx = mount._bkCtx, d = ev.target;
            if (!ctx || !d.classList || !d.classList.contains('bk-opt')) return;
            var o = ctx.st.services[+d.dataset.i];
            if (!o || !!o._open === d.open) return;
            if (d.open) {
                itemOptions(ctx.st, o.item).forEach(function (x) { x._open = false; });
                o._open = true;
                render(mount, ctx);
            } else o._open = false;
        }, true);
        function field(ev) {
            var ctx = mount._bkCtx; if (!ctx) return;
            var el = ev.target, st = ctx.st;
            if (el.dataset.if === 'title' || el.dataset.if === 'desc') {
                var _ci = itemOf(st, ctx.onlyItem);
                if (_ci) { _ci[el.dataset.if] = el.value; changed(mount, false); }
                return;
            }
            if (el.dataset.f === 'enabled') {
                st.enabled = el.checked;
                if (st.enabled && !st.services.length && !st.cap) {
                    // In the library, a first service is a card to fill in.
                    if (libMode(ctx) && window._nfOpenService) {
                        changed(mount, true);
                        window._nfOpenService(-1);
                        return;
                    }
                    st.services.push(newService(st));
                }
                changed(mount, true);
                return;
            }
            if (el.dataset.f === 'cap') { st.cap = el.value ? +el.value : null; return changed(mount, false); }
            if (el.dataset.f === 'win') { st.win = +el.value || 60; return changed(mount, false); }
            if (el.dataset.f === 'share') { st.share = el.checked; return changed(mount, false); }
            if (el.dataset.f === 'onProfile') { st.onProfile = el.checked; st.visTouched = true; return changed(mount, false); }
            var cm = el.dataset.cm;
            if (cm) {
                var svcM = el.closest('.bk-svc');
                var sm = st.services[+svcM.dataset.i];
                var cur = serviceModes(sm).slice();
                var at = cur.indexOf(cm);
                if (el.checked && at < 0) cur.push(cm);
                if (!el.checked && at >= 0) cur.splice(at, 1);
                if (!cur.length) {
                    // Unticking the last one would make the service unbookable,
                    // which the server refuses too — so put it back rather than
                    // let the host save something that cannot be used.
                    el.checked = true;
                    return;
                }
                sm.checkout_modes = cur;
                sm._cmTouched = true;
                changed(mount, false);
                return;
            }
            var af = el.dataset.af;
            if (af) {
                var a = st.services[+el.closest('.bk-svc').dataset.i].addons[+el.closest('.bk-add-row').dataset.j];
                a[af] = af === 'name' ? el.value : af === 'per_person' ? el.checked
                      : (el.value === '' ? null : +el.value);
                changed(mount, false);
                return;
            }
            if (el.dataset.len) {
                var svcL = el.closest('.bk-svc'), sL = st.services[+svcL.dataset.i];
                var wrap = el.closest('.bk-len');
                function lv(k) { var x = wrap.querySelector('[data-len="' + k + '"]'); return Math.max(0, Math.floor(+(x && x.value) || 0)); }
                var tot = lv('d') * 1440 + lv('h') * 60 + lv('m');
                // Nothing at all, or past the limit, isn't a length: the boxes
                // go red and the last good length stands until it's fixed.
                var okL = tot >= 1 && tot <= BK_MAX_MINS;
                wrap.classList.toggle('bad', !okL);
                if (!okL) return;
                sL.duration_mins = tot;
                if (sL._autoLabel) {
                    // An option still named for its length follows it — just the
                    // name box, so the caret stays in the box being typed in.
                    sL.title = lenLabel(tot);
                    var tIn = svcL.querySelector('[data-sf="title"]');
                    if (tIn) tIn.value = sL.title;
                }
                // The option's folded row, seen once it's closed, says it too.
                var sumL = svcL.closest('details') && svcL.closest('details').querySelector(':scope>summary');
                if (sumL) {
                    var sp = sumL.querySelector('span'), sm = sumL.querySelector('small');
                    if (sp) sp.textContent = String(sL.title || '').trim() || llT('Unnamed option');
                    if (sm) sm.textContent = serviceLine(sL) + ' ›';
                }
                changed(mount, false);
                return;
            }
            var sf = el.dataset.sf;
            if (sf) {
                var svc0 = el.closest('.bk-svc');
                var s = st.services[+svc0.dataset.i];
                s[sf] = (sf === 'title' || sf === 'currency') ? el.value
                      : (el.value === '' ? null : +el.value);
                if (sf === 'title') s._autoLabel = false;
                // An option still named for its length follows the length.
                var _relabel = sf === 'duration_mins' && s._autoLabel;
                if (_relabel) s.title = lenLabel(s.duration_mins);
                changed(mount, _relabel);
                if (_relabel) return;
                // The deposit sentence is the only thing here that restates a
                // number back to the host, so it has to follow the typing. A
                // full re-render would take the caret out of the input, so just
                // this line is rewritten.
                if (sf === 'deposit_value' || sf === 'price' || sf === 'currency') {
                    var noteEl = svc0.querySelector('.bk-dep-note');
                    if (noteEl) noteEl.textContent = depositWords(s);
                    // A first deposit typed into an empty field reveals the
                    // rest of the row, which does need the re-render.
                    if (sf === 'deposit_value' && s.deposit_value
                            && !svc0.querySelector('[data-seg="balance_mode"]')) {
                        s.deposit_kind = s.deposit_kind || 'pct';
                        changed(mount, true);
                        var again = mount.querySelector('.bk-svc[data-i="' + svc0.dataset.i + '"] [data-sf="deposit_value"]');
                        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
                    }
                }
            }
        }
        mount.addEventListener('input', field);
        mount.addEventListener('change', function (ev) {
            if (ev.target.tagName === 'SELECT' || ev.target.type === 'checkbox') field(ev);
        });
    }
    // The settings this panel points at rather than copies.
    function go(ctx, where) {
        if (ctx.inForm) {
            // The terms moved out of Selling into their own Contract panel (12-04).
            var key = where === 'hours' ? 'time' : where === 'terms' ? 'contract' : 'selling';
            if (document.body.classList.contains('nm-lib') && window._nfOpenPanel) window._nfOpenPanel(key);
            else if (window._nmShowSetting) window._nmShowSetting(key);
            return;
        }
        closeDialog();
        if (!window._openLp) return;
        window._openLp(ctx.noteId, ctx.title || '');
        if (where !== 'calendar' && window._lpTab) window._lpTab('settings');
    }

    // ── In the note form ───────────────────────────────────────────────────
    var _form = null;
    function formMount() { return document.getElementById('bkFormMount'); }
    function formRender() {
        var m = formMount();
        if (!m) return;
        if (!_form) _form = {st: fromNote(null), inForm: true};
        _form.onChange = function () { if (window._nmSyncSectionBadges) try { window._nmSyncSectionBadges(); } catch (e) {} };
        render(m, _form);
    }
    function loadForForm(note) {
        _form = {st: fromNote(note), inForm: true, noteId: note && note.id};
        formRender();
        syncBadge();
        if (window._nfAfterBkChange) window._nfAfterBkChange();
    }
    function resetForm(opts) {
        var st = fromNote(null);
        st.isProfile = !!(opts && opts.isProfile);
        _form = {st: st, inForm: true};
        formRender();
        syncBadge();
        if (window._nfAfterBkChange) window._nfAfterBkChange();
    }
    // ── A service as a library item (10-19) ────────────────────────────────
    // The note form's library card edits ONE service of the same draft the
    // ⚙ → Booking panel holds — same state object, same bind — so the card
    // and the panel cannot disagree. note-form.js owns the card and the tiles.
    function ensureForm() { if (!_form) { _form = {st: fromNote(null), inForm: true}; } return _form; }
    function afterFormChange() {
        syncBadge();
        if (window._nmSyncSectionBadges) try { window._nmSyncSectionBadges(); } catch (e) {}
        if (window._nfAfterBkChange) window._nfAfterBkChange();
    }
    function formServices() { return _form ? _form.st.services : []; }
    // The library card edits one booking ITEM (11-30): a new one starts as
    // one empty option, and an item no one named is dropped when it closes.
    function formItems() { return _form ? (_form.st.items || []) : []; }
    function formItemOptions(key) { return _form ? itemOptions(_form.st, key) : []; }
    function formItemName(key) { return _form ? itemName(_form.st, key) : ''; }
    function formItem(key) { return _form ? itemOf(_form.st, key) : null; }
    // Named by the host: the item itself, or any option they labelled.
    function formItemFilled(key) {
        var it = formItem(key);
        if (!it) return false;
        if (String(it.title || '').trim()) return true;
        return formItemOptions(key).some(function (s) { return String(s.title || '').trim() && !s._autoLabel; });
    }
    function formAddItem() {
        var st = ensureForm().st;
        var s = newService(st);
        // Its first option is named for its length until the host names it;
        // a card no one named is still dropped (formItemFilled skips that).
        s.title = lenLabel(s.duration_mins); s._autoLabel = true;
        st.services.push(s);
        st.enabled = true;
        st.dirty = true;
        formRender();
        afterFormChange();
        return s.item;
    }
    function formRemoveItem(key) {
        var st = ensureForm().st;
        st.services = st.services.filter(function (s) { return s.item !== key; });
        st.items = (st.items || []).filter(function (x) { return x.key !== key; });
        if (!st.services.length && !st.cap) st.enabled = false;
        st.dirty = true;
        formRender();
        afterFormChange();
    }
    // Closing an item's card: options left without a label go (an item
    // with none left goes too); the rest stay for the note's save.
    function formTidyItem(key) {
        var st = ensureForm().st;
        var before = st.services.length;
        st.services = st.services.filter(function (s) { return s.item !== key || String(s.title || '').trim(); });
        if (!itemOptions(st, key).length) st.items = (st.items || []).filter(function (x) { return x.key !== key; });
        itemOptions(st, key).forEach(function (s) { s._open = false; });
        if (st.services.length !== before) {
            if (!st.services.length && !st.cap) st.enabled = false;
            st.dirty = true;
            formRender();
        }
        afterFormChange();
    }
    function formRemoveService(i) {
        var st = ensureForm().st;
        if (i < 0 || i >= st.services.length) return;
        var gone = st.services.splice(i, 1)[0];
        if (gone && gone.item && !itemOptions(st, gone.item).length)
            st.items = (st.items || []).filter(function (x) { return x.key !== gone.item; });
        if (!st.services.length && !st.cap) st.enabled = false;
        st.dirty = true;
        formRender();
        afterFormChange();
    }
    function renderItemCard(mount, key) {
        if (!mount) return;
        var st = ensureForm().st;
        render(mount, {st: st, inForm: true, noteId: _form.noteId, onlyItem: key,
                       onChange: function () {
                           syncBadge();
                           if (window._nmSyncSectionBadges) try { window._nmSyncSectionBadges(); } catch (e) {}
                       }});
        var t = mount.querySelector('[data-if="title"]');
        if (t && !t.value) setTimeout(function () { try { t.focus(); } catch (e) {} }, 40);
    }
    function serviceLine(s) {
        return [lenLabel(s.duration_mins), s.price ? money(s.price, s.currency)
                : s.loops_price ? llT('{n} Loops', {n: s.loops_price}) : llT('Free')].join(' · ');
    }
    // One line for an item: its one option's, or "3 options · from $40".
    function optionsLine(opts) {
        if (!opts || !opts.length) return '';
        if (opts.length === 1) return serviceLine(opts[0]);
        var priced = opts.filter(function (o) { return +o.price > 0; });
        var bits = [llT('{n} options', {n: opts.length})];
        if (priced.length) {
            var lo = priced.reduce(function (a, b) { return +b.price < +a.price ? b : a; });
            bits.push(llT('from {price}', {price: money(lo.price, lo.currency)}));
        } else bits.push(llT('Free'));
        return bits.join(' · ');
    }
    function itemLine(key) { return optionsLine(formItemOptions(key)); }

    function syncBadge() {
        var b = document.getElementById('nmSecBookingBadge');
        if (!b) return;
        var s = summaryOf(_form && _form.st);
        b.textContent = s;
        b.style.display = s ? '' : 'none';
    }

    // ── Stand-alone ────────────────────────────────────────────────────────
    var _dlg = null;
    function closeDialog() {
        var d = document.getElementById('bkDialog');
        if (d && d.open) d.close();
    }
    function noteTitle(n) {
        return ((n && n.text) || '').trim().split('\n')[0].slice(0, 60) || (n && n.place_name) || 'this note';
    }
    function openDialog(noteId, opts) {
        opts = opts || {};
        ensureCss();
        var d = document.getElementById('bkDialog');
        if (!d) {
            d = document.createElement('dialog');
            d.id = 'bkDialog';
            d.className = 'bk-dlg';
            document.body.appendChild(d);
        }
        var nd = window.noteById && window.noteById.get && window.noteById.get(+noteId);
        var title = opts.title || noteTitle(nd);
        d.innerHTML = '<div class="bk-dh"><div style="min-width:0"><b>📅 Booking</b><small>' + esc(title) + '</small></div>'
            + '<button class="ll-x" type="button" data-close aria-label="Close"><i class="ll-i ll-i-close" aria-hidden="true"></i></button></div>'
            + '<div class="bk-db"><div style="opacity:.6;padding:18px 0;text-align:center">Loading…</div></div>'
            + '<div class="bk-df"><button type="button" class="bk-btn ghost" data-close>Cancel</button>'
            + '<button type="button" class="bk-btn" data-save disabled>Save</button></div>';
        d.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = closeDialog; });
        if (!d.open) d.showModal();
        var body = d.querySelector('.bk-db'), save = d.querySelector('[data-save]');
        fetch('/api/note/' + noteId + '/booking').then(function (r) { return r.json(); }).then(function (j) {
            if (!j || !j.booking) { body.innerHTML = '<div class="bk-err">' + esc((j && j.error) || 'Could not load the booking setup.') + '</div>'; return; }
            var b = j.booking;
            if (!opts.title && b.title) {
                var sm = d.querySelector('.bk-dh small'); if (sm) sm.textContent = b.title;
                title = b.title;
            }
            var st = fromNote({scheduling_mode: b.scheduling_mode, slot_types: b.services,
                               booking_capacity: b.booking_capacity, booking_window_mins: b.booking_window_mins,
                               booking_price: b.booking_price, loops_booking_price: b.loops_booking_price,
                               booking_currency: b.booking_currency, share_availability: b.share_availability,
                               show_on_profile: b.show_on_profile,
                               is_live_profile: b.is_live_profile || opts.liveProfile});
            _dlg = {st: st, inForm: false, noteId: +noteId, title: title,
                    onChange: function () { save.disabled = false; }};
            render(body, _dlg);
            save.disabled = false;
        }).catch(function () { body.innerHTML = '<div class="bk-err">Could not load the booking setup.</div>'; });
        save.onclick = function () {
            if (!_dlg) return;
            var err = body.querySelector('.bk-err');
            var p = problem(_dlg.st);
            if (p) { if (err) err.textContent = p; return; }
            save.disabled = true; save.textContent = 'Saving…';
            fetch('/api/note/' + noteId + '/booking', {
                method: 'PUT', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload(_dlg.st))
            }).then(function (r) { return r.json().then(function (j) { j._ok = r.ok; return j; }); }).then(function (j) {
                save.textContent = 'Save';
                if (!j._ok || !j.success) { save.disabled = false; if (err) err.textContent = j.error || 'Could not save.'; return; }
                applyToNote(+noteId, j.booking);
                closeDialog();
                toast(j.booking.enabled ? '📅 Bookings set' : 'Bookings off');
                if (window._llRefreshNote) try { window._llRefreshNote(+noteId); } catch (e) {}
                if (opts.onSaved) opts.onSaved(j.booking);
            }).catch(function () { save.disabled = false; save.textContent = 'Save'; if (err) err.textContent = 'Could not save.'; });
        };
    }
    // What the page already holds for this note, brought up to date so every
    // surface reads the new setup without a refetch.
    function applyToNote(noteId, b) {
        var nd = window.noteById && window.noteById.get && window.noteById.get(noteId);
        if (!nd || !b) return;
        nd.scheduling_mode = b.scheduling_mode;
        nd.share_availability = b.share_availability;
        nd.booking_capacity = b.booking_capacity;
        nd.booking_window_mins = b.booking_window_mins;
        nd.booking_price = b.booking_price;
        nd.loops_booking_price = b.loops_booking_price;
        nd.slot_types = b.services;
        nd.bookable = !!b.enabled;
    }

    // The services as a column of tappable rows — the full note's booking
    // block. `before` runs first (the reader closes itself).
    function chipsHtml(n, opts) {
        opts = opts || {};
        if (!window.llBookable(n)) return '';
        ensureCss();
        var pre = opts.before || '', owner = !!n.is_owner, sts = n.slot_types || [];
        var rows = sts.map(function (st) {
            var meta = [lenLabel(st.duration_mins), st.price ? money(st.price, st.currency)
                        : st.loops_price ? llT('{n} Loops', {n: st.loops_price}) : llT('Free')];
            if (st.location_mode === 'customer') meta.push(llT('🗺 you pick where'));
            else if (st.location_mode === 'either') meta.push(llT('📍 or you pick'));
            return '<button type="button" class="bk-chip" onclick="' + pre + 'window._noteBookSlot(' + (+n.id) + ',' + (+st.id) + (owner ? ',true' : '') + ')">'
                + '<b>' + esc(st.name || st.title) + '</b><small>' + esc(meta.join(' · ')) + '</small></button>';
        }).join('');
        if (!sts.length) {
            var bits = [];
            if (n.booking_capacity) bits.push(n.booking_capacity + ' spots per time');
            bits.push(n.booking_price ? money(n.booking_price, n.booking_currency) + ' each' : 'Free');
            rows = '<button type="button" class="bk-chip" onclick="' + pre + 'window._notePlanBtn(' + (+n.id) + ',' + owner + ',\'' + esc(n.scheduling_mode || 'open') + '\')">'
                + '<b>Book a visit</b><small>' + esc(bits.join(' · ')) + '</small></button>';
        } else if (!owner) {
            rows += '<button type="button" class="bk-chip alt" onclick="' + pre + 'window._noteProposeBooking(' + (+n.id) + ')">✏️ Propose a different time…</button>';
        }
        return '<div class="bk-chips"><div class="bk-chips-h">📅 '
            + esc(opts.title || llT(owner ? 'Booking — what visitors see' : n.scheduling_mode === 'by_request' ? 'Book here · the host confirms' : 'Book here'))
            + '</div>' + rows + '</div>';
    }

    // ── A service as a library item (10-19) ────────────────────────────────
    // Each service is one item in its note's library (note_media 'booking',
    // carrying the service as `m.booking`), drawn in the same three sizes an
    // object card is (llObjectCard: tile in a strip, page in Browse's deck,
    // card on its own) and with its classes, so the two sit side by side as
    // one family. Tapping one opens the booking sheet on that service; the
    // sheet's ‹ › then surfs to the note's other services.
    function _bkCardBits(st) {
        var meta = [lenLabel(st.duration_mins)];
        meta.push(st.price ? money(st.price, st.currency)
                  : st.loops_price ? llT('{n} Loops', {n: st.loops_price}) : llT('Free'));
        if (st.deposit_cents) meta.push(llT('{amount} deposit', {amount: money(st.deposit_cents / 100, st.currency)}));
        return meta.join(' · ');
    }
    // `tap` (optional) replaces what a tap does: a note's library strip opens
    // the tile in the full-screen viewer (10-26), whose page card books.
    // An item with several options (11-30) — "Massage": 30 / 60 / 90 min —
    // reads "3 options · from $40", and as a page or a card lists them, each
    // a row that books that option; the sheet's ‹ › then surfs the item's
    // options only.
    function _bkOpenCall(noteId, stId, isOwner) {
        return 'window._noteBookSlot(' + (+noteId) + ',' + (+stId) + ',' + (isOwner ? 'true' : 'false') + ',true)';
    }
    function _bkOptRows(opts, noteId, isOwner) {
        return '<div class="llo-opts">' + opts.map(function (o) {
            return '<button type="button" class="llo-opt" onclick="event.stopPropagation();' + _bkOpenCall(noteId, o.id, isOwner) + '">'
                + '<span>' + esc(o.title || '') + '</span><small>' + esc(_bkCardBits(o)) + '</small></button>';
        }).join('') + '</div>';
    }
    window.llBookingCard = function (m, mode, sz, noteId, isOwner, tap) {
        var st = m && m.booking;
        if (!st) return '';
        var opts = (m.booking_options && m.booking_options.length) ? m.booking_options : [st];
        var many = opts.length > 1;
        var go = tap ? ' onclick="' + tap + '"'
               : noteId ? ' onclick="event.stopPropagation();' + _bkOpenCall(noteId, opts[0].id, isOwner) + '"' : '';
        var attrs = ' data-thumb-media-id="' + (+m.id) + '" data-booking-id="' + (+st.id) + '"';
        var t = esc((many ? (st.item_title || m.title) : (st.name || st.title)) || llT('Booking'));
        var sub = esc(many ? optionsLine(opts) : _bkCardBits(st));
        var word = esc(llT('Booking')), act = esc(isOwner ? llT('Preview') : llT('Book'));
        var rows = (many && noteId && !tap && mode !== 'tile') ? (ensureCss(), _bkOptRows(opts, noteId, isOwner)) : '';
        // The host's description of the item (12-03), not on a small tile.
        var _d = String(st.item_desc || '').trim();
        var desc = (_d && mode !== 'tile') ? (ensureCss(), '<div class="llo-desc">' + esc(_d) + '</div>') : '';
        if (mode === 'tile') {
            var s = Number(sz) || 82;
            return '<div class="llo llo-tile llo-bk"' + attrs + go + ' style="width:' + s + 'px;height:' + s + 'px;" title="' + t + '">'
                + '<div class="llo-emo">📅</div><div class="llo-t">' + t + '</div>'
                + '<div class="llo-sub">' + sub + '</div><div class="llo-kind">' + word + '</div></div>';
        }
        if (mode === 'page') {
            return '<div class="llo llo-page llo-bk"' + attrs + go + '><div class="llo-kind">' + word + '</div>'
                + '<div class="llo-emo">📅</div><div class="llo-t">' + t + '</div>'
                + '<div class="llo-sub">' + sub + '</div>' + desc + rows
                + (rows ? '' : '<div class="llo-btn">' + act + '</div>') + '</div>';
        }
        return '<div class="llo llo-card llo-bk' + (rows ? ' llo-bk-many' : '') + '"' + attrs + go + '><div class="llo-emo">📅</div>'
            + '<div class="llo-body"><div class="llo-kind">' + word + '</div><div class="llo-t">' + t + '</div>'
            + '<div class="llo-sub">' + sub + '</div>' + desc + rows + '</div>'
            + (rows ? '' : '<div class="llo-go">' + act + ' ›</div>') + '</div>';
    };

    // One line for a note's services, beside its single Book button (10-19):
    // the services themselves are cards in the library now, and Book opens
    // the sheet on the first of them with ‹ › to the rest.
    window.llBookSummary = function (n) {
        var sts = (n && n.slot_types) || [];
        if (!sts.length) return '';
        var prices = sts.map(function (st) { return +st.price || 0; }).filter(function (p) { return p > 0; });
        var bits = [sts.length === 1 ? (sts[0].name || sts[0].title || '') : llT('{n} options', {n: sts.length})];
        if (prices.length) {
            var lo = money(Math.min.apply(null, prices), sts[0].currency);
            bits.push(sts.length === 1 ? lo : llT('from {price}', {price: lo}));
        } else bits.push(llT('Free'));
        return bits.join(' · ');
    };
    // The full note's booking block: one Book button and, for a visitor,
    // "Propose a different time…". `before` runs first (the reader closes).
    function bookHtml(n, opts) {
        opts = opts || {};
        var sts = (n && n.slot_types) || [];
        if (!sts.length) return chipsHtml(n, opts);
        if (!window.llBookable(n)) return '';
        ensureCss();
        var pre = opts.before || '', owner = !!n.is_owner;
        var html = '<button type="button" class="bk-chip" onclick="' + pre + 'window._noteBookSlot(' + (+n.id) + ',' + (+sts[0].id) + (owner ? ',true' : '') + ')">'
            + '<b>📅 ' + esc(owner ? llT('Preview booking') : llT('Book')) + '</b><small>' + esc(window.llBookSummary(n)) + '</small></button>';
        if (!owner) html += '<button type="button" class="bk-chip alt" onclick="' + pre + 'window._noteProposeBooking(' + (+n.id) + ')">✏️ ' + esc(llT('Propose a different time…')) + '</button>';
        return '<div class="bk-chips">' + html + '</div>';
    }

    // A profile's booking (owner 10-16, "both"): time with the person (their
    // live profile's services) and then the places of theirs that take
    // bookings (GET /api/user/<u>/notes?bookable=1). opts.self: your own.
    function fillProfile(elId, profile, opts) {
        opts = opts || {};
        var el = document.getElementById(elId);
        if (!el || !profile) return;
        ensureCss();
        var u = profile.username || '';
        var pn = profile.profile_note;
        var close = "(function(){var m=document.getElementById('profileModal');if(m&&m.open)m.close();})();";
        var head = '';
        if (pn && window.llBookable(Object.assign({is_live_profile: true}, pn))) {
            window._llRememberNote(pn);
            head = chipsHtml(Object.assign({}, pn, {is_owner: !!opts.self}),
                             {before: close, title: opts.self ? 'Time with you — what visitors see' : llT('Book time with @{u}', {u: u})});
        } else if (opts.self) {
            head = '<div class="bk-chips"><div class="bk-chips-h">📅 Time with you</div>'
                + '<button type="button" class="bk-chip alt" onclick="window._lpsOpenBooking && window._lpsOpenBooking()">＋ Let people book time with you</button></div>';
        }
        el.innerHTML = head + '<div class="bk-places"></div>';
        fetch('/api/user/' + encodeURIComponent(u) + '/notes?bookable=1')
            .then(function (r) { return r.ok ? r.json() : []; })
            .then(function (rows) {
                var box = el.querySelector('.bk-places');
                if (!box || !Array.isArray(rows) || !rows.length) {
                    if (!head && el.closest('[data-bk-hide-empty]')) el.closest('[data-bk-hide-empty]').style.display = 'none';
                    return;
                }
                box.innerHTML = '<div class="bk-chips"><div class="bk-chips-h">📍 '
                    + llT(opts.self ? 'Your bookable places' : 'Book at their places') + '</div>'
                    + rows.map(function (r) {
                        var meta = [];
                        if (r.service_count) meta.push(r.service_count + (r.service_count === 1 ? ' service' : ' services'));
                        meta.push(r.min_price ? 'from ' + money(r.min_price, r.currency) : 'Free');
                        if (r.they_choose) meta.push('🗺 you pick where');
                        if (r.hidden) meta.push('🙈 not on your profile');
                        if (opts.self && r.opens_7d != null) {
                            meta.push(r.opens_7d + (r.opens_7d === 1 ? ' open' : ' opens') + ' this week'
                                      + (r.requests_7d ? ' · ' + r.requests_7d + (r.requests_7d === 1 ? ' request' : ' requests') : ''));
                        }
                        var chip = '<button type="button" class="bk-chip"' + (r.hidden ? ' style="opacity:.6"' : '') + ' onclick="' + close
                            + 'window._notePlanBtn(' + (+r.id) + ',' + (!!opts.self) + ',\'' + esc(r.mode || 'open') + '\')">'
                            + '<b>' + esc((r.emoji || '📍') + ' ' + r.title) + '</b><small>' + esc(meta.join(' · ')) + '</small></button>';
                        if (!opts.self) return chip;
                        // Your own list: each one can be kept off your profile.
                        return '<div style="display:flex;gap:6px;align-items:stretch">' + chip
                            + '<button type="button" class="bk-chip alt" style="flex:0 0 auto;width:auto;padding:0 10px" title="'
                            + (r.hidden ? 'Show on my profile' : 'Hide from my profile') + '" data-bk-vis="' + (+r.id) + '" data-hidden="' + (r.hidden ? 1 : 0) + '">'
                            + (r.hidden ? '🙈' : '👁') + '</button></div>';
                    }).join('') + '</div>';
                box.querySelectorAll('[data-bk-vis]').forEach(function (b) {
                    b.onclick = function () {
                        var show = b.dataset.hidden === '1';
                        b.disabled = true;
                        fetch('/api/note/' + b.dataset.bkVis + '/booking', {
                            method: 'PUT', headers: {'Content-Type': 'application/json'},
                            body: JSON.stringify({show_on_profile: show})
                        }).then(function (r) { return r.json(); }).then(function (j) {
                            if (!j || !j.success) { b.disabled = false; toast((j && j.error) || 'Could not change that'); return; }
                            toast(show ? '👁 Shown on your profile' : '🙈 Hidden from your profile');
                            fillProfile(elId, profile, opts);
                        }).catch(function () { b.disabled = false; });
                    };
                });
            }).catch(function () {});
    }

    // ── Offers (10-17) ─────────────────────────────────────────────────────
    // The host answers a request with their own price, or an exchange in
    // words; the booker reviews it from the booking card in their messages.
    function smallDialog(id, headHtml) {
        ensureCss();
        var d = document.getElementById(id);
        if (!d) {
            d = document.createElement('dialog');
            d.id = id;
            d.className = 'bk-dlg';
            document.body.appendChild(d);
        }
        d.innerHTML = '<div class="bk-dh"><div style="min-width:0">' + headHtml + '</div>'
            + '<button class="ll-x" type="button" data-close aria-label="Close"><i class="ll-i ll-i-close" aria-hidden="true"></i></button></div>'
            + '<div class="bk-db"></div><div class="bk-df"></div>';
        d.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { d.close(); }; });
        if (!d.open) d.showModal();
        return d;
    }
    function offerWords(o) {
        if (!o) return '';
        if (o.cents) return money(o.cents / 100, o.currency) + (o.text ? ' — ' + o.text : '');
        return llT('In exchange: {what}', {what: o.text || ''});
    }
    function offerDialog(vr, onDone) {
        var d = smallDialog('bkOfferDlg', '<b>💬 Your offer</b><small>' + esc((vr.visitor_username || 'Guest') + ' · ' + (vr.note_title || '')) + '</small>');
        var cur = (vr.currency || 'USD').toUpperCase();
        if (cur === 'LOOPS') cur = 'USD';
        var listed = vr.price_total ? money(vr.price_total, vr.currency || 'USD') : '';
        var o = vr.offer || {};
        d.querySelector('.bk-db').innerHTML = '<div class="bk">'
            + '<p style="font-size:12.5px;line-height:1.5;opacity:.8;margin:2px 0 10px">'
            + (listed ? llT('They booked at <b>{price}</b>.', {price: esc(listed)}) + ' ' : '')
            + llT('Set the price you would do it for, or say what you would take in exchange.') + ' '
            + llT(vr.is_guest ? 'We email it to them; they pay or decline from the link.' : 'It goes to them as a card in your messages, where you can keep talking.')
            + ' ' + llT('Any hold on their card is released first.') + '</p>'
            + '<div class="bk-grid" style="grid-template-columns:1fr">'
            + '<label>Price<span class="bk-money"><input class="bk-in" id="bkOfPrice" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0 = no charge" value="' + esc(o.cents ? (o.cents / 100) : (vr.price_total || '')) + '">'
            + '<select class="bk-in" id="bkOfCur">' + curOptions(o.currency || cur) + '</select></span></label>'
            + '<label>A note, or what you\'d take in exchange<textarea class="bk-in" id="bkOfText" rows="3" maxlength="500" placeholder="e.g. Two sets, I bring my own stand · or: a woven hat">' + esc(o.text || '') + '</textarea></label>'
            + '</div><div class="bk-err" aria-live="polite"></div></div>';
        var f = d.querySelector('.bk-df');
        f.innerHTML = '<button type="button" class="bk-btn ghost" data-x>Cancel</button><button type="button" class="bk-btn" data-send>Send offer</button>';
        f.querySelector('[data-x]').onclick = function () { d.close(); };
        var send = f.querySelector('[data-send]');
        send.onclick = function () {
            var err = d.querySelector('.bk-err');
            var price = parseFloat(d.querySelector('#bkOfPrice').value || '0') || 0;
            var text = (d.querySelector('#bkOfText').value || '').trim();
            if (!price && !text) { err.textContent = 'Set a price, or say what you would take in exchange.'; return; }
            send.disabled = true; send.textContent = 'Sending…';
            fetch('/api/visit-request/' + (+vr.id) + '/offer', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({price: price, currency: d.querySelector('#bkOfCur').value, text: text})
            }).then(function (r) { return r.json(); }).then(function (j) {
                if (!j || !j.success) { send.disabled = false; send.textContent = 'Send offer'; err.textContent = (j && j.error) || 'Could not send.'; return; }
                d.close();
                if (onDone) onDone(j);
            }).catch(function () { send.disabled = false; send.textContent = 'Send offer'; err.textContent = 'Could not send.'; });
        };
    }
    function openOffer(reqId) {
        var d = smallDialog('bkOfferView', '<b>📅 Booking</b><small>Loading…</small>');
        var body = d.querySelector('.bk-db'), foot = d.querySelector('.bk-df');
        body.innerHTML = '<div style="opacity:.6;padding:18px 0;text-align:center">Loading…</div>';
        fetch('/api/visit-request/' + (+reqId)).then(function (r) { return r.json(); }).then(function (j) {
            var b = j && j.booking;
            if (!b) { body.innerHTML = '<div class="bk-err">' + esc((j && j.error) || 'Could not open this booking.') + '</div>'; return; }
            d.querySelector('.bk-dh small').textContent = (b.service ? b.service + ' · ' : '') + (b.place || '');
            var o = b.offer, waiting = o && o.status === 'sent' && b.status === 'pending';
            var statusWord = {pending: waiting ? (b.role === 'host' ? llT('Waiting for them') : llT('Waiting for you')) : llT('Waiting for the host'),
                              approved: llT('Confirmed'), declined: llT('Declined'), cancelled: llT('Cancelled')}[b.status] || b.status;
            body.innerHTML = '<div class="bk" style="font-size:13.5px;line-height:1.55">'
                + '<div><b>' + esc(b.requested_date + ' at ' + b.requested_time) + '</b> · ' + esc(lenLabel(b.duration_mins))
                + (b.party_size > 1 ? ' · ' + b.party_size + ' people' : '') + '</div>'
                + (b.loc_label ? '<div>' + llT('🗺 Meet at {place}', {place: esc(b.loc_label)}) + '</div>' : '')
                + (b.addons && b.addons.length ? '<div>＋ ' + esc(b.addons.map(function (a) { return a.name; }).join(', ')) + '</div>' : '')
                + (o ? '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:rgba(13,148,136,.08);border:1.5px solid rgba(13,148,136,.3)">'
                    + '<div class="bk-chips-h" style="margin-bottom:3px">' + (b.role === 'host' ? 'Your offer' : 'Their offer') + '</div>'
                    + '<b>' + esc(offerWords(o)) + '</b></div>' : '')
                + '<div style="margin-top:10px;opacity:.75">' + esc(statusWord) + '</div>'
                + '<div class="bk-err" aria-live="polite"></div></div>';
            if (b.role === 'visitor' && waiting) {
                foot.innerHTML = '<button type="button" class="bk-btn ghost" data-no>Decline</button>'
                    + '<button type="button" class="bk-btn" data-yes>' + (o.cents ? llT('Pay {amount} & confirm', {amount: esc(money(o.cents / 100, o.currency))}) : 'Accept') + '</button>';
                var err = body.querySelector('.bk-err');
                var act = function (path, btn, done) {
                    btn.disabled = true;
                    fetch('/api/visit-request/' + (+reqId) + '/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})
                        .then(function (r) { return r.json(); }).then(function (k) {
                            if (k && k.checkout_url) { location.href = k.checkout_url; return; }
                            if (k && k.success) { done(); return; }
                            btn.disabled = false; err.textContent = (k && (k.error)) || 'That didn\'t work.';
                        }).catch(function () { btn.disabled = false; err.textContent = 'That didn\'t work.'; });
                };
                foot.querySelector('[data-yes]').onclick = function () {
                    act('offer/accept', this, function () { d.close(); toast('✅ Booked'); });
                };
                foot.querySelector('[data-no]').onclick = function () {
                    act('offer/decline', this, function () { d.close(); toast('Offer declined'); });
                };
            } else {
                foot.innerHTML = '<button type="button" class="bk-btn ghost" data-x>Close</button>';
                foot.querySelector('[data-x]').onclick = function () { d.close(); };
            }
        }).catch(function () { body.innerHTML = '<div class="bk-err">Could not open this booking.</div>'; });
    }

    window.llBooking = {
        chipsHtml: chipsHtml,
        bookHtml: bookHtml,
        formServices: formServices,
        formItems: formItems,
        formItem: formItem,
        formItemOptions: formItemOptions,
        formItemName: formItemName,
        formItemFilled: formItemFilled,
        formAddItem: formAddItem,
        formRemoveItem: formRemoveItem,
        formTidyItem: formTidyItem,
        formRemoveService: formRemoveService,
        itemLine: itemLine,
        optionsLine: optionsLine,
        formRefresh: function () { formRender(); afterFormChange(); },
        renderItemCard: renderItemCard,
        serviceLine: serviceLine,
        fillProfile: fillProfile,
        loadForForm: loadForForm,
        resetForm: resetForm,
        payloadIfDirty: function () {
            if (!_form || !_form.st.dirty) return null;
            return payload(_form.st);
        },
        problem: function () { return _form ? problem(_form.st) : ''; },
        summary: function () { return summaryOf(_form && _form.st); },
        openDialog: openDialog,
        applyToNote: applyToNote,
        offerDialog: offerDialog,
        openOffer: openOffer,
        _fromNote: fromNote,
        _payload: payload
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', formRender);
    else formRender();
})();
