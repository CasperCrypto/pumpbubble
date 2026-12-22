/* ==========================================================================
   pumpbubble.fun — Base

   Base is a large chain and none of the usual doors open onto it. Its own
   Blockscout instance answers 503 (eth.blockscout.com is fine from the same
   code, so it is Base's instance and not us). GeckoTerminal ranks it properly
   and 429s Cloudflare's shared egress on every request, as it does for every
   other chain. DexScreener knows what everything is worth and still has no
   chain-wide listing: sixteen searches turned up twenty-seven unique Base
   tokens, because each query comes back as one ticker's clones.

   What Base does have, and Robinhood Chain did not, is a **canonical list**.
   CoinGecko publishes one per platform as a static file — 2,677 Base tokens
   with addresses — from tokens.coingecko.com rather than their rate-limited
   API. It is a curated universe rather than a ranking, which is exactly the
   half we were missing: DexScreener supplies the ranking.

   That ordering matters for more than convenience. Discovery by search returns
   whatever shares a name with a search term, which on any memecoin chain means
   a swarm of clones of whatever is currently hot. Starting from a list somebody
   maintains means a token has to have been listed before it can appear at all.

   Pricing 2,677 addresses is ninety DexScreener requests, far too many for one
   build, so it is swept (src/chainsweep.mjs): each cron tick prices a slice and
   caches it, and the map reads the cache, so it never waits for any of this.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { sweepTick, freshRecs, tooSoon } from './chainsweep.mjs';

const LIST = 'https://tokens.coingecko.com/base/all.json';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) pumpbubble.fun/1.0';
const HEAD = { accept: 'application/json', 'user-agent': UA };

export const KEY = 'basechain';
export const UNIVERSE_KEY = 'baseuni';

/* The list barely changes day to day and is half a megabyte. */
const UNIVERSE_TTL = 24 * 60 * 60 * 1000;

const norm = a => String(a || '').toLowerCase();
const isAddr = a => /^0x[0-9a-f]{40}$/.test(norm(a));

async function jget(url, ms = 15000) {
  const r = await tfetch(url, { headers: HEAD }, ms);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

/* ------------------------------------------------------------------ universe */

export async function loadUniverse(store) {
  try {
    const u = await store.get(UNIVERSE_KEY);
    if (u && Array.isArray(u.addrs) && u.addrs.length) return u;
  } catch { /* fall through and refetch */ }
  return null;
}

export async function refreshUniverse(store, force = false) {
  const have = await loadUniverse(store);
  /* a record from before logos were kept is read again once, so art arrives today */
  if (!force && have && have.logos && (Date.now() - (have.at || 0)) < UNIVERSE_TTL) {
    return { universe: have.addrs.length, cached: true };
  }
  let list;
  try { list = await jget(LIST, 20000); }
  catch (e) { return { universe: have ? have.addrs.length : 0, error: 'list ' + (e.message || 'fail') }; }

  const seen = new Set();
  const addrs = [];
  /* The list carries a logo for every token (2,846 of 2,846 on 2026-10-08)
     while DexScreener had none for a quarter of the map. Kept as CoinGecko's
     image path only, the shared prefix stripped, to keep the record small. */
  const logos = {};
  for (const t of (list && list.tokens) || []) {
    const a = norm(t.address);
    if (!isAddr(a) || seen.has(a)) continue;
    seen.add(a);
    addrs.push(a);
    const path = logoPath(t.logoURI);
    if (path) logos[a] = path;
  }
  if (!addrs.length) return { universe: have ? have.addrs.length : 0, error: 'list empty' };

  const next = { at: Date.now(), addrs, logos };
  try { await store.put(UNIVERSE_KEY, next); } catch { /* next tick retries */ }
  return { universe: addrs.length, cached: false };
}

/* CoinGecko image paths: 'https://assets.coingecko.com/coins/images/53669/thumb/x.jpeg?…'
   is kept as '53669/x.jpeg?…' and served at the large size — the thumb is 25
   pixels, smaller than most bubbles draw it. */
const CG_IMG = /^https:\/\/(?:assets|coin-images)\.coingecko\.com\/coins\/images\/(\d+)\/(?:thumb|small|large)\/([^\s]+)$/;
export function logoPath(uri) {
  const m = CG_IMG.exec(String(uri || ''));
  return m ? m[1] + '/' + m[2] : '';
}
export function logoUrl(path) {
  return path ? 'https://coin-images.coingecko.com/coins/images/' + path.replace('/', '/large/') : '';
}

/* -------------------------------------------------------------------- cache */

const EMPTY = { live: {}, dead: {}, seeds: [], cursor: 0, at: 0 };

export async function loadCache(store) {
  try {
    const c = await store.get(KEY);
    if (!c || typeof c !== 'object') return { ...EMPTY };
    return {
      live: c.live && typeof c.live === 'object' ? c.live : {},
      dead: c.dead && typeof c.dead === 'object' ? c.dead : {},
      seeds: Array.isArray(c.seeds) ? c.seeds : [],
      cursor: c.cursor || 0,
      at: c.at || 0,
    };
  } catch { return { ...EMPTY }; }
}

/* Pin an address so it is priced and mapped whatever the sweep has reached. */
export async function seed(store, addrs) {
  const c = await loadCache(store);
  const good = (addrs || []).map(norm).filter(isAddr);
  const seeds = [...new Set([...(c.seeds || []), ...good])];
  try { await store.put(KEY, { ...c, seeds }); } catch { return { seeds: c.seeds.length, added: 0 }; }
  return { seeds: seeds.length, added: seeds.length - c.seeds.length };
}

/* One tick's worth of sweeping (src/chainsweep.mjs: the oldest first). */
export async function sweep(store, opts = {}) {
  const uni = await loadUniverse(store);
  if (!uni) return { skipped: 'no universe' };
  const c = await loadCache(store);
  if (tooSoon(c.at, opts.now)) return { skipped: 'swept a moment ago' };
  const { changed, ...r } = await sweepTick('base', c, uni.addrs, opts);
  if (changed) { try { await store.put(KEY, c); } catch { /* next tick retries */ } }
  return r;
}

/* Build the map from what is cached. Never fetches, so the map is never
   waiting on a sweep. */
export async function baseTokens(store, limit = 220) {
  if (!store) return [];
  const c = await loadCache(store);
  /* the list's logo where DexScreener has no picture */
  const uni = await loadUniverse(store).catch(() => null);
  const logos = (uni && uni.logos) || {};
  const rows = [];
  for (const [addr, v] of freshRecs(c.live)) {
    rows.push({
      id: 'base:' + addr,
      mint: '',                       // no Solana mint; the contract is the id
      /* Stamped on the token, not inferred later. A boost order read the chain
         off the address format and guessed "base" for everything EVM, which
         labelled a Robinhood Chain token as Base inside a payment record. */
      chain: 'base',
      addr,
      sym: v.sym,
      name: v.name || v.sym,
      rawImg: v.img || logoUrl(logos[addr]),
      img: '',
      mcap: v.mcap,
      ath: 0,
      vol: v.vol,
      liq: v.liq,
      price: v.price,
      created: v.created,
      txns: v.txns || null,
      volH1: v.volH1 || 0,
      pc: { ...v.pc, d7: null, d30: null, y1: null },
      at: v.at,                       // when it was priced; buildSnapshot dates the feed by it
    });
  }
  rows.sort((a, b) => b.mcap - a.mcap);

  /* Pinned tokens are never ranked off. $MAC is priced correctly at $256k and
     sat outside the top 220 by market cap, so pinning it put it in the cache
     and still not on the map — which is not what pinning means. */
  const pinned = new Set(c.seeds || []);
  const out = rows.slice(0, limit);
  if (pinned.size) {
    const have = new Set(out.map(t => t.addr));
    for (const t of rows) {
      if (pinned.has(t.addr) && !have.has(t.addr)) out.push(t);
    }
  }
  return out;
}
