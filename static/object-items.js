/* Object items — a note's library holding the things you can open.
 *
 * An item with media_type 'object' is a live reference to a note, a line, a
 * list, a group, a pool, a game, a quest, a template or a search panel. The
 * server sends `m.object`, a card built through the target's own read gate as
 * THIS viewer (leelamaps.py _object_cards) — readers who may not open the
 * target never receive the item at all. Editors get `object.unavailable` when
 * the target is gone, with the label it had when it was added.
 *
 * One renderer and one opener, so the popup strip, Browse, the reader and the
 * composer tile can never disagree about what an object looks like or does:
 *   llObjectCard(m, mode, sz)  mode: 'tile' (square, sz px) | 'card' (full
 *                              width row) | 'page' (Browse's full bleed)
 *   llObjectOpen(mediaId)      dispatches by kind; the media object is kept
 *                              in a registry because the markup carries ids.
 */
(function () {
    'use strict';

    var KINDS = {
        note:     { word: 'Note',     icon: '📍' },
        line:     { word: 'Line',     icon: '🧵' },
        list:     { word: 'List',     icon: '📋' },
        group:    { word: 'Group',    icon: '🏘️' },
        pool:     { word: 'Pool',     icon: '🤝' },
        game:     { word: 'Game',     icon: '🎮' },
        quest:    { word: 'Quest',    icon: '🎯' },
        template: { word: 'Template', icon: '📝' },
        panel:    { word: 'Search panel', icon: '🔎' },
        // A thing (10-01): an instance of an object model — a handpan, a
        // garden plot — with its qualities answered. Its card is the answers;
        // the model's own emoji and label replace these.
        thing:    { word: 'Thing', icon: '🧩' },
        // An object TYPE (10-11): the model itself in a note — "here is what
        // a Handpan is". Opening it opens its mode overlay on the map.
        model:    { word: 'Object type', icon: '🗂️' }
    };
    window.LL_OBJECT_KINDS = KINDS;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    var reg = window._llObjReg = window._llObjReg || {};

    function kindOf(m) {
        var o = m.object || {};
        return o.kind || (m.specs && m.specs.kind) || 'note';
    }

    // Classes, not inline colours: dark mode rescues only literal inline
    // strings it knows, and a JS-touched element loses even that. Colours are
    // the HUD's own tokens (hud.css), which already follow the theme, so there
    // is no second body.dark set to keep in step; the fallbacks are its dark
    // defaults.
    var CSS = '' +
        // touch-action:manipulation on every tappable thing in this file:
        // these mostly sit inside a horizontally- or vertically-scrolling
        // strip (.np-mstrip, .mobj-tabs, .mobj-list), and iOS Safari's gesture
        // recognizer needs several taps to disambiguate a tap from a scroll
        // start inside one unless told the element is tap-only. Chrome/desktop
        // never showed this — it already assumes manipulation there.
        '.llo{box-sizing:border-box;cursor:pointer;touch-action:manipulation;background:var(--ll-panel-hover,#1c2029);border:1px solid var(--ll-panel-border,rgba(253,158,2,.28));color:var(--ll-paper,#ece6da);}' +
        '.llo-tile{position:relative;flex-shrink:0;border-radius:8px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:6px;text-align:center;}' +
        // The popup strip resizes its tiles (82px on a desk, 200 on a phone),
        // so the face scales with the tile, not with a number picked here.
        '.llo-tile{container-type:size;}' +
        '.llo-tile .llo-emo{font-size:24px;font-size:clamp(22px,22cqw,48px);line-height:1;}' +
        '.llo-tile .llo-t{font-size:10px;font-size:clamp(10px,7cqw,15px);font-weight:700;line-height:1.2;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}' +
        '.llo-tile .llo-sub{display:none;font-size:clamp(10px,5.5cqw,12px);max-width:100%;}' +
        '@container (min-width:140px){.llo-tile .llo-sub{display:block;}}' +
        '.llo-kind{font-size:9px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;color:var(--ll-brass,#fd9e02);}' +
        '.llo-card{display:flex;align-items:center;gap:10px;padding:10px 14px;border-left:0;border-right:0;}' +
        '.llo-card .llo-emo{font-size:26px;line-height:1;flex-shrink:0;width:34px;text-align:center;}' +
        '.llo-card .llo-body{flex:1;min-width:0;}' +
        '.llo-card .llo-t{font-size:13px;font-weight:700;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
        '.llo-sub{font-size:11px;color:var(--ll-paper-dim,#b4aa96);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
        '.llo-go{flex-shrink:0;font-size:12px;font-weight:700;color:var(--ll-brass,#fd9e02);}' +
        '.llo-page{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;border:0;background:var(--ll-panel-hover,#1c2029);}' +
        '.llo-page .llo-emo{font-size:64px;line-height:1;}' +
        '.llo-page .llo-t{font-size:18px;font-weight:800;max-width:90%;}' +
        '.llo-page .llo-sub{font-size:13px;white-space:normal;}' +
        '.llo-page .llo-btn{margin-top:6px;padding:9px 20px;border-radius:20px;background:var(--ll-brass,#fd9e02);color:var(--ll-slate,#0c0e14);font-size:13px;font-weight:700;}' +
        '.llo.is-gone{opacity:.6;cursor:default;}' +
        '.mpi-block-object{background:var(--ll-panel-hover,#1c2029);}' +
        /* the picker inside the open card */
        '.mobj-row{padding:6px 4px 4px;width:100%;box-sizing:border-box;}' +
        '.mobj-tabs{display:flex;gap:5px;overflow-x:auto;scrollbar-width:none;padding-bottom:6px;}' +
        // iOS ignores scrollbar-width (Firefox/Chrome-only) and shows its own
        // bar here unless told to hide it too — every other hidden-scrollbar
        // strip in the app pairs the two; this one didn't.
        '.mobj-tabs::-webkit-scrollbar{display:none;}' +
        '.mobj-tab{flex-shrink:0;padding:5px 10px;border-radius:14px;border:1.5px solid var(--ll-panel-border,rgba(253,158,2,.28));background:transparent;color:var(--ll-paper,#ece6da);font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;touch-action:manipulation;}' +
        '.mobj-tab[aria-selected="true"]{background:var(--ll-brass,#fd9e02);border-color:var(--ll-brass,#fd9e02);color:var(--ll-slate,#0c0e14);}' +
        '.mobj-q{width:100%;box-sizing:border-box;padding:7px 10px;border:1.5px solid var(--ll-field-border,var(--ll-panel-border));border-radius:8px;background:var(--ll-field,transparent);color:var(--ll-paper,#ece6da);font-size:13px;margin-bottom:6px;}' +
        '.mobj-list{max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;}' +
        '.mobj-item{display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:7px 8px;border:1px solid transparent;border-radius:8px;background:var(--ll-panel-hover,#1c2029);color:var(--ll-paper,#ece6da);cursor:pointer;font:inherit;touch-action:manipulation;}' +
        '.mobj-item:hover,.mobj-item:focus{border-color:var(--ll-brass,#fd9e02);}' +
        '.mobj-item .llo-emo{font-size:18px;width:24px;text-align:center;flex-shrink:0;}' +
        '.mobj-item .mobj-t{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
        '.mobj-empty{font-size:12px;color:var(--ll-paper-dim,#b4aa96);padding:10px 4px;}' +
        '.mobj-foot{display:flex;justify-content:flex-end;margin-top:6px;}' +
        '.mobj-cancel{padding:7px 12px;background:transparent;color:var(--ll-paper,#ece6da);border:1px solid var(--ll-panel-border,rgba(253,158,2,.28));border-radius:9px;font-size:12px;cursor:pointer;touch-action:manipulation;}';
    function injectCss() {
        if (document.getElementById('lloCss')) return;
        var st = document.createElement('style');
        st.id = 'lloCss';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }
    injectCss();

    function cardBits(m) {
        var o = m.object || {};
        var k = kindOf(m);
        var kd = KINDS[k] || KINDS.note;
        var title = o.title || (m.specs && m.specs.label) || kd.word;
        var sub = o.sub || '';
        if (k === 'thing') {
            // The creator's map roles finally mean something on the card: a
            // title-role answer names an unnamed thing, a price-role answer
            // becomes a badge, a photo-role answer (else the first attached
            // image) becomes the card's picture.
            var price = null, img = null;
            (o.qualities || []).forEach(function (q) {
                if (q.map_role === 'price' && q.values && q.values.length && price === null) {
                    price = q.values[0] + (q.unit ? ' ' + q.unit : '');
                }
                if (q.map_role === 'title' && q.values && q.values.length && title === (o.word || kd.word)) {
                    title = q.values[0];
                }
                if (q.map_role === 'photo' && !img && q.items) {
                    q.items.forEach(function (it) {
                        if (!img && it && it.kind === 'media' && it.url && it.media_type === 'image') img = it.url;
                    });
                }
            });
            var att = o.attach_items || [];
            if (!img) {
                att.forEach(function (it) {
                    if (!img && it && it.url && it.media_type === 'image') img = it.url;
                });
            }
            return { o: o, k: k, word: o.word || kd.word, emoji: o.emoji || kd.icon, title: title, sub: sub,
                     gone: !!o.unavailable, qualities: o.qualities || [],
                     price: price, img: img, attach: att };
        }
        if (k === 'line' || (k === 'note' && o.line_points)) {
            sub = (o.line_points ? o.line_points + ' points' : '') + (sub ? ' · ' + sub : '');
        }
        return { o: o, k: k, word: (k === 'note' && o.line_points) ? 'Line' : kd.word,
                 emoji: o.emoji || (m.specs && m.specs.emoji) || kd.icon, title: title, sub: sub,
                 gone: !!o.unavailable };
    }

    // A place value's tap: the linked note opens; a point flies the map there.
    window.llObjectGoTo = function (lat, lng, noteId) {
        if (noteId && window.openNoteById) { window.openNoteById(noteId); return; }
        if (lat != null && window.map && window.map.flyTo) window.map.flyTo({ center: [lng, lat], zoom: Math.max(window.map.getZoom ? window.map.getZoom() : 14, 15) });
    };
    // `tap` (optional) replaces what a tap does — a note's library strip
    // opens its tiles in the full-screen viewer (10-26), where the page card
    // keeps the way to the object itself.
    window.llObjectCard = function (m, mode, sz, tap) {
        if (!m) return '';
        reg[m.id] = m;
        var b = cardBits(m);
        var click = tap ? ' onclick="' + tap + '"'
            : b.gone ? '' : ' onclick="event.stopPropagation();window.llObjectOpen(' + Number(m.id) + ')"';
        var qrows = (b.qualities || []).map(function (q) {
            var val;
            if (q.items && q.items.length) {
                // A place opens on the map; a media item shows as its thumbnail (Phase B).
                val = q.items.map(function (it, i) {
                    var word = (q.values || [])[i] || (it && it.label) || '';
                    if (!it) return esc(word);
                    if (it.kind === 'location') {
                        var go = it.note_id ? 'window.llObjectGoTo(null,null,' + Number(it.note_id) + ')'
                               : (it.lat != null ? 'window.llObjectGoTo(' + Number(it.lat) + ',' + Number(it.lng) + ',null)' : '');
                        return '<span class="llo-loc"' + (go ? ' onclick="event.stopPropagation();' + go + '"' : '') + '>📍 ' + esc(word) + '</span>';
                    }
                    if (it.kind === 'media') {
                        var th = it.url && it.media_type === 'image'
                            ? '<img class="llo-thumb" src="' + esc(window._cdnMicro ? window._cdnMicro(it.url) : it.url) + '" alt="">' : '';
                        return '<span class="llo-media">' + th + esc(word) + '</span>';
                    }
                    return esc(word);
                }).join(', ');
            } else {
                val = esc((q.values || []).join(', '));
            }
            return '<div class="llo-q"><span class="llo-qk">' + esc(q.label) + (q.lock && q.lock !== 'public' ? ' 🔒' : '') + '</span>' +
                   '<span class="llo-qv">' + val + (q.unit ? ' ' + esc(q.unit) : '') + '</span></div>';
        }).join('');
        if (qrows || b.price || b.img) injectThingCss();
        var cls = 'llo' + (b.gone ? ' is-gone' : '');
        var attrs = ' data-thumb-media-id="' + Number(m.id) + '" data-object-kind="' + esc(b.k) + '"';
        var micro = function (u) { return window._cdnMicro ? window._cdnMicro(u) : u; };
        var priceHtml = b.price ? '<span class="llo-price">' + esc(String(b.price)) + '</span>' : '';
        // "Goes with" thumbnails (card/page): the viewer-gated attach_items,
        // images as micro thumbs, anything else as its title chip.
        var attHtml = '';
        if (b.attach && b.attach.length) {
            injectThingCss();
            attHtml = '<div class="llo-att">' + b.attach.slice(0, 8).map(function (it) {
                if (it.url && it.media_type === 'image' && it.url !== b.img) {
                    return '<img class="llo-att-img" loading="lazy" src="' + esc(micro(it.url)) + '" alt="">';
                }
                if (it.url === b.img) return '';
                var w = it.media_type === 'video' ? '🎬' : it.media_type === 'audio' ? '🎙' : it.media_type === 'link' ? '🔗' : '📝';
                return '<span class="llo-att-chip">' + w + ' ' + esc((it.title || it.media_type || '').slice(0, 20)) + '</span>';
            }).join('') + '</div>';
            if (attHtml === '<div class="llo-att"></div>') attHtml = '';
        }
        if (mode === 'tile') {
            var s = Number(sz) || 82;
            return '<div class="' + cls + ' llo-tile"' + attrs + click + ' style="width:' + s + 'px;height:' + s + 'px;" title="' + esc(b.title) + '">' +
                (b.img ? '<img class="llo-timg" loading="lazy" src="' + esc(micro(b.img)) + '" alt="">'
                       : '<div class="llo-emo">' + esc(b.emoji) + '</div>') +
                '<div class="llo-t">' + esc(b.title) + '</div>' +
                (b.sub ? '<div class="llo-sub">' + esc(b.sub) + '</div>' : '') +
                '<div class="llo-kind">' + esc(b.word) + priceHtml + '</div></div>';
        }
        if (mode === 'page') {
            return '<div class="' + cls + ' llo-page"' + attrs + click + '>' +
                '<div class="llo-kind">' + esc(b.word) + '</div>' +
                (b.img ? '<img class="llo-pimg" loading="lazy" src="' + esc(window._cdnThumb ? window._cdnThumb(b.img) : b.img) + '" alt="">'
                       : '<div class="llo-emo">' + esc(b.emoji) + '</div>') +
                '<div class="llo-t">' + esc(b.title) + priceHtml + '</div>' +
                (b.sub && !qrows ? '<div class="llo-sub">' + esc(b.sub) + '</div>' : '') +
                (qrows ? '<div class="llo-qs">' + qrows + '</div>' : '') +
                attHtml +
                (b.gone || b.k === 'thing' ? '' : '<div class="llo-btn">' + esc(openWord(b.k)) + '</div>') + '</div>';
        }
        return '<div class="' + cls + ' llo-card"' + attrs + click + '>' +
            (b.img ? '<img class="llo-cimg" loading="lazy" src="' + esc(micro(b.img)) + '" alt="">'
                   : '<div class="llo-emo">' + esc(b.emoji) + '</div>') +
            '<div class="llo-body"><div class="llo-kind">' + esc(b.word) + '</div>' +
            '<div class="llo-t">' + esc(b.title) + priceHtml + '</div>' +
            (b.sub && !qrows ? '<div class="llo-sub">' + esc(b.sub) + '</div>' : '') +
            (qrows ? '<div class="llo-qs">' + qrows + '</div>' : '') +
            attHtml + '</div>' +
            (b.gone || b.k === 'thing' ? '' : '<div class="llo-go">' + esc(openWord(b.k)) + ' ›</div>') + '</div>';
    };

    function injectThingCss() {
        if (document.getElementById('lloThingCss')) return;
        var st = document.createElement('style');
        st.id = 'lloThingCss';
        st.textContent = [
            '.llo-qs{display:flex;flex-direction:column;gap:3px;margin-top:4px;min-width:0}',
            '.llo-q{display:flex;gap:8px;font-size:12px;line-height:1.3;min-width:0}',
            '.llo-qk{flex:0 0 38%;max-width:38%;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.llo-qv{flex:1;min-width:0;overflow-wrap:anywhere}',
            '.llo-tile .llo-qs{display:none}',
            '.llo-price{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:9px;background:rgba(184,134,43,.16);color:var(--ll-brass,#b8862b);font-size:11px;font-weight:700;white-space:nowrap;vertical-align:middle}',
            '.llo-timg{width:100%;height:42px;object-fit:cover;border-radius:7px;display:block}',
            '.llo-cimg{width:52px;height:52px;object-fit:cover;border-radius:9px;flex-shrink:0}',
            '.llo-pimg{width:100%;max-height:170px;object-fit:cover;border-radius:10px;display:block;margin:4px 0}',
            '.llo-att{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-top:6px}',
            '.llo-att-img{width:34px;height:34px;object-fit:cover;border-radius:6px}',
            '.llo-att-chip{font-size:11px;padding:2px 7px;border:1px solid rgba(127,127,127,.3);border-radius:8px;opacity:.85;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.mobj-th{display:flex;align-items:center;gap:8px;padding:4px 0 8px;font-weight:600}',
            '.mobj-th .mobj-back{appearance:none;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;border-radius:8px;padding:3px 9px;font:inherit;cursor:pointer;touch-action:manipulation}',
            '.mobj-qrow{padding:6px 0;border-top:1px dashed rgba(127,127,127,.25)}',
            '.mobj-qrow.is-sub{margin-left:14px;border-top:none;padding-top:2px}',
            '.mobj-qhead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;font-size:12px}',
            '.mobj-ql{font-weight:600;opacity:.85}',
            '.mobj-lock{font:inherit;font-size:11px;background:transparent;color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:2px 5px}',
            '.mobj-attach{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 0;font-size:12px}',
            '.mobj-attach .llq-chip{font-size:12px;padding:4px 9px}',
            '.mobj-thfoot{display:flex;gap:6px;justify-content:flex-end;padding-top:8px}',
            '.mobj-add{appearance:none;border:none;background:var(--ll-brass,#b8862b);color:#fff;border-radius:8px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer;touch-action:manipulation}',
            '.mobj-add[disabled]{opacity:.55;cursor:default}',
            /* The Things tab: a row, a ✎ on your own, the define door at the foot */
            '.mobj-irow{display:flex;align-items:stretch;gap:4px}',
            '.mobj-irow .mobj-item{flex:1;min-width:0}',
            '.mobj-edit{appearance:none;flex:0 0 36px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;border-radius:8px;font-size:15px;cursor:pointer;min-width:0;min-height:0;touch-action:manipulation}',
            '.mobj-shelf{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;opacity:.6;margin:10px 2px 4px}',
            '.mobj-shelf:first-child{margin-top:2px}',
            '.mobj-star{appearance:none;flex:0 0 36px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;border-radius:8px;font-size:16px;cursor:pointer;min-width:0;min-height:0;touch-action:manipulation}',
            '.mobj-star.on{color:var(--ll-brass,#b8862b)}',
            '.mobj-define{appearance:none;display:block;width:100%;margin-top:6px;border:1.5px dashed var(--ll-brass,#b8862b);background:transparent;color:inherit;border-radius:10px;padding:9px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;touch-action:manipulation}',
            /* The creator: one block per quality, its own settings under it */
            '.mobj-cr{display:flex;flex-direction:column;gap:8px}',
            '.mobj-crf{display:flex;flex-direction:column;gap:3px;font-size:12px}',
            '.mobj-crf>span{font-weight:600;opacity:.8}',
            '.mobj-cr input[type=text],.mobj-cr input[type=number],.mobj-cr textarea,.mobj-cr select{font:inherit;font-size:13px;color:inherit;background:transparent;border:1px solid rgba(127,127,127,.4);border-radius:8px;padding:6px 8px;min-width:0;box-sizing:border-box;width:100%}',
            '.mobj-cr textarea{resize:vertical;min-height:52px}',
            '.mobj-crname{display:flex;gap:6px}',
            '.mobj-crname .mobj-cremo{flex:0 0 54px;text-align:center}',
            '.mobj-crq{border:1px solid rgba(127,127,127,.28);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px}',
            '.mobj-crqh{display:flex;gap:6px;align-items:center}',
            '.mobj-crqh input{flex:1}',
            '.mobj-crqh select{flex:0 0 auto;width:auto}',
            '.mobj-crx{appearance:none;border:none;background:transparent;color:inherit;opacity:.6;font-size:14px;cursor:pointer;padding:4px 6px;min-width:0;min-height:0;touch-action:manipulation}',
            '.mobj-crrow{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px}',
            '.mobj-crrow label{display:inline-flex;gap:4px;align-items:center}',
            '.mobj-crrow input[type=number],.mobj-crrow input[type=text],.mobj-crrow select{flex:1 1 70px;width:auto}',
            '.mobj-crmore{appearance:none;align-self:flex-start;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;touch-action:manipulation}',
            // Same row as "+ Another question": a chip is just a shortcut for
            // it, seeded instead of blank, so they read as one family of
            // "add a question" controls, not a separate feature.
            '.mobj-crmorerow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}',
            '.mobj-crpreset{appearance:none;border:1px dashed rgba(127,127,127,.4);background:transparent;color:inherit;opacity:.8;border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;touch-action:manipulation}',
            '.mobj-crnote{font-size:12px;opacity:.75;line-height:1.4}',
            '.mobj-crtick{display:flex;gap:6px;align-items:flex-start;font-size:12px;line-height:1.35}',
            /* 10-09: the creator is a panel over whatever opened it (the note
               form, a group's page): a modal <dialog>, so it stacks in the top
               layer above both, on the HUD panel tokens (never --ll-panel
               wrapped in a gradient: --ll-panel-img is always an image). */
            /* !important throughout: hud.css paints every dialog the glass
               --ll-panel (see-through), and the page's phone rules force a
               dialog's width, margin and padding. Opaque = the panel image
               over the slate colour, as the map card does. */
            '#objCreatorDlg{border:none!important;padding:0!important;position:fixed!important;inset:0!important;margin:auto!important;' +
                'transform:none!important;width:min(580px,100vw)!important;max-width:100vw!important;height:auto;max-height:92dvh!important;' +
                'border-radius:16px!important;background:var(--ll-panel-img,none)!important;background-color:var(--ll-slate,#fff)!important;' +
                'color:var(--ll-paper,#111827)!important;box-shadow:0 12px 44px rgba(0,0,0,.38)!important;overflow:hidden!important}',
            '#objCreatorDlg[open]{display:flex!important;flex-direction:column}',
            '#objCreatorDlg::backdrop{background:rgba(0,0,0,.45)}',
            '@media (max-width:600px){#objCreatorDlg{width:100vw!important;height:100dvh!important;max-height:100dvh!important;border-radius:0!important}}',
            '.occ-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid rgba(127,127,127,.25);font-weight:700;font-size:15px}',
            '.occ-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.occ-x{appearance:none;border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit;border-radius:50%;width:32px;height:32px;min-width:0;min-height:0;font-size:14px;cursor:pointer;touch-action:manipulation}',
            '.occ-body{flex:1;min-height:0;overflow:auto;padding:12px 14px;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}',
            '.occ-foot{display:flex;justify-content:flex-end;gap:8px;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(127,127,127,.25)}',
            '.occ-foot .mobj-thfoot{padding:0}',
            /* A shared quality: read-only here, its home's to change */
            '.mobj-crq.is-linked{border-style:dashed;gap:4px}',
            '.mobj-crlink{display:flex;gap:6px;align-items:center;font-size:13px;font-weight:600}',
            '.mobj-crlink .mobj-crlt{flex:1;min-width:0}',
            '.mobj-crlsub{font-size:12px;opacity:.72;line-height:1.35}',
            '.mobj-crcopy{appearance:none;align-self:flex-start;border:none;background:transparent;color:inherit;opacity:.8;text-decoration:underline;font:inherit;font-size:12px;padding:2px 0;cursor:pointer;min-height:0;touch-action:manipulation}',
            '.mobj-crpick{border:1px solid rgba(127,127,127,.35);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px}',
            /* A scrolling column: rows keep their own height (flex: none) —
               shrunk to fit the box they overlapped (10-09, desktop). */
            '.mobj-crpickl{display:flex;flex-direction:column;gap:2px;max-height:260px;overflow-y:auto;overscroll-behavior:contain}',
            '.mobj-crpickr{appearance:none;flex:none;display:flex;gap:8px;align-items:flex-start;width:100%;height:auto!important;' +
                'text-align:left;white-space:normal;line-height:1.3;border:none;background:transparent;color:inherit;padding:7px 6px;' +
                'border-radius:8px;font:inherit;cursor:pointer;min-height:0;touch-action:manipulation}',
            '.mobj-crpickr>span:first-child{flex:none;width:22px;text-align:center}',
            '.mobj-crpickr .mobj-crlsub{overflow-wrap:anywhere}',
            '.mobj-crpickr:hover{background:rgba(127,127,127,.12)}',
            '.llo-loc{cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px}',
            '.llo-thumb{width:26px;height:26px;object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:5px}',
            '.mobj-crprof{margin-top:10px;padding:8px 10px;border:1px dashed rgba(127,127,127,.45);border-radius:10px;display:flex;flex-direction:column;gap:6px;font-size:12px}',
            '.mobj-crprof .mobj-crnote{margin:0;font-weight:700;opacity:.8}',
            '.mobj-crprofq input{flex:1;min-width:0}',
            /* Qualifiers (10-03): a quality's own sub-qualities, one level deep,
               nested visually the same way the answer form already does
               (.mobj-qrow.is-sub, defined above) — indented, a lighter border. */
            '.mobj-crquals{display:flex;flex-direction:column;gap:6px;margin-left:16px;padding-left:10px;border-left:2px solid rgba(127,127,127,.2)}',
            '.mobj-crq.is-sub{border-style:dashed;padding:6px}',
            // Its own class, not .mobj-crmore too: that class is how the TOP-
            // level "+ Another question" button gets found (document.
            // querySelector('.mobj-crmore')), and this one nests inside every
            // top-level quality block, ahead of it in document order — sharing
            // the class would make that lookup find this one instead, even
            // with zero qualifiers added yet.
            '.mobj-crmore-sub{appearance:none;align-self:flex-start;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;border-radius:8px;font:inherit;cursor:pointer;touch-action:manipulation;font-size:11px;padding:4px 9px;margin-left:16px}',
            '.mobj-crlimit{font-size:11px;opacity:.6;margin-left:16px}'
        ].join('\n');
        (document.head || document.documentElement).appendChild(st);
    }

    function openWord(k) {
        return k === 'template' ? 'Use' : k === 'panel' ? 'Add' : 'Open';
    }

    function toast(msg) {
        if (typeof window.showToast === 'function') window.showToast(msg);
    }

    // Leave whatever is covering the map before opening something on it.
    function clearOverlays() {
        try { if (typeof window.closeNoteReader === 'function') window.closeNoteReader(); } catch (e) {}
    }

    function useTemplate(mid) {
        fetch('/api/media/' + mid + '/object_template', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (!d || !d.template) { toast('That template is no longer available'); return; }
                if (window.clickLat == null) window.clickLat = window.userLat || 0;
                if (window.clickLng == null) window.clickLng = window.userLng || 0;
                if (typeof window.openNewNoteModal !== 'function') return;
                window.openNewNoteModal(window.clickLat, window.clickLng);
                setTimeout(function () {
                    if (typeof window.applyTemplate === 'function') window.applyTemplate(d.template);
                }, 60);
            })
            .catch(function () { toast('Could not open that template'); });
    }

    // A thing opens in place: its tile becomes the card with every answer the
    // viewer may see, and a tap on the card folds it back to a tile.
    function toggleThing(mid) {
        var m = reg[mid];
        var els = document.querySelectorAll('.llo[data-thumb-media-id="' + Number(mid) + '"][data-object-kind="thing"]');
        if (!m || !els.length) return;
        els.forEach(function (el) {
            var toCard = el.classList.contains('llo-tile');
            var html = window.llObjectCard(m, toCard ? 'card' : 'tile', toCard ? null : (parseInt(el.dataset.lloSz, 10) || 82));
            var tmp = document.createElement('div'); tmp.innerHTML = html;
            var next = tmp.firstElementChild;
            if (!next) return;
            if (toCard) { next.dataset.lloSz = String(el.offsetWidth || 82); next.style.width = '100%'; next.style.maxWidth = '420px'; }
            el.replaceWith(next);
        });
    }

    window.llObjectOpen = function (mid) {
        if (reg[mid] && kindOf(reg[mid]) === 'thing') { toggleThing(mid); return; }
        var m = reg[mid];
        if (!m) return;
        var o = m.object || {};
        var k = o.kind || kindOf(m);
        if (o.unavailable) { toast('This is no longer available'); return; }
        if (k !== 'template' && k !== 'panel') clearOverlays();
        switch (k) {
            case 'note':
            case 'line':
                if (window._openNoteInApp) window._openNoteInApp(o.id);
                return;
            case 'list':
                if (o.can_edit && typeof window.openNoteListView === 'function') {
                    window.openNoteListView(o.id, o.title);
                } else if (o.share_token && typeof window._openSharedList === 'function') {
                    window._openSharedList(o.share_token);
                } else {
                    toast('That list is not shared');
                }
                return;
            case 'group':
                if (typeof window.openGroupProfile === 'function') window.openGroupProfile(o.id);
                return;
            case 'pool':
                if (o.note_id && window._openNoteInApp) window._openNoteInApp(o.note_id);
                else if (o.group_id && typeof window.openGroupProfile === 'function') window.openGroupProfile(o.group_id);
                return;
            case 'game':
                if (typeof window._openGamePanel === 'function') window._openGamePanel(o.id);
                return;
            case 'quest':
                if (typeof window._openGamePanel === 'function') window._openGamePanel(o.game_id);
                return;
            case 'template':
                useTemplate(mid);
                return;
            case 'panel':
                var p = m.specs && m.specs.panel;
                if (p && typeof window._offerQSImport === 'function') window._offerQSImport(p);
                return;
            case 'model':
                // The mode overlay works anywhere the map does; the composer's
                // Things tab is the place to add one of your own instead.
                if (typeof window._openModeOverlay === 'function') window._openModeOverlay(o.id);
                return;
        }
    };

    // ── The picker (the 🧩 Object card's editor) ────────────────────────────
    // One tap on a row adds it: the card is a list of things you already have,
    // so a second "Add" button would only ask the same question twice. Editing
    // an existing object re-points it in place (window._editingBlockId, set by
    // _editBlock, makes _createBlock update rather than create).
    var TABS = ['thing', 'model', 'note', 'line', 'list', 'group', 'pool', 'game', 'quest', 'template', 'panel'];
    var st = { kind: 'note', q: '', seq: 0, rows: [] };
    window._mobjPicked = null;

    function hidden(feature) {
        return typeof window._featureHidden === 'function' && window._featureHidden(feature);
    }
    function tabs() {
        return TABS.filter(function (k) { return !(k === 'pool' && hidden('pools')); });
    }
    function $(id) { return document.getElementById(id); }

    function paintTabs() {
        var el = $('mobjTabs');
        if (!el) return;
        el.innerHTML = tabs().map(function (k) {
            var kd = KINDS[k];
            return '<button type="button" class="mobj-tab" role="tab" data-kind="' + k + '" aria-selected="' +
                (k === st.kind) + '">' + kd.icon + ' ' + esc(k === 'panel' ? 'Panel' : k === 'thing' ? 'Thing' : kd.word) + '</button>';
        }).join('');
    }

    function localPanels() {
        var out = [];
        try { out = JSON.parse(localStorage.getItem('ll_qs_custom_layers') || '[]') || []; } catch (e) {}
        return out.filter(function (l) { return l && l.id; });
    }

    function paintRows() {
        var el = $('mobjList');
        if (!el) return;
        if (st.kind === 'thing' && !st.loading) { paintThingRows(el); return; }
        if (!st.rows.length) {
            el.innerHTML = '<div class="mobj-empty">' + (st.loading ? 'Loading…'
                : st.kind === 'panel' ? 'No search panels of your own on this device yet.'
                : st.kind === 'thing' ? 'No kinds of thing defined yet.'
                : 'Nothing here' + (st.q ? ' matches “' + esc(st.q) + '”' : ' yet') + '.') + '</div>';
            return;
        }
        el.innerHTML = st.rows.map(function (r, i) {
            return '<button type="button" class="mobj-item" role="option" data-i="' + i + '">' +
                '<span class="llo-emo">' + esc(r.emoji || (KINDS[r.kind] || {}).icon || '') + '</span>' +
                '<span style="min-width:0;flex:1;display:block;"><span class="mobj-t" style="display:block;">' + esc(r.title) + '</span>' +
                (r.sub ? '<span class="llo-sub" style="display:block;">' + esc(r.sub) + '</span>' : '') + '</span></button>';
        }).join('');
    }

    // The Things tab is the object library (owner, 10-09: "an object library
    // with some defaults, ones that the user has saved, and ones saved
    // publicly for others to use"): Defaults, Mine (made + ★ saved), My
    // groups', Public — a ✎ on what I may edit, ☆/★ on what others share, and
    // at the foot the way to define a new one.
    var SHELVES = [['default', 'Defaults'], ['mine', 'Mine'], ['group', 'My groups’'], ['public', 'Public']];
    function shelfOf(r) { return r.shelf === 'saved' ? 'mine' : (r.shelf || 'default'); }
    function thingRowHtml(r, i) {
        var star = (r.shelf === 'saved' || r.shelf === 'public')
            ? '<button type="button" class="mobj-star' + (r.saved ? ' on' : '') + '" data-star="' + i + '" title="'
              + (r.saved ? 'Saved — tap to remove from my library' : 'Save to my library') + '" aria-pressed="' + (r.saved ? 'true' : 'false')
              + '" aria-label="' + (r.saved ? 'Remove ' : 'Save ') + esc(r.title) + '">' + (r.saved ? '★' : '☆') + '</button>' : '';
        return '<div class="mobj-irow"><button type="button" class="mobj-item" role="option" data-i="' + i + '">' +
            '<span class="llo-emo">' + esc(r.emoji || '🧩') + '</span>' +
            '<span style="min-width:0;flex:1;display:block;"><span class="mobj-t" style="display:block;">' + esc(r.title) + '</span>' +
            (r.sub ? '<span class="llo-sub" style="display:block;">' + esc(r.sub) + '</span>' : '') + '</span></button>' +
            star +
            (r.mine ? '<button type="button" class="mobj-edit" data-edit="' + i + '" title="Change ' + esc(r.title) + '" aria-label="Change ' + esc(r.title) + '">✎</button>' : '') +
            '</div>';
    }
    function paintThingRows(el) {
        injectThingCss();
        var html = '';
        SHELVES.forEach(function (sh) {
            var rows = [];
            st.rows.forEach(function (r, i) { if (shelfOf(r) === sh[0]) rows.push(thingRowHtml(r, i)); });
            if (rows.length) html += '<div class="mobj-shelf">' + esc(sh[1])
                + (sh[0] === 'public' ? ' <span style="font-weight:400;text-transform:none;letter-spacing:0;">— ★ one to pin it as a map panel</span>' : '')
                + '</div>' + rows.join('');
        });
        el.innerHTML = html + (st.rows.length ? '' : '<div class="mobj-empty">' + (st.q ? 'No object matches “' + esc(st.q) + '”.' : 'No objects yet.') + '</div>') +
            '<button type="button" class="mobj-define">＋ Define a new object…</button>';
    }

    function load() {
        var my = ++st.seq;
        if (st.kind === 'thing') {
            // The models, not instances: picking one opens the form for it.
            st.loading = true; st.rows = []; paintRows();
            var q0 = st.q.toLowerCase();
            fetch('/api/object_models').then(function (r) { return r.json(); }).then(function (list) {
                if (my !== st.seq) return;
                st.loading = false;
                st.rows = (list || []).filter(function (m) {
                    return !q0 || String(m.label || '').toLowerCase().indexOf(q0) !== -1;
                }).map(function (m) {
                    var sub = m.quality_count + ' qualit' + (m.quality_count === 1 ? 'y' : 'ies');
                    if (m.shelf === 'mine') sub += m.public ? ' · shared publicly' : ' · only you';
                    else if (m.shelf === 'group') sub += ' · ' + ((m.group && m.group.name) || 'a group') + (m.public ? ' · shared publicly' : '');
                    else if (m.shelf === 'public' || m.shelf === 'saved') sub += m.maker ? ' · by @' + m.maker : '';
                    return { kind: 'thing', concept_id: m.id, id: m.id, title: m.label, emoji: m.emoji || '🧩',
                             mine: m.can_edit != null ? !!m.can_edit : !!m.mine, shelf: m.shelf, saved: !!m.saved,
                             use: m.use_count || 0, sub: sub };
                });
                paintRows();
            }).catch(function () { if (my === st.seq) { st.loading = false; st.rows = []; paintRows(); } });
            return;
        }
        if (st.kind === 'model') {
            // The same library the Things tab lists — picked as the TYPE.
            st.loading = true; st.rows = []; paintRows();
            var qm = st.q.toLowerCase();
            fetch('/api/object_models').then(function (r) { return r.json(); }).then(function (list) {
                if (my !== st.seq) return;
                st.loading = false;
                st.rows = (Array.isArray(list) ? list : []).filter(function (m) {
                    return !qm || String(m.label || '').toLowerCase().indexOf(qm) !== -1;
                }).map(function (m) {
                    return { kind: 'model', id: m.id, title: m.label, emoji: m.emoji || '🗂️',
                             sub: m.question || ((m.quality_count || 0) + ' qualities') };
                });
                paintRows();
            }).catch(function () { if (my === st.seq) { st.loading = false; st.rows = []; paintRows(); } });
            return;
        }
        if (st.kind === 'panel') {
            var q = st.q.toLowerCase();
            st.loading = false;
            st.rows = localPanels().filter(function (l) {
                return !q || String(l.label || '').toLowerCase().indexOf(q) !== -1;
            }).map(function (l) {
                // A custom panel's pills live in lm_qs_v1_<id>, not in its
                // shell (buttons is usually []) — without the cfg the shared
                // snapshot arrived with 0 buttons.
                var cfg = null;
                try { cfg = JSON.parse(localStorage.getItem('lm_qs_v1_' + l.id) || 'null'); } catch (e) {}
                var n = (l.buttons || []).length + ((cfg && cfg.custom) || []).length;
                return { kind: 'panel', id: l.id, title: l.label || 'Search panel', emoji: l.emoji || '🔎',
                         sub: n + ' button' + (n === 1 ? '' : 's'), panel: l, cfg: cfg };
            });
            paintRows();
            return;
        }
        st.loading = true; st.rows = []; paintRows();
        fetch('/api/objects/mine?kind=' + encodeURIComponent(st.kind) + '&q=' + encodeURIComponent(st.q),
              { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (my !== st.seq) return;      // a newer tab or filter won
                st.loading = false;
                st.rows = (d && d.items) || [];
                paintRows();
            })
            .catch(function () { if (my === st.seq) { st.loading = false; st.rows = []; paintRows(); } });
    }

    var _qTimer = null;
    function bind() {
        var row = $('mediaObjectRow');
        if (!row || row._mobjBound) return;
        row._mobjBound = true;
        $('mobjTabs').addEventListener('click', function (e) {
            var b = e.target.closest('.mobj-tab');
            if (!b) return;
            st.kind = b.dataset.kind;
            paintTabs(); load();
        });
        $('mobjQ').addEventListener('input', function () {
            clearTimeout(_qTimer);
            _qTimer = setTimeout(function () { st.q = ($('mobjQ').value || '').trim(); load(); }, 220);
        });
        $('mobjList').addEventListener('click', function (e) {
            if (e.target.closest('.mobj-define')) { openCreator(null); return; }
            var star = e.target.closest('.mobj-star');
            if (star) {
                var sr = st.rows[Number(star.dataset.star)];
                if (!sr) return;
                star.disabled = true;
                fetch('/api/object_models/' + sr.concept_id + '/save', { method: sr.saved ? 'DELETE' : 'POST' })
                    .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
                    .then(function (res) {
                        if (!res.ok) { star.disabled = false; toast((res.d && res.d.error) || 'Could not save it'); return; }
                        toast(sr.saved ? 'Removed from your library' : '★ Saved — it’s a map panel now');
                        if (window._invalidateObjectModels) window._invalidateObjectModels();
                        // ★ is the pin-as-panel gesture (10-11): the mode
                        // panels follow the save at once.
                        if (window._refreshModeQSLayers) window._refreshModeQSLayers();
                        load();
                    }).catch(function () { star.disabled = false; toast('Could not save it'); });
                return;
            }
            var ed = e.target.closest('.mobj-edit');
            if (ed) {
                var er = st.rows[Number(ed.dataset.edit)];
                if (er) fetch('/api/object_models/' + er.concept_id).then(function (r) { return r.json(); })
                    .then(function (def) { if (def && def.id) openCreator(def); })
                    .catch(function () { toast('Could not load that'); });
                return;
            }
            var b = e.target.closest('.mobj-item');
            if (!b) return;
            var r = st.rows[Number(b.dataset.i)] || null;
            if (r && r.kind === 'thing') { openThingForm(r.concept_id, null); return; }
            window._mobjPicked = r;
            window._addObjectBlock();
        });
    }

    // ── The thing form: one row per quality, the same control the drawer uses ──
    var _thing = null;   // { def, values: {slug: state}, qpriv: {slug: 'friends'|'private'}, attach: {mid: true}, editing }
    var _pendingAttach = null;   // media ids "Make this a thing" sends ahead of the model pick
    function thingChrome(on) {
        var t = $('mobjTabs'), q = $('mobjQ');
        if (t) t.style.display = on ? 'none' : '';
        if (q) q.style.display = on ? 'none' : '';
    }
    function openThingForm(conceptId, editing) {
        injectThingCss();
        var el = $('mobjList');
        if (el) el.innerHTML = '<div class="mobj-empty">Loading…</div>';
        thingChrome(true);
        // The form owns the list now: a Things-list load still in flight (the
        // library opens the picker, then the edit asks for this form) must not
        // paint over it when it lands — load() drops a stale st.seq. Found
        // 10-09: editing a thing reopened the object list instead of its answers.
        var my = ++st.seq;
        fetch('/api/object_models/' + conceptId).then(function (r) { return r.json(); }).then(function (def) {
            if (my !== st.seq) return;      // something newer took the list
            if (!def || !def.qualities) { thingChrome(false); toast('That kind of thing is gone'); return; }
            _thing = { def: def, values: {}, qpriv: {}, attach: {}, editing: editing || null };
            if (_pendingAttach && !editing) {
                _pendingAttach.forEach(function (id) { _thing.attach[id] = true; });
                _pendingAttach = null;
            }
            if (editing && editing.object && editing.object.qualities) {
                editing.object.qualities.forEach(function (q) {
                    var qd = findQ(def, q.slug);
                    if (!qd) return;
                    var vals = (q.values || []).map(function (v, i) {
                        if (qd.value_type === 'number') return Number(String(v).replace(/[^0-9.\-]/g, ''));
                        if (qd.value_type === 'bool') return v === 'Yes';
                        // A place or media value comes back structured (Phase B).
                        if ((qd.value_type === 'location' || qd.value_type === 'media') && q.items && q.items[i]) return q.items[i];
                        return v;
                    });
                    _thing.values[q.slug] = { values: vals };
                    if (q.lock && q.lock !== 'public') _thing.qpriv[q.slug] = q.lock;
                });
                ((editing.specs && editing.specs.attach) || []).forEach(function (id) { _thing.attach[id] = true; });
            }
            paintThingForm();
        }).catch(function () { thingChrome(false); toast('Could not load that'); });
    }
    function findQ(def, slug) {
        var hit = null;
        (def.qualities || []).forEach(function (q) {
            if (q.slug === slug) hit = q;
            (q.qualifiers || []).forEach(function (qq) { if (qq.slug === slug) hit = qq; });
        });
        return hit;
    }
    function stripItems() {
        var out = [];
        document.querySelectorAll('#mediaPreviewStrip [data-media-id]').forEach(function (t) {
            var id = Number(t.getAttribute('data-media-id'));
            var mt = t.getAttribute('data-media-type') || '';
            if (!id || mt === 'object') return;
            if (_thing && _thing.editing && _thing.editing.id === id) return;
            var word = mt === 'image' ? '🖼' : mt === 'video' ? '🎬' : mt === 'audio' ? '🎙' : mt === 'link' ? '🔗' : mt === 'text' ? '📝' : '•';
            var label = (t.getAttribute('title') || t.getAttribute('aria-label') || mt || 'item').slice(0, 24);
            out.push({ id: id, label: word + ' ' + label, type: mt });
        });
        return out;
    }
    // What the map page lends a place question (Phase B): my position, the
    // note's own spot, and the notes on the map by place name.
    function locHooks() {
        return {
            mine: function (cb) {
                if (window.userLat && window.userLng) { cb({ lat: window.userLat, lng: window.userLng, label: 'My location' }); return; }
                if (!navigator.geolocation) { cb(null); return; }
                navigator.geolocation.getCurrentPosition(function (p) { cb({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'My location' }); },
                                                         function () { toast('Could not get your location'); cb(null); }, { timeout: 8000 });
            },
            here: function () {
                var n = window._currentEditNoteId && window.noteById && window.noteById.get(window._currentEditNoteId);
                if (n && n.lat != null && n.lat !== 0) return { lat: n.lat, lng: n.lng, label: 'Where this note is' };
                var d = window._nmDraftLatLng;
                if (d && d.lat != null && d.lat !== 0) return { lat: d.lat, lng: d.lng, label: 'Where this note is' };
                return null;
            },
            search: function (q) {
                return (window.allNoteData || []).filter(function (n) {
                    return n && n.place_name && !n.is_live_profile && String(n.place_name).toLowerCase().indexOf(q) !== -1;
                }).slice(0, 8).map(function (n) { return { note_id: n.id, label: String(n.place_name).slice(0, 60), lat: n.lat, lng: n.lng }; });
            }
        };
    }
    function paintThingForm() {
        var el = $('mobjList'); if (!el || !_thing) return;
        var def = _thing.def;
        el.innerHTML = '';
        var head = document.createElement('div'); head.className = 'mobj-th';
        var back = document.createElement('button'); back.type = 'button'; back.className = 'mobj-back'; back.textContent = '‹ Kinds';
        back.onclick = function () { _thing = null; thingChrome(false); load(); };
        var name = document.createElement('span'); name.textContent = (def.emoji ? def.emoji + ' ' : '') + def.label;
        head.appendChild(back); head.appendChild(name); el.appendChild(head);
        if (def.question) { var q = document.createElement('div'); q.className = 'llo-sub'; q.textContent = def.question; el.appendChild(q); }

        function row(qd, sub) {
            var r = document.createElement('div'); r.className = 'mobj-qrow' + (sub ? ' is-sub' : ''); r.dataset.slug = qd.slug;
            var h = document.createElement('div'); h.className = 'mobj-qhead';
            var l = document.createElement('span'); l.className = 'mobj-ql'; l.textContent = qd.label + (qd.unit ? ' (' + qd.unit + ')' : '');
            var lock = document.createElement('select'); lock.className = 'mobj-lock'; lock.title = 'Who may see this answer';
            [['', 'Everyone who sees the note'], ['friends', 'Friends'], ['private', 'Only me']].forEach(function (p) {
                var o = document.createElement('option'); o.value = p[0]; o.textContent = p[1];
                if ((_thing.qpriv[qd.slug] || '') === p[0]) o.selected = true; lock.appendChild(o);
            });
            lock.onchange = function () { if (lock.value) _thing.qpriv[qd.slug] = lock.value; else delete _thing.qpriv[qd.slug]; };
            h.appendChild(l); h.appendChild(lock); r.appendChild(h);
            var host = document.createElement('div');
            _thing.values[qd.slug] = _thing.values[qd.slug] || window.llQualityState(qd, 'edit');
            var qopts = { mode: 'edit', compact: true };
            if (qd.value_type === 'media') {
                qopts.mediaItems = stripItems();
                if (window._qualityUpload) {
                    qopts.uploadMedia = window._qualityUpload;
                    qopts.repaint = function () { var nr = row(qd, sub); r.replaceWith(nr); paintQualifiers(qd, nr); };
                }
            }
            if (qd.value_type === 'location') { qopts.locHooks = locHooks(); qopts.repaint = function () { var nr = row(qd, sub); r.replaceWith(nr); paintQualifiers(qd, nr); }; }
            window.llQualityInput(host, qd, _thing.values[qd.slug], function () { paintQualifiers(qd, r); }, qopts);
            r.appendChild(host);
            return r;
        }
        function filled(slug) { var s = _thing.values[slug]; return !!(s && s.values && s.values.length); }
        function paintQualifiers(qd, r) {
            // A qualifier unfolds under its quality once that has an answer.
            var next = r.nextElementSibling;
            while (next && next.classList.contains('is-sub')) { var gone = next; next = next.nextElementSibling; gone.remove(); }
            if (!filled(qd.slug)) return;
            var after = r;
            (qd.qualifiers || []).forEach(function (qq) { var rr = row(qq, true); after.insertAdjacentElement('afterend', rr); after = rr; });
        }
        (def.qualities || []).forEach(function (qd) {
            var r = row(qd, false); el.appendChild(r); paintQualifiers(qd, r);
        });

        var items = stripItems();
        if (items.length) {
            var at = document.createElement('div'); at.className = 'mobj-attach';
            var lab = document.createElement('span'); lab.textContent = '📎 Goes with:'; at.appendChild(lab);
            items.forEach(function (it) {
                var b = document.createElement('button'); b.type = 'button'; b.className = 'llq-chip' + (_thing.attach[it.id] ? ' on' : ''); b.textContent = it.label;
                b.onclick = function () { if (_thing.attach[it.id]) delete _thing.attach[it.id]; else _thing.attach[it.id] = true; b.classList.toggle('on'); };
                at.appendChild(b);
            });
            el.appendChild(at);
        }
        var foot = document.createElement('div'); foot.className = 'mobj-thfoot';
        // ✨ Suggest: Claude reads the attached photo (else the strip's first)
        // and prefills this model's answers for the user to confirm. Priced in
        // AI credits; a 402 opens the credits sheet and retries on top-up.
        var sImgs = items.filter(function (it) { return it.type === 'image'; });
        var sImg = sImgs.filter(function (it) { return _thing.attach[it.id]; })[0] || sImgs[0];
        if (sImg && !_thing.editing) {
            var sug = document.createElement('button'); sug.type = 'button'; sug.className = 'mobj-back';
            sug.textContent = '✨ Suggest from photo';
            sug.onclick = function doSuggest() {
                sug.disabled = true; sug.textContent = '✨ Looking…';
                fetch('/api/media/ai-suggest/' + sImg.id, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'thing', concept_id: def.id })
                }).then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
                .then(function (res) {
                    sug.disabled = false; sug.textContent = '✨ Suggest from photo';
                    if (res.s === 402) {
                        if (window._openAICredits) { window._aiCreditAfterPay = doSuggest; window._openAICredits('suggest'); }
                        else toast('Not enough AI credits');
                        return;
                    }
                    var t = res.d && res.d.thing;
                    if (!t || t.concept_id !== def.id || !t.values) { toast(res.d && (res.d.reason || res.d.error) || 'No suggestion for this photo'); return; }
                    Object.keys(t.values).forEach(function (slug) {
                        var qd = findQ(def, slug);
                        if (!qd || qd.value_type === 'location' || qd.value_type === 'media') return;
                        var vals = (Array.isArray(t.values[slug]) ? t.values[slug] : [t.values[slug]]).map(function (v) {
                            if (qd.value_type === 'number') { var n = Number(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; }
                            if (qd.value_type === 'bool') return v === true || String(v).toLowerCase() === 'yes' || String(v).toLowerCase() === 'true';
                            return String(v);
                        }).filter(function (v) { return v !== null && v !== ''; });
                        if (vals.length) _thing.values[slug] = { values: vals };
                    });
                    paintThingForm();
                    toast('✨ Suggested — check the answers before adding');
                }).catch(function () {
                    sug.disabled = false; sug.textContent = '✨ Suggest from photo';
                    toast('Suggest did not answer');
                });
            };
            foot.appendChild(sug);
        }
        var add = document.createElement('button'); add.type = 'button'; add.className = 'mobj-add';
        add.textContent = _thing.editing ? 'Save' : 'Add to note';
        add.onclick = function () {
            var values = {};
            Object.keys(_thing.values).forEach(function (slug) { var s = _thing.values[slug]; if (s && s.values && s.values.length) values[slug] = s.values.slice(); });
            if (!Object.keys(values).length) { toast('Answer at least one thing about it'); return; }
            window._mobjPicked = { kind: 'thing', specs: { kind: 'thing', concept_id: def.id, values: values, qprivacy: _thing.qpriv,
                                                           attach: Object.keys(_thing.attach).map(Number) } };
            _thing = null; thingChrome(false);
            window._addObjectBlock();
        };
        foot.appendChild(add); el.appendChild(foot);
    }

    // ── The object creator (10-02) ─────────────────────────────────────────
    // Define what a kind of thing is: its name and the questions everyone who
    // has one answers. It is yours to use at once; it becomes a map panel for
    // everyone once an admin approves it (leelamaps.py _object_approved).
    // Editing sends every quality back with its slug, because the server
    // replaces the list and a quality left out is detached: so the hidden
    // ones ("Also called", media, location) and every quality's qualifiers
    // ride along untouched.
    var CR_TYPES = [['enum', 'Choices'], ['number', 'Number'], ['text', 'Words'], ['bool', 'Yes / no'],
                    ['location', 'A place'], ['media', 'A photo or file']];
    // (none) excluded from the picker on purpose — synonyms is the server's own
    // "Also called" quality (leelamaps.py _object_set_children), never a role a
    // user picks for one of their own questions.
    var CR_ROLES = [['', '(none)'], ['price', 'Price'], ['title', 'Title'], ['photo', 'Photo'], ['location', 'Location']];
    var CR_MAX_QUALIFIERS = 12;
    var CR_MAX_PROFILE_QS = 6;   // profile questions an object may ask (server caps the same)
    // Common starting points, not a shared/linked entity — picking one just
    // seeds a normal editable row via crRow, the same shape a saved quality
    // already comes back in. No server round-trip, no identity kept.
    var CR_PRESETS = [
        {chip: 'Price', def: {label: 'Price', value_type: 'number', unit: 'USD', map_role: 'price'}},
        {chip: 'Brand', def: {label: 'Brand', value_type: 'text'}},
        {chip: 'Material', def: {label: 'Material', value_type: 'enum', options: ['Wood', 'Metal', 'Fabric', 'Plastic', 'Other']}},
        {chip: 'Color', def: {label: 'Color', value_type: 'enum', options: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Black', 'White']}},
        {chip: 'Size', def: {label: 'Size', value_type: 'enum', options: ['Small', 'Medium', 'Large']}},
        {chip: 'Condition', def: {label: 'Condition', value_type: 'enum', options: ['New', 'Like new', 'Used', 'Well loved']}},
        {chip: 'Quantity', def: {label: 'Quantity', value_type: 'number', input: {min: 0}}},
        {chip: 'Year', def: {label: 'Year', value_type: 'number'}}
    ];
    var _cr = null;   // { editing, label, emoji, question, tpl, rows:[…], keep:[…], opts }
    // The creator's panel (owner, 10-09: "should instead open a panel (that
    // lays on top) for fully creating the object"). Body-appended so Android
    // back (llCloseTop: the last open dialog) closes it, not the note under it.
    function crDialog() {
        var d = $('objCreatorDlg');
        if (d) return d;
        injectThingCss();
        d = document.createElement('dialog');
        d.id = 'objCreatorDlg';
        d.setAttribute('data-no-light-dismiss', '');
        d.setAttribute('aria-label', 'Define an object');
        d.innerHTML = '<div class="occ-head"><span class="occ-title"></span>'
            + '<button type="button" class="occ-x" aria-label="Close">✕</button></div>'
            + '<div class="occ-body" id="mobjCrBody"></div><div class="occ-foot" id="mobjCrFoot"></div>';
        document.body.appendChild(d);
        d.querySelector('.occ-x').onclick = function () { crClose(false); };
        // Esc asks too, rather than dropping the work.
        d.addEventListener('cancel', function (e) { e.preventDefault(); crClose(false); });
        // Closed from outside (Android back): unsaved work is asked about, and
        // kept if the answer is no.
        d.addEventListener('close', function () {
            if (!_cr || _cr._closing) return;
            if (crDirty() && !window.confirm('Discard this object?')) { try { d.showModal(); } catch (e) {} return; }
            var o = _cr.opts; _cr = null;
            if (o && o.onCancel) try { o.onCancel(); } catch (e) {}
        });
        return d;
    }
    function crDirty() {
        if (!_cr) return false;
        try { return JSON.stringify(crBody()) !== _cr._start; } catch (e) { return true; }
    }
    // saved: the work is in, close without asking.
    function crClose(saved) {
        var d = $('objCreatorDlg');
        if (!saved && crDirty() && !window.confirm('Discard this object?')) return;
        var o = _cr && _cr.opts;
        if (_cr) _cr._closing = true;
        if (d && d.open) d.close();
        _cr = null;
        if (!saved && o && o.onCancel) try { o.onCancel(); } catch (e) {}
    }
    // A quality another object owns, hung here as is (10-09: shared qualities).
    function crLinkRow(q) { return { linked: true, orig: q, label: q.label }; }
    // "Make my own copy instead": the same definition, minted under this object.
    function crCopyOf(q) {
        var c = JSON.parse(JSON.stringify(q || {}));
        ['id', 'slug', 'linked', 'home', 'used_by', 'use_count', 'kind'].forEach(function (k) { delete c[k]; });
        c.qualifiers = (c.qualifiers || []).map(function (sub) {
            var x = Object.assign({}, sub); delete x.id; delete x.slug; return x;
        });
        return c;
    }
    // isQualifier: a qualifier is one level deep only (leelamaps.py
    // _OBJECT_MAX_QUALIFIERS / _object_set_children depth=1), so it gets no
    // map role (that names what a TOP-level quality feeds on the thing's own
    // card/map pin) and no qualifiers of its own.
    function crRow(q, isQualifier) {
        var inp = (q && q.input) || {};
        var t = q && ['enum', 'number', 'text', 'bool', 'location', 'media'].indexOf(q.value_type) !== -1 ? q.value_type : 'enum';
        return { orig: q || null, label: q ? q.label : '', type: t,
                 options: q && q.options ? q.options.join('\n') : '',
                 multi: !!inp.multi, custom: q ? inp.allow_custom !== false : true,
                 unit: (q && q.unit) || '', min: inp.min != null ? String(inp.min) : '', max: inp.max != null ? String(inp.max) : '',
                 step: inp.step != null ? String(inp.step) : '',
                 sensitive: !!(q && q.is_sensitive),
                 question: (q && q.question && q.question !== q.label + '?') ? q.question : '',
                 emoji: (q && q.emoji) || '',
                 role: (!isQualifier && q && q.map_role && q.map_role !== 'synonyms') ? q.map_role : '',
                 qualifiers: isQualifier ? [] : ((q && q.qualifiers) || []).map(function (sub) { return crRow(sub, true); }) };
    }
    function openCreator(def, opts) {
        injectThingCss();
        _cr = { editing: def || null, label: def ? def.label : '', emoji: def ? (def.emoji || '') : '',
                question: def && def.question && def.question !== def.label + '?' ? def.question : '',
                tpl: !def && !(opts && opts.groupId), rows: [], keep: [], profileAsk: true, profileQs: [],
                pub: !!(def && def.public),
                opts: opts || {}, picking: false, pickQ: '', picks: null };
        // What it asks of a member's profile (10-03): the object itself as a
        // slot (default on) and any questions of its own.
        var pi = def && Array.isArray(def.profile_items) ? def.profile_items : null;
        if (pi) {
            _cr.profileAsk = pi.some(function (it) { return it && it.type === 'object'; });
            _cr.profileQs = pi.filter(function (it) { return it && it.type === 'text' && it.field; })
                .map(function (it) { return { title: it.title || '', hint: it.hint || '' }; });
        }
        ((def && def.qualities) || []).forEach(function (q) {
            if (q.map_role === 'synonyms') _cr.keep.push(q);
            else if (q.linked) _cr.rows.push(crLinkRow(q));
            else _cr.rows.push(crRow(q, false));
        });
        if (!_cr.rows.length) _cr.rows.push(crRow(null, false));
        var dlg = crDialog();
        paintCreator();
        _cr._start = JSON.stringify(crBody());
        if (!dlg.open) dlg.showModal();
    }
    function crInput(type, value, ph, on, cls) {
        var i = document.createElement('input'); i.type = type; i.value = value; if (ph) i.placeholder = ph;
        if (cls) i.className = cls;
        i.addEventListener('input', function () { on(i.value); });
        return i;
    }
    function crField(label, node) {
        var f = document.createElement('label'); f.className = 'mobj-crf';
        var s = document.createElement('span'); s.textContent = label; f.appendChild(s); f.appendChild(node);
        return f;
    }
    function crCheck(text, on, set) {
        var l = document.createElement('label'); var c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!on;
        c.addEventListener('change', function () { set(c.checked); });
        l.appendChild(c); l.appendChild(document.createTextNode(' ' + text)); return l;
    }
    // One quality row, top-level or a qualifier nested under one — the same
    // shape either way, minus the role select and the qualifiers section a
    // qualifier doesn't get. `onRemove` detaches it from whichever array it
    // came from; `repaint` is always the top-level paintCreator (a qualifier
    // change still has to re-render the whole form, same as any other edit).
    function crTypeWord(t) {
        var w = CR_TYPES.filter(function (x) { return x[0] === t; })[0];
        return w ? w[1] : (t || '');
    }
    function crQualSummary(q) {
        var bits = [crTypeWord(q.value_type)];
        if (q.value_type === 'enum' && (q.options || []).length) {
            bits.push(q.options.slice(0, 5).join(', ') + (q.options.length > 5 ? '…' : ''));
        }
        if (q.value_type === 'number' && q.unit) bits.push(q.unit);
        if ((q.qualifiers || []).length) bits.push(q.qualifiers.length + ' qualifier' + (q.qualifiers.length === 1 ? '' : 's'));
        return bits.join(' · ');
    }
    // The objects that share a quality (owner, 10-09: "linked qualities should
    // show which objects share them"): named as the server lets this viewer
    // know them, its home marked, anyone else's private ones only counted.
    function crSharers(q) {
        var list = (q && q.shared_with) || [], more = (q && q.shared_hidden) || 0;
        var names = list.map(function (o) {
            return (o.emoji ? o.emoji + ' ' : '') + o.label + (o.home ? ' (its home)' : '');
        });
        // A popular quality: the first few by name (its home leads), then a count.
        var CAP = 5;
        if (names.length > CAP) { more += names.length - CAP; names = names.slice(0, CAP); }
        if (more) names.push(more + ' more');
        return names.join(', ');
    }
    // A shared quality: what it is and whose, removable, or copied to edit.
    function crRenderLinked(r, onRemove, repaint) {
        var q = document.createElement('div'); q.className = 'mobj-crq is-linked';
        var h = document.createElement('div'); h.className = 'mobj-crlink';
        var t = document.createElement('span'); t.className = 'mobj-crlt';
        t.textContent = '🔗 ' + (r.orig.emoji ? r.orig.emoji + ' ' : '') + r.orig.label;
        h.appendChild(t);
        var x = document.createElement('button'); x.type = 'button'; x.className = 'mobj-crx'; x.textContent = '✕';
        x.setAttribute('aria-label', 'Remove this question'); x.onclick = onRemove;
        h.appendChild(x); q.appendChild(h);
        var sub = document.createElement('div'); sub.className = 'mobj-crlsub';
        var home = r.orig.home;
        sub.textContent = crQualSummary(r.orig);
        q.appendChild(sub);
        var who = document.createElement('div'); who.className = 'mobj-crlsub mobj-crshare';
        var names = crSharers(r.orig);
        who.textContent = (names ? 'Shared with ' + names : 'Shared') + ' — one search finds them all'
            + (home ? '; ' + home.label + '’s makers change it' : '');
        q.appendChild(who);
        var cp = document.createElement('button'); cp.type = 'button'; cp.className = 'mobj-crcopy';
        cp.textContent = 'Make my own copy instead';
        cp.onclick = function () {
            var i = _cr.rows.indexOf(r);
            if (i !== -1) _cr.rows[i] = crRow(crCopyOf(r.orig), false);
            repaint();
        };
        q.appendChild(cp);
        return q;
    }
    function crRenderRow(r, onRemove, isQualifier, repaint) {
        if (r.linked) return crRenderLinked(r, onRemove, repaint);
        var q = document.createElement('div'); q.className = 'mobj-crq' + (isQualifier ? ' is-sub' : '');
        var h = document.createElement('div'); h.className = 'mobj-crqh';
        h.appendChild(crInput('text', r.label, 'e.g. Key, Length, Maker', function (v) { r.label = v; }));
        var sel = document.createElement('select'); sel.setAttribute('aria-label', 'How it is answered');
        CR_TYPES.forEach(function (t) { var o = document.createElement('option'); o.value = t[0]; o.textContent = t[1]; if (t[0] === r.type) o.selected = true; sel.appendChild(o); });
        sel.onchange = function () { r.type = sel.value; repaint(); };
        h.appendChild(sel);
        var x = document.createElement('button'); x.type = 'button'; x.className = 'mobj-crx'; x.textContent = '✕';
        x.setAttribute('aria-label', 'Remove this question');
        x.onclick = onRemove;
        h.appendChild(x); q.appendChild(h);
        // One of this object's own that other objects have borrowed.
        var lent = !isQualifier && r.orig ? crSharers(r.orig) : '';
        if (lent) {
            var ln = document.createElement('div'); ln.className = 'mobj-crlsub mobj-crshare';
            ln.textContent = '🔗 Also on ' + lent + ' — a change here reaches them too.';
            q.appendChild(ln);
        }
        if (r.type === 'enum') {
            var ta = document.createElement('textarea'); ta.value = r.options; ta.placeholder = 'The choices, one per line';
            ta.addEventListener('input', function () { r.options = ta.value; });
            q.appendChild(ta);
            var row = document.createElement('div'); row.className = 'mobj-crrow';
            row.appendChild(crCheck('Pick more than one', r.multi, function (v) { r.multi = v; }));
            row.appendChild(crCheck('Allow writing in another', r.custom, function (v) { r.custom = v; }));
            q.appendChild(row);
        } else if (r.type === 'number') {
            var nr = document.createElement('div'); nr.className = 'mobj-crrow';
            nr.appendChild(crInput('text', r.unit, 'Unit, e.g. cm', function (v) { r.unit = v; }));
            nr.appendChild(crInput('number', r.min, 'From', function (v) { r.min = v; }));
            nr.appendChild(crInput('number', r.max, 'To', function (v) { r.max = v; }));
            nr.appendChild(crInput('number', r.step, 'Step', function (v) { r.step = v; }));
            q.appendChild(nr);
        } else if (r.type === 'text') {
            var tr = document.createElement('div'); tr.className = 'mobj-crrow';
            tr.appendChild(crCheck('Pick more than one', r.multi, function (v) { r.multi = v; }));
            q.appendChild(tr);
        }
        var extra = document.createElement('div'); extra.className = 'mobj-crrow';
        if (!isQualifier) {
            var roleSel = document.createElement('select'); roleSel.setAttribute('aria-label', 'What this feeds on the map, once in use');
            CR_ROLES.forEach(function (t) { var o = document.createElement('option'); o.value = t[0]; o.textContent = t[1]; if (t[0] === (r.role || '')) o.selected = true; roleSel.appendChild(o); });
            roleSel.onchange = function () { r.role = roleSel.value; };
            extra.appendChild(crField('Role', roleSel));
        }
        extra.appendChild(crInput('text', r.question, 'Custom question (optional)', function (v) { r.question = v; }));
        extra.appendChild(crInput('text', r.emoji, '🔧', function (v) { r.emoji = v; }, 'mobj-cremo ll-emoji-input'));
        q.appendChild(extra);
        q.appendChild(crCheck('Keep private by default', r.sensitive, function (v) { r.sensitive = v; }));
        if (!isQualifier) {
            var qualBox = document.createElement('div'); qualBox.className = 'mobj-crquals';
            r.qualifiers.forEach(function (sub, si) {
                qualBox.appendChild(crRenderRow(sub, function () { r.qualifiers.splice(si, 1); repaint(); }, true, repaint));
            });
            q.appendChild(qualBox);
            if (r.qualifiers.length < CR_MAX_QUALIFIERS) {
                var addQ = document.createElement('button'); addQ.type = 'button'; addQ.className = 'mobj-crmore-sub';
                addQ.textContent = '＋ Add a qualifier';
                addQ.onclick = function () { r.qualifiers.push(crRow(null, true)); repaint(); };
                q.appendChild(addQ);
            } else {
                var lim = document.createElement('div'); lim.className = 'mobj-crlimit';
                lim.textContent = 'Up to ' + CR_MAX_QUALIFIERS + ' qualifiers';
                q.appendChild(lim);
            }
        }
        return q;
    }
    function paintCreator() {
        var dlg = crDialog();
        var el = $('mobjCrBody'), footHost = $('mobjCrFoot'); if (!el || !_cr) return;
        var keepScroll = el.scrollTop;
        el.innerHTML = ''; footHost.innerHTML = '';
        dlg.querySelector('.occ-title').textContent = _cr.editing ? 'Change ' + _cr.editing.label
            : (_cr.opts.groupName ? 'A new object for ' + _cr.opts.groupName : 'A new object');

        var box = document.createElement('div'); box.className = 'mobj-cr';
        var nm = document.createElement('div'); nm.className = 'mobj-crname';
        nm.appendChild(crInput('text', _cr.emoji, '🧩', function (v) { _cr.emoji = v; }, 'mobj-cremo ll-emoji-input'));
        var nmi = crInput('text', _cr.label, 'What is it? e.g. Didgeridoo', function (v) { _cr.label = v; });
        nmi.maxLength = 120; nmi.id = 'mobjCrName'; nm.appendChild(nmi);
        box.appendChild(crField('Name', nm));
        box.appendChild(crField('The question it asks (optional)', crInput('text', _cr.question, 'e.g. Which didgeridoo is it?', function (v) { _cr.question = v; })));

        var qh = document.createElement('div'); qh.className = 'mobj-crnote';
        qh.textContent = 'What does everyone who has one answer about it? A qualifier narrows one of these (e.g. a bicycle’s Drivetrain has its own Gears) — role/question/emoji/private answer whichever question it fits best, and a qualifier adds under it.';
        box.appendChild(qh);
        _cr.rows.forEach(function (r, i) {
            box.appendChild(crRenderRow(r, function () { _cr.rows.splice(i, 1); if (!_cr.rows.length) _cr.rows.push(crRow(null, false)); paintCreator(); }, false, paintCreator));
        });
        var morerow = document.createElement('div'); morerow.className = 'mobj-crmorerow';
        var more = document.createElement('button'); more.type = 'button'; more.className = 'mobj-crmore'; more.textContent = '＋ Another question';
        more.onclick = function () { _cr.rows.push(crRow(null, false)); paintCreator(); };
        morerow.appendChild(more);
        // A quality that already exists, shared rather than copied (10-09).
        var use = document.createElement('button'); use.type = 'button'; use.className = 'mobj-crmore mobj-cruse';
        use.textContent = '＋ Use an existing quality';
        use.onclick = function () { _cr.picking = !_cr.picking; paintCreator(); if (_cr && _cr.picking) crPickLoad(); };
        morerow.appendChild(use);
        CR_PRESETS.forEach(function (p) {
            var chip = document.createElement('button'); chip.type = 'button'; chip.className = 'mobj-crpreset';
            chip.textContent = p.chip;
            chip.onclick = function () { _cr.rows.push(crRow(p.def, false)); paintCreator(); };
            morerow.appendChild(chip);
        });
        box.appendChild(morerow);
        if (_cr.picking) box.appendChild(crPickBox());
        // On a member's profile (10-03): someone invited from this object's
        // mode, or who adds it to their profile, gets these as slots to fill.
        var pbox = document.createElement('div'); pbox.className = 'mobj-crprof';
        var ph = document.createElement('div'); ph.className = 'mobj-crnote'; ph.textContent = 'On a member’s profile';
        pbox.appendChild(ph);
        var _pname = String(_cr.label || '').trim();
        pbox.appendChild(crCheck('Ask new members to add ' + (_pname ? 'a ' + (_cr.emoji ? _cr.emoji + ' ' : '') + _pname : 'one') + ' to their profile',
                                 _cr.profileAsk, function (v) { _cr.profileAsk = v; }));
        _cr.profileQs.forEach(function (pq, pi) {
            var prow = document.createElement('div'); prow.className = 'mobj-crrow mobj-crprofq';
            prow.appendChild(crInput('text', pq.title, 'Profile question, e.g. Playing since', function (v) { pq.title = v; }));
            prow.appendChild(crInput('text', pq.hint, 'Hint (optional)', function (v) { pq.hint = v; }));
            var px = document.createElement('button'); px.type = 'button'; px.className = 'mobj-crx'; px.textContent = '✕';
            px.setAttribute('aria-label', 'Remove this profile question');
            px.onclick = function () { _cr.profileQs.splice(pi, 1); paintCreator(); };
            prow.appendChild(px); pbox.appendChild(prow);
        });
        if (_cr.profileQs.length < CR_MAX_PROFILE_QS) {
            var addP = document.createElement('button'); addP.type = 'button'; addP.className = 'mobj-crmore-sub'; addP.textContent = '＋ Profile question';
            addP.onclick = function () { _cr.profileQs.push({ title: '', hint: '' }); paintCreator(); };
            pbox.appendChild(addP);
        }
        box.appendChild(pbox);
        if (!_cr.editing && !_cr.opts.groupId) {
            var tick = document.createElement('label'); tick.className = 'mobj-crtick';
            var tc = document.createElement('input'); tc.type = 'checkbox'; tc.checked = _cr.tpl; tc.id = 'mobjCrTpl';
            tc.onchange = function () { _cr.tpl = tc.checked; };
            tick.appendChild(tc); tick.appendChild(document.createTextNode(' Also save it as a template, so posting one is a tap away'));
            box.appendChild(tick);
        }
        // The library (10-09): shared publicly, anyone finds and uses it at once.
        var pt = document.createElement('label'); pt.className = 'mobj-crtick';
        var pc = document.createElement('input'); pc.type = 'checkbox'; pc.checked = !!_cr.pub; pc.id = 'mobjCrPublic';
        pc.onchange = function () { _cr.pub = pc.checked; };
        pt.appendChild(pc); pt.appendChild(document.createTextNode(' Share publicly — anyone can find it in the library and use it'));
        box.appendChild(pt);
        var note = document.createElement('div'); note.className = 'mobj-crnote';
        note.textContent = (_cr.opts.groupId
            ? 'It belongs to the group: its members get it at once, and its admins and mods look after it.'
            : 'It is yours to use now.') + ' Share it publicly and anyone can use it; an admin can make it a default.' +
            (_cr.editing && _cr.editing.approved && !_cr.editing.seeded ? ' Changing its name or questions sends it back for approval.' : '');
        box.appendChild(note);
        el.appendChild(box);
        var foot = document.createElement('div'); foot.className = 'mobj-thfoot';
        var save = document.createElement('button'); save.type = 'button'; save.className = 'mobj-add'; save.id = 'mobjCrSave';
        save.textContent = _cr.editing ? 'Save changes' : 'Create it';
        save.onclick = function () { crSave(save); };
        foot.appendChild(save); footHost.appendChild(foot);
        el.scrollTop = keepScroll;
        if (!_cr.editing && !_cr.label) setTimeout(function () { try { nmi.focus(); } catch (e) {} }, 40);
    }
    // ── Picking a quality that already exists ───────────────────────────────
    var _pickT = null;
    function crPickLoad() {
        if (!_cr) return;
        var cr = _cr;
        var url = '/api/qualities?q=' + encodeURIComponent(cr.pickQ || '')
            + (cr.editing ? '&exclude=' + cr.editing.id : '');
        fetch(url).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
            if (_cr !== cr) return;
            cr.picks = list || [];
            var l = document.querySelector('#objCreatorDlg .mobj-crpickl');
            if (l) crPaintPicks(l);
        }).catch(function () { if (_cr === cr) { cr.picks = []; } });
    }
    function crPickBox() {
        var box = document.createElement('div'); box.className = 'mobj-crpick';
        var inp = crInput('text', _cr.pickQ, 'Find a quality: Brand, Scale, Size…', function (v) {
            _cr.pickQ = v; clearTimeout(_pickT); _pickT = setTimeout(crPickLoad, 220);
        });
        box.appendChild(inp);
        var help = document.createElement('div'); help.className = 'mobj-crnote';
        help.textContent = 'Shared, not copied: it stays one quality, so a search for it finds this object and every other that has it.';
        box.appendChild(help);
        var l = document.createElement('div'); l.className = 'mobj-crpickl';
        box.appendChild(l);
        crPaintPicks(l);
        setTimeout(function () { try { inp.focus(); } catch (e) {} }, 30);
        return box;
    }
    function crPaintPicks(l) {
        if (!_cr) return;
        var have = {};
        _cr.rows.forEach(function (r) { if (r.linked && r.orig) have[r.orig.id] = 1; });
        var list = (_cr.picks || []).filter(function (q) { return !have[q.id]; });
        l.innerHTML = '';
        if (_cr.picks === null) { l.innerHTML = '<div class="mobj-crnote">Loading…</div>'; return; }
        if (!list.length) { l.innerHTML = '<div class="mobj-crnote">Nothing to share by that name — “＋ Another question” makes a new one.</div>'; return; }
        list.forEach(function (q) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'mobj-crpickr';
            var e = document.createElement('span'); e.textContent = q.emoji || '🔗';
            var t = document.createElement('span'); t.style.cssText = 'flex:1;min-width:0;';
            var tt = document.createElement('span'); tt.style.cssText = 'display:block;font-weight:600;font-size:13px;'; tt.textContent = q.label;
            var ts = document.createElement('span'); ts.className = 'mobj-crlsub'; ts.style.display = 'block';
            var on = crSharers(q);
            ts.textContent = crQualSummary(q) + (on ? ' · on ' + on : '');
            t.appendChild(tt); t.appendChild(ts);
            b.appendChild(e); b.appendChild(t);
            b.onclick = function () {
                _cr.rows = _cr.rows.filter(function (r) { return r.linked || String(r.label || '').trim(); });
                _cr.rows.push(crLinkRow(q));
                _cr.picking = false;
                paintCreator();
            };
            l.appendChild(b);
        });
    }
    // Shared by a top-level quality and a qualifier — the same fields either
    // way, minus map_role (qualifiers never get one) and minus qualifiers of
    // their own (one level deep only).
    function crRowBody(r, orig, isQualifier) {
        var q = orig ? Object.assign({}, orig) : {};
        q.label = r.label.trim(); q.value_type = r.type;
        var inp = {};
        if (r.type === 'enum') {
            q.options = String(r.options || '').split(/\n|,/).map(function (o) { return o.trim(); }).filter(Boolean);
            inp.multi = !!r.multi; inp.allow_custom = !!r.custom;
        } else if (r.type === 'text') {
            q.options = [];
            inp.multi = !!r.multi;
        } else {
            q.options = [];
        }
        if (r.type === 'number') {
            q.unit = String(r.unit || '').trim() || null;
            if (r.min !== '' && !isNaN(Number(r.min))) inp.min = Number(r.min);
            if (r.max !== '' && !isNaN(Number(r.max))) inp.max = Number(r.max);
            if (r.step !== '' && !isNaN(Number(r.step))) inp.step = Number(r.step);
        } else {
            q.unit = null;
        }
        q.input = inp;
        q.is_sensitive = !!r.sensitive;
        var qq = String(r.question || '').trim();
        if (qq) q.question = qq; else delete q.question;
        var qe = String(r.emoji || '').trim();
        if (qe) q.emoji = qe; else delete q.emoji;
        if (!isQualifier) {
            if (r.role) q.map_role = r.role; else delete q.map_role;
            q.qualifiers = (r.qualifiers || []).filter(function (sub) { return String(sub.label || '').trim(); })
                .map(function (sub) { return crRowBody(sub, sub.orig, true); });
        }
        return q;
    }
    function crBody() {
        var quals = _cr.rows.filter(function (r) { return r.linked || String(r.label || '').trim(); })
            .map(function (r) { return r.linked ? { link: r.orig.id } : crRowBody(r, r.orig, false); });
        // The object's own slot (the server fills in its id — a new object
        // has none yet) and its profile questions, in the template-item shape.
        var prof = (_cr.profileAsk ? [{ type: 'object', kind: 'thing', concept_id: _cr.editing ? _cr.editing.id : 0 }] : [])
            .concat((_cr.profileQs || []).filter(function (q) { return String(q.title || '').trim(); })
                .map(function (q) { return { type: 'text', field: true, title: String(q.title).trim(), hint: String(q.hint || '').trim() }; }));
        return { label: String(_cr.label || '').trim(), emoji: String(_cr.emoji || '').trim(),
                 question: String(_cr.question || '').trim(), qualities: quals.concat(_cr.keep),
                 profile_items: prof, public: !!_cr.pub };
    }
    // Recurses into qualifiers too — a choices qualifier with no choices and
    // no write-in is exactly as unanswerable as a top-level one.
    function crEnumBad(list) {
        return (list || []).some(function (q) {
            if (q.value_type === 'enum' && !q.options.length && q.input && !q.input.allow_custom) return true;
            return crEnumBad(q.qualifiers);
        });
    }
    function crSave(btn) {
        var body = crBody();
        if (!body.label) { toast('Give it a name'); return; }
        if (crEnumBad(body.qualities)) {
            toast('A choices question needs its choices, or "Allow writing in another"'); return;
        }
        var editing = _cr.editing, wantTpl = !editing && _cr.tpl, opts = _cr.opts || {};
        if (!editing && opts.groupId) body.group_id = opts.groupId;
        btn.disabled = true;
        fetch(editing ? '/api/object_models/' + editing.id : '/api/object_models', {
            method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); })
          .then(function (res) {
            btn.disabled = false;
            var d = res.d || {};
            if (res.status === 409 && d.existing_id) {
                // The name is taken: answer the one that exists instead (in a
                // note), or say so (anywhere else — it is not ours to give).
                if (opts.onSaved) { toast('“' + body.label + '” already exists — pick another name'); return; }
                toast('“' + body.label + '” already exists, so here it is');
                crClose(true); _cr = null; openThingForm(d.existing_id, null); return;
            }
            if (!res.ok || !d.id) { toast(d.error || 'Could not save it'); return; }
            if (window._invalidateObjectModels) window._invalidateObjectModels();
            // Saved: the panel goes, and whoever opened it carries on — the
            // note's card answers the new object, a group's page lists it.
            var then = function () {
                crClose(true); _cr = null;
                if (opts.onSaved) { try { opts.onSaved(d); } catch (e) {} return; }
                openThingForm(d.id, null);
            };
            if (!wantTpl) { toast(editing ? '✓ Saved' : 'Created'); then(); return; }
            // Its template: the object without answers, so "post a didgeridoo"
            // is one pick in the template list (and on its mode, once approved).
            fetch('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: d.label, emoji: d.emoji || '🧩', privacy: 'public',
                                       items: [{ type: 'object', kind: 'thing', concept_id: d.id, label: d.label, emoji: d.emoji || '🧩' }] }) })
                .then(function (r) { toast(r.ok ? 'Created, with its template' : 'Created (the template did not save)'); then(); })
                .catch(function () { toast('Created (the template did not save)'); then(); });
          }).catch(function () { btn.disabled = false; toast('Could not save it'); });
    }
    window._mobjOpenCreator = function (opts) { openCreator(null, opts); };
    // The creator from anywhere (10-09): {edit: def | id, groupId, groupName,
    // onSaved(def), onCancel()}. The note library's door passes nothing and
    // gets today's after-save: the new object's answer form in the card.
    window.llObjectCreator = {
        open: function (opts) {
            opts = opts || {};
            if (opts.edit && typeof opts.edit !== 'object') {
                return fetch('/api/object_models/' + opts.edit).then(function (r) { return r.json(); })
                    .then(function (def) { if (def && def.id) openCreator(def, opts); });
            }
            openCreator(opts.edit || null, opts);
        },
        close: function () { crClose(false); },
        isOpen: function () { var d = $('objCreatorDlg'); return !!(d && d.open); }
    };

    window._mobjOpen = function (opts) {
        var row = $('mediaObjectRow');
        if (!row) return;
        bind();
        var want = opts && opts.kind;
        // "Make this a thing" on a photo: the ids ride along and pre-attach
        // themselves to whichever model gets picked (consumed in openThingForm).
        _pendingAttach = (opts && opts.attach && opts.attach.length)
            ? opts.attach.map(Number) : null;
        if (want && tabs().indexOf(want) !== -1) st.kind = want;
        if (tabs().indexOf(st.kind) === -1) st.kind = 'thing';
        window._mobjPicked = null;
        st.q = '';
        var q = $('mobjQ'); if (q) q.value = '';
        row.style.display = 'block';
        _thing = null; _cr = null; thingChrome(false);
        paintTabs();
        // Editing a thing reopens its form, answers and locks in place.
        if (opts && opts.edit && opts.kind === 'thing' && opts.edit.specs && opts.edit.specs.concept_id) {
            openThingForm(opts.edit.specs.concept_id, opts.edit); return;
        }
        // Straight to one object's form: a template's unanswered slot, or the
        // ＋ on a mode's panel (10-02).
        if (opts && opts.thing) { st.kind = 'thing'; paintTabs(); openThingForm(opts.thing, null); return; }
        load();
    };

    window._addObjectBlock = async function () {
        var p = window._mobjPicked;
        if (!p) { toast('Pick something to add'); return; }
        var specs = p.kind === 'panel' ? { kind: 'panel', panel: p.panel, cfg: p.cfg || null }
                  : p.kind === 'thing' ? p.specs : { kind: p.kind, id: p.id };
        if (typeof window._llCreateBlock !== 'function') return;
        var wasEditing = !!window._editingBlockId;
        try {
            await window._llCreateBlock({ media_type: 'object', specs: specs });
            window._mobjPicked = null;
            // The template's slot for this object is answered (note-form.js).
            if (p.kind === 'thing' && !wasEditing && window._nfThingSlotDone) window._nfThingSlotDone(parseInt(specs.concept_id, 10));
            if (typeof window._blockCancel === 'function') window._blockCancel('object');
        } catch (e) {
            window._mobjPicked = null;
            toast(e && e.message ? e.message : 'Could not add that');
        }
    };
})();
