const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const { db, save, id, logActivity, UPLOADS } = require('./lib/db');
const { addDays, parseYmd, ymd } = require('./lib/util');
const wa = require('./lib/whatsapp');
const W = require('./lib/workflow');
const IG = require('./lib/instagram');
const inbound = require('./lib/inbound');
const { startScheduler, tick } = require('./lib/scheduler');

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0'; // reachable by your team on the same Wi-Fi (login required)
const auth = require('./lib/auth');
const { last10 } = require('./lib/util');

const app = express();
app.use(express.json({ limit: '2mb' }));
const wrap = fn => async (req, res) => {
  try { await fn(req, res); } catch (e) { if (!res.headersSent) res.status(400).json({ error: e.message }); }
};

// Instagram fetches media from here — public, but only with the post's secret token.
app.get('/public-media/:postId/:token/:name', (req, res) => {
  const p = W.findPost(req.params.postId);
  if (!p || !p.mediaToken || p.mediaToken !== req.params.token) return res.sendStatus(404);
  const f = W.latestFiles(p).find(f => f.name === req.params.name);
  if (!f) return res.sendStatus(404);
  res.type(f.mime).sendFile(f.path);
});

// ---------- logins ----------
app.use(auth.middleware);
app.use(express.static(path.join(__dirname, 'public')));

const me = u => u && ({ id: u.id, name: u.name, role: u.role, phone: u.phone, isAdmin: auth.isAdmin(u) });
app.get('/api/auth/me', (req, res) => res.json({
  user: me(req.user), needsSetup: !auth.adminExists(), canSetup: !auth.adminExists() && auth.isLocal(req),
  agencyName: db.settings.agencyName,
}));
app.post('/api/auth/login', wrap((req, res) => {
  const m = auth.login(req.body.phone, req.body.password, req.socket.remoteAddress);
  auth.createSession(res, m);
  res.json({ user: me(m) });
}));
app.post('/api/auth/logout', (req, res) => { auth.destroySession(req, res); res.json({ ok: true }); });
// First run only, and only from this Mac: create the first founder/co-founder account.
app.post('/api/auth/setup', wrap((req, res) => {
  if (auth.adminExists()) throw new Error('Already set up — please log in');
  if (!auth.isLocal(req)) throw new Error('First-time setup must be done on the computer running AgencyFlow');
  const { name, phone, password, role } = req.body;
  if (!name || !phone || String(password || '').length < 6) throw new Error('Name, phone and a password of 6+ characters are required');
  let m = db.team.find(x => x.phone && last10(x.phone) === last10(phone));
  if (!m) { m = { id: id(), createdAt: new Date().toISOString() }; db.team.push(m); }
  Object.assign(m, { name, phone, role: auth.ADMIN_ROLES.includes(role) ? role : 'cofounder', password: auth.hashPassword(password), active: true });
  if (!db.settings.ownerPhone) db.settings.ownerPhone = phone;
  if (!db.settings.ownerName) db.settings.ownerName = name.split(' ')[0];
  save(); auth.createSession(res, m); res.json({ user: me(m) });
}));
app.put('/api/me/password', wrap((req, res) => {
  const u = db.team.find(m => m.id === req.user.id);
  if (!auth.verifyPassword(req.body.current, u.password)) throw new Error('Current password is wrong');
  if (String(req.body.password || '').length < 6) throw new Error('New password needs 6+ characters');
  u.password = auth.hashPassword(req.body.password); save(); res.json({ ok: true });
}));

// Everything below needs a login. Designers/editors can only reach their own tasks.
const MEMBER_OK = [/^\/api\/me\b/, /^\/api\/my\//, /^\/files\//];
app.use(['/api', '/files'], (req, res, next) => {
  const url = req.originalUrl.split('?')[0];
  if (url.startsWith('/api/auth/')) return next();
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  if (auth.isAdmin(req.user) || MEMBER_OK.some(r => r.test(url))) return next();
  res.status(403).json({ error: 'Only founders can do that' });
});

app.get('/files/:postId/:name', (req, res) => {
  const p = W.findPost(req.params.postId);
  if (!p || (!auth.isAdmin(req.user) && p.assigneeId !== req.user.id)) return res.sendStatus(404);
  const f = [...p.files, ...(p.refFiles || [])].find(f => f.name === req.params.name);
  if (!f) return res.sendStatus(404);
  res.type(f.mime).sendFile(f.path);
});

const upload = multer({ dest: path.join(UPLOADS, '_tmp'), limits: { fileSize: 500 * 1024 * 1024 } });
const stripFile = f => ({ id: f.id, name: f.name, mime: f.mime, version: f.version, from: f.from, at: f.at });
const publicPost = p => ({ ...p, files: p.files.map(stripFile), refFiles: (p.refFiles || []).map(stripFile), waMsgIds: undefined, mediaToken: undefined });
const publicMember = m => ({ ...m, password: undefined, hasLogin: !!m.password, isAdmin: auth.isAdmin(m), pendingFiles: (m.pendingFiles || []).length });
function lanUrls() {
  return Object.values(require('os').networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${PORT}`);
}
const publicClient = c =>({ ...c, igAccessToken: undefined, hasIgToken: !!c.igAccessToken });

app.get('/api/state', (req, res) => {
  const t = W.buildToday();
  const ids = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Array.isArray(v) ? v.map(p => p.id) : v]));
  res.json({
    settings: db.settings, team: db.team.map(publicMember), lanUrls: lanUrls(), me: me(req.user),
    clients: db.clients.map(publicClient), posts: db.posts.map(publicPost),
    statuses: W.STATUSES, today: ids, wa: { status: wa.wa.status, me: wa.wa.me, error: wa.wa.error, hasQr: !!wa.wa.qr },
  });
});

// ---------- settings ----------
app.put('/api/settings', wrap((req, res) => {
  for (const k of Object.keys(db.settings)) if (req.body[k] !== undefined) db.settings[k] = req.body[k];
  save(); res.json(db.settings);
}));

// ---------- clients & team ----------
function crud(name, fields, after = x => x) {
  const list = () => db[name];
  app.post(`/api/${name}`, wrap((req, res) => {
    const item = { id: id(), createdAt: new Date().toISOString() };
    fields.forEach(f => { if (req.body[f] !== undefined) item[f] = req.body[f]; });
    list().push(item); save(); res.json(after(item));
  }));
  app.put(`/api/${name}/:id`, wrap((req, res) => {
    const item = list().find(x => x.id === req.params.id);
    if (!item) throw new Error('Not found');
    fields.forEach(f => {
      if (req.body[f] === undefined) return;
      if (f === 'igAccessToken' && req.body[f] === '') return; // keep existing token when left blank
      item[f] = req.body[f];
    });
    save(); res.json(after(item));
  }));
  app.delete(`/api/${name}/:id`, wrap((req, res) => {
    db[name] = list().filter(x => x.id !== req.params.id); save(); res.json({ ok: true });
  }));
}
crud('clients', ['name', 'contactName', 'whatsapp', 'instagram', 'guidelines', 'color', 'needsApproval', 'igUserId', 'igAccessToken', 'postsPerWeek', 'notes', 'active'], publicClient);
crud('team', ['name', 'role', 'phone', 'skills', 'active'], publicMember);
// Set (or remove, with an empty password) someone's login
app.post('/api/team/:id/password', wrap((req, res) => {
  const m = db.team.find(x => x.id === req.params.id);
  if (!m) throw new Error('Not found');
  const pw = String(req.body.password || '');
  if (pw && pw.length < 6) throw new Error('Password needs 6+ characters');
  if (!pw && m.id === req.user.id) throw new Error("You can't remove your own login");
  m.password = pw ? auth.hashPassword(pw) : undefined;
  auth.dropSessionsFor(m.id); save(); res.json(publicMember(m));
}));

// ---------- designer / editor view: only their own tasks ----------
const DESIGNER_LABELS = { briefed: 'To do', revision: 'Changes needed', submitted: 'In review', approved: 'Approved · with client', client_review: 'Approved · with client', ready: 'Final ✓', posted: 'Posted 🎉' };
const MY_STATUSES = ['briefed', 'revision', 'submitted', 'approved', 'client_review', 'ready', 'posted'];
app.get('/api/my/tasks', (req, res) => {
  const mine = db.posts.filter(p => p.assigneeId === req.user.id && MY_STATUSES.includes(p.status) && (p.status !== 'posted' || p.postDate >= addDays(ymd(new Date()), -14)));
  res.json(mine.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(p => {
    const c = W.clientOf(p);
    return {
      id: p.id, code: p.code, title: p.title, type: p.type, status: p.status, statusLabel: DESIGNER_LABELS[p.status] || W.STATUSES[p.status],
      dueDate: p.dueDate, postDate: p.postDate, brief: p.brief, caption: p.caption, version: p.version,
      client: c ? { name: c.name, color: c.color, instagram: c.instagram, guidelines: c.guidelines } : null,
      refFiles: (p.refFiles || []).map(stripFile), files: p.files.map(stripFile), feedback: p.feedback || [],
    };
  }));
});
app.post('/api/my/tasks/:id/files', upload.array('files', 20), wrap(async (req, res) => {
  const p = W.findPost(req.params.id);
  if (!p || p.assigneeId !== req.user.id) throw new Error('Not your task');
  if (!['briefed', 'revision', 'submitted'].includes(p.status)) throw new Error('This task is already approved — ask the founders if it needs changes');
  if (!req.files?.length) throw new Error('Choose at least one file');
  await W.submitWork(p, req.files.map(f => ({ path: f.path, name: f.originalname, mime: f.mimetype })), req.user.name, { viaWeb: true });
  res.json({ ok: true, version: p.version });
}));

// ---------- posts ----------
const POST_FIELDS = ['clientId', 'title', 'type', 'brief', 'caption', 'hashtags', 'postDate', 'postTime', 'dueDate', 'assigneeId', 'status'];
app.post('/api/posts', wrap((req, res) => {
  if (!req.body.clientId || !req.body.postDate) throw new Error('Client and post date are required');
  res.json(publicPost(W.createPost(req.body)));
}));
app.put('/api/posts/:id', wrap((req, res) => {
  const p = W.findPost(req.params.id);
  if (!p) throw new Error('Not found');
  const before = p.status;
  POST_FIELDS.forEach(f => { if (req.body[f] !== undefined) p[f] = req.body[f]; });
  if (req.body.postDate && !req.body.dueDate) p.dueDate = addDays(p.postDate, -Number(db.settings.leadDays));
  if (before !== p.status) W.history(p, 'status set manually', W.STATUSES[p.status]);
  save(); res.json(publicPost(p));
}));
app.delete('/api/posts/:id', wrap((req, res) => {
  const p = W.findPost(req.params.id);
  if (p) fs.rm(path.join(UPLOADS, p.id), { recursive: true, force: true }, () => {});
  db.posts = db.posts.filter(x => x.id !== req.params.id); save(); res.json({ ok: true });
}));

// Plan a whole month in one go: every Mon/Wed/Fri between two dates, etc.
app.post('/api/posts/bulk', wrap((req, res) => {
  const { clientId, from, to, weekdays = [], type = 'post', assigneeId, titlePrefix = 'Post', postTime } = req.body;
  if (!clientId || !from || !to || !weekdays.length) throw new Error('Pick a client, date range and at least one weekday');
  const made = [];
  for (let d = parseYmd(from); d <= parseYmd(to); d.setDate(d.getDate() + 1)) {
    if (!weekdays.includes(d.getDay())) continue;
    made.push(W.createPost({ clientId, type, assigneeId, postTime, postDate: ymd(d), title: `${titlePrefix} ${made.length + 1}` }));
    if (made.length > 200) break;
  }
  res.json({ created: made.length });
}));

app.post('/api/posts/:id/files', upload.array('files', 20), wrap(async (req, res) => {
  const p = W.findPost(req.params.id);
  if (!p) throw new Error('Not found');
  const files = req.files.map(f => ({ path: f.path, name: f.originalname, mime: f.mimetype }));
  if (req.query.kind === 'ref') {
    p.refFiles.push(...W.attachFiles(p, files, 'ref', 'you'));
    W.history(p, 'reference files added', files.map(f => f.name).join(', '));
  } else {
    p.version = (p.version || 0) + 1;
    p.files.push(...W.attachFiles(p, files, 'work', 'dashboard'));
    if (['planned', 'briefed', 'revision'].includes(p.status)) p.status = 'submitted';
    W.history(p, `v${p.version} uploaded`, 'from dashboard');
  }
  save(); res.json(publicPost(p));
}));
app.delete('/api/posts/:id/files/:fileId', wrap((req, res) => {
  const p = W.findPost(req.params.id);
  for (const key of ['files', 'refFiles']) {
    const f = p[key].find(f => f.id === req.params.fileId);
    if (f) { fs.rm(f.path, { force: true }, () => {}); p[key] = p[key].filter(x => x !== f); }
  }
  save(); res.json(publicPost(p));
}));

app.post('/api/posts/:id/action', wrap(async (req, res) => {
  const p = W.findPost(req.params.id);
  if (!p) throw new Error('Not found');
  const { action, notes = '' } = req.body;
  switch (action) {
    case 'sendBrief': await W.sendBrief(p); break;
    case 'approve': await W.approveInternal(p); break;
    case 'revision': await W.requestRevision(p, notes, 'you'); break;
    case 'sendToClient': await W.sendToClient(p); break;
    case 'clientApproved': await W.clientApproved(p, 'marked in dashboard'); break;
    case 'clientChanges': await W.requestRevision(p, notes, W.clientOf(p)?.name || 'client'); break;
    case 'markPosted': W.markPosted(p, notes); break;
    case 'publishNow': await IG.publish(p); break;
    default: throw new Error('Unknown action');
  }
  res.json(publicPost(p));
}));

// ---------- WhatsApp ----------
app.get('/api/wa/qr', (req, res) => res.json({ status: wa.wa.status, qr: wa.wa.qr, me: wa.wa.me, error: wa.wa.error }));
app.post('/api/wa/start', wrap(async (req, res) => { await wa.start(); res.json({ ok: true }); }));
app.post('/api/wa/logout', wrap(async (req, res) => { await wa.logout(); res.json({ ok: true }); }));
app.get('/api/wa/chats', wrap(async (req, res) => res.json(await wa.listChats())));
app.get('/api/messages', (req, res) => res.json(db.messages.slice(-300).reverse()));
app.get('/api/activity', (req, res) => res.json(db.activity.slice(-200).reverse()));

// Test the bot without a phone: pretend someone sent a WhatsApp message.
app.post('/api/wa/simulate', upload.array('files', 10), wrap(async (req, res) => {
  const { from, chat, body = '', quotedId } = req.body;
  const files = (req.files || []).map(f => ({ path: f.path, name: f.originalname, mime: f.mimetype }));
  const { chatIdFor } = require('./lib/util');
  const cid = chat || chatIdFor(from, db.settings.defaultCountryCode);
  await inbound.handle({ chat: cid, isGroup: cid.endsWith('@g.us'), senderNumber: from, body, files, quotedId, fromSelf: req.body.fromSelf === 'true' });
  res.json({ ok: true });
}));

app.post('/api/digest', wrap(async (req, res) => { await W.sendDigest(); res.json({ text: W.digestText() }); }));
app.get('/api/digest', (req, res) => res.json({ text: W.digestText() }));
app.post('/api/tick', wrap(async (req, res) => { await tick(); res.json({ ok: true }); }));

wa.onMessage(inbound.handle);

app.listen(PORT, HOST, () => {
  console.log(`\n  AgencyFlow running → http://localhost:${PORT}\n`);
  logActivity('App started');
  if (fs.existsSync(path.join(require('./lib/db').DATA_DIR, 'wa-session')) && process.env.NO_WHATSAPP !== '1') wa.start();
  startScheduler();
});
