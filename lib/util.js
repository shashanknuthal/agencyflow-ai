const pad = n => String(n).padStart(2, '0');

function ymd(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function today() { return ymd(); }
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
function daysUntil(s) { return Math.round((parseYmd(s) - parseYmd(today())) / 86400000); }
function nowHM() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function prettyDate(s) {
  if (!s) return '—';
  return parseYmd(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function digits(x) { return String(x || '').replace(/\D/g, ''); }
function last10(x) { return digits(x).slice(-10); }

// Turn "98765 43210", "+91 98765-43210" or a group id into a WhatsApp chat id.
function chatIdFor(x, cc = '91') {
  if (!x) return null;
  const s = String(x).trim();
  if (s.includes('@')) return s;
  let d = digits(s);
  if (d.length === 10) d = cc + d;
  return d ? `${d}@c.us` : null;
}

function inQuietHours(settings) {
  const t = nowHM();
  const { quietStart: a, quietEnd: b } = settings;
  if (!a || !b) return false;
  return a > b ? (t >= a || t < b) : (t >= a && t < b);
}

module.exports = { ymd, today, parseYmd, addDays, daysUntil, nowHM, prettyDate, digits, last10, chatIdFor, inQuietHours };
