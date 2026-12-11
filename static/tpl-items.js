/* Templates as item sets (owner, 09-30) — the client twin of the Python in
 * leelamaps.py (_tpl_key, _tpl_field_line, _template_items_from_text,
 * _template_text_from_items). tests/tests_template_items_e2e.py runs both over
 * every template there is and requires the same output, so a change here is
 * a change there.
 *
 * A template is a list of items, the kinds a note's library holds:
 *   {type:'text', title, body, hint, field}  field: a blank to fill in — the
 *       title asks, the hint is shown and never saved, and it becomes a note
 *       item only once answered. Not a field: a lead or passage, saved as is.
 *   {type:'poll'|'question', title, specs}
 *   {type:'object', kind:'thing', concept_id, label, emoji}  an object to
 *       answer (10-02), never its answers: using the template puts an
 *       unanswered card for it in the library. No text form.
 * Text templates ("Label: " lines) are read into items on the way in; every
 * template also has a text copy for the doors that still take text.
 */
(function () {
    'use strict';
    var LABEL_CHARS = 60, HINT_CHARS = 200, TEXT_MAX = 20000, ITEM_MAX = 40;
    var LABEL_RE = /^\s*([^:\n]{1,120}?)\s*:(?!\/\/)[ \t]*(.*?)\s*$/;
    var PAREN_RE = /^(.*?)\s*\(([^()]*)\)?\s*$/;   // ')' optional: stored labels were cut at 60

    function key(label) {
        label = String(label == null ? '' : label).trim().replace(/:+$/, '').trim();
        var m = PAREN_RE.exec(label);
        if (m && m[1].trim()) label = m[1];
        return label.replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function fieldLine(line) {
        var m = LABEL_RE.exec(line || '');
        if (!m) return null;
        var label = m[1].trim(), rest = m[2].trim();
        if (/\d$/.test(label) && /^\d/.test(rest)) return null;      // 10:30
        var hint = '';
        var pm = PAREN_RE.exec(label);
        if (pm && pm[1].trim()) { label = pm[1].trim(); hint = pm[2].trim(); }
        if (!label || label.split(/\s+/).filter(Boolean).length > 10 || label.length > LABEL_CHARS) return null;
        if (/[.!?]\s+[A-Z]/.test(label) || '!?,;'.indexOf(label.charAt(label.length - 1)) >= 0) return null;
        if (rest) {
            if (rest.charAt(0) === '(' && rest.charAt(rest.length - 1) === ')') rest = rest.slice(1, -1).trim();
            hint = hint ? hint + ' · ' + rest : rest;
        }
        return [label, hint.slice(0, HINT_CHARS)];
    }

    function fromText(text) {
        var lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
        var items = [], lead = [], seen = {}, i = 0;
        while (i < lines.length && fieldLine(lines[i]) === null) { lead.push(lines[i]); i++; }
        var leadText = lead.join('\n').replace(/^\n+|\n+$/g, '');
        if (leadText.trim()) {
            var all = leadText.trim(), nl = all.indexOf('\n');
            var first = nl < 0 ? all : all.slice(0, nl), rest = nl < 0 ? '' : all.slice(nl + 1);
            var title, body;
            if (first.trim().length <= 200) { title = first.trim(); body = rest.replace(/^\n+|\n+$/g, '').trim(); }
            else { title = ''; body = all; }
            items.push({type: 'text', title: title, body: body.slice(0, TEXT_MAX), hint: '', field: false});
        }
        var last = null;
        for (; i < lines.length; i++) {
            var f = fieldLine(lines[i]);
            if (f === null) {
                var extra = lines[i].trim();
                if (extra && last) last.hint = (last.hint ? last.hint + ' ' + extra : extra).slice(0, HINT_CHARS);
                continue;
            }
            var k = key(f[0]);
            if (!k || seen[k]) { last = null; continue; }
            seen[k] = true;
            last = {type: 'text', title: f[0], body: '', hint: f[1], field: true};
            items.push(last);
            if (items.length >= ITEM_MAX) break;
        }
        return items;
    }

    function toText(items) {
        var head = [], fields = [];
        (items || []).forEach(function (it) {
            if (!it || (it.type || 'text') !== 'text') return;
            if (it.field) {
                var t = it.title || '', h = it.hint || '';
                fields.push(h ? t + ': ' + h : t + ': ');
            } else {
                var part = [(it.title || '').trim(), (it.body || '').trim()].filter(Boolean).join('\n\n');
                if (part) head.push(part);
            }
        });
        var out = head.join('\n\n');
        if (fields.length) out = (out ? out + '\n\n' : '') + fields.join('\n');
        return out;
    }

    // A template's items whatever shape it arrived in: saved rows and ?tpl=v2
    // links carry items; chip templates, quests' built-in text and v1 links
    // carry text.
    function of(t) {
        if (!t) return [];
        if (Array.isArray(t.items) && t.items.length) return t.items.map(function (it) { return Object.assign({}, it); });
        return fromText(t.text || '');
    }

    function labels(items) {
        return (items || []).filter(function (it) { return (it.type || 'text') === 'text' && it.field; })
                            .map(function (it) { return it.title; });
    }

    // Two templates combined: the second's fields join unless the first
    // already asks them; its passages join unless the first has the same one.
    function merge(a, b) {
        var out = (a || []).map(function (it) { return Object.assign({}, it); });
        var keys = {}, leads = {}, objs = {};
        out.forEach(function (it) {
            if (it.field) keys[key(it.title)] = true;
            else if ((it.type || 'text') === 'text') leads[(it.title || '') + '\n' + (it.body || '')] = true;
            else if (it.type === 'object') objs[it.concept_id] = true;
        });
        (b || []).forEach(function (it) {
            if ((it.type || 'text') === 'text') {
                if (it.field) { var k = key(it.title); if (!k || keys[k]) return; keys[k] = true; }
                else { var lk = (it.title || '') + '\n' + (it.body || ''); if (leads[lk]) return; leads[lk] = true; }
            } else if (it.type === 'object') {
                // Two templates that both ask about a handpan ask once.
                if (objs[it.concept_id]) return; objs[it.concept_id] = true;
            }
            out.push(Object.assign({}, it));
        });
        return out.slice(0, ITEM_MAX);
    }

    // ── Reading a template note ─────────────────────────────────────────────
    // A reader sees a template note's answers as ONE card, label beside answer
    // (owner, 09-30), not a tile per question. `items` is a note's library in
    // display order (note.media rows, or the guest page's blocks, whose words
    // are in .body rather than .specs.body); `fields` is note.template_fields.
    // Each run of consecutive answered fields — with a titled passage directly
    // before it as the card's heading, the "📚 Free Share" lead — becomes one
    // pseudo-item. It is typed 'text' on purpose: every surface that already
    // knows a passage (tiles, the one-passage rule, Browse, the lightbox's
    // "not a picture") treats it as one, and its specs.body is the answers as
    // "Label: answer" lines, so a renderer that has not learnt the card still
    // shows something true. Unanswered questions are never shown to readers.
    function groupForm(items, fields) {
        items = items || [];
        var keys = {}, any = false;
        (fields || []).forEach(function (l) { var k = key(l); if (k) { keys[k] = true; any = true; } });
        if (!any) return items;
        function words(m) { return String((m.specs && m.specs.body) || m.body || '').trim(); }
        function isText(m) { return m && m.media_type === 'text' && !m.virtual && !m.form; }
        function isField(m) { return isText(m) && m.title && keys[key(m.title)]; }
        var out = [], i = 0;
        while (i < items.length) {
            var m = items[i];
            if (!isField(m)) { out.push(m); i++; continue; }
            var run = [];
            while (i < items.length && isField(items[i])) { run.push(items[i]); i++; }
            var rows = run.filter(function (r) { return words(r); })
                          .map(function (r) { return {id: r.id, label: String(r.title).trim(), body: words(r)}; });
            if (!rows.length) continue;
            var prev = out[out.length - 1], lead = null;
            if (isText(prev) && !isField(prev) && prev.title) lead = out.pop();
            var intro = lead ? words(lead) : '';
            out.push({
                id: 'f' + run[0].id, form: true, media_type: 'text',
                title: lead ? String(lead.title).trim() : null, lead_body: intro, lead_id: lead ? lead.id : null,
                rows: rows,
                specs: {body: (intro ? intro + '\n\n' : '') + rows.map(function (r) { return r.label + ': ' + r.body; }).join('\n')},
                folder: null, is_hidden: false, privacy: null, locals_only: false,
                sort_order: (lead || run[0]).sort_order
            });
        }
        return out;
    }

    var api = {key: key, fieldLine: fieldLine, fromText: fromText, toText: toText, of: of, labels: labels, merge: merge,
               groupForm: groupForm};
    if (typeof window !== 'undefined') window.TplItems = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
