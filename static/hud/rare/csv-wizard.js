// ── CSV map import wizard ─────────────────────────────────────────────────────
// Steps: file → mapping → preview → submitting → report. State is held here in
// the closure; the server is stateless until the final import POST. A
// client_token minted at file-choose makes a slow, retried import idempotent.
(function () {
    const ROLES = ['', 'title', 'description', 'lat', 'lng', 'address', 'email', 'emoji', 'privacy', 'tags',
        'event_date', 'start_time', 'end_time', 'end_date', 'venue', 'image', 'link', 'price',
        'marker_color', 'marker_style', 'event_title', 'event_description', 'rsvp', 'capacity', 'recurrence', 'ticket_price',
        'archive_after', 'publish_on', 'repeat_every', 'season', 'status', 'status_color', 'status_for',
        'media_contrib', 'media_contrib_review'];
    const ROLE_LABEL = {'': '— ignore —', title: 'Title', description: 'Description',
        lat: 'Latitude', lng: 'Longitude', address: 'Address', email: 'Email',
        emoji: 'Emoji', privacy: 'Privacy', tags: 'Tags',
        event_date: 'Event date', start_time: 'Start time', end_time: 'End time',
        end_date: 'End date', venue: 'Venue',
        image: 'Photo URL(s)', link: 'Link (website, tickets)', price: 'Price',
        marker_color: 'Pin colour', marker_style: 'Pin style',
        event_title: 'Event title', event_description: 'Event details', rsvp: 'RSVP (yes/no)',
        capacity: 'Capacity', recurrence: 'Repeats', ticket_price: 'Ticket price',
        archive_after: 'Archive after', publish_on: 'Publish on', repeat_every: 'Reposts', season: 'Season',
        status: 'Status', status_color: 'Status colour', status_for: 'Status for',
        media_contrib: 'Readers can add', media_contrib_review: 'Approve additions'};
    // The note form's swatches by name (the server takes the same names).
    const PIN_COLORS = [['', 'Auto (by privacy)'], ['red', 'Red'], ['orange', 'Orange'], ['yellow', 'Yellow'],
        ['green', 'Green'], ['teal', 'Teal'], ['blue', 'Blue'], ['purple', 'Purple'], ['pink', 'Pink'], ['dark', 'Dark']];
    const PIN_HEX = {red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e', teal: '#14b8a6',
        blue: '#3b82f6', purple: '#8b5cf6', pink: '#ec4899', dark: '#374151', black: '#374151', grey: '#374151', gray: '#374151'};
    const PIN_STYLES = [['', 'Default'], ['circle', 'Circle'], ['glow', 'Glow'], ['ring', 'Ring'],
        ['diamond', 'Diamond'], ['dot', 'Dot'], ['pin', 'Pin']];
    const PRIV_OPTS = [['public', 'Public'], ['friends_of_friends', 'Friends of friends'],
        ['friends', 'Friends'], ['private', 'Private']];
    let S = null;   // {token, filename, headers, roles, rows, warnings, mapped, report}

    const esc = window._escHtml || (x => String(x == null ? '' : x));
    const body = () => document.getElementById('csvBody');
    const foot = () => document.getElementById('csvFoot');
    const setLabel = t => { const e = document.getElementById('csvStepLabel'); if (e) e.textContent = t; };

    window._csvOpen = function () {
        S = {token: (crypto.randomUUID ? crypto.randomUUID()
                     : String(Date.now()) + Math.random().toString(16).slice(2)),
             filename: 'import.csv', headers: [], roles: [], rows: [], warnings: [],
             mapped: [], report: null};
        const dlg = document.getElementById('csvWizard');
        if (!dlg.open) dlg.showModal();
        _csvStepFile();
    };
    window._csvClose = function () {
        const dlg = document.getElementById('csvWizard');
        try { dlg.close(); } catch (e) {}
        // The uploader must see their new pins — the socket path is deliberately
        // silent for a bulk import (200 emits would spam every open map).
        if (S && S.report && S.report.created && typeof loadNotes === 'function') loadNotes(true);
    };

    function _csvStepFile() {
        setLabel('Step 1 of 3 — choose a file');
        body().innerHTML =
            '<div style="text-align:center;padding:24px 8px;">'
          + '<div class="da-mark" style="margin-bottom:8px;">' + (window.llI ? window.llI('lists') : '') + '</div>'
          + '<div style="font-size:13.5px;color:#475569;line-height:1.5;margin-bottom:16px;">'
          + 'A row per place. Include latitude &amp; longitude columns, or an address to look up. '
          + 'An email column can invite people and share their spot with them.</div>'
          // The input is kept reachable (not display:none): a script or an
          // assistant driving the page can hand it a file directly.
          + '<label for="csvFileInput" class="csv-btn primary" style="display:inline-flex;align-items:center;gap:6px;position:relative;">'
          + (window.llI ? window.llI('archive') : '') + ' Choose CSV<input type="file" id="csvFileInput" accept=".csv,.txt,text/csv,text/plain" '
          + 'onchange="window._csvPickFile(this)" style="position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;"></label>'
          // No file picker needed (10-10: Muse, an assistant in a browser,
          // couldn't use the OS file dialog): paste it, or give a link.
          + '<div style="margin:16px auto 0;max-width:420px;text-align:left;">'
          + '<details class="csv-alt" id="csvPasteBox"><summary style="cursor:pointer;font-size:13px;font-weight:600;color:#0d9488;">Or paste the CSV</summary>'
          + '<textarea id="csvPasteText" rows="6" placeholder="Title,Address,Date&#10;Swing Night,524 NW 1st St Gainesville FL,2026-11-05" '
          + 'style="width:100%;margin-top:6px;font-family:ui-monospace,Menlo,monospace;font-size:12px;"></textarea>'
          + '<button type="button" class="csv-btn primary" id="csvPasteGo" onclick="window._csvPaste()" style="margin-top:6px;">Use this</button></details>'
          + '<details class="csv-alt" id="csvUrlBox" style="margin-top:10px;"><summary style="cursor:pointer;font-size:13px;font-weight:600;color:#0d9488;">Or from a link (a Google Sheet or a .csv)</summary>'
          + '<input type="url" id="csvUrl" placeholder="https://docs.google.com/spreadsheets/d/…" style="width:100%;margin-top:6px;">'
          + '<div style="font-size:11.5px;color:#64748b;margin-top:4px;">A Google Sheet must be shared as "Anyone with the link". Each tab is its own link (open the tab, copy the address).</div>'
          + '<button type="button" class="csv-btn primary" id="csvUrlGo" onclick="window._csvFromUrl()" style="margin-top:6px;">Fetch it</button></details></div>'
          + '<div id="csvFileErr" style="color:#dc2626;font-size:12px;margin-top:10px;"></div>'
          + '<a href="/import" target="_blank" rel="noopener" class="csv-guide" style="display:inline-block;margin-top:14px;font-size:12.5px;color:#0d9488;font-weight:600;">Guide &amp; a template to start from →</a></div>';
        foot().innerHTML = '<button class="csv-btn ghost" onclick="window._csvClose()">Cancel</button>';
    }

    window._csvPickFile = async function (input) {
        const f = input.files && input.files[0];
        if (!f) return;
        if (f.size > 2 * 1024 * 1024) {
            document.getElementById('csvFileErr').textContent = 'File too large (max 2 MB).'; return; }
        S.filename = f.name || 'import.csv';
        const fd = new FormData(); fd.append('file', f);
        _csvPreview({method: 'POST', body: fd}, 'Upload failed.');
    };
    // Pasted CSV text (10-10).
    window._csvPaste = function () {
        const t = ((document.getElementById('csvPasteText') || {}).value || '').trim();
        if (!t) { document.getElementById('csvFileErr').textContent = 'Paste the CSV first.'; return; }
        S.filename = 'pasted.csv';
        _csvPreview({method: 'POST', headers: {'Content-Type': 'application/json'},
                     body: JSON.stringify({text: t, name: S.filename})}, 'Could not read the pasted text.');
    };
    // A link: a .csv, or a Google Sheet shared by link (10-10).
    window._csvFromUrl = function () {
        const u = ((document.getElementById('csvUrl') || {}).value || '').trim();
        if (!/^https?:\/\//i.test(u)) { document.getElementById('csvFileErr').textContent = 'Paste a link that starts with https://'; return; }
        S.filename = 'sheet.csv';
        _csvPreview({method: 'POST', headers: {'Content-Type': 'application/json'},
                     body: JSON.stringify({url: u})}, 'Could not fetch that link.');
    };
    async function _csvPreview(init, failMsg) {
        body().innerHTML = '<div style="text-align:center;padding:30px;color:#94a3b8;">Reading…</div>';
        try {
            const r = await fetch('/api/csv/preview', init);
            const d = await r.json();
            if (!r.ok) { _csvStepFile(); document.getElementById('csvFileErr').textContent = d.error || 'Could not read the file.'; return; }
            if (d.filename) S.filename = d.filename;
            S.headers = d.headers; S.roles = d.roles.slice(); S.rows = d.rows;
            S.warnings = d.warnings || [];
            _csvStepMapping();
        } catch (e) { _csvStepFile(); document.getElementById('csvFileErr').textContent = failMsg; }
    }

    function _csvStepMapping() {
        setLabel('Step 2 of 3 — match your columns');
        let h = S.warnings.map(w => `<div class="csv-warn">⚠️ ${esc(w)}</div>`).join('');
        h += '<div style="font-size:12px;color:#64748b;margin:4px 0 8px;">Tell us what each column is. We guessed where we could.</div>';
        h += S.headers.map((hd, i) => {
            const opts = ROLES.map(r => `<option value="${r}"${S.roles[i] === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('');
            const sample = (S.rows[0] && S.rows[0].cells[i]) || '';
            return `<div class="csv-role-row"><div style="min-width:0;"><div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(hd || ('Column ' + (i + 1)))}</div>`
                 + `<div style="font-size:11px;color:#9ca3af;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">e.g. ${esc(String(sample).slice(0, 40))}</div></div>`
                 + `<select onchange="window._csvSetRole(${i}, this.value)">${opts}</select></div>`;
        }).join('');
        h += '<div id="csvMapErr" style="color:#dc2626;font-size:12px;margin-top:8px;"></div>';
        body().innerHTML = h;
        foot().innerHTML = '<button class="csv-btn ghost" onclick="window._csvStepFileBack()">Back</button>'
                         + '<button class="csv-btn primary" onclick="window._csvToPreview()">Next</button>';
    }
    window._csvStepFileBack = _csvStepFile;
    window._csvSetRole = function (i, v) {
        // A role (except the multi-allowed description) belongs to one column.
        if (v && v !== 'description') S.roles = S.roles.map((r, j) => (j !== i && r === v) ? '' : r);
        S.roles[i] = v;
    };

    function _col(row, role) {
        const i = S.roles.indexOf(role);
        return i === -1 ? '' : String((row.cells[i] != null ? row.cells[i] : '')).trim();
    }

    window._csvToPreview = function () {
        if (S.roles.indexOf('lat') === -1 && S.roles.indexOf('address') === -1 && S.roles.indexOf('venue') === -1) {
            document.getElementById('csvMapErr').textContent =
                'Add a Latitude+Longitude pair, an Address or a Venue column — a place needs somewhere to be.';
            return;
        }
        // Build the editable per-row model from the mapping.
        S.mapped = S.rows.map(row => ({
            i: row.i,
            title: _col(row, 'title'), description: _col(row, 'description'),
            lat: _col(row, 'lat'), lng: _col(row, 'lng'), address: _col(row, 'address'),
            email: _col(row, 'email'), emoji: _col(row, 'emoji'), tags: _col(row, 'tags'),
            // An event per row (10-08): the server reads the date and times
            // (and refuses a row it can't), so they go up as written.
            event_date: _col(row, 'event_date'), start_time: _col(row, 'start_time'),
            end_time: _col(row, 'end_time'), end_date: _col(row, 'end_date'), venue: _col(row, 'venue'),
            // Items (10-09): photo URLs are copied in by the server; a link; a price.
            image: _col(row, 'image'), link: _col(row, 'link'), price: _col(row, 'price'),
            marker_color: _col(row, 'marker_color'), marker_style: _col(row, 'marker_style'),
            // An event's own settings (10-09); the server reads and checks them.
            event_title: _col(row, 'event_title'), event_description: _col(row, 'event_description'),
            rsvp: _col(row, 'rsvp'), capacity: _col(row, 'capacity'), recurrence: _col(row, 'recurrence'),
            ticket_price: _col(row, 'ticket_price'),
            // Timing and live status (10-09); the server reads and checks them.
            archive_after: _col(row, 'archive_after'), publish_on: _col(row, 'publish_on'),
            repeat_every: _col(row, 'repeat_every'), season: _col(row, 'season'),
            status: _col(row, 'status'), status_color: _col(row, 'status_color'), status_for: _col(row, 'status_for'),
            media_contrib: _col(row, 'media_contrib'), media_contrib_review: _col(row, 'media_contrib_review'),
            privacy: (function () { const p = _col(row, 'privacy').toLowerCase().replace(/[\s_-]/g, '');
                const m = {public: 'public', friends: 'friends', friendsoffriends: 'friends_of_friends',
                    private: 'private', onlyme: 'private'}; return m[p] || ''; })(),
            include: true
        }));
        _csvStepPreview();
    };

    function _csvStepPreview() {
        setLabel('Step 3 of 3 — review & set privacy');
        const emails = S.mapped.filter(r => r.email).length;
        let h = '';
        // Apply-to-all privacy.
        const allOpts = PRIV_OPTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
        h += `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">`
           + `<span style="font-size:12.5px;font-weight:700;color:#374151;">Default privacy</span>`
           + `<select id="csvDefaultPriv" onchange="window._csvApplyAll(this.value)" style="width:auto;">${allOpts}</select>`
           + `<span style="font-size:11px;color:#9ca3af;">Sets every row; change any below.</span></div>`;
        // Email banner.
        if (emails) {
            h += `<div style="background:#ecfeff;border:1.5px solid #a5f3fc;border-radius:12px;padding:11px 13px;margin-bottom:12px;">`
               + `<div style="font-size:13px;font-weight:800;color:#0e7490;margin-bottom:6px;display:inline-flex;align-items:center;gap:6px;">${window.llI ? window.llI('mail') : ''} ${emails} email${emails !== 1 ? 's' : ''} found — invite them?</div>`
               + `<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;color:#155e75;cursor:pointer;margin-bottom:5px;"><input type="checkbox" id="csvInvEnabled" onchange="window._csvInvToggle()"> Send each a personal invite link</label>`
               + `<div id="csvInvSub" style="display:none;padding-left:22px;">`
               + `<label style="display:flex;align-items:center;gap:7px;font-size:12px;color:#155e75;cursor:pointer;margin-bottom:4px;"><input type="checkbox" id="csvInvFriendList" checked> File them into a friend list named “${esc(S.filename.replace(/\.csv$/i, '').slice(0, 40))}”</label>`
               + `<label style="display:flex;align-items:center;gap:7px;font-size:12px;color:#155e75;cursor:pointer;margin-bottom:6px;"><input type="checkbox" id="csvInvIncludes" checked> Let each person see their own place, even if it's friends-only</label>`
               + `<input type="text" id="csvInvNote" maxlength="300" placeholder="A note in the invite (optional)" style="margin-top:2px;"></div></div>`;
        }
        // Draft mode.
        h += `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">`
           + `<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;"><input type="checkbox" id="csvDraftEnabled" onchange="window._csvDraftToggle()"> Save these as drafts for review</label>`
           + `<span style="font-size:11px;color:#9ca3af;">(hidden until you publish)</span></div>`
           + `<div id="csvDraftSub" style="display:none;padding-left:16px;margin-bottom:12px;">`
           + `<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;"><span>Review by (optional):</span><input type="date" id="csvDraftUntil"></label></div>`;
        // Where these are (10-09): a venue name is only placed near it, so
        // "The Limelight" lands in Gainesville, not on another continent.
        // Optional — full street addresses are found anywhere.
        if (S.rows.some(r => /^will_geocode/.test(r.provenance || ''))) {
            h += `<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;margin-bottom:12px;">`
               + `<span style="font-weight:700;color:#374151;">Where are these places? <span style="font-weight:400;color:#9ca3af;">(optional: helps find venues by name)</span></span>`
               + `<input type="text" id="csvNear" maxlength="200" placeholder="e.g. Gainesville, FL" value="${esc(S.near || '')}"></label>`;
        }
        // Events (10-09): a series is one place with a date per row; RSVPs.
        if (S.mapped.some(r => r.event_date)) {
            h += `<div style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;margin-bottom:12px;">`
               + `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="csvGroupEvents"${S.groupEvents === false ? '' : ' checked'} onchange="window._csvRegroup()"> Combine rows with the same title and place into one place with several dates</label>`
               + `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="csvDefaultRsvp"${S.defaultRsvp ? ' checked' : ''}> Take RSVPs for these events <span style="color:#9ca3af;">(a row's own RSVP column wins)</span></label></div>`;
        }
        // Readers adding to the library (10-15): the note form's "Readers can
        // add to it" and "Approve what readers add first", for rows that don't say.
        h += `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;margin-bottom:12px;">`
           + `<span style="font-weight:700;color:#374151;">Readers can add to these</span>`
           + `<select id="csvMediaContrib">${[['anyone', 'Anyone'], ['friends', 'Friends'], ['locals', 'People here'], ['off', 'No one']]
                 .map(([v, l]) => `<option value="${v}"${(S.mediaContrib || 'anyone') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
           + `<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="csvMediaContribReview"${S.mediaContribReview === false ? '' : ' checked'}> Approve what readers add first</label></div>`;
        // Out of season (10-09): what a Season column does the rest of the year.
        if (S.mapped.some(r => r.season)) {
            h += `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;margin-bottom:12px;">`
               + `<span style="font-weight:700;color:#374151;">Out of season</span>`
               + `<select id="csvSeasonOff"><option value="dim"${S.seasonOff !== 'hide' ? ' selected' : ''}>Dim it on the map</option>`
               + `<option value="hide"${S.seasonOff === 'hide' ? ' selected' : ''}>Hide it (only you see it)</option></select></div>`;
        }
        // Pins for rows that don't say their own colour or style (10-09).
        h += `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;margin-bottom:12px;">`
           + `<span style="font-weight:700;color:#374151;">Pins for these</span>`
           + `<select id="csvPinColor">${PIN_COLORS.map(([v, l]) => `<option value="${v}"${(S.pinColor || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
           + `<select id="csvPinStyle">${PIN_STYLES.map(([v, l]) => `<option value="${v}"${(S.pinStyle || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
           + `<span style="color:#9ca3af;">(a row's own Pin colour / Pin style wins)</span></div>`;
        // The list's name (10-10): a pasted sheet has no file name to borrow.
        h += `<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;margin-bottom:8px;">`
           + `<span style="font-weight:700;color:#374151;">List name</span>`
           + `<input type="text" id="csvListName" maxlength="120" value="${esc((S.filename || '').replace(/\.(csv|txt)$/i, ''))}"></label>`;
        // The list these land in can say what it is (10-08).
        h += `<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;margin-bottom:12px;">`
           + `<span style="font-weight:700;color:#374151;">List description <span style="font-weight:400;color:#9ca3af;">(optional)</span></span>`
           + `<textarea id="csvListDesc" rows="2" maxlength="2000" placeholder="What this list is — shown at the top of it">${esc(S.listDesc || '')}</textarea></label>`;
        // Rows.
        h += `<div style="font-size:11px;color:#9ca3af;display:grid;grid-template-columns:24px 1fr 128px;gap:8px;padding-bottom:2px;"><span></span><span>Place</span><span>Privacy</span></div>`;
        // Which rows will become one place (the server groups on where rows
        // land; here, on how they're written — close enough to show it).
        const series = {};
        {
            const first = {}, count = {};
            S.mapped.forEach((r, idx) => {
                if (!r.event_date) return;
                const t = (r.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                const where = (r.lat && r.lng) ? (r.lat + ',' + r.lng) : (r.address || r.venue || '').toLowerCase().trim();
                if (!t || !where) return;
                const k = t + '|' + where;
                if (first[k] === undefined) { first[k] = idx; count[k] = 1; }
                else { count[k]++; series[idx] = {lead: false, leadRow: S.mapped[first[k]].i}; }
                series[first[k]] = {lead: true, count: count[k]};
            });
            Object.keys(series).forEach(i => { if (series[i].lead && series[i].count < 2) delete series[i]; });
        }
        h += S.mapped.map((r, idx) => {
            const prov = S.rows[idx] ? S.rows[idx].provenance : '';
            const provChip = prov === 'coords' ? ((window.llI ? window.llI('find') : '') + ' coords')
                : prov === 'will_geocode:address' ? ((window.llI ? window.llI('search') : '') + ' address')
                : prov === 'will_geocode:venue' ? ((window.llI ? window.llI('search') : '') + ' venue')
                : ((window.llI ? window.llI('warn') : '') + ' no location');
            const title = esc(r.title || r.address || ('Row ' + (r.i + 1)));
            const dup = (S.rows[idx] && S.rows[idx].dups || [])[0];
            const dupChip = dup ? ` · <span style="color:#b45309;font-weight:700;" title="Within ${dup.distance_m} m">⚠️ near “${esc(dup.title.slice(0, 40))}”</span>` : '';
            const ser = series[idx];
            const evChip = (r.event_date ? ` · 📅 ${esc(r.event_date)}${r.start_time ? ' ' + esc(r.start_time) : ''}` : '')
                + (r.event_title ? ` · “${esc(r.event_title.slice(0, 30))}”` : '')
                + (r.recurrence ? ` · 🔁 ${esc(r.recurrence)}` : '')
                + (/^(y|yes|true|1|on|x|rsvp)$/i.test((r.rsvp || '').trim()) ? ' · ✋ RSVP' : '')
                + (r.capacity ? ` · ${esc(r.capacity)} spots` : '')
                + (r.ticket_price && !/^(free|0|\$?0(\.00)?)$/i.test(r.ticket_price.trim()) ? ` · 🎫 ${esc(r.ticket_price)}` : '')
                + (r.status ? ` · <span class="csv-status">${esc(r.status.slice(0, 30))}</span>` : '')
                + (r.publish_on ? ` · ⏰ ${esc(r.publish_on)}` : '')
                + (r.repeat_every ? ` · ↻ ${esc(r.repeat_every)}` : '')
                + (r.season ? ` · 🌗 ${esc(r.season)}` : '')
                + (r.archive_after ? ` · 🗄 ${esc(r.archive_after)}` : '')
                + (r.media_contrib ? ` · ➕ ${esc(r.media_contrib)}` : '')
                + (ser && ser.lead ? `<span class="csv-series"${S.groupEvents === false ? ' style="display:none"' : ''}> · 📅×${ser.count} one place</span>` : '')
                + (ser && !ser.lead ? `<span class="csv-series"${S.groupEvents === false ? ' style="display:none"' : ''}> · another date of row ${ser.leadRow + 1}</span>` : '')
                + (r.image ? ` · 🖼️ ${r.image.split(/[\s|;]+/).filter(Boolean).length}` : '')
                + (r.link ? ' · 🔗' : '') + (r.price ? ` · ${esc(r.price)}` : '')
                + ((r.marker_color || r.marker_style) ? ` · <span class="csv-pin" title="${esc((r.marker_color || '') + ' ' + (r.marker_style || ''))}"`
                   + ` style="display:inline-block;width:10px;height:10px;border-radius:50%;vertical-align:middle;background:${
                       /^#[0-9a-f]{3,6}$/i.test(r.marker_color || '') ? r.marker_color : (PIN_HEX[(r.marker_color || '').toLowerCase()] || '#9ca3af')};"></span>`
                   + (r.marker_style ? ' ' + esc(r.marker_style) : '') : '');
            const sel = PRIV_OPTS.map(([v, l]) => `<option value="${v}"${r.privacy === v ? ' selected' : ''}>${l}</option>`).join('');
            return `<div class="csv-prev-row"><input type="checkbox" ${r.include ? 'checked' : ''} onchange="window._csvRowInc(${idx}, this.checked)">`
                 + `<div style="min-width:0;"><div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${title}</div>`
                 + `<div style="font-size:10.5px;color:${prov === 'unplaceable' ? '#dc2626' : '#9ca3af'};">${provChip}${r.email ? ' · ✉️' : ''}${evChip}${dupChip}</div></div>`
                 + `<select onchange="window._csvRowPriv(${idx}, this.value)">${sel}</select></div>`;
        }).join('');
        body().innerHTML = h;
        const placeable = S.mapped.filter(r => r.include && (r.lat && r.lng || r.address)).length;
        foot().innerHTML = '<button class="csv-btn ghost" onclick="window._csvStepMappingBack()">Back</button>'
                         + `<button class="csv-btn primary" onclick="window._csvSubmit()">Import ${placeable} place${placeable !== 1 ? 's' : ''}</button>`;
    }
    window._csvStepMappingBack = _csvStepMapping;
    window._csvApplyAll = function (v) { S.mapped.forEach(r => r.privacy = v); _csvStepPreview(); };
    window._csvRowInc = function (i, on) { S.mapped[i].include = on; };
    window._csvRowPriv = function (i, v) { S.mapped[i].privacy = v; };
    window._csvInvToggle = function () {
        const on = document.getElementById('csvInvEnabled').checked;
        document.getElementById('csvInvSub').style.display = on ? 'block' : 'none';
    };
    // Not a redraw: that would lose what's typed on the page so far.
    window._csvRegroup = function () {
        const g = document.getElementById('csvGroupEvents');
        S.groupEvents = !!(g && g.checked);
        document.querySelectorAll('#csvBody .csv-series').forEach(el => { el.style.display = S.groupEvents ? '' : 'none'; });
    };
    window._csvDraftToggle = function () {
        const on = document.getElementById('csvDraftEnabled').checked;
        document.getElementById('csvDraftSub').style.display = on ? 'block' : 'none';
    };

    window._csvSubmit = async function () {
        const rows = S.mapped.filter(r => r.include);
        if (!rows.length) { showToast('Nothing selected to import'); return; }
        const invEnabled = document.getElementById('csvInvEnabled');
        const invites = (invEnabled && invEnabled.checked) ? {
            enabled: true,
            note: (document.getElementById('csvInvNote') || {}).value || '',
            file_friend_list: !!(document.getElementById('csvInvFriendList') || {}).checked,
            row_includes: !!(document.getElementById('csvInvIncludes') || {}).checked
        } : {enabled: false};
        const draftEnabled = document.getElementById('csvDraftEnabled');
        const draft = draftEnabled && draftEnabled.checked;
        const draft_until = draft ? ((document.getElementById('csvDraftUntil') || {}).value || '') : '';
        S.listDesc = ((document.getElementById('csvListDesc') || {}).value || '').trim();
        const _ln = ((document.getElementById('csvListName') || {}).value || '').trim();
        if (_ln) S.filename = _ln;
        S.near = ((document.getElementById('csvNear') || {}).value || '').trim();
        S.pinColor = (document.getElementById('csvPinColor') || {}).value || '';
        const _ge = document.getElementById('csvGroupEvents');
        if (_ge) S.groupEvents = _ge.checked;
        S.defaultRsvp = !!(document.getElementById('csvDefaultRsvp') || {}).checked;
        S.seasonOff = (document.getElementById('csvSeasonOff') || {}).value || 'dim';
        S.mediaContrib = (document.getElementById('csvMediaContrib') || {}).value || 'anyone';
        S.mediaContribReview = !!(document.getElementById('csvMediaContribReview') || {checked: true}).checked;
        S.pinStyle = (document.getElementById('csvPinStyle') || {}).value || '';
        setLabel('Importing…');
        body().innerHTML = '<div style="text-align:center;padding:34px;color:#0d9488;">'
                         + '<div style="font-size:26px;margin-bottom:8px;">🕘</div>'
                         + 'Importing — geocoding any addresses can take a moment…</div>';
        foot().innerHTML = '';
        try {
            const r = await fetch('/api/csv/import', {method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({name: S.filename, client_token: S.token, rows: rows,
                    default_privacy: (document.getElementById('csvDefaultPriv') || {}).value || 'private',
                    invites: invites, draft: draft, draft_until: draft_until,
                    list_description: S.listDesc, near: S.near || null,
                    default_marker_color: S.pinColor || null, default_marker_style: S.pinStyle || null,
                    group_events: S.groupEvents !== false, default_rsvp: !!S.defaultRsvp,
                    // "Publish on 6pm" means the importer's 6pm; JS getTimezoneOffset.
                    season_off: S.seasonOff || 'dim', tz: new Date().getTimezoneOffset(),
                    default_media_contrib: S.mediaContrib || 'anyone',
                    default_media_contrib_review: S.mediaContribReview !== false})});
            let d = await r.json();
            // A big import runs on in the background (10-09): wait for it here.
            if (r.status === 202 || d.status === 'running') {
                const mine = S;
                d = await _csvWaitFor(d.import_id, d.row_count || rows.length);
                if (S !== mine) return;              // the wizard was closed or restarted
            }
            if (!d || (!r.ok && r.status !== 202) || !d.success) {
                _csvStepPreview(); showToast((d && d.error) || 'Import failed'); return;
            }
            S.report = d;
            _csvStepReport();
        } catch (e) { _csvStepPreview(); showToast('Network error'); }
    };

    // Poll an import that is still running until its report is ready. Up to
    // 20 minutes; the import itself gives up well before that.
    async function _csvWaitFor(id, n) {
        const t0 = Date.now(), mine = S;
        while (S === mine && Date.now() - t0 < 20 * 60000) {
            const secs = Math.round((Date.now() - t0) / 1000);
            const msg = document.querySelector('#csvBody .csv-running');
            const text = `Importing ${n} row${n !== 1 ? 's' : ''}: looking up places and copying photos. `
                       + `This can take a few minutes; you can leave this open. (${secs}s)`;
            if (msg) msg.textContent = text;
            else body().innerHTML = '<div style="text-align:center;padding:34px;color:#0d9488;">'
                + '<div style="font-size:26px;margin-bottom:8px;">🕘</div><div class="csv-running">' + esc(text) + '</div></div>';
            await new Promise(res => setTimeout(res, 3000));
            try {
                const r = await fetch('/api/csv/import/' + id);
                if (!r.ok) continue;
                const d = await r.json();
                if (d.status !== 'running') return d;
            } catch (e) { /* a dropped poll: try again */ }
        }
        return S === mine ? {success: false, error: 'The import is still running. Its list will fill in; check My Lists shortly.'} : null;
    }

    function _csvStepReport() {
        const d = S.report;
        setLabel('Done');
        let h = `<div style="text-align:center;padding:6px 0 14px;">`
              + `<div style="font-size:30px;">✅</div>`
              + `<div style="font-size:16px;font-weight:800;margin-top:4px;">${d.created} place${d.created !== 1 ? 's' : ''} imported</div>`
              + (d.merged_rows ? `<div style="font-size:12px;color:#64748b;">${d.merged_rows} row${d.merged_rows !== 1 ? 's' : ''} added as more dates of a place</div>` : '')
              + (d.geocoded ? `<div style="font-size:12px;color:#64748b;">${d.geocoded} located from an address</div>` : '')
              + `</div>`;
        if (d.invites && (d.invites.sent || d.invites.skipped_cap)) {
            h += `<div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#115e59;margin-bottom:10px;">`
               + `✉️ ${d.invites.sent} invite${d.invites.sent !== 1 ? 's' : ''} sent`
               + (d.invites.skipped_cap ? ` · ${d.invites.skipped_cap} held by today's invite cap — resend from Friends → Invite tomorrow` : '')
               + `</div>`;
        }
        if (d.failures && d.failures.length) {
            const reason = {unplaceable: 'no location', geocode_failed: "address didn't resolve",
                too_vague: 'only matched a town, add the street address',
                needs_near: 'venue name only, add its town or fill in “Where are these places?”',
                far_from_hint: 'too far from “Where are these places?”',
                geocode_unavailable: 'lookup unavailable', geocode_budget: 'ran out of lookup time',
                bad_coords: 'bad coordinates', bad_date: "date couldn't be read",
                bad_time: "time couldn't be read", bad_price: "price isn't a number",
                bad_color: "pin colour isn't one we know", bad_style: "pin style isn't one we know",
                bad_rsvp: 'RSVP should be yes or no', bad_capacity: "capacity isn't a number",
                bad_repeats: 'Repeats can be weekly (with days) or monthly',
                bad_ticket_price: 'ticket price should be like $15, $10-25 or free',
                bad_archive: "archive date couldn't be read", bad_publish: "publish date couldn't be read",
                bad_reposts: 'Reposts can be weekly, monthly or yearly', bad_season: "season couldn't be read",
                bad_status: 'status should be a few words (an emoji first if you like)',
                bad_status_color: "status colour isn't one we know", bad_status_for: 'status can last up to a week',
                bad_readers_add: 'Readers can add should be anyone, friends, people here or no one',
                bad_approve: 'Approve additions should be yes or no'};
            h += `<div class="csv-warn">${d.failures.length} row${d.failures.length !== 1 ? 's' : ''} skipped: `
               + d.failures.slice(0, 6).map(f => `row ${f.row + 1} (${reason[f.reason] || f.reason})`).join(', ')
               + (d.failures.length > 6 ? '…' : '') + '</div>';
        }
        // Possible duplicates: imported anyway (a warning, never a block), with
        // a link to look at the other note.
        // Photos or links that couldn't be added: the place is on the map anyway.
        const itemRows = (d.created_rows || []).filter(r => r.item_failed);
        if (itemRows.length) {
            const why = {image_failed: "photo couldn't be copied", blocked_url: 'not a public link',
                image_limit: 'photo limit for this hour', item_budget: 'ran out of time for photos'};
            h += `<div class="csv-warn">${itemRows.length} place${itemRows.length !== 1 ? 's' : ''} saved without a photo or link: `
               + itemRows.slice(0, 6).map(r => `row ${r.row + 1} (${why[r.item_failed] || r.item_failed})`).join(', ')
               + (itemRows.length > 6 ? '…' : '') + '</div>';
        }
        const dupRows = (d.created_rows || []).filter(r => r.dups && r.dups.length);
        if (dupRows.length) {
            h += `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;margin-top:10px;font-size:12.5px;color:#92400e;">`
               + `<div style="font-weight:700;margin-bottom:6px;">⚠️ ${dupRows.length} may already be on the map</div>`
               + dupRows.slice(0, 8).map(r => `<div>Row ${r.row + 1} looks like <a href="/note/${r.dups[0].note_id}" target="_blank" rel="noopener" style="color:#b45309;font-weight:700;">“${esc(r.dups[0].title.slice(0, 50))}”</a>, ${r.dups[0].distance_m} m away</div>`).join('')
               + (dupRows.length > 8 ? '<div>…</div>' : '') + `</div>`;
        }
        if (d.draft_count && d.created_rows) {
            h += `<div style="background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;padding:12px;margin-top:10px;">`
               + `<div style="font-size:12.5px;font-weight:700;color:#92400e;margin-bottom:8px;">📝 ${d.draft_count} note${d.draft_count !== 1 ? 's' : ''} saved as drafts — publish them below</div>`
               + `<div style="display:flex;flex-direction:column;gap:6px;">`;
            for (const r of d.created_rows) {
                if (r.is_draft) {
                    h += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;background:white;border-radius:6px;font-size:12px;">`
                       + `<span>Row ${r.row + 1}</span>`
                       + `<div style="display:flex;gap:6px;">`
                       + `<button class="csv-btn ghost" style="font-size:11px;padding:4px 8px;" onclick="window._csvPublishNow(${r.note_id})">Publish now</button>`
                       + `<button class="csv-btn ghost" style="font-size:11px;padding:4px 8px;color:#dc2626;" onclick="window._csvDiscardDraft(${r.note_id})">Discard</button>`
                       + `</div></div>`;
                }
            }
            h += `</div></div>`;
        }
        body().innerHTML = h;
        foot().innerHTML = `<button class="csv-btn ghost" onclick="window._csvUndo(${d.import_id}, ${d.created})">Undo import</button>`
                         + '<button class="csv-btn primary" onclick="window._csvClose()">Done</button>';
    }

    window._csvPublishNow = async function (noteId) {
        try {
            const r = await fetch('/edit_note', {method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({id: noteId, publish_at: 'now'})});
            const d = await r.json();
            if (!r.ok || !d.success) { showToast(d.error || 'Could not publish'); return; }
            showToast('✅ Note published');
            _csvStepReport();
        } catch (e) { showToast('Network error'); }
    };
    window._csvDiscardDraft = async function (noteId) {
        if (!confirm('Discard this draft? This cannot be undone.')) return;
        try {
            const r = await fetch('/api/note/' + noteId + '/delete', {method: 'DELETE'});
            const d = await r.json();
            if (!r.ok || !d.success) { showToast(d.error || 'Could not discard'); return; }
            showToast('🗑️ Draft discarded');
            _csvStepReport();
        } catch (e) { showToast('Network error'); }
    };
    window._csvUndo = async function (importId, n) {
        if (!confirm(`Delete all ${n} notes from this import? This includes any you have since edited. The list goes too if it holds nothing else.`)) return;
        try {
            const r = await fetch('/api/csv/import/' + importId, {method: 'DELETE'});
            const d = await r.json();
            if (!r.ok || !d.success) { showToast(d.error || 'Could not undo'); return; }
            if (S) S.report = null;   // so _csvClose doesn't re-load pins for a deleted import
            showToast(`↩️ Import undone — ${d.deleted} note${d.deleted !== 1 ? 's' : ''} removed`);
            window._csvClose();
            if (typeof loadNotes === 'function') loadNotes(true);
        } catch (e) { showToast('Network error'); }
    };
})();
