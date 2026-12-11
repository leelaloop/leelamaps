/* ═══════════════════════════════════════════════════════════════════════════
   The note form as a media library.

   The three-page form wrapped nine accordion sections around one mandatory
   5,000-character textarea, with media as one section among many. A note is a
   library of items instead: the strip is the index, one item is open below it,
   and + adds another — tap for the type you use most, hold and drag to pick a
   different one, the same gesture as the map's centre button.

   WHAT THIS FILE DOES NOT DO. It does not rebuild a single field. Every
   editor it opens is markup the old form already had, with its id, its
   handlers, its uploads and its save path untouched — #nmSecContent for a
   passage, #mediaPollRow for a poll, #mediaLinkRow for a link. What changes is
   which one is on screen and when a row is written. That is why the legacy
   form is one class away: take body.nm-lib off and the old form is not
   restored, it is simply revealed.

   It lives outside index.html because that file is shared with another session
   and because Safari does not share a `let` across <script> blocks — the few
   form-scope values needed here come through window._nfHost, a shim beside
   their declaration.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    var LS_KEY = 'll_note_form';

    // The library form is everyone's now. The old one stays reachable for a
    // release, because a form is the one surface where "it used to let me…"
    // has no workaround.
    window._nfEnabled = function () {
        try { return localStorage.getItem(LS_KEY) !== 'legacy'; } catch (e) { return true; }
    };
    window._nfSetMode = function (mode) {
        try { if (mode === 'legacy') localStorage.setItem(LS_KEY, 'legacy');
              else localStorage.removeItem(LS_KEY); } catch (e) {}
        location.reload();
    };

    // ── The item types ──────────────────────────────────────────────────────
    // Icons are the ones the old add-button row already used, so a person who
    // learned that row reads this wheel without being taught it twice.
    // Two rows (owner, 10-19: "add a second row in the menu, split
    // aesthetically"). Eight spokes was one ring's limit — at the engine's
    // 46px floor a ninth overlapped (probe_arc_spacing, 7px apart) — so the
    // kinds now sit in two: tier 1, the inner ring, is WHAT IT IS — words and
    // the files you upload or record; tier 2, the outer ring (hud.js
    // spec.upper), is the kinds that DO something. File (10-21, owner: "add a
    // File spoke … like the second row of the main center menu … larger and
    // easier to read") made the rings five and five, and the wheel draws its
    // items larger (itemSize on the noteadd spec). With no room for two rings
    // the engine folds them into one.
    window.LL_NOTE_ITEM_TYPES = [
        { key: 'text',     label: 'Text',    icon: 'll-i-compose',  tier: 1 },
        { key: 'photo',    label: 'Photo',   icon: 'll-i-browse',   tier: 1 },
        { key: 'audio',    label: 'Audio',   icon: 'll-i-messages', tier: 1,
          available: function () { return typeof MediaRecorder !== 'undefined'; },
          why: 'This browser cannot record audio' },
        // Any file: a document (pdf, docx, xlsx, zip…) or a photo, video or
        // recording already on the device. Each lands as its own kind.
        { key: 'file',     label: 'File',    icon: 'll-i-copy',     tier: 1 },
        { key: 'link',     label: 'Link',    icon: 'll-i-share',    tier: 1 },
        { key: 'event',    label: 'Event',   icon: 'll-i-planner',  tier: 2 },
        // A bookable service (10-19): one item per service, stored on
        // NoteBookingSlotType like every booking reads it. The key is not
        // 'booking' — that is the ⚙ panel's (_NF_GROUPS).
        { key: 'service',  label: 'Booking', icon: 'll-i-booking',  tier: 2 },
        { key: 'poll',     label: 'Poll',    icon: 'll-i-lists',    tier: 2 },
        { key: 'question', label: 'Ask',     icon: 'll-i-feedback', tier: 2 },
        // A form (10-21): many questions, each reader's answers to its owners.
        // Stored as media_type 'survey' (m.form is the template flag).
        { key: 'survey',   label: 'Form',    icon: 'll-i-vote',     tier: 2 },
        // Something you can open — a note, line, list, group, pool, game,
        // quest, template or search panel — kept here as a live card
        // (object-items.js; leelamaps.py _object_cards).
        { key: 'object',   label: 'Object',  icon: 'll-i-bookmark', tier: 2 }
        // Two kinds keep their door without a spoke:
        //  - Folder: somewhere to put items, not an item, so it lives in the
        //    ⚙ menu (_NF_GROUPS); _nfOpenItem('folder') still answers.
        //  - Camera (owner, 10-01): on a phone, Photo's picker (#mediaFileInput,
        //    no capture attribute) already offers "Take photo";
        //    _nfOpenItem('camera') and _KIND.camera still work.
    ];
    var _INLINE = { text: 1, link: 1, poll: 1, question: 1, event: 1, object: 1, service: 1, survey: 1 };
    // One table for how a kind names itself, wherever it is named: the pending
    // tile in the strip and the open editor's header read the same two fields.
    var _KIND = {
        text:     { icon: '📝', word: 'Text' },
        link:     { icon: '🔗', word: 'Link' },
        poll:     { icon: '📊', word: 'Poll' },
        question: { icon: '❓', word: 'Question' },
        object:   { icon: '🧩', word: 'Object' },
        photo:    { icon: '📷', word: 'Photo' },
        file:     { icon: '📎', word: 'File' },
        camera:   { icon: '📸', word: 'Camera' },
        audio:    { icon: '🎤', word: 'Audio' },
        event:    { icon: '📅', word: 'Event' },
        service:  { icon: '🛎️', word: 'Booking' },
        survey:   { icon: '📋', word: 'Form' }
    };
    function _kindLabel(t) { var k = _KIND[t]; return k ? (k.icon + ' ' + k.word) : ''; }

    // ── An event is an item too ─────────────────────────────────────────────
    // It is SHOWN as one — a tile in the strip, a card to enter it in, ＋ for
    // another — but it is not stored as one. RSVPs, tickets, the day plan, the
    // feed imports and the map's urgency ring all read NoteEvent rows; a
    // NoteMedia item with free-form specs is the older, unvalidated shape of
    // this same idea, and it is the one being retired. So the card holds the
    // multi-event editor's own markup (#noteEventFields, moved, never rebuilt)
    // narrowed to one event, and the save path is the one it always had:
    // _readEventFields, which obeys #noteEventEnabled.
    function _nfEvtList() { return window._evtGetEvents ? window._evtGetEvents() : []; }
    // The same test _readEventFields applies before it sends an event.
    function _nfEvtFilled(e) { return !!(e && (e.title || e.event_date || e.description)); }
    function _nfEvtOn() { var c = document.getElementById('noteEventEnabled'); return !!(c && c.checked); }
    function _nfEvtSetOn(on) {
        var c = document.getElementById('noteEventEnabled');
        if (!c || c.checked === !!on) return;
        c.checked = !!on;
        if (window._updateEventUI) window._updateEventUI();
        if (window._nmUpdateTimeBadge) window._nmUpdateTimeBadge();
    }
    // The events this note will save.
    function _nfEvtKept() { return _nfEvtOn() ? _nfEvtList().filter(_nfEvtFilled) : []; }
    // Server dicts carry the same title/description/event_date keys.
    function _nfEventsText(evs) {
        return (evs || []).filter(_nfEvtFilled).map(function (e) {
            var t = String(e.title || '').trim(), d = String(e.description || '').trim();
            return (t && d) ? t + '\n\n' + d : (t || d || ('Event · ' + (e.event_date || '')));
        }).join('\n\n').slice(0, 20000);
    }

    // Which event the card opens on: the one a tile asked for, else a new one.
    function _nfEvtPick() {
        var d = window._nfDraft;
        var want = d.eventWant;
        d.eventWant = null;
        var list = _nfEvtList();
        if (typeof want === 'number' && list[want]) { d.eventIdx = want; return; }
        // Off means whatever the editor holds is not part of this note — the
        // toggle is what the save obeys — so a first event starts clean.
        if (!_nfEvtOn()) {
            if (window._evtReset) window._evtReset();
            _nfEvtSetOn(true);
            d.eventIdx = 0;
            return;
        }
        var last = list.length - 1;
        if (last >= 0 && !_nfEvtFilled(list[last])) { d.eventIdx = last; return; }
        if (window._evtAddEvent) window._evtAddEvent();   // carries the last one's times + venue
        d.eventIdx = _nfEvtList().length - 1;
    }
    // The editor renders every event as a card; inside the library card only
    // the open one shows. Everywhere else — the legacy form's Time panel — all.
    function _nfEvtFocus() {
        var d = window._nfDraft || {};
        var i = (window._nfLibOn() && d.type === 'event' && d.eventIdx >= 0) ? d.eventIdx : -1;
        document.querySelectorAll('#evtCardList > .evt-card').forEach(function (c, k) {
            c.classList.toggle('nf-evt-off', i >= 0 && k !== i);
        });
    }
    function _nfEvtShow() {
        _nfEvtSetOn(true);
        var f = document.getElementById('noteEventFields');
        if (f) f.style.display = 'block';
        _nfEvtFocus();
        window._nfRenderEventTiles();
        _nfCardReveal();
        var c = document.querySelectorAll('#evtCardList > .evt-card')[window._nfDraft.eventIdx];
        var t = c && c.querySelector('.evt-card-title-in');
        if (t && !t.value) setTimeout(function () { try { t.focus(); } catch (e) {} }, 40);
    }
    // Putting the card away. There is no row to write — the events go with the
    // note's own save — so committing is deciding whether this one is kept: an
    // event with nothing in it is dropped, and the last one dropped turns the
    // note's events off rather than leaving an empty one switched on.
    function _nfEvtCommit() {
        var d = window._nfDraft, i = d.eventIdx;
        d.eventIdx = -1;
        var list = _nfEvtList();
        var e = (typeof i === 'number' && i >= 0) ? list[i] : null;
        var kept = _nfEvtFilled(e);
        if (e && !kept) {
            if (list.length > 1) window._evtRemoveEvent(i);
            else { window._evtReset(); _nfEvtSetOn(false); }
        }
        _nfEvtFocus();
        window._nfRenderEventTiles();
        return kept;
    }
    window._nfAfterEvtRender = function () {
        _nfEvtFocus();
        window._nfRenderEventTiles();
        // The late half of _nfOnOpen's guard: an edited note that was not in
        // noteById had its events arrive after the form opened, so the words
        // it seeded a passage from are only now recognisable as theirs.
        var d = window._nfDraft || {};
        var ta = document.getElementById('noteText');
        if (d.type === 'text' && d.seededFromVirtual && ta && (ta.value || '').trim() &&
            (ta.value || '').trim() === _nfEventsText(_nfEvtKept())) {
            ta.value = '';
            d.seededFromVirtual = false;
            _hideEditors();
            window._nfHidePending();
            d.type = null;
            window._nfPaintOpenHead();
            window._nfRenderEventTiles();
        }
    };

    // A tile asks for its own event. Indices can shift under the commit (an
    // empty event being put away is removed), so the event is followed by
    // identity, not by number.
    window._nfOpenEvent = async function (i) {
        var d = window._nfDraft;
        if (d.type === 'event' && d.eventIdx === i) return;
        var target = _nfEvtList()[i];
        try { await window._nfCommitDraft(); } catch (e) {}
        var idx = _nfEvtList().indexOf(target);
        if (idx < 0) return;
        window._nfDraft.eventWant = idx;
        window._nfOpenItem('event');
    };
    function _nfEvtRemove(i) {
        var d = window._nfDraft, list = _nfEvtList();
        var open = (d.type === 'event' && d.eventIdx >= 0) ? list[d.eventIdx] : null;
        if (list.length > 1) window._evtRemoveEvent(i);
        else { window._evtReset(); _nfEvtSetOn(false); }
        if (open) d.eventIdx = _nfEvtList().indexOf(open);
        _nfEvtFocus();
        window._nfRenderEventTiles();
    }

    function _nfEvtWhen(e) {
        if (!e.event_date) return 'No date yet';
        var s = e.event_date;
        try { s = new Date(e.event_date + 'T00:00:00').toLocaleDateString(window._llLocale || undefined,
                  { weekday: 'short', month: 'short', day: 'numeric' }); } catch (x) {}
        var m = /^(\d{1,2}):(\d{2})/.exec(e.start_time || '');
        if (m) {
            var h = parseInt(m[1], 10);
            s += ' · ' + (h % 12 || 12) + (m[2] !== '00' ? ':' + m[2] : '') + (h < 12 ? 'am' : 'pm');
        }
        return s;
    }
    function _nfEvtTile(e, i) {
        var t = document.createElement('div');
        t.className = 'nf-evt-tile';
        t.dataset.evtIdx = String(i);
        t.setAttribute('role', 'button');
        t.tabIndex = 0;
        var name = String(e.title || '').trim() || String(e.description || '').trim().split('\n')[0] || 'Event';
        t.title = name;
        if (e.media_url) {
            var img = document.createElement('img');
            img.className = 'nf-evt-pic'; img.alt = ''; img.src = e.media_url;
            t.appendChild(img);
        } else {
            var ic = document.createElement('span');
            ic.className = 'nf-evt-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = '📅';
            t.appendChild(ic);
        }
        var w = document.createElement('span'); w.className = 'nf-evt-when'; w.textContent = _nfEvtWhen(e);
        var n = document.createElement('span'); n.className = 'nf-evt-name'; n.textContent = name;
        var x = document.createElement('button');
        x.type = 'button'; x.className = 'nf-evt-x'; x.textContent = '✕';
        x.setAttribute('aria-label', 'Remove this event');
        t.appendChild(w); t.appendChild(n); t.appendChild(x);
        // Two taps to remove: the ✕ is small and sits on a tile whose whole
        // face is the other tap, and an event can carry RSVPs.
        x.addEventListener('click', function (ev) {
            ev.preventDefault(); ev.stopPropagation();
            if (!x.dataset.arm) {
                x.dataset.arm = '1'; x.textContent = 'Remove?';
                setTimeout(function () { delete x.dataset.arm; x.textContent = '✕'; }, 2500);
                return;
            }
            _nfEvtRemove(i);
        });
        var go = function (ev) { ev.preventDefault(); window._nfOpenEvent(i); };
        t.addEventListener('click', go);
        t.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
        return t;
    }
    // The strip shows every event the note will save, except the one the card
    // is holding — the card IS that event while it is open.
    window._nfRenderEventTiles = function () {
        var strip = document.getElementById('mediaPreviewStrip');
        if (!strip) return;
        strip.querySelectorAll(':scope > .nf-evt-tile').forEach(function (t) { t.remove(); });
        if (window._nfLibOn() && _nfEvtOn()) {
            var d = window._nfDraft || {};
            var card = document.getElementById('nfEmptyItem');
            var held = (d.type === 'event' && card && card.dataset.open && card.style.display !== 'none')
                       ? d.eventIdx : -1;
            var at = (card && card.parentNode === strip) ? card : document.getElementById('mediaAddBtns');
            if (at && at.parentNode !== strip) at = null;
            _nfEvtList().forEach(function (e, i) {
                if (i === held || !_nfEvtFilled(e)) return;
                strip.insertBefore(_nfEvtTile(e, i), at);
            });
        }
        _nfStripEmpty(strip);
    };
    // updateMediaCountLabel is script-scoped, so the empty look is kept here
    // by the same rule it uses (index.html counts these tiles too).
    function _nfStripEmpty(strip) {
        strip.classList.toggle('strip-empty', !strip.querySelector(
            ':scope > .media-preview-item, :scope > .media-folder-tile, :scope > .nf-evt-tile, :scope > .nf-bk-tile, :scope > .nf-thing-slot'));
    }

    // ── A bookable service is an item too (10-19) ──────────────────────────
    // The same shape as an event: shown as an item — a tile in the strip, a
    // card to fill in, ＋ → Booking for another — and kept where it always
    // was, in the Booking draft (static/booking.js), which rides on the note's
    // own save as body.booking. The server gives each service its library row.
    // The card holds ONE booking item of that draft — its name and its
    // options, "Massage": 30 / 60 / 90 min (11-30); ⚙ → Booking keeps the
    // note-wide settings (on/off, approval, start times).
    var _BK = function () { return window.llBooking || null; };
    function _nfBkList() { return _BK() ? _BK().formServices() : []; }
    // The test payload() applies: an unnamed service is never sent.
    function _nfBkFilled(s) { return !!(s && String(s.title || '').trim()); }
    function _nfBkKept() { return _nfBkList().filter(_nfBkFilled); }
    function _nfBkItems() { return _BK() ? _BK().formItems() : []; }
    // An item the note will save: one with a named option.
    function _nfBkItemKept(key) { return _BK() ? _BK().formItemOptions(key).some(_nfBkFilled) : false; }
    // Which item the card opens on: the one a tile asked for, else the empty
    // one still waiting, else a new one.
    function _nfBkPick() {
        var d = window._nfDraft;
        var want = d.serviceWant;
        d.serviceWant = null;
        if (want && _BK() && _BK().formItem(want)) { d.serviceItem = want; return; }
        var items = _nfBkItems(), last = items[items.length - 1];
        if (last && _BK() && !_BK().formItemFilled(last.key)) { d.serviceItem = last.key; return; }
        d.serviceItem = _BK() ? _BK().formAddItem() : null;
    }
    function _nfBkShow() {
        var m = document.getElementById('bkItemMount');
        if (m) {
            m.style.display = 'block';
            if (_BK()) _BK().renderItemCard(m, window._nfDraft.serviceItem);
        }
        window._nfRenderBookingTiles();
        _nfCardReveal();
    }
    // Putting the card away: an item no one named is dropped (and the last
    // one dropped switches bookings off); unlabelled options go; the rest
    // stays for the note's save.
    function _nfBkCommit() {
        var d = window._nfDraft, key = d.serviceItem;
        d.serviceItem = null;
        var kept = false;
        if (key && _BK() && _BK().formItem(key)) {
            if (!_BK().formItemFilled(key)) _BK().formRemoveItem(key);
            else { _BK().formTidyItem(key); kept = _nfBkItemKept(key); }
        } else if (_BK()) _BK().formRefresh();
        var m = document.getElementById('bkItemMount');
        if (m) m.style.display = 'none';
        window._nfRenderBookingTiles();
        return kept;
    }
    // A tile, the ⚙ panel's "＋ Add a service", or "Take bookings" switched
    // on with nothing to book: open the card on item `key` (-1 / null: a new
    // one). A number is a service's index, opening the item it is part of.
    window._nfOpenService = async function (key) {
        var d = window._nfDraft;
        if (typeof key === 'number') {
            var sv = key >= 0 ? _nfBkList()[key] : null;
            key = sv ? sv.item : null;
        }
        if (key && d.type === 'service' && d.serviceItem === key) return;
        if (document.body.classList.contains('nf-panel-up') && window._nfCloseSettings) window._nfCloseSettings();
        try { await window._nfCommitDraft(); } catch (e) {}
        if (key && !(_BK() && _BK().formItem(key))) return;
        window._nfDraft.serviceWant = key || null;
        window._nfOpenItem('service');
    };
    function _nfBkRemove(key) {
        var d = window._nfDraft;
        if (_BK()) _BK().formRemoveItem(key);
        if (d.type === 'service' && d.serviceItem) {
            var m = document.getElementById('bkItemMount');
            if (m && _BK()) _BK().renderItemCard(m, d.serviceItem);
        }
        window._nfRenderBookingTiles();
    }
    function _nfBkTile(it) {
        var key = it.key;
        var t = document.createElement('div');
        t.className = 'nf-bk-tile';
        t.dataset.bkItem = key;
        t.setAttribute('role', 'button');
        t.tabIndex = 0;
        var name = _BK() ? _BK().formItemName(key) : '';
        t.title = name;
        var ic = document.createElement('span');
        ic.className = 'nf-evt-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = '🛎️';
        var w = document.createElement('span'); w.className = 'nf-evt-when';
        w.textContent = _BK() ? _BK().itemLine(key) : '';
        var n = document.createElement('span'); n.className = 'nf-evt-name'; n.textContent = name;
        var x = document.createElement('button');
        x.type = 'button'; x.className = 'nf-evt-x'; x.textContent = '✕';
        x.setAttribute('aria-label', 'Remove this booking');
        t.appendChild(ic); t.appendChild(w); t.appendChild(n); t.appendChild(x);
        if (it.cover && window._nfTileCover) try { window._nfTileCover(t, it.cover); } catch (e) {}
        // Two taps to remove, as an event: a service can carry bookings.
        x.addEventListener('click', function (ev) {
            ev.preventDefault(); ev.stopPropagation();
            if (!x.dataset.arm) {
                x.dataset.arm = '1'; x.textContent = 'Remove?';
                setTimeout(function () { delete x.dataset.arm; x.textContent = '✕'; }, 2500);
                return;
            }
            _nfBkRemove(key);
        });
        var go = function (ev) { ev.preventDefault(); window._nfOpenService(key); };
        t.addEventListener('click', go);
        t.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
        return t;
    }
    // Every booking item the note will save, except the one the card holds.
    window._nfRenderBookingTiles = function () {
        var strip = document.getElementById('mediaPreviewStrip');
        if (!strip) return;
        strip.querySelectorAll(':scope > .nf-bk-tile').forEach(function (t) { t.remove(); });
        if (window._nfLibOn()) {
            var d = window._nfDraft || {};
            var card = document.getElementById('nfEmptyItem');
            var held = (d.type === 'service' && card && card.dataset.open && card.style.display !== 'none')
                       ? d.serviceItem : null;
            var at = (card && card.parentNode === strip) ? card : document.getElementById('mediaAddBtns');
            if (at && at.parentNode !== strip) at = null;
            _nfBkItems().forEach(function (it) {
                if (it.key === held || !_nfBkItemKept(it.key)) return;
                strip.insertBefore(_nfBkTile(it), at);
            });
        }
        _nfStripEmpty(strip);
    };
    window._nfAfterBkChange = function () { window._nfRenderBookingTiles(); };

    // ── An object a template asks about (10-02) ────────────────────────────
    // A template can carry an object without its answers — "a handpan" — so
    // using it puts an unanswered card for that object in the library: a
    // dashed tile that opens the Things form on that object. It is a slot,
    // not a row (no row is written until an item has content): answer it and
    // it becomes a thing; leave it and the note saves without it, the way an
    // unanswered template field is never saved.
    window._nfThingSlots = [];          // [{concept_id, label, emoji}]
    var _nfSlotHeld = -1;               // the slot the open card is answering
    window._nfSeedThingSlots = function (items, openFirst) {
        // The preference, not body.nm-lib: a template's extras can land before
        // the form has opened as a library (a busy phone runs the FAB path's
        // 120ms timer first), and a slot dropped then was an object lost.
        if (!window._nfEnabled() || !Array.isArray(items)) return;
        var before = window._nfThingSlots.length;
        items.forEach(function (it) {
            if (!it || it.type !== 'object' || !it.concept_id) return;
            window._nfThingSlots.push({ concept_id: parseInt(it.concept_id, 10),
                                        label: it.label || 'Object', emoji: it.emoji || '🧩' });
        });
        window._nfRenderThingSlots();
        // A template that brought no words is about the object: open it.
        // One that brought words leaves the passage open (opening the slot
        // would commit those words as an item before they were read).
        // Not open yet: _nfOnOpen opens the first slot itself when it comes.
        if (openFirst && window._nfLibOn() && window._nfThingSlots.length > before) window._nfOpenThingSlot(before);
    };
    window._nfOpenThingSlot = function (i) {
        var sl = window._nfThingSlots[i];
        if (!sl) return;
        // Held only once the card is open: opening commits the draft that was
        // open first, and that close repaints the slots and forgets any hold.
        Promise.resolve(window._nfOpenItem('object', { kind: 'thing', thing: sl.concept_id }))
            .then(function () { _nfSlotHeld = window._nfThingSlots.indexOf(sl); window._nfRenderThingSlots(); });
    };
    // A thing was added: the slot it answered is spent. The held slot first,
    // else the first one asking about the same object.
    window._nfThingSlotDone = function (conceptId) {
        var s0 = window._nfThingSlots, i = -1;
        if (_nfSlotHeld >= 0 && s0[_nfSlotHeld] && s0[_nfSlotHeld].concept_id === conceptId) i = _nfSlotHeld;
        if (i < 0) for (var k = 0; k < s0.length; k++) if (s0[k].concept_id === conceptId) { i = k; break; }
        if (i >= 0) s0.splice(i, 1);
        _nfSlotHeld = -1;
        window._nfRenderThingSlots();
    };
    window._nfRenderThingSlots = function () {
        var strip = document.getElementById('mediaPreviewStrip');
        if (!strip) return;
        strip.querySelectorAll(':scope > .nf-thing-slot').forEach(function (t) { t.remove(); });
        var d = window._nfDraft || {};
        var card = document.getElementById('nfEmptyItem');
        var cardOpen = d.type === 'object' && card && card.dataset.open && card.style.display !== 'none';
        if (!cardOpen) _nfSlotHeld = -1;
        if (window._nfLibOn()) {
            var at = (card && card.parentNode === strip) ? card : document.getElementById('mediaAddBtns');
            if (at && at.parentNode !== strip) at = null;
            window._nfThingSlots.forEach(function (sl, i) {
                if (i === _nfSlotHeld) return;
                var t = document.createElement('div');
                t.className = 'nf-thing-slot';
                t.setAttribute('role', 'button'); t.tabIndex = 0;
                t.title = sl.label + ': tap to answer';
                var ic = document.createElement('span'); ic.className = 'nf-slot-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = sl.emoji;
                var n = document.createElement('span'); n.className = 'nf-slot-name'; n.textContent = sl.label;
                var h = document.createElement('span'); h.className = 'nf-slot-hint'; h.textContent = 'to fill in';
                var x = document.createElement('button'); x.type = 'button'; x.className = 'nf-evt-x'; x.textContent = '✕';
                x.setAttribute('aria-label', 'Leave this out');
                x.addEventListener('click', function (ev) {
                    ev.preventDefault(); ev.stopPropagation();
                    window._nfThingSlots.splice(i, 1); window._nfRenderThingSlots();
                });
                t.appendChild(ic); t.appendChild(n); t.appendChild(h); t.appendChild(x);
                var go = function (ev) { ev.preventDefault(); window._nfOpenThingSlot(i); };
                t.addEventListener('click', go);
                t.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
                strip.insertBefore(t, at);
            });
            var held = (d.type === 'text' && card && card.dataset.open && card.style.display !== 'none') ? d.tplSlot : null;
            window._nfTplSlots.forEach(function (sl, i) {
                if (sl === held) return;
                strip.insertBefore(_nfTplTile(sl, i), at);
            });
        }
        _nfStripEmpty(strip);
    };

    // ── A template's items, laid out as slots (templates plan 4d) ──────────
    // Applying a template in the library used to paste its whole text into
    // one passage. Now its items arrive as tiles beside what is already there:
    //   - a FIELD is a dashed "to fill in" tile. Tapped, it opens a passage
    //     titled with the field; it becomes a row only once it has an answer,
    //     and a field left unanswered is dropped at Save (after a warning).
    //   - a POLL, a QUESTION, or opening words that could not go into the open
    //     passage are complete as they are: kept at Save, or written now and
    //     opened for editing when tapped.
    //   - the opening words go straight into the open passage when it is empty.
    // The tile is an object slot's (nf-thing-slot + nf-tpl-slot), so the strip,
    // its empty look and the ＋ placement treat them alike. Nothing is written
    // to the server until an item has content.
    window._nfTplSlots = [];   // [{kind:'field'|'lead'|'poll'|'question', title, body, hint, specs, idx}]
    window._nfTplDone = [];    // [{idx, mid}] the rows they became, for template order at Save
    window._nfTplSeq = 0;      // template order continues across combined templates
    var _TPL_IC = { field: '✏️', lead: '📝', poll: '📊', question: '❓', event: '📅' };
    function _nfTplTile(sl, i) {
        var t = document.createElement('div');
        t.className = 'nf-thing-slot nf-tpl-slot';
        t.dataset.kind = sl.kind;
        t.dataset.idx = sl.idx;
        t.setAttribute('role', 'button'); t.tabIndex = 0;
        var name = sl.title || (sl.kind === 'lead' ? 'Opening words' : sl.kind === 'event' ? 'Event'
                   : _KIND[sl.kind] ? _KIND[sl.kind].word : 'Item');
        t.title = name + (sl.kind === 'field' ? ': tap to answer' : sl.kind === 'event' ? ': tap to pick a date'
                          : ': kept as it is, tap to edit');
        var ic = document.createElement('span'); ic.className = 'nf-slot-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = _TPL_IC[sl.kind] || '📝';
        var n = document.createElement('span'); n.className = 'nf-slot-name'; n.textContent = name;
        var h = document.createElement('span'); h.className = 'nf-slot-hint';
        h.textContent = sl.kind === 'field' ? 'to fill in' : sl.kind === 'event' ? 'pick a date' : 'kept · tap to edit';
        var x = document.createElement('button'); x.type = 'button'; x.className = 'nf-evt-x'; x.textContent = '✕';
        x.setAttribute('aria-label', 'Leave this out');
        x.addEventListener('click', function (ev) {
            ev.preventDefault(); ev.stopPropagation();
            var k = window._nfTplSlots.indexOf(sl);
            if (k >= 0) window._nfTplSlots.splice(k, 1);
            window._nfRenderThingSlots();
        });
        t.appendChild(ic); t.appendChild(n); t.appendChild(h); t.appendChild(x);
        var go = function (ev) { ev.preventDefault(); window._nfOpenTplSlot(window._nfTplSlots.indexOf(sl)); };
        t.addEventListener('click', go);
        t.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
        return t;
    }
    function _tplKey(x) { return window.TplItems ? window.TplItems.key(x) : String(x || '').trim().toLowerCase(); }
    // Lay a template's items out. Returns how many slots it added.
    window._nfTplLayout = function (items) {
        if (!Array.isArray(items) || !window._nfEnabled()) return 0;
        var base = window._nfTplSeq, before = window._nfTplSlots.length;
        var have = {};
        window._nfTplSlots.forEach(function (s) { if (s.kind === 'field') have[_tplKey(s.title)] = 1; });
        window._nfTplDone.forEach(function (x) { if (x.key) have[x.key] = 1; });   // answered already
        items.forEach(function (it, k) {
            if (!it) return;
            var type = it.type || 'text', idx = base + k;
            if (type === 'text' && it.field) {
                var ky = _tplKey(it.title);
                if (!it.title || have[ky]) return;          // a shared field is asked once
                have[ky] = 1;
                window._nfTplSlots.push({ kind: 'field', title: it.title, hint: it.hint || '', idx: idx });
            } else if (type === 'text') {
                if (!(it.title || it.body)) return;
                window._nfTplSlots.push({ kind: 'lead', title: it.title || '', body: it.body || '', idx: idx });
            } else if (type === 'poll' || type === 'question') {
                window._nfTplSlots.push({ kind: type, title: it.title || '', specs: it.specs || {}, idx: idx });
            }
            // objects: _nfSeedThingSlots (the template's extras) lays those out.
        });
        window._nfTplSeq = base + items.length;
        // The template is seen whole, as a row of tiles to tap through: an
        // empty card the form opened by itself steps aside (an open card fills
        // a phone's strip, and tiles left of it are scrolled out of sight).
        var d = window._nfDraft || {};
        var f = window._nfTextFields();
        if (window._nfTplSlots.length > before && d.type === 'text' && !d.editingId && !d.tplSlot
            && !((f.body && f.body.value) || '').trim() && !((f.title && f.title.value) || '').trim()
) {
            // The card's own ✕, without the commit (there is nothing in it).
            try { _hideEditors(); window._nfHidePending && window._nfHidePending(); } catch (e) {}
            window._nfDraft.type = null;
            if (window._nfPaintOpenHead) window._nfPaintOpenHead();
        }
        window._nfRenderThingSlots();
        _nfTplReveal();
        return window._nfTplSlots.length - before;
    };
    // Bring the template's first tile into view.
    function _nfTplReveal() {
        var strip = document.getElementById('mediaPreviewStrip');
        var first = strip && strip.querySelector(':scope > .nf-tpl-slot');
        if (!first) return;
        var x = first.offsetLeft - 8;
        setTimeout(function () { try { strip.scrollLeft = Math.max(0, x); } catch (e) {} }, 60);
    }
    // A template's events (relative to a date) as one "📅 Pick a date" slot.
    // Tapped, it asks for the date they hang from, as applying used to straight
    // away; the events join the note's own (the library's event tiles). Never
    // dated, they are not part of the note.
    window._nfTplEventSlot = function (events) {
        if (!Array.isArray(events) || !events.length || !window._nfEnabled()) return false;
        var n = events.length;
        window._nfTplSlots.push({ kind: 'event', events: events, idx: window._nfTplSeq++,
                                  title: n === 1 ? (events[0].title || 'Event') : n + ' events' });
        window._nfRenderThingSlots();
        _nfTplReveal();
        return true;
    };
    // Date an event slot: its events, resolved from `start`, join the note's.
    function _nfTplEventApply(sl, start) {
        if (!start || !window._resolveTemplateEvents) return;
        var k = window._nfTplSlots.indexOf(sl);
        if (k < 0) return;
        window._nfTplSlots.splice(k, 1);
        var resolved = window._resolveTemplateEvents(sl.events, start);
        var tg = document.getElementById('noteEventEnabled');
        if (tg && !tg.checked) { tg.checked = true; if (window._updateEventUI) window._updateEventUI(); }
        var had = (window._evtGetEvents ? window._evtGetEvents() : []).filter(function (e) { return e && (e.title || e.event_date); });
        if (window._evtSetEvents) window._evtSetEvents(had.concat(resolved));
        if (window._nmUpdateTimeBadge) window._nmUpdateTimeBadge();
        if (window._nfRenderEventTiles) window._nfRenderEventTiles();
        window._nfRenderThingSlots();
    }
    function _nfTplEventOpen(sl) {
        var d = new Date();
        var today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        if (!window._showTplApplyDatePicker || !window._resolveTemplateEvents) return;
        window._showTplApplyDatePicker(sl.events.length, today, function (start) { _nfTplEventApply(sl, start); });
    }
    // A door that already knows the day (the planner's, phase 5) dates every
    // event slot at once — no picker.
    window._nfTplDateEvents = function (start) {
        (window._nfTplSlots || []).filter(function (s) { return s.kind === 'event'; }).slice()
            .forEach(function (s) { _nfTplEventApply(s, start); });
    };
    // Put a template row where its slot stood: before the first tile (slot or
    // row) that comes later in the template.
    function _nfTplPlace(mid, idx) {
        setTimeout(function () {
            var strip = document.getElementById('mediaPreviewStrip');
            var el = strip && strip.querySelector(':scope > .media-preview-item[data-media-id="' + mid + '"]');
            if (!el) return;
            var doneIdx = {};
            window._nfTplDone.forEach(function (x) { doneIdx[x.mid] = x.idx; });
            var later = null;
            Array.prototype.some.call(strip.children, function (c) {
                if (c === el) return false;
                var i2 = (c.classList && c.classList.contains('nf-tpl-slot')) ? parseInt(c.dataset.idx, 10)
                       : (c.dataset && c.dataset.mediaId != null ? doneIdx[parseInt(c.dataset.mediaId, 10)] : undefined);
                if (i2 != null && i2 > idx) { later = c; return true; }
                return false;
            });
            if (later && later !== el.nextSibling) strip.insertBefore(el, later);
        }, 0);
    }
    window._nfOpenTplSlot = async function (i) {
        var sl = window._nfTplSlots[i];
        if (!sl) return;
        if (sl.kind === 'event') { _nfTplEventOpen(sl); return; }
        if (sl.kind !== 'field') {
            var mid = await _nfTplWrite(sl);
            if (mid && window._editBlock) window._editBlock(mid);
            return;
        }
        await window._nfOpenItem('text');
        var f = window._nfTextFields();
        if (f.title) f.title.value = sl.title;
        if (f.body) {
            f.body.value = '';
            if (f.body.dataset.nfPh == null) f.body.dataset.nfPh = f.body.placeholder || '';
            f.body.placeholder = sl.hint || ('Your answer: ' + sl.title);
            setTimeout(function () { try { f.body.focus(); } catch (e) {} }, 40);
        }
        window._nfDraft.tplSlot = sl;
        window._nfRenderThingSlots();
    };
    // A kept slot written as a row now; returns its media id.
    async function _nfTplWrite(sl) {
        try { await window._nfCommitDraft(); } catch (e) {}
        window._editingBlockId = null;
        var k = window._nfTplSlots.indexOf(sl);
        if (k < 0) return null;
        window._nfTplSlots.splice(k, 1);
        var payload = sl.kind === 'lead'
            ? { media_type: 'text', title: sl.title || '', specs: { body: sl.body || '' } }
            : { media_type: sl.kind, title: sl.title || '', specs: sl.specs || {} };
        var mid = null;
        try {
            var m = window._llCreateBlock ? await window._llCreateBlock(payload) : null;
            if (m && m.id) { mid = m.id; window._nfTplDone.push({ idx: sl.idx, mid: m.id }); }
        } catch (e) {
            window._nfTplSlots.splice(Math.min(k, window._nfTplSlots.length), 0, sl);   // kept, to try again
            if (window.showToast) window.showToast(e.message || 'Could not add that');
        }
        window._nfRenderThingSlots();
        return mid;
    }
    // At Save: the kept slots become rows, and the template's rows stand in
    // the template's order (answered fields land where they were asked, not
    // in the order they were answered). Unanswered fields stay as slots for
    // the warning and are not saved.
    window._nfCommitSlots = async function () {
        // Fields need answers and events need a date: neither is kept unasked.
        var keep = window._nfTplSlots.filter(function (s) { return s.kind !== 'field' && s.kind !== 'event'; });
        for (var i = 0; i < keep.length; i++) await _nfTplWrite(keep[i]);
        var done = window._nfTplDone;
        if (done.length < 2) return;
        var strip = document.getElementById('mediaPreviewStrip');
        if (!strip) return;
        var idxOf = {};
        done.forEach(function (x) { idxOf[x.mid] = x.idx; });
        var tiles = Array.prototype.filter.call(strip.querySelectorAll(':scope > .media-preview-item[data-media-id]'),
            function (el) { return idxOf[parseInt(el.dataset.mediaId, 10)] != null; });
        var want = tiles.slice().sort(function (a, b) {
            return idxOf[parseInt(a.dataset.mediaId, 10)] - idxOf[parseInt(b.dataset.mediaId, 10)];
        });
        if (want.every(function (el, k) { return el === tiles[k]; })) return;
        var marks = tiles.map(function (el) { var m = document.createComment('tpl'); strip.insertBefore(m, el); return m; });
        want.forEach(function (el, k) { strip.insertBefore(el, marks[k]); });
        marks.forEach(function (m) { m.remove(); });
        if (window._saveMediaOrder) { try { await window._saveMediaOrder(); } catch (e) {} }
    };
    window._tplUnfilledNow = function () {
        return window._nfTplSlots.filter(function (s) { return s.kind === 'field'; }).map(function (s) { return s.title; });
    };
    // The applied template's field keys — what turns an answered field into
    // 'Title: answer' in the note's text (_nfComposeText). Editing a stamped
    // note with no template applied: the note's own fields.
    window._tplFieldKeysNow = function () {
        var ks = new Set();
        var st = window._tplStack;
        var items = st && (Array.isArray(st.items) && st.items.length ? st.items
                    : (window.TplItems && st.text ? window.TplItems.fromText(st.text) : null));
        if (items) {
            items.forEach(function (it) { if (it && (it.type || 'text') === 'text' && it.field && it.title) ks.add(_tplKey(it.title)); });
        } else if (window._currentEditNoteId && window.noteById) {
            var n = window.noteById.get(window._currentEditNoteId);
            ((n && n.template_fields) || []).forEach(function (l) { ks.add(_tplKey(l)); });
        }
        return ks.size ? ks : null;
    };
    // What "Save as template" keeps, in strip order (templates plan 4d): a
    // passage titled with one of the applied template's fields is that field
    // again (its answer is not part of the template); any other passage is
    // opening words, kept whole; polls and questions keep their specs; things
    // keep their object; slots go in as they are. The open passage counts.
    window._nfSnapshotItems = function () {
        var keys = window._tplFieldKeysNow ? window._tplFieldKeysNow() : null;
        var hints = {};
        (window._tplItemsNow && window._tplItemsNow() || []).forEach(function (it) {
            if (it && it.field && it.title) hints[_tplKey(it.title)] = it.hint || '';
        });
        var asText = function (t, b) {
            t = (t || '').trim(); b = (b || '').trim();
            if (t && keys && keys.has(_tplKey(t))) return { type: 'text', title: t, hint: hints[_tplKey(t)] || '', field: true };
            return (t || b) ? { type: 'text', title: t, body: b, field: false } : null;
        };
        var reg = window._composerMediaReg || {};
        var strip = document.getElementById('mediaPreviewStrip');
        var out = [], order = [], thingI = 0;
        if (!strip) return out;
        var doneIdx = {};
        window._nfTplDone.forEach(function (x) { doneIdx[x.mid] = x.idx; });
        Array.prototype.forEach.call(strip.children, function (c) {
            var it = null, ord = null;
            if (c.classList.contains('nf-tpl-slot')) {
                var sl = null, ix = parseInt(c.dataset.idx, 10);
                window._nfTplSlots.forEach(function (x) { if (x.idx === ix) sl = x; });
                if (!sl || sl.kind === 'event') return;            // events go in as the template's events
                ord = sl.idx;
                if (sl.kind === 'field') it = { type: 'text', title: sl.title, hint: sl.hint || '', field: true };
                else if (sl.kind === 'lead') it = { type: 'text', title: sl.title, body: sl.body, field: false };
                else it = { type: sl.kind, title: sl.title || '', specs: sl.specs || {} };
            } else if (c.classList.contains('nf-thing-slot')) {
                var ts = window._nfThingSlots[thingI++];
                if (ts) it = { type: 'object', kind: 'thing', concept_id: ts.concept_id, label: ts.label, emoji: ts.emoji };
            } else if (c.id === 'nfEmptyItem' && (window._nfDraft || {}).type === 'text') {
                var f = window._nfTextFields();
                it = asText(f.title && f.title.value, f.body && f.body.value);
                var dd = window._nfDraft;
                if (dd.tplSlot) ord = dd.tplSlot.idx; else if (dd.tplIdx != null) ord = dd.tplIdx;
            } else if (c.dataset && c.dataset.mediaId != null) {
                var m = reg[parseInt(c.dataset.mediaId, 10)];
                if (!m) return;
                if (doneIdx[m.id] != null) ord = doneIdx[m.id];
                if (m.media_type === 'text') it = asText(m.title, m.specs && m.specs.body);
                else if (m.media_type === 'poll' || m.media_type === 'question')
                    it = { type: m.media_type, title: m.title || (m.specs && m.specs.question) || '', specs: m.specs || {} };
                else if (m.media_type === 'object' && m.specs && m.specs.kind === 'thing' && m.specs.concept_id)
                    it = { type: 'object', kind: 'thing', concept_id: m.specs.concept_id, label: m.specs.label || '', emoji: m.specs.emoji || '' };
            }
            if (it) { out.push(it); order.push(ord); }
        });
        // The template's own items stand in its order, wherever the strip has
        // them (an answer being typed sits in the card, not in its slot).
        var at = [], mine = [];
        order.forEach(function (o, k) { if (o != null) { at.push(k); mine.push({ o: o, it: out[k] }); } });
        mine.sort(function (a, b) { return a.o - b.o; });
        at.forEach(function (k, j) { out[k] = mine[j].it; });
        return out;
    };
    // The items the note was written from, for the stamp at Save.
    window._tplItemsNow = function () {
        var st = window._tplStack;
        if (!st) return null;
        if (Array.isArray(st.items) && st.items.length) return st.items;
        return (window.TplItems && st.text) ? window.TplItems.fromText(st.text) : null;
    };

    // A photo, a video and a recording have no editor to open — their content
    // IS the file, and the device's own picker is where it comes from. But
    // "open the picker" is not the same as "open an item", and the form
    // conflated them: opening the form as a photo-first user fired the OS
    // picker before the card had finished sliding up.
    //
    // So a file kind gets an EMPTY ITEM instead — a thing that exists in the
    // library before it has a file, and whose tap is the picker. The picker
    // then fires on a gesture that asked for it, and never on one that didn't.
    var _FILE_KINDS = {
        photo:  { open: function () { _clickInput('mediaFileInput'); } },
        file:   { open: function () { _clickInput('mediaDocInput'); } },
        camera: { open: function () { _clickInput('mediaCameraInput'); } },
        audio:  { open: function () { setTimeout(function () {
                      window.toggleAudioRecording && window.toggleAudioRecording(); }, 0); } }
    };
    // Always deferred a turn. The arc engine arms swallowNextClick() BEFORE
    // spec.tap() and spec.pick() run (hud.js:1731), and preventDefault on a
    // file input's click cancels the picker outright rather than merely
    // stopping the handler.
    // From the card's own tap (go() in _bindEmptyItem) nothing is armed, so
    // the click goes out synchronously, inside the tap's user activation,
    // which iOS needs before it will open a picker.
    var _clickNow = false;
    function _clickInput(id) {
        var fire = function () { var el = document.getElementById(id); if (el) el.click(); };
        if (_clickNow) fire(); else setTimeout(fire, 0);
    }
    // The input behind each file kind's card face.
    var _FILE_INPUT = { photo: 'mediaFileInput', camera: 'mediaCameraInput', file: 'mediaDocInput' };

    // iPhone (owner, 11-17): the picker opened only from some taps on the
    // face, and often not at all. Neither a scripted input.click() nor a
    // <label for> a display:none input is reliable on iOS Safari. A tap that
    // lands ON a file input always is, so the face carries a real one,
    // invisible and covering the whole dashed box. What it picks is handed
    // to the form's own input and its change handler, so the upload path is
    // the same one every other way in uses.
    function _nfFaceInput(face, srcId) {
        var ov = face.querySelector(':scope > input.nf-face-input');
        var src = srcId && document.getElementById(srcId);
        if (!src) { if (ov) ov.remove(); return; }
        if (!ov) {
            ov = document.createElement('input');
            ov.type = 'file';
            ov.className = 'nf-face-input';
            ov.setAttribute('aria-hidden', 'true');
            ov.tabIndex = -1;
            ov.addEventListener('change', function () {
                var to = document.getElementById(ov.dataset.src);
                if (!to || !ov.files || !ov.files.length) { ov.value = ''; return; }
                try { to.files = ov.files; } catch (e) { ov.value = ''; return; }
                to.dispatchEvent(new Event('change', { bubbles: true }));
                // The handler took Array.from(files) synchronously, so this is safe.
                ov.value = '';
            });
            // Traced on the owner's iPhone (11-17): every tap on the box
            // delivered touchstart and touchend to this input, still and on
            // target, but iOS made a click of barely half of them — inside a
            // modal <dialog>, nothing on the page cancelling anything. So
            // the tap itself opens the picker: a still touch that starts and
            // ends here calls click() from touchend, which iOS honours as a
            // user gesture, and the touchend is prevented so iOS's own click
            // (when it does make one) cannot open it a second time. A touch
            // that moves is a swipe of the strip, and is left alone.
            var t0 = null;
            ov.addEventListener('touchstart', function (e) {
                var p = e.touches && e.touches[0];
                t0 = (p && e.touches.length === 1) ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
            }, { passive: true });
            ov.addEventListener('touchmove', function (e) {
                var p = e.touches && e.touches[0];
                if (t0 && p && Math.hypot(p.clientX - t0.x, p.clientY - t0.y) > 10) t0 = null;
            }, { passive: true });
            ov.addEventListener('touchcancel', function () { t0 = null; }, { passive: true });
            ov.addEventListener('touchend', function (e) {
                var s = t0; t0 = null;
                var p = e.changedTouches && e.changedTouches[0];
                if (!s || !p || Date.now() - s.t > 800 ||
                    Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10) return;
                if (!e.cancelable) return;           // iOS already took it as a scroll
                e.preventDefault();
                // A native tap focuses the input; preventing the touchend
                // stops that, which left focus on the dialog's Cancel button.
                // iOS then highlighted Cancel and the first tap was spent
                // (owner, 11-17). Focus it the way the tap would have.
                try { ov.focus({ preventScroll: true }); } catch (x) { try { ov.focus(); } catch (y) {} }
                ov.click();
            }, { passive: false });
            face.appendChild(ov);
        }
        ov.dataset.src = srcId;
        ov.accept = src.accept || '';
        ov.multiple = !!src.multiple;
        if (src.hasAttribute('capture')) ov.setAttribute('capture', src.getAttribute('capture'));
        else ov.removeAttribute('capture');
    }

    // ── Taps in the media library, on iPhone ────────────────────────────────
    // The same failure as the card's face, on every control in the library:
    // inside the note's modal <dialog>, iOS turns a still tap into a click
    // only about half the time (traced 11-17: touchstart and touchend on
    // target, no movement, no click). So within #nmSecMediaBody a still,
    // short tap on a control is clicked from its touchend, and the touchend
    // is prevented so iOS's own click, when it does come, cannot double it.
    //
    // Left to the browser: anything typed into (and taps inside it), the ＋
    // and its wheel (the arc engine's own pointer gesture), the tiles' drag
    // handles, the face's file input (it has its own, above), anything marked
    // data-no-fasttap, and holds (over 500ms) and swipes (over 10px).
    (function () {
        var TAPPABLE = 'button, [role="button"], a[href], label, summary, input[type="file"], ' +
                       'input[type="checkbox"], input[type="radio"], .media-preview-item, [onclick]';
        var SKIP = 'input:not([type="file"]):not([type="checkbox"]):not([type="radio"]), textarea, select, ' +
                   '[contenteditable=""], [contenteditable="true"], .llf-anchor, .llf-opt, .llf-row, ' +
                   '.llf-opts-col, #nfAddBtn, #nfAddWheel, .mpi-edge, .mpi-drag, .nf-face-input, [data-no-fasttap]';
        // The item sheet (11-29) is inside the same <dialog>, so the same lost taps.
        // The marker sheet (12-03: "requires several taps to change colors") is
        // a layer beside the open form and loses them the same way: its style
        // tiles, swatches, Done, and the emoji picker's own buttons.
        var _TAP_SCOPE = '#nmSecMediaBody, #nfPanelHost, #pinDesignSheet';
        var t0 = null;
        // The emoji picker draws its buttons in a shadow root; at the document
        // the event's target is the <emoji-picker> host. The path's first node
        // is the real one, and closest() on it stays inside that shadow root.
        function origin(e) {
            var p = e.composedPath && e.composedPath();
            return (p && p[0] && p[0].nodeType === 1) ? p[0] : e.target;
        }
        function hostOf(n) {
            var r = n.getRootNode && n.getRootNode();
            return (r && r.host) || n;
        }
        function target(e) {
            var n = origin(e);
            if (!n || !n.closest || !hostOf(n).closest(_TAP_SCOPE)) return null;
            if (n.closest(SKIP)) return null;
            var el = n.closest(TAPPABLE);
            // The card itself: its face has its own handling, and a tap on
            // its header or padding is not a request for the picker.
            if (el && el.id === 'nfEmptyItem') return null;
            if (!el || !hostOf(el).closest(_TAP_SCOPE) || el.disabled ||
                el.getAttribute('aria-disabled') === 'true') return null;
            return el;
        }
        document.addEventListener('touchstart', function (e) {
            t0 = null;
            if (!e.touches || e.touches.length !== 1) return;
            var el = target(e);
            if (!el) return;
            var p = e.touches[0];
            t0 = { el: el, x: p.clientX, y: p.clientY, t: Date.now() };
        }, { capture: true, passive: true });
        document.addEventListener('touchmove', function (e) {
            var p = e.touches && e.touches[0];
            if (t0 && p && Math.hypot(p.clientX - t0.x, p.clientY - t0.y) > 10) t0 = null;
        }, { capture: true, passive: true });
        document.addEventListener('touchcancel', function () { t0 = null; }, { capture: true, passive: true });
        document.addEventListener('touchend', function (e) {
            var s = t0; t0 = null;
            if (!s || !e.cancelable) return;
            var p = e.changedTouches && e.changedTouches[0];
            if (!p || Date.now() - s.t > 500 || Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10) return;
            // Still on the same control, and still on the page.
            if (target(e) !== s.el || !s.el.isConnected) return;
            e.preventDefault();
            // A native tap focuses what it lands on; without this, focus stays
            // on the dialog's Cancel and iOS spends the next tap on it.
            if (s.el.tagName !== 'LABEL') {
                try { s.el.focus({ preventScroll: true }); } catch (x) {}
            }
            s.el.click();
        }, { capture: true, passive: false });
    })();

    // ── The note's title line, on iPhone ────────────────────────────────────
    // A text box is the same lost tap with a different cost: no click, so no
    // focus and no keyboard (owner 12-04: the title "requires multiple taps").
    // A still, short tap on the title while it is NOT focused focuses it from
    // the touchend (a user gesture, so iOS raises the keyboard) with the caret
    // at the end. Once it has focus, taps are left to iOS so moving the caret
    // and selecting work as usual.
    (function () {
        var t0 = null;
        function title(e) {
            var n = e.target;
            return (n && n.id === 'nmNoteTitle') ? n : null;
        }
        document.addEventListener('touchstart', function (e) {
            t0 = null;
            var el = title(e);
            if (!el || document.activeElement === el || !e.touches || e.touches.length !== 1) return;
            var p = e.touches[0];
            t0 = { el: el, x: p.clientX, y: p.clientY, t: Date.now() };
        }, { capture: true, passive: true });
        document.addEventListener('touchmove', function (e) {
            var p = e.touches && e.touches[0];
            if (t0 && p && Math.hypot(p.clientX - t0.x, p.clientY - t0.y) > 10) t0 = null;
        }, { capture: true, passive: true });
        document.addEventListener('touchcancel', function () { t0 = null; }, { capture: true, passive: true });
        document.addEventListener('touchend', function (e) {
            var s = t0; t0 = null;
            if (!s || !e.cancelable || document.activeElement === s.el) return;
            var p = e.changedTouches && e.changedTouches[0];
            if (!p || Date.now() - s.t > 500 || Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10) return;
            e.preventDefault();
            try { s.el.focus({ preventScroll: true }); } catch (x) { try { s.el.focus(); } catch (y) {} }
            try { var L = s.el.value.length; s.el.setSelectionRange(L, L); } catch (x) {}
        }, { capture: true, passive: false });
    })();

    // ── Where the words are typed ───────────────────────────────────────────
    // In the library form a passage is edited in #nmSecContent — the note's own
    // textarea, which is no longer the note's text but the open item's body.
    // In legacy mode it is the block composer's own pair. Every reader of
    // either goes through here so neither has to know which form is up.
    window._nfTextFields = function () {
        if (window._nfLibOn && window._nfLibOn()) {
            return { title: document.getElementById('nmTextTitle'),
                     body:  document.getElementById('noteText') };
        }
        return { title: document.getElementById('mediaTextTitle'),
                 body:  document.getElementById('mediaTextBody') };
    };
    window._nfLibOn = function () { return document.body.classList.contains('nm-lib'); };

    // ── The open item ───────────────────────────────────────────────────────
    // One draft at a time, client-side only. No row is written until it has
    // content — an opened-and-abandoned item is not a thing the server should
    // have heard about. (Uploads are the exception by nature: the file IS the
    // content, so the row exists the moment the upload finishes.)
    window._nfDraft = { type: null, editingId: null };

    var _EDITORS = { link: 'mediaLinkRow', poll: 'mediaPollRow', question: 'mediaQuestionRow',
                     object: 'mediaObjectRow' };
    var _EDITOR_OF = { text: 'nmSecContent', link: 'mediaLinkRow',
                       poll: 'mediaPollRow', question: 'mediaQuestionRow',
                       event: 'noteEventFields', object: 'mediaObjectRow',
                       service: 'bkItemMount' };

    // ── The card is where the item is entered ───────────────────────────────
    // The pending tile grows into a large card and the entry interface moves
    // INSIDE it, so the thing being made and the controls for making it are
    // one object in the library rather than a thumb up here and a panel down
    // there. Moved, never rebuilt: these are the same elements, with the same
    // ids and the same handlers, that the legacy three-page form uses — which
    // is why every one of them is put back exactly where it was found.
    var _homes = {};
    function _remember(el) {
        if (!el || _homes[el.id]) return;
        _homes[el.id] = { parent: el.parentNode, next: el.nextSibling };
    }
    function _sendHome(el) {
        var h = el && _homes[el.id];
        if (!h || !h.parent) return;
        if (el.parentNode !== h.parent) h.parent.insertBefore(el, h.next);
    }
    // Everything this file may have moved into the card, in one list, so
    // closing cannot forget one and leave it orphaned inside a hidden tile.
    function _cardTenants() {
        return ['nfOpenHead', 'nmSecContent', 'mediaLinkRow', 'mediaPollRow',
                'mediaQuestionRow', 'noteEventFields', 'mediaObjectRow', 'bkItemMount', 'recordAudioBtn', 'recordingStatus']
               .map(function (id) { return document.getElementById(id); })
               .filter(Boolean);
    }
    window._nfCardClose = function () {
        _nfSheetRelease();
        var card = document.getElementById('nfEmptyItem');
        _cardTenants().forEach(function (el) {
            if (card && el.parentNode === card) _sendHome(el);
        });
        if (card) { delete card.dataset.open; card.style.removeProperty('--nf-card-h'); }
    };
    // A card that cannot be fully seen is the reason editors were kept out of
    // this strip in the first place, so this arithmetic is the design, not a
    // flourish. It sets scrollLeft rather than calling scrollIntoView: smooth
    // scrolling is driven by the frame clock, and a frame clock that is being
    // throttled — a backgrounded tab, a bfcache restore, an inactive PWA
    // window, headless — simply never runs it. Measured, every card but one
    // sat at scrollLeft 0 with half of itself past the ＋; the same class of
    // failure as the arc wheel that built itself and stayed invisible.
    //
    // The target: the card's right edge clear of the pinned ＋, but never so
    // far that its own left edge leaves the scrollport.
    function _nfCardReveal() {
        var card  = document.getElementById('nfEmptyItem');
        var strip = document.getElementById('mediaPreviewStrip');
        if (!card || !strip || card.style.display === 'none') return;
        var plus = document.getElementById('mediaAddBtns');
        var pad  = (plus ? plus.offsetWidth : 0) + 8;
        var cr = card.getBoundingClientRect(), sr = strip.getBoundingClientRect();
        var need  = (cr.right + pad) - sr.right;   // > 0: the card runs under ＋
        var slack = cr.left - sr.left;             // how far it can move without hiding its left
        var d = need > 0 ? Math.min(need, slack) : Math.min(0, slack);
        if (Math.abs(d) < 1) return;
        strip.scrollLeft = Math.max(
            0, Math.min(strip.scrollLeft + d, strip.scrollWidth - strip.clientWidth));
    }
    window._nfCardReveal = _nfCardReveal;

    // The open card's two side edges are its handles (10-24), as a tile's are:
    // the owner found no way to move the card being written. The drag itself
    // is the strip's (index.html, "Touch, and the open card's edges").
    // Re-added here because a face rebuild may have dropped them.
    function _nfCardEdges(card) {
        ['l', 'r'].forEach(function (side) {
            if (card.querySelector(':scope > .nf-card-edge.mpi-edge-' + side)) return;
            var e = document.createElement('span');
            e.className = 'mpi-edge nf-card-edge mpi-edge-' + side;
            e.setAttribute('aria-hidden', 'true');
            card.appendChild(e);
        });
    }
    // The card was put down. Its item goes where it is: an item being edited
    // moves there now; a new one is placed there when it is written.
    window._nfCardDropped = function () {
        var card = document.getElementById('nfEmptyItem');
        var d = window._nfDraft || {};
        if (!card || !card.parentNode) return;
        if (d.editingId) {
            var tile = document.querySelector('#noteModal .media-preview-item[data-media-id="' + d.editingId + '"]');
            if (tile && tile !== card.previousElementSibling) {
                card.parentNode.insertBefore(tile, card);
                tile.dataset.folder = '';
                if (window._saveMediaOrder) window._saveMediaOrder();
            }
            return;
        }
        var next = card.nextElementSibling;
        d.at = (next && next.id !== 'mediaAddBtns') ? next : null;
    };

    function _hideEditors() {
        Object.keys(_EDITORS).forEach(function (k) {
            var el = document.getElementById(_EDITORS[k]);
            if (el) el.style.display = 'none';
        });
        var c = document.getElementById('nmSecContent');
        if (c) c.style.display = 'none';
        // Out of the card before they are out of sight: hidden inside a tile
        // that is itself about to be hidden is how an editor goes missing from
        // the legacy form.
        if (window._nfLibOn && window._nfLibOn()) window._nfCardClose();
    }

    // The item being composed, shown in the library beside the items already
    // in it — always last, so it sits directly left of the ＋ that asked for
    // it. For an upload this tile IS the picker; for the kinds with an editor
    // it is the tile that editor belongs to.
    window._nfShowPending = function (type) {
        var el = document.getElementById('nfEmptyItem');
        if (!el || !_KIND[type]) return;
        // Re-seated on every open: addMediaPreview inserts real tiles before
        // #mediaAddBtns too, so without this a committed item would end up to
        // the RIGHT of the thing still being written.
        var btns = document.getElementById('mediaAddBtns');
        // ...unless this draft's card was put somewhere on purpose (10-24).
        var placed = window._nfDraft && window._nfDraft.at && el.parentNode === (btns && btns.parentNode);
        if (btns && btns.parentNode && el.nextElementSibling !== btns && !placed) {
            btns.parentNode.insertBefore(el, btns);
        }
        _nfCardEdges(el);
        el.style.display = 'flex';
        el.dataset.kind = type;
        var ic = document.getElementById('nfEmptyIcon');
        var lb = document.getElementById('nfEmptyLabel');
        if (ic) ic.textContent = _KIND[type].icon;
        if (lb) lb.textContent = _KIND[type].word;
        // A file kind has no editor to move in, so the card shows the entry
        // interface it does have: the picker's face, and for audio the
        // recorder's own button and timer.
        if (_FILE_KINDS[type]) _nfCardFace(type);
        _nfCardReveal();
    };

    // The face of a card whose content is a file. The icon and label are the
    // tile's own, kept so nothing that reads them has to change; what is new
    // is that they sit inside a card big enough to be the item rather than a
    // stamp on a thumb.
    var _FACE_HINT = { photo:  'Tap to choose from your library',
                       file:   'Tap to choose a document, or any file',
                       camera: 'Tap to take a photo or video',
                       audio:  'Record, then stop when you are done' };
    // The head names the card and carries the way out of it. It belongs to the
    // card for EVERY kind — a photo's card is as much an open item as a
    // passage's, and putting it away is the same gesture.
    function _nfCardHead(card) {
        var hd = document.getElementById('nfOpenHead');
        if (!hd || !card) return;
        _remember(hd);
        if (hd.parentNode !== card) card.insertBefore(hd, card.firstChild);
    }

    function _nfCardFace(type) {
        var card = document.getElementById('nfEmptyItem');
        var ic = document.getElementById('nfEmptyIcon');
        var lb = document.getElementById('nfEmptyLabel');
        if (!card || !ic || !lb) return;
        _nfCardHead(card);
        var face = card.querySelector('.nf-face');
        if (face && face.tagName !== 'DIV') { face.remove(); face = null; }   // an 11-17 <label> face
        if (!face) {
            face = document.createElement('div');
            face.className = 'nf-face';
            card.insertBefore(face, document.getElementById('nfEmptyX'));
        }
        if (ic.parentNode !== face) face.appendChild(ic);
        if (lb.parentNode !== face) face.appendChild(lb);
        var hint = face.querySelector('.nf-face-hint');
        if (!hint) {
            hint = document.createElement('div');
            hint.className = 'nf-face-hint';
            face.appendChild(hint);
        }
        hint.textContent = _FACE_HINT[type] || '';
        _nfFaceInput(face, _FILE_INPUT[type]);
        // The recorder's controls ARE the entry interface for audio, so they
        // come to the card rather than being copied into it.
        var rec = card.querySelector('.nf-rec');
        if (type === 'audio') {
            if (!rec) {
                rec = document.createElement('div');
                rec.className = 'nf-rec';
                face.appendChild(rec);
            }
            ['recordAudioBtn', 'recordingStatus'].forEach(function (id) {
                var el = document.getElementById(id);
                if (el) { _remember(el); if (el.parentNode !== rec) rec.appendChild(el); }
            });
        } else if (rec) {
            ['recordAudioBtn', 'recordingStatus'].forEach(function (id) {
                _sendHome(document.getElementById(id));
            });
            rec.remove();
        }
        card.dataset.open = 'file';
        window._nfPaintOpenHead();
    }
    window._nfHidePending = function () {
        var el = document.getElementById('nfEmptyItem');
        if (el) el.style.display = 'none';
        // A card put away forgets where it was put down (10-24), so the next
        // one opens at the end again.
        if (window._nfDraft) window._nfDraft.at = null;
    };

    // An upload is the pending card being fulfilled. The uploader puts its own
    // ⏳ in this same slot, so leaving the card up would show two and land the
    // photo in the one the person did not tap.
    var _pendingAtUpload = null;
    window._nfUploadStarted = function () {
        var d = window._nfDraft || {};
        if (!_FILE_KINDS[d.type]) return;
        _pendingAtUpload = d.type;
        window._nfHidePending();
    };
    // …and nothing arrived, so the item still needs filling.
    window._nfUploadFailed = function () {
        if (!_pendingAtUpload) return;
        window._nfShowPending(_pendingAtUpload);
        _pendingAtUpload = null;
    };

    // Show the editor for `type`. Poll and question go through the existing
    // _blockComposer so their option seeding and "about a media item" picker
    // keep working; a passage is #nmSecContent, which is already on the page.
    // Put the open kind's editor inside the card, under the head. The card is
    // the pending tile, which _nfShowPending has already seated in the slot
    // the ＋ asked from — so the editor arrives where the item is, not under
    // the whole library.
    // ── The item sheet (owner, 11-29) ───────────────────────────────────────
    // "Adding configuration panel to open above for setting the more complex
    // media types." A booking, an event, a poll, a question or an object is
    // written in a sheet laid over the form — the settings panels' own host
    // (#nfPanelHost), in item mode — rather than in the card that grows in
    // the strip. The strip keeps a small pending tile for it. The same
    // elements move in and back out (_remember/_sendHome), so every id,
    // handler and save path is the one the card used. Text and links stay in
    // the card: they are light, and the passage is the form's main field.
    var _SHEET_KINDS = { service: 1, event: 1, poll: 1, question: 1, object: 1 };
    var _nfAutoOpen = false;            // set by _nfShowEditor for an automatic open
    function _nfSheetOn() {
        var h = document.getElementById('nfPanelHost');
        return !!(h && !h.hidden && h.dataset.mode === 'item');
    }
    function _nfSheetOpen(type, card, ed) {
        if (!window._nfLibOn || !window._nfLibOn()) return false;
        _nfPutBack();                       // a settings panel standing open goes first
        var h = _host();
        if (!h) return false;
        var hd = document.getElementById('nfOpenHead');
        var b = h.querySelector('.nf-panel-body');
        // Out of the card, if a previous open left them there.
        _cardTenants().forEach(function (el) { if (el.parentNode === card) _sendHome(el); });
        b.innerHTML = '';
        if (hd) { _remember(hd); b.appendChild(hd); }
        _remember(ed);
        b.appendChild(ed);
        h.dataset.mode = 'item';
        h.classList.remove('nf-menu');
        h.classList.add('nf-item-mode');
        h.querySelector('.nf-panel-back').style.visibility = '';
        h.querySelector('.nf-panel-back').textContent = '✕';
        h.querySelector('.nf-panel-back').setAttribute('aria-label', 'Put this item away');
        h.querySelector('.nf-panel-title').textContent = _kindLabel(type);
        h.hidden = false;
        document.body.classList.add('nf-panel-up', 'nf-item-sheet');
        b.scrollTop = 0;
        // The sheet borrows the tall card while it is up (the composer gives
        // the height back on release; never persisted).
        if (window._nmCardEnsureMin) try { window._nmCardEnsureMin(0.88); } catch (e) {}
        delete card.dataset.open;
        return true;
    }
    // Everything the sheet holds goes home, and the sheet goes away. Called
    // from _nfCardClose, so every path that puts the card away (✕, Done,
    // another item, the form closing) puts the sheet away too.
    function _nfSheetRelease() {
        var h = document.getElementById('nfPanelHost');
        if (!h || h.dataset.mode !== 'item') return;
        var b = h.querySelector('.nf-panel-body');
        _cardTenants().forEach(function (el) { if (b && el.parentNode === b) _sendHome(el); });
        h.dataset.mode = '';
        h.classList.remove('nf-item-mode');
        h.querySelector('.nf-panel-back').textContent = '‹ Settings';
        h.querySelector('.nf-panel-back').removeAttribute('aria-label');
        h.hidden = true;
        document.body.classList.remove('nf-panel-up', 'nf-item-sheet');
        if (window._nmCardRestore) try { window._nmCardRestore(); } catch (e) {}
    }
    // ✕ and Done: what the card's own ✕ does — keep what was written, put
    // the item away.
    async function _nfSheetDone() {
        try { await window._nfCommitDraft(); } catch (e) {}
        _hideEditors();
        window._nfHidePending();
        window._nfDraft.type = null;
        window._nfPaintOpenHead();
        _nfSheetRelease();
    }

    function _nfCardEditor(type) {
        var card = document.getElementById('nfEmptyItem');
        var ed   = document.getElementById(_EDITOR_OF[type] || '');
        if (!card || !ed) return;
        // Only when asked for: the form opening itself on the kind most used
        // (opts.auto) lays the card out, and must not cover the form with a sheet.
        if (_SHEET_KINDS[type] && !_nfAutoOpen && _nfSheetOpen(type, card, ed)) return;
        var face = card.querySelector('.nf-face');
        if (face) {
            // The icon and label belong to the tile, not to the face: send
            // them back before the face goes, or the next file kind opens a
            // card with nothing written on it.
            var x = document.getElementById('nfEmptyX');
            ['nfEmptyIcon', 'nfEmptyLabel'].forEach(function (id) {
                var el = document.getElementById(id);
                if (el) card.insertBefore(el, x);
            });
            ['recordAudioBtn', 'recordingStatus'].forEach(function (id) {
                _sendHome(document.getElementById(id));
            });
            face.remove();
        }
        _nfCardHead(card);
        _remember(ed);
        if (ed.parentNode !== card) card.appendChild(ed);
        card.dataset.open = 'editor';
        // Reveal AFTER it has its final width. _nfShowPending reveals the card
        // too, but at that moment it is still closed: scrolling a (then 92px) box
        // into view and then growing it to 246 leaves the grown card hanging
        // 190px past the edge it was just scrolled to.
        _nfCardReveal();
    }

    window._nfShowEditor = function (type, opts) {
        if (!_INLINE[type]) return;
        // A form is built in its own panel (10-22), not in the card: it holds
        // its own draft and saves through _llCreateBlock, so the composer's
        // pending card and draft are left as they are.
        if (type === 'survey') {
            if (window.llSurvey) window.llSurvey.openBuilder(null, (opts && opts.edit) || null);
            return;
        }
        _hideEditors();
        window._nfDraft.type = type;
        // Which event the card is about is decided BEFORE the card opens, so
        // the strip never shows a tile for the one the card already holds.
        if (type === 'event') _nfEvtPick();
        if (type === 'service') _nfBkPick();
        window._nfShowPending(type);
        _nfAutoOpen = !!(opts && opts.auto);
        try { _nfCardEditor(type); } finally { _nfAutoOpen = false; }
        if (type === 'text') {
            var c = document.getElementById('nmSecContent');
            if (c) c.style.display = '';
            _nfRestoreWords();
            window._nfPaintOpenHead();
            window._nfFitEditor();
            var t = document.getElementById('nmTextTitle');
            if (t) setTimeout(function () { try { t.focus(); } catch (e) {} }, 40);
            return;
        }
        if (type === 'event') {
            window._nfPaintOpenHead();
            _nfEvtShow();
            return;
        }
        if (type === 'service') {
            window._nfPaintOpenHead();
            _nfBkShow();
            return;
        }
        if (type === 'object') {
            // Its own picker (object-items.js), not _blockComposer's rows.
            if (window._mobjOpen) window._mobjOpen({ kind: opts && opts.kind, edit: opts && opts.edit,
                                                     thing: opts && opts.thing });
            window._nfPaintOpenHead();
            return;
        }
        if (type === 'link') {
            var l = document.getElementById('mediaLinkRow');
            if (l) { l.style.display = 'block';
                     setTimeout(function () { document.getElementById('mediaLinkInput')?.focus(); }, 40); }
            window._nfPaintOpenHead();
            return;
        }
        // _blockComposer toggles: it closes a row that is already open. The
        // rows were all just hidden, so this always opens.
        if (window._blockComposer) window._blockComposer(type);
        window._nfPaintOpenHead();
    };

    // The passage editor takes the room the card has, measured rather than
    // assumed — but the room is the CARD's, not the modal's. Every other open
    // card (link, poll, question, file) settles at the same floor (note-form
    // .css, the comment above #nfEmptyItem[data-open]: "every open card reads
    // as the same object"); a text card that fills whatever is left of the
    // whole scrolling modal body breaks that — it grows past the others and
    // reads as a different kind of thing. Fit within the card's own standard
    // height instead of the modal's.
    var _fitRaf = null;
    window._nfFitEditor = function () {
        if (_fitRaf) cancelAnimationFrame(_fitRaf);
        _fitRaf = requestAnimationFrame(function () {
            _fitRaf = null;
            if (!window._nfLibOn()) return;
            var ta = document.getElementById('noteText');
            if (!ta || ta.offsetParent === null) return;
            _fit(ta);
        });
    };
    function _fit(ta) {
        var card = document.getElementById('nfEmptyItem');
        if (!card) return;
        // The card's own fixed height (11-05: the tiles' height, note-form.css
        // #nfEmptyItem[data-open]) — not the modal's leftover height: the
        // library card is a fixed-shape object, not a slot that grows to
        // swallow the page. Any landscape height is dropped first, so the
        // measurement starts from the tile height and not the last fit's.
        card.style.removeProperty('--nf-card-h');
        var std = card.clientHeight || parseFloat(getComputedStyle(card).height) || 220;
        var top = ta.getBoundingClientRect().top - card.getBoundingClientRect().top;
        var pad = parseFloat(getComputedStyle(card).paddingBottom) || 0;
        // A phone on its side (landscape audit L4): the docked card is short
        // and wide, and a fixed-shape 220px card left the words 106px of a
        // 264px body. There the open card fills what the body shows below
        // its own top edge — the whole body with the keyboard up, when the
        // thumbs are put away and 48px is still a line or two to type in.
        var land = document.body.classList.contains('nm-land');
        var kb = document.body.classList.contains('nm-land-kb');
        var nb = land && card.closest('.nm-body');
        if (nb) {
            var nbr = nb.getBoundingClientRect(), cst = getComputedStyle(nb);
            var inBody = card.getBoundingClientRect().top - nbr.top + nb.scrollTop;
            var fill = nb.clientHeight - inBody - (parseFloat(cst.paddingBottom) || 0);
            std = kb ? fill : Math.max(std, fill);
            // The CARD takes that height, fixed, rather than the textarea
            // growing past a fixed card (it would only scroll out of sight).
            card.style.setProperty('--nf-card-h', Math.round(std) + 'px');
        }
        var room = std - top - pad;
        ta.style.height = Math.max(kb ? 48 : 96, Math.round(room)) + 'px';
    }
    window.addEventListener('resize', function () { window._nfFitEditor(); });

    // The empty item's tap is bound once, wherever it happens to be in the
    // form, because the element is static markup and the kind it stands for is
    // read off it at the moment of the tap.
    function _bindEmptyItem() {
        var el = document.getElementById('nfEmptyItem');
        if (!el || el._nfBound) return;
        el._nfBound = true;
        var go = function (e) {
            // The card holds the entry interface now, so most taps that land
            // on it are meant for something INSIDE it — a textarea, a poll
            // option, the recorder's button (which would otherwise toggle
            // twice: once on its own onclick and once on the way up here).
            // Only the card's own face asks for the picker.
            if (el.dataset.open === 'editor') return;
            if (e.target !== el && e.target.closest &&
                e.target.closest('input, textarea, select, button, label, a')) return;
            e.preventDefault(); e.stopPropagation();
            var kind = el.dataset.kind;
            var cfg = _FILE_KINDS[kind];
            // Audio's own controls are in the card; tapping the face around
            // them should not start a second recorder.
            if (kind === 'audio' && el.querySelector('.nf-rec')) return;
            if (cfg) {
                _clickNow = true;
                try { cfg.open(); } finally { _clickNow = false; }
                return;
            }
            // Not an upload: the tile stands for the editor below it, so bring
            // that back rather than doing nothing.
            window._nfShowEditor(kind);
            var hd = document.getElementById('nfOpenHead');
            if (hd) try { hd.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
        };
        el.addEventListener('click', go);
        el.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') go(e);
        });
        var x = document.getElementById('nfEmptyX');
        if (x) x.addEventListener('click', async function (e) {
            e.preventDefault(); e.stopPropagation();
            await window._nfCommitDraft();   // keeps it if it has content
            _hideEditors();
            window._nfHidePending();
            window._nfDraft.type = null;
            window._nfPaintOpenHead();
        });
    }

    // The open item's header: what kind it is, its settings, and a way to put
    // it away. Built once and re-labelled, so the button the arc engine may be
    // holding a reference to is never replaced under it.
    // ── An item's cover picture (11-29) ─────────────────────────────────────
    // One picture for an item that is not a picture. Uploaded on its own —
    // never through the strip, or it would become a photo item — as a loose
    // image row, then linked to the item once the item has a row:
    // POST /api/media/<id>/cover. A booking item may have no row until the
    // note saves, so its picture rides the Booking draft (cover_media_id on
    // the item in its payload).
    // An event keeps the picture its own editor already has.
    // A form picks its picture in its own builder (survey.js), which saves it.
    var _COVER_KINDS = { text: 1, link: 1, poll: 1, question: 1, object: 1, service: 1 };
    // The booking item the card holds (11-30): the picture is the item's.
    function _nfBkCur() {
        var d = window._nfDraft || {};
        return (d.type === 'service' && d.serviceItem && window.llBooking)
            ? (window.llBooking.formItem(d.serviceItem) || null) : null;
    }
    // What the open item's picture is now: {id, url}, null for none.
    // d.cover undefined = not touched here, so the saved item's own answers.
    function _nfCoverNow() {
        var d = window._nfDraft || {};
        if (d.type === 'service') { var s = _nfBkCur(); return (s && s.cover) || null; }
        if (d.cover !== undefined) return d.cover;
        var reg = window._blockRegistry || {}, reg2 = window._composerMediaReg || {};
        var m = d.editingId ? (reg[d.editingId] || reg2[d.editingId]) : null;
        return (m && m.cover) || null;
    }
    function _nfCoverSet(c) {
        var d = window._nfDraft || {};
        if (d.type === 'service') {
            var s = _nfBkCur();
            if (!s) return;
            s.cover = c; s._coverTouched = true;
            if (window.llBooking && window.llBooking.formRefresh) window.llBooking.formRefresh();
        } else {
            d.cover = c;
        }
        _nfPaintCover();
    }
    // A picture as a loose image row: {id, url}. Shared with the form builder.
    window._nfCoverUploadFile = function (file) {
        if (!/^image\//.test((file && file.type) || '')) return Promise.reject(new Error('Choose a picture'));
        var fd = new FormData();
        fd.append('file', file);
        var p = fetch('/api/media/upload', { method: 'POST', body: fd })
            .then(function (r) { return r.json().catch(function () { return {}; }); })
            .then(function (j) {
                if (!j || !j.media || !j.media.id) throw new Error((j && j.error) || 'Upload failed');
                return { id: j.media.id, url: j.media.url };
            });
        if (window._nmTrackUpload) window._nmTrackUpload(p.catch(function () {}));
        return p;
    };
    function _nfCoverUpload(file) {
        var word = document.getElementById('nfCoverWord');
        if (word) word.textContent = 'Uploading…';
        window._nfCoverUploadFile(file)
            .then(function (c) { _nfCoverSet(c); })
            .catch(function (e) {
                if (window.showToast) window.showToast((e && e.message) || 'Upload failed');
                _nfPaintCover();
            });
    }
    // After an item is saved: link (or take off) the picture chosen for it.
    function _nfCoverLink(mid, cover) {
        if (!mid || cover === undefined) return Promise.resolve();
        return fetch('/api/media/' + mid + '/cover', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cover_media_id: cover ? cover.id : null })
        }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
            if (j && j.error) { if (window.showToast) window.showToast(j.error); return; }
            var m = j && j.media;
            if (!m) return;
            [window._blockRegistry, window._composerMediaReg].forEach(function (reg) {
                if (reg && reg[mid]) reg[mid].cover = m.cover || null;
            });
            var tile = document.querySelector('#noteModal .media-preview-item[data-media-id="' + mid + '"]');
            if (tile) _nfTileCover(tile, m.cover);
        }).catch(function () {});
    }
    window._nfCoverLink = _nfCoverLink;
    // A strip tile wears its item's cover as a small thumbnail.
    function _nfTileCover(tile, cover) {
        var im = tile.querySelector(':scope > img.nf-tile-cover');
        if (!cover || !cover.url) { if (im) im.remove(); tile.classList.remove('nf-has-cover'); return; }
        if (!im) {
            im = document.createElement('img');
            im.className = 'nf-tile-cover'; im.alt = ''; im.draggable = false; im.decoding = 'async';
            tile.insertBefore(im, tile.firstChild);
        }
        im.src = window._cdnMicro ? window._cdnMicro(cover.url) : cover.url;
        tile.classList.add('nf-has-cover');
    }
    window._nfTileCover = _nfTileCover;
    function _nfPaintCover() {
        var box = document.getElementById('nfCover');
        if (!box) return;
        var d = window._nfDraft || {};
        var on = !!(d.type && _COVER_KINDS[d.type]) && (d.type !== 'service' || !!_nfBkCur());
        box.style.display = on ? '' : 'none';
        if (!on) return;
        var c = _nfCoverNow();
        var img = document.getElementById('nfCoverImg'), rm = document.getElementById('nfCoverRm');
        var word = document.getElementById('nfCoverWord');
        if (c && c.url) {
            img.src = window._cdnMicro ? window._cdnMicro(c.url) : c.url;
            img.hidden = false; rm.hidden = false;
            if (word) word.textContent = 'Change';
        } else {
            img.removeAttribute('src'); img.hidden = true; rm.hidden = true;
            if (word) word.textContent = 'Picture';
        }
    }
    window._nfPaintCover = _nfPaintCover;

    window._nfPaintOpenHead = function () {
        var d = window._nfDraft, t = d && d.type;
        // Every open and close of the card comes through here, and a slot is
        // hidden only while the card is answering it.
        if (window._nfRenderThingSlots) window._nfRenderThingSlots();
        var hd = document.getElementById('nfOpenHead');
        if (!hd) return;
        // The header labels the CARD, and every kind has one now — including a
        // file kind, whose card holds a picker rather than an editor. It is
        // furniture only when no item is open at all.
        var card = document.getElementById('nfEmptyItem');
        var open = !!(card && card.dataset.open && card.style.display !== 'none');
        hd.style.display = (t && (open || _INLINE[t])) ? 'flex' : 'none';
        var k = document.getElementById('nfOpenKind');
        if (k) k.textContent = _kindLabel(t) + (d.editingId ? ' · editing' : '');
        _nfPaintCover();
        var cog = document.getElementById('nfItemSettingsBtn');
        // Nothing to configure until there is a row. Hidden rather than
        // disabled: a button that only ever toasts an excuse is furniture.
        if (cog) cog.style.display = (d && d.editingId) ? '' : 'none';
        // Archive / Restore (10-25): a saved item, not an event or a service
        // (those end by their own dates). The tile's class is the state.
        var ar = document.getElementById('nfItemArchiveBtn');
        if (ar) {
            var ok = !!(d && d.editingId) && t !== 'event' && t !== 'booking';
            ar.style.display = ok ? '' : 'none';
            if (ok) {
                var tile = document.querySelector('.media-preview-item[data-media-id="' + d.editingId + '"]');
                var on = !!(tile && tile.classList.contains('mpi-archived'));
                ar.dataset.on = on ? '1' : '';
                ar.textContent = on ? '📤 Restore' : '📦 Archive';
                ar.title = on ? 'Back into the library' : 'Move into the Archived fold — readers still find it there';
            }
        }
    };

    // Is the open draft worth a row? "Empty" is per type, and it is the same
    // question the server's validators ask — a poll with a question and one
    // option is not empty, it is INVALID, and that is a toast, not a discard.
    window._nfDraftFilled = function () {
        var t = window._nfDraft && window._nfDraft.type;
        if (t === 'text') {
            var f = window._nfTextFields();
            // A template's field has its title already: only an answer counts.
            if (window._nfDraft.tplSlot) return !!((f.body && f.body.value) || '').trim();
            return !!(((f.title && f.title.value) || '').trim() || ((f.body && f.body.value) || '').trim());
        }
        if (t === 'link')     return !!(document.getElementById('mediaLinkInput')?.value || '').trim();
        if (t === 'poll')     return !!(document.getElementById('mediaPollQ')?.value || '').trim();
        if (t === 'question') return !!(document.getElementById('mediaQuestionQ')?.value || '').trim();
        if (t === 'event')    return _nfEvtFilled(_nfEvtList()[window._nfDraft.eventIdx]);
        if (t === 'service')  return !!(window._nfDraft.serviceItem && window.llBooking
                                        && window.llBooking.formItemFilled(window._nfDraft.serviceItem));
        if (t === 'object')   return !!window._mobjPicked;
        return false;
    };

    // Turn the open draft into a row, or discard it. Resolves true if a row
    // was written or updated, false if there was nothing to write, and never
    // rejects for a post — failures are toasted here and the words given back.
    //
    // TAKE, then POST (11-04). The words are read out of the shared fields and
    // the fields cleared BEFORE the network is asked, in the same tick as the
    // tap. Owner: "a single tap often doesn't open the new item" — the next
    // card used to wait for /api/media/block to answer (seconds on a phone
    // link, forever on a stalled one), and a second tap during the wait posted
    // the same passage twice, because the fields still held it. Now the next
    // card opens at once on empty fields, a second tap finds nothing to post,
    // and Save still waits for the post (_nmTrackUpload). The snapshot carries
    // everything the finish needs: by then _nfDraft and the fields belong to
    // the next item, which is also why nothing after the await may clear them.
    var _nfBlockKinds  = { text: 1, poll: 1, question: 1 };
    var _nfPostedKinds = { text: 1, poll: 1, question: 1, link: 1, object: 1 };
    var _nfDetached = 0;             // posts in flight whose card has moved on
    var _nfLegacyBusy = {};          // link/object: one post at a time
    window._nfLastCommitted = null;  // the row the latest post made
    window._nfLostWords = null;      // what a failed post gave back, until a card takes it
    window._nfPostsInFlight = function () { return _nfDetached; };
    function _nfTake(t) {
        var $ = function (id) { return document.getElementById(id); };
        var v = function (id) { return (($(id) || {}).value || '').trim(); };
        if (t === 'text') {
            var f = window._nfTextFields();
            return { media_type: 'text', title: ((f.title && f.title.value) || '').trim(),
                     specs: { body: ((f.body && f.body.value) || '').trim() } };
        }
        if (t === 'poll') {
            var options = [].slice.call(document.querySelectorAll('#mediaPollOpts .poll-opt input'))
                .map(function (i) { return i.value.trim(); }).filter(Boolean);
            // Invalid is a toast, not a discard — the server's rule too.
            if (options.length < 2) { if (window.showToast) window.showToast('Add at least 2 options'); return null; }
            var pl = { media_type: 'poll', specs: {
                question: v('mediaPollQ'), options: options,
                multi: !!($('mediaPollMulti') || {}).checked,
                allow_custom: !!($('mediaPollCustom') || {}).checked,
                show_results: v('mediaPollShow') || 'after', anonymous: false,
                link_url: v('mediaPollLink') || null,
                linked_media_id: parseInt(v('mediaPollMedia'), 10) || null } };
            ['mediaPollQ', 'mediaPollLink', 'mediaPollMedia'].forEach(function (id) { if ($(id)) $(id).value = ''; });
            if ($('mediaPollOpts')) $('mediaPollOpts').innerHTML = '';
            ['mediaPollMulti', 'mediaPollCustom'].forEach(function (id) { if ($(id)) $(id).checked = false; });
            return pl;
        }
        if (t === 'question') {
            var q = { media_type: 'question', specs: {
                question: v('mediaQuestionQ'),
                show_results: v('mediaQuestionShow') || 'after', anonymous: false,
                link_url: v('mediaQuestionLink') || null,
                linked_media_id: parseInt(v('mediaQuestionMedia'), 10) || null } };
            ['mediaQuestionQ', 'mediaQuestionLink', 'mediaQuestionMedia'].forEach(function (id) { if ($(id)) $(id).value = ''; });
            return q;
        }
        return null;
    }
    // The words go back where they came from: into the open card if it is the
    // same kind and still empty, else held for the next card of that kind.
    function _nfGiveBack(snap) {
        var p = snap.payload, t = snap.type;
        window._nfLostWords = t === 'text' ? { type: t, title: p.title, body: p.specs.body }
                                           : { type: t, title: '', body: p.specs.question };
        _nfRestoreWords();
    }
    function _nfRestoreWords() {
        var w = window._nfLostWords;
        if (!w || !window._nfDraft || window._nfDraft.type !== w.type) return;
        var f = w.type === 'text' ? window._nfTextFields()
              : { title: null, body: document.getElementById(w.type === 'poll' ? 'mediaPollQ' : 'mediaQuestionQ') };
        if ((f.title && f.title.value.trim()) || (f.body && f.body.value.trim())) return;
        if (f.title) f.title.value = w.title || '';
        if (f.body)  f.body.value  = w.body || '';
        window._nfLostWords = null;
    }
    window._nfRestoreWords = _nfRestoreWords;
    // A new row landed: a template's slot is answered, and the tile goes where
    // the card was — before the card now open for the next item, or where the
    // card was put down (10-24) — rather than at the end of the strip.
    function _nfPlaceMade(snap, mid) {
        var tplSlot = snap.tplSlot, tplIdx = snap.tplIdx;
        if (tplSlot || tplIdx != null) {
            window._nfTplDone.push({ idx: tplSlot ? tplSlot.idx : tplIdx, mid: mid,
                                     key: tplSlot ? _tplKey(tplSlot.title) : null });
            if (tplSlot) { var k = window._nfTplSlots.indexOf(tplSlot); if (k >= 0) window._nfTplSlots.splice(k, 1); }
            if (tplSlot) _nfTplPlace(mid, tplSlot.idx);
            return;
        }
        var made = document.querySelector('#noteModal .media-preview-item[data-media-id="' + mid + '"]');
        if (!made) return;
        var at = (snap.at && snap.at.parentNode) ? snap.at : null;
        var card = snap.card;
        if (!at && card && card.parentNode === made.parentNode && card.style.display !== 'none') at = card;
        if (at && at.parentNode === made.parentNode && made.nextElementSibling !== at) {
            at.parentNode.insertBefore(made, at);
            if (window._saveMediaOrder) window._saveMediaOrder();
        }
    }
    function _nfPost(snap) {
        _nfDetached++;
        var p = (async function () {
            var media = null;
            try {
                media = await window._llCreateBlockAs(snap.payload, snap.editingId || null);
            } catch (e) {
                _nfDetached--;
                if (window.showToast) window.showToast((e && e.message) || 'Could not save');
                _nfGiveBack(snap);
                return false;
            }
            _nfDetached--;
            if (!media) return false;
            window._nfLastCommitted = media;
            if (!snap.editingId) _nfPlaceMade(snap, media.id);
            _nfCoverLink(media.id, snap.cover);
            return true;
        })();
        if (window._nmTrackUpload) window._nmTrackUpload(p);
        return p;
    }
    // Link and object post through their own adders, which read their own
    // fields synchronously; one of each at a time, so a second tap during the
    // post is a no-op rather than a second row.
    function _nfCommitLegacy(t) {
        if (_nfLegacyBusy[t]) return Promise.resolve(false);
        var d = window._nfDraft;
        var snap = { type: t, editingId: d.editingId || null, tplSlot: d.tplSlot || null,
                     tplIdx: d.tplIdx != null ? d.tplIdx : null, at: d.at || null,
                     card: document.getElementById('nfEmptyItem'), cover: d.cover };
        var idsBefore = {};
        document.querySelectorAll('#noteModal .media-preview-item[data-media-id]').forEach(function (el) { idsBefore[el.dataset.mediaId] = 1; });
        _nfLegacyBusy[t] = true;
        _nfDetached++;
        var run;
        try { run = t === 'link' ? window._addLinkMedia({ detached: true }) : window._addObjectBlock(); }
        catch (e) { run = Promise.reject(e); }
        window._nfClearDraft();
        var done = function (ok) { _nfLegacyBusy[t] = false; _nfDetached--; return ok; };
        var p = Promise.resolve(run).then(function () {
            var made = null;
            document.querySelectorAll('#noteModal .media-preview-item[data-media-id]').forEach(function (el) {
                if (!idsBefore[el.dataset.mediaId]) made = parseInt(el.dataset.mediaId, 10);
            });
            var ok = snap.editingId ? true : !!made;
            if (ok && !snap.editingId && made) _nfPlaceMade(snap, made);
            if (ok) _nfCoverLink(snap.editingId || made, snap.cover);
            return done(ok);
        }, function () { return done(false); });
        if (window._nmTrackUpload) window._nmTrackUpload(p);
        return p;
    }
    window._nfCommitDraft = function () {
        var d = window._nfDraft || {};
        var t = d.type;
        if (!t || !_INLINE[t]) return Promise.resolve(false);
        // These keep their own rows and run NOW: _nfShowEditor's pick for the
        // next event or service would otherwise move the index they read.
        if (t === 'event')   { try { return Promise.resolve(_nfEvtCommit()); } catch (e) { return Promise.reject(e); } }
        if (t === 'service') { try { return Promise.resolve(_nfBkCommit()); }  catch (e) { return Promise.reject(e); } }
        if (!window._nfDraftFilled()) { window._nfClearDraft(); return Promise.resolve(false); }
        if (!_nfBlockKinds[t]) return _nfCommitLegacy(t);
        var payload = _nfTake(t);
        if (!payload) return Promise.resolve(false);      // invalid: toasted, kept
        var snap = { type: t, editingId: d.editingId || null, tplSlot: d.tplSlot || null,
                     tplIdx: d.tplIdx != null ? d.tplIdx : null, at: d.at || null,
                     card: document.getElementById('nfEmptyItem'), payload: payload, cover: d.cover };
        window._nfClearDraft();     // the fields and the state are the next item's now
        return _nfPost(snap);
    };

    window._nfClearDraft = function () {
        var f = window._nfTextFields();
        if (window._nfDraft.type === 'text') {
            if (f.title) f.title.value = '';
            if (f.body)  f.body.value  = '';
        }
        if (f.body && f.body.dataset.nfPh != null) { f.body.placeholder = f.body.dataset.nfPh; delete f.body.dataset.nfPh; }
        window._nfDraft.tplSlot = null;
        window._nfDraft.tplIdx = null;
        window._nfDraft.cover = undefined;
        window._nfDraft.editingId = null;
        window._nfDraft.at = null;
        window._editingBlockId = null;
        if (window._nfRenderThingSlots) window._nfRenderThingSlots();
    };

    // ── Opening an item ─────────────────────────────────────────────────────
    // The draft standing open is committed first: choosing a second item is
    // not a reason to lose the first. File and audio types have no inline
    // editor — their "editor" is the device's own picker, and the row appears
    // when the upload lands.
    //
    // Every native picker is triggered inside setTimeout(…, 0). The arc
    // engine arms swallowNextClick() BEFORE pick() runs, and a synchronous
    // input.click() is the click it eats — preventDefault on a file input's
    // click cancels the picker outright.
    // `opts.auto` means the form opened this, not a person. An automatic open
    // lays the empty item out and stops there; a deliberate one — the + tap, a
    // spoke on the wheel — goes straight on to the picker, because asking for
    // a photo and being shown a button that says "tap for a photo" is a tap
    // charged for nothing.
    window._nfOpenItem = async function (type, opts) {
        // Taken synchronously, posted in the background (see _nfCommitDraft):
        // the card for the next item opens on this very tap.
        try { var _c = window._nfCommitDraft(); if (_c && _c.catch) _c.catch(function () {}); } catch (e) {}
        // A folder is not an item — it is somewhere to put them — so it has no
        // pending tile and no editor.
        if (type === 'folder') { window._mediaNewFolder && window._mediaNewFolder(); return; }
        if (!_KIND[type]) return;
        if (!(opts && opts.auto)) _nfNoteRecent(type);
        window._nfDraft.type = type;
        // Editors out of the card FIRST. _hideEditors closes the card, so
        // calling it after _nfShowPending threw away the face that had just
        // been built and left a file kind showing an 88px thumb again.
        _hideEditors();
        window._nfShowPending(type);
        if (_FILE_KINDS[type]) {
            window._nfPaintOpenHead();
            if (!(opts && opts.auto)) _FILE_KINDS[type].open();
            return;
        }
        window._nfShowEditor(type, opts);
    };

    // ── What kind does + mean? ──────────────────────────────────────────────
    // The kind you are working in, not the kind you have used most since you
    // joined. Three polls into a note, + used to hand back a photo picker
    // because _nfDefaultType is an all-time tally.
    //
    // And "working in" is read off the strip, not remembered: + means another
    // of the card standing immediately to its LEFT. _nfLastKind is a memory of
    // what this page-life added last, which is a different claim — reorder the
    // strip, delete that item, or open a note whose items were added before
    // this page loaded, and it points at a card that is not beside + any more,
    // or was never there at all. The card is the thing being pointed at, so
    // the card is what answers.
    var _MEDIA_KIND = { image: 'photo', video: 'photo', file: 'file' };
    function _kindOfMediaType(t) {
        if (!t) return null;
        if (_MEDIA_KIND[t]) return _MEDIA_KIND[t];
        return _KIND[t] ? t : null;      // audio, link, text, poll, question
    }
    // The last real item before the + buttons. Skipped on the way: the pending
    // card (an item with nothing in it yet — it IS the tap that is coming),
    // any ⏳ still in flight, and folder tiles, which are somewhere to put
    // items rather than items.
    window._nfKindLeftOfPlus = function () {
        var btns = document.getElementById('mediaAddBtns');
        var el = btns ? btns.previousElementSibling : null;
        for (; el; el = el.previousElementSibling) {
            if (el.id === 'nfEmptyItem') continue;
            if (el.classList.contains('media-uploading')) continue;
            if (el.classList.contains('media-folder-tile')) continue;
            if (el.classList.contains('nf-bk-tile')) return 'service';
            if (el.classList.contains('nf-evt-tile')) return 'event';
            if (el.classList.contains('nf-gal-tile')) return 'photo';   // a gallery (composer-galleries.js)
            if (el.classList.contains('nf-thing-slot')) continue;   // a question, not an item
            if (!el.dataset || !el.dataset.mediaId) continue;
            if (!el.getBoundingClientRect().height) continue;
            var t = el.dataset.mediaType;
            if (!t) {
                var m = (window._composerMediaReg || {})[el.dataset.mediaId];
                t = m && m.media_type;
            }
            var k = _kindOfMediaType(t);
            if (k) return k;
        }
        return null;
    };
    window._nfLastKind = null;
    window._nfKindForTap = function () {
        var d = window._nfDraft || {};
        return d.type || window._nfKindLeftOfPlus() || window._nfLastKind
               || window._nfDefaultType || 'text';
    };

    // One row landed in the library. Called from the CREATION paths only —
    // never from addMediaPreview, which loadExistingMedia also drives for every
    // item of every note being edited, and which would therefore report the
    // last item of the last note as "what you are working in".
    window._nfOnItemAdded = function (media) {
        if (!media) return;
        window._nfLastKind = _kindOfMediaType(media.media_type) || media.media_type;
        // A row posted AFTER its card moved on (_nfCommitDraft took the draft
        // and the next card is open): the card standing now is not its card.
        if (_nfDetached > 0 && _nfPostedKinds[media.media_type]) return;
        // The pending tile stood for this row; the row is here now.
        _pendingAtUpload = null;
        window._nfHidePending();
        if (window._nfDraft && _FILE_KINDS[window._nfDraft.type]) {
            window._nfDraft.type = null;
            window._nfPaintOpenHead();
        }
    };

    // ── Suggested kinds, under ＋ ───────────────────────────────────────────
    // (owner, 10-31: "a few suggested media types next to the new media item
    // button"). Up to three, in ＋'s own pinned column, so the open card keeps
    // its width. What the note looks like asks first — a date in the words
    // wants an Event, "appointment" a Booking, a question an Ask — then the
    // kinds this writer picks, then Photo, Text, Booking. Never the kind
    // already open or beside ＋: ＋ itself means "another of that".
    var _NF_RECENT_KEY = 'll_nf_recent_kinds';
    function _nfRecent() {
        try { var a = JSON.parse(localStorage.getItem(_NF_RECENT_KEY) || '[]'); return Array.isArray(a) ? a : []; }
        catch (e) { return []; }
    }
    function _nfNoteRecent(type) {
        var a = _nfRecent().filter(function (k) { return k !== type; });
        a.unshift(type);
        try { localStorage.setItem(_NF_RECENT_KEY, JSON.stringify(a.slice(0, 6))); } catch (e) {}
    }
    // Which kinds the library already holds, read off the strip like
    // _nfKindLeftOfPlus reads its last one.
    function _nfStripKinds() {
        var have = {};
        var strip = document.getElementById('mediaPreviewStrip');
        if (!strip) return have;
        Array.prototype.forEach.call(strip.children, function (el) {
            if (el.classList.contains('nf-bk-tile')) { have.service = 1; return; }
            if (el.classList.contains('nf-evt-tile')) { have.event = 1; return; }
            if (!el.dataset || !el.dataset.mediaId) return;
            var t = el.dataset.mediaType;
            if (!t) { var m = (window._composerMediaReg || {})[el.dataset.mediaId]; t = m && m.media_type; }
            var k = _kindOfMediaType(t);
            if (k) have[k] = 1;
        });
        return have;
    }
    // The note's own words: the passage being written and the ones kept.
    function _nfWords() {
        var parts = [];
        var ta = document.getElementById('noteText');
        if (ta && ta.value) parts.push(ta.value);
        var reg = window._composerMediaReg || {};
        Object.keys(reg).forEach(function (id) {
            var m = reg[id];
            if (m && m.media_type === 'text') parts.push((m.title || '') + ' ' + ((m.specs && m.specs.body) || ''));
        });
        return parts.join(' ');
    }
    // Words that are only ever dates. Not "may", "sat", "sun", "mar" or
    // "wed" alone — those are just as often a verb or the sky.
    var _NF_WHEN = /\b(today|tonight|tomorrow|this (morning|afternoon|evening|weekend)|mon(day)?|tues?(day)?|wednesday|thu(rs)?(day)?|fri(day)?|saturday|sunday|jan(uary)?|feb(ruary)?|march|apr(il)?|may \d|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|\b\d{1,2}(:\d\d)?\s?(am|pm)\b|\b\d{1,2}:\d\d\b/i;
    // Not a bare "book": a Little Free Library note is full of books.
    var _NF_SERVICE = /\b(bookings?|book (now|a|an|your|online|me)|appointments?|sessions?|lessons?|classes|tutor(ing)?|rentals?|for rent|for hire|massages?|haircuts?|consultations?|reservations?)\b/i;
    window._nfSuggestKinds = function () {
        var types = {};
        (window.LL_NOTE_ITEM_TYPES || []).forEach(function (t) {
            if (!t.available || t.available()) types[t.key] = t;
        });
        var d = window._nfDraft || {};
        var card = document.getElementById('nfEmptyItem');
        var open = (card && card.style.display !== 'none') ? d.type : null;
        var skip = {};
        if (open) skip[open] = 1;
        var left = window._nfKindLeftOfPlus ? window._nfKindLeftOfPlus() : null;
        if (left) skip[left] = 1;
        var have = _nfStripKinds();
        var words = _nfWords();
        var out = [];
        var add = function (k) { if (types[k] && !skip[k] && out.indexOf(k) < 0 && out.length < 3) out.push(k); };
        if (!Object.keys(have).length && !words.trim()) { add('photo'); add('text'); }
        if (!have.event && !_nfEvtKept().length && _NF_WHEN.test(words)) add('event');
        if (!have.service && !_nfBkKept().length && _NF_SERVICE.test(words)) add('service');
        if (!have.poll && !have.question && words.indexOf('?') >= 0) add('question');
        _nfRecent().forEach(add);
        ['photo', 'text', 'service', 'event', 'link'].forEach(add);
        return out;
    };
    var _nfSugLast = '';
    window._nfRenderSuggest = function () {
        var box = document.getElementById('nfSuggest');
        if (!box) return;
        var keys = window._nfSuggestKinds();
        var sig = keys.join(',');
        if (sig === _nfSugLast && box.children.length === keys.length) return;
        _nfSugLast = sig;
        var types = {};
        (window.LL_NOTE_ITEM_TYPES || []).forEach(function (t) { types[t.key] = t; });
        box.innerHTML = '';
        keys.forEach(function (k) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'nf-sug';
            b.dataset.kind = k;
            b.title = types[k].label;
            var i = document.createElement('span');
            i.className = 'nf-sug-i';
            i.setAttribute('aria-hidden', 'true');
            i.textContent = _KIND[k].icon;
            var w = document.createElement('span');
            w.className = 'nf-sug-w';
            w.textContent = types[k].label;
            b.appendChild(i); b.appendChild(w);
            b.addEventListener('click', function () { window._nfOpenItem(k); });
            box.appendChild(b);
        });
    };
    // Redrawn whenever the strip changes (an item lands, goes, or the card
    // opens or shuts) and as the words are typed. The chips live inside the
    // strip, so the observer watches its direct children only — drawing them
    // must not wake it.
    (function () {
        var t = null;
        var soon = function (ms) { clearTimeout(t); t = setTimeout(function () { try { window._nfRenderSuggest(); } catch (e) {} }, ms || 60); };
        window._nfSuggestSoon = soon;
        var bind = function () {
            var strip = document.getElementById('mediaPreviewStrip');
            var card = document.getElementById('nfEmptyItem');
            if (!strip || !window.MutationObserver) return;
            var mo = new MutationObserver(function () { soon(); });
            mo.observe(strip, { childList: true });
            if (card) mo.observe(card, { attributes: true, attributeFilter: ['style', 'data-open'] });
            document.addEventListener('input', function (e) {
                if (e.target && (e.target.id === 'noteText' || e.target.id === 'nmTextTitle')) soon(400);
            }, true);
            soon();
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
    })();

    // The "Hold ＋ to add a different kind" toast is gone with the tap that
    // needed it: a tap opens the menu now, so there is no second gesture left
    // to teach. Hold still works and the title still says so.

    // ── What the note has to show for itself ────────────────────────────────
    window._nfHasContent = function () {
        return document.querySelectorAll('#noteModal .media-preview-item').length > 0
            || _nfEvtKept().length > 0
            || _nfBkKept().length > 0;
    };

    // The client's mirror of _note_text_from_items (leelamaps.py): the text
    // items that inherit the note's audience, in strip order, title and body
    // joined by a blank line — except a template's answers, which read
    // 'Title: answer', one per line. This feeds the offline queue and the
    // optimistic render only — the server regenerates it authoritatively on
    // every write, and the server's answer is the one that lands in the database.
    window._nfComposeText = function () {
        var reg = window._composerMediaReg || {};
        var keys = (window._tplFieldKeysNow && window._tplFieldKeysNow()) || null;
        var key = window.TplItems ? window.TplItems.key : function (x) { return String(x || '').trim().toLowerCase(); };
        var parts = [], anyText = false;
        document.querySelectorAll('#noteModal .media-preview-item[data-media-id]').forEach(function (el) {
            var m = reg[parseInt(el.dataset.mediaId, 10)];
            // A reader's passage (10-10) is theirs, credited beside the note —
            // never the author's words.
            if (!m || m.media_type !== 'text' || m.added_by) return;
            anyText = true;
            if (m.privacy || m.locals_only || m.is_hidden) return;
            var t = (m.title || '').trim();
            // The words a reader sees: hotlinks as their labels, like the server's copy.
            var b = (window._llHotlinkPlain ? window._llHotlinkPlain((m.specs && m.specs.body) || '') : ((m.specs && m.specs.body) || '')).trim();
            if (keys && t && keys.has(key(t))) { parts.push([b ? t + ': ' + b : t + ':', true]); return; }
            var chunk = (t && b) ? (t + '\n\n' + b) : (t || b);
            if (chunk) parts.push([chunk, false]);
        });
        var out = '';
        parts.forEach(function (p, i) {
            if (i) out += (p[1] && parts[i - 1][1]) ? '\n' : '\n\n';
            out += p[0];
        });
        // A note with no passage at all: the server leaves note.text as sent
        // (_note_text_from_items returns None), so the events' own words are
        // the note's words — what search and the lists read, the shape an
        // imported event's note already has. Bookings lend none (owner 12-03):
        // their names came back as a passage nobody wrote — a stand-in tile,
        // then a real text item seeded from it on the next edit.
        if (!anyText) return _nfEventsText(_nfEvtKept()) || '';
        return out.slice(0, 20000);
    };

    // ── Opening the form ────────────────────────────────────────────────────
    // #nmSecContent is declared above #nmSecMedia — the old form read
    // "write something, then add pictures". The library reads the other way
    // round, so the panel moves. Its original position is recorded so legacy
    // mode restores document order rather than an approximation of it.
    var _contentHome = null;
    function _mountLibrary() {
        var content = document.getElementById('nmSecContent');
        var media   = document.getElementById('nmSecMedia');
        if (!content || !media) return;
        if (!_contentHome) _contentHome = { parent: content.parentNode, next: content.nextSibling };
        // Strip, then the open item's header, then whichever editor is open.
        // The header goes directly under the strip and the passage editor joins
        // the block composers below it, because those rows live INSIDE the
        // media section — leaving the passage outside it put the header under
        // a poll instead of over it.
        _ensureOpenHead();
        _bindEmptyItem();
        var tail = document.getElementById('mediaQuestionRow');
        if (tail && content.previousElementSibling !== tail) tail.insertAdjacentElement('afterend', content);
    }
    window._nfUnmountLibrary = function () {
        var content = document.getElementById('nmSecContent');
        if (content && _contentHome && _contentHome.parent) {
            _contentHome.parent.insertBefore(content, _contentHome.next);
        }
        document.body.classList.remove('nm-lib');
    };

    // The header row above the open editor. Inserted once, into the content
    // panel's body, and reused by every inline type — the poll and link rows
    // are siblings of the strip, so one header above the whole editor area is
    // the only place it can sit for all of them.
    function _ensureOpenHead() {
        if (document.getElementById('nfOpenHead')) return;
        var host = document.getElementById('mediaPreviewStrip');
        if (!host) return;
        var hd = document.createElement('div');
        hd.id = 'nfOpenHead';
        hd.className = 'nf-open-hd';
        hd.innerHTML = '<span class="nf-open-kind" id="nfOpenKind"></span>'
                     // The item's cover picture (11-29). The real file input
                     // lies over the button (the face's iPhone lesson: a
                     // programmatic click on a picker is lost half the time).
                     + '<span class="nf-cover" id="nfCover" style="display:none">'
                     +   '<img id="nfCoverImg" alt="" hidden>'
                     +   '<span class="nf-cover-btn" id="nfCoverBtn" role="button">🖼 <span id="nfCoverWord">Picture</span>'
                     +     '<input type="file" accept="image/*" class="nf-face-input nf-cover-input" id="nfCoverInput" aria-label="Choose a cover picture"></span>'
                     +   '<button type="button" id="nfCoverRm" title="Take the picture off" aria-label="Remove picture" hidden>✕</button>'
                     + '</span>'
                     + '<span class="nf-spacer"></span>'
                     + '<button type="button" id="nfItemArchiveBtn">📦 Archive</button>'
                     + '<button type="button" id="nfItemSettingsBtn" title="Settings for this item">⚙ Settings</button>'
                     + '<button type="button" id="nfOpenClose" title="Put this item away" aria-label="Close item">✕</button>';
        host.insertAdjacentElement('afterend', hd);
        hd.querySelector('#nfCoverInput').addEventListener('change', function () {
            var f = this.files && this.files[0];
            this.value = '';
            if (f) _nfCoverUpload(f);
        });
        hd.querySelector('#nfCoverRm').addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            _nfCoverSet(null);
        });
        hd.querySelector('#nfOpenClose').addEventListener('click', async function (e) {
            e.preventDefault(); e.stopPropagation();
            await window._nfCommitDraft();
            _hideEditors();
            window._nfHidePending();
            window._nfDraft.type = null;
            window._nfPaintOpenHead();
        });
        hd.querySelector('#nfItemArchiveBtn').addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var id = window._nfDraft && window._nfDraft.editingId;
            if (id && window.llSetItemArchived) window.llSetItemArchived(id, !this.dataset.on);
        });
        hd.querySelector('#nfItemSettingsBtn').addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var id = window._nfDraft && window._nfDraft.editingId;
            if (id && window.openMediaDetailDrawer) { window.openMediaDetailDrawer(id); return; }
            // A fresh item (11-04): save what is written, keep the card on it,
            // and open its settings — the tap asked to configure THIS one.
            if (!window._nfDraftFilled()) {
                if (window.showToast) window.showToast('Add this item first, then its settings open here');
                return;
            }
            var t = window._nfDraft.type;
            window._nfCommitDraft().then(function (ok) {
                var m = ok && window._nfLastCommitted;
                if (!m || !window.openMediaDetailDrawer) return;
                if (_nfBlockKinds[t] && window._editBlock && (window._blockRegistry || {})[m.id]) window._editBlock(m.id);
                window.openMediaDetailDrawer(m.id);
            }, function () {});
        });
    }

    // Called at the end of _openNoteModal, for both new notes and edits.
    //
    // It reads the FORM, not the note: by the time this runs the strip has
    // been filled by loadExistingMedia and #noteText by startEdit (or by a
    // draft, or by a template). editingNote itself is a four-field stub —
    // {id, lat, lng, template_json} — so asking it about media or text would
    // get nothing, and asking noteById could get a stale copy of a note the
    // strip already has the current version of.
    // A note written from a template, opened to edit: each of its fields that
    // has no passage yet is a "to fill in" slot again (templates plan 4d).
    function _nfStampedFieldSlots() {
        var id = window._currentEditNoteId;
        var n = id && window.noteById && window.noteById.get(id);
        if (!n || !(n.template_fields || []).length || window._tplStack) return;
        if (window._nfTplSlots.some(function (s) { return s.kind === 'field'; })) return;
        var reg = window._blockRegistry || window._composerMediaReg || {};
        var answered = {};
        document.querySelectorAll('#noteModal .media-preview-item[data-media-id]').forEach(function (el) {
            var m = reg[parseInt(el.dataset.mediaId, 10)];
            if (m && m.media_type === 'text' && m.title && ((m.specs && m.specs.body) || '').trim()) answered[_tplKey(m.title)] = 1;
        });
        var base = 1000;   // after anything already in the note
        n.template_fields.forEach(function (label, k) {
            if (!label || answered[_tplKey(label)]) return;
            window._nfTplSlots.push({ kind: 'field', title: label, hint: '', idx: base + k });
        });
        window._nfTplSeq = base + n.template_fields.length;
        window._nfRenderThingSlots();
    }
    // The profile's open questions (10-03): what the profile note still asks
    // for — a default field not yet written, a mode's object not yet added —
    // laid out as slots on every edit, from the server's profile_setup. Fields
    // the note is stamped with are already slots (_nfStampedFieldSlots);
    // _nfTplLayout asks a shared field once, and a thing slot is not repeated.
    function _nfProfileSlots() {
        var id = window._currentEditNoteId;
        var n = id && window.noteById && window.noteById.get(id);
        var ps = n && n.is_live_profile && n.profile_setup && n.profile_setup.items;
        if (!ps || !ps.length || window._tplStack) return;
        var texts = ps.filter(function (it) { return it && it.type === 'text'; });
        var have = {};
        window._nfThingSlots.forEach(function (s) { have[s.concept_id] = 1; });
        var objs = ps.filter(function (it) { return it && it.type === 'object' && it.concept_id && !have[parseInt(it.concept_id, 10)]; });
        if (texts.length) window._nfTplLayout(texts);
        if (objs.length) window._nfSeedThingSlots(objs, false);
    }
    window._nfOnOpen = function () {
        if (!window._nfEnabled()) { window._nfUnmountLibrary(); _nfLegacyGuard(); return; }
        document.body.classList.add('nm-lib');
        _mountLibrary();
        if (window._nmShowPage) window._nmShowPage('media');
        _nfFoldSettings();
        window._nfDraft = { type: null, editingId: null };
        // A template's slots belong to the note they were laid out for. They
        // are always laid out after the form opens (applyTemplate; the FAB
        // path's timer), so a fresh open starts without them: closing and
        // reopening inside the 350 ms slide-out reuses the dialog without a
        // close event, and the last note's slots used to carry over.
        window._nfTplSlots = []; window._nfTplDone = []; window._nfTplSeq = 0;
        // No block is being edited in a form that has just opened. Closing a
        // note being edited left this pointing at its first passage, and the
        // next NEW note's passage was then written into it (_createBlock
        // updates /api/media/block/<id> when it is set): editing one note,
        // cancelling and writing another overwrote the first one's words.
        // Editing sets it again below, through _editBlock (found 10-02).
        window._editingBlockId = null;
        // …and a NEW note's heading starts empty. The passage editor's title
        // box is shared, and editing a note left that note's heading in it:
        // the next new note opened with it, and its first save made a stray
        // passage. (Its body is reset on open; words left there on purpose,
        // a restored draft or a template, keep their heading.)
        if (!window._currentEditNoteId) {
            var _tt = document.getElementById('nmTextTitle'), _tb = document.getElementById('noteText');
            if (_tt && _tb && !(_tb.value || '').trim()) _tt.value = '';
        }
        _hideEditors();
        window._nfRenderEventTiles();
        window._nfRenderBookingTiles();
        // Slots belong to the note being written. They are cleared when the
        // form CLOSES, not here: a template's slots can be seeded before this
        // runs (opening the form is not synchronous), and clearing them here
        // threw away the object the template was about.
        window._nfRenderThingSlots();
        _nfStampedFieldSlots();
        _nfProfileSlots();

        // The note's first passage, in strip order.
        var firstText = null;
        var reg = window._blockRegistry || {};
        var tiles = document.querySelectorAll('#noteModal .media-preview-item[data-media-id]');
        for (var i = 0; i < tiles.length; i++) {
            var m = reg[parseInt(tiles[i].dataset.mediaId, 10)];
            if (m && m.media_type === 'text' && !m.added_by) { firstText = m.id; break; }
        }
        if (firstText != null && window._editBlock) { window._editBlock(firstText); return; }

        // No passage item, but words already in the box: a note whose text has
        // not been migrated, a restored draft, or a template that just filled
        // it in. Those words are the open item — committing them on Save is
        // what turns them into a row.
        var ta = document.getElementById('noteText');
        // An event-only note's text IS its events' words (_nfComposeText), and
        // startEdit has just put them back in the box. Seeding a passage from
        // them would save the title a second time as a text item.
        var _ed = window._currentEditNoteId && window.noteById
                  ? window.noteById.get(window._currentEditNoteId) : null;
        if (ta && _ed && (_ed.events || []).length &&
            (ta.value || '').trim() === _nfEventsText(_ed.events)) ta.value = '';
        // The same for a note posted before 12-03, whose text was its booking
        // items' names: they have their own tiles, not a passage.
        if (ta && _ed && window._nfBookingNamesText &&
            (ta.value || '').trim() && (ta.value || '').trim() === window._nfBookingNamesText(_ed)) ta.value = '';
        // An Object note's text IS the object's rendered qualities (_thing_text,
        // regenerated server-side by _sync_note_text on every save), and
        // startEdit has just put that rendering back in the box. The object
        // already has its own tile and its own editor — qualities, not free
        // text — so seeding a "passage" from the box would save those same
        // words again as a second, unrelated item. Worse than the event case:
        // nothing here ever clears it, so every future edit stacked one more
        // copy on top of the last (10-03, owner: "can't edit their notes").
        var _hasObjectTile = false;
        for (var j = 0; j < tiles.length; j++) {
            var _mo = reg[parseInt(tiles[j].dataset.mediaId, 10)];
            if (_mo && _mo.media_type === 'object') { _hasObjectTile = true; break; }
        }
        if (ta && _hasObjectTile && (ta.value || '').trim()) ta.value = '';
        // The profile note's words are always derived from its items (the
        // Bio, things, statuses) — never an unmigrated passage. Seeding one
        // from them would save the library's words a second time.
        if (ta && _ed && _ed.is_live_profile) ta.value = '';
        if (ta && (ta.value || '').trim()) {
            window._nfShowEditor('text');
            window._nfDraft.seededFromVirtual = true;
            return;
        }
        // A kind chosen on the map's new-note wheel survives the trip in here.
        // It is a deliberate choice, so it is NOT an automatic open: picking
        // Photo out there should reach the picker, not a card asking again.
        var asked = window._nfOpenAs;
        window._nfOpenAs = null;
        // Unpinned (10-15): the spoke / "Something to say" asked for a note
        // with no pin. Tick the form's own checkbox (the one source the chip,
        // the badge and the payload read) and land in the words.
        if (window._nfOpenUnpinned) {
            window._nfOpenUnpinned = false;
            if (window._setNoLocField) window._setNoLocField(true);
            if (window._nmSyncSectionBadges) window._nmSyncSectionBadges();
            _nfRenderSummary();
            asked = 'text';
        }
        // The profile opens on what it still asks for: its first open slot
        // (the Bio, a mode's object), so setting it up is one tap fewer.
        if (!asked && _ed && _ed.is_live_profile) {
            var _fs = -1;
            for (var q = 0; q < window._nfTplSlots.length; q++) if (window._nfTplSlots[q].kind === 'field') { _fs = q; break; }
            if (_fs >= 0 && window._nfOpenTplSlot) { window._nfOpenTplSlot(_fs); return; }
            if (window._nfThingSlots.length) { window._nfOpenThingSlot(0); return; }
        }
        // A template that brought only objects: the first one is the item.
        if (!asked && window._nfThingSlots.length) { window._nfOpenThingSlot(0); return; }
        // An event-only note opens on its event, not on an empty passage. The
        // events arrive after the form opens, so the card waits for them.
        var _ld = window._evtLoading;
        if (!asked && _ed && (_ed.events || []).length && !tiles.length && window._nfOpenEvent
            && _ld && _ld.id === _ed.id) {
            Promise.resolve(_ld.p).then(function () {
                var d = window._nfDraft || {};
                if (window._currentEditNoteId !== _ed.id || d.type) return;
                if (window._evtGetEvents && window._evtGetEvents().length) window._nfOpenEvent(0);
                else window._nfOpenItem(window._nfDefaultType || 'text', { auto: true });
            });
            return;
        }
        if (asked) { window._nfOpenItem(asked); }
        else { window._nfOpenItem(window._nfDefaultType || 'text', { auto: true }); }
        // The card is still sliding when this runs; the editor is sized to the
        // body it will have, not the body it has mid-transition.
        setTimeout(function () { window._nfFitEditor(); }, 420);
    };

    // The settings panels arrive open — they were a page of their own, where
    // open is right. Under a library they are a tail of nine headings between
    // the writer and the bottom of the sheet, so they arrive folded. (Stage 5
    // moves them into a sheet; until then this is what keeps the form short.)
    var _SETTINGS_SECS = ['Options', 'Details', 'Lists', 'Time', 'Comments', 'Selling', 'Fundraising'];
    function _nfFoldSettings() {
        _SETTINGS_SECS.forEach(function (cap) {
            var body = document.getElementById('nmSec' + cap + 'Body');
            var chev = document.getElementById('nmSec' + cap + 'Chev');
            if (body && body.dataset.nfFolded !== '1') {
                body.style.display = 'none';
                body.dataset.nfFolded = '1';
                if (chev) chev.classList.remove('open');
            }
        });
        _nfEnsureLegacyLink();
    }

    // The way back, at the foot of the form where a setting belongs.
    function _nfEnsureLegacyLink() {
        if (document.getElementById('nfLegacyLink')) return;
        // The last panel in the form — Fundraising was folded into Selling.
        var last = document.getElementById('nmSecSelling');
        if (!last) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'nfLegacyLink';
        b.className = 'nf-legacy-link';
        b.textContent = 'Use the old note form';
        b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            window._nfSetMode('legacy');
        });
        last.insertAdjacentElement('afterend', b);
    }

    // Legacy mode, editing a note that already has passages: #noteText holds
    // the server's joined COPY of them. Saving it would post that copy back as
    // the note's text, and the server would immediately overwrite it from the
    // items again — so the words would look edited and would not be.
    function _nfLegacyGuard() {
        _nfEnsureNewLink();
        var ta = document.getElementById('noteText');
        if (!ta) return;
        var note = window._currentEditNoteId && window.noteById
                   ? window.noteById.get(window._currentEditNoteId) : null;
        var hasItems = !!(note && (note.media || []).some(function (m) { return m.media_type === 'text' && !m.added_by; }));
        ta.readOnly = hasItems;
        ta.title = hasItems ? 'This note keeps its words in the media library — open it in the new form to edit them' : '';
    }

    // …and the way forward, for anyone standing in the old form.
    function _nfEnsureNewLink() {
        if (document.getElementById('nfNewLink')) return;
        // The last panel in the form — Fundraising was folded into Selling.
        var last = document.getElementById('nmSecSelling');
        if (!last) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'nfNewLink';
        b.className = 'nf-legacy-link';
        b.textContent = 'Switch to the new note form';
        b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            window._nfSetMode('library');
        });
        last.insertAdjacentElement('afterend', b);
    }

    // ── The new-note button on the map ──────────────────────────────────────
    // A single tap posted nothing: it opened a sheet asking whether this was a
    // place or a status, with everything else folded behind "More to create".
    // A question before the thing itself. Tap makes a note now, and the hold —
    // the map centre button's gesture, and the form's ＋ — is where choosing a
    // kind lives.
    //
    // The fan carries ONE kind of thing: what a note can start as. It used to
    // carry four — a note, a status, a collection of notes, and people admin —
    // split across two levels by nothing better than what an older sheet had
    // demoted, which is how Group came to sit beside a spreadsheet import.
    // Lists, hunts and imports are already in the feature button; invites and
    // groups are already in People. Each of those had two or more other ways
    // in before this, so the fan stopped offering them rather than losing them.
    //
    // A status came back on 10-15 — as a NOTE. "Unpinned" is a note written
    // without a place (hide_location): its words are a text item in its own
    // library, it reaches people as a card, and it is still one of the kinds a
    // note can start as. The separate status sheet that posted blocks onto the
    // profile pin is gone.
    //
    // What that buys: one level. The arc widens a fan to 190 degrees and lets
    // the spokes give up width down to 46px, so eight fit on the ＋ button;
    // held on a place the fan is back at seven (Unpinned gives way there).

    // _nfOnOpen consumes this, so a kind chosen out here survives the trip
    // through openNewNoteModal into the form.
    // `at` — {lat, lng} — is set when the fan was opened by holding a PLACE on
    // the map rather than by the ＋ button. Every kind the fan offers has to
    // land there; a photo dropped at your GPS fix is not the note you asked
    // for when you held a spot two streets away.
    function _nnOpenNote(at) {
        if (at && window.openNewNoteModal) {
            // Same order the old menu's blank-note item used: read the place,
            // let the menu's own close clear the scratch pin, then open there.
            if (window._closeFabTplMenu) window._closeFabTplMenu();
            window.openNewNoteModal(at.lat, at.lng, 'map');
            return;
        }
        if (window.fabNewNote) window.fabNewNote();
    }
    function _newNoteAs(kind, at) {
        window._nfOpenAs = kind;
        _nnOpenNote(at);
    }
    function _run(fn) {
        // Deferred a turn for the same reason the pickers are: the engine arms
        // swallowNextClick() before pick() runs, and several of these open a
        // dialog whose own first click would be the one it eats.
        setTimeout(function () { try { fn(); } catch (e) {} }, 0);
    }

    // Two rings (owner, 10-31: Booking on this fan too). Eight was one ring's
    // limit, so the fan splits the way the note form's ＋ did on 10-19: tier
    // 1, the inner ring, is what the note IS; tier 2, the outer ring (hud.js
    // spec.upper), is what it DOES. With no room for two rings the engine
    // folds them into one.
    var _NN_PRIMARY = [
        { key: 'note',     label: 'Note',   icon: 'll-i-compose' },
        // A note with no pin (10-15): opens the form on its words with the
        // 🙈 Unpinned chip already on. The map centre stands in for a GPS fix
        // because the point is only ever "where it was written".
        { key: 'unpinned', label: 'Unpinned', icon: 'll-i-messages' },
        // Camera folded into Photo (owner, 10-02, to make room for Event):
        // on a phone, Photo's picker already offers "Take photo", and the
        // note form's ＋ made the same trade on 10-01. _NN_DO.camera stays,
        // so anything that asks for it still gets it.
        { key: 'photo',    label: 'Photo',  icon: 'll-i-browse' },
        { key: 'audio',    label: 'Audio',  icon: 'll-i-messages',
          available: function () { return typeof MediaRecorder !== 'undefined'; },
          why: 'This browser cannot record audio' },
        { key: 'poll',     label: 'Poll',   icon: 'll-i-lists' },
        // Owner, 09-25 #21: "New Line not in new note menu". Drawing a line
        // was only reachable from inside an open composer's template actions.
        // A note that starts as an event: the form opens on its 📅 Event card
        // (the library's event kind, 7d74fd1), dated and timed there.
        { key: 'event',    label: 'Event',  icon: 'll-i-planner', tier: 2 },
        // A note that starts as something to book: the form opens on its 🛎️
        // Booking card (the library's 'service' kind, 10-19).
        { key: 'service',  label: 'Booking', icon: 'll-i-booking', tier: 2 },
        { key: 'line',     label: 'Line',   icon: 'll-i-draw', tier: 2 },
        // Owner, 12-06: holding the New note corner is the note menu, so the
        // things that were buried (Record GPS line inside the composer,
        // Import from photos, the drafts bar) stand on the outer ring. These
        // three are about the person, not a spot: a hold on the MAP leaves
        // them out (placeless, below).
        { key: 'walk',     label: 'Walk',   icon: 'll-i-find', tier: 2, placeless: true },
        { key: 'template', label: 'Template', icon: 'll-i-bookmark', tier: 2 },
        { key: 'import',   label: 'Import photos', icon: 'll-i-browse', tier: 2, placeless: true,
          available: function () { return typeof window.importPhotosAsNotes === 'function'; } },
        { key: 'drafts',   label: 'Drafts', icon: 'll-i-compose', tier: 2, placeless: true,
          available: function () { return _nnDraftCount() > 0; } }
    ];
    function _nnSavedWalk() {
        try {
            var d = JSON.parse(localStorage.getItem('ll_ld_walk') || 'null');
            return !!(d && Array.isArray(d.pts) && d.pts.length &&
                      Date.now() - (d.t || 0) <= 12 * 3600 * 1000);
        } catch (e) { return false; }
    }
    function _nnDraftCount() {
        try {
            var ds = JSON.parse(localStorage.getItem('ll_note_drafts') || '[]');
            return Array.isArray(ds) ? ds.length : 0;
        } catch (e) { return 0; }
    }
    // A ring as it should show NOW: labels that read state (Walk / Resume
    // walk) settled, and a kind that cannot start here (no drafts to pick up)
    // left out rather than drawn dead — Audio keeps the engine's own dimming.
    function _nnTier(n, placed) {
        return _NN_PRIMARY.filter(function (it) {
            if ((it.tier || 1) !== n) return false;
            if (placed && it.placeless) return false;
            if (it.key === 'drafts' || it.key === 'import') {
                try { return it.available(); } catch (e) { return false; }
            }
            return true;
        }).map(function (it) {
            if (it.key !== 'walk') return it;
            return { key: it.key, label: _nnSavedWalk() ? 'Resume walk' : 'Walk', icon: it.icon, tier: 2 };
        });
    }

    // The one door to an unpinned note: the fan's spoke and My Profile's
    // "Something to say" both come through here. Its own locMode skips the
    // GPS gate (the map centre will do) and _nfOnOpen reads the flag to tick
    // the chip and open the text card.
    window._nnNewUnpinned = function () {
        window._nfOpenUnpinned = true;
        if (window._closeFabTplMenu) window._closeFabTplMenu();
        var c = (window.map && window.map.getCenter) ? window.map.getCenter() : { lat: 0, lng: 0 };
        if (window.openNewNoteModal)
            window.openNewNoteModal(window.userLat || c.lat, window.userLng || c.lng, 'unpinned');
    };

    // A kind opened from somewhere other than the fan (the map card's 🧭
    // "Try this" slides): the same door the spoke uses, at no particular place.
    window._nnNewAs = function (kind) {
        var fn = _NN_DO[kind];
        if (!fn) return false;
        if (window._ftMarkUsed) window._ftMarkUsed(kind);
        fn(null);
        return true;
    };

    var _NN_DO = {
        note:     function (at) { _nnOpenNote(at); },
        unpinned: function () { window._nnNewUnpinned(); },
        photo:    function (at) { _newNoteAs('photo', at); },
        camera:   function (at) { _newNoteAs('camera', at); },
        audio:    function (at) { _newNoteAs('audio', at); },
        poll:     function (at) { _newNoteAs('poll', at); },
        event:    function (at) { _newNoteAs('event', at); },
        service:  function (at) { _newNoteAs('service', at); },
        line:     function () {
            _run(function () { window._lineDrawStart && window._lineDrawStart({}); });
        },
        // A recorded walk: the GPS line the composer's "Record GPS line"
        // starts, or the unfinished one saved on this phone, picked up.
        walk:     function () {
            _run(function () {
                if (_nnSavedWalk() && window._ldResumeWalk && window._ldResumeWalk()) return;
                window._lineDrawStart && window._lineDrawStart({ record: true });
            });
        },
        import:   function () {
            _run(function () { window.importPhotosAsNotes && window.importPhotosAsNotes(); });
        },
        // The drafts live in the composer's drafts bar, so open a note and
        // bring that bar up as its panel, list unfolded.
        drafts:   function () {
            _run(function () {
                if (window.fabNewNote) window.fabNewNote();
                var tries = 0;
                (function wait() {
                    var bar = document.getElementById('nmDraftsBar');
                    if (!(bar && bar.innerHTML.trim()) && tries++ < 20) { setTimeout(wait, 100); return; }
                    if (window._nfOpenPanel) window._nfOpenPanel('drafts');
                    var l = document.getElementById('nmDraftsList');
                    if (l) l.style.display = '';
                })();
            });
        },
        template: function (at) {
            // The template list keeps the place too — it opens its own menu,
            // and that menu's location argument is the only thing carrying it.
            _run(function () {
                window._openFabTplMenu && window._openFabTplMenu(
                    at ? { lat: at.lat, lng: at.lng } : undefined);
            });
        },
        // Only ever offered when the fan was opened on a place; see items().
        directions: function (at) {
            if (!at) return;
            _run(function () {
                if (window._placeNavPin) window._placeNavPin(at.lat, at.lng);
                if (window.openNoteDirections)
                    window.openNoteDirections(at.lat, at.lng, 'Dropped pin');
            });
        }
    };

    // NOT guarded on the button existing: this file runs in <head>, where it
    // does not yet. llArcRegister waits for DOMContentLoaded and checks for
    // the anchor itself — the guard that was here registered nothing at all.
    (function () {
        window.llArcRegister && window.llArcRegister({
            id: 'newnote', btn: 'newNoteFabBtn', wheel: 'nnAddWheel', list: null,
            // Nine kinds off the ＋ button, in two rings. Held on the MAP the fan is anchored
            // to a place, and the question widens by exactly one: the old
            // long-press menu was the only door to directions for a dropped
            // pin, and a spoke that exists only when there are coordinates to
            // route to does not make this a menu about two things.
            items:   function () {
                if (!window._mapMenuLoc) return _nnTier(1);
                // Held on a place: Line, Event and Directions all belong to a
                // place. Audio gives way there (Camera did, before it folded
                // into Photo): a recording made now, of wherever you stand, is
                // the kind least about a spot picked on the map — and Unpinned
                // is a note for nowhere, so it is not a note for the spot you
                // held. The ＋ button keeps both.
                return _nnTier(1, true).filter(function (it) { return it.key !== 'audio' && it.key !== 'unpinned'; });
            },
            // The outer ring: the kinds that DO something, and — held on a
            // place — Directions to it.
            upper:   function () {
                if (!window._mapMenuLoc) return _nnTier(2);
                return _nnTier(2, true).concat([{ key: 'directions', label: 'Directions', icon: 'll-i-north' }]);
            },
            // Nothing is "current": this anchor makes things, it does not sit
            // in a state. An empty array means no spoke is ringed.
            current: function () { return []; },
            pick:    function (item) {
                // Read the place SYNCHRONOUSLY. The engine tears the wheel down
                // before it calls pick, and the teardown clears this a turn
                // later — so anything deferred past here would find it gone.
                var at = window._mapMenuLoc;
                var fn = _NN_DO[item.key];
                if (window._ftMarkUsed) window._ftMarkUsed(item.key);
                if (fn) fn(at);
            },
            tap:     function () { _nnHint(); window.fabNewNote && window.fabNewNote(); },
            // Bottom-right corner: the fan hangs up and to the left, the mirror
            // of the quick-search button's down-and-right from the other side.
            arc: { ax: 0.5, ay: 0, a0: 186, a1: 274, rMin: 96, rMax: 136, rPad: 40, clamp: true },
            // Opened on a place instead, the fan has room on both sides, so it
            // arcs symmetrically over the spot rather than hanging off a
            // corner — and the spot itself stays visible under it.
            arcAt: { ax: 0.5, ay: 0, a0: 215, a1: 325, rMin: 92, rMax: 128, rPad: 40, clamp: true },
            surface: 'docks'
        });
        // The llFeatureDismiss wrapper that used to live here reset the fan's
        // level, and there are no levels now. It is gone rather than left
        // wrapping the engine's dismiss to do nothing — note-form.js already
        // monkey-patches that function once, and one is enough.
    }());

    // Its own count, not the note form's: bcc205c deleted the form's hint and
    // took the shared _HINT_TIMES with it, and from then every TAP on this
    // button threw a ReferenceError here — before fabNewNote() — so the ＋ did
    // nothing at all on a tap. A constant this function reads lives beside it.
    var _NN_HINT_KEY = 'll_nn_hold_hint', _NN_HINT_TIMES = 3;
    function _nnHint() {
        var n = 0;
        try { n = parseInt(localStorage.getItem(_NN_HINT_KEY) || '0', 10) || 0; } catch (e) { return; }
        if (n >= _NN_HINT_TIMES) return;
        try { localStorage.setItem(_NN_HINT_KEY, String(n + 1)); } catch (e) {}
        // The ＋ became the bottom bar's Post slot (10-31), and that slot the
        // fixed New note corner (12-06), whose hold fans every kind.
        if (window.showToast) window.showToast('Hold New note for lines, walks, templates…', 2400);
    }
    window._llPostHint = _nnHint;

    // The kinds, as the bottom bar's Post slot lists them on a swipe up: the
    // same spokes the ＋ fanned, through the same doors, at no particular
    // place. A row cannot be dimmed, so a kind this browser cannot start
    // (Audio without MediaRecorder) is left out rather than listed dead.
    window._llPostKinds = function () {
        return _nnTier(1).concat(_nnTier(2)).filter(function (it) {
            try { return !it.available || it.available(); } catch (e) { return false; }
        }).map(function (it) {
            return { key: it.key, label: it.label, icon: it.icon,
                     run: function () {
                         if (window._ftMarkUsed) window._ftMarkUsed(it.key);
                         var fn = _NN_DO[it.key];
                         if (fn) fn(null);
                     } };
        });
    };

    // ── The settings anchor: the arc engine's fifth ─────────────────────────
    // Four panels — Labels, Time, Comments & byline, Fundraiser — used to
    // stack under the privacy one, each a header to read and decide about
    // before reaching the words. They are SETTINGS: changed occasionally,
    // left alone the rest of the time. One anchor holds them now, fanned by
    // the same gesture every other anchor uses, and a panel joins the form
    // only once it has been asked for.
    //
    // Privacy is deliberately not among them. "Who can see it" is not a thing
    // you leave alone; it is part of writing the note.
    var _NM_SETTINGS = [
        { key: 'details',  label: 'Labels',  icon: 'll-i-filter' },
        { key: 'time',     label: 'Time',    icon: 'll-i-clock' },
        { key: 'comments', label: 'Replies', icon: 'll-i-messages' },
        { key: 'selling',  label: 'Selling', icon: 'll-i-loops' },
        { key: 'contract', label: 'Contract', icon: 'll-i-lists' }
    ];
    // Booking left the settings (owner 12-04): services are booking items in
    // the media library now. #nmSecBooking stays in the page for booking.js.
    var _NM_SEC_ID = { details: 'nmSecDetails', time: 'nmSecTime',
                       comments: 'nmSecComments', selling: 'nmSecSelling', contract: 'nmSecContract' };

    // Reveal it, open it, and put it where the eye is. A panel that appears
    // below the fold has answered the tap with nothing a writer can see.
    function _nmShowSetting(key) {
        var el = document.getElementById(_NM_SEC_ID[key]);
        if (!el) return;
        el.classList.add('nm-shown');
        if (window._nmOpenSection) window._nmOpenSection(key);
        // After the reveal, not before: the panel has no height until it is in.
        setTimeout(function () {
            try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
        }, 30);
    }
    window._nmShowSetting = _nmShowSetting;

    // What each spoke has to say for itself — the same summaries the folded
    // headers wear, so the fan answers "did I change anything in there?"
    // without opening anything.
    function _nmSettingMarks() {
        var out = {};
        Object.keys(_NM_SEC_ID).forEach(function (k) {
            var cap = k.charAt(0).toUpperCase() + k.slice(1);
            var b = document.getElementById('nmSec' + cap + 'Badge');
            var el = document.getElementById(_NM_SEC_ID[k]);
            // A dot, not a count: these badges are words ("cart on · pool"),
            // and the engine's badge slot is a number's worth of room.
            if ((b && (b.textContent || '').trim()) ||
                (el && el.classList.contains('nm-shown'))) out[k] = 1;
        });
        return out;
    }

    (function () {
        window.llArcRegister && window.llArcRegister({
            id: 'nmsettings', btn: 'nmSettingsBtn', wheel: 'nmSettingsWheel', list: null,
            items:   function () { return _NM_SETTINGS; },
            current: function () { return []; },
            unseen:  _nmSettingMarks,
            pick:    function (item) { _nmShowSetting(item.key); },
            // Tap opens it too, for the same reason the ＋ does: the menu is
            // the button's whole job, and a job you have to be taught twice
            // is the wrong one.
            tap:     function () {
                // The library form: a menu of every setting, each saying what
                // it is set to, each opening its own panel (owner, 09-29).
                if (document.body.classList.contains('nm-lib') && window._nfOpenSettings) {
                    window._nfOpenSettings();
                    return;
                }
                if (window.llArcFan && window.llArcFan('nmsettings')) return;
                _nmShowSetting('details');
            },
            // In the HEADER now, near the right — so the fan hangs DOWN and to
            // the left, off the button's bottom edge (ay 1), which is the map
            // button's shape from the other corner. It fanned up-and-right
            // when it stood mid-form; a header anchor that fanned upward would
            // open into the drag handle and the map behind it.
            arc:     { ax: 0.5, ay: 1, a0: 186, a1: 84, rMin: 88, rMax: 126,
                       rPad: 40, clamp: true },
            blockWhenViewOpen: false,
            surface: 'composer'
        });
    }());


    // ── One screen: settings in their own panels (owner, 09-29) ─────────────
    // "The new note form should be one screen, no scroll … note settings can
    // open separate panels per each setting structure, and the menu can show
    // a small summary of select configurations so the author can check what
    // they already set without going into the panels again."
    //
    // The form keeps what you WRITE: the header, the item card, a row of
    // summary chips and the place row. Everything else is a setting, and each
    // setting is a panel laid over the card (the way the pin sheet and the
    // sharing sheet already are). ⚙ opens a menu of them, each row saying
    // what it is set to; a chip in the form opens its panel directly.
    //
    // The panels are the form's own sections, MOVED in and back out, so every
    // input keeps its id and the save reads it exactly as before.
    var _NF_GROUPS = [
        { key: 'options',  sec: 'nmSecOptions',  icon: '👥', label: 'Audience' },
        { key: 'time',     sec: 'nmSecTime',     icon: '🕒', label: 'Time' },
        { key: 'selling',  sec: 'nmSecSelling',  icon: '🛒', label: 'Selling' },
        { key: 'contract', sec: 'nmSecContract', icon: '📜', label: 'Contract' },
        { key: 'comments', sec: 'nmSecComments', icon: '💬', label: 'Replies & byline' },
        { key: 'details',  sec: 'nmSecDetails',  icon: '🏷️', label: 'Labels' },
        { key: 'marker',   icon: '📍', label: 'Marker' },
        { key: 'line',     sec: 'nmLineChip',    icon: '🧵', label: 'Line', only: function () { return !!window._pendingLine; } },
        { key: 'drafts',   sec: 'nmDraftsBar',   icon: '📝', label: 'Unfinished drafts', only: function () { return _nfDraftCount() > 0; } },
        { key: 'template', icon: '🗂', label: 'Templates' },
        { key: 'folder',   icon: '📁', label: 'New folder' },
        { key: 'legacy',   icon: '↩', label: 'Use the old note form' }
    ];
    function _txt(id) { var e = document.getElementById(id); return e ? (e.textContent || '').trim() : ''; }
    function _ck(id) { var e = document.getElementById(id); return !!(e && e.checked); }
    // The chip row, repainted from outside (the profile-audience chips).
    window._nfRenderSummary = function () { _nfRenderSummary(); };
    function _nfDraftCount() {
        var bar = document.getElementById('nmDraftsBar');
        if (!bar || bar.style.display === 'none' || !bar.innerHTML.trim()) return 0;
        var m = /(\d+)/.exec(bar.textContent || '');
        return m ? parseInt(m[1], 10) : 0;
    }
    // A date as a person says it: '2026-10-09' → 'Oct 9' ('Sat Oct 4' with the
    // weekday). Read as a local calendar date, never through UTC, so it cannot
    // slip a day west of Greenwich.
    window._llShortDate = function (ymd, withDay) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
        if (!m) return ymd || '';
        var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
        var o = { month: 'short', day: 'numeric' };
        if (withDay) o.weekday = 'short';
        try { return d.toLocaleDateString(window._llLocale || undefined, o).replace(',', ''); } catch (e) { return ymd; }
    };
    // A season window as a person says it: ('06-01','08-31') → 'Jun 1 – Aug 31' (10-05).
    window._llSeasonLabel = function (ss, se) {
        var M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        function f(x) { var m = /^(\d{2})-(\d{2})$/.exec(x || ''); return m ? M[+m[1] - 1] + ' ' + (+m[2]) : ''; }
        return (ss && se) ? f(ss) + ' – ' + f(se) : '';
    };
    // When an event is, in one line: "Sat Oct 4 · 10:00", "+2 dates" after it
    // when there are more. '' when nothing is dated yet.
    window._llEventsWhen = function (evs) {
        var dated = (evs || []).filter(function (e) { return e && e.event_date; })
            .sort(function (a, b) { return (a.event_date + (a.start_time || '')).localeCompare(b.event_date + (b.start_time || '')); });
        if (!dated.length) return '';
        var f = dated[0];
        var s = window._llShortDate(f.event_date, true) + (f.start_time ? ' · ' + String(f.start_time).slice(0, 5) : '');
        if (dated.length > 1) s += ' +' + (dated.length - 1) + (dated.length === 2 ? ' date' : ' dates');
        return s;
    };

    // What each group is set to, in a few words; '' when it is all default.
    function _nfSummary(key) {
        if (window._nmSyncSectionBadges) try { window._nmSyncSectionBadges(); } catch (e) {}
        switch (key) {
        case 'options':
        case 'options-extra': {
            // The profile note: the chip says who may read the profile; the
            // pin's audience is not this form's to summarise.
            if (window._nmProfilePrivacy) {
                return 'Profile: ' + ({ public: 'Everyone', friends: 'Friends', private: 'Only me' }[window._nmProfilePrivacy] || 'Everyone');
            }
            var sel = document.getElementById('privacyNetwork');
            var bits = key === 'options-extra' ? [] : [sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text : 'Friends'];
            // The chips beside the picker already say these two; the Sharing
            // chip saying them again would be the same fact twice in a row.
            if (key === 'options' && _ck('localsOnlyCheck')) bits.push('🧭 locals only');
            if (key === 'options' && _ck('hideLocationCheck')) bits.push('unpinned');
            var ex = (window._noteExceptions || []).length;
            if (ex) bits.push(ex + (ex === 1 ? ' exception' : ' exceptions'));
            var co = (window._pendingCoAuthors || []).length || parseInt(_txt('noteCoAuthorCount'), 10) || 0;
            if (co) bits.push(co + (co === 1 ? ' co-author' : ' co-authors'));
            // Mature content lives in Audience now (12-04).
            if (_ck('noteMatureToggle')) bits.push('mature');
            return bits.join(' · ');
        }
        case 'time': {
            // Events are items in the library now, with tiles of their own, so
            // this says only what the Time panel still holds, and says WHEN
            // ("Archives Oct 9"), not that something is switched on.
            var tb = [];
            if (_ck('noteOpenHoursEnabled')) tb.push('Open hours');
            var am = (document.getElementById('noteArchiveMode') || {}).value;
            if (am === 'never') tb.push('Stays on the map');
            if (am === 'date') {
                var ad = (document.getElementById('noteArchiveDate') || {}).value;
                tb.push('Archives ' + (ad ? window._llShortDate(ad) : 'on a date'));
            }
            // Publish later / repeat / season (10-05): say WHEN, as above.
            var pm = (document.getElementById('notePublishMode') || {}).value;
            var pa = (document.getElementById('notePublishAt') || {}).value || '';
            if (pm === 'later') {
                var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(pa);
                tb.push('Publishes ' + (m ? window._llShortDate(m[1]) + ' · ' + (+m[2] % 12 || 12) + ':' + m[3] + (+m[2] >= 12 ? ' PM' : ' AM') : 'later'));
            }
            var rp = (document.getElementById('noteRepeatEvery') || {}).value;
            if (rp) tb.push('Repeats ' + rp);
            var sen = document.getElementById('noteSeasonEnabled');
            var sst = (document.getElementById('noteSeasonStart') || {}).value, sen2 = (document.getElementById('noteSeasonEnd') || {}).value;
            if (sen && sen.checked && sst && sen2) {
                tb.push('In season ' + window._llSeasonLabel(sst, sen2)
                        + (((document.getElementById('noteSeasonOff') || {}).value === 'hide') ? ' · hidden out of season' : ''));
            }
            return tb.join(' · ');
        }
        case 'booking':  return window.llBooking ? window.llBooking.summary() : '';
        case 'selling':  return _txt('nmSecSellingBadge');
        case 'contract': return _txt('nmSecContractBadge');
        case 'comments': {
            var c = [];
            if (_txt('nmSecCommentsBadge')) c.push(_txt('nmSecCommentsBadge'));
            // The byline switches read "show", so an unticked one is a choice.
            if (document.getElementById('noteShowDist') && !_ck('noteShowDist')) c.push('no distance');
            if (document.getElementById('noteShowDate') && !_ck('noteShowDate')) c.push('no date');
            return c.join(' · ');
        }
        case 'details': {
            var n = document.querySelectorAll('#clItemList > *').length;
            return n ? n + (n === 1 ? ' label' : ' labels') : '';
        }
        case 'marker': {
            var st = (document.getElementById('noteMarkerStyle') || {}).value || 'circle';
            var em = (document.getElementById('noteEmoji') || {}).value || '📍';
            var col = (document.getElementById('notePinColor') || {}).value;
            return em + ' ' + st + (col ? '' : ' · auto colour');
        }
        case 'line': {
            var L = window._pendingLine;
            if (!L) return '';
            return (L.pts ? L.pts.length + ' points' : 'drawn') + (L.fill ? ' · area' : '');
        }
        case 'drafts': { var d = _nfDraftCount(); return d ? d + ' to pick up' : ''; }
        case 'template': return window._activeTplDisplayName || '';
        }
        return '';
    }

    var _home = {};          // where each moved section lives in the form
    var _cur = null;         // the group whose panel is open
    function _host() {
        var h = document.getElementById('nfPanelHost');
        if (h) return h;
        var modal = document.getElementById('noteModal');
        if (!modal) return null;
        h = document.createElement('div');
        h.id = 'nfPanelHost';
        h.setAttribute('role', 'dialog');
        h.hidden = true;
        h.innerHTML = '<div class="nf-panel-hdr"><button type="button" class="nf-panel-back">‹ Settings</button>'
                    + '<span class="nf-panel-title"></span><button type="button" class="nf-panel-done">Done</button></div>'
                    + '<div class="nf-panel-body ll-scroll"></div>';
        modal.appendChild(h);
        h.querySelector('.nf-panel-back').addEventListener('click', function () {
            if (h.dataset.mode === 'item') { _nfSheetDone(); return; }
            _nfPutBack(); _nfMenu();
        });
        h.querySelector('.nf-panel-done').addEventListener('click', function () {
            if (h.dataset.mode === 'item') { _nfSheetDone(); return; }
            window._nfCloseSettings();
        });
        return h;
    }
    // A section back where it lives, as it was.
    function _nfPutBack() {
        if (!_cur) return;
        var g = _cur; _cur = null;
        var el = g.sec && document.getElementById(g.sec);
        var home = _home[g.key];
        if (el && home && home.parent) {
            if (home.next && home.next.parentNode === home.parent) home.parent.insertBefore(el, home.next);
            else home.parent.appendChild(el);
            el.classList.remove('nf-in-panel');
            var body = document.getElementById(g.sec + 'Body');
            if (body && home.bodyDisp !== undefined) body.style.display = home.bodyDisp;
        }
        _nfRenderSummary();
    }
    function _nfMenu() {
        var h = _host(); if (!h) return;
        h.hidden = false;
        document.body.classList.add('nf-panel-up');
        h.classList.add('nf-menu');
        h.querySelector('.nf-panel-back').style.visibility = 'hidden';
        h.querySelector('.nf-panel-title').textContent = 'Settings for this note';
        var b = h.querySelector('.nf-panel-body');
        b.innerHTML = '';
        _NF_GROUPS.forEach(function (g) {
            if (g.only && !g.only()) return;
            if (g.sec && g.key !== 'drafts' && g.key !== 'line' && !document.getElementById(g.sec)) return;
            var sum = _nfSummary(g.key);
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'nf-set-row' + (sum ? ' nf-set-on' : '');
            row.dataset.key = g.key;
            row.innerHTML = '<span class="nf-set-ic"></span><span class="nf-set-txt"><span class="nf-set-lbl"></span>'
                          + '<span class="nf-set-sum"></span></span><span class="nf-set-chev">›</span>';
            row.querySelector('.nf-set-ic').textContent = g.icon;
            row.querySelector('.nf-set-lbl').textContent = g.label;
            row.querySelector('.nf-set-sum').textContent = sum || (g.key === 'legacy' || g.key === 'template' || g.key === 'folder' ? '' : 'Not set');
            row.addEventListener('click', function () { window._nfOpenPanel(g.key); });
            b.appendChild(row);
        });
    }
    window._nfOpenSettings = function () {
        if (!document.body.classList.contains('nm-lib')) return;
        if (_nfSheetOn()) { _nfSheetDone().then(window._nfOpenSettings); return; }
        _nfPutBack();
        _nfMenu();
    };
    window._nfCloseSettings = function () {
        _nfSheetRelease();
        _nfPutBack();
        var h = document.getElementById('nfPanelHost');
        if (h) h.hidden = true;
        document.body.classList.remove('nf-panel-up');
        _nfRenderSummary();
    };
    window._nfOpenPanel = function (key) {
        var g = _NF_GROUPS.filter(function (x) { return x.key === key; })[0];
        if (!g) return;
        // The ones that are already their own place, or a way out.
        if (key === 'marker')   { window._nfCloseSettings(); if (window._openPinDesign || window._togglePinDesign) (window._togglePinDesign)(); return; }
        if (key === 'template') { window._nfCloseSettings(); if (window.toggleTemplatePicker) window.toggleTemplatePicker(); return; }
        if (key === 'legacy')   { window._nfCloseSettings(); if (window._nfSetMode) window._nfSetMode('legacy'); return; }
        if (key === 'folder')   { window._nfCloseSettings(); if (window._mediaNewFolder) window._mediaNewFolder(); return; }
        var el = g.sec && document.getElementById(g.sec);
        if (!el) return;
        if (_nfSheetOn()) { _nfSheetDone().then(function () { window._nfOpenPanel(key); }); return; }
        _nfPutBack();
        var h = _host(); if (!h) return;
        h.hidden = false;
        document.body.classList.add('nf-panel-up');
        h.classList.remove('nf-menu');
        h.querySelector('.nf-panel-back').style.visibility = '';
        h.querySelector('.nf-panel-title').textContent = g.icon + ' ' + g.label;
        var b = h.querySelector('.nf-panel-body');
        b.innerHTML = '';
        var body = document.getElementById(g.sec + 'Body');
        _home[key] = {parent: el.parentNode, next: el.nextSibling, bodyDisp: body ? body.style.display : undefined};
        el.classList.add('nf-in-panel');
        el.classList.add('nm-shown');
        if (body) body.style.display = '';
        if (window._nmOpenSection && g.sec.indexOf('nmSec') === 0) try { window._nmOpenSection(key); } catch (e) {}
        b.appendChild(el);
        b.scrollTop = 0;
        _cur = g;
        // Booking draws for where it is: in the library its services are
        // items there, so the panel lists a count, not the services (10-19).
        if (key === 'booking' && window.llBooking && window.llBooking.formRefresh) window.llBooking.formRefresh();
    };

    // ── The summary row in the form: what is set, one tap from its panel ────
    function _nfRenderSummary() {
        if (!document.body.classList.contains('nm-lib')) return;
        var row = document.getElementById('nfSummary');
        if (!row) {
            var media = document.getElementById('nmSecMedia');
            if (!media || !media.parentNode) return;
            row = document.createElement('div');
            row.id = 'nfSummary';
            row.setAttribute('aria-label', 'What this note is set to');
            media.parentNode.insertBefore(row, media.nextSibling);
        }
        row.innerHTML = '';
        // Who sees it is chosen right here, under the library, in one word
        // (owner, 09-30: "less wordy … just under the media library, without
        // having to scroll"): the chip IS the audience picker, driving the
        // form's own #privacyNetwork so its handler keeps the radios in step.
        var dd = document.getElementById('privacyNetwork');
        if (dd) {
            var aud = document.createElement('label');
            aud.className = 'nf-chip nf-chip-aud';
            aud.title = 'Who can see it';
            var ic = document.createElement('span'); ic.textContent = '👥'; ic.setAttribute('aria-hidden', 'true');
            var sl = document.createElement('select');
            sl.className = 'nf-aud-sel';
            sl.setAttribute('aria-label', 'Who can see it');
            Array.prototype.forEach.call(dd.options, function (o) {
                var x = document.createElement('option'); x.value = o.value; x.textContent = o.textContent; sl.appendChild(x);
            });
            sl.value = dd.value;
            sl.addEventListener('change', function () {
                dd.value = sl.value;
                dd.dispatchEvent(new Event('change', {bubbles: true}));
            });
            aud.appendChild(ic); aud.appendChild(sl);
            row.appendChild(aud);
            // Who else may add to the library (10-10), in view (owner, 10-13:
            // "where is the setting?"), second in the row so a phone shows it
            // without scrolling the row sideways. The chip IS the picker: it drives the
            // form's own #noteMediaContrib, so the Replies panel, the badge and
            // the save payload keep reading the one source. Every note, the
            // profile included.
            var mcSel = document.getElementById('noteMediaContrib');
            if (mcSel) {
                var mc = document.createElement('label');
                mc.className = 'nf-chip nf-chip-aud';
                mc.dataset.tog = 'mediaContrib';
                mc.title = 'Who else can add photos, links and words to this note';
                var mcIc = document.createElement('span'); mcIc.textContent = '➕'; mcIc.setAttribute('aria-hidden', 'true');
                var mcS = document.createElement('select');
                mcS.className = 'nf-aud-sel';
                mcS.setAttribute('aria-label', 'Who else can add to this note');
                [['anyone', 'Anyone can add'], ['friends', 'Friends can add'],
                 ['locals', 'People here can add'], ['off', 'No additions']].forEach(function (o) {
                    var x = document.createElement('option'); x.value = o[0]; x.textContent = o[1]; mcS.appendChild(x);
                });
                mcS.value = mcSel.value || 'anyone';
                mcS.addEventListener('change', function () {
                    mcSel.value = mcS.value;
                    mcSel.dispatchEvent(new Event('change', {bubbles: true}));
                    _nfRenderSummary();
                });
                mc.appendChild(mcIc); mc.appendChild(mcS);
                row.appendChild(mc);
                var rvCk = document.getElementById('noteMediaContribReview');
                var rvChip = null;
                if (rvCk && mcSel.value !== 'off') {
                    var rv = document.createElement('button');
                    rv.type = 'button';
                    rv.className = 'nf-chip nf-chip-tog' + (rvCk.checked ? ' nf-chip-on' : '');
                    rv.dataset.tog = 'noteMediaContribReview';
                    rv.setAttribute('aria-pressed', rvCk.checked ? 'true' : 'false');
                    rv.title = 'What readers add waits for your OK before anyone else sees it';
                    rv.textContent = '✅ Approve first';
                    rv.addEventListener('click', function () {
                        rvCk.checked = !rvCk.checked;
                        rvCk.dispatchEvent(new Event('change', {bubbles: true}));
                        _nfRenderSummary();
                    });
                    row.appendChild(rv);
                    rvChip = rv;
                }
                // How close a reader must be to add at all (owner, 10-27).
                // Same contract as the chip above: it drives the form's own
                // #noteMediaContribKm, so the panel, the payload and the badge
                // keep reading one source. Not offered on a note with no place
                // — the server ignores a limit it cannot measure.
                // The hidden select's labels are written in the reader's own
                // units by _nmSyncMediaContrib; run it before copying them.
                if (window._nmSyncMediaContrib) window._nmSyncMediaContrib();
                var kmSel = document.getElementById('noteMediaContribKm');
                var _unpinned = !!(document.getElementById('hideLocationCheck') || {}).checked;
                if (kmSel && mcSel.value !== 'off' && !_unpinned) {
                    var km = document.createElement('label');
                    km.className = 'nf-chip nf-chip-aud';
                    km.dataset.tog = 'mediaContribKm';
                    km.title = 'How close a reader must be to add to this note';
                    var kmIc = document.createElement('span'); kmIc.textContent = '📍'; kmIc.setAttribute('aria-hidden', 'true');
                    var kmS = document.createElement('select');
                    kmS.className = 'nf-aud-sel';
                    kmS.setAttribute('aria-label', 'How close a reader must be to add');
                    Array.prototype.forEach.call(kmSel.options, function (o) {
                        var x = document.createElement('option'); x.value = o.value; x.textContent = o.textContent; kmS.appendChild(x);
                    });
                    kmS.value = kmSel.value;
                    kmS.addEventListener('change', function () {
                        kmSel.value = kmS.value;
                        kmSel.dispatchEvent(new Event('change', {bubbles: true}));
                        _nfRenderSummary();
                    });
                    km.appendChild(kmIc); km.appendChild(kmS);
                    // A limit that is SET is a live constraint readers meet, so
                    // it goes where a phone shows it without dragging the row
                    // sideways (the 10-13 rule for the ➕ chip); "any
                    // distance", the default, waits at the end.
                    if (kmSel.value && rvChip) row.insertBefore(km, rvChip);
                    else row.appendChild(km);
                }
            }
            // Where it can be seen: two one-tap switches beside who (10-08 —
            // "one tap to adjust, control never hidden"). Each drives the
            // form's own checkbox, so the panel, the payload and the badges
            // keep reading the one source. Not on the profile (its place is
            // set from the map) and No location not on a line (a line IS where).
            if (!window._nmProfilePrivacy) {
                var _tog = function (id, icon, label, title) {
                    var cb = document.getElementById(id);
                    if (!cb) return;
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'nf-chip nf-chip-tog' + (cb.checked ? ' nf-chip-on' : '');
                    b.dataset.tog = id;
                    b.setAttribute('aria-pressed', cb.checked ? 'true' : 'false');
                    b.title = title;
                    b.textContent = icon + ' ' + label;
                    b.addEventListener('click', function () {
                        cb.checked = !cb.checked;
                        cb.dispatchEvent(new Event('change', {bubbles: true}));
                        _nfRenderSummary();
                    });
                    row.appendChild(b);
                    // Switched ON, the chip is news — it moves up beside the
                    // audience, where a phone shows it without scrolling the
                    // row (measured 10-15: behind the two readers-add chips it
                    // sat off-screen, and an unpinned note looked pinned).
                    if (cb.checked && typeof aud !== 'undefined' && aud && aud.parentNode === row)
                        row.insertBefore(b, aud.nextSibling);
                };
                // 🧭 Locals only (10-28: one name everywhere — it was "📍 Only
                // here" here, "Strictly locals" in the panel and "locals" in the
                // badge, and 📍 is every pin's emoji). The tip says the real
                // radius: "at this spot" was wrong at the 5 km default.
                var _locOn = _ck('localsOnlyCheck');
                var _locR = window._localsRadiusGet ? window._localsRadiusGet(document.getElementById('localsRadiusInput')) : null;
                var _locL = parseInt((document.getElementById('localsLingerSelect') || {}).value, 10) || 60;
                _tog('localsOnlyCheck', '🧭', 'Locals only',
                     window._llLocalsDetail ? window._llLocalsDetail(_locR || 5, _locL) : 'Only people near the pin can see it');
                // Switched on, how near and for how long sit right beside it,
                // one tap from the box that sets them — they used to be behind
                // the Sharing chip, whose label never mentioned them.
                if (_locOn) {
                    var lc = document.createElement('button');
                    lc.type = 'button';
                    lc.className = 'nf-chip nf-chip-aud-more nf-chip-set';
                    lc.dataset.key = 'localsCfg';
                    lc.title = 'How near, and for how long after they leave';
                    lc.textContent = window._llLocalsShort ? window._llLocalsShort(_locR || 5, _locL) : 'Radius';
                    lc.addEventListener('click', function () {
                        window._nfOpenPanel('options');
                        // Shown and flashed, not focused: focus would throw the
                        // phone keyboard up over the panel it just opened.
                        setTimeout(function () {
                            var r = document.getElementById('localsRadiusInput');
                            if (!r) return;
                            try { r.scrollIntoView({block: 'center'}); } catch (e) {}
                            r.style.transition = 'box-shadow 300ms';
                            r.style.boxShadow = '0 0 0 3px #2dd4bf';
                            setTimeout(function () { r.style.boxShadow = ''; }, 1200);
                        }, 120);
                    });
                    var _locChip = row.querySelector('[data-tog="localsOnlyCheck"]');
                    if (_locChip && _locChip.nextSibling) row.insertBefore(lc, _locChip.nextSibling);
                    else row.appendChild(lc);
                }
                if (!window._pendingLine) _tog('hideLocationCheck', '🙈', 'Unpinned', 'No pin on the map: a card for people nearby and your friends, and by link');
                // 🌐 Global (10-08): only on a note that earned it by resonating
                // where it is. Its own state, not a form field — a tap saves it.
                var _eid = window._currentEditNoteId;
                var _en = _eid && window.noteById && window.noteById.get(_eid);
                var _rs = _en && _en.reach_state;
                if (_rs === 'wide' || _rs === 'prompted' || _rs === 'declined') {
                    var gb = document.createElement('button');
                    gb.type = 'button';
                    gb.className = 'nf-chip nf-chip-tog' + (_rs === 'wide' ? ' nf-chip-on' : '');
                    gb.dataset.tog = 'reach';
                    gb.setAttribute('aria-pressed', _rs === 'wide' ? 'true' : 'false');
                    gb.title = 'Shared widely: shows as a 🌐 Global card to people far from here';
                    gb.textContent = '🌐 Global';
                    gb.addEventListener('click', function () {
                        var want = _en.reach_state !== 'wide';
                        fetch('/api/notes/' + _eid + '/reach', {method: 'POST', headers: {'Content-Type': 'application/json'},
                                                                body: JSON.stringify({wide: want})})
                            .then(function (r) { return r.json(); })
                            .then(function (d) {
                                if (!d || !d.reach_state) throw new Error('reach');
                                _en.reach_state = d.reach_state; _en.is_global = d.reach_state === 'wide';
                                if (window.showToast) window.showToast(_en.is_global ? '🌐 Shared widely' : 'Kept local');
                                _nfRenderSummary();
                            })
                            .catch(function () { if (window.showToast) window.showToast('Could not change that just now'); });
                    });
                    row.appendChild(gb);
                }
            }
            // Sharing, locals-only and co-authors: one small chip saying what is
            // set among them, opening their panel.
            var ex = _nfSummary('options-extra');
            var more1 = document.createElement('button');
            more1.type = 'button';
            more1.className = 'nf-chip nf-chip-aud-more' + (ex ? ' nf-chip-set' : '');
            more1.textContent = ex || 'Sharing';
            more1.title = 'Sharing exceptions, locals radius, co-authors';
            more1.addEventListener('click', function () { window._nfOpenPanel('options'); });
            row.appendChild(more1);
        }
        // Every setting is in view (templates plan 4b): a set one says what it
        // is set to, an unset one is a dim chip with its name, and either is one
        // tap from its own panel. Marker, a new folder and the old form are
        // things to DO, not settings, so they stay in the header ⚙ menu.
        var unset = [];
        _NF_GROUPS.forEach(function (g) {
            if (g.key === 'legacy' || g.key === 'marker' || g.key === 'folder') return;
            if (g.key === 'options' && dd) return;       // the picker above
            if (g.only && !g.only()) return;
            if (g.sec && g.key !== 'drafts' && g.key !== 'line' && !document.getElementById(g.sec)) return;
            var sum = _nfSummary(g.key);
            if (!sum && g.key !== 'options') { unset.push(g); return; }
            var c = document.createElement('button');
            c.type = 'button';
            c.className = 'nf-chip' + (g.key === 'options' ? ' nf-chip-aud' : '');
            c.dataset.key = g.key;
            c.title = g.label + ': ' + sum;
            c.textContent = g.icon + ' ' + sum;
            c.addEventListener('click', function () { window._nfOpenPanel(g.key); });
            row.appendChild(c);
        });
        var dim = unset.map(function (g) {
            var c = document.createElement('button');
            c.type = 'button';
            c.className = 'nf-chip nf-chip-unset';
            c.dataset.key = g.key;
            c.title = g.label + ': not set';
            c.textContent = g.icon + ' ' + g.label;
            c.addEventListener('click', function () { window._nfOpenPanel(g.key); });
            row.appendChild(c);
            return c;
        });
        // The row is one line that scrolls sideways, and a setting past the
        // edge is a setting nobody sees. So as many dim chips stay as fit; the
        // rest fold into one "＋ N more" chip (it names them all, opening the
        // full menu), sized to the room that is actually left.
        if (dim.length && row.scrollWidth > row.clientWidth + 1) {
            var fold = document.createElement('button');
            fold.type = 'button';
            fold.className = 'nf-chip nf-chip-unset nf-chip-fold';
            fold.addEventListener('click', function () { window._nfOpenSettings(); });
            row.appendChild(fold);
            var folded = [];
            var label = function () {
                var names = folded.map(function (g) { return g.label; });
                fold.title = 'More settings: ' + names.join(', ');
                fold.setAttribute('aria-label', fold.title);
                fold.textContent = dim.length ? '＋ ' + folded.length + ' more' : '＋ ' + names.join(' · ');
            };
            do {
                var c = dim.pop();
                row.removeChild(c);
                folded.unshift(unset[dim.length]);
                label();
            } while (dim.length && row.scrollWidth > row.clientWidth + 1);
            var room = Math.floor(row.getBoundingClientRect().right - fold.getBoundingClientRect().left - 2);
            if (room > 0 && fold.getBoundingClientRect().right > row.getBoundingClientRect().right + 1)
                fold.style.maxWidth = Math.max(64, room) + 'px';
        }
    }
    window._nfRenderSummary = _nfRenderSummary;
    // Kept current as the writer changes things, and whenever a note opens.
    (function () {
        var t = 0;
        var poke = function () { clearTimeout(t); t = setTimeout(_nfRenderSummary, 120); };
        document.addEventListener('change', function (e) { if (e.target && e.target.closest && e.target.closest('#noteModal, #pinDesignSheet')) poke(); }, true);
        document.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('#noteModal, #pinDesignSheet, #templatePickerDropdown')) poke(); }, true);
        var wrap = function (name) {
            var f = window[name];
            if (typeof f !== 'function' || f._nfWrapped) return;
            var w = function () { var r = f.apply(this, arguments); poke(); return r; };
            w._nfWrapped = true;
            window[name] = w;
        };
        var hook = function () {
            ['_openNoteModal', '_renderLineChip', '_loadEventFields', '_excLoad', '_nmSyncSectionBadges'].forEach(wrap);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook); else hook();
        // Closing the form closes its panel with it.
        document.addEventListener('close', function (e) {
            if (e.target && e.target.id === 'noteModal') {
                window._nfCloseSettings();
                // An unanswered object leaves with the note it was asked in.
                // Only if the form is still shut when this (queued) event
                // arrives: opening a new note closes the dialog and reopens
                // it, and a template may have seeded slots in between.
                if (!e.target.open) window._nfThingSlots = [];
                if (!e.target.open) { window._nfTplSlots = []; window._nfTplDone = []; window._nfTplSeq = 0; }
                // A profile set up from a mode and closed any way but Save
                // (swipe, Escape) is cancelled like Cancel does; after a save
                // the pending record is already gone, so this is a no-op then.
                if (!e.target.open && window._nfProfileDiscard) window._nfProfileDiscard();
            }
        }, true);
    })();

    // ── The + button: the arc engine's fourth anchor ────────────────────────
    window.llArcRegister && window.llArcRegister({
        id: 'noteadd', btn: 'nfAddBtn', wheel: 'nfAddWheel', list: null,
        // Larger items than the other wheels (owner, 10-21: "larger and easier
        // to read"); the engine shrinks them back toward 46px only when the
        // screen cannot fit them.
        itemSize: 68,
        items:   function () { return window.LL_NOTE_ITEM_TYPES.filter(function (t) { return (t.tier || 1) === 1; }); },
        // The second row (10-19): the outer ring. Picked through the same
        // pick() below — the engine hands every ring's item to it.
        upper:   function () { return window.LL_NOTE_ITEM_TYPES.filter(function (t) { return t.tier === 2; }); },
        current: function () { return window._nfDefaultType || 'text'; },
        pick:    function (item) { window._nfOpenItem(item.key); },
        // A TAP opens the menu. It used to guess — open whatever kind you last
        // used — with a toast three times over telling you to hold for the
        // rest. That is a button whose job you have to be taught, and taught
        // repeatedly; the fan IS the job. Hold still fans it, so the gesture
        // people already learned keeps working.
        tap:     function () {
            if (window.llArcFan && window.llArcFan('noteadd')) return;
            window._nfOpenItem(window._nfKindForTap());   // no engine: still add something
        },
        // Fans up and LEFT, not symmetrically up. ＋ is pinned to the right
        // edge of the strip now, and a symmetric 198–342 sweep put its last
        // spokes past the viewport: measured, poll landed clamped at x=353 on
        // top of link and could not be hit. The map's new-note button sits in
        // the same corner and has always fanned this way for the same reason.
        // Eight 58px spokes need about 170° of sweep at this radius, and a
        // button pinned to the right edge has barely 90° above it — measured
        // both ways: keep the old symmetric-up sweep and the last spokes clamp
        // at x=353 on top of each other; narrow it to fit and they overlap
        // instead, six of eight unhittable. So the fan goes around the LEFT,
        // from below the button through level with it to straight up, which is
        // the one side of a right-edge anchor that has room. These are the
        // values BEFORE the engine widens them for a fan past six items
        // (hud.js): 100–260 becomes ≈87–273.
        arc:     { ax: 0.5, ay: 0.5, a0: 100, a1: 260, rMin: 84, rMax: 124, rPad: 40, clamp: true },
        // The card is not a "view" — blocking on ll-view-open would make the
        // button dead inside the very sheet it belongs to.
        blockWhenViewOpen: false,
        surface: 'composer'
    });
}());
