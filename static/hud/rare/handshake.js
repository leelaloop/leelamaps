// ── Handshakes: the in-person meeting web ────────────────────────────────────
// One symmetric screen: show your code, or read theirs. Both sides end up in the
// same place, so there is no "who starts" negotiation while standing together.
window._openHandshakePanel = async function(prefillToken) {
    const esc = window._escHtml || (s => s);
    const I = (n) => (window.llI ? window.llI(n) : '');
    let dlg = document.getElementById('handshakePanel');
    if (dlg) dlg.remove();
    dlg = document.createElement('dialog');
    dlg.id = 'handshakePanel';
    dlg.className = 'hs-panel';
    dlg.innerHTML = `
        <div class="hs-head">
            <span class="ll-head">${I('handshake')} Handshakes</span>
            <button type="button" class="ll-x" onclick="this.closest('dialog').close()" aria-label="Close">${I('close')}</button>
        </div>
        <div class="hs-lede">Meeting someone from LeelaMaps in person? Shake on it.</div>
        <div id="_hsBody" class="hs-body ll-scroll">
            <div class="hs-muted" style="text-align:center;padding:24px;">Loading…</div>
        </div>`;
    document.body.appendChild(dlg);
    dlg.showModal();
    dlg.addEventListener('close', () => { window._hsStopScan(); dlg.remove(); });

    const load = async () => {
        const body = document.getElementById('_hsBody');
        if (!body) return;
        let d = null;
        try { d = await (await fetch('/api/handshake/mine')).json(); } catch (e) {}
        if (!d) { body.innerHTML = '<div class="hs-err">Could not load — try again.</div>'; return; }
        const s = d.summary || {people: 0};
        const when = iso => { if (!iso) return ''; const t = new Date(iso); return t.toLocaleDateString(window._llLocale || [], {month: 'short', day: 'numeric'}); };
        const rows = (d.handshakes || []).map(h => `
            <div class="hs-row">
                ${h.avatar_url ? `<img class="hs-av" src="${esc(h.avatar_url)}" alt="">`
                               : `<div class="hs-av-ph">${esc((h.username || '?')[0].toUpperCase())}</div>`}
                <div class="hs-row-main">
                    <div class="hs-row-name">@${esc(h.username)}${h.method === 'delivery' ? ' <span class="hs-muted">· delivery</span>' : ''}</div>
                    <div class="hs-row-meta">${when(h.when)}${h.counted ? '' : ' · location unconfirmed'}${h.disputed ? ' · disputed' : ''}</div>
                </div>
                ${h.disputed ? '' : `<button type="button" class="hs-notme" onclick="window._hsDispute(${h.id})">not me</button>`}
            </div>`).join('');

        const verified = s.badge
            ? ` · ${I('user')} Verified in person`
            : '';
        body.innerHTML = `
            <div class="hs-stat">
                <div class="hs-stat-n">${s.people}</div>
                <div class="hs-stat-l">${s.people === 1 ? 'person' : 'people'} met in person${verified}</div>
            </div>
            <div id="_hsMine" class="hs-codewell">
                <button type="button" class="hs-cta" onclick="window._hsShowCode()">${I('handshake')} Show my code</button>
                <div class="hs-hint">They scan it, or type the digits</div>
            </div>
            <div class="hs-or"><span>OR</span></div>
            <div class="hs-enter">
                <input id="_hsCodeIn" inputmode="numeric" maxlength="6" placeholder="Their 6-digit code" class="hs-input">
                <button type="button" class="hs-go" onclick="window._hsRedeem()">Go</button>
            </div>
            <button type="button" class="hs-scan" onclick="window._hsStartScan()">${I('photo')} Scan their code</button>
            <video id="_hsVideo" playsinline muted class="hs-video"></video>
            <div id="_hsMsg" class="hs-msg" hidden></div>
            ${rows ? `<div class="hs-hist-lab">History</div>${rows}`
                   : `<div class="hs-empty">No handshakes yet.<br>Show this code next time you're with someone from LeelaMaps.</div>`}`;
        if (prefillToken) { window._hsRedeem(prefillToken); prefillToken = null; }
    };
    window._hsReload = load;
    load();
};

window._hsSay = function(msg, ok) {
    const el = document.getElementById('_hsMsg');
    if (!el) { showToast(msg.replace(/<[^>]+>/g, '')); return; }
    el.hidden = false;
    el.classList.toggle('ok', !!ok);
    el.classList.toggle('bad', !ok);
    el.innerHTML = msg;
};

window._hsShowCode = async function() {
    const box = document.getElementById('_hsMine');
    try {
        const r = await fetch('/api/handshake/token', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
        const d = await r.json();
        if (!d.success) {
            box.innerHTML = `<div class="hs-err">${(window._escHtml || (s=>s))(d.error || 'Could not create a code')}</div>`;
            return;
        }
        const qr = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=' + encodeURIComponent(d.url);
        box.innerHTML = `<img class="hs-qr" src="${qr}" alt="">
            <div class="hs-digits">${d.code}</div>
            <div id="_hsTtl" class="hs-hint"></div>`;
        let left = d.expires_in;
        const tick = () => {
            const el = document.getElementById('_hsTtl');
            if (!el) return;
            if (left <= 0) { el.textContent = 'Expired — tap to make a new one'; el.parentElement.onclick = window._hsShowCode; return; }
            el.textContent = `Valid for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
            left -= 1;
            setTimeout(tick, 1000);
        };
        tick();
    } catch (e) { showToast('Network error'); }
};

window._hsRedeem = async function(tokenOverride) {
    const token = tokenOverride || (document.getElementById('_hsCodeIn') || {}).value || '';
    if (!String(token).trim()) return;
    try {
        const r = await fetch('/api/handshake/resolve', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({token})});
        const d = await r.json();
        if (!d.success) { window._hsSay(d.error || 'That code is not valid', false); return; }
        const esc = window._escHtml || (s => s);
        const I = (n) => (window.llI ? window.llI(n) : '');
        window._hsSay(`Shake hands with <b>@${esc(d.other.username)}</b>?
            <button type="button" class="hs-confirm" onclick="window._hsConfirm('${esc(d.token)}')">${I('handshake')} Confirm</button>`, true);
    } catch (e) { window._hsSay('Network error', false); }
};

window._hsConfirm = async function(token) {
    try {
        const r = await fetch('/api/handshake/complete', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({token})});
        const d = await r.json();
        if (!d.success) { window._hsSay(d.error || 'Could not complete', false); return; }
        window._hsStopScan();
        const esc = window._escHtml || (s => s);
        const I = (n) => (window.llI ? window.llI(n) : '');
        window._hsSay(d.already
            ? I('handshake') + ' You already shook hands recently'
            : I('handshake') + ` Shaken with @${esc(d.other.username)}`
              + (d.counted ? '' : '<br><span class="hs-hint">Recorded, but we could not confirm you were in the same place, so it does not count toward your total.</span>'), true);
        window._hsReload && setTimeout(window._hsReload, 1200);
    } catch (e) { window._hsSay('Network error', false); }
};

window._hsDispute = async function(hid) {
    if (!confirm('Mark this as someone you never actually met? It will stop counting for both of you.')) return;
    try {
        await fetch(`/api/handshake/${hid}/dispute`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
        window._hsReload && window._hsReload();
    } catch (e) { showToast('Network error'); }
};

// In-app scanner. BarcodeDetector where it exists (Chrome/Android); elsewhere the
// code box is the path, which is why the digits are always shown beside the QR.
window._hsScanStream = null;
window._hsStartScan = async function() {
    const vid = document.getElementById('_hsVideo');
    if (!vid) return;
    if (!('BarcodeDetector' in window)) {
        window._hsSay('This browser cannot scan — type their 6 digits instead.', false);
        return;
    }
    try {
        window._hsScanStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}});
        vid.srcObject = window._hsScanStream;
        vid.style.display = 'block';
        await vid.play();
        const det = new window.BarcodeDetector({formats: ['qr_code']});
        const tick = async () => {
            if (!window._hsScanStream) return;
            try {
                const codes = await det.detect(vid);
                const hit = (codes || []).map(c => c.rawValue).find(v => v && v.includes('/hs/'));
                if (hit) { window._hsStopScan(); window._hsRedeem(hit.split('/hs/')[1].split(/[?#]/)[0]); return; }
            } catch (e) {}
            setTimeout(tick, 400);
        };
        tick();
    } catch (e) { window._hsSay('Could not open the camera — type their 6 digits instead.', false); }
};
window._hsStopScan = function() {
    const vid = document.getElementById('_hsVideo');
    if (window._hsScanStream) { window._hsScanStream.getTracks().forEach(t => t.stop()); window._hsScanStream = null; }
    if (vid) { vid.style.display = 'none'; vid.srcObject = null; }
};
