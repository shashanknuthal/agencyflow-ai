// Logins: every team member can have a password. Founder / co-founder = admin (full access).
// Designers & editors only see their own tasks.
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { db, save } = require('./db');
const { last10 } = require('./util');

const als = new AsyncLocalStorage();
const ADMIN_ROLES = ['founder', 'cofounder'];
const SESSION_DAYS = 30;
const COOKIE = 'af_session';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [salt, key] = stored.split(':');
  const test = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(test, Buffer.from(key, 'hex'));
}

const isAdmin = u => !!u && ADMIN_ROLES.includes(u.role);
const adminExists = () => db.team.some(m => isAdmin(m) && m.password);

function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function createSession(res, member) {
  db.sessions = db.sessions || {};
  const now = Date.now();
  for (const [t, s] of Object.entries(db.sessions)) if (s.exp < now) delete db.sessions[t];
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions[token] = { userId: member.id, exp: now + SESSION_DAYS * 86400e3 };
  save();
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
}
function destroySession(req, res) {
  const t = cookies(req)[COOKIE];
  if (t && db.sessions) { delete db.sessions[t]; save(); }
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}
function dropSessionsFor(userId) {
  for (const [t, s] of Object.entries(db.sessions || {})) if (s.userId === userId) delete db.sessions[t];
  save();
}

// Attaches req.user and makes it available to deeper code (history entries record who did what).
function middleware(req, res, next) {
  const s = (db.sessions || {})[cookies(req)[COOKIE]];
  const user = s && s.exp > Date.now() ? db.team.find(m => m.id === s.userId && m.password && m.active !== false) : null;
  req.user = user || null;
  als.run({ user: req.user }, next);
}
const currentUser = () => als.getStore()?.user || null;

// Simple brute-force protection
const fails = new Map();
function tooManyFailures(ip) {
  const f = fails.get(ip);
  return f && f.count >= 10 && Date.now() - f.first < 15 * 60e3;
}
function recordFailure(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.first > 15 * 60e3) fails.set(ip, { count: 1, first: Date.now() });
  else f.count++;
}

function login(phone, password, ip) {
  if (tooManyFailures(ip)) throw new Error('Too many attempts. Try again in 15 minutes.');
  const m = db.team.find(x => x.phone && last10(x.phone) === last10(phone) && x.password && x.active !== false);
  if (!m || !verifyPassword(password, m.password)) { recordFailure(ip); throw new Error('Wrong phone number or password'); }
  fails.delete(ip);
  return m;
}

const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

module.exports = { hashPassword, verifyPassword, isAdmin, adminExists, createSession, destroySession, dropSessionsFor, middleware, currentUser, login, isLocal, ADMIN_ROLES };
