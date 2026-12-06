// Project dashboard front end: sign-in, project tiles, board/list views,
// item detail with checklists, quick capture. Talks to /api/*.
(function () {
  'use strict';

  // ---------------- constants ----------------
  const STATUSES = [
    { key: 'ideas', label: 'Ideas' },
    { key: 'planned', label: 'Planned' },
    { key: 'in_progress', label: 'In progress' },
    { key: 'done', label: 'Done' },
  ];
  const STATUS_LABEL = Object.fromEntries(STATUSES.map(s => [s.key, s.label]));
  const TYPES = [
    { key: 'idea', label: 'Idea' },
    { key: 'task', label: 'Task' },
    { key: 'feature', label: 'Feature' },
    { key: 'bug', label: 'Bug' },
  ];
  const TYPE_LABEL = Object.fromEntries(TYPES.map(t => [t.key, t.label]));
  const COLORS = { teal: '#1D9E75', purple: '#7F77DD', coral: '#D85A30', blue: '#378ADD', amber: '#BA7517', pink: '#D4537E', green: '#639922', gray: '#888780' };
  const DONE_PREVIEW = 8;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');

  // ---------------- state ----------------
  const S = {
    projects: [], inbox: 0, loadedProjects: false,
    items: [], itemsFor: null,
    view: localStorage.getItem('pm.view') || 'board',
    typeFilter: '', search: '', showAllDone: false,
  };
  function setPref(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ---------------- HTTP ----------------
  let onUnauthed = null;
  async function api(path, opts = {}) {
    let r;
    try {
      r = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    } catch (e) { throw new Error('No connection to the server. Check your internet and try again.'); }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && onUnauthed && !path.startsWith('/api/login') && !path.startsWith('/api/setup')) onUnauthed();
    if (!r.ok) throw Object.assign(new Error((j && j.error) || `Request failed (${r.status})`), { status: r.status });
    return j || {};
  }
  const get = p => api(p);
  const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b || {}) });
  const patch = (p, b) => api(p, { method: 'PATCH', body: JSON.stringify(b || {}) });
  const del = p => api(p, { method: 'DELETE' });

  // ---------------- toast ----------------
  let toastT;
  function toast(msg, bad) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), bad ? 4200 : 2200);
  }
  const fail = e => toast(e.message || 'Something went wrong', true);

  // ---------------- time ----------------
  function ago(ts) {
    if (!ts) return 'No activity';
    const s = (Date.now() - new Date(ts).getTime()) / 1000;
    if (s < 60) return 'Just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 172800) return 'Yesterday';
    if (s < 86400 * 14) return `${Math.floor(s / 86400)} days ago`;
    if (s < 86400 * 60) return `${Math.floor(s / 604800)} weeks ago`;
    return new Date(ts).toLocaleDateString();
  }
  const fmtDate = ts => ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

  // ---------------- sign-in ----------------
  function showAuth(info) {
    return new Promise(resolve => {
      $$('.auth').forEach(n => n.remove());
      const box = document.createElement('div'); box.className = 'auth'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      const token = new URLSearchParams(location.search).get('setup') || '';
      const setup = info && info.setupNeeded;
      if (setup && !token) {
        box.innerHTML = `<form onsubmit="return false"><h1>Not set up yet</h1><p>No password has been created for this site. Open the one-time setup link to create it.</p></form>`;
      } else if (setup) {
        box.innerHTML = `<form id="authF"><h1>Create your password</h1><p>This is the only account for this dashboard. Use at least 12 characters.</p>
          <label class="f">New password<input type="password" id="authP" autocomplete="new-password" required minlength="12"></label>
          <label class="f">Type it again<input type="password" id="authP2" autocomplete="new-password" required minlength="12"></label>
          <div class="err" id="authErr" role="alert"></div><button class="btn pri" type="submit">Create password and sign in</button></form>`;
      } else {
        box.innerHTML = `<form id="authF">${info && info.message ? `<p class="err">${esc(info.message)}</p>` : ''}<h1>Sign in</h1><p>Your projects, ideas and to-dos.</p>
          <label class="f">Email<input type="email" id="authE" autocomplete="username" required></label>
          <label class="f">Password<input type="password" id="authP" autocomplete="current-password" required></label>
          <div class="err" id="authErr" role="alert"></div><button class="btn pri" type="submit">Sign in</button></form>`;
      }
      document.body.appendChild(box);
      const f = $('#authF', box); if (!f) return;
      $('input', f).focus();
      f.onsubmit = async e => {
        e.preventDefault();
        const err = $('#authErr', box); err.textContent = '';
        const btn = $('button[type=submit]', f); btn.disabled = true;
        try {
          let s;
          if (setup) {
            const p = $('#authP', box).value;
            if (p !== $('#authP2', box).value) throw new Error('The two passwords don’t match.');
            s = await post('/api/setup', { token, password: p });
            history.replaceState(null, '', location.pathname + location.hash);
          } else {
            s = await post('/api/login', { email: $('#authE', box).value, password: $('#authP', box).value });
          }
          box.remove(); resolve(s);
        } catch (x) { err.textContent = x.message; btn.disabled = false; }
      };
    });
  }

  let reauthing = false;
  onUnauthed = async () => {
    if (reauthing) return; reauthing = true;
    closeAllModals();
    await showAuth({ message: 'You were signed out. Sign in again.' });
    reauthing = false; S.loadedProjects = false; S.itemsFor = null; render();
  };

  // ---------------- modal helper ----------------
  function modal(html, { narrow = false, onClose } = {}) {
    const scrim = document.createElement('div'); scrim.className = 'scrim';
    scrim.innerHTML = `<div class="sheet${narrow ? ' narrow' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    const prevFocus = document.activeElement;
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      scrim.remove(); document.removeEventListener('keydown', onKey, true);
      if (onClose) onClose();
      if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus();
    };
    const onKey = e => { if (e.key === 'Escape' && document.body.lastElementChild === scrim) { e.preventDefault(); e.stopPropagation(); close(); } };
    scrim.addEventListener('mousedown', e => { if (e.target === scrim) close(); });
    document.addEventListener('keydown', onKey, true);
    scrim._close = close;
    document.body.appendChild(scrim);
    return { el: $('.sheet', scrim), close };
  }
  function closeAllModals() { $$('.scrim').forEach(s => s._close ? s._close() : s.remove()); }
  function confirmBox(title, body, okLabel = 'Delete') {
    return new Promise(res => {
      const m = modal(`<div class="sheet-h"><h2>${esc(title)}</h2></div><div class="sheet-b"><p style="margin:0">${esc(body)}</p></div>
        <div class="sheet-f"><span></span><div class="row"><button class="btn" data-x>Cancel</button><button class="btn pri" data-ok style="background:var(--bad);border-color:var(--bad)">${esc(okLabel)}</button></div></div>`,
        { narrow: true, onClose: () => res(false) });
      $('[data-x]', m.el).onclick = () => m.close();
      $('[data-ok]', m.el).onclick = () => { res(true); m.close(); };
      $('[data-x]', m.el).focus();
    });
  }

  // ---------------- data ----------------
  async function loadProjects() {
    const r = await get('/api/projects');
    S.projects = r.projects; S.inbox = r.inbox; S.ov = r.overview; S.loadedProjects = true;
  }
  async function loadItems(pid, archived = false) {
    const r = await get(`/api/items?project=${encodeURIComponent(pid)}${archived ? '&archived=1' : ''}`);
    S.items = r.items; S.itemsFor = pid + (archived ? ':archived' : '');
  }
  const projectById = id => S.projects.find(p => p.id === id);
  function upsertItem(it) {
    const i = S.items.findIndex(x => x.id === it.id);
    if (i >= 0) S.items[i] = it; else S.items.push(it);
  }

  // ---------------- routing ----------------
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [a, b, c] = h.split('/');
    if (a === 'p' && b) return { name: 'project', id: decodeURIComponent(b), archived: c === 'archived' };
    if (a === 'inbox') return { name: 'inbox' };
    if (a === 'archived') return { name: 'archived' };
    return { name: 'home' };
  }
  window.addEventListener('hashchange', () => { S.search = ''; S.typeFilter = ''; S.showAllDone = false; setDrawer(false); render(); });

  let renderSeq = 0;
  async function render() {
    const seq = ++renderSeq;
    const r = route();
    try {
      if (!S.loadedProjects || r.name === 'home' || r.name === 'archived') await loadProjects();
      if (r.name === 'project') await loadItems(r.id, r.archived);
      if (r.name === 'inbox') await loadItems('inbox');
    } catch (e) {
      if (seq !== renderSeq) return;
      if (e.status === 401) return;
      app.innerHTML = `<div class="empty"><h2>Couldn’t load</h2><p>${esc(e.message)}</p><button class="btn" id="retry">Try again</button></div>`;
      $('#retry').onclick = render; return;
    }
    if (seq !== renderSeq) return;
    updateSide();
    if (r.name === 'home') renderHome();
    else if (r.name === 'archived') renderArchived();
    else if (r.name === 'inbox') renderInbox();
    else if (r.name === 'project') {
      const p = projectById(r.id);
      if (!p) { app.innerHTML = `<div class="empty"><h2>Project not found</h2><a class="btn" href="#/">Back to projects</a></div>`; return; }
      renderProject(p, r.archived);
    }
  }
  const rerender = () => { const r = route(); if (r.name === 'project') { const p = projectById(r.id); p && renderProject(p, r.archived); } else if (r.name === 'inbox') renderInbox(); else render(); };

  // ---------------- overview ----------------
  const DAY = 86400000;
  // Active: touched in the last 3 days. Quiet: within 2 weeks. Stalled: older. Planning: nothing beyond ideas yet.
  function health(p) {
    const tracked = p.planned_col + p.doing_col + p.done;
    if (!tracked) return { key: 'planning', label: 'Planning' };
    const age = p.last_active ? Date.now() - new Date(p.last_active).getTime() : Infinity;
    if (age <= 3 * DAY) return { key: 'active', label: 'Active' };
    if (age <= 14 * DAY) return { key: 'quiet', label: 'Quiet' };
    return { key: 'stalled', label: 'Stalled' };
  }
  const dotHtml = p => `<span class="pdot" style="--pc:${p ? (COLORS[p.color] || COLORS.teal) : 'var(--faint)'}" aria-hidden="true"></span>`;

  function splitBar(p) {
    const segs = [['ideas', p.ideas_col], ['planned', p.planned_col], ['doing', p.doing_col], ['done', p.done]];
    const total = segs.reduce((a, [, n]) => a + n, 0);
    const label = `${p.ideas_col} ideas, ${p.planned_col} planned, ${p.doing_col} in progress, ${p.done} done`;
    return `<div class="split" role="img" aria-label="${label}" title="${label}">${total ? segs.filter(([, n]) => n).map(([k, n]) => `<i class="s-${k}" style="flex:${n}"></i>`).join('') : ''}</div>`;
  }

  function projectRow(p) {
    const h = health(p);
    const tracked = p.planned_col + p.doing_col + p.done;
    const pct = tracked ? Math.round(p.done / tracked * 100) + '%' : '—';
    const open = p.total - p.done;
    return `<a class="prow" href="#/p/${encodeURIComponent(p.id)}">
      <span class="pc-name">${dotHtml(p)}<span class="nm">${esc(p.name)}</span></span>
      <span class="pc-health"><span class="hp ${h.key}">${h.label}</span></span>
      <span class="pc-prog">${splitBar(p)}<span class="pct">${pct}</span></span>
      <span class="pc-num">${open}</span>
      <span class="pc-num">${p.doing_col}</span>
      <span class="pc-last">${esc(ago(p.last_active))}</span>
      <span class="pc-meta">${open} open · ${p.doing_col} in progress · ${esc(ago(p.last_active))}</span>
    </a>`;
  }

  const STATUS_WORD = { ideas: 'Ideas', planned: 'Planned', in_progress: 'In progress', done: 'Done' };
  function activityHtml(a) {
    const title = a.item_title || a.detail;
    const q = t => `“${esc(t)}”`;
    const where = a.project_name ? ` in ${esc(a.project_name)}` : (a.item_id ? ' in Inbox' : '');
    let what, rest;
    switch (a.action) {
      case 'item_created': what = 'Added'; rest = `${q(title)}${a.project_name ? ` to ${esc(a.project_name)}` : ' to Inbox'}`; break;
      case 'item_completed': what = 'Completed'; rest = q(title) + where; break;
      case 'item_moved': { const to = (a.detail.split('→')[1] || '').trim(); what = 'Moved'; rest = `${q(title)} to ${esc(STATUS_WORD[to] || to)}`; break; }
      case 'item_filed': what = 'Filed'; rest = `${q(title)} into ${esc(a.project_name || 'a project')}`; break;
      case 'item_archived': what = 'Archived'; rest = q(title) + where; break;
      case 'item_restored': what = 'Restored'; rest = q(title) + where; break;
      case 'item_deleted': what = 'Deleted'; rest = q(a.detail) + where; break;
      case 'project_created': what = 'Created project'; rest = esc(a.project_name || a.detail); break;
      case 'project_archived': what = 'Archived project'; rest = esc(a.project_name || a.detail); break;
      case 'project_restored': what = 'Restored project'; rest = esc(a.project_name || a.detail); break;
      default: what = esc(a.action.replace(/_/g, ' ')); rest = esc(a.detail);
    }
    return `<li class="act"><span class="act-dot" aria-hidden="true"></span><div><span class="act-w">${what}</span> <span class="muted">${rest}</span><div class="act-t">${esc(ago(a.at))}</div></div></li>`;
  }

  function priorityHtml(i) {
    const p = i.project_id ? projectById(i.project_id) : null;
    return `<li class="pri-row" data-id="${esc(i.id)}">
      <input type="checkbox" class="chk" aria-label="Mark ${esc(i.title)} done">
      <div class="grow"><button type="button" class="pri-t">${esc(i.title)}</button>
        <div class="pri-m">${dotHtml(p)}${esc(p ? p.name : 'Inbox')} · ${TYPE_LABEL[i.type]}${i.status === 'in_progress' ? ' · In progress' : ''}</div></div>
    </li>`;
  }

  function renderHome() {
    const active = S.projects.filter(p => !p.archived);
    const ov = S.ov || { totals: {}, priority: [], activity: [] };
    const t = ov.totals;
    const diff = (t.done_week || 0) - (t.done_prev_week || 0);
    const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    document.title = 'Overview · Projects';
    const kpi = (label, value, note, cls = '', href = '') => `<${href ? `a href="${href}"` : 'div'} class="kpi">
        <div class="kpi-l">${label}</div><div class="kpi-v">${value}</div><div class="kpi-n ${cls}">${note}</div></${href ? 'a' : 'div'}>`;
    app.innerHTML = `
      <div class="ov-head">
        <div class="grow"><h1>Overview</h1><p class="sub">${esc(today)} · ${active.length} active project${active.length === 1 ? '' : 's'}</p></div>
        <button class="btn" type="button" id="newProj">+ New project</button>
        <button class="btn pri hide-sm" type="button" data-qa>+ Quick add <kbd>N</kbd></button>
      </div>
      <section class="kpis" aria-label="Summary">
        ${kpi('Open items', t.open ?? 0, `across ${active.length} project${active.length === 1 ? '' : 's'}`)}
        ${kpi('In progress', t.doing ?? 0, t.doing_high ? `${t.doing_high} marked high priority` : 'none marked high priority')}
        ${kpi('Done, last 7 days', t.done_week ?? 0, diff > 0 ? `▲ ${diff} vs the week before` : diff < 0 ? `▼ ${-diff} vs the week before` : 'same as the week before', diff > 0 ? 'up' : diff < 0 ? 'down' : '')}
        ${kpi('Inbox', S.inbox, S.inbox ? 'waiting to be filed' : 'all filed', S.inbox ? 'warn' : '', '#/inbox')}
      </section>
      <div class="ov-grid">
        <section class="panel">
          <div class="panel-h"><h2>Projects</h2>
            <div class="legend" aria-hidden="true"><span><i class="s-ideas"></i>Ideas</span><span><i class="s-planned"></i>Planned</span><span><i class="s-doing"></i>In progress</span><span><i class="s-done"></i>Done</span></div></div>
          ${active.length ? `<div class="ptable">
            <div class="prow phead-row" aria-hidden="true"><span>Project</span><span>Health</span><span>Progress</span><span class="pc-num">Open</span><span class="pc-num">Doing</span><span class="pc-last">Last activity</span></div>
            ${active.map(projectRow).join('')}
          </div>` : `<div class="empty"><h2>Start your first project</h2><p>Projects hold your ideas, to-dos and features for one build.</p><button class="btn pri" type="button" data-newp>+ New project</button></div>`}
        </section>
        <div class="ov-side">
          <section class="panel pad"><h2>High priority</h2>
            ${ov.priority.length ? `<ul class="plist">${ov.priority.map(priorityHtml).join('')}</ul>` : '<p class="muted small">No high-priority items open.</p>'}
          </section>
          <section class="panel pad"><h2>Recent activity</h2>
            ${ov.activity.length ? `<ul class="alist">${ov.activity.map(activityHtml).join('')}</ul>` : '<p class="muted small">Nothing yet.</p>'}
          </section>
        </div>
      </div>
      <button class="fab" type="button" aria-label="Quick add" data-fab>+</button>`;
    $('#newProj').onclick = () => projectForm();
    const np = $('[data-newp]'); if (np) np.onclick = () => projectForm();
    $('[data-qa]').onclick = () => quickAdd();
    $('[data-fab]').onclick = () => quickAdd();
    $$('.pri-row').forEach(row => {
      const id = row.dataset.id;
      $('.pri-t', row).onclick = () => { S.items = ov.priority; openItem(id); };
      $('.chk', row).onchange = async e => {
        e.target.disabled = true;
        try { await patch(`/api/items?id=${encodeURIComponent(id)}`, { status: 'done' }); toast('Marked done'); render(); }
        catch (x) { e.target.checked = false; e.target.disabled = false; fail(x); }
      };
    });
  }

  // ---------------- sidebar ----------------
  function updateSide() {
    const r = route();
    $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === r.name));
    const c = $('#inboxCount'); c.hidden = !S.inbox; c.textContent = S.inbox;
    const active = S.projects.filter(p => !p.archived);
    $('#projNav').innerHTML = active.length
      ? active.map(p => `<a href="#/p/${encodeURIComponent(p.id)}" class="${r.name === 'project' && r.id === p.id ? 'on' : ''}">${dotHtml(p)}<span>${esc(p.name)}</span></a>`).join('')
      : '<p class="side-empty">No projects yet</p>';
  }
  function setDrawer(open) {
    $('#side').classList.toggle('open', open);
    $('#sideScrim').hidden = !open;
    $('#navBtn').setAttribute('aria-expanded', String(open));
  }

  function renderArchived() {
    const arch = S.projects.filter(p => p.archived);
    document.title = 'Archived projects';
    app.innerHTML = `<div class="phead"><a class="btn ghost icon" href="#/" aria-label="Back">←</a><div class="title"><h1>Archived projects</h1></div></div>
      ${arch.length ? `<div class="lrows">${arch.map(p => `<div class="lrow" data-id="${esc(p.id)}" style="cursor:default">
        <span class="ttl">${esc(p.name)} <span class="muted" style="font-size:13px">· ${p.total} items</span></span>
        <div class="side"><button class="btn sm" data-restore>Restore</button><button class="btn sm danger" data-delete>Delete</button></div></div>`).join('')}</div>`
        : `<div class="empty"><p>No archived projects.</p></div>`}`;
    $$('[data-restore]').forEach(b => b.onclick = async () => {
      const id = b.closest('[data-id]').dataset.id;
      try { await patch(`/api/projects?id=${encodeURIComponent(id)}`, { archived: false }); toast('Project restored'); render(); } catch (x) { fail(x); }
    });
    $$('[data-delete]').forEach(b => b.onclick = async () => {
      const id = b.closest('[data-id]').dataset.id; const p = projectById(id);
      if (!await confirmBox('Delete project?', `“${p.name}” and all ${p.total} of its items will be deleted for good. This can’t be undone.`)) return;
      try { await del(`/api/projects?id=${encodeURIComponent(id)}`); toast('Project deleted'); render(); } catch (x) { fail(x); }
    });
  }

  // ---------------- project ----------------
  function filtered() {
    const s = S.search.trim().toLowerCase();
    return S.items.filter(i => (!S.typeFilter || i.type === S.typeFilter) &&
      (!s || i.title.toLowerCase().includes(s) || i.notes.toLowerCase().includes(s) || i.checklist.some(c => c.text.toLowerCase().includes(s))));
  }
  const byPos = (a, b) => a.position - b.position;
  const byDoneDesc = (a, b) => new Date(b.completed_at || b.updated_at) - new Date(a.completed_at || a.updated_at);

  function cardHtml(i) {
    const n = i.checklist.length, d = i.checklist.filter(c => c.done).length;
    const done = i.status === 'done';
    const showSteps = !done && n > 0 && n <= 4 && i.status === 'in_progress';
    return `<div class="card ${i.type}${done ? ' done' : ''}" data-id="${esc(i.id)}" tabindex="0" role="button" aria-label="${esc(i.title)}">
      <div class="ct"><input type="checkbox" class="chk no-drag" ${done ? 'checked' : ''} aria-label="Mark ${esc(i.title)} done"><div class="ttl">${esc(i.title)}</div></div>
      ${showSteps ? `<div class="steps">${i.checklist.map(c => `<div class="${c.done ? 'd' : ''}"><span aria-hidden="true">${c.done ? '☑' : '☐'}</span>${esc(c.text)}</div>`).join('')}</div>` : ''}
      ${!done ? `<div class="cm"><span class="tag ${i.type}">${TYPE_LABEL[i.type]}</span>${i.priority === 'high' ? '<span class="tag prio">High</span>' : ''}${n ? `<span>☑ ${d}/${n}</span>` : ''}${i.notes ? '<span title="Has notes">¶</span>' : ''}</div>` : ''}
      ${!done && n ? `<div class="mini"><i style="width:${Math.round(d / n * 100)}%"></i></div>` : ''}
    </div>`;
  }

  function toolbarHtml(p, archived) {
    return `<div class="toolbar">
      ${archived ? '' : `<div class="seg" role="group" aria-label="View"><button type="button" data-view="board" class="${S.view === 'board' ? 'on' : ''}">Board</button><button type="button" data-view="list" class="${S.view === 'list' ? 'on' : ''}">List</button></div>`}
      <div class="chips" role="group" aria-label="Filter by type">${TYPES.map(t => `<button type="button" class="chip ${S.typeFilter === t.key ? 'on' : ''}" data-type="${t.key}">${t.label}</button>`).join('')}</div>
      <input type="search" id="search" placeholder="Search this project" value="${esc(S.search)}" aria-label="Search this project">
    </div>`;
  }

  function renderProject(p, archived) {
    document.title = p.name + ' · Projects';
    const items = filtered();
    let body;
    if (archived) body = listHtml(items, true);
    else if (S.view === 'list') body = listHtml(items, false);
    else body = `<div class="coltabs" role="group" aria-label="Jump to column">${STATUSES.map(s => `<button type="button" data-jump="${s.key}">${s.label} <span>${items.filter(i => i.status === s.key).length}</span></button>`).join('')}</div>
      <div class="board">${STATUSES.map(s => {
      let col = items.filter(i => i.status === s.key);
      col = s.key === 'done' ? col.sort(byDoneDesc) : col.sort(byPos);
      const total = col.length;
      if (s.key === 'done' && !S.showAllDone) col = col.slice(0, DONE_PREVIEW);
      return `<section class="col" aria-label="${s.label}"><div class="col-h"><span>${s.label}</span><span class="n">${total}</span></div>
        <div class="col-list" data-status="${s.key}">${col.map(cardHtml).join('')}</div>
        ${s.key === 'done' && total > DONE_PREVIEW ? `<button class="more" data-more>${S.showAllDone ? 'Show fewer' : `Show ${total - DONE_PREVIEW} more`}</button>` : ''}
        ${s.key !== 'done' ? `<button class="col-add" data-add="${s.key}">+ Add</button>` : ''}</section>`;
    }).join('')}</div>`;

    app.innerHTML = `<div class="phead">
        <a class="btn ghost icon" href="${archived ? `#/p/${encodeURIComponent(p.id)}` : '#/'}" aria-label="Back">←</a>
        <div class="title"><h1>${esc(p.name)}${archived ? ' · archived items' : ''}</h1>${p.description && !archived ? `<p>${esc(p.description)}</p>` : ''}</div>
        ${archived ? '' : `<div class="row"><button class="btn pri hide-sm" data-add="">+ Add item</button>
        <div class="menu-wrap"><button class="btn icon" id="pmenuBtn" aria-label="Project options" aria-haspopup="true">⋯</button>
          <div class="menu" id="pmenu" hidden>
            <button data-pact="edit">Edit project</button>
            <button data-pact="pin">${p.pinned ? 'Unpin' : 'Pin to top'}</button>
            <button data-pact="archivedItems">Archived items</button>
            <button data-pact="archive" class="danger">Archive project</button>
          </div></div></div>`}
      </div>
      ${toolbarHtml(p, archived)}
      ${S.items.length === 0 && !archived ? `<div class="empty"><h2>Nothing here yet</h2><p>Add an idea, a to-do or a feature to get started.</p></div>` : ''}
      ${body}
      ${archived ? '' : '<button class="fab" type="button" aria-label="Add item" data-fab>+</button>'}`;

    wireToolbar(p, archived);
    wireCards(p);
    if (!archived && S.view === 'board') wireDrag(p);
    $$('[data-add]').forEach(b => b.onclick = () => quickAdd({ projectId: p.id, status: b.dataset.add || undefined }));
    const fab = $('[data-fab]'); if (fab) fab.onclick = () => quickAdd({ projectId: p.id });
    $$('[data-jump]').forEach(b => b.onclick = () => { const c = $(`.col-list[data-status="${b.dataset.jump}"]`); if (c) c.parentElement.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }); });
    const board = $('.board');
    if (board) board.addEventListener('scroll', () => {
      const i = Math.round(board.scrollLeft / (board.firstElementChild.getBoundingClientRect().width + 10));
      $$('[data-jump]').forEach((b, j) => b.classList.toggle('on', j === i));
    }, { passive: true });
    const firstTab = $('[data-jump]'); if (firstTab) firstTab.classList.add('on');
    const more = $('[data-more]'); if (more) more.onclick = () => { S.showAllDone = !S.showAllDone; renderProject(p, archived); };
    if (!archived) wireProjectMenu(p);
  }

  function listHtml(items, archived) {
    if (archived) {
      if (!items.length) return `<div class="empty"><p>No archived items.</p></div>`;
      return `<div class="lrows">${items.map(i => `<div class="lrow" data-id="${esc(i.id)}">
        <span class="ttl">${esc(i.title)}</span><div class="side"><span class="tag ${i.type}">${TYPE_LABEL[i.type]}</span><button class="btn sm no-open" data-unarchive>Restore</button></div></div>`).join('')}</div>`;
    }
    return STATUSES.map(s => {
      let rows = items.filter(i => i.status === s.key);
      if (!rows.length) return '';
      rows = s.key === 'done' ? rows.sort(byDoneDesc) : rows.sort(byPos);
      const total = rows.length;
      if (s.key === 'done' && !S.showAllDone) rows = rows.slice(0, DONE_PREVIEW);
      return `<section class="lsec"><h2>${s.label} <span style="font-weight:400">${total}</span></h2><div class="lrows">${rows.map(i => {
        const n = i.checklist.length, d = i.checklist.filter(c => c.done).length;
        return `<div class="lrow ${i.status === 'done' ? 'done' : ''}" data-id="${esc(i.id)}" tabindex="0" role="button">
          <input type="checkbox" class="chk no-open" ${i.status === 'done' ? 'checked' : ''} aria-label="Mark ${esc(i.title)} done">
          <span class="ttl">${esc(i.title)}</span>
          <div class="side">${i.priority === 'high' && i.status !== 'done' ? '<span class="tag prio">High</span>' : ''}<span class="tag type ${i.type}">${TYPE_LABEL[i.type]}</span>${n ? `<span>☑ ${d}/${n}</span>` : ''}</div></div>`;
      }).join('')}</div>${s.key === 'done' && total > DONE_PREVIEW ? `<button class="more" data-more>${S.showAllDone ? 'Show fewer' : `Show ${total - DONE_PREVIEW} more`}</button>` : ''}</section>`;
    }).join('') || `<div class="empty"><p>No items match.</p></div>`;
  }

  function wireToolbar(p, archived) {
    $$('[data-view]').forEach(b => b.onclick = () => { S.view = b.dataset.view; setPref('pm.view', S.view); renderProject(p, archived); });
    $$('[data-type]').forEach(b => b.onclick = () => { S.typeFilter = S.typeFilter === b.dataset.type ? '' : b.dataset.type; renderProject(p, archived); });
    const s = $('#search');
    s.oninput = () => {
      S.search = s.value; const pos = s.selectionStart;
      renderProject(p, archived);
      const n = $('#search'); n.focus(); n.setSelectionRange(pos, pos);
    };
  }

  function wireCards(p) {
    $$('.card, .lrow[data-id]').forEach(el => {
      const id = el.dataset.id;
      el.addEventListener('click', e => {
        if (e.target.closest('.chk, .no-open')) return;
        openItem(id);
      });
      el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); openItem(id); } });
      const chk = $('.chk', el);
      if (chk) chk.addEventListener('change', () => toggleDone(id, chk.checked));
      const un = $('[data-unarchive]', el);
      if (un) un.onclick = async () => {
        try { await patch(`/api/items?id=${encodeURIComponent(id)}`, { archived: false }); S.items = S.items.filter(i => i.id !== id); toast('Item restored'); rerender(); } catch (x) { fail(x); }
      };
    });
  }

  async function toggleDone(id, done) {
    const it = S.items.find(i => i.id === id); if (!it) return;
    const prev = { status: it.status, completed_at: it.completed_at };
    it.status = done ? 'done' : (it.type === 'idea' ? 'ideas' : 'planned');
    it.completed_at = done ? new Date().toISOString() : null;
    rerender();
    try { upsertItem((await patch(`/api/items?id=${encodeURIComponent(id)}`, { status: it.status })).item); if (done) toast('Marked done'); }
    catch (x) { Object.assign(it, prev); rerender(); fail(x); }
  }

  let sortables = [];
  function wireDrag(p) {
    sortables.forEach(s => s.destroy()); sortables = [];
    if (typeof Sortable === 'undefined') return;
    $$('.col-list').forEach(list => {
      sortables.push(Sortable.create(list, {
        group: 'items', animation: 150, draggable: '.card', filter: '.no-drag', preventOnFilter: false,
        delay: 180, delayOnTouchOnly: true, touchStartThreshold: 6, fallbackTolerance: 4,
        forceFallback: true, fallbackOnBody: true,
        ghostClass: 'sortable-ghost', dragClass: 'sortable-drag', scroll: true, bubbleScroll: true,
        onEnd: async ev => {
          const id = ev.item.dataset.id; const it = S.items.find(i => i.id === id);
          const status = ev.to.dataset.status;
          if (!it || (ev.from === ev.to && ev.oldIndex === ev.newIndex)) return;
          const posOf = el => { const x = el && S.items.find(i => i.id === el.dataset.id); return x ? x.position : null; };
          const a = posOf(ev.item.previousElementSibling), b = posOf(ev.item.nextElementSibling);
          let position = a != null && b != null ? (a + b) / 2 : a != null ? a + 1 : b != null ? b - 1 : 1;
          if (status === 'done') position = undefined; // Done is sorted by completion time
          const prev = { status: it.status, position: it.position, completed_at: it.completed_at };
          it.status = status; if (position !== undefined) it.position = position;
          if (status === 'done' && prev.status !== 'done') it.completed_at = new Date().toISOString();
          if (status !== 'done') it.completed_at = null;
          rerender();
          try { upsertItem((await patch(`/api/items?id=${encodeURIComponent(id)}`, position === undefined ? { status } : { status, position })).item); }
          catch (x) { Object.assign(it, prev); rerender(); fail(x); }
        },
      }));
    });
  }

  function wireProjectMenu(p) {
    const btn = $('#pmenuBtn'), menu = $('#pmenu');
    btn.onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
    $$('[data-pact]', menu).forEach(b => b.onclick = async () => {
      menu.hidden = true;
      const a = b.dataset.pact;
      if (a === 'edit') projectForm(p);
      if (a === 'archivedItems') location.hash = `#/p/${encodeURIComponent(p.id)}/archived`;
      if (a === 'pin') { try { await patch(`/api/projects?id=${encodeURIComponent(p.id)}`, { pinned: !p.pinned }); p.pinned = !p.pinned; toast(p.pinned ? 'Pinned to top' : 'Unpinned'); renderProject(p); } catch (x) { fail(x); } }
      if (a === 'archive') {
        if (!await confirmBox('Archive project?', `“${p.name}” will be hidden from your projects. You can restore it from Archived projects.`, 'Archive')) return;
        try { await patch(`/api/projects?id=${encodeURIComponent(p.id)}`, { archived: true }); toast('Project archived'); location.hash = '#/'; } catch (x) { fail(x); }
      }
    });
  }

  // ---------------- inbox ----------------
  function renderInbox() {
    document.title = 'Inbox · Projects';
    const items = S.items.filter(i => i.status !== 'done').sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const active = S.projects.filter(p => !p.archived);
    app.innerHTML = `<div class="phead"><a class="btn ghost icon" href="#/" aria-label="Back">←</a>
      <div class="title"><h1>Inbox</h1><p>Quick captures waiting to be filed into a project.</p></div>
      <button class="btn pri" data-add>+ Capture</button></div>
      ${items.length ? `<div class="lrows">${items.map(i => `<div class="lrow" data-id="${esc(i.id)}" tabindex="0" role="button">
        <span class="ttl">${esc(i.title)}<br><span class="stamp">${esc(ago(i.created_at))}</span></span>
        <div class="side"><span class="tag type ${i.type}">${TYPE_LABEL[i.type]}</span>
          <select class="no-open" data-file aria-label="File into project"><option value="">File into…</option>${active.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
          <button class="btn sm icon no-open" data-trash aria-label="Delete">×</button></div></div>`).join('')}</div>`
        : `<div class="empty"><h2>Inbox zero</h2><p>Anything you capture without picking a project lands here.</p></div>`}
      <button class="fab" type="button" aria-label="Capture" data-fab>+</button>`;
    $$('.lrow[data-id]').forEach(el => {
      const id = el.dataset.id;
      el.addEventListener('click', e => { if (!e.target.closest('.no-open')) openItem(id); });
      el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === el) openItem(id); });
    });
    $$('[data-file]').forEach(sel => sel.onchange = async () => {
      if (!sel.value) return;
      const id = sel.closest('[data-id]').dataset.id; const p = projectById(sel.value);
      try { await patch(`/api/items?id=${encodeURIComponent(id)}`, { project_id: sel.value }); S.items = S.items.filter(i => i.id !== id); S.inbox = Math.max(0, S.inbox - 1); toast(`Filed into ${p ? p.name : 'project'}`); renderInbox(); }
      catch (x) { fail(x); sel.value = ''; }
    });
    $$('[data-trash]').forEach(b => b.onclick = async () => {
      const id = b.closest('[data-id]').dataset.id; const it = S.items.find(i => i.id === id);
      if (!await confirmBox('Delete this capture?', `“${it.title}” will be deleted for good.`)) return;
      try { await del(`/api/items?id=${encodeURIComponent(id)}`); S.items = S.items.filter(i => i.id !== id); renderInbox(); } catch (x) { fail(x); }
    });
    $('[data-add]').onclick = () => quickAdd({ projectId: null });
    $('[data-fab]').onclick = () => quickAdd({ projectId: null });
  }

  // ---------------- quick add ----------------
  function quickAdd(opts = {}) {
    if ($('.scrim')) return;
    const r = route();
    let projectId = 'projectId' in opts ? opts.projectId : (r.name === 'project' ? r.id : null);
    let type = opts.status === 'ideas' ? 'idea' : (opts.status ? 'task' : (projectId ? 'task' : 'idea'));
    const active = S.projects.filter(p => !p.archived);
    const m = modal(`<form id="qa" autocomplete="off">
      <div class="sheet-h"><h2>Quick add</h2><button type="button" class="btn ghost icon" data-x aria-label="Close">×</button></div>
      <div class="sheet-b">
        <input type="text" id="qaTitle" placeholder="What’s the idea or to-do?" maxlength="200" aria-label="Title" required>
        <div class="typepick" role="group" aria-label="Type">${TYPES.map(t => `<button type="button" class="${t.key} ${t.key === type ? 'on' : ''}" data-t="${t.key}">${t.label}</button>`).join('')}</div>
        <div class="grid3">
          <label class="f">Project<select id="qaProj"><option value="">Inbox (file later)</option>${active.map(p => `<option value="${esc(p.id)}" ${p.id === projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="f">Column<select id="qaStatus"><option value="">Auto</option>${STATUSES.map(s => `<option value="${s.key}" ${opts.status === s.key ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
          <label class="f">Priority<select id="qaPrio"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></label>
        </div>
        <div class="err" id="qaErr" role="alert"></div>
      </div>
      <div class="sheet-f"><span class="muted" style="font-size:12px;align-self:center">Enter to add · Esc to close</span><div class="row"><button type="button" class="btn" data-x>Done</button><button type="submit" class="btn pri">Add</button></div></div>
    </form>`, { narrow: true });
    const titleIn = $('#qaTitle', m.el); titleIn.focus();
    $$('[data-x]', m.el).forEach(b => b.onclick = m.close);
    $$('[data-t]', m.el).forEach(b => b.onclick = () => { type = b.dataset.t; $$('[data-t]', m.el).forEach(x => x.classList.toggle('on', x === b)); });
    titleIn.oninput = () => { $('#qaErr', m.el).textContent = ''; };
    let added = 0;
    $('#qa', m.el).onsubmit = async e => {
      e.preventDefault();
      const title = titleIn.value.trim();
      if (!title) { $('#qaErr', m.el).textContent = 'Type a title first.'; titleIn.focus(); return; }
      const body = { title, type, project_id: $('#qaProj', m.el).value || null, priority: $('#qaPrio', m.el).value };
      const st = $('#qaStatus', m.el).value; if (st) body.status = st;
      const btn = $('button[type=submit]', m.el); btn.disabled = true;
      try {
        const { item } = await post('/api/items', body);
        added++;
        const where = body.project_id ? (projectById(body.project_id) || {}).name : 'Inbox';
        toast(`Added to ${where}`);
        titleIn.value = ''; titleIn.focus();
        const cur = route();
        if ((cur.name === 'project' && cur.id === body.project_id) || (cur.name === 'inbox' && !body.project_id)) { upsertItem(item); rerender(); }
        if (!body.project_id) S.inbox++;
      } catch (x) { $('#qaErr', m.el).textContent = x.message; }
      btn.disabled = false;
    };
    const prevClose = m.close;
    m.close = () => { prevClose(); if (added && route().name === 'home') render(); };
  }

  // ---------------- item detail ----------------
  function openItem(id) {
    const it = S.items.find(i => i.id === id); if (!it) return;
    const active = S.projects.filter(p => !p.archived);
    const m = modal(`<div class="sheet-h"><span class="tag ${it.type}" id="dType">${TYPE_LABEL[it.type]}</span><span class="grow"></span>
        <button type="button" class="btn ghost icon" data-x aria-label="Close">×</button></div>
      <div class="sheet-b">
        <input type="text" class="title-in" id="dTitle" value="${esc(it.title)}" maxlength="200" aria-label="Title">
        <div class="grid3">
          <label class="f">Column<select id="dStatus">${STATUSES.map(s => `<option value="${s.key}" ${it.status === s.key ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
          <label class="f">Type<select id="dTypeSel">${TYPES.map(t => `<option value="${t.key}" ${it.type === t.key ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
          <label class="f">Priority<select id="dPrio">${['high', 'normal', 'low'].map(p => `<option value="${p}" ${it.priority === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></label>
          <label class="f">Project<select id="dProj"><option value="">Inbox</option>${active.map(p => `<option value="${esc(p.id)}" ${p.id === it.project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        </div>
        <div><div class="row" style="justify-content:space-between;margin-bottom:6px"><strong style="font-size:14px">Checklist</strong><span class="muted" style="font-size:13px" id="clCount"></span></div>
          <div class="checklist" id="cl"></div>
          <form id="clAdd" class="row" style="margin-top:6px" autocomplete="off"><input type="text" id="clIn" class="grow" placeholder="Add a step" maxlength="300" aria-label="Add a checklist step"><button class="btn sm" type="submit">Add</button></form>
        </div>
        <label class="f">Notes<textarea id="dNotes" rows="5" maxlength="10000" placeholder="Details, links, decisions…">${esc(it.notes)}</textarea></label>
        <div class="stamp">Created ${esc(fmtDate(it.created_at))}${it.completed_at ? ` · Done ${esc(fmtDate(it.completed_at))}` : ''}</div>
      </div>
      <div class="sheet-f"><div class="row"><button class="btn sm" data-archive>${it.archived ? 'Restore' : 'Archive'}</button><button class="btn sm danger" data-delete>Delete</button></div>
        <button class="btn pri" data-x>Done</button></div>`, { onClose: () => rerender() });
    const el = m.el;
    $$('[data-x]', el).forEach(b => b.onclick = m.close);

    const save = async (fields) => {
      try {
        const { item } = await patch(`/api/items?id=${encodeURIComponent(id)}`, fields);
        const r = route();
        const stillHere = r.name === 'project' ? item.project_id === r.id : !item.project_id;
        if (stillHere) { upsertItem(item); Object.assign(it, item); }
        else { S.items = S.items.filter(i => i.id !== id); if (r.name === 'inbox') S.inbox = Math.max(0, S.inbox - 1); }
        return item;
      } catch (x) { fail(x); throw x; }
    };

    const tIn = $('#dTitle', el);
    tIn.onblur = () => { const v = tIn.value.trim(); if (!v) { tIn.value = it.title; return; } if (v !== it.title) save({ title: v }); };
    tIn.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); tIn.blur(); } };
    $('#dStatus', el).onchange = e => save({ status: e.target.value });
    $('#dTypeSel', el).onchange = e => { save({ type: e.target.value }); const tg = $('#dType', el); tg.className = `tag ${e.target.value}`; tg.textContent = TYPE_LABEL[e.target.value]; };
    $('#dPrio', el).onchange = e => save({ priority: e.target.value });
    $('#dProj', el).onchange = e => save({ project_id: e.target.value || null }).then(i => { const p = projectById(i.project_id); toast(`Moved to ${p ? p.name : 'Inbox'}`); });
    const notes = $('#dNotes', el);
    notes.onblur = () => { if (notes.value !== it.notes) save({ notes: notes.value }); };

    // checklist
    const cl = $('#cl', el);
    const drawCl = () => {
      const n = it.checklist.length, d = it.checklist.filter(c => c.done).length;
      $('#clCount', el).textContent = n ? `${d} of ${n} done` : '';
      cl.innerHTML = it.checklist.map(c => `<div class="cl-row ${c.done ? 'd' : ''}" data-cid="${esc(c.id)}">
        <input type="checkbox" class="chk" ${c.done ? 'checked' : ''} aria-label="Done">
        <input type="text" value="${esc(c.text)}" maxlength="300" aria-label="Step">
        <button type="button" class="btn ghost icon sm x" aria-label="Remove step">×</button></div>`).join('');
      $$('.cl-row', cl).forEach(row => {
        const cid = row.dataset.cid; const c = it.checklist.find(x => x.id === cid);
        $('.chk', row).onchange = async e => {
          c.done = e.target.checked; drawCl();
          try { await patch(`/api/checklist?id=${encodeURIComponent(cid)}`, { done: c.done }); upsertItem(it);
            if (c.done && it.checklist.every(x => x.done) && it.status !== 'done') toast('All steps done. Mark the item done when ready.'); }
          catch (x) { c.done = !c.done; drawCl(); fail(x); }
        };
        const txt = $('input[type=text]', row);
        txt.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); txt.blur(); } };
        txt.onblur = async () => {
          const v = txt.value.trim(); if (!v) { txt.value = c.text; return; } if (v === c.text) return;
          try { await patch(`/api/checklist?id=${encodeURIComponent(cid)}`, { text: v }); c.text = v; upsertItem(it); } catch (x) { txt.value = c.text; fail(x); }
        };
        $('.x', row).onclick = async () => {
          try { await del(`/api/checklist?id=${encodeURIComponent(cid)}`); it.checklist = it.checklist.filter(x => x.id !== cid); upsertItem(it); drawCl(); } catch (x) { fail(x); }
        };
      });
    };
    drawCl();
    $('#clAdd', el).onsubmit = async e => {
      e.preventDefault();
      const inp = $('#clIn', el); const text = inp.value.trim(); if (!text) return;
      try { const { check } = await post('/api/checklist', { item_id: id, text }); it.checklist.push(check); upsertItem(it); inp.value = ''; drawCl(); inp.focus(); }
      catch (x) { fail(x); }
    };

    $('[data-archive]', el).onclick = async () => {
      try { await patch(`/api/items?id=${encodeURIComponent(id)}`, { archived: !it.archived }); S.items = S.items.filter(i => i.id !== id); toast(it.archived ? 'Item restored' : 'Item archived'); m.close(); }
      catch (x) { fail(x); }
    };
    $('[data-delete]', el).onclick = async () => {
      if (!await confirmBox('Delete this item?', `“${it.title}” and its checklist will be deleted for good. Archive it instead if you might want it later.`)) return;
      try { await del(`/api/items?id=${encodeURIComponent(id)}`); S.items = S.items.filter(i => i.id !== id); if (!it.project_id) S.inbox = Math.max(0, S.inbox - 1); toast('Item deleted'); m.close(); }
      catch (x) { fail(x); }
    };
    if (!it.title) tIn.focus();
  }

  // ---------------- project form ----------------
  function projectForm(p) {
    let color = p ? p.color : 'teal';
    const m = modal(`<form id="pf" autocomplete="off"><div class="sheet-h"><h2>${p ? 'Edit project' : 'New project'}</h2><button type="button" class="btn ghost icon" data-x aria-label="Close">×</button></div>
      <div class="sheet-b">
        <label class="f">Name<input type="text" id="pfName" maxlength="80" value="${esc(p ? p.name : '')}" placeholder="Softball Camp Manager" required></label>
        <label class="f">Description (optional)<input type="text" id="pfDesc" maxlength="300" value="${esc(p ? p.description : '')}" placeholder="Vercel + Neon"></label>
        <div class="f" style="display:grid;gap:6px;font-size:13px;color:var(--mute)">Color<div class="swatches">${Object.entries(COLORS).map(([k, v]) => `<button type="button" class="sw ${k === color ? 'on' : ''}" style="--c:${v}" data-c="${k}" aria-label="${k}"></button>`).join('')}</div></div>
        <div class="err" id="pfErr" role="alert"></div>
      </div>
      <div class="sheet-f"><span></span><div class="row"><button type="button" class="btn" data-x>Cancel</button><button type="submit" class="btn pri">${p ? 'Save' : 'Create project'}</button></div></div></form>`, { narrow: true });
    $$('[data-x]', m.el).forEach(b => b.onclick = m.close);
    $$('[data-c]', m.el).forEach(b => b.onclick = () => { color = b.dataset.c; $$('[data-c]', m.el).forEach(x => x.classList.toggle('on', x === b)); });
    const nameIn = $('#pfName', m.el); nameIn.focus();
    nameIn.oninput = () => { $('#pfErr', m.el).textContent = ''; };
    $('#pf', m.el).onsubmit = async e => {
      e.preventDefault();
      const name = nameIn.value.trim();
      if (!name) { $('#pfErr', m.el).textContent = 'Enter a project name.'; nameIn.focus(); return; }
      const body = { name, description: $('#pfDesc', m.el).value.trim(), color };
      try {
        if (p) { const r = await patch(`/api/projects?id=${encodeURIComponent(p.id)}`, body); Object.assign(p, r.project); m.close(); toast('Project saved'); renderProject(p); }
        else { const r = await post('/api/projects', body); m.close(); await loadProjects(); location.hash = `#/p/${encodeURIComponent(r.project.id)}`; }
      } catch (x) { $('#pfErr', m.el).textContent = x.message; }
    };
  }

  // ---------------- password ----------------
  function changePassword() {
    const m = modal(`<form id="cpF"><div class="sheet-h"><h2>Change password</h2></div><div class="sheet-b">
      <p class="muted" style="margin:0">Other devices will be signed out.</p>
      <label class="f">Current password<input type="password" id="cpC" autocomplete="current-password" required></label>
      <label class="f">New password (12+ characters)<input type="password" id="cpN" autocomplete="new-password" required minlength="12"></label>
      <label class="f">Type it again<input type="password" id="cpN2" autocomplete="new-password" required minlength="12"></label>
      <div class="err" id="cpErr" role="alert"></div></div>
      <div class="sheet-f"><span></span><div class="row"><button class="btn" type="button" data-x>Cancel</button><button class="btn pri" type="submit">Change password</button></div></div></form>`, { narrow: true });
    $('[data-x]', m.el).onclick = m.close; $('#cpC', m.el).focus();
    $('#cpF', m.el).onsubmit = async e => {
      e.preventDefault(); const err = $('#cpErr', m.el); err.textContent = '';
      const n = $('#cpN', m.el).value;
      if (n !== $('#cpN2', m.el).value) { err.textContent = 'The new passwords don’t match.'; return; }
      try { await post('/api/password', { current: $('#cpC', m.el).value, next: n }); m.close(); toast('Password changed'); } catch (x) { err.textContent = x.message; }
    };
  }

  // ---------------- global UI ----------------
  document.addEventListener('click', e => {
    if (!e.target.closest('.menu-wrap')) $$('.menu').forEach(m => { m.hidden = true; });
  });
  $$('[data-act]').forEach(b => b.onclick = async () => {
    setDrawer(false);
    if (b.dataset.act === 'password') changePassword();
    if (b.dataset.act === 'signout') { try { await post('/api/logout'); } catch (e) {} location.hash = '#/'; location.reload(); }
  });
  $('#navBtn').onclick = () => setDrawer(!$('#side').classList.contains('open'));
  $('#sideScrim').onclick = () => setDrawer(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#side').classList.contains('open')) setDrawer(false); });
  $('#quickBtnM').onclick = () => quickAdd();
  $('#quickBtn').onclick = () => quickAdd();
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || $('.scrim') || $('.auth')) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (typing) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); quickAdd(); }
    if (e.key === '/') { const s = $('#search') || $('#capIn'); if (s) { e.preventDefault(); s.focus(); } }
  });
  // Refresh when coming back to the tab (e.g. after adding from your phone).
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 60000 && !$('.scrim') && !$('.auth')) render();
  });

  // ---------------- boot ----------------
  (async function boot() {
    app.innerHTML = '<p class="muted">Loading…</p>';
    let s;
    try { s = await get('/api/session'); }
    catch (e) { s = { email: null, message: e.message }; }
    if (!s.email) await showAuth(s);
    render();
  })();
})();
