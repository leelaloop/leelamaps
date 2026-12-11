/* Connect the dots (10-14): lines between a list's notes on the map, in
 * listing order — the list as a tree graph. One GeoJSON source carries every
 * shown list's edges (features tagged list_id), so several lists coexist and
 * clearing one never touches another.
 *
 * Written against a passed-in map handle, not the page's global: the guest
 * page (preview.html) has its own map and gets this same file.
 *
 * Privacy invariant: edges join only items the server SENT with concrete
 * lat/lng. The server never sends what the viewer may not see, and withheld
 * locations arrive as null — so a connector can never leak a hidden place.
 * The chain simply bridges a hidden or placeless hop, and a hidden hop's
 * label never appears on any edge (an edge carries its own TARGET's label).
 */
(function () {
    'use strict';
    var SRC = 'll-listlinks';
    var LAYERS = ['ll-listlinks-casing', 'll-listlinks-line', 'll-listlinks-dash',
                  'll-listlinks-hit', 'll-listlinks-lbl', 'll-listlinks-arrow',
                  'll-listlinks-hub', 'll-listlinks-hublbl'];
    // list_id -> [features]; and 'conn:<note id>' -> a note's connections
    // (note-connections.js, 10-21), drawn by the same layers through drawEdges.
    var _byList = {};

    // The map's fonts have no emoji: one in a label sends Mapbox for a glyph
    // range that does not exist, and the whole tile holding that feature errors —
    // every line in it vanishes, not just the word (found 10-21 on a 📋 hub).
    // People's titles carry emoji, so every label is cleaned on the way in.
    var _EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{E0000}-\u{E007F}]/gu;
    function _mapText(t) { return String(t == null ? '' : t).replace(_EMOJI, '').replace(/\s+/g, ' ').trim(); }
    function _fc() {
        var all = [];
        Object.keys(_byList).forEach(function (k) { all = all.concat(_byList[k]); });
        all = all.map(function (f) {
            var p = f.properties;
            if (!p || p.label == null || p.label === _mapText(p.label)) return f;
            return Object.assign({}, f, { properties: Object.assign({}, p, { label: _mapText(p.label) }) });
        });
        return { type: 'FeatureCollection', features: all };
    }

    function _beforeLabel(map) {
        // The lines module's trick: sit under the basemap's text.
        var names = ['road-label', 'road-number-shield', 'waterway-label',
                     'settlement-label', 'poi-label'];
        for (var i = 0; i < names.length; i++) {
            try { if (map.getLayer(names[i])) return names[i]; } catch (e) {}
        }
        return undefined;
    }

    function _ensure(map) {
        if (map.getSource(SRC)) return true;
        try {
            map.addSource(SRC, { type: 'geojson', data: _fc() });
            var before = _beforeLabel(map);
            var dark = document.body && document.body.classList.contains('map-dark');
            map.addLayer({ id: 'll-listlinks-casing', type: 'line', source: SRC,
                filter: ['==', ['geometry-type'], 'LineString'],
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': dark ? '#0b0b10' : '#ffffff',
                         'line-width': ['+', ['get', 'width'], 2.5],
                         'line-opacity': 0.55 } }, before);
            map.addLayer({ id: 'll-listlinks-line', type: 'line', source: SRC,
                filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'dash'], 1]],
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': ['get', 'color'],
                         'line-width': ['get', 'width'],
                         'line-opacity': 0.9 } }, before);
            // Its own layer: line-dasharray is not data-driven on this GL.
            map.addLayer({ id: 'll-listlinks-dash', type: 'line', source: SRC,
                filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'dash'], 1]],
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': ['get', 'color'],
                         'line-width': ['get', 'width'],
                         'line-dasharray': [2, 2],
                         'line-opacity': 0.9 } }, before);
            map.addLayer({ id: 'll-listlinks-hit', type: 'line', source: SRC,
                filter: ['==', ['geometry-type'], 'LineString'],
                paint: { 'line-color': '#000', 'line-opacity': 0.001, 'line-width': 22 } }, before);
            map.addLayer({ id: 'll-listlinks-lbl', type: 'symbol', source: SRC,
                filter: ['all', ['==', ['geometry-type'], 'LineString'],
                         ['==', ['get', 'labels'], 1], ['!=', ['get', 'label'], '']],
                layout: { 'symbol-placement': 'line-center',
                          'text-field': ['get', 'label'],
                          'text-size': 11,
                          'text-font': ['Open Sans Italic', 'Arial Unicode MS Regular'],
                          'text-max-width': 14 },
                paint: { 'text-color': ['get', 'color'],
                         'text-halo-color': dark ? '#0b0b10' : '#ffffff',
                         'text-halo-width': 1.4 } });
            map.addLayer({ id: 'll-listlinks-arrow', type: 'symbol', source: SRC,
                filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'arrows'], 1]],
                layout: { 'symbol-placement': 'line',
                          'symbol-spacing': 80,
                          'text-field': '›',
                          'text-size': 15,
                          'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                          'text-rotation-alignment': 'map',
                          'text-keep-upright': false,
                          'text-allow-overlap': true },
                paint: { 'text-color': ['get', 'color'],
                         'text-halo-color': dark ? '#0b0b10' : '#ffffff',
                         'text-halo-width': 1 } });
            // A list a note links to: a hub where its notes are (connections).
            map.addLayer({ id: 'll-listlinks-hub', type: 'circle', source: SRC,
                filter: ['==', ['geometry-type'], 'Point'],
                paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'],
                         'circle-stroke-color': dark ? '#0b0b10' : '#ffffff',
                         'circle-stroke-width': 2.5, 'circle-opacity': 0.95 } });
            map.addLayer({ id: 'll-listlinks-hublbl', type: 'symbol', source: SRC,
                filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'label'], '']],
                layout: { 'text-field': ['get', 'label'], 'text-size': 11.5,
                          'text-offset': [0, 1.35], 'text-anchor': 'top',
                          'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                          'text-max-width': 12 },
                paint: { 'text-color': ['get', 'color'],
                         'text-halo-color': dark ? '#0b0b10' : '#ffffff',
                         'text-halo-width': 1.5 } });
        } catch (e) { return false; }
        if (!map._llListLinksWired) {
            map._llListLinksWired = true;
            // A style switch wipes sources: redraw from the cache (hazards pattern).
            map.on('style.load', function () {
                setTimeout(function () { if (!map.getSource(SRC)) _ensure(map); _setData(map); }, 0);
            });
            map.on('click', 'll-listlinks-hit', function (e) {
                var oe = e.originalEvent;
                if (!oe || oe._llLinkClick) return;
                // A tap on a marker or popup above the line belongs to it.
                if (oe.target && oe.target.closest &&
                    oe.target.closest('.mapboxgl-marker, .mapboxgl-popup, [data-note-id]')) return;
                var f = e.features && e.features[0];
                var to = f && f.properties && Number(f.properties.to_note_id);
                var tl = f && f.properties && Number(f.properties.to_list_id);
                if (to && typeof window.openNoteById === 'function') {
                    oe._llLinkClick = true;
                    window.openNoteById(to);
                } else if (tl && typeof window._llConnOpenList === 'function') {
                    oe._llLinkClick = true;
                    window._llConnOpenList(tl);
                }
            });
            map.on('click', 'll-listlinks-hub', function (e) {
                var oe = e.originalEvent;
                var f = e.features && e.features[0];
                var tl = f && f.properties && Number(f.properties.to_list_id);
                if (!oe || oe._llLinkClick || !tl || typeof window._llConnOpenList !== 'function') return;
                oe._llLinkClick = true;
                window._llConnOpenList(tl);
            });
            map.on('mouseenter', 'll-listlinks-hit', function () { map.getCanvas().style.cursor = 'pointer'; });
            map.on('mouseleave', 'll-listlinks-hit', function () { map.getCanvas().style.cursor = ''; });
        }
        return true;
    }

    function _setData(map) {
        var s = map.getSource(SRC);
        if (s) { try { s.setData(_fc()); } catch (e) {} }
    }

    function _placed(it) { return it && it.lat != null && it.lng != null; }

    function _edge(base, a, b, extra) {
        return { type: 'Feature',
            geometry: { type: 'LineString',
                        coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
            properties: Object.assign({}, base, extra || {},
                { to_note_id: b.note_id || 0 }) };
    }

    function _edgeFeatures(lst) {
        var c = lst.connect || {};
        var color = c.color || c.default_color || '#b8862b';
        var width = Number(c.width) || 3;
        var base = { list_id: lst.id, color: color, width: width,
                     dash: c.dash ? 1 : 0, arrows: c.arrows ? 1 : 0,
                     labels: c.labels ? 1 : 0 };
        var out = [];
        // The trunk: loose items in payload order, visible-and-placed only.
        var loose = (lst.items || []).filter(function (it) {
            return _placed(it) && it.section_id == null;
        });
        for (var i = 1; i < loose.length; i++) {
            out.push(_edge(base, loose[i - 1], loose[i],
                           { label: (loose[i].note_text || '').slice(0, 120) }));
        }
        // Branches: each section grows from its anchor (10-14). Folders nest
        // (10-15), so a folder's "trunk" is its PARENT container — the loose
        // list for a top-level folder, the parent folder's notes otherwise.
        // The anchor is resolved from payload data alone: explicit
        // anchor_note_id when that note is placed here; else the last placed
        // note of the parent container at or before the folder's order_index
        // (one shared ordering space); else that container's first; else, for
        // an empty parent folder, wherever the parent itself grows from; else
        // the branch floats and only chains internally.
        var secs = lst.sections || [];
        var secById = {};
        secs.forEach(function (s) { secById[s.id] = s; });
        function _containerItems(pid) {
            if (pid == null) return loose;
            return (lst.items || []).filter(function (it) {
                return _placed(it) && it.section_id === pid;
            });
        }
        var _anchorMemo = {};
        function _anchorFor(sec, depth) {
            if (_anchorMemo.hasOwnProperty(sec.id)) return _anchorMemo[sec.id];
            if ((depth || 0) > 8) return null;          // a broken chain never spins
            var a = null;
            if (sec.anchor_note_id) {
                a = (lst.items || []).filter(function (it) {
                    return _placed(it) && it.note_id === sec.anchor_note_id;
                })[0] || (sec.members || []).filter(function (m) {
                    return _placed(m) && m.note_id === sec.anchor_note_id;
                })[0] || null;
            }
            if (!a) {
                var pool = _containerItems(sec.parent_id == null ? null : sec.parent_id);
                for (var k = pool.length - 1; k >= 0; k--) {
                    if ((pool[k].sort_order || 0) <= (sec.order_index || 0)) { a = pool[k]; break; }
                }
                if (!a && pool.length) a = pool[0];
            }
            if (!a && sec.parent_id != null && secById[sec.parent_id]) {
                a = _anchorFor(secById[sec.parent_id], (depth || 0) + 1);
            }
            _anchorMemo[sec.id] = a;
            return a;
        }
        secs.forEach(function (sec) {
            var members;
            if (sec.is_computed) {
                members = (sec.members || []).filter(_placed);
            } else {
                members = (lst.items || []).filter(function (it) {
                    return _placed(it) && it.section_id === sec.id;
                });
            }
            if (!members.length) return;
            var anchor = _anchorFor(sec, 0);
            var sprops = { section_id: sec.id };
            if (sec.source_kind === 'search') {
                // A saved search has no order: spokes from the anchor, dashed
                // to say "computed". No labels — computed members own no rows.
                if (!anchor) return;
                members.forEach(function (m) {
                    if (m.note_id === anchor.note_id) return;
                    out.push(_edge(base, anchor, m,
                                   Object.assign({ dash: 1, label: '' }, sprops)));
                });
                return;
            }
            var chain = anchor ? [anchor].concat(members.filter(function (m) {
                return m.note_id !== anchor.note_id;
            })) : members;
            for (var j = 1; j < chain.length; j++) {
                out.push(_edge(base, chain[j - 1], chain[j],
                               Object.assign({ label: (chain[j].note_text || '').slice(0, 120) }, sprops)));
            }
        });
        // Cross-links (phase D): explicit relationships between any two of the
        // list's notes — dashed and thinner, so the ordered spine stays the
        // loudest line; the words are the edge's own.
        var byId = {};
        (lst.items || []).forEach(function (it) {
            if (_placed(it) && it.note_id) byId[it.note_id] = it;
        });
        (lst.edges || []).forEach(function (e) {
            var a = byId[e.from_note_id], b = byId[e.to_note_id];
            if (!a || !b) return;
            out.push(_edge(base, a, b, {
                dash: 1, arrows: 0, link: 1,
                width: Math.max(1, width - 1),
                label: (e.label || '').slice(0, 120) }));
        });
        return out;
    }

    window.llListLinks = {
        draw: function (map, lst) {
            if (!map || !lst || !lst.id) return;
            var c = lst.connect || {};
            if (!c.on) { this.clear(map, lst.id); return; }
            _byList[lst.id] = _edgeFeatures(lst);
            if (_ensure(map)) _setData(map);
        },
        clear: function (map, listId) {
            if (_byList[listId]) { delete _byList[listId]; _setData(map); }
        },
        clearAll: function (map) {
            // Lists only: a note's connections are cleared by their own key.
            Object.keys(_byList).forEach(function (k) { if (k.indexOf('conn:') !== 0) delete _byList[k]; });
            _setData(map);
        },
        // Ready-made features under any key — lines (to_note_id / to_list_id,
        // color, width, dash, arrows, labels, label) and hub Points.
        drawEdges: function (map, key, features) {
            if (!map || !key) return;
            _byList[key] = features || [];
            if (_ensure(map)) _setData(map);
        }
    };
})();
