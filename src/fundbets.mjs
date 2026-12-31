/* ==========================================================================
   pumpbubble.fun — Research: what big funds bet on.

   The CFTC's Commitments of Traders: every Friday the US regulator publishes
   what each kind of trader held in every big futures market on the Tuesday
   before. Public domain, keyless JSON. Two groups are shown:

   - hedge funds: "leveraged funds" in the financial report, "managed money" in
     the commodities one;
   - big investors: "asset managers", pension and mutual funds. The commodities
     report has no such group, so there it is null, not zero.

   A position on its own says little (funds are nearly always short US bonds),
   so each is ranked against its own last three years: "lower than 93% of
   weeks" is the part a reader can use.

   Where it misleads, the page says so: in stocks, bonds and bitcoin a large
   part of the hedge funds' short is the other half of a trade whose first half
   (the bond, the ETF) this report does not show. Those are marked `hedge`.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';

const API = 'https://publicreporting.cftc.gov/resource/';
const FIN = 'gpe5-46if', COM = '72hh-3qpy';
export const WEEKS = 157;                     // this week and the 156 before it

/* `size` is what one contract holds, `y` the price it is multiplied by, so a
   position can be said in dollars; `inv` where Yahoo quotes the other way up. */
export const MARKETS = [
  { id: 'btc', code: '133741', name: 'Bitcoin', kind: 'crypto', ds: FIN, size: 5, y: 'BTC-USD', hedge: 1 },
  { id: 'eth', code: '146021', name: 'Ether', kind: 'crypto', ds: FIN, size: 50, y: 'ETH-USD', hedge: 1 },
  { id: 'spx', code: '13874A', name: 'S&P 500', kind: 'stocks', ds: FIN, size: 50, y: '^GSPC', hedge: 1 },
  { id: 'ndx', code: '209742', name: 'Nasdaq 100', kind: 'stocks', ds: FIN, size: 20, y: '^NDX', hedge: 1 },
  { id: 'us10y', code: '043602', name: 'US 10-year bonds', kind: 'rates', ds: FIN, size: 1000, y: 'ZN=F', hedge: 1 },
  { id: 'usd', code: '098662', name: 'US dollar', kind: 'rates', ds: FIN, size: 1000, y: 'DX-Y.NYB' },
  { id: 'eur', code: '099741', name: 'Euro', kind: 'rates', ds: FIN, size: 125000, y: 'EURUSD=X' },
  { id: 'jpy', code: '097741', name: 'Japanese yen', kind: 'rates', ds: FIN, size: 12500000, y: 'JPY=X', inv: 1 },
  { id: 'gold', code: '088691', name: 'Gold', kind: 'metals', ds: COM, size: 100, y: 'GC=F' },
  { id: 'silver', code: '084691', name: 'Silver', kind: 'metals', ds: COM, size: 5000, y: 'SI=F' },
  { id: 'copper', code: '085692', name: 'Copper', kind: 'metals', ds: COM, size: 25000, y: 'HG=F' },
  { id: 'oil', code: '067651', name: 'US crude oil', kind: 'energy', ds: COM, size: 1000, y: 'CL=F' },
  { id: 'gas', code: '023651', name: 'US natural gas', kind: 'energy', ds: COM, size: 10000, y: 'NG=F' },
  { id: 'wheat', code: '001602', name: 'Wheat', kind: 'food', ds: COM, size: 50, y: 'ZW=F' },
  { id: 'corn', code: '002602', name: 'Corn', kind: 'food', ds: COM, size: 50, y: 'ZC=F' },
];

const F = {
  [FIN]: { l: 'lev_money_positions_long', s: 'lev_money_positions_short', al: 'asset_mgr_positions_long', as: 'asset_mgr_positions_short' },
  [COM]: { l: 'm_money_positions_long_all', s: 'm_money_positions_short_all' },
};
export function cotUrl(ds, now = Date.now()) {
  const f = F[ds], codes = MARKETS.filter(m => m.ds === ds).map(m => "'" + m.code + "'").join(',');
  const since = new Date(now - (WEEKS + 3) * 7 * 864e5).toISOString().slice(0, 10);
  const q = {
    $select: ['report_date_as_yyyy_mm_dd', 'cftc_contract_market_code', ...Object.values(f)].join(','),
    $where: `cftc_contract_market_code in(${codes}) and report_date_as_yyyy_mm_dd > '${since}T00:00:00'`,
    $order: 'report_date_as_yyyy_mm_dd', $limit: '5000',
  };
  return API + ds + '.json?' + Object.entries(q).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
}

const num = v => { const n = v == null || v === '' ? NaN : +v; return Number.isFinite(n) ? n : null; };
/* rows → { code: [[day, net, assetManagersNet|null], …] }, oldest first */
export function shapeCot(rows, ds) {
  const f = F[ds], by = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const code = String(r.cftc_contract_market_code || ''), d = String(r.report_date_as_yyyy_mm_dd || '').slice(0, 10);
    const l = num(r[f.l]), s = num(r[f.s]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || l === null || s === null) continue;
    const al = f.al ? num(r[f.al]) : null, as = f.as ? num(r[f.as]) : null;
    (by[code] ||= new Map()).set(d, [d, l - s, al !== null && as !== null ? al - as : null]);
  }
  return Object.fromEntries(Object.entries(by).map(([c, m]) => [c, [...m.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-WEEKS)]));
}

export async function readBets({ fetcher = fetch, now = Date.now() } = {}) {
  const get = async ds => {
    const r = await tfetch(cotUrl(ds, now), { headers: { accept: 'application/json', 'user-agent': 'pumpbubble.fun (+https://pumpbubble.fun)' } }, 15_000, fetcher);
    if (!r.ok) throw new Error('cftc ' + r.status);
    return shapeCot(await r.json(), ds);
  };
  const [a, b] = await Promise.all([get(FIN), get(COM)]);
  const by = { ...a, ...b };
  const markets = MARKETS.map(m => ({ id: m.id, s: by[m.code] || [] })).filter(m => m.s.length > 20);
  if (markets.length < 8) throw new Error('cftc: ' + markets.length + ' of ' + MARKETS.length + ' markets');
  return { markets };
}

/* Share of the weeks before this one that were lower: 0 is the least they have
   held in the window, 100 the most. Under a year of weeks it is not a rank. */
export function rankOf(series) {
  const v = series[series.length - 1], before = series.slice(0, -1);
  return before.length < 52 || v == null ? null : Math.round(before.filter(x => x < v).length / before.length * 100);
}
/* what the page draws; `price` is a symbol's last close or null */
export function betsView(data, price = () => null) {
  const out = [];
  for (const m of MARKETS) {
    const hit = data && (data.markets || []).find(x => x.id === m.id);
    if (!hit) continue;
    const s = hit.s, last = s[s.length - 1], prev = s[s.length - 2], p = price(m.y);
    const am = s.map(x => x[2]), hasAm = last[2] != null;
    const usd = p > 0 ? Math.round(last[1] * m.size * (m.inv ? 1 / p : p)) : null;
    out.push({ id: m.id, name: m.name, kind: m.kind, ...(m.hedge ? { hedge: 1 } : {}), d: last[0], net: last[1], chg: prev ? last[1] - prev[1] : null,
      rank: rankOf(s.map(x => x[1])), weeks: s.length - 1, usd,
      am: hasAm ? last[2] : null, amChg: hasAm && prev && prev[2] != null ? last[2] - prev[2] : null, amRank: hasAm ? rankOf(am.filter(x => x != null)) : null,
      amUsd: hasAm && p > 0 ? Math.round(last[2] * m.size * (m.inv ? 1 / p : p)) : null,
      s: s.map(x => x[1]), from: s[0][0] });
  }
  const d = out.map(x => x.d).sort().slice(-1)[0] || '';
  return { d, markets: out };
}
