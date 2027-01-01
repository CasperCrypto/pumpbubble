/* ==========================================================================
   pumpbubble.fun — Cloudflare Worker (production)

   Three jobs:
     1. read pump.fun server-side (the browser cannot: 403 on Origin)
     2. cache token art at the edge so IPFS never touches the render loop
     3. hold the paid layer — boost orders, Solana Pay verification, ad slots

   Static files are served by Workers Assets; anything under /api is ours.
   ========================================================================== */

import { tfetch } from '../src/tfetch.mjs';
import { edgeCopies, edgeNotes } from '../src/edgecopy.mjs';
import { indexNowTick } from '../src/indexnow.mjs';
import { tapGate, restUntil } from '../src/tapgate.mjs';
import { Guard, runGuard } from '../src/guard.mjs';
import { audienceTick, previewTo } from '../src/announce.mjs';
import { guardExpire, onEvmBuys, followed, warsTick, postsTick, formatCallAlert, onTrade as solTrade, tracked as solTracked } from '../src/tgbot.mjs';
import { Endpoints, rpcList as solRpcs, watch as solPoll, pace as solPace, solPolling, ownRpc, tryRpc, byHand, host as solHost, EVERY as SOL_EVERY, QUIET_MS as SOL_QUIET } from '../src/solwatch.mjs';
import { walletList } from '../src/solwallets.mjs';
import { WAR_HOUR } from '../src/buywars.mjs';
import { CallerBook, pollOnce, defaultHttp as callersHttp, WINDOWS as CALL_WINDOWS, tradingMap } from '../src/callers.mjs';
import { KolBook, pollKols, KOL_PERIODS, paidWallets } from '../src/kols.mjs';
import { Audience, TICK_MS, audienceOp } from '../src/audience.mjs';
import { CHAINS, isChain, poll as evmPoll, ethUsd as evmEthUsd } from '../src/evmbuy.mjs';
import { allPaths, handle } from '../src/api.mjs';
import { tgPolling, pollUpdates, nextDelay } from '../src/tgpoll.mjs';
import { tg as tgCall, webhookSecret as tgSecret } from '../src/tgbot.mjs';
import { SWAP_CSP } from '../src/refs.mjs';
import { histToJSON, histFromJSON, pruneHistory, fetchSolPrice } from '../src/core.mjs';
import { artSources, artKey, smallSaid } from '../src/smallart.mjs';
import { gaTag } from '../src/pages.mjs';
import { flush as flushStats } from '../src/stats.mjs';
import { tick as xbotTick } from '../src/xbot.mjs';
import { Arena, arenaOp } from '../src/taps.mjs';
import { cardSvg } from '../src/cardrender.mjs';
import { svgToPng } from '../src/png.mjs';
import { logoDataUri } from '../src/share.mjs';
import { Desk, VIEWS as DESK_VIEWS } from '../src/desk.mjs';
import { objectStore, StoreDO, saveCopy, withCopy } from '../src/dostore.mjs';
import { meterClass } from '../src/dometer.mjs';
import { readAkashSites, SITES_TTL } from '../src/computemap.mjs';
import { PowerKeeper } from '../src/powerlive.mjs';
import { LaunchBook, launchOp } from '../src/launch.mjs';
import { etfTick } from '../src/etfflows.mjs';
import { ISSUERS as INS_ISSUERS, SEC_UA, CONGRESS, OC, congressRows, congressKey, perReport, PER_REPORT_TABLE, dedupe as insDedupe, chartUrl, closesOn,
  officialsFrom, officialTrades, fromCabinet,
  form4Feed, form4Entries, form4Text, parseForm4, fromForm4, mergeRows, holdingFrom, withPrices, peopleFrom, famousTop, withThemes,
  yahooSym, priceUrl, priceFrom, withVips, lagsOf } from '../src/insiders.mjs';
import { BigMoney } from '../src/bigmoney.mjs';
import { Wire, tidy } from '../src/wire.mjs';
import { LiqBook, coinOk as liqCoinOk } from '../src/liqmap.mjs';

/* ------------------------------------------------------------- Tap wars */
/* One Durable Object holds the whole arena. Taps are counter increments and
   KV cannot count: writes are last-wins across isolates (two tappers at once
   lose taps) and the free tier's thousand writes a day are gone in a minute
   of a tap war. A DO is a single process with a single memory, so every tap
   lands exactly once, and it is persisted from an alarm rather than per tap —
   at most one storage write every five seconds while people are tapping,
   none while they are not. The class in src/taps.mjs is the whole logic;
   this is only the box it lives in. */
/* One per Telegram group: pending captchas and the last welcome message.
   The alarm removes whoever let their captcha run out. src/guard.mjs has the
   logic and the why; this is only the box and the clock. */
export class GroupGuard {
  constructor(state, env) { this.state = state; this.env = env; this.g = null; }
  async load() {
    if (!this.g) this.g = Guard.from(await this.state.storage.get('g'));
  }
  async schedule() {
    const due = this.g.nextDue();
    if (due) await this.state.storage.setAlarm(Math.max(due, Date.now()) + 1000);
  }
  async fetch(req) {
    await this.load();
    let b = {};
    try { b = await req.json(); } catch { b = {}; }
    const out = runGuard(this.g, b.op, b, Date.now());
    await this.state.storage.put('g', this.g.toJSON());
    await this.schedule();
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    await this.load();
    /* one or the other a run: each person is a request or two, of fifty */
    const list = this.g.expired(Date.now()), free = list.length ? [] : this.g.freed();
    await this.state.storage.put('g', this.g.toJSON());
    if ((list.length || free.length) && this.g.chatId && this.env.TG_BOT_TOKEN) await guardExpire(this.env, this.g.chatId, list, free);
    await this.schedule();
  }
}

/* The free plan gives all Durable Objects together 100,000 requests a day
   (alarms included), 100,000 rows written (each setAlarm is one) and 13,000
   GB-s; past any of them, operations of that kind fail until 00:00 UTC, and
   an alarm that fails is an alarm chain that has stopped — which is how the
   Solana buy watcher, the Calls watcher and the Insiders object all went
   quiet on 2026-10-03 and stayed quiet. So every polling object re-arms
   itself from any request that reaches it when its alarm is missing or more
   than two minutes overdue, and says how it is (`diag`, /api/health/do). */
/* An object whose timer was refused, and why. On 2026-12-30 the day's requests
   were back at 00:00 UTC for every object but the Solana watcher: its writes
   went through and its timer was still answered with the day before's
   "Exceeded allowed volume of requests", so it stood still and nothing said why. */
const REFUSED = new WeakMap();
async function rearm(state, ms = 500) {
  let at = null;
  try { at = await state.storage.getAlarm(); } catch { /* reported by diag */ }
  if (at && at > Date.now() - 120_000) return { at };
  try { await state.storage.setAlarm(Date.now() + ms); REFUSED.delete(state); return { at: Date.now() + ms, rearmed: true }; }
  catch (e) { const err = String(e && e.message || e).slice(0, 160); REFUSED.set(state, err); return { at, err }; }
}
async function doDiag(state) {
  const out = { alarmAt: null, alarmInS: null, writeErr: '' };
  try { out.alarmAt = await state.storage.getAlarm(); } catch (e) { out.writeErr = 'getAlarm: ' + String(e && e.message || e).slice(0, 120); }
  if (out.alarmAt) out.alarmInS = Math.round((out.alarmAt - Date.now()) / 1000);
  try { await state.storage.put('diag', Date.now()); } catch (e) { out.writeErr = String(e && e.message || e).slice(0, 160); }
  if (!out.writeErr && REFUSED.has(state)) out.writeErr = 'timer: ' + REFUSED.get(state);
  return out;
}

/* One per EVM chain: the tokens groups follow there, and a poll every few
   seconds while there are any. src/evmbuy.mjs has the decoding and the why.
   The last block is kept in memory and saved at most once a minute — a
   restart loses a few seconds, never floods a group with history. */
export class EvmWatch {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.tokens = null; this.chain = ''; this.last = 0; this.savedAt = 0; this.back = 0;
    this.eth = { v: 0, at: 0 };
    this.stat = { okAt: 0, err: '', errAt: 0, polls: 0, buys: 0, sent: 0 };
  }
  async load() {
    if (this.tokens) return;
    const s = (await this.state.storage.get('s')) || {};
    this.tokens = s.tokens || {}; this.chain = s.chain || ''; this.last = s.last || 0;
  }
  async save(force) {
    if (!force && Date.now() - this.savedAt < 60_000) return;
    this.savedAt = Date.now();
    await this.state.storage.put('s', { tokens: this.tokens, chain: this.chain, last: this.last });
  }
  drop(token, chatId) {
    const t = this.tokens[token];
    if (!t) return;
    t.chats = (t.chats || []).filter(c => c !== chatId);
    if (!t.chats.length) delete this.tokens[token];
    const { chats, ...meta } = t;
    return meta;
  }
  async fetch(req) {
    await this.load();
    let b = {};
    try { b = await req.json(); } catch { b = {}; }
    if (isChain(b.chain)) this.chain = b.chain;
    let out = { ok: true };
    if (b.op === 'track') {
      const t = this.tokens[b.token] || { chats: [] };
      if (b.meta) Object.assign(t, b.meta, { chats: t.chats });
      if (!t.pools || !t.pools.length) out = { ok: false, error: 'no pools for this token yet' };
      else {
        if (!t.chats.includes(b.chatId)) t.chats.push(b.chatId);
        this.tokens[b.token] = t;
        await this.save(true);
      }
    } else if (b.op === 'untrack') {
      const meta = this.drop(b.token, b.chatId);            // what a paused group needs to come back
      if (meta) out.meta = meta;
      await this.save(true);
    } else if (b.op === 'status') {
      out = { ok: true, chain: this.chain, tokens: Object.keys(this.tokens).length, last: this.last, ethUsd: this.eth.v, backoffMs: this.back, ...this.stat };
    }
    if (Object.keys(this.tokens).length) await rearm(this.state, 1000);
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    await this.load();
    if (!Object.keys(this.tokens).length || !CHAINS[this.chain]) return;   // nothing to watch: no next alarm
    const c = CHAINS[this.chain];
    try {
      if (Date.now() - this.eth.at > 60_000) { const v = await evmEthUsd(); if (v > 0) this.eth = { v, at: Date.now() }; }
      const { buys, head } = await evmPoll(this.chain, this.tokens, { last: this.last }, this.env, this.eth.v);
      this.last = head; this.stat.okAt = Date.now(); this.stat.polls++;
      this.back = Math.floor(this.back / 2) < c.every ? 0 : Math.floor(this.back / 2);
      if (buys.length && this.env.TG_BOT_TOKEN) {
        this.stat.buys += buys.length; this.buyAt = Date.now();
        const chats = Object.fromEntries(Object.entries(this.tokens).map(([k, t]) => [k, t.chats || []]));
        const r = await onEvmBuys({ env: this.env, store: makeStore(this.env) }, this.chain, buys, chats, this.eth.v);
        this.stat.sent += r.sent;
        for (const s of r.stale || []) this.drop(s.token, s.chatId);
        /* a group that became a supergroup, found out by a refusal */
        for (const x of r.moved || []) { const t = this.tokens[x.token]; if (t) t.chats = [...new Set([...(t.chats || []).filter(c => c !== x.chatId), x.to])]; }
      }
      /* A poll that posted buys saves its block at once: a restart (every
         deploy restarts this object) resumed from a minute-old block and
         posted the same buys to the groups a second time. Quiet polls still
         save at most once a minute. */
      await this.save(buys.length > 0);
    } catch (e) {
      this.stat.err = String(e && e.message || e).slice(0, 200); this.stat.errAt = Date.now();
      /* a rate limit backs off; anything else retries at the normal pace */
      if ((e && e.limited) || /429|Too Many/i.test(this.stat.err)) this.back = Math.min(60_000, Math.max(c.every, this.back) * 2);
    }
    /* nothing bought for two minutes: every other look. At four seconds a chain
       is 21,600 of the 100,000 requests a day every object shares. */
    await this.state.storage.setAlarm(Date.now() + (this.back || c.every * (Date.now() - (this.buyAt || 0) > 120_000 ? 2 : 1)));
  }
}

/* Solana buys, polled from free public RPCs — src/solwatch.mjs has the why
   (Helius's free credits ran out and took every Solana alert with them).
   One object for every followed token. The list is tg:mints, re-read every
   half minute, so /setup and /stop need no message of their own; /setup
   pokes it only so a new group's first buy lands in seconds. Cursors (the
   newest signature seen per address) and the last balances are saved after
   every poll that found something moved — a restart then resumes where it
   was, and pickNew's age limit keeps a long sleep from posting history. One
   look is one call for every token's pool balance (watch(), solwatch.mjs):
   every 8 s while something moves, every 20 s when quiet — or every 4 and 5 s
   where the trades come out of whole blocks (src/solblocks.mjs). */
const WALLET_QUEUE = 20, WALLET_TELL = 5;
export class SolWatch {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.st = null; this.savedAt = 0; this.back = 0; this.movedAt = 0; this.errs = 0; this.fresh = false;
    this.eps = new Endpoints(solRpcs(env)); this.own = '';
    this.seen = new Set(); this.retry = [];
    this.wal = null;                                  // the tracker's wallets: { at, list, smart, smartAt }
    this.wq = [];                                     // their trades still to be told: [transaction, when read]
    this.sol = { v: 0, at: 0 };
    this.stat = { okAt: 0, err: '', errAt: 0, polls: 0, txs: 0, buys: 0, sent: 0, skipped: 0, rpc: '', tokens: 0 };
  }
  /* Cursors older than ten minutes are dropped, not resumed: after a long
     stop the endpoint may not have the old signature any more — PublicNode
     answered "Transaction … not found" to a two-day-old `until` and the
     watcher failed every poll on it — and anything that old is history the
     age limit would refuse to post anyway. */
  async load() {
    if (this.st) return;
    const s = (await this.state.storage.get('s')) || {};
    const rpc = await this.state.storage.get('rpc');
    this.useOwn(rpc && rpc.url || '');
    const old = s.st || { cur: s.cur || {} };
    /* where the balances are and what the day has cost outlive a long stop */
    this.st = s.at && Date.now() - s.at < 600_000 ? old : { vaults: old.vaults || {}, cu: old.cu || null };
    /* A quiet object sleeps between polls (src/tfetch.mjs), so what the pace
       and the back-off depend on is stored too: kept only in memory, a run of
       failures was forgotten every time and never slowed anything down. */
    this.movedAt = s.movedAt || 0; this.errs = s.errs || 0;
    this.retry = s.at && Date.now() - s.at < 180_000 && Array.isArray(s.retry) ? s.retry : [];
    if (s.stat) this.stat = { ...this.stat, ...s.stat };
    this.wal = s.wal || null; this.wq = s.wq || [];
    this.eps.load(s.eps);
  }
  useOwn(url) { this.own = url; this.eps = new Endpoints([...new Set([url, ...solRpcs(this.env)].filter(Boolean))]); }
  /* The console's data link: tried from here, because here is where it has to
     work, and stored only when it does all a poll needs. It lives in this
     object alone, and no answer ever carries it back. */
  async setRpc(raw) {
    if (!String(raw || '').trim()) {
      await this.state.storage.put('rpc', { url: '', at: Date.now() });
      this.useOwn('');
      return { ok: true, own: '' };
    }
    const u = ownRpc(raw);
    if (u.error) return { ok: false, error: u.error };
    const t = await tryRpc(u.url);
    if (!t.ok) { const bad = t.steps.find(x => !x.ok) || {}; return { ok: false, error: `${t.host} failed at ${bad.name || 'the test'}: ${bad.err || 'no answer'}`, steps: t.steps }; }
    await this.state.storage.put('rpc', { url: u.url, at: Date.now() });
    this.useOwn(u.url);
    if (t.blocks) this.eps.refuse(u.url, 'getSignaturesForAddress');
    this.errs = 0; this.back = 0; this.stat.err = ''; this.stat.errAt = 0;
    await this.save(true);
    await this.state.storage.setAlarm(Date.now() + 1000);
    return { ok: true, own: t.host, blocks: t.blocks, steps: t.steps };
  }
  async save(force) {
    if (!force && Date.now() - this.savedAt < 120_000) return;
    this.savedAt = Date.now();
    await this.state.storage.put('s', { st: this.st, at: this.savedAt, movedAt: this.movedAt, errs: this.errs, retry: this.retry, stat: this.stat, wal: this.wal, wq: this.wq, eps: this.eps.dump() });
  }
  async fetch(req) {
    await this.load();
    let b = {};
    try { b = await req.json(); } catch { b = {}; }
    let out = { ok: true };
    if (b.op === 'status') out = { ok: true, ...this.stat, eps: this.eps.report(), own: this.own ? solHost(this.own) : '', backoffMs: this.back };
    if (b.op === 'setRpc') out = await this.setRpc(b.url);
    if (b.op === 'uses') out = { ok: true, day: (this.st.blk && this.st.blk.day) || 0, by: (this.st.blk && this.st.blk.by) || {} };     // blocks read today, coin by coin
    if (b.op === 'diag') out = { ok: true, ...(await doDiag(this.state)), polls: this.stat.polls, okAt: this.stat.okAt, err: this.stat.err, step: (await this.state.storage.get('step')) || null };
    if (b.op === 'track') { this.fresh = true; if (this.wal) { this.wal.at = 0; await this.save(true); } }     // stored: it may sleep before the next look
    /* its timer is refused: the minute job looks instead (byHand in
       src/solwatch.mjs), one request a look, and stops as soon as the timer is
       taken again. Each look tries the timer first. */
    if (b.op === 'look') {
      const ra = !solPolling(this.env) ? {} : await rearm(this.state);
      if (!ra.err) out = { ok: true, timer: true };
      else if (this.looking) out = { ok: true, busy: true };
      else { this.looking = true; try { await this.alarm(); } finally { this.looking = false; } out = { ok: true, looked: true, okAt: this.stat.okAt }; }
    } else if (solPolling(this.env)) {
      const ra = await rearm(this.state);
      if (ra.err) {
        if (b.op === 'diag') out.writeErr = 'timer: ' + ra.err;
        if (b.op === 'status' && Date.now() - this.stat.okAt > 120_000) { out.err = 'Cloudflare will not start its timer: ' + ra.err; out.errAt = Date.now(); }
      }
    }
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  /* SOL in dollars for the alert: the site's own saved price while it is
     fresh, else pump.fun's, at most once a minute. */
  async solUsd(store) {
    if (this.sol.v > 0 && Date.now() - this.sol.at < 60_000) return this.sol.v;
    let v = 0;
    try { const s = await store.get('sol:price'); if (s && s.price > 0 && Date.now() - s.at < 600_000) v = s.price; } catch {}
    if (!(v > 0)) v = await fetchSolPrice().catch(() => 0);
    if (v > 0) this.sol = { v, at: Date.now() };
    return this.sol.v;
  }
  /* Who the wallet tracker follows, read every five minutes or when somebody
     changes it. Not read is not "nobody": the last list stands. */
  async followed(store, now) {
    if (this.wal && !this.fresh && now - this.wal.at < 300_000) return this.wal.list;
    const audience = audienceClient(this.env), prev = this.wal || { list: [], smart: [] };
    if (!audience) return [];
    try {
      const f = await followed({ env: this.env, store, audience }, prev);
      this.wal = { at: now, smart: f.smart, smartAt: f.smartAt, list: await walletList(f.named, f.smart.map(t => t.wallet), prev.list) };
    } catch { this.wal = { ...prev, at: now - 240_000 }; }
    this.savedAt = 0;                                   // kept with the next save, so a sleeping object does not read it every look
    this.stat.wallets = this.wal.list.length;
    return this.wal.list;
  }
  /* The next look is only set at the end of this one, so a look that dies on the
     way is the last. After the storage outage of 2026-12-29 every restart ended
     like that: nothing read, nothing saved, no reason given, and no buy alert in
     any group. So while nothing has been read for two minutes a look first sets
     the one after it, and writes down each step as it reaches it: a look that
     was cut off names the step it was cut off in. */
  async alarm() {
    try { await this.load(); this.late = Date.now() - this.stat.okAt > 120_000; }
    catch (e) { console.log(JSON.stringify({ ev: 'sol-load-error', err: String(e && e.message || e).slice(0, 200) })); this.late = true; }
    if (this.late) await this.next(60_000);
    try { await this.look(); }
    catch (e) {
      const err = ((this.step || 'start') + ': ' + String(e && e.stack || e)).replace(/https?:\/\/[^\s)]+/g, 'link').slice(0, 300);     // a data link carries its key
      console.log(JSON.stringify({ ev: 'sol-alarm-error', err }));
      await this.state.storage.put('step', { at: Date.now(), step: this.step || 'start', err }).catch(() => {});
      await this.next(60_000);
    }
  }
  /* a refused timer is no reason to lose what this look has read */
  async next(ms) {
    try { await this.state.storage.setAlarm(Date.now() + ms); REFUSED.delete(this.state); }
    catch (e) { REFUSED.set(this.state, String(e && e.message || e).slice(0, 160)); }
  }
  async at(step) {
    this.step = step;
    if (this.late) await this.state.storage.put('step', { at: Date.now(), step, tokens: this.stat.tokens, wallets: this.stat.wallets || 0 }).catch(() => {});
  }
  async look() {
    await this.load();
    if (!solPolling(this.env) || !this.env.TG_BOT_TOKEN) return;
    const env = { ...this.env, IMG_SECRET: await imgSecret(this.env) };
    const store = makeStore(env);
    await this.at('reading which coins the groups follow');
    const tr = await solTracked(store, this.fresh);
    const list = tr.list;
    this.stat.tokens = list.length;
    await this.at('reading who the tracker follows');
    const wallets = await this.followed(store, Date.now());
    this.fresh = false;
    this.stat.listAt = Date.now();
    /* a failed read is not "nobody follows anything": try again in half a
       minute rather than sleeping until the cron's next tick */
    if (tr.failed) { this.stat.err = 'could not read the followed tokens'; this.stat.errAt = Date.now(); await this.next(30_000); return; }
    if (!list.length && !wallets.length) { await this.at('nobody follows anything'); return; }        // nobody follows anything: no next alarm until /setup, /track or the cron
    const now = Date.now();
    try {
      await this.at('asking Solana');
      const r = await solPoll(list, this.st, this.eps, { now, seen: this.seen, retry: this.retry, wallets });
      this.st = r.st; this.retry = r.again;
      if (r.failed && !r.txs.length) throw r.failed;
      this.stat.polls++; this.stat.skipped += r.skipped;
      /* read means a balance or a list of trades came back, not that nothing threw */
      if (r.diag.accounts > r.diag.unread || r.diag.rows.length || Object.values(this.st.wb || {}).some(x => x.at >= Math.floor(now / 1000))) { this.stat.rpc = r.rpc; this.stat.okAt = Date.now(); }
      this.stat.last = r.diag; this.stat.cursors = Object.keys(this.st.bal || {}).length;
      if (r.diag && r.diag.warn) { this.stat.warn = r.diag.warn; this.stat.warnAt = Date.now(); }
      const wasFailing = this.errs > 0 || this.late;
      await this.at('telling the groups');
      this.back = 0; this.errs = 0;
      for (const tx of r.txs) {
        const sig = tx && tx.transaction && tx.transaction.signatures && tx.transaction.signatures[0];
        if (sig) { this.seen.add(sig); if (this.seen.size > 3000) { const it = this.seen.values(); for (let i = 0; i < 1000; i++) this.seen.delete(it.next().value); } }
      }
      /* something moved: the next look comes soon, and what it needs is stored */
      if (r.diag.moved > 0) this.movedAt = now;
      this.stat.cuToday = (this.st.cu && this.st.cu.n) || 0;
      if (r.txs.length) {
        this.movedAt = now; this.stat.txs += r.txs.length;
        const res = await solTrade({ env, store, callers: callersClient(env) }, r.txs, await this.solUsd(store), { wallets: false });
        this.stat.buys += res.buys || 0; this.stat.sent += res.sent || 0; this.stat.small = (this.stat.small || 0) + (res.small || 0);
        if (res.refused) { this.stat.refused = (this.stat.refused || 0) + res.refused; this.stat.refusedWhy = res.why; }
        /* a poll that posted or found something moved saves at once, so a
           restart cannot post the same buys again; a quiet one while awake at
           most every two minutes */
        await this.save((res.sent || 0) > 0 || r.diag.moved > 0);
      } else await this.save(wasFailing || r.diag.moved > 0 || r.diag.wmoved > 0);
      /* followed wallets' trades, after the groups' buys. Saved before they are
         sent, as a wallet's balance has already moved on. */
      this.wq = [...this.wq, ...(r.wtxs || []).map(t => [t, now])].filter(x => now - x[1] < 300_000).slice(-WALLET_QUEUE);
      /* an alarm may make fifty requests, and the blocks and the groups' alerts
         are among them: what does not fit is told on the next look */
      const room = Math.max(0, Math.floor((44 - (r.diag.asked || 0) - 2 * r.txs.length) / 4));
      const tell = this.wq.splice(0, Math.min(WALLET_TELL, room)).map(x => x[0]);
      if (tell.length) {
        const res = await solTrade({ env, store, callers: callersClient(env), audience: audienceClient(env), smartMap: new Map(((this.wal && this.wal.smart) || []).map(t => [t.wallet, t])) },
          tell, await this.solUsd(store), { buys: false });
        if (res.wallets && res.wallets.swaps) this.stat.wtradeAt = Date.now();
        this.stat.wtrades = (this.stat.wtrades || 0) + ((res.wallets && res.wallets.swaps) || 0); this.stat.wsent = (this.stat.wsent || 0) + ((res.wallets && res.wallets.dms) || 0);
        await this.save(true);
      }
    } catch (e) {
      if (e && e.st) this.st = e.st;
      this.stat.err = String(e && e.message || e).slice(0, 200); this.stat.errAt = Date.now();
      console.log(JSON.stringify({ ev: 'sol-poll-error', err: this.stat.err }));
      /* a cursor the endpoints cannot find, or a run of failures, starts the
         addresses over from a first look rather than failing on it forever */
      this.errs = (this.errs || 0) + 1;
      if (/not found/i.test(this.stat.err) || this.errs % 10 === 0) this.st = { vaults: this.st.vaults || {}, cu: this.st.cu || null };
      /* every endpoint refused: back off, doubling — to three minutes once
         it keeps happening, because a poller that cannot read is still an
         alarm, a write and run time out of the allowance every object shares.
         One that is only busy is asked again inside a minute. */
      this.back = Math.min(this.errs >= 3 ? (this.eps.busy() ? 45_000 : 180_000) : 30_000, SOL_EVERY * 2 ** Math.min(this.errs, 6));
      await this.save(true).catch(() => {});
    }
    await this.at('done');
    const every = solPace(this.st.cu, { blocks: !!this.eps.byBlocks(), quiet: now - this.movedAt > SOL_QUIET, behind: !this.errs && !!this.stat.last && this.stat.last.blocksLeft > 0 });
    await this.next(this.back || every);
  }
}

/* Insiders (src/insiders.mjs): Congress, the White House and CEOs, read on
   this object's own clock — a little each minute, since the free plan's limits
   are per invocation and none of these sources moves fast. A tick makes at
   most one big read (Congress hourly, Open Cabinet's index every six hours,
   then one official whose filing date moved), reads one company's insider
   feed (each of the 27 about every half hour) and up to eight new Form 4s.
   Each source's rows are saved under their own key, only when they change. */
/* Three minutes, not one (2026-10-17): every object shares the free plan's
   13,000 GB-s a day and they ran out before 18:00 UTC. Filings arrive days
   late by law; a sweep taking three times as long changes nothing on the tab. */
const INS_TICK_MS = 180_000, INS_HALF_MS = INS_TICK_MS / 2;
const INS_DAY = 864e5;
const isoAgo = d => new Date(Date.now() - d * INS_DAY).toISOString().slice(0, 10);
/* Draws every card (src/cardrender.mjs): the buy bot's, and the share cards the
   site hands out. A card is hundreds of milliseconds of CPU — a Durable Object
   has thirty seconds of it per request on the free plan, a Worker request ten
   milliseconds — and its ten pictures are outbound calls the request that built
   the feed no longer has. Two objects, `cards` for the bot and `share` for the
   site, so a link going round never holds up a buy alert. A picture is kept for
   an hour: a busy token buys every few seconds and its art does not change. */
const ART_TTL = 3600_000;
const ART_KEEP = 24e6;        // characters of pictures kept in memory: an object has 128 MB in all
export class CardDO {
  constructor(state, env) { this.state = state; this.env = env; this.art = new Map(); this.busy = new Map(); }
  logo(t) {
    const k = t.rawImg || t.img;
    const hit = this.art.get(k);
    /* a picture is good for an hour; one that did not come is asked for again in a minute */
    if (hit && Date.now() - hit.at < (hit.v ? ART_TTL : 60_000)) return hit.v;
    /* asked for once however many cards want it, and finished even when a card
       stopped waiting (ART_MS): the next card has it */
    let p = this.busy.get(k);
    if (!p) {
      p = this.load(k, t).finally(() => this.busy.delete(k));
      this.busy.set(k, p);
    }
    return p;
  }
  async load(k, t) {
    let v = null;
    /* the map's own image proxy first: it has usually served this very picture */
    try { v = await logoDataUri(t, u => imageFetcher(this.state)(u, 604800)); } catch { v = null; }
    this.art.set(k, { at: Date.now(), v });
    let kept = 0;
    for (const a of this.art.values()) kept += a.v ? a.v.length : 0;
    for (const [old, a] of this.art) {
      if (kept <= ART_KEEP && this.art.size <= 200) break;
      if (old === k) continue;
      this.art.delete(old);
      kept -= a.v ? a.v.length : 0;
    }
    return v;
  }
  async fetch(req) {
    let spec = null;
    try { spec = await req.json(); } catch { spec = null; }
    if (!spec || typeof spec !== 'object') return new Response('bad request', { status: 400 });
    try {
      const { svg, missing } = await cardSvg(spec, t => this.logo(t));
      return new Response(await svgToPng(svg, 1200), { headers: { 'content-type': 'image/png', 'x-missing': String(missing) } });
    } catch (e) {
      return new Response(String((e && e.message) || e).slice(0, 200), { status: 500 });
    }
  }
}

export class InsidersDO {
  constructor(state, env) {
    this.state = state; this.env = env; this.c = null; this.w = null; this.f = null; this.dirty = new Set();
    /* the big funds' 13Fs and Strategy's bitcoin (src/bigmoney.mjs): their own storage keys */
    this.bm = new BigMoney(state.storage, url => this.get(url, {}, 45_000));
    /* every company's filings as the SEC accepts them, and El Salvador's wallets (src/wire.mjs) */
    this.wire = new Wire(state.storage, (url, h) => this.get(url, h || {}), () => this.bm.tickers());
  }
  async load() {
    await this.bm.load();
    await this.wire.load();
    if (this.c) return;
    const [c, w, f] = await Promise.all(['congress', 'wh', 'ceo'].map(k => this.state.storage.get(k)));
    this.c = c || { rows: [], at: 0, err: '', errAt: 0 };
    /* v2 is CongressInvests: anything older is Bargo's (shown only with its
       credit, which the page no longer carries) — dropped, and read again now */
    if (this.c.v !== 2) this.c = { rows: [], at: 0, err: '', errAt: 0, v: 2 };
    /* one report had taken all but a few of the places: read the pages again */
    if (!this.c.per) { this.c.rows = perReport(this.c.rows); this.c.per = 1; this.c.at = 0; this.c.page = 0; }
    this.w = w || { rows: {}, offs: [], at: 0, seen: {}, queue: [], err: '', errAt: 0 };
    /* v2 reads every official's file properly (v1 kept only Trump's): read them all again */
    /* v3 also keeps each official's whole-year summary: read them all again */
    if (this.w.v !== 3) this.w = { rows: {}, sum: {}, offs: [], at: 0, seen: {}, queue: [], err: '', errAt: 0, v: 3 };
    this.f = f || { rows: [], i: 0, seen: {}, queue: [], err: '', errAt: 0, at: 0, pause: 0 };
    /* today's prices and each insider's latest stake, by person and ticker */
    this.f.px = this.f.px || {};
    /* stakes arrived after the first rows: read the window's filings once more
       to fill them (rows are de-duplicated by filing, so nothing posts twice) */
    if (!this.f.hold) { this.f.hold = {}; this.f.seen = {}; }
    /* v2 names the company a filing is about: rows read before it called
       Berkshire buying Lennar a Berkshire trade. Only those filings are read
       again — a row whose ticker is not its company's own */
    if (this.f.v !== 2) {
      const keep = [];
      for (const r of this.f.rows) {
        const iss = INS_ISSUERS.find(x => x.co === r.asset);
        const acc = String(r.id || '').split(':')[1] || '';
        if (iss && r.ticker && !r.ticker.startsWith(iss.t) && /^\d{10}-\d{2}-\d{6}$/.test(acc)) {
          if (!this.f.queue.some(q => q.acc === acc)) this.f.queue.unshift({ acc, date: r.filed, href: r.link, t: iss.t, tries: 0 });
        } else keep.push(r);
      }
      this.f.rows = keep;
      this.f.v = 2;
    }
  }
  async persist() {
    const keys = { congress: this.c, wh: this.w, ceo: this.f };
    for (const k of this.dirty) { try { await this.state.storage.put(k, keys[k]); } catch { /* next tick */ } }
    this.dirty.clear();
  }
  status() {
    const w = this.w, f = this.f, c = this.c;
    const whRows = Object.values(w.rows).reduce((n, r) => n + r.length, 0);
    return {
      congress: { rows: c.rows.length, at: c.at, err: c.errAt && c.errAt >= c.at ? c.err : '', page: c.page || 0 },
      whitehouse: { rows: whRows, officials: w.offs.length, read: Object.keys(w.seen).length, queue: w.queue.length, at: w.at, err: w.errAt && w.errAt >= w.at ? w.err : '' },
      ceo: { rows: f.rows.length, companies: INS_ISSUERS.length, queue: f.queue.length, at: f.at, err: f.errAt && f.errAt >= f.at ? f.err : '', paused: f.pause > Date.now() },
      ...this.bm.status(),
      wire: this.wire.status(),
    };
  }
  /* The table: each source's newest, so a year of Congress cannot crowd out
     the White House and the companies. Portfolios read everything. */
  rows() {
    const co = tidy(mergeRows(this.wire.rows(), this.f.rows.slice(0, 250)));
    return this.dress(mergeRows(mergeRows(perReport(this.c.rows, PER_REPORT_TABLE)).slice(0, 350), mergeRows(...Object.values(this.w.rows)).slice(0, 200),
      co.filter(r => r.kind === 'notice').slice(0, 150), co.filter(r => r.kind !== 'notice').slice(0, 650),
      this.bm.fundTop(), mergeRows(this.bm.trsRows()).slice(0, 90), famousTop(mergeRows(this.c.rows, ...Object.values(this.w.rows))), famousTop(co)));
  }
  dress(rows) { return withVips(withThemes(withPrices(rows, this.f.px, this.f.pxAt))); }
  /* every row held, whatever its source */
  all() { return mergeRows(this.c.rows, ...Object.values(this.w.rows), tidy(mergeRows(this.wire.rows(), this.f.rows)), this.bm.fundRows(), this.bm.trsRows()); }
  /* Everything held for one person, not only the table's newest — Pelosi's
     trades were filed in August and the table opens on this week's. */
  personRows(key) {
    return this.dress(this.all().filter(r => r.src + ':' + r.who === key).slice(0, 150));
  }
  people() {
    /* a stranger's one trade in a company not followed here is a row, not a portfolio */
    const mine = new Set(this.f.rows.map(r => r.id));
    const all = this.dress(this.all()).filter(r => r.src !== 'ceo' || r.vip || mine.has(r.id));
    const stakes = all.filter(r => r.src === 'ceo' && !mine.has(r.id) && !r.kind && r.after > 0 && !this.f.hold[r.who + '|' + r.ticker])
      .map(r => ({ who: r.who, role: r.role, t: r.ticker, shares: r.after, usd: r.afterNow || r.afterUsd, date: r.traded }));
    const ppl = peopleFrom(all, [...Object.values(this.f.hold), ...stakes, ...this.bm.holdings(this.f.px), ...this.wire.holdings(this.f.px)], this.f.px, this.w.sum || {});
    /* a fund's whole book, not the twelve largest positions it lists */
    const tot = this.bm.totals();
    for (const p of ppl) if (tot[p.key]) { p.holdUsd = tot[p.key].total; p.positions = tot[p.key].positions; }
    ppl.sort((a, b) => (b.holdUsd - a.holdUsd) || ((b.bought[1] + b.sold[1]) - (a.bought[1] + a.sold[1])));
    const cap = { congress: 400, whitehouse: 100, ceo: 300, funds: 40, treasury: 15 }, n = {};
    return ppl.filter(p => (n[p.src] = (n[p.src] || 0) + 1) <= (cap[p.src] || 100));
  }
  async fetch(req) {
    await this.load();
    let b = {};
    try { b = await req.json(); } catch { b = {}; }
    await rearm(this.state, 1000);
    if (b.op === 'diag') return new Response(JSON.stringify({ ok: true, ...(await doDiag(this.state)), ...this.status() }), { headers: { 'content-type': 'application/json' } });
    const out = b.op === 'rows' ? { ok: true, rows: this.rows(), people: this.people(), status: { ...this.status(), lag: lagsOf(this.all()) } }
      : b.op === 'person' ? { ok: true, rows: this.personRows(String(b.key || '')) }
      : b.op === 'status' ? { ok: true, ...this.status() } : { ok: true };
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async get(url, headers = {}, ms = 20_000) {
    const r = await tfetch(url, { headers: { 'user-agent': SEC_UA, ...headers } }, ms);
    if (!r.ok) { const e = new Error(r.status + ' ' + new URL(url).host); e.status = r.status; throw e; }
    return r;
  }
  /* Congress, every four hours: the feed holds a year of trades (5,374 on
     2026-10-03) in pages of 500 that are not in date order, so a sweep reads
     the pages in turn and merges each into the rows as it lands, keeping the
     last 150 days, newest filing first. The page reached is saved, so a
     restart (every deploy is one) resumes the sweep instead of starting it
     over — the feed allows 100 calls a day, and restarts were spending them.
     Until the first sweep has finished, four pages a tick. */
  async readCongress(now) {
    const c = this.c;
    const since = isoAgo(150);
    try {
      for (let n = 0; n < (c.at ? 1 : 4); n++) {
        const page = c.page || 0;
        const j = await (await this.get(CONGRESS + '&offset=' + page * 500, {}, 30_000)).json();
        c.rows = perReport(insDedupe(congressRows(j, page * 500).concat(c.rows), congressKey).filter(r => (r.filed || '') >= since))
          .sort((a, b) => (b.filed || '').localeCompare(a.filed || '') || (b.traded || '').localeCompare(a.traded || '')).slice(0, 3000);
        this.dirty.add('congress');
        if (j && j.has_more && page < 20) { c.page = page + 1; continue; }
        c.page = 0; c.at = now;
        return;
      }
    } catch (e) {
      c.err = String(e && e.message || e).slice(0, 120); c.errAt = now;
      /* a refusal waits the full four hours (the page reached is kept); anything else tries again in ten minutes */
      if (e && e.status === 429) c.wait = now + 4 * 3600_000; else c.wait = now + 10 * 60_000;
      this.dirty.add('congress');
    }
  }
  /* The move since a Congress trade: a year of daily closes per ticker (one
     Yahoo call), the close on each trade day kept, refreshed twice a day.
     Three tickers a tick, the ones in the table first. */
  async pricePass(now) {
    const f = this.f;
    f.pxAt = f.pxAt || {}; f.chartAt = f.chartAt || {};
    const want = new Map();
    for (const r of this.c.rows) {
      if (!r.ticker || !r.traded) continue;
      if (!want.has(r.ticker)) want.set(r.ticker, new Set());
      want.get(r.ticker).add(r.traded);
    }
    const due = [...want.keys()].filter(t => now - (f.chartAt[t] || 0) > 12 * 3600_000
      || [...want.get(t)].some(d => !(f.pxAt[t + '|' + d] > 0) && now - (f.chartAt[t] || 0) > 3600_000)).slice(0, 4);
    for (const t of due) {
      f.chartAt[t] = now;
      try {
        const got = closesOn(await (await this.get(chartUrl(t), { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).json(), [...want.get(t)]);
        if (got.now > 0) f.px[t] = { p: got.now, at: now };
        for (const [d, v] of Object.entries(got.on)) f.pxAt[t + '|' + d] = v;
      } catch { /* this ticker waits its turn again */ }
    }
    /* bounded: closes for trades no longer in the window fall away */
    const keys = Object.keys(f.pxAt);
    if (keys.length > 6000) for (const k of keys.slice(0, keys.length - 6000)) delete f.pxAt[k];
    /* prices ride along with the next company-state write; on their own
       they are not worth one */
  }
  async readOfficials(now) {
    const w = this.w;
    try {
      const offs = officialsFrom(await (await this.get(OC + '/public/data/officials-summary.csv')).text());
      if (offs.length) {
        w.offs = offs;
        for (const o of offs) if (w.seen[o.slug] !== o.last && !w.queue.includes(o.slug)) w.queue.push(o.slug);
        /* the biggest books first — Trump's is read on the first pass, not the thirty-third */
        const est = new Map(offs.map(o => [o.slug, o.est]));
        w.queue.sort((a, b) => (est.get(b) || 0) - (est.get(a) || 0));
        for (const slug of Object.keys(w.rows)) if (!offs.some(o => o.slug === slug)) delete w.rows[slug];
      }
      w.at = now;
    } catch (e) { w.err = String(e && e.message || e).slice(0, 120); w.errAt = now; w.at = now - 5.5 * 3600_000; }
    this.dirty.add('wh');
  }
  async readOfficial(slug, now) {
    const w = this.w;
    const off = w.offs.find(o => o.slug === slug);
    if (!off) return;
    try {
      const body = await (await this.get(OC + '/data/officials/' + slug + '.json', {}, 45_000)).text();
      /* a year, not half of one: officials file in rare batches, and Lutnick's newest is a year old */
      const { recent, sum } = officialTrades(body, { since: isoAgo(365), max: 40 });
      w.rows[slug] = recent.map((t, i) => fromCabinet(t, off, i)).filter(Boolean);
      if (!w.rows[slug].length) delete w.rows[slug];
      w.sum = w.sum || {};
      if (sum.n) w.sum['whitehouse:' + off.name] = sum; else delete w.sum['whitehouse:' + off.name];
      w.seen[slug] = off.last;
    } catch (e) { w.err = slug + ': ' + String(e && e.message || e).slice(0, 100); w.errAt = now; }
    this.dirty.add('wh');
  }
  async tickCeo(now) {
    const f = this.f;
    if (f.pause > now) return;
    try {
      const iss = INS_ISSUERS[f.i % INS_ISSUERS.length];
      f.i = (f.i + 1) % INS_ISSUERS.length;
      const ents = form4Entries(await (await this.get(form4Feed(iss.cik))).text());
      const seen = new Set(f.seen[iss.t] || []);
      const since = isoAgo(120);
      for (const e of ents) {
        if (seen.has(e.acc) || e.date < since || f.queue.some(q => q.acc === e.acc)) continue;
        f.queue.push({ acc: e.acc, date: e.date, href: e.href, t: iss.t, tries: 0 });
      }
      f.seen[iss.t] = ents.map(e => e.acc).slice(0, 40);
      /* the company's price, for what its insiders' stakes are worth now */
      const sym = yahooSym(iss);
      if (sym) {
        try {
          const p = priceFrom(await (await this.get(priceUrl(sym), { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).json());
          if (p > 0) f.px[iss.t] = { p, at: now };
        } catch { /* the last price stands */ }
      }
      const fresh = [];
      let holdChanged = false;
      for (const q of f.queue.splice(0, 20)) {
        const url = form4Text(q.href);
        if (!url) continue;
        try {
          const iq = INS_ISSUERS.find(x => x.t === q.t) || {};
          const doc = parseForm4(await (await this.get(url)).text());
          fresh.push(...fromForm4(doc, q, iq));
          /* every filing moves a stake, grants and exercises too */
          const h = holdingFrom(doc, q, iq);
          if (h && h.who) {
            const k = h.who + '|' + h.t;
            if (!f.hold[k] || (h.date || '') >= (f.hold[k].date || '')) { f.hold[k] = h; holdChanged = true; }
          }
        } catch (e) {
          if (++q.tries < 3) f.queue.push(q);
          if (e && (e.status === 403 || e.status === 429)) throw e;
        }
      }
      if (fresh.length) f.rows = mergeRows(fresh, f.rows).slice(0, 250);
      /* the company state is the biggest thing this object keeps: written
         when it learned something, else every ten minutes — not every tick */
      if (fresh.length || holdChanged || now - (f.savedAt || 0) > 600_000) { f.savedAt = now; this.dirty.add('ceo'); }
      const hk = Object.keys(f.hold);
      if (hk.length > 600) {
        hk.sort((a, b) => (f.hold[a].date || '').localeCompare(f.hold[b].date || ''));
        for (const k of hk.slice(0, hk.length - 600)) delete f.hold[k];
      }
      if (f.queue.length > 400) f.queue = f.queue.slice(-400);
      f.at = now;
    } catch (e) {
      f.err = String(e && e.message || e).slice(0, 120); f.errAt = now;
      /* the SEC refusing (403) or slowing us (429): ten quiet minutes */
      if (e && (e.status === 403 || e.status === 429)) f.pause = now + 10 * 60_000;
      this.dirty.add('ceo');
    }
  }
  /* Two halves on alternate ticks, each every three minutes: one invocation may
     make fifty requests and either half can use most of them. The clock says
     whose turn it is, because this object is put to sleep in between. */
  async alarm() {
    await this.load();
    const now = Date.now();
    if (Math.floor(now / INS_HALF_MS) % 2) {
      if (!(this.f.pause > now)) {
        try { await this.wire.tick(now); }
        catch (e) { if (e && (e.status === 403 || e.status === 429)) { this.f.pause = now + 10 * 60_000; this.dirty.add('ceo'); await this.persist(); } }
      }
    } else await this.tickMain(now);
    await this.state.storage.setAlarm((Math.floor(Date.now() / INS_HALF_MS) + 1) * INS_HALF_MS + 500);
  }
  async tickMain(now) {
    /* every source moves on every tick — the White House used to wait for a
       Congress sweep to finish, and a deploy mid-sweep made it wait again */
    try { if (now >= (this.c.wait || 0) && (now - this.c.at > 4 * 3600_000 || this.c.page)) await this.readCongress(now); } catch { /* kept in c.err */ }
    try {
      if (now - this.w.at > 6 * 3600_000) await this.readOfficials(now);
      /* three officials a tick: the first pass reads forty files, most of them small */
      for (let n = 0; n < 3 && this.w.queue.length; n++) await this.readOfficial(this.w.queue.shift(), now);
    } catch { /* kept in w.err */ }
    await this.tickCeo(now);
    /* the SEC side is paused together: a refusal on one is a refusal on all.
       Treasury or funds, never both in one tick: a tick already makes ~34 of
       the 50 outbound requests an invocation may make, and a 13F is six. */
    if (!(this.f.pause > now)) {
      /* they take turns to go first, so nine companies' old filings do not hold up the funds */
      const two = [() => this.bm.tickTreasury(now), () => this.bm.tickFunds(now)];
      if (Math.floor(now / INS_TICK_MS) % 2) two.reverse();
      try { if (!(await two[0]())) await two[1](); }
      catch (e) { if (e && (e.status === 403 || e.status === 429)) { this.f.pause = now + 10 * 60_000; this.dirty.add('ceo'); } }
    }
    /* the coins companies and countries hold, at today's price: hourly */
    for (const sym of ['BTC-USD', 'ETH-USD', 'SOL-USD']) if (now - ((this.f.px[sym] || {}).at || 0) > 3600_000) {
      try {
        const p = priceFrom(await (await this.get(priceUrl(sym), { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).json());
        if (p > 0) this.f.px[sym] = { p, at: now };
      } catch { /* the last price stands */ }
    }
    try { await this.pricePass(now); } catch { /* prices wait a tick */ }
    await this.persist();
  }
}

/* The bot's list and the mass DM (src/audience.mjs). One object; its alarm
   paces a send at Telegram's rate, whether or not the console is open. */
export class AudienceDO {
  constructor(state, env) { this.state = state; this.env = env; this.a = new Audience(state.storage); }
  async fetch(req) {
    let b = {};
    /* a picture for a message comes as it is, not as JSON */
    if ((req.headers.get('content-type') || '') === 'application/octet-stream') b = { op: 'media.put', name: new URL(req.url).searchParams.get('name') || '', bytes: new Uint8Array(await req.arrayBuffer()) };
    else try { b = await req.json(); } catch { b = {}; }
    if (b.op === 'media.get') {
      const f = await this.a.getMedia(String(b.id || ''));
      return f ? new Response(f.bytes, { headers: { 'content-type': f.type } }) : new Response('', { status: 404 });
    }
    if (b.op === 'preview') return new Response(JSON.stringify(await previewTo(this.a, this.env, b.id, b.m, { groups: !!b.groups })), { headers: { 'content-type': 'application/json' } });
    /* Buy wars' daily posts: a request of this object has fifty calls of its
       own, where the cron's are spoken for. One at a time. */
    if (b.op === 'wars') {
      if (this.warring) return new Response('{"ok":true,"busy":true}', { headers: { 'content-type': 'application/json' } });
      this.warring = true;
      let r;
      try {
        const env = { ...this.env, IMG_SECRET: await imgSecret(this.env) }, arena = arenaClient(this.env);
        r = await warsTick(env, makeStore(this.env), { arena });
        /* Tap wars and offers in the calls that are left, never beside a batch of the daily post */
        if (!(r.sent > 0 || r.failed > 0)) r = { wars: r, ...(await postsTick(env, makeStore(this.env), arena, { evm: evmClient(this.env), sol: solClient(this.env) })) };
      }
      catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 160) }; console.log(JSON.stringify({ ev: 'wars-error', error: r.error })); }
      finally { this.warring = false; }
      return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
    }
    const out = await audienceOp(this.a, b);
    /* a send or a fan-out just queued: wake the alarm that paces it */
    if (out.wake) {
      if (out.ok && (b.op === 'start' || b.op === 'takeback')) await this.state.storage.setAlarm(Date.now() + out.wake);
      else if (out.ok) await rearm(this.state, out.wake);
      delete out.wake;
    } else if ((out.job && out.job.status === 'sending') || (out.hist || []).some(h => h.back && h.back.left.length)) await rearm(this.state);   // a send whose alarm was lost goes on when the console looks at it
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    if (!this.env.TG_BOT_TOKEN) return;
    const r = await audienceTick(this.a, this.env, makeStore(this.env));
    if (r.job && r.job.status !== 'sending') console.log(JSON.stringify({ ev: 'dm-done', to: r.job.to || 'people', status: r.job.status, sent: r.job.sent, gone: r.job.gone, failed: r.job.failed, why: r.job.why || '' }));
    /* Telegram names its own pause when it wants one */
    if (r.more) await this.state.storage.setAlarm(Date.now() + Math.max(TICK_MS, r.wait || 0));
  }
}

function audienceClient(env) {
  if (!env.AUDIENCE) return null;
  const stub = () => env.AUDIENCE.get(env.AUDIENCE.idFromName('audience'));
  return async (op, body = {}, raw = null) => {
    const r = await (raw
      ? stub().fetch('https://audience/?name=' + encodeURIComponent(body.name || ''), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: raw })
      : stub().fetch('https://audience/?op=' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...body }) }));
    return op === 'media.get' ? r : r.json();
  };
}

function evmClient(env) {
  if (!env.EVM) return null;
  return async (chain, op, body = {}) => {
    const stub = env.EVM.get(env.EVM.idFromName(chain));
    const r = await stub.fetch('https://evm/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, chain, ...body }),
    });
    return r.json();
  };
}

function solClient(env) {
  if (!env.SOL) return null;
  const stub = () => env.SOL.get(env.SOL.idFromName('solana'));
  return async (op, body = {}) => {
    const r = await stub().fetch('https://sol/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...body }),
    });
    return r.json();
  };
}

function insidersClient(env) {
  if (!env.INSIDERS) return null;
  const stub = () => env.INSIDERS.get(env.INSIDERS.idFromName('insiders'));
  return async (op, body = {}) => {
    const r = await stub().fetch('https://insiders/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...body }),
    });
    return r.json();
  };
}

function guardClient(env) {
  if (!env.GUARD) return null;
  return async (chatId, op, body = {}) => {
    const stub = env.GUARD.get(env.GUARD.idFromName(String(chatId)));
    const r = await stub.fetch('https://guard/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, chatId, ...body }),
    });
    return r.json();
  };
}

export class TapArena {
  constructor(state) { this.state = state; this.arena = null; this.dirty = false; this.tapped = false; }
  async load() {
    if (this.arena) return;
    const saved = await this.state.storage.get(['arena', 'players']);
    this.arena = Arena.from(saved.get('arena') || null, saved.get('players') || null);
  }
  async fetch(req) {
    await this.load();
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const now = Date.now();
    /* its share of the day is spent: nothing more is counted until 00:00 UTC,
       and the answer says so, so that the site stops asking (src/tapgate.mjs) */
    const rest = restUntil(this.__busy, now);
    if (rest && body.op === 'tap') return Response.json({ ok: false, error: 'Tap wars is paused until 00:00 UTC. Your taps so far are kept.', rest });
    const out = arenaOp(this.arena, body.op, body, now);
    if (rest && out) out.rest = rest;
    if (body.op === 'tap' || body.op === 'sweep') this.tapped = true;
    /* state() records slot flips, so every op can dirty the arena */
    this.dirty = true;
    if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(now + 5000);
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    if (this.dirty && this.arena) {
      this.dirty = false;
      await this.state.storage.put(this.tapped ? { arena: this.arena.toJSON(), players: this.arena.players } : { arena: this.arena.toJSON() });
      this.tapped = false;
    }
  }
}

/* Callers (src/callers.mjs): one watcher for pump.fun's callout feeds. Its
   alarm is the heartbeat — one pollOnce every 20 seconds — so the map and
   the bot read a book that is already warm, and pump.fun is asked each
   thing once however many people are looking. Any request (the cron's
   `tick` every five minutes) restarts the alarm if a deploy lost it. The
   book is saved every two minutes: one storage write, not one per call. */
/* A minute, not thirty seconds (2026-10-17, the shared DO allowance ran out):
   the ranked feed is read once a minute anyway; records and KOLs warm at half
   the pace. */
const CALLERS_TICK_MS = 60_000;
export class CallersDO {
  /* savedAt starts at zero, so a fresh instance saves after its first tick.
     Measured 2026-10-11: the runtime recycles this object between alarms, and
     with the first save two minutes in, no instance ever saved — Top callers
     sat at 15 records for days and the KOL board never passed its first two. */
  constructor(state, env) { this.state = state; this.env = env; this.book = null; this.kols = null; this.savedAt = 0; }
  async load() {
    if (this.book) return;
    this.book = CallerBook.from(await this.state.storage.get('book'));
    /* the KOL board (src/kols.mjs) under its own key, so neither save carries the other */
    this.kols = KolBook.from(await this.state.storage.get('kols'));
  }
  async fetch(req) {
    await this.load();
    let b = {};
    try { b = await req.json(); } catch { b = {}; }
    const now = Date.now();
    await rearm(this.state, 1000);
    if (b.op === 'diag') {
      return new Response(JSON.stringify({ ok: true, ...(await doDiag(this.state)), ...this.book.status(now) }), { headers: { 'content-type': 'application/json' } });
    }
    const win = CALL_WINDOWS[b.window] ? b.window : 'weekly';
    let out;
    switch (b.op) {
      case 'board': out = { ok: true, window: win, rows: this.book.board(win, now), status: this.book.status(now) }; break;
      case 'live': out = { ok: true, rows: this.book.live(now, Math.min(200, Math.max(1, +b.limit || 150))), status: this.book.status(now),
        /* whom pump.fun's ranked feed puts at the top, against the KOLs it pays */
        promo: this.book.promotion(paidWallets(this.kols), now) }; break;
      case 'status': out = { ok: true, ...this.book.status(now), kols: this.kols.status(now) }; break;
      /* the last PnL board read, for the Traders tab while pump.fun refuses servers */
      case 'traders': out = { ok: true, ...this.book.tradersBoard(['daily', 'weekly', 'monthly'].includes(b.period) ? b.period : 'weekly') }; break;
      /* one account on pump.fun's trading boards, and what it takes to be on them */
      case 'boards': out = { ok: true, board: tradingMap(this.book).get(b.wallet) || null, cuts: this.book.boardCuts() }; break;
      case 'kols': {
        const period = KOL_PERIODS[b.period] !== undefined ? b.period : 'all';
        out = { ok: true, period, ...this.kols.board(period, tradingMap(this.book)), tradeCuts: this.book.boardCuts(), status: this.kols.status(now) };
        break;
      }
      default: out = { ok: true };
    }
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  }
  async alarm() {
    await this.load();
    const now = Date.now();
    try { await pollOnce(this.book, now); }
    catch (e) { this.book.polls.lastError = String(e && e.message || e).slice(0, 120); }
    try { await pollKols(this.kols, now, callersHttp()); }
    catch (e) { this.kols.polls.lastError = String(e && e.message || e).slice(0, 120); }
    try { await this.sendAlerts(now); } catch { /* the next tick tries the next calls */ }
    if (now - this.savedAt > 120_000) {
      this.savedAt = now;
      /* a failed save names itself in /api/health/do instead of vanishing */
      try { await this.state.storage.put('book', this.book.toJSON(now)); }
      catch (e) { this.book.polls.lastError = 'save: ' + String(e && e.message || e).slice(0, 100); }
      try { await this.state.storage.put('kols', this.kols.toJSON()); }
      catch (e) { this.kols.polls.lastError = 'save: ' + String(e && e.message || e).slice(0, 100); }
    }
    await this.state.storage.setAlarm(Date.now() + CALLERS_TICK_MS);
  }
  /* New calls from the week's top callers, to whoever asked for them, through
     the audience's paced queue — the same one the wallet tracker uses. */
  async sendAlerts(now) {
    const list = this.book.alerts(now);
    if (!list.length || !this.env.TG_BOT_TOKEN) return;
    const aud = audienceClient(this.env);
    if (!aud) return;
    const fans = ((await aud('callFans')) || {}).list || [];
    if (!fans.length) return;
    for (const a of list) {
      const { html, buttons } = formatCallAlert(this.env, a.call, a.caller);
      await aud('fanout', { uids: fans, html, buttons });
    }
  }
}

function callersClient(env) {
  if (!env.CALLERS) return null;
  const stub = () => env.CALLERS.get(env.CALLERS.idFromName('callers'));
  return async (op, body = {}) => {
    const r = await stub().fetch('https://callers/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...body }),
    });
    return r.json();
  };
}

/* The API talks to the arena through one async call, the same one the Node
   dev server answers from memory. Without the binding (a deploy that has not
   run the migration) the routes say so instead of throwing. */
function arenaClient(env) {
  if (!env.ARENA) return null;
  const stub = env.ARENA.get(env.ARENA.idFromName('arena'));
  return async (op, body = {}) => {
    const r = await stub.fetch('https://arena/?op=' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...body }),
    });
    return r.json();
  };
}

/* Per-isolate memory. Cloudflare recycles isolates freely, so this is a cache,
   never the source of truth — KV holds anything that must survive. */
let HIST = null;
let histDirtyAt = 0;
/* Fifteen minutes, not five: history was saved by the cron every tick and by
   every isolate every five minutes, ~600+ of the free plan's 1,000 KV writes
   a day on its own — the same budget a paid boost is recorded from. A lost
   quarter of an hour only dulls the colours. */
const HIST_SAVE_EVERY = 15 * 60 * 1000;

/* The bot's keys and the ones money buys live in the StoreDO (src/dostore.mjs),
   out of reach of the free plan's 1,000 KV writes a day; the rest stay in KV.
   Reads of those keys are kept per isolate for 30 s. */
export { StoreDO };
const STORE_MEM = new Map(), STORE_DOWN = { at: 0, err: '' };
function storeCall(env) {
  return async body => {
    const r = await env.STORE.get(env.STORE.idFromName('store')).fetch('https://store/?op=' + body.op, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('store ' + r.status + ': ' + (await r.text().catch(() => '')).slice(0, 120));
    return r.json();
  };
}
function makeStore(env) {
  const base = kvStore(env);
  return env.STORE ? objectStore(base, storeCall(env), { mem: STORE_MEM, down: STORE_DOWN }) : base;
}
let GATE = null;

function kvStore(env) {
  const kv = env.BUBBLE_KV;
  return {
    /* No binding means boosts cannot be persisted, so the API refuses to sell
       one rather than taking money it cannot honour. */
    available: !!kv,
    async get(key) {
      if (!kv) return null;
      return await kv.get(key, 'json');
    },
    async put(key, value, opts = {}) {
      if (!kv) return;
      const o = {};
      if (opts.ttlSec) o.expirationTtl = Math.max(60, opts.ttlSec);
      await kv.put(key, JSON.stringify(value), o);
    },
  };
}

async function loadHist(env) {
  if (HIST) return HIST;
  HIST = new Map();
  try {
    const kv = env.BUBBLE_KV;
    if (kv) {
      const saved = await kv.get('hist', 'json');
      if (saved) { HIST = histFromJSON(saved); pruneHistory(HIST); }
    }
  } catch { /* history is an optimisation; losing it only dulls the colours */ }
  return HIST;
}

async function saveHist(env) {
  try {
    const kv = env.BUBBLE_KV;
    if (!kv || !HIST) return;
    pruneHistory(HIST);
    await kv.put('hist', JSON.stringify(histToJSON(HIST)));
    histDirtyAt = Date.now();
  } catch { /* non-fatal */ }
}

/* Edge-cached image proxy. Token art is immutable, so one fetch per image per
   colo serves everybody after that. */
function imageFetcher(execCtx) {
  const keyOf = target => new Request(artKey(target), { method: 'GET' });

  /* **A cached failure is worse than no cache.** `cacheEverything` caches by
     status as well as by body, so one 429 from a rate-limited IPFS gateway
     was stored under the image's URL and served back for the whole week-long
     TTL — before any fallback could run, because the hit returns first. That
     is why $JEANPHIL wore a letter avatar on the map for days while its art
     sat one gateway away and answered in 300ms. Only an actual image is a
     cache hit. */
  const look = async target => {
    const hit = await caches.default.match(keyOf(target));
    return hit && hit.ok && /^image\//i.test(hit.headers.get('content-type') || '') ? hit : null;
  };

  /* A rate-limited IPFS gateway is not a missing image — the same CID is on
     every other gateway. Without this the proxy passed the 429 straight
     through and the token wore a letter avatar on the map, which is what
     $JEANPHIL and $Replicate were doing while their art sat one host away.
     Tried in order, fastest known first, and only on failure. `spend` is
     the caller's count of outside calls still allowed (src/artpack.mjs). */
  const get = async (target, ttl, spend = null) => {
    let upstream = null, why = '';
    for (const [n, { href, small }] of artSources(target).entries()) {
      if (n && spend && !spend()) break;
      try {
        const r = await tfetch(href, {
          headers: { 'user-agent': 'pumpbubble.fun/1.0', ...(small ? { accept: 'image/webp,image/*' } : {}) },
          /* by status, so a 429 or a 502 is never what the edge remembers */
          cf: { cacheTtlByStatus: { '200-299': ttl, '300-399': 0, '400-599': 0 } },
        }, small ? 4000 : 8000);
        if (small) smallSaid(r.status);
        if (r.ok && /^image\//i.test(r.headers.get('content-type') || '')) { upstream = r; break; }
        why += ' ' + r.status;
        r.letGo?.();
      } catch { why += ' none'; if (small) smallSaid(0); }
    }
    /* what each host said, so a refusal names itself */
    if (!upstream) return new Response('upstream unreachable', { status: 502, headers: { 'x-pb-why': why.trim() } });

    const type = upstream.headers.get('content-type') || 'image/png';

    const res = new Response(upstream.body, {
      status: 200,
      headers: {
        'content-type': type,
        'cache-control': `public, max-age=${ttl}, immutable`,
        'access-control-allow-origin': '*',
        'x-pb-cache': 'miss',
      },
    });
    execCtx.waitUntil(caches.default.put(keyOf(target), res.clone()));
    return res;
  };
  return Object.assign(async (target, ttl) => await look(target) || get(target, ttl), { look, get });
}

/* The image proxy needs a signing secret that every isolate agrees on. If none
   was configured, images vanish entirely and nothing says why — which is a poor
   trade for a value nobody has to choose. Generate one, keep it in KV, and let
   every isolate load the same one. A configured IMG_SECRET always wins. */
let SECRET = null;

async function imgSecret(env) {
  if (env.IMG_SECRET) return env.IMG_SECRET;
  if (SECRET) return SECRET;
  const kv = env.BUBBLE_KV;
  if (!kv) return 'unconfigured-image-secret';
  try {
    SECRET = await kv.get('img_secret');
    if (!SECRET) {
      SECRET = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '');
      await kv.put('img_secret', SECRET);
    }
  } catch {
    SECRET = SECRET || 'unconfigured-image-secret';
  }
  return SECRET;
}

async function makeCtx(env, execCtx) {
  /* env is a frozen binding object, so hand the API a copy carrying the
     resolved secret rather than trying to write back onto it */
  env = { ...env, IMG_SECRET: await imgSecret(env) };
  const store = makeStore(env);
  return {
    env,
    store,
    gate: GATE ||= tapGate({ notes: edgeNotes(caches.default) }),
    copies: edgeCopies(caches.default),
    notes: edgeNotes(caches.default),
    hist: await loadHist(env),
    arena: arenaClient(env),
    guard: guardClient(env),
    evm: evmClient(env),
    sol: solClient(env),
    insiders: insidersClient(env),
    audience: withCopy(audienceClient(env), store),
    callers: callersClient(env),
    busy: () => doBusy(env),
    launch: launchClient(env),
    tgpoll: env.TGPOLL ? async (op = 'status') => (await env.TGPOLL.get(env.TGPOLL.idFromName('tg')).fetch('https://tgpoll/' + op)).json() : null,
    liq: env.LIQ ? async (op, q = '') => (await env.LIQ.get(env.LIQ.idFromName('liq')).fetch('https://liq/' + op + q)).json() : null,
    desk: env.DESK ? async (op, v = '') => (await env.DESK.get(env.DESK.idFromName('desk')).fetch('https://desk/' + op + (v ? '?v=' + v : ''))).json() : null,
    computeSites: env.COMPUTE ? async () => (await env.COMPUTE.get(env.COMPUTE.idFromName('compute')).fetch('https://compute/sites')).json() : null,
    fetchImage: imageFetcher(execCtx),
    /* lets counting flush after the response is sent, off the critical path */
    waitUntil: p => execCtx.waitUntil(p),
    onSnapshot() {
      /* Persist history occasionally — at most every fifteen minutes per isolate. */
      if (Date.now() - histDirtyAt > HIST_SAVE_EVERY) {
        histDirtyAt = Date.now();
        execCtx.waitUntil(saveHist(env));
      }
    },
  };
}

/* The Launch Kit's files and records (src/launch.mjs): images and metadata
   JSON by content id, and every token launched through it. One object,
   SQLite-backed; no alarm — it only answers. */
export class LaunchDO {
  constructor(state) { this.state = state; this.book = new LaunchBook(state.storage); }
  async fetch(req) {
    let b = {};
    try { b = await req.json(); } catch { /* below */ }
    return Response.json(await launchOp(this.book, b));
  }
}
function launchClient(env) {
  if (!env.LAUNCH) return null;
  const stub = () => env.LAUNCH.get(env.LAUNCH.idFromName('launch'));
  return async (op, body = {}) => (await stub().fetch('https://launch/?op=' + op, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...body }) })).json();
}

/* Akash's GPU providers for /compute-map (src/computemap.mjs). Their list is
   a 3.8 MB answer: parsing it needs the CPU a Durable Object has and a
   Worker request does not. Read on request, at most every 30 minutes, kept
   in memory and storage; no alarm, so it costs nothing while nobody looks.
   A failed read serves the last good copy with the error attached. */
export class ComputeDO {
  constructor(state, env) { this.state = state; this.env = env; this.mem = null; this.inflight = null; this.fail = null; this.power = new PowerKeeper(state.storage); }
  async fetch(request) {
    const now = Date.now();
    /* power prices refresh themselves (src/powerlive.mjs): the stored read is
       answered at once and whatever is due runs after the response */
    const power = await this.power.current(now).catch(() => null);
    if (this.power.pending && this.state.waitUntil) this.state.waitUntil(this.power.pending);
    /* the cron's nudge: the refresh only, never the 3.8 MB provider list */
    if (request && new URL(request.url).pathname === '/power') {
      return Response.json({ ok: true, indAt: (power && power.ind && power.ind.readAt) || null,
        zones: Object.keys((power && power.da && power.da.zones) || {}).length });
    }
    const res = await this.sites(now);
    return Response.json({ ...res, power });
  }
  async sites(now) {
    if (!this.mem) { try { this.mem = (await this.state.storage.get('sites')) || null; } catch { /* none yet */ } }
    /* a copy from before the market data existed is re-read, not served */
    if (this.mem && now - this.mem.at < SITES_TTL && this.mem.market) return this.mem;
    /* a failed read waits two minutes before the next try, or every page
       view would start another 25-second read of a refusing upstream */
    if (this.fail && now - this.fail.at < 120_000) return { ...(this.mem || { at: 0, sites: [] }), error: this.fail.error };
    if (!this.inflight) {
      this.inflight = readAkashSites(fetch, now)
        .then(async v => { this.mem = v; this.fail = null; try { await this.state.storage.put('sites', v); } catch { /* next read */ } return v; })
        .catch(e => { this.fail = { at: Date.now(), error: String((e && e.message) || e).slice(0, 160) }; return { ...(this.mem || { at: 0, sites: [] }), error: this.fail.error }; })
        .finally(() => { this.inflight = null; });
    }
    return this.inflight;
  }
}

/* The liquidation map (src/liqmap.mjs): Hyperliquid's leaderboard once a
   day, then forty accounts' positions a tick. Every 90 seconds while someone
   has looked in the last three hours — a full pass over 1,200 accounts is 45
   minutes — and every ten minutes otherwise, so the map is never cold and
   costs little while nobody is on it. */
const LIQ_BUSY = 90_000, LIQ_IDLE = 300_000, LIQ_SEEN = 3 * 3600e3;
export class LiqDO {
  constructor(state, env) { this.state = state; this.env = env; this.book = new LiqBook(state.storage); this.seenAt = 0; this.running = null; }
  async next() {
    if (!this.seenAt) { try { this.seenAt = (await this.state.storage.get('seenAt')) || 0; } catch { /* none */ } }
    const ms = Date.now() - this.seenAt < LIQ_SEEN ? LIQ_BUSY : LIQ_IDLE;
    try { await this.state.storage.setAlarm(Date.now() + ms); } catch { /* reported by diag */ }
  }
  async alarm() {
    if (!this.running) this.running = this.book.tick(Date.now(), fetch).finally(() => { this.running = null; });
    await this.running;
    await this.next();
  }
  async fetch(request) {
    const url = new URL(request.url);
    await this.book.load();
    const op = url.pathname.slice(1);
    if (op === 'tick') { await rearm(this.state, 1000); return Response.json({ ok: true, ...this.book.status() }); }
    if (op === 'diag') return Response.json({ ...(await doDiag(this.state)), ...this.book.status(), seenAt: this.seenAt || null });
    /* a view: someone is looking, so the clock speeds up */
    const now = Date.now();
    if (now - this.seenAt > 600_000) { this.seenAt = now; try { await this.state.storage.put('seenAt', now); } catch { /* next view */ } }
    const r = await rearm(this.state, 1000);
    /* idle pace while someone looks: pull the alarm in */
    if (r.at && r.at - now > LIQ_BUSY + 5000) { try { await this.state.storage.setAlarm(now + 2000); } catch { /* diag */ } }
    if (op === 'best') return Response.json(this.book.best(now));
    const coin = url.searchParams.get('coin') || 'BTC';
    return Response.json(this.book.view(liqCoinOk(coin) ? coin : 'BTC', now));
  }
}

/* The Research tab's reader (src/desk.mjs): a job or two every ten minutes,
   every two while the month's startup filings are still being read in. A view
   answers from what is stored and refreshes behind the answer. */
export class DeskDO {
  constructor(state, env) { this.state = state; this.env = env; this.desk = new Desk(state.storage); this.running = null; }
  async alarm() {
    if (!this.running) this.running = this.desk.tick(Date.now(), fetch).finally(() => { this.running = null; });
    try { await this.running; } catch { /* each job keeps its own error */ }
    try { await this.state.storage.setAlarm(Date.now() + this.desk.next()); } catch { /* reported by diag; the cron re-arms */ }
  }
  async fetch(request) {
    const url = new URL(request.url), op = url.pathname.slice(1);
    await this.desk.load();
    const r = await rearm(this.state, 1000);
    if (op === 'tick') return Response.json({ ok: true, ...r });
    if (op === 'diag') return Response.json({ ...(await doDiag(this.state)), jobs: this.desk.status() });
    const v = url.searchParams.get('v') || '';
    if (!DESK_VIEWS.includes(v)) return Response.json({ error: 'no such view' }, { status: 404 });
    const out = await this.desk.view(v, Date.now(), fetch);
    const open = Object.values(this.desk.busy);
    if (open.length && this.state.waitUntil) this.state.waitUntil(Promise.allSettled(open));
    return Response.json(out);
  }
}

/* Every object class is metered (src/dometer.mjs): the free plan's 13,000
   GB-s a day is shared by all of them, and on 2026-10-17 it ran out before
   18:00 UTC with nothing to say which object spent it. */
/* The bot's updates, polled (src/tgpoll.mjs): one getUpdates per alarm takes
   every update since the last, and each goes through the same /tg/webhook
   route a delivery would — handle() called in-process, so no Worker
   invocation is spent on any of them. */
export class TgPollDO {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.off = null; this.savedOff = 0; this.savedAt = 0; this.movedAt = 0; this.errs = 0;
    this.stat = { polls: 0, updates: 0, failed: 0, okAt: 0, err: '', errAt: 0 };
  }
  on() { return tgPolling(this.env) && !!this.env.TG_BOT_TOKEN; }
  async load() { if (this.off === null) { this.off = (await this.state.storage.get('off')) || 0; this.savedOff = this.off; } }
  async fetch(req) {
    await this.load();
    const op = new URL(req.url).pathname.slice(1);
    if (op === 'diag') return Response.json({ ok: true, ...(await doDiag(this.state)), ...this.stat, offset: this.off });
    if (this.on()) await rearm(this.state, 500);
    return Response.json({ ok: true, on: this.on(), ...this.stat, offset: this.off,
      lastReadS: this.stat.okAt ? Math.round((Date.now() - this.stat.okAt) / 1000) : null });
  }
  async alarm() {
    await this.load();
    if (!this.on()) return;
    const pend = this.pend || (this.pend = []);
    let delay = nextDelay(Date.now(), this.movedAt);
    try {
      /* the context is built on the first update and kept: an empty poll —
         most of them — touches nothing but Telegram */
      let ctx = this.ctx, secret = this.secret;
      const r = await pollUpdates({
        call: (m, b) => tgCall(this.env, m, b),
        offset: this.off,
        log: o => console.log(JSON.stringify(o)),
        onUpdate: async u => {
          if (!ctx) {
            ctx = this.ctx = await makeCtx(this.env, { waitUntil: p => { pend.push(Promise.resolve(p).catch(() => null)); } });
            secret = this.secret = await tgSecret(ctx.env);
          }
          await handle(new Request('https://pumpbubble.fun/tg/webhook', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
            body: JSON.stringify(u),
          }), ctx);
          /* the route hands its work to waitUntil: finish it before the next update */
          while (pend.length) await pend.shift();
        },
      });
      this.off = r.next;
      this.stat.polls++; this.stat.okAt = Date.now(); this.stat.updates += r.handled; this.stat.failed += r.failed;
      this.errs = 0;
      if (r.got) { this.movedAt = Date.now(); delay = nextDelay(Date.now(), this.movedAt); }
      if (this.off !== this.savedOff && Date.now() - this.savedAt > 60_000) {
        this.savedAt = Date.now(); this.savedOff = this.off;
        await this.state.storage.put('off', this.off);
      }
    } catch (e) {
      this.stat.err = String(e && e.message || e).slice(0, 200); this.stat.errAt = Date.now();
      console.log(JSON.stringify({ ev: 'tg-poll-error', err: this.stat.err }));
      /* a webhook still set makes getUpdates answer 409: take it off */
      if (e && e.code === 409) { try { await tgCall(this.env, 'deleteWebhook', { drop_pending_updates: false }); } catch {} }
      this.errs++;
      delay = Math.min(60_000, 5_000 * this.errs);
    }
    await Promise.allSettled(pend.splice(0));
    await this.state.storage.setAlarm(Date.now() + delay);
  }
}

for (const C of [GroupGuard, EvmWatch, SolWatch, CardDO, InsidersDO, AudienceDO, TapArena, CallersDO, StoreDO, ComputeDO, LaunchDO, LiqDO, TgPollDO, DeskDO]) meterClass(C);

async function doBusy(env) {
  const list = [['sol', env.SOL, 'solana'], ['callers', env.CALLERS, 'callers'], ['insiders', env.INSIDERS, 'insiders'],
    ['store', env.STORE, 'store'], ['cards', env.CARDS, 'cards'], ['share', env.CARDS, 'share'], ['audience', env.AUDIENCE, 'audience'], ['arena', env.ARENA, 'arena'],
    ['compute', env.COMPUTE, 'compute'], ['launch', env.LAUNCH, 'launch'], ['liq', env.LIQ, 'liq'], ['desk', env.DESK, 'desk'], ['evmBase', env.EVM, 'base'], ['evmEthereum', env.EVM, 'ethereum'], ['evmRobinhood', env.EVM, 'robinhood']];
  const out = {};
  await Promise.all(list.map(async ([k, ns, name]) => {
    if (!ns) return;
    try {
      const r = await ns.get(ns.idFromName(name)).fetch('https://meter/__busy');
      out[k] = r.ok ? await r.json() : { error: 'status ' + r.status };
    } catch (e) { out[k] = { error: String((e && e.message) || e).slice(0, 100) }; }
  }));
  return out;
}

export default {
  async fetch(request, env, execCtx) {
    /* one address for a page: http would be a second copy of it */
    const here = new URL(request.url);
    if (here.protocol === 'http:' && /(^|\.)pumpbubble\.fun$/.test(here.hostname)) {
      here.protocol = 'https:';
      return Response.redirect(here.href, 301);
    }
    const ctx = await makeCtx(env, execCtx);

    const res = await handle(request, ctx);
    if (res) return res;

    /* Not an API route → static assets. */
    if (!env.ASSETS) return new Response('not found', { status: 404 });

    /* /embed serves the same page, with headers that permit framing.
       The site-wide policy is frame-ancestors 'none' and X-Frame-Options DENY,
       which is right for a page showing a payment address and wrong for the one
       route whose entire purpose is to be put in somebody else's iframe. The
       exception is scoped to this path only, and set here rather than in
       _headers because the worker runs first and this must not depend on which
       rule the asset layer decides wins. */
    const p = new URL(request.url).pathname.replace(/\/+$/, '');

    /* /market is rendered on the server: the coin table, the summary line and
       the structured data are injected into the static shell before it is sent.
       A crawler that runs no JavaScript still gets the whole market as text,
       which is the entire point of the page. */
    if (p === '/market' || p === '/board') {
      /* Ask the asset layer for '/market', not '/market.html'. An explicit
         .html request is normalised into a 307 back to the extensionless path —
         which now re-enters the worker, because run_worker_first names /market,
         and loops. Same trap as /embed, where fetching '/index.html' redirected
         to '/'. env.ASSETS.fetch bypasses the worker, so this resolves to the
         file without recursing. */
      const shell = new URL(request.url);
      shell.pathname = p;
      shell.search = '';
      const res = await env.ASSETS.fetch(new Request(shell, { headers: request.headers }));
      if (!res.ok) return res;
      try {
        const html = await res.text();
        const api = p === '/board' ? '/api/board' : '/api/market';
        const data = await handle(new Request('https://pumpbubble.fun' + api), ctx);
        const j = data ? await data.json() : null;
        const body = j?.ok
          ? html
              .replace('</head>', () => gaTag() + '</head>')
              .replace('<!--MARKET_SUMMARY-->', j.summary)
              .replace('<!--MARKET_TABLE-->', j.table)
              .replace('<!--MARKET_JSONLD-->', j.jsonld || '')
              .replace('<!--BOARD_SUMMARY-->', j.summary)
              .replace('<!--BOARD_TABLE-->', j.table)
              .replace('<!--BOARD_JSONLD-->', j.jsonld || '')
              .replace(/<!--UPDATED-->/g, new Date(j.ts).toISOString())
          : html;
        return new Response(body, {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            /* the numbers age, the page does not need to be re-rendered per hit */
            'cache-control': 'public, max-age=60, s-maxage=60',
          },
        });
      } catch {
        return res;   // fall back to the shell rather than an error page
      }
    }

    if (p === '/embed') {
      /* Ask for '/', not '/index.html'. Workers Assets normalises an explicit
         index.html into a 307 back to the directory root — which lands on the
         main page, and that page is served frame-ancestors 'none'. The embed
         then refuses to frame with headers that look correct in isolation. */
      const page = new URL(request.url);
      page.pathname = '/';
      const res = await env.ASSETS.fetch(new Request(page, request));
      const h = new Headers(res.headers);
      h.delete('x-frame-options');
      h.set('content-security-policy',
        "default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; " +
        "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors *");
      /* an embed is a widget, not a document to be indexed on its own */
      h.set('x-robots-tag', 'noindex');
      h.set('cache-control', 'public, max-age=0, must-revalidate');
      return new Response(res.body, { status: res.status, headers: h });
    }

    /* /swap is Jupiter's widget (public/swap.html), and it is the one page
       that loads code from somebody else: the plugin and its CSS from
       plugin.jup.ag, Inter from Google Fonts, quotes and wallets over any
       https/wss host, token art from anywhere. So it gets its own policy, set
       here like /embed's so nothing depends on how _headers rules merge — and
       the map's strict one is untouched. It renders no token string except
       through esc(), and nothing of ours on it moves money. Popups stay
       allowed for wallets that sign in a window of their own. */
    if (p === '/swap') {
      const page = new URL(request.url);
      page.pathname = '/swap';
      const res = await env.ASSETS.fetch(new Request(page, { headers: request.headers }));
      const h = new Headers(res.headers);
      h.set('content-security-policy', SWAP_CSP);
      h.set('cross-origin-opener-policy', 'same-origin-allow-popups');
      h.set('cache-control', 'public, max-age=0, must-revalidate');
      return new Response(res.body, { status: res.status, headers: h });
    }

    return env.ASSETS.fetch(request);
  },

  /* Cron keeps a warm snapshot and a persisted history even with no traffic,
     so the first visitor of the day does not wait on a cold fetch.

     **One job group a minute, not everything every five.** A free-plan
     invocation may make 50 outbound requests, and the cron used to run every
     job in one: the pump.fun feed (~17), stock windows (~30), Base, flows,
     casino wallets (~20)… By 2026-12-05 the jobs at the end of the list were
     failing on "Too many subrequests" — the ETF tab's last good read was hours
     old, and the casino sweep, the bot's webhook check and the X poster sat
     behind it. The trigger now fires every minute and each minute runs one
     group, so every job still runs every five minutes and each group has the
     whole allowance to itself. One job's failure never skips the rest. */
  async scheduled(event, env, execCtx) {
    const ctx = await makeCtx(env, execCtx);
    const minute = new Date(event.scheduledTime || Date.now()).getUTCMinutes();
    const run = async (name, fn) => {
      try { await fn(); } catch (e) { console.log(JSON.stringify({ ev: 'cron-error', job: name, error: String(e && e.message || e).slice(0, 200) })); }
    };
    const hit = path => handle(new Request('https://pumpbubble.fun' + path), ctx);
    /* the buy alerts, when Cloudflare will not start the watcher's own timer */
    if (ctx.sol) execCtx.waitUntil(byHand(ctx.sol, (event.scheduledTime || Date.now()) + 56_000).catch(() => null));
    execCtx.waitUntil((async () => {
      switch (minute % 5) {
        case 0:
          /* first: make sure every polling object is running — a tick cut off
             later must not leave them stopped */
          await Promise.all([ctx.callers && ctx.callers('tick'), ctx.sol && ctx.sol('tick'), ctx.insiders && ctx.insiders('tick'), ctx.liq && ctx.liq('tick'), ctx.desk && ctx.desk('tick'), ctx.tgpoll && ctx.tgpoll('tick')]
            .filter(Boolean).map(p => p.catch(() => null)));
          await run('tokens', () => hit('/api/tokens'));
          /* Keep the whole-market feed warm too. /market renders from it. */
          await run('majors', () => hit('/api/tokens?source=majors'));
          /* Reconcile payments whose buyer never came back to the tab. */
          await run('boost-sweep', () => hit('/api/boost/sweep'));
          /* history on the quarter hours only (see HIST_SAVE_EVERY) */
          if (minute % 15 === 0) await run('hist', () => saveHist(env));
          await run('stats', () => flushStats(makeStore(env)));
          /* what the objects hold, copied where it can be read without them */
          if (minute % 30 === 20 && env.STORE) await run('copy', async () => {
            const r = await saveCopy(kvStore(env), storeCall(env), audienceClient(env));
            if (r.ok) await makeStore(env).put('tg:copied', { at: Date.now(), keys: r.keys });     // /api/health/do says when
            else throw new Error(r.error);
          });
          break;
        case 1:
          /* One slice of stock long-windows per tick (~30 requests). */
          await run('stocks-windows', () => hit('/api/stocks/windows'));
          /* Which companies there are, from Nasdaq, once a day. */
          await run('stocks-list', () => hit('/api/stocks/list'));
          break;
        case 2:
          /* Chain, launchpad, prediction and casino flows, every twenty
             minutes, plus a few chains' own pages for their moves. First:
             after the Base sweep it ran out of subrequests, and every
             DefiLlama read failed. */
          await run('flows', () => hit('/api/flows/refresh'));
          /* One slice of Base pricing, and the token list once a day. */
          await run('base-sweep', () => hit('/api/base/sweep'));
          /* Every crypto long window, once a day. */
          await run('majors-windows', () => hit('/api/majors/windows'));
          break;
        case 3:
          /* Buy wars once a day from WAR_HOUR, a batch of groups at a time (the object keeps
             the place); between them the groups' Tap wars news (src/groupnews.mjs). */
          if (ctx.audience) await run('wars', () => ctx.audience('wars'));
          /* One slice of casino hot wallets per tick. */
          await run('casinos', () => hit('/api/casinos/sweep'));
          /* ETF flows: the open Bitcoin file every two hours, and with
             SOSO_API_KEY a few SoSoValue reads per tick. */
          await run('etf', () => etfTick(makeStore(env), env));
          /* Power prices on the Compute map: the object reads only what is due. */
          if (env.COMPUTE) await run('compute', () => env.COMPUTE.get(env.COMPUTE.idFromName('compute')).fetch('https://compute/power'));
          break;
        case 4:
          /* the watchers again, so a lost alarm waits at most a few minutes */
          await Promise.all([ctx.callers && ctx.callers('tick'), ctx.sol && ctx.sol('tick'), ctx.insiders && ctx.insiders('tick'), ctx.tgpoll && ctx.tgpoll('tick')]
            .filter(Boolean).map(p => p.catch(() => null)));
          /* Telegram buybot: registers its webhook once TG_BOT_TOKEN exists. */
          await run('tg-ensure', () => hit('/api/tg/ensure'));
          /* Marketing. Silent unless four X secrets are set, and rate-limited
             inside itself rather than by how often this fires. */
          await run('xbot', () => xbotTick(env, makeStore(env), async () => {
            /* Only reached once the poster has decided it is actually going to
               post, so this is three cached snapshot reads a day, not per tick. */
            const feed = async (src) => {
              try {
                const r = await hit('/api/tokens?source=' + src);
                const j = await r.json();
                return (j && j.tokens) || [];
              } catch { return []; }
            };
            const [pumpfun, majors, stocks] = await Promise.all(
              [feed('pumpfun'), feed('majors'), feed('stocks')]);
            return { pumpfun, majors, stocks };
          }));
          /* once a day: which pages changed, for Bing and the assistants that read it (src/indexnow.mjs) */
          if (minute % 15 === 4) await run('indexnow', () => { const kv = kvStore(env); return indexNowTick({ get: k => kv.get(k), put: (k, v) => kv.put(k, v), all: () => allPaths(ctx) }); });
          /* Stocks stay warm for Signals and the first visitor (~15 requests). */
          await run('stocks', () => hit('/api/tokens?source=stocks'));
          /* Robinhood Chain: a few more addresses and a slice of prices (~11
             requests, so not beside the thirty of the stock windows). */
          await run('rh-discover', () => hit('/api/robinhood/discover'));
          break;
      }
    })());
  },
};
