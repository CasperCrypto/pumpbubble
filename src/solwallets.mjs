/* ==========================================================================
   pumpbubble.fun — followed wallets, watched by their money

   The wallet tracker lived on a Helius webhook: every transaction of every
   followed wallet, delivered to the site. Helius's free credits ran out
   ("helius 429 max usage reached", 2026-12-23) and nobody was told anything:
   three people following the top traders and one followed wallet heard silence.

   The buy watcher (solwatch.mjs) already asks for up to a hundred balances in
   one request, and it uses about thirty. A wallet costs three more — its SOL,
   its wrapped SOL, its USDC — and no extra request. When the money moves, the
   trade is in a block between two looks, which is how the buys are read too.

   **Money, not transactions.** Measured on pump.fun's ten best traders that
   day: 100 to 1,000 transactions a day name each of them and most are somebody
   else's — dust sent to a famous address, copies of it. Of eight read from the
   #1 trader none was a trade. Their SOL does not move for those, so they cost
   nothing here. Followers of the top traders hear about entries and full exits
   of 1 SOL or more, so a smaller move of theirs is not looked into at all.

   A wallet has a share of the day's blocks, and all of them together under a
   fifth of what the plan allows (the buys were spending about 54,000 requests
   a day of 80,000 when this was added): the groups' buy alerts come first.
   ========================================================================== */

import { ata } from './solata.mjs';

export const WSOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const WALLETS_MAX = 24;                     // 72 accounts; with the coins' own, at most a second request
export const WALLET_DAY = 15_000;                  // blocks a day for all of them
export const SMART_DAY = 10_000;                   // and past this only for the ones people named
export const LIMITS = {
  /* a wallet somebody follows by name: every trade worth more than its fees */
  named: { sol: 5_000_000n, usd: 500_000n, share: 4_000 },
  /* one of pump.fun's best: just under the 1 SOL a follower is told about */
  smart: { sol: 900_000_000n, usd: 80_000_000n, share: 2_000 },
};

/* The list to watch: { w, kind, a: [wallet, its wrapped SOL, its USDC] }.
   Named ones first, and a wallet that is both is named. `prev` spares the
   address arithmetic for those already known. */
export async function walletList(named = [], smart = [], prev = []) {
  const known = new Map((prev || []).map(x => [x.w, x.a]));
  const kinds = new Map([...smart.map(w => [w, 'smart']), ...named.map(w => [w, 'named'])]);
  const order = [...new Set([...named, ...smart])].slice(0, WALLETS_MAX);
  return Promise.all(order.map(async w => ({ w, kind: kinds.get(w), a: known.get(w) || [w, await ata(w, WSOL), await ata(w, USDC)] })));
}

const abs = n => (n < 0n ? -n : n);
const lamports = v => BigInt((v && v.lamports) || 0);

/* What a look says about each wallet. `got` is account → what was answered
   (undefined: not read this time, null: no such account), `slotOf` the slot it
   was read at, `units` reads a token balance. Answers the new balances and the
   wallets whose money moved enough to look into. A first look only remembers. */
export function walletMoves(list, was0, got, slotOf, units, now = Date.now()) {
  const next = {}, moved = [];
  for (const { w, kind, a } of list) {
    const was = was0 && was0[w], vals = a.map(x => got.get(x));
    if (vals.some(v => v === undefined)) { if (was) next[w] = was; continue; }
    const t = Math.min(...a.map(slotOf));
    if (was && t < was.t) { next[w] = was; continue; }                       // a node running behind the last one
    const s = lamports(vals[0]) + lamports(vals[1]);
    const u = vals[2] && vals[2].data ? units(vals[2].data[0]) : 0n;
    next[w] = { s: String(s), u: String(u), t, at: Math.floor(now / 1000) };
    if (!was) continue;
    const ds = s - BigInt(was.s), du = u - BigInt(was.u), lim = LIMITS[kind] || LIMITS.smart;
    if (abs(ds) >= lim.sol || abs(du) >= lim.usd) moved.push({ w, kind, ds, from: was.t, to: t, since: was.at });
  }
  return { next, moved };
}

/* Which of them there is room for today: `by` is what each has had. */
export function affordable(moved, by = {}, { slim = false, spent = false } = {}) {
  if (spent) return [];
  const cut = slim ? 4 : 1;
  let all = 0;
  for (const [k, n] of Object.entries(by)) if (k.startsWith('w:')) all += n;
  return moved.filter(m => all <= (m.kind === 'named' ? WALLET_DAY : SMART_DAY) / cut && (by['w:' + m.w] || 0) <= (LIMITS[m.kind] || LIMITS.smart).share / cut);
}

/* How much of a wallet's SOL one transaction moved, wrapped included, or null
   when it is not in it. A failed one still took its fee. */
export function solMoved(t, accts) {
  const keys = (t && t.transaction && t.transaction.accountKeys) || [], m = (t && t.meta) || {};
  let d = 0n, seen = false;
  keys.forEach((k, i) => {
    if (!k || !accts.includes(k.pubkey)) return;
    seen = true;
    d += BigInt((m.postBalances || [])[i] || 0) - BigInt((m.preBalances || [])[i] || 0);
  });
  return seen ? d : null;
}
