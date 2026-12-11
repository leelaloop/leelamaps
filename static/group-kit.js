/* A group's kit — the card on a group's page (owner, 10-09).
 *
 * "let's consider how a group can have panels, lists, note templates, profile
 * templates, and object templates associated."
 *
 * What the group shares with its people. The group owns what is in it: its
 * admins and mods add and remove things here, members use them, and a public
 * group shows its kit to anyone (open a list, try a template, before joining).
 * Lists and note templates (phase 1), Quick Search panels (phase 2), objects
 * and what the group asks of its members' profiles (phase 3).
 *
 *   llGroupKit.load(groupId, host)   fill `host` (an element on the group page)
 *   llGroupKit.afterJoin(groupId)    just joined: bring the kit in, ask the
 *                                    group's profile questions (skippable;
 *                                    the card keeps offering them)
 *
 * Server: GET /api/groups/<gid>/kit, POST/DELETE …/kit/lists[/<id>],
 * …/kit/templates[/<id>], …/kit/panels[/<id>], …/kit/objects[/<id>],
 * PUT …/kit/profile.
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    }
    function toast(m) { if (window.showToast) window.showToast(m); }
    function jpost(url, body, method) {
        return fetch(url, {method: method || 'POST', headers: {'Content-Type': 'application/json'},
                           body: body ? JSON.stringify(body) : undefined})
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d._ok = r.ok; return d; }); });
    }
    function closeGroupPage() {
        var m = document.getElementById('groupProfileModal');
        if (m && m.open) m.close();
    }

    var CSS = ''
        + '.gk{margin:0 0 16px;padding:12px 14px;border:1.5px solid var(--ll-panel-border,#e5e7eb);border-radius:12px;}'
        + '.gk-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;}'
        + '.gk-t{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--ll-paper-dim,#9ca3af);}'
        + '.gk-hint{font-size:12px;color:var(--ll-paper-dim,#6b7280);line-height:1.45;margin:2px 0 6px;}'
        + '.gk-sec{margin-top:8px;}'
        + '.gk-sh{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:var(--ll-paper,#111827);}'
        + '.gk-sh .gk-add{margin-left:auto;}'
        + '.gk-row{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--ll-panel-border,#f3f4f6);font-size:13px;color:var(--ll-paper,#111827);}'
        + '.gk-row:last-child{border-bottom:none;}'
        + '.gk-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.gk-sub{font-size:11px;color:var(--ll-paper-dim,#9ca3af);}'
        + '.gk-btn{border:1px solid var(--ll-panel-border,#e5e7eb);background:transparent;color:var(--ll-paper,#374151);'
        +   'border-radius:8px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;min-height:0!important;min-width:0!important;line-height:1.3;}'
        + '.gk-btn.gk-x{border:none;color:#ef4444;padding:4px 6px;}'
        + '.gk-add{border-style:dashed;}'
        + '.gk-empty{font-size:12px;color:var(--ll-paper-dim,#9ca3af);padding:4px 0;}'
        + '.gk-pick{margin:6px 0 4px;padding:6px 8px;border-radius:10px;background:var(--ll-slate,rgba(0,0,0,.04));max-height:220px;overflow:auto;}'
        + '.gk-pick .gk-row{cursor:pointer;}'
        + '.gk-pick-h{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--ll-paper-dim,#9ca3af);margin:6px 0 2px;}';
    function ensureCss() {
        if (document.getElementById('gkCss')) return;
        var st = document.createElement('style');
        st.id = 'gkCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    // ── what the card shows ─────────────────────────────────────────────────
    function listRow(l, kit) {
        var n = l.item_count || 0;
        return '<div class="gk-row" data-list="' + l.id + '">'
            + '<span>🗂️</span><div class="gk-name">' + esc(l.name)
            + '<div class="gk-sub">' + n + ' note' + (n === 1 ? '' : 's')
            + (l.owner_username ? ' · made by @' + esc(l.owner_username) : '') + '</div></div>'
            + '<button type="button" class="gk-btn" data-act="open-list">Open</button>'
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-x" data-act="rm-list" title="Take out of the kit (back to whoever made it)">✕</button>' : '')
            + '</div>';
    }
    function tplRow(t, kit) {
        return '<div class="gk-row" data-tpl="' + t.id + '">'
            + '<span>' + esc(t.emoji || '📝') + '</span><div class="gk-name">' + esc(t.name) + '</div>'
            + '<button type="button" class="gk-btn" data-act="use-tpl">' + (kit.member ? 'Use' : 'Try') + '</button>'
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-x" data-act="rm-tpl" title="Remove the group\'s copy">✕</button>' : '')
            + '</div>';
    }
    function panelRow(p, kit) {
        return '<div class="gk-row" data-panel="' + p.id + '">'
            + '<span>' + esc(p.emoji || '🔎') + '</span><div class="gk-name">' + esc(p.label)
            + '<div class="gk-sub">A Quick Search panel</div></div>'
            + '<button type="button" class="gk-btn" data-act="show-panel">' + (kit.member ? 'Show' : 'Try') + '</button>'
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-x" data-act="rm-panel" title="Remove the group\'s copy">✕</button>' : '')
            + '</div>';
    }
    function objectRow(o, kit) {
        var n = o.quality_count || 0;
        return '<div class="gk-row" data-object="' + o.id + '">'
            + '<span>' + esc(o.emoji || '🧩') + '</span><div class="gk-name">' + esc(o.label)
            + '<div class="gk-sub">' + n + ' qualit' + (n === 1 ? 'y' : 'ies') + (o.approved ? '' : ' · this group\'s') + '</div></div>'
            + (kit.member ? '<button type="button" class="gk-btn" data-act="show-object">Show</button>' : '')
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-x" data-act="rm-object" title="Take out of the kit (back to whoever made it)">✕</button>' : '')
            + '</div>';
    }
    function profileSection(kit) {
        var asks = kit.profile_items || [], todo = kit.profile_todo || [];
        if (!asks.length && !kit.can_edit) return '';
        var rows = asks.map(function (it) {
            return '<div class="gk-row"><span>' + esc(it.type === 'object' ? (it.emoji || '🧩') : '✍️') + '</span><div class="gk-name">'
                + esc(it.type === 'object' ? (it.label || 'Object') : it.title) + '</div></div>';
        }).join('');
        return '<div class="gk-sec" data-sec="profile"><div class="gk-sh"><span>👤</span>Asked on members\' profiles'
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-add" data-act="edit-profile">Edit</button>' : '')
            + '</div><div class="gk-pick-host"></div>'
            + (rows || '<div class="gk-empty">Nothing yet</div>')
            + (kit.member && todo.length
                ? '<div style="margin-top:6px;"><button type="button" class="gk-btn" data-act="answer-profile">Answer ' + todo.length
                  + ' on your profile</button></div>' : '')
            + '</div>';
    }
    function section(title, emoji, kind, rows, kit, empty) {
        return '<div class="gk-sec" data-sec="' + kind + '"><div class="gk-sh"><span>' + emoji + '</span>' + title
            + (kit.can_edit ? '<button type="button" class="gk-btn gk-add" data-act="add-' + kind + '">＋ Add</button>' : '')
            + '</div><div class="gk-pick-host"></div>'
            + (rows || '<div class="gk-empty">' + empty + '</div>') + '</div>';
    }
    function render(host, gid, kit) {
        var lists = kit.lists || [], tpls = kit.templates || [], panels = kit.panels || [];
        var objects = kit.objects || [];
        var empty = !lists.length && !tpls.length && !panels.length && !objects.length
            && !(kit.profile_items || []).length;
        // Nothing in it and nothing to add: no card at all.
        if (empty && !kit.can_edit) { host.innerHTML = ''; return; }
        host.innerHTML = '<div class="gk">'
            + '<div class="gk-h"><span class="gk-t">The group\'s kit</span></div>'
            + (kit.can_edit && empty
                ? '<div class="gk-hint">Panels, lists, templates and objects you add here belong to the group: everyone in it gets them, and admins and mods look after them.</div>' : '')
            + (!kit.member ? '<div class="gk-hint">Shared with everyone in this group. Join to have them in your panels, lists and templates.</div>' : '')
            + section('Quick Search panels', '🔎', 'panel', panels.map(function (p) { return panelRow(p, kit); }).join(''), kit, 'No panels yet')
            + section('Lists', '🗂️', 'list', lists.map(function (l) { return listRow(l, kit); }).join(''), kit, 'No lists yet')
            + section('Note templates', '📝', 'tpl', tpls.map(function (t) { return tplRow(t, kit); }).join(''), kit, 'No templates yet')
            + section('Objects', '🧩', 'object', objects.map(function (o) { return objectRow(o, kit); }).join(''), kit, 'No objects yet')
            + profileSection(kit)
            + '</div>';
        host.onclick = function (e) {
            var b = e.target.closest && e.target.closest('[data-act]');
            if (!b) return;
            var act = b.getAttribute('data-act');
            var row = b.closest('.gk-row');
            var lid = row && +row.getAttribute('data-list'), tid = row && +row.getAttribute('data-tpl');
            var pid = row && +row.getAttribute('data-panel');
            var oid = row && +row.getAttribute('data-object');
            if (act === 'open-list') {
                var l = lists.find(function (x) { return x.id === lid; });
                closeGroupPage();
                if (l && window.openNoteListView) window.openNoteListView(l.id, l.name);
            } else if (act === 'use-tpl') {
                var t = tpls.find(function (x) { return x.id === tid; });
                if (!t) return;
                if (!window.currentUserId && !(window.__llBoot && window.__llBoot.userId)) { toast('Sign in to use a template'); return; }
                closeGroupPage();
                if (window._fabNewNoteFromTemplate) window._fabNewNoteFromTemplate(t.text || '', null, t.emoji, t);
            } else if (act === 'show-panel') {
                var pn = panels.find(function (x) { return x.id === pid; });
                if (!pn) return;
                closeGroupPage();
                if (!kit.member) { if (window._qsTryGroupPanel) window._qsTryGroupPanel(pn); return; }
                // A member's copy comes in with the group's panels; make sure it
                // has (a panel added a moment ago), then show it.
                var go = function () { if (window._switchLayer) window._switchLayer('layer_group_' + pn.id); };
                var have = (window.QS_LAYERS || []).some(function (l) { return l.id === 'layer_group_' + pn.id; });
                if (have || !window._refreshGroupQSLayers) go();
                else window._refreshGroupQSLayers().then(go);
            } else if (act === 'rm-panel') {
                jpost('/api/groups/' + gid + '/kit/panels/' + pid, null, 'DELETE').then(function (d) {
                    if (!d._ok) { toast(d.error || 'Could not remove it'); return; }
                    if (window._refreshGroupQSLayers) window._refreshGroupQSLayers();
                    load(gid, host);
                });
            } else if (act === 'add-panel') {
                openPicker(host, gid, 'panel', b);
            } else if (act === 'show-object') {
                closeGroupPage();
                var goO = function () { if (window._switchLayer) window._switchLayer('layer_mode_' + oid); };
                var haveO = (window.QS_LAYERS || []).some(function (l) { return l.id === 'layer_mode_' + oid; });
                if (haveO || !window._refreshModeQSLayers) goO();
                else Promise.resolve(window._refreshModeQSLayers()).then(function () { setTimeout(goO, 400); });
            } else if (act === 'rm-object') {
                jpost('/api/groups/' + gid + '/kit/objects/' + oid, null, 'DELETE').then(function (d) {
                    if (!d._ok) { toast(d.error || 'Could not remove it'); return; }
                    toast('Back with whoever made it');
                    if (window._refreshModeQSLayers) window._refreshModeQSLayers();
                    load(gid, host);
                });
            } else if (act === 'add-object') {
                openPicker(host, gid, 'object', b);
            } else if (act === 'answer-profile') {
                closeGroupPage();
                if (window._editProfileNote) window._editProfileNote();
            } else if (act === 'edit-profile') {
                openProfileEditor(host, gid, kit, b);
            } else if (act === 'save-profile') {
                saveProfile(host, gid, b);
            } else if (act === 'rm-list') {
                jpost('/api/groups/' + gid + '/kit/lists/' + lid, null, 'DELETE').then(function (d) {
                    if (!d._ok) { toast(d.error || 'Could not remove it'); return; }
                    toast('Back with whoever made it'); load(gid, host);
                });
            } else if (act === 'rm-tpl') {
                jpost('/api/groups/' + gid + '/kit/templates/' + tid, null, 'DELETE').then(function (d) {
                    if (!d._ok) { toast(d.error || 'Could not remove it'); return; }
                    load(gid, host);
                });
            } else if (act === 'add-list') {
                openPicker(host, gid, 'list', b);
            } else if (act === 'add-tpl') {
                openPicker(host, gid, 'tpl', b);
            } else if (act === 'pick') {
                pick(host, gid, b);
            }
        };
    }

    // ── adding: a picker of mine, opened in place under the section ─────────
    var picks = {};       // key → what a picker row adds
    function openPicker(host, gid, kind, btn) {
        var slot = btn.closest('.gk-sec').querySelector('.gk-pick-host');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }       // a second tap closes it
        slot.innerHTML = '<div class="gk-pick"><div class="gk-empty">Loading…</div></div>';
        var me = (window.__llBoot && window.__llBoot.username) || window.currentUsername || null;
        var myId = window.currentUserId || (window.__llBoot && window.__llBoot.userId);
        picks = {};
        var row = function (key, emoji, name, sub) {
            return '<div class="gk-row" data-act="pick" data-key="' + key + '"><span>' + esc(emoji) + '</span><div class="gk-name">'
                + esc(name) + (sub ? '<div class="gk-sub">' + esc(sub) + '</div>' : '') + '</div><span class="gk-sub">＋</span></div>';
        };
        if (kind === 'panel') {
            // My panels: everything in my Quick Search bar but what is not
            // mine to give (games', groups', the per-person Groups panel).
            var mineP = (window.QS_LAYERS || []).filter(function (l) {
                return !l._isGame && !l._isGroupPanel && l.id !== 'layer_groups';
            });
            var htmlP = mineP.length ? '<div class="gk-pick-h">Mine (a copy goes to the group)</div>' : '';
            mineP.forEach(function (l) {
                picks['p' + l.id] = {kind: 'panel', layerId: l.id};
                htmlP += row('p' + l.id, l.emoji || '🔎', l.label, '');
            });
            slot.innerHTML = '<div class="gk-pick">' + (htmlP || '<div class="gk-empty">No panels to add</div>') + '</div>';
            return;
        }
        if (kind === 'object') {
            fetch('/api/object_models').then(function (r) { return r.json(); }).then(function (all) {
                var mineO = (all || []).filter(function (o) { return o.mine && !o.group && !o.seeded; });
                // 10-09: define one right here, in the creator's panel over this page.
                picks['onew'] = {kind: 'object', fresh: true};
                var htmlO = row('onew', '＋', 'Create a new object for the group', 'its own questions, or ones other objects already ask');
                if (mineO.length) htmlO += '<div class="gk-pick-h">Give one of mine (it moves to the group)</div>';
                mineO.forEach(function (o) {
                    picks['o' + o.id] = {kind: 'object', id: o.id};
                    htmlO += row('o' + o.id, o.emoji || '🧩', o.label, o.approved ? 'approved for everyone' : 'waiting for approval');
                });
                slot.innerHTML = '<div class="gk-pick">' + htmlO + '</div>';
            }).catch(function () { slot.innerHTML = ''; toast('Could not load your objects'); });
            return;
        }
        if (kind === 'list') {
            fetch('/api/lists').then(function (r) { return r.json(); }).then(function (all) {
                var mine = (all || []).filter(function (l) { return !l.group && !l.auto_kind && (!me || l.owner_username === me); });
                var html = row('new', '＋', 'A new list for the group', '');
                picks['new'] = {kind: 'list', fresh: true};
                if (mine.length) html += '<div class="gk-pick-h">Give one of mine</div>';
                mine.forEach(function (l) {
                    picks['l' + l.id] = {kind: 'list', id: l.id, name: l.name};
                    html += row('l' + l.id, '🗂️', l.name, (l.item_count || 0) + ' notes · moves to the group');
                });
                slot.innerHTML = '<div class="gk-pick">' + html + '</div>';
            }).catch(function () { slot.innerHTML = ''; toast('Could not load your lists'); });
        } else {
            fetch('/api/templates').then(function (r) { return r.json(); }).then(function (all) {
                var mine = (all || []).filter(function (t) { return !t.group && t.user_id != null && t.user_id === myId; });
                var html = '';
                if (mine.length) html += '<div class="gk-pick-h">Mine (a copy goes to the group)</div>';
                mine.forEach(function (t) {
                    picks['t' + t.id] = {kind: 'tpl', id: t.id};
                    html += row('t' + t.id, t.emoji || '📝', t.name, '');
                });
                var built = (window._BUILTIN_TEMPLATES || []).filter(function (t) { return !t._section && t.name; });
                if (built.length) html += '<div class="gk-pick-h">Built in</div>';
                built.forEach(function (t, i) {
                    picks['b' + i] = {kind: 'tpl', body: t};
                    html += row('b' + i, t.emoji || '📝', t.name, '');
                });
                slot.innerHTML = '<div class="gk-pick">' + (html || '<div class="gk-empty">No templates to add</div>') + '</div>';
            }).catch(function () { slot.innerHTML = ''; toast('Could not load templates'); });
        }
    }
    function pick(host, gid, el) {
        var p = picks[el.getAttribute('data-key')];
        if (!p) return;
        var req;
        if (p.kind === 'object' && p.fresh) {
            if (!window.llObjectCreator) { toast('Could not open the object creator'); return; }
            var gname = (host.querySelector('.gk') && host.getAttribute('data-gname')) || '';
            window.llObjectCreator.open({groupId: gid, groupName: gname, onSaved: function (d) {
                toast('🧩 ' + (d.label || 'It') + ' is the group\'s now');
                if (window._refreshModeQSLayers) window._refreshModeQSLayers();
                load(gid, host);
            }});
            return;
        } else if (p.kind === 'object') {
            req = jpost('/api/groups/' + gid + '/kit/objects', {concept_id: p.id});
        } else if (p.kind === 'panel') {
            var body = window._qsPanelPayload ? window._qsPanelPayload(p.layerId) : null;
            if (!body) { toast('Could not read that panel'); return; }
            req = jpost('/api/groups/' + gid + '/kit/panels', body);
        } else if (p.kind === 'list' && p.fresh) {
            var name = window.prompt('Name the group\'s new list');
            if (!name || !name.trim()) return;
            req = jpost('/api/groups/' + gid + '/kit/lists', {name: name.trim()});
        } else if (p.kind === 'list') {
            req = jpost('/api/groups/' + gid + '/kit/lists', {list_id: p.id});
        } else if (p.id) {
            req = jpost('/api/groups/' + gid + '/kit/templates', {template_id: p.id});
        } else {
            req = jpost('/api/groups/' + gid + '/kit/templates', {template: p.body});
        }
        req.then(function (d) {
            if (!d._ok) { toast(d.error || 'Could not add it'); return; }
            toast(p.kind === 'list' ? '🗂️ The group has it now' : p.kind === 'panel' ? '🔎 Added to the group' : '📝 Added to the group');
            if (p.kind === 'panel' && window._refreshGroupQSLayers) window._refreshGroupQSLayers();
            if (p.kind === 'object' && window._refreshModeQSLayers) window._refreshModeQSLayers();
            load(gid, host);
        });
    }

    // ── what the group asks of profiles: edited in place ────────────────────
    function openProfileEditor(host, gid, kit, btn) {
        var slot = btn.closest('.gk-sec').querySelector('.gk-pick-host');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        var asks = kit.profile_items || [];
        var texts = asks.filter(function (i) { return i.type !== 'object'; }).map(function (i) { return i.title; });
        var asked = {};
        asks.forEach(function (i) { if (i.type === 'object') asked[i.concept_id] = 1; });
        var html = '<div class="gk-pick"><div class="gk-pick-h">Questions (up to six)</div>';
        for (var i = 0; i < 6; i++) {
            html += '<input type="text" class="gk-q" maxlength="60" placeholder="' + (i === 0 ? 'e.g. What do you play?' : '') + '" value="'
                + esc(texts[i] || '') + '" style="width:100%;box-sizing:border-box;margin:3px 0;padding:6px 8px;border-radius:8px;'
                + 'border:1px solid var(--ll-panel-border,#e5e7eb);background:transparent;color:inherit;font-size:13px;">';
        }
        var objs = kit.objects || [];
        if (objs.length) {
            html += '<div class="gk-pick-h">The group\'s objects to add to a profile</div>';
            objs.forEach(function (o) {
                html += '<label class="gk-row" style="cursor:pointer;"><input type="checkbox" class="gk-qo" value="' + o.id + '"'
                    + (asked[o.id] ? ' checked' : '') + '><span>' + esc(o.emoji || '🧩') + '</span><span class="gk-name">' + esc(o.label) + '</span></label>';
            });
        }
        html += '<div style="margin-top:6px;text-align:right;"><button type="button" class="gk-btn" data-act="save-profile">Save</button></div></div>';
        slot.innerHTML = html;
    }
    function saveProfile(host, gid, btn) {
        var box = btn.closest('.gk-pick');
        var items = [];
        box.querySelectorAll('.gk-q').forEach(function (inp) {
            var t = inp.value.trim();
            if (t) items.push({title: t});
        });
        box.querySelectorAll('.gk-qo').forEach(function (cb) {
            if (cb.checked) items.push({type: 'object', concept_id: +cb.value});
        });
        jpost('/api/groups/' + gid + '/kit/profile', {items: items}, 'PUT').then(function (d) {
            if (!d._ok) { toast(d.error || 'Could not save'); return; }
            toast(items.length ? '👤 Members will be asked' : 'Nothing asked any more');
            load(gid, host);
        });
    }

    // Just joined: the kit arrives (panels, modes) and the group's profile
    // questions are asked once — skippable, and the card keeps the offer.
    function afterJoin(gid) {
        if (window._refreshGroupQSLayers) window._refreshGroupQSLayers();
        if (window._refreshModeQSLayers) window._refreshModeQSLayers();
        fetch('/api/groups/' + gid + '/kit').then(function (r) { return r.ok ? r.json() : null; }).then(function (kit) {
            if (!kit || !(kit.profile_todo || []).length || !window._editProfileNote) return;
            var name = (kit.group && kit.group.name) || 'The group';
            setTimeout(function () {
                closeGroupPage();
                toast('👤 ' + name + ' asks a few things for your profile');
                window._editProfileNote();
            }, 900);
        }).catch(function () {});
    }

    // ── fill ────────────────────────────────────────────────────────────────
    function load(gid, host) {
        if (!host) return;
        ensureCss();
        fetch('/api/groups/' + gid + '/kit').then(function (r) {
            if (!r.ok) { host.innerHTML = ''; return null; }
            return r.json();
        }).then(function (kit) {
            if (!kit) return;
            // The page may have moved on to another group while this loaded.
            if (host.getAttribute('data-gid') && +host.getAttribute('data-gid') !== +gid) return;
            if (kit.group && kit.group.name) host.setAttribute('data-gname', kit.group.name);
            render(host, gid, kit);
        }).catch(function () { host.innerHTML = ''; });
    }

    window.llGroupKit = {load: load, afterJoin: afterJoin};
})();
