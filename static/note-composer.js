/* ── Note Composer ─────────────────────────────────────────────────────────
   A note-shaped composer. The card is laid out exactly like a posted note —
   media on top, author header, body text, place footer — except each section
   is a field. The pin is fixed on screen and the map is dragged underneath it
   to place the note; a place search re-centres the map for you. On save the
   fields firm up into the finished post.

   Modes
     'guest' — no session. Anonymous notes go to /api/guest/note and the
               returned claim_token is kept in localStorage so the poster can
               still edit or delete from this browser. Typing a username
               registers (or signs in) inline, without losing the draft, and
               any earlier anonymous notes are claimed into the new account.
     'user'  — an authenticated session. Posts through /add_note.

   This is meant to become the default new/edit note interface. Everything
   host-specific goes through open()'s options (map, mode, user, callbacks),
   so the logged-in app can mount the same component: pass mode:'user' plus a
   user object, and extend FIELDS/save() with the fields the full note modal
   carries (privacy, events, donations…). Nothing below reaches into the page. */
(function () {
'use strict';

var MAPBOX_EMOJIS = ['📍','⭐','🍽️','☕','🍺','🏖️','🌳','🎵','🎨','📸','🛍️','🏠',
                     '🐕','🌸','🚲','⚽','🎉','💡','⚠️','❓','🔧','🎁','🧗','🏕️',
                     '🚌','🅿️','💧','🔥','🧊','🍞','🐝','🌊'];
var COLORS  = ['#10b981','#3b82f6','#8b5cf6','#ec4899','#ef4444','#f97316','#eab308','#374151'];
/* The shape half of a marker's identity — the colour above is the other half.
   The slugs are the app's, not this module's: a note posted here has to be
   drawable by the map that will show it. */
var MKR_STYLES   = ['circle', 'glow', 'ring', 'diamond', 'dot', 'pin'];
// How far the teardrop's head rides above the box centre, as a fraction of
// --mkr-size: 0.727 (--mkr-shape) x 0.3536 (the half-lift in the .mkr-pin rule).
// The CSS derives that from --mkr-shape; the readers below can't, because an
// unregistered custom property hands getComputedStyle back an unevaluated calc().
// So it lives here once instead of as a literal per caller — keep it in step with
// --mkr-lift. The box-shadow chrome wants it in px off the default 44px box.
var MKR_PIN_LIFT = 0.257;
var MKR_PIN_LIFT_PX = Math.round(44 * MKR_PIN_LIFT);
var STYLE_LABELS = [['circle','Disc'], ['glow','Glow'], ['ring','Outline'],
                    ['pin','Teardrop'], ['diamond','Diamond'], ['dot','Dot']];
var LS_KEY  = 'lm_guest_notes';
var UNAME_RE = /^[a-zA-Z0-9._-]{3,30}$/;
// A template's form, as a guest may fill it in. The caps are on a stranger's
// input, not on the template: a ?tpl= link is built by whoever shares it.
var TPL_ROW_MAX = 12, TPL_ANS_CHARS = 1000, TPL_OBJ_MAX = 8;
var MAX_CHARS = 5000;

/* Who can see the note. The three scoped audiences are relative to an account —
   there's nobody to be friends with, or to keep it private from, until the
   poster names themselves — so anonymous posting is public-only. Strictly
   locals is the exception: it's scoped to the *place*, not to a social graph,
   so it stacks (AND) on any of these and works with no account at all. */
var PRIV = {
    'public':             { icon: '🌍', label: 'Public',             sub: 'Anyone on the map' },
    'friends_of_friends': { icon: '🔗', label: 'Friends of friends', sub: 'Your friends and theirs',
                            account: true },
    'friends':            { icon: '👥', label: 'Friends',            sub: 'Only people you\'re friends with',
                            account: true },
    'private':            { icon: '🔒', label: 'Only me',            sub: 'A note to self — nobody else sees it',
                            account: true }
};
var PRIV_ORDER = ['public', 'friends_of_friends', 'friends', 'private'];

var S = null;   // live composer state; null when closed

/* ── small helpers ───────────────────────────────────────────────────────── */
function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function debounce(fn, ms) {
    var t; return function () {
        var a = arguments, self = this;
        clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
}
function el(id) { return S.root.querySelector('#' + id); }

/* Loops are the app's engagement currency (🔄). The composer promises what an
   action pays before it happens, then reports what actually landed. */
function loopsChip(n) {
    return '<b class="nc-loops">🔄 ' + (n > 0 ? '+' : '') + n + ' Loops</b>';
}

/* ── marker painting ─────────────────────────────────────────────────────────
   A note's marker is a shape its author picks, so the composer's pin has to be
   that shape too — otherwise the marker you place is not the marker you post.
   The app already owns this recipe (_paintNoteMarker in templates/index.html);
   we defer to it when the host page has it, because two recipes on one screen
   is two recipes that can drift. The copy below exists so this module still
   works standalone, on a page that only loads note-composer.css. */
function normStyle(v) {
    return MKR_STYLES.indexOf(v) >= 0 ? v : 'circle';
}

/* Hex → channel numbers, memoised: every style tile needs them and the whole
   row is redrawn on each colour tap. */
var _mkRgbCache = new Map();
function mkRgb(hex) {
    var v = _mkRgbCache.get(hex);
    if (v) return v;
    var m = /^#([0-9a-f]{6})$/i.exec((hex || '').trim());
    v = m ? [parseInt(m[1].slice(0,2),16), parseInt(m[1].slice(2,4),16), parseInt(m[1].slice(4,6),16)]
          : [59, 130, 246];   // the public-blue default, so a bad colour still paints
    _mkRgbCache.set(hex, v);
    return v;
}

/* Idempotent, and it never touches transform or position — the map owns those on
   a real marker, and this module's pin is placed by positionPin(). */
function paintMarker(node, o) {
    if (window._paintNoteMarker) return window._paintNoteMarker(node, o);
    o = o || {};
    var style = normStyle(o.style);
    var c     = o.color || '#3b82f6';
    var size  = o.size || 44;
    var rgb   = mkRgb(c);

    // classList, never className — a caller may have added classes of its own
    // and those must survive a repaint.
    if (node._markerStyle && node._markerStyle !== style) node.classList.remove('mkr-' + node._markerStyle);
    node.classList.add('mkr', 'mkr-' + style, 'll-pin');
    node.style.setProperty('--mkr-c',  c);
    node.style.setProperty('--mkr-cr', String(rgb[0]));
    node.style.setProperty('--mkr-cg', String(rgb[1]));
    node.style.setProperty('--mkr-cb', String(rgb[2]));
    if (size !== 44) node.style.setProperty('--mkr-size', size + 'px');
    else node.style.removeProperty('--mkr-size');
    node._mkrSize = size;

    // The glyph gets its own span so writing it can't wipe an appended badge.
    var gl = node.querySelector(':scope > .mkr-glyph');
    if (!gl) {
        gl = document.createElement('span');
        gl.className = 'mkr-glyph';
        node.insertBefore(gl, node.firstChild);
    }
    var _em = o.emoji || '📍';
    if (gl.textContent !== _em) gl.textContent = _em;

    // The contract the app's filter repaint reads back off the element. Nothing
    // in this module consumes it yet; it is cached anyway so a marker painted
    // here behaves like any other once the full app adopts the composer.
    var boxed = (style === 'circle' || style === 'ring');
    node._markerStyle = style;
    node._markerColor = c;
    node._dimmedColor = (typeof _dimColor === 'function') ? _dimColor(c) : c;
    node._showDisplay = 'flex';
    node._fillColor   = style === 'circle' ? c
                      : style === 'ring'   ? (document.body.classList.contains('map-dark')
                                              ? 'rgba(17,24,39,0.9)' : 'rgba(255,255,255,0.94)')
                      : 'transparent';
    node._ringColor   = style === 'ring' ? c : style === 'circle' ? '#ffffff' : 'transparent';
    node._restShadow  = boxed ? '0 2px 8px rgba(0,0,0,0.3)' : '';
    // A search match is a white-then-colour ring around the shape. On a boxless
    // style that spread would draw a ring around empty space, so those get a
    // bloom instead; the teardrop's ring rides up to its head.
    node._matchShadow = (boxed || style === 'diamond')
        ? '0 0 0 3px white, 0 0 0 6px ' + c + ', 0 3px 14px rgba(0,0,0,0.4)'
        : style === 'pin'
        ? '0 -' + MKR_PIN_LIFT_PX + 'px 0 3px white, 0 -' + MKR_PIN_LIFT_PX +
          'px 0 6px ' + c + ', 0 -' + (MKR_PIN_LIFT_PX - 3) + 'px 14px rgba(0,0,0,0.4)'
        : '0 0 0 6px rgba(255,255,255,0.55), 0 0 22px 8px rgba(' + rgb.join(',') + ',0.85)';
    if (o.glowColor) {
        var g = mkRgb(o.glowColor).join(',');
        node._glowStyle = boxed
            ? '0 2px 8px rgba(0,0,0,0.3), 0 0 0 3px rgba(' + g + ',0.78), 0 0 16px 5px rgba(' + g + ',0.48)'
            : style === 'pin'
            ? '0 -' + MKR_PIN_LIFT_PX + 'px 0 3px rgba(' + g + ',0.8), 0 -' +
              MKR_PIN_LIFT_PX + 'px 16px 5px rgba(' + g + ',0.5)'
            : '0 0 14px 6px rgba(' + g + ',0.55)';
    }
    return node;
}

/* The one writer for the pin's look. Nothing else may set its background: an
   inline fill resurrects a disc under the boxless styles no matter what the
   style rules say. */
function paintPin() {
    if (!S) return;
    var bubble = el('ncPinBubble');
    if (bubble) paintMarker(bubble, { style: S.style, color: S.color, emoji: S.emoji, size: 46 });
}

/* ── A template's form ────────────────────────────────────────────────────────
   A shared ?tpl= link used to be flattened to text, so its questions arrived as
   "Question: hint" lines in the box and its objects vanished altogether. The
   questions are rows now, each answer its own item at save time, and each
   object a card whose qualities a guest can fill in — the same control the
   signed-in app uses (static/quality-input.js, fetched on demand).

   Everything here is built with createElement: a template's words come off a
   URL, so they are never concatenated into markup. */
// The template a posted note was written from, kept for the length of the
// visit so Edit can reopen the same form (the note itself only remembers its
// questions, not the link they came from).
var LAST_TPL = {};

// A posted note's form, rebuilt from what the note carries: its questions in
// order, and the untitled passage it opens with.
function tplItemsFromNote(note) {
    var out = [];
    (note.items || []).forEach(function (it) {
        if (it && !(it.title || '').trim() && it.body) {
            out.push({ type: 'text', title: '', body: '', field: false });
        }
    });
    (note.template_fields || []).forEach(function (lb) {
        if (lb) out.push({ type: 'text', title: lb, hint: '', field: true });
    });
    return out;
}

function leadOf(note) {
    var lead = (note.items || []).filter(function (it) { return it && !(it.title || '').trim(); })[0];
    return lead ? (lead.body || '') : (note.template_name ? '' : (note.text || ''));
}

function tplKey(label) {
    return (window.TplItems && window.TplItems.key)
        ? window.TplItems.key(label)
        : String(label == null ? '' : label).trim().replace(/:+$/, '').toLowerCase();
}

function tplFields() {
    return (S.tplItems || []).filter(function (it) {
        return (it.type || 'text') === 'text' && it.field;
    }).slice(0, TPL_ROW_MAX);
}

function tplObjects() {
    return (S.tplItems || []).filter(function (it) {
        return it.type === 'object' && it.concept_id;
    }).slice(0, TPL_OBJ_MAX);
}

function renderTpl() {
    var box = el('ncTpl');
    if (!box) return;
    var fields = tplFields(), objs = tplObjects();
    if (!S.tplName && !fields.length && !objs.length) { box.hidden = true; return; }
    box.hidden = false;
    el('ncTplName').textContent = S.tplName || '';
    // The template's own passages, as they were written, never as an answer.
    var lead = el('ncTplLead');
    lead.textContent = '';
    (S.tplItems || []).forEach(function (it) {
        if ((it.type || 'text') !== 'text' || it.field) return;
        var p = document.createElement('div');
        p.className = 'nc-tpl-pass';
        if (it.title) {
            var h = document.createElement('b');
            h.textContent = it.title;
            p.appendChild(h);
        }
        if (it.body) {
            var b = document.createElement('div');
            b.textContent = it.body;
            p.appendChild(b);
        }
        if (p.childNodes.length) lead.appendChild(p);
    });
    var rows = el('ncTplRows');
    rows.textContent = '';
    fields.forEach(function (it, i) {
        var row = document.createElement('div');
        row.className = 'nc-tpl-row';
        var lab = document.createElement('label');
        lab.className = 'nc-tpl-q';
        lab.htmlFor = 'ncTplF' + i;
        lab.textContent = it.title || '';
        var ta = document.createElement('textarea');
        ta.className = 'nc-tpl-a';
        ta.id = 'ncTplF' + i;
        ta.rows = 1;
        ta.maxLength = TPL_ANS_CHARS;
        ta.dataset.idx = String(i);
        ta.addEventListener('input', function () {
            ta.style.height = 'auto';
            ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
            showError('');
        });
        row.appendChild(lab);
        row.appendChild(ta);
        // A hint is shown and never saved — it is the template's example, not
        // an answer, so it is text beside the box rather than a value in it.
        if (it.hint) {
            var hn = document.createElement('div');
            hn.className = 'nc-tpl-hint';
            hn.textContent = it.hint;
            row.appendChild(hn);
        }
        rows.appendChild(row);
    });
    renderTplObjects();
    positionPin();
}

function tplAnswers() {
    var out = [];
    (S.tplItems || []).forEach(function (it) {
        if ((it.type || 'text') !== 'text') return;
        if (!it.field) {
            // A passage travels with the answers: the reader's one answer card
            // uses the titled passage before them as its heading.
            if (it.title || it.body) out.push({ type: 'text', title: it.title || '', body: it.body || '' });
            return;
        }
        var i = tplFields().indexOf(it);
        var ta = i >= 0 ? el('ncTplF' + i) : null;
        var v = ta ? (ta.value || '').trim() : '';
        if (v) out.push({ type: 'text', title: it.title || '', body: v });
    });
    return out;
}

function tplThingsPayload() {
    var out = [];
    Object.keys(S.tplThings || {}).forEach(function (cid) {
        var vals = S.tplThings[cid] || {}, any = false;
        Object.keys(vals).forEach(function (k) {
            if (vals[k] && vals[k].length) any = true; else delete vals[k];
        });
        if (any) out.push({ concept_id: +cid, values: vals });
    });
    return out;
}

/* The objects a template asks about. The card names the object straight away
   from the link's own snapshot, then fills in what it asks once the model
   arrives — the fetch never blocks the composer's first paint, and a model
   that has since been deleted leaves the card as it was. */
function renderTplObjects() {
    var host = el('ncTplObjs');
    if (!host) return;
    host.textContent = '';
    tplObjects().forEach(function (it) {
        var cid = +it.concept_id;
        var card = document.createElement('div');
        card.className = 'nc-tpl-obj';
        card.id = 'ncTplObj' + cid;
        var head = document.createElement('button');
        head.type = 'button';
        head.className = 'nc-tpl-obj-head';
        var ic = document.createElement('span');
        ic.className = 'nc-tpl-obj-ic';
        ic.textContent = it.emoji || '🧩';
        var nm = document.createElement('b');
        nm.textContent = (S.tplDefs[cid] && S.tplDefs[cid].label) || it.label || 'Object';
        var sub = document.createElement('span');
        sub.className = 'nc-tpl-obj-sub';
        sub.textContent = tplObjSub(cid);
        head.appendChild(ic);
        head.appendChild(nm);
        head.appendChild(sub);
        var body = document.createElement('div');
        body.className = 'nc-tpl-obj-body';
        body.hidden = !S.tplOpen || S.tplOpen !== cid;
        card.appendChild(head);
        card.appendChild(body);
        head.addEventListener('click', function () {
            S.tplOpen = (S.tplOpen === cid) ? null : cid;
            if (S.tplOpen === cid) openThingForm(cid, body);
            else { body.hidden = true; positionPin(); }
        });
        host.appendChild(card);
        if (!S.tplDefs[cid]) loadObjectModel(cid);
        if (S.tplOpen === cid) openThingForm(cid, body);
    });
}

function tplObjSub(cid) {
    var def = S.tplDefs[cid];
    if (!def) return '';
    var names = (def.qualities || []).filter(usableQuality)
                   .map(function (q) { return q.label; });
    if (!names.length) return def.question || '';
    return names.slice(0, 3).join(' · ') + (names.length > 3 ? ' +' + (names.length - 3) : '');
}

// What a guest can answer here: the plain value types. A place or a photo
// answer needs the signed-in picker, and "Also called" (map_role synonyms)
// widens search for everyone, so neither is asked of a visitor.
function usableQuality(q) {
    return q && ['enum', 'number', 'bool', 'text'].indexOf(q.value_type) >= 0
           && q.map_role !== 'synonyms';
}

function loadObjectModel(cid) {
    if (S.tplDefs[cid] === null) return;       // in flight
    S.tplDefs[cid] = null;
    fetch('/api/object_models/' + cid)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
            if (!S) return;
            S.tplDefs[cid] = (d && (d.object || d)) || undefined;
            if (S.tplDefs[cid]) renderTplObjects();
        })
        .catch(function () { if (S) S.tplDefs[cid] = undefined; });
}

// static/quality-input.js is the signed-in app's control for one quality. The
// guest page does not carry it — it is the first-paint path for every visitor
// — so it is fetched the first time someone opens an object's form.
var qiLoading = null;
function ensureQualityInput() {
    if (window.llQualityInput) return Promise.resolve(true);
    if (qiLoading) return qiLoading;
    qiLoading = new Promise(function (res) {
        var sc = document.createElement('script');
        sc.src = (window.LL_STATIC_QI || '/static/quality-input.js');
        sc.onload = function () { res(!!window.llQualityInput); };
        sc.onerror = function () { res(false); };
        document.head.appendChild(sc);
    });
    return qiLoading;
}

function openThingForm(cid, body) {
    body.hidden = false;
    var def = S.tplDefs[cid];
    if (!def) {
        body.textContent = '';
        var w = document.createElement('div');
        w.className = 'nc-tpl-hint';
        w.textContent = 'Loading its questions…';
        body.appendChild(w);
        loadObjectModel(cid);
        return;
    }
    ensureQualityInput().then(function (ok) {
        if (!S || S.tplOpen !== cid) return;
        body.textContent = '';
        if (!ok) {
            var e = document.createElement('div');
            e.className = 'nc-tpl-hint';
            e.textContent = 'Those questions could not load. Your note posts without them.';
            body.appendChild(e);
            return;
        }
        S.tplThings[cid] = S.tplThings[cid] || {};
        (def.qualities || []).filter(usableQuality).forEach(function (q) {
            var row = document.createElement('div');
            row.className = 'nc-tpl-qrow';
            var lab = document.createElement('div');
            lab.className = 'nc-tpl-q';
            lab.textContent = q.label + (q.unit ? ' (' + q.unit + ')' : '');
            var hostEl = document.createElement('div');
            row.appendChild(lab);
            row.appendChild(hostEl);
            body.appendChild(row);
            // allow_custom off: a visitor picks from the options that are
            // already there and never writes a new one into the vocabulary
            // every member then searches by (the server checks this too).
            var qd = Object.assign({}, q, { input: Object.assign({}, q.input || {}, { allow_custom: false }) });
            var state = { values: (S.tplThings[cid][q.slug] || []).slice() };
            window.llQualityInput(hostEl, qd, state, function (st) {
                S.tplThings[cid][q.slug] = (st && st.values) || [];
                showError('');
            }, { mode: 'edit', compact: true });
        });
        positionPin();
    });
}

/* Each tile is the marker itself, at the colour and emoji currently chosen — a
   row of shapes to compare, not a row of words for them. That is also why it is
   re-rendered rather than just re-classed whenever either of those changes. */
function renderStyleTiles() {
    if (!S || S.posted) return;
    var row = el('ncStyleTiles');
    if (!row) return;
    var rgb = mkRgb(S.color);
    // The classes size the glyph for a 44px box, so a 30px tile scales it down
    // the same way the app's own picker does.
    var vars = '--mkr-c:' + S.color + ';--mkr-cr:' + rgb[0] + ';--mkr-cg:' + rgb[1] +
               ';--mkr-cb:' + rgb[2] + ';--mkr-size:30px;';
    row.innerHTML = STYLE_LABELS.map(function (p) {
        var sel = p[0] === S.style;
        return '<button type="button" class="nc-style-tile' + (sel ? ' nc-sel' : '') +
               '" data-style="' + p[0] + '" aria-pressed="' + sel + '" title="' + p[1] + '">' +
               '<span class="nc-style-art"><span class="mkr mkr-' + p[0] + ' ll-pin" style="' + vars + '">' +
                   '<span class="mkr-glyph">' +
                   // The quiet dot has no glyph by design; an emoji here would
                   // only be an invisible one hiding under the dot.
                   (p[0] === 'dot' ? '' : esc(S.emoji)) + '</span></span></span>' +
               '<span class="nc-style-lab">' + p[1] + '</span></button>';
    }).join('');
}

/* Guest notes this browser has posted: [{id, token, text, lat, lng, at}] */
function readGuestNotes() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') || []; }
    catch (e) { return []; }
}
function writeGuestNotes(list) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(-50))); return true; }
    catch (e) { return false; }
}
// Returns whether the token was actually kept. Some browsers refuse storage
// outright (all site data blocked, an embedded webview, a full quota), and a
// guest note whose token was not kept is editable for this visit only — the
// posted card says so rather than promising an Edit that will be gone.
function rememberGuestNote(note) {
    var list = readGuestNotes();
    list.push({ id: note.id, token: note.claim_token, text: note.text,
                lat: note.lat, lng: note.lng, at: Date.now() });
    return writeGuestNotes(list);
}
function forgetGuestNote(id) {
    writeGuestNotes(readGuestNotes().filter(function (n) { return n.id !== id; }));
}

/* ── markup ──────────────────────────────────────────────────────────────── */
function buildDom() {
    var root = document.createElement('div');
    root.className = 'nc-root';
    root.innerHTML =
        '<div class="nc-pin" id="ncPin">' +
            // The bubble is a real marker (paintPin swaps the mkr-* class), and the
            // glyph is .mkr-glyph so the styles can size and shadow it themselves.
            '<div class="nc-pin-bubble mkr mkr-circle ll-pin" id="ncPinBubble">' +
                '<span class="mkr-glyph" id="ncPinEmoji">📍</span></div>' +
            '<div class="nc-pin-stem"></div><div class="nc-pin-dot"></div>' +
        '</div>' +
        '<div class="nc-search">' +
            '<div class="nc-search-row">' +
                '<span style="font-size:14px;">🔎</span>' +
                '<input id="ncSearch" type="text" placeholder="Search a place or address…" autocomplete="off">' +
                '<button class="nc-search-x" id="ncSearchX" title="Close composer">✕</button>' +
            '</div>' +
            '<div class="nc-search-results" id="ncResults"></div>' +
        '</div>' +
        '<div class="nc-card" id="ncCard">' +
            '<div class="nc-grip"></div>' +
            '<div class="nc-media" id="ncMedia"></div>' +
            '<input type="file" id="ncFile" accept="image/*,video/*" multiple style="display:none;">' +
            '<div class="nc-hdr">' +
                '<div class="nc-avatar" id="ncAvatar">👤</div>' +
                '<div class="nc-hdr-main">' +
                    '<div class="nc-name-row">' +
                        '<input class="nc-name" id="ncName" type="text" maxlength="30" ' +
                               'placeholder="Anonymous" autocomplete="username" spellcheck="false">' +
                        '<button type="button" class="nc-privacy" id="ncPrivBtn" ' +
                                'aria-expanded="false" title="Who can see this note">🌍 Public</button>' +
                    '</div>' +
                    '<div class="nc-id-line" id="ncIdLine">Leave the name empty to post anonymously</div>' +
                '</div>' +
            '</div>' +
            '<div class="nc-auth" id="ncAuth">' +
                '<input id="ncPass"  type="password" placeholder="Password" autocomplete="current-password">' +
                '<input id="ncEmail" type="email"    placeholder="Email" autocomplete="email" style="display:none;">' +
                '<div class="nc-auth-err" id="ncAuthErr"></div>' +
            '</div>' +
            '<div class="nc-priv-menu" id="ncPrivMenu">' +
                '<div class="nc-priv-head">Who can see this note</div>' +
                PRIV_ORDER.map(function (p) {
                    var o = PRIV[p];
                    return '<button type="button" class="nc-priv-opt" data-priv="' + p + '">' +
                               '<span class="nc-priv-ico">' + o.icon + '</span>' +
                               '<span class="nc-priv-txt"><b>' + esc(o.label) + '</b>' +
                                   '<i>' + esc(o.sub) + '</i></span>' +
                               '<span class="nc-priv-tick">✓</span>' +
                               '<span class="nc-priv-lock">🔒 needs a name</span>' +
                           '</button>';
                }).join('') +
                '<label class="nc-priv-locals" id="ncLocalsRow">' +
                    '<input type="checkbox" id="ncLocals">' +
                    '<span class="nc-priv-txt"><b>🧭 Locals only</b>' +
                        '<i>Only people who have been here recently — about 5 km, for an hour after they leave</i></span>' +
                '</label>' +
                '<label class="nc-priv-locals" id="ncNoLocRow">' +
                    '<input type="checkbox" id="ncNoLoc">' +
                    '<span class="nc-priv-txt"><b>🙈 No location</b>' +
                        '<i>No pin — shown as a card to people nearby, and to anyone with the link</i></span>' +
                '</label>' +
                '<div class="nc-priv-note" id="ncPrivNote"></div>' +
            '</div>' +
            // A template's form, above the free-text box: its name, its own
            // passages, a row per question, and a card per object it asks
            // about. Hidden unless a template was applied (renderTpl).
            '<div class="nc-tpl" id="ncTpl" hidden>' +
                '<div class="nc-tpl-hdr" id="ncTplName"></div>' +
                '<div class="nc-tpl-lead" id="ncTplLead"></div>' +
                '<div class="nc-tpl-rows" id="ncTplRows"></div>' +
                '<div class="nc-tpl-objs" id="ncTplObjs"></div>' +
            '</div>' +
            '<div class="nc-body">' +
                '<textarea class="nc-text" id="ncText" maxlength="' + MAX_CHARS + '" ' +
                          'placeholder="What\'s here?"></textarea>' +
                '<div class="nc-count" id="ncCount"></div>' +
            '</div>' +
            '<div class="nc-style" id="ncStyle">' +
                '<button class="nc-emoji-btn" id="ncEmojiBtn" title="Pick an emoji">📍</button>' +
                COLORS.map(function (c, i) {
                    return '<button class="nc-swatch' + (i === 0 ? ' nc-sel' : '') + '" data-color="' + c +
                           '" style="background:' + c + ';" title="Marker colour"></button>';
                }).join('') +
                // Filled by renderStyleTiles — the tiles are live previews, so they
                // are rebuilt whenever the colour or the emoji changes.
                '<div class="nc-style-tiles" id="ncStyleTiles"></div>' +
            '</div>' +
            '<div class="nc-emoji-grid" id="ncEmojiGrid">' +
                MAPBOX_EMOJIS.map(function (e) {
                    return '<button type="button" data-emoji="' + e + '">' + e + '</button>';
                }).join('') +
            '</div>' +
            '<div class="nc-fund" id="ncFund">' +
                '<button type="button" class="nc-fund-toggle" id="ncFundToggle" aria-expanded="false">' +
                    '<span>💝 Make this a fundraiser</span><span class="nc-fund-chev" id="ncFundChev">›</span>' +
                '</button>' +
                '<div class="nc-fund-body" id="ncFundBody">' +
                    '<textarea class="nc-fund-story" id="ncFundStory" rows="3" maxlength="5000" ' +
                              'placeholder="Tell us about your fundraiser — what\'s it for? Who does it help?"></textarea>' +
                    '<input class="nc-fund-input" id="ncFundTitle" type="text" maxlength="200" ' +
                           'placeholder="Title (optional) — e.g. Help us fix the roof">' +
                    '<div class="nc-fund-goal-row">' +
                        '<input class="nc-fund-input nc-fund-goal" id="ncFundGoal" type="number" min="1" step="1" placeholder="Goal (optional)">' +
                        '<select class="nc-fund-cur" id="ncFundCur">' +
                            '<option value="usd">USD</option><option value="eur">EUR</option>' +
                            '<option value="gbp">GBP</option><option value="cad">CAD</option>' +
                            '<option value="aud">AUD</option>' +
                        '</select>' +
                    '</div>' +
                    '<div class="nc-fund-note">You can collect donations once you claim this note and connect a payout account.</div>' +
                '</div>' +
            '</div>' +
            '<div class="nc-foot">' +
                '<span class="nc-foot-addr" id="ncAddr">Drag the map to place your note</span>' +
                '<button class="nc-foot-btn" id="ncFindBtn">Search place</button>' +
            '</div>' +
            '<div class="nc-err" id="ncErr"></div>' +
            '<div class="nc-actions">' +
                '<button class="nc-btn nc-btn-cancel" id="ncCancel">Cancel</button>' +
                '<button class="nc-btn nc-btn-post"   id="ncPost">Post note</button>' +
            '</div>' +
        '</div>';
    // The markup ships mkr-circle so the pin is never unpainted for a frame, and
    // the painter only takes off the class it last put on — so tell it the disc
    // is already there. Without this a note opened for editing in some other
    // style keeps the disc underneath it, and the boxless styles paint over a
    // coloured circle.
    root.querySelector('#ncPinBubble')._markerStyle = 'circle';
    document.body.appendChild(root);
    return root;
}

/* ── pin placement ───────────────────────────────────────────────────────── */
/* The pin sits in the middle of the map strip left visible above the card, and
   its lat/lng is unprojected from that exact screen point — so the placement is
   honest whatever the card height or viewport is. */
/* The band of map the user can actually see. A phone's soft keyboard shrinks
   the visual viewport (and on iOS scrolls it inside the layout viewport), so
   the layout rect alone would put the pin behind the keyboard or off-screen. */
function visibleBand() {
    var rect = S.map.getContainer().getBoundingClientRect();
    var vv   = window.visualViewport;
    return {
        rect: rect,
        top:    vv ? Math.max(rect.top,    vv.offsetTop)             : rect.top,
        bottom: vv ? Math.min(rect.bottom, vv.offsetTop + vv.height) : rect.bottom
    };
}

function positionPin() {
    if (!S) return;
    var b        = visibleBand();
    var cardTop  = el('ncCard').getBoundingClientRect().top;
    var searchB  = S.root.querySelector('.nc-search').getBoundingClientRect().bottom;
    var topEdge  = Math.max(searchB, b.top + 8);
    var strip    = Math.min(cardTop, b.bottom) - topEdge;
    var pin      = el('ncPin');
    // Typing with the keyboard up can leave no usable map band. Park the pin
    // rather than pointing it at something the user can't see; it returns — and
    // the map re-aligns under it — as soon as there's room. The threshold is the
    // pin's own height, bubble plus stem.
    if (strip < 100) { pin.style.display = 'none'; return; }
    pin.style.display = '';
    var y = Math.round(topEdge + strip / 2);
    var x = Math.round(b.rect.left + b.rect.width / 2);
    S.pinPt = [x - b.rect.left, y - b.rect.top];   // map-canvas coordinates
    pin.style.left = x + 'px';
    pin.style.top  = y + 'px';
    seedPlacement();
}

/* The note's location: seeded from wherever the pin first settles, and after
   that only changed by the user (dragging the map, picking a search result).
   Relayouts move the *map* to keep this point under the pin, never the reverse. */
function seedPlacement() {
    if (!S || S.placedAt || !S.pinPt || pinParked()) return;
    var ll = pinLngLat();
    S.placedAt = [ll.lat, ll.lng];
}
function pinLngLat() {
    return S.map.unproject(S.pinPt);
}

/* Whenever the pin's resting point moves (keyboard, rotation, card resize),
   slide the map so the note's own location stays under it — otherwise the pin
   silently starts pointing somewhere else. */
function pinParked() { return !S || el('ncPin').style.display === 'none'; }

/* Mapbox forwards whatever DOM event caused a move as `originalEvent` — and that
   includes the window `resize` that fires when the soft keyboard opens. Only a
   real interaction counts as the user re-placing the note. */
function isUserEvent(e) {
    var oe = e && e.originalEvent;
    if (!oe) return false;
    var t = oe.type || '';
    return /^(mouse|touch|pointer|wheel|key)/.test(t) || t === 'dblclick';
}

function realignPin(duration) {
    if (!S || S.posted || S.moveByUser || !S.pinPt || !S.placedAt) return;
    if (pinParked()) return;        // pinPt is stale while parked
    var r  = S.map.getContainer().getBoundingClientRect();
    var dy = S.pinPt[1] - r.height / 2;
    // easeTo (not jumpTo) even at duration 0 — offset is an animation option.
    S.map.easeTo({ center: [S.placedAt[1], S.placedAt[0]], offset: [0, dy],
                   duration: (duration == null ? 260 : duration), essential: true });
}

/* Instant follow, for a direct manipulation (resizing the card): the note stays
   under the pin frame by frame instead of drifting until the drag ends. */
function realignNow() { realignPin(0); }

/* Keep pin and map glued together across a CSS height transition. */
function followTransition(ms) {
    var t0 = performance.now();
    (function step() {
        if (!S) return;
        positionPin(); realignNow();
        if (performance.now() - t0 < ms) requestAnimationFrame(step);
    })();
}
var realignSoon = debounce(realignPin, 260);
function relayout() { applyFrac(_frac, false); positionPin(); realignSoon(); }
/* Keyboards animate, so re-check a few times rather than once. */
/* Bring whatever the user is typing in into view inside the card. */
function scrollFocusIntoView() {
    if (!S) return;
    var a = document.activeElement;
    if (!a || !el('ncCard').contains(a)) return;
    if (!a.matches('input, textarea, select, [contenteditable]')) return;
    try { a.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
}

function relayoutBurst() {
    [120, 350, 650].forEach(function (ms) {
        setTimeout(function () {
            // iOS scrolls the layout viewport to reveal a focused field and can
            // leave it scrolled after the keyboard goes — dragging every
            // position:fixed layer, the pin included, off the screen.
            if (window.scrollY && S && !el('ncCard').contains(document.activeElement)) window.scrollTo(0, 0);
            relayout();
            scrollFocusIntoView();
        }, ms);
    });
}

/* ── Resizable card ──────────────────────────────────────────────────────────
   The grip at the top is a real handle: drag it to size the card, tap it to
   toggle between a compact card (more map to place on) and the full form. The
   height is kept as a fraction of the visible viewport so it survives rotation
   and the keyboard, and is remembered between notes. */
var SNAPS = [0.34, 0.62, 0.88], H_MIN = 0.24, H_MAX = 0.90;
var LS_H  = 'lm_note_card_frac';
var _frac = (function () {
    try {
        var v = parseFloat(localStorage.getItem(LS_H));
        if (v >= H_MIN && v <= H_MAX) return v;
    } catch (e) {}
    return 0.62;
})();

function viewH() { return (window.visualViewport && window.visualViewport.height) || window.innerHeight; }

/* How much of the screen the soft keyboard is covering. */
function kbInset() {
    var vv = window.visualViewport;
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
}
var KB_MIN = 120;   // below this it's browser chrome, not a keyboard

function applyFrac(f, persist) {
    if (!S) return;
    _frac = Math.min(H_MAX, Math.max(H_MIN, f));
    var kb = kbInset(), up = kb > KB_MIN;
    // The fraction is of the *keyboard-free* screen — sizing it against the
    // shrunken visual viewport is what collapsed the card the moment a field was
    // tapped. With the keyboard up, keep that size, clamp it to what's visible,
    // and sit the card directly on top of the keyboard.
    var h = Math.round(_frac * (up ? window.innerHeight : viewH()));
    if (up) h = Math.min(h, viewH() - 8);
    el('ncCard').style.setProperty('--nc-card-h', h + 'px');
    el('ncCard').style.setProperty('--nc-card-bottom', (up ? kb : 0) + 'px');
    // Compact card: drop the "add photo" strip so the thing you're actually
    // writing stays on screen. Kept once photos are attached — that's content.
    S.root.classList.toggle('nc-compact', _frac <= 0.42 && !S.media.length);
    if (persist) { try { localStorage.setItem(LS_H, _frac.toFixed(3)); } catch (e) {} }
}

function toggleCard() { applyFrac(_frac > SNAPS[0] + 0.05 ? SNAPS[0] : SNAPS[1], true); }

function bindGrip() {
    var grip = S.root.querySelector('.nc-grip');
    if (!grip) return;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('tabindex', '0');
    grip.setAttribute('aria-label', 'Resize the note panel — drag, or press Enter to expand and collapse');
    var startY = 0, startH = 0, moved = false, id = null;
    grip.addEventListener('pointerdown', function (e) {
        id = e.pointerId; startY = e.clientY; startH = el('ncCard').offsetHeight; moved = false;
        grip.setPointerCapture(id);
        S.root.classList.add('nc-resizing');
        e.preventDefault();
    });
    grip.addEventListener('pointermove', function (e) {
        if (id === null || !S) return;
        var dy = e.clientY - startY;
        if (Math.abs(dy) > 4) moved = true;
        applyFrac((startH - dy) / viewH(), false);   // drag up = taller
        positionPin();                               // keep the pin in the changing band
        realignNow();                                // …and the note under the pin
    });
    function end() {
        if (id === null) return;
        try { grip.releasePointerCapture(id); } catch (e) {}
        id = null;
        if (S) S.root.classList.remove('nc-resizing');
        if (moved) {
            applyFrac(SNAPS.reduce(function (a, b) {
                return Math.abs(b - _frac) < Math.abs(a - _frac) ? b : a;
            }), true);
        } else {
            toggleCard();                            // a tap, not a drag
        }
        followTransition(300);                       // stay glued through the snap
    }
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault(); toggleCard(); followTransition(300);
    });
}

/* ── reverse geocode the pin ─────────────────────────────────────────────── */
var refreshAddress = debounce(function () {
    if (!S || S.posted) return;
    var ll = pinLngLat();
    var url = 'https://api.mapbox.com/geocoding/v5/mapbox.places/' +
              ll.lng.toFixed(6) + ',' + ll.lat.toFixed(6) +
              '.json?types=address,poi,neighborhood,place&limit=1&access_token=' +
              mapboxgl.accessToken;
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
        if (!S || S.posted) return;
        var f = (d.features || [])[0];
        S.address   = f ? (f.place_name || '') : '';
        S.placeName = f ? (f.text || '') : '';
        el('ncAddr').textContent = S.address || (ll.lat.toFixed(4) + ', ' + ll.lng.toFixed(4));
    }).catch(function () {});
}, 450);

/* ── place search ────────────────────────────────────────────────────────── */
var runSearch = debounce(function (q) {
    if (!S) return;
    var box = el('ncResults');
    if (q.length < 2) { box.innerHTML = ''; return; }
    var c = S.map.getCenter();
    var url = 'https://api.mapbox.com/geocoding/v5/mapbox.places/' + encodeURIComponent(q) +
              '.json?limit=5&proximity=' + c.lng + ',' + c.lat +
              '&types=country,region,district,place,locality,neighborhood,address,poi' +
              '&access_token=' + mapboxgl.accessToken;
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
        if (!S) return;
        var feats = d.features || [];
        if (!feats.length) { box.innerHTML = '<div class="nc-sr-item nc-sr-sub">No matches</div>'; return; }
        box.innerHTML = feats.map(function (f, i) {
            return '<div class="nc-sr-item" data-i="' + i + '">' +
                   '<div class="nc-sr-name">' + esc(f.text || f.place_name) + '</div>' +
                   '<div class="nc-sr-sub">' + esc(f.place_name || '') + '</div></div>';
        }).join('');
        S.searchFeatures = feats;
    }).catch(function () {});
}, 350);

/* ── privacy ─────────────────────────────────────────────────────────────────
   The chip in the author row is the control: it opens a panel with the four
   audiences plus the strictly-locals toggle. Which audiences are usable is a
   function of the identity state next to it — naming yourself unlocks the
   scoped ones, clearing the name hands them back. */
function namedPoster() {
    return S.isAuthed || S.authState === 'login' || S.authState === 'register';
}

function privLabel() {
    var o = PRIV[S.privacy] || PRIV['public'];
    var tail = S.noLoc ? ' · 🙈' : '';
    if (!S.localsOnly) return o.icon + ' ' + o.label + tail;
    // Public + locals reads better as one idea than as "Public · locals".
    return (S.privacy === 'public' ? '🧭 Locals only' : o.icon + ' ' + o.label + ' · 🧭') + tail;
}

function renderPrivacy() {
    if (!S || S.posted) return;
    var named = namedPoster();
    // An audience that needs an account can't survive the name being cleared.
    if (!named && PRIV[S.privacy] && PRIV[S.privacy].account) S.privacy = 'public';
    el('ncPrivBtn').textContent = privLabel();
    el('ncPrivBtn').classList.toggle('nc-priv-locals-on', S.localsOnly);
    S.root.querySelectorAll('.nc-priv-opt').forEach(function (b) {
        var p = b.dataset.priv;
        b.classList.toggle('nc-sel', p === S.privacy);
        b.classList.toggle('nc-locked', !named && !!PRIV[p].account);
    });
    el('ncLocals').checked = S.localsOnly;
    el('ncLocalsRow').classList.toggle('nc-sel', S.localsOnly);
    el('ncNoLoc').checked = S.noLoc;
    el('ncNoLocRow').classList.toggle('nc-sel', S.noLoc);
    var hint = '';
    if (S.localsOnly) {
        hint = named
            ? 'Only signed-in people whose phone has been near this spot can open it.'
            : 'Only signed-in people who have been near this spot can open it — including you, ' +
              'once you have an account. Anonymous, you won\'t see it on the map yourself, ' +
              'but you can still edit or delete it from this browser.';
    } else if (!named) {
        hint = 'Anonymous notes are public. Add a name to post to friends only, or keep it to yourself.';
    }
    el('ncPrivNote').innerHTML = esc(hint);
    el('ncPrivNote').classList.toggle('nc-on', !!hint);
}

function togglePrivMenu(force) {
    var m = el('ncPrivMenu');
    var on = (force == null) ? !m.classList.contains('nc-on') : !!force;
    m.classList.toggle('nc-on', on);
    el('ncPrivBtn').setAttribute('aria-expanded', on ? 'true' : 'false');
    positionPin();
    if (on) setTimeout(function () { if (S) m.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
}

/* ── identity (username → anonymous | sign in | register) ────────────────── */
var checkUsername = debounce(function (name) {
    if (!S) return;
    var idLine = el('ncIdLine'), auth = el('ncAuth');
    if (!name) {
        S.authState = 'anon';
        auth.classList.remove('nc-on');
        idLine.className = 'nc-id-line';
        idLine.innerHTML = 'Posting anonymously — add a name to collect ' + loopsChip(S.loops.signup);
        renderMediaStrip();
        renderPrivacy();
        return;
    }
    if (!UNAME_RE.test(name)) {
        S.authState = 'invalid';
        auth.classList.remove('nc-on');
        idLine.className = 'nc-id-line nc-id-warn';
        idLine.textContent = '3–30 characters: letters, numbers, . _ -';
        renderMediaStrip();
        renderPrivacy();
        return;
    }
    idLine.className = 'nc-id-line';
    idLine.textContent = 'Checking…';
    fetch('/api/username_available?username=' + encodeURIComponent(name))
        .then(function (r) { return r.json(); })
        .then(function (d) {
            if (!S || el('ncName').value.trim() !== name) return;
            auth.classList.add('nc-on');
            if (d.available) {
                S.authState = 'register';
                el('ncPass').placeholder  = 'Choose a password';
                el('ncPass').autocomplete = 'new-password';
                el('ncEmail').style.display = '';
                idLine.className = 'nc-id-line nc-id-ok';
                idLine.innerHTML = '✨ New here — posting creates your account and earns ' +
                                   loopsChip(S.loops.signup) + ' welcome bonus';
            } else {
                S.authState = 'login';
                el('ncPass').placeholder  = 'Password for ' + name;
                el('ncPass').autocomplete = 'current-password';
                el('ncEmail').style.display = 'none';
                idLine.className = 'nc-id-line';
                idLine.innerHTML = '👋 Signing in as ' + esc(name) + ' collects ' +
                                   loopsChip(S.loops.checkin) + ' for today\'s check-in';
            }
            el('ncAvatar').textContent = name[0].toUpperCase();
            renderMediaStrip();
            renderPrivacy();
        })
        .catch(function () {});
}, 420);

/* Register or sign in without leaving the composer. Resolves to true when the
   session is authenticated (or already was). */
function ensureAuth() {
    if (S.isAuthed) return Promise.resolve(true);
    if (S.authState !== 'login' && S.authState !== 'register') return Promise.resolve(false);
    var name  = el('ncName').value.trim();
    var pass  = el('ncPass').value;
    var email = el('ncEmail').value.trim();
    var errEl = el('ncAuthErr');
    errEl.classList.remove('nc-on');
    if (!pass) { authError('Enter your password'); return Promise.resolve(false); }
    if (S.authState === 'register' && !email) { authError('Enter your email'); return Promise.resolve(false); }
    var url  = S.authState === 'login' ? '/login' : '/register';
    var body = S.authState === 'login' ? { username: name, password: pass }
                                       : { username: name, password: pass, email: email };
    return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok || res.d.error || !res.d.success) {
            authError(res.d.error || 'Could not sign you in');
            return false;
        }
        S.isAuthed = true;
        S.user = { username: res.d.username || name, avatar_url: '' };
        S.loopsEarned += (res.d.loops_awarded || 0);
        if (typeof res.d.loops_balance === 'number') S.loopsBalance = res.d.loops_balance;
        return claimGuestNotes().then(function () { return true; });
      }).catch(function () { authError('Network error'); return false; });
}
function authError(msg) {
    var e = el('ncAuthErr'); e.textContent = msg; e.classList.add('nc-on');
}

/* Session is live — lock the identity fields and say who's posting. */
function markAuthed() {
    if (!S || S.posted) return;
    el('ncAuth').classList.remove('nc-on');
    el('ncName').disabled = true;
    el('ncIdLine').className = 'nc-id-line nc-id-ok';
    el('ncIdLine').innerHTML = '✓ Signed in as ' + esc(S.user ? S.user.username : '') +
        (S.loopsEarned ? ' · collected ' + loopsChip(S.loopsEarned) : '');
    if (S.user) el('ncAvatar').textContent = S.user.username[0].toUpperCase();
    renderPrivacy();
}

/* Hand any anonymous notes this browser posted to the account that just
   signed in / registered. */
function claimGuestNotes() {
    var list = readGuestNotes();
    var tokens = list.map(function (n) { return n.token; }).filter(Boolean);
    if (!tokens.length) return Promise.resolve();
    return fetch('/api/guest/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokens: tokens })
    }).then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.success) writeGuestNotes([]);
      }).catch(function () {});
}

/* ── media ───────────────────────────────────────────────────────────────── */
/* Uploads need a session, so the strip stays locked until the poster names
   themselves — anonymous notes are text-only. */
function mediaUnlocked() {
    return S.isAuthed || S.authState === 'login' || S.authState === 'register';
}
function renderMediaStrip() {
    if (!S || S.posted) return;
    var strip = el('ncMedia');
    var addTile = mediaUnlocked()
        ? '<button class="nc-media-add" id="ncAddMedia"><span>📷</span>Add photo</button>'
        : '<button class="nc-media-add nc-locked" id="ncAddMedia"><span>🔒</span>Name yourself first</button>';
    strip.innerHTML = addTile + S.media.map(function (m, i) {
        var inner = m.uploading
            ? '<div class="nc-thumb-prog">…</div>'
            : (m.media_type === 'video'
                ? '<video src="' + esc(m.url) + '" muted></video>'
                : '<img src="' + esc(m.url || m.preview) + '" alt="">');
        return '<div class="nc-thumb">' + inner +
               (m.uploading ? '' : '<button class="nc-thumb-x" data-i="' + i + '">✕</button>') +
               '</div>';
    }).join('');
}
function uploadFiles(files) {
    Array.prototype.slice.call(files, 0, 6).forEach(function (file) {
        var entry = { uploading: true, preview: URL.createObjectURL(file) };
        S.media.push(entry);
        renderMediaStrip();
        var fd = new FormData();
        fd.append('file', file);
        fetch('/api/media/upload', { method: 'POST', body: fd })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (d && d.success) {
                    entry.uploading  = false;
                    entry.id         = d.media.id;
                    entry.url        = d.media.url;
                    entry.media_type = d.media.media_type;
                } else {
                    S.media.splice(S.media.indexOf(entry), 1);
                    showError((d && d.error) || 'Upload failed');
                }
                renderMediaStrip();
            })
            .catch(function () {
                S.media.splice(S.media.indexOf(entry), 1);
                showError('Upload failed');
                renderMediaStrip();
            });
    });
}

function showError(msg) {
    var e = el('ncErr');
    e.textContent = msg;
    e.classList.toggle('nc-on', !!msg);
}

/* ── save ────────────────────────────────────────────────────────────────── */
function save() {
    if (!S || S.saving) return;
    var text = el('ncText').value.trim();
    var tplItems = S.tplName ? tplAnswers() : [];
    var tplThings = S.tplName ? tplThingsPayload() : [];
    var answered = tplItems.some(function (it) { return it.body && it.title; }) || tplThings.length;
    // Someone who filled in the form and left the free-text box alone has
    // written something: the template IS the note.
    if (!text && !answered) {
        showError('Write something first');
        var first = el('ncTplF0');
        (first || el('ncText')).focus();
        return;
    }
    showError('');
    S.saving = true;
    el('ncPost').disabled = true;
    el('ncPost').textContent = S.editing ? 'Saving…' : 'Posting…';

    // With the keyboard up the pin is parked and its screen point is stale, so
    // fall back to the last position it actually pointed at.
    var parked = el('ncPin').style.display === 'none';
    var ll = (parked && S.placedAt) ? { lat: S.placedAt[0], lng: S.placedAt[1] } : pinLngLat();
    // The scoped audiences only mean anything once there's an account behind the
    // note; the UI keeps them locked, and this is the belt to that braces.
    var privacy = namedPoster() ? S.privacy : 'public';
    var payload = {
        lat: ll.lat, lng: ll.lng, text: text,
        emoji: S.emoji, marker_color: S.color, marker_style: S.style,
        privacy: privacy, locals_only: S.localsOnly, hide_location: S.noLoc, allow_comments: true
    };
    // Fundraiser story / title / goal — always sent (blank clears them on edit).
    payload.donation_story    = el('ncFundStory').value.trim();
    payload.donation_title    = el('ncFundTitle').value.trim();
    payload.donation_goal     = parseFloat(el('ncFundGoal').value) || null;
    payload.donation_currency = el('ncFundCur').value || 'usd';
    // The template and what was filled in. Absent when none was applied, so
    // every other note takes exactly the path it always did.
    if (S.tplName) {
        payload.template_name  = S.tplName;
        payload.template_items = S.tplItems;
        payload.template_text  = (window.TplItems && window.TplItems.toText)
                                 ? window.TplItems.toText(S.tplItems) : '';
        if (tplItems.length)  payload.items  = tplItems;
        if (tplThings.length) payload.things = tplThings;
    }

    var flow = (S.authState === 'login' || S.authState === 'register') && !S.isAuthed
        ? ensureAuth() : Promise.resolve(S.isAuthed);

    flow.then(function (authed) {
        if ((S.authState === 'login' || S.authState === 'register') && !authed) {
            throw new Error('__auth__');
        }
        if (S.editing && S.editing.token) {
            payload.claim_token = S.editing.token;
            return post('/api/guest/note/' + S.editing.id, payload);
        }
        if (authed) {
            payload.media_ids = S.media.filter(function (m) { return m.id; })
                                       .map(function (m) { return m.id; });
            return post('/add_note', payload);
        }
        return post('/api/guest/note', payload);
    }).then(function (d) {
        if (!d || !d.success) throw new Error((d && d.error) || 'Could not post your note');
        var note = d.note || {};
        if (note.claim_token) S.tokenKept = rememberGuestNote(note);
        S.loopsEarned += (d.loops_awarded || 0);
        if (typeof d.loops_balance === 'number') S.loopsBalance = d.loops_balance;
        S.saving = false;
        firmUp(note);
        if (S.onSaved) { try { S.onSaved(note); } catch (e) {} }
    }).catch(function (err) {
        S.saving = false;
        el('ncPost').disabled = false;
        el('ncPost').textContent = S.editing ? 'Save changes' : 'Post note';
        if (err && err.message === '__auth__') return;   // auth error already shown
        showError((err && err.message) || 'Could not post your note');
    });
}
function post(url, body) {
    return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
}

/* Who the note actually reached, in the poster's words — "live on the map" is
   only true of a public one. */
function postedReach() {
    if (S.localsOnly)               return 'it\'s live for people here';
    if (S.privacy === 'private')    return 'it\'s saved, and only you can see it';
    if (S.privacy === 'friends')    return 'it\'s live for your friends';
    if (S.privacy === 'friends_of_friends') return 'it\'s live for your friends and theirs';
    return 'it\'s live on the map';
}

/* ── posted state: the fields firm up into the final post ────────────────── */
function firmUp(note) {
    S.posted = note;
    if (S.tplName && note && note.id) {
        LAST_TPL[note.id] = { name: S.tplName, items: S.tplItems, raw: S.tplRaw };
    }
    var card = el('ncCard');
    card.classList.add('nc-posted');
    // The note's own marker is on the map now — a composer pin on top of it
    // would just read as a duplicate.
    el('ncPin').style.display = 'none';
    var name   = S.user ? S.user.username : (note.username || 'Anonymous');
    var isAnon = !S.isAuthed;
    var when   = 'just now';
    // Trust what the server saved over what the form held.
    if (note.privacy) S.privacy = note.privacy;
    if (note.locals_only != null) S.localsOnly = !!note.locals_only;
    var locals = S.localsOnly;
    var place  = note.address || S.address || '';
    var mediaHtml = S.media.filter(function (m) { return m.url; }).map(function (m) {
        return '<img src="' + esc(m.url) + '" alt="">';
    }).join('');

    // What the actions actually paid out (auth bonus + the note's own award),
    // or — for an anonymous post — what naming yourself would have paid.
    var loopsHtml = S.loopsEarned
        ? '<div class="nc-loops-row">' + loopsChip(S.loopsEarned) + ' earned' +
            (typeof S.loopsBalance === 'number'
                ? '<span class="nc-loops-bal">balance ' + S.loopsBalance + '</span>' : '') +
          '</div>'
        : (isAnon
            ? '<div class="nc-loops-row nc-loops-miss">Anonymous posts earn no Loops — ' +
              'sign up to collect ' + loopsChip(S.loops.signup) + ' and earn on every note</div>'
            : '');

    card.innerHTML =
        '<div class="nc-grip"></div>' +
        '<div class="nc-posted-banner">✓ Posted' +
            (isAnon ? ' anonymously' : '') + ' — ' + postedReach() +
            (isAnon ? ', and queued for a quick review' : '') + '</div>' +
        (locals && isAnon
            ? '<div class="nc-posted-hint">🧭 You won\'t see it on the map while you\'re logged ' +
              'out — but Edit and Delete below still work from this browser.</div>'
            : '') +
        // An object a guest could not finish here — a place or a photo answer
        // needs the signed-in picker — is one tap away with the same link.
        (S.tplRaw && tplObjects().length
            ? '<div class="nc-posted-hint">🧩 <a class="nc-tpl-more" href="/?tpl=' +
              encodeURIComponent(S.tplRaw) + '">Add more about it</a>' +
              (isAnon ? ' — your note stays yours from this browser' : '') + '</div>'
            : '') +
        (isAnon && S.tokenKept === false
            // One literal, not three: static/i18n.js matches a whole text node
            // against the catalog, so a sentence built by concatenation is a
            // sentence that can never be translated.
            ? '<div class="nc-posted-hint">' +
              '⚠ This browser is not keeping anything, so Edit and Delete work until you leave this page and no longer. An account keeps the note yours.' +
              '</div>'
            : '') +
        loopsHtml +
        (mediaHtml ? '<div class="nc-posted-media">' + mediaHtml + '</div>' : '') +
        '<div class="nc-posted-note">' +
            '<div class="nc-posted-hdr">' +
                '<div class="nc-avatar">' + (isAnon ? '👤' : esc(name[0].toUpperCase())) + '</div>' +
                '<div><div class="nc-posted-name">' + esc(isAnon ? 'Anonymous' : name) + '</div>' +
                '<div class="nc-sr-sub">' + esc(privLabel()) + ' · ' + when + '</div></div>' +
            '</div>' +
            '<div class="nc-posted-text">' + esc(note.text || '') + '</div>' +
        '</div>' +
        (place ? '<div class="nc-posted-foot">📍 ' + esc(place) + '</div>' : '') +
        '<div class="nc-actions">' +
            (isAnon
                ? '<button class="nc-btn nc-btn-cancel" id="ncEdit">Edit</button>' +
                  '<button class="nc-btn nc-btn-cancel" id="ncDelete">Delete</button>'
                : '') +
            '<button class="nc-btn nc-btn-post" id="ncDone">' +
                (isAnon ? 'Done' : 'Open LeelaMaps →') + '</button>' +
        '</div>';

    bindGrip();      // firmUp rebuilt the card, so the handle needs re-wiring
    var editBtn = el('ncEdit'), delBtn = el('ncDelete');
    if (editBtn) editBtn.onclick = function () { reopenForEdit(note); };
    if (delBtn)  delBtn.onclick  = function () { deleteGuestNote(note); };
    el('ncDone').onclick = function () {
        if (!isAnon) { window.location.href = '/'; return; }
        close();
    };
    positionPin();
}

function reopenForEdit(note) {
    var stored = readGuestNotes().filter(function (n) { return n.id === note.id; })[0];
    var token  = note.claim_token || (stored && stored.token);
    var base   = S_BASE_OPTS || {};
    close(true);
    open({
        map: base.map, mode: base.mode, user: base.user,
        onSaved: base.onSaved, onDeleted: base.onDeleted, onClose: base.onClose,
        editing: { id: note.id, token: token },
        // The form it was written from, so the answers come back in their own
        // boxes rather than as prose in the text area.
        template: (note.template_name || (note.template_fields || []).length)
            ? (LAST_TPL[note.id] || { name: note.template_name || '',
                                      items: tplItemsFromNote(note), raw: '' })
            : null,
        initial: { text: leadOf(note), emoji: note.emoji, color: note.marker_color,
                   marker_style: note.marker_style,
                   lat: note.lat, lng: note.lng, items: note.items || [],
                   privacy: note.privacy, locals_only: note.locals_only,
                   no_location: note.hide_location,
                   donation_story: note.donation_story, donation_title: note.donation_title,
                   donation_goal: note.donation_goal, donation_currency: note.donation_currency }
    });
}

function deleteGuestNote(note) {
    var stored = readGuestNotes().filter(function (n) { return n.id === note.id; })[0];
    var token  = note.claim_token || (stored && stored.token);
    if (!token) { close(); return; }
    post('/api/guest/note/' + note.id + '/delete', { claim_token: token })
        .then(function (d) {
            if (d && d.success) {
                forgetGuestNote(note.id);
                if (S && S.onDeleted) { try { S.onDeleted(note.id); } catch (e) {} }
                close();
            }
        }).catch(function () {});
}

/* ── wiring ──────────────────────────────────────────────────────────────── */
function bind() {
    var card = el('ncCard');

    el('ncName').addEventListener('input', function () {
        checkUsername(this.value.trim());
    });
    el('ncText').addEventListener('input', function () {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 260) + 'px';
        var n = this.value.length;
        el('ncCount').textContent = n > 200 ? (n + ' / ' + MAX_CHARS) : '';
        positionPin();
    });

    el('ncPrivBtn').onclick = function () { togglePrivMenu(); };
    el('ncPrivMenu').addEventListener('click', function (e) {
        var b = e.target.closest('.nc-priv-opt');
        if (!b) return;
        if (b.classList.contains('nc-locked')) {
            // Not a dead end — the thing that unlocks it is one field away.
            el('ncName').focus();
            el('ncIdLine').className = 'nc-id-line nc-id-warn';
            el('ncIdLine').textContent = 'Pick a name — ' + PRIV[b.dataset.priv].label +
                                         ' is only for accounts';
            return;
        }
        S.privacy = b.dataset.priv;
        renderPrivacy();
    });
    el('ncLocals').addEventListener('change', function () {
        S.localsOnly = this.checked;
        renderPrivacy();
    });
    el('ncNoLoc').addEventListener('change', function () {
        S.noLoc = this.checked;
        renderPrivacy();
    });

    el('ncFundToggle').onclick = function () {
        var on = el('ncFund').classList.toggle('nc-fund-open');
        el('ncFundToggle').setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) setTimeout(function () { try { el('ncFundStory').focus(); } catch (e) {} }, 60);
    };

    el('ncEmojiBtn').onclick = function () { el('ncEmojiGrid').classList.toggle('nc-on'); positionPin(); };
    el('ncEmojiGrid').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-emoji]');
        if (!b) return;
        S.emoji = b.dataset.emoji;
        el('ncEmojiBtn').textContent = S.emoji;
        paintPin();
        renderStyleTiles();
        el('ncEmojiGrid').classList.remove('nc-on');
        positionPin();
    });
    el('ncStyle').addEventListener('click', function (e) {
        // Shape first: a tile is a live marker in the chosen colour, and the
        // colour branch below would claim the click if it were asked first.
        var t = e.target.closest('.nc-style-tile[data-style]');
        if (t) {
            S.style = t.dataset.style;
            renderStyleTiles();
            paintPin();
            return;
        }
        var b = e.target.closest('.nc-swatch');
        if (!b) return;
        S.color = b.dataset.color;
        S.root.querySelectorAll('.nc-swatch').forEach(function (s) { s.classList.remove('nc-sel'); });
        b.classList.add('nc-sel');
        paintPin();
        renderStyleTiles();
    });

    el('ncMedia').addEventListener('click', function (e) {
        if (e.target.closest('#ncAddMedia')) {
            if (!mediaUnlocked()) {
                el('ncName').focus();
                el('ncIdLine').className = 'nc-id-line nc-id-warn';
                el('ncIdLine').textContent = 'Photos need an account — pick a name to add them';
                return;
            }
            // Uploads need a live session: finish the sign-in/registration the
            // name field started before opening the file picker.
            if (!S.isAuthed) {
                var tile = el('ncAddMedia');
                tile.innerHTML = '<span>⏳</span>One moment…';
                ensureAuth().then(function (ok) {
                    renderMediaStrip();
                    if (ok) { markAuthed(); el('ncFile').click(); }
                });
                return;
            }
            el('ncFile').click();
            return;
        }
        var x = e.target.closest('.nc-thumb-x');
        if (x) { S.media.splice(+x.dataset.i, 1); renderMediaStrip(); }
    });
    el('ncFile').addEventListener('change', function () {
        if (this.files && this.files.length) uploadFiles(this.files);
        this.value = '';
    });

    el('ncSearch').addEventListener('input', function () { runSearch(this.value.trim()); });
    el('ncResults').addEventListener('click', function (e) {
        var item = e.target.closest('.nc-sr-item[data-i]');
        if (!item || !S.searchFeatures) return;
        var f = S.searchFeatures[+item.dataset.i];
        if (!f) return;
        el('ncResults').innerHTML = '';
        el('ncSearch').value = f.text || f.place_name || '';
        el('ncSearch').blur();
        S.userTouched = true; S.moveByUser = true;   // an explicit pick is a placement
        S.map.flyTo({ center: f.center, zoom: Math.max(S.map.getZoom(), 15), essential: true });
    });
    el('ncFindBtn').onclick = function () { el('ncSearch').focus(); };
    el('ncSearchX').onclick = function () { close(); };
    el('ncCancel').onclick  = function () { close(); };
    el('ncPost').onclick    = save;

    // Keep the pin honest as the card grows/shrinks or the window changes.
    if (window.ResizeObserver) {
        S.ro = new ResizeObserver(relayout);
        S.ro.observe(card);
    }
    S.onResize = function () { relayout(); refreshAddress(); };
    window.addEventListener('resize', S.onResize);
    // Soft keyboard: it resizes/scrolls the visual viewport rather than the
    // layout one, so this is the only signal that the visible map band moved.
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', relayout);
        window.visualViewport.addEventListener('scroll', relayout);
    }
    card.addEventListener('focusin',  relayoutBurst);
    card.addEventListener('focusout', relayoutBurst);

    S.onMapMove   = function (e) {
        // Only a gesture (or an explicit search pick, which sets the flag itself)
        // re-places the note. Programmatic moves — the page's own auto-fit, our
        // realign ease — must not drag it somewhere the user never chose, and
        // must not leave `dragging` stuck true and block the realign.
        if (isUserEvent(e)) { S.userTouched = true; S.moveByUser = true; S.dragging = true; }
        S.root.classList.add('nc-dragging');
    };
    S.onMapIdle   = function () {
        S.dragging = false;
        S.root.classList.remove('nc-dragging');
        // Only trust the pin when the move was the user's and it's on screen —
        // parked, its screen point is stale.
        if (S.moveByUser && S.pinPt && !pinParked()) { var ll = pinLngLat(); S.placedAt = [ll.lat, ll.lng]; }
        S.moveByUser = false;
        seedPlacement();
        refreshAddress();
    };
    S.map.on('movestart', S.onMapMove);
    S.map.on('moveend',   S.onMapIdle);
}

/* ── public API ──────────────────────────────────────────────────────────── */
/* Host options minus the per-open extras (editing/initial), so a re-open for
   editing can rebuild the composer against the same map and callbacks. */
var S_BASE_OPTS = null;

function open(opts) {
    opts = opts || {};
    if (S) close(true);
    S_BASE_OPTS = { map: opts.map, mode: opts.mode, user: opts.user,
                    onSaved: opts.onSaved, onDeleted: opts.onDeleted, onClose: opts.onClose };
    S = {
        map:       opts.map,
        mode:      opts.mode || 'guest',
        user:      opts.user || null,
        isAuthed:  (opts.mode === 'user') || !!opts.user,
        onSaved:   opts.onSaved,
        onDeleted: opts.onDeleted,
        onClose:   opts.onClose,
        editing:   opts.editing || null,
        media:     [],
        emoji:     (opts.initial && opts.initial.emoji)  || '📍',
        color:     (opts.initial && opts.initial.color)  || COLORS[0],
        style:     normStyle(opts.initial && opts.initial.marker_style),
        authState: 'anon',
        privacy:   (opts.initial && opts.initial.privacy) || 'public',
        localsOnly: !!(opts.initial && opts.initial.locals_only),
        noLoc:     !!(opts.initial && opts.initial.no_location),
        address:   '', placeName: '',
        saving:    false, posted: null,
        dragging:  false,
        placedAt:  null,      // [lat, lng] currently under the pin
        userTouched: false,   // user has explicitly placed it (drag / search pick)
        moveByUser:  false,   // the in-flight map move is a user gesture
        // What each action pays (host supplies the live server values) and what
        // the server said was actually granted.
        loops:       { signup: 100, checkin: 5 },
        loopsEarned: 0, loopsBalance: null,
        // The template this note is being written from (a ?tpl= link): its
        // name, its items as applied, the raw link for the hand-off, the
        // object models it asks about once fetched, and the answers to them.
        tplName:   (opts.template && opts.template.name) || '',
        tplItems:  (opts.template && opts.template.items) || [],
        tplRaw:    (opts.template && opts.template.raw) || '',
        tplDefs:   {},        // concept_id -> the model, as /api/object_models gave it
        tplThings: {},        // concept_id -> {slug: [values]}
        root:        null
    };
    if (opts.loops) {
        if (opts.loops.signup  != null) S.loops.signup  = opts.loops.signup;
        if (opts.loops.checkin != null) S.loops.checkin = opts.loops.checkin;
    }
    S.root = buildDom();
    bind();

    el('ncEmojiBtn').textContent = S.emoji;
    paintPin();
    renderStyleTiles();
    if (S.user) {
        el('ncName').value = S.user.username;
        el('ncName').disabled = true;
        el('ncIdLine').textContent = 'Posting as ' + S.user.username;
        el('ncAvatar').textContent = S.user.username[0].toUpperCase();
    } else {
        el('ncIdLine').innerHTML = 'Posting anonymously — add a name to collect ' +
                                   loopsChip(S.loops.signup);
    }
    renderPrivacy();
    renderTpl();
    if (S.tplName) {
        // With a form above it, the box is for whatever the form did not ask.
        el('ncText').placeholder = 'Anything else?';
    }
    if (opts.initial && opts.initial.text) el('ncText').value = opts.initial.text;
    // Reopening a template note for editing: every answer back in its own box.
    if (opts.initial && opts.initial.items && opts.initial.items.length) {
        var _byKey = {};
        opts.initial.items.forEach(function (it) {
            if (it && it.title) _byKey[tplKey(it.title)] = it.body || '';
        });
        tplFields().forEach(function (f, i) {
            var box = el('ncTplF' + i);
            var v = _byKey[tplKey(f.title || '')];
            if (box && v) box.value = v;
        });
    }
    // Rehydrate the fundraiser fields on edit; open the section if any is set.
    if (opts.initial) {
        el('ncFundStory').value = opts.initial.donation_story || '';
        el('ncFundTitle').value = opts.initial.donation_title || '';
        el('ncFundGoal').value  = opts.initial.donation_goal || '';
        if (opts.initial.donation_currency) el('ncFundCur').value = opts.initial.donation_currency;
        if (el('ncFundStory').value || el('ncFundTitle').value || el('ncFundGoal').value) {
            el('ncFund').classList.add('nc-fund-open');
            el('ncFundToggle').setAttribute('aria-expanded', 'true');
        }
    }
    if (S.editing) el('ncPost').textContent = 'Save changes';
    if (opts.initial && opts.initial.lat != null) {
        S.map.jumpTo({ center: [opts.initial.lng, opts.initial.lat] });
    }
    applyFrac(_frac, false);
    bindGrip();
    renderMediaStrip();
    positionPin();
    // The card's fields reflow right after mount (media strip, auth rows), which
    // moves the pin's resting point — so re-seed the placement from where the pin
    // actually settles, up until the user takes over.
    [80, 320].forEach(function (ms) {
        setTimeout(function () {
            if (!S || S.userTouched || S.posted) return;
            S.placedAt = null;
            positionPin();
            refreshAddress();
        }, ms);
    });
    setTimeout(function () { (el('ncTplF0') || el('ncText')).focus(); }, 150);
    return S;
}

function close(silent) {
    if (!S) return;
    if (S.ro) S.ro.disconnect();
    window.removeEventListener('resize', S.onResize);
    if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', relayout);
        window.visualViewport.removeEventListener('scroll', relayout);
    }
    S.map.off('movestart', S.onMapMove);
    S.map.off('moveend',   S.onMapIdle);
    S.root.remove();
    var cb = S.onClose;
    S = null;
    if (!silent && cb) { try { cb(); } catch (e) {} }
}

window.NoteComposer = {
    open: open,
    close: close,
    /* Read-only snapshot of the placement state — handy when a layout change
       (keyboard, rotation) is suspected of moving the note. */
    state: function () {
        return S ? { placedAt: S.placedAt, pinPt: S.pinPt, parked: pinParked(),
                     userTouched: S.userTouched, moveByUser: S.moveByUser,
                     posted: !!S.posted } : null;
    },
    isOpen: function () { return !!S; },
    guestNotes: readGuestNotes,
    claimGuestNotes: claimGuestNotes
};
})();
