/* The web (10-21): a note's, a list's or a person's connections as a graph.
 *
 * /api/connections/graph walks links (hotlinks, 🧩 items, link items), list
 * membership and a list's own cross-links two steps out, every node and edge
 * through the same read gates as the card, and this draws it: a small force
 * layout (no library — ≤150 nodes settle in a few hundred synchronous ticks),
 * an SVG in a dialog of its own, drag to pan, wheel or pinch to zoom. Tapping
 * a node closes the web and opens it on the map.
 */
(function () {
    'use strict';
    var esc = function (s) { return window._escHtml ? window._escHtml(s) : String(s == null ? '' : s); };
    // llT by name, so tools/i18n_extract.py reads the strings with values in them.
    var llT = function (s, v) { return window.llT ? window.llT(s, v) : s; };
    var NS = 'http://www.w3.org/2000/svg';
    var STYLE = {        // via -> [dasharray, width, opacity]
        hotlink: ['', 2, 0.85], object: ['2 4', 2, 0.85], link: ['7 4', 2, 0.85],
        in_list: ['', 1, 0.35], list_edge: ['4 3', 1.4, 0.6]
    };
    var _view = null, _data = null;

    function dlg() {
        var d = document.getElementById('llGraph');
        if (d) return d;
        d = document.createElement('dialog');
        d.id = 'llGraph';
        d.innerHTML = '<div class="llg-hdr"><div id="llgTitle">' + esc(llT('The web')) + '</div>'
            + '<button type="button" id="llgClose" aria-label="Close">✕</button></div>'
            + '<div class="llg-legend">' + esc(llT('🔗 passage · 🧩 item · 🌐 link · ┄ list')) + '</div>'
            + '<svg id="llgSvg" xmlns="' + NS + '"></svg><div id="llgNote" class="llg-note"></div>';
        document.body.appendChild(d);
        d.querySelector('#llgClose').addEventListener('click', function () { d.close(); });
        wire(d.querySelector('#llgSvg'));
        return d;
    }

    // ── Layout ───────────────────────────────────────────────────────────────
    function layout(nodes, edges, rootKey) {
        var by = {};
        nodes.forEach(function (n, i) {
            var a = i * 2.39996, r = 30 + 12 * Math.sqrt(i);          // a sunflower start: no overlaps
            n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; n.vx = 0; n.vy = 0;
            by[n.key] = n;
        });
        if (rootKey && by[rootKey]) { by[rootKey].x = 0; by[rootKey].y = 0; }
        var L = edges.map(function (e) { return [by[e.a], by[e.b], e.via === 'in_list' ? 70 : 110]; })
                     .filter(function (e) { return e[0] && e[1]; });
        var N = nodes.length, ticks = N > 100 ? 220 : 320;
        for (var t = 0; t < ticks; t++) {
            var cool = 1 - t / ticks;
            for (var i = 0; i < N; i++) for (var j = i + 1; j < N; j++) {
                var a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y;
                var d2 = dx * dx + dy * dy + 0.01, f = 2600 / d2;
                if (d2 > 250000) continue;
                var d = Math.sqrt(d2);
                a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
            }
            L.forEach(function (e) {
                var a = e[0], b = e[1], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
                var f = (d - e[2]) * 0.04;
                a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
            });
            nodes.forEach(function (n) {
                n.vx -= n.x * 0.006; n.vy -= n.y * 0.006;               // a gentle pull to the middle
                var v = Math.sqrt(n.vx * n.vx + n.vy * n.vy), cap = 30 * cool + 1;
                if (v > cap) { n.vx *= cap / v; n.vy *= cap / v; }
                if (n.key !== rootKey) { n.x += n.vx; n.y += n.vy; }
                n.vx *= 0.55; n.vy *= 0.55;
            });
        }
        return by;
    }

    // ── Drawing ──────────────────────────────────────────────────────────────
    function el(tag, attrs, parent) {
        var e = document.createElementNS(NS, tag);
        Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
        if (parent) parent.appendChild(e);
        return e;
    }
    function draw(data) {
        var svg = document.getElementById('llgSvg');
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        var by = layout(data.nodes, data.edges, data.root);
        var defs = el('defs', {}, svg);
        var mk = el('marker', { id: 'llgArrow', viewBox: '0 0 10 10', refX: '22', refY: '5',
                                markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' }, defs);
        el('path', { d: 'm0 0l10 5l-10 5z', class: 'llg-arrowhead' }, mk);
        var g = el('g', { id: 'llgWorld' }, svg);
        data.edges.forEach(function (e) {
            var a = by[e.a], b = by[e.b];
            if (!a || !b) return;
            var st = STYLE[e.via] || STYLE.hotlink;
            el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'llg-edge llg-' + e.via,
                         'stroke-dasharray': st[0], 'stroke-width': st[1], opacity: st[2],
                         'marker-end': e.via === 'in_list' ? '' : 'url(#llgArrow)' }, g);
        });
        data.nodes.forEach(function (n) {
            var ng = el('g', { class: 'llg-node' + (n.key === data.root ? ' llg-root' : '') + (n.kind === 'list' ? ' llg-list' : ''),
                               transform: 'translate(' + n.x.toFixed(1) + ',' + n.y.toFixed(1) + ')',
                               'data-key': n.key, tabindex: '0', role: 'button' }, g);
            el('circle', { r: n.key === data.root ? 17 : 14, fill: n.color || (n.kind === 'list' ? '#0891b2' : '#b8862b') }, ng);
            var em = el('text', { class: 'llg-emoji', 'text-anchor': 'middle', dy: '0.35em' }, ng);
            em.textContent = n.emoji || '📍';
            var tx = el('text', { class: 'llg-label', 'text-anchor': 'middle', y: 30 }, ng);
            var t = String(n.title || '');
            tx.textContent = t.length > 22 ? t.slice(0, 21) + '…' : t;
        });
        fitView(data.nodes);
        document.getElementById('llgNote').textContent = data.capped
            ? llT('Showing the first {n} — open a note to see the web around it', { n: data.nodes.length }) : '';
    }
    function fitView(nodes) {
        if (!nodes.length) return;
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        nodes.forEach(function (n) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
        var pad = 60;
        _view = { x: x0 - pad, y: y0 - pad, w: Math.max(200, x1 - x0 + pad * 2), h: Math.max(200, y1 - y0 + pad * 2) };
        apply();
    }
    function apply() {
        var svg = document.getElementById('llgSvg');
        if (svg && _view) svg.setAttribute('viewBox', [_view.x, _view.y, _view.w, _view.h].map(function (v) { return v.toFixed(1); }).join(' '));
    }

    // ── Pan, zoom, tap ───────────────────────────────────────────────────────
    function wire(svg) {
        var pts = {}, moved = 0, downNode = null;
        function scale() { var r = svg.getBoundingClientRect(); return Math.max(_view.w / r.width, _view.h / r.height); }
        function zoom(f, cx, cy) {
            var r = svg.getBoundingClientRect(), s = scale();
            var wx = _view.x + (cx - r.left) * s, wy = _view.y + (cy - r.top) * s;
            _view.w *= f; _view.h *= f;
            _view.x = wx - (wx - _view.x) * f; _view.y = wy - (wy - _view.y) * f;
            apply();
        }
        svg.addEventListener('wheel', function (e) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY); }, { passive: false });
        svg.addEventListener('pointerdown', function (e) {
            pts[e.pointerId] = [e.clientX, e.clientY]; moved = 0;
            // Captured pointers report the svg as their target from here on,
            // so the node a tap is on is the one it started on.
            var n0 = e.target.closest && e.target.closest('.llg-node');
            downNode = n0 ? n0.getAttribute('data-key') : null;
            try { svg.setPointerCapture(e.pointerId); } catch (x) {}
        });
        svg.addEventListener('pointermove', function (e) {
            if (!pts[e.pointerId] || !_view) return;
            var ids = Object.keys(pts);
            if (ids.length === 2) {
                var o = ids.map(function (k) { return pts[k]; });
                pts[e.pointerId] = [e.clientX, e.clientY];
                var n = ids.map(function (k) { return pts[k]; });
                var d0 = Math.hypot(o[0][0] - o[1][0], o[0][1] - o[1][1]), d1 = Math.hypot(n[0][0] - n[1][0], n[0][1] - n[1][1]);
                if (d0 > 0 && d1 > 0) zoom(d0 / d1, (n[0][0] + n[1][0]) / 2, (n[0][1] + n[1][1]) / 2);
                moved += 10;
                return;
            }
            var p = pts[e.pointerId], s = scale(), dx = e.clientX - p[0], dy = e.clientY - p[1];
            moved += Math.abs(dx) + Math.abs(dy);
            _view.x -= dx * s; _view.y -= dy * s;
            pts[e.pointerId] = [e.clientX, e.clientY];
            apply();
        });
        function up(e) {
            delete pts[e.pointerId];
            if (moved > 8 || !downNode) return;
            pick(downNode);
            downNode = null;
        }
        svg.addEventListener('pointerup', up);
        svg.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; });
        svg.addEventListener('keydown', function (e) {
            var n = e.target.closest && e.target.closest('.llg-node');
            if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(n.getAttribute('data-key')); }
        });
    }
    function pick(key) {
        var n = (_data && _data.nodes || []).find(function (x) { return x.key === key; });
        if (!n) return;
        var d = document.getElementById('llGraph');
        if (d && d.open) d.close();
        if (n.kind === 'list') {
            if (window._llClearStage) window._llClearStage();
            if (n.token && window._openSharedList) window._openSharedList(n.token);
            else if (window.openNoteListView) window.openNoteListView(n.id, n.title);
        } else if (window._llConnOpenNote) {
            window._llConnOpenNote(n.id, n.lat, n.lng);
        }
    }

    function open(root, title) {
        var d = dlg();
        document.getElementById('llgTitle').textContent = title || llT('The web');
        document.getElementById('llgNote').textContent = llT('Looking…');
        var svg = document.getElementById('llgSvg');
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        if (!d.open) d.showModal();
        return fetch('/api/connections/graph?root=' + encodeURIComponent(root))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
                if (!data || (data.nodes || []).length < 2) {
                    document.getElementById('llgNote').textContent = llT('Nothing links here yet');
                    return null;
                }
                _data = data;
                draw(data);
                return data;
            });
    }

    window.llGraph = { open: open, _layout: layout };
})();
