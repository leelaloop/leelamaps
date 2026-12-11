/* Snakes & ladders on the map (10-26).
 *
 * A game's board is a list of notes: square k is its k-th note. The player
 * rolls (the server owns the dice), then walks to the square the roll named —
 * after any ladder or snake — and opens that note standing near it to land
 * (the note-view ping does it; "I'm here" is the retry). This file is the
 * player's side: a floating panel with the dice, the board drawn on the map
 * (the path, green ladders, red snakes, numbered squares, your token and the
 * square you are walking to) and a strip of squares.
 *
 * Server: POST /api/games/<id>/board/solo, GET /api/matches/<id>,
 *         POST /api/matches/<id>/roll {roll_token}, POST /api/matches/<id>/land.
 * Page:   window.llBoard = {open(gameId), refresh(), close(), onView(noteId, d)}.
 */
(function () {
    'use strict';
    var st = { match: null, gameId: null, gameName: '', markers: [], rolling: false,
               view: 'home', home: null, picking: false };
    var KEY = function () { return 'board:' + (st.match ? st.match.id : 0); };

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function toast(m) { if (window.showToast) window.showToast(m); }
    function api(url, body) {
        return fetch(url, {
            method: body === undefined ? 'GET' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body)
        }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) {
                d._ok = r.ok; d._status = r.status; return d;
            });
        });
    }
    function pos() {
        var la = window.userLat, ln = window.userLng;
        return (la != null && ln != null && isFinite(la) && isFinite(ln)) ? { user_lat: +la, user_lng: +ln } : {};
    }
    function mySeat(m) { return ((m && m.seats) || []).filter(function (s) { return s.mine; })[0] || null; }
    function turnSeat(m) { return ((m && m.seats) || []).filter(function (s) { return s.turn; })[0] || null; }
    function untilText(iso) {
        if (!iso) return '';
        var ms = new Date(iso + (/Z|[+-]\d\d:?\d\d$/.test(iso) ? '' : 'Z')).getTime() - Date.now();
        if (!(ms > 0)) return 'any moment';
        var h = Math.floor(ms / 3600000), mi = Math.floor((ms % 3600000) / 60000);
        return h ? h + 'h ' + mi + 'm' : mi + 'm';
    }
    function square(m, p) { return ((m && m.squares) || [])[p - 1] || null; }
    function uuid() {
        try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
        return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    function store(k, v) {
        try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {}
    }
    function stored(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

    // ── the panel ────────────────────────────────────────────────────────────
    function ensureCss() {
        if (document.getElementById('llBoardCss')) return;
        var css = document.createElement('style');
        css.id = 'llBoardCss';
        css.textContent =
            '#llBoardHud{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 66px);' +
            'width:min(440px,calc(100vw - 24px));z-index:1450;background:var(--ll-panel-bg,#fff);color:var(--ll-text,#111827);' +
            'border:1px solid var(--ll-panel-border,#e5e7eb);border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.18);' +
            'padding:10px 12px;font-size:14px;}' +
            '#llBoardHud .llb-hd{display:flex;align-items:center;gap:8px;font-weight:700;}' +
            '#llBoardHud .llb-hd .llb-sq{margin-left:auto;font-weight:600;color:#6b7280;font-size:13px;}' +
            '#llBoardHud .llb-x{border:none;background:none;font-size:18px;cursor:pointer;color:#6b7280;padding:0 2px;touch-action:manipulation;}' +
            '#llBoardHud .llb-msg{margin:8px 0 6px;line-height:1.4;}' +
            '#llBoardHud .llb-acts{display:flex;gap:8px;}' +
            '#llBoardHud .llb-btn{flex:1;padding:11px;border:none;border-radius:12px;font-size:15px;font-weight:700;cursor:pointer;' +
            'background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;touch-action:manipulation;}' +
            '#llBoardHud .llb-btn.ghost{background:#f3f4f6;color:#374151;}' +
            '#llBoardHud .llb-btn[disabled]{opacity:.55;cursor:default;}' +
            '#llBoardHud .llb-task{margin-top:6px;padding:8px 10px;border-radius:10px;background:#f5f7ff;border:1px solid #e0e7ff;font-size:13px;}' +
            'body.dark #llBoardHud .llb-task{background:#1e2438;border-color:#334155;}' +
            '#llBoardHud .llb-row{display:flex;align-items:center;gap:8px;width:100%;margin-top:6px;padding:9px 10px;border:1.5px solid #e5e7eb;border-radius:12px;background:none;text-align:left;cursor:pointer;color:inherit;font-size:13px;touch-action:manipulation;}' +
            '#llBoardHud .llb-row strong{font-size:14px;}#llBoardHud .llb-row .llb-tag{margin-left:auto;font-size:11px;font-weight:700;color:#4f46e5;white-space:nowrap;}' +
            '#llBoardHud .llb-row.hot{border-color:#f59e0b;background:#fffbeb;}' +
            '#llBoardHud .llb-sec{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#9ca3af;margin:10px 0 2px;}' +
            '#llBoardHud .llb-pick{max-height:160px;overflow:auto;border:1px solid #e5e7eb;border-radius:10px;padding:4px 8px;margin-top:6px;}' +
            '#llBoardHud .llb-pick label{display:flex;gap:8px;align-items:center;padding:4px 0;font-size:13px;}' +
            '#llBoardHud .llb-seats{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;}' +
            '#llBoardHud .llb-seat{font-size:12px;padding:3px 8px;border-radius:999px;background:#f3f4f6;color:#374151;}' +
            '#llBoardHud .llb-seat.turn{background:#fef3c7;color:#92400e;font-weight:700;}' +
            '#llBoardHud .llb-seat.out{opacity:.5;text-decoration:line-through;}' +
            '#llBoardHud .llb-back{border:none;background:none;color:#4f46e5;font-weight:700;cursor:pointer;padding:0 6px 0 0;font-size:24px;line-height:1;min-width:28px;touch-action:manipulation;}' +
            'body.dark #llBoardHud .llb-row,body.dark #llBoardHud .llb-pick{border-color:#334155;}' +
            'body.dark #llBoardHud .llb-seat{background:#252b3b;color:#cbd5e1;}' +
            '#llBoardHud .llb-die{display:inline-block;font-size:26px;vertical-align:middle;margin-right:6px;}' +
            '#llBoardHud .llb-strip{display:flex;gap:4px;overflow-x:auto;margin-top:8px;padding-bottom:2px;scrollbar-width:none;}' +
            '#llBoardHud .llb-strip::-webkit-scrollbar{display:none;}' +
            '#llBoardHud .llb-cell{flex:0 0 30px;height:30px;border-radius:8px;display:flex;align-items:center;justify-content:center;' +
            'font-size:11px;font-weight:700;background:#f3f4f6;color:#4b5563;cursor:pointer;position:relative;touch-action:manipulation;border:2px solid transparent;}' +
            '#llBoardHud .llb-cell.ladder{background:#dcfce7;color:#15803d;}' +
            '#llBoardHud .llb-cell.snake{background:#fee2e2;color:#b91c1c;}' +
            '#llBoardHud .llb-cell.me{border-color:#667eea;}' +
            '#llBoardHud .llb-cell.target{border-color:#f59e0b;border-style:dashed;}' +
            '#llBoardHud .llb-cell.done{opacity:.55;}' +
            '#llBoardHud .llb-cell.fog{background:repeating-linear-gradient(45deg,#e5e7eb,#e5e7eb 4px,#f3f4f6 4px,#f3f4f6 8px);color:#9ca3af;}' +
            'body.dark #llBoardHud .llb-cell.fog{background:repeating-linear-gradient(45deg,#1f2937,#1f2937 4px,#252b3b 4px,#252b3b 8px);}' +
            '.llb-mk.locals{border-color:#f59e0b;border-style:dashed;}' +
            // Above the notes' own markers: the square number, the token and
            // the 🎯 are what a player is looking for (a square opens its note).
            // (!important: the page sets note markers' z-index inline.)
            '.mapboxgl-marker.llb-mk{z-index:3000 !important;}.mapboxgl-marker.llb-token{z-index:3001 !important;}.mapboxgl-marker.llb-target{z-index:3002 !important;}' +
            '.llb-mk{width:24px;height:24px;border-radius:50%;background:#fff;border:2px solid #b8862b;color:#7c5a17;' +
            'font:700 11px/20px system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.25);cursor:pointer;}' +
            '.llb-mk.ladder{border-color:#16a34a;color:#15803d;}.llb-mk.snake{border-color:#dc2626;color:#b91c1c;}' +
            '.llb-mk.end{width:28px;height:28px;line-height:24px;font-size:14px;}' +
            '.llb-token{width:34px;height:34px;border-radius:50%;border:3px solid #667eea;background:#fff center/cover no-repeat;' +
            'box-shadow:0 2px 8px rgba(0,0,0,.35);font:20px/28px system-ui;text-align:center;pointer-events:none;}' +
            '.llb-target{font-size:26px;line-height:1;animation:llbPulse 1.2s ease-in-out infinite;pointer-events:none;}' +
            '@keyframes llbPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.25)}}' +
            'body.dark #llBoardHud{background:#1a1f2e;color:#e2e8f0;border-color:#334155;}' +
            'body.dark #llBoardHud .llb-btn.ghost,body.dark #llBoardHud .llb-cell{background:#252b3b;color:#cbd5e1;}' +
            'body.dark #llBoardHud .llb-cell.ladder{background:#052e16;color:#4ade80;}' +
            'body.dark #llBoardHud .llb-cell.snake{background:#3f0d0d;color:#fca5a5;}';
        document.head.appendChild(css);
    }
    function hud() {
        ensureCss();
        var el = document.getElementById('llBoardHud');
        if (!el) {
            el = document.createElement('div');
            el.id = 'llBoardHud';
            el.setAttribute('role', 'region');
            el.setAttribute('aria-label', 'Snakes and ladders');
            document.body.appendChild(el);
            el.addEventListener('click', onClick);
        }
        return el;
    }

    function lastRollLine(m, seat) {
        var r = ((m.rolls || []).filter(function (x) { return seat && x.user_id === seat.user_id; }))[0];
        if (!r) return '';
        var s = 'You rolled <span class="llb-die">' + ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][r.die] + '</span>';
        if (r.bounce) s += ' — too far, bounced back to ' + r.raw;
        if (r.jump === 'ladder') s += ' — 🪜 a ladder! ' + r.raw + ' → ' + r.to;
        else if (r.jump === 'snake') s += ' — 🐍 a snake… ' + r.raw + ' → ' + r.to;
        return s;
    }

    function renderHome() {
        var el = hud(), h = st.home || {};
        var solo = h.my_solo, mine = h.my_matches || [], players = h.players || [];
        var html = '<div class="llb-hd"><span>🎲 ' + esc(st.gameName || 'Snakes & Ladders') + '</span>' +
            '<span class="llb-sq"></span><button class="llb-x" data-a="close" aria-label="Close the board">✕</button></div>' +
            '<button class="llb-row" data-a="solo"><span style="font-size:22px">🚶</span><span><strong>Play on your own</strong><br>' +
            (solo ? 'Carry on — you\u2019re on square ' + ((mySeat(solo) || {}).pos || 0) + ' of ' + solo.n
                  : 'Your own run, at your own pace') + '</span><span class="llb-tag">Go ›</span></button>';
        if (mine.length) {
            html += '<div class="llb-sec">Your tables</div>';
            mine.forEach(function (t) {
                var names = t.players.map(function (p) { return '@' + esc(p.username); }).join(', ');
                var tag = t.status === 'lobby'
                    ? (t.my_state === 'invited' ? 'You\u2019re invited' : 'Waiting to start')
                    : (t.my_turn ? 'Your turn!' : 'In play');
                html += '<button class="llb-row' + ((t.my_turn || t.my_state === 'invited') ? ' hot' : '') +
                    '" data-a="table" data-id="' + t.id + '"><span style="font-size:20px">👥</span><span>' + names +
                    '</span><span class="llb-tag">' + tag + '</span></button>';
            });
        }
        html += '<div class="llb-sec">Play together</div>';
        if (!st.picking) {
            html += '<button class="llb-row" data-a="newt"' + (players.length ? '' : ' disabled') + '><span style="font-size:20px">＋</span><span><strong>Set a table</strong><br>' +
                (players.length ? 'Invite up to 5 of this game\u2019s players — you take turns' : 'Nobody else plays this game yet') + '</span></button>';
        } else {
            html += '<div class="llb-pick">' + players.map(function (p) {
                return '<label><input type="checkbox" value="' + p.id + '"> @' + esc(p.username) + '</label>';
            }).join('') + '</div><div class="llb-acts" style="margin-top:8px"><button class="llb-btn ghost" data-a="newt">Cancel</button>' +
                '<button class="llb-btn" data-a="create">Invite</button></div>';
        }
        var lb = (h.leaderboard || []).slice(0, 5);
        if (lb.length) {
            html += '<div class="llb-sec">Best solo runs</div><div style="font-size:13px;line-height:1.6">' + lb.map(function (r, i) {
                return (i + 1) + '. @' + esc(r.username) + ' — ' + (r.finished ? '🏁 in ' + r.rolls + ' rolls' : 'square ' + r.pos);
            }).join('<br>') + '</div>';
        }
        el.innerHTML = html;
    }

    function render() {
        if (st.view === 'home') return renderHome();
        var m = st.match;
        if (!m) return;
        var el = hud();
        var seat = mySeat(m) || { pos: 0, state: 'ready', rolls: 0 };
        var n = m.n;
        var msg = '', acts = '';
        var table = m.mode === 'match', ts = turnSeat(m), myTurn = !table || (ts && ts.mine);
        if (table && m.status === 'lobby') {
            var host = m.created_by === (seat && seat.user_id);
            var seated = (m.seats || []).filter(function (x) { return x.state === 'ready'; }).length;
            msg = 'Waiting at the table: ' + (m.seats || []).map(function (x) {
                return (x.state === 'invited' ? '⏳ @' : '✅ @') + esc(x.username);
            }).join(', ');
            acts = seat.state === 'invited'
                ? '<button class="llb-btn ghost" data-a="leave">No thanks</button><button class="llb-btn" data-a="join">Take my seat</button>'
                : host ? '<button class="llb-btn ghost" data-a="leave">Cancel table</button><button class="llb-btn" data-a="startm"' +
                         (seated < 2 ? ' disabled' : '') + '>Start (' + seated + ' seated)</button>'
                       : '<button class="llb-btn ghost" data-a="leave">Leave</button>';
        } else if (table && m.status !== 'active' && seat.state !== 'finished') {
            var w = (m.seats || []).filter(function (x) { return x.user_id === m.winner_user_id; })[0];
            msg = m.status === 'cancelled' ? 'This table was called off.'
                : '🏁 ' + (w ? (w.mine ? '<strong>You won!</strong>' : '@' + esc(w.username) + ' won.') : 'Game over.');
            acts = '<button class="llb-btn ghost" data-a="home">‹ Tables</button>';
        } else if (seat.state === 'finished') {
            msg = '🏁 <strong>You finished</strong> in ' + seat.rolls + ' roll' + (seat.rolls === 1 ? '' : 's') + '!';
            acts = table ? '<button class="llb-btn ghost" data-a="home">‹ Tables</button>'
                         : '<button class="llb-btn" data-a="again">Play again</button>';
            if (table) msg = '🏁 <strong>You won!</strong> First to the finish, in ' + seat.rolls + ' rolls.';
        } else if (seat.state === 'task') {
            var tk = seat.task || {};
            msg = '✅ On <strong>square ' + seat.pos + '</strong>. Before you roll again, this square asks:' +
                '<div class="llb-task"><strong>' + esc(tk.emoji || '🎯') + ' ' + esc(tk.title || 'A task') + '</strong>' +
                (tk.description ? '<div>' + (window._llRichText ? window._llRichText(tk.description) : esc(tk.description)) + '</div>' : '') +
                '</div>';
            acts = '<button class="llb-btn ghost" data-a="check">↻ Done it?</button>' +
                   '<button class="llb-btn" data-a="task">▶ Do it</button>';
        } else if (seat.state === 'rolled' && (square(m, seat.pending_pos) || {}).area) {
            msg = lastRollLine(m, seat) + '<br>Square <strong>' + seat.pending_pos + '</strong> is a 🔒 locals-only spot — ' +
                'head into the circle; it shows itself when you\u2019re there.';
            acts = '<button class="llb-btn ghost" data-a="go">📍 Show me</button>' +
                   '<button class="llb-btn" data-a="land">✅ I\u2019m here</button>';
        } else if (seat.state === 'rolled') {
            var t = square(m, seat.pending_pos) || {};
            msg = lastRollLine(m, seat) + '<br>Walk to <strong>square ' + seat.pending_pos + '</strong>' +
                // (A locals square not reached yet is the branch above, by its area.)
                (t.hidden ? '' : ' — ' + esc(t.emoji || '📍') + ' ' + esc(t.title || '')) +
                ', then open it there to land.';
            acts = '<button class="llb-btn ghost" data-a="go">📍 Show me</button>' +
                   '<button class="llb-btn" data-a="land">✅ I’m here</button>';
        } else {
            msg = (lastRollLine(m, seat) || (seat.pos ? '' : 'Roll to step onto the board.')) +
                (seat.pos ? (lastRollLine(m, seat) ? '<br>' : '') + 'You’re on <strong>square ' + seat.pos + '</strong>.' : '');
            acts = '<button class="llb-btn" data-a="roll"' + (st.rolling ? ' disabled' : '') + '>🎲 Roll</button>';
            if (table && !myTurn) {
                msg += (msg ? '<br>' : '') + (ts ? 'Waiting for <strong>@' + esc(ts.username) + '</strong> to roll' +
                    (m.turn_deadline ? ' (their turn ends in ' + untilText(m.turn_deadline) + ')' : '') + '.' : '');
                acts = '<button class="llb-btn" disabled>🎲 Not your turn</button>';
            } else if (table && m.turn_deadline) {
                msg += (msg ? '<br>' : '') + '<strong>Your turn</strong> — roll within ' + untilText(m.turn_deadline) + '.';
            }
        }
        var seatsHtml = table ? '<div class="llb-seats">' + (m.seats || []).map(function (x) {
            return '<span class="llb-seat' + (x.turn ? ' turn' : '') + (x.state === 'dropped' ? ' out' : '') + '">' +
                (x.mine ? 'You' : '@' + esc(x.username)) + ' · ' + (x.state === 'finished' ? '🏁' : (x.pos || 0)) + '</span>';
        }).join('') + '</div>' : '';
        var jumpAt = {};
        (m.jumps || []).forEach(function (j) { jumpAt[j.from] = j; });
        var cells = '';
        for (var p = 1; p <= n; p++) {
            var sqp = square(m, p) || {};
            var cls = 'llb-cell' + (jumpAt[p] ? ' ' + jumpAt[p].kind : '') + (p === seat.pos ? ' me' : '') + (sqp.fog ? ' fog' : '') +
                (p === seat.pending_pos ? ' target' : '') + (p < seat.pos ? ' done' : '');
            var lab = p === n ? '🏁' : (p === seat.pos ? '🙂' : (jumpAt[p] ? (jumpAt[p].kind === 'ladder' ? '🪜' : '🐍')
                : sqp.fog ? '?' : (sqp.area ? '🔒' : p)));
            cells += '<div class="' + cls + '" data-p="' + p + '" title="Square ' + p +
                (jumpAt[p] ? (jumpAt[p].kind === 'ladder' ? ' — ladder to ' : ' — snake to ') + jumpAt[p].to : '') + '">' + lab + '</div>';
        }
        el.innerHTML =
            '<div class="llb-hd"><button class="llb-back" data-a="home" aria-label="Back to the tables">‹</button>' +
            '<span>🎲 ' + esc(st.gameName || 'Snakes & Ladders') + '</span>' +
            '<span class="llb-sq">' + (seat.pos || 0) + ' / ' + n + '</span>' +
            '<button class="llb-x" data-a="close" aria-label="Close the board">✕</button></div>' +
            seatsHtml +
            '<div class="llb-msg">' + msg + '</div>' +
            '<div class="llb-acts">' + acts + '</div>' +
            '<div class="llb-strip">' + cells + '</div>';
        var cur = el.querySelector('.llb-cell.target') || el.querySelector('.llb-cell.me');
        if (cur) { try { cur.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {} }
    }

    function onClick(e) {
        var b = e.target.closest('[data-a]');
        if (b) {
            var a = b.getAttribute('data-a');
            if (a === 'close') return close();
            if (a === 'roll') return roll();
            if (a === 'land') return land();
            if (a === 'go') { var s = mySeat(st.match); return goTo(s && s.pending_pos); }
            if (a === 'again') return start(true);
            if (a === 'solo') return start(false);
            if (a === 'home') return home();
            if (a === 'table') return openMatch(+b.getAttribute('data-id'));
            if (a === 'newt') { st.picking = !st.picking; return render(); }
            if (a === 'create') return createTable();
            if (a === 'join' || a === 'leave' || a === 'startm') return tableAct(a === 'startm' ? 'start' : a);
            if (a === 'check') return refresh().then(function () {
                var s2 = mySeat(st.match);
                if (s2 && s2.state === 'task') toast('Not yet — do the task, then check again');
            });
            if (a === 'task') {
                var s3 = mySeat(st.match);
                if (s3 && s3.task && window._launchQuestAction) window._launchQuestAction(s3.task);
                return;
            }
        }
        var c = e.target.closest('.llb-cell');
        if (c) goTo(+c.getAttribute('data-p'), true);
    }

    // ── the map ──────────────────────────────────────────────────────────────
    function clearMarkers() {
        st.markers.forEach(function (mk) { try { mk.remove(); } catch (e) {} });
        st.markers = [];
    }
    function marker(el, sq) {
        if (!window.mapboxgl || !window.map) return null;
        var mk = new mapboxgl.Marker({ element: el, anchor: 'center' }).setLngLat([sq.lng, sq.lat]).addTo(window.map);
        st.markers.push(mk);
        return mk;
    }
    // Where a square sits on the map for this player: its own place; the
    // centre of its area when it is a locals-only spot they haven't reached
    // (pt.area set); nowhere when it is fogged or gone.
    function pt(s) {
        if (!s || s.fog || s.hidden) return null;
        if (s.lat != null && s.lng != null) return { lat: s.lat, lng: s.lng, note_id: s.note_id };
        if (s.area) return { lat: s.area.lat, lng: s.area.lng, note_id: s.note_id, area: s.area };
        return null;
    }
    function ring(area) {
        var out = [], r = area.radius_m, lat0 = area.lat * Math.PI / 180;
        for (var k = 0; k <= 48; k++) {
            var a = k / 48 * 2 * Math.PI;
            out.push([area.lng + (r * Math.sin(a)) / (111320 * Math.cos(lat0)), area.lat + (r * Math.cos(a)) / 111320]);
        }
        return out;
    }
    function areaBounds(area) {
        var bb = new mapboxgl.LngLatBounds();
        ring(area).forEach(function (c) { bb.extend(c); });
        return bb;
    }
    function draw(frame) {
        var m = st.match, map = window.map;
        if (!m || !map) return;
        var feats = [];
        function line(a, b, props, bow) {
            var coords = [[a.lng, a.lat], [b.lng, b.lat]];
            // A jump bows out to one side of the path, so a snake or ladder
            // between squares on one straight street doesn't vanish into it.
            if (bow) {
                var dx = b.lng - a.lng, dy = b.lat - a.lat, k = 0.22 * bow;
                var cx = (a.lng + b.lng) / 2 - dy * k, cy = (a.lat + b.lat) / 2 + dx * k;
                coords = [];
                for (var t = 0; t <= 1.0001; t += 1 / 16) {
                    var u = 1 - t;
                    coords.push([u * u * a.lng + 2 * u * t * cx + t * t * b.lng,
                                 u * u * a.lat + 2 * u * t * cy + t * t * b.lat]);
                }
            }
            feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords },
                         properties: Object.assign({ color: '#b8862b', width: 3, dash: 0, arrows: 1, label: '', to_note_id: b.note_id || 0 }, props || {}) });
        }
        // The path, square to square — but never across a square not found
        // yet, or the line would point the way to it.
        var prev = null, fogSince = false;
        (m.squares || []).forEach(function (s) {
            if (s.fog) { fogSince = true; return; }
            var p = pt(s);
            if (!p) return;                       // a gone square: bridged over
            if (prev && !fogSince) line(prev, p);
            prev = p; fogSince = false;
        });
        // A locals-only spot not reached yet: its area, dashed amber.
        (m.squares || []).forEach(function (s) {
            var p = pt(s);
            if (p && p.area) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: ring(p.area) },
                properties: { color: '#f59e0b', width: 2, dash: 1, arrows: 0, label: '', to_note_id: 0 } });
        });
        // No emoji in a map label: one emoji in a symbol layer errors the
        // whole tile. The colour says ladder or snake; the strip says the rest.
        (m.jumps || []).forEach(function (j) {
            var a = pt(square(m, j.from)), b = pt(square(m, j.to));
            if (!a || !b) return;
            line(a, b, j.kind === 'ladder' ? { color: '#16a34a', width: 6 } : { color: '#dc2626', width: 6, dash: 1 },
                 1);          // the bow turns with direction: ladders and snakes on opposite sides
        });
        if (window.llListLinks) window.llListLinks.drawEdges(map, KEY(), feats);

        clearMarkers();
        var seat = mySeat(m) || {};
        var jumpAt = {};
        (m.jumps || []).forEach(function (j) { jumpAt[j.from] = j; });
        var shown = [];
        (m.squares || []).forEach(function (s) {
            var p = pt(s);
            if (!p) return;
            shown.push(p);
            var el = document.createElement('div');
            var end = s.pos === 1 || s.pos === m.n;
            el.className = 'llb-mk' + (jumpAt[s.pos] ? ' ' + jumpAt[s.pos].kind : '') + (end ? ' end' : '') + (p.area ? ' locals' : '');
            el.textContent = p.area ? '🔒' : (s.pos === m.n ? '🏁' : (s.pos === 1 ? '▶' : String(s.pos)));
            el.title = 'Square ' + s.pos + ' — ' + (p.area ? 'a locals-only spot: you must be here to find it' : (s.title || ''));
            el.addEventListener('click', function (ev) { ev.stopPropagation(); openSquare(s); });
            marker(el, p);
        });
        if (seat.pending_pos) {
            var t = pt(square(m, seat.pending_pos));
            if (t) {
                var te = document.createElement('div'); te.className = 'llb-target'; te.textContent = '🎯';
                var mk = marker(te, t); if (mk) mk.setOffset([0, -26]);
            }
        }
        // Every token at the table on a square this player can see; several
        // on one square fan out a little.
        var onSq = {};
        (m.seats || []).forEach(function (x) {
            if (!x.pos || x.state === 'invited' || x.state === 'dropped') return;
            var here = pt(square(m, x.pos));
            if (!here) return;
            var k = onSq[x.pos] = (onSq[x.pos] || 0) + 1;
            var me = document.createElement('div'); me.className = 'llb-token';
            if (!x.mine) me.style.borderColor = '#f59e0b';
            me.title = x.mine ? 'You' : '@' + x.username;
            if (x.avatar_url) me.style.backgroundImage = 'url("' + String(x.avatar_url).replace(/"/g, '') + '")';
            else me.textContent = x.mine ? '🙂' : (x.username || '?').charAt(0).toUpperCase();
            var tk = marker(me, here); if (tk) tk.setOffset([14 + (k - 1) * 18, -14]);
        });
        if (frame && shown.length && window.mapboxgl) {
            var bb = new mapboxgl.LngLatBounds();
            shown.forEach(function (p) { if (p.area) bb.extend(areaBounds(p.area)); else bb.extend([p.lng, p.lat]); });
            try { map.fitBounds(bb, { padding: { top: 220, bottom: 80, left: 40, right: 40 }, maxZoom: 17, duration: 700 }); } catch (e) {}
        }
    }
    function openSquare(s) {
        var p = pt(s);
        if (!p) return;
        if (p.area) {                 // nothing to open from here — show where to go
            try { window.map.fitBounds(areaBounds(p.area), { padding: { top: 220, bottom: 60, left: 30, right: 30 }, duration: 800 }); } catch (e) {}
            toast('🔒 Square ' + s.pos + ' is a locals-only spot — head into the circle to find it');
            return;
        }
        if (window._focusNote) window._focusNote(s.note_id, { lat: s.lat, lng: s.lng, zoom: 17 });
    }
    function goTo(p, open) {
        var s = square(st.match, p);
        if (!s) return;
        if (s.fog) { toast('You haven’t found square ' + p + ' yet'); return; }
        if (s.hidden) { toast('That square can’t be opened — tap “I’m here” to land on it'); return; }
        if (open || s.area) return openSquare(s);
        if (window.map) window.map.flyTo({ center: [s.lng, s.lat], zoom: Math.max(window.map.getZoom(), 16), duration: 800 });
    }

    // ── playing ──────────────────────────────────────────────────────────────
    // While a square's task waits, look again now and then: it is done in
    // another sheet (the ➕ sheet, the comments), which doesn't know the board.
    // A table changes when others play: the socket says so as it happens
    // (board_update), and a slower look covers a dropped connection.
    var poll = null, sockOn = false;
    function set(m, frame) {
        st.match = m;
        st.view = 'match';
        render();
        draw(frame);
        var s = mySeat(m);
        var lockedWalk = s && s.state === 'rolled' && (square(m, s.pending_pos) || {}).area;
        var every = (s && (s.state === 'task' || lockedWalk)) ? 8000
            : (m.mode === 'match' && (m.status === 'lobby' || m.status === 'active')) ? 15000 : 0;
        if (poll) { clearInterval(poll); poll = null; }
        if (every) poll = setInterval(function () { if (!document.hidden) refresh(); }, every);
        var sk = window.lmSocket;
        if (m.mode === 'match' && sk) {
            try {
                sk.emit('join_match', { match_id: m.id });
                if (!sockOn) {
                    sockOn = true;
                    sk.on('board_update', function (d) { if (st.match && d && +d.match_id === +st.match.id) refresh(); });
                    sk.on('connect', function () { if (st.match && st.match.mode === 'match') sk.emit('join_match', { match_id: st.match.id }); });
                }
            } catch (e) {}
        }
    }
    function home() {
        if (poll) { clearInterval(poll); poll = null; }
        clearMarkers();
        if (window.llListLinks && window.map && st.match) window.llListLinks.drawEdges(window.map, KEY(), []);
        st.match = null;
        st.view = 'home';
        st.picking = false;
        return api('/api/games/' + st.gameId + '/board').then(function (d) {
            if (!d._ok) { toast(d.error || 'Could not open the board'); return; }
            st.home = d;
            var gm = document.getElementById('gameModal');
            if (gm && gm.open) gm.close();
            render();
        });
    }
    function openMatch(id) {
        return api('/api/matches/' + id).then(function (d) {
            if (!d._ok || !d.match) { toast(d.error || 'Could not open that table'); return; }
            set(d.match, true);
        });
    }
    function createTable() {
        var ids = Array.prototype.map.call(document.querySelectorAll('#llBoardHud .llb-pick input:checked'),
                                           function (i) { return +i.value; });
        if (!ids.length) { toast('Pick at least one player'); return; }
        if (ids.length > 5) { toast('Up to five others at one table'); return; }
        api('/api/games/' + st.gameId + '/matches', { invite_user_ids: ids }).then(function (d) {
            if (!d._ok || !d.match) { toast(d.error || 'Could not set the table'); return; }
            st.picking = false;
            toast('🎲 Table set — they\u2019ve been invited');
            set(d.match, false);
        });
    }
    function tableAct(what) {
        if (!st.match) return;
        api('/api/matches/' + st.match.id + '/' + what, {}).then(function (d) {
            if (!d._ok) { toast(d.error || 'Could not do that'); return; }
            if (what === 'leave') return home();
            if (d.match) set(d.match, what === 'start');
        });
    }
    function start(fresh) {
        if (!st.gameId) return;
        return api('/api/games/' + st.gameId + '/board/solo', fresh ? { 'new': true } : {}).then(function (d) {
            if (!d._ok || !d.match) { toast(d.error || 'Could not open the board'); return; }
            var gm = document.getElementById('gameModal');
            if (gm && gm.open) gm.close();
            set(d.match, true);
        });
    }
    function open(gameId, name) {
        st.gameId = +gameId;
        st.gameName = name || '';
        return home();
    }
    // Walking to a locals-only spot: tell the server where the player is (the
    // same ping the map sends for locals notes), so the square shows itself
    // the moment they are inside its radius.
    function pingIfLocked() {
        var s = mySeat(st.match), p = pos();
        if (!(s && s.state === 'rolled' && (square(st.match, s.pending_pos) || {}).area && p.user_lat != null)) return Promise.resolve();
        return api('/api/presence/ping', { lat: p.user_lat, lng: p.user_lng }).catch(function () {});
    }
    function refresh() {
        if (!st.match || st.view !== 'match') return Promise.resolve();
        return pingIfLocked().then(refreshNow);
    }
    function refreshNow() {
        if (!st.match || st.view !== 'match') return Promise.resolve();
        return api('/api/matches/' + st.match.id).then(function (d) {
            if (d._ok && d.match) set(d.match, false);
        });
    }
    function roll() {
        if (!st.match || st.rolling) return;
        var k = 'llb_tok_' + st.match.id;
        var tok = stored(k) || uuid();
        store(k, tok);                      // a reload mid-roll re-asks with the same press
        st.rolling = true;
        render();
        var faces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'], f = 0;
        var btn = document.querySelector('#llBoardHud [data-a="roll"]');
        var spin = setInterval(function () { if (btn) btn.textContent = faces[f++ % 6] + ' Rolling…'; }, 90);
        api('/api/matches/' + st.match.id + '/roll', { roll_token: tok }).then(function (d) {
            setTimeout(function () {
                clearInterval(spin);
                st.rolling = false;
                store(k, null);
                if (d.match) set(d.match, false);
                if (!d._ok) { toast(d.error || 'Could not roll'); return; }
                var r = d.roll || {};
                toast(r.jump === 'ladder' ? '🪜 ' + r.die + ' — up the ladder to ' + r.to + '!'
                    : r.jump === 'snake' ? '🐍 ' + r.die + ' — down the snake to ' + r.to
                    : '🎲 ' + r.die + ' — walk to square ' + r.to);
                goTo(r.to);
            }, 650);
        }).catch(function () { clearInterval(spin); st.rolling = false; render(); toast('Could not roll just now'); });
    }
    function landed(res) {
        if (!res) return;
        toast(res.finished ? '🏁 You made it to the finish!'
            : res.state === 'task' ? '✅ Landed on square ' + res.pos + ' — it has a task for you'
            : '✅ Landed on square ' + res.pos + ' — roll again');
    }
    function land() {
        if (!st.match) return;
        api('/api/matches/' + st.match.id + '/land', pos()).then(function (d) {
            if (d.match) set(d.match, false);
            if (d.landed) landed(d.landed);
            else if (d.hint) toast('📍 ' + d.hint);
        });
    }
    function close() {
        if (poll) { clearInterval(poll); poll = null; }
        clearMarkers();
        if (window.llListLinks && window.map && st.match) window.llListLinks.drawEdges(window.map, KEY(), []);
        var el = document.getElementById('llBoardHud');
        if (el) el.remove();
        st.match = null;
        st.view = 'home';
    }
    // The note-view ping answered for a note: did it land the token, or say
    // how far off the player is from the square they are walking to?
    function onView(noteId, d) {
        if (!d) return;
        if (d.board_landed) { landed(d.board_landed); refresh(); return; }
        var s = mySeat(st.match);
        if (d.board_hint && s && s.state === 'rolled') {
            var t = square(st.match, s.pending_pos);
            if (t && +t.note_id === +noteId) toast('📍 ' + d.board_hint);
        }
    }

    window.llBoard = { open: open, refresh: refresh, close: close, onView: onView,
                       current: function () { return st.match; } };
})();
