/* ── Emoji optical centring ────────────────────────────────────────────────
   Flex centring aligns an emoji's *line box*, not its *ink*. Emoji glyphs are
   drawn high in that box (their ink runs ~0.86em above the baseline and only
   ~0.1em below it) and can sit off to one side of their advance width, so a
   "centred" emoji in a circular marker or button reads as sitting too high, or
   pushed left/right — enough to see at marker and FAB sizes.

   The exact offset is font-dependent (Apple Color Emoji, Noto Color Emoji and
   Segoe UI Emoji all differ), so measure it on the device instead of hardcoding
   a nudge: render the glyph through an SVG foreignObject, read back the raster,
   and publish the corrections as CSS variables: --emoji-dy / --emoji-dx (signed
   offsets) plus ready-to-use --emoji-pad-top/left/right for boxes that centre
   their content.

   Any failure (older WebKit taints canvases drawn from SVG images) falls back
   to the measured Noto value, which is the right order of magnitude everywhere. */
(function () {
    'use strict';

    var FALLBACK    = 0.04;                    // em, vertical
    var FALLBACK_DX = 0.0;                     // em, horizontal
    var SAMPLE   = ['📍', '⭐', '🏠', '🎉'];    // representative of the marker set
    var SIZE = 200, FONT = 100;

    function publish(dy, dx) {
        var root = document.documentElement.style;
        root.setProperty('--emoji-dy', dy.toFixed(4) + 'em');
        root.setProperty('--emoji-dx', dx.toFixed(4) + 'em');
        // Ready-to-use, never-negative padding corrections: a box that centres
        // its content shifts that content left by half its right padding (and
        // vice versa), so this cancels the ink's horizontal bias.
        root.setProperty('--emoji-pad-left',  (dx < 0 ? (-2 * dx).toFixed(4) : '0') + 'em');
        root.setProperty('--emoji-pad-right', (dx > 0 ? ( 2 * dx).toFixed(4) : '0') + 'em');
        root.setProperty('--emoji-pad-top',   (2 * Math.max(0, dy)).toFixed(4) + 'em');
    }
    // The answer is a property of the DEVICE's emoji font, so it is measured
    // once and remembered. Measuring meant four SVG rasterisations and four
    // canvas read-backs on every page load, and it was the single most
    // expensive thing the app's own code did while the map was coming up
    // (1.3s of a profiled load on a desktop CPU; getImageData stalls on the
    // GPU). Keyed by user agent and font stack, so an OS update or a
    // different font re-measures.
    var CACHE_KEY = 'll_emoji_metrics_v1';
    function cached() {
        try {
            var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
            if (c && c.ua === navigator.userAgent && isFinite(c.dy) && isFinite(c.dx)) return c;
        } catch (e) {}
        return null;
    }
    var hit = cached();
    if (hit) publish(hit.dy, hit.dx);
    else publish(FALLBACK, FALLBACK_DX);       // sane defaults until the probe lands

    // Measure in the page's own font stack — which emoji font the browser falls
    // back to depends on it, and so does the offset.
    function fontStack() {
        var f = '';
        try { f = getComputedStyle(document.body || document.documentElement).fontFamily || ''; } catch (e) {}
        return f.replace(/&/g, '&amp;').replace(/"/g, "'").replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function probe(glyph) {
        return new Promise(function (resolve) {
            var ff = fontStack();
            var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + SIZE + '" height="' + SIZE + '">' +
                '<foreignObject width="100%" height="100%">' +
                '<div xmlns="http://www.w3.org/1999/xhtml" style="width:' + SIZE + 'px;height:' + SIZE +
                'px;display:flex;align-items:center;justify-content:center;' +
                (ff ? 'font-family:' + ff + ';' : '') + '">' +
                '<span style="font-size:' + FONT + 'px;line-height:1;">' + glyph + '</span>' +
                '</div></foreignObject></svg>';
            var img = new Image();
            img.onload = function () {
                try {
                    var cv = document.createElement('canvas');
                    cv.width = SIZE; cv.height = SIZE;
                    // A CPU-backed canvas: read-back is the whole point, and
                    // on a GPU canvas every getImageData is a pipeline stall.
                    var ctx = cv.getContext('2d', { willReadFrequently: true });
                    ctx.drawImage(img, 0, 0);
                    var data = ctx.getImageData(0, 0, SIZE, SIZE).data;
                    var top = SIZE, bottom = -1, left = SIZE, right = -1;
                    for (var y = 0; y < SIZE; y++) {
                        for (var x = 0; x < SIZE; x++) {
                            if (data[(y * SIZE + x) * 4 + 3] > 10) {
                                if (y < top) top = y;
                                if (y > bottom) bottom = y;
                                if (x < left) left = x;
                                if (x > right) right = x;
                            }
                        }
                    }
                    if (bottom < 0) return resolve(null);
                    resolve({
                        dy: (SIZE / 2 - (top + bottom) / 2) / FONT,     // ink sits high → positive
                        dx: ((left + right) / 2 - SIZE / 2) / FONT      // ink sits right → positive
                    });
                } catch (e) { resolve(null); }
            };
            img.onerror = function () { resolve(null); };
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        });
    }

    function measure() {
        try {
            Promise.all(SAMPLE.map(probe)).then(function (vals) {
                var ok = vals.filter(function (v) {
                    return v && isFinite(v.dy) && isFinite(v.dx) &&
                           Math.abs(v.dy) < 0.25 && Math.abs(v.dx) < 0.25;
                });
                if (!ok.length) return;
                var n = ok.length;
                var dy = ok.reduce(function (a, v) { return a + v.dy; }, 0) / n,
                    dx = ok.reduce(function (a, v) { return a + v.dx; }, 0) / n;
                publish(dy, dx);
                try {
                    localStorage.setItem(CACHE_KEY, JSON.stringify({
                        ua: navigator.userAgent, ff: fontStack(), dy: dy, dx: dx }));
                } catch (e) {}
            }).catch(function () {});
        } catch (e) { /* keep the fallback */ }
    }

    // Measured only when nothing remembered matches this device and font, and
    // then when the browser is idle rather than while the map is loading —
    // the fallback above is already close enough to draw with meanwhile.
    function maybeMeasure() {
        var c = cached();
        if (c && c.ff === fontStack()) return;
        var run = function () { measure(); };
        if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 4000 });
        else setTimeout(run, 1500);
    }
    // Needs <body> for the font stack, so wait for the DOM if we ran in <head>.
    if (document.body) maybeMeasure();
    else document.addEventListener('DOMContentLoaded', maybeMeasure);
})();
