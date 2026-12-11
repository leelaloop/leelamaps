/* Photo galleries in the note form (11-29, galleries.js has the why).
 *
 * The strip keeps every photo's own tile, with its handlers, drag, uploads and
 * save path untouched, the same way note-form.js only moves markup. A gallery
 * of two or more hides its members' tiles (.mpi-in-gallery) and draws one
 * .nf-gal-tile where the first stood. Tapping it opens a sheet to add photos,
 * start a new gallery, reorder, move a photo out to a gallery of its own,
 * open a photo's ⚙ or delete it.
 *
 * Dragging (owner, 12-07: "make sure that dragging and dropping media items
 * can rearrange them"): the gallery tile drags in the strip like any tile, by
 * its ⠿ or a held edge, and its photos go with it (index.html _placeInZone).
 * In the sheet a photo is picked up by holding it (a mouse: by dragging it)
 * and put down among the others.
 *
 * The tiles are rebuilt whenever the strip's children change (a
 * MutationObserver), so anything that adds, removes or re-renders a tile is
 * caught without being taught about galleries.
 *
 * Where new photos go: _nfGalForUpload. An explicit target from the sheet
 * wins, once; otherwise the gallery beside ＋ (so ＋ next to a gallery means
 * "more of this one"); otherwise the main gallery.
 */
(function () {
    'use strict';

    function T(w) { return window.llT ? window.llT(w) : w; }
    function strip() { return document.getElementById('mediaPreviewStrip'); }
    function reg() { return window._composerMediaReg || {}; }
    function eligible(m) { return !!(window.llGalleryEligible && window.llGalleryEligible(m)); }
    function key(m) { return window.llGalleryKey ? window.llGalleryKey(m) : 0; }
    function img(u) { return window._cdnThumb ? window._cdnThumb(u) : u; }

    var CSS = ''
        + '#mediaPreviewStrip > .mpi-in-gallery{display:none !important;}'
        + '.nf-gal-tile{position:relative;flex-shrink:0;box-sizing:border-box;width:calc(var(--mpi-w, 92px) + 4px);'
        +   'border:2px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;cursor:pointer;display:flex;flex-direction:column;}'
        + '.nf-gal-tile .nf-gal-face{position:relative;width:100%;height:var(--mpi-h, 128px);}'
        + '.nf-gal-tile .nf-gal-bar{height:var(--mpi-bar, 36px);display:flex;align-items:center;justify-content:center;gap:4px;'
        +   'font-size:12px;font-weight:600;color:#374151;}'
        + '.nf-gal-sheet{position:fixed;inset:0;z-index:100050;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;}'
        + '.nf-gal-box{background:var(--ll-panel, #fff);color:inherit;width:100%;max-width:560px;max-height:85vh;overflow:auto;'
        +   'border-radius:16px 16px 0 0;padding:14px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;}'
        + '.nf-gal-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;}'
        + '.nf-gal-head b{flex:1;font-size:16px;min-width:120px;}'
        + '.nf-gal-btn{position:relative;overflow:hidden;border:1px solid #d1d5db;background:var(--ll-field, #f9fafb);color:inherit;'
        +   'border-radius:20px;padding:7px 12px;font-size:13px;font-weight:600;cursor:pointer;}'
        + '.nf-gal-btn.pri{background:#2563eb;border-color:#2563eb;color:#fff;}'
        + '.nf-gal-btn input[type=file]{position:absolute;inset:0;opacity:0;font-size:200px;cursor:pointer;}'
        + '.nf-gal-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
        + '.nf-gal-cell{display:flex;flex-direction:column;gap:4px;}'
        + '.nf-gal-pic{position:relative;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#111;cursor:zoom-in;}'
        + '.nf-gal-pic img{width:100%;height:100%;object-fit:cover;display:block;}'
        + '.nf-gal-acts{display:flex;justify-content:space-between;gap:2px;}'
        + '.nf-gal-acts button{flex:1;border:none;background:var(--ll-field, #f3f4f6);color:inherit;border-radius:6px;padding:5px 0;font-size:13px;cursor:pointer;}'
        + '.nf-gal-acts button:disabled{opacity:.35;cursor:default;}'
        + '.nf-gal-hint{font-size:12px;color:#6b7280;margin-top:10px;}'
        + '.nf-gal-tile .nf-gal-bar .mpi-drag{margin-left:2px;}'
        + 'body.nm-lib .nf-gal-tile > .mpi-edge{display:block;position:absolute;top:0;bottom:var(--mpi-bar, 36px);width:18px;z-index:5;'
        +   'cursor:grab;touch-action:pan-x;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;}'
        + 'body.nm-lib.nm-dragging .nf-gal-tile > .mpi-edge{display:none !important;}'
        + 'body.nm-lib .nf-gal-tile.mpi-in-hand{outline:2.5px dashed var(--ll-brass, #8b7355);outline-offset:-3px;box-shadow:0 6px 18px rgba(0,0,0,.28);}'
        + '.nf-gal-cell{touch-action:manipulation;}'
        + '.nf-gal-pic,.nf-gal-pic img{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;}'
        + '.nf-gal-cell.nf-gal-moving{opacity:.3;}'
        + '.nf-gal-ghost{position:fixed;left:0;top:0;margin:0;z-index:100060;pointer-events:none;will-change:transform;'
        +   'border-radius:8px;box-shadow:0 10px 28px rgba(0,0,0,.35);opacity:.95;}'
        + '.nf-gal-ghost .nf-gal-acts{display:none;}';
    function injectCss() {
        if (document.getElementById('nfGalCss')) return;
        var st = document.createElement('style');
        st.id = 'nfGalCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    // The root strip's photo tiles, grouped by gallery, in strip order.
    function groups() {
        var s = strip(), out = {}, order = [];
        if (!s) return { by: out, order: order };
        Array.prototype.forEach.call(s.children, function (el) {
            if (!el.classList.contains('media-preview-item') || el.classList.contains('media-uploading')) return;
            var m = reg()[el.dataset.mediaId];
            if (!m || !eligible(m)) return;
            var k = key(m);
            if (!out[k]) { out[k] = []; order.push(k); }
            out[k].push({ el: el, m: m });
        });
        return { by: out, order: order };
    }

    var obs = null, queued = false, sheetKey = null;
    function refresh() {
        queued = false;
        var s = strip();
        if (!s) return;
        // Mid-drag the strip reorders live and the tile in hand may be a
        // gallery's: redraw once it is put down (_thumbsOff schedules it).
        if (document.body.classList.contains('nm-dragging')) return;
        injectCss();
        s.querySelectorAll(':scope > .nf-gal-tile').forEach(function (t) { t.remove(); });
        s.querySelectorAll(':scope > .mpi-in-gallery').forEach(function (el) { el.classList.remove('mpi-in-gallery'); });
        var g = groups();
        g.order.forEach(function (k) {
            var list = g.by[k];
            if (list.length < 2) return;
            list.forEach(function (x) { x.el.classList.add('mpi-in-gallery'); });
            var t = document.createElement('div');
            t.className = 'nf-gal-tile';
            t.dataset.gallery = k;
            t.title = T('Gallery');
            t.draggable = true;      // a mouse drags it natively (index.html dragstart)
            t.innerHTML = '<div class="nf-gal-face">'
                + window.llGalleryCollage({ _gallery: k, items: list.map(function (x) { return x.m; }) }, { img: img, small: true })
                + '</div><div class="nf-gal-bar">🖼 ' + T('Gallery') + ' · ' + list.length
                + '<span class="mpi-drag ll-grip" title="' + T('Drag to reorder') + '" aria-label="' + T('Drag to reorder') + '"></span></div>'
                + '<span class="mpi-edge mpi-edge-l" aria-hidden="true"></span><span class="mpi-edge mpi-edge-r" aria-hidden="true"></span>';
            t.addEventListener('click', function (e) {
                e.stopPropagation();
                if (e.target.closest('.mpi-edge, .mpi-drag')) return;   // a handle, not a tap
                openSheet(k);
            });
            s.insertBefore(t, list[0].el);
        });
        if (obs) obs.takeRecords();      // our own changes are not news
        if (sheetKey != null) renderSheet();
    }
    function schedule() {
        if (queued) return;
        queued = true;
        (window.requestAnimationFrame || setTimeout)(refresh);
    }
    window._nfGalleryRefresh = schedule;
    // A gallery tile's photo tiles, in strip order: they move with it.
    window._nfGalMembers = function (tile) {
        var list = groups().by[tile && tile.dataset ? parseInt(tile.dataset.gallery, 10) || 0 : -1] || [];
        return list.map(function (x) { return x.el; });
    };

    function watch() {
        var s = strip();
        if (!s || obs) return !!s;
        obs = new MutationObserver(schedule);
        obs.observe(s, { childList: true });
        schedule();
        return true;
    }
    if (!watch()) document.addEventListener('DOMContentLoaded', watch);

    // ── Where new photos go ─────────────────────────────────────────────────
    var target = null;
    window._nfGalForUpload = function () {
        if (target != null) { var t = target; target = null; return t; }
        var btns = document.getElementById('mediaAddBtns');
        for (var el = btns ? btns.previousElementSibling : null; el; el = el.previousElementSibling) {
            if (el.id === 'nfEmptyItem' || el.classList.contains('media-uploading')) continue;
            if (el.classList.contains('nf-gal-tile')) return parseInt(el.dataset.gallery, 10) || 0;
            if (el.classList.contains('mpi-in-gallery')) continue;
            if (!el.dataset || !el.dataset.mediaId) continue;
            var m = reg()[el.dataset.mediaId];
            if (m && eligible(m)) return key(m);
            return 0;
        }
        return 0;
    };
    function nextKey() {
        var r = reg(), mx = 0;
        Object.keys(r).forEach(function (id) { mx = Math.max(mx, key(r[id])); });
        return mx + 1;
    }

    // ── The sheet ───────────────────────────────────────────────────────────
    function closeSheet() {
        sheetKey = null;
        var sh = document.getElementById('nfGalSheet');
        if (sh) sh.remove();
    }
    function openSheet(k) { sheetKey = k; renderSheet(); }
    // A real file input over the button: iOS opens a picker reliably only
    // from a tap that lands on one (note-form.js _nfFaceInput).
    function pickerBtn(label, cls, onFiles) {
        var b = document.createElement('label');
        b.className = 'nf-gal-btn' + (cls ? ' ' + cls : '');
        b.textContent = label;
        var inp = document.createElement('input');
        inp.type = 'file';
        inp.multiple = true;
        inp.accept = 'image/*,video/*';
        inp.addEventListener('change', function () {
            var files = Array.prototype.slice.call(inp.files || []);
            inp.value = '';
            if (files.length) onFiles(files);
        });
        b.appendChild(inp);
        return b;
    }
    function upload(files, k) {
        if (typeof window._uploadMediaFiles !== 'function') return;
        target = k;
        window._uploadMediaFiles(files);
    }
    function save() { if (window._saveMediaOrder) window._saveMediaOrder(); }

    // ── Drag to reorder in the sheet ────────────────────────────────────────
    // A touch picks a photo up after a still hold (a finger that moves first
    // is scrolling the sheet); a mouse once it has moved a few pixels. The
    // grid reorders live under a floating copy; letting go puts the photos'
    // strip tiles in that order and saves, which redraws the sheet.
    var HOLD_MS = 280, droppedAt = 0, sd = null;
    function sheetDrag(grid, list) {
        grid.addEventListener('pointerdown', function (e) {
            if (!e.isPrimary || e.button > 0 || sd) return;
            if (e.target.closest('button, input, label')) return;
            var cell = e.target.closest('.nf-gal-cell');
            if (!cell || cell.parentNode !== grid) return;
            sd = { grid: grid, list: list, cell: cell, id: e.pointerId, mouse: e.pointerType === 'mouse',
                   x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, on: false, t: 0, raf: 0, ghost: null };
            if (sd.mouse) e.preventDefault();          // no text selection
            else sd.t = setTimeout(sdBegin, HOLD_MS);
            window.addEventListener('pointermove', sdMove, true);
            window.addEventListener('pointerup', sdUp, true);
            window.addEventListener('pointercancel', sdCancel, true);
        });
    }
    function sdBegin() {
        if (!sd || sd.on) return;
        sd.on = true;
        clearTimeout(sd.t);
        var r = sd.cell.getBoundingClientRect(), g = sd.cell.cloneNode(true);
        g.classList.add('nf-gal-ghost');
        g.style.width = r.width + 'px';
        sd.gx = sd.x - r.left; sd.gy = sd.y - r.top;
        sd.ghost = g;
        document.body.appendChild(g);
        sd.cell.classList.add('nf-gal-moving');
        sdPlace();
        if (!sd.mouse && navigator.vibrate) { try { navigator.vibrate(12); } catch (er) {} }
        sd.raf = requestAnimationFrame(sdTick);
    }
    function sdPlace() {
        sd.ghost.style.transform = 'translate(' + (sd.x - sd.gx) + 'px,' + (sd.y - sd.gy) + 'px)';
        var el = document.elementFromPoint(sd.x, sd.y);
        var c = el && el.closest ? el.closest('.nf-gal-cell') : null;
        if (!c || c === sd.cell || c.parentNode !== sd.grid) return;
        var cells = Array.prototype.slice.call(sd.grid.children);
        if (cells.indexOf(c) > cells.indexOf(sd.cell)) sd.grid.insertBefore(sd.cell, c.nextSibling);
        else sd.grid.insertBefore(sd.cell, c);
    }
    // Held near the sheet's top or bottom, it scrolls.
    function sdTick() {
        if (!sd || !sd.on) return;
        var box = sd.grid.closest('.nf-gal-box');
        if (box) {
            var r = box.getBoundingClientRect(), v = 0;
            if (sd.y < r.top + 48) v = -Math.ceil((r.top + 48 - sd.y) / 4);
            else if (sd.y > r.bottom - 48) v = Math.ceil((sd.y - (r.bottom - 48)) / 4);
            if (v) { var b = box.scrollTop; box.scrollTop += v; if (box.scrollTop !== b) sdPlace(); }
        }
        sd.raf = requestAnimationFrame(sdTick);
    }
    function sdMove(e) {
        if (!sd || e.pointerId !== sd.id) return;
        sd.x = e.clientX; sd.y = e.clientY;
        if (!sd.on) {
            var far = Math.abs(sd.x - sd.x0) + Math.abs(sd.y - sd.y0);
            if (sd.mouse) { if (far > 6) sdBegin(); }
            else if (far > 10) sdEnd(false);           // a scroll, not a pick-up
            return;
        }
        sdPlace();
    }
    function sdUp(e) { if (sd && e.pointerId === sd.id) sdEnd(true); }
    function sdCancel(e) { if (sd && e.pointerId === sd.id) sdEnd(false); }
    // Once a photo is picked up the sheet must not scroll under the finger.
    document.addEventListener('touchmove', function (e) {
        if (sd && sd.on && e.cancelable) e.preventDefault();
    }, { capture: true, passive: false });
    function sdEnd(commit) {
        var d = sd;
        if (!d) return;
        sd = null;
        clearTimeout(d.t);
        if (d.raf) cancelAnimationFrame(d.raf);
        window.removeEventListener('pointermove', sdMove, true);
        window.removeEventListener('pointerup', sdUp, true);
        window.removeEventListener('pointercancel', sdCancel, true);
        if (!d.on) return;
        droppedAt = Date.now();
        if (d.ghost) d.ghost.remove();
        d.cell.classList.remove('nf-gal-moving');
        if (!commit) { renderSheet(); return; }
        var order = Array.prototype.map.call(d.grid.children, function (c) { return d.list[+c.dataset.i]; })
            .filter(Boolean);
        if (order.length !== d.list.length || order.every(function (x, i) { return x === d.list[i]; })) return;
        // The photos' tiles, in the new order, where the first of them stood.
        var first = d.list[0].el, s = first.parentNode;
        if (!s) return;
        var mark = document.createComment('');
        s.insertBefore(mark, first);
        order.forEach(function (x) { s.insertBefore(x.el, mark); });
        mark.remove();
        save();
    }

    function renderSheet() {
        var k = sheetKey, list = (groups().by[k] || []);
        if (list.length < 2) { closeSheet(); return; }
        var sh = document.getElementById('nfGalSheet');
        if (!sh) {
            sh = document.createElement('div');
            sh.id = 'nfGalSheet';
            sh.className = 'nf-gal-sheet';
            sh.addEventListener('click', function (e) { if (e.target === sh) closeSheet(); });
            document.body.appendChild(sh);
        }
        var box = document.createElement('div');
        box.className = 'nf-gal-box';
        var head = document.createElement('div');
        head.className = 'nf-gal-head';
        var h = document.createElement('b');
        h.textContent = '🖼 ' + T('Gallery') + ' · ' + list.length;
        head.appendChild(h);
        head.appendChild(pickerBtn('＋ ' + T('Add photos'), 'pri', function (f) { upload(f, k); }));
        head.appendChild(pickerBtn('＋ ' + T('New gallery'), '', function (f) { upload(f, nextKey()); closeSheet(); }));
        var done = document.createElement('button');
        done.type = 'button';
        done.className = 'nf-gal-btn';
        done.textContent = T('Done');
        done.addEventListener('click', closeSheet);
        head.appendChild(done);
        box.appendChild(head);

        var grid = document.createElement('div');
        grid.className = 'nf-gal-grid';
        list.forEach(function (x, i) {
            var m = x.m, cell = document.createElement('div');
            cell.className = 'nf-gal-cell';
            cell.dataset.i = i;
            var still = m.media_type === 'video' ? window.llGalleryPoster(m.url) : m.url;
            var pic = document.createElement('div');
            pic.className = 'nf-gal-pic';
            pic.innerHTML = (still ? '<img alt="" loading="lazy" draggable="false" src="' + String(img(still)).replace(/"/g, '&quot;') + '">' : '')
                + (m.media_type === 'video' ? '<span class="ll-gal-play" aria-hidden="true">▶</span>' : '');
            pic.addEventListener('click', function () {
                if (Date.now() - droppedAt < 450) return;   // the end of a drag, not a tap
                closeSheet();
                if (window._composerMediaView) window._composerMediaView(m.id);
            });
            cell.appendChild(pic);
            var acts = document.createElement('div');
            acts.className = 'nf-gal-acts';
            var act = function (txt, title, fn, off) {
                var b = document.createElement('button');
                b.type = 'button'; b.textContent = txt; b.title = T(title); b.setAttribute('aria-label', T(title));
                if (off) b.disabled = true;
                b.addEventListener('click', function (e) { e.stopPropagation(); fn(b); });
                acts.appendChild(b);
            };
            // Order is the strip's order, so a move is a move there.
            act('◀', 'Earlier', function () {
                var prev = list[i - 1].el;
                prev.parentNode.insertBefore(x.el, prev);
                save();
            }, i === 0);
            act('▶', 'Later', function () {
                var next = list[i + 1].el;
                next.parentNode.insertBefore(x.el, next.nextSibling);
                save();
            }, i === list.length - 1);
            act('↗', 'Move to a new gallery', function () {
                m.gallery = nextKey();
                // To the end of the strip, so the new section stands after this one.
                var s = strip(), btns = document.getElementById('mediaAddBtns');
                s.insertBefore(x.el, btns && btns.parentNode === s ? btns : null);
                save();
            });
            act('⚙', 'Price, privacy, lock, download', function () {
                closeSheet();
                if (window.openMediaDetailDrawer) window.openMediaDetailDrawer(m.id);
            });
            act('🗑', 'Delete', function (b) {
                if (window.removeMediaItem) window.removeMediaItem(m.id, b);
            });
            cell.appendChild(acts);
            grid.appendChild(cell);
        });
        box.appendChild(grid);
        sheetDrag(grid, list);
        var hint = document.createElement('div');
        hint.className = 'nf-gal-hint';
        hint.textContent = T('Hold a photo and drag it to reorder.') + ' '
            + T('A photo with a price or a lock stands on its own, outside the gallery.');
        box.appendChild(hint);
        sh.innerHTML = '';
        sh.appendChild(box);
    }
})();
