/* Pricing a chain's tokens a slice at a time — Base and Robinhood Chain.

   DexScreener prices thirty addresses a request and refuses the Worker often
   (its limit is per IP, and Cloudflare's are shared), so a chain is swept: six
   requests a tick, each answer kept, and the map reads what is kept.

   Two bugs put this here on 2026-12-21:

   - **Base refreshed the same tokens for ever.** The slice was "every live
     token older than twelve minutes, in insertion order, up to 180", and by
     the time the first 180 were done they were old again — so with 682 live
     tokens the last few hundred were never read again. Nothing said so: half
     the map was right to 0.4% and a tenth of it was 60% off.
   - **Robinhood priced all 900 addresses in one build** — thirty requests —
     and a build DexScreener half-refused was thrown away whole, so the tab
     served a copy seventeen hours old.

   So the oldest go first, in three shares: the tokens the map draws, the rest
   of the live ones, and addresses not known to trade yet. An unused share
   passes to the others. A refused request changes nothing about its tokens
   except that they are still the oldest next time. */

import { tfetch } from './tfetch.mjs';
import { txnsOf } from './core.mjs';

const DEXS = 'https://api.dexscreener.com';
const HEAD = { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) pumpbubble.fun/1.0' };

export const BATCH = 30, BATCHES_PER_TICK = 6;
export const MAP_ROWS = 220;                 // what a chain's tab draws
const TOP_TTL = 9 * 60_000;                  // a token on the map is due again
const REST_TTL = 30 * 60_000;                // a live one below it
const DEAD_TTL = 6 * 3_600_000;              // no pool: ask again later, it may list
/* A price this old is not shown, and a token DexScreener has answered "no
   pool" about for this long is no longer live. */
export const ROW_MAX_MS = 24 * 3_600_000;

const norm = a => String(a || '').toLowerCase();
const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };
const pick = v => (v == null || !Number.isFinite(+v)) ? null : +v;
const seen = v => Math.max(v.at || 0, v.ck || 0);     // last answered, priced or not

/* Which addresses this tick asks about. Pure, so the shares can be tested. */
export function pickDue({ live = {}, dead = {}, all = [], seeds = [], cursor = 0 }, now, max = BATCH * BATCHES_PER_TICK) {
  const due = [], took = new Set();
  const push = a => { if (due.length < max && !took.has(a)) { took.add(a); due.push(a); return true; } return false; };
  for (const a of seeds) if (!live[a] || now - seen(live[a]) > TOP_TTL) push(a);

  const ranked = Object.keys(live).sort((a, b) => (live[b].mcap || 0) - (live[a].mcap || 0));
  const oldest = (list, ttl) => list.filter(a => now - seen(live[a]) > ttl).sort((a, b) => seen(live[a]) - seen(live[b]));
  const top = oldest(ranked.slice(0, MAP_ROWS), TOP_TTL);
  const rest = oldest(ranked.slice(MAP_ROWS), REST_TTL);
  const fresh = [];
  let next = cursor;
  for (let i = 0; i < all.length && fresh.length < max; i++) {
    const at = (cursor + i) % all.length, a = all[at];
    if (live[a] || (dead[a] && now - dead[a] <= DEAD_TTL)) continue;
    fresh.push([a, (at + 1) % all.length]);
  }
  const share = Math.floor(max / 4);
  let f = 0;
  const takeFresh = n => { for (; f < fresh.length && n > 0; f++) if (push(fresh[f][0])) { next = fresh[f][1]; n--; } };
  for (const a of top.splice(0, max - 2 * share)) push(a);
  for (const a of rest.splice(0, share)) push(a);
  takeFresh(share);
  for (const a of top) push(a);
  for (const a of rest) push(a);
  takeFresh(max);
  return { due, cursor: next };
}

export function recOf(p, now) {
  const pc = p.priceChange || {};
  return {
    sym: String((p.baseToken && p.baseToken.symbol) || '').slice(0, 12),
    name: String((p.baseToken && p.baseToken.name) || '').slice(0, 48),
    img: (p.info && typeof p.info.imageUrl === 'string') ? p.info.imageUrl : '',
    mcap: num(p.marketCap) || num(p.fdv),
    vol: num(p.volume && p.volume.h24),
    liq: num(p.liquidity && p.liquidity.usd),
    price: num(p.priceUsd),
    created: num(p.pairCreatedAt),
    pc: { m5: pick(pc.m5), h1: pick(pc.h1), h6: pick(pc.h6), h24: pick(pc.h24) },
    txns: txnsOf(p),
    volH1: num(p.volume && p.volume.h1),
    at: now,
  };
}

/* One tick. `cache` ({live, dead, seeds, cursor}) is updated in place; the
   caller saves it. Counts come back so a scheduled run says what it did. */
export async function sweepTick(chain, cache, all, { now = Date.now(), fetcher = fetch, batches = BATCHES_PER_TICK } = {}) {
  const { live, dead } = cache;
  const { due, cursor } = pickDue({ live, dead, all, seeds: cache.seeds || [], cursor: cache.cursor || 0 }, now, batches * BATCH);
  const count = () => Object.keys(live).length;
  if (!due.length) return { priced: 0, live: count(), note: 'all fresh', changed: false };

  const parts = [];
  for (let i = 0; i < due.length; i += BATCH) parts.push(due.slice(i, i + BATCH));
  let ok = 0, failed = 0, why = '', priced = 0, added = 0, gone = 0;
  for (let i = 0; i < parts.length; i += 3) {
    const group = parts.slice(i, i + 3);
    const res = await Promise.allSettled(group.map(async part => {
      const r = await tfetch(DEXS + '/tokens/v1/' + chain + '/' + part.join(','), { headers: HEAD }, 9000, fetcher);
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (!Array.isArray(j)) throw new Error('shape');
      return j;
    }));
    let good = 0;
    res.forEach((r, gi) => {
      if (r.status !== 'fulfilled') { failed++; if (!why) why = String((r.reason && r.reason.message) || r.reason).slice(0, 40); return; }
      good++; ok++;
      /* a token can sit in several pools; the deepest is the one somebody
         could actually trade against */
      const best = new Map();
      for (const p of r.value) {
        const a = p && p.baseToken && norm(p.baseToken.address);
        if (!a) continue;
        const q = best.get(a);
        if (!q || num(p.liquidity && p.liquidity.usd) > num(q.liquidity && q.liquidity.usd)) best.set(a, p);
      }
      for (const a of group[gi]) {
        const p = best.get(a);
        if (p) { if (!live[a]) added++; live[a] = recOf(p, now); delete dead[a]; priced++; }
        else if (!live[a]) dead[a] = now;
        else if (now - (live[a].at || 0) > ROW_MAX_MS) { delete live[a]; dead[a] = now; gone++; }
        else live[a].ck = now;               // answered: no pool today. Not asked again until its turn
      }
    });
    if (!good) { failed += Math.max(0, parts.length - i - group.length); break; }   // refusing: stop asking
  }
  if (ok) { cache.cursor = cursor; cache.at = now; }
  return { priced, added, gone, live: count(), dead: Object.keys(dead).length, asked: due.length, ok, failed, why, changed: ok > 0 };
}

/* The sweep routes are public, so a second call inside two minutes does
   nothing: it would spend DexScreener's patience and a KV write. */
export const tooSoon = (at, now = Date.now()) => now - (at || 0) < 2 * 60_000;

/* The rows a map may draw: priced within a day. */
export const freshRecs = (live, now = Date.now()) =>
  Object.entries(live || {}).filter(([, v]) => v && v.sym && v.mcap > 0 && now - (v.at || 0) < ROW_MAX_MS);

/* Live records from a shared snapshot's rows, for a chain swept for the first
   time: the map's own tokens are priced first, and stay on it meanwhile. */
export function recsFromSnap(snap) {
  const live = {};
  for (const t of (snap && snap.tokens) || []) {
    const a = norm(t.addr);
    if (!/^0x[0-9a-f]{40}$/.test(a) || !(t.mcap > 0)) continue;
    let img = '';
    try { img = new URL(t.img || '', 'https://x').searchParams.get('u') || ''; } catch { img = ''; }
    const pc = t.pc || {};
    live[a] = { sym: t.sym, name: t.name, img, mcap: t.mcap, vol: t.vol || 0, liq: t.liq || 0, price: t.price || 0, created: t.created || 0,
      pc: { m5: pick(pc.m5), h1: pick(pc.h1), h6: pick(pc.h6), h24: pick(pc.h24) }, txns: t.txns || null, volH1: t.volH1 || 0, at: snap.ts || 0 };
  }
  return live;
}
