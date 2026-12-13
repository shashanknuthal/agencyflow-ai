// The heart of the app: every status change of a piece of content goes through here.
const fs = require('fs');
const path = require('path');
const { db, save, id, newCode, logActivity, UPLOADS } = require('./db');
const { today, addDays, daysUntil, prettyDate, chatIdFor } = require('./util');
const wa = require('./whatsapp');

const STATUSES = {
  planned: 'Planned',
  briefed: 'With designer',
  submitted: 'Needs your approval',
  revision: 'In revision',
  approved: 'Queued for client',
  client_review: 'With client',
  ready: 'Approved · scheduled',
  posted: 'Posted',
};
const OPEN_FOR_TEAM = ['briefed', 'revision'];
const TYPE_LABEL = { post: 'Post', carousel: 'Carousel', reel: 'Reel', story: 'Story' };

const S = () => db.settings;
const cc = () => S().defaultCountryCode || '91';
const findPost = pid => db.posts.find(p => p.id === pid);
const byCode = code => db.posts.find(p => p.code === String(code || '').toUpperCase());
const clientOf = p => db.clients.find(c => c.id === p.clientId);
const memberOf = p => db.team.find(m => m.id === p.assigneeId);

function history(post, event, note = '') {
  const by = require('./auth').currentUser()?.name || null; // null = the bot / WhatsApp
  post.history = post.history || [];
  post.history.push({ at: new Date().toISOString(), event, note, by });
  post.updatedAt = new Date().toISOString();
  logActivity(`#${post.code} ${event}${note ? ' — ' + note.slice(0, 120) : ''}${by ? ` (by ${by})` : ''}`, post.id);
  save();
}

function latestFiles(post) {
  const v = post.version || 0;
  return (post.files || []).filter(f => f.version === v);
}

// Move files (from WhatsApp inbox or upload temp) into the post's folder.
function attachFiles(post, files, kind, from) {
  const dir = path.join(UPLOADS, post.id);
  fs.mkdirSync(dir, { recursive: true });
  return files.map(f => {
    const name = `${kind === 'ref' ? 'ref' : 'v' + (post.version || 0)}-${f.name}`.replace(/[^\w.\-]+/g, '_');
    const dest = path.join(dir, name);
    fs.renameSync(f.path, dest);
    return { id: id(), name, path: dest, mime: f.mime, version: post.version || 0, from, at: new Date().toISOString() };
  });
}

function createPost(data) {
  const s = S();
  const post = {
    id: id(), code: newCode(), clientId: data.clientId, title: data.title || 'Untitled',
    type: data.type || 'post', brief: data.brief || '', caption: data.caption || '', hashtags: data.hashtags || '',
    postDate: data.postDate, postTime: data.postTime || s.defaultPostTime,
    dueDate: data.dueDate || addDays(data.postDate, -Number(s.leadDays || 15)),
    assigneeId: data.assigneeId || null, status: 'planned', version: 0,
    refFiles: [], files: [], feedback: [], history: [], waMsgIds: [],
    createdAt: new Date().toISOString(),
  };
  db.posts.push(post);
  history(post, 'created', `${post.title} for ${prettyDate(post.postDate)}`);
  return post;
}

async function notifyOwner(text, files = [], postId = null) {
  const s = S();
  const targets = [s.ownerPhone, ...String(s.extraNotifyPhones || '').split(',')].map(x => x && x.trim()).filter(Boolean);
  for (const t of targets) await wa.send(chatIdFor(t, cc()), text, files, { postId, toName: 'You' });
}

async function sendBrief(post) {
  const m = memberOf(post);
  if (!m) throw new Error('Assign someone first');
  const c = clientOf(post);
  const lines = [
    `🎨 *New task #${post.code}* — ${c?.name || ''}`,
    `${TYPE_LABEL[post.type] || post.type}: *${post.title}*`,
    `⏰ Please deliver by *${prettyDate(post.dueDate)}* (goes live ${prettyDate(post.postDate)})`,
  ];
  if (post.brief) lines.push('', '*Brief*', post.brief);
  if (post.caption) lines.push('', '*Caption / copy*', post.caption);
  if (c?.guidelines) lines.push('', `*${c.name} guidelines*`, c.guidelines);
  lines.push('', `When it's ready, send the file here with *#${post.code}* in the caption.`);
  const r = await wa.send(chatIdFor(m.phone, cc()), lines.join('\n'), post.refFiles || [], { postId: post.id, toName: m.name });
  post.waMsgIds.push(...r.ids);
  post.status = post.status === 'planned' ? 'briefed' : post.status;
  post.briefSentAt = new Date().toISOString();
  history(post, 'brief sent', `to ${m.name}`);
}

async function submitWork(post, files, fromName, { viaWeb = false } = {}) {
  post.version = (post.version || 0) + 1;
  post.files.push(...attachFiles(post, files, 'work', fromName));
  post.status = 'submitted';
  history(post, `v${post.version} submitted`, `by ${fromName}${viaWeb ? ' (web upload)' : ''}`);
  const m = memberOf(post);
  if (m && !viaWeb) await wa.send(chatIdFor(m.phone, cc()), `Got it ✅ #${post.code} v${post.version} received. I'll get back to you after review.`, [], { postId: post.id, toName: m.name });
  const c = clientOf(post);
  await notifyOwner(
    [`🆕 *#${post.code} ready for your review* (v${post.version} by ${fromName})`,
     `${c?.name || ''} · ${TYPE_LABEL[post.type] || post.type}: ${post.title}`,
     `Goes live ${prettyDate(post.postDate)}`, '',
     `Reply *ok ${post.code}* → send to client`,
     `Reply *redo ${post.code} <changes>* → back to ${m?.name || 'designer'}`].join('\n'),
    latestFiles(post), post.id);
}

async function approveInternal(post) {
  if (!latestFiles(post).length) throw new Error('No files to approve yet');
  const c = clientOf(post);
  if (c && c.needsApproval === false) {
    post.status = 'ready';
    history(post, 'approved by you', 'client approval not needed — scheduled');
    return;
  }
  post.status = 'approved';
  history(post, 'approved by you', 'queued for client');
  await pumpClientQueue(post.clientId);
}

async function sendToClient(post) {
  const c = clientOf(post);
  if (!c?.whatsapp) throw new Error('Client has no WhatsApp number/group');
  const text = [
    `Hi${c.contactName ? ' ' + c.contactName : ''}! 👋 Here's the ${(TYPE_LABEL[post.type] || 'post').toLowerCase()} for *${prettyDate(post.postDate)}* — ${post.title} (ref #${post.code})`,
    ...(post.caption ? ['', '*Caption*', post.caption + (post.hashtags ? '\n\n' + post.hashtags : '')] : []),
    '', 'Please reply *Approved* ✅ or let us know any changes.',
  ].join('\n');
  const r = await wa.send(chatIdFor(c.whatsapp, cc()), text, latestFiles(post), { postId: post.id, toName: c.name });
  post.waMsgIds.push(...r.ids);
  post.status = 'client_review';
  post.sentToClientAt = new Date().toISOString();
  post.lastClientNudge = null;
  history(post, 'sent to client', c.name);
}

// Sends approved work to each client — one at a time if that setting is on,
// so the client's reply can never be confused between two items.
async function pumpClientQueue(clientId) {
  const c = db.clients.find(x => x.id === clientId);
  if (!c?.whatsapp) return;
  const inReview = db.posts.filter(p => p.clientId === clientId && p.status === 'client_review');
  const queued = db.posts.filter(p => p.clientId === clientId && p.status === 'approved').sort((a, b) => a.postDate.localeCompare(b.postDate));
  if (S().clientOneAtATime) {
    if (!inReview.length && queued[0]) await sendToClient(queued[0]);
  } else {
    for (const p of queued) await sendToClient(p);
  }
}

async function requestRevision(post, notes, source = 'you', files = []) {
  post.feedback.push({ at: new Date().toISOString(), source, notes });
  const refs = files.length ? attachFiles(post, files, 'ref', source) : [];
  post.status = 'revision';
  history(post, `changes requested by ${source}`, notes);
  const m = memberOf(post);
  const c = clientOf(post);
  if (m) {
    await wa.send(chatIdFor(m.phone, cc()),
      [`✏️ *Changes needed on #${post.code}* — ${c?.name || ''} · ${post.title}`, `(feedback from ${source})`, '', notes || '(see attached)', '', `Please send the updated file with *#${post.code}*.`].join('\n'),
      refs, { postId: post.id, toName: m.name });
  }
  if (source !== 'you') await pumpClientQueue(post.clientId);
}

async function clientApproved(post, note = '') {
  post.status = 'ready';
  post.clientApprovedAt = new Date().toISOString();
  history(post, 'approved by client', note);
  await pumpClientQueue(post.clientId);
}

function markPosted(post, permalink = '') {
  post.status = 'posted';
  post.postedAt = new Date().toISOString();
  post.permalink = permalink || post.permalink || '';
  history(post, 'posted', permalink);
}

// ---------- "Today" view, shared by the dashboard and the WhatsApp digest ----------
function buildToday() {
  const t = today();
  const s = S();
  const open = db.posts.filter(p => p.status !== 'posted');
  const bySort = (a, b) => a.postDate.localeCompare(b.postDate);
  const lead = Number(s.leadDays || 15);
  return {
    date: t,
    toApprove: open.filter(p => p.status === 'submitted').sort(bySort),
    postingToday: open.filter(p => p.status === 'ready' && p.postDate <= t).sort(bySort),
    notReadyForToday: open.filter(p => p.status !== 'ready' && p.postDate <= t).sort(bySort),
    withClient: open.filter(p => ['client_review', 'approved'].includes(p.status)).sort(bySort),
    teamDue: open.filter(p => OPEN_FOR_TEAM.includes(p.status) && p.dueDate <= addDays(t, 1)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    unassigned: open.filter(p => !p.assigneeId && p.status === 'planned' && daysUntil(p.postDate) <= lead + Number(s.briefDaysBeforeDue || 7)).sort(bySort),
    atRisk: open.filter(p => ['planned', 'briefed', 'revision'].includes(p.status) && daysUntil(p.postDate) < lead && p.postDate > t).sort(bySort),
    nextWeek: open.filter(p => p.postDate > t && p.postDate <= addDays(t, 7)).sort(bySort),
  };
}

function digestText() {
  const d = buildToday();
  const s = S();
  const name = p => `#${p.code} ${clientOf(p)?.name || ''} · ${p.title}`;
  const out = [`☀️ *Good morning${s.ownerName ? ', ' + s.ownerName : ''}!* — ${prettyDate(d.date)}`];
  const sec = (title, list, fmt = name) => { if (list.length) out.push('', `*${title} (${list.length})*`, ...list.slice(0, 12).map(p => '• ' + fmt(p))); };
  sec('✅ Needs your approval', d.toApprove, p => `${name(p)} (v${p.version} by ${memberOf(p)?.name || '?'})`);
  sec('📤 Posting today', d.postingToday, p => `${name(p)} @ ${p.postTime}${p.postDate < d.date ? ' ⚠️ overdue' : ''}`);
  sec('🚨 Due to post but NOT approved', d.notReadyForToday, p => `${name(p)} — ${STATUSES[p.status]}`);
  sec('🎨 Team deliveries due', d.teamDue, p => `${name(p)} — ${memberOf(p)?.name || 'unassigned'}, due ${prettyDate(p.dueDate)}`);
  sec('⏳ Waiting on clients', d.withClient, p => `${name(p)}${p.sentToClientAt ? ` (sent ${Math.floor((Date.now() - new Date(p.sentToClientAt)) / 86400000)}d ago)` : ' (queued)'}`);
  sec(`⚠️ Behind the ${s.leadDays}-day buffer`, d.atRisk, p => `${name(p)} posts ${prettyDate(p.postDate)} — ${STATUSES[p.status]}`);
  sec('👤 Needs a designer', d.unassigned);
  if (out.length === 1) out.push('', 'Nothing needs you today. 🎉');
  out.push('', 'Reply *ok CODE* to approve · *redo CODE notes* for changes · *today* for this summary');
  return out.join('\n');
}

async function sendDigest() {
  await notifyOwner(digestText());
  db.meta.lastDigest = new Date().toISOString();
  save();
}

module.exports = {
  STATUSES, TYPE_LABEL, OPEN_FOR_TEAM, findPost, byCode, clientOf, memberOf, latestFiles, attachFiles, history,
  createPost, sendBrief, submitWork, approveInternal, sendToClient, pumpClientQueue, requestRevision, clientApproved,
  markPosted, notifyOwner, buildToday, digestText, sendDigest,
};
