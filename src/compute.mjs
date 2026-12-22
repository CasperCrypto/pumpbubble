/* ==========================================================================
   pumpbubble.fun — the Compute tab

   Two things on one tab: what an hour of a GPU costs right now, and the
   companies and tokens that sell compute, as bubbles.

   Asked for on 2026-10-07, two days after CME listed the first regulated
   compute futures (H100 and B200 rental indexes, a month of one GPU per
   contract). The contracts themselves barely trade yet — Kalshi's GPU markets
   and Hyperliquid's H100 perp showed no volume that day — while the trades
   around them do, so the tab shows the price of the thing and the market
   around it.

   **Where a GPU price may come from is the hard part, and it is a question of
   terms, not of what answers.** Read on 2026-10-07, all of these answered a
   keyless request and most of them may not be used here:

   - Vast.ai's terms forbid its prices as an input to "any index, benchmark,
     pricing index, price-comparison database" — which is this board.
   - RunPod's terms forbid access "through automated or non-human means".
   - Ornn's index (the one ICE's futures will settle on) has a free, keyless
     tier, and its terms forbid displaying even that publicly without a
     signed agreement. Worth asking for: the benchmark, on a free map.
   - Open datasets that aggregate the clouds (gpurentalprices.com, 22
     providers, daily) are CC BY 4.0 — usable, with a visible credit, which
     the operator does not want on the main UI (see docs/sources.md).

   So the board reads **Akash**, the decentralized compute market: its prices
   are its providers' own bids on a public chain, weighted by GPUs on offer,
   served keyless by its open-source console, with no reuse restriction found.
   Akash's H100 read $2.72 the day this was built, beside Ornn's $2.79 — an
   open market's price, which is what a crypto map should show anyway: the
   tokens of these networks are the bubbles under it.

   `boardRow` takes any number of providers and shows the middle typical
   price, so a second market slots in beside Akash without a new shape.
   Nothing is filled in: a model no market prices is left off the board.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) pumpbubble.fun/1.0';
const AKASH = 'https://console-api.akash.network/v1/gpu-prices';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const HIST_KEY = 'gpu:hist';

/* The board, in the order a buyer thinks of them: the benchmark first (H100
   is what CME's first contract settles on), then up and down the range.
   Akash's model names, read off its live answer. */
/* `min` is the lowest hourly price taken as a market price for that card,
   about a fifth of what it rents for anywhere. On 2026-11-19 Akash posted the
   B300 at $0.23 an hour — one listing, 16 GPUs, none free — a twelfth of its
   H100 for a newer chip, which is a placeholder bid, not a price; the strip
   printed it as the B300's price. Below the floor a bid is left out, the way
   zero and absurd ones already were, and the card shows no price rather than
   that one. */
export const GPUS = [
  { id: 'h100', label: 'H100', akash: [['h100', 'SXM5']], min: 0.5 },
  { id: 'b200', label: 'B200', akash: [['b200']], min: 0.8 },
  { id: 'b300', label: 'B300', akash: [['b300']], min: 0.8 },
  { id: 'h200', label: 'H200', akash: [['h200']], min: 0.6 },
  { id: 'a100', label: 'A100', akash: [['a100', 'SXM4', '80Gi']], min: 0.25 },
  { id: 'pro6000', label: 'RTX PRO 6000', akash: [['pro6000se'], ['pro6000we']] },
  { id: 'rtx5090', label: 'RTX 5090', akash: [['rtx5090']] },
  { id: 'rtx4090', label: 'RTX 4090', akash: [['rtx4090']] },
];

/* A price per GPU-hour that could be real: zero and absurd are dropped
   rather than averaged in. */
const sane = (p, min = 0.05) => Number.isFinite(p) && p >= Math.max(0.05, min || 0) && p <= 60;
const cents = p => (p == null || !Number.isFinite(p) ? null : Math.round(p * 100) / 100);
const tenth = p => (p == null || !Number.isFinite(p) ? null : Math.round(p * 10) / 10);

export function median(xs) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/* ------------------------------------------------------------- quotes */
export function akashQuote(models, gpu) {
  const want = gpu.akash || [];
  const rows = (Array.isArray(models) ? models : []).filter(m => m && want.some(([model, iface, ram]) =>
    String(m.model || '').toLowerCase() === model
    && (!iface || String(m.interface || '') === iface)
    && (!ram || String(m.ram || '') === ram)));
  if (!rows.length) return null;
  let avail = 0, total = 0;
  for (const m of rows) {
    avail += +(m.availability && m.availability.available) || 0;
    total += +(m.availability && m.availability.total) || 0;
  }
  /* Two listings of one card (the PRO 6000's server and workstation editions)
     are weighted by how many GPUs each has. Taking the lower price, as the
     first version did, put a single listing with nothing free ($1.44) in
     front of twenty-five GPUs at $2.02. */
  let num = 0, den = 0;
  for (const m of rows) {
    const w = +(m.price && m.price.weightedAverage);
    if (!sane(w, gpu.min)) continue;
    const n = Math.max(+(m.availability && m.availability.total) || 0, 0) || 1;
    num += w * n; den += n;
  }
  /* the cheapest bid counts as "from" only on a listing with a GPU free now */
  const low = rows.filter(m => (+(m.availability && m.availability.available) || 0) > 0)
    .map(m => +(m.price && m.price.min)).filter(p => sane(p, gpu.min));
  if (!den && !low.length) return null;
  return { p: 'akash', typical: den ? num / den : null, from: low.length ? Math.min(...low) : null, avail, total };
}

/* One GPU model across markets: the middle typical price, and the cheapest
   price anyone quoted — a market's own typical price is rentable too, so it
   counts toward "from". */
export function boardRow(gpu, quotes) {
  const q = (quotes || []).filter(Boolean);
  const typ = q.map(x => x.typical).filter(p => sane(p));
  const low = [...typ, ...q.map(x => x.from).filter(p => sane(p))];
  return {
    id: gpu.id, label: gpu.label,
    price: cents(median(typ)),
    from: low.length ? cents(Math.min(...low)) : null,
    providers: typ.length,
    quotes: q.map(x => ({
      p: x.p, typical: cents(x.typical), from: cents(x.from),
      ...(x.total ? { avail: x.avail, total: x.total } : {}),
    })),
  };
}

/* ------------------------------------------------------------ history */
/* One point an hour, eight days kept: enough for a day's and a week's move.
   A change is measured against the newest point at least that old and not
   much older; without one it is null, never zero — a board that has run for
   an hour does not get to claim a daily move. */
export function pushHist(hist, rows, now = Date.now()) {
  const pts = Array.isArray(hist && hist.pts) ? hist.pts : [];
  const last = pts[pts.length - 1];
  if (last && now - last.t < 55 * 60e3) return null;
  const p = {};
  for (const r of rows || []) if (r && r.price != null) p[r.id] = r.price;
  if (!Object.keys(p).length) return null;
  return { pts: [...pts.filter(x => x && now - x.t <= 8 * DAY), { t: now, p }] };
}

export function changeSince(hist, id, ms, price, now = Date.now()) {
  if (!(price > 0)) return null;
  const slack = Math.max(3 * HOUR, ms * 0.15);
  let best = null;
  for (const x of (hist && hist.pts) || []) {
    const age = now - x.t;
    if (age < ms || age > ms + slack || !(x.p && x.p[id] > 0)) continue;
    if (!best || x.t > best.t) best = x;
  }
  return best ? ((price - best.p[id]) / best.p[id]) * 100 : null;
}

/* ------------------------------------------------------------- fetching */
const host = u => { try { return new URL(u).host; } catch { return 'upstream'; } };

async function getJson(url, init = {}, ms = 9000) {
  const r = await tfetch(url, {
    ...init,
    headers: { accept: 'application/json', 'user-agent': UA, ...(init.headers || {}) },
  }, ms);
  if (!r.ok) throw new Error(host(url) + ' ' + r.status);
  return r.json();
}

export async function fetchAkash() {
  const j = await getJson(AKASH);
  if (!j || !Array.isArray(j.models)) throw new Error('akash: no models');
  return j.models;
}

/* The board: each market read (one today), a failing one reported by name
   with its prices simply absent; then the day's and week's move from our own
   hourly history in KV — one write an hour. Models no market prices are left
   off rather than shown as dashes in a row of cards. */
export async function gpuBoard({ store, now = Date.now(), fetchers = {} } = {}) {
  const f = { akash: fetchAkash, ...fetchers };
  const errors = {};
  const attempt = async (name, fn) => {
    try { return await fn(); } catch (e) { errors[name] = String((e && e.message) || e).slice(0, 120); return null; }
  };
  const ak = await attempt('akash', () => f.akash());

  const rows = GPUS.map(g => boardRow(g, [ak ? akashQuote(ak, g) : null])).filter(r => r.price != null);

  let hist = null;
  try { hist = store ? await store.get(HIST_KEY) : null; } catch { /* no history yet */ }
  for (const r of rows) {
    r.ch24 = tenth(changeSince(hist, r.id, DAY, r.price, now));
    r.ch7 = tenth(changeSince(hist, r.id, 7 * DAY, r.price, now));
  }
  const next = pushHist(hist, rows, now);
  if (next && store) { try { await store.put(HIST_KEY, next); } catch { /* next hour */ } }
  return { at: now, gpus: rows, errors };
}

/* The open feed (/api/compute/gpus): the board as anyone may read it. Every
   number is one the strip shows; nothing is added for the API. */
export function gpuFeed(board, hist) {
  const gpus = ((board && board.gpus) || []).map(r => {
    const ak = (r.quotes || []).find(q => q.p === 'akash') || {};
    return {
      id: r.id, model: r.label, usdPerHour: r.price, fromUsdPerHour: r.from,
      change24h: r.ch24 ?? null, change7d: r.ch7 ?? null,
      gpusFree: ak.total ? ak.avail : null, gpusListed: ak.total || null,
    };
  });
  const out = {
    ok: gpus.length > 0,
    what: 'Posted on-demand rates for one GPU for one hour on Akash\'s open market — what providers ask, not trades.',
    market: 'Akash Network', unit: 'USD per GPU-hour',
    at: board ? new Date(board.at).toISOString() : null,
    gpus,
    terms: 'Free to use. Please link to https://pumpbubble.fun/?source=compute where you show it.',
  };
  if (hist) {
    out.history = ((hist && hist.pts) || []).map(p => ({ at: new Date(p.t).toISOString(), usdPerHour: p.p }));
  }
  return out;
}

/* --------------------------------------------------------------- bubbles */
/* Who sells compute, as bubbles beside the price board.

   Tokens by CoinPaprika id, never by ticker — "GPU" alone is two different
   coins on CoinPaprika and "IO" is a word. Logos from CoinGecko's image
   host, because CoinCap's icon set (the wider market's) lacks six of these
   and CoinPaprika's own logo host answers 403. */
const CGI = 'https://coin-images.coingecko.com/coins/images/';
export const COMPUTE_TOKENS = [
  { cp: 'tao-bittensor', cg: 'bittensor', img: CGI + '28452/large/ARUsPeNQ_400x400.jpeg' },
  { cp: 'icp-internet-computer', cg: 'internet-computer', img: CGI + '14495/large/Internet_Computer_logo.png' },
  { cp: 'rndr-render-token', cg: 'render-token', img: CGI + '11636/large/rndr.png', mint: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof' },
  { cp: 'theta-theta-token', cg: 'theta-token', img: CGI + '2538/large/theta-token-logo.png' },
  { cp: 'akt-akash-network', cg: 'akash-network', img: CGI + '12785/large/akash-logo.png' },
  { cp: 'ath14-aethir', cg: 'aethir', img: CGI + '36179/large/logogram_circle_dark_green_vb_green_%281%29.png', eth: '0xbe0ed4138121ecfc5c0e56b40517da27e6c5226b' },
  { cp: 'aioz-aioz-network', cg: 'aioz-network', img: CGI + '14631/large/aioz-logo-200.png', eth: '0x626e8036deb333b408be468f951bdb42433cbf18' },
  { cp: 'glm-golem', cg: 'golem', img: CGI + '542/large/Golem_Submark_Positive_RGB.png', eth: '0x7dd9c5cba05e151c895fde1cf355c9a1d5da6429' },
  { cp: 'chip-usdai', cg: 'chip-2', img: CGI + '102171777/large/CHIP_Token_Logo_Large.png' },
  { cp: 'lpt-livepeer', cg: 'livepeer', img: CGI + '7137/large/badge-logo-circuit-green.png', eth: '0x58b6a8a3302369daec383334672404ee733ab239' },
  { cp: 'io-ionet', cg: 'io', img: CGI + '37754/large/io_blackbg.png', mint: 'BZLbGTNCSFfoth2GYDtwr7e4imWzpR5jqcUuGEwr646K' },
  { cp: 'zero-gravity-0g', cg: 'zero-gravity', img: CGI + '69096/large/0G_1024x1024_Circular_Outlined.png' },
  { cp: 'pha-phala-network', cg: 'pha', img: CGI + '12451/large/phala.png', eth: '0x6c5ba91642f10282b576d91922ae6448c9d52f4e' },
  { cp: 'nos-nosana', cg: 'nosana', img: CGI + '22553/large/POfb_I4u_400x400.jpg', mint: 'nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7' },
  { cp: 'rlc-iexec-rlc', cg: 'iexec-rlc', img: CGI + '646/large/pL1VuXm.png', eth: '0x607f4c5bb672230e8672085532f7e901544a7375' },
  { cp: 'zel-zelcash', cg: 'zelcash', img: CGI + '5163/large/Flux_symbol_blue-white.png' },
  { cp: 'gaib-gaib', cg: 'gaib', img: CGI + '70737/large/gaib.png' },
];

/* `mint` (Solana) and `eth` (an Ethereum contract) are where a token trades, read
   off CoinGecko's own platform listing on 2026-10-08, so the card's Buy opens
   our swap on the right asset. Tokens on chains of their own (TAO, ICP, THETA,
   AKT, FLUX) have no Buy; CHIP, 0G and GAIB are left without one until their
   pools are checked — a Buy that finds no route is worse than none. */

/* Listed companies by what they sell: the chips, the memory, the boxes and
   networks around them, and the clouds and data centres that rent them out.
   The four that are hyperscalers first and compute sellers second (Microsoft,
   Alphabet, Amazon, Meta) are left out on purpose — they would make this the
   big-tech map. Oracle stays: its growth is GPU rental. */
export const COMPUTE_STOCKS = {
  chips: ['NVDA', 'TSM', 'AVGO', 'AMD', 'ASML', 'ARM', 'INTC', 'MRVL', 'AMAT', 'LRCX', 'KLAC', 'ALAB', 'CRDO'],
  memory: ['MU', 'SNDK', 'WDC', 'STX'],
  hardware: ['DELL', 'ANET', 'SMCI', 'HPE', 'VRT', 'CLS', 'LITE', 'COHR', 'CIEN'],
  clouds: ['ORCL', 'CRWV', 'NBIS', 'EQIX', 'DLR', 'IREN', 'HUT', 'GLXY', 'CIFR', 'WULF', 'APLD', 'CORZ'],
};

/* American depositary shares the screener's own rule drops (a depositary
   line can quote the parent's cap against a fraction of a share), admitted
   here by name because each is exactly one ordinary share. */
export const ADS_OK = new Set(['ARM']);

/* The symbol → CoinGecko id pairs the monthly and yearly windows need
   (src/cryptowin.mjs is keyed by CoinGecko id). */
export function computeCgIds(coins) {
  const bySym = {};
  const byCp = new Map((coins || []).map(c => [String(c.id || '').replace(/^cg:/, ''), c]));
  for (const t of COMPUTE_TOKENS) {
    const c = byCp.get(t.cp);
    if (c && c.sym) bySym[c.sym] = t.cg;
  }
  return bySym;
}

/* Rows for the map, from the wider market's parsed list and the screener's.
   Each is a copy — the lists are shared with the Crypto and Stocks tabs. */
export function pickCompute(coins, stocks) {
  const out = [];
  const byCp = new Map((coins || []).map(c => [String(c.id || '').replace(/^cg:/, ''), c]));
  for (const t of COMPUTE_TOKENS) {
    const c = byCp.get(t.cp);
    if (!c) continue;
    out.push({
      ...c, pc: { ...c.pc }, rawImg: t.img || c.rawImg, grp: 'tokens',
      ...(t.mint ? { mint: t.mint, chain: 'solana' } : {}),
      ...(t.eth ? { addr: t.eth, chain: 'ethereum' } : {}),
    });
  }
  const bySym = new Map();
  for (const s of stocks || []) {
    if (!s || !s.sym || bySym.has(s.sym)) continue;
    if (s.untrusted && !ADS_OK.has(s.sym)) continue;
    bySym.set(s.sym, s);
  }
  for (const [grp, list] of Object.entries(COMPUTE_STOCKS)) {
    for (const sym of list) {
      const s = bySym.get(sym);
      if (!s) continue;
      const { untrusted, companyKey, ...row } = s;
      out.push({ ...row, pc: { ...row.pc }, grp });
    }
  }
  return out;
}
