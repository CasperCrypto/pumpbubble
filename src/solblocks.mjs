/* ==========================================================================
   pumpbubble.fun — buys read out of whole blocks

   The buy watcher sees a pool's balance move, and then has to find the trades
   behind it. The usual question is "which transactions touched this address"
   (getSignaturesForAddress). Chainstack's free plan — the operator's own link,
   2026-12-22 — answers it with "Archive, Debug and Trace requests are not
   available on your current plan", while a recent block is an ordinary request
   there: one unit "regardless of how much data the response contains"
   (docs.chainstack.com/docs/request-units). And a block holds the trades.

   So the two balance reads bracket the trade: the first is good as of one
   slot, the second as of a later one, and whatever moved the balance is in a
   block between them. Those blocks are read newest first, a few at a time, and
   the reading stops as soon as the trades found add up to the whole move.

   **Buys first.** On active coins nine moves in ten are sales and arbitrage
   (measured: 37 trades, 3 buys), and reading blocks for those left no time for
   the buys. Tokens that left a coin's pools, all of them counted together, are
   somebody's buy; tokens that came back are a sale, and an arbitrage between
   two pools comes to nothing. The first kind is read in full, the others — a
   buy may still sit beside a bigger sale — only while the poll is young.

   Measured on the free plan, 2026-12-22: 1.3–6.8 MB of JSON a block, 0.05–0.35 s
   each, 2–25 ms to parse; 4.3 slots a second; and twelve buys of twelve read
   the same out of a block as out of getTransaction.

   **What it can and cannot keep up with.** The plan allows five requests a
   second and the chain makes 4.3 blocks a second, so a coin that trades every
   few seconds all day cannot be followed trade by trade: it would take every
   block there is. Each token therefore has a share of the day's blocks — about
   an hour of non-stop trading — and past it is sampled, its newest blocks a few
   times a minute. A quiet coin never gets near its share and misses nothing.
   The blocks left out are counted (`blocksLeft` in the status).

   Pure apart from fetch, which is an argument (scripts/solblocks.test.mjs).
   ========================================================================== */

import { parseBuys, parseWalletSwaps } from '../public/js/solbuy.mjs';
import { solMoved } from './solwallets.mjs';
import { tfetch } from './tfetch.mjs';

export const BLOCK_OPTS = { encoding: 'json', transactionDetails: 'accounts', rewards: false, maxSupportedTransactionVersion: 1, commitment: 'confirmed' };
export const BLOCK_MAX = 28;             // blocks a poll: the free plan allows fifty requests an alarm, alerts included
export const BLOCK_SPAN = 100;           // how far back one move is looked for: a poll that ran long leaves a gap wider than BLOCK_MAX
export const CARRY_SLOTS = 400;          // a block still waiting after about a minute and a half is let go
export const BLOCK_LOW = 8;               // of them, for moves that do not look like a buy
export const BLOCK_LANES = 4;            // at once, and that many a second
export const BLOCK_GAP_MS = 1100;
export const BLOCK_TRIES = 3;            // a block nobody could give is asked for again on the next polls
export const DAY_REQ = 80_000;           // of the 100,000 a day that three million a month comes to
export const SHARE = 12_000;             // blocks a day read in full for one token
export const SAMPLE_BLOCKS = 2, SAMPLE_EVERY = 15_000;

/* A refusal that is about the plan, not about the moment: asking again will
   not change it. Chainstack says "not available on your current plan" and
   "Method requires plan upgrade". */
export const NOT_IN_PLAN = /not available on your (current )?plan|requires? (a )?(paid )?plan|plan upgrade|upgrade your plan/i;

/* One transaction of a block in the shape getTransaction gives, which is the
   one parseBuys reads. Signers come first in both. */
export function asTx(t, block, slot) {
  const keys = (t && t.transaction && t.transaction.accountKeys) || [];
  const signed = keys.filter(k => k && k.signer);
  return { slot, blockTime: block.blockTime || 0, meta: t.meta, transaction: { signatures: t.transaction.signatures || [],
    message: { header: { numRequiredSignatures: signed.length }, accountKeys: signed.concat(keys.filter(k => k && !k.signer)).map(k => k.pubkey) } } };
}

const amt = list => { const m = new Map(); for (const e of list || []) if (e) { try { m.set(e.accountIndex, BigInt((e.uiTokenAmount && e.uiTokenAmount.amount) || 0)); } catch { /* not a number: no balance */ } } return m; };

/* Which of `accts` this transaction moved, and by how much. */
export function moves(t, accts) {
  const out = new Map(), keys = (t && t.transaction && t.transaction.accountKeys) || [], meta = (t && t.meta) || {};
  if (meta.err) return out;
  let pre = null, post = null;
  keys.forEach((k, i) => {
    if (!k || !accts.has(k.pubkey)) return;
    pre = pre || amt(meta.preTokenBalances); post = post || amt(meta.postTokenBalances);
    const d = (post.get(i) || 0n) - (pre.get(i) || 0n);
    if (d !== 0n) out.set(k.pubkey, d);
  });
  return out;
}

/* One block, or null for a slot in which none was made. Most blocks hold none
   of our accounts, and those are not parsed at all. */
const SKIPPED = /skipped|missing in long-term/i;
export async function readBlock(url, slot, accts, fetcher = fetch, ms = 8000) {
  const r = await tfetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'pumpbubble.fun/1.0' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBlock', params: [slot, BLOCK_OPTS] }) }, ms, fetcher);
  const txt = await r.text();
  const good = r.status === 200 && txt.includes('"transactions"');
  if (good && !accts.some(a => txt.includes(a))) return { blockTime: 0, transactions: [] };
  let j = null;
  try { j = JSON.parse(txt); } catch { /* an HTML error page, or cut short */ }
  if (j && j.result) return j.result;
  const msg = String((j && j.error && (j.error.message || JSON.stringify(j.error))) || (j && j.result === null ? 'skipped' : txt.slice(0, 120)));
  if (SKIPPED.test(msg)) return null;
  const e = new Error(new URL(url).host + ' ' + r.status + ' block: ' + msg.replace(/https?:\/\/\S+/g, '').trim().slice(0, 100));
  if (r.status === 429 || /too many requests|rate limit|rps limit/i.test(msg)) e.limited = true;
  throw e;
}

/* The buys in a set of blocks. `jobs` is slot → the accounts to look for in it;
   `left` is account → how much of its move is still unexplained (absent for a
   block carried over from an earlier poll, which is simply read). `mintOf` is
   account → mint; `prio` the accounts whose move looks like a buy (all, when
   not given) — the rest are read only until `low` blocks. `wal` is followed
   wallet → its SOL accounts: their blocks come after every buy's, and `left`
   is then lamports. Answers the transactions that hold a buy (`m`) or a
   followed wallet's trade (`w`), oldest first; the
   blocks nobody could give and the ones there was no room for (`rest`), both for
   next time, with `left` changed in place; and how many were read.

   `rest` used to be let go as old news. The first evening on the live site
   showed why not (2026-12-23): reading 28 blocks takes eight seconds, the next
   look then spans 48, and a coin that trades once an hour lost its one buy to
   a busier neighbour's poll. */
export async function scan(url, jobs, left, mintOf, { fetcher = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), max = BLOCK_MAX, clock = Date.now, used = 0, prio = null, low = BLOCK_LOW, wal = new Map() } = {}) {
  const open = a => !left.has(a) || left.get(a) !== 0n;
  const first = a => !wal.has(a) && (!prio || prio.has(a));
  const wanted = slot => [...jobs.get(slot)].some(a => open(a) && first(a));
  const walleted = slot => wal.size > 0 && [...jobs.get(slot)].some(a => open(a) && wal.has(a));
  const queue = [...jobs.keys()].sort((a, b) => b - a);
  const hits = [], missed = new Map();
  let read = 0, asked = 0, wasked = 0, last = null;      // wasked: asked for because of a followed wallet alone
  while (queue.length && asked < max) {
    const part = [], lanes = asked ? BLOCK_LANES : Math.max(1, BLOCK_LANES - used);    // the balances were asked for in this same second
    while (queue.length && part.length < lanes && asked + part.length < max) {
      let k = queue.findIndex(wanted);
      const forWallet = k < 0 && (k = queue.findIndex(walleted)) >= 0;
      if (k < 0 && asked + part.length < low) k = queue.findIndex(s => [...jobs.get(s)].some(open));
      if (k < 0) break;
      if (forWallet) wasked++;
      const slot = queue.splice(k, 1)[0];
      part.push({ slot, accts: [...jobs.get(slot)].filter(open) });      // whatever else is open in it is read too
    }
    if (!part.length) break;
    const t0 = clock();
    asked += part.length;
    const got = await Promise.all(part.map(p => readBlock(url, p.slot, p.accts, fetcher).then(b => ({ b }), e => ({ e }))));
    let refused = null;
    got.forEach(({ b, e }, i) => {
      const { slot, accts } = part[i];
      if (e) { last = e; if (e.limited) refused = e; missed.set(slot, accts); return; }
      read++;
      const want = new Set(accts.filter(a => !wal.has(a))), who = accts.filter(a => wal.has(a));
      ((b && b.transactions) || []).forEach((t, n) => {
        const mv = moves(t, want), mine = [];
        for (const [a, d] of mv) if (left.has(a)) left.set(a, left.get(a) - d);
        for (const w of who) {
          const d = solMoved(t, wal.get(w));
          if (d === null) continue;
          mine.push(w);
          if (left.has(w)) left.set(w, left.get(w) - d);
        }
        if (!mv.size && !mine.length) return;
        const tx = asTx(t, b, slot), buys = mv.size ? parseBuys(tx, new Set([...mv.keys()].map(a => mintOf.get(a)))) : [];
        const swaps = mine.length ? parseWalletSwaps(tx, new Set(mine)) : [];
        /* the size is for choosing the biggest when there are too many: dollars
           there at a hundred and fifty to the SOL, and printed nowhere */
        if (buys.length || swaps.length) hits.push({ slot, n, tx, m: buys.length > 0, w: swaps.length > 0, sol: Math.max(0, ...buys.map(x => (x.usd ? x.usd / 150 : x.sol))) });
      });
    });
    if (refused && !read) break;                            // it is not answering at all: the caller tries later
    if (queue.length) await wait(refused ? Math.min(4000, BLOCK_GAP_MS * 2) : Math.max(0, BLOCK_GAP_MS - (clock() - t0)));
  }
  for (const [slot, accts] of missed) { const still = accts.filter(open); if (still.length) missed.set(slot, still); else missed.delete(slot); }
  if (!read && last) { last.asked = asked; last.wasked = wasked; throw last; }
  const rest = queue.filter(s => wanted(s) || walleted(s)).map(s => [s, [...jobs.get(s)].filter(a => open(a) && (first(a) || wal.has(a)))]);
  return { hits: hits.sort((a, b) => a.slot - b.slot || a.n - b.n), missed, rest, read, asked, wasked, unread: rest.length, last };
}

/* Which blocks this poll reads: for each moved account, those between its two
   balance reads. A token past its share of the day — or any token that has had
   a quarter of one, once the whole day is ahead of its pace, and every token
   once the day is spent — is sampled. `unread` is how far back the reading
   falls short of the oldest block a token needed.
   `state` is { day, n, by: mint → blocks, at: mint → when last sampled }. */
export function plan(moved, state0, { now = Date.now(), slim = false, spent = false, max = BLOCK_SPAN } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  const state = state0 && state0.day === day ? { day, n: state0.n || 0, by: { ...state0.by }, at: { ...state0.at } } : { day, n: 0, by: {}, at: {} };
  const jobs = new Map(), sampled = new Set();
  const add = (s, a) => { if (!jobs.has(s)) jobs.set(s, new Set()); jobs.get(s).add(a); };
  let left = 0;
  for (const m of moved) {
    const hot = spent || (state.by[m.mint] || 0) > (slim ? SHARE / 4 : SHARE);
    let from = Math.max(m.from + 1, m.to - max + 1);
    if (hot) {
      sampled.add(m.acct);
      if (now - (state.at[m.mint] || 0) < SAMPLE_EVERY) continue;
      from = Math.max(from, m.to - SAMPLE_BLOCKS + 1);
    } else left = Math.max(left, from - (m.from + 1));
    for (let s = m.to; s >= from; s--) add(s, m.acct);
  }
  for (const m of moved) if (sampled.has(m.acct) && now - (state.at[m.mint] || 0) >= SAMPLE_EVERY) state.at[m.mint] = now;
  return { jobs, sampled, state, unread: left };
}

/* What a poll's blocks cost each token that wanted them. */
export function charge(state, asked, mints) {
  const by = { ...state.by }, each = mints.length ? asked / mints.length : 0;
  for (const m of mints) by[m] = Math.round((by[m] || 0) + each);
  return { ...state, n: state.n + asked, by };
}
