// Tiny JSON-file database. Fine for an agency-sized dataset (thousands of posts).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
const UPLOADS = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const DEFAULT_SETTINGS = {
  agencyName: 'My Agency',
  ownerName: '',
  ownerPhone: '',            // where your reminders/approvals go (can be your own number)
  extraNotifyPhones: '',     // e.g. the founder, comma separated
  defaultCountryCode: '91',
  digestTime: '09:00',
  leadDays: 15,              // content must be client-approved this many days before posting
  briefDaysBeforeDue: 7,     // brief goes to the designer this many days before their due date
  autoSendBriefs: true,
  clientOneAtATime: true,    // send one item per client and wait for their reply before the next
  clientFollowupHours: 48,
  autoAckClient: true,
  defaultPostTime: '18:00',
  autoPostInstagram: false,
  publicBaseUrl: '',         // public https URL of this app (needed by Instagram to fetch media)
  quietStart: '21:00',       // no nudges to clients/team between these times
  quietEnd: '09:30',
};

const DEFAULTS = {
  settings: DEFAULT_SETTINGS,
  team: [],
  clients: [],
  posts: [],
  messages: [],
  activity: [],
  sessions: {},
  meta: { lastDigest: null, lastDailyRun: null },
};

function load() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!d || !['posts','clients','team','messages','activity'].every(k => Array.isArray(d[k]))) {
      throw new Error('Invalid legacy database structure');
    }
    return { ...structuredClone(DEFAULTS), ...d, settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) }, meta: { ...DEFAULTS.meta, ...(d.meta || {}) } };
  } catch (error) {
    if (error.code !== 'ENOENT' || fs.existsSync(FILE + '.tmp')) {
      throw new Error('Database unavailable. Preserve data and inspect the last backup before restarting.');
    }
    return structuredClone(DEFAULTS);
  }
}

const db = load();
let timer = null;

function flush() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), {mode: 0o600, flush: true});
  fs.renameSync(tmp, FILE);
}
// Write at most 150 ms after the first change (never postponed by further changes).
function save() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flush(); }, 150);
}
function flushAndExit() { try { clearTimeout(timer); flush(); } catch (e) { console.error(e); process.exit(1); } process.exit(0); }
process.on('SIGTERM', flushAndExit);
process.on('SIGINT', flushAndExit);
process.on('exit', () => { try { if (timer) flush(); } catch {} });

const id = () => crypto.randomUUID();

// Short human codes like "AB12" that people can type in WhatsApp.
function newCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const D = '23456789';
  const used = new Set(db.posts.map(p => p.code));
  for (;;) {
    const c = L[crypto.randomInt(L.length)] + L[crypto.randomInt(L.length)] + D[crypto.randomInt(D.length)] + D[crypto.randomInt(D.length)];
    if (!used.has(c)) return c;
  }
}

function logActivity(text, postId = null) {
  db.activity.push({ id: id(), at: new Date().toISOString(), text, postId });
  save();
}

module.exports = { db, save, flush, id, newCode, logActivity, DATA_DIR, UPLOADS, DEFAULT_SETTINGS };
