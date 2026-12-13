// Instagram publishing through the official Graph API (Business/Creator accounts).
// Instagram downloads the media from a public URL, so settings.publicBaseUrl must
// point at this app (e.g. through a Cloudflare tunnel). See SETUP.md.
const crypto = require('crypto');
const { db, save } = require('./db');
const W = require('./workflow');

const GRAPH = 'https://graph.facebook.com/v21.0';

async function call(method, pathname, params) {
  const url = new URL(GRAPH + pathname);
  let body;
  if (method === 'GET') Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  else body = new URLSearchParams(params);
  const r = await fetch(url, { method, body });
  const j = await r.json();
  if (j.error) throw new Error(`Instagram: ${j.error.message}`);
  return j;
}

function canAutoPost(post) {
  const c = W.clientOf(post);
  return !!(db.settings.autoPostInstagram && db.settings.publicBaseUrl && c?.igUserId && c?.igAccessToken);
}

function publicUrl(post, f) {
  post.mediaToken = post.mediaToken || crypto.randomBytes(16).toString('hex');
  save();
  return `${db.settings.publicBaseUrl.replace(/\/$/, '')}/public-media/${post.id}/${post.mediaToken}/${encodeURIComponent(f.name)}`;
}

async function waitReady(containerId, token) {
  for (let i = 0; i < 60; i++) {
    const s = await call('GET', `/${containerId}`, { fields: 'status_code', access_token: token });
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('Instagram could not process the media');
    await new Promise(r => setTimeout(r, 5000));
  }
  throw new Error('Instagram processing timed out');
}

async function publish(post) {
  const c = W.clientOf(post);
  const token = c.igAccessToken, ig = c.igUserId;
  const files = W.latestFiles(post);
  if (!files.length) throw new Error('No final files');
  const caption = [post.caption, post.hashtags].filter(Boolean).join('\n\n');
  const isVideo = f => f.mime.startsWith('video/');
  let creation;

  if (post.type === 'story') {
    const f = files[0];
    creation = await call('POST', `/${ig}/media`, { media_type: 'STORIES', [isVideo(f) ? 'video_url' : 'image_url']: publicUrl(post, f), access_token: token });
  } else if (files.length > 1) {
    const children = [];
    for (const f of files.slice(0, 10)) {
      const ch = await call('POST', `/${ig}/media`, isVideo(f)
        ? { media_type: 'VIDEO', video_url: publicUrl(post, f), is_carousel_item: 'true', access_token: token }
        : { image_url: publicUrl(post, f), is_carousel_item: 'true', access_token: token });
      await waitReady(ch.id, token);
      children.push(ch.id);
    }
    creation = await call('POST', `/${ig}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption, access_token: token });
  } else if (isVideo(files[0])) {
    creation = await call('POST', `/${ig}/media`, { media_type: 'REELS', video_url: publicUrl(post, files[0]), caption, access_token: token });
  } else {
    creation = await call('POST', `/${ig}/media`, { image_url: publicUrl(post, files[0]), caption, access_token: token });
  }
  await waitReady(creation.id, token);
  const pub = await call('POST', `/${ig}/media_publish`, { creation_id: creation.id, access_token: token });
  let permalink = '';
  try { permalink = (await call('GET', `/${pub.id}`, { fields: 'permalink', access_token: token })).permalink; } catch {}
  W.markPosted(post, permalink);
  return permalink;
}

module.exports = { publish, canAutoPost };
