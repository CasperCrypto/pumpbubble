/* Perps: Hyperliquid's perpetual futures as bubbles (the Perps tab) and as a
   funding table. Asked for on 2026-12-06 as "Hyperliquid and perps is
   interesting, liquidations maps etc".

   One public read per market, `POST api.hyperliquid.xyz/info`
   `{type:"metaAndAssetCtxs"}`: the crypto perps, and with `dex:"xyz"` the
   XYZ market's perps on stocks, indices and commodities (NVDA, SP500, GOLD,
   oil). Both answer keyless, ~70 KB each, weight 20 of the 1,200 a minute
   Hyperliquid allows an IP. Its docs carry no restriction on reading or
   showing this data; its terms page renders only in a browser and was not
   read — see CLAUDE.md.

   What each field is, because a perp is not a coin:
   - size is **open interest in dollars** (contracts open × mark price): the
     money that is in the market right now. Volume rides along.
   - colour is the 24h move of the **mark price** against `prevDayPx`, the
     only window this read has. Every other window is null, never zero.
   - **funding** is Hyperliquid's hourly rate (it settles every hour); the
     card also shows it a year out (× 24 × 365), labelled as such, because
     that is how traders compare it. Positive: longs pay shorts.
   - premium is mark against the oracle (spot) price. */

import { tfetch } from './tfetch.mjs';

export const HL_INFO = 'https://api.hyperliquid.xyz/info';
const UA = 'pumpbubble.fun (+https://pumpbubble.fun)';
/* under this much open interest a market is a dot nobody is trading */
export const MIN_OI_USD = 250_000;
export const PERPS_MAX = 160;

const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };
const pick = v => (v == null || v === '' || !Number.isFinite(+v)) ? null : +v;

async function info(body, fetcher = fetch, ms = 9000) {
  const r = await tfetch(HL_INFO, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify(body),
  }, ms, fetcher);
  if (!r.ok) throw new Error('hyperliquid ' + r.status);
  return r.json();
}

/* XYZ's tickers that are not companies, so no company logo is borrowed for them */
const NOT_STOCK = new Set(['SP500', 'XYZ100', 'GOLD', 'SILVER', 'CL', 'BRENTOIL', 'NATGAS', 'COPPER', 'ALUMINIUM',
  'PLATINUM', 'PALLADIUM', 'URANIUM', 'EUR', 'JPY', 'GBP', 'DXY', 'VIX', 'NIKKEI', 'DAX', 'HSI', 'ANT', 'WHEAT', 'CORN',
  /* listed in Asia or not listed at all: the US logo host has none, and a
     request that is known to fail is a Worker invocation spent on nothing */
  'JP225', 'KR200', 'SKHX', 'SMSN', 'KIOXIA', 'SOFTBANK', 'UNITREE', 'ZHIPU', 'MINIMAX', 'CXMT', 'OPENAI', 'SPACEX']);
const NAMES = {
  SP500: 'S&P 500', XYZ100: 'Nasdaq 100 (XYZ100)', GOLD: 'Gold', SILVER: 'Silver', CL: 'WTI crude oil',
  BRENTOIL: 'Brent crude oil', NATGAS: 'Natural gas', COPPER: 'Copper', ALUMINIUM: 'Aluminium', PLATINUM: 'Platinum',
  URANIUM: 'Uranium', EUR: 'Euro', JPY: 'Japanese yen', DXY: 'US dollar index', ANT: 'Anthropic', SPCX: 'SpaceX', NVDA: 'Nvidia', GOOGL: 'Alphabet', AAPL: 'Apple', TSLA: 'Tesla', MSFT: 'Microsoft', AMZN: 'Amazon', META: 'Meta', CRCL: 'Circle', COIN: 'Coinbase', HOOD: 'Robinhood', MSTR: 'Strategy', PLTR: 'Palantir', AMD: 'AMD', INTC: 'Intel', MU: 'Micron', SNDK: 'Sandisk',
  SKHX: 'SK hynix', SMSN: 'Samsung Electronics', JP225: 'Nikkei 225', KIOXIA: 'Kioxia', SOFTBANK: 'SoftBank',
};

/* the plain name of an XYZ market, or its ticker */
export const xyzName = base => NAMES[String(base).toUpperCase()] || String(base);

/* One market's rows as map tokens. `dex` is '' for the crypto perps, 'xyz'
   for stocks and commodities. */
export function perpRows(data, dex = '') {
  if (!Array.isArray(data) || data.length < 2) return [];
  const [meta, ctxs] = data;
  const uni = (meta && meta.universe) || [];
  const out = [];
  uni.forEach((u, i) => {
    const c = ctxs[i];
    if (!u || !c || u.isDelisted) return;
    const full = String(u.name || '');
    const base = full.includes(':') ? full.split(':')[1] : full;
    if (!/^[A-Za-z0-9]{1,16}$/.test(base)) return;
    const mark = num(c.markPx), prev = num(c.prevDayPx);
    const oi = num(c.openInterest) * mark;
    if (!(mark > 0) || oi < MIN_OI_USD) return;
    const funding = pick(c.funding);
    const oracle = pick(c.oraclePx);
    const tradfi = dex !== '';
    const stock = tradfi && !NOT_STOCK.has(base.toUpperCase());
    /* Hyperliquid lists some memecoins in thousands (kPEPE, kBONK); the
       logo is the coin's, the price is per thousand, and the card says so */
    const kilo = !tradfi && /^k[A-Z]/.test(base);
    const coin = kilo ? base.slice(1) : base;
    out.push({
      id: 'hl:' + full,
      mint: '',
      sym: base,
      name: tradfi ? (NAMES[base.toUpperCase()] || base) + ' perp' : coin + ' perp',
      rawImg: stock ? 'https://financialmodelingprep.com/image-stock/' + encodeURIComponent(base.toUpperCase()) + '.png'
        : !tradfi ? 'https://assets.coincap.io/assets/icons/' + encodeURIComponent(coin.toLowerCase()) + '@2x.png' : '',
      img: '',
      /* the field every bubble is sized by; on this tab it is open interest */
      mcap: oi,
      ath: 0,
      vol: num(c.dayNtlVlm),
      price: mark,
      pc: { m5: null, h1: null, h6: null, h24: prev > 0 ? (mark / prev - 1) * 100 : null, d7: null, d30: null, y1: null },
      grp: tradfi ? 'tradfi' : 'crypto',
      chain: 'hyperliquid',
      perp: {
        dex: dex || 'hl',
        oi,
        funding,
        /* a year at today's hourly rate, in percent — labelled as that */
        fundingApr: funding == null ? null : funding * 24 * 365 * 100,
        premium: pick(c.premium) == null ? null : pick(c.premium) * 100,
        oracle,
        lev: num(u.maxLeverage) || null,
        kilo,
      },
      grad: true, liveStream: false, pumpBoost: false,
      created: 0, lastTrade: Date.now(), nsfw: false, banned: false,
      liq: 0, curveSol: 0,
    });
  });
  return out;
}

/* Both markets, the larger first by open interest. The stock market failing
   leaves the crypto one; the crypto one failing fails the build, so the
   snapshot keeps its last whole map rather than drawing half of it. */
export async function perpTokens(fetcher = fetch) {
  const [hl, xyz] = await Promise.allSettled([
    info({ type: 'metaAndAssetCtxs' }, fetcher),
    info({ type: 'metaAndAssetCtxs', dex: 'xyz' }, fetcher),
  ]);
  if (hl.status !== 'fulfilled') throw hl.reason || new Error('hyperliquid: no answer');
  const rows = [...perpRows(hl.value, ''), ...(xyz.status === 'fulfilled' ? perpRows(xyz.value, 'xyz') : [])];
  return rows.sort((a, b) => b.mcap - a.mcap).slice(0, PERPS_MAX);
}

/* What the tab's header line says: the market's totals, from the rows shown */
export function perpTotals(rows) {
  const t = { oi: 0, vol: 0, n: 0, crypto: 0, tradfi: 0, longsPay: 0, shortsPay: 0 };
  for (const r of rows || []) {
    if (!r.perp) continue;
    t.n++; t.oi += r.perp.oi || 0; t.vol += r.vol || 0;
    t[r.grp === 'tradfi' ? 'tradfi' : 'crypto'] += r.perp.oi || 0;
    if (r.perp.funding > 0) t.longsPay++; else if (r.perp.funding < 0) t.shortsPay++;
  }
  return t;
}
