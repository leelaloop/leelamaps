// ═══════════════════════════════════════════════════════════════════════════════
// ── Admin Map Overlay ─────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════════
(function() {
    if (!window._isAdmin) {
        const btn = document.getElementById('adminToggleBtn');
        if (btn) btn.remove();
        return;
    }

    // Show the admin toggle button (flex so icon+label sit inline)
    const _btn = document.getElementById('adminToggleBtn');
    if (_btn) _btn.style.display = 'flex';

    let _adminMode = false;
    let _editingNoteId = null;

    // ── helpers ────────────────────────────────────────────────────────────
    function _esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

    function _showAdminToast(msg, color) {
        let t = document.getElementById('_adminToast');
        if (!t) {
            t = document.createElement('div');
            t.id = '_adminToast';
            t.style.cssText = 'position:fixed;top:68px;left:50%;transform:translateX(-50%);padding:8px 18px;border-radius:20px;font-size:13px;font-weight:600;z-index:999999;pointer-events:none;transition:opacity 0.3s;white-space:nowrap;';
            document.body.appendChild(t);
        }
        t.style.background = color || 'rgba(17,24,39,0.92)';
        t.style.color = 'white';
        t.textContent = msg;
        t.style.opacity = '1';
        clearTimeout(t._t);
        t._t = setTimeout(() => { t.style.opacity = '0'; }, 2800);
    }

    // ── toggle ─────────────────────────────────────────────────────────────
    // The red ADMIN pill it used to drive is gone — admin is a spoke on the
    // feature button's wheel now. Everything here that touched that button is
    // null-guarded rather than deleted: the mode's real signal was always
    // body.admin-mode-active, which outlines the whole page, and the wheel
    // item lights itself from isOpen().
    window._toggleAdminMode = function() {
        _adminMode = !_adminMode;
        const lbl = document.getElementById('adminToggleLbl');
        const _btn = document.getElementById('adminToggleBtn');
        if (_adminMode) {
            if (lbl) lbl.textContent = 'ON';
            if (_btn) _btn.classList.add('admin-on');
            document.body.classList.add('admin-mode-active');
            window._openAdminPanel();
            _refreshAdminMarkers();
        } else {
            if (lbl) lbl.textContent = 'ADMIN';
            if (_btn) _btn.classList.remove('admin-on');
            document.body.classList.remove('admin-mode-active');
            _clearAdminMarkers();
            window._closeAdminPanel();
        }
        if (window.llSyncFeatureBtn) window.llSyncFeatureBtn();
    };

    window._closeAdminPanel = function() {
        document.getElementById('adminPanel').classList.remove('ap-open');
    };

    // Exported: the wheel's admin spoke opens the panel directly, without
    // having to flip the mode to get at it.
    window._openAdminPanel = function() {
        document.getElementById('adminPanel').classList.add('ap-open');
        _adminRefreshAll();
    };
    const _openAdminPanel = window._openAdminPanel;

    window._adminRefreshAll = function() {
        _loadStats();
        window._adminLoadBlocked();
        window._adminLoadUsers();
    };

    // ── stats ──────────────────────────────────────────────────────────────
    async function _loadStats() {
        try {
            const d = await fetch('/api/admin/stats').then(r => r.json());
            document.getElementById('apStatNotes').textContent      = d.total_notes    ?? '—';
            document.getElementById('apStatBlocked').textContent    = d.blocked_notes  ?? '—';
            document.getElementById('apStatUsers').textContent      = d.total_users    ?? '—';
            document.getElementById('apStatBanned').textContent     = d.banned_users   ?? '—';
            document.getElementById('apStatNotesToday').textContent = d.notes_today    ?? '—';
            document.getElementById('apStatUsersToday').textContent = d.users_today    ?? '—';
            // The one number (docs/PLAN.md): who it leaves out is shown, so the
            // owner can see it is not counting themselves.
            const w = d.wedge;
            if (w) {
                document.getElementById('apWedgePeople').textContent = w.people;
                document.getElementById('apWedgeGoal').textContent = w.goal;
                document.getElementById('apWedgeDetail').textContent =
                    `${w.posted} posted · ${w.opened} opened · not counting ${(w.excluded || []).join(', ') || 'no one'}`
                    + (w.feed_accounts ? ` or the ${w.feed_accounts} event feeds' imports` : '');
            }
            const L = d.launch, el = document.getElementById('apLaunch');
            if (L && el && (L.providers || []).length) {
                el.style.display = '';
                el.innerHTML = `<div style="font-weight:700;margin-bottom:3px;">📅 ${llT('Bookings launch · 7 days · {n} guest opens', {n: L.guest_opens})}</div>`
                    + L.providers.map(p => `<div>${llT('@{u} — {opens} opens · {requests} requests · {paid} paid · {tickets} tickets',
                        {u: _esc(p.username), opens: p.opens, requests: p.requests, paid: p.paid, tickets: p.tickets})}`
                        + `${p.top_source ? llT(' · most from {src}', {src: _esc(p.top_source)}) : ''}</div>`).join('');
            }
        } catch(e) {}
    }

    // ── blocked notes list ────────────────────────────────────────────────
    window._adminLoadBlocked = async function() {
        const el = document.getElementById('apBlockedList');
        if (!el) return;
        el.innerHTML = '<div style="color:#9ca3af;font-size:12px;">Loading…</div>';
        try {
            const notes = await fetch('/api/admin/blocked-notes').then(r => r.json());
            if (!Array.isArray(notes) || !notes.length) {
                el.innerHTML = '<div style="color:#9ca3af;padding:6px 0;font-size:12px;">No blocked notes ✓</div>';
                return;
            }
            el.innerHTML = notes.map(n => `
                <div class="ap-blocked-row" onclick="window._adminPanFlyTo(${n.lat},${n.lng},${n.id})">
                    <div style="flex-shrink:0;font-size:16px;">🚫</div>
                    <div style="flex:1;min-width:0;">
                        <div style="font-size:12px;font-weight:600;color:#dc2626;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(n.text||'(no text)')}</div>
                        <div style="font-size:11px;color:#9ca3af;">@${_esc(n.username)} · ${n.block_reason?_esc(n.block_reason):'no reason'}</div>
                    </div>
                    <button onclick="event.stopPropagation();window._adminUnblock(${n.id},this)" style="flex-shrink:0;border:none;background:#dcfce7;color:#16a34a;border-radius:8px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;">Unblock</button>
                </div>`).join('');
        } catch(e) { el.innerHTML = '<div style="color:#ef4444;font-size:12px;">Error loading</div>'; }
    };

    // ── user list ─────────────────────────────────────────────────────────
    window._adminLoadUsers = async function() {
        const el = document.getElementById('apUserList');
        const q  = (document.getElementById('apUserSearch') || {}).value || '';
        if (!el) return;
        el.innerHTML = '<div style="color:#9ca3af;font-size:12px;">Loading…</div>';
        try {
            const users = await fetch(`/api/admin/users?q=${encodeURIComponent(q)}&limit=20`).then(r => r.json());
            if (!Array.isArray(users) || !users.length) {
                el.innerHTML = '<div style="color:#9ca3af;font-size:12px;">No users found</div>';
                return;
            }
            const colors = ['#667eea','#48bb78','#f6ad55','#fc8181','#b794f4','#63b3ed'];
            el.innerHTML = users.map(u => {
                const col = colors[u.username.charCodeAt(0) % colors.length];
                const badges = [
                    u.is_admin  ? '<span class="ap-badge admin">admin</span>'  : '',
                    u.is_banned ? '<span class="ap-badge banned">banned</span>' : '',
                ].join('');
                return `<div class="ap-user-row">
                    <div class="ap-user-avatar" style="background:${col};">${_esc(u.username[0].toUpperCase())}</div>
                    <div class="ap-user-info">
                        <div class="ap-user-name">@${_esc(u.username)}${badges}</div>
                        <div class="ap-user-meta">${u.note_count} note${u.note_count!==1?'s':''} · ${u.tier} · <span id="apLoops-${u.id}">${window.llI ? window.llI('loops') : ''} ${u.loops||0}</span></div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
                        <button class="np-admin-btn ban" style="font-size:10px;padding:3px 7px;"
                            onclick="window._adminToggleBan(${u.id},'${_esc(u.username)}',this,${u.is_banned})"
                            >${u.is_banned?'✅ Unban':'🔴 Ban'}</button>
                        <button class="np-admin-btn" style="font-size:10px;padding:3px 7px;"
                            onclick="window._adminAdjustLoops(${u.id},'${_esc(u.username)}')">${window.llI ? window.llI('loops') : ''} Loops</button>
                        ${!u.is_admin ? `<button class="np-admin-btn del-user" style="font-size:10px;padding:3px 7px;"
                            onclick="window._adminDeleteUser(${u.id},'${_esc(u.username)}',this)">🗑 Delete</button>` : ''}
                    </div>
                </div>`;
            }).join('');
        } catch(e) { el.innerHTML = '<div style="color:#ef4444;font-size:12px;">Error loading</div>'; }
    };

    window._adminPanFlyTo = function(lat, lng, noteId) {
        window._closeAdminPanel();
        if (window.map) window.map.flyTo({ center: [lng, lat], zoom: 16, duration: 900 });
        if (noteId) setTimeout(() => {
            const mk = (window._getMarkers ? window._getMarkers() : []).find(m => m.noteId === noteId);
            if (mk && !mk.getPopup().isOpen()) mk.togglePopup();
        }, 1000);
    };

    // ── marker admin overlay ───────────────────────────────────────────────
    let _adminMarkerData = {}; // noteId → {is_blocked, username, user_id}

    async function _refreshAdminMarkers() {
        if (!window.map || !_adminMode) return;
        try {
            const bounds = window.map.getBounds();
            const sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
            const r = await fetch(`/api/admin/viewport-notes?sw_lat=${sw.lat}&sw_lng=${sw.lng}&ne_lat=${ne.lat}&ne_lng=${ne.lng}`);
            const notes = await r.json();
            _adminMarkerData = {};
            notes.forEach(n => { _adminMarkerData[n.id] = n; });
            _applyAdminMarkerStyles();
        } catch(e) {}
    }

    function _applyAdminMarkerStyles() {
        const allMarkers = window._getMarkers ? window._getMarkers() : [];
        allMarkers.forEach(mk => {
            const el = mk.getElement();
            if (!el) return;
            const data = _adminMarkerData[mk.noteId];
            el.classList.toggle('marker-admin-blocked', !!(data && data.is_blocked));
        });
    }

    function _clearAdminMarkers() {
        (window._getMarkers ? window._getMarkers() : []).forEach(mk => {
            const el = mk.getElement();
            if (el) el.classList.remove('marker-admin-blocked');
        });
        // Strip admin bars from any currently-open popups
        document.querySelectorAll('.np-admin-bar').forEach(el => el.remove());
    }

    // Refresh on map pan/zoom while in admin mode
    setTimeout(() => {
        if (window.map) window.map.on('moveend', () => { if (_adminMode) _refreshAdminMarkers(); });
    }, 1200);

    // ── inject admin bar into every popup that opens ───────────────────────
    const _observer = new MutationObserver(mutations => {
        if (!_adminMode) return;
        mutations.forEach(mut => {
            mut.addedNodes.forEach(node => {
                if (node.nodeType !== 1) return;
                const popup = node.classList?.contains('mapboxgl-popup') ? node
                    : node.querySelector?.('.mapboxgl-popup');
                if (!popup) return;
                const npRoot = popup.querySelector('.np-root');
                if (!npRoot || npRoot.querySelector('.np-admin-bar')) return;
                // Read noteId from the data-note-id attribute we embed on np-root,
                // or fall back to scanning for np-<id>- prefixed child IDs
                let noteId = parseInt(npRoot.dataset.noteId || '', 10);
                if (!noteId) {
                    const el = npRoot.querySelector('[id^="np-"]');
                    if (el) noteId = parseInt((el.id||'').split('-')[1], 10);
                }
                if (noteId) _injectAdminBar(npRoot, noteId);
            });
        });
    });
    setTimeout(() => {
        const mapEl = document.getElementById('map');
        if (mapEl) _observer.observe(mapEl, { childList: true, subtree: true });
    }, 800);

    window._injectAdminBarIntoPopup = function(npRoot, noteId) {
        if (!_adminMode) return;
        _injectAdminBar(npRoot, noteId);
    };

    function _injectAdminBar(npRoot, noteId) {
        if (npRoot.querySelector('.np-admin-bar')) return; // already there
        const cached    = _adminMarkerData[noteId] || {};
        const isBlocked = !!cached.is_blocked;
        const username  = cached.username || '?';
        const userId    = cached.user_id  || null;
        const isBanned  = !!cached.is_banned;

        const bar = document.createElement('div');
        bar.className = 'np-admin-bar';
        bar.id = `admin-bar-${noteId}`;
        bar.innerHTML = `
            <span class="np-admin-bar-label">🛡</span>
            <button class="np-admin-btn edit" onclick="window._adminEditNote(${noteId})">✏️ Edit</button>
            <button class="np-admin-btn ${isBlocked?'unblock':'block'}" id="admin-block-btn-${noteId}"
                onclick="window._adminToggleBlock(${noteId},this)">${isBlocked?'✅ Unblock':'🚫 Block'}</button>
            <button class="np-admin-btn del" onclick="window._adminDeleteNote(${noteId})">🗑 Note</button>
            ${userId ? `
            <button class="np-admin-btn ban" id="admin-ban-btn-${userId}"
                onclick="window._adminToggleBan(${userId},'${_esc(username)}',this,${isBanned})"
                >${isBanned?'✅ Unban':'🔴 Ban'} @${_esc(username)}</button>
            <button class="np-admin-btn del-user"
                onclick="window._adminDeleteUser(${userId},'${_esc(username)}',this)">🗑 User</button>` : ''}
        `;
        npRoot.appendChild(bar);
    }

    // ── actions ────────────────────────────────────────────────────────────

    // Block / unblock — small inline reason input instead of prompt
    window._adminToggleBlock = async function(noteId, btn) {
        const cached = _adminMarkerData[noteId] || {};
        const alreadyBlocked = !!cached.is_blocked;
        let reason = '';
        if (!alreadyBlocked) {
            reason = prompt('Block reason (optional, press OK to skip):', '') ?? null;
            if (reason === null) return; // cancelled
        }
        try {
            const d = await fetch(`/api/admin/note/${noteId}/block`, {
                method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ reason }),
            }).then(r => r.json());
            if (!d.success) { _showAdminToast('Error: ' + (d.error||'?'), '#dc2626'); return; }
            if (_adminMarkerData[noteId]) _adminMarkerData[noteId].is_blocked = d.is_blocked;
            _applyAdminMarkerStyles();
            if (btn) { btn.textContent = d.is_blocked?'✅ Unblock':'🚫 Block'; btn.className=`np-admin-btn ${d.is_blocked?'unblock':'block'}`; }
            _loadStats(); window._adminLoadBlocked();
            _showAdminToast(d.is_blocked ? '🚫 Note blocked' : '✅ Note unblocked');
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); }
    };

    // Edit — proper dialog
    window._adminEditNote = async function(noteId) {
        _editingNoteId = noteId;
        const dlg = document.getElementById('adminEditDialog');
        if (!dlg) return;
        // Pre-fill from cache or fetch
        let note = _adminMarkerData[noteId];
        if (!note || !('text' in note)) {
            try { note = await fetch(`/api/admin/note/${noteId}`).then(r => r.json()); } catch(e) {}
        }
        document.getElementById('adminEditText').value    = note?.text    || '';
        document.getElementById('adminEditPrivacy').value = note?.privacy || 'public';
        document.getElementById('adminEditEmoji').value   = note?.emoji   || '📍';
        dlg.showModal();
    };

    window._adminEditSave = async function() {
        const noteId  = _editingNoteId;
        const dlg     = document.getElementById('adminEditDialog');
        const saveBtn = document.getElementById('adminEditSaveBtn');
        if (!noteId) return;
        const text    = document.getElementById('adminEditText').value.trim();
        const privacy = document.getElementById('adminEditPrivacy').value;
        const emoji   = document.getElementById('adminEditEmoji').value.trim() || '📍';
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        try {
            const d = await fetch(`/api/admin/note/${noteId}`, {
                method:'PATCH', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ text, privacy, emoji }),
            }).then(r => r.json());
            if (!d.success) { _showAdminToast('Error: ' + (d.error||'?'), '#dc2626'); return; }
            // Update popup text in DOM if open
            const mk = (window._getMarkers?window._getMarkers():[]).find(m => m.noteId === noteId);
            const textEl = mk?.getPopup()?.getElement()?.querySelector(`[id$="-text"]`);
            if (textEl) textEl.textContent = text;
            if (_adminMarkerData[noteId]) Object.assign(_adminMarkerData[noteId], {text, privacy, emoji});
            dlg.close();
            _showAdminToast('✏️ Note updated');
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); }
        finally { saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; }
    };

    // Delete note
    window._adminDeleteNote = async function(noteId) {
        if (!confirm('Permanently delete this note and all its media/comments?')) return;
        try {
            const d = await fetch(`/api/admin/note/${noteId}`, { method:'DELETE' }).then(r => r.json());
            if (!d.success) { _showAdminToast('Error: ' + (d.error||'?'), '#dc2626'); return; }
            const mk = (window._getMarkers?window._getMarkers():[]).find(m => m.noteId === noteId);
            if (mk) { if (mk.getPopup().isOpen()) mk.togglePopup(); mk.remove(); }
            delete _adminMarkerData[noteId];
            _showAdminToast('🗑 Note deleted');
            _loadStats();
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); }
    };

    // Ban / unban user
    window._adminToggleBan = async function(userId, username, btn, currentlyBanned) {
        const toBan = !currentlyBanned;
        if (!confirm(toBan ? `Ban @${username}? They won't be able to log in.` : `Unban @${username}?`)) return;
        try {
            const d = await fetch(`/api/admin/user/${userId}/ban`, {
                method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ banned: toBan }),
            }).then(r => r.json());
            if (!d.success) { _showAdminToast('Error: ' + (d.error||'?'), '#dc2626'); return; }
            if (btn) {
                btn.textContent = d.is_banned ? `✅ Unban @${username}` : `🔴 Ban @${username}`;
                btn.onclick = () => window._adminToggleBan(userId, username, btn, d.is_banned);
            }
            // Sync cached markers
            Object.values(_adminMarkerData).forEach(n => { if (n.user_id === userId) n.is_banned = d.is_banned; });
            _showAdminToast(d.is_banned ? `🔴 @${username} banned` : `✅ @${username} unbanned`);
            _loadStats(); window._adminLoadUsers();
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); }
    };

    // Adjust a user's Loops balance (admin grant / deduction)
    window._adminAdjustLoops = async function(userId, username) {
        const raw = prompt('Adjust Loops for @' + username + '.\nEnter a positive number to grant or negative to deduct:');
        if (raw === null) return;
        const delta = parseInt(raw, 10);
        if (!Number.isInteger(delta) || delta === 0) { _showAdminToast('Enter a non-zero integer', '#dc2626'); return; }
        const note = (prompt('Optional reason (shown in their History):') || '').trim();
        // One number per adjustment: a resent request lands once, not twice.
        const idem = 1 + Math.floor(Math.random() * 2147483646);
        try {
            const d = await fetch(`/api/admin/user/${userId}/loops`, {
                method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ delta, note, idem }),
            }).then(r => r.json());
            if (!d.ok) { _showAdminToast('Error: ' + (d.error||'?'), '#dc2626'); return; }
            const lbl = document.getElementById('apLoops-' + userId);
            if (lbl) lbl.innerHTML = (window.llI ? window.llI('loops') : '') + ' ' + d.balance;
            _showAdminToast((delta>0?'+':'') + delta + ' Loops → @' + username + ' (now ' + d.balance + ')');
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); }
    };

    // Delete user account entirely
    window._adminDeleteUser = async function(userId, username, btn) {
        if (!confirm(`Permanently DELETE account @${username} and ALL their notes/media? This cannot be undone.`)) return;
        if (!confirm(`Second confirmation: delete @${username}?`)) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
        try {
            const res = await fetch(`/api/admin/user/${userId}`, { method:'DELETE' });
            const d = await res.json().catch(() => ({}));
            if (!res.ok || !d.success) { _showAdminToast('Error: ' + (d.error||res.status), '#dc2626'); if (btn) { btn.disabled=false; btn.textContent='🗑 User'; } return; }
            // Remove all markers belonging to this user
            (window._getMarkers?window._getMarkers():[]).filter(mk => {
                const n = _adminMarkerData[mk.noteId];
                return n && n.user_id === userId;
            }).forEach(mk => { if (mk.getPopup().isOpen()) mk.togglePopup(); mk.remove(); });
            _showAdminToast(`🗑 @${username} deleted`);
            _loadStats(); window._adminLoadUsers(); window._adminLoadBlocked();
        } catch(e) { _showAdminToast('Request failed', '#dc2626'); if (btn) { btn.disabled=false; btn.textContent='🗑 User'; } }
    };

    // Unblock from panel list
    window._adminUnblock = async function(noteId, btn) {
        try {
            const d = await fetch(`/api/admin/note/${noteId}/block`, {
                method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ reason: '' }),
            }).then(r => r.json());
            if (d.success && !d.is_blocked) {
                if (_adminMarkerData[noteId]) _adminMarkerData[noteId].is_blocked = false;
                _applyAdminMarkerStyles();
                _loadStats(); window._adminLoadBlocked();
                _showAdminToast('✅ Note unblocked');
            }
        } catch(e) {}
    };

})();
