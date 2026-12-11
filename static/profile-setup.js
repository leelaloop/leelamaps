/* The profile's questions, outside the map (10-03).
 *
 * register.html has no library form, so this lays a mode's profile items out
 * as plain fields: each text question as an input, the object as one row per
 * quality answered with the SAME control the map uses (quality-input.js,
 * llQualityInput in edit mode) and a lock per answer, qualifiers unfolding
 * once their quality has an answer — the shape of the Object card's form,
 * minus the card. collect() returns what /api/profile/setup takes.
 *
 *   var setup = llProfileSetup(host, modes)
 *     host   the element to render into (emptied)
 *     modes  [{id, label, emoji, question, items:[…template items…],
 *              qualities:[…as _object_def gives them…]}]
 *   setup.collect() → {fields:[{title, body}], things:[{concept_id, values, qprivacy}], mode_ids:[…]}
 */
(function () {
    'use strict';

    var cssDone = false;
    function injectCss() {
        if (cssDone || !document.head) return;
        cssDone = true;
        var st = document.createElement('style');
        st.id = 'pfs-css';
        st.textContent = [
            // The card is light on a page that may be dark: its own text colour,
            // and the quality control's tokens set here so its chips read on white.
            '.pfs-mode{margin:0 0 16px;padding:12px 14px;border:1.5px solid #e5e7eb;border-radius:14px;text-align:left;background:#fff;color:#111827;--ll-line:#d1d5db;--ll-chip-bg:#f3f4f6;--ll-accent:#667eea}',
            '.pfs-mode .llq-chip{color:#374151}',
            '.pfs-mode .llq-chip.on{color:#fff}',
            '.pfs-mode input,.pfs-mode select,.pfs-mode textarea{color:#111827;background:#fff}',
            '.pfs-mode-h{font-size:14px;font-weight:800;color:#111827;margin-bottom:2px}',
            '.pfs-mode-q{font-size:12px;color:#6b7280;margin-bottom:10px;line-height:1.4}',
            '.pfs-field{display:block;margin:0 0 10px}',
            '.pfs-field>span,.pfs-ql{display:block;font-size:12px;font-weight:700;color:#374151;margin-bottom:4px}',
            '.pfs-field>input{width:100%;box-sizing:border-box;padding:9px 11px;border:1.5px solid #e5e7eb;border-radius:10px;font:inherit;font-size:14px;color:#111827;background:#fff}',
            '.pfs-field>input:focus{outline:none;border-color:#667eea}',
            '.pfs-row{margin:0 0 10px;padding:0 0 10px;border-bottom:1px dashed #eef0f3}',
            '.pfs-row.is-sub{margin-left:14px;padding-left:10px;border-left:2px solid #e5e7eb}',
            '.pfs-row:last-child{border-bottom:none;padding-bottom:0}',
            '.pfs-qh{display:flex;align-items:center;justify-content:space-between;gap:8px}',
            '.pfs-lock{font:inherit;font-size:11.5px;color:#6b7280;border:1px solid #e5e7eb;border-radius:8px;padding:3px 6px;background:#fff;max-width:46%}',
            '.pfs-note{font-size:11.5px;color:#9ca3af;margin-top:6px;line-height:1.4}'
        ].join('\n');
        document.head.appendChild(st);
    }
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    window.llProfileSetup = function (host, modes, opts) {
        injectCss();
        host.innerHTML = '';
        var fields = [];     // {title, input}
        var things = {};     // concept_id → {values:{slug:state}, qpriv:{slug:'friends'|'private'}, defs:{slug:def}}
        var modeIds = [];
        var canQ = !!(window.llQualityInput && window.llQualityState);

        function thingFor(cid) {
            return things[cid] || (things[cid] = { values: {}, qpriv: {}, defs: {} });
        }
        function filled(t, slug) {
            var s = t.values[slug];
            return !!(s && s.values && s.values.length);
        }
        function qRow(t, qd, sub) {
            var r = el('div', 'pfs-row' + (sub ? ' is-sub' : ''));
            r.dataset.slug = qd.slug;
            var h = el('div', 'pfs-qh');
            h.appendChild(el('span', 'pfs-ql', (qd.emoji ? qd.emoji + ' ' : '') + (qd.question || qd.label) + (qd.unit ? ' (' + qd.unit + ')' : '')));
            var lock = el('select', 'pfs-lock'); lock.title = 'Who may see this answer';
            [['', 'Everyone'], ['friends', 'Friends'], ['private', 'Only me']].forEach(function (p) {
                var o = el('option', null, p[1]); o.value = p[0];
                if ((t.qpriv[qd.slug] || (qd.is_sensitive ? 'private' : '')) === p[0]) o.selected = true;
                lock.appendChild(o);
            });
            if (qd.is_sensitive && !t.qpriv[qd.slug]) t.qpriv[qd.slug] = 'private';
            lock.onchange = function () { if (lock.value) t.qpriv[qd.slug] = lock.value; else delete t.qpriv[qd.slug]; };
            h.appendChild(lock); r.appendChild(h);
            var inp = el('div');
            t.defs[qd.slug] = qd;
            t.values[qd.slug] = t.values[qd.slug] || window.llQualityState(qd, 'edit');
            window.llQualityInput(inp, qd, t.values[qd.slug], function () { paintQualifiers(t, qd, r); }, { mode: 'edit', compact: true });
            r.appendChild(inp);
            return r;
        }
        function paintQualifiers(t, qd, r) {
            // A qualifier unfolds under its quality once that has an answer.
            var next = r.nextElementSibling;
            while (next && next.classList.contains('is-sub')) { var gone = next; next = next.nextElementSibling; gone.remove(); }
            if (!filled(t, qd.slug)) return;
            var after = r;
            (qd.qualifiers || []).forEach(function (qq) {
                if (qq.value_type === 'media' || qq.value_type === 'location') return;
                var rr = qRow(t, qq, true); after.insertAdjacentElement('afterend', rr); after = rr;
            });
        }

        (modes || []).forEach(function (m) {
            if (!m || !m.id) return;
            modeIds.push(m.id);
            var card = el('div', 'pfs-mode');
            card.appendChild(el('div', 'pfs-mode-h', (m.emoji ? m.emoji + ' ' : '') + (m.label || '')));
            if (m.question) card.appendChild(el('div', 'pfs-mode-q', m.question));
            var anyQ = false;
            (m.items || []).forEach(function (it) {
                if (!it) return;
                if (it.type === 'text' && it.field && it.title) {
                    var f = el('label', 'pfs-field');
                    f.appendChild(el('span', null, it.title));
                    var i = el('input'); i.type = 'text'; i.maxLength = 500;
                    if (it.hint) i.placeholder = it.hint;
                    f.appendChild(i); card.appendChild(f);
                    fields.push({ title: it.title, input: i });
                } else if (it.type === 'object' && canQ) {
                    // The object's qualities, when the item is this mode's own
                    // object (the only one the register page knows the qualities of).
                    if (parseInt(it.concept_id, 10) !== parseInt(m.id, 10)) return;
                    var t = thingFor(m.id);
                    (m.qualities || []).forEach(function (qd) {
                        if (qd.value_type === 'media' || qd.value_type === 'location') return;
                        var r = qRow(t, qd, false); card.appendChild(r); paintQualifiers(t, qd, r);
                        anyQ = true;
                    });
                }
            });
            if (anyQ) card.appendChild(el('div', 'pfs-note', 'Answer what you like — each answer has its own lock, and it all goes on your profile where you can change it.'));
            host.appendChild(card);
        });

        return {
            collect: function () {
                var out = { fields: [], things: [], mode_ids: modeIds.slice() };
                fields.forEach(function (f) {
                    var v = (f.input.value || '').trim();
                    if (v) out.fields.push({ title: f.title, body: v });
                });
                Object.keys(things).forEach(function (cid) {
                    var t = things[cid], values = {};
                    Object.keys(t.values).forEach(function (slug) {
                        var s = t.values[slug];
                        if (s && s.values && s.values.length) values[slug] = s.values.slice();
                    });
                    if (!Object.keys(values).length) return;
                    var qp = {};
                    Object.keys(t.qpriv).forEach(function (slug) { if (values[slug] !== undefined) qp[slug] = t.qpriv[slug]; });
                    out.things.push({ concept_id: parseInt(cid, 10), values: values, qprivacy: qp });
                });
                return out;
            }
        };
    };
})();
