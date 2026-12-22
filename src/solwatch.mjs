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
export function pickNew(rows, cursors = {}, { now = Date.now(), seen = null, max = TX_MAX, prefer = null } = {}) {
  const next = { ...cursors };
  const found = new Map();
  for (const [addr, list] of Object.entries(rows || {})) {
    if (!Array.isArray(list) || !list.length || !list[0] || !list[0].signature) continue;
    const first = !cursors[addr];
    next[addr] = list[0].signature;
    if (first) continue;
    const pref = !!(prefer && prefer.has(addr));
    for (const r of list) {
      if (!r || !r.signature || r.err) continue;
      if (r.blockTime && now / 1000 - r.blockTime > MAX_AGE_S) continue;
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
    const e = new Error('429 ' + host(url)); e.limited = true; throw e;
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
export async function poll(addrs, cursors, eps, { now = Date.now(), seen = null, retry = [], prefer = null, fetcher = fetch } = {}) {
  if (!addrs.length) return { txs: [], next: {}, skipped: 0, again: [], rpc: '', diag: { rows: [], warn: '' } };
  const reqs = addrs.map((a, i) => ({
    jsonrpc: '2.0', id: i + 1, method: 'getSignaturesForAddress',
    params: [a, cursors[a] ? { limit: SIG_LIMIT, until: cursors[a], commitment: 'confirmed' } : { limit: 1, commitment: 'confirmed' }],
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
  const picked = pickNew(rows, keep, { now, seen, prefer });
  const { sigs, next } = picked;
  let skipped = picked.skipped;
  const all = [...new Set(retry.concat(sigs))];
  const want = all.slice(0, TX_MAX + 5);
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
