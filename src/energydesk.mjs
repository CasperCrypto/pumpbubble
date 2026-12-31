/* ==========================================================================
   pumpbubble.fun — Research: oil, gas and the sea lanes they move through.

   - Prices: Yahoo's spark endpoint, twenty futures and indices in one keyless
     request (two years of daily closes), shared with the other Research views:
     the dollar size of the funds' bets and the forecast scoreboard need the
     same closes.
   - US gas in storage: EIA's weekly report as it publishes it (public domain).
     Its oil report answers servers "Access Restricted", so oil in storage is not here.
   - Shipping: World Monitor's open daily dataset (CC BY 4.0 — the credit is in
     the view's own fine print). Only its measured figure is used: oil tankers in
     the last seven days against a year before, from the IMF's PortWatch. Its red
     / amber / green status carries an editorial baseline, so it is not shown.
     It publishes one day at a time; ours is where the days add up.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { series } from './why.mjs';

export const PRICES = [
  { id: 'wti', y: 'CL=F', name: 'US crude oil', unit: 'a barrel', dec: 2 },
  { id: 'brent', y: 'BZ=F', name: 'Brent oil', unit: 'a barrel, world price', dec: 2 },
  { id: 'gasoline', y: 'RB=F', name: 'Gasoline', unit: 'a gallon, wholesale', dec: 2 },
  { id: 'diesel', y: 'HO=F', name: 'Diesel', unit: 'a gallon, wholesale', dec: 2 },
  { id: 'gas', y: 'NG=F', name: 'US natural gas', unit: 'per million BTU', dec: 2 },
  { id: 'ttf', y: 'TTF=F', name: 'Europe’s gas', unit: 'per MWh', cur: '€', dec: 2 },
];
export const SYMBOLS = [...PRICES.map(p => p.y), '^GSPC', '^NDX', 'BTC-USD', 'ETH-USD', 'GC=F', 'SI=F', 'HG=F', 'DX-Y.NYB', 'ZN=F', 'EURUSD=X', 'JPY=X', 'ZW=F', 'ZC=F'];
const YH = { 'user-agent': 'Mozilla/5.0 (compatible; pumpbubble.fun)', accept: 'application/json' };

export async function readPrices({ fetcher = fetch } = {}) {
  const r = await tfetch('https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + SYMBOLS.map(encodeURIComponent).join(',') + '&range=2y&interval=1d', { headers: YH }, 9000, fetcher);
  if (!r.ok) throw new Error('yahoo spark ' + r.status);
  const j = await r.json(), s = {};
  for (const y of SYMBOLS) { const l = series(j[y]); if (l.length > 20) s[y] = l.map(([d, c]) => [d, +(+c).toPrecision(7)]); }
  if (Object.keys(s).length < 10) throw new Error('yahoo spark: ' + Object.keys(s).length + ' of ' + SYMBOLS.length + ' series');
  return { s };
}
/* the close on a day, or the last one before it */
export function closeOn(l, d) { let hit = null; for (const x of l || []) { if (x[0] > d) break; hit = x; } return hit; }
const back = (l, days) => {
  if (!l || l.length < 2) return null;
  const last = l[l.length - 1], was = closeOn(l, new Date(Date.parse(last[0]) - days * 864e5).toISOString().slice(0, 10));
  return was && was[1] > 0 ? (last[1] / was[1] - 1) * 100 : null;
};

export function gasFrom(j) {
  const us = ((j && j.series) || []).find(x => /total lower 48/i.test(x.name || ''));
  const c = us && us.calculated, d = us && us.data;
  if (!c || !Array.isArray(d) || !(d[0] && d[0][1] > 0) || !(c['5yr-avg'] > 0)) return null;
  return { d: String(d[0][0]).slice(0, 10), now: d[0][1], chg: Number.isFinite(c.net_change) ? c.net_change : null, avg: c['5yr-avg'], ago: d[2] ? d[2][1] : null, vsAvg: (d[0][1] / c['5yr-avg'] - 1) * 100 };
}
/* The names a reader knows, and why a strait matters, in one line. `mbd` is
   millions of barrels of oil a day through it in the first half of 2025, before
   any of this: EIA, "World Oil Transit Chokepoints", table 1 (public domain). */
export const STRAITS = {
  hormuz_strait: { name: 'Strait of Hormuz', why: 'the Gulf’s way out', mbd: 20.9 },
  malacca_strait: { name: 'Strait of Malacca', why: 'to China and Japan', mbd: 23.2 },
  cape_of_good_hope: { name: 'Cape of Good Hope', why: 'the long way round Africa', mbd: 9.1 },
  suez: { name: 'Suez Canal', why: 'Asia to Europe', mbd: 4.9 },
  bab_el_mandeb: { name: 'Bab el-Mandeb', why: 'the Red Sea’s door', mbd: 4.2 },
  bosphorus: { name: 'Bosporus', why: 'the Black Sea’s way out', mbd: 3.7 },
  panama: { name: 'Panama Canal', why: 'Atlantic to Pacific', mbd: 2.3 },
};
export function shipsFrom(j) {
  const d = String((j && j.snapshot_date) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const list = ((j && j.chokepoints) || []).filter(c => c && STRAITS[c.id]).map(c => ({
    id: c.id, lat: +c.lat, lon: +c.lon, flow: Number.isFinite(c.flow_ratio) ? c.flow_ratio : null, wow: Number.isFinite(c.transit_wow_change_pct) ? c.transit_wow_change_pct : null,
  }));
  return list.length ? { d, list } : null;
}
export async function readEnergy(prev, { fetcher = fetch } = {}) {
  const out = { ...(prev || {}), failed: [] };
  const ua = { 'user-agent': 'pumpbubble.fun (+https://pumpbubble.fun)' };
  const get = async u => { const r = await tfetch(u, { headers: ua }, 9000, fetcher); if (!r.ok) throw new Error(new URL(u).hostname + ' ' + r.status); return r; };
  let got = 0;
  await Promise.all([
    ['gas', async () => { const v = gasFrom(JSON.parse((await (await get('https://ir.eia.gov/ngs/wngsr.json')).text()).replace(/^\uFEFF/, ''))); if (!v) throw new Error('gas storage not understood'); out.gas = v; }],
    ['ships', async () => {
      const v = shipsFrom(await (await get('https://www.worldmonitor.app/data/v2/chokepoints/latest.json')).json());
      if (!v) throw new Error('shipping not understood');
      out.ships = v;
      const h = { ...(out.hist || {}) };
      h[v.d] = Object.fromEntries(v.list.filter(x => x.flow !== null).map(x => [x.id, x.flow]));
      out.hist = Object.fromEntries(Object.entries(h).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-90));
    }],
  ].map(async ([k, f]) => { try { await f(); got++; } catch (e) { out.failed.push(k + ': ' + String((e && e.message) || e).slice(0, 80)); } }));
  if (!got) throw new Error(out.failed.join(' · ').slice(0, 160));
  return out;
}

export function energyView(pr, en, now = Date.now()) {
  const s = (pr && pr.s) || {}, e = en || {};
  const prices = PRICES.map(p => {
    const l = s[p.y];
    if (!l) return null;
    const last = l[l.length - 1], prev = l[l.length - 2], year = l.slice(-260);
    return { id: p.id, name: p.name, unit: p.unit, cur: p.cur || '$', dec: p.dec, p: last[1], d: last[0], d1: prev && prev[1] > 0 ? (last[1] / prev[1] - 1) * 100 : null,
      m1: back(l, 30), y1: back(l, 365), s: year.map(x => x[1]), from: year[0][0] };
  }).filter(Boolean);
  const ships = e.ships && now - Date.parse(e.ships.d) < 10 * 864e5 ? { d: e.ships.d, list: e.ships.list.map(x => ({ ...x, name: STRAITS[x.id].name, why: STRAITS[x.id].why, mbd: STRAITS[x.id].mbd })) } : null;
  const hist = Object.entries(e.hist || {}).map(([d, v]) => [d, v.hormuz_strait ?? null]).filter(x => x[1] !== null);
  return { prices, gas: e.gas || null, ships, hormuz: hist };
}
