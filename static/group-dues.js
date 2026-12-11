/* Group dues — paid membership (owner, 10-09).
 *
 * "let's talk about adding subscriptions to groups, whether some of that goes
 * to the group pool"
 *
 * A group can ask its members for dues, weekly, monthly or yearly, at a price
 * or on a sliding scale. Joining such a group is paying; the payment is split
 * between the group's treasury and one payee. Admins comp people, set one
 * person's amount, and choose whether a price change reaches people already
 * paying (who are told first). The LeelaMaps fee and card processing are on
 * their own line, never hidden in the price.
 *
 *   llGroupDues.load(groupId, host, group)   the dues card on a group's page
 *   llGroupDues.openSheet(groupId, opts)     pay (and so join, or come back);
 *                                            opts.invite_token for a link
 *   llGroupDues.openSettings(groupId)        admins: prices, split, payee
 *
 * Server: GET /api/groups/<gid>/dues, …/dues/quote, POST …/dues/policy,
 * …/dues/subscribe, …/dues/confirm, …/dues/me, …/dues/member/<uid>.
 * Paying is refused inside the apps (the server says so too); cancelling is not.
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function toast(m) { if (window.showToast) window.showToast(m); }
    function money(c) { return '$' + ((c || 0) / 100).toFixed(2); }
    function day(iso) {
        if (!iso) return '';
        var d = new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z');
        return d.toLocaleDateString(window._llLocale || [], {month: 'short', day: 'numeric'});
    }
    var PER = {week: 'week', month: 'month', year: 'year'};
    var EVERY = {week: 'weekly', month: 'monthly', year: 'yearly'};
    function jget(url) {
        return fetch(url).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) { d._ok = r.ok; d._status = r.status; return d; });
        });
    }
    function jpost(url, body) {
        return fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'},
                           body: JSON.stringify(body || {})})
            .then(function (r) {
                return r.json().catch(function () { return {}; }).then(function (d) { d._ok = r.ok; d._status = r.status; return d; });
            });
    }
    function optLabel(o) {
        return o.sliding
            ? money(o.min_cents) + '–' + money(o.max_cents) + ' a ' + PER[o.period] + ' (you choose)'
            : money(o.amount_cents) + ' a ' + PER[o.period];
    }
    function splitSentence(d) {
        var t = d.treasury_bps == null ? 10000 : d.treasury_bps;
        if (t >= 10000) return 'All of it goes to the group’s treasury.';
        var who = d.payee ? '@' + esc(d.payee.username) : 'the group’s payee';
        if (t <= 0) return 'All of it goes to ' + who + '.';
        return (t / 100) + '% goes to the group’s treasury, ' + ((10000 - t) / 100) + '% to ' + who + '.';
    }

    var CSS = ''
        + '.gd{margin:0 0 16px;padding:12px 14px;border-radius:12px;background:#eef2ff;border:1.5px solid #c7d2fe;color:#312e81;}'
        + 'body.dark .gd{background:#1e1b4b;border-color:#3730a3;color:#c7d2fe;}'
        + '.gd-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#4338ca;}'
        + 'body.dark .gd-lbl{color:#a5b4fc;}'
        + '.gd-price{font-size:15px;font-weight:800;margin:2px 0;}'
        + '.gd-p{font-size:12px;line-height:1.5;margin:4px 0;}'
        + '.gd-warn{color:#b45309;font-weight:600;}'
        + 'body.dark .gd-warn{color:#fbbf24;}'
        + '.gd-hint{font-size:10.5px;opacity:.75;line-height:1.45;margin-top:6px;}'
        + '.gd-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}'
        + '.gd-btn{border:none;border-radius:9px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;background:#4f46e5;color:#fff;min-height:0!important;min-width:0!important;}'
        + '.gd-btn.ghost{background:#e0e7ff;color:#3730a3;}'
        + 'body.dark .gd-btn.ghost{background:#312e81;color:#e0e7ff;}'
        + '.gd-btn.danger{background:transparent;color:#dc2626;border:1px solid #fecaca;}'
        + '.gd-btn[disabled]{opacity:.55;cursor:default;}'
        + '.gd-roster{margin-top:10px;border-top:1px solid rgba(99,102,241,.2);padding-top:6px;}'
        + '.gd-row{display:flex;align-items:center;gap:6px;font-size:12px;padding:4px 0;flex-wrap:wrap;}'
        + '.gd-row .gd-name{flex:1;min-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.gd-chip{font-size:10.5px;font-weight:700;border-radius:10px;padding:1px 7px;background:#e0e7ff;color:#3730a3;}'
        + '.gd-chip.free{background:#dcfce7;color:#166534;}'
        + '.gd-chip.due{background:#fef3c7;color:#92400e;}'
        + '.gd-chip.off{background:#f3f4f6;color:#6b7280;}'
        + 'body.dark .gd-chip{background:#312e81;color:#e0e7ff;}'
        + 'body.dark .gd-chip.free{background:#14532d;color:#bbf7d0;}'
        + 'body.dark .gd-chip.due{background:#78350f;color:#fde68a;}'
        + 'body.dark .gd-chip.off{background:#334155;color:#cbd5e1;}'
        + '.gd-mini{border:1px solid rgba(99,102,241,.35);background:transparent;color:inherit;border-radius:7px;padding:2px 7px;font-size:11px;cursor:pointer;min-height:0!important;min-width:0!important;}'
        + '.gd-in{width:84px;padding:3px 6px;border:1.5px solid #c7d2fe;border-radius:7px;font-size:12px;}'
        + 'body.dark .gd-in{background:#1a1f2e;border-color:#3730a3;color:#e5e7eb;}'
        // the dialogs
        + '.gd-dlg{width:92%;max-width:420px;max-height:calc(100dvh - 48px);border:none;border-radius:18px;padding:0;box-shadow:0 12px 48px rgba(0,0,0,.28);overflow:hidden;background:var(--ll-panel,#fff);color:var(--ll-paper,#111827);}'
        + '.gd-dlg[open]{display:flex;flex-direction:column;}'
        + 'body.dark .gd-dlg{background:#111827;color:#e5e7eb;}'
        + '.gd-dh{background:#4338ca;padding:15px 18px;display:flex;align-items:center;justify-content:space-between;color:#fff;flex-shrink:0;}'
        + '.gd-dh b{font-size:15px;font-weight:800;}'
        + '.gd-dh small{display:block;font-size:11px;opacity:.85;margin-top:1px;}'
        + '.gd-db{padding:6px 18px 18px;overflow-y:auto;}'
        + '.gd-opt{display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border:1.5px solid #e5e7eb;border-radius:10px;margin:6px 0;cursor:pointer;font-size:13px;}'
        + '.gd-opt.on{border-color:#6366f1;background:rgba(99,102,241,.07);}'
        + 'body.dark .gd-opt{border-color:#334155;}'
        + '.gd-total{margin:10px 0 4px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,.08);font-size:12.5px;line-height:1.55;}'
        + '.gd-total b{font-size:14px;}'
        + '.gd-err{color:#dc2626;font-size:12px;margin-top:8px;min-height:1em;}'
        + '.gd-pay{width:100%;margin-top:12px;border:none;border-radius:10px;padding:11px;background:#4f46e5;color:#fff;font-size:14px;font-weight:700;cursor:pointer;}'
        + '.gd-pay[disabled]{opacity:.55;cursor:default;}'
        + '.gd-optrow{display:grid;grid-template-columns:auto 1fr;gap:6px 8px;align-items:center;padding:8px 0;border-bottom:1px solid #f3f4f6;font-size:13px;}'
        + 'body.dark .gd-optrow{border-bottom-color:#334155;}'
        + '.gd-optrow .gd-sub{grid-column:2;display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px;}';
    function ensureCss() {
        if (document.getElementById('gdCss')) return;
        var st = document.createElement('style');
        st.id = 'gdCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }
    function dialog(id, title, sub) {
        ensureCss();
        var dlg = document.getElementById(id);
        if (!dlg) {
            dlg = document.createElement('dialog');
            dlg.id = id;
            // loops-dlg: undoes the phone rule's !important 15px padding on top
            // of 95% width, which made every dialog wider than the screen.
            dlg.className = 'gd-dlg loops-dlg';
            document.body.appendChild(dlg);
        }
        dlg.innerHTML = '<div class="gd-dh"><div><b>' + esc(title) + '</b>'
            + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>'
            + '<button class="ll-x" type="button" data-close aria-label="Close"><i class="ll-i ll-i-close" aria-hidden="true"></i></button></div>'
            + '<div class="gd-db"></div>';
        dlg.querySelector('[data-close]').onclick = function () { dlg.close(); };
        // A later showModal() sits above the group page's own modal dialog.
        if (!dlg.open) dlg.showModal();
        return dlg.querySelector('.gd-db');
    }

    // ── the card on the group page ─────────────────────────────────────────
    var _host = {};
    function load(gid, host, group) {
        if (!host) return Promise.resolve();
        ensureCss();
        _host[gid] = host;
        return jget('/api/groups/' + gid + '/dues').then(function (d) {
            if (!d._ok) { host.innerHTML = ''; return; }
            render(gid, host, d, group);
        }).catch(function () { host.innerHTML = ''; });
    }
    function reload(gid) {
        var h = _host[gid];
        if (h && document.body.contains(h)) load(gid, h);
    }

    function render(gid, host, d, group) {
        if (!d.enabled) {
            host.innerHTML = d.is_admin
                ? '<div class="gd"><div class="gd-lbl">💳 Membership dues</div>'
                  + '<div class="gd-p">This group is free to join. You can ask members for dues '
                  + '(weekly, monthly or yearly) and put some or all of it in the treasury.</div>'
                  + '<div class="gd-acts"><button type="button" class="gd-btn ghost" data-act="settings">Set up dues</button></div></div>'
                : '';
            wire(gid, host, d);
            return;
        }
        var me = d.me, ms = d.member_status;
        var prices = (d.options || []).map(optLabel).join(' · ');
        var mine = '';
        var acts = [];
        if (d.free && ms === 'active') {
            mine = '<div class="gd-p">You’re a free member — no dues for you.</div>';
        } else if (me && me.status === 'active' && ms === 'active') {
            var q = me.quote || {};
            mine = '<div class="gd-p">You pay <b>' + money(me.amount_cents) + '</b> a ' + PER[me.period]
                + (q.extra_cents ? ' (+' + money(q.extra_cents) + ' LeelaMaps &amp; card processing)' : '') + '.</div>';
            if (me.cancel_at_period_end) {
                mine += '<div class="gd-p">Cancelled — you’re a member until <b>' + day(me.next_charge_at) + '</b>.</div>';
                acts.push('<button type="button" class="gd-btn ghost" data-act="resume">Keep my membership</button>');
            } else {
                mine += '<div class="gd-p">Next payment <b>' + day(me.next_charge_at) + '</b>.</div>';
                if (me.pending_amount_cents != null) {
                    mine += '<div class="gd-p">From <b>' + day(me.pending_effective_at) + '</b>: '
                        + money(me.pending_amount_cents) + ' a ' + PER[me.period] + '.</div>';
                }
                var opt = (d.options || []).filter(function (o) { return o.id === me.option_id; })[0];
                if (opt && opt.sliding && me.amount_source !== 'override') {
                    acts.push('<button type="button" class="gd-btn ghost" data-act="amount">Change amount</button>');
                }
                acts.push('<button type="button" class="gd-btn ghost" data-act="card">Change card</button>');
                acts.push('<button type="button" class="gd-btn danger" data-act="cancel">Cancel dues</button>');
            }
        } else if (me && me.status === 'past_due') {
            mine = '<div class="gd-p gd-warn">Your last payment didn’t go through'
                + (me.last_error ? ': ' + esc(me.last_error) : '') + '. You’re still a member while we retry.</div>';
            acts.push('<button type="button" class="gd-btn" data-act="pay">Pay now</button>');
            acts.push('<button type="button" class="gd-btn danger" data-act="cancel">Cancel dues</button>');
        } else if (me && me.status === 'awaiting' && ms === 'active') {
            mine = '<div class="gd-p gd-warn">Start your dues by <b>' + day(me.deadline_at) + '</b> to stay a member.</div>';
            acts.push('<button type="button" class="gd-btn" data-act="pay">Start dues</button>');
        } else if (ms === 'lapsed') {
            mine = '<div class="gd-p gd-warn">Your membership is paused. Pay your dues to come back.</div>';
            acts.push('<button type="button" class="gd-btn" data-act="pay">Pay &amp; come back</button>');
        } else if (ms === 'invited' && !d.free) {
            mine = '<div class="gd-p">You’re invited. Joining means paying the dues.</div>';
            acts.push('<button type="button" class="gd-btn" data-act="pay">Pay &amp; join</button>');
        } else if (!ms && (group ? group.privacy === 'public' : true)) {
            acts.push('<button type="button" class="gd-btn" data-act="pay">Pay &amp; join</button>');
        }
        if (d.is_admin) acts.push('<button type="button" class="gd-btn ghost" data-act="settings">⚙️ Dues settings</button>');
        if (!d.can_pay) {
            // In the apps: nothing that takes money. Cancel stays — that is
            // never a payment, and nobody should be stuck paying.
            var hadPay = acts.some(function (a) { return /data-act="pay"/.test(a); });
            acts = acts.filter(function (a) { return /data-act="(cancel|resume|settings)"/.test(a); });
            if (hadPay) mine += '<div class="gd-hint">Paying dues isn’t available in the app.</div>';
        }
        host.innerHTML = '<div class="gd">'
            + '<div class="gd-lbl">💳 Membership dues</div>'
            + '<div class="gd-price">' + esc(prices) + '</div>'
            + mine
            + (acts.length ? '<div class="gd-acts">' + acts.join('') + '</div>' : '')
            + '<div class="gd-hint">' + splitSentence(d) + ' Renews until cancelled; cancel any time. '
            + 'LeelaMaps fee (' + esc(d.fee_label || '') + ') and card processing are added on top.</div>'
            + (d.is_admin ? roster(d) : '')
            + '</div>';
        wire(gid, host, d);
    }

    function chip(m) {
        var s = m.dues ? m.dues.status : null;
        if (m.member_status === 'invited') return '<span class="gd-chip off">' + (s === 'comped' ? 'invited · free' : 'invited') + '</span>';
        if (m.member_status === 'lapsed') return '<span class="gd-chip due">paused</span>';
        if (s === 'comped') return '<span class="gd-chip free">free</span>';
        if (s === 'active') return '<span class="gd-chip">' + money(m.dues.amount_cents) + '/' + PER[m.dues.period]
            + (m.dues.amount_source === 'override' ? ' · set' : '') + (m.dues.cancel_at_period_end ? ' · ending' : '') + '</span>';
        if (s === 'past_due') return '<span class="gd-chip due">past due</span>';
        if (s === 'awaiting') return '<span class="gd-chip due">due by ' + day(m.dues.deadline_at) + '</span>';
        return '<span class="gd-chip off">not paying</span>';
    }
    function roster(d) {
        var rows = (d.members || []).map(function (m) {
            var s = m.dues ? m.dues.status : null;
            var btns = '';
            if (s === 'comped') btns += '<button type="button" class="gd-mini" data-uid="' + m.user_id + '" data-mact="uncomp">Ask for dues</button>';
            else btns += '<button type="button" class="gd-mini" data-uid="' + m.user_id + '" data-mact="comp">Make free</button>';
            if (s !== 'comped') btns += '<button type="button" class="gd-mini" data-uid="' + m.user_id + '" data-mact="amount">Set amount</button>';
            if (m.dues && m.dues.amount_source === 'override') btns += '<button type="button" class="gd-mini" data-uid="' + m.user_id + '" data-mact="clear">Group price</button>';
            if (m.paid_count) btns += '<button type="button" class="gd-mini" data-uid="' + m.user_id + '" data-name="' + esc(m.username) + '" data-mact="refund">Refund…</button>';
            return '<div class="gd-row" data-row="' + m.user_id + '"><span class="gd-name">@' + esc(m.username) + '</span>'
                + chip(m) + btns + '</div>';
        }).join('');
        return '<div class="gd-roster"><div class="gd-lbl">Members’ dues (admins only)</div>' + rows + '</div>';
    }

    function wire(gid, host, d) {
        host.querySelectorAll('[data-act]').forEach(function (b) {
            b.onclick = function () {
                var a = b.getAttribute('data-act');
                if (a === 'settings') openSettings(gid);
                else if (a === 'pay') openSheet(gid);
                else if (a === 'cancel') cancel(gid, d);
                else if (a === 'resume') me(gid, {action: 'resume'});
                else if (a === 'card') changeCard(gid);
                else if (a === 'amount') changeAmount(gid, d, b);
            };
        });
        host.querySelectorAll('[data-mact]').forEach(function (b) {
            b.onclick = function () { memberAction(gid, +b.getAttribute('data-uid'), b.getAttribute('data-mact'), b, d); };
        });
    }

    function me(gid, body) {
        return jpost('/api/groups/' + gid + '/dues/me', body).then(function (r) {
            toast(r._ok ? (r.message || 'Done') : (r.error || 'Could not change your dues'));
            if (r._ok) reload(gid);
            return r;
        });
    }
    function cancel(gid, d) {
        var m = d.me || {};
        var when = m.status === 'active' ? ' You stay a member until ' + day(m.next_charge_at) + '.' : ' Your membership pauses now.';
        if (!confirm('Cancel your dues?' + when + ' Nothing already paid is refunded.')) return;
        me(gid, {action: 'cancel'});
    }
    function cards() {
        return jget('/api/payment_cards').then(function (d) { return d.cards || []; }).catch(function () { return []; });
    }
    function cardLabel(c) { return (c.card_brand || 'Card') + ' ••••' + (c.card_last4 || ''); }
    function changeCard(gid) {
        cards().then(function (cs) {
            if (!cs.length) { toast('Add a card in LeelaPay first'); if (window._openLeelayPanel) window._openLeelayPanel(); return; }
            var body = dialog('gdCardDlg', 'Card for your dues');
            body.innerHTML = cs.map(function (c) {
                return '<label class="gd-opt"><input type="radio" name="gdcard" value="' + c.id + '"' + (c.is_default ? ' checked' : '') + '> '
                    + esc(cardLabel(c)) + '</label>';
            }).join('') + '<button type="button" class="gd-pay">Use this card</button>';
            body.querySelector('.gd-pay').onclick = function () {
                var sel = body.querySelector('input[name=gdcard]:checked');
                if (!sel) return;
                me(gid, {action: 'change_card', card_id: +sel.value}).then(function (r) {
                    if (r._ok) document.getElementById('gdCardDlg').close();
                });
            };
        });
    }
    function changeAmount(gid, d, btn) {
        var m = d.me || {};
        var opt = (d.options || []).filter(function (o) { return o.id === m.option_id; })[0];
        if (!opt) return;
        var body = dialog('gdAmtDlg', 'Your amount', 'Pay what you can, ' + money(opt.min_cents) + '–' + money(opt.max_cents));
        body.innerHTML = '<div class="pr-row"><span>Each ' + PER[opt.period] + '</span>'
            + '<input class="pr-num" id="gdAmtIn" type="number" inputmode="decimal" step="0.01" min="' + (opt.min_cents / 100)
            + '" max="' + (opt.max_cents / 100) + '" value="' + (m.amount_cents / 100).toFixed(2) + '"></div>'
            + '<div class="pr-note">Starts with your next payment, on ' + day(m.next_charge_at) + '.</div>'
            + '<button type="button" class="gd-pay">Save</button>';
        body.querySelector('.gd-pay').onclick = function () {
            var v = Math.round(parseFloat(document.getElementById('gdAmtIn').value) * 100);
            me(gid, {action: 'change_amount', amount_cents: v}).then(function (r) {
                if (r._ok) document.getElementById('gdAmtDlg').close();
            });
        };
    }

    function memberAction(gid, uid, act, btn, d) {
        if (act === 'refund') { openRefund(gid, uid, btn.getAttribute('data-name') || ''); return; }
        var row = btn.closest('.gd-row');
        if (act === 'amount') {
            if (row.querySelector('.gd-in')) return;
            var span = document.createElement('span');
            span.innerHTML = '$<input class="gd-in" type="number" step="0.01" min="1" inputmode="decimal" placeholder="amount"> '
                + '<button type="button" class="gd-mini">Save</button>';
            row.appendChild(span);
            span.querySelector('.gd-in').focus();
            span.querySelector('button').onclick = function () {
                post({action: 'set_amount', amount: span.querySelector('.gd-in').value});
            };
            return;
        }
        if (act === 'uncomp' && !confirm('Ask them to start paying dues? They get ' + 14
                + ' days, and are told now.')) return;
        post({action: act === 'clear' ? 'clear_override' : act});
        function post(body) {
            btn.disabled = true;
            jpost('/api/groups/' + gid + '/dues/member/' + uid, body).then(function (r) {
                btn.disabled = false;
                if (!r._ok) { toast(r.error || 'Could not change their dues'); return; }
                toast('✓ Saved');
                reload(gid);
            });
        }
    }

    // ── admins: refunding the payments they pick (owner, 10-15) ─────────────
    // Each picked payment goes back in full — everything the member paid for
    // it. The treasury gives back its share; the payee's share follows the
    // payout. Whether the membership ends too is the admin's call each time.
    function openRefund(gid, uid, name) {
        var body = dialog('gdRefundDlg', 'Refund dues', '@' + name);
        body.innerHTML = '<div style="padding:18px;text-align:center;opacity:.6;font-size:13px;">Loading…</div>';
        jget('/api/groups/' + gid + '/dues/member/' + uid + '/charges').then(function (r) {
            if (!r._ok) { body.innerHTML = '<div class="gd-err">' + esc(r.error || 'Could not load their payments') + '</div>'; return; }
            var rows = r.charges || [];
            body.innerHTML = '<div class="pr-note" style="margin:8px 0 6px;">Tick the payments to refund. Each is refunded in full — '
                + 'everything they paid for it, the fee and card processing included.</div>'
                + rows.map(function (c) {
                    var left = c.total_cents - c.refunded_cents;
                    return '<label class="gd-opt' + (c.refundable ? '' : '" style="opacity:.55;cursor:default;') + '">'
                        + '<input type="checkbox" data-ch="' + c.id + '" data-left="' + left + '"' + (c.refundable ? '' : ' disabled') + '>'
                        + '<span><b>' + day(c.paid_at || c.period_start) + '</b> — ' + money(c.total_cents)
                        + ' <span style="opacity:.7;font-size:11.5px;">(' + money(c.amount_cents) + ' dues, covers to ' + day(c.period_end) + ')</span>'
                        + (c.refunded_cents ? '<br><span style="font-size:11.5px;">' + (c.status === 'refunded' ? 'refunded' : money(c.refunded_cents) + ' already refunded') + '</span>' : '')
                        + '</span></label>';
                }).join('')
                + '<label class="pr-cat" style="margin-top:10px;"><input type="checkbox" id="gdRefEnd"><span>Also end their membership now</span></label>'
                + '<div class="gd-err" id="gdRefErr"></div>'
                + '<button type="button" class="gd-pay" id="gdRefGo" disabled>Refund</button>';
            var go = body.querySelector('#gdRefGo');
            function sum() {
                var t = 0;
                body.querySelectorAll('[data-ch]:checked').forEach(function (c) { t += +c.getAttribute('data-left'); });
                go.disabled = !t;
                go.textContent = t ? 'Refund ' + money(t) : 'Refund';
                return t;
            }
            body.querySelectorAll('[data-ch]').forEach(function (c) { c.onchange = sum; });
            go.onclick = function () {
                var ids = [].map.call(body.querySelectorAll('[data-ch]:checked'), function (c) { return +c.getAttribute('data-ch'); });
                var end = body.querySelector('#gdRefEnd').checked;
                if (!confirm('Refund ' + money(sum()) + ' to @' + name + '?' + (end ? ' Their membership ends now.' : '')
                             + ' This sends the money back to their card and cannot be undone.')) return;
                go.disabled = true; go.textContent = 'Refunding…';
                jpost('/api/groups/' + gid + '/dues/member/' + uid + '/refund', {charge_ids: ids, end_membership: end}).then(function (res) {
                    if (!res._ok) {
                        body.querySelector('#gdRefErr').textContent = res.error || 'The refund didn\u2019t go through';
                        sum(); return;
                    }
                    document.getElementById('gdRefundDlg').close();
                    toast('↩️ Refunded ' + money(res.refunded_cents) + (res.membership_ended ? ' · membership ended' : '')
                          + ((res.failed || []).length ? ' · ' + res.failed.length + ' could not be refunded' : ''));
                    reload(gid);
                });
            };
        });
    }

    // ── paying: the join / come-back / pay-now sheet ────────────────────────
    var _quoteTimer = null;
    function openSheet(gid, opts) {
        opts = opts || {};
        var body = dialog('gdSheet', 'Membership dues', 'Pay to join — renews until you cancel');
        body.innerHTML = '<div style="padding:18px;text-align:center;opacity:.6;font-size:13px;">Loading…</div>';
        // An invite link's token rides along: a secret group shows its dues
        // to the holder of its link, who is not a member yet.
        opts.q = opts.invite_token ? '&t=' + encodeURIComponent(opts.invite_token) : '';
        Promise.all([jget('/api/groups/' + gid + '/dues?' + opts.q.slice(1)), cards()]).then(function (res) {
            sheet(gid, body, res[0], res[1], opts);
        });
    }
    function sheet(gid, body, d, cs, opts) {
        if (!d._ok || !d.enabled) { body.innerHTML = '<div class="gd-err">' + esc(d.error || 'This group doesn’t charge dues.') + '</div>'; return; }
        if (!d.can_pay) {
            body.innerHTML = '<div class="gd-p" style="padding:12px 0;">Paying dues isn’t available in the app.</div>';
            return;
        }
        if (d.free) { body.innerHTML = '<div class="gd-p" style="padding:12px 0;">You’re a free member here — no dues to pay.</div>'; return; }
        var me = d.me || {};
        var pastDue = me.status === 'past_due';
        var override = me.amount_source === 'override' && me.amount_cents > 0 && !pastDue;
        var options = d.options || [];
        var html = '';
        if (pastDue) {
            html += '<div class="gd-p">Pay the outstanding ' + PER[me.period] + ': <b>' + money(me.amount_cents) + '</b>.</div>';
        } else if (override) {
            html += '<div class="gd-p">The group has set your dues at <b>' + money(me.amount_cents) + '</b> a ' + PER[me.period] + '.</div>';
        } else {
            html += options.map(function (o, i) {
                return '<label class="gd-opt' + (i === 0 ? ' on' : '') + '"><input type="radio" name="gdopt" value="' + o.id + '"' + (i === 0 ? ' checked' : '') + '>'
                    + '<span><b>' + esc(EVERY[o.period][0].toUpperCase() + EVERY[o.period].slice(1)) + '</b> — ' + esc(optLabel(o))
                    + (o.sliding ? '<br><span style="font-size:11.5px;opacity:.75;">Suggested ' + money(o.amount_cents) + '</span>' : '') + '</span></label>';
            }).join('');
            html += '<div class="pr-row" id="gdSlideRow" style="display:none;margin-top:8px;"><span>Your amount</span>'
                + '<input class="pr-num" id="gdSlideIn" type="number" inputmode="decimal" step="0.01"></div>';
        }
        if (cs.length) {
            html += '<div class="pr-row" style="margin-top:10px;"><span>Card</span><select class="pr-num" id="gdCardSel">'
                + cs.map(function (c) {
                    return '<option value="' + c.id + '"' + ((me.card_id ? me.card_id === c.id : c.is_default) ? ' selected' : '') + '>' + esc(cardLabel(c)) + '</option>';
                }).join('') + '</select></div>';
        } else {
            html += '<div class="gd-p" style="margin-top:10px;">You’ll need a saved card. '
                + '<button type="button" class="gd-btn ghost" id="gdAddCard">Add one in LeelaPay</button></div>';
        }
        html += '<div class="gd-total" id="gdTotal">…</div>'
            + '<label class="pr-cat" style="margin-top:8px;align-items:flex-start;"><input type="checkbox" id="gdAgree" style="margin-top:2px;">'
            + '<span id="gdAgreeTxt" style="font-size:12px;line-height:1.45;"></span></label>'
            + '<div class="gd-err" id="gdErr"></div>'
            + '<button type="button" class="gd-pay" id="gdPayBtn" disabled>Pay</button>'
            + '<div class="pr-note" style="margin-top:8px;">' + splitSentence(d) + '</div>';
        body.innerHTML = html;

        var addBtn = body.querySelector('#gdAddCard');
        if (addBtn) addBtn.onclick = function () {
            document.getElementById('gdSheet').close();
            if (window._openLeelayPanel) window._openLeelayPanel();
        };
        var state = {amount: 0, period: me.period || 'month', option: null, total: 0};
        function chosen() {
            if (pastDue || override) return null;
            var sel = body.querySelector('input[name=gdopt]:checked');
            return sel ? options.filter(function (o) { return o.id === +sel.value; })[0] : null;
        }
        function refresh() {
            var o = chosen();
            state.option = o;
            if (o) {
                state.period = o.period;
                var row = body.querySelector('#gdSlideRow'), inp = body.querySelector('#gdSlideIn');
                if (o.sliding) {
                    row.style.display = '';
                    if (inp.getAttribute('data-for') !== String(o.id)) {
                        inp.setAttribute('data-for', o.id);
                        inp.min = o.min_cents / 100; inp.max = o.max_cents / 100;
                        inp.value = (o.amount_cents / 100).toFixed(2);
                    }
                    state.amount = Math.round(parseFloat(inp.value || '0') * 100);
                } else {
                    row.style.display = 'none';
                    state.amount = o.amount_cents;
                }
                body.querySelectorAll('.gd-opt').forEach(function (l) {
                    l.classList.toggle('on', !!l.querySelector('input:checked'));
                });
            } else {
                state.amount = me.amount_cents;
            }
            body.querySelector('#gdAgreeTxt').textContent = 'I agree to pay ' + money(state.amount)
                + ' dues every ' + PER[state.period] + ' (plus the fee and card processing shown) until I cancel. '
                + 'I can cancel any time from this group’s page.';
            // Nothing is payable until the quote for THIS amount is back.
            state.total = 0; state.seq = (state.seq || 0) + 1; gate();
            clearTimeout(_quoteTimer);
            _quoteTimer = setTimeout(quote, 200);
        }
        function quote() {
            var amt = state.amount, o = state.option, seq = state.seq;
            var tot = body.querySelector('#gdTotal'), err = body.querySelector('#gdErr');
            if (o && o.sliding && (amt < o.min_cents || amt > o.max_cents || !(amt > 0))) {
                tot.innerHTML = 'Pick an amount from ' + money(o.min_cents) + ' to ' + money(o.max_cents) + '.';
                state.total = 0; gate(); return;
            }
            err.textContent = '';
            jget('/api/groups/' + gid + '/dues/quote?amount_cents=' + amt + (opts.q || '')).then(function (q) {
                // A slower answer for an amount since changed must not land.
                if (seq !== state.seq) return;
                if (!q._ok) { tot.textContent = q.error || ''; state.total = 0; gate(); return; }
                state.total = q.total_cents;
                tot.innerHTML = money(q.amount_cents) + ' dues + ' + money(q.extra_cents)
                    + ' LeelaMaps fee &amp; card processing<br><b>' + money(q.total_cents) + ' every ' + PER[state.period] + '</b>';
                gate();
            });
        }
        function gate() {
            var btn = body.querySelector('#gdPayBtn');
            var ok = state.total > 0 && body.querySelector('#gdAgree').checked && !!body.querySelector('#gdCardSel');
            btn.disabled = !ok;
            btn.textContent = state.total ? ('Pay ' + money(state.total) + (pastDue ? '' : ' & join')) : 'Pay';
            if (d.member_status === 'active' && !pastDue) btn.textContent = state.total ? 'Pay ' + money(state.total) : 'Pay';
        }
        body.querySelectorAll('input[name=gdopt]').forEach(function (r) { r.onchange = refresh; });
        var slide = body.querySelector('#gdSlideIn');
        if (slide) slide.oninput = refresh;
        body.querySelector('#gdAgree').onchange = gate;
        body.querySelector('#gdPayBtn').onclick = function () { pay(gid, body, state, opts, d); };
        refresh();
    }

    function pay(gid, body, state, opts, d) {
        var btn = body.querySelector('#gdPayBtn'), err = body.querySelector('#gdErr');
        btn.disabled = true; btn.textContent = 'Paying…'; err.textContent = '';
        var payload = {card_id: +body.querySelector('#gdCardSel').value, agree_renewal: true};
        if (state.option) {
            payload.option_id = state.option.id;
            if (state.option.sliding) payload.amount_cents = state.amount;
        }
        if (opts.invite_token) payload.invite_token = opts.invite_token;
        jpost('/api/groups/' + gid + '/dues/subscribe', payload).then(function (r) {
            if (r._ok && r.state === 'requires_action' && r.client_secret) {
                if (!window._stripe) { fail('Your bank wants to confirm this payment, but card checks aren’t loaded — reload and try again.'); return; }
                btn.textContent = 'Confirming with your bank…';
                return window._stripe.confirmCardPayment(r.client_secret).then(function (res) {
                    if (res.error) { fail(res.error.message); return; }
                    return jpost('/api/groups/' + gid + '/dues/confirm', {charge_id: r.charge_id}).then(done);
                });
            }
            done(r);
        }).catch(function () { fail('Network error — check your connection and try again.'); });

        function done(r) {
            if (r._ok && r.state === 'paid') {
                document.getElementById('gdSheet').close();
                toast('🧾 Dues paid — welcome!');
                var wasMember = d.member_status === 'active';
                if (window._refreshGroupsQSLayer) window._refreshGroupsQSLayer();
                if (window.openGroupProfile) window.openGroupProfile(gid);
                if (!wasMember && window.llGroupKit) window.llGroupKit.afterJoin(gid);
                return;
            }
            if (r._ok && r.state === 'pending') {
                document.getElementById('gdSheet').close();
                toast('Payment is clearing — you’ll be in as soon as it lands.');
                return;
            }
            if (r.card_required) { fail('Add a card in LeelaPay first.'); return; }
            fail(r.error || 'The payment didn’t go through.');
        }
        function fail(msg) {
            err.textContent = msg;
            btn.disabled = false;
            btn.textContent = 'Try again';
        }
    }

    // ── admins: the dues settings form ──────────────────────────────────────
    function openSettings(gid) {
        var body = dialog('gdSettings', 'Dues settings', 'Real money — what members pay, and where it goes');
        body.innerHTML = '<div style="padding:18px;text-align:center;opacity:.6;font-size:13px;">Loading…</div>';
        jget('/api/groups/' + gid + '/dues').then(function (d) {
            if (!d._ok || !d.is_admin) { body.innerHTML = '<div class="gd-err">Only admins can set dues.</div>'; return; }
            settings(gid, body, d);
        });
    }
    function settings(gid, body, d) {
        var all = d.all_options || [];
        var byPer = {};
        all.forEach(function (o) { if (o.active || !byPer[o.period]) byPer[o.period] = o; });
        var paying = (d.members || []).filter(function (m) {
            return m.dues && (m.dues.status === 'active' || m.dues.status === 'past_due');
        }).length;
        var payees = (d.members || []).filter(function (m) { return m.member_status === 'active'; });
        var tPct = (d.treasury_bps == null ? 10000 : d.treasury_bps) / 100;
        function row(per) {
            var o = byPer[per], on = !!(o && o.active);
            var v = function (c) { return c == null ? '' : (c / 100).toFixed(2); };
            return '<div class="gd-optrow" data-per="' + per + '"' + (o ? ' data-id="' + o.id + '"' : '') + '>'
                + '<input type="checkbox" class="gdOn"' + (on ? ' checked' : '') + '>'
                + '<b>' + EVERY[per][0].toUpperCase() + EVERY[per].slice(1) + '</b>'
                + '<div class="gd-sub">$<input class="pr-num gdAmt" style="width:90px" type="number" step="0.01" min="1" inputmode="decimal" value="' + v(o && o.amount_cents) + '" placeholder="price">'
                + '<label class="pr-cat" style="font-size:12px;"><input type="checkbox" class="gdSl"' + (o && o.sliding ? ' checked' : '') + '> sliding scale</label></div>'
                + '<div class="gd-sub gdRange"' + (o && o.sliding ? '' : ' style="display:none"') + '>from $<input class="pr-num gdMin" style="width:80px" type="number" step="0.01" min="1" inputmode="decimal" value="' + v(o && o.min_cents) + '">'
                + ' to $<input class="pr-num gdMax" style="width:80px" type="number" step="0.01" min="1" inputmode="decimal" value="' + v(o && o.max_cents) + '">'
                + '<span class="pr-note" style="margin:0;">the price above is the suggestion</span></div>'
                + '</div>';
        }
        body.innerHTML = ''
            + '<div class="pr-sec"><label class="pr-cat"><input type="checkbox" id="gdEnabled"' + (d.enabled ? ' checked' : '') + '>'
            + '<span><b>Charge membership dues</b></span></label>'
            + '<div class="pr-note">Joining means paying. Admins are free members, and you can make anyone else free.</div></div>'
            + '<div class="pr-sec"><div class="pr-h" style="color:#4338ca;">Prices</div>'
            + row('week') + row('month') + row('year')
            + '<div class="pr-note">Members pick one. LeelaMaps fee (' + esc(d.fee_label) + ') and card processing are added on top, on their own line.</div></div>'
            + '<div class="pr-sec"><div class="pr-h" style="color:#4338ca;">Where it goes</div>'
            + '<div class="pr-row"><span>To the treasury</span><input class="pr-num" id="gdPct" type="number" min="0" max="100" step="1" value="' + tPct + '" style="width:80px;">%</div>'
            + '<div class="pr-row" id="gdPayeeRow"><span>The rest to</span><select class="pr-num" id="gdPayee"><option value="">— choose a member —</option>'
            + payees.map(function (m) {
                return '<option value="' + m.user_id + '"' + (d.payee && d.payee.id === m.user_id ? ' selected' : '') + '>@' + esc(m.username) + '</option>';
            }).join('') + '</select></div>'
            + '<div class="pr-note" id="gdSplitTxt"></div></div>'
            + '<div class="pr-sec" id="gdExistingSec"></div>'
            + '<div class="gd-err" id="gdSetErr"></div>'
            + '<button type="button" class="gd-pay" id="gdSave">Save</button>';

        var enabled = body.querySelector('#gdEnabled');
        function syncSplit() {
            var pct = Math.max(0, Math.min(100, parseFloat(body.querySelector('#gdPct').value || '0')));
            body.querySelector('#gdPayeeRow').style.display = pct >= 100 ? 'none' : '';
            var sel = body.querySelector('#gdPayee');
            var who = sel.value ? sel.options[sel.selectedIndex].text : 'the member you choose';
            body.querySelector('#gdSplitTxt').textContent = pct >= 100 ? 'Every payment goes into the treasury, under its rules.'
                : pct <= 0 ? 'Every payment goes to ' + who + ' (paid out like a sale, after a short hold).'
                : pct + '% of each payment goes into the treasury, ' + (100 - pct) + '% to ' + who + '.';
        }
        function priceChanged() {
            return [].some.call(body.querySelectorAll('.gd-optrow[data-id]'), function (r) {
                var o = all.filter(function (x) { return x.id === +r.getAttribute('data-id'); })[0];
                if (!o || !o.active) return false;
                var c = function (sel) { var v = r.querySelector(sel).value; return v === '' ? null : Math.round(parseFloat(v) * 100); };
                var sl = r.querySelector('.gdSl').checked;
                return c('.gdAmt') !== o.amount_cents || sl !== !!o.sliding
                    || (sl && (c('.gdMin') !== o.min_cents || c('.gdMax') !== o.max_cents));
            });
        }
        function syncExisting() {
            var sec = body.querySelector('#gdExistingSec'), html = '';
            if (enabled.checked && !d.enabled) {
                html = '<div class="pr-h" style="color:#4338ca;">People already in the group</div>'
                    + '<label class="pr-cat"><input type="radio" name="gdExist" value="free" checked><span>Stay free members</span></label>'
                    + '<label class="pr-cat" style="margin-top:4px;"><input type="radio" name="gdExist" value="subscribe"><span>Start paying within ' + (d.notice_days || 14) + ' days, or their membership pauses</span></label>'
                    + '<div class="pr-note">Either way they’re told. Admins stay free.</div>';
            } else if (d.enabled && paying && priceChanged()) {
                html = '<div class="pr-h" style="color:#4338ca;">People already paying (' + paying + ')</div>'
                    + '<label class="pr-cat"><input type="checkbox" id="gdApply"><span>Apply the new price to them too</span></label>'
                    + '<div class="pr-note">If ticked, they’re told now. A rise starts at their first renewal at least '
                    + (d.notice_days || 14) + ' days away; a cut at their next renewal. Unticked, only new members pay the new price.</div>';
            }
            sec.innerHTML = html;
            sec.style.display = html ? '' : 'none';
        }
        body.querySelectorAll('.gd-optrow').forEach(function (r) {
            r.querySelector('.gdSl').onchange = function () {
                r.querySelector('.gdRange').style.display = this.checked ? '' : 'none';
                syncExisting();
            };
            r.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', syncExisting); });
            r.querySelector('.gdAmt').addEventListener('input', function () {
                if (this.value) r.querySelector('.gdOn').checked = true;
            });
        });
        body.querySelector('#gdPct').oninput = syncSplit;
        body.querySelector('#gdPayee').onchange = syncSplit;
        enabled.onchange = syncExisting;
        syncSplit(); syncExisting();

        body.querySelector('#gdSave').onclick = function () {
            var err = body.querySelector('#gdSetErr');
            err.textContent = '';
            var options = [];
            body.querySelectorAll('.gd-optrow').forEach(function (r) {
                if (!r.querySelector('.gdOn').checked) return;
                var o = {period: r.getAttribute('data-per'), amount: r.querySelector('.gdAmt').value,
                         sliding: r.querySelector('.gdSl').checked};
                if (r.getAttribute('data-id')) o.id = +r.getAttribute('data-id');
                if (o.sliding) { o.min = r.querySelector('.gdMin').value; o.max = r.querySelector('.gdMax').value; }
                options.push(o);
            });
            var pct = parseFloat(body.querySelector('#gdPct').value || '0');
            var payload = {enabled: enabled.checked, options: options, treasury_pct: pct,
                           payee_id: pct >= 100 ? null : (body.querySelector('#gdPayee').value || null)};
            var ex = body.querySelector('input[name=gdExist]:checked');
            if (ex) payload.existing_members = ex.value;
            var ap = body.querySelector('#gdApply');
            if (ap) payload.apply_to_existing = ap.checked;
            if (enabled.checked && !d.enabled && !confirm('Switch dues on? From now on, joining this group means paying.')) return;
            if (!enabled.checked && d.enabled && !confirm('Switch dues off? Nobody is charged again; memberships stay as they are.')) return;
            var btn = body.querySelector('#gdSave');
            btn.disabled = true;
            jpost('/api/groups/' + gid + '/dues/policy', payload).then(function (r) {
                btn.disabled = false;
                if (!r._ok) { err.textContent = r.error || 'Could not save'; return; }
                document.getElementById('gdSettings').close();
                toast('Dues saved');
                reload(gid);
            });
        };
    }

    window.llGroupDues = {load: load, openSheet: openSheet, openSettings: openSettings, reload: reload};
})();
