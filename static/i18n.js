/* Interface languages (10-15) — the client half. See docs/i18n.md.

   English is the source and the key. /i18n/<lang>.js (loaded just before this
   file, only when the language is not English) sets window.LL_I18N to
   {english: translation}. Two ways a string reaches the reader translated:

   1. llT('English text', {vars}) — for words built with values in them
      ('{n} notes nearby'). Missing keys come back as the English, filled.
   2. The exact-match translator below — for everything else, which is most of
      the app: every text node and placeholder/title/aria-label/alt that EQUALS
      a catalog key (trimmed, whitespace collapsed) is swapped as it appears,
      in the same microtask the node was added, so English never paints.

   What it must never touch is what people wrote. Any subtree marked
   data-ll-raw (note text, comments, names, bylines) is skipped whole — a note
   that just says "Save" stays "Save". Inputs, textareas, contenteditable,
   scripts, styles and map markers are skipped too.

   English pays nothing: with no catalog the observer is never started. */
(function () {
    'use strict';
    var CAT = window.LL_I18N || {};
    var html = document.documentElement;
    var LANG = window.LL_I18N_LANG || html.getAttribute('lang') || 'en';
    var hasCat = false;
    for (var _k in CAT) { hasCat = true; break; }
    var ACTIVE = LANG !== 'en' && hasCat;
    var HARVEST = /[?&]i18n_harvest=1\b/.test(location.search);

    function fill(s, vars) {
        if (!vars) return s;
        return s.replace(/\{(\w+)\}/g, function (m, k) {
            return Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m;
        });
    }

    function llT(str, vars) {
        if (str == null) return '';
        str = String(str);
        var tr = ACTIVE ? CAT[str] : null;
        return fill(tr || str, vars);
    }
    window.llT = llT;
    window._llLang = LANG;
    // A BCP-47 tag Intl and toLocale* accept as-is ('zh-Hans' included). When
    // the browser speaks the same language, its region wins — en-GB keeps
    // day-month dates, pt-BR its own number format.
    var nav = (navigator.language || '').replace('_', '-');
    window._llLocale = (nav && nav.split('-')[0].toLowerCase() === LANG.split('-')[0].toLowerCase()
                        && LANG !== 'zh-Hans') ? nav : LANG;
    window._llRtl = (html.getAttribute('dir') || '') === 'rtl';
    window._llLangs = window.LL_LANGS || null;

    // Choose a language: the server remembers it (account and cookie), and the
    // page reloads so every surface — server-rendered or not — redraws in it.
    window._llSetLang = function (lang) {
        return fetch('/api/prefs/lang', {
            method: 'POST', credentials: 'same-origin',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({lang: lang})
        }).then(function (r) { return r.json(); }).then(function (d) {
            if (d && d.success) {
                try { localStorage.setItem('ll_lang', d.lang); } catch (e) {}
                location.reload();
            }
            return d;
        });
    };

    // Basemap place names in the reader's language. Mapbox's own tiles carry
    // name_<lang> next to name; every ["get","name"] in a basemap label's
    // text-field becomes "name_<lang>, else name" — the way the
    // mapbox-gl-language plugin does it, without the plugin. English, and any
    // label without a translation, read exactly as before. Call on style.load:
    // a style switch rebuilds every layer.
    window._llApplyMapLanguage = function (m) {
        if (!m || !m.getStyle || LANG === 'en') return;
        var field = 'name_' + LANG;
        function swap(e) {
            if (!Array.isArray(e)) return e;
            if (e.length === 2 && e[0] === 'get' && e[1] === 'name') {
                return ['coalesce', ['get', field], ['get', 'name']];
            }
            if (e[0] === 'coalesce' && JSON.stringify(e).indexOf(field) >= 0) return e;
            return e.map(swap);
        }
        var layers = [];
        try { layers = (m.getStyle() || {}).layers || []; } catch (e) { return; }
        layers.forEach(function (l) {
            if (l.type !== 'symbol' || l.source !== 'composite') return;
            var tf;
            try { tf = m.getLayoutProperty(l.id, 'text-field'); } catch (e) { return; }
            if (!tf) return;
            if (typeof tf === 'string') {
                if (tf.indexOf('{name}') < 0) return;
                tf = ['coalesce', ['get', field], ['get', 'name']];
            } else {
                var s = JSON.stringify(tf);
                if (s.indexOf('"name"') < 0 || s.indexOf(field) >= 0) return;
                tf = swap(tf);
            }
            try { m.setLayoutProperty(l.id, 'text-field', tf); } catch (e) {}
        });
    };

    // ── translating posts (10-15) ─────────────────────────────────────────
    // A post carries the language it was written in (note.lang, NULL = en).
    // When that is not the reader's, its surfaces get a Translate link from
    // llTranslate.link(kind, id, lang); the words it replaces are the elements
    // marked data-tr="<kind>:<id>" data-tr-field="<field>" (and optionally
    // data-tr-mode="title" | "rest" for the map card's two cuts of the text).
    // One tap swaps them in place and the link becomes Show original. The
    // translation is the server's (/api/translate), made once per language
    // and shared; it only ever reaches someone who can see the post.
    function primary(l) { return String(l || 'en').split('-')[0].toLowerCase(); }
    function escHtml(t) {
        return String(t).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function cut(text, mode) {
        if (!mode) return text;
        var lines = String(text).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        return mode === 'title' ? (lines[0] || '').slice(0, 120) : lines.slice(1).join(' ').slice(0, 240);
    }
    function render(text, mode) {
        if (mode) return escHtml(cut(text, mode));
        // The page's own reader, so a translated passage keeps its hotlinks.
        try { if (typeof window._llRichText === 'function') return window._llRichText(text); } catch (e) {}
        var h = escHtml(text).replace(/\n/g, '<br>');
        try { if (typeof window._linkifyHtml === 'function') h = window._linkifyHtml(h); } catch (e) {}
        try { if (typeof window._mentionifyHtml === 'function') h = window._mentionifyHtml(h); } catch (e) {}
        return h;
    }
    var trCache = {};            // "kind:id" -> server result
    var trQueue = {};            // kind -> {ids: [], waiters: {id: [resolve, reject]}}
    var trOrig = new WeakMap();  // element -> its original innerHTML

    function trFetch(kind, id) {
        var key = kind + ':' + id;
        if (trCache[key]) return Promise.resolve(trCache[key]);
        return new Promise(function (resolve, reject) {
            var q = trQueue[kind] || (trQueue[kind] = {ids: [], waiters: {}});
            if (!q.waiters[id]) { q.ids.push(id); q.waiters[id] = []; }
            q.waiters[id].push([resolve, reject]);
            if (q.timer) return;
            // A comment thread asks for many at once: one request for all.
            q.timer = setTimeout(function () {
                delete trQueue[kind];
                fetch('/api/translate', {
                    method: 'POST', credentials: 'same-origin',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({kind: kind, ids: q.ids, lang: LANG})
                }).then(function (r) {
                    return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Translation failed'); return d; });
                }).then(function (d) {
                    (d.results || []).forEach(function (res) { trCache[kind + ':' + res.id] = res; });
                    q.ids.forEach(function (i) {
                        var res = trCache[kind + ':' + i];
                        q.waiters[i].forEach(function (w) { res ? w[0](res) : w[1](new Error('Not available')); });
                    });
                }).catch(function (err) {
                    q.ids.forEach(function (i) { q.waiters[i].forEach(function (w) { w[1](err); }); });
                });
            }, 40);
        });
    }

    function trTargets(kind, id) {
        return document.querySelectorAll('[data-tr="' + kind + ':' + id + '"]');
    }

    function trShow(btn) {
        var kind = btn.getAttribute('data-tr-kind'), id = btn.getAttribute('data-tr-id');
        if (btn.getAttribute('data-tr-state') === 'shown') {
            trTargets(kind, id).forEach(function (el) {
                if (trOrig.has(el)) { el.innerHTML = trOrig.get(el); trOrig.delete(el); }
            });
            document.querySelectorAll('.ll-tr-link[data-tr-kind="' + kind + '"][data-tr-id="' + id + '"]').forEach(function (b) {
                b.setAttribute('data-tr-state', 'orig'); b.textContent = llT('Translate');
            });
            return Promise.resolve();
        }
        btn.setAttribute('data-tr-state', 'busy');
        btn.textContent = llT('Translating…');
        return trFetch(kind, id).then(function (res) {
            var links = document.querySelectorAll('.ll-tr-link[data-tr-kind="' + kind + '"][data-tr-id="' + id + '"]');
            if (res.same) {          // already in the reader's language
                links.forEach(function (b) { b.remove(); });
                return;
            }
            trTargets(kind, id).forEach(function (el) {
                var f = el.getAttribute('data-tr-field') || 'text';
                var t = res.fields && res.fields[f];
                if (t == null) return;
                if (!trOrig.has(el)) trOrig.set(el, el.innerHTML);
                el.innerHTML = render(t, el.getAttribute('data-tr-mode'));
            });
            links.forEach(function (b) { b.setAttribute('data-tr-state', 'shown'); b.textContent = llT('Show original'); });
        }).catch(function (err) {
            btn.setAttribute('data-tr-state', 'orig');
            btn.textContent = llT('Translate');
            if (typeof window.showToast === 'function') window.showToast(llT(String(err && err.message || 'Translation failed')));
        });
    }

    document.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.ll-tr-link') : null;
        if (!b) return;
        // Capture phase: a comment row or a map card would otherwise take the
        // tap as its own.
        e.preventDefault(); e.stopPropagation();
        if (b.getAttribute('data-tr-state') !== 'busy') trShow(b);
    }, true);

    var autoMo = null;
    function autoStart() {
        if (autoMo || !window.MutationObserver) return;
        // Only what a person actually opens: a link that is still on screen a
        // moment after it was drawn. Markers' unopened popups never qualify.
        autoMo = new MutationObserver(function (records) {
            if (!window._autoTranslate) return;
            records.forEach(function (r) {
                r.addedNodes.forEach(function (n) {
                    if (n.nodeType !== 1) return;
                    var links = n.matches && n.matches('.ll-tr-link') ? [n] : n.querySelectorAll ? n.querySelectorAll('.ll-tr-link') : [];
                    Array.prototype.forEach.call(links, function (b) {
                        setTimeout(function () {
                            if (b.isConnected && b.getClientRects().length && !b.getAttribute('data-tr-state')) trShow(b);
                        }, 300);
                    });
                });
            });
        });
        autoMo.observe(document.documentElement, {childList: true, subtree: true});
    }

    window.llTranslate = {
        // Does a post in `lang` need translating for this reader?
        needed: function (lang) { return primary(lang) !== primary(LANG); },
        // The link, as HTML, or '' when the post is already in the reader's language.
        link: function (kind, id, lang) {
            if (!this.needed(lang) || window.LL_NO_TRANSLATE) return '';
            return '<button type="button" class="ll-tr-link" data-ll-raw data-tr-kind="' + escHtml(kind)
                + '" data-tr-id="' + escHtml(id) + '">' + escHtml(llT('Translate')) + '</button>';
        },
        show: trShow,
        auto: function (on) { window._autoTranslate = !!on; if (on) autoStart(); }
    };
    document.addEventListener('DOMContentLoaded', function () { if (window._autoTranslate) autoStart(); });

    // ── exact-match translator ────────────────────────────────────────────
    var harvested = HARVEST ? (window._llHarvest = new Set()) : null;
    if (!ACTIVE && !HARVEST) return;

    var ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
    var SKIP = {SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, TEMPLATE: 1, IFRAME: 1};
    var done = new WeakMap();        // text node -> the value we last wrote
    var LETTER = /[A-Za-z]/;
    var LEAD = null;
    try { LEAD = new RegExp('^([^\\p{L}\\p{N}]+)(\\p{L}.*)$', 'u'); } catch (e) {}

    function lookup(raw) {
        var s = raw.trim();
        if (!s || !LETTER.test(s)) return null;
        var tr = CAT[s];
        if (tr == null) {
            var n = s.replace(/\s+/g, ' ');
            if (n !== s) tr = CAT[n];
            // "📅 Events" built as mark + ' ' + label: set a leading emoji or
            // symbol aside and look up the words.
            if (tr == null && LEAD) {
                var m = n.match(LEAD);
                if (m && CAT[m[2]] != null) tr = m[1] + CAT[m[2]];
            }
            if (tr == null) {
                if (harvested && n.length < 400) harvested.add(n);
                return null;
            }
        }
        if (!ACTIVE) return null;
        var lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
        return lead + tr + trail;
    }

    // Where people's own words render, by class, for the surfaces that do not
    // carry data-ll-raw themselves: note bodies, library titles and passages,
    // the map card's passage pages, comments.
    var RAW_SEL = '.np-text,.thumb-title,.mc-pg-textin,[id^="comment-text-"],.lib-text,.np-passage,' +
                  '.nm-text-card-title,.nm-text-card-body,.nm-text-tile-title,.nm-text-tile-body,.nm-form-v,.nm-form-intro';

    function skipEl(el) {
        return SKIP[el.tagName] === 1 || el.hasAttribute('data-ll-raw') || el.isContentEditable ||
               (el.matches && el.matches(RAW_SEL)) ||
               (el.classList && (el.classList.contains('mapboxgl-marker') ||
                                 el.classList.contains('mapboxgl-canvas-container')));
    }

    function doAttrs(el) {
        for (var i = 0; i < ATTRS.length; i++) {
            var v = el.getAttribute(ATTRS[i]);
            if (v) {
                var t = lookup(v);
                if (t != null && t !== v) el.setAttribute(ATTRS[i], t);
            }
        }
        if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) {
            var tv = lookup(el.value);
            if (tv != null && tv !== el.value) el.value = tv;
        }
    }

    function doText(node) {
        var v = node.data;
        if (done.get(node) === v) return;
        var t = lookup(v);
        if (t != null && t !== v) { node.data = t; done.set(node, t); }
        else done.set(node, v);
    }

    function insideRaw(node) {
        var el = node.nodeType === 1 ? node : node.parentElement;
        for (; el; el = el.parentElement) {
            if (skipEl(el)) return true;
        }
        return false;
    }

    var FILTER = {
        acceptNode: function (n) {
            if (n.nodeType === 1) {
                if (skipEl(n)) return NodeFilter.FILTER_REJECT;
                doAttrs(n);
                return NodeFilter.FILTER_SKIP;
            }
            return NodeFilter.FILTER_ACCEPT;
        }
    };

    function walk(root) {
        if (root.nodeType === 3) { if (!insideRaw(root)) doText(root); return; }
        if (root.nodeType !== 1 || insideRaw(root)) return;
        doAttrs(root);
        var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, FILTER);
        var n;
        while ((n = w.nextNode())) doText(n);
    }
    window._llTranslateTree = walk;

    if (ACTIVE && document.title) {
        var tt = lookup(document.title);
        if (tt) document.title = tt.trim();
    }

    var mo = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (r.type === 'childList') {
                for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]);
            } else if (r.type === 'characterData') {
                if (!insideRaw(r.target)) doText(r.target);
            } else if (r.type === 'attributes') {
                if (!insideRaw(r.target)) doAttrs(r.target);
            }
        }
    });
    // Started from <head>: the parser's own insertions arrive here too, so the
    // static page is translated as it streams in, never after a paint.
    mo.observe(html, {childList: true, subtree: true, characterData: true,
                      attributes: true, attributeFilter: ATTRS.concat(['value'])});
    document.addEventListener('DOMContentLoaded', function () { if (document.body) walk(document.body); });
})();
