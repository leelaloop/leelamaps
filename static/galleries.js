/* Photo galleries (owner, 11-29: "images post as a gallery in a singular
 * section, except if added to a new image section, with a preview format that
 * shows multiple images if present").
 *
 * A note's plain pictures — photos and videos with nothing else riding on
 * them — read as ONE item: a gallery. NoteMedia.gallery says which one; NULL
 * or 0 is the note's main gallery, so every note that predates this already
 * reads as one section, and a number is a section its author started on
 * purpose. Galleries never cross a folder: callers hand in one scope's items.
 *
 * A picture with a price, a lock, an auction, a pool or a stock count is a
 * listing, not a snapshot. It keeps its own tile, so its cart, bid and unlock
 * stay where a reader finds them.
 *
 * Grouping is layout only. The lightbox still pages every picture one by one,
 * so callers keep their own index of the raw items.
 */
(function () {
    'use strict';

    function num(v) { var f = parseFloat(v); return isFinite(f) ? f : 0; }

    window.llGalleryEligible = function (m) {
        if (!m || (m.media_type !== 'image' && m.media_type !== 'video')) return false;
        if (!m.url) return false;
        if (m.is_hidden || m.unlock_type) return false;
        if (num(m.price) > 0 || num(m.loops_price) > 0) return false;
        if (m.auction || m.pool) return false;
        if (m.stock != null && m.stock !== '') return false;
        if (window.llItemArchived ? window.llItemArchived(m) : m.archived) return false;
        if (m.review_status === 'pending') return false;
        return true;
    };

    window.llGalleryKey = function (m) { return parseInt(m && m.gallery, 10) || 0; };

    // items → the same list with each gallery's members (two or more) folded
    // into one {_gallery: key, items: [...]} where its first member stood.
    // A gallery of one stays the plain item, drawn as it always was.
    window.llGroupGalleries = function (items, eligible) {
        eligible = eligible || window.llGalleryEligible;
        var groups = {};
        (items || []).forEach(function (m) {
            if (!eligible(m)) return;
            var k = window.llGalleryKey(m);
            (groups[k] = groups[k] || []).push(m);
        });
        var out = [], placed = {};
        (items || []).forEach(function (m) {
            if (!eligible(m)) { out.push(m); return; }
            var k = window.llGalleryKey(m), g = groups[k];
            if (g.length < 2) { out.push(m); return; }
            if (placed[k]) return;
            placed[k] = true;
            out.push({ _gallery: k, items: g, id: 'gal:' + k });
        });
        return out;
    };

    // A still for a video cell: our private bytes route draws a frame itself;
    // Cloudinary is asked for its first frame.
    window.llGalleryPoster = function (url) {
        if (url && /^(?:https?:\/\/[^/]+)?\/api\/(?:media\/\d+\/file|att\/[\w-]+)/.test(url)) {
            return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=poster&w=800';
        }
        if (!url || url.indexOf('/video/upload/') === -1) return '';
        return url.replace('/video/upload/', '/video/upload/so_0,f_jpg,q_auto,w_800/')
                  .replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg');
    };

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    var CSS = ''
        + '.ll-gal{display:grid;gap:2px;width:100%;height:100%;overflow:hidden;background:#e5e7eb;}'
        + '.ll-gal-n2{grid-template-columns:1fr 1fr;}'
        + '.ll-gal-n3{grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr;}'
        + '.ll-gal-n3 .ll-gal-c:first-child{grid-row:1 / span 2;}'
        + '.ll-gal-c{position:relative;overflow:hidden;min-width:0;min-height:0;cursor:pointer;background:#111;}'
        + '.ll-gal-c img{width:100%;height:100%;object-fit:cover;display:block;}'
        + '.ll-gal-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:28px;height:28px;border-radius:50%;'
        +   'background:rgba(0,0,0,.55);color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;pointer-events:none;}'
        + '.ll-gal-more{position:absolute;inset:0;background:rgba(0,0,0,.45);color:#fff;font-weight:700;font-size:20px;'
        +   'display:flex;align-items:center;justify-content:center;pointer-events:none;}'
        + '.ll-gal-sm .ll-gal-more{font-size:14px;}.ll-gal-sm .ll-gal-play{width:18px;height:18px;font-size:8px;}'
        + '.ll-gal-count{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.6);color:#fff;font-size:11px;font-weight:700;'
        +   'padding:2px 7px;border-radius:20px;pointer-events:none;}';
    function injectCss() {
        if (document.getElementById('llGalCss')) return;
        var st = document.createElement('style');
        st.id = 'llGalCss';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectCss);
    else injectCss();

    // The collage: the first picture large on the left, the next two stacked
    // on the right, "+N" over the last when there are more; two split evenly.
    //   opts.img(url)  → the src to draw (callers size it for their surface)
    //   opts.cell(m)   → extra attributes for a cell (its tap)
    //   opts.small     → the strip's tile scale
    //   opts.eager     → the first cell loads at once
    window.llGalleryCollage = function (g, opts) {
        opts = opts || {};
        injectCss();
        var all = g.items || [], show = all.slice(0, 3), more = all.length - show.length;
        var img = opts.img || function (u) { return u; };
        var cells = show.map(function (m, i) {
            var still = m.media_type === 'video' ? window.llGalleryPoster(m.url) : m.url;
            var src = still ? img(still) : '';
            return '<div class="ll-gal-c" data-mid="' + esc(m.id) + '"' + (opts.cell ? ' ' + opts.cell(m) : '') + '>'
                + (src ? '<img src="' + esc(src) + '" alt="" loading="' + (opts.eager && i === 0 ? 'eager' : 'lazy') + '" decoding="async" draggable="false">' : '')
                + (m.media_type === 'video' ? '<span class="ll-gal-play" aria-hidden="true">▶</span>' : '')
                + (more > 0 && i === show.length - 1 ? '<span class="ll-gal-more">+' + more + '</span>' : '')
                + '</div>';
        }).join('');
        return '<div class="ll-gal ll-gal-n' + Math.min(show.length, 3) + (opts.small ? ' ll-gal-sm' : '') + '" data-gal="' + esc(g._gallery) + '">'
            + cells + '</div>';
    };
})();
