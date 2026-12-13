// WhatsApp bridge using whatsapp-web.js (links like WhatsApp Web via QR code).
// When WhatsApp isn't linked, every outgoing message is still recorded in the
// message log marked "simulated", so the app is fully testable offline.
const fs = require('fs');
const path = require('path');
const { db, save, id, UPLOADS, DATA_DIR } = require('./db');

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

const wa = { status: 'off', qr: null, me: null, error: null };
let client = null;
let handler = null;
const sentIds = new Set();

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'application/pdf': '.pdf', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3' };

function logMessage(m) {
  db.messages.push({ id: id(), at: new Date().toISOString(), ...m });
  save();
}

function onMessage(fn) { handler = fn; }

async function start() {
  if (client) return wa;
  const { Client, LocalAuth } = require('whatsapp-web.js');
  const executablePath = CHROME_PATHS.find(p => fs.existsSync(p));
  wa.status = 'starting'; wa.error = null;
  client = new Client({
    authStrategy: new LocalAuth({ dataPath: path.join(DATA_DIR, 'wa-session') }),
    puppeteer: { headless: true, executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] },
  });
  client.on('qr', async qr => {
    wa.status = 'qr';
    wa.qr = await require('qrcode').toDataURL(qr, { margin: 1, width: 320 });
  });
  client.on('authenticated', () => { wa.status = 'authenticated'; wa.qr = null; });
  client.on('ready', () => {
    wa.status = 'ready'; wa.qr = null;
    wa.me = client.info?.wid?.user || null;
    console.log('[whatsapp] ready as', wa.me);
  });
  client.on('auth_failure', e => { wa.status = 'error'; wa.error = String(e); });
  client.on('disconnected', r => { wa.status = 'off'; wa.error = 'Disconnected: ' + r; client = null; });

  // Messages other people send you
  client.on('message', async msg => {
    if (msg.fromMe || msg.from === 'status@broadcast') return;
    try { const n = await normalize(msg); handler && await handler(n); }
    catch (e) { console.error('[whatsapp] inbound error', e); }
  });
  // Messages you type into your own "Message yourself" chat = commands to the bot
  client.on('message_create', async msg => {
    if (!msg.fromMe || sentIds.has(msg.id._serialized)) return;
    if (msg.to !== msg.from) return; // only self-chat
    try { const n = await normalize(msg); n.fromSelf = true; handler && await handler(n); }
    catch (e) { console.error('[whatsapp] self-chat error', e); }
  });

  client.initialize().catch(e => { wa.status = 'error'; wa.error = String(e.message || e); client = null; });
  return wa;
}

async function logout() {
  if (!client) return;
  try { await client.logout(); } catch {}
  try { await client.destroy(); } catch {}
  client = null; wa.status = 'off'; wa.qr = null; wa.me = null;
}

async function normalize(msg) {
  let senderNumber = null;
  try { const c = await msg.getContact(); senderNumber = c.number || c.id?.user; } catch {}
  if (!senderNumber) senderNumber = (msg.author || msg.from).split('@')[0];
  let quotedId = null;
  if (msg.hasQuotedMsg) { try { quotedId = (await msg.getQuotedMessage()).id._serialized; } catch {} }
  const files = [];
  if (msg.hasMedia) {
    try {
      const media = await msg.downloadMedia();
      if (media) files.push(saveInbox(media.data, media.mimetype, media.filename));
    } catch (e) { console.error('[whatsapp] media download failed', e.message); }
  }
  let chatName = null;
  try { chatName = (await msg.getChat()).name; } catch {}
  return {
    chat: msg.from, chatName, isGroup: msg.from.endsWith('@g.us'), senderNumber,
    body: msg.body || '', files, quotedId, waId: msg.id._serialized,
  };
}

function saveInbox(base64, mime, filename) {
  const dir = path.join(UPLOADS, '_inbox');
  fs.mkdirSync(dir, { recursive: true });
  const ext = (filename && path.extname(filename)) || EXT[mime] || '';
  const name = (filename ? path.basename(filename, ext) : 'whatsapp') + '-' + Date.now() + ext;
  const p = path.join(dir, name.replace(/[^\w.\-]+/g, '_'));
  fs.writeFileSync(p, Buffer.from(base64, 'base64'));
  return { path: p, name: path.basename(p), mime: mime || 'application/octet-stream' };
}

// Send text (and optional files) to a chat id. Returns the WhatsApp message ids.
async function send(chatId, text, files = [], meta = {}) {
  const ready = client && wa.status === 'ready';
  logMessage({ dir: 'out', chat: chatId, to: meta.toName || chatId, text, files: files.map(f => f.name), postId: meta.postId || null, simulated: !ready });
  if (!ready) return { ids: [], simulated: true };
  const { MessageMedia } = require('whatsapp-web.js');
  const ids = [];
  try {
    if (!files.length) {
      const m = await client.sendMessage(chatId, text);
      ids.push(m.id._serialized);
    } else {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const media = MessageMedia.fromFilePath(f.path);
        const big = fs.statSync(f.path).size > 15 * 1024 * 1024;
        const m = await client.sendMessage(chatId, media, { caption: i === 0 ? text : undefined, sendMediaAsDocument: big });
        ids.push(m.id._serialized);
      }
    }
  } catch (e) {
    console.error('[whatsapp] send failed', e.message);
    logMessage({ dir: 'error', chat: chatId, text: 'Send failed: ' + e.message, postId: meta.postId || null });
  }
  ids.forEach(x => sentIds.add(x));
  return { ids, simulated: false };
}

async function listChats() {
  if (!client || wa.status !== 'ready') return [];
  const chats = await client.getChats();
  return chats.slice(0, 150).map(c => ({ id: c.id._serialized, name: c.name, isGroup: c.isGroup }));
}

module.exports = { wa, start, logout, send, onMessage, listChats, logMessage, saveInbox };
