/* ==========================================================================
   pumpbubble.fun — Solana buy alerts, polled from free public RPCs

   Solana buys used to arrive by Helius webhook. Helius's free plan is a
   million credits a month, every delivered transaction costs one, and the
   top traders' wallets the Smart money tab follows are bots that trade all
   day — 371,067 deliveries in six hours on 2026-09-30. The plan ran dry on
   2026-10-01, a halted plan delivers nothing until the month turns, and
   every group's buy alerts stopped with it. A second free account would
   only be a second cliff, and it would get both banned.

   So Solana is now read the way Base, Ethereum and Robinhood already are
   (src/evmbuy.mjs): a Durable Object (`SolWatch`, worker/index.js) polls
   every few seconds while any group follows a token. One poll is one
   batched getSignaturesForAddress for every followed mint and pool, newer
   than the last signature seen at each, then getTransaction for the new
   ones. Those come back in the raw shape Helius delivered, so
   src/solbuy.mjs reads them unchanged and the alert is the same alert.

   Free public endpoints, tried in order; one that fails or rate-limits
   sits out a minute. Probed on 2026-10-02 from a laptop only — a throwaway
   probe Worker was not allowed — so `/api/tg/status` → `sol` shows which
   one Cloudflare's egress actually gets (`rpc`) and its last error:

   | endpoint                          | sigs | tx | batches                     |
   |-----------------------------------|------|----|-----------------------------|
   | api.mainnet-beta.solana.com       | yes  | yes| mixed                       |
   | solana-rpc.publicnode.com         | yes  | yes| one getTransaction per batch|
   | public.rpc.solanavibestation.com  | yes  | yes| one method per batch        |
   | dRPC, Ankr, BlockPI, OnFinality,  | no — a key, a paid plan, a 429 or a 5xx |
   | Omnia, LeoRPC                     |                                    |

   Every batch here is one method, which all three accept; a refused
   getTransaction batch falls back to single calls for that endpoint, and a
   poll's transactions are spread across every endpoint not sitting out.
   SOL_POLL_RPC (a secret: any provider's own free-key URL) goes first when
   set. Helius's RPC (SOLANA_RPC) is never polled: what it has left is for
   payments.

   **One cheap look first** (2026-12-22, `watch()`). Asking every followed
   mint and pool for its signatures on every poll is 40 Alchemy units an
   address: with 24 tokens about 1,900 a poll, 8–20 million a day against a
   free 30 million a *month*, in one batch far over its fifteen requests a
   second. It answered 429 to everything, the keyless endpoints refuse
   Cloudflare, and 23 groups had no buy alerts. A trade always moves the token
   balance of the pool it went through, so a poll now reads all those balances
   in one getMultipleAccounts (20 units, a hundred accounts) and asks for
   signatures only where one moved. A quiet poll costs 20 units however many
   groups there are.

   **And where a plan will not list an address's trades, they are read out of
   the blocks** (src/solblocks.mjs): Chainstack's free link refuses
   getSignaturesForAddress and serves blocks. An endpoint that says a method is
   not in its plan is remembered as such and not asked for it again.

   Pure apart from fetch, which every function takes as an argument so the
   test (scripts/solwatch.test.mjs) runs without a network.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { poolAccounts, holds, raydiumVault } from './solata.mjs';
import { NOT_IN_PLAN, BLOCK_MAX, BLOCK_LOW, BLOCK_SPAN, BLOCK_TRIES, CARRY_SLOTS, DAY_REQ, readBlock, scan, plan, charge } from './solblocks.mjs';
import { walletMoves, affordable } from './solwallets.mjs';
const WALLET_TX = 5, WALLET_READS = 4;     // by address: followed wallets' trades a poll reads, and wallets it asks about

export const RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
  'https://public.rpc.solanavibestation.com',
];

/* Every poll is a Durable Object alarm, and the free plan's alarms, writes
   and run time are shared by every object the site runs: at 4 s this one
   alone was 21,600 alarms a day. 8 s busy, 20 s quiet. */
export const EVERY = 8000;          // between polls while something moved lately
export const IDLE_EVERY = 20000;    // after QUIET_MS with nothing new anywhere
export const QUIET_MS = 120_000;
export const SIG_LIMIT = 25;        // signatures per address per poll
/* Transactions read per poll. At twenty, PUMP (several trades a second) had
   all three free endpoints answering 429 within two minutes of going live on
   2026-10-02 — their limits are per IP, and Cloudflare's egress shares its
   IPs with every other Worker. Ten, spread across the endpoints, is a few
   calls per endpoint per poll; a token that trades faster than that is
   sampled, newest and pool-side first, and `skipped` says how much. */
export const TX_MAX = 10;
export const MAX_AGE_S = 180;       // a buy older than this is history, not an alert
export const BENCH_MS = 60_000;     // a failing endpoint sits out this long…
export const LIMIT_BENCH_MS = 15_000; // …and a rate-limited one this long
/* …doubling while it keeps failing, and an hour when what it said does not end
   by itself in a minute: the month is spent, or this caller is not wanted. */
export const BENCH_MAX_MS = 30 * 60_000, LIMIT_BENCH_MAX_MS = 120_000, SPENT_BENCH_MS = 3600_000;
const SPENT = /monthly|month's|quota|ip or provider is blocked/i;
/* Version 1: Solana's v1 transactions (2026) are refused by a read capped at
   0 — "Transaction version (1) is not supported" — and on 2026-10-16 were 8 of
   10 reads on PUMP's pool. Their JSON has the same accountKeys, header,
   loadedAddresses and balances as v0, so parseBuys reads them unchanged. */
export const TX_OPTS = { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' };

/* Who delivers Solana buys: this watcher, unless SOL_BUYS is "helius" — the
   switch back for the day there is a paid plan and the webhook's speed is
   worth its credits. Exactly one of the two may, or every buy posts twice. */
export const solPolling = env => String((env && env.SOL_BUYS) || 'poll').trim().toLowerCase() !== 'helius';

/* A keyed endpoint first: SOL_POLL_RPC (any provider's URL), else Alchemy's
   Solana endpoint when ALCHEMY_KEY is set — the same free key the EVM
   watchers use, so one sign-up serves every chain's buy alerts. From
   Cloudflare's egress the keyless ones were refusing by 2026-10-05: Solana's
   own blocks it outright, PublicNode and Solana Vibe Station answer 429. */
export function rpcList(env = {}) {
  const own = String(env.SOL_POLL_RPC || '').trim();
  const key = String(env.ALCHEMY_KEY || '').trim();
  return (/^https:\/\/\S+$/.test(own) ? [own] : [])
    .concat(/^[A-Za-z0-9_-]{8,}$/.test(key) ? ['https://solana-mainnet.g.alchemy.com/v2/' + key] : [])
    .concat(RPCS);
}

/* The operator's own data link, pasted in the console (2026-12-22): every free
   endpoint refuses Cloudflare's shared addresses, and a key of our own is what
   the providers themselves say to use. It goes to buy alerts only — never to
   payments, where a dishonest endpoint could report money that never came. */
export function ownRpc(raw) {
  const s = String(raw || '').trim();
  let u; try { u = new URL(s); } catch { return { error: 'that is not a link — copy the whole address, starting with https://' }; }
  if (u.protocol !== 'https:') return { error: u.protocol === 'wss:' ? 'that is the WebSocket link (wss) — copy the HTTPS one' : 'the link must start with https://' };
  if (s.length > 300 || u.username || u.password || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname) || /(^|\.)pumpbubble\.fun$|\.(local|internal|localhost)$/i.test(u.hostname)) return { error: 'that link cannot be used' };
  if (RPCS.some(r => host(r) === u.host) && u.pathname.length < 2 && !u.search) return { error: 'that is the public address, which refuses us — copy the one with your own key in it' };
  return { url: u.href };
}

/* Does this endpoint do what a poll asks for: read balances, then find the
   trades, by listing them or out of whole blocks? Asked of USDC's own mint,
   which only exists on mainnet and trades every second. */
const LATER = 'it returned nothing';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', WSOL = 'So11111111111111111111111111111111111111112';
export async function tryRpc(url, { fetcher = fetch, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const steps = [];
  const step = async (name, run, good) => {
    const t0 = Date.now();
    for (let go = 0; ; go++) {
      try {
        const res = await run(go);
        const why = good(res);
        /* a trade listed a second ago may not be readable yet: that is the
           chain being new, not the link being bad */
        if (why === LATER && go < 3) { await wait(1500); continue; }
        steps.push({ name, ok: !why, err: why || '', ms: Date.now() - t0 });
        return why ? null : res;
      } catch (e) {
        if (e.limited && !SPENT.test(e.message) && go < 2) { await wait(1200); continue; }
        steps.push({ name, ok: false, err: String(e.message || e).replaceAll(host(url), '').trim().slice(0, 140), ms: Date.now() - t0 });
        return null;
      }
    }
  };
  const call = (method, params) => () => rpcCall(url, { jsonrpc: '2.0', id: 1, method, params }, fetcher);
  let blocks = false;
  const first = await step('reading balances', call('getMultipleAccounts', [[USDC], { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 8 } }]), r => (r && r.value && r.value[0] ? '' : 'this is not Solana mainnet'));
  if (first) {
    const sigs = await step('listing trades', call('getSignaturesForAddress', [USDC, { limit: 5, commitment: 'confirmed' }]), r => (Array.isArray(r) && r.length ? '' : 'it listed nothing'));
    if (sigs) await step('reading a trade', call('getTransaction', [sigs[sigs.length - 1].signature, TX_OPTS]), r => (r && r.transaction ? '' : LATER));
    else if (NOT_IN_PLAN.test(steps[steps.length - 1].err)) {
      /* not in this plan: can it hand over whole blocks instead? */
      steps.pop(); blocks = true;
      const slot = (first.context && first.context.slot) || 0;
      await step('reading a block', go => readBlock(url, slot - 2 - go, [WSOL], fetcher), b => (b && b.transactions && b.transactions.length ? '' : LATER));
    }
  }
  return { ok: steps.length === (blocks ? 2 : 3) && steps.every(s => s.ok), host: host(url), blocks, steps };
}

/* For status lines and errors: the host, never a path that might carry a key. */
export const host = u => { try { return new URL(u).host; } catch { return ''; } };

/* What to poll for the tracked list ([{mint, pool}] from tg:mints): every
   mint, and its deepest pool where one is known — the same set the Helius
   webhook watched, because some routes name only the pool. */
export function watchList(list) {
  const out = [];
  for (const r of list || []) {
    if (r && r.mint) out.push(String(r.mint));
    if (r && r.pool) out.push(String(r.pool));
  }
  return [...new Set(out)];
}

/* The new signatures in one poll. `rows` maps each address to
   getSignaturesForAddress's answer (newest first), or null when that call
   failed — which keeps the address's cursor where it was. A first look at an
   address only remembers where it is: a group that just ran /setup must not
   get the last hour's buys. Failed transactions, ones older than MAX_AGE_S
   (a cursor from before a long sleep) and ones already read are dropped; the
   rest are taken TX_MAX at most and `skipped` counts what a burst left out:
   the `prefer` addresses' first (the pools — nearly every one of their
   transactions is a swap, while a mint's include every transfer), then every
   address's newest before any address's second — one coin trading several times
   a second filled every slot, and the quiet groups' buys waited behind it. */
export function pickNew(rows, cursors = {}, { now = Date.now(), seen = null, max = TX_MAX, prefer = null, since = null } = {}) {
  const next = { ...cursors };
  const found = new Map();
  for (const [addr, list] of Object.entries(rows || {})) {
    if (!Array.isArray(list) || !list.length || !list[0] || !list[0].signature) continue;
    const first = !cursors[addr];
    next[addr] = list[0].signature;
    const from = since && since[addr];                   // watched since then without a read: what came after is new
    if (first && !from) continue;
    const pref = !!(prefer && prefer.has(addr));
    let turn = 0;
    for (const r of list) {
      if (!r || !r.signature || r.err) continue;
      if (r.blockTime && now / 1000 - r.blockTime > MAX_AGE_S) continue;
      if (first && !(r.blockTime >= from)) continue;
      if (seen && seen.has(r.signature)) continue;
      const had = found.get(r.signature);
      if (!had) found.set(r.signature, { r, pref, turn: turn++ });
      else if (pref) had.pref = true;
    }
  }
  const all = [...found.values()].sort((a, b) => (b.pref - a.pref) || (a.turn - b.turn) || ((b.r.slot || 0) - (a.r.slot || 0)));
  return { sigs: all.slice(0, max).map(x => x.r.signature), next, skipped: Math.max(0, all.length - max) };
}

/* An item refused for speed rather than for what it asked. Alchemy's free
   tier words it "Your app has exceeded its compute units per second
   capacity", and does it per item: a batch of fourteen address reads came
   back half answered, half refused (2026-12-05). */
export const LIMITED = /too many|rate limit|429|compute units per second|capacity/i;

/* Re-ask the items a burst cap refused, a few at a time with a pause between,
   once. Those addresses were otherwise read only on a later poll, and buys
   older than MAX_AGE_S by then were dropped as history. */
export const RETRY_CHUNK = 4;
export const RETRY_GAP_MS = 1100;          // four a second and a bit: Chainstack's free plan allows five
export async function fillLimited(url, reqs, res, fetcher = fetch, wait = ms => new Promise(r => setTimeout(r, ms))) {
  if (!Array.isArray(res) || !(res.errors || []).some(m => LIMITED.test(m))) return res;
  const idx = [];
  res.forEach((x, i) => { if (x == null) idx.push(i); });
  let retried = 0, filled = 0;
  for (let k = 0; k < idx.length; k += RETRY_CHUNK) {
    await wait(RETRY_GAP_MS);
    const part = idx.slice(k, k + RETRY_CHUNK);
    retried += part.length;
    try {
      const got = await rpcCall(url, part.map(i => reqs[i]), fetcher);
      part.forEach((i, j) => { if (got[j] != null) { res[i] = got[j]; filled++; } });
    } catch { break; }                                   // still refused: the next poll tries
  }
  res.errors = res.errors.slice(filled);
  res.retried = retried; res.filled = filled;
  return res;
}

/* One JSON-RPC request (single or batch) to one endpoint. A rate limit throws
   with `.limited`; a refused batch with `.noBatch`. A batch answers in
   request order, with null where an item failed. */
export async function rpcCall(url, body, fetcher = fetch, ms = 8000) {
  const r = await tfetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'pumpbubble.fun/1.0' },
    body: JSON.stringify(body),
  }, ms, fetcher);
  const txt = await r.text();
  let j = null;
  try { j = JSON.parse(txt); } catch { /* an HTML error page */ }
  const msg = (j && !Array.isArray(j) && j.error && (j.error.message || JSON.stringify(j.error))) || (j ? '' : txt.slice(0, 120));
  if (r.status === 429 || /too many requests|rate limit/i.test(msg)) {
    /* what the provider said, because "slow down" and "the month is spent"
       are both a 429 and only one of them ends by itself */
    const e = new Error('429 ' + host(url) + (msg ? ' ' + String(msg).replace(/https?:\/\/\S+/g, '').trim().slice(0, 90) : '')); e.limited = true;
    const after = +((r.headers && r.headers.get && r.headers.get('retry-after')) || 0);
    if (after > 0) e.afterMs = after * 1000;
    throw e;
  }
  if (Array.isArray(body)) {
    if (!Array.isArray(j)) {
      const e = new Error(host(url) + ' ' + r.status + ' ' + String(msg).slice(0, 120));
      if (/batch/i.test(msg)) e.noBatch = true;
      throw e;
    }
    const by = new Map(j.map(x => [x && x.id, x]));
    const out = body.map(b => { const x = by.get(b.id); return x && !x.error && x.result !== undefined ? x.result : null; });
    /* per-item errors are kept on the answer (a batch can half-work), and a
       batch where every item failed is the endpoint failing — thrown, so the
       next one is tried instead of reading as a quiet market */
    out.errors = body.map(b => by.get(b.id)).filter(x => !x || x.error)
      .map(x => String(x ? (x.error.message || JSON.stringify(x.error)) : 'no answer for an item').slice(0, 120));
    if (out.errors.length === body.length && body.length) {
      const e = new Error(host(url) + ' ' + out.errors[0]);
      if (LIMITED.test(out.errors[0])) e.limited = true;
      throw e;
    }
    return out;
  }
  if (!j || j.error) throw new Error(host(url) + ' ' + r.status + ' ' + String(msg).slice(0, 120));
  return j.result;
}

/* A rate limit is asked again after a pause, twice at most. PublicNode counts
   by IP and a Cloudflare IP is shared, so it refuses about one light request
   in six at random (10 of 12 answered from the live Worker, 2026-12-22): one
   refusal says nothing about the next request. The pause is the provider's
   Retry-After where it gives one, and a long one is obeyed by not asking. A
   poll may add RETRY_BUDGET requests this way, because the free plan allows
   fifty an alarm, alerts included. */
export const PAUSES = [700, 1600], PAUSE_MAX = 4000, RETRY_BUDGET = 8;
async function gentle(eps, url, body, fetcher) {
  for (let go = 0; ; go++) {
    try { return await rpcCall(url, body, fetcher); }
    catch (e) {
      const ms = e.afterMs || PAUSES[go];
      if (!e.limited || SPENT.test(e.message) || go >= PAUSES.length || ms > PAUSE_MAX || !(eps.extra > 0)) throw e;
      eps.extra--;
      await eps.wait(ms);
    }
  }
}

/* The endpoints and what each has shown it can do. An idle object sleeps and
   forgets, so what was learned is stored (dump/load) — by host, because a
   path is where a key would be. Without that, every wake-up asked the three
   that refuse before the one that answers. */
export class Endpoints {
  constructor(urls) { this.urls = urls.slice(); this.bench = new Map(); this.single = new Set(); this.errs = new Map(); this.fails = new Map(); this.cap = new Map(); this.no = new Map();
    this.extra = RETRY_BUDGET; this.wait = ms => new Promise(r => setTimeout(r, ms)); }
  live(now = Date.now()) {
    const up = this.urls.filter(u => !(this.bench.get(u) > now));
    if (up.length) return up;
    /* everyone is sitting out: whoever is back soonest is asked anyway, and
       one that said it is done for the month, or for good, only when nobody
       else is left */
    const by = this.urls.slice().sort((a, b) => this.bench.get(a) - this.bench.get(b));
    const soon = by.filter(u => this.bench.get(u) - now <= LIMIT_BENCH_MAX_MS);
    return soon.length ? soon : by;
  }
  /* Is anyone refusing only because it is busy? Then it is worth asking again
     within the minute; otherwise not for a while. */
  busy(now = Date.now()) { return this.urls.some(u => { const e = this.errs.get(u); return !!e && e.lim && now - e.at < 600_000; }); }
  sit(url, now = Date.now(), e = null) {
    const n = Math.min((this.fails.get(url) || 0) + 1, 12), lim = !!(e && e.limited);
    this.fails.set(url, n);
    const ms = e && SPENT.test(String(e.message || e)) ? SPENT_BENCH_MS
      : Math.min((lim ? LIMIT_BENCH_MS : BENCH_MS) * 2 ** (n - 1), lim ? LIMIT_BENCH_MAX_MS : BENCH_MAX_MS);
    this.bench.set(url, now + ms);
    if (e) this.errs.set(url, { err: String(e.message || e).slice(0, 120), at: now, lim: lim && !SPENT.test(String(e.message || e)) });
  }
  ok(url) { this.fails.delete(url); this.bench.delete(url); }
  /* A method an endpoint's plan does not include: not asked of it again, and
     no reason to bench it. A link saved again in the console starts afresh. */
  refuse(url, method) { if (!this.no.has(url)) this.no.set(url, new Set()); this.no.get(url).add(method); }
  serves(url, method) { return !(this.no.get(url) || new Set()).has(method); }
  /* The endpoint whose blocks are read because it lists no trades, if any. */
  byBlocks(now = Date.now()) { return this.urls.find(u => !this.serves(u, 'getSignaturesForAddress') && this.serves(u, 'getBlock') && !(this.bench.get(u) > now)) || ''; }
  /* An endpoint by its host; a second one on the same host is told apart. */
  id(u) { const n = this.urls.slice(0, this.urls.indexOf(u)).filter(x => host(x) === host(u)).length; return host(u) + (n ? '#' + (n + 1) : ''); }
  dump() {
    const out = {};
    for (const u of this.urls) if (this.fails.has(u) || this.cap.has(u) || this.single.has(u) || this.no.has(u)) {
      const e = this.errs.get(u) || {};
      out[this.id(u)] = { b: this.bench.get(u) || 0, n: this.fails.get(u) || 0, c: this.cap.get(u) || 0, s: this.single.has(u), e: e.err || '', t: e.at || 0, l: e.lim ? 1 : 0, x: [...(this.no.get(u) || [])] };
    }
    return out;
  }
  load(o) {
    for (const u of this.urls) {
      const x = o && o[this.id(u)];
      if (!x) continue;
      if (x.n) { this.fails.set(u, x.n); this.bench.set(u, x.b || 0); }
      if (x.c) this.cap.set(u, x.c);
      if (x.s) this.single.add(u);
      for (const m of x.x || []) this.refuse(u, m);
      if (x.e) this.errs.set(u, { err: x.e, at: x.t || 0, lim: !!x.l });
    }
    return this;
  }
  /* For /api/tg/status: each endpoint's last error and whether it is sitting
     out, by host — never a path, which is where a key would be. */
  report(now = Date.now()) {
    const out = {};
    for (const u of this.urls) {
      const e = this.errs.get(u), benched = this.bench.get(u) > now;
      if (e || benched) out[this.id(u)] = { benched, err: e ? e.err : '', agoS: e ? Math.round((now - e.at) / 1000) : null };
    }
    return out;
  }
}

/* The first endpoint that answers the batch, benching the ones that do not. */
async function firstAnswer(eps, body, fetcher, now) {
  let last = null;
  const method = (Array.isArray(body) ? body[0] : body).method;
  for (const url of eps.live(now).filter(u => eps.serves(u, method))) {
    try { const res = await gentle(eps, url, body, fetcher); eps.ok(url); return { url, res }; }
    catch (e) { last = e; if (NOT_IN_PLAN.test(e.message)) eps.refuse(url, method); else eps.sit(url, now, e); }
  }
  throw last || new Error('no rpc');
}

/* getTransaction for each signature from one endpoint: one batch where it
   allows that, one call each where it does not — and then only SINGLE_MAX of
   them, because every call is a subrequest and the free plan allows fifty
   per alarm, alerts included. A null is a transaction that endpoint has not
   caught up with yet (or one left for the next poll). */
export const SINGLE_MAX = 8;
export async function readTxs(eps, url, sigs, fetcher = fetch) {
  const reqs = sigs.map((s, i) => ({ jsonrpc: '2.0', id: 100 + i, method: 'getTransaction', params: [s, TX_OPTS] }));
  if (!eps.single.has(url)) {
    try { return await fillLimited(url, reqs, await rpcCall(url, reqs, fetcher), fetcher); }
    catch (e) { if (!e.noBatch) throw e; eps.single.add(url); }
  }
  /* a refused one is left for the next poll; only a share refused whole is
     the endpoint refusing */
  let lim = null, got = 0;
  const out = await Promise.all(reqs.map((q, i) => i >= SINGLE_MAX ? null
    : gentle(eps, url, q, fetcher).then(r => { got++; return r; }, e => { if (e.limited) lim = e; return null; })));
  if (lim && !got) throw lim;
  return out;
}

/* getTransaction for every signature, spread over the endpoints that are not
   sitting out — the listing one first, its view of the chain being the one
   they came from — so no one endpoint carries a burst alone. A share that
   fails benches its endpoint and comes back as nulls, retried next poll;
   only when every share failed is the poll a failure. */
export async function readSpread(eps, url, sigs, fetcher = fetch, now = Date.now()) {
  const live = [url, ...eps.live(now).filter(u => u !== url)];
  const parts = live.map(() => []);
  sigs.forEach((s, i) => parts[i % live.length].push(s));
  let last = null;
  const bad = [];
  const res = await Promise.all(live.map(async (u, k) => {
    if (!parts[k].length) return [];
    try { return await readTxs(eps, u, parts[k], fetcher); }
    catch (e) { bad.push(k); last = e; eps.sit(u, now, e); return parts[k].map(() => null); }
  }));
  if (bad.length && bad.length === parts.filter(x => x.length).length) throw last;
  /* a share whose endpoint refused is asked once more of one that did not */
  const good = live.find((u, k) => parts[k].length && !bad.includes(k));
  for (const k of bad) { try { res[k] = await readTxs(eps, good, parts[k], fetcher); } catch { break; } }
  const got = sigs.map((_, i) => res[i % live.length][Math.floor(i / live.length)] || null);
  got.errors = res.flatMap(r => (r && r.errors) || []);
  return got;
}

/* One poll, apart from posting: the signatures since each cursor, then the
   transactions behind the new ones. `retry` carries signatures whose
   transaction was not there yet last time (each gets one more try). */
export async function poll(addrs, cursors, eps, { now = Date.now(), seen = null, retry = [], prefer = null, fetcher = fetch, since = null, max = TX_MAX } = {}) {
  if (!addrs.length) return { txs: [], next: {}, skipped: 0, again: [], rpc: '', diag: { rows: [], warn: '' } };
  const reqs = addrs.map((a, i) => ({
    jsonrpc: '2.0', id: i + 1, method: 'getSignaturesForAddress',
    params: [a, cursors[a] ? { limit: SIG_LIMIT, until: cursors[a], commitment: 'confirmed' } : { limit: since && since[a] ? SIG_LIMIT : 1, commitment: 'confirmed' }],
  }));
  const { url, res: res0 } = await firstAnswer(eps, reqs, fetcher, now);
  const res = await fillLimited(url, reqs, res0, fetcher);
  const rows = {};
  addrs.forEach((a, i) => { rows[a] = Array.isArray(res[i]) ? res[i] : null; });
  /* what each address answered (a count, or x for a failed item), and the
     first item error — for /api/tg/status, because a quiet poll and a broken
     one otherwise look the same */
  const diag = { rows: addrs.map(a => Array.isArray(rows[a]) ? rows[a].length : 'x'), warn: (res.errors || [])[0] || '',
    retried: res.retried || 0, filled: res.filled || 0 };
  const keep = {};
  for (const a of addrs) if (cursors[a]) keep[a] = cursors[a];       // addresses nobody follows any more fall away
  const picked = pickNew(rows, keep, { now, seen, prefer, since, max });
  const { sigs, next } = picked;
  let skipped = picked.skipped;
  const all = [...new Set(retry.concat(sigs))];
  const want = all.slice(0, max + 5);
  skipped += all.length - want.length;
  if (!want.length) return { txs: [], next, skipped, again: [], rpc: host(url), diag };
  const got = await readSpread(eps, url, want, fetcher, now);
  const txs = [], again = [];
  want.forEach((s, i) => {
    if (got[i]) txs.push(got[i]);
    else if (!retry.includes(s)) again.push(s);
  });
  diag.txs = want.length + ':' + txs.length;
  if (!diag.warn && got.errors && got.errors.length) diag.warn = got.errors[0];
  return { txs, next, skipped, again, rpc: host(url), diag };
}

/* ------------------------------------------------------ the cheap look */

/* The token accounts whose balance moves when a token trades: the pool's own
   (owner = the deepest pool), and the largest holders of the mint — on the
   bonding curve the biggest is the curve itself, after it the other pools are
   near the top. A big holder's own trade moves one too, which is a trade
   worth reading anyway. */
export const VAULTS_PER = 4;
export const VAULT_TTL = 12 * 3600_000;    // found again twice a day: pools come and go
export const VAULT_RETRY = 10 * 60_000;    // and this soon when none was found
export const RESOLVE_MAX = 4;              // tokens looked up per poll
export const PROBE_MAX = 100;              // accounts one getMultipleAccounts takes
export const READ_MAX = 8;                 // moved accounts read per poll; the rest wait for the next
export const LANE_EVERY = 60_000;          // a token with no account known is read the old way, this often
export const LANE_MAX = 2;

/* What the calls cost on Alchemy's list, and what a day may spend: 30 million
   a month is 967,000 a day. Ahead of that pace the watcher slims down (fewer
   transactions, slower) instead of going dark for the rest of the month. */
export const CU = { getMultipleAccounts: 20, getTokenLargestAccounts: 20, getTokenAccountsByOwner: 10, getSignaturesForAddress: 40, getTransaction: 40 };
export const DAY_CU = 900_000;
export const SLIM_TX = 3, SLIM_EVERY = 30_000;
export const overPace = (cu, now = Date.now(), day = DAY_CU) => !!cu && cu.day === dayKey(now) && cu.n > day * Math.min(1, (now % 86_400_000) / 86_400_000 + 0.2);
/* Reading by blocks, every request costs the same one, and a look must come
   sooner: the longer between two looks, the more blocks to read for a trade. */
export const BLOCK_EVERY = 4000, BLOCK_IDLE = 5000, BLOCK_BEHIND = 1000, DAY_BLOCK_CU = DAY_REQ * 20;
const blocksSpent = (cu, now) => !!cu && cu.day === dayKey(now) && cu.n > DAY_BLOCK_CU;
export function pace(cu, { blocks = false, quiet = false, behind = false, now = Date.now() } = {}) {
  if (!blocks) return overPace(cu, now) ? SLIM_EVERY : quiet ? IDLE_EVERY : EVERY;
  return blocksSpent(cu, now) ? SLIM_EVERY : behind && !overPace(cu, now, DAY_BLOCK_CU) ? BLOCK_BEHIND : quiet ? BLOCK_IDLE : BLOCK_EVERY;
}
/* The watcher's looks when its timer is refused. On 2026-12-30 the day's
   requests were back at 00:00 UTC and every object answered, but this one's
   timer went on being refused with the day before's error; a request to it went
   through. So the minute job asks once a minute whether the timer runs, and
   while it does not, asks for a look every few seconds until the next minute's
   job takes over. The same number of requests as the timer, out of the same
   allowance. Answers how many looks were made. */
export const HAND_EVERY = 5000;
export async function byHand(sol, until, { now = () => Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let looks = 0;
  for (;;) {
    const r = await sol('look');
    if (!r || r.timer || !r.ok) return looks;
    if (r.looked) looks++;
    if (now() + HAND_EVERY > until) return looks;
    await wait(HAND_EVERY);
  }
}
export const dayKey = now => new Date(now).toISOString().slice(0, 10);
export function spend(cu, n, now = Date.now()) {
  const day = dayKey(now);
  return { day, n: (cu && cu.day === day ? cu.n : 0) + n };
}

/* One indexed request to the first endpoint that serves it. PublicNode's
   keyless one does not, and rate-limits the caller for asking — so it is never
   asked, and nobody is benched over a method the poll itself does not need. */
const noIndex = url => { try { const u = new URL(url); return /(^|\.)publicnode\.com$/.test(u.host) && u.pathname.length < 2; } catch { return true; } };
async function ask(eps, method, params, fetcher, now) {
  let last = null;
  for (const url of eps.live(now).filter(u => !noIndex(u) && eps.serves(u, method))) {
    try { return { url, res: await rpcCall(url, { jsonrpc: '2.0', id: 1, method, params }, fetcher) }; }
    catch (e) { last = e; if (NOT_IN_PLAN.test(e.message)) eps.refuse(url, method); else if (SPENT.test(e.message)) eps.sit(url, now, e); }
  }
  throw last || new Error('no rpc serves ' + method);
}

/* Accounts by address. How many one request may name differs (a hundred by the
   book, ten on PublicNode), and the refusal says the number, so it is learned
   from that. One request at a time, and **what was answered is kept**: this
   used to send three at once and throw the lot away when one was refused, so
   against an endpoint refusing one in six the first deployed version read
   nothing for hours. What nobody answered is `undefined` in `value` — not
   read, which is never "empty" — and only a read with no answer at all is a
   failure. */
async function readAccounts(eps, accts, opts, fetcher, now) {
  const value = accts.map(() => undefined), slots = accts.map(() => 0);
  let last = null, calls = 0, from = '';
  for (const url of eps.live(now)) {
    let left = accts.map((_, i) => i).filter(i => value[i] === undefined);
    if (!left.length) break;
    while (left.length) {
      const n = eps.cap.get(url) || PROBE_MAX, part = left.slice(0, n);
      try {
        calls++;
        const r = await gentle(eps, url, { jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [part.map(i => accts[i]), { encoding: 'base64', commitment: 'confirmed', ...opts }] }, fetcher);
        const v = (r && r.value) || [];
        if (v.length !== part.length) throw new Error(host(url) + ' balances: ' + v.length + ' of ' + part.length);
        part.forEach((i, k) => { value[i] = v[k] === undefined ? null : v[k]; slots[i] = (r.context && r.context.slot) || 0; });
        left = left.slice(n);
        from = from || url;
      } catch (e) {
        last = e;
        const m = /maximum of (\d+) accounts/i.exec(String(e.message));
        if (m && +m[1] > 0 && +m[1] < n) { eps.cap.set(url, +m[1]); continue; }
        eps.sit(url, now, e);
        break;
      }
    }
    if (!left.length) eps.ok(url);
  }
  if (from || !accts.length) return { url: from, value, slots, calls, missed: value.filter(v => v === undefined).length, last };
  const e = last || new Error('no rpc');
  e.calls = calls;
  throw e;
}

/* Where each token's balance sits, worked out (src/solata.mjs) and checked in
   one light read: mint → accounts, empty where the computed places hold
   nothing, and no entry at all where part of the answer is missing. */
export async function findAccounts(tokens, eps, { fetcher = fetch, now = Date.now() } = {}) {
  const want = await Promise.all(tokens.map(async t => ({ t, a: await poolAccounts(t) })));
  const all = [...new Set(want.flatMap(w => [...w.a, w.t.pool].filter(Boolean)))];
  const out = new Map(tokens.map(t => [t.mint, []]));
  if (!all.length) return { found: out, calls: 0 };
  const { value, calls } = await readAccounts(eps, all, {}, fetcher, now);
  const at = new Map(all.map((a, i) => [a, value[i]]));
  for (const { t, a } of want) {
    if ([...a, t.pool].some(x => x && at.get(x) === undefined)) { out.delete(t.mint); continue; }
    const ray = raydiumVault(at.get(t.pool), t.mint);
    out.set(t.mint, [...new Set([...a.filter(x => holds(at.get(x), t.mint)), ray].filter(Boolean))].slice(0, VAULTS_PER));
  }
  return { found: out, calls };
}

const isAddr = a => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(a || ''));

export async function findVaults({ mint, pool }, eps, { fetcher = fetch, now = Date.now() } = {}) {
  const out = [];
  let cu = 0, answered = 0, err = null;
  if (pool) {
    cu += CU.getTokenAccountsByOwner;
    try {
      const { res } = await ask(eps, 'getTokenAccountsByOwner', [pool, { mint }, { encoding: 'base64', dataSlice: { offset: 0, length: 0 }, commitment: 'confirmed' }], fetcher, now);
      answered++;
      for (const x of (res && res.value) || []) if (x && isAddr(x.pubkey)) out.push(x.pubkey);
    } catch (e) { err = e; }
  }
  cu += CU.getTokenLargestAccounts;
  try {
    const { res } = await ask(eps, 'getTokenLargestAccounts', [mint, { commitment: 'confirmed' }], fetcher, now);
    answered++;
    for (const x of (res && res.value) || []) if (x && isAddr(x.address) && String(x.amount || '0') !== '0') out.push(x.address);
  } catch (e) { err = e; }
  return { vaults: [...new Set(out)].slice(0, VAULTS_PER), cu, answered, err };
}

/* A balance as read: eight bytes, little end first. Closed or empty is none. */
export function units(b64) {
  try { const b = atob(b64 || ''); let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = n * 256n + BigInt(b.charCodeAt(i)); return n; } catch { return 0n; }
}

/* One poll. `st` is everything carried between polls, plain and small enough
   to store: { cur: address → last signature, bal: account → balance bytes,
   first: account → when its balance was first seen (seconds), vaults: mint →
   { a, at, pool }, due: account → reads still owed, lane: mint → when it was
   last read the old way, sl: account → the slot its balance was read at, todo:
   blocks nobody could give yet, blk: what the day's blocks went on, cu }.
   Answers like poll(), plus the next `st` and `failed`, the error when the
   balances were read but what moved was not; a throw carries `st` too. */
export async function watch(list, st0, eps, { now = Date.now(), seen = null, retry = [], fetcher = fetch, wallets = [] } = {}) {
  const st = { cur: {}, bal: {}, first: {}, vaults: {}, due: {}, lane: {}, sl: {}, todo: [], owe: {}, wb: {}, blk: null, cu: null, ...(st0 || {}) };
  const tokens = [...new Map((list || []).filter(t => t && t.mint).map(t => [String(t.mint), { mint: String(t.mint), pool: String(t.pool || '') }])).values()];
  const viaBlocks = eps.byBlocks(now);
  const slim = overPace(st.cu, now, viaBlocks ? DAY_BLOCK_CU : DAY_CU);
  let cu = 0;
  eps.extra = RETRY_BUDGET;

  /* where each token's balance sits */
  const vaults = {};
  for (const t of tokens) if (st.vaults[t.mint]) vaults[t.mint] = st.vaults[t.mint];
  const stale = tokens.filter(t => {
    const v = vaults[t.mint];
    return !v || v.pool !== t.pool || now - v.at > (v.a.length ? VAULT_TTL : VAULT_RETRY);
  }).slice(0, RESOLVE_MAX);
  let findErr = '', worked = null;
  if (stale.length) {
    try { const f = await findAccounts(stale, eps, { fetcher, now }); worked = f.found; cu += CU.getMultipleAccounts * f.calls; }
    catch (e) { findErr = String(e.message || e).slice(0, 120); cu += CU.getMultipleAccounts * (e.calls || 0); }
  }
  /* nobody answered even that: asking for more would only repeat it */
  for (const t of worked ? stale : []) {
    if (!worked.has(t.mint)) { findErr = findErr || 'part of an account lookup went unanswered'; continue; }   // asked again next poll
    const mine = worked.get(t.mint) || [];
    if (mine.length) { vaults[t.mint] = { a: mine, at: now, pool: t.pool }; continue; }
    const f = await findVaults(t, eps, { fetcher, now });
    cu += f.cu;
    if (f.err) findErr = String(f.err.message || f.err).slice(0, 120);
    const old = vaults[t.mint];
    if (f.vaults.length) vaults[t.mint] = { a: f.vaults, at: now, pool: t.pool, held: 1 };
    /* nothing found: what was known stays in use, and is asked again soon */
    else vaults[t.mint] = { ...(old && old.held ? { held: 1 } : {}), a: old ? old.a : [], at: old && old.a.length ? now - VAULT_TTL + VAULT_RETRY : now, pool: t.pool };
  }

  /* every balance in one call, or one per hundred; those the last poll could
     not read go first, so a busy endpoint never leaves the same ones waiting */
  /* Nobody answered the lookup and no token has an account yet: this poll read
     nothing at all, and must not count as one that did. */
  if (!worked && stale.length && !tokens.some(t => vaults[t.mint])) {
    const e = new Error(findErr || 'no rpc'); e.limited = LIMITED.test(findErr);
    e.st = { ...st, vaults, cu: spend(st.cu, cu, now) };
    throw e;
  }
  const waiting = new Set(st.unread || []);
  const accts = [...new Set(tokens.flatMap(t => (vaults[t.mint] ? vaults[t.mint].a : [])))]
    .sort((a, b) => (waiting.has(b) ? 1 : 0) - (waiting.has(a) ? 1 : 0));
  /* the followed wallets' own money rides in the same request (src/solwallets.mjs) */
  const all = [...accts, ...new Set(wallets.flatMap(x => x.a))], got = new Map(), slotAt = new Map();
  const fresh = {}, at = {}, unread = [];
  let rpc = '';
  /* what a failed poll still learned: where the balances are, and what it cost */
  const partial = () => ({ ...st, vaults, cu: spend(st.cu, cu, now) });
  try {
    if (all.length) {
      const { url, value, slots, calls, last } = await readAccounts(eps, all, { dataSlice: { offset: 64, length: 8 } }, fetcher, now);
      cu += CU.getMultipleAccounts * calls;
      rpc = host(url);
      accts.forEach((a, k) => {
        if (value[k] === undefined) unread.push(a);
        else { fresh[a] = value[k] && value[k].data ? String(value[k].data[0] || '') : ''; at[a] = slots[k]; }
      });
      all.forEach((a, k) => { if (value[k] !== undefined) { got.set(a, value[k]); slotAt.set(a, slots[k]); } });
      if (unread.length) findErr = unread.length + ' of ' + accts.length + ' balances unread: ' + String((last && last.message) || '').slice(0, 80);
    }
  } catch (e) { cu += CU.getMultipleAccounts * (e.calls || 0); e.st = partial(); throw e; }
  const bal = {}, due = {}, first = {}, sl = {};
  for (const a of accts) {
    if (st.bal[a] !== undefined) { bal[a] = st.bal[a]; first[a] = st.first[a] || 0; sl[a] = st.sl[a] || 0; }
    if (st.due[a]) due[a] = st.due[a];
  }
  const moved = [];
  for (const a of accts) {
    if (fresh[a] === undefined) continue;                              // not read this time: nothing is known, nothing changes
    if (bal[a] === undefined) { bal[a] = fresh[a]; first[a] = Math.floor(now / 1000) - 3; sl[a] = at[a]; continue; }   // a first look only remembers
    if (at[a] && at[a] < sl[a]) continue;                              // from a node running behind the last one: older than what is known
    if (bal[a] !== fresh[a]) moved.push(a);
    else { sl[a] = at[a]; if (due[a] && !viaBlocks) moved.push(a); }
  }
  /* an account emptied or closed is a pool that moved: a curve that
     graduated, liquidity pulled. Find the token's accounts again next poll. */
  for (const t of tokens) {
    const v = vaults[t.mint];
    if (v && v.a.some(a => st.bal[a] && fresh[a] !== st.bal[a] && (fresh[a] === '' || fresh[a] === 'AAAAAAAAAAA='))) vaults[t.mint] = { ...v, at: 0 };
  }

  const reads = viaBlocks ? [] : moved.slice(0, slim ? Math.ceil(READ_MAX / 2) : READ_MAX);
  /* tokens looked up and found to have no account we know, a couple at a
     time, the old way — one still waiting to be looked up is not one of them */
  const lane = {};
  for (const t of tokens) if (st.lane[t.mint]) lane[t.mint] = st.lane[t.mint];
  const slow = tokens.filter(t => vaults[t.mint] && !vaults[t.mint].a.length && now - (lane[t.mint] || 0) >= LANE_EVERY)
    .sort((a, b) => (lane[a.mint] || 0) - (lane[b.mint] || 0)).slice(0, LANE_MAX);
  const slowAddrs = [...new Set(slow.flatMap(t => [t.mint, t.pool].filter(Boolean)))];

  const wm = walletMoves(wallets, st.wb, got, a => slotAt.get(a) || 0, units, now), wb = wm.next;
  const keep = new Set([...accts, ...tokens.flatMap(t => [t.mint, t.pool]), ...wallets.map(x => x.w)]);
  const cur = {};
  for (const [a, s] of Object.entries(st.cur)) if (keep.has(a)) cur[a] = s;
  const out = { txs: [], wtxs: [], skipped: 0, again: [], rpc, diag: { wallets: wallets.length, wmoved: wm.moved.length, rows: [], warn: findErr, moved: moved.length, accounts: accts.length, unread: unread.length, found: tokens.filter(t => vaults[t.mint] && vaults[t.mint].a.length).length, slow: slowAddrs.length, slim } };
  const max = slim ? SLIM_TX : TX_MAX;
  const take = r => {
    out.txs.push(...r.txs); out.skipped += r.skipped; out.again.push(...r.again); out.rpc = r.rpc || out.rpc;
    out.diag.rows.push(...r.diag.rows); if (r.diag.warn) out.diag.warn = r.diag.warn; if (r.diag.txs) out.diag.txs = r.diag.txs;
    cu += CU.getSignaturesForAddress * r.diag.rows.length + CU.getTransaction * (+String(r.diag.txs || '0').split(':')[0] || 0);
    Object.assign(cur, r.next);
  };
  /* An endpoint that lists no trades: the blocks between an account's two
     balance reads hold whatever moved it (src/solblocks.mjs). */
  let todo = viaBlocks ? [] : st.todo, owe = viaBlocks ? {} : st.owe, blk = st.blk;
  if (viaBlocks) {
    out.diag.mode = 'blocks';
    const mintOf = new Map(tokens.flatMap(t => (vaults[t.mint] ? vaults[t.mint].a : []).map(a => [a, t.mint])));
    const wal = new Map(wallets.map(x => [x.w, x.a.slice(0, 2)])), known = a => mintOf.has(a) || wal.has(a);
    const p = plan(moved.map(a => ({ acct: a, mint: mintOf.get(a), from: sl[a] || at[a] - BLOCK_MAX, to: at[a] })), blk, { now, slim, spent: blocksSpent(st.cu, now) });
    /* what an earlier poll had no room for, or could not get, with the part of
       the move it still has to explain */
    const tries = new Map(), carried = new Set(), newest = Math.max(0, ...Object.values(at));
    let lost = p.unread;
    for (const x of st.todo) {
      const mine = x.a.filter(a => known(a) && !p.sampled.has(a));
      if (!mine.length) continue;
      if (newest && x.s < newest - CARRY_SLOTS) { lost++; continue; }
      tries.set(x.s, x.n); mine.forEach(a => carried.add(a));
      p.jobs.set(x.s, new Set([...(p.jobs.get(x.s) || []), ...mine]));
    }
    blk = p.state;
    const rich = affordable(wm.moved, blk.by, { slim, spent: blocksSpent(st.cu, now) }), ds = new Map(rich.map(m => [m.w, m.ds]));
    out.diag.wskipped = wm.moved.length - rich.length;
    for (const m of rich) for (let s = m.to, from = Math.max(m.from + 1, m.to - BLOCK_SPAN + 1); s >= from; s--) p.jobs.set(s, new Set([...(p.jobs.get(s) || []), m.w]));
    if (p.jobs.size) {
      const delta = a => (wal.has(a) ? ds.get(a) || 0n : moved.includes(a) ? units(fresh[a]) - units(bal[a]) : 0n);
      const left = new Map([...moved.filter(a => !p.sampled.has(a)), ...rich.filter(m => m.ds !== 0n).map(m => m.w)].map(a => [a, delta(a)]));
      for (const a of carried) {
        const sum = delta(a) + (st.owe[a] === undefined ? 0n : BigInt(st.owe[a]));
        /* nothing to add up to (a buy then a sale of the same size): simply read */
        if (sum === 0n) left.delete(a); else left.set(a, sum);
      }
      /* a coin whose pools hold fewer tokens than before was bought */
      const net = new Map();
      for (const a of moved) net.set(mintOf.get(a), (net.get(mintOf.get(a)) || 0n) + delta(a));
      /* accounts found by asking may be big holders' own: there a buy can come
         to nothing in the sum, so any that fell counts */
      const prio = new Set([...p.jobs.values()].flatMap(x => [...x]).filter(a => mintOf.has(a)).filter(a => carried.has(a) || !left.has(a) || (vaults[mintOf.get(a)].held ? left.get(a) < 0n : net.get(mintOf.get(a)) < 0n)));
      try {
        const r = await scan(viaBlocks, p.jobs, left, mintOf, { fetcher, wait: eps.wait, used: Math.round(cu / CU.getMultipleAccounts), prio, low: slim ? 0 : BLOCK_LOW, wal });
        cu += CU.getMultipleAccounts * r.asked;
        const who = [...new Set([...p.jobs.values()].flatMap(x => [...x]))];
        blk = charge(charge(blk, r.asked - r.wasked, [...new Set(who.filter(a => mintOf.has(a)).map(a => mintOf.get(a)))]), r.wasked, who.filter(a => wal.has(a)).map(w => 'w:' + w));
        for (const [s, a] of r.missed) { const n = (tries.get(s) || 0) + 1; if (n < BLOCK_TRIES) todo.push({ s, a, n }); else lost++; }
        for (const [s, a] of r.rest) todo.push({ s, a, n: tries.get(s) || 0 });
        for (const a of new Set(todo.flatMap(x => x.a))) if (left.get(a)) owe[a] = String(left.get(a));
        out.wtxs = r.hits.filter(h => h.w).map(h => h.tx);
        out.diag.asked = r.asked;
        const hits = r.hits.filter(h => h.m && !(seen && seen.has(h.tx.transaction.signatures[0])));
        /* the alerts are requests of this same alarm: the biggest buys, in order */
        const room = Math.min(max, Math.max(3, Math.floor((44 - r.asked) / 2)));
        const kept = new Set(hits.slice().sort((a, b) => b.sol - a.sol).slice(0, room));
        out.txs = hits.filter(h => kept.has(h)).map(h => h.tx);
        out.skipped += hits.length - out.txs.length;
        Object.assign(out.diag, { blocks: r.read, blocksLeft: r.unread, blocksLost: lost, sampled: p.sampled.size });
        if (r.last) out.diag.warn = String(r.last.message || r.last).slice(0, 120);
      } catch (e) {
        cu += CU.getMultipleAccounts * (e.asked || 0);
        if (NOT_IN_PLAN.test(e.message)) eps.refuse(viaBlocks, 'getBlock'); else eps.errs.set(viaBlocks, { err: String(e.message || e).slice(0, 120), at: now, lim: !!e.limited });
        out.failed = e; todo = st.todo; owe = st.owe;
      }
    } else Object.assign(out.diag, { blocksLeft: 0, blocksLost: lost });
    /* read, sampled or passed over: this move is dealt with. The other way of
       reading starts from here if it is ever used again. */
    if (!out.failed) for (const a of moved) { bal[a] = fresh[a]; sl[a] = at[a]; first[a] = Math.floor(now / 1000); delete cur[a]; delete due[a]; }
    else for (const m of wm.moved) wb[m.w] = st.wb[m.w];
  } else if (reads.length || retry.length) {
    /* an account read for the first time because it moved has no cursor: what
       it did since its balance was first seen is new, not history */
    let r = null;
    /* refused: the old balances stay, so the next poll finds the same ones moved */
    try { r = await poll(reads.length ? reads : accts.slice(0, 1), cur, eps, { now, seen, retry, fetcher, since: first, max }); take(r); }
    catch (e) { out.failed = e; out.again = retry.slice(); }
    if (r) reads.forEach((a, i) => {
      const n = r.diag.rows[i];
      const wasMoved = bal[a] !== fresh[a];
      /* A balance can move a moment before its signature is listed. Nothing
         listed yet: the old balance stays, so the next poll asks again, three
         times at most. Something listed: one more read next poll, for a
         second trade in the same moment. */
      if (n === 'x') return;
      if (wasMoved && n === 0) { due[a] = (due[a] || 0) + 1; if (due[a] >= 3) { bal[a] = fresh[a]; sl[a] = at[a]; delete due[a]; } return; }
      bal[a] = fresh[a]; sl[a] = at[a];
      if (wasMoved) due[a] = 1; else delete due[a];
    });
  }
  /* an endpoint that lists trades: ask what the wallet did since the last look */
  if (!viaBlocks && wm.moved.length && !out.failed && !slim) {
    const who = wm.moved.slice(0, WALLET_READS);
    try {
      const r = await poll(who.map(m => m.w), cur, eps, { now, fetcher, max: WALLET_TX, since: Object.fromEntries(who.map(m => [m.w, m.since])) });
      out.wtxs = r.txs; Object.assign(cur, r.next);
      cu += CU.getSignaturesForAddress * who.length + CU.getTransaction * r.txs.length;
    } catch (e) { out.diag.warn = String(e.message || e).slice(0, 120); }
  }
  if (slowAddrs.length && !out.failed) {
    try {
      take(await poll(slowAddrs, cur, eps, { now, seen, fetcher, max, prefer: new Set(slow.map(t => t.pool).filter(Boolean)) }));
    } catch (e) {
      /* the balances were read, so the poll did its job for everyone else */
      if (accts.length) out.diag.warn = String(e.message || e).slice(0, 120); else out.failed = e;
    }
    for (const t of slow) lane[t.mint] = now;
  }
  return { ...out, st: { cur, bal, first, vaults, due, lane, sl, todo, owe, wb, blk, unread, cu: spend(st.cu, cu, now) } };
}
