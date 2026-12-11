/* Readers add to a note's library (owner, 10-10).
 *
 * "I would like the option for readers to add media items to the media library"
 *
 * A note's authors choose who else may add to it (Anyone — the default —
 * Friends, People here, No one) and whether what a reader adds waits for their
 * OK first (on by default). The server decides every write (_may_add_media);
 * this file is the reader's sheet and the author's review.
 *
 *   llContrib.rowHtml(note)   the line under a note's library: "＋ Add to this
 *                             note" for a reader who may, "N waiting for your
 *                             OK" for its authors ('' otherwise)
 *   llContrib.open(noteId)    the reader's sheet: photo/video, recording, link,
 *                             words, poll, question
 *   llContrib.review(noteId)  the authors' sheet: approve or remove readers'
 *                             items, and the who-may-add setting
 *   llContrib.tileMark(m)     a corner mark on a reader's tile (⏳ waiting)
 *   llContrib.credit(m)       "Added by @name from right here" — the credit
 *                             line, from llMedia (the guest card draws it too)
 *
 * Server: POST /api/media/upload, /api/media/add_link, /api/media/block (each
 * with note_id), /api/media/<id>/approve, DELETE /api/media/delete/<id>,
 * POST /api/note/<id>/media_contrib. Objects and events come in phase 3.
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function toast(m) { if (window.showToast) window.showToast(m); }
    // Where the person is, for a game quest that asks for an addition made
    // near the note, and for the "added from a few minutes away" credit the
    // addition keeps (10-27). Sent as user_lat/user_lng — never lat/lng, which
    // is a note's own place.
    //
    // user_pos_gps says whether this is a real satellite fix: window.userLat
    // may be an IP guess, a stored last-known or a pin the person dropped by
    // hand, and the server records a distance from a guess as no distance at
    // all rather than let a city-centre guess claim "right here".
    function pos() {
        var la = window.userLat, ln = window.userLng;
        if (la == null || ln == null || !isFinite(la) || !isFinite(ln)) return null;
        var real = !(window._locationIsIP || window._locationIsStored || window._locationIsManual);
        var p = {user_lat: +la, user_lng: +ln};
        if (real) p.user_pos_gps = 1;
        return p;
    }
    // How far this person is from the note right now, in km, or null — what
    // the author's limit is measured against before they try. The page's own
    // haversine; a guess is no answer, same rule as pos().
    function distKm(note) {
        var p = pos();
        if (!p || !p.user_pos_gps || !note || note.lat == null || note.lng == null || note.no_location) return null;
        if (!window.calculateDistance) return null;
        return window.calculateDistance(p.user_lat, p.user_lng, note.lat, note.lng);
    }
    function fmtKm(km) {
        return window._fmtDist ? window._fmtDist(km) : (Math.round(km * 10) / 10) + ' km';
    }
    // The page's translator. Named llT so tools/i18n_extract.py collects the
    // keys, and so a fallback is never a second English sentence in the
    // catalog (it fills the same placeholders itself).
    function llT(s, v) {
        if (window.llT) return window.llT(s, v);
        return String(s).replace(/\{(\w+)\}/g, function (_, k) { return v && v[k] != null ? v[k] : ''; });
    }
    // What an addition did for the person's quests, kept until done() speaks.
    var _quest = null;
    function noteQuest(d) {
        if (!d) return;
        if (d.quest_completed) _quest = 'done';
        else if (d.quest_pending && _quest !== 'done') _quest = d.quest_pending_reason || 'pending';
    }
    function jsend(url, method, body) {
        return fetch(url, {method: method, headers: {'Content-Type': 'application/json'},
                           body: body === undefined ? undefined : JSON.stringify(body)})
            .then(function (r) {
                return r.json().catch(function () { return {}; })
                    .then(function (d) { d._ok = r.ok; d._status = r.status; return d; });
            });
    }
    function noteTitle(n) {
        return ((n && n.text) || '').trim().split('\n')[0].slice(0, 60) || (n && n.place_name) || 'this note';
    }
    var KIND_ICON = {image: '📷', video: '🎬', audio: '🎙', link: '🔗', text: '📝',
                     poll: '📊', question: '❓', object: '🧩', event: '📅', line_suggest: '🧵'};
    var KIND_NAME = {image: 'Photo', video: 'Video', audio: 'Recording', link: 'Link', text: 'Words',
                     poll: 'Poll', question: 'Question', object: 'Item', event: 'Event',
                     line_suggest: 'Line'};
    function kindOf(m) {
        return (m.media_type === 'image' && m.link_url) ? 'link' : m.media_type;
    }

    // A suggested line's thumbnail is the line. There is no picture to show and
    // an icon would say only "a line" — the shape is the thing being judged, so
    // it is drawn, normalised into the same 48px box every other item uses.
    function lineThumb(s) {
        var p = (s && s.pts) || [];
        if (p.length < 2) return '<div class="llc-th">🧵</div>';
        var xs = p.map(function (q) { return q[0]; });
        var ys = p.map(function (q) { return q[1]; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
        var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        // One scale for both axes, so a line keeps its shape instead of being
        // stretched to fill the box.
        var sc = Math.max(x1 - x0, y1 - y0) || 1e-9;
        var d = p.map(function (q) {
            return (4 + 40 * (q[0] - x0) / sc).toFixed(1) + ','
                 + (44 - 40 * (q[1] - y0) / sc).toFixed(1);
        }).join(' ');
        return '<div class="llc-th"><svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">'
             + '<polyline points="' + d + '" fill="none" stroke="#4f46e5" stroke-width="2" '
             + 'stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 2"/></svg></div>';
    }

    var CSS = ''
        + '.llc-row{display:flex;align-items:center;justify-content:center;gap:6px;width:calc(100% - 24px);margin:6px 12px;padding:8px 12px;'
        +   'border:1.5px dashed rgba(99,102,241,.55);border-radius:10px;background:transparent;color:#4f46e5;font-size:13px;font-weight:700;cursor:pointer;min-height:0!important;}'
        + '.llc-row.llc-rev{border-style:solid;border-color:#f59e0b;color:#b45309;background:rgba(245,158,11,.08);}'
        + 'body.dark .llc-row{color:#a5b4fc;border-color:rgba(165,180,252,.5);}'
        + 'body.dark .llc-row.llc-rev{color:#fbbf24;border-color:#b45309;}'
        + '.llc-note{font-size:11.5px;color:#92400e;margin:-2px 12px 6px;text-align:center;}'
        + 'body.dark .llc-note{color:#fcd34d;}'
        + '.llc-mark{position:absolute;top:4px;right:4px;font-size:11px;line-height:1;padding:2px 4px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff;pointer-events:none;}'
        + '.llc-dlg{width:92%;max-width:440px;max-height:calc(100dvh - 48px);border:none;border-radius:18px;padding:0;box-shadow:0 12px 48px rgba(0,0,0,.28);overflow:hidden;'
        +   'background:var(--ll-panel,#fff);color:var(--ll-paper,#111827);}'
        + '.llc-dlg[open]{display:flex;flex-direction:column;}'
        + 'body.dark .llc-dlg{background:#111827;color:#e5e7eb;}'
        + '.llc-dh{background:#4f46e5;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:10px;color:#fff;flex-shrink:0;}'
        + '.llc-dh b{font-size:15px;font-weight:800;}'
        + '.llc-dh small{display:block;font-size:11.5px;opacity:.85;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:300px;}'
        + '.llc-db{padding:12px 18px 18px;overflow-y:auto;}'
        + '.llc-kinds{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
        + '.llc-kind{display:flex;flex-direction:column;align-items:center;gap:4px;padding:12px 6px;border:1.5px solid #e5e7eb;border-radius:12px;background:transparent;'
        +   'color:inherit;font-size:12px;font-weight:700;cursor:pointer;min-height:0!important;}'
        + '.llc-kind span{font-size:24px;}'
        + 'body.dark .llc-kind{border-color:#334155;}'
        + '.llc-hint{font-size:12px;line-height:1.5;opacity:.75;margin:10px 0 0;}'
        + '.llc-f{display:flex;flex-direction:column;gap:8px;}'
        + '.llc-in{width:100%;box-sizing:border-box;padding:9px 10px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:14px;background:transparent;color:inherit;font-family:inherit;}'
        + 'body.dark .llc-in{border-color:#334155;background:#1a1f2e;}'
        + 'textarea.llc-in{min-height:110px;resize:vertical;}'
        + '.llc-acts{display:flex;gap:8px;margin-top:12px;}'
        + '.llc-btn{flex:1;border:none;border-radius:10px;padding:10px;font-size:14px;font-weight:700;cursor:pointer;background:#4f46e5;color:#fff;min-height:0!important;}'
        + '.llc-btn.ghost{background:transparent;color:inherit;border:1.5px solid #e5e7eb;}'
        + 'body.dark .llc-btn.ghost{border-color:#334155;}'
        + '.llc-btn[disabled]{opacity:.55;cursor:default;}'
        + '.llc-err{color:#dc2626;font-size:12.5px;min-height:1em;margin-top:8px;}'
        + '.llc-item{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid rgba(127,127,127,.18);}'
        + '.llc-th{width:48px;height:48px;border-radius:8px;flex-shrink:0;object-fit:cover;background:rgba(127,127,127,.12);display:flex;align-items:center;justify-content:center;font-size:22px;}'
        + '.llc-it{flex:1;min-width:0;font-size:13px;}'
        + '.llc-it b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.llc-it small{opacity:.7;}'
        + '.llc-mini{border:1px solid rgba(99,102,241,.4);background:transparent;color:inherit;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer;min-height:0!important;min-width:0!important;}'
        + '.llc-mini.ok{background:#16a34a;border-color:#16a34a;color:#fff;}'
        + '.llc-mini.no{color:#dc2626;border-color:#fecaca;}'
        + '.llc-sec{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;opacity:.65;margin:14px 0 2px;}'
        + '.llc-set{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;font-size:13px;}'
        + '.llc-set select{border:1.5px solid #e5e7eb;border-radius:8px;padding:4px 6px;font-size:13px;background:transparent;color:inherit;}'
        + 'body.dark .llc-set select{border-color:#334155;}';
    function ensureCss() {
        if (document.getElementById('llcCss')) return;
        var st = document.createElement('style');
        st.id = 'llcCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }
    function dialog(title, sub) {
        ensureCss();
        var dlg = document.getElementById('llcDlg');
        if (!dlg) {
            dlg = document.createElement('dialog');
            dlg.id = 'llcDlg';
            dlg.className = 'llc-dlg';
            document.body.appendChild(dlg);
            dlg.addEventListener('close', function () { stopRecording(); });
        }
        dlg.innerHTML = '<div class="llc-dh"><div style="min-width:0"><b>' + esc(title) + '</b>'
            + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>'
            + '<button class="ll-x" type="button" data-close aria-label="Close"><i class="ll-i ll-i-close" aria-hidden="true"></i></button></div>'
            + '<div class="llc-db"></div>';
        dlg.querySelector('[data-close]').onclick = function () { dlg.close(); };
        if (!dlg.open) dlg.showModal();
        return dlg.querySelector('.llc-db');
    }
    function closeDialog() {
        var dlg = document.getElementById('llcDlg');
        if (dlg && dlg.open) dlg.close();
    }

    // The note on screen again, fresh: the popup/phone sheet through the
    // page's own marker swap, and the note reader if it is showing this note.
    function refresh(noteId) {
        var p = window._llRefreshNote ? window._llRefreshNote(noteId) : Promise.resolve(null);
        return Promise.resolve(p).then(function (n) {
            var r = document.getElementById('noteReader');
            if (r && +r.dataset.noteId === +noteId && window.openNoteReader) window.openNoteReader(noteId);
            // The refetch above has already put the note's suggested lines back
            // into noteById; the map just needs telling. One place covers
            // adding one, the author approving one, and anyone removing one.
            if (window._linesRefresh) window._linesRefresh();
            return n;
        });
    }
    function done(noteId, pending, count) {
        closeDialog();
        var what = count > 1 ? count + ' items' : 'it';
        var q = _quest; _quest = null;
        toast(q === 'done' ? '🎯 Quest complete — ➕ added to the note'
            : q ? (/author/.test(q) ? '⏳ Quest counts once the author OKs your addition'
                                    : '⏳ Quest submitted for review')
            : pending ? '➕ Added — ' + what + ' will show once the author OKs ' + (count > 1 ? 'them' : 'it')
                      : '➕ Added to the note');
        refresh(noteId);
    }

    // ── the line under a note's library ──────────────────────────────────────
    function rowHtml(note) {
        if (!note || !note.id) return '';
        // Suggested lines ride their own key, but to the person reading this
        // row they are additions like any other — and pending_media_count
        // already counts them, so the author's side would otherwise promise a
        // review sheet with nothing in it.
        var media = (note.media || []).concat(note.line_suggestions || []);
        if (note.can_edit) {
            var waiting = note.pending_media_count || 0;
            if (waiting) {
                return '<button type="button" class="llc-row llc-rev" onclick="event.stopPropagation();window.llContrib.review(' + note.id + ')">⏳ '
                    + waiting + (waiting === 1 ? ' addition waits' : ' additions wait') + ' for your OK · Review</button>';
            }
            if (media.some(function (m) { return m.added_by; })) {
                return '<button type="button" class="llc-row" onclick="event.stopPropagation();window.llContrib.review(' + note.id + ')">👥 Readers’ additions</button>';
            }
            return '';
        }
        if (!note.can_add_media) return '';
        var mine = media.filter(function (m) { return m.mine && m.pending; }).length;
        return '<button type="button" class="llc-row" onclick="event.stopPropagation();window.llContrib.open(' + note.id + ')">＋ Add to this note</button>'
            + (mine ? '<div class="llc-note">⏳ ' + mine + ' of yours ' + (mine === 1 ? 'waits' : 'wait') + ' for the author’s OK</div>' : '');
    }
    // A tile is 82px — no room for a line, so the mark carries the credit in
    // its tooltip and the surfaces with room (map card, Browse, the reader
    // sheet, the lightbox) draw llMedia.creditHtml under the item.
    function tileMark(m) {
        if (!m) return '';
        if (m.pending) return '<span class="llc-mark" title="Waiting for the author’s OK">⏳</span>';
        if (m.added_by) return '<span class="llc-mark" title="' + esc(credit(m)) + '">👤</span>';
        return '';
    }
    // The one formatter lives in media-kinds.js, which the guest page loads
    // too; this keeps the name every caller here already uses.
    function credit(m) {
        return window.llMedia && window.llMedia.credit ? window.llMedia.credit(m) : '';
    }

    // ── the reader's sheet ───────────────────────────────────────────────────
    var KINDS = [
        {key: 'photo', icon: '📷', label: 'Photo or video'},
        {key: 'audio', icon: '🎙', label: 'Recording'},
        {key: 'link', icon: '🔗', label: 'Link'},
        {key: 'text', icon: '📝', label: 'Words'},
        {key: 'poll', icon: '📊', label: 'Poll'},
        {key: 'question', icon: '❓', label: 'Question'},
        {key: 'line', icon: '🧵', label: 'Suggest a line'}
    ];
    var _cur = null;      // {noteId, note}

    // opts.kind ('photo'|'video'|'audio'|'text'), from a game quest asking for
    // one kind of addition: skip the menu and open that form.
    var _KIND_FORM = {photo: 'photo', video: 'photo', audio: 'audio', text: 'text'};
    function open(noteId, opts) {
        noteId = +noteId;
        _quest = null;
        var note = (window.noteById && window.noteById.get(noteId)) || {id: noteId};
        _cur = {noteId: noteId, note: note};
        var body = dialog('Add to this note', noteTitle(note));
        // The author's limit (10-27), said before anything is uploaded rather
        // than discovered from a refusal. A reader whose fix is a guess still
        // sees the buttons: the server decides, and its no explains itself.
        var cap = +(note.media_contrib_km || 0);
        if (cap > 0 && note.lat != null && !note.no_location) {
            var mine = distKm(note);
            if (mine != null && mine > cap) {
                body.innerHTML = '<p class="llc-hint">' + esc(llT(
                    'The author takes additions from within {cap} of this place — you are about {far} away.',
                    {cap: fmtKm(cap), far: fmtKm(mine)})) + '</p>';
                return;
            }
        }
        var html = '<div class="llc-kinds">';
        KINDS.forEach(function (k) {
            // A line is drawn FROM somewhere. A note with no place on the map
            // has nowhere to start one.
            if (k.key === 'line' && (note.lat == null || note.no_location)) return;
            html += '<button type="button" class="llc-kind" data-k="' + k.key + '"><span>' + k.icon + '</span>' + esc(k.label) + '</button>';
        });
        html += '</div><p class="llc-hint">'
            + (note.media_contrib_review === false
                ? 'What you add shows on the note straight away, with your name on it. The author can remove it.'
                : 'What you add waits for the author’s OK, then shows on the note with your name on it.')
            + ' You can remove your own additions at any time.'
            // Said here, before they draw, rather than discovered from a pending
            // badge afterwards: a line always waits, whatever the rest is set to —
            // except on an imported pin, where nobody is there to say yes.
            + (note.media_contrib_review === false && !note.contrib_lines_live
                ? ' A suggested line is the one exception — it always waits for the author.'
                : '')
            + '</p>'
            // What the addition will say about where it came from.
            + (cap > 0 ? '<p class="llc-hint">' + esc(llT(
                    '📍 The author takes additions from within {cap} of this place.', {cap: fmtKm(cap)}))
                + '</p>' : '');
        body.innerHTML = html;
        body.querySelectorAll('.llc-kind').forEach(function (b) {
            b.onclick = function () { form(b.dataset.k); };
        });
        if (opts && _KIND_FORM[opts.kind]) form(_KIND_FORM[opts.kind]);
    }

    function backAnd(body, inner, onSend, sendLabel) {
        body.innerHTML = '<div class="llc-f">' + inner + '</div><div class="llc-err"></div>'
            + '<div class="llc-acts"><button type="button" class="llc-btn ghost" data-back>‹ Back</button>'
            + '<button type="button" class="llc-btn" data-send>' + esc(sendLabel || 'Add') + '</button></div>';
        body.querySelector('[data-back]').onclick = function () { stopRecording(); open(_cur.noteId); };
        var send = body.querySelector('[data-send]');
        send.onclick = function () {
            var err = body.querySelector('.llc-err');
            err.textContent = '';
            send.disabled = true;
            Promise.resolve(onSend(body)).then(function (res) {
                if (res && res.error) { err.textContent = res.error; send.disabled = false; }
            }).catch(function (e) {
                err.textContent = (e && e.message) || 'Could not add that just now';
                send.disabled = false;
            });
        };
        var first = body.querySelector('input,textarea');
        if (first && first.type !== 'file') setTimeout(function () { try { first.focus(); } catch (e) {} }, 60);
        return body;
    }

    function postBlock(payload) {
        payload.note_id = _cur.noteId;
        var p = pos();
        // The whole fix, user_pos_gps included: that flag is what tells the
        // server this is a satellite fix it can record a distance from.
        if (p) Object.keys(p).forEach(function (k) { payload[k] = p[k]; });
        return jsend('/api/media/block', 'POST', payload).then(function (d) {
            if (!d._ok || !d.success) return {error: d.error || 'Could not add that'};
            noteQuest(d);
            done(_cur.noteId, !!(d.media && d.media.pending), 1);
        });
    }

    function form(kind) {
        var body = document.querySelector('#llcDlg .llc-db');
        if (!body) return;
        if (kind === 'photo') return photoForm(body);
        if (kind === 'audio') return audioForm(body);
        if (kind === 'line') return lineForm(body);
        if (kind === 'link') {
            return backAnd(body, '<input class="llc-in" type="url" inputmode="url" placeholder="https://…" data-url>', function (b) {
                var url = (b.querySelector('[data-url]').value || '').trim();
                if (!/^https?:\/\//i.test(url)) return {error: 'A link starts with http:// or https://'};
                var lb = {url: url, note_id: _cur.noteId}, p = pos();
                if (p) Object.keys(p).forEach(function (k) { lb[k] = p[k]; });
                return jsend('/api/media/add_link', 'POST', lb).then(function (d) {
                    if (!d._ok || !d.success) return {error: d.error || 'Could not add that link'};
                    noteQuest(d);
                    done(_cur.noteId, !!(d.media && d.media.pending), 1);
                });
            });
        }
        if (kind === 'text') {
            return backAnd(body, '<input class="llc-in" maxlength="200" placeholder="Heading (optional)" data-t>'
                + '<textarea class="llc-in" maxlength="20000" placeholder="What would you add?" data-b></textarea>', function (b) {
                var t = (b.querySelector('[data-t]').value || '').trim();
                var x = (b.querySelector('[data-b]').value || '').trim();
                if (!t && !x) return {error: 'Write something first'};
                return postBlock({media_type: 'text', title: t, specs: {body: x}});
            });
        }
        if (kind === 'poll') {
            var opts = '';
            for (var i = 0; i < 4; i++) opts += '<input class="llc-in" maxlength="120" placeholder="Option ' + (i + 1) + (i > 1 ? ' (optional)' : '') + '" data-o>';
            return backAnd(body, '<input class="llc-in" maxlength="300" placeholder="Your question" data-q>' + opts, function (b) {
                var q = (b.querySelector('[data-q]').value || '').trim();
                var o = Array.prototype.map.call(b.querySelectorAll('[data-o]'), function (e) { return (e.value || '').trim(); })
                    .filter(Boolean);
                if (!q || o.length < 2) return {error: 'A poll needs a question and two options'};
                return postBlock({media_type: 'poll', specs: {question: q, options: o}});
            });
        }
        if (kind === 'question') {
            return backAnd(body, '<input class="llc-in" maxlength="300" placeholder="Ask the people who read this note" data-q>'
                + '<p class="llc-hint" style="margin:0">Readers answer in their own words.</p>', function (b) {
                var q = (b.querySelector('[data-q]').value || '').trim();
                if (!q) return {error: 'Write the question first'};
                return postBlock({media_type: 'question', specs: {question: q}});
            });
        }
    }

    function uploadFiles(files, statusEl) {
        var list = Array.prototype.slice.call(files || []);
        var pending = false, added = 0, i = 0;
        function next() {
            if (i >= list.length) return Promise.resolve();
            var f = list[i++];
            if (statusEl) statusEl.textContent = list.length > 1 ? 'Uploading ' + i + ' of ' + list.length + '…' : 'Uploading…';
            var fd = new FormData();
            fd.append('file', f);
            fd.append('note_id', String(_cur.noteId));
            var p = pos();
            if (p) Object.keys(p).forEach(function (k) { fd.append(k, String(p[k])); });
            return fetch('/api/media/upload', {method: 'POST', body: fd}).then(function (r) {
                return r.json().catch(function () { return {}; }).then(function (d) {
                    if (!r.ok || !d.success) throw new Error(d.error || 'Upload failed');
                    noteQuest(d);
                    added++;
                    if (d.media && d.media.pending) pending = true;
                });
            }).then(next);
        }
        return next().then(function () { return {added: added, pending: pending}; },
                           function (e) { e.added = added; e.pending = pending; throw e; });
    }

    function photoForm(body) {
        // A <label> around the input, not a button calling inp.click(): iOS
        // opens a picker reliably only from the browser's own activation.
        backAnd(body, '<label class="llc-btn ghost" data-pick style="display:block;text-align:center;cursor:pointer">📷 Choose photos or a video'
            + '<input type="file" accept="image/*,video/*" multiple style="display:none" data-file></label>'
            + '<div class="llc-hint" style="margin:0" data-st></div>', function (b) {
            var inp = b.querySelector('[data-file]');
            if (!inp.files || !inp.files.length) { inp.click(); return {error: 'Choose a photo or video first'}; }
            return uploadFiles(inp.files, b.querySelector('[data-st]')).then(function (r) {
                done(_cur.noteId, r.pending, r.added);
            }, function (e) {
                if (e.added) { done(_cur.noteId, e.pending, e.added); toast(e.message); return; }
                return {error: e.message};
            });
        }, 'Upload');
        var inp = body.querySelector('[data-file]');
        var st = body.querySelector('[data-st]');
        inp.onchange = function () {
            var n = inp.files ? inp.files.length : 0;
            st.textContent = n ? (n === 1 ? '1 file ready' : n + ' files ready') : '';
            if (n) body.querySelector('[data-send]').click();
        };
    }

    // ── recording ───────────────────────────────────────────────────────────
    var _rec = null;      // {recorder, stream, chunks}
    function stopRecording() {
        if (!_rec) return;
        try { if (_rec.recorder.state !== 'inactive') _rec.recorder.stop(); } catch (e) {}
        try { _rec.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        _rec = null;
    }
    function audioForm(body) {
        var blob = null;
        backAnd(body, '<button type="button" class="llc-btn ghost" data-rec>🔴 Start recording</button>'
            + '<audio controls style="width:100%;display:none" data-play></audio>'
            + '<label class="llc-mini" data-pick style="display:inline-block;align-self:flex-start;cursor:pointer">…or choose an audio file'
            + '<input type="file" accept="audio/*" style="display:none" data-file></label>'
            + '<div class="llc-hint" style="margin:0" data-st></div>', function (b) {
            var inp = b.querySelector('[data-file]');
            var file = (inp.files && inp.files[0]) || null;
            if (!file && blob) {
                var mime = blob.type || '';
                var ext = window._llAudioExt ? window._llAudioExt(mime) : 'webm';
                try { file = new File([blob], 'recording_' + Date.now() + '.' + ext, {type: mime || 'audio/webm'}); }
                catch (e) { file = blob; file.name = 'recording.' + ext; }
            }
            if (!file) return {error: 'Record something, or choose a file'};
            return uploadFiles([file], b.querySelector('[data-st]')).then(function (r) {
                done(_cur.noteId, r.pending, r.added);
            }, function (e) { return {error: e.message}; });
        }, 'Add recording');
        var recBtn = body.querySelector('[data-rec]');
        var play = body.querySelector('[data-play]');
        var st = body.querySelector('[data-st]');
        var inp = body.querySelector('[data-file]');
        inp.onchange = function () {
            var f = inp.files && inp.files[0];
            if (!f) return;
            blob = null;
            play.src = URL.createObjectURL(f); play.style.display = '';
            st.textContent = f.name;
        };
        recBtn.onclick = function () {
            if (_rec) { stopRecording(); recBtn.textContent = '🔴 Record again'; return; }
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window._llMakeRecorder) {
                st.textContent = 'This browser cannot record — choose a file instead.'; return;
            }
            navigator.mediaDevices.getUserMedia({audio: true}).then(function (stream) {
                var rec = window._llMakeRecorder(stream);
                if (!rec) { st.textContent = 'This browser cannot record — choose a file instead.'; return; }
                var chunks = [];
                _rec = {recorder: rec, stream: stream};
                rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
                rec.onstop = function () {
                    try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
                    if (!chunks.length) return;
                    blob = new Blob(chunks, {type: rec.mimeType || chunks[0].type || ''});
                    try { inp.value = ''; } catch (e) {}
                    play.src = URL.createObjectURL(blob); play.style.display = '';
                    st.textContent = 'Recorded — listen back, then add it.';
                };
                rec.start();
                recBtn.textContent = '⏹ Stop';
                st.textContent = 'Recording…';
            }).catch(function () { st.textContent = 'The microphone was not allowed.'; });
        };
    }

    // ── the authors' review ──────────────────────────────────────────────────
    function review(noteId) {
        noteId = +noteId;
        var body = dialog('Readers’ additions', '');
        body.innerHTML = '<div class="llc-hint">Loading…</div>';
        fetch('/api/note/' + noteId + '?full=1').then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) {
            var note = d && d.note;
            if (!note) { body.innerHTML = '<div class="llc-err">Could not load the note.</div>'; return; }
            var sub = document.querySelector('#llcDlg .llc-dh small');
            if (!sub) {
                var hb = document.querySelector('#llcDlg .llc-dh b');
                if (hb) hb.insertAdjacentHTML('afterend', '<small>' + esc(noteTitle(note)) + '</small>');
            }
            // Suggested lines are not library items — they are geometry, not
            // tiles, so they ride their own key — but they are reviewed in the
            // same place, by the same person, for the same reason.
            var sugg = (note.line_suggestions || []).filter(function (s) { return s.added_by; })
                .map(function (s) { return Object.assign({}, s, {media_type: 'line_suggest'}); });
            var items = (note.media || []).filter(function (m) { return m.added_by; }).concat(sugg);
            var waiting = items.filter(function (m) { return m.pending; });
            var live = items.filter(function (m) { return !m.pending; });
            var html = '';
            function row(m) {
                var k = kindOf(m);
                var th = (m.media_type === 'image' && m.url && !m.link_url)
                    ? '<img class="llc-th" src="' + esc(window._cdnMicro ? window._cdnMicro(m.url) : m.url) + '" alt="">'
                    : (k === 'line_suggest' ? lineThumb(m)
                       : '<div class="llc-th">' + (KIND_ICON[k] || '•') + '</div>');
                var label = m.title || (m.specs && (m.specs.question || m.specs.body)) || (m.link_meta && m.link_meta.title) || KIND_NAME[k] || 'Item';
                // Built from whole phrases plus the same credit line every
                // reader surface draws (it carries the name AND how far away
                // they were): splicing a count into the middle of a sentence
                // leaves the translator fragments like "points · @".
                var sub = (KIND_NAME[k] || '') + ' · ' + credit(m);
                if (k === 'line_suggest') {
                    label = m.label || (m.unavailable ? 'One end can no longer be shown' : 'A line');
                    sub = (m.unavailable ? '🔒 ' : '') + sub;
                }
                return '<div class="llc-item" data-mid="' + m.id + '">' + th
                    + '<div class="llc-it"><b>' + esc(String(label).slice(0, 80)) + '</b><small>' + esc(sub) + '</small></div>'
                    // Seeing a line before saying yes to it is the whole review:
                    // a 48px squiggle is not enough to agree to.
                    + (k === 'line_suggest' && !m.unavailable
                        ? '<button type="button" class="llc-mini" data-show>👁</button>' : '')
                    + (m.pending && !m.unavailable ? '<button type="button" class="llc-mini ok" data-ok>✓ Show it</button>' : '')
                    + '<button type="button" class="llc-mini no" data-rm>✕</button></div>';
            }
            if (waiting.length) html += '<div class="llc-sec">Waiting for your OK</div>' + waiting.map(row).join('');
            if (live.length) html += '<div class="llc-sec">On the note</div>' + live.map(row).join('');
            if (!items.length) html += '<p class="llc-hint">Nobody has added anything yet.</p>';
            html += '<div class="llc-sec">Who can add</div>'
                + '<div class="llc-set"><span>Readers can add to it</span><select data-scope>'
                + '<option value="anyone">Anyone</option><option value="friends">Friends</option>'
                + '<option value="locals">People here</option><option value="off">No one</option></select></div>'
                + '<label class="llc-set"><span>Approve what readers add first</span><input type="checkbox" data-review></label>'
                // How close they must be (10-27). Values in km; labels in this
                // author's own units, like the composer's chip.
                + '<div class="llc-set"><span>Only from this close</span><select data-km>'
                + '<option value="">Any distance</option>'
                + [0.1, 1, 5, 25].map(function (k) {
                    return '<option value="' + k + '">'
                        + esc(llT('Within {d}', {d: fmtKm(k)})) + '</option>';
                  }).join('')
                + '</select></div>'
                + '<div class="llc-err"></div>';
            body.innerHTML = html;
            var sel = body.querySelector('[data-scope]');
            var ck = body.querySelector('[data-review]');
            var kmSel = body.querySelector('[data-km]');
            sel.value = note.media_contrib || 'anyone';
            ck.checked = note.media_contrib_review !== false;
            // A limit the picker doesn't offer (set through the API) keeps its
            // own option, so opening this sheet never widens the note.
            var _km = +(note.media_contrib_km || 0);
            if (_km > 0 && !Array.prototype.some.call(kmSel.options, function (o) { return +o.value === _km; })) {
                kmSel.insertAdjacentHTML('beforeend', '<option value="' + _km + '">'
                    + esc(llT('Within {d}', {d: fmtKm(_km)})) + '</option>');
            }
            kmSel.value = _km > 0 ? String(_km) : '';
            // An unpinned note has nowhere to be near, and the server ignores
            // the limit there, so it isn't offered.
            if (note.lat == null || note.no_location) kmSel.closest('.llc-set').style.display = 'none';
            var err = body.querySelector('.llc-err');
            function save(payload) {
                err.textContent = '';
                jsend('/api/note/' + noteId + '/media_contrib', 'POST', payload).then(function (r) {
                    if (!r._ok) { err.textContent = r.error || 'Could not change that'; return; }
                    toast('✓ Saved');
                    refresh(noteId);
                });
            }
            sel.onchange = function () { save({media_contrib: sel.value}); };
            ck.onchange = function () { save({media_contrib_review: ck.checked}); };
            kmSel.onchange = function () { save({media_contrib_km: +kmSel.value || null}); };
            body.querySelectorAll('.llc-item').forEach(function (el) {
                var mid = +el.dataset.mid;
                var ok = el.querySelector('[data-ok]');
                if (ok) ok.onclick = function () {
                    ok.disabled = true;
                    jsend('/api/media/' + mid + '/approve', 'POST', {}).then(function (r) {
                        if (!r._ok) { ok.disabled = false; err.textContent = r.error || 'Could not approve that'; return; }
                        toast('✓ It shows on the note now');
                        review(noteId); refresh(noteId);
                    });
                };
                var show = el.querySelector('[data-show]');
                if (show) show.onclick = function () {
                    // No server call: an author already has the pending line in
                    // noteById, so the map can simply be told to redraw and
                    // then put the thing in view.
                    var s = items.filter(function (x) { return +x.id === +mid; })[0];
                    closeDialog();
                    if (window._linesRefresh) window._linesRefresh();
                    if (s && s.pts && window._ldFitLine) window._ldFitLine(s.pts);
                    toast('Showing their line — reopen the note to say yes or no.');
                };
                el.querySelector('[data-rm]').onclick = function () {
                    var b = this; b.disabled = true;
                    jsend('/api/media/delete/' + mid, 'DELETE').then(function (r) {
                        if (!r._ok) { b.disabled = false; err.textContent = r.error || 'Could not remove that'; return; }
                        toast('Removed');
                        review(noteId); refresh(noteId);
                    });
                };
            });
        }).catch(function () { body.innerHTML = '<div class="llc-err">Could not load the note.</div>'; });
    }

    // A reader removes their own addition (from the lightbox or a tile menu).
    function removeMine(mediaId, noteId) {
        return jsend('/api/media/delete/' + mediaId, 'DELETE').then(function (r) {
            if (!r._ok) { toast(r.error || 'Could not remove that'); return false; }
            toast('Removed');
            if (noteId) refresh(noteId);
            return true;
        });
    }

    // ── Suggest a line ──────────────────────────────────────────────────────
    // The words are asked for HERE, before the map takes over: afterwards the
    // sheet is gone, the person is looking at what they drew, and a dashed
    // line with nothing written on it is a riddle for whoever has to say yes.
    function lineForm(body) {
        var noteId = _cur.noteId;
        // One literal, not a sentence split over two source lines: the string
        // extractor takes what it sees, and half a sentence cannot be translated.
        var blurb = (_cur.note && _cur.note.contrib_lines_live)
            ? 'Draw a line from this note. Tap a place to join it, or the map for a point on the way. It shows on the map straight away.'
            : 'Draw a line from this note. Tap a place to join it, or the map for a point on the way. It waits for the author before anyone else sees it.';
        body.innerHTML =
            '<div class="llc-f"><p class="llc-hint" style="margin-top:0">'
          + esc(blurb)
          + '</p><input class="llc-in" maxlength="80" data-lbl '
          + 'placeholder="What is this line? (optional)"></div>'
          + '<div class="llc-acts"><button type="button" class="llc-btn ghost" data-back>‹ Back</button>'
          + '<button type="button" class="llc-btn" data-draw>Draw it ›</button></div>';
        body.querySelector('[data-back]').onclick = function () { open(noteId); };
        body.querySelector('[data-draw]').onclick = function () {
            var lbl = (body.querySelector('[data-lbl]').value || '').trim().slice(0, 80);
            closeDialog();
            if (window._lineDrawStart) window._lineDrawStart({suggestFor: noteId, label: lbl, snap: true});
            else toast('The map is still loading — try again in a moment');
        };
        var i = body.querySelector('[data-lbl]');
        if (i) setTimeout(function () { try { i.focus(); } catch (e) {} }, 60);
    }

    // Called by the drawing tool when the person is done. _cur is set here
    // rather than assumed: the sheet closed when the map took over.
    function submitLine(noteId, pts, snap, label) {
        _cur = {noteId: +noteId,
                note: (window.noteById && window.noteById.get(+noteId)) || {id: +noteId}};
        return postBlock({media_type: 'line_suggest',
                          specs: {v: 1, pts: pts, snap: snap, label: label || ''}});
    }

    window.llContrib = {
        rowHtml: rowHtml, open: open, review: review, tileMark: tileMark,
        credit: credit, removeMine: removeMine, refresh: refresh,
        submitLine: submitLine
    };
    // The row is drawn into popups long before any sheet opens: its style
    // has to be on the page from the start.
    if (document.head) ensureCss();
    else document.addEventListener('DOMContentLoaded', ensureCss);
})();
