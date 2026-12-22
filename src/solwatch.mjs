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

   Pure apart from fetch, which every function takes as an argument so the
   test (scripts/solwatch.test.mjs) runs without a network.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';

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
   transactions is a swap, while a mint's include every transfer), then the
   newest. */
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
    for (const r of list) {
      if (!r || !r.signature || r.err) continue;
      if (r.blockTime && now / 1000 - r.blockTime > MAX_AGE_S) continue;
      if (first && !(r.blockTime >= from)) continue;
      if (seen && seen.has(r.signature)) continue;
      const had = found.get(r.signature);
      if (!had) found.set(r.signature, { r, pref });
      else if (pref) had.pref = true;
    }
  }
  const all = [...found.values()].sort((a, b) => (b.pref - a.pref) || ((b.r.slot || 0) - (a.r.slot || 0)));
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
export const RETRY_GAP_MS = 400;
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
    const e = new Error('429 ' + host(url) + (msg ? ' ' + String(msg).replace(/https?:\/\/\S+/g, '').trim().slice(0, 90) : '')); e.limited = true; throw e;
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

/* The endpoints and what each has shown it can do. Lives as long as the
   Durable Object's isolate; nothing about it needs saving. */
export class Endpoints {
  constructor(urls) { this.urls = urls.slice(); this.bench = new Map(); this.single = new Set(); this.errs = new Map(); }
  live(now = Date.now()) {
    const up = this.urls.filter(u => !(this.bench.get(u) > now));
    return up.length ? up : this.urls.slice();          // everyone benched: try them all anyway
  }
  sit(url, now = Date.now(), e = null) {
    this.bench.set(url, now + (e && e.limited ? LIMIT_BENCH_MS : BENCH_MS));
    if (e) this.errs.set(url, { err: String(e.message || e).slice(0, 120), at: now });
  }
  /* For /api/tg/status: each endpoint's last error and whether it is sitting
     out, by host — never a path, which is where a key would be. */
  report(now = Date.now()) {
    const out = {};
    for (const u of this.urls) {
      const e = this.errs.get(u), benched = this.bench.get(u) > now;
      if (e || benched) out[host(u)] = { benched, err: e ? e.err : '', agoS: e ? Math.round((now - e.at) / 1000) : null };
    }
    return out;
  }
}

/* The first endpoint that answers the batch, benching the ones that do not. */
async function firstAnswer(eps, body, fetcher, now) {
  let last = null;
  for (const url of eps.live(now)) {
    try { return { url, res: await rpcCall(url, body, fetcher) }; }
    catch (e) { last = e; eps.sit(url, now, e); }
  }
  throw last || new Error('no rpc');
}

/* getTransaction for each signature from one endpoint: one batch where it
   allows that, one call each where it does not — and then only SINGLE_MAX of
   them, because every call is a subrequest and the free plan allows fifty
   per alarm, alerts included. A null is a transaction that endpoint has not
   caught up with yet (or one left for the next poll). */
export const SINGLE_MAX = 5;
export async function readTxs(eps, url, sigs, fetcher = fetch) {
  const reqs = sigs.map((s, i) => ({ jsonrpc: '2.0', id: 100 + i, method: 'getTransaction', params: [s, TX_OPTS] }));
  if (!eps.single.has(url)) {
    try { return await fillLimited(url, reqs, await rpcCall(url, reqs, fetcher), fetcher); }
    catch (e) { if (!e.noBatch) throw e; eps.single.add(url); }
  }
  return Promise.all(reqs.map((q, i) => i >= SINGLE_MAX ? null
    : rpcCall(url, q, fetcher).catch(e => { if (e.limited) throw e; return null; })));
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
  let failed = 0, last = null;
  const res = await Promise.all(live.map(async (u, k) => {
    if (!parts[k].length) return [];
    try { return await readTxs(eps, u, parts[k], fetcher); }
    catch (e) { failed++; last = e; eps.sit(u, now, e); return parts[k].map(() => null); }
  }));
  if (failed && failed === parts.filter(x => x.length).length) throw last;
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
export const RESOLVE_MAX = 3;              // tokens looked up per poll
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
export const overPace = (cu, now = Date.now()) => !!cu && cu.day === dayKey(now) && cu.n > DAY_CU * Math.min(1, (now % 86_400_000) / 86_400_000 + 0.2);
export const dayKey = now => new Date(now).toISOString().slice(0, 10);
export function spend(cu, n, now = Date.now()) {
  const day = dayKey(now);
  return { day, n: (cu && cu.day === day ? cu.n : 0) + n };
}

/* One request to the first endpoint that can answer it. A provider that does
   not serve the method keeps its place for the ones it does; only a limit
   benches it. */
async function ask(eps, method, params, fetcher, now) {
  let last = null;
  for (const url of eps.live(now)) {
    try { return { url, res: await rpcCall(url, { jsonrpc: '2.0', id: 1, method, params }, fetcher) }; }
    catch (e) { last = e; if (e.limited || method === 'getMultipleAccounts') eps.sit(url, now, e); }
  }
  throw last || new Error('no rpc');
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

/* One poll. `st` is everything carried between polls, plain and small enough
   to store: { cur: address → last signature, bal: account → balance bytes,
   first: account → when its balance was first seen (seconds), vaults: mint →
   { a, at, pool }, due: account → reads still owed, lane: mint → when it was
   last read the old way, cu }.
   Answers like poll(), plus the next `st` and `failed`, the error when the
   balances were read but what moved was not; a throw carries `st` too. */
export async function watch(list, st0, eps, { now = Date.now(), seen = null, retry = [], fetcher = fetch } = {}) {
  const st = { cur: {}, bal: {}, first: {}, vaults: {}, due: {}, lane: {}, cu: null, ...(st0 || {}) };
  const tokens = [...new Map((list || []).filter(t => t && t.mint).map(t => [String(t.mint), { mint: String(t.mint), pool: String(t.pool || '') }])).values()];
  const slim = overPace(st.cu, now);
  let cu = 0;

  /* where each token's balance sits */
  const vaults = {};
  for (const t of tokens) if (st.vaults[t.mint]) vaults[t.mint] = st.vaults[t.mint];
  const stale = tokens.filter(t => {
    const v = vaults[t.mint];
    return !v || v.pool !== t.pool || now - v.at > (v.a.length ? VAULT_TTL : VAULT_RETRY);
  }).slice(0, RESOLVE_MAX);
  let findErr = '';
  for (const t of stale) {
    const f = await findVaults(t, eps, { fetcher, now });
    cu += f.cu;
    if (f.err) findErr = String(f.err.message || f.err).slice(0, 120);
    /* nobody answered: asking for the next token would only repeat it, at
       four endpoints a question out of fifty subrequests */
    if (!f.answered) break;
    const old = vaults[t.mint];
    if (f.vaults.length) vaults[t.mint] = { a: f.vaults, at: now, pool: t.pool };
    /* nothing found: what was known stays in use, and is asked again soon */
    else vaults[t.mint] = { a: old ? old.a : [], at: old && old.a.length ? now - VAULT_TTL + VAULT_RETRY : now, pool: t.pool };
  }

  /* every balance in one call, or one per hundred */
  const accts = [...new Set(tokens.flatMap(t => (vaults[t.mint] ? vaults[t.mint].a : [])))];
  const fresh = {};
  let rpc = '';
  /* what a failed poll still learned: where the balances are, and what it cost */
  const partial = () => ({ ...st, vaults, cu: spend(st.cu, cu, now) });
  try {
    for (let i = 0; i < accts.length; i += PROBE_MAX) {
      const part = accts.slice(i, i + PROBE_MAX);
      const { url, res } = await ask(eps, 'getMultipleAccounts', [part, { encoding: 'base64', dataSlice: { offset: 64, length: 8 }, commitment: 'confirmed' }], fetcher, now);
      cu += CU.getMultipleAccounts;
      rpc = host(url);
      const v = (res && res.value) || [];
      if (v.length !== part.length) throw new Error(rpc + ' balances: ' + v.length + ' of ' + part.length);
      part.forEach((a, k) => { fresh[a] = v[k] && v[k].data ? String(v[k].data[0] || '') : ''; });
    }
  } catch (e) { e.st = partial(); throw e; }
  const bal = {}, due = {}, first = {};
  for (const a of accts) {
    if (st.bal[a] !== undefined) { bal[a] = st.bal[a]; first[a] = st.first[a] || 0; }
    if (st.due[a]) due[a] = st.due[a];
  }
  const moved = [];
  for (const a of accts) {
    if (bal[a] === undefined) { bal[a] = fresh[a]; first[a] = Math.floor(now / 1000) - 3; continue; }   // a first look only remembers
    if (bal[a] !== fresh[a]) moved.push(a);
    else if (due[a]) moved.push(a);
  }
  /* an account emptied or closed is a pool that moved: a curve that
     graduated, liquidity pulled. Find the token's accounts again next poll. */
  for (const t of tokens) {
    const v = vaults[t.mint];
    if (v && v.a.some(a => st.bal[a] && fresh[a] !== st.bal[a] && (fresh[a] === '' || fresh[a] === 'AAAAAAAAAAA='))) vaults[t.mint] = { ...v, at: 0 };
  }

  const reads = moved.slice(0, slim ? Math.ceil(READ_MAX / 2) : READ_MAX);
  /* tokens nobody could find an account for, a couple at a time, the old way */
  const lane = {};
  for (const t of tokens) if (st.lane[t.mint]) lane[t.mint] = st.lane[t.mint];
  const slow = tokens.filter(t => !(vaults[t.mint] && vaults[t.mint].a.length) && now - (lane[t.mint] || 0) >= LANE_EVERY)
    .sort((a, b) => (lane[a.mint] || 0) - (lane[b.mint] || 0)).slice(0, LANE_MAX);
  const slowAddrs = [...new Set(slow.flatMap(t => [t.mint, t.pool].filter(Boolean)))];

  const keep = new Set([...accts, ...tokens.flatMap(t => [t.mint, t.pool])]);
  const cur = {};
  for (const [a, s] of Object.entries(st.cur)) if (keep.has(a)) cur[a] = s;
  const out = { txs: [], skipped: 0, again: [], rpc, diag: { rows: [], warn: findErr, moved: moved.length, accounts: accts.length, slow: slowAddrs.length, slim } };
  const max = slim ? SLIM_TX : TX_MAX;
  const take = r => {
    out.txs.push(...r.txs); out.skipped += r.skipped; out.again.push(...r.again); out.rpc = r.rpc || out.rpc;
    out.diag.rows.push(...r.diag.rows); if (r.diag.warn) out.diag.warn = r.diag.warn; if (r.diag.txs) out.diag.txs = r.diag.txs;
    cu += CU.getSignaturesForAddress * r.diag.rows.length + CU.getTransaction * (+String(r.diag.txs || '0').split(':')[0] || 0);
    Object.assign(cur, r.next);
  };
  if (reads.length || retry.length) {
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
      if (wasMoved && n === 0) { due[a] = (due[a] || 0) + 1; if (due[a] >= 3) { bal[a] = fresh[a]; delete due[a]; } return; }
      bal[a] = fresh[a];
      if (wasMoved) due[a] = 1; else delete due[a];
    });
  }
  if (slowAddrs.length && !out.failed) {
    try {
      take(await poll(slowAddrs, cur, eps, { now, seen, fetcher, max, prefer: new Set(slow.map(t => t.pool).filter(Boolean)) }));
      for (const t of slow) lane[t.mint] = now;
    } catch (e) { out.failed = e; }
  }
  return { ...out, st: { cur, bal, first, vaults, due, lane, cu: spend(st.cu, cu, now) } };
}
