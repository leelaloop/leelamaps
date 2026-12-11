/* Pick a place on the map: a point, or a note (10-16).
 *
 * Lifted out of index.html's _pickLocation (the courier's pickup/drop-off
 * picker) so the guest map can use it too, and taught one new trick for
 * booking — "booking should have the option for the customer to select a
 * location (select on the map, either a note or an arbitrary point)":
 *
 *   llPick.open({label, lat, lng, allowNotes, okText})
 *       → Promise of {lat, lng, label, area, note_id?} or null (cancelled)
 *
 * The REAL map, a crosshair in the middle: drag the map under it, search a
 * place, or (allowNotes) tap a note's pin — the map flies to it and OK uses
 * that note. Moving the map off the note (~40 m) goes back to a plain point.
 *
 *   llPick.active()     a pick is up (marker taps and the map card defer)
 *   llPick.tapNote(n)   a page's marker tap while picking: {id, lat, lng,
 *                       place_name|title|text}
 *
 * The page supplies window.llPickHost = {map, here(), toast} where its map is
 * not window.map; both pages set nothing and are read from window.
 */
(function () {
    'use strict';

    var _active = null;   // the open pick's API, or null

    function host() {
        var h = window.llPickHost || {};
        return {
            map: h.map || window.map,
            here: h.here || function () {
                return (window.userLat != null && window.userLng != null) ? {lat: window.userLat, lng: window.userLng} : null;
            },
            toast: h.toast || window.showToast || window._showToast || function () {}
        };
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function metres(a, b) {
        var R = 6371000, toR = Math.PI / 180;
        var dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
        var s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
              + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.sqrt(s));
    }
    function noteTitle(n) {
        return (n.place_name || n.title || ((n.text || '').trim().split('\n')[0]) || 'This note').slice(0, 80);
    }

    function open(opts) {
        opts = opts || {};
        if (_active) _active.cancel();
        var H = host(), map = H.map;
        return new Promise(function (resolve) {
            if (!map) { resolve(null); return; }
            var token = (window.mapboxgl && window.mapboxgl.accessToken) || '';
            var ov = document.createElement('div');
            ov.id = 'llPickOverlay';
            ov.innerHTML =
                '<div style="position:fixed;top:0;left:0;right:0;z-index:9700;background:rgba(255,255,255,.97);backdrop-filter:blur(6px);padding:calc(10px + var(--sa-top, 0px)) 12px 10px;box-shadow:0 2px 12px rgba(0,0,0,.12);color:#111827;">'
              +   '<div style="display:flex;align-items:center;gap:8px;">'
              +     '<button type="button" id="_plCancel" aria-label="Cancel" style="background:none;border:none;font-size:20px;color:#6b7280;cursor:pointer;padding:2px 6px;min-height:0;">✕</button>'
              +     '<div style="flex:1;font-size:13px;font-weight:700;color:#374151;">' + esc(opts.label || 'Choose a place') + '</div>'
              +   '</div>'
              +   '<input id="_plSearch" type="text" placeholder="Search a place or address…" autocomplete="off"'
              +     ' style="width:100%;box-sizing:border-box;margin-top:7px;padding:9px 11px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:14px;background:#fff;color:#111827;">'
              +   (opts.allowNotes ? '<div style="font-size:11.5px;color:#6b7280;margin-top:6px;">Drag the map under the pin, or tap a note on the map.</div>' : '')
              +   '<div id="_plResults" style="display:none;max-height:170px;overflow-y:auto;border:1px solid #eef0f4;border-radius:10px;margin-top:6px;background:white;"></div>'
              + '</div>'
              + '<div id="_plPin" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-100%);z-index:9690;pointer-events:none;font-size:34px;filter:drop-shadow(0 3px 5px rgba(0,0,0,.4));">📍</div>'
              + '<div style="position:fixed;bottom:0;left:0;right:0;z-index:9700;background:rgba(255,255,255,.97);backdrop-filter:blur(6px);padding:10px 12px calc(10px + var(--sa-bottom, 0px));box-shadow:0 -2px 12px rgba(0,0,0,.12);">'
              +   '<div id="_plAddr" style="font-size:12px;color:#6b7280;min-height:17px;">Drag the map to place the pin</div>'
              +   '<div style="display:flex;gap:8px;margin-top:8px;">'
              +     '<button type="button" id="_plHere" style="padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:10px;background:white;font-size:12px;font-weight:600;color:#374151;cursor:pointer;white-space:nowrap;">📍 My location</button>'
              +     '<button type="button" id="_plOk" style="flex:1;padding:10px;border:none;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#d97706);color:white;font-size:13px;font-weight:700;cursor:pointer;">' + esc(opts.okText || 'Use this spot') + '</button>'
              +   '</div>'
              + '</div>';
            document.body.appendChild(ov);
            document.body.classList.add('ll-picking');
            var $ = function (id) { return ov.querySelector('#' + id); };

            var here = H.here();
            var startAt = (opts.lat != null && opts.lng != null) ? [opts.lng, opts.lat]
                        : (here ? [here.lng, here.lat] : null);
            var prevCenter = map.getCenter(), prevZoom = map.getZoom();
            if (startAt) map.easeTo({center: startAt, zoom: Math.max(map.getZoom(), 15), duration: 400});

            var label = '', area = '', addrT = null, picked = null;   // picked: the tapped note
            var areaOf = function (f) {
                var ctx = (f && f.context) || [];
                var pick = function (pre) { return (ctx.find(function (c) { return (c.id || '').indexOf(pre) === 0; }) || {}).text; };
                return [pick('neighborhood') || pick('locality'), pick('place')]
                    .filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(', ');
            };
            var paint = function () {
                var el = $('_plAddr'), ok = $('_plOk'), pin = $('_plPin');
                if (picked) {
                    if (el) el.textContent = '📌 ' + picked.title;
                    if (ok) ok.textContent = 'Use this note';
                    if (pin) pin.textContent = '📌';
                } else {
                    if (el) el.textContent = label ? '📍 ' + label : 'Drag the map to place the pin';
                    if (ok) ok.textContent = opts.okText || 'Use this spot';
                    if (pin) pin.textContent = '📍';
                }
            };
            var refreshAddr = function () {
                // Off the tapped note again: back to a plain point.
                if (picked && metres(picked, map.getCenter()) > 40) { picked = null; paint(); }
                if (picked) return;
                clearTimeout(addrT);
                addrT = setTimeout(function () {
                    var c = map.getCenter();
                    if (!token) { label = c.lat.toFixed(4) + ', ' + c.lng.toFixed(4); paint(); return; }
                    fetch('https://api.mapbox.com/geocoding/v5/mapbox.places/' + c.lng.toFixed(6) + ',' + c.lat.toFixed(6)
                          + '.json?types=address,poi,neighborhood,place&limit=1&access_token=' + token)
                        .then(function (r) { return r.json(); }).then(function (d) {
                            var f = (d.features || [])[0];
                            label = f ? f.place_name : c.lat.toFixed(4) + ', ' + c.lng.toFixed(4);
                            area = areaOf(f);
                            paint();
                        }).catch(function () {});
                }, 380);
            };
            map.on('moveend', refreshAddr);
            refreshAddr();

            var results = $('_plResults'), searchT = null;
            $('_plSearch').addEventListener('input', function () {
                var q = this.value.trim();
                clearTimeout(searchT);
                if (q.length < 3 || !token) { results.style.display = 'none'; return; }
                searchT = setTimeout(function () {
                    var c = map.getCenter();
                    fetch('https://api.mapbox.com/geocoding/v5/mapbox.places/' + encodeURIComponent(q)
                          + '.json?limit=5&proximity=' + c.lng + ',' + c.lat + '&access_token=' + token)
                        .then(function (r) { return r.json(); }).then(function (d) {
                            var feats = d.features || [];
                            if (!feats.length) { results.style.display = 'none'; return; }
                            results.innerHTML = feats.map(function (f, i) {
                                return '<div data-i="' + i + '" style="padding:9px 11px;font-size:12.5px;color:#374151;cursor:pointer;border-bottom:1px solid #f6f7f9;">' + esc(f.place_name) + '</div>';
                            }).join('');
                            results.style.display = 'block';
                            results.querySelectorAll('div[data-i]').forEach(function (el) {
                                el.addEventListener('click', function () {
                                    picked = null;
                                    map.flyTo({center: feats[+el.dataset.i].center, zoom: 16});
                                    results.style.display = 'none';
                                    $('_plSearch').value = '';
                                    $('_plSearch').blur();
                                });
                            });
                        }).catch(function () {});
                }, 320);
            });
            $('_plHere').addEventListener('click', function () {
                var h2 = H.here();
                if (!h2) { H.toast('Location is off'); return; }
                picked = null;
                map.flyTo({center: [h2.lng, h2.lat], zoom: 16});
            });

            var finish = function (val) {
                map.off('moveend', refreshAddr);
                clearTimeout(addrT); clearTimeout(searchT);
                ov.remove();
                document.body.classList.remove('ll-picking');
                _active = null;
                if (!val) map.easeTo({center: prevCenter, zoom: prevZoom, duration: 300});
                resolve(val);
            };
            $('_plOk').addEventListener('click', function () {
                if (picked) {
                    finish({lat: picked.lat, lng: picked.lng, label: picked.title, area: '', note_id: picked.id});
                    return;
                }
                var c = map.getCenter();
                finish({lat: c.lat, lng: c.lng, label: label || '', area: area || ''});
            });
            $('_plCancel').addEventListener('click', function () { finish(null); });

            _active = {
                allowNotes: !!opts.allowNotes,
                cancel: function () { finish(null); },
                tapNote: function (n) {
                    if (!opts.allowNotes || !n || n.lat == null) return false;
                    // Stop whatever the camera is doing first: an interrupted
                    // move fires moveend away from the note, which would read
                    // as "moved off it" and drop the pick it just made.
                    try { map.stop(); } catch (e) {}
                    picked = {id: n.id, lat: +n.lat, lng: +n.lng, title: noteTitle(n)};
                    paint();
                    map.easeTo({center: [picked.lng, picked.lat], zoom: Math.max(map.getZoom(), 16), duration: 350});
                    return true;
                }
            };
        });
    }

    window.llPick = {
        open: open,
        active: function () { return !!_active; },
        // Only a pick that takes notes swallows a marker tap; a point-only
        // pick lets the tap through to the page (it opens nothing while
        // body.ll-picking holds the chrome down anyway).
        takesNotes: function () { return !!(_active && _active.allowNotes); },
        tapNote: function (n) { return _active ? _active.tapNote(n) : false; },
        cancel: function () { if (_active) _active.cancel(); }
    };
})();
