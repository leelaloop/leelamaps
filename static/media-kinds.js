/* Media kinds — how an uploaded item looks as what it is (10-21).
 *
 * The library takes four kinds of upload: image, video, audio and file (a
 * document: pdf, docx, xlsx, zip…). Every surface that draws a tile — the
 * popup strip, its single card, folder albums, the composer strip, a profile's
 * library, the map card — used to end in `else → 🎵`, so anything that was not
 * a picture or a video was drawn as audio, and video was a bare ▶️. This is the
 * one place a kind's face is decided:
 *
 *   llMedia.tileInner(m, w, h)  the visual inside a tile of w×h px (the caller
 *                               keeps its own wrapper, chips and onclick)
 *   llMedia.meta(m)             {ext, label, color, emoji, size} for a document
 *   llMedia.poster(url, w)      a video's frame / an audio's waveform, as an image
 *   llMedia.viewer(m)           the lightbox body for audio and documents
 *   llMedia.download(m)         take the item away, through the gated route
 *
 * A document's bytes only ever come from /api/media/<id>/file, which asks the
 * note's gate, the item's audience and its lock before it hands out a signed
 * link that expires in minutes (leelamaps.py media_file). m.url for a document
 * IS that route; m.file_url is the same route for every upload kind.
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // Families, not every extension: what a reader needs is "this is a
    // spreadsheet", in the colour their office suite taught them.
    var FAMILIES = [
        { exts: ['pdf'],                         label: 'PDF',  color: '#dc2626', emoji: '📕', word: 'PDF' },
        { exts: ['doc', 'docx', 'odt', 'rtf'],   label: 'DOC',  color: '#2563eb', emoji: '📄', word: 'Document' },
        { exts: ['xls', 'xlsx', 'ods', 'csv'],   label: 'XLS',  color: '#16a34a', emoji: '📊', word: 'Spreadsheet' },
        { exts: ['ppt', 'pptx', 'odp'],          label: 'PPT',  color: '#ea580c', emoji: '📽️', word: 'Slides' },
        { exts: ['epub'],                        label: 'EPUB', color: '#7c3aed', emoji: '📚', word: 'Book' },
        { exts: ['zip'],                         label: 'ZIP',  color: '#57534e', emoji: '🗜️', word: 'Archive' },
        { exts: ['txt', 'md', 'json'],           label: 'TXT',  color: '#475569', emoji: '📃', word: 'Text' }
    ];
    // What the picker offers — the same list the server takes (DOC_EXTENSIONS).
    var DOC_ACCEPT = '.pdf,.txt,.csv,.md,.rtf,.json,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.epub,.zip';

    function ext(m) {
        var n = String((m && (m.filename || m.title)) || '').toLowerCase();
        var i = n.lastIndexOf('.');
        return i >= 0 ? n.slice(i + 1).replace(/[^a-z0-9]/g, '') : '';
    }

    function fmtSize(b) {
        b = Number(b);
        if (!b || b < 0) return '';
        if (b < 1024) return b + ' B';
        if (b < 1024 * 1024) return Math.round(b / 1024) + ' KB';
        return (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
    }

    function meta(m) {
        var e = ext(m);
        var fam = null;
        for (var i = 0; i < FAMILIES.length; i++) if (FAMILIES[i].exts.indexOf(e) >= 0) { fam = FAMILIES[i]; break; }
        fam = fam || { label: (e || 'FILE').toUpperCase().slice(0, 4), color: '#64748b', emoji: '📄', word: 'File' };
        var name = String((m && (m.title || m.filename)) || fam.word);
        return { ext: e, label: fam.label, color: fam.color, emoji: fam.emoji, word: fam.word,
                 name: name, size: fmtSize(m && m.size_bytes), isPdf: e === 'pdf' };
    }

    // A Cloudinary video (or audio, which Cloudinary stores as video) can be
    // drawn as a still: a frame one second in, or the sound's waveform. Not a
    // Cloudinary address: no still, and the caller keeps its glyph.
    var ROUTE = /^(?:https?:\/\/[^/]+)?\/api\/(?:media\/\d+\/file|att\/[\w-]+)/;
    function poster(url, w, kind) {
        if (!url || typeof url !== 'string') return '';
        var dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
        var px = Math.round((w || 200) * dpr);
        // Our private bytes route (10-21) draws the frame / waveform itself.
        if (ROUTE.test(url)) {
            return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + (kind === 'audio' ? 'wave' : 'poster') + '&w=' + px;
        }
        if (url.indexOf('/video/upload/') < 0) return '';
        var t = kind === 'audio'
            ? 'fl_waveform,co_white,b_transparent,w_' + px + ',h_' + Math.round(px / 3)
            : 'so_1,w_' + px + ',c_limit,q_auto';
        var out = url.replace('/video/upload/', '/video/upload/' + t + '/');
        return out.replace(/\.[a-z0-9]{2,5}(\?.*)?$/i, kind === 'audio' ? '.png' : '.jpg');
    }

    // The face of an upload inside a w×h box. Image is left to the callers,
    // which already size it through _cdn; everything else is drawn here.
    function tileInner(m, w, h) {
        var t = m && m.media_type;
        // Numbers are px; a string ('100%', '160px') is used as written.
        var box = 'width:' + (typeof w === 'number' ? w + 'px' : w) + ';height:' + (typeof h === 'number' ? h + 'px' : h) + ';';
        // How small the tile really is is the container query's call (.llmk-tile
        // below): a strip may draw an "82px" tile at 50, and the caption that
        // fits at 82 is clipped there.
        var small = false;
        var pw = typeof w === 'number' ? w : 240;
        if (t === 'video') {
            var p = poster(m.url, pw, 'video');
            return '<div class="llmk-tile llmk-video" style="' + box + '">'
                + (p ? '<img loading="lazy" decoding="async" src="' + esc(p) + '" alt="" onerror="this.remove()">' : '')
                + '<span class="llmk-play" aria-hidden="true">▶</span></div>';
        }
        if (t === 'audio') {
            var wv = poster(m.url, pw, 'audio');
            var label = m.title || (m.filename ? String(m.filename).replace(/^recording_\d+\./i, 'Recording.').replace(/\.[^.]+$/, '') : 'Audio');
            return '<div class="llmk-tile llmk-audio" style="' + box + '">'
                + (wv ? '<img class="llmk-wave" loading="lazy" decoding="async" src="' + esc(wv) + '" alt="" onerror="this.remove()">' : '')
                + '<span class="llmk-audio-ic" aria-hidden="true">♪</span>'
                + (small ? '' : '<span class="llmk-cap">' + esc(label) + '</span>') + '</div>';
        }
        if (t === 'file') {
            var f = meta(m);
            return '<div class="llmk-tile llmk-file" style="' + box + '--llmk-c:' + f.color + ';">'
                + '<span class="llmk-badge">' + esc(f.label) + '</span>'
                + '<span class="llmk-cap">' + esc(f.name) + '</span>'
                + (f.size && !small ? '<span class="llmk-size">' + esc(f.size) + '</span>' : '')
                + '</div>';
        }
        return '<div class="llmk-tile llmk-other" style="' + box + '"><span aria-hidden="true">📄</span></div>';
    }

    // A lone item in a note's library is a full-width card, not a tile: a
    // document is a row that says what it is with its download beside it; a
    // recording plays where it is. onclick (an attribute string) opens it.
    function card(m, onclick) {
        var t = m && m.media_type;
        var reg = (window._llMediaReg = window._llMediaReg || {});
        reg[m.id] = m;
        if (t === 'file') {
            var f = meta(m);
            return '<div class="llmk-row" style="--llmk-c:' + f.color + ';" onclick="' + (onclick || '') + '">'
                + '<span class="llmk-badge">' + esc(f.label) + '</span>'
                + '<span class="llmk-row-txt"><b>' + esc(f.name) + '</b><small>' + esc([f.word, f.size].filter(Boolean).join(' · ')) + '</small></span>'
                + (m.downloadable ? '<button type="button" class="llmk-row-dl" aria-label="Download" title="Download" onclick="event.stopPropagation();window.llMedia.download(window._llMediaReg[' + m.id + '])">⬇</button>' : '')
                + '</div>';
        }
        if (t === 'audio') {
            var label = m.title || (m.filename ? String(m.filename).replace(/^recording_\d+\./i, 'Recording.').replace(/\.[^.]+$/, '') : 'Audio');
            return '<div class="llmk-row llmk-row-audio">'
                + '<span class="llmk-row-ic" onclick="' + (onclick || '') + '">♪</span>'
                + '<span class="llmk-row-txt"><b onclick="' + (onclick || '') + '">' + esc(label) + '</b>'
                + (m.url ? '<audio controls preload="none" src="' + esc(m.url) + '"></audio>' : '') + '</span>'
                + (m.downloadable ? '<button type="button" class="llmk-row-dl" aria-label="Download" title="Download" onclick="event.stopPropagation();window.llMedia.download(window._llMediaReg[' + m.id + '])">⬇</button>' : '')
                + '</div>';
        }
        return '<div style="position:relative;cursor:pointer;" onclick="' + (onclick || '') + '">' + tileInner(m, '100%', '160px') + '</div>';
    }

    function fileUrl(m, dl) {
        var u = (m && (m.file_url || (m.media_type === 'file' ? m.url : ''))) || '';
        return u ? u + (dl ? (u.indexOf('?') >= 0 ? '&' : '?') + 'dl=1' : '') : '';
    }

    // In the Android/iOS shell there is no browser plugin: navigating to the
    // route lets its redirect leave our host, and Capacitor hands an off-site
    // address to the system browser, which views or saves it.
    function native() {
        return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    }

    // Take it away. The route answers with a redirect to an attachment, so the
    // page stays where it is.
    function download(m) {
        var u = fileUrl(m, true);
        if (!u) return;
        if (native()) { window.location.assign(u); return; }
        var f = document.createElement('iframe');
        f.style.display = 'none';
        f.src = u;
        document.body.appendChild(f);
        setTimeout(function () { f.remove(); }, 60000);
    }

    function open(m) {
        var u = fileUrl(m, false);
        if (!u) return;
        if (native()) { window.location.assign(u); return; }
        window.open(u, '_blank', 'noopener');
    }

    // The lightbox body for a document: a PDF reads in place; anything else is
    // a card that says what it is and opens or downloads it.
    function viewer(m, opts) {
        var f = meta(m);
        var noFrame = !!(opts && opts.noFrame);
        var u = fileUrl(m, false);
        var reg = (window._llMediaReg = window._llMediaReg || {});
        reg[m.id] = m;
        var btns = '<div class="llmk-lb-actions">'
            + (u ? '<button type="button" class="llmk-btn" onclick="event.stopPropagation();window.llMedia.open(window._llMediaReg[' + m.id + '])">Open</button>' : '')
            + (m.downloadable ? '<button type="button" class="llmk-btn llmk-btn-primary" onclick="event.stopPropagation();window.llMedia.download(window._llMediaReg[' + m.id + '])">⬇ Download</button>' : '')
            + '</div>';
        if (f.isPdf && u && !noFrame) {
            return '<div class="llmk-lb-doc">'
                + '<iframe class="llmk-pdf" src="' + esc(u) + '" title="' + esc(f.name) + '"></iframe>'
                + btns + '</div>';
        }
        return '<div class="llmk-lb-card" style="--llmk-c:' + f.color + ';">'
            + '<div class="llmk-lb-badge">' + esc(f.label) + '</div>'
            + '<div class="llmk-lb-name">' + esc(f.name) + '</div>'
            + '<div class="llmk-lb-sub">' + esc([f.word, f.size].filter(Boolean).join(' · ')) + '</div>'
            + btns + '</div>';
    }

    // ── Links that play (10-21) ─────────────────────────────────────────────
    // The server reads a link's sound or video (leelamaps.py
    // _link_play_from_url) and sends link_meta.play: {kind, src, provider,
    // shape, height}. Played only from these hosts — the same list as the
    // server's LINK_EMBED_HOSTS and _csp_full's frame-src; change all three
    // together. Nothing loads from the provider until someone taps.
    var EMBED_HOSTS = ['www.youtube-nocookie.com', 'player.vimeo.com', 'open.spotify.com', 'w.soundcloud.com',
                       'embed.music.apple.com', 'embed.podcasts.apple.com', 'www.mixcloud.com',
                       'www.tiktok.com', 'www.instagram.com', 'bandcamp.com'];
    var PROVIDERS = {
        youtube:    { name: 'YouTube',    color: '#dc2626', glyph: '▶' },
        vimeo:      { name: 'Vimeo',      color: '#1ab7ea', glyph: '▶' },
        spotify:    { name: 'Spotify',    color: '#1db954', glyph: '♪' },
        soundcloud: { name: 'SoundCloud', color: '#ff5500', glyph: '♪' },
        apple:      { name: 'Apple',      color: '#fa2d48', glyph: '♪' },
        mixcloud:   { name: 'Mixcloud',   color: '#5000ff', glyph: '♪' },
        tiktok:     { name: 'TikTok',     color: '#111827', glyph: '▶' },
        instagram:  { name: 'Instagram',  color: '#d62976', glyph: '▶' },
        bandcamp:   { name: 'Bandcamp',   color: '#1da0c3', glyph: '♪' },
        file:       { name: '',           color: '#4338ca', glyph: '▶' }
    };

    function linkPlay(m) {
        var p = m && m.media_type === 'link' && m.link_meta && m.link_meta.play;
        if (!p || !p.src) return null;
        var a;
        try { a = new URL(p.src); } catch (e) { return null; }
        if (a.protocol !== 'https:') return null;
        if (p.kind === 'embed') return EMBED_HOSTS.indexOf(a.hostname) >= 0 ? p : null;
        return (p.kind === 'audio' || p.kind === 'video') ? p : null;
    }

    function provOf(p) {
        var pr = PROVIDERS[p.provider] || PROVIDERS.file;
        var glyph = p.kind === 'audio' ? '♪' : (p.kind === 'video' ? '▶' : pr.glyph);
        return { name: pr.name || (p.kind === 'audio' ? 'Audio' : 'Video'), color: pr.color, glyph: glyph };
    }

    // A poster for a playable link. ctx 'tile' (a square in a strip) or
    // 'card' (full width). onclick defaults to playing in place.
    function linkPoster(m, ctx, onclick) {
        var p = linkPlay(m);
        if (!p) return '';
        var reg = (window._llMediaReg = window._llMediaReg || {});
        reg[m.id] = m;
        var lm = m.link_meta || {};
        var pv = provOf(p);
        var title = m.title || lm.title || '';
        var face = lm.image
            ? '<img class="llmk-lp-img" loading="lazy" decoding="async" src="' + esc(lm.image) + '" alt="" onerror="this.remove()">'
            : '';
        var tap = onclick || 'event.stopPropagation();window.llMedia.playLinkIn(this)';
        var cls = 'llmk-lp llmk-lp-' + (ctx === 'tile' ? 'tile' : 'card') + (lm.image ? ' has-img' : '');
        return '<div class="' + cls + '" style="--llmk-c:' + pv.color + ';" data-llmk-link="' + m.id + '"'
            + ' role="button" tabindex="0" aria-label="' + esc('Play ' + (title || pv.name)) + '" onclick="' + tap + '">'
            + face
            + '<span class="llmk-lp-badge" aria-hidden="true">' + pv.glyph + '</span>'
            + (ctx === 'tile'
                ? (lm.image ? '' : '<span class="llmk-lp-prov">' + esc(pv.name) + '</span>')
                : '<span class="llmk-lp-cap"><b>' + esc(title || pv.name) + '</b>'
                  + (pv.name ? '<small>' + esc(pv.name) + (lm.author ? ' · ' + esc(lm.author) : '') + '</small>' : '') + '</span>')
            + '</div>';
    }

    function withAutoplay(p) {
        var src = p.src, j = src.indexOf('?') >= 0 ? '&' : '?';
        if (p.provider === 'youtube' || p.provider === 'vimeo') return src + j + 'autoplay=1';
        if (p.provider === 'soundcloud') return src + j + 'auto_play=true';
        if (p.provider === 'mixcloud') return src + j + 'autoplay=1';
        return src;
    }

    // The player itself. autoplay when the tap that asked for it already happened.
    function linkPlayer(p, opts) {
        var auto = !!(opts && opts.autoplay);
        if (p.kind === 'audio') {
            return '<div class="llmk-lplay llmk-lplay-audio"><audio controls preload="none"' + (auto ? ' autoplay' : '')
                + ' src="' + esc(p.src) + '"></audio></div>';
        }
        if (p.kind === 'video') {
            return '<div class="llmk-lplay llmk-lplay-video"><video controls playsinline preload="metadata"' + (auto ? ' autoplay' : '')
                + ' src="' + esc(p.src) + '"></video></div>';
        }
        var src = auto ? withAutoplay(p) : p.src;
        var ifr = '<iframe src="' + esc(src) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write"'
            + ' allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy" title="' + esc(provOf(p).name || 'Player') + '"';
        if (p.shape === 'bar') {
            return '<div class="llmk-lplay llmk-lplay-bar">' + ifr + ' style="height:' + (parseInt(p.height, 10) || 152) + 'px;"></iframe></div>';
        }
        if (p.shape === 'tall') {
            return '<div class="llmk-lplay llmk-lplay-tall"><div class="llmk-lplay-box">' + ifr + '></iframe></div></div>';
        }
        return '<div class="llmk-lplay llmk-lplay-wide"><div class="llmk-lplay-box">' + ifr + '></iframe></div></div>';
    }

    // Tap-to-play in place: the poster becomes its player. One at a time —
    // starting another puts the last one back to its poster.
    var _active = null;
    function stopActive() {
        if (!_active || !_active.el || !_active.el.isConnected) { _active = null; return; }
        var m = (window._llMediaReg || {})[_active.id];
        var tmp = document.createElement('div');
        tmp.innerHTML = m ? linkPoster(m, _active.ctx) : '';
        if (tmp.firstChild) _active.el.replaceWith(tmp.firstChild);
        _active = null;
    }
    function playLinkIn(el) {
        var host = el && el.closest ? el.closest('[data-llmk-link]') : null;
        if (!host) return;
        var id = host.getAttribute('data-llmk-link');
        var m = (window._llMediaReg || {})[id];
        var p = linkPlay(m);
        if (!p) return;
        stopActive();
        var ctx = host.classList.contains('llmk-lp-tile') ? 'tile' : 'card';
        var wrap = document.createElement('div');
        wrap.className = 'llmk-lplay-host';
        wrap.setAttribute('data-llmk-playing', id);
        wrap.innerHTML = linkPlayer(p, { autoplay: true });
        wrap.addEventListener('click', function (e) { e.stopPropagation(); });
        host.replaceWith(wrap);
        _active = { el: wrap, id: id, ctx: ctx };
    }

    // ── Who added it, and from how far (10-27) ──────────────────────────────────────
    // A reader may add to someone else's library (server: _contrib_fields
    // serves added_by + added_dist). Members and guests both read items, and
    // this is the only renderer module BOTH pages load — so the one credit
    // line lives here rather than in note-contrib.js, which a guest never gets.
    //
    // added_dist is a WORD from the server, never a number: the note's own
    // byline refuses numbers over its author's distance to avoid enabling
    // stalking, and a reader's addition is held to the same rule. Each bucket
    // is its own whole sentence through llT — splicing a translated phrase
    // into a translated sentence leaves a translator fragments like "from · @".
    // Written out one `if` per bucket so tools/i18n_extract.py can SEE them:
    // it collects what a translator call is given and throws away a bare
    // string literal that holds a {placeholder}, reading it as code.
    function distSentence(key, v) {
        if (key === 'here')    return llT('Added by @{name} from right here', v);
        if (key === 'corner')  return llT('Added by @{name} from just around the corner', v);
        if (key === 'minutes') return llT('Added by @{name} from a few minutes away', v);
        if (key === 'area')    return llT('Added by @{name} from across the area', v);
        if (key === 'further') return llT('Added by @{name} from further out', v);
        if (key === 'far')     return llT('Added by @{name} from far away', v);
        if (key === 'world')   return llT('Added by @{name} from the other side of the world', v);
        return llT('Added by @{name}', v);
    }
    // The page's translator when there is one — the guest card has no i18n.js.
    function llT(s, v) {
        if (window.llT) return window.llT(s, v);
        return String(s).replace(/\{(\w+)\}/g, function (_, k) { return v && v[k] != null ? v[k] : ''; });
    }
    function credit(m) {
        if (!m || !m.added_by) return '';
        var line = distSentence(m.added_dist, { name: m.added_by.username || '' });
        return line + (m.pending ? ' · ' + llT('waiting for the author’s OK') : '');
    }
    // The line itself. data-ll-raw because llT already said it in the reader's
    // language and the name inside it is a person's own word either way.
    function creditHtml(m, extraHtml) {
        var line = credit(m);
        if (!line) return '';
        return '<div class="llmk-credit" data-ll-raw dir="auto">👤 ' + esc(line)
            + (extraHtml || '') + '</div>';
    }

    // Autoplay (10-28): an uploaded video plays muted, looping and inline
    // while most of it is on screen, and pauses when it leaves. A tap still
    // opens it with sound. One switch decides it, in Map View, and unset it
    // follows the device: off on data saver or a slow link (__llMapWarm reads
    // both before the map starts) and off with reduced motion.
    var AP_KEY = 'll_autoplay_video';
    var apIO = null, apHeld = false, apSeen = [];
    function autoplayOn() {
        var v = null;
        try { v = localStorage.getItem(AP_KEY); } catch (e) {}
        if (v === '1') return true;
        if (v === '0') return false;
        if (window.__llMapWarm && window.__llMapWarm.slow) return false;
        try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (e) {}
        return true;
    }
    function apDecide(v, visible) {
        if (!v.hasAttribute('data-ll-ap')) return;   // a tap took it over
        if (visible && autoplayOn() && !apHeld && document.visibilityState !== 'hidden') {
            v.muted = true; v.loop = true; v.playsInline = true;
            if (v.paused) {
                v._llApMine = true;
                var p = v.play();
                if (p && p.catch) p.catch(function () { v._llApMine = false; });
            }
        } else if (!v.paused) {
            try { v.pause(); } catch (e) {}
        }
    }
    function apSweep() {
        apSeen = apSeen.filter(function (v) {
            if (v.isConnected) return true;
            if (apIO) apIO.unobserve(v);
            return false;
        });
        apSeen.forEach(function (v) { apDecide(v, !!v._llApVis); });
    }
    function autoplayWatch(root) {
        if (!root || !root.querySelectorAll || typeof IntersectionObserver === 'undefined') return;
        if (!apIO) {
            apIO = new IntersectionObserver(function (entries) {
                entries.forEach(function (en) {
                    var v = en.target;
                    if (!v.isConnected) { apIO.unobserve(v); return; }
                    v._llApVis = en.isIntersecting && en.intersectionRatio >= 0.6;
                    apDecide(v, v._llApVis);
                });
            }, { threshold: [0, 0.6] });
            document.addEventListener('visibilitychange', apSweep);
        }
        var vids = root.matches && root.matches('video[data-ll-ap]') ? [root] : root.querySelectorAll('video[data-ll-ap]');
        Array.prototype.forEach.call(vids, function (v) {
            if (v._llApOn) return;
            v._llApOn = true;
            // The wrapper says whether it plays, so its ▶ can step aside.
            var mark = function () { if (v.parentNode) v.parentNode.classList.toggle('ll-ap-on', !v.paused); };
            v.addEventListener('playing', mark);
            v.addEventListener('pause', mark);
            // A play we did not start, or sound turned on, is the viewer's:
            // it leaves our hands and plays with sound as it always did.
            v.addEventListener('play', function () {
                if (!v._llApMine && v.hasAttribute('data-ll-ap')) { v.removeAttribute('data-ll-ap'); v.muted = false; }
                v._llApMine = false;
            });
            v.addEventListener('volumechange', function () {
                if (!v.muted) v.removeAttribute('data-ll-ap');
            });
            apSeen.push(v);
            apIO.observe(v);
        });
        if (apSeen.length > 60) apSweep();
    }
    // While a lightbox or another full-screen player is up, nothing behind it plays.
    function autoplayHold(on) {
        apHeld = !!on;
        apSweep();
    }
    // The attributes an autoplaying <video> carries. Switched off it is the
    // plain inline video it always was, still watched in case it comes on.
    function autoplayAttrs() {
        return 'data-ll-ap playsinline preload="metadata"' + (autoplayOn() ? ' muted loop' : '');
    }

    window.llMedia = {
        DOC_ACCEPT: DOC_ACCEPT,
        meta: meta, fmtSize: fmtSize, poster: poster, tileInner: tileInner, card: card,
        linkPlay: linkPlay, linkPoster: linkPoster, linkPlayer: linkPlayer, playLinkIn: playLinkIn,
        autoplaySrc: withAutoplay, stopLink: stopActive, linkProvider: function (m) { var p = linkPlay(m); return p ? provOf(p) : null; },
        viewer: viewer, download: download, open: open, fileUrl: fileUrl,
        isUpload: function (m) { return !!m && ['image', 'video', 'audio', 'file'].indexOf(m.media_type) >= 0; },
        credit: credit, creditHtml: creditHtml,
        autoplayOn: autoplayOn, autoplayWatch: autoplayWatch, autoplayHold: autoplayHold,
        autoplayRefresh: apSweep, autoplayAttrs: autoplayAttrs, AUTOPLAY_KEY: AP_KEY
    };

    // Styles live with the renderer so every page that loads this draws the
    // same tile (index.html and preview.html both do).
    var css = ''
        + '.llmk-tile{position:relative;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:inherit;container-type:size;}'
        + '@container (max-width:74px){.llmk-cap,.llmk-size{display:none!important;}.llmk-file .llmk-badge{font-size:11px;padding:6px 5px;}}'
        + '.llmk-video{background:#111;}'
        + '.llmk-video img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;}'
        + '.llmk-play{position:relative;width:34px;height:34px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;padding-left:3px;box-sizing:border-box;box-shadow:0 0 0 2px rgba(255,255,255,.85);}'
        + '.llmk-audio{background:linear-gradient(145deg,#6366f1,#4338ca);color:#fff;}'
        + '.llmk-wave{position:absolute;left:6%;right:6%;top:50%;width:88%;transform:translateY(-50%);opacity:.55;}'
        + '.llmk-audio-ic{position:relative;font-size:26px;line-height:1;}'
        + '.llmk-cap{position:relative;max-width:92%;font-size:11px;font-weight:600;line-height:1.25;text-align:center;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;}'
        + '.llmk-file{background:var(--ll-panel,#fff);border:1px solid var(--ll-line,#e5e7eb);color:var(--ll-ink,#111827);padding:6px;}'
        + '.llmk-file .llmk-badge{background:var(--llmk-c);color:#fff;font:800 12px/1 system-ui,sans-serif;letter-spacing:.04em;padding:6px 7px;border-radius:5px;}'
        + '.llmk-file .llmk-cap{color:var(--ll-ink,#111827);}'
        + '.llmk-size{font-size:10px;color:var(--ll-muted,#6b7280);}'
        + '.llmk-other{background:var(--ll-field,#f3f4f6);font-size:24px;}'
        + '.llmk-lb-doc{display:flex;flex-direction:column;align-items:center;gap:10px;}'
        + '.llmk-pdf{width:min(900px,92vw);height:72vh;border:0;border-radius:8px;background:#fff;}'
        + '.llmk-lb-card{width:min(320px,82vw);background:var(--ll-panel,#fff);color:var(--ll-ink,#111827);border-radius:16px;padding:22px 18px;text-align:center;box-sizing:border-box;}'
        + '.llmk-lb-badge{display:inline-block;background:var(--llmk-c);color:#fff;font:800 22px/1 system-ui,sans-serif;letter-spacing:.05em;padding:14px 16px;border-radius:10px;margin-bottom:12px;}'
        + '.llmk-lb-name{font-size:15px;font-weight:700;word-break:break-word;}'
        + '.llmk-lb-sub{font-size:12px;color:var(--ll-muted,#6b7280);margin-top:4px;}'
        + '.llmk-lb-actions{display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap;}'
        + '.llmk-btn{border:1px solid rgba(127,127,127,.4);background:rgba(255,255,255,.14);color:inherit;border-radius:20px;padding:9px 18px;font-size:13px;font-weight:700;cursor:pointer;}'
        + '.llmk-lb-doc .llmk-btn{color:#fff;}'
        + '.llmk-row{position:relative;display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--ll-panel,#fff);border-top:1px solid var(--ll-line,#eee);border-bottom:1px solid var(--ll-line,#eee);cursor:pointer;color:var(--ll-ink,#111827);}'
        + '.llmk-row .llmk-badge{flex-shrink:0;background:var(--llmk-c);color:#fff;font:800 12px/1 system-ui,sans-serif;letter-spacing:.04em;padding:9px 8px;border-radius:6px;min-width:34px;text-align:center;}'
        + '.llmk-row-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;}'
        + '.llmk-row-txt b{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
        + '.llmk-row-txt small{font-size:11px;color:var(--ll-muted,#6b7280);}'
        + '.llmk-row-txt audio{width:100%;height:32px;}'
        + '.llmk-row-ic{flex-shrink:0;width:36px;height:36px;border-radius:50%;background:linear-gradient(145deg,#6366f1,#4338ca);color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;}'
        + '.llmk-row-dl{flex-shrink:0;width:36px;height:36px;border-radius:50%;border:1px solid var(--ll-line,#e5e7eb);background:var(--ll-field,#f3f4f6);color:var(--ll-ink,#111827);font-size:16px;cursor:pointer;}'
        + '.llmk-lp{position:relative;overflow:hidden;cursor:pointer;background:linear-gradient(145deg,var(--llmk-c),#111827);color:#fff;display:flex;align-items:flex-end;}'
        + '.llmk-lp-card{width:100%;aspect-ratio:16/9;max-height:240px;}'
        + '.llmk-lp-tile{width:100%;height:100%;align-items:center;justify-content:center;border-radius:inherit;}'
        + '.llmk-lp-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;}'
        + '.llmk-lp.has-img::after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 40%,rgba(0,0,0,.65));}'
        + '.llmk-lp-badge{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:1;width:46px;height:46px;border-radius:50%;background:rgba(0,0,0,.55);box-shadow:0 0 0 2px rgba(255,255,255,.9);display:flex;align-items:center;justify-content:center;font-size:19px;}'
        + '.llmk-lp-tile .llmk-lp-badge{width:30px;height:30px;font-size:13px;}'
        + '.llmk-lp-prov{position:absolute;left:0;right:0;bottom:6px;text-align:center;font-size:10px;font-weight:800;letter-spacing:.03em;z-index:1;}'
        + '.llmk-lp-cap{position:relative;z-index:1;display:flex;flex-direction:column;gap:2px;padding:10px 12px;min-width:0;}'
        + '.llmk-lp-cap b{font-size:13px;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}'
        + '.llmk-lp-cap small{font-size:11px;opacity:.85;}'
        + '.llmk-lplay-host{width:100%;}'
        + '.llmk-lplay iframe{display:block;width:100%;border:0;}'
        + '.llmk-lplay-wide .llmk-lplay-box{position:relative;padding-bottom:56.25%;height:0;background:#000;}'
        + '.llmk-lplay-wide iframe{position:absolute;inset:0;height:100%;}'
        + '.llmk-lplay-tall .llmk-lplay-box{position:relative;width:min(100%,340px);aspect-ratio:9/16;max-height:70vh;margin:0 auto;background:#000;}'
        + '.llmk-lplay-tall iframe{position:absolute;inset:0;height:100%;}'
        + '.llmk-lplay-audio{padding:10px;background:var(--ll-panel,#fff);}'
        + '.llmk-lplay-audio audio{width:100%;}'
        + '.llmk-lplay-video video{display:block;width:100%;max-height:70vh;background:#000;}'
        + '.llmk-credit{font-size:11px;line-height:1.3;color:var(--ll-muted,#6b7280);margin-top:3px;}'
        + '.llmk-credit a{color:inherit;text-decoration:underline;}'
        + '.llmk-btn-primary{background:#4f46e5;border-color:#4f46e5;color:#fff;}';
    var st = document.createElement('style');
    st.id = 'llMediaKindsCss';
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
})();
