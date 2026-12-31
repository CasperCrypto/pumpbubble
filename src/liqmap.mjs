/* The liquidation map: where Hyperliquid positions would be liquidated, read
   from the positions themselves. Asked for on 2026-12-06 ("liquidation maps
   is great"), with "maybe BTC only? what else and why?".

   Why it is measured and not modelled. The heatmaps traders know (CoinGlass
   and the rest) are *estimates*: they take open interest and guess how much
   of it sits at 10×, 25×, 50×, then draw where those guesses would blow up.
   Hyperliquid is the one venue where the positions are public: every
   account's open positions, with the liquidation price the exchange itself
   computed, answer a keyless `clearinghouseState` read. So this map adds up
   real positions — and says what share of the market it has read, because it
   cannot read every account.

   How it reads, measured 2026-12-06 from a cloud machine:
   - the leaderboard (`stats-data.hyperliquid.xyz/Mainnet/leaderboard`) is a
     39 MB pretty-printed JSON file of 47,584 accounts with account value and
     day/week volume. It is scanned as a stream with one pattern, never
     parsed (~60 ms, a few hundred KB held at a time). Kept: accounts that
     traded this week, largest first — the top 600 by value alone had 83 of
     300 with any position, the active ones 351 of 600.
   - each account is one `clearinghouseState` read (weight 2 of the 1,200 a
     minute Hyperliquid allows an IP). The top 600 active accounts held
     **25% of BTC's open interest**, 26% of ETH's, 20% of HYPE's and SOL's.
   - the busiest 400 by week volume add little open interest but most of
     what sits near the price (see `pickAccounts`).
   - so BTC is the headline, and the other coins come with no extra read:
     one account's answer lists every coin it holds. A coin is offered only
     where the read covers enough of it to say something (`MIN_COVER`).

   What a liquidation price is: Hyperliquid's own figure for the account as
   it stands — for a cross-margin account it assumes every other position's
   price stays put, so correlated moves bring it closer. Positions with no
   liquidation price (an account margined well enough that no price takes it
   out) are counted as covered and shown apart, never placed on the chart. */

import { xyzName } from './perps.mjs';
import { tfetch } from './tfetch.mjs';

export const LEADERBOARD = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
export const HL_INFO = 'https://api.hyperliquid.xyz/info';
const UA = 'pumpbubble.fun (+https://pumpbubble.fun)';

export const ACCOUNTS = 800;          // accounts kept by size
export const ACTIVE = 400;            // and by this week's volume
export const PER_TICK = 40;           // account reads per tick
export const LB_EVERY = 24 * 3600e3;  // the leaderboard, once a day
export const BEST_TICK = 5;           // of them the best traders, two reads each
export const BEST_FILL = 12;          // and while many of a new list were never read
export const BEST_POS = 25_000;       // a position smaller than this is not a view
export const STALE_MS = 3 * 3600e3;   // a read older than this is not counted
export const RANGE = 50;              // the chart spans ±50% of the mark
export const STEP = 0.25;             // in bins of a quarter of a percent
export const MIN_COVER = 0.08;        // a coin needs this share of its open interest read
export const MIN_COVERED_USD = 2e6;   // and this much of it
export const COINS_MAX = 8;
export const BIG_MAX = 40;

const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };

/* ---- the leaderboard, as a stream ------------------------------------- */

/* One row of the file, whitespace and all. Day and week volume follow the
   account value inside `windowPerformances`, day first. */
const ROW = /"ethAddress":\s*"(0x[0-9a-fA-F]{40})",\s*"accountValue":\s*"([-0-9.eE+]+)",\s*"windowPerformances":\s*\[\s*\[\s*"day",\s*\{[^}]*?"vlm":\s*"([-0-9.eE+]+)"\s*\}\s*\],\s*\[\s*"week",\s*\{[^}]*?"vlm":\s*"([-0-9.eE+]+)"\s*\}\s*\](?:,\s*\[\s*"month",\s*\{\s*"pnl":\s*"([-0-9.eE+]+)"[^}]*?"vlm":\s*"([-0-9.eE+]+)"\s*\}\s*\],\s*\[\s*"allTime",\s*\{\s*"pnl":\s*"([-0-9.eE+]+)")?/g;

/* Rows from text chunks, carrying the unfinished tail of each chunk into the
   next so a row split across two network packets is still one row. */
export function rowScanner() {
  let buf = '';
  const rows = [];
  const scan = (final) => {
    ROW.lastIndex = 0;
    let m, end = 0;
    while ((m = ROW.exec(buf))) { rows.push([m[1].toLowerCase(), num(m[2]), num(m[3]), num(m[4]), num(m[5]), num(m[6]), num(m[7])]); end = ROW.lastIndex; }
    if (final) { buf = ''; return; }
    /* keep from the last row start not yet matched: anything before it is done */
    const cut = buf.lastIndexOf('"ethAddress"');
    buf = cut >= end ? buf.slice(cut) : buf.slice(end);
    if (buf.length > 1e6) buf = buf.slice(-4096);   // a shape we do not know: never hold the file
  };
  return {
    push(text) { buf += text; scan(false); },
    end() { scan(true); return rows; },
    rows,
  };
}

/* The accounts worth reading. Two kinds, because they answer different
   halves of the question (measured 2026-12-06): the largest accounts that
   traded this week hold the open interest — 800 of them, ~25% of BTC's — but
   run low effective leverage, so most of their liquidations sit 25%+ away.
   The busiest traders by week volume hold little (400 add ~2%) but sit close
   to the price: they put $54M of BTC liquidations within 5% where the
   largest 800 put none. */
export function pickAccounts(rows, n = ACCOUNTS, m = ACTIVE) {
  const big = rows.filter(r => r[1] > 0 && r[3] > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(r => r[0]);
  const seen = new Set(big);
  const busy = rows.filter(r => r[1] > 1000 && r[3] > 0 && !seen.has(r[0])).sort((a, b) => b[3] - a[3]).slice(0, m).map(r => r[0]);
  return [...big, ...busy];
}

/* The month's best: made the most in thirty days, up over their whole life
   too, real money in the account and real trading behind it. An account that
   turns itself over hundreds of times a month is making markets, not taking a
   view, so its position says nothing about where it thinks a price goes. */
export const BEST = 100, BEST_MIN = 1e5, BEST_VOL = 1e6, BEST_TURN = 300;
export function pickBest(rows, n = BEST) {
  return rows.filter(r => r[1] >= BEST_MIN && r[4] > 0 && r[6] > 0 && r[5] >= BEST_VOL && r[5] / r[1] <= BEST_TURN)
    .sort((a, b) => b[4] - a[4]).slice(0, n).map(r => [r[0], Math.round(r[4]), Math.round(r[6]), Math.round(r[1])]);
}

export async function readLeaderboard(fetcher = fetch, ms = 25_000) {
  const r = await tfetch(LEADERBOARD, { headers: { 'user-agent': UA, accept: 'application/json' } }, ms, fetcher);
  if (!r.ok) throw new Error('leaderboard ' + r.status);
  const sc = rowScanner();
  if (r.body && typeof r.body.getReader === 'function') {
    try {
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sc.push(dec.decode(value, { stream: true }));
      }
      sc.push(dec.decode());
    } finally { r.letGo(); }                 // a stream: nothing else clears the time limit (src/tfetch.mjs)
  } else {
    sc.push(await r.text());
  }
  const rows = sc.end();
  if (rows.length < 100) throw new Error('leaderboard: ' + rows.length + ' rows, shape changed?');
  return rows;
}

/* ---- accounts --------------------------------------------------------- */

async function info(body, fetcher = fetch, ms = 9000) {
  const r = await tfetch(HL_INFO, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify(body),
  }, ms, fetcher);
  if (!r.ok) { const e = new Error('hyperliquid ' + r.status); e.status = r.status; throw e; }
  return r.json();
}

/* One account's positions, compact: [coin, side ±1, notional $, liq px | 0,
   entry px, leverage]. Only what the map needs is kept. */
export function shapeAccount(st, dex = '') {
  const out = [];
  for (const ap of (st && st.assetPositions) || []) {
    const p = ap && ap.position;
    if (!p || !p.coin) continue;
    const szi = num(p.szi), n = Math.abs(num(p.positionValue));
    if (!szi || !(n > 0)) continue;
    const coin = String(p.coin);
    if (!(dex ? /^xyz:[A-Za-z0-9]{1,16}$/ : /^[A-Za-z0-9]{1,16}$/).test(coin)) continue;
    const liq = num(p.liquidationPx);
    out.push([coin, szi > 0 ? 1 : -1, Math.round(n), liq > 0 ? liq : 0, num(p.entryPx), num(p.leverage && p.leverage.value) || 0]);
  }
  return out;
}

/* Mark price and open interest ($) per coin, from the market read */
export function shapeMarket(data) {
  const out = {};
  if (!Array.isArray(data) || data.length < 2) return out;
  const uni = (data[0] && data[0].universe) || [], ctxs = data[1] || [];
  uni.forEach((u, i) => {
    const c = ctxs[i];
    if (!u || !c || u.isDelisted) return;
    const mark = num(c.markPx);
    if (!(mark > 0)) return;
    out[u.name] = { mark, oi: num(c.openInterest) * mark, prev: num(c.prevDayPx) || null };
  });
  return out;
}

/* ---- the book --------------------------------------------------------- */

/* The whole state, portable: the Durable Object is only the box and the
   clock (worker/index.js), the dev server keeps one in memory. */
export class LiqBook {
  constructor(store) {
    this.store = store;
    this.s = null;
  }
  async load() {
    if (this.s) return this.s;
    let v = null;
    try { v = await this.store.get('liq'); } catch { /* none yet */ }
    this.s = v && typeof v === 'object' ? v : {};
    this.s.accounts ||= []; this.s.acct ||= {}; this.s.market ||= {};
    this.s.cursor ||= 0; this.s.lbAt ||= 0; this.s.ticks ||= 0;
    return this.s;
  }
  async save() { try { await this.store.put('liq', this.s); this.s.saveErr = ''; } catch (e) { this.s.saveErr = String((e && e.message) || e).slice(0, 160); } }

  /* One step: the leaderboard when it is due (that tick reads nothing else —
     it is the one big download), otherwise the market and the next slice of
     accounts. Returns what it did. */
  async tick(now = Date.now(), fetcher = fetch) {
    const s = await this.load();
    s.ticks++;
    try {
      if (!s.accounts.length || !s.best || now - s.lbAt > LB_EVERY) {
        const rows = await readLeaderboard(fetcher);
        const keep = pickAccounts(rows);
        const set = new Set(keep);
        for (const a of Object.keys(s.acct)) if (!set.has(a)) delete s.acct[a];
        s.accounts = keep; s.lbAt = now; s.lbRows = rows.length; s.cursor = 0;
        s.best = pickBest(rows); s.bcur = 0;
        const top = new Set(s.best.map(b => b[0]));
        for (const a of Object.keys(s.bpos ||= {})) if (!top.has(a)) delete s.bpos[a];
        s.err = ''; s.okAt = now;
        await this.save();
        return { did: 'leaderboard', rows: rows.length, kept: keep.length };
      }
      const market = shapeMarket(await info({ type: 'metaAndAssetCtxs' }, fetcher));
      if (Object.keys(market).length) { s.market = market; s.marketAt = now; }
      const slice = [];
      const unread = s.best.map(b => b[0]).filter(a => !(s.bpos || {})[a]);
      const bn = Math.min(unread.length > BEST_TICK ? BEST_FILL : BEST_TICK, s.best.length), room = PER_TICK - bn * 2;
      for (let i = 0; i < room && i < s.accounts.length; i++) slice.push(s.accounts[(s.cursor + i) % s.accounts.length]);
      let read = 0, failed = 0, lastErr = '', limited = false;
      const said429 = res => res.some(r => r.status === 'rejected' && r.reason && r.reason.status === 429);
      /* ten at a time: a burst of forty from one IP is what a limiter notices */
      for (let i = 0; i < slice.length; i += 10) {
        const part = slice.slice(i, i + 10);
        const res = await Promise.allSettled(part.map(a => info({ type: 'clearinghouseState', user: a }, fetcher)));
        res.forEach((r, j) => {
          if (r.status === 'fulfilled') { s.acct[part[j]] = { at: now, av: Math.round(num(r.value && r.value.marginSummary && r.value.marginSummary.accountValue)), pos: shapeAccount(r.value) }; read++; }
          else { failed++; lastErr = String((r.reason && r.reason.message) || r.reason).slice(0, 120); }
        });
        if (said429(res)) { limited = true; break; }
      }
      /* the best traders, on their own shorter round: crypto and the stock,
         gold and oil market (XYZ) both, or half their view is missing */
      if (!limited) {
        /* the never read first, the rest in turn */
        const turn = Array.from({ length: Math.min(bn, s.best.length) }, (_, i) => s.best[((s.bcur || 0) + i) % s.best.length][0]);
        const part = [...new Set([...unread, ...turn])].slice(0, bn);
        for (let i = 0; i < part.length && !limited; i += 5) {
          const five = part.slice(i, i + 5);
          const res = await Promise.allSettled(five.map(async a => {
            const [c, x] = await Promise.all([info({ type: 'clearinghouseState', user: a }, fetcher), info({ type: 'clearinghouseState', user: a, dex: 'xyz' }, fetcher)]);
            return [...shapeAccount(c), ...shapeAccount(x, 'xyz')].filter(p => p[2] >= BEST_POS);
          }));
          res.forEach((r, j) => { if (r.status === 'fulfilled') (s.bpos ||= {})[five[j]] = { at: now, pos: r.value }; else lastErr = String((r.reason && r.reason.message) || r.reason).slice(0, 120); });
          limited = said429(res);
        }
        s.bcur = ((s.bcur || 0) + Math.max(0, bn - unread.length)) % Math.max(1, s.best.length);
        /* one sum a day, so the page can say what changed since yesterday */
        const day = new Date(now).toISOString().slice(0, 10), sum = bestSum(s, now);
        if (sum.read >= s.best.length * 0.8) {
          (s.bday ||= {})[day] = Object.fromEntries(sum.coins.map(c => [c.coin, [c.ln, c.sn]]));
          for (const d of Object.keys(s.bday).sort().slice(0, -8)) delete s.bday[d];
        }
      }
      s.cursor = (s.cursor + slice.length) % Math.max(1, s.accounts.length);
      s.err = failed && !read ? lastErr : ''; if (read) s.okAt = now;
      s.lastRead = read; s.lastFailed = failed;
      await this.save();
      return { did: 'accounts', read, failed };
    } catch (e) {
      s.err = String((e && e.message) || e).slice(0, 160);
      await this.save();
      return { did: 'error', error: s.err };
    }
  }

  status(now = Date.now()) {
    const s = this.s || {};
    const fresh = Object.values(s.acct || {}).filter(a => now - a.at < STALE_MS).length;
    return { accounts: (s.accounts || []).length, read: fresh, lbAt: s.lbAt || null, lbRows: s.lbRows || null,
      okAt: s.okAt || null, marketAt: s.marketAt || null, err: s.err || '', saveErr: s.saveErr || '', ticks: s.ticks || 0,
      lastRead: s.lastRead ?? null, lastFailed: s.lastFailed ?? null, best: (s.best || []).length, bestRead: Object.keys(s.bpos || {}).length };
  }

  view(coin, now = Date.now()) { return liqView(this.s || {}, coin, now); }
  best(now = Date.now()) { return bestView(this.s || {}, now); }
}

/* ---- what the page draws ---------------------------------------------- */

/* The map for one coin, and the list of coins the read covers well enough.
   Every figure here is a sum of positions read; nothing is extrapolated to
   the part of the market that was not read — coverage says how much that is. */
export function liqView(s, coin = 'BTC', now = Date.now()) {
  const market = s.market || {};
  const accts = Object.entries(s.acct || {}).filter(([, a]) => a && now - a.at < STALE_MS);
  /* per coin: what was read of it */
  const per = {};
  for (const [, a] of accts) {
    for (const p of a.pos || []) {
      const c = p[0];
      const e = per[c] ||= { long: 0, short: 0, n: 0 };
      if (p[1] > 0) e.long += p[2]; else e.short += p[2];
      e.n++;
    }
  }
  const coins = Object.entries(per).map(([c, e]) => {
    const m = market[c];
    const oi = m ? m.oi : 0;
    return { coin: c, long: e.long, short: e.short, n: e.n, oi, cover: oi > 0 ? Math.min(1, (e.long + e.short) / 2 / oi) : null };
  }).filter(c => c.oi > 0 && c.cover >= MIN_COVER && (c.long + c.short) / 2 >= MIN_COVERED_USD)
    .sort((a, b) => (b.coin === 'BTC') - (a.coin === 'BTC') || b.oi - a.oi).slice(0, COINS_MAX);

  const status = {
    accounts: (s.accounts || []).length, read: accts.length, lbAt: s.lbAt || null,
    marketAt: s.marketAt || null, okAt: s.okAt || null, err: s.err || '',
  };
  const m = market[coin];
  if (!m) return { coin, coins, status, map: null };

  const mark = m.mark, nb = Math.round(RANGE / STEP);
  /* bins[i] covers [i*STEP - RANGE, (i+1)*STEP - RANGE) percent from the mark */
  const longB = new Array(nb * 2).fill(0), shortB = new Array(nb * 2).fill(0);
  const longN = new Array(nb * 2).fill(0), shortN = new Array(nb * 2).fill(0);
  let long = 0, short = 0, longSafe = 0, shortSafe = 0, longOut = 0, shortOut = 0, n = 0;
  const big = [];
  const ages = [];
  for (const [addr, a] of accts) {
    let has = false;
    for (const p of a.pos || []) {
      if (p[0] !== coin) continue;
      has = true; n++;
      const [, side, usd, liq, entry, lev] = p;
      if (side > 0) long += usd; else short += usd;
      if (!(liq > 0)) { if (side > 0) longSafe += usd; else shortSafe += usd; continue; }
      let d = (liq / mark - 1) * 100;
      /* a long's liquidation sits below the mark and a short's above; one on
         the wrong side was read before the price moved past it and is due now */
      if (side > 0 && d > 0) d = -STEP / 2;
      if (side < 0 && d < 0) d = STEP / 2;
      if (Math.abs(d) >= RANGE) { if (side > 0) longOut += usd; else shortOut += usd; continue; }
      const i = Math.min(nb * 2 - 1, Math.max(0, Math.floor((d + RANGE) / STEP)));
      if (side > 0) { longB[i] += usd; longN[i]++; } else { shortB[i] += usd; shortN[i]++; }
      big.push({ addr, side, usd, liq, entry, lev, dist: +d.toFixed(2) });
    }
    if (has) ages.push(now - a.at);
  }
  big.sort((x, y) => y.usd - x.usd);
  ages.sort((x, y) => x - y);
  /* cumulative from the mark outward, at the steps a trader asks about */
  const within = (pct, side) => {
    let t = 0;
    for (let i = 0; i < nb * 2; i++) {
      const lo = i * STEP - RANGE, hi = lo + STEP;
      if (side > 0 && hi <= 0 && lo >= -pct) t += longB[i];
      if (side < 0 && lo >= 0 && hi <= pct) t += shortB[i];
    }
    return Math.round(t);
  };
  const steps = [1, 2, 5, 10, 20, 50].map(p => ({ pct: p, long: within(p, 1), short: within(p, -1) }));
  return {
    coin, coins, status,
    map: {
      mark, oi: Math.round(m.oi), prev: m.prev, range: RANGE, step: STEP,
      long: Math.round(long), short: Math.round(short), longSafe: Math.round(longSafe), shortSafe: Math.round(shortSafe),
      longOut: Math.round(longOut), shortOut: Math.round(shortOut), positions: n,
      coverLong: m.oi > 0 ? long / m.oi : null, coverShort: m.oi > 0 ? short / m.oi : null,
      bins: longB.map((v, i) => [Math.round(v), Math.round(shortB[i]), longN[i], shortN[i]]),
      steps,
      big: big.slice(0, BIG_MAX),
      ageMedS: ages.length ? Math.round(ages[ages.length >> 1] / 1000) : null,
      ageMaxS: ages.length ? Math.round(ages[ages.length - 1] / 1000) : null,
    },
  };
}

/* ---- what the best traders hold ---------------------------------------- */

const BEST_STALE = 8 * 3600e3;         // idle, a full round takes under four hours
export function bestSum(s, now = Date.now()) {
  const by = {};
  let read = 0;
  for (const [a] of s.best || []) {
    const r = (s.bpos || {})[a];
    if (!r || now - r.at > BEST_STALE) continue;
    read++;
    for (const [coin, side, usd] of r.pos) {
      const c = by[coin] ||= { coin, ln: 0, sn: 0, lu: 0, su: 0 };
      if (side > 0) { c.ln++; c.lu += usd; } else { c.sn++; c.su += usd; }
    }
  }
  return { read, coins: Object.values(by).sort((x, y) => (y.ln + y.sn) - (x.ln + x.sn) || (y.lu + y.su) - (x.lu + x.su)) };
}
const label = coin => (coin.startsWith('xyz:') ? { name: xyzName(coin.slice(4)).replace(/ \(.*\)$/, ''), tradfi: 1 } : { name: coin });
/* Counted by trader, not by dollar: one whale would otherwise be the view. */
export function bestView(s, now = Date.now()) {
  const sum = bestSum(s, now), days = Object.keys(s.bday || {}).sort(), today = new Date(now).toISOString().slice(0, 10);
  const back = days.filter(d => d < today).slice(-1)[0] || '';
  const was = back ? s.bday[back] : null;
  const coins = sum.coins.filter(c => c.ln + c.sn >= 3).slice(0, 24)
    .map(c => ({ ...c, ...label(c.coin), lu: Math.round(c.lu), su: Math.round(c.su), was: was ? was[c.coin] || [0, 0] : null }));
  const list = (s.best || []).map(([a, m, all, av], i) => {
    const r = (s.bpos || {})[a], ok = r && now - r.at <= BEST_STALE;
    return { a, rank: i + 1, m, all, av, at: ok ? r.at : null, pos: ok ? r.pos.slice().sort((x, y) => y[2] - x[2]).slice(0, 6).map(p => [label(p[0]).name, p[1], p[2], p[4], p[5]]) : null, n: ok ? r.pos.length : null };
  });
  return { of: (s.best || []).length, read: sum.read, lbAt: s.lbAt || null, okAt: s.okAt || null, back, coins, list: list.slice(0, 40), err: s.err || '' };
}

/* What the route accepts as a coin */
export const coinOk = c => typeof c === 'string' && /^[A-Za-z0-9]{1,16}$/.test(c);
