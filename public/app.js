// AgencyFlow dashboard — plain JS, no build step.
let S = null;              // state from /api/state
let calMonth = new Date(); calMonth.setDate(1);
let calClient = '';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const pretty = s => s ? parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '—';
const todayStr = () => ymd(new Date());
const daysFrom = s => Math.round((parse(s) - parse(todayStr())) / 86400000);
const TYPES = { post: 'Post', carousel: 'Carousel', reel: 'Reel', story: 'Story' };
const ROLES = { designer: 'Graphic designer', video_editor: 'Video editor', founder: 'Founder', cofounder: 'Co-founder', other: 'Other' };
const COLORS = ['#5b5bd6', '#e5484d', '#12a594', '#f76b15', '#8e4ec6', '#0090ff', '#d6409f', '#978365', '#46a758', '#ffc53d'];

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/auth/')) { boot(); throw new Error('Please log in'); }
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 3000); }
async function act(fn, ok) { try { const r = await fn(); if (ok) toast(ok); await load(); return r; } catch (e) { toast('⚠️ ' + e.message); } }

const client = id => S.clients.find(c => c.id === id) || { name: '—', color: '#999' };
const member = id => S.team.find(m => m.id === id);
const post = id => S.posts.find(p => p.id === id);
const latest = p => p.files.filter(f => f.version === p.version);
const fileUrl = (p, f) => `/files/${p.id}/${encodeURIComponent(f.name)}`;
const statusTag = p => `<span class="tag st-${p.status}">${esc(S.statuses[p.status])}</span>`;

async function load() {
  S = await api('GET', '/api/state');
  $('#agencyName').textContent = S.settings.agencyName || 'AgencyFlow';
  const n = S.today.toApprove.length + S.today.postingToday.length;
  $('#badgeToday').textContent = n || '';
  const pill = $('#waPill');
  const wl = { ready: `WhatsApp linked ✓ ${S.wa.me ? '+' + S.wa.me : ''}`, qr: 'WhatsApp: scan QR', starting: 'WhatsApp: starting…', authenticated: 'WhatsApp: connecting…', off: 'WhatsApp: not linked (test mode)', error: 'WhatsApp: error' };
  pill.textContent = wl[S.wa.status] || S.wa.status;
  pill.classList.toggle('ok', S.wa.status === 'ready');
  if (!$('#modal').classList.contains('hidden') || document.activeElement?.closest?.('main form, main textarea, main input')) return;
  render();
}

function render() {
  if (!ME?.isAdmin || !S) return;
  const page = (location.hash || '#today').slice(1);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  ({ today: pageToday, calendar: pageCalendar, pipeline: pagePipeline, clients: pageClients, team: pageTeam, whatsapp: pageWhatsApp, settings: pageSettings }[page] || pageToday)();
}
window.addEventListener('hashchange', () => { $('#modal').classList.add('hidden'); render(); });
$('#waPill').onclick = () => location.hash = '#whatsapp';

// ---------------------------------------------------------------- Today
function mediaHtml(p) {
  const fs = latest(p);
  if (!fs.length) return `<div class="media"><div class="nofile">No file yet</div></div>`;
  return `<div class="media">${fs.map(f => f.mime.startsWith('video') ? `<video src="${fileUrl(p, f)}" controls preload="metadata"></video>` : f.mime.startsWith('image') ? `<img src="${fileUrl(p, f)}" loading="lazy">` : `<a class="nofile" href="${fileUrl(p, f)}" target="_blank">📄 ${esc(f.name)}</a>`).join('')}</div>`;
}
function cardHead(p) {
  const c = client(p.clientId);
  return `<div class="row"><span class="dot" style="background:${c.color}"></span><b>${esc(c.name)}</b><span class="code">#${p.code}</span><span class="tag">${TYPES[p.type] || p.type}</span><span class="grow"></span>${statusTag(p)}</div>
  <div class="title" data-open="${p.id}">${esc(p.title)}</div>
  <div class="meta sub">Posts ${pretty(p.postDate)} · ${p.postTime}${p.version ? ` · v${p.version}` : ''}${member(p.assigneeId) ? ` · ${esc(member(p.assigneeId).name)}` : ''}</div>`;
}
function approveCard(p) {
  return `<div class="card">${mediaHtml(p)}<div class="body">${cardHead(p)}${p.caption ? `<div class="caption">${esc(p.caption)}</div>` : ''}
    <textarea placeholder="What should change? (only for Request changes)" rows="2" id="fb-${p.id}"></textarea></div>
    <div class="actions"><button class="btn green" data-act="approve" data-id="${p.id}">✓ Approve & send to client</button><button class="btn" data-act="revision" data-id="${p.id}">Request changes</button></div></div>`;
}
function postCard(p) {
  return `<div class="card">${mediaHtml(p)}<div class="body">${cardHead(p)}${p.caption ? `<div class="caption">${esc(p.caption)}${p.hashtags ? '\n\n' + esc(p.hashtags) : ''}</div>` : ''}${p.postError ? `<div class="late">Auto-post failed: ${esc(p.postError)}</div>` : ''}</div>
    <div class="actions"><button class="btn" data-copy="${p.id}">Copy caption</button>${latest(p).map(f => `<a class="btn" download href="${fileUrl(p, f)}">⬇ ${esc(f.name.slice(0, 14))}</a>`).join('')}
    ${client(p.clientId).hasIgToken ? `<button class="btn" data-act="publishNow" data-id="${p.id}">Publish to Instagram</button>` : ''}<button class="btn green" data-act="markPosted" data-id="${p.id}">✓ Mark posted</button></div></div>`;
}
function itemRow(p, extra = '') {
  const c = client(p.clientId);
  return `<div class="item" data-open="${p.id}"><span class="dot" style="background:${c.color}"></span><span class="code">#${p.code}</span>
    <div class="grow"><div>${esc(p.title)} <span class="sub">· ${esc(c.name)}</span></div><div class="meta">${extra}</div></div>${statusTag(p)}</div>`;
}
function section(title, ids, fn, emptyText) {
  const list = ids.map(post).filter(Boolean);
  if (!list.length && !emptyText) return '';
  return `<h2>${title} <span class="count">${list.length}</span></h2>` + (list.length ? fn(list) : `<div class="empty">${emptyText}</div>`);
}

function pageToday() {
  const T = S.today;
  const hr = new Date().getHours();
  const hi = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const stat = (n, label, hot) => `<div class="stat ${hot && n ? 'hot' : ''}"><b>${n}</b><span>${label}</span></div>`;
  $('#main').innerHTML = `
  <div class="head"><div><h1>${hi}${S.settings.ownerName ? ', ' + esc(S.settings.ownerName) : ''} 👋</h1><div class="sub">${pretty(todayStr())} — here's everything that needs you today.</div></div>
    <div class="row"><button class="btn" id="digestBtn">Send summary to my WhatsApp</button><button class="btn primary" id="newPost">+ New post</button></div></div>
  ${!S.clients.length ? `<div class="panel">👋 <b>Start here:</b> add your <a href="#clients">clients</a> and <a href="#team">team</a>, put your number in <a href="#settings">Settings</a>, link <a href="#whatsapp">WhatsApp</a>, then plan content in the <a href="#calendar">Calendar</a>.</div>` : ''}
  <div class="stats">${stat(T.toApprove.length, 'to approve', 1)}${stat(T.postingToday.length, 'to post today', 1)}${stat(T.notReadyForToday.length, 'due but not approved', 1)}${stat(T.withClient.length, 'waiting on clients')}${stat(T.teamDue.length, 'team deliveries due')}${stat(T.atRisk.length, `behind ${S.settings.leadDays}-day buffer`)}</div>
  ${section('✅ Needs your approval', T.toApprove, l => `<div class="cards">${l.map(approveCard).join('')}</div>`, 'Nothing to approve. Designers\' submissions on WhatsApp land here automatically.')}
  ${section('📤 Post today', T.postingToday, l => `<div class="cards">${l.map(postCard).join('')}</div>`, 'Nothing to post today.')}
  ${section('🚨 Due to post but not approved yet', T.notReadyForToday, l => `<div class="list">${l.map(p => itemRow(p, `Was meant to post ${pretty(p.postDate)}`)).join('')}</div>`)}
  ${section('🎨 Team deliveries due', T.teamDue, l => `<div class="list">${l.map(p => itemRow(p, `${esc(member(p.assigneeId)?.name || 'Unassigned')} · due ${pretty(p.dueDate)}${p.dueDate < todayStr() ? ' <span class="late">overdue</span>' : ''}`)).join('')}</div>`)}
  ${section('⏳ Waiting on clients', T.withClient, l => `<div class="list">${l.map(p => itemRow(p, p.status === 'approved' ? 'Queued — goes out after their current item is answered' : `Sent ${Math.floor((Date.now() - new Date(p.sentToClientAt)) / 86400000)}d ago · posts ${pretty(p.postDate)}`)).join('')}</div>`)}
  ${section(`⚠️ Behind the ${S.settings.leadDays}-day buffer`, T.atRisk, l => `<div class="list">${l.map(p => itemRow(p, `Posts in ${daysFrom(p.postDate)} days · ${esc(member(p.assigneeId)?.name || 'no designer')}`)).join('')}</div>`)}
  ${section('👤 Needs a designer', T.unassigned, l => `<div class="list">${l.map(p => itemRow(p, `Posts ${pretty(p.postDate)} — assign someone so the brief goes out`)).join('')}</div>`)}
  ${section('🗓 Next 7 days', T.nextWeek, l => `<div class="list">${l.map(p => itemRow(p, `${pretty(p.postDate)} · ${p.postTime}`)).join('')}</div>`)}
  `;
  $('#digestBtn').onclick = () => act(() => api('POST', '/api/digest'), 'Summary sent');
  $('#newPost').onclick = () => openPost(null);
}

// ---------------------------------------------------------------- Calendar
function pageCalendar() {
  const first = new Date(calMonth), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const posts = S.posts.filter(p => !calClient || p.clientId === calClient);
  $('#main').innerHTML = `
  <div class="head"><h1>${first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h1>
    <div class="row"><select id="calClient"><option value="">All clients</option>${S.clients.map(c => `<option value="${c.id}" ${c.id === calClient ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <button class="btn" id="prev">‹</button><button class="btn" id="thisM">Today</button><button class="btn" id="next">›</button>
    <button class="btn" id="bulk">Plan a month…</button><button class="btn primary" id="newPost">+ New post</button></div></div>
  <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('')}
  ${days.map(d => { const s = ymd(d); const ps = posts.filter(p => p.postDate === s);
    return `<div class="day ${d.getMonth() !== first.getMonth() ? 'out' : ''} ${s === todayStr() ? 'today' : ''}" data-day="${s}"><span class="n">${d.getDate()}</span>
      ${ps.map(p => `<div class="chip" data-open="${p.id}" style="border-color:${client(p.clientId).color}" title="${esc(client(p.clientId).name + ' — ' + p.title + ' — ' + S.statuses[p.status])}">${p.status === 'posted' ? '✓ ' : p.status === 'ready' ? '● ' : ''}${esc(client(p.clientId).name)} · ${esc(p.title)}</div>`).join('')}</div>`; }).join('')}
  </div>
  <p class="hint">● approved & scheduled · ✓ posted. Click an empty part of a day to add a post on that date.</p>`;
  $('#calClient').onchange = e => { calClient = e.target.value; render(); };
  $('#prev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); render(); };
  $('#next').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); render(); };
  $('#thisM').onclick = () => { calMonth = new Date(); calMonth.setDate(1); render(); };
  $('#newPost').onclick = () => openPost(null);
  $('#bulk').onclick = openBulk;
  document.querySelectorAll('.day').forEach(el => el.onclick = e => { if (!e.target.closest('[data-open]')) openPost(null, { postDate: el.dataset.day, clientId: calClient }); });
}

function openBulk() {
  const m = new Date(calMonth);
  const from = ymd(m), to = ymd(new Date(m.getFullYear(), m.getMonth() + 1, 0));
  openModal(`<div class="head"><h1>Plan a month</h1><button class="btn" data-close>Close</button></div>
  <p class="sub">Creates placeholder posts on chosen weekdays. Fill in briefs later — briefs go to the designer automatically ${S.settings.briefDaysBeforeDue} days before their due date.</p>
  <form class="form" id="bulkForm">
    <label class="full">Client<select name="clientId" required>${S.clients.map(c => `<option value="${c.id}" ${c.id === calClient ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>From<input type="date" name="from" value="${from}"></label><label>To<input type="date" name="to" value="${to}"></label>
    <div class="full row">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<label class="check"><input type="checkbox" name="wd" value="${i}" ${[1, 3, 5].includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
    <label>Type<select name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Assign to<select name="assigneeId"><option value="">— later —</option>${S.team.map(t => `<option value="${t.id}">${esc(t.name)} (${ROLES[t.role] || t.role})</option>`).join('')}</select></label>
    <label>Title prefix<input name="titlePrefix" value="Post"></label><label>Post time<input type="time" name="postTime" value="${S.settings.defaultPostTime}"></label>
    <div class="full"><button class="btn primary">Create posts</button></div></form>`);
  $('#bulkForm').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const body = Object.fromEntries(f); body.weekdays = f.getAll('wd').map(Number); delete body.wd;
    const r = await act(() => api('POST', '/api/posts/bulk', body));
    if (r) { toast(`Created ${r.created} posts`); closeModal(); render(); }
  };
}

// ---------------------------------------------------------------- Pipeline
function pagePipeline() {
  const cols = Object.keys(S.statuses);
  $('#main').innerHTML = `<div class="head"><h1>Pipeline</h1><button class="btn primary" id="newPost">+ New post</button></div>
  <p class="sub">Every piece of content, left to right. Posted items from the last 14 days only.</p>
  <div class="board">${cols.map(st => { const l = S.posts.filter(p => p.status === st && (st !== 'posted' || daysFrom(p.postDate) > -14)).sort((a, b) => a.postDate.localeCompare(b.postDate));
    return `<div class="col"><h3>${S.statuses[st]} <span class="sub">${l.length}</span></h3>${l.map(p => `<div class="mini" data-open="${p.id}"><div class="row"><span class="dot" style="background:${client(p.clientId).color}"></span><b>${esc(client(p.clientId).name)}</b><span class="grow"></span><span class="code">#${p.code}</span></div><div>${esc(p.title)}</div><div class="meta sub">${pretty(p.postDate)}${member(p.assigneeId) ? ' · ' + esc(member(p.assigneeId).name) : ''}</div></div>`).join('')}</div>`; }).join('')}</div>`;
  $('#newPost').onclick = () => openPost(null);
}

// ---------------------------------------------------------------- Post editor
function fileTile(p, f, removable = true) {
  const u = fileUrl(p, f);
  const prev = f.mime.startsWith('image') ? `<img src="${u}">` : f.mime.startsWith('video') ? `<video src="${u}" preload="metadata" controls></video>` : `<div style="height:120px;display:grid;place-items:center">📄</div>`;
  return `<div class="file">${prev}<a class="fname" href="${u}" target="_blank" style="display:block">${esc(f.name)}</a>${removable ? `<button class="x" data-delfile="${f.id}" title="Remove">×</button>` : ''}</div>`;
}

function openPost(id, preset = {}) {
  const p = id ? post(id) : null;
  const v = p || { clientId: preset.clientId || S.clients[0]?.id, postDate: preset.postDate || todayStr(), postTime: S.settings.defaultPostTime, type: 'post', status: 'planned' };
  const actions = !p ? '' : {
    planned: `<button class="btn primary" data-act="sendBrief">Send brief to designer now</button>`,
    briefed: `<button class="btn" data-act="sendBrief">Re-send brief</button>`,
    revision: `<button class="btn" data-act="sendBrief">Re-send brief</button>`,
    submitted: `<button class="btn green" data-act="approve">✓ Approve & send to client</button><button class="btn" data-act="revision">Request changes</button>`,
    approved: `<button class="btn" data-act="sendToClient">Send to client now</button><button class="btn green" data-act="clientApproved">Client approved</button>`,
    client_review: `<button class="btn green" data-act="clientApproved">Client approved</button><button class="btn" data-act="clientChanges">Client wants changes</button><button class="btn" data-act="sendToClient">Re-send to client</button>`,
    ready: `<button class="btn green" data-act="markPosted">Mark posted</button>${client(p.clientId).hasIgToken ? '<button class="btn" data-act="publishNow">Publish to Instagram now</button>' : ''}`,
    posted: p.permalink ? `<a class="btn" href="${esc(p.permalink)}" target="_blank">View on Instagram</a>` : '',
  }[p.status];
  const older = p ? p.files.filter(f => f.version !== p.version) : [];
  openModal(`
  <div class="head"><div><h1>${p ? `<span class="code">#${p.code}</span> ${esc(p.title)}` : 'New post'}</h1>${p ? `<div class="row" style="margin-top:6px">${statusTag(p)}<span class="sub">Designer due ${pretty(p.dueDate)} · posts ${pretty(p.postDate)}</span></div>` : ''}</div>
    <div class="row">${p ? '<button class="btn danger" id="delPost">Delete</button>' : ''}<button class="btn" data-close>Close</button><button class="btn primary" id="savePost">Save</button></div></div>
  ${p ? `<div class="panel" style="margin:10px 0 18px"><div class="row">${actions}</div><textarea id="actNotes" rows="2" placeholder="Notes for changes (used by Request changes / Client wants changes)" style="width:100%;margin-top:8px"></textarea></div>` : ''}
  <form class="form" id="postForm">
    <label>Client<select name="clientId">${S.clients.map(c => `<option value="${c.id}" ${c.id === v.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>Type<select name="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="full">Title / topic<input name="title" value="${esc(v.title || '')}" placeholder="e.g. Diwali offer creative"></label>
    <label>Posting date<input type="date" name="postDate" value="${v.postDate}"></label>
    <label>Posting time<input type="time" name="postTime" value="${v.postTime}"></label>
    <label>Designer / editor<select name="assigneeId"><option value="">— unassigned —</option>${S.team.map(t => `<option value="${t.id}" ${t.id === v.assigneeId ? 'selected' : ''}>${esc(t.name)} (${ROLES[t.role] || t.role})</option>`).join('')}</select></label>
    <label>Designer due date<input type="date" name="dueDate" value="${v.dueDate || ''}"><span class="hint">Blank = ${S.settings.leadDays} days before posting</span></label>
    <label class="full">Brief for the designer<textarea name="brief" rows="4" placeholder="What to make, references, text on creative, sizes…">${esc(v.brief || '')}</textarea></label>
    <label class="full">Caption<textarea name="caption" rows="4">${esc(v.caption || '')}</textarea></label>
    <label class="full">Hashtags<input name="hashtags" value="${esc(v.hashtags || '')}"></label>
    ${p ? `<label>Status (manual override)<select name="status">${Object.entries(S.statuses).map(([k, t]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
  </form>
  ${p ? `
  <h2>Latest work ${p.version ? `(v${p.version})` : ''}</h2>
  <div class="files">${latest(p).map(f => fileTile(p, f)).join('') || '<span class="sub">Nothing yet — designers send it on WhatsApp with #' + p.code + ', or upload here.</span>'}</div>
  <div class="row" style="margin-top:8px"><label class="btn sm">Upload final work<input type="file" multiple hidden data-upload="work"></label></div>
  <h2>Reference files for the designer</h2>
  <div class="files">${(p.refFiles || []).map(f => fileTile(p, f)).join('') || '<span class="sub">Optional — sent along with the brief.</span>'}</div>
  <div class="row" style="margin-top:8px"><label class="btn sm">Add reference files<input type="file" multiple hidden data-upload="ref"></label></div>
  ${p.feedback?.length ? `<h2>Feedback</h2><div class="timeline">${p.feedback.slice().reverse().map(f => `<div class="feedback"><b>${esc(f.source)}</b> · ${new Date(f.at).toLocaleString('en-IN')}\n${esc(f.notes)}</div>`).join('')}</div>` : ''}
  ${older.length ? `<h2>Earlier versions</h2><div class="files">${older.map(f => fileTile(p, f, false)).join('')}</div>` : ''}
  <h2>History</h2><div class="timeline">${p.history.slice().reverse().map(h => `<div>${new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} — <b>${esc(h.event)}</b>${h.note ? ' · ' + esc(h.note) : ''}${h.by ? ` <span class="tag">${esc(h.by)}</span>` : ''}</div>`).join('')}</div>` : ''}
  `);
  $('#savePost').onclick = async () => {
    const body = Object.fromEntries(new FormData($('#postForm')));
    if (!body.dueDate) delete body.dueDate;
    const r = await act(() => p ? api('PUT', `/api/posts/${p.id}`, body) : api('POST', '/api/posts', body), 'Saved');
    if (r) openPost(r.id);
  };
  if (!p) return;
  $('#delPost').onclick = async () => { if (confirm('Delete this post and its files?')) { await act(() => api('DELETE', `/api/posts/${p.id}`), 'Deleted'); closeModal(); render(); } };
  document.querySelectorAll('#modalCard [data-act]').forEach(b => b.onclick = async () => {
    const r = await act(() => api('POST', `/api/posts/${p.id}/action`, { action: b.dataset.act, notes: $('#actNotes').value }), 'Done ✓');
    if (r) openPost(p.id);
  });
  document.querySelectorAll('#modalCard [data-upload]').forEach(inp => inp.onchange = async () => {
    const fd = new FormData(); [...inp.files].forEach(f => fd.append('files', f));
    const r = await act(() => api('POST', `/api/posts/${p.id}/files?kind=${inp.dataset.upload}`, fd), 'Uploaded');
    if (r) openPost(p.id);
  });
  document.querySelectorAll('#modalCard [data-delfile]').forEach(b => b.onclick = async () => {
    if (!confirm('Remove this file?')) return;
    const r = await act(() => api('DELETE', `/api/posts/${p.id}/files/${b.dataset.delfile}`));
    if (r) openPost(p.id);
  });
}

// ---------------------------------------------------------------- Clients & Team
function pageClients() {
  $('#main').innerHTML = `<div class="head"><h1>Clients</h1><button class="btn primary" id="add">+ Add client</button></div>
  ${S.clients.length ? `<div class="list">${S.clients.map(c => { const open = S.posts.filter(p => p.clientId === c.id && p.status !== 'posted').length;
    return `<div class="item" data-client="${c.id}"><span class="dot" style="background:${c.color}"></span><div class="grow"><div><b>${esc(c.name)}</b> ${c.instagram ? `<span class="sub">@${esc(c.instagram.replace('@', ''))}</span>` : ''}</div>
    <div class="meta">${c.whatsapp ? '💬 ' + esc(c.whatsapp) : '<span class="late">no WhatsApp set</span>'} · ${open} open posts${c.hasIgToken ? ' · auto-post ✓' : ''}${c.needsApproval === false ? ' · no client approval needed' : ''}</div></div></div>`; }).join('')}</div>` : '<div class="empty">No clients yet.</div>'}`;
  $('#add').onclick = () => openClient(null);
  document.querySelectorAll('[data-client]').forEach(el => el.onclick = () => openClient(el.dataset.client));
}
function openClient(id) {
  const c = id ? S.clients.find(x => x.id === id) : { color: COLORS[S.clients.length % COLORS.length], needsApproval: true };
  openModal(`<div class="head"><h1>${id ? esc(c.name) : 'New client'}</h1><div class="row">${id ? '<button class="btn danger" id="del">Delete</button>' : ''}<button class="btn" data-close>Close</button></div></div>
  <form class="form" id="f">
    <label>Business name<input name="name" required value="${esc(c.name || '')}"></label>
    <label>Contact person<input name="contactName" value="${esc(c.contactName || '')}" placeholder="Used in greetings"></label>
    <label>WhatsApp (number or group id)<input name="whatsapp" value="${esc(c.whatsapp || '')}" placeholder="+91 98765 43210 or 1203…@g.us"><span class="hint">For a group, copy its id from the WhatsApp page.</span></label>
    <label>Instagram handle<input name="instagram" value="${esc(c.instagram || '')}" placeholder="@brand"></label>
    <label>Colour<input type="color" name="color" value="${c.color || '#5b5bd6'}"></label>
    <label class="check" style="align-self:end"><input type="checkbox" name="needsApproval" ${c.needsApproval !== false ? 'checked' : ''}> Client must approve each post</label>
    <label class="full">Client guidelines / criteria (sent with every brief)<textarea name="guidelines" rows="6" placeholder="Brand colours, fonts, logo placement, tone, do's & don'ts…">${esc(c.guidelines || '')}</textarea></label>
    <label class="full">Internal notes<textarea name="notes" rows="2">${esc(c.notes || '')}</textarea></label>
    <h2 class="full">Instagram auto-posting (optional)</h2>
    <label>Instagram business account ID<input name="igUserId" value="${esc(c.igUserId || '')}"></label>
    <label>Access token<input name="igAccessToken" type="password" placeholder="${c.hasIgToken ? '•••••• saved — leave blank to keep' : 'Long-lived token'}"></label>
    <p class="hint full">See SETUP.md → “Instagram auto-posting”. Without this, you get a WhatsApp reminder with files + caption at posting time.</p>
    <div class="full"><button class="btn primary">Save client</button></div></form>`);
  $('#f').onsubmit = async e => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); b.needsApproval = !!b.needsApproval;
    if (await act(() => id ? api('PUT', `/api/clients/${id}`, b) : api('POST', '/api/clients', b), 'Saved')) { closeModal(); render(); }
  };
  if (id) $('#del').onclick = async () => { if (confirm('Delete client? Their posts stay.')) { await act(() => api('DELETE', `/api/clients/${id}`)); closeModal(); render(); } };
}
function pageTeam() {
  $('#main').innerHTML = `<div class="head"><h1>Team</h1><button class="btn primary" id="add">+ Add member</button></div>
  ${S.team.length ? `<div class="list">${S.team.map(m => { const open = S.posts.filter(p => p.assigneeId === m.id && ['briefed', 'revision'].includes(p.status));
    return `<div class="item" data-m="${m.id}"><div class="grow"><b>${esc(m.name)}</b> <span class="sub">${ROLES[m.role] || m.role}</span><div class="meta">💬 ${esc(m.phone || '—')} · ${open.length} tasks in progress${open.some(p => p.dueDate < todayStr()) ? ' · <span class="late">overdue</span>' : ''}${m.pendingFiles ? ` · ${m.pendingFiles} unmatched file(s)` : ''}</div></div>${m.hasLogin ? `<span class="tag st-ready">${m.isAdmin ? 'Admin login' : 'Can log in'}</span>` : '<span class="tag">No login</span>'}</div>`; }).join('')}</div>` : '<div class="empty">Add your designers and video editors with their WhatsApp numbers.</div>'}
  <div class="panel" style="margin-top:18px"><b>How your team gets in</b>
    <p class="sub" style="margin:6px 0">Open someone → set a password → send them the link and password. They log in with their WhatsApp number.
    Founders/co-founders see everything; designers & editors only see their own tasks and can upload full-quality files.</p>
    ${S.lanUrls.length ? `<div>On this Wi-Fi: ${S.lanUrls.map(u => `<span class="code">${esc(u)}</span>`).join(' ')}</div>` : ''}
    <p class="hint">Outside the office it needs a web address — see SETUP.md → “Access from anywhere”.</p></div>`;
  $('#add').onclick = () => openMember(null);
  document.querySelectorAll('[data-m]').forEach(el => el.onclick = () => openMember(el.dataset.m));
}
function openMember(id) {
  const m = id ? member(id) : { role: 'designer' };
  openModal(`<div class="head"><h1>${id ? esc(m.name) : 'New team member'}</h1><div class="row">${id ? '<button class="btn danger" id="del">Delete</button>' : ''}<button class="btn" data-close>Close</button></div></div>
  <form class="form" id="f"><label>Name<input name="name" required value="${esc(m.name || '')}"></label>
  <label>Role<select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === m.role ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label>WhatsApp number<input name="phone" value="${esc(m.phone || '')}" placeholder="+91 98765 43210"></label>
  <label>Skills / notes<input name="skills" value="${esc(m.skills || '')}"></label>
  <div class="full"><button class="btn primary">Save</button></div></form>
  ${id ? `<h2>Login</h2><div class="panel">
    <p class="sub" style="margin-top:0">${m.hasLogin ? `✅ Can log in with <b>${esc(m.phone)}</b>. Set a new password below to reset it.` : 'No login yet. Set a password so they can open AgencyFlow.'}
    ${m.isAdmin ? ' Founder/co-founder = full access.' : ' They will only see their own tasks.'}</p>
    <form class="row" id="pwf"><input name="password" type="text" minlength="6" placeholder="New password (6+ characters)" class="grow" autocomplete="off"><button class="btn primary">Set password</button>
    ${m.hasLogin && m.id !== ME.id ? '<button type="button" class="btn danger" id="rmLogin">Remove login</button>' : ''}</form>
    <p class="hint">Then send them: the link, their WhatsApp number, and this password. They can change it after logging in.</p></div>` : ''}`);
  $('#f').onsubmit = async e => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
    if (await act(() => id ? api('PUT', `/api/team/${id}`, b) : api('POST', '/api/team', b), 'Saved')) { closeModal(); render(); } };
  if (id) {
    $('#pwf').onsubmit = async e => { e.preventDefault(); if (await act(() => api('POST', `/api/team/${id}/password`, { password: e.target.password.value }), 'Login saved')) openMember(id); };
    $('#rmLogin') && ($('#rmLogin').onclick = async () => { if (confirm('Remove their login? They will be logged out.')) { await act(() => api('POST', `/api/team/${id}/password`, { password: '' }), 'Login removed'); openMember(id); } });
  }
  if (id) $('#del').onclick = async () => { if (confirm('Remove team member?')) { await act(() => api('DELETE', `/api/team/${id}`)); closeModal(); render(); } };
}

// ---------------------------------------------------------------- WhatsApp
async function pageWhatsApp() {
  const [qr, msgs] = await Promise.all([api('GET', '/api/wa/qr'), api('GET', '/api/messages')]);
  const people = [...S.team.map(m => ({ n: m.name + ' (team)', v: m.phone })), ...S.clients.filter(c => c.whatsapp && !c.whatsapp.includes('@')).map(c => ({ n: c.name + ' (client)', v: c.whatsapp })), { n: 'You (owner)', v: S.settings.ownerPhone, self: 1 }];
  $('#main').innerHTML = `<div class="head"><h1>WhatsApp</h1></div>
  <div class="panel">${qr.status === 'ready' ? `<div class="row"><b>✅ Linked as +${esc(qr.me || '')}</b><span class="grow"></span><button class="btn" id="chats">Show chats & group ids</button><button class="btn danger" id="logout">Unlink</button></div><div id="chatList"></div>`
    : qr.status === 'qr' ? `<div class="row" style="align-items:flex-start;gap:24px"><div class="qr"><img src="${qr.qr}" width="260"></div><div><h2 style="margin-top:0">Scan with WhatsApp</h2><ol class="sub"><li>Open WhatsApp on your phone</li><li>Settings → Linked devices → Link a device</li><li>Point your phone at this code</li></ol></div></div>`
    : `<div class="row"><div class="grow"><b>Not linked</b> <span class="sub">${qr.status === 'starting' || qr.status === 'authenticated' ? '— starting up, this takes ~20s…' : '— until you link it, messages are only recorded below (test mode).'}</span>${qr.error ? `<div class="late">${esc(qr.error)}</div>` : ''}</div><button class="btn primary" id="link" ${qr.status === 'starting' ? 'disabled' : ''}>Link WhatsApp</button></div>`}</div>

  <h2>Test the bot (pretend a message came in)</h2>
  <form class="panel form" id="sim"><label>From<select name="from">${people.filter(p => p.v).map(p => `<option value="${esc(p.v)}" ${p.self ? 'data-self="1"' : ''}>${esc(p.n)}</option>`).join('')}</select></label>
    <label>Attach files<input type="file" name="files" multiple></label>
    <label class="full">Message<input name="body" placeholder='e.g. "#AB23 final" from a designer, "Approved 👍" from a client, "ok AB23" from you'></label>
    <div class="full"><button class="btn primary">Simulate incoming message</button></div></form>

  <h2>Message log</h2>
  <div class="list log">${msgs.map(m => `<div class="item"><span class="${m.dir === 'in' ? 'pill-in' : 'pill-out'}">${m.dir === 'in' ? '⬅' : m.dir === 'out' ? '➡' : '⚠️'}</span><div class="txt"><div class="meta">${new Date(m.at).toLocaleString('en-IN')} · ${m.dir === 'in' ? 'from' : 'to'} <b>${esc(m.to)}</b>${m.simulated ? ' · <i>not sent (WhatsApp not linked)</i>' : ''}${m.files?.length ? ' · 📎 ' + m.files.map(esc).join(', ') : ''}</div>${esc(m.text)}</div></div>`).join('') || '<div class="empty">No messages yet.</div>'}</div>`;
  $('#link') && ($('#link').onclick = async () => { await act(() => api('POST', '/api/wa/start'), 'Starting WhatsApp…'); setTimeout(render, 4000); });
  $('#logout') && ($('#logout').onclick = () => confirm('Unlink WhatsApp?') && act(() => api('POST', '/api/wa/logout'), 'Unlinked').then(render));
  $('#chats') && ($('#chats').onclick = async () => { const cs = await api('GET', '/api/wa/chats');
    $('#chatList').innerHTML = `<div class="list" style="margin-top:12px;max-height:300px;overflow:auto">${cs.map(c => `<div class="item"><span>${c.isGroup ? '👥' : '👤'}</span><div class="grow">${esc(c.name)}</div><span class="code">${esc(c.id)}</span></div>`).join('')}</div>`; });
  $('#sim').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    if (e.target.from.selectedOptions[0]?.dataset.self) fd.append('fromSelf', 'true');
    await act(() => api('POST', '/api/wa/simulate', fd), 'Message processed');
    setTimeout(render, 600);
  };
  if (['qr', 'starting', 'authenticated'].includes(qr.status)) setTimeout(() => location.hash === '#whatsapp' && !document.activeElement?.closest('form') && render(), 4000);
}

// ---------------------------------------------------------------- Settings
function pageSettings() {
  const s = S.settings;
  const f = (k, label, type = 'text', hint = '') => `<label>${label}<input type="${type}" name="${k}" value="${esc(s[k])}">${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  const c = (k, label) => `<label class="check"><input type="checkbox" name="${k}" ${s[k] ? 'checked' : ''}> ${label}</label>`;
  $('#main').innerHTML = `<div class="head"><h1>Settings</h1></div>
  <form class="panel form" id="sf">
    ${f('agencyName', 'Agency name')}${f('ownerName', 'Your name')}
    ${f('ownerPhone', 'Your WhatsApp number', 'text', 'Approvals & reminders go here. If it is the same number you link, they arrive in your “Message yourself” chat.')}
    ${f('extraNotifyPhones', 'Also notify (comma separated)', 'text', 'e.g. the founder')}
    ${f('defaultCountryCode', 'Default country code')}${f('digestTime', 'Morning summary time', 'time')}
    ${f('leadDays', 'Buffer: content ready this many days before posting', 'number')}${f('briefDaysBeforeDue', 'Send brief this many days before designer due date', 'number')}
    ${f('defaultPostTime', 'Default posting time', 'time')}${f('clientFollowupHours', 'Nudge clients after (hours, 0 = never)', 'number')}
    ${f('quietStart', 'Quiet hours start', 'time')}${f('quietEnd', 'Quiet hours end', 'time')}
    <div class="full">${c('autoSendBriefs', 'Automatically send briefs to designers')}${c('clientOneAtATime', 'Send clients one item at a time (wait for their reply before the next)')}${c('autoAckClient', 'Auto-reply “thank you” to clients when they approve / give feedback')}${c('autoPostInstagram', 'Auto-publish to Instagram at posting time (clients with a token)')}</div>
    ${f('publicBaseUrl', 'Public URL of this app (for Instagram)', 'url', 'e.g. https://agency.yourdomain.com — see SETUP.md')}
    <div class="full"><button class="btn primary">Save settings</button></div></form>
  <h2>Your account</h2><div class="panel row"><span class="grow">Logged in as <b>${esc(ME.name)}</b></span><button class="btn" id="cpw">Change password</button><button class="btn" id="lo2">Log out</button></div>
  <h2>Preview of your morning WhatsApp summary</h2><pre class="panel" id="dg" style="white-space:pre-wrap;font:13px/1.5 inherit"></pre>`;
  api('GET', '/api/digest').then(r => $('#dg').textContent = r.text);
  $('#cpw').onclick = changePassword;
  $('#lo2').onclick = logout;
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
    ['autoSendBriefs', 'clientOneAtATime', 'autoAckClient', 'autoPostInstagram'].forEach(k => b[k] = !!b[k]);
    ['leadDays', 'briefDaysBeforeDue', 'clientFollowupHours'].forEach(k => b[k] = Number(b[k]));
    if (await act(() => api('PUT', '/api/settings', b), 'Settings saved')) render();
  };
}

// ---------------------------------------------------------------- modal + global clicks
function openModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); render(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(); });
$('#main').addEventListener('click', async e => {
  const open = e.target.closest('[data-open]');
  if (open) return openPost(open.dataset.open);
  const b = e.target.closest('[data-act]');
  if (b) {
    const notes = $(`#fb-${b.dataset.id}`)?.value || '';
    if (b.dataset.act === 'revision' && !notes.trim()) return toast('Type what should change in the box first');
    b.disabled = true;
    await act(() => api('POST', `/api/posts/${b.dataset.id}/action`, { action: b.dataset.act, notes }), { approve: 'Approved — sent to client', revision: 'Sent back to designer', markPosted: 'Marked posted 🎉', publishNow: 'Published 🎉' }[b.dataset.act]);
    render();
  }
  const cp = e.target.closest('[data-copy]');
  if (cp) { const p = post(cp.dataset.copy); await navigator.clipboard.writeText([p.caption, p.hashtags].filter(Boolean).join('\n\n')); toast('Caption copied'); }
});

// ---------------------------------------------------------------- login, setup, designer view
let ME = null, refreshTimer = null;
function solo(on) { document.body.classList.toggle('solo', on); }

async function boot() {
  clearInterval(refreshTimer);
  const a = await api('GET', '/api/auth/me');
  ME = a.user;
  if (!ME) return a.needsSetup ? pageSetup(a) : pageLogin(a);
  if (!ME.isAdmin) { solo(true); pageMyTasks(); refreshTimer = setInterval(() => !document.activeElement?.closest('form') && pageMyTasks(), 30000); return; }
  solo(false);
  $('#whoami').innerHTML = `${esc(ME.name)} · <a href="#" id="logout">Log out</a>`;
  $('#logout').onclick = e => { e.preventDefault(); logout(); };
  await load(); render();
  refreshTimer = setInterval(load, 15000);
}
async function logout() { await api('POST', '/api/auth/logout'); boot(); }

function authShell(inner) {
  solo(true);
  $('#main').innerHTML = `<div class="auth"><div class="brand" style="justify-content:center;margin-bottom:18px"><span class="logo"></span><span>AgencyFlow</span></div>${inner}</div>`;
}
function pageLogin(a) {
  authShell(`<form class="panel form" id="lf" style="grid-template-columns:1fr"><h1>Log in</h1><p class="sub" style="margin:0">${esc(a.agencyName || '')}</p>
    <label>WhatsApp number<input name="phone" required autocomplete="username" placeholder="98765 43210"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn primary">Log in</button><p class="hint">No login yet? Ask the founders to set one for you in Team.</p></form>`);
  $('#lf').onsubmit = async e => { e.preventDefault(); try { await api('POST', '/api/auth/login', Object.fromEntries(new FormData(e.target))); boot(); } catch (err) { toast('⚠️ ' + err.message); } };
}
function pageSetup(a) {
  if (!a.canSetup) return authShell(`<div class="panel"><h1>Almost ready</h1><p class="sub">AgencyFlow hasn't been set up yet. Open it on the computer that runs it (http://localhost:4000) to create the first account.</p></div>`);
  authShell(`<form class="panel form" id="sf" style="grid-template-columns:1fr"><h1>Create your account</h1><p class="sub" style="margin:0">You'll be the admin. Add your team and their logins after this.</p>
    <label>Your name<input name="name" required></label>
    <label>Your WhatsApp number (used to log in)<input name="phone" required placeholder="+91 98765 43210"></label>
    <label>Role<select name="role"><option value="cofounder">Co-founder</option><option value="founder">Founder</option></select></label>
    <label>Password (6+ characters)<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
    <button class="btn primary">Create account</button></form>`);
  $('#sf').onsubmit = async e => { e.preventDefault(); try { await api('POST', '/api/auth/setup', Object.fromEntries(new FormData(e.target))); boot(); } catch (err) { toast('⚠️ ' + err.message); } };
}

async function pageMyTasks() {
  const tasks = await api('GET', '/api/my/tasks');
  const t = todayStr();
  const todo = tasks.filter(x => ['briefed', 'revision'].includes(x.status));
  const waiting = tasks.filter(x => x.status === 'submitted');
  const done = tasks.filter(x => !['briefed', 'revision', 'submitted'].includes(x.status));
  const fileLink = (x, f) => `<a class="btn sm" href="/files/${x.id}/${encodeURIComponent(f.name)}" target="_blank" download>⬇ ${esc(f.name)}</a>`;
  const card = x => {
    const fb = x.feedback[x.feedback.length - 1];
    const latest = x.files.filter(f => f.version === x.version);
    const late = x.dueDate < t && ['briefed', 'revision'].includes(x.status);
    return `<div class="panel task">
      <div class="row"><span class="dot" style="background:${x.client?.color || '#999'}"></span><b>${esc(x.client?.name || '')}</b><span class="code">#${x.code}</span><span class="tag">${TYPES[x.type] || x.type}</span><span class="grow"></span><span class="tag st-${x.status}">${esc(x.statusLabel)}</span></div>
      <h2 style="margin:10px 0 4px">${esc(x.title)}</h2>
      <div class="${late ? 'late' : 'sub'}">Due ${pretty(x.dueDate)}${late ? ' — overdue' : x.dueDate === t ? ' — today' : ''} · goes live ${pretty(x.postDate)}</div>
      ${x.status === 'revision' && fb ? `<div class="feedback" style="margin-top:10px"><b>Changes requested by ${esc(fb.source)}</b>\n${esc(fb.notes)}</div>` : ''}
      ${x.brief ? `<h3>Brief</h3><div class="pre">${esc(x.brief)}</div>` : ''}
      ${x.caption ? `<h3>Copy / caption</h3><div class="pre">${esc(x.caption)}</div>` : ''}
      ${x.client?.guidelines ? `<details><summary>${esc(x.client.name)} guidelines</summary><div class="pre">${esc(x.client.guidelines)}</div></details>` : ''}
      ${x.refFiles.length ? `<h3>Reference files</h3><div class="row">${x.refFiles.map(f => fileLink(x, f)).join('')}</div>` : ''}
      ${latest.length ? `<h3>Your latest upload (v${x.version})</h3><div class="row">${latest.map(f => fileLink(x, f)).join('')}</div>` : ''}
      ${['briefed', 'revision', 'submitted'].includes(x.status) ? `<form class="row upl" data-id="${x.id}" style="margin-top:12px"><input type="file" name="files" multiple required><button class="btn primary">${x.status === 'submitted' ? 'Replace with new version' : 'Submit work'}</button></form>
        <p class="hint">Full quality, up to 500 MB per file. Several files = carousel.</p>` : ''}
    </div>`;
  };
  $('#main').innerHTML = `<div class="head"><div><h1>Hi ${esc(ME.name.split(' ')[0])} 👋</h1><div class="sub">${todo.length ? `${todo.length} task${todo.length > 1 ? 's' : ''} to work on` : 'All caught up!'}</div></div>
    <div class="row"><button class="btn" id="pw">Change password</button><button class="btn" id="lo">Log out</button></div></div>
    ${todo.length ? `<h2>To do <span class="count">${todo.length}</span></h2><div class="tasks">${todo.map(card).join('')}</div>` : '<div class="empty">Nothing assigned right now. New briefs show up here and on WhatsApp.</div>'}
    ${waiting.length ? `<h2>Waiting for review <span class="count">${waiting.length}</span></h2><div class="tasks">${waiting.map(card).join('')}</div>` : ''}
    ${done.length ? `<h2>Approved / done <span class="count">${done.length}</span></h2><div class="list">${done.map(x => `<div class="item" style="cursor:default"><span class="dot" style="background:${x.client?.color}"></span><span class="code">#${x.code}</span><div class="grow">${esc(x.title)} <span class="sub">· ${esc(x.client?.name || '')}</span></div><span class="tag st-${x.status}">${esc(x.statusLabel)}</span></div>`).join('')}</div>` : ''}`;
  $('#lo').onclick = logout;
  $('#pw').onclick = changePassword;
  document.querySelectorAll('.upl').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Uploading…';
    try { const r = await api('POST', `/api/my/tasks/${f.dataset.id}/files`, new FormData(f)); toast(`Sent for review ✓ (v${r.version})`); }
    catch (err) { toast('⚠️ ' + err.message); }
    pageMyTasks();
  });
}

function changePassword() {
  openModal(`<div class="head"><h1>Change password</h1><button class="btn" data-close>Close</button></div>
    <form class="form" id="cp" style="grid-template-columns:1fr"><label>Current password<input type="password" name="current" required></label>
    <label>New password (6+ characters)<input type="password" name="password" minlength="6" required></label><button class="btn primary">Save</button></form>`);
  $('#cp').onsubmit = async e => { e.preventDefault(); try { await api('PUT', '/api/me/password', Object.fromEntries(new FormData(e.target))); toast('Password changed'); $('#modal').classList.add('hidden'); } catch (err) { toast('⚠️ ' + err.message); } };
}

boot();
