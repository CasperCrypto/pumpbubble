/* ==========================================================================
   pumpbubble.fun — the bot's audience and the mass DM

   Everyone who has pressed Start on the bot — from the menu, the shop, or by
   verifying to join a group in private — is on this list, told so at that
   Start ("you'll get pumpbubble updates and promotions — /stop any time").
   The operator can DM all of them from the console, and projects can buy a
   sponsored DM that the operator approves before it goes.

   Why it was built this way, since the first answer was no. The operator
   asked for a DM list grown from the groups the bot is in, as Major and
   similar bots have. Telegram lets a bot message only people who pressed
   Start on it, so the list grows through the private-chat verification in
   🛡 Guard; what was kept from the refusal is the part that protects the
   bot: the disclosure at Start, a /stop that always works, and an
   Unsubscribe button on every message sent to the list. A bot whose
   messages get reported is restricted by Telegram, and a restricted bot stops
   posting buys in every group at once — the block rate is the thing to keep
   low, and people who can leave in one tap report less.

   Storage is a Durable Object (one, `AudienceDO` in worker/index.js), not KV:
   the list can reach hundreds of thousands, KV's free writes are spent, and a
   send has to be paced (Telegram allows ~30 messages a second) by something
   with a clock. This class is the logic, against a storage with
   get/put/delete/list — the DO's own, or a Map in the tests.
   ========================================================================== */

export const BATCH = 25;           // messages per tick, under Telegram's ~30/s
export const MAX_FOLLOWS = 10;     // wallets one person can track
export const TICK_MS = 1100;
export const TRIES_DM = 4;         // how often one person is tried again after Telegram said "too many requests"

export const UNSUB = { text: '🔕 Unsubscribe', callback_data: 'unsub' };
export const RECENT = 300;         // the newest subscribers, kept in order for the console
export const GROUPS_MAX = 2000;
export const EVENTS = 500;         // the last group joins, leaves and promotions, for the console
export const STATS_V = 2;          // bump to recount the list from its records

/* the day a person joined, in UTC — what the console's chart counts by */
const dayOf = t => new Date(+t || 0).toISOString().slice(0, 10);

/* Who a send goes to. Empty is everyone; otherwise every condition given
   must hold: how they came (`src`), the group whose captcha they verified
   in (`via`), or how recently they joined (`days`). */
export function segMatch(seg, r, now = Date.now()) {
  if (!seg) return true;
  if (seg.src && (r.src || '') !== seg.src) return false;
  if (seg.via && +r.via !== +seg.via) return false;
  if (seg.days && !((+r.at || 0) >= now - seg.days * 864e5)) return false;
  return true;
}
export function cleanSeg(seg) {
  if (!seg || typeof seg !== 'object') return null;
  const out = {};
  if (seg.src) out.src = String(seg.src).replace(/[^a-z_]/gi, '').slice(0, 24);
  if (seg.via && Math.trunc(+seg.via) < 0) out.via = Math.trunc(+seg.via);
  if (seg.days && +seg.days > 0) out.days = Math.min(3650, Math.floor(+seg.days));
  return Object.keys(out).length ? out : null;
}

/* What sending one message came to. A sender may answer with the bare word or
   with { r, why, after }:
     ok       delivered
     gone     blocked the bot, deleted the account, never pressed Start: forgotten
     limited  Telegram asked for a pause of `after` seconds: tried again later
     bad      the message itself is refused (its formatting, its button), so it
              would be refused for everybody
     fail     anything else, for this person alone */
const result = x => (typeof x === 'string' ? { r: x } : x && x.r ? x : { r: 'fail' });

/* Telegram names are typed by their owners: no control characters, no
   direction overrides, nothing long. The console escapes them as well. */
const tidy = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);
const handle = s => /^[A-Za-z0-9_]{4,32}$/.test(String(s || '')) ? String(s) : '';

export class Audience {
  constructor(storage) { this.s = storage; }

  async count() { return (await this.s.get('n')) || 0; }

  /* Running totals for the console — how many came from where, from which
     group's captcha, and on which day — kept as people join and leave, so
     the console never walks the whole list to draw them. The first read
     after an upgrade (no totals, or an older shape) counts the list once. */
  async stats({ rebuild = false } = {}) {
    const st = await this.s.get('stats');
    if (!rebuild && st && st.v === STATS_V) return st;
    return this.recount();
  }
  async recount() {
    const st = { v: STATS_V, n: 0, bySrc: {}, byVia: {}, byDay: {}, at: Date.now() };
    let after = '';
    for (;;) {
      const page = await this.s.list({ prefix: 'u:', limit: 1000, ...(after ? { startAfter: after } : {}) });
      for (const [k, r] of page) { tally(st, r || {}, 1); after = k; }
      if (page.size < 1000) break;
    }
    await this.s.put('stats', st);
    await this.s.put('n', st.n);
    return st;
  }
  async bump(r, d) {
    const st = await this.s.get('stats');
    if (!st || st.v !== STATS_V) return;          // counted from the records on the next read
    tally(st, r, d);
    await this.s.put('stats', st);
  }

  /* Everyone who pressed Start, with the name and @username they show on
   Telegram — what the operator's console lists, and nothing else about
   them. A repeat costs no write unless the name changed (or was never kept:
   people who started before names were). The newest are also kept in order,
   so the console can show who joined lately without reading the whole list. */
  async add(id, src = '', meta = {}) {
    id = Math.floor(+id);
    if (!(id > 0)) return { ok: false };
    const k = 'u:' + String(id).padStart(15, '0');
    const name = tidy(meta.name, 48), user = handle(meta.user);
    /* the group whose captcha brought them here: a group id is negative */
    const via = Math.trunc(+meta.via) < 0 ? Math.trunc(+meta.via) : 0;
    const have = await this.s.get(k);
    if (have) {
      /* first touch wins for where they came from; a person already on the
         list who verifies in a group is credited to it only if nothing was */
      const addVia = via && !have.via;
      if ((name && have.name !== name) || (user && have.user !== user) || addVia) {
        await this.s.put(k, { ...have, ...(name ? { name } : {}), ...(user ? { user } : {}), ...(addVia ? { via } : {}) });
        if (addVia) await this.bump({ via }, 1);
      }
      return { ok: true, added: false };
    }
    const rec = { at: Date.now(), src: String(src).slice(0, 24), ...(name ? { name } : {}), ...(user ? { user } : {}), ...(via ? { via } : {}) };
    await this.s.put(k, rec);
    await this.s.put('n', (await this.count()) + 1);
    await this.bump(rec, 1);
    const recent = (await this.s.get('recent')) || [];
    recent.unshift(id);
    await this.s.put('recent', recent.slice(0, RECENT));
    return { ok: true, added: true };
  }

  /* The list for the console: the newest first, or every record in id order
     a page at a time (`after` is the last id of the page before). */
  async list({ after = '', limit = 100, newest = false } = {}) {
    limit = Math.max(1, Math.min(1000, Math.floor(+limit) || 100));
    if (newest) {
      const rows = [];
      for (const id of ((await this.s.get('recent')) || []).slice(0, limit)) {
        const r = await this.s.get('u:' + String(id).padStart(15, '0'));
        if (r) rows.push({ id, ...r });
      }
      return { ok: true, rows, next: '' };
    }
    const opt = { prefix: 'u:', limit };
    if (after) opt.startAfter = 'u:' + String(Math.floor(+after) || 0).padStart(15, '0');
    const rows = [...(await this.s.list(opt)).entries()].map(([k, v]) => ({ id: +k.slice(2), ...(v || {}) }));
    return { ok: true, rows, next: rows.length === limit ? String(rows[rows.length - 1].id) : '' };
  }

  /* A person by id, @username or part of a name, across the whole list —
     the console's filter only sees the rows it has loaded. */
  async search(q, limit = 200) {
    q = String(q || '').trim().toLowerCase().replace(/^@/, '');
    if (!q) return { ok: true, rows: [] };
    if (/^\d{3,15}$/.test(q)) {
      const r = await this.s.get('u:' + q.padStart(15, '0'));
      if (r) return { ok: true, rows: [{ id: +q, ...r }] };
    }
    const rows = [];
    let after = '';
    for (;;) {
      const page = await this.s.list({ prefix: 'u:', limit: 1000, ...(after ? { startAfter: after } : {}) });
      for (const [k, r] of page) {
        after = k;
        const v = r || {};
        if ((v.user || '').toLowerCase().includes(q) || (v.name || '').toLowerCase().includes(q) || k.slice(2).replace(/^0+/, '').includes(q)) {
          rows.push({ id: +k.slice(2), ...v });
          if (rows.length >= limit) return { ok: true, rows };
        }
      }
      if (page.size < 1000) break;
    }
    return { ok: true, rows };
  }

  /* --------------------------------------------------- groups the bot met */
  /* Every group the bot was added to, set up or not, written when it joins or
     leaves — so the console can show the groups that added it and never ran
     /setup, the ones worth a follow-up. */
  async seenGroup(g = {}) {
    const id = Math.trunc(+g.id);
    if (!id || id > 0) return { ok: false };          // group and channel ids are negative
    const k = 'g:' + id, prev = (await this.s.get(k)) || {};
    const gone = g.status === 'left' || g.status === 'kicked';
    const wasIn = prev.status && prev.status !== 'left' && prev.status !== 'kicked';
    /* the history the console reads as "who added it, where, when": one line
       per change of the bot's place in a group, the newest first */
    const status = tidy(g.status, 16);
    if (status && status !== prev.status) {
      const ev = (await this.s.get('gev')) || [];
      ev.unshift({ id, at: Date.now(), status, was: prev.status || '', title: tidy(g.title, 80) || prev.title || '',
        username: handle(g.username) || prev.username || '',
        by: Math.floor(+g.by) || 0, byName: tidy(g.byName, 48), byUser: handle(g.byUser) });
      await this.s.put('gev', ev.slice(0, EVENTS));
    }
    await this.s.put(k, {
      id,
      title: tidy(g.title, 80) || prev.title || '',
      username: handle(g.username) || prev.username || '',
      type: tidy(g.type, 16) || prev.type || '',
      status: tidy(g.status, 16) || prev.status || '',
      addedAt: gone ? (prev.addedAt || 0) : (wasIn && prev.addedAt ? prev.addedAt : Date.now()),
      leftAt: gone ? Date.now() : 0,
      by: gone ? (prev.by || 0) : (Math.floor(+g.by) || prev.by || 0),
      byName: gone ? (prev.byName || '') : (tidy(g.byName, 48) || prev.byName || ''),
      byUser: gone ? (prev.byUser || '') : (handle(g.byUser) || prev.byUser || ''),
    });
    return { ok: true };
  }
  async groupEvents(limit = 200) { return ((await this.s.get('gev')) || []).slice(0, Math.max(1, Math.min(EVENTS, +limit || 200))); }
  async groups() {
    const list = [...(await this.s.list({ prefix: 'g:', limit: GROUPS_MAX })).values()];
    return list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }

  async remove(id) {
    id = Math.floor(+id);
    const k = 'u:' + String(id).padStart(15, '0');
    const have = await this.s.get(k);
    if (!have) return { ok: true, removed: false };
    await this.s.delete(k);
    await this.s.put('n', Math.max(0, (await this.count()) - 1));
    await this.bump(have, -1);
    return { ok: true, removed: true };
  }

  /* ------------------------------------------------------ wallet tracker */
  /* Who follows which wallet, both ways round: `w:<user>` is a user's list
     (for /wallets), `f:<wallet>` the users to tell (for a delivery). A
     follow is something the user asked for, so unsubscribing from the mass
     DM does not touch it; blocking the bot or /stop does (`purge`). */
  async following(uid) { return (await this.s.get('w:' + Math.floor(+uid))) || []; }

  async follow(uid, wallet, label = '') {
    uid = Math.floor(+uid);
    wallet = String(wallet || '');
    if (!(uid > 0) || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return { ok: false, error: 'that is not a Solana wallet address' };
    const mine = await this.following(uid);
    const have = mine.find(x => x.wallet === wallet);
    if (have) { have.label = String(label || have.label || '').slice(0, 24); await this.s.put('w:' + uid, mine); return { ok: true, added: false, list: mine }; }
    if (mine.length >= MAX_FOLLOWS) return { ok: false, error: `you can track ${MAX_FOLLOWS} wallets — remove one first` };
    mine.push({ wallet, label: String(label || '').slice(0, 24), at: Date.now() });
    await this.s.put('w:' + uid, mine);
    const fans = (await this.s.get('f:' + wallet)) || [];
    if (!fans.includes(uid)) { fans.push(uid); await this.s.put('f:' + wallet, fans); }
    return { ok: true, added: true, list: mine };
  }

  async unfollow(uid, wallet) {
    uid = Math.floor(+uid);
    const mine = (await this.following(uid)).filter(x => x.wallet !== wallet);
    await this.s.put('w:' + uid, mine);
    const fans = ((await this.s.get('f:' + wallet)) || []).filter(x => x !== uid);
    if (fans.length) await this.s.put('f:' + wallet, fans); else await this.s.delete('f:' + wallet);
    return { ok: true, list: mine };
  }

  /* following pump.fun's top traders as one switch, not three hundred rows */
  async smart(uid, on) {
    uid = Math.floor(+uid);
    if (on) await this.s.put('sm:' + String(uid).padStart(15, '0'), 1); else await this.s.delete('sm:' + String(uid).padStart(15, '0'));
    return { ok: true, smart: !!on };
  }
  async isSmart(uid) { return !!(await this.s.get('sm:' + String(Math.floor(+uid)).padStart(15, '0'))); }
  async smartFans() { return [...(await this.s.list({ prefix: 'sm:' })).keys()].map(k => +k.slice(3)); }

  /* the same switch for the week's top callers (src/callers.mjs): each new
     call of theirs arrives here with Buy and Chart */
  async callFan(uid, on) {
    uid = Math.floor(+uid);
    if (on) await this.s.put('cf:' + String(uid).padStart(15, '0'), 1); else await this.s.delete('cf:' + String(uid).padStart(15, '0'));
    return { ok: true, calls: !!on };
  }
  async isCallFan(uid) { return !!(await this.s.get('cf:' + String(Math.floor(+uid)).padStart(15, '0'))); }
  async callFans() { return [...(await this.s.list({ prefix: 'cf:' })).keys()].map(k => +k.slice(3)); }

  /* every wallet somebody follows — what the Helius webhook has to watch */
  async wallets() { return [...(await this.s.list({ prefix: 'f:' })).keys()].map(k => k.slice(2)); }

  /* for one delivery: who to tell about which wallet */
  async route(wallets) {
    const by = {};
    /* when a delivery about a followed wallet last arrived, for the console:
       a tracker whose feed has stopped looks exactly like quiet wallets.
       Noted at most every ten minutes. */
    if ((wallets || []).length && Date.now() - (this.heard || 0) > 600_000) { this.heard = Date.now(); await this.s.put('heard', this.heard); }
    for (const w of [...new Set(wallets || [])]) {
      const fans = (await this.s.get('f:' + w)) || [];
      if (!fans.length) continue;
      by[w] = [];
      for (const uid of fans) {
        const hit = (await this.following(uid)).find(x => x.wallet === w);
        by[w].push({ uid, label: hit ? hit.label : '' });
      }
    }
    return { ok: true, by };
  }

  /* blocked the bot, or /stop: nothing more of any kind */
  async purge(uid) {
    uid = Math.floor(+uid);
    for (const x of await this.following(uid)) await this.unfollow(uid, x.wallet);
    await this.s.delete('w:' + uid);
    await this.smart(uid, false);
    await this.callFan(uid, false);
    return this.remove(uid);
  }

  async job() { return (await this.s.get('job')) || null; }

  /* What the wallet tracker and the call alerts are doing, in counts. */
  async tracker() {
    const n = async prefix => (await this.s.list({ prefix, limit: 1000 })).size;
    return { ok: true, wallets: await n('f:'), traders: await n('sm:'), calls: await n('cf:'), heardAt: (await this.s.get('heard')) || 0 };
  }

  /* One send at a time; the DO's alarm drives it. */
  /* how many a segment reaches, read off the records themselves */
  async segCount(seg) {
    seg = cleanSeg(seg);
    if (!seg) return this.count();
    let n = 0, after = '';
    const now = Date.now();
    for (;;) {
      const page = await this.s.list({ prefix: 'u:', limit: 1000, ...(after ? { startAfter: after } : {}) });
      for (const [k, r] of page) { after = k; if (segMatch(seg, r || {}, now)) n++; }
      if (page.size < 1000) break;
    }
    return n;
  }

  async start({ html, buttons = [], label = '', seg = null }) {
    const cur = await this.job();
    if (cur && cur.status === 'sending') return { ok: false, error: 'a send is already running — wait for it or cancel it' };
    seg = cleanSeg(seg);
    const total = await this.segCount(seg);
    if (!total) return { ok: false, error: seg ? 'nobody on the list matches that audience' : 'nobody on the list yet' };
    const job = {
      id: 'dm_' + Date.now().toString(36), html: String(html || '').slice(0, 3500), buttons, label, seg, at0: Date.now(),
      status: 'sending', cursor: '', total, sent: 0, gone: 0, failed: 0, startedAt: Date.now(), doneAt: 0,
    };
    if (!job.html.trim()) return { ok: false, error: 'empty message' };
    await this.s.put('job', job);
    return { ok: true, job };
  }

  async cancel() {
    const j = await this.job();
    if (j && j.status === 'sending') { j.status = 'cancelled'; j.doneAt = Date.now(); await this.s.put('job', j); }
    return { ok: true, job: j };
  }

  /* One tick: the next batch. Whoever Telegram asked us to wait for goes first,
     then the list. Returns whether there is more to do, and how long to wait
     before it (0: the usual tick). A message Telegram refuses for what it says
     stops the send there and then: it would be refused for everybody, and a job
     that ran on to "0 sent of 106" told the operator nothing. */
  async step(send) {
    const j = await this.job();
    if (!j || j.status !== 'sending') return { more: false };
    const again = Array.isArray(j.again) ? j.again : [];
    const due = again.splice(0, BATCH).map(([id, n]) => ({ id, n }));
    /* a segment skips the people it does not name: read on until a batch of
       the ones it does, or the end of the list (a bounded number of pages a
       tick, so one tick never reads a huge list whole) */
    for (let pages = 0; !j.end && due.length < BATCH && pages < 40; pages++) {
      const opt = { prefix: 'u:', limit: BATCH };
      if (j.cursor) opt.startAfter = j.cursor;
      const page = await this.s.list(opt);
      let took = 0;
      for (const [k, r] of page) {
        if (due.length >= BATCH) break;
        took++;
        j.cursor = k;
        if (segMatch(j.seg, r || {}, j.at0 || Date.now())) due.push({ id: +k.slice(2), n: 0 });
      }
      if (page.size < BATCH && took === page.size) { j.end = true; break; }
    }
    const res = await Promise.all(due.map(d => Promise.resolve().then(() => send(d.id, j.html, j.buttons)).then(result, e => ({ r: 'fail', why: String((e && e.message) || e) }))));
    let after = 0;
    const tried = [];
    for (let i = 0; i < due.length; i++) {
      const { r, why, after: a } = res[i], { id, n } = due[i];
      if (r === 'ok') j.sent++;
      else if (r === 'gone') { j.gone++; await this.purge(id); }
      else if (r === 'limited' && n + 1 < TRIES_DM) { tried.push([id, n + 1]); after = Math.max(after, +a || 5); }
      else j.failed++;
      if (why && r !== 'ok' && r !== 'gone') j.why = String(why).slice(0, 200);
      if (r === 'bad') j.bad = (j.bad || 0) + 1;
    }
    j.again = tried.concat(again);
    /* refused for what it says, and nobody has had it: stop */
    if (j.bad && !j.sent) { j.status = 'refused'; j.doneAt = Date.now(); j.again = []; }
    else if (j.end && !j.again.length) { j.status = 'done'; j.doneAt = Date.now(); }
    await this.s.put('job', j);
    return { more: j.status === 'sending', wait: after ? Math.min(60, after) * 1000 : 0, job: j };
  }

  /* ------------------------------------------------------- the fan-out queue */
  /* One message to a list of people — a top trader's entry to everyone who
     follows the top traders. Sending that inline from the Helius webhook
     looped over every follower inside one request, past the per-request
     subrequest limit once a few dozen people followed; here it is paced by
     the same alarm as the mass DM, a batch per tick, in arrival order. */
  async enqueue({ uids, html, buttons = [] }) {
    const list = [...new Set((uids || []).map(x => Math.floor(+x)).filter(x => x > 0))];
    if (!list.length || !String(html || '').trim()) return { ok: false, queued: 0 };
    const k = 'q:' + String(Date.now()).padStart(15, '0') + ':' + Math.random().toString(36).slice(2, 8);
    await this.s.put(k, { uids: list, html: String(html).slice(0, 3500), buttons, i: 0 });
    return { ok: true, queued: list.length };
  }

  async hasQueue() { return (await this.s.list({ prefix: 'q:', limit: 1 })).size > 0; }

  async drain(send) {
    const [entry] = [...(await this.s.list({ prefix: 'q:', limit: 1 })).entries()];
    if (!entry) return { more: false };
    const [k, q] = entry;
    const batch = q.uids.slice(q.i, q.i + BATCH);
    const res = await Promise.all(batch.map(id => Promise.resolve().then(() => send(id, q.html, q.buttons)).then(result, () => ({ r: 'fail' }))));
    let after = 0;
    q.i += batch.length;
    for (let n = 0; n < batch.length; n++) {
      if (res[n].r === 'gone') await this.purge(batch[n]);
      /* asked to wait: at the end of this alert's own line, once */
      if (res[n].r === 'limited') { after = Math.max(after, +res[n].after || 5); if (!(q.late || []).includes(batch[n])) { (q.late = q.late || []).push(batch[n]); q.uids.push(batch[n]); } }
    }
    if (q.i >= q.uids.length) await this.s.delete(k); else await this.s.put(k, q);
    return { more: await this.hasQueue(), wait: after ? Math.min(60, after) * 1000 : 0 };
  }
}

/* one person in or out of the running totals */
function tally(st, r, d) {
  const add = (o, k) => { o[k] = (o[k] || 0) + d; if (o[k] <= 0) delete o[k]; };
  if (r.at) { st.n = Math.max(0, (st.n || 0) + d); add(st.bySrc, r.src || '?'); add(st.byDay, dayOf(r.at)); }
  if (r.via) add(st.byVia, String(r.via));
  /* a day's count older than a year is history nobody charts */
  const days = Object.keys(st.byDay);
  if (days.length > 400) for (const k of days.sort().slice(0, days.length - 400)) delete st.byDay[k];
}

/* Every operation by name — one dispatcher for the Durable Object and the
   dev server, so the two cannot drift. Starting a send or a fan-out is the
   caller's cue to wake its alarm (`wake`). */
export async function audienceOp(a, b = {}) {
  switch (b.op) {
    case 'add': return a.add(b.id, b.src, { name: b.name, user: b.user, via: b.via });
    case 'list': return a.list({ after: b.after, limit: b.limit, newest: !!b.newest });
    case 'search': return a.search(b.q, b.limit);
    case 'stats': return { ok: true, count: await a.count(), stats: await a.stats({ rebuild: !!b.rebuild }) };
    case 'segCount': return { ok: true, count: await a.segCount(b.seg) };
    case 'seenGroup': return a.seenGroup(b.group || {});
    case 'groups': return { ok: true, list: await a.groups() };
    case 'groupEvents': return { ok: true, list: await a.groupEvents(b.limit) };
    case 'remove': return a.remove(b.id);
    case 'count': return { ok: true, count: await a.count() };
    case 'start': return { ...(await a.start({ html: b.html, buttons: b.buttons, label: b.label, seg: b.seg })), wake: 300 };
    case 'cancel': return a.cancel();
    case 'purge': return a.purge(b.id);
    case 'follow': return a.follow(b.id, b.wallet, b.label);
    case 'unfollow': return a.unfollow(b.id, b.wallet);
    case 'following': return { ok: true, list: await a.following(b.id) };
    case 'smart': return a.smart(b.id, !!b.on);
    case 'isSmart': return { ok: true, smart: await a.isSmart(b.id) };
    case 'smartFans': return { ok: true, list: await a.smartFans() };
    case 'callFan': return a.callFan(b.id, !!b.on);
    case 'isCallFan': return { ok: true, calls: await a.isCallFan(b.id) };
    case 'callFans': return { ok: true, list: await a.callFans() };
    case 'wallets': return { ok: true, list: await a.wallets() };
    case 'route': return a.route(b.wallets);
    case 'tracker': return a.tracker();
    case 'fanout': return { ...(await a.enqueue({ uids: b.uids, html: b.html, buttons: b.buttons })), wake: 200 };
    default: return { ok: true, count: await a.count(), job: await a.job() };
  }
}

/* The sponsored DM a project bought: its token and nothing it typed, marked
   as sponsored, with the ways out. */
export function sponsoredDm(ad, links) {
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = '📣 <b>Sponsored</b>\n\n'
    + `<b>${esc(String(ad.title || '').slice(0, 22))}</b>${ad.name ? ' — ' + esc(String(ad.name).slice(0, 48)) : ''}\n\n`
    + 'Found on pumpbubble.fun, the live bubble map for pump.fun, Base and Robinhood Chain.';
  const buttons = [[{ text: '📊 Chart', url: links.chart }, { text: '🫧 Bubble', url: links.bubble }]];
  return { html, buttons };
}

/* A Map with the DO storage API's shape, for the tests and the dev server. */
export function memoryStorage() {
  const m = new Map();
  return {
    get: async k => m.get(k),
    put: async (k, v) => { m.set(k, v); },
    delete: async k => m.delete(k),
    list: async ({ prefix = '', startAfter = '', limit = 1000 } = {}) => {
      const keys = [...m.keys()].filter(k => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort().slice(0, limit);
      return new Map(keys.map(k => [k, m.get(k)]));
    },
  };
}
