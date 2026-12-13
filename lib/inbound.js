// Decides what an incoming WhatsApp message means and acts on it.
const fs = require('fs');
const { db, save } = require('./db');
const { last10, chatIdFor } = require('./util');
const wa = require('./whatsapp');
const W = require('./workflow');

const BATCH_MS = Number(process.env.BATCH_MS || 25000); // wait for multi-file sends (carousels) to finish
const CODE_RE = /#?\b([A-HJ-NP-Z]{2}[2-9]{2})\b/gi;

const APPROVE_RE = /\b(approved?|ok(ay)?|okk+|looks? (good|great|nice|perfect)|go ahead|perfect|final(i[sz]e)?|yes|yep|good to go|lgtm|post it|fine|great|nice|love it|superb|awesome|done|confirmed?)\b|👍|✅|👌|💯|🔥|❤️|🙌/i;
const CHANGE_RE = /\b(change|chnage|edit|modify|revise|replace|instead|remove|add|update|fix|wrong|correct|redo|don'?t|make it|bigger|smaller|colou?r|font|logo|spelling|typo|shift|move|rather|prefer|but)\b/i;

function classify(text, hasFiles) {
  const a = APPROVE_RE.test(text), c = CHANGE_RE.test(text);
  if (c || (hasFiles && !a)) return 'changes';
  if (a) return 'approve';
  return 'unclear';
}

function findCodes(text) {
  const out = [];
  for (const m of String(text || '').matchAll(CODE_RE)) { const p = W.byCode(m[1]); if (p) out.push(p); }
  return out;
}
const postByQuoted = qid => qid && db.posts.find(p => (p.waMsgIds || []).includes(qid));

const ownerNumbers = () => [db.settings.ownerPhone, ...String(db.settings.extraNotifyPhones || '').split(',')].map(last10).filter(Boolean);

async function handle(n) {
  const sender = last10(n.senderNumber);
  if (n.fromSelf || (!n.isGroup && ownerNumbers().includes(sender))) return ownerCommand(n);

  const client = db.clients.find(c => c.whatsapp && chatIdFor(c.whatsapp, db.settings.defaultCountryCode) === n.chat)
    || (!n.isGroup && db.clients.find(c => c.whatsapp && !String(c.whatsapp).includes('@') && last10(c.whatsapp) === sender));
  const member = db.team.find(m => m.phone && last10(m.phone) === sender);

  if (member && !client) return teamMessage(member, n);
  if (client && !member) return clientMessage(client, n);
  n.files.forEach(f => fs.rm(f.path, { force: true }, () => {})); // unknown contact: don't keep their media
}

// ---------------- designers / editors ----------------
const buffers = new Map();

async function teamMessage(member, n) {
  wa.logMessage({ dir: 'in', chat: n.chat, to: member.name, text: n.body, files: n.files.map(f => f.name) });
  const target = findCodes(n.body)[0] || postByQuoted(n.quotedId);

  if (n.files.length) {
    const b = buffers.get(member.id) || { files: [], target: null };
    b.files.push(...n.files);
    if (target) b.target = target;
    clearTimeout(b.timer);
    b.timer = setTimeout(() => flushBuffer(member).catch(e => console.error(e)), BATCH_MS);
    buffers.set(member.id, b);
    return;
  }
  // Text only: maybe they're telling us which task earlier files belong to
  if (target && member.pendingFiles?.length) {
    const files = member.pendingFiles.filter(f => fs.existsSync(f.path));
    member.pendingFiles = [];
    save();
    if (files.length) await W.submitWork(target, files, member.name);
  }
}

async function flushBuffer(member) {
  const b = buffers.get(member.id);
  buffers.delete(member.id);
  if (!b?.files.length) return;
  const open = db.posts.filter(p => p.assigneeId === member.id && W.OPEN_FOR_TEAM.includes(p.status));
  const target = b.target || (open.length === 1 ? open[0] : null);
  if (target) return W.submitWork(target, b.files, member.name);
  member.pendingFiles = [...(member.pendingFiles || []), ...b.files];
  save();
  const list = open.map(p => `• *#${p.code}* ${W.clientOf(p)?.name || ''} · ${p.title}`).join('\n');
  await wa.send(chatIdFor(member.phone, db.settings.defaultCountryCode),
    `Got ${b.files.length} file(s) 👍 Which task is this for? Reply with the code, e.g. *#${open[0]?.code || 'AB23'}*${list ? '\n\n' + list : ''}`,
    [], { toName: member.name });
}

// ---------------- clients ----------------
async function clientMessage(client, n) {
  wa.logMessage({ dir: 'in', chat: n.chat, to: client.name, text: n.body, files: n.files.map(f => f.name) });
  const pending = db.posts.filter(p => p.clientId === client.id && p.status === 'client_review');
  const coded = findCodes(n.body).filter(p => p.clientId === client.id);
  let targets = coded.length ? coded : [postByQuoted(n.quotedId)].filter(p => p && p.clientId === client.id);
  if (!targets.length && pending.length === 1) targets = [pending[0]];
  if (!targets.length && pending.length > 1 && /\b(all|everything)\b/i.test(n.body) && classify(n.body, false) === 'approve') targets = pending;

  if (!targets.length) {
    if (pending.length) {
      await W.notifyOwner(`💬 *${client.name}* replied but I couldn't tell which post it's about:\n"${n.body.slice(0, 500)}"\n\nPending with them: ${pending.map(p => '#' + p.code).join(', ')}\nReply *approved CODE* or *redo CODE notes*.`, n.files);
    }
    return;
  }
  const kind = classify(n.body, n.files.length > 0);
  const ack = txt => db.settings.autoAckClient && wa.send(n.chat, txt, [], { toName: client.name });

  if (kind === 'approve') {
    await ack(`Thank you! ✅ ${targets.map(p => '#' + p.code).join(', ')} approved and scheduled.`);
    for (const p of targets) await W.clientApproved(p, n.body.slice(0, 200));
  } else if (kind === 'changes') {
    const p = targets[0];
    await ack(`Thanks for the feedback 🙏 We're working on the changes for #${p.code}.`);
    await W.requestRevision(p, n.body, client.name, n.files);
    await W.notifyOwner(`✏️ *${client.name}* asked for changes on #${p.code} (${p.title}) — forwarded to ${W.memberOf(p)?.name || 'the designer'}:\n"${n.body.slice(0, 500)}"`);
  } else {
    await W.notifyOwner(`💬 *${client.name}* on #${targets[0].code} (${targets[0].title}):\n"${n.body.slice(0, 500)}"\n\nReply *approved ${targets[0].code}* or *redo ${targets[0].code} notes*.`, n.files, targets[0].id);
  }
}

// ---------------- you (owner) ----------------
const HELP = `*Commands*
ok CODE — approve work (sends to client) / mark client-approved
redo CODE notes — send changes to the designer
approved CODE — client approved (if they told you elsewhere)
posted CODE — mark as posted
status CODE — where is it?
today — today's summary`;

async function ownerCommand(n) {
  const reply = t => wa.send(n.chat, t, [], { toName: 'You' });
  const m = n.body.trim().match(/^(ok|okay|approve|approved|yes|send|redo|change|changes|fix|posted|status|today|digest|help)\b[\s:,-]*#?([A-Za-z]{2}\d{2})?\s*([\s\S]*)$/i);
  if (!m) { n.files.forEach(f => fs.rm(f.path, { force: true }, () => {})); return; }
  const cmd = m[1].toLowerCase();
  if (cmd === 'help') return reply(HELP);
  if (cmd === 'today' || cmd === 'digest') return reply(W.digestText());
  const post = W.byCode(m[2]);
  if (!post) return reply(`I need a valid code, e.g. *${cmd} AB23*.`);
  const notes = m[3].trim();
  try {
    if (['ok', 'okay', 'approve', 'yes', 'send'].includes(cmd)) {
      if (post.status === 'submitted') { await W.approveInternal(post); return reply(`👍 #${post.code} approved — ${post.status === 'client_review' ? 'sent to client' : post.status === 'ready' ? 'scheduled' : 'queued for client'}.`); }
      if (['client_review', 'approved'].includes(post.status)) { await W.clientApproved(post, 'marked by you'); return reply(`✅ #${post.code} marked client-approved & scheduled.`); }
      return reply(`#${post.code} is "${W.STATUSES[post.status]}" — nothing to approve.`);
    }
    if (cmd === 'approved') { await W.clientApproved(post, 'marked by you'); return reply(`✅ #${post.code} scheduled for ${post.postDate}.`); }
    if (['redo', 'change', 'changes', 'fix'].includes(cmd)) {
      await W.requestRevision(post, notes || '(see previous message)', 'you', n.files);
      return reply(`✏️ Sent to ${W.memberOf(post)?.name || 'designer'}.`);
    }
    if (cmd === 'posted') { W.markPosted(post); return reply(`🎉 #${post.code} marked posted.`); }
    if (cmd === 'status') return reply(`#${post.code} ${W.clientOf(post)?.name} · ${post.title}\nStatus: *${W.STATUSES[post.status]}*\nDue from team: ${post.dueDate} · Posts: ${post.postDate} ${post.postTime}`);
  } catch (e) { return reply('⚠️ ' + e.message); }
}

module.exports = { handle, classify };
