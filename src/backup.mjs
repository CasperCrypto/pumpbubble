/* The backups behind the Stocks, Crypto and Compute tabs.

   On 2026-12-21 the Stocks tab was four days old and so was Compute: Nasdaq's
   screener had stopped answering the Worker, and one source was all each tab
   had. Nothing else free lists every company with a market cap — but nothing
   has to. A market cap is price × shares, and a share count barely moves, so
   the last list Nasdaq gave plus today's price is today's market cap:

       cap now = cap then × (price now ÷ price then)

   with both "then" figures from the same row of the same read. That is
   arithmetic on two measurements, not an estimate, and it is exact until a
   company issues or buys back shares.

   | tab | main | backup | measured 2026-12-21 |
   |---|---|---|---|
   | Stocks | Yahoo's spark endpoint, 20 symbols a call, over Nasdaq's list | Nasdaq's screener | 300 of 300 priced |
   | Crypto | CoinPaprika | Hyperliquid's oracle price (a median of the big exchanges' spot) | 91 of the top 250, 78% of its value; BTC −0.02%, SOL +0.17%, ADA +0.15% |

   **Yahoo leads on Stocks because Nasdaq's prices were a session old.** Read
   at 21:35 UTC on Monday 2026-12-21, 35 minutes after the close, the screener
   still carried Friday's close and Friday's change for every company (AAPL
   $337.76, +2.75%) while Yahoo had Monday's ($342.01, +1.26%). Nasdaq supplies
   the list of companies once a day (refreshStockList in sources.mjs), and its
   prices only when Yahoo refuses. It also spares each build a 2 MB parse.

   What a backup cannot give is null, never carried over: Hyperliquid has no
   1h or 7d and its volume is the perp's, not the coin's. A coin it does not
   list is left out rather than shown at an old price.

   The list to price ("basis") is kept in KV once a day from the main source,
   and taken from the shared snapshots the first time. A snapshot that was
   itself priced from a basis is never one: a row Yahoo missed once would be
   gone for good. */

import { loadSwitches, SWITCHES } from './feedswitch.mjs';
import { HL_INFO } from './perps.mjs';

export const STOCK_BASIS = 'basis:stocks', COIN_BASIS = 'basis:coins';
const DAY = 86_400_000;
/* past this the share counts are too old to stand on */
export const BASIS_MAX_MS = 45 * DAY;
const BASIS_EVERY = DAY;

const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };
const fin = v => v != null && Number.isFinite(+v);

/* ------------------------------------------------------------------- basis */
const slim = (t, top) => ({
  id: t.id, sym: t.sym, name: t.name, px: t.price, mc: t.mcap, ...(top ? { top: 1 } : {}),
  ...(t.untrusted ? { untrusted: 1 } : {}),
  ...(t.sector ? { sector: t.sector } : {}), ...(t.industry ? { industry: t.industry } : {}),
  ...(t.country ? { country: t.country } : {}), ...(t.ipoYear ? { ipoYear: t.ipoYear } : {}),
});
/* `tops` are the tab's own rows, `extra` the ones only Compute draws */
export function basisOf(tops, extra = [], at = Date.now()) {
  const rows = new Map();
  for (const t of tops) if (t && t.price > 0 && t.mcap > 0) rows.set(t.id, slim(t, true));
  for (const t of extra) if (t && t.price > 0 && t.mcap > 0 && !rows.has(t.id)) rows.set(t.id, slim(t, false));
  return { at, rows: [...rows.values()] };
}

const savedAt = new Map();   // key -> when this isolate last knew the basis to be fresh
export async function keepBasis(store, key, make, now = Date.now()) {
  if (!store || now - (savedAt.get(key) || 0) < BASIS_EVERY) return false;
  try {
    const have = await store.get(key);
    if (have && now - (have.at || 0) < BASIS_EVERY) { savedAt.set(key, have.at); return false; }
    const b = make();
    if (!b.rows.length) return false;
    await store.put(key, b);
    savedAt.set(key, now);
    return true;
  } catch { return false; /* the next build tries again */ }
}

/* The basis, or one made from the last snapshots the main source built. */
export async function loadBasis(store, key, { tab, compute, list = up => !up }, now = Date.now()) {
  let b = null;
  try { b = await store.get(key); } catch { b = null; }
  if (b && Array.isArray(b.rows) && b.rows.length && now - (b.at || 0) < BASIS_MAX_MS) return b;
  const snap = async id => {
    try { const s = await store.get('snap:' + id); return s && list(s.upstream || '') && Array.isArray(s.tokens) && now - (s.ts || 0) < BASIS_MAX_MS ? s : null; }
    catch { return null; }
  };
  const [a, c] = await Promise.all([snap(tab), snap('compute')]);
  const extra = c ? c.tokens.filter(compute) : [];
  if (!a && !extra.length) return null;
  b = basisOf(a ? a.tokens : [], extra, Math.min(...[a, c].filter(Boolean).map(s => s.ts)));
  if (!b.rows.length) return null;
  try { await store.put(key, b); } catch { /* made again next time */ }
  return b;
}

/* ------------------------------------------------------------------ stocks */
const SPARK = 'https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=1d&symbols=';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
export const SPARK_MAX = 20;          // Yahoo's own limit: "needs to be less than or equal to 20"
const yahooSym = s => String(s).replace(/[/.]/g, '-');

/* A split between the basis and now changes the price without changing the
   company: 2-for-1 reads as a cap cut in half. Past these bounds the row is
   left out until Nasdaq lists it again, rather than drawn at the wrong size. */
export const SPLIT_LOW = 0.55, SPLIT_HIGH = 1.9;

export function stockRow(b, m, now = Date.now()) {
  const px = num(m && m.regularMarketPrice);
  if (!(px > 0) || (m.currency && m.currency !== 'USD')) return null;
  const r = px / b.px;
  if (r < SPLIT_LOW || r > SPLIT_HIGH) return null;
  /* halted or delisted: no trade for a week is not today's price */
  if (m.regularMarketTime && now - m.regularMarketTime * 1000 > 7 * DAY) return null;
  const prev = num(m.previousClose) || num(m.chartPreviousClose);
  const h24 = fin(m.regularMarketChangePercent) ? +m.regularMarketChangePercent : prev > 0 ? (px / prev - 1) * 100 : null;
  return {
    id: b.id, mint: '', sym: b.sym, name: b.name,
    rawImg: stockLogo(b.sym), img: '',
    mcap: b.mc * r, ath: 0,
    vol: num(m.regularMarketVolume) * px,      // shares × price, as the Nasdaq rows
    price: px,
    pc: { m5: null, h1: null, h6: null, h24, d7: null, d30: null, y1: null },
    sector: b.sector || '', industry: b.industry || '', country: b.country || '', ipoYear: b.ipoYear || 0,
    ...(b.untrusted ? { untrusted: true } : {}),
    grad: true, liveStream: false, pumpBoost: false,
    created: 0, lastTrade: now, nsfw: false, banned: false, liq: 0, curveSol: 0,
  };
}
export const stockLogo = sym => 'https://financialmodelingprep.com/image-stock/' + encodeURIComponent(String(sym).replace(/\//g, '-')) + '.png';

export async function yahooStocks(rows, { fetcher = fetch, now = Date.now() } = {}) {
  const chunks = [];
  for (let i = 0; i < rows.length; i += SPARK_MAX) chunks.push(rows.slice(i, i + SPARK_MAX));
  const out = [];
  let err = '', refused = 0;
  /* five at a time, and stop at the first group Yahoo refuses whole */
  for (let i = 0; i < chunks.length && !refused; i += 5) {
    const res = await Promise.allSettled(chunks.slice(i, i + 5).map(async part => {
      const r = await fetcher(SPARK + encodeURIComponent(part.map(b => yahooSym(b.sym)).join(',')),
        { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('yahoo ' + r.status);
      const j = await r.json();
      const by = new Map();
      for (const x of (j && j.spark && j.spark.result) || []) {
        const m = x && x.response && x.response[0] && x.response[0].meta;
        if (m) by.set(String(x.symbol).toUpperCase(), m);
      }
      return part.map(b => stockRow(b, by.get(yahooSym(b.sym).toUpperCase()), now)).filter(Boolean);
    }));
    let good = 0;
    for (const r of res) {
      if (r.status === 'fulfilled') { good++; out.push(...r.value); }
      else err = String((r.reason && r.reason.message) || r.reason).slice(0, 80);
    }
    if (!good) refused = 1;
  }
  /* half a list is not the list: the last whole copy is better */
  if (out.length < rows.length * 0.5) throw new Error(err || `yahoo priced ${out.length} of ${rows.length}`);
  return out.sort((a, b) => b.mcap - a.mcap);
}

/* ------------------------------------------------------------------- coins */
/* A ticker is not an identity. The oracle price must be within this factor of
   the coin's own last price, or it is some other coin with the same letters. */
export const TICKER_SLACK = 4;
const STABLE = /^(USD|EUR)|USD$|^(DAI|USDT|USDC|FRAX|GHO)$/;

export function hlPrices(data) {
  const [meta, ctxs] = Array.isArray(data) ? data : [];
  const out = new Map();
  ((meta && meta.universe) || []).forEach((u, i) => {
    const c = ctxs && ctxs[i];
    if (!u || !c || u.isDelisted) return;
    const kilo = /^k[A-Z]/.test(u.name);          // kPEPE: priced per thousand
    const sym = (kilo ? u.name.slice(1) : u.name).toUpperCase();
    const px = num(c.oraclePx) / (kilo ? 1000 : 1);
    const mark = num(c.markPx), prev = num(c.prevDayPx);
    if (px > 0) out.set(sym, { px, h24: mark > 0 && prev > 0 ? (mark / prev - 1) * 100 : null });
  });
  return out;
}
export const coinLogo = sym => /^[A-Za-z0-9.]{1,12}$/.test(String(sym))
  ? 'https://assets.coincap.io/assets/icons/' + encodeURIComponent(String(sym).toLowerCase()) + '@2x.png' : '';

export function coinRow(b, h, now = Date.now()) {
  if (!h || !(h.px > 0) || STABLE.test(b.sym)) return null;
  const r = h.px / b.px;
  if (r > TICKER_SLACK || r < 1 / TICKER_SLACK) return null;
  return {
    id: b.id, mint: '', sym: b.sym, name: b.name, rawImg: coinLogo(b.sym), img: '',
    mcap: b.mc * r, ath: 0,
    vol: 0,                                       // unknown: Hyperliquid's is the perp's volume
    price: h.px,
    pc: { m5: null, h1: null, h6: null, h24: h.h24, d7: null, d30: null, y1: null },
    grad: true, liveStream: false, pumpBoost: false,
    created: 0, lastTrade: now, nsfw: false, banned: false, liq: 0, curveSol: 0,
  };
}
export async function hyperliquidCoins(rows, { fetcher = fetch, now = Date.now() } = {}) {
  const r = await fetcher(HL_INFO, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'pumpbubble.fun (+https://pumpbubble.fun)' },
    body: '{"type":"metaAndAssetCtxs"}', signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw new Error('hyperliquid ' + r.status);
  const px = hlPrices(await r.json());
  /* One price belongs to one coin. Two coins can share a ticker and both sit
     within the slack: the nearer in price keeps it, and of two priced alike the
     larger (CoinPaprika gives CloudChat's CC the price of Canton's). */
  const off = b => Math.abs(Math.log(px.get(b.sym).px / b.px));
  const beats = (a, b) => Math.abs(off(a) - off(b)) > 0.1 ? off(a) < off(b) : a.mc > b.mc;
  const own = new Map();
  for (const b of rows) if (px.has(b.sym) && (!own.has(b.sym) || beats(b, own.get(b.sym)))) own.set(b.sym, b);
  return [...own.values()].map(b => coinRow(b, px.get(b.sym), now)).filter(Boolean).sort((a, b) => b.mcap - a.mcap);
}

/* ---------------------------------------------------------------- choosing */
/* Main source, else — once the last whole copy is older than `wait` — the
   backup. Before that the error is passed on and the snapshot serves that
   copy: CoinPaprika's refusals usually last minutes, and 250 coins ten minutes
   old are worth more than 91 fresh ones. A copy the backup built waits only
   `again`, so isolates share one backup read rather than each making its own.
   `via` is told which answered. */
export async function withBackup({ store, feed, snap, wait, again = 14 * 60_000, main, backup, via }, now = Date.now()) {
  const s = SWITCHES[feed];
  const pick = (await loadSwitches(store))[feed];
  let err = null;
  if (pick !== s.backup) {
    try { const rows = await main(); via(''); return rows; }
    catch (e) { if (pick === s.main) throw e; err = e; }
    try {
      const saved = await store.get('snap:' + snap);
      if (saved && saved.tokens && saved.tokens.length && now - (saved.ts || 0) < (String(saved.upstream || '').includes(s.backup) ? again : wait)) throw err;
    } catch (e) { if (e === err) throw e; /* a KV miss: go on to the backup */ }
  }
  try { const rows = await backup(); via(s.backup); return rows; }
  catch (e) {
    const why = String((e && e.message) || e);
    throw new Error(err ? String(err.message || err).slice(0, 70) + ' · backup: ' + why.slice(0, 60) : why);
  }
}
export function _resetBackup() { savedAt.clear(); }
