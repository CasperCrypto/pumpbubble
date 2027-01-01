/* ==========================================================================
   pumpbubble.fun — a message the operator writes, to the DM list or to groups

   The console's editor (src/composer.mjs) makes it; this file decides what may
   be sent and how it reaches each chat. One message has words, at most one
   picture / GIF / video, and link buttons.

   - What Telegram cannot read never gets as far as Telegram: `cleanHtml` keeps
     the tags Telegram knows, closes what was left open, and turns everything
     else into the characters it is. A message refused by Telegram is refused
     for everybody.
   - A group's post can say {sym} and link to {address}: each group reads its
     own coin. A group with no coin reads "your coin", and a button that needs
     an address is left out there.
   - A button whose link is `captcha:on` is not a link: an admin's tap turns the
     group's captcha on (src/captcha.mjs). A group with no coin has no settings
     to turn on, so it is left out there.
   - The last line of every group post says how its admins turn these off, and
     the ones who did are not sent anything. The DM list has its Unsubscribe
     button for the same reason.
   - The picture is uploaded to Telegram once. The first chat gets the file,
     Telegram answers with its id, and everybody after that gets the id.

   The list, the queue and the clock are the Audience's (src/audience.mjs).
   ========================================================================== */

import { tg, dmResult, sendMsg, fileOf, refusal, getGroup, putGroup, moveGroup, removeGroup, K, tgEsc, NO_MEDIA, NO_TOPIC, LEFT_GROUP } from './tgbot.mjs';
import { said } from './groupnews.mjs';
import { CAP_URL, CAP_ON } from './captcha.mjs';

export const TEXT_MAX = 4096;         // Telegram counts after the tags are read
export const CAPTION_MAX = 1024;      // the words under a picture
export const BTN_MAX = 8;
export const MEDIA_MAX = 15e6;        // ours: Telegram takes 50 MB, a Durable Object holds it in memory
export const PHOTO_MAX = 10e6;        // Telegram's, for pictures
export const STYLES = ['primary', 'success', 'danger'];      // blue, green, red: Telegram's own button colours
export const FOOT = { setup: 'News from pumpbubble. Admins can turn it off in /settings.', none: 'News from pumpbubble. Admins can turn it off with /stop.' };
const NO_COIN = 'your coin';

/* ------------------------------------------------------------- the words */
const TAG = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', ins: 'u', s: 's', strike: 's', del: 's', code: 'code', pre: 'pre', a: 'a', blockquote: 'blockquote', 'tg-spoiler': 'tg-spoiler' };
const unesc = s => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[k]));
const attr = s => tgEsc(s).replace(/"/g, '&quot;');

/* a link as typed → one Telegram will open, or ''. {address} is filled per group. */
export function cleanUrl(s) {
  let u = String(s == null ? '' : s).trim();
  if (/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u)) u = 'https://t.me/' + u.slice(1);
  else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]\S*)?$/i.test(u)) u = 'https://' + u;
  if (!/^(https?:\/\/[^\s"'<>\\]{3,900}|tg:\/\/[^\s"'<>\\]{3,300})$/i.test(u)) return '';
  if (/^tg:/i.test(u)) return u;
  try { return /\./.test(new URL(u.split('{address}').join('x')).hostname) ? u : ''; } catch { return ''; }
}

export function cleanHtml(html) {
  const src = String(html == null ? '' : html).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069]/g, '').replace(/<br\s*\/?>/gi, '\n');
  let out = '';
  const open = [];                                                  // [{ t, tag }]
  const shut = o => { out += '</' + o.t + '>'; };
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:\s[^<>]*)?)>|&(?:amp|lt|gt|quot|#\d{1,6}|#x[0-9a-f]{1,5});|[<>&]|[^<>&]+/gi)) {
    const [whole, close, name, rest] = m;
    if (!name) { out += whole.length > 1 ? whole : tgEsc(whole); continue; }
    const t = TAG[name.toLowerCase()];
    if (!t) { out += tgEsc(whole); continue; }                      // not a tag Telegram has: the characters he typed
    if (close) {
      const at = open.map(o => o.t).lastIndexOf(t);
      if (at < 0) continue;
      const over = open.splice(at);                                 // <b><i></b></i>: closed in order, the inner one opened again
      for (const o of [...over].reverse()) shut(o);
      for (const o of over.slice(1)) { open.push(o); out += o.tag; }
      continue;
    }
    /* Telegram's own rules: nothing inside code, no link in a link, no quote in a quote */
    if (open.some(o => o.t === 'code' || o.t === 'pre' || o.t === t)) continue;
    let tag = '<' + t + '>';
    if (t === 'a') {
      const h = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(rest || ''), u = h && cleanUrl(unesc(h[1] ?? h[2]));
      if (!u) continue;                                             // the words stay, the link does not
      tag = `<a href="${attr(u)}">`;
    } else if (t === 'blockquote' && /\bexpandable\b/i.test(rest || '')) tag = '<blockquote expandable>';
    open.push({ t, tag });
    out += tag;
  }
  for (const o of open.reverse()) shut(o);
  for (let was = ''; was !== out;) { was = out; out = out.replace(/<([a-z-]+)(?: [^<>]*)?><\/\1>/g, ''); }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
}

/* what a reader sees, which is what Telegram counts */
export const plain = html => String(html || '').replace(/<[^<>]*>/g, '').replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d || 32))
  .replace(/&(lt|gt|quot);/g, (m, k) => ({ lt: '<', gt: '>', quot: '"' }[k])).replace(/&amp;/g, '&');

/* ----------------------------------------------------------- the message */
/* `raw` as the console sent it → { m } ready to send, or { error } in words. */
export function cleanMessage(raw, { to = 'people' } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}, groups = to === 'groups';
  if (String(r.html || '').length > 40000) return { error: 'The message is too long.' };
  const html = cleanHtml(r.html);
  let media = null;
  if (r.media && typeof r.media === 'object' && /^[a-z0-9]{6,24}$/.test(String(r.media.id || ''))) media = { mid: String(r.media.id) };
  if (!html && !media) return { error: 'Write the message first.' };

  const buttons = [];
  let n = 0;
  for (const row of Array.isArray(r.buttons) ? r.buttons : []) {
    const out = [];
    for (const b of Array.isArray(row) ? row : [row]) {
      const text = String((b && b.text) || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 60), typed = String((b && b.url) || '').trim();
      if (!text && !typed) continue;
      if (!text) return { error: 'A button has a link and no words on it.' };
      if (typed === CAP_URL && !groups) return { error: `The button “${text}” turns a group's captcha on, so it only works in a message to groups.` };
      const url = typed === CAP_URL ? typed : cleanUrl(typed);
      if (!url) return { error: `The button “${text}” needs a full link, like https://pumpbubble.fun` };
      if (++n > BTN_MAX) return { error: `At most ${BTN_MAX} buttons.` };
      if (out.length >= 3) return { error: 'At most three buttons side by side.' };
      out.push({ text, url, ...(STYLES.includes(b.style) ? { style: b.style } : {}) });
    }
    if (out.length) buttons.push(out);
  }
  const all = html + ' ' + buttons.flat().map(b => b.text + ' ' + b.url).join(' ');
  if (!groups && /\{(sym|address)\}/.test(all)) return { error: '{sym} and {address} only work in a message to groups: a person on the DM list has no coin of their own. Press the ready message again for its version for people, or take them out.' };

  const max = media ? CAPTION_MAX : TEXT_MAX;
  const long = groups ? plain(fill({ html, buttons: [] }, { sym: '$' + 'W'.repeat(12), address: 'x' }).html).length : plain(html).length;
  if (long > max) return { error: `The message is ${long - max} characters too long: Telegram allows ${max.toLocaleString('en-US')} ${media ? 'with a picture' : 'without a picture'}${groups ? ', the last line included' : ''}.` };
  return { m: { html, buttons, media, above: !!(media && r.above), silent: !!r.silent, preview: !!(r.preview && !media), pin: !!(groups && r.pin) } };
}

/* The same message as one group reads it. `coin` { sym, address } or null for a
   group that never set one up. */
export function fill(m, coin) {
  const S = (coin && said(coin.sym)) || NO_COIN, addr = coin && /^[A-Za-z0-9]{1,64}$/.test(String(coin.address || '')) ? String(coin.address) : '';
  const words = s => String(s).split('{sym}').join(S);
  let html = String(m.html || '').replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, (whole, u, t) => (u.includes('{address}') && !addr ? t : `<a href="${u.split('{address}').join(addr)}">${t}</a>`));
  html = words(html).split('{address}').join(addr || NO_COIN);
  const buttons = (m.buttons || []).map(row => row.filter(b => (b.url === CAP_URL ? !!coin : addr || !b.url.includes('{address}'))).map(({ url, ...b }) => ({ ...b, text: words(b.text).slice(0, 64), ...(url === CAP_URL ? { callback_data: CAP_ON.callback_data } : { url: url.split('{address}').join(addr) }) }))).filter(row => row.length);
  return { ...m, html: (html ? html + '\n\n' : '') + '<i>' + (coin ? FOOT.setup : FOOT.none) + '</i>', buttons, bare: !html };
}
export const coinOf = g => (g && (g.token || g.mint) ? { sym: g.sym || '', address: g.token || g.mint } : null);

/* ------------------------------------------------------------ one group */
/* { r, why, after, msg, to, file, pinned, plain } — `r` as the DM list's own,
   and 'skip' for a group whose admins turned these off since the send began. */
export async function postGroup(env, store, id, job, g, media) {
  if (g && g.news === false) return { r: 'skip', why: 'its admins turned news off' };
  const m = fill(job, coinOf(g));
  let to = id, thread = (g && +g.thread) || 0, file = media || null, why = '';
  for (let i = 0; i < 4; i++) {
    try {
      const sent = await sendMsg(env, to, { ...m, media: file }, { thread });
      const out = { r: 'ok', msg: sent && sent.message_id, ...(to !== id ? { to } : {}), ...(media && !file ? { plain: true } : {}) };
      if (file && !file.id) out.file = fileOf(sent);
      if (job.pin && out.msg) out.pinned = await tg(env, 'pinChatMessage', { chat_id: to, message_id: out.msg, disable_notification: true }).then(() => true, () => false);
      return out;
    } catch (e) {
      const x = refusal(e), mv = +(e.params && e.params.migrate_to_chat_id) || 0;
      why = x.why;
      if (mv < 0 && mv !== to) { if (g) await moveGroup(store, to, mv).catch(() => null); to = mv; continue; }
      if (LEFT_GROUP.test(why)) { if (g) await removeGroup(store, to).catch(() => {}); return { r: 'gone', why }; }
      if (NO_TOPIC.test(why) && thread) { thread = 0; await putGroup(store, to, { ...g, thread: 0 }).catch(() => {}); continue; }
      /* a group that lets nobody post pictures still gets the words, when there are some */
      if (file && NO_MEDIA.test(why) && !m.bare) { file = null; continue; }
      return x.r === 'gone' ? { r: 'fail', why } : x;
    }
  }
  return { r: 'fail', why };
}

/* ------------------------------------------------------------- the clock */
/* What the Audience's alarm does each tick, for the Durable Object and the dev
   server alike: a send first, then a take-back, then the trackers' queue. */
export async function audienceTick(a, env, store) {
  const j = await a.job();
  let r;
  if (j && j.status === 'sending') {
    r = j.to === 'groups'
      ? await a.stepGroups(async (ids, job, media, muted) => {
        const cfgs = store.getMany ? await store.getMany(ids.map(id => K.group(id))) : await Promise.all(ids.map(id => getGroup(store, id)));
        return Promise.all(ids.map((id, i) => (!cfgs[i] && muted.has(id) ? Promise.resolve({ r: 'skip', why: 'its admins typed /stop' }) : postGroup(env, store, id, job, cfgs[i], media)).catch(e => ({ r: 'fail', why: String((e && e.message) || e).slice(0, 200) }))));
      })
      : await a.step((id, html, buttons, m) => dmResult(env, id, html, buttons, m || {}));
  } else if (await a.taking()) {
    r = await a.stepBack((chat, msg) => tg(env, 'deleteMessage', { chat_id: chat, message_id: msg }).then(() => ({ r: 'ok' }), refusal));
  } else r = await a.drain((id, html, buttons) => dmResult(env, id, html, buttons, { unsub: false }));
  return { ...r, more: r.more || !!(await a.taking()) || await a.hasQueue() };
}

/* The message to the operator alone, as the list or as one group would read it.
   `m` is already clean, and filled when it is a group's. */
export async function previewTo(a, env, id, m, { groups = false } = {}) {
  const media = await a.mediaFor(m.media);
  if (m.media && !media) return { r: 'bad', why: 'the picture is not kept any more: attach it again' };
  const r = await dmResult(env, id, m.html, m.buttons, { ...m, media, unsub: !groups });
  if (r.file) await a.setFile(m.media.mid, r.file);
  return r;
}
