/* One control for a quality (10-01, "Objects, qualities and modes").
 *
 * A quality is a Concept of kind 'quality' (leelamaps.py, _object_def):
 *   {slug, label, emoji, question, value_type, options, unit,
 *    input:{multi, allow_custom, min, max, step}}
 * The SAME control answers it on a thing (the Object Editor, mode 'edit') and
 * asks it of the map (the Advanced Search drawer and the mode overlay, mode
 * 'search'), so what a person picked when they described their handpan is what
 * they pick when they look for one like it.
 *
 *   llQualityInput(host, def, state, onChange, opts)
 *     host      the element to render into (emptied)
 *     state     edit:   {values:[…]}
 *               search: {op:'any'|'all'|'range'|'has', values:[…], min, max}
 *     onChange  called with the new state after every change
 *     opts      {mode:'edit'|'search', compact:bool}
 *   llQualityState(def, mode)  a blank state for the control
 *   llQualitySummary(def, state)  one line: "D3, A3 +7", "≥ 1,600 USD", "any of Road, Gravel"
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function inp(def) { return (def && def.input) || {}; }
    function isMulti(def) { return !!inp(def).multi; }
    function norm(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

    var cssDone = false;
    function injectCss() {
        if (cssDone || !document.head) return;
        cssDone = true;
        var st = document.createElement('style');
        st.id = 'llq-css';
        st.textContent = [
            '.llq{display:flex;flex-direction:column;gap:6px;font:inherit;min-width:0}',
            '.llq-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0}',
            // touch-action:manipulation: these sit inside a wrapping flex row
            // (.llq-row), not a scrolling one, but the chip row is itself
            // nested inside scrolling pickers elsewhere (the Things form,
            // the Advanced Search drawer) — iOS's tap-vs-scroll gesture
            // recognizer can need a couple of taps to disambiguate otherwise.
            '.llq-chip{appearance:none;border:1.5px solid var(--ll-line,rgba(127,127,127,.45));background:var(--ll-chip-bg,rgba(127,127,127,.08));color:inherit;border-radius:999px;padding:5px 11px;font:inherit;font-size:13px;line-height:1.2;cursor:pointer;touch-action:manipulation;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.llq-chip.on{background:var(--ll-accent,#b8862b);border-color:var(--ll-accent,#b8862b);color:#fff}',
            '.llq-chip.other{border-style:dashed}',
            '.llq-note{font-size:12px;opacity:.7}',
            '.llq-sel{font:inherit;font-size:13px;padding:6px 9px;border:1.5px solid var(--ll-line,rgba(127,127,127,.45));border-radius:8px;background:transparent;color:inherit;max-width:100%;min-width:0}',
            '.llq-in{font:inherit;font-size:13px;padding:6px 9px;border:1.5px solid var(--ll-line,rgba(127,127,127,.45));border-radius:8px;background:transparent;color:inherit;min-width:0;flex:1 1 90px;box-sizing:border-box}',
            '.llq-in[type=number]{flex:0 1 96px}',
            '.llq-range{flex:1 1 120px;min-width:80px;accent-color:var(--ll-accent,#b8862b)}',
            '.llq-unit,.llq-op{font-size:12px;opacity:.75}',
            '.llq-op select{font:inherit;font-size:12px;background:transparent;color:inherit;border:1px solid var(--ll-line,rgba(127,127,127,.45));border-radius:6px;padding:3px 6px}',
            '.llq-q{font-size:12px;opacity:.75}',
            '.llq-count{font-size:11px;opacity:.6;margin-left:auto}'
        ].join('\n');
        document.head.appendChild(st);
    }

    function blankState(def, mode) {
        var s = { values: [] };
        if (mode === 'search') {
            s.op = def && def.value_type === 'number' ? 'range' : 'any';
            s.min = null; s.max = null;
        }
        return s;
    }

    function render(host, def, state, onChange, opts) {
        injectCss();
        opts = opts || {};
        var mode = opts.mode === 'search' ? 'search' : 'edit';
        state = state || blankState(def, mode);
        if (!Array.isArray(state.values)) state.values = state.values == null ? [] : [state.values];
        host.innerHTML = '';
        host.classList.add('llq');
        host.dataset.llqSlug = def.slug || '';
        var vt = def.value_type || 'text';
        var multi = mode === 'search' ? true : isMulti(def);

        function emit() { if (onChange) onChange(state); }
        function row() { var r = document.createElement('div'); r.className = 'llq-row'; host.appendChild(r); return r; }

        if (!opts.compact && def.question && mode === 'edit') {
            var q = document.createElement('div'); q.className = 'llq-q'; q.textContent = def.question; host.appendChild(q);
        }

        if (vt === 'bool') {
            var r0 = row();
            [['Yes', true], ['No', false]].forEach(function (p) {
                var b = document.createElement('button'); b.type = 'button'; b.className = 'llq-chip';
                b.textContent = p[0];
                var on = state.values.length && state.values[0] === p[1];
                if (on) b.classList.add('on');
                b.onclick = function () { state.values = on ? [] : [p[1]]; render(host, def, state, onChange, opts); emit(); };
                r0.appendChild(b);
            });
            return;
        }

        if (vt === 'number') {
            var i = inp(def), unit = def.unit || def.default_unit || '';
            if (mode === 'search') {
                state.op = 'range';
                var r1 = row();
                ['min', 'max'].forEach(function (k, idx) {
                    var n = document.createElement('input'); n.type = 'number'; n.className = 'llq-in';
                    n.placeholder = idx ? 'to' : 'from';
                    if (i.min != null) n.min = i.min; if (i.max != null) n.max = i.max; if (i.step != null) n.step = i.step;
                    if (state[k] != null) n.value = state[k];
                    n.oninput = function () { state[k] = n.value === '' ? null : Number(n.value); emit(); };
                    r1.appendChild(n);
                    if (!idx) { var dash = document.createElement('span'); dash.className = 'llq-unit'; dash.textContent = '–'; r1.appendChild(dash); }
                });
                if (unit) { var u = document.createElement('span'); u.className = 'llq-unit'; u.textContent = unit; r1.appendChild(u); }
                return;
            }
            var r2 = row();
            var n1 = document.createElement('input'); n1.type = 'number'; n1.className = 'llq-in';
            if (i.min != null) n1.min = i.min; if (i.max != null) n1.max = i.max; if (i.step != null) n1.step = i.step;
            if (state.values.length) n1.value = state.values[0];
            var sl = null;
            if (i.min != null && i.max != null) {
                sl = document.createElement('input'); sl.type = 'range'; sl.className = 'llq-range';
                sl.min = i.min; sl.max = i.max; sl.step = i.step != null ? i.step : 'any';
                sl.value = state.values.length ? state.values[0] : i.min;
                sl.oninput = function () { n1.value = sl.value; state.values = [Number(sl.value)]; emit(); };
            }
            n1.oninput = function () { state.values = n1.value === '' ? [] : [Number(n1.value)]; if (sl && n1.value !== '') sl.value = n1.value; emit(); };
            if (sl) r2.appendChild(sl);
            r2.appendChild(n1);
            if (unit) { var u2 = document.createElement('span'); u2.className = 'llq-unit'; u2.textContent = unit; r2.appendChild(u2); }
            return;
        }

        // A place or a media item (Phase B): their own controls. Searching
        // by them is not a thing yet — the overlay leaves them out, and here
        // a search form just says so.
        if (vt === 'location' || vt === 'media') {
            if (mode === 'search') { var rn = row(); var nn = document.createElement('span'); nn.className = 'llq-note'; nn.textContent = 'Not searchable yet'; rn.appendChild(nn); return; }
            if (vt === 'location') renderLocation(def, state, emit, opts, row); else renderMedia(def, state, emit, opts, row);
            return;
        }

        // enum, or text with options; and a free text box
        var options = (def.options || def.enum_options || []).slice();
        var custom = state.values.filter(function (v) { return !options.some(function (o) { return norm(o) === norm(v); }); });
        var allowCustom = vt === 'text' || inp(def).allow_custom !== false;
        if (vt === 'text' && !options.length && !isMulti(def) && mode === 'edit') {
            var r3 = row();
            var t = document.createElement('input'); t.type = 'text'; t.className = 'llq-in';
            t.placeholder = def.question || def.label || '';
            t.value = state.values.length ? state.values[0] : '';
            t.oninput = function () { state.values = t.value.trim() ? [t.value.trim()] : []; emit(); };
            r3.appendChild(t);
            return;
        }
        var rc = row();
        function chip(label, on, onclick, extra) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'llq-chip' + (on ? ' on' : '') + (extra ? ' ' + extra : '');
            b.textContent = label; b.title = label; b.onclick = onclick; rc.appendChild(b); return b;
        }
        options.concat(custom).forEach(function (o) {
            var on = state.values.some(function (v) { return norm(v) === norm(o); });
            chip(o, on, function () {
                if (on) state.values = state.values.filter(function (v) { return norm(v) !== norm(o); });
                else state.values = multi ? state.values.concat([o]) : [o];
                render(host, def, state, onChange, opts); emit();
            });
        });
        if (allowCustom) {
            var box = null;
            chip('Other…', false, function () {
                if (box) { box.focus(); return; }
                box = document.createElement('input'); box.type = 'text'; box.className = 'llq-in';
                box.placeholder = 'Type it…';
                var done = function () {
                    var v = box.value.trim();
                    if (v && !state.values.some(function (x) { return norm(x) === norm(v); })) {
                        state.values = multi ? state.values.concat([v]) : [v];
                    }
                    render(host, def, state, onChange, opts); emit();
                };
                box.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape') { box.remove(); box = null; } };
                box.onblur = function () { if (box && box.value.trim()) done(); };
                rc.appendChild(box); box.focus();
            }, 'other');
        }
        if (mode === 'search' && multi) {
            var ro = row(); ro.className = 'llq-row llq-op';
            var lab = document.createElement('span'); lab.textContent = 'match'; ro.appendChild(lab);
            var sel = document.createElement('select');
            [['any', 'any of these'], ['all', 'all of these']].forEach(function (p) {
                var o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if ((state.op || 'any') === p[0]) o.selected = true; sel.appendChild(o);
            });
            sel.onchange = function () { state.op = sel.value; emit(); };
            ro.appendChild(sel);
            if (state.values.length) { var cnt = document.createElement('span'); cnt.className = 'llq-count'; cnt.textContent = state.values.length + ' picked'; ro.appendChild(cnt); }
        }
    }

    // ── A place (Phase B) ────────────────────────────────────────────────
    // state.values = [{lat, lng, label}] or [{note_id, label, lat?, lng?}].
    // The page lends what it knows through opts.locHooks: mine(cb) → my
    // position, here() → where the note being written is, search(q) → notes
    // by place name. Without hooks (the register page) the control says so.
    function renderLocation(def, state, emit, opts, row) {
        var hooks = opts.locHooks || {};
        var r = row();
        var cur = state.values[0];
        if (cur && typeof cur === 'object') {
            var ch = document.createElement('button'); ch.type = 'button'; ch.className = 'llq-chip on';
            ch.textContent = '📍 ' + (cur.label || (cur.lat != null ? cur.lat.toFixed(4) + ', ' + cur.lng.toFixed(4) : 'A place')) + '  ✕';
            ch.title = 'Remove this place';
            ch.onclick = function () { state.values = []; emit(); if (opts.repaint) opts.repaint(); };
            r.appendChild(ch);
            return;
        }
        var any = false;
        function pick(loc) { if (!loc) return; state.values = [loc]; emit(); if (opts.repaint) opts.repaint(); }
        if (hooks.mine) {
            any = true;
            var b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'llq-chip'; b1.textContent = '📍 Use my location';
            b1.onclick = function () { b1.disabled = true; hooks.mine(function (loc) { b1.disabled = false; if (loc) pick(loc); }); };
            r.appendChild(b1);
        }
        if (hooks.here) {
            var hl = hooks.here();
            if (hl) {
                any = true;
                var b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'llq-chip'; b2.textContent = '📌 Where this note is';
                b2.onclick = function () { pick(hl); };
                r.appendChild(b2);
            }
        }
        if (hooks.search) {
            any = true;
            var r2 = row();
            var t = document.createElement('input'); t.type = 'text'; t.className = 'llq-in'; t.placeholder = 'Search a place on the map…';
            var res = document.createElement('div'); res.className = 'llq-row';
            t.oninput = function () {
                res.innerHTML = '';
                var q = t.value.trim().toLowerCase();
                if (q.length < 2) return;
                (hooks.search(q) || []).slice(0, 8).forEach(function (hit) {
                    var c = document.createElement('button'); c.type = 'button'; c.className = 'llq-chip'; c.textContent = '📍 ' + hit.label;
                    c.onclick = function () { pick(hit); };
                    res.appendChild(c);
                });
            };
            r2.appendChild(t); host_after(r2, res);
        }
        if (!any) {
            var n = document.createElement('span'); n.className = 'llq-note'; n.textContent = 'Set this from the map, on your profile.';
            r.appendChild(n);
        }
    }
    function host_after(rowEl, el) { rowEl.parentNode.appendChild(el); }

    // ── A media item (Phase B) ───────────────────────────────────────────
    // state.values = [{media_id, label}]; opts.mediaItems = [{id, label, type}]
    // are the note's own items, as the form's strip lists them.
    function renderMedia(def, state, emit, opts, row) {
        var items = (opts.mediaItems || []).filter(function (it) { return it && it.id && it.type !== 'object' && it.type !== 'text'; });
        var r = row();
        // A host that can take an upload (the note form) passes
        // opts.uploadMedia(file, cb) — cb({id, label, type}) once the file is
        // in the strip. The answer no longer dead-ends on an empty strip.
        function uploadBtn() {
            if (typeof opts.uploadMedia !== 'function') return null;
            var b = document.createElement('button'); b.type = 'button'; b.className = 'llq-chip';
            b.textContent = '⬆ Upload';
            var f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*,video/*,audio/*'; f.style.display = 'none';
            b.onclick = function () { f.click(); };
            f.onchange = function () {
                if (!f.files || !f.files[0]) return;
                b.disabled = true; b.textContent = '⬆ Uploading…';
                opts.uploadMedia(f.files[0], function (it) {
                    b.disabled = false; b.textContent = '⬆ Upload';
                    if (!it || !it.id) return;
                    state.values = [{ media_id: it.id, label: it.label || '' }];
                    emit();
                    if (typeof opts.repaint === 'function') opts.repaint();
                });
            };
            b.appendChild(f);
            return b;
        }
        if (!items.length) {
            var up0 = uploadBtn();
            var n = document.createElement('span'); n.className = 'llq-note';
            n.textContent = opts.mediaItems
                ? (up0 ? 'Upload one, or add it to the note first.' : 'Add a photo or file to the note first, then pick it here.')
                : 'Pick this from the note, on the map.';
            r.appendChild(n);
            if (up0) r.appendChild(up0);
            return;
        }
        var sel = document.createElement('select'); sel.className = 'llq-sel';
        var o0 = document.createElement('option'); o0.value = ''; o0.textContent = def.question || 'Which one?'; sel.appendChild(o0);
        var cur = state.values[0] && state.values[0].media_id;
        items.forEach(function (it) {
            var o = document.createElement('option'); o.value = String(it.id); o.textContent = it.label;
            if (Number(cur) === Number(it.id)) o.selected = true;
            sel.appendChild(o);
        });
        sel.onchange = function () {
            var it = items.filter(function (x) { return String(x.id) === sel.value; })[0];
            state.values = it ? [{ media_id: it.id, label: it.label }] : [];
            emit();
        };
        r.appendChild(sel);
        var up = uploadBtn();
        if (up) r.appendChild(up);
    }

    function summary(def, state) {
        if (!state) return '';
        var vs = (state.values || []).map(function (v) {
            if (v && typeof v === 'object') return v.label || (v.lat != null ? Number(v.lat).toFixed(4) + ', ' + Number(v.lng).toFixed(4) : 'one');
            return v === true ? 'Yes' : v === false ? 'No' : String(v);
        });
        var unit = (def && (def.unit || def.default_unit)) || '';
        if (def && def.value_type === 'number' && state.op === 'range') {
            var lo = state.min, hi = state.max;
            if (lo == null && hi == null) return '';
            var fmt = function (n) { return Number(n).toLocaleString(window._llLocale || undefined); };
            return (lo != null && hi != null ? fmt(lo) + '–' + fmt(hi) : lo != null ? '≥ ' + fmt(lo) : '≤ ' + fmt(hi)) + (unit ? ' ' + unit : '');
        }
        if (!vs.length) return '';
        var head = vs.slice(0, 3).join(', ') + (vs.length > 3 ? ' +' + (vs.length - 3) : '');
        if (state.op === 'all' && vs.length > 1) return 'all of ' + head;
        if (state.op === 'any' && vs.length > 1) return 'any of ' + head;
        return head + (unit && def && def.value_type === 'number' ? ' ' + unit : '');
    }

    // The facet value the server reads (leelamaps.py _quality_facet_norm).
    function toFacet(def, state) {
        if (!def || !state) return null;
        if (def.value_type === 'number') {
            if (state.min == null && state.max == null) return null;
            return { slug: def.slug, op: 'range', min: state.min, max: state.max };
        }
        if (!(state.values || []).length) return null;
        return { slug: def.slug, op: state.op === 'all' ? 'all' : 'any', values: state.values.slice() };
    }
    function fromFacet(def, value) {
        var s = blankState(def, 'search');
        if (!value) return s;
        if (typeof value === 'string') { try { value = JSON.parse(value); } catch (e) { return s; } }
        if (value.op) s.op = value.op;
        if (Array.isArray(value.values)) s.values = value.values.slice();
        if (value.min != null) s.min = Number(value.min);
        if (value.max != null) s.max = Number(value.max);
        return s;
    }

    window.llQualityInput = render;
    window.llQualityState = blankState;
    window.llQualitySummary = summary;
    window.llQualityToFacet = toFacet;
    window.llQualityFromFacet = fromFacet;
})();
