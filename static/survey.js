/* Form items — a Google-Forms-style form in a note's library (10-21).
 *
 * media_type 'survey' in code (m.form is the template pseudo-item flag in
 * every reader), "Form" to people. The server (leelamaps.py _survey_*) keeps
 * the questions in specs and each person's answers in media_form_response;
 * a reader's item carries m.survey: {title, description, questions[],
 * guests, guest_identity, multiple, closes_at, closed, confirm, responded,
 * my_response[, response_count for owners]}.
 *
 *   llSurvey.tile(m, boxCss)        a square in a strip
 *   llSurvey.card(m, opts)          the form to fill in (opts.guest, opts.isOwner)
 *   llSurvey.openResponses(id)      the owners' panel: summary, each response, CSV
 *   llSurvey.openBuilder(mount, m)  the composer's builder (m to edit, or null)
 *   llSurvey.builderFilled() / saveBuilder()   the composer's draft hooks
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function T(s) { return window.llT ? window.llT(s) : s; }
    function toast(s) { if (window.showToast) window.showToast(s); }

    var TYPES = [
        { key: 'short',      word: 'Short answer', ic: '✏️' },
        { key: 'paragraph',  word: 'Paragraph',    ic: '📝' },
        { key: 'choice',     word: 'Multiple choice', ic: '◉' },
        { key: 'checkboxes', word: 'Checkboxes',   ic: '☑️' },
        { key: 'dropdown',   word: 'Dropdown',     ic: '▾' },
        { key: 'scale',      word: 'Linear scale', ic: '↔' },
        { key: 'rating',     word: 'Rating',       ic: '⭐' },
        { key: 'number',     word: 'Number',       ic: '#' },
        { key: 'date',       word: 'Date',         ic: '📅' },
        { key: 'time',       word: 'Time',         ic: '🕒' },
        { key: 'email',      word: 'Email',        ic: '✉️' },
        { key: 'phone',      word: 'Phone',        ic: '📞' }
    ];
    var OPTION_TYPES = { choice: 1, checkboxes: 1, dropdown: 1 };
    var REG = (window._llSurveyReg = window._llSurveyReg || {});

    // ── The tile ────────────────────────────────────────────────────────────
    function tile(m, boxCss, onclick) {
        var s = m.survey || {};
        REG[m.id] = m;
        var n = (s.questions || []).length;
        return '<div class="sv-tile" style="' + (boxCss || '') + '" data-thumb-media-id="' + m.id + '"'
            + (onclick ? ' onclick="' + onclick + '"' : '') + '>'
            + '<span class="sv-tile-ic" aria-hidden="true">📋</span>'
            + '<span class="sv-tile-t" data-ll-raw dir="auto">' + esc(s.title || m.title || T('Form')) + '</span>'
            + '<span class="sv-tile-n">' + n + ' ' + T(n === 1 ? 'question' : 'questions') + '</span>'
            + (s.response_count != null ? '<span class="sv-tile-r">' + s.response_count + '</span>' : '')
            + '</div>';
    }

    // ── The form to fill in ─────────────────────────────────────────────────
    function fieldHtml(m, q, val) {
        var name = 'sv' + m.id + '_' + q.id;
        var v = val == null ? '' : val;
        var other = (typeof v === 'string' && v.indexOf('other:') === 0) ? v.slice(6) : '';
        if (q.type === 'short' || q.type === 'email' || q.type === 'phone' || q.type === 'number'
                || q.type === 'date' || q.type === 'time') {
            var it = { short: 'text', email: 'email', phone: 'tel', number: 'number', date: 'date', time: 'time' }[q.type];
            return '<input class="sv-in" type="' + it + '" name="' + name + '" value="' + esc(v) + '"'
                + (q.type === 'number' ? ' step="any"' : '') + (q.type === 'short' ? ' maxlength="300"' : '') + '>';
        }
        if (q.type === 'paragraph') {
            return '<textarea class="sv-in sv-ta" name="' + name + '" rows="3" maxlength="2000">' + esc(v) + '</textarea>';
        }
        if (q.type === 'dropdown') {
            return '<select class="sv-in" name="' + name + '"><option value="">' + T('Choose') + '</option>'
                + (q.options || []).map(function (o) {
                    return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>';
                }).join('') + '</select>';
        }
        if (q.type === 'choice' || q.type === 'checkboxes') {
            var multi = q.type === 'checkboxes';
            var have = multi ? (Array.isArray(v) ? v : []) : [v];
            var otherOn = have.some(function (x) { return typeof x === 'string' && x.indexOf('other:') === 0; });
            var otherTxt = otherOn ? (have.filter(function (x) { return String(x).indexOf('other:') === 0; })[0] || '').slice(6) : '';
            return '<div class="sv-opts">' + (q.options || []).map(function (o) {
                return '<label class="sv-opt"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="' + name + '" value="' + esc(o) + '"'
                    + (have.indexOf(o) >= 0 ? ' checked' : '') + '><span data-ll-raw dir="auto">' + esc(o) + '</span></label>';
            }).join('') + (q.other
                ? '<label class="sv-opt sv-opt-other"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="' + name + '" value="__other"'
                  + (otherOn ? ' checked' : '') + '><span>' + T('Other:') + '</span>'
                  + '<input class="sv-in sv-other" type="text" maxlength="200" data-other-for="' + name + '" value="' + esc(otherTxt || other) + '"></label>'
                : '') + '</div>';
        }
        if (q.type === 'scale' || q.type === 'rating') {
            var lo = q.type === 'scale' ? (q.min == null ? 1 : q.min) : 1, hi = q.max || 5, out = '';
            for (var k = lo; k <= hi; k++) {
                out += '<label class="sv-pt' + (q.type === 'rating' ? ' sv-star' : '') + '"><input type="radio" name="' + name + '" value="' + k + '"'
                    + (String(v) === String(k) ? ' checked' : '') + '><span>' + (q.type === 'rating' ? '★' : k) + '</span></label>';
            }
            return '<div class="sv-scale">'
                + (q.min_label ? '<small data-ll-raw dir="auto">' + esc(q.min_label) + '</small>' : '')
                + '<div class="sv-pts' + (q.type === 'rating' ? ' sv-stars' : '') + '">' + out + '</div>'
                + (q.max_label ? '<small data-ll-raw dir="auto">' + esc(q.max_label) + '</small>' : '') + '</div>';
        }
        return '';
    }

    function card(m, opts) {
        opts = opts || {};
        REG[m.id] = m;
        var s = m.survey || {};
        var guest = !!opts.guest || !window.currentUserId;
        var owner = !!opts.isOwner || s.response_count != null;
        var head = '<div class="sv-head"><div class="sv-title" data-ll-raw dir="auto">📋 ' + esc(s.title || m.title || T('Form')) + '</div>'
            + (s.description ? '<div class="sv-desc" data-ll-raw dir="auto">' + esc(s.description) + '</div>' : '')
            + (owner && !opts.preview ? '<div class="sv-own"><button type="button" class="sv-resp-bar" onclick="event.stopPropagation();window.llSurvey.openResponses(' + m.id + ')">'
                + (s.response_count || 0) + ' ' + T((s.response_count === 1) ? 'response' : 'responses') + ' ›</button>'
                + '<button type="button" class="sv-edit-link" onclick="event.stopPropagation();window.llSurvey.openBuilder(null, window._llSurveyReg[' + m.id + '])">✏️ ' + T('Edit form') + '</button></div>' : '')
            + '</div>';
        var body;
        if (s.closed) {
            body = '<div class="sv-note">' + T('This form is closed.') + '</div>';
        } else if (guest && !s.guests && !opts.preview) {
            body = '<div class="sv-note">' + T('Sign in to answer this form.') + '</div>'
                + '<button type="button" class="sv-btn sv-btn-primary" onclick="event.stopPropagation();window.llSurvey._signIn()">' + T('Sign in') + '</button>';
        } else if (s.responded && !s.multiple && !m._svEditing && !opts.preview) {
            body = '<div class="sv-done">✓ ' + T('Your response is in.') + '</div>'
                + (s.confirm ? '<div class="sv-desc" data-ll-raw dir="auto">' + esc(s.confirm) + '</div>' : '')
                + '<button type="button" class="sv-btn" onclick="event.stopPropagation();window.llSurvey._edit(' + m.id + ')">' + T('Edit your response') + '</button>';
        } else if (m._svSent && s.multiple && !opts.preview) {
            body = '<div class="sv-done">✓ ' + T('Your response is in.') + '</div>'
                + (s.confirm ? '<div class="sv-desc" data-ll-raw dir="auto">' + esc(s.confirm) + '</div>' : '')
                + '<button type="button" class="sv-btn" onclick="event.stopPropagation();window.llSurvey._again(' + m.id + ')">' + T('Submit another response') + '</button>';
        } else {
            var mine = s.my_response || {};
            var ident = '';
            if (guest && s.guest_identity !== 'none' && !opts.preview) {
                ident = '<div class="sv-q"><label class="sv-ql">' + T('Your name') + ' <i>*</i></label>'
                    + '<input class="sv-in" name="sv' + m.id + '__name" maxlength="100" autocomplete="name"><div class="sv-err" data-err="_name"></div></div>'
                    + (s.guest_identity === 'name_email'
                        ? '<div class="sv-q"><label class="sv-ql">' + T('Your email') + ' <i>*</i></label>'
                          + '<input class="sv-in" type="email" name="sv' + m.id + '__email" maxlength="200" autocomplete="email"><div class="sv-err" data-err="_email"></div></div>' : '');
            }
            body = ident + (s.questions || []).map(function (q) {
                return '<div class="sv-q" data-q="' + q.id + '"><label class="sv-ql" data-ll-raw dir="auto">' + esc(q.label)
                    + (q.required ? ' <i>*</i>' : '') + '</label>'
                    + (q.help ? '<div class="sv-help" data-ll-raw dir="auto">' + esc(q.help) + '</div>' : '')
                    + fieldHtml(m, q, mine[q.id]) + '<div class="sv-err" data-err="' + q.id + '"></div></div>';
            }).join('')
                + '<div class="sv-err" data-err="_"></div>'
                + (opts.preview ? '' : '<button type="button" class="sv-btn sv-btn-primary" onclick="event.stopPropagation();window.llSurvey._submit(' + m.id + ', this)">'
                    + T(s.responded && !s.multiple ? 'Update response' : 'Submit') + '</button>');
        }
        return '<div class="sv-card" data-sv-card="' + m.id + '"' + (guest ? ' data-sv-guest="1"' : '')
            + ' onclick="event.stopPropagation();">' + head + '<div class="sv-body">' + body + '</div></div>';
    }

    function redraw(id) {
        var m = REG[id];
        document.querySelectorAll('[data-sv-card="' + id + '"]').forEach(function (el) {
            var tmp = document.createElement('div');
            tmp.innerHTML = card(m, { guest: el.hasAttribute('data-sv-guest') });
            el.replaceWith(tmp.firstChild);
        });
    }

    function collect(root, m) {
        var out = {};
        (m.survey.questions || []).forEach(function (q) {
            var name = 'sv' + m.id + '_' + q.id;
            var els = root.querySelectorAll('[name="' + name + '"]');
            if (!els.length) return;
            var otherEl = root.querySelector('[data-other-for="' + name + '"]');
            var otherTxt = otherEl ? otherEl.value.trim() : '';
            if (q.type === 'checkboxes') {
                var vs = [];
                els.forEach(function (e) {
                    if (!e.checked) return;
                    vs.push(e.value === '__other' ? 'other:' + otherTxt : e.value);
                });
                if (vs.length) out[q.id] = vs;
            } else if (q.type === 'choice' || q.type === 'scale' || q.type === 'rating') {
                els.forEach(function (e) {
                    if (!e.checked) return;
                    out[q.id] = e.value === '__other' ? 'other:' + otherTxt
                        : ((q.type === 'scale' || q.type === 'rating') ? parseInt(e.value, 10) : e.value);
                });
            } else {
                var v = els[0].value;
                if (v !== '' && v != null) out[q.id] = q.type === 'number' ? Number(v) : v;
            }
        });
        return out;
    }

    function showErrors(root, errors) {
        root.querySelectorAll('.sv-err').forEach(function (e) { e.textContent = ''; });
        var first = null;
        Object.keys(errors || {}).forEach(function (k) {
            var e = root.querySelector('.sv-err[data-err="' + k + '"]');
            if (e) { e.textContent = T(errors[k]); first = first || e; }
        });
        if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    async function submit(id, btn) {
        var m = REG[id];
        // The card whose Submit was pressed: the same form can be drawn twice
        // at once (full-screen over the note it is in, 10-26).
        var root = (btn && btn.closest && btn.closest('[data-sv-card]')) || document.querySelector('[data-sv-card="' + id + '"]');
        if (!m || !root) return;
        var guest = root.hasAttribute('data-sv-guest');
        var body = { answers: collect(root, m) };
        if (guest) {
            var nm = root.querySelector('[name="sv' + id + '__name"]'), em = root.querySelector('[name="sv' + id + '__email"]');
            body.guest_name = nm ? nm.value.trim() : '';
            body.guest_email = em ? em.value.trim() : '';
        } else if (window.userLat != null && window.userLng != null) {
            body.lat = window.userLat; body.lng = window.userLng;
        }
        if (btn) btn.disabled = true;
        try {
            var r = await fetch('/api/media/' + id + '/survey' + (guest ? '/guest' : ''), {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            var d = await r.json().catch(function () { return {}; });
            if (!r.ok || !d.success) {
                showErrors(root, d.errors || { _: d.error || 'Could not send' });
                if (!d.errors) toast(d.error || T('Could not send'));
                return;
            }
            m.survey = Object.assign({}, m.survey, d.survey);
            m._svEditing = false;
            m._svSent = true;
            redraw(id);
            toast('📋 ' + T(d.new ? 'Response sent' : 'Response updated'));
        } catch (e) {
            toast(T('Could not send'));
        } finally {
            if (btn && btn.isConnected) btn.disabled = false;
        }
    }

    // ── The owners' responses panel ─────────────────────────────────────────
    var PANEL = null, PSTATE = { id: null, tab: 'summary', list: [], at: 0, more: false };
    function panelEl() {
        if (PANEL) return PANEL;
        // A <dialog> shown modal: it then stacks above any other modal that is
        // open (the composer is one) instead of hiding behind it, and Escape
        // and the back button close it like every other dialog.
        PANEL = document.createElement('dialog');
        PANEL.id = 'svPanel';
        PANEL.className = 'sv-panel';
        PANEL.addEventListener('close', function () { PANEL.classList.remove('on'); PSTATE.id = null; });
        PANEL.innerHTML = '<div class="sv-panel-box"><div class="sv-panel-hd">'
            + '<b class="sv-panel-t"></b><span class="sv-panel-n"></span>'
            + '<button type="button" class="sv-x" aria-label="Close" onclick="window.llSurvey.closeResponses()">✕</button></div>'
            + '<div class="sv-tabs"><button type="button" data-tab="summary">' + T('Summary') + '</button>'
            + '<button type="button" data-tab="list">' + T('Responses') + '</button>'
            + '<button type="button" class="sv-csv" onclick="window.llSurvey._csv()">⬇ CSV</button></div>'
            + '<div class="sv-panel-body"></div></div>';
        PANEL.addEventListener('click', function (e) {
            if (e.target === PANEL) close();
            var t = e.target.closest && e.target.closest('[data-tab]');
            if (t) { PSTATE.tab = t.getAttribute('data-tab'); load(); }
        });
        document.body.appendChild(PANEL);
        return PANEL;
    }
    function bar(label, n, max) {
        var pct = max ? Math.round(n * 100 / max) : 0;
        return '<div class="sv-bar"><span class="sv-bar-l" data-ll-raw dir="auto">' + esc(label) + '</span>'
            + '<span class="sv-bar-track"><span style="width:' + pct + '%"></span></span><span class="sv-bar-n">' + n + '</span></div>';
    }
    function valueText(v) {
        if (v == null || v === '') return '—';
        if (Array.isArray(v)) return v.map(valueText).join(', ');
        v = String(v);
        return v.indexOf('other:') === 0 ? T('Other:') + ' ' + v.slice(6) : v;
    }
    function whoHtml(w) {
        if (!w) return '';
        return w.kind === 'member' ? '@' + esc(w.username)
            : esc(w.name || T('A visitor')) + (w.email ? ' · ' + esc(w.email) : '') + ' <small>(' + T('guest') + ')</small>';
    }
    async function load() {
        var p = panelEl(), body = p.querySelector('.sv-panel-body');
        p.querySelectorAll('[data-tab]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === PSTATE.tab); });
        body.innerHTML = '<div class="sv-note">…</div>';
        var id = PSTATE.id;
        try {
            if (PSTATE.tab === 'summary') {
                var d = await (await fetch('/api/media/' + id + '/survey/responses')).json();
                if (PSTATE.id !== id) return;
                p.querySelector('.sv-panel-t').textContent = '📋 ' + (d.title || T('Form'));
                p.querySelector('.sv-panel-n').textContent = (d.total || 0) + ' ' + T(d.total === 1 ? 'response' : 'responses');
                var qs = {}; (d.questions || []).forEach(function (q) { qs[q.id] = q; });
                body.innerHTML = !d.total ? '<div class="sv-note">' + T('No responses yet.') + '</div>'
                    : (d.summary || []).map(function (s) {
                        var q = qs[s.id] || {};
                        var inner = '';
                        if (s.counts) {
                            var mx = Math.max.apply(null, s.counts.map(function (c) { return c.count; }).concat([1]));
                            inner = s.counts.map(function (c) { return bar(c.option, c.count, mx); }).join('')
                                + (s.avg != null ? '<div class="sv-help">' + T('Average') + ': ' + s.avg + '</div>' : '')
                                + ((s.other || []).length ? '<div class="sv-texts">' + s.other.map(function (t) { return '<div data-ll-raw dir="auto">' + T('Other:') + ' ' + esc(t) + '</div>'; }).join('') + '</div>' : '');
                        } else if (s.texts) {
                            inner = '<div class="sv-texts">' + (s.texts.length ? s.texts.map(function (t) { return '<div data-ll-raw dir="auto">' + esc(t) + '</div>'; }).join('') : '—') + '</div>';
                        } else {
                            inner = '<div class="sv-help">' + T('Lowest') + ' ' + (s.min == null ? '—' : s.min) + ' · ' + T('Average') + ' ' + (s.avg == null ? '—' : s.avg)
                                + ' · ' + T('Highest') + ' ' + (s.max == null ? '—' : s.max) + '</div>';
                        }
                        return '<div class="sv-sum"><div class="sv-ql" data-ll-raw dir="auto">' + esc(q.label || '') + '</div>'
                            + '<div class="sv-help">' + s.answered + ' ' + T(s.answered === 1 ? 'answer' : 'answers') + '</div>' + inner + '</div>';
                    }).join('');
            } else {
                if (!PSTATE.list.length) {
                    var d2 = await (await fetch('/api/media/' + id + '/survey/responses?view=list')).json();
                    if (PSTATE.id !== id) return;
                    PSTATE.list = d2.responses || []; PSTATE.qs = d2.questions || []; PSTATE.more = !!d2.more; PSTATE.at = 0;
                }
                drawOne();
            }
        } catch (e) {
            body.innerHTML = '<div class="sv-note">' + T('Could not load the responses') + '</div>';
        }
    }
    function drawOne() {
        var body = panelEl().querySelector('.sv-panel-body');
        var L = PSTATE.list;
        if (!L.length) { body.innerHTML = '<div class="sv-note">' + T('No responses yet.') + '</div>'; return; }
        var r = L[PSTATE.at];
        body.innerHTML = '<div class="sv-nav"><button type="button" onclick="window.llSurvey._step(-1)"' + (PSTATE.at ? '' : ' disabled') + '>‹</button>'
            + '<span>' + (PSTATE.at + 1) + ' / ' + L.length + (PSTATE.more ? '+' : '') + '</span>'
            + '<button type="button" onclick="window.llSurvey._step(1)"' + (PSTATE.at < L.length - 1 || PSTATE.more ? '' : ' disabled') + '>›</button></div>'
            + '<div class="sv-who">' + whoHtml(r.who) + '<small>' + (r.created_at ? new Date(r.created_at + 'Z').toLocaleString(window._llLocale || undefined) : '')
            + (r.dist_label ? ' · ' + esc(r.dist_label) : '') + '</small></div>'
            + (PSTATE.qs || []).map(function (q) {
                return '<div class="sv-sum"><div class="sv-ql" data-ll-raw dir="auto">' + esc(q.label) + '</div>'
                    + '<div class="sv-ans" data-ll-raw dir="auto">' + esc(valueText((r.answers || {})[q.id])) + '</div></div>';
            }).join('')
            + '<button type="button" class="sv-btn sv-btn-danger" data-armed="0" onclick="window.llSurvey._del(this,' + r.id + ')">' + T('Delete this response') + '</button>';
    }
    async function step(dir) {
        var n = PSTATE.at + dir;
        if (n >= PSTATE.list.length && PSTATE.more) {
            var last = PSTATE.list[PSTATE.list.length - 1];
            var d = await (await fetch('/api/media/' + PSTATE.id + '/survey/responses?view=list&before=' + last.id)).json();
            PSTATE.list = PSTATE.list.concat(d.responses || []); PSTATE.more = !!d.more;
        }
        PSTATE.at = Math.max(0, Math.min(PSTATE.list.length - 1, n));
        drawOne();
    }
    async function del(btn, rid) {
        if (btn.getAttribute('data-armed') !== '1') {
            btn.setAttribute('data-armed', '1'); btn.textContent = T('Tap again to delete'); return;
        }
        var r = await fetch('/api/media/' + PSTATE.id + '/survey/responses/' + rid, { method: 'DELETE' });
        if (!r.ok) { toast(T('Could not delete')); return; }
        PSTATE.list.splice(PSTATE.at, 1);
        PSTATE.at = Math.min(PSTATE.at, Math.max(0, PSTATE.list.length - 1));
        drawOne();
    }
    function openResponses(id) {
        PSTATE = { id: +id, tab: 'summary', list: [], at: 0, more: false };
        var p = panelEl();
        p.classList.add('on');
        try { if (!p.open) p.showModal(); } catch (e) { p.setAttribute('open', ''); }
        load();
    }
    function close() {
        if (PANEL) {
            PANEL.classList.remove('on');
            try { if (PANEL.open) PANEL.close(); } catch (e) { PANEL.removeAttribute('open'); }
        }
        PSTATE.id = null;
    }
    function csv() {
        if (!PSTATE.id) return;
        var u = '/api/media/' + PSTATE.id + '/survey/responses.csv';
        var cap = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
        if (cap) { window.location.assign(u); return; }
        var f = document.createElement('iframe');
        f.style.display = 'none'; f.src = u; document.body.appendChild(f);
        setTimeout(function () { f.remove(); }, 60000);
    }

    // ── The builder (the composer's Form card) ──────────────────────────────
    var B = null;   // {mount, state, editing, responses, dirty, inComposer}

    // The builder is its own modal <dialog> (10-22: "the survey builder should
    // open in a panel"): the whole screen on a phone, a dialog on a desktop.
    // Opened over the composer — itself a modal dialog — it stacks above it;
    // anything appended to <body> as a plain overlay would sit underneath.
    var BDLG = null;
    function builderDlg() {
        if (BDLG) return BDLG;
        BDLG = document.createElement('dialog');
        BDLG.id = 'svBuilderDlg';
        BDLG.className = 'sv-dlg';
        BDLG.innerHTML = '<div class="sv-dlg-hd">'
            + '<button type="button" class="sv-hd-btn" data-act="cancel">' + T('Cancel') + '</button>'
            + '<b class="sv-dlg-t"></b>'
            + '<button type="button" class="sv-hd-btn" data-act="preview"></button>'
            + '<button type="button" class="sv-hd-btn sv-hd-save" data-act="save">' + T('Save') + '</button></div>'
            + '<div class="sv-dlg-ask" hidden><span>' + T('Discard changes?') + '</span>'
            + '<button type="button" class="sv-hd-btn" data-act="keep">' + T('Keep editing') + '</button>'
            + '<button type="button" class="sv-hd-btn sv-hd-danger" data-act="discard">' + T('Discard') + '</button></div>'
            + '<div class="sv-dlg-body"></div>';
        // Escape and the back button: the same question Cancel asks.
        BDLG.addEventListener('cancel', function (e) { e.preventDefault(); closeBuilder(true); });
        BDLG.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('[data-act]');
            if (!a || !BDLG.contains(a) || a.closest('.sv-dlg-body')) return;
            var act = a.getAttribute('data-act');
            if (act === 'cancel') closeBuilder(true);
            else if (act === 'discard') closeBuilder(false);
            else if (act === 'keep') askDiscard(false);
            else if (act === 'preview') BX.preview(!(B && B.preview));
            else if (act === 'save') saveBuilder();
        });
        document.body.appendChild(BDLG);
        return BDLG;
    }
    function askDiscard(on) {
        var d = builderDlg();
        d.querySelector('.sv-dlg-ask').hidden = !on;
        d.querySelector('.sv-dlg-hd').classList.toggle('sv-asking', !!on);
    }
    function paintHeader() {
        if (!B) return;
        var d = builderDlg();
        d.querySelector('.sv-dlg-t').textContent = '📋 ' + T(B.editing ? 'Edit form' : 'New form');
        d.querySelector('[data-act="preview"]').innerHTML = B.preview
            ? '✏️<span class="sv-hd-word"> ' + esc(T('Edit')) + '</span>'
            : '👁<span class="sv-hd-word"> ' + esc(T('Preview')) + '</span>';
        d.querySelector('[data-act="preview"]').setAttribute('aria-label', B.preview ? T('Edit') : T('Preview'));
    }
    function blankQ(type) {
        var q = { id: '', type: type || 'short', label: '', help: '', required: false };
        if (OPTION_TYPES[q.type]) q.options = ['', ''];
        if (q.type === 'scale') { q.min = 1; q.max = 5; q.min_label = ''; q.max_label = ''; }
        return q;
    }
    function openBuilder(mount, m) {
        var s = (m && m.survey) || null;
        var dlg = builderDlg();
        var nm = document.getElementById('noteModal');
        B = {
            mount: dlg.querySelector('.sv-dlg-body'),
            inComposer: !!(nm && nm.open),
            dirty: false,
            editing: m ? m.id : null,
            // Its cover picture (11-29): linked after the save, only if changed.
            cover: (m && m.cover) || null, coverTouched: false, coverBusy: false,
            responses: s && s.response_count || 0,
            preview: false,
            state: s ? JSON.parse(JSON.stringify({
                title: s.title || '', description: s.description || '',
                questions: (m.specs && m.specs.questions) || s.questions || [],
                settings: (m.specs && m.specs.settings) || { guests: !!s.guests, guest_identity: s.guest_identity || 'name',
                    multiple: !!s.multiple, closes_at: s.closes_at || null, confirm: s.confirm || '' }
            })) : { title: '', description: '', questions: [blankQ('short')],
                    settings: { guests: false, guest_identity: 'name', multiple: false, closes_at: null, confirm: '' } }
        };
        askDiscard(false);
        paintHeader();
        drawBuilder();
        try { if (!dlg.open) dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
        document.documentElement.classList.add('sv-dlg-open');
        B.mount.scrollTop = 0;
        var t = B.mount.querySelector('.svb-title');
        if (t && !B.editing) setTimeout(function () { try { t.focus(); } catch (e) {} }, 60);
    }
    function typeSelect(q, i) {
        return '<select class="sv-in svb-type" onchange="window.llSurvey._b.type(' + i + ', this.value)">'
            + TYPES.map(function (t) { return '<option value="' + t.key + '"' + (q.type === t.key ? ' selected' : '') + '>' + t.ic + ' ' + T(t.word) + '</option>'; }).join('')
            + '</select>';
    }
    function qEditor(q, i, n) {
        var opts = '';
        if (OPTION_TYPES[q.type]) {
            opts = '<div class="svb-opts">' + (q.options || []).map(function (o, k) {
                return '<div class="svb-opt"><span class="svb-mark">' + (q.type === 'checkboxes' ? '☐' : (q.type === 'dropdown' ? (k + 1) + '.' : '○')) + '</span>'
                    + '<input class="sv-in" value="' + esc(o) + '" maxlength="120" placeholder="' + T('Option') + ' ' + (k + 1) + '" oninput="window.llSurvey._b.opt(' + i + ',' + k + ', this.value)">'
                    + '<button type="button" class="svb-ib" aria-label="' + T('Remove option') + '" onclick="window.llSurvey._b.optDel(' + i + ',' + k + ')">✕</button></div>';
            }).join('')
                + '<div class="svb-row"><button type="button" class="svb-link" onclick="window.llSurvey._b.optAdd(' + i + ')">＋ ' + T('Add option') + '</button>'
                + (q.type !== 'dropdown' ? '<label class="svb-chk"><input type="checkbox"' + (q.other ? ' checked' : '') + ' onchange="window.llSurvey._b.set(' + i + ',\'other\', this.checked)"> ' + T('Add "Other"') + '</label>' : '')
                + '</div></div>';
        }
        if (q.type === 'scale') {
            var sel = function (key, from, to, cur) {
                var o = '';
                for (var k = from; k <= to; k++) o += '<option' + (k === cur ? ' selected' : '') + '>' + k + '</option>';
                return '<select class="sv-in svb-num" onchange="window.llSurvey._b.set(' + i + ',\'' + key + '\', +this.value)">' + o + '</select>';
            };
            opts = '<div class="svb-row">' + sel('min', 0, 1, q.min == null ? 1 : q.min) + ' ' + T('to') + ' ' + sel('max', 2, 10, q.max || 5) + '</div>'
                + '<div class="svb-row"><input class="sv-in" maxlength="60" placeholder="' + T('Label (optional)') + '" value="' + esc(q.min_label || '') + '" oninput="window.llSurvey._b.set(' + i + ',\'min_label\', this.value)">'
                + '<input class="sv-in" maxlength="60" placeholder="' + T('Label (optional)') + '" value="' + esc(q.max_label || '') + '" oninput="window.llSurvey._b.set(' + i + ',\'max_label\', this.value)"></div>';
        }
        return '<div class="svb-q" data-i="' + i + '">'
            + '<div class="svb-row"><input class="sv-in svb-label" maxlength="300" placeholder="' + T('Question') + '" value="' + esc(q.label) + '" oninput="window.llSurvey._b.set(' + i + ',\'label\', this.value)">'
            + typeSelect(q, i) + '</div>'
            + '<input class="sv-in svb-help" maxlength="500" placeholder="' + T('Help text (optional)') + '" value="' + esc(q.help || '') + '" oninput="window.llSurvey._b.set(' + i + ',\'help\', this.value)">'
            + opts
            + '<div class="svb-foot">'
            + '<button type="button" class="svb-ib" aria-label="' + T('Move up') + '"' + (i ? '' : ' disabled') + ' onclick="window.llSurvey._b.move(' + i + ',-1)">↑</button>'
            + '<button type="button" class="svb-ib" aria-label="' + T('Move down') + '"' + (i < n - 1 ? '' : ' disabled') + ' onclick="window.llSurvey._b.move(' + i + ',1)">↓</button>'
            + '<button type="button" class="svb-ib" aria-label="' + T('Duplicate') + '" onclick="window.llSurvey._b.dup(' + i + ')">⧉</button>'
            + '<button type="button" class="svb-ib" data-armed="0" aria-label="' + T('Delete question') + '" onclick="window.llSurvey._b.del(' + i + ', this)">🗑</button>'
            + '<label class="svb-req"><input type="checkbox"' + (q.required ? ' checked' : '') + ' onchange="window.llSurvey._b.set(' + i + ',\'required\', this.checked)"> ' + T('Required') + '</label>'
            + '</div></div>';
    }
    function drawBuilder() {
        if (!B || !B.mount) return;
        var st = B.state, se = st.settings;
        paintHeader();
        if (B.preview) {
            B.mount.innerHTML = '<div class="svb">'
                + card({ id: 'preview', survey: Object.assign({}, st, st.settings,
                        { questions: st.questions.filter(function (q) { return (q.label || '').trim(); }) }) }, { preview: true })
                + '</div>';
            return;
        }
        var cvu = B.cover && B.cover.url;
        B.mount.innerHTML = '<div class="svb">'
            + '<div class="svb-cover">'
            +   (cvu ? '<img src="' + esc(window._cdnMicro ? window._cdnMicro(cvu) : cvu) + '" alt="">' : '')
            +   '<span class="svb-cover-btn">🖼 ' + T(B.coverBusy ? 'Uploading…' : (cvu ? 'Change picture' : 'Add a picture'))
            +     '<input type="file" accept="image/*" aria-label="' + T('Choose a cover picture') + '" onchange="window.llSurvey._b.cover(this)"></span>'
            +   (cvu ? '<button type="button" class="svb-ib" aria-label="' + T('Remove picture') + '" onclick="window.llSurvey._b.coverRm()">✕</button>' : '')
            + '</div>'
            + (B.responses ? '<div class="sv-help">' + B.responses + ' ' + T(B.responses === 1 ? 'response so far' : 'responses so far') + ' — ' + T('answers stay with each question when you reword or move it.') + '</div>' : '')
            + '<input class="sv-in svb-title" maxlength="200" placeholder="' + T('Form title') + '" value="' + esc(st.title) + '" oninput="window.llSurvey._b.top(\'title\', this.value)">'
            + '<textarea class="sv-in sv-ta" rows="2" maxlength="2000" placeholder="' + T('Description (optional)') + '" oninput="window.llSurvey._b.top(\'description\', this.value)">' + esc(st.description) + '</textarea>'
            + st.questions.map(function (q, i) { return qEditor(q, i, st.questions.length); }).join('')
            + '<div class="svb-add"><span>＋ ' + T('Add question') + '</span>'
            + TYPES.map(function (t) { return '<button type="button" class="svb-chip" onclick="window.llSurvey._b.add(\'' + t.key + '\')">' + t.ic + ' ' + T(t.word) + '</button>'; }).join('')
            + '</div>'
            + '<details class="svb-set"' + (B.openSettings ? ' open' : '') + ' ontoggle="window.llSurvey._b.setOpen(this.open)"><summary>⚙ ' + T('Settings') + '</summary>'
            + '<label class="svb-chk"><input type="checkbox"' + (se.guests ? ' checked' : '') + ' onchange="window.llSurvey._b.st(\'guests\', this.checked)"> ' + T('Let visitors without an account answer') + '</label>'
            + (se.guests ? '<div class="svb-row svb-ind"><span>' + T('Ask visitors for') + '</span><select class="sv-in" onchange="window.llSurvey._b.st(\'guest_identity\', this.value)">'
                + [['name', 'Their name'], ['name_email', 'Their name and email'], ['none', 'Nothing']].map(function (o) {
                    return '<option value="' + o[0] + '"' + (se.guest_identity === o[0] ? ' selected' : '') + '>' + T(o[1]) + '</option>'; }).join('') + '</select></div>' : '')
            + '<label class="svb-chk"><input type="checkbox"' + (se.multiple ? ' checked' : '') + ' onchange="window.llSurvey._b.st(\'multiple\', this.checked)"> ' + T('Allow more than one response per person') + '</label>'
            + '<div class="svb-row"><span>' + T('Stop taking responses') + '</span><input class="sv-in" type="datetime-local" value="' + esc(se.closes_at ? toLocalInput(se.closes_at) : '') + '" onchange="window.llSurvey._b.st(\'closes_at\', this.value ? new Date(this.value).toISOString() : null)"></div>'
            + '<textarea class="sv-in sv-ta" rows="2" maxlength="500" placeholder="' + T('Message after someone answers (optional)') + '" oninput="window.llSurvey._b.st(\'confirm\', this.value)">' + esc(se.confirm || '') + '</textarea>'
            + '</details>'
            // Long forms scroll; the way to add another stays in reach.
            + '<button type="button" class="svb-addfab" onclick="window.llSurvey._b.toAdd()">＋ ' + T('Add question') + '</button>'
            + '</div>';
    }
    function toLocalInput(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return '';
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
    }
    var BX = {
        cover: function (inp) {
            var f = inp && inp.files && inp.files[0];
            if (inp) inp.value = '';
            if (!f || !window._nfCoverUploadFile) return;
            B.coverBusy = true; drawBuilder();
            window._nfCoverUploadFile(f).then(function (c) {
                if (!B) return;
                B.cover = c; B.coverTouched = true; B.dirty = true;
            }, function (e) { toast((e && e.message) || T('Upload failed')); })
              .then(function () { if (B) { B.coverBusy = false; drawBuilder(); } });
        },
        coverRm: function () { B.cover = null; B.coverTouched = true; B.dirty = true; drawBuilder(); },
        top: function (k, v) { B.state[k] = v; },
        st: function (k, v) { B.state.settings[k] = v; if (k === 'guests') drawBuilder(); },
        set: function (i, k, v) { B.state.questions[i][k] = v; if (k === 'min' || k === 'max') drawBuilder(); },
        setOpen: function (o) { B.openSettings = o; },
        type: function (i, t) {
            var q = B.state.questions[i];
            q.type = t;
            if (OPTION_TYPES[t] && !(q.options || []).length) q.options = ['', ''];
            if (t === 'scale' && q.max == null) { q.min = 1; q.max = 5; }
            drawBuilder();
        },
        opt: function (i, k, v) { B.state.questions[i].options[k] = v; },
        optAdd: function (i) {
            var q = B.state.questions[i];
            if ((q.options || []).length >= 30) return;
            q.options = (q.options || []).concat(['']);
            drawBuilder();
            var ins = B.mount.querySelectorAll('.svb-q[data-i="' + i + '"] .svb-opt input');
            if (ins.length) ins[ins.length - 1].focus();
        },
        optDel: function (i, k) { B.state.questions[i].options.splice(k, 1); drawBuilder(); },
        add: function (t) {
            if (B.state.questions.length >= 50) { toast(T('A form holds up to 50 questions')); return; }
            B.state.questions.push(blankQ(t));
            drawBuilder();
            var qs = B.mount.querySelectorAll('.svb-label');
            if (qs.length) { qs[qs.length - 1].focus(); qs[qs.length - 1].scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        },
        move: function (i, d) {
            var q = B.state.questions, j = i + d;
            if (j < 0 || j >= q.length) return;
            var t = q[i]; q[i] = q[j]; q[j] = t;
            drawBuilder();
        },
        dup: function (i) {
            var c = JSON.parse(JSON.stringify(B.state.questions[i]));
            c.id = '';
            B.state.questions.splice(i + 1, 0, c);
            drawBuilder();
        },
        del: function (i, btn) {
            // Two taps when the form already has answers: they would stop
            // showing for this question.
            if (B.responses && btn.getAttribute('data-armed') !== '1') {
                btn.setAttribute('data-armed', '1'); btn.textContent = T('Delete?'); return;
            }
            B.state.questions.splice(i, 1);
            drawBuilder();
        },
        preview: function (on) { B.preview = !!on; drawBuilder(); },
        toAdd: function () {
            var a = B && B.mount.querySelector('.svb-add');
            if (a) a.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
    };
    // Every edit marks the draft changed, so Cancel can ask before losing it.
    Object.keys(BX).forEach(function (k) {
        if (k === 'setOpen' || k === 'preview' || k === 'toAdd') return;
        var f = BX[k];
        BX[k] = function () { if (B) B.dirty = true; return f.apply(this, arguments); };
    });
    function builderFilled() {
        return !!(B && (B.state.title.trim() || B.state.questions.some(function (q) { return (q.label || '').trim(); })));
    }
    async function saveBuilder() {
        if (!B || B.saving) return false;
        var st = B.state;
        var qs = st.questions.filter(function (q) { return (q.label || '').trim(); }).map(function (q) {
            var c = Object.assign({}, q);
            if (c.options) c.options = c.options.map(function (o) { return (o || '').trim(); }).filter(Boolean);
            return c;
        });
        if (!qs.length) { toast(T('Add a question')); return false; }
        var bad = qs.filter(function (q) { return OPTION_TYPES[q.type] && !(q.options || []).length; })[0];
        if (bad) { toast(T('Add options to') + ' "' + bad.label.slice(0, 40) + '"'); return false; }
        var title = (st.title || '').trim() || qs[0].label.slice(0, 200);
        var payload = { media_type: 'survey', title: title,
                        specs: { title: title, description: st.description, questions: qs, settings: st.settings } };
        var btn = builderDlg().querySelector('[data-act="save"]');
        B.saving = true;
        if (btn) btn.disabled = true;
        try {
            if (B.inComposer && window._llCreateBlock) {
                // In the composer: the strip's own path, so its tile appears or
                // updates and the note's pending items stay in step.
                window._editingBlockId = B.editing || null;
                var made = await window._llCreateBlock(payload);
                if (B.coverTouched && window._nfCoverLink) await window._nfCoverLink((made && made.id) || B.editing, B.cover);
            } else {
                // A live form, edited from its card: saved in place, and the
                // card redrawn on what the server kept.
                var r = await fetch('/api/media/block/' + B.editing, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                var d = await r.json().catch(function () { return {}; });
                if (!r.ok || !d.success) throw new Error(d.error || T('Could not save'));
                var m = REG[B.editing];
                if (B.coverTouched && window._nfCoverLink) {
                    await window._nfCoverLink(B.editing, B.cover);
                    if (m) m.cover = B.cover;
                }
                if (m && d.media) {
                    m.survey = d.media.survey; m.specs = d.media.specs; m.title = d.media.title;
                    redraw(B.editing);
                }
                toast('📋 ' + T('Form saved'));
            }
            B.dirty = false;
            closeBuilder(false);
            return true;
        } catch (e) {
            toast(e.message || T('Could not save'));
            return false;
        } finally {
            if (B) B.saving = false;
            if (btn) btn.disabled = false;
        }
    }
    // ask: Cancel / Escape / back — a changed draft asks first. Nothing is
    // ever written on the way out.
    function closeBuilder(ask) {
        if (ask && B && B.dirty) { askDiscard(true); return false; }
        askDiscard(false);
        if (BDLG) {
            try { if (BDLG.open) BDLG.close(); } catch (e) { BDLG.removeAttribute('open'); }
            BDLG.querySelector('.sv-dlg-body').innerHTML = '';
        }
        document.documentElement.classList.remove('sv-dlg-open');
        B = null;
        return true;
    }

    function signIn() {
        if (window.llMapCardHost && window.llMapCardHost.signIn) { window.llMapCardHost.signIn('form'); return; }
        window.location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search));
    }

    window.llSurvey = {
        tile: tile, card: card, openResponses: openResponses, closeResponses: close,
        openBuilder: openBuilder, builderFilled: builderFilled, saveBuilder: saveBuilder, closeBuilder: closeBuilder,
        refresh: function (id) { if (PSTATE.id === +id) { PSTATE.list = []; load(); } },
        _submit: submit, _edit: function (id) { var m = REG[id]; if (m) { m._svEditing = true; redraw(id); } },
        _again: function (id) { var m = REG[id]; if (m) { m._svSent = false; m.survey = Object.assign({}, m.survey, { my_response: null }); redraw(id); } },
        _step: step, _del: del, _csv: csv, _signIn: signIn, _b: BX
    };

    var css = ''
        + '.sv-tile{position:relative;box-sizing:border-box;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:3px;padding:6px;border-radius:8px;background:linear-gradient(145deg,#7c3aed,#4338ca);color:#fff;text-align:center;flex-shrink:0;}'
        + '.sv-tile-ic{font-size:22px;line-height:1;}'
        + '.sv-tile-t{font-size:11px;font-weight:700;line-height:1.2;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}'
        + '.sv-tile-n{font-size:9.5px;opacity:.85;}'
        + '.sv-tile-r{position:absolute;top:4px;right:4px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#fff;color:#4338ca;font-size:10px;font-weight:800;line-height:16px;}'
        + '.sv-card{box-sizing:border-box;width:100%;background:var(--ll-panel,#fff);color:var(--ll-ink,#111827);border-top:4px solid #6d28d9;border-radius:10px;padding:12px 14px;text-align:left;}'
        + '.sv-head{margin-bottom:8px;}'
        + '.sv-title{font-size:15px;font-weight:800;}'
        + '.sv-desc{font-size:12.5px;color:var(--ll-muted,#6b7280);margin-top:4px;white-space:pre-wrap;}'
        + '.sv-resp-bar{margin-top:8px;border:1px solid #c4b5fd;background:#f5f3ff;color:#5b21b6;border-radius:16px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;}'
        + '.sv-q{padding:9px 0;border-top:1px solid var(--ll-line,#eee);}'
        + '.sv-ql{display:block;font-size:13px;font-weight:700;margin-bottom:5px;}'
        + '.sv-ql i{color:#dc2626;font-style:normal;}'
        + '.sv-help{font-size:11.5px;color:var(--ll-muted,#6b7280);margin:-2px 0 6px;}'
        + '.sv-in{box-sizing:border-box;width:100%;padding:8px 10px;border:1.5px solid var(--ll-line,#ddd);border-radius:8px;font-size:14px;background:var(--ll-field,#fff);color:inherit;font-family:inherit;}'
        + '.sv-ta{resize:vertical;}'
        + '.sv-opts{display:flex;flex-direction:column;gap:5px;}'
        + '.sv-opt{display:flex;align-items:center;gap:8px;font-size:13.5px;cursor:pointer;}'
        + '.sv-opt input[type=radio],.sv-opt input[type=checkbox]{width:18px;height:18px;flex-shrink:0;}'
        + '.sv-opt-other .sv-other{flex:1;padding:5px 8px;}'
        + '.sv-scale{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}'
        + '.sv-scale small{font-size:11px;color:var(--ll-muted,#6b7280);}'
        + '.sv-pts{display:flex;gap:4px;flex-wrap:wrap;}'
        + '.sv-pt input{position:absolute;opacity:0;pointer-events:none;}'
        + '.sv-pt span{display:inline-flex;align-items:center;justify-content:center;min-width:32px;height:32px;border-radius:16px;border:1.5px solid var(--ll-line,#ddd);font-size:13px;font-weight:700;cursor:pointer;}'
        + '.sv-pt input:checked+span{background:#6d28d9;border-color:#6d28d9;color:#fff;}'
        + '.sv-stars .sv-pt span{border:none;font-size:24px;color:#d1d5db;min-width:28px;}'
        + '.sv-stars .sv-pt input:checked+span{background:none;color:#f59e0b;}'
        + '.sv-err{font-size:11.5px;color:#dc2626;margin-top:4px;min-height:0;}'
        + '.sv-err:empty{display:none;}'
        + '.sv-btn{margin-top:10px;border:1.5px solid var(--ll-line,#ddd);background:var(--ll-field,#f9fafb);color:inherit;border-radius:20px;padding:8px 16px;font-size:13px;font-weight:700;cursor:pointer;}'
        + '.sv-btn-primary{background:#6d28d9;border-color:#6d28d9;color:#fff;}'
        + '.sv-btn-danger{color:#dc2626;}'
        + '.sv-btn:disabled{opacity:.6;}'
        + '.sv-note{font-size:13px;color:var(--ll-muted,#6b7280);padding:8px 0;}'
        + '.sv-done{font-size:14px;font-weight:700;color:#047857;padding:6px 0;}'
        // The page's own dialog rule centres with top/left 50% and a
        // translate; these two are full-bleed and centre themselves.
        + 'dialog.sv-panel,dialog.sv-dlg{position:fixed;top:0;left:0;right:0;bottom:0;transform:none;}'
        + 'dialog.sv-panel{position:fixed;inset:0;margin:0;padding:0;border:none;width:100%;height:100%;max-width:100%;max-height:100%;background:transparent;display:none;align-items:flex-end;justify-content:center;}'
        + 'dialog.sv-panel[open]{display:flex;}'
        // hud.css paints every dialog as a panel (!important); this one is a
        // full-screen shade around its box, so it must stay see-through.
        + 'dialog.sv-panel{background:transparent !important;border:none !important;box-shadow:none !important;}'
        + 'dialog.sv-panel::backdrop{background:rgba(2,3,6,.5);}'
        + '@media (min-width:700px){dialog.sv-panel{align-items:center;}}'
        + 'dialog.sv-dlg{margin:0;padding:0;border:none !important;width:100%;max-width:100%;height:100%;max-height:100%;box-sizing:border-box;background:var(--ll-panel,#fff);color:var(--ll-ink,#111827);display:none;flex-direction:column;overflow:hidden;}'
        + 'dialog.sv-dlg[open]{display:flex;}'
        + 'dialog.sv-dlg::backdrop{background:rgba(2,3,6,.5);}'
        + '@media (min-width:700px){dialog.sv-dlg{margin:auto;width:min(760px,94vw);height:90vh;max-height:90vh;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.35);}}'
        // The page's phone rule sizes every dialog to 95% with !important;
        // the builder is the whole screen on a phone, so it must win there.
        + '@media (max-width:699px){dialog.sv-dlg{width:100% !important;max-width:100% !important;height:100% !important;max-height:100% !important;margin:0 !important;padding:0 !important;border-radius:0 !important;}}'
        + '@media (max-width:420px){.sv-hd-word{display:none;}.sv-hd-btn{padding:7px 11px;}}'
        + 'html.sv-dlg-open{overflow:hidden;}'
        + '.sv-dlg-hd{display:flex;align-items:center;gap:8px;padding:calc(10px + env(safe-area-inset-top,0px)) 12px 10px;border-bottom:1px solid var(--ll-line,#eee);flex-shrink:0;}'
        + '.sv-dlg-t{flex:1;min-width:0;text-align:center;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.sv-hd-btn{border:1.5px solid var(--ll-line,#ddd);background:var(--ll-field,#f9fafb);color:inherit;border-radius:18px;padding:7px 13px;font-size:13px;font-weight:700;cursor:pointer;flex-shrink:0;}'
        + '.sv-hd-save{background:#6d28d9;border-color:#6d28d9;color:#fff;}'
        + '.sv-hd-save:disabled{opacity:.6;}'
        + '.sv-hd-danger{background:#dc2626;border-color:#dc2626;color:#fff;}'
        + '.sv-dlg-ask{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#fef3c7;color:#92400e;font-size:13px;font-weight:700;flex-shrink:0;}'
        + '.sv-dlg-ask>span{flex:1;}'
        + '.sv-dlg-ask[hidden]{display:none;}'
        + '.sv-dlg-body{flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 14px calc(14px + env(safe-area-inset-bottom,0px));}'
        + '.svb-addfab{position:sticky;bottom:0;align-self:center;margin-top:4px;border:none;background:#6d28d9;color:#fff;border-radius:20px;padding:9px 18px;font-size:13px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.25);}'
        + '.sv-own{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;}'
        + '.sv-own .sv-resp-bar{margin-top:0;}'
        + '.sv-edit-link{border:none;background:none;color:#6d28d9;font-size:12px;font-weight:700;cursor:pointer;padding:4px 0;}'
        + '.sv-panel-box{width:min(640px,100%);max-height:88vh;display:flex;flex-direction:column;background:var(--ll-panel,#fff);color:var(--ll-ink,#111827);border-radius:16px 16px 0 0;overflow:hidden;padding-bottom:env(safe-area-inset-bottom,0px);}'
        + '@media (min-width:700px){.sv-panel-box{border-radius:16px;}}'
        + '.sv-panel-hd{display:flex;align-items:center;gap:8px;padding:14px 16px 6px;}'
        + '.sv-panel-t{flex:1;font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.sv-panel-n{font-size:12px;color:var(--ll-muted,#6b7280);}'
        + '.sv-x{border:none;background:none;font-size:18px;cursor:pointer;color:inherit;padding:4px 6px;}'
        + '.sv-tabs{display:flex;gap:6px;padding:4px 16px 10px;border-bottom:1px solid var(--ll-line,#eee);}'
        + '.sv-tabs button{border:1.5px solid var(--ll-line,#ddd);background:none;color:inherit;border-radius:16px;padding:5px 12px;font-size:12.5px;font-weight:700;cursor:pointer;}'
        + '.sv-tabs button.on{background:#6d28d9;border-color:#6d28d9;color:#fff;}'
        + '.sv-tabs .sv-csv{margin-left:auto;}'
        + '.sv-panel-body{overflow:auto;padding:6px 16px 18px;}'
        + '.sv-sum{padding:10px 0;border-bottom:1px solid var(--ll-line,#eee);}'
        + '.sv-bar{display:flex;align-items:center;gap:8px;font-size:12.5px;margin:4px 0;}'
        + '.sv-bar-l{width:34%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.sv-bar-track{flex:1;height:10px;border-radius:5px;background:var(--ll-field,#f3f4f6);overflow:hidden;}'
        + '.sv-bar-track span{display:block;height:100%;background:#7c3aed;border-radius:5px;}'
        + '.sv-bar-n{width:28px;text-align:right;font-weight:700;}'
        + '.sv-texts{display:flex;flex-direction:column;gap:4px;font-size:12.5px;max-height:200px;overflow:auto;}'
        + '.sv-texts div{padding:6px 8px;border-radius:8px;background:var(--ll-field,#f9fafb);}'
        + '.sv-nav{display:flex;align-items:center;justify-content:center;gap:14px;padding:8px 0;}'
        + '.sv-nav button{border:1.5px solid var(--ll-line,#ddd);background:none;color:inherit;border-radius:50%;width:34px;height:34px;font-size:18px;cursor:pointer;}'
        + '.sv-who{font-size:13px;font-weight:700;display:flex;flex-direction:column;gap:2px;padding-bottom:6px;}'
        + '.sv-who small{font-weight:400;color:var(--ll-muted,#6b7280);}'
        + '.sv-ans{font-size:13.5px;white-space:pre-wrap;}'
        + '.svb{display:flex;flex-direction:column;gap:8px;padding:4px 2px;text-align:left;}'
        + '.svb-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;}'
        + '.svb-row>.sv-in{flex:1;min-width:120px;}'
        + '.svb-top{justify-content:space-between;}'
        + '.svb-title{font-size:16px;font-weight:700;}'
        + '.svb-cover{display:flex;align-items:center;gap:8px;margin-bottom:8px;}'
        + '.svb-cover img{width:44px;height:44px;border-radius:8px;object-fit:cover;}'
        + '.svb-cover-btn{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:4px;padding:6px 12px;border-radius:16px;border:1px dashed rgba(127,127,127,.5);font-size:12.5px;font-weight:700;cursor:pointer;}'
        + '.svb-cover-btn input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px;}'
        + '.svb-q{border:1.5px solid var(--ll-line,#e5e7eb);border-left:4px solid #7c3aed;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;background:var(--ll-panel,#fff);}'
        + '.svb-label{font-weight:700;}'
        + '.svb-type{flex:0 0 auto!important;min-width:0!important;width:auto;}'
        + '.svb-opts{display:flex;flex-direction:column;gap:4px;}'
        + '.svb-opt{display:flex;align-items:center;gap:6px;}'
        + '.svb-opt .sv-in{flex:1;padding:6px 8px;}'
        + '.svb-mark{width:18px;text-align:center;color:var(--ll-muted,#9ca3af);}'
        + '.svb-num{width:auto!important;flex:0 0 auto!important;min-width:0!important;}'
        + '.svb-foot{display:flex;align-items:center;gap:4px;border-top:1px solid var(--ll-line,#eee);padding-top:6px;}'
        + '.svb-ib{border:none;background:var(--ll-field,#f3f4f6);color:inherit;border-radius:8px;min-width:30px;height:30px;font-size:14px;cursor:pointer;}'
        + '.svb-ib:disabled{opacity:.35;}'
        + '.svb-req{margin-left:auto;font-size:12.5px;font-weight:700;display:flex;align-items:center;gap:5px;}'
        + '.svb-link{border:none;background:none;color:#6d28d9;font-size:12.5px;font-weight:700;cursor:pointer;padding:4px 0;}'
        + '.svb-chk{display:flex;align-items:center;gap:6px;font-size:12.5px;}'
        + '.svb-add{display:flex;flex-wrap:wrap;gap:5px;align-items:center;padding:6px 0;}'
        + '.svb-add>span{width:100%;font-size:12px;font-weight:800;color:var(--ll-muted,#6b7280);}'
        + '.svb-chip{border:1.5px solid var(--ll-line,#ddd);background:var(--ll-field,#fff);color:inherit;border-radius:16px;padding:5px 10px;font-size:12px;cursor:pointer;}'
        + '.svb-set{border:1.5px solid var(--ll-line,#e5e7eb);border-radius:10px;padding:8px 10px;}'
        + '.svb-set summary{font-size:13px;font-weight:700;cursor:pointer;}'
        + '.svb-set>*{margin-top:6px;}'
        + '.svb-ind{padding-left:24px;font-size:12.5px;}';
    var st = document.createElement('style');
    st.id = 'llSurveyCss';
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
})();
