// Runs every minute: sends briefs, the morning digest, nudges, and posts.
const { db, save } = require('./db');
const { today, addDays, nowHM, inQuietHours, prettyDate, chatIdFor } = require('./util');
const W = require('./workflow');
const IG = require('./instagram');
const wa = require('./whatsapp');

let running = false;

async function tick() {
  if (running) return;
  running = true;
  try { await runOnce(); } catch (e) { console.error('[scheduler]', e); } finally { running = false; }
}

async function runOnce() {
  const s = db.settings, t = today(), hm = nowHM(), quiet = inQuietHours(s);
  const cc = s.defaultCountryCode;

  // 1) Briefs go out automatically N days before the designer's due date
  if (s.autoSendBriefs && !quiet) {
    for (const p of db.posts.filter(p => p.status === 'planned' && p.assigneeId)) {
      if (t >= addDays(p.dueDate, -Number(s.briefDaysBeforeDue || 7))) await W.sendBrief(p).catch(e => console.error(e.message));
    }
  }

  // 2) Approved work waiting for a client slot
  if (!quiet) for (const c of db.clients) await W.pumpClientQueue(c.id).catch(e => console.error(e.message));

  // 3) Morning digest + daily team reminders
  if (hm >= s.digestTime && db.meta.lastDigestDay !== t) {
    db.meta.lastDigestDay = t; save();
    await W.sendDigest();
    for (const p of db.posts.filter(p => W.OPEN_FOR_TEAM.includes(p.status) && p.dueDate <= addDays(t, 1))) {
      const m = W.memberOf(p);
      if (!m) continue;
      const when = p.dueDate === t ? 'is due *today*' : p.dueDate < t ? `was due *${prettyDate(p.dueDate)}* (overdue)` : 'is due *tomorrow*';
      await wa.send(chatIdFor(m.phone, cc), `⏰ Reminder: *#${p.code}* ${W.clientOf(p)?.name || ''} · ${p.title} ${when}. Send it here with #${p.code} when ready 🙏`, [], { postId: p.id, toName: m.name });
    }
  }

  // 4) Gentle follow-up when a client hasn't replied
  const hrs = Number(s.clientFollowupHours || 48);
  if (!quiet && hrs > 0) {
    for (const p of db.posts.filter(p => p.status === 'client_review')) {
      const last = new Date(p.lastClientNudge || p.sentToClientAt).getTime();
      if ((p.nudges || 0) < 2 && Date.now() - last > hrs * 3600e3) {
        const c = W.clientOf(p);
        p.nudges = (p.nudges || 0) + 1; p.lastClientNudge = new Date().toISOString(); save();
        await wa.send(chatIdFor(c.whatsapp, cc), `Hi! Just a gentle reminder to review *#${p.code}* (${p.title}) for ${prettyDate(p.postDate)} 🙂 Reply *Approved* or share changes.`, [], { postId: p.id, toName: c.name });
      }
    }
  }

  // 5) Posting time
  for (const p of db.posts.filter(p => p.status === 'ready' && p.postDate <= t && (p.postDate < t || hm >= p.postTime) && p.postHandledDay !== t)) {
    p.postHandledDay = t; save();
    const c = W.clientOf(p);
    if (IG.canAutoPost(p)) {
      try {
        const link = await IG.publish(p);
        await W.notifyOwner(`🎉 Posted *#${p.code}* for ${c.name} on Instagram.${link ? '\n' + link : ''}`, [], p.id);
      } catch (e) {
        p.postError = e.message; save();
        await W.notifyOwner(`⚠️ Auto-post failed for *#${p.code}* (${c.name}): ${e.message}\nPlease post manually, then reply *posted ${p.code}*.`, W.latestFiles(p), p.id);
      }
    } else {
      await W.notifyOwner(`📤 *Time to post #${p.code}* — ${c?.name}${c?.instagram ? ' (@' + c.instagram.replace('@', '') + ')' : ''} · ${p.title}\nFiles attached. Caption is in the next message.\nReply *posted ${p.code}* when done.`, W.latestFiles(p), p.id);
      if (p.caption || p.hashtags) await W.notifyOwner([p.caption, p.hashtags].filter(Boolean).join('\n\n'), [], p.id);
    }
  }
}

function startScheduler() {
  setTimeout(tick, 5000);
  setInterval(tick, 60 * 1000);
}

module.exports = { startScheduler, tick };
