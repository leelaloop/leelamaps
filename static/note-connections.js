/* Connections (10-21): what a note links to and what links to it.
 *
 * One fetch per opened note (/api/note/<id>/connections, cached a minute)
 * feeds three things:
 *   - "Linked here" in the card: Links to → / Linked from ←, as chips;
 *   - 🕸 Show on map: lines from the note to each end, drawn by the list
 *     tree's renderer (llListLinks.drawEdges, key 'conn:<id>') — solid out,
 *     dashed in, a list as a hub where its notes are;
 *   - a ghost line while a hotlink is hovered or pressed, with an arrow on
 *     the screen's edge when its target is off-screen.
 * The server decides what this viewer may know; every end here passed the
 * gates of the note that carries the link, the item it is written in, and
 * the end itself. An end without a place is a chip, never a line.
 */
(function () {
    'use strict';
    var TTL = 60000;
    var _cache = {};            // note id -> {at, p: Promise<data>}
    var _shown = null;          // the note whose lines are on the map
    var _lists = {};            // list id -> {token, name} seen in any result
    var VIA = { hotlink: '🔗', object: '🧩', link: '🌐' };
    var esc = function (s) { return window._escHtml ? window._escHtml(s) : String(s == null ? '' : s); };
    // llT by name, so tools/i18n_extract.py reads the strings with values in them.
    var llT = function (s, v) { return window.llT ? window.llT(s, v) : s; };
    var M = function () { return window.map; };

    function get(id) {
        id = +id;
        var c = _cache[id];
        if (c && Date.now() - c.at < TTL) return c.p;
        var p = fetch('/api/note/' + id + '/connections')
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (d) (d.out || []).concat(d.lists || []).forEach(function (x) {
                    if (x.kind === 'list' || x.token !== undefined) _lists[x.id] = { token: x.token, name: x.name };
                });
                return d;
            })
            .catch(function () { return null; });
        _cache[id] = { at: Date.now(), p: p };
        return p;
    }

    function placed(x) { return x && x.lat != null && x.lng != null; }
    function drawable(d) {
        return !!(d && placed(d.note) && ((d.out || []).some(placed) || (d.in || []).some(placed)));
    }
    function short(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; }

    // ── "Linked here" ────────────────────────────────────────────────────────
    function chip(x, dir) {
        var isList = x.kind === 'list';
        var icon = isList ? '📋' : (x.emoji || '📍');
        var text = isList ? (x.name + (x.n ? ' · ' + x.n : '')) : x.title;
        var act = isList ? 'window._llConnOpenList(' + (+x.id) + ')'
                         : 'window._llConnOpenNote(' + (+x.id) + ',' + (placed(x) ? (+x.lat) + ',' + (+x.lng) : 'null,null') + ')';
        var tip = (VIA[x.via] || '') + ' ' + (x.label || '');
        return '<button type="button" class="np-group-chip np-conn-chip" data-ll-raw dir="auto" title="' + esc(tip.trim()) + '"'
             + ' onclick="event.stopPropagation();' + act + '">'
             + '<span class="np-conn-dir">' + dir + '</span>' + esc(icon) + ' ' + esc(short(text, 30)) + '</button>';
    }
    function group(label, rows, dir, key) {
        if (!rows.length) return '';
        var shown = rows.slice(0, 5), more = rows.length - shown.length;
        return '<div class="np-group-strip-label">' + label + '</div>'
             + '<div class="np-conn-chips" data-conn-group="' + key + '">' + shown.map(function (x) { return chip(x, dir); }).join('')
             + (more > 0 ? '<button type="button" class="np-group-chip np-conn-more" onclick="event.stopPropagation();window.llConn._more(this)">'
                          + esc(llT('+{n} more', { n: more })) + '</button>' : '')
             + '</div>';
    }
    function render(slot, id, d) {
        var out = (d && d.out) || [], inc = (d && d.in) || [];
        if (!out.length && !inc.length) { slot.remove(); return; }
        slot._connData = d;
        var acts = '';
        if (drawable(d)) acts += '<button type="button" class="np-group-chip np-conn-map" onclick="event.stopPropagation();window.llConn.toggle(' + id + ',this)">'
                               + (_shown === id ? llT('🕸 Hide lines') : llT('🕸 Show on map')) + '</button>';
        if (window.llGraph) acts += '<button type="button" class="np-group-chip" onclick="event.stopPropagation();window.llGraph.open(\'note:' + id + '\')">'
                                  + llT('◎ See the web') + '</button>';
        slot.innerHTML = '<div class="np-group-strip np-conn">'
            + group(llT('🔗 Links to'), out, '→', 'out')
            + group(llT('↩ Linked from'), inc, '←', 'in')
            + (acts ? '<div class="np-conn-acts">' + acts + '</div>' : '')
            + '</div>';
    }
    function fill(id) {
        id = +id;
        if (!id) return;
        window._llConnCurrent = id;
        if (_shown && _shown !== id) hide();
        var slot = document.getElementById('npconn-' + id);
        if (!slot || slot.dataset.filled) return get(id);
        slot.dataset.filled = '1';
        return get(id).then(function (d) {
            var s = document.getElementById('npconn-' + id);
            if (s) { if (d) render(s, id, d); else s.remove(); }
            return d;
        });
    }
    function more(btn) {
        var slot = btn.closest('.np-lazyslot'), d = slot && slot._connData;
        var g = btn.parentNode, key = g.getAttribute('data-conn-group');
        if (!d) return;
        var rows = key === 'out' ? d.out : d.in, dir = key === 'out' ? '→' : '←';
        g.innerHTML = rows.map(function (x) { return chip(x, dir); }).join('');
    }

    // ── 🕸 Lines on the map ──────────────────────────────────────────────────
    function line(a, b, props) {
        return { type: 'Feature', geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
                 properties: Object.assign({ color: '#b8862b', width: 3, dash: 0, arrows: 1, labels: 1, label: '',
                                             to_note_id: 0, to_list_id: 0 }, props) };
    }
    function features(d) {
        var me = d.note, color = me.color || '#b8862b', fs = [];
        (d.out || []).forEach(function (x) {
            if (!placed(x)) return;
            if (x.kind === 'list') {
                fs.push(line(me, x, { color: color, label: short(x.name, 40), to_list_id: x.id }));
                fs.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [x.lng, x.lat] },
                          properties: { color: color, label: short(x.name, 30), to_list_id: x.id } });
                (x.members || []).forEach(function (p) {
                    fs.push(line(x, { lat: p[0], lng: p[1] }, { color: color, width: 1.2, dash: 1, arrows: 0, labels: 0, to_list_id: x.id }));
                });
            } else {
                fs.push(line(me, x, { color: color, label: short(x.title, 40), to_note_id: x.id }));
            }
        });
        (d.in || []).forEach(function (x) {
            if (!placed(x)) return;
            fs.push(line(x, me, { color: x.color || color, dash: 1, width: 2.5, label: short(x.title, 40), to_note_id: x.id }));
        });
        return fs;
    }
    function fit(d) {
        var map = M();
        if (!map || !window.mapboxgl) return;
        var pts = [d.note].concat(d.out || [], d.in || []).filter(placed);
        if (pts.length < 2) return;
        var b = new window.mapboxgl.LngLatBounds();
        pts.forEach(function (p) { b.extend([p.lng, p.lat]); });
        var sheet = window._llPinSheetMode && window._llPinSheetMode();
        try {
            map.fitBounds(b, { padding: { top: 90, left: 40, right: 40, bottom: sheet ? Math.round(innerHeight * 0.45) : 60 },
                               maxZoom: 15.5, duration: 900 });
        } catch (e) {}
    }
    function show(id) {
        id = +id;
        return get(id).then(function (d) {
            var map = M();
            if (!d || !map || !window.llListLinks || !drawable(d)) return false;
            if (_shown && _shown !== id) hide();
            window.llListLinks.drawEdges(map, 'conn:' + id, features(d));
            _shown = id;
            fit(d);
            return true;
        });
    }
    function hide() {
        var map = M();
        if (_shown && map && window.llListLinks) window.llListLinks.clear(map, 'conn:' + _shown);
        _shown = null;
        document.querySelectorAll('.np-conn-map').forEach(function (b) { b.textContent = llT('🕸 Show on map'); });
    }
    function toggle(id, btn) {
        if (_shown === +id) { hide(); return; }
        show(id).then(function (ok) { if (ok && btn) btn.textContent = llT('🕸 Hide lines'); });
    }

    // ── Opening an end ───────────────────────────────────────────────────────
    // An end is often far away and not loaded on the map; _openNoteInApp would
    // then reload the page on /note/<id>. Fly on its own coordinates and open it
    // when its pin arrives (the ?open_note= path), or, with no place to fly to,
    // open it as a card.
    window._llConnOpenNote = function (id, lat, lng) {
        id = +id;
        if (typeof noteById !== 'undefined' && noteById.get(id) && window._openNoteInApp) { window._openNoteInApp(id); return; }
        if (lat != null && lng != null && window._focusNote && window._openNoteMarkerWhenReady) {
            window._welcomePanForfeit = true;
            window._focusNote(id, { lat: +lat, lng: +lng, zoom: 15, duration: 1000, open: false })
                .then(function () { return window._openNoteMarkerWhenReady(id); });
            return;
        }
        fetch('/api/note/' + id + '?full=1').then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (d && d.note && window._fsOpen) window._fsOpen(id, [d.note], { pinless: true });
                else if (window._openNoteInApp) window._openNoteInApp(id);
            }).catch(function () {});
    };
    window._llConnOpenList = function (id) {
        var l = _lists[+id] || {};
        if (window._llClearStage) window._llClearStage();
        if (l.token && window._openSharedList) window._openSharedList(l.token);
        else if (window.openNoteListView) window.openNoteListView(+id, l.name || 'List');
    };

    // ── Ghost line on a hotlink ──────────────────────────────────────────────
    var _ghost = null, _press = null;
    function _srcNoteId(el) {
        var r = el.closest('[data-note-id]');
        var id = r && +r.getAttribute('data-note-id');
        return id || window._llConnCurrent || null;
    }
    function _target(d, href) {
        var m = /^\/note\/(\d+)/.exec(href || ''), l = /^\/list\/([A-Za-z0-9_-]+)/.exec(href || '');
        return (d.out || []).find(function (x) {
            return m ? (x.kind !== 'list' && x.id === +m[1]) : (l && x.kind === 'list' && x.token === l[1]);
        }) || null;
    }
    function _arrow(target) {
        var map = M(), el = document.getElementById('llConnArrow');
        if (!map) return;
        var p = map.project([target.lng, target.lat]), w = innerWidth, h = innerHeight;
        var inView = p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;
        if (inView) { if (el) el.hidden = true; return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'llConnArrow'; el.className = 'll-conn-arrow';
            document.body.appendChild(el);
        }
        var cx = w / 2, cy = h / 2, dx = p.x - cx, dy = p.y - cy;
        var k = Math.min((w / 2 - 34) / Math.abs(dx || 1e-6), (h / 2 - 34) / Math.abs(dy || 1e-6));
        var ang = Math.atan2(dy, dx) * 180 / Math.PI;
        el.style.left = Math.round(cx + dx * k) + 'px';
        el.style.top = Math.round(cy + dy * k) + 'px';
        el.innerHTML = '<span class="ll-conn-arrow-pt" style="transform:rotate(' + ang.toFixed(0) + 'deg)">➤</span>'
                     + '<span class="ll-conn-arrow-tx" data-ll-raw dir="auto">' + esc(short(target.kind === 'list' ? target.name : target.title, 22)) + '</span>';
        el.hidden = false;
    }
    function ghostOn(a) {
        var src = _srcNoteId(a), href = a.getAttribute('href');
        if (!src || !window.llListLinks || !M()) return;
        _ghost = a;
        get(src).then(function (d) {
            if (_ghost !== a || !d || !placed(d.note)) return;
            var t = _target(d, href);
            if (!t || !placed(t)) return;
            window.llListLinks.drawEdges(M(), 'conn:ghost', [line(d.note, t, {
                color: d.note.color || '#b8862b', width: 2, dash: 1, labels: 0,
                to_note_id: t.kind === 'list' ? 0 : t.id, to_list_id: t.kind === 'list' ? t.id : 0 })]);
            _arrow(t);
        });
    }
    function ghostOff() {
        _ghost = null;
        clearTimeout(_press);
        var map = M();
        if (map && window.llListLinks) window.llListLinks.clear(map, 'conn:ghost');
        var el = document.getElementById('llConnArrow');
        if (el) el.hidden = true;
    }
    var SEL = '.ll-hotlink[data-hl="note"], .ll-hotlink[data-hl="list"]';
    var hover = window.matchMedia && window.matchMedia('(' + 'hover: hover' + ')').matches;
    document.addEventListener('pointerover', function (e) {
        var a = e.target.closest && e.target.closest(SEL);
        if (a && e.pointerType === 'mouse' && hover && a !== _ghost) ghostOn(a);
    });
    document.addEventListener('pointerout', function (e) {
        var a = e.target.closest && e.target.closest(SEL);
        if (a && e.pointerType === 'mouse' && !a.contains(e.relatedTarget)) ghostOff();
    });
    // A press on a phone: the tap still follows the link; holding shows where.
    var _p0 = null;
    document.addEventListener('pointerdown', function (e) {
        var a = e.target.closest && e.target.closest(SEL);
        if (!a || e.pointerType === 'mouse') return;
        _p0 = [e.clientX, e.clientY];
        clearTimeout(_press);
        _press = setTimeout(function () { ghostOn(a); }, 350);
    }, true);
    document.addEventListener('pointermove', function (e) {
        if (_p0 && Math.hypot(e.clientX - _p0[0], e.clientY - _p0[1]) > 8) { clearTimeout(_press); _p0 = null; }
    }, true);
    ['pointerup', 'pointercancel'].forEach(function (t) {
        document.addEventListener(t, function () { _p0 = null; if (_ghost) setTimeout(ghostOff, 900); else clearTimeout(_press); }, true);
    });

    window._buildConnSlot = function (id) { return '<div id="npconn-' + (+id) + '" class="np-lazyslot"></div>'; };
    window.llConn = { get: get, fill: fill, show: show, hide: hide, toggle: toggle, ghostOn: ghostOn, ghostOff: ghostOff,
                      _more: more, _features: features };
})();
