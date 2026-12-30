/* ==========================================================================
   pumpbubble.fun — Charts: ten prices the world watches, with what happened on
   the days they moved.

   Asked for as "charts of stocks or crypto with time and announcements, events,
   decisions there, so we know why it goes up or down". The line it holds: the
   chart shows what happened and what the price did that day, side by side, and
   never says one caused the other. A big day with nothing on record says so.

   Prices: Yahoo's spark endpoint, the ten and three helpers in ONE keyless
   request (~250 KB, five years of daily closes), as the Stocks tab reads it.
   Kept in the edge cache, so a visit costs one request to us, no KV write and
   no Durable Object. Events: the Fed, BLS and SEC read as published (history
   baked by scripts/why-auto.mjs, new ones read live here), and
   src/whyevents.mjs, checked by hand; the operator adds more in the console.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { etToUtc } from './calendar.mjs';
import { EVENTS } from './whyevents.mjs';
import { BAKED, FED, FED_NEXT, CPI, CPI_NEXT, JOBS, JOBS_NEXT, NVDA } from './whyauto.mjs';
import { toDay, DAY, unpack, biggest, median } from '../public/js/whycalc.mjs';
import { readOdds } from './odds.mjs';

export const ASSETS = [
  { id: 'btc', y: 'BTC-USD', sym: 'BTC', name: 'Bitcoin', kind: 'crypto' },
  { id: 'eth', y: 'ETH-USD', sym: 'ETH', name: 'Ether', kind: 'crypto' },
  { id: 'sol', y: 'SOL-USD', sym: 'SOL', name: 'Solana', kind: 'crypto' },
  { id: 'spx', y: '^GSPC', sym: 'S&P 500', name: 'S&P 500', sub: '500 biggest US companies', kind: 'stocks', unit: '' },
  { id: 'nvda', y: 'NVDA', sym: 'NVDA', name: 'Nvidia', kind: 'stocks' },
  { id: 'ant', y: 'ANT', sym: 'ANT', name: 'Anthropic', sub: 'on Nasdaq since 19 Nov 2026', kind: 'stocks' },
  { id: 'gold', y: 'GC=F', sym: 'Gold', name: 'Gold', sub: 'an ounce, US futures', kind: 'macro' },
  { id: 'oil', y: 'CL=F', sym: 'Oil', name: 'Oil', sub: 'a barrel of US crude, futures', kind: 'macro' },
  { id: 'usd', y: 'DX-Y.NYB', sym: 'Dollar', name: 'US dollar', sub: 'against six major currencies', kind: 'macro', unit: '' },
  { id: 'us10y', y: '^TNX', sym: '10-year', name: 'US 10-year rate', sub: 'what the US pays to borrow', kind: 'macro', unit: '%', pts: true },
];
/* read beside them to correct the days a futures contract changes over */
const HELP = ['BZ=F', 'GLD'];
export const CATS = { fed: 'Fed & rates', macro: 'Inflation & jobs', world: 'World & politics', crypto: 'Crypto', company: 'Companies', market: 'Markets' };
const RATES = ['btc', 'eth', 'sol', 'spx', 'nvda', 'ant', 'gold', 'usd', 'us10y'];

/* ------------------------------------------------------------ the Fed */
export const statementUrl = d => 'https://www.federalreserve.gov/newsevents/pressreleases/monetary' + d.replace(/-/g, '') + 'a.htm';
/* "3-3/4" → 3.75, "1/4" → 0.25, "4" → 4 */
export function fraction(s) {
  const m = String(s).replace(/[‐-―]/g, '-').trim().match(/^(?:(\d+)(?:-|$| ))?(?:(\d)\/(\d))?$/);
  if (!m || (m[1] == null && m[2] == null)) return null;
  return (+m[1] || 0) + (m[2] ? +m[2] / +m[3] : 0);
}
/* The target range a statement set, in its own words. */
export function parseStatement(html) {
  const t = String(html || '').replace(/<[^>]*>/g, ' ').replace(/&#8209;|&#x2011;|&ndash;|&#8211;/gi, '-').replace(/&nbsp;|&#160;/g, ' ').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ');
  const m = t.match(/(?:decided|voted)[^.]{0,80}?target range for the federal funds rate(?: by [\d/ -]+ percentage points?,?)? (?:at|to) ([\d/ -]+?) to ([\d/ -]+?) percent/i);
  const lo = m && fraction(m[1]), hi = m && fraction(m[2]);
  return lo != null && hi != null && hi > lo && hi < 25 ? { lo, hi } : null;
}
const STEP = { 0.25: 'a quarter point', 0.5: 'half a point', 0.75: 'three quarters of a point', 1: 'a full point' };
const range = (lo, hi) => lo.toFixed(2) + '–' + hi.toFixed(2) + '%';
export function fedEvent([d, lo, hi, chg]) {
  const by = STEP[Math.abs(chg)] || Math.abs(chg || 0) + ' points';
  return { id: 'fed-' + d, d, imp: chg ? 3 : 2, cat: 'fed', a: RATES, u: statementUrl(d), k: 'fed',
    t: chg > 0 ? 'Fed raises rates to ' + range(lo, hi) : chg < 0 ? 'Fed cuts rates to ' + range(lo, hi) : 'Fed leaves rates at ' + range(lo, hi),
    x: (chg ? (chg > 0 ? 'Up ' : 'Down ') + by + '. ' : '') + 'Announced at 2 pm in New York.' };
}

/* ------------------------------------------------- inflation and jobs */
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = m => MON[+m.slice(5) - 1];
const us = d => d.slice(5, 7) + d.slice(8, 10) + d.slice(0, 4);
export const cpiUrl = d => 'https://www.bls.gov/news.release/archives/cpi_' + us(d) + '.htm';
export const jobsUrl = d => 'https://www.bls.gov/news.release/archives/empsit_' + us(d) + '.htm';
const k = n => (n < 0 ? '−' : '+') + Math.abs(n).toLocaleString('en-US');
export function cpiEvent([d, m, v], prev) {
  return { id: 'cpi-' + d, d, imp: 2, cat: 'macro', a: RATES, u: cpiUrl(d), k: 'cpi',
    t: 'US inflation: ' + v.toFixed(1) + '% over the year',
    x: 'Prices in ' + month(m) + ' against a year before.' + (prev ? ' The month before it was ' + prev[2].toFixed(1) + '%.' : '') };
}
export function jobsEvent([d, m, n, u]) {
  return { id: 'jobs-' + d, d, imp: 2, cat: 'macro', a: RATES, u: jobsUrl(d), k: 'jobs',
    t: 'US jobs: ' + k(n) + ' in ' + month(m), x: 'Unemployment at ' + u.toFixed(1) + '%. As first published; later months revise it.' };
}
/* The first paragraph of a jobs report, or its line in BLS's feed: the change
   in payrolls and the unemployment rate, as BLS worded them that morning. */
export function parseJobs(text) {
  const t = String(text || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const at = t.search(/(?:Total nonfarm|Both (?:total )?nonfarm|Nonfarm|Payroll) (?:payroll )?employment/i);
  if (at < 0) return null;
  const s = t.slice(at, at + 420);
  const moved = s.match(/employment (?:rose|increased|grew|edged up|fell|declined|decreased|edged down)[^.]{0,20}? by ([\d,]+|[\d.]+ million)/i);
  const paren = s.match(/\(([+−–-]?)\s?([\d,]+)\)/);
  let n = null;
  if (moved && (!paren || moved.index < paren.index)) n = (/million/.test(moved[1]) ? parseFloat(moved[1]) * 1e6 : +moved[1].replace(/,/g, '')) * (/employment (?:fell|declined|decreased|edged down)/i.test(moved[0]) ? -1 : 1);
  else if (paren) n = +paren[2].replace(/,/g, '') * (/[−–-]/.test(paren[1]) ? -1 : 1);
  /* "rose by 0.3 percentage point to 3.7 percent" is 3.7; some months lead with it */
  const rate = /unemployment rate.{0,90}?(\d{1,2}\.\d) percent(?!age)/i, r = s.match(rate) || t.slice(Math.max(0, at - 160), at + 420).match(rate);
  return n != null && Number.isFinite(n) && Math.abs(n) < 2e7 && r ? { n, u: +r[1] } : null;
}
/* BLS's own feeds: the last twelve releases with their summary. */
const entries = xml => String(xml || '').split('<entry>').slice(1).map(e => ({
  d: (e.match(/<published>(\d{4}-\d{2}-\d{2})/) || [])[1],
  text: ((e.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
}));
const monthOf = (text, d) => {
  const i = MON.findIndex(x => new RegExp('\\bin ' + x + '\\b').test(text));
  if (i < 0) return null;
  return (+d.slice(0, 4) - (i + 1 > +d.slice(5, 7) ? 1 : 0)) + '-' + String(i + 1).padStart(2, '0');
};
export function cpiFeed(xml) {
  return entries(xml).map(e => {
    const v = e.text.match(/(rose|fell|increased|decreased|declined) (\d+\.\d) percent over the (?:last 12 months|year)/i), m = e.d && monthOf(' ' + e.text.replace(/^In /, ' in '), e.d);
    return v && m ? [e.d, m, +v[2] * (/fell|de/i.test(v[1]) ? -1 : 1)] : null;
  }).filter(Boolean).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
export function jobsFeed(xml) {
  return entries(xml).map(e => { const j = parseJobs(e.text), m = e.d && monthOf(e.text, e.d); return j && m ? [e.d, m, j.n, j.u] : null; })
    .filter(Boolean).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/* ------------------------------------------------------------ results */
export function nvdaEvent([d, rev, yoy, u]) {
  return { id: 'nvda-' + d, d, pm: 1, imp: 3, cat: 'company', a: ['nvda'], u, k: 'nvda',
    t: rev ? 'Nvidia results: revenue $' + (rev / 1e9).toFixed(1) + ' billion' : 'Nvidia reports its results',
    x: yoy != null ? (yoy < 0 ? 'Down ' : 'Up ') + Math.abs(yoy) + '% on the same quarter a year earlier. Out after the US close.' : 'Out after the US close.' };
}
/* 8-Ks that carry results (item 2.02) filed after the baked list */
export function resultsSince(sub, since) {
  const f = (sub && sub.filings && sub.filings.recent) || { form: [] }, cik = String((sub && sub.cik) || '').replace(/^0+/, '');
  return f.form.map((x, i) => (x === '8-K' && /2\.02/.test(f.items[i] || '') && f.filingDate[i] > since
    ? { d: f.filingDate[i], pm: +String(f.acceptanceDateTime[i]).slice(11, 13) >= 19 ? 1 : 0, u: 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + f.accessionNumber[i].replace(/-/g, '') + '/' + f.primaryDocument[i] } : null)).filter(Boolean);
}

/* What came out since the baked file: four small reads of the publishers' own
   pages, each allowed to fail alone. */
const UA = 'pumpbubble.fun calendar (+https://pumpbubble.fun)';
const SEC = 'pumpbubble.fun insiders table (+https://pumpbubble.fun)';
export async function liveEvents({ fetcher = fetch, now = Date.now(), since = BAKED } = {}) {
  const get = async (u, ua = UA) => { const r = await tfetch(u, { headers: { 'user-agent': ua } }, 6000, fetcher); if (!r.ok) throw new Error(new URL(u).hostname + ' ' + r.status); return r; };
  const today = toDay(now), out = [], failed = [];
  /* a statement is out from 2 pm; the page before that is a 404 */
  const met = FED_NEXT.filter(d => d > since && etToUtc(d, '14:00') <= now);
  const jobs = [
    ['cpi', async () => { const l = cpiFeed(await (await get('https://www.bls.gov/feed/cpi.rss')).text()); l.forEach((r, i) => { if (r[0] > since) out.push(cpiEvent(r, l[i - 1])); }); }],
    ['jobs', async () => { for (const r of jobsFeed(await (await get('https://www.bls.gov/feed/empsit.rss')).text())) if (r[0] > since) out.push(jobsEvent(r)); }],
    ['fed', async () => {
      let prev = FED[FED.length - 1];
      for (const d of met) { const r = parseStatement(await (await get(statementUrl(d))).text()); if (!r) throw new Error('statement ' + d + ' not understood'); const row = [d, r.lo, r.hi, +(r.hi - prev[2]).toFixed(2)]; out.push(fedEvent(row)); prev = row; }
    }],
    ['nvda', async () => { for (const r of resultsSince(await (await get('https://data.sec.gov/submissions/CIK0001045810.json', SEC)).json(), since)) out.push({ ...nvdaEvent([r.d, null, null, r.u]), pm: r.pm }); }],
    ['ant', async () => { for (const r of resultsSince(await (await get('https://data.sec.gov/submissions/CIK0002130357.json', SEC)).json(), since)) out.push({ id: 'ant-' + r.d, d: r.d, pm: r.pm, imp: 3, cat: 'company', a: ['ant'], u: r.u, k: 'ant', t: 'Anthropic reports its results', x: r.pm ? 'Out after the US close.' : 'Out before the US open.' }); }],
  ];
  await Promise.all(jobs.map(([n, f]) => f().catch(e => failed.push(n + ': ' + String((e && e.message) || e).slice(0, 80)))));
  return { at: now, events: out.filter(e => e.d <= today), failed };
}

/* ------------------------------------------------------- every event */
export function baked() {
  const own = EVENTS.map(([d, a, imp, cat, t, x, u, o]) => ({ id: d + '-' + a[0], d, ...(o && o.pm ? { pm: 1 } : {}), imp, cat, a, t, x, u }));
  return [...own, ...FED.map(fedEvent), ...CPI.map((r, i) => cpiEvent(r, CPI[i - 1])), ...JOBS.map(jobsEvent), ...NVDA.map(nvdaEvent)];
}
/* The operator's own, from the console: checked here again, because they are
   drawn on a public page. */
export function cleanEvent(e) {
  const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, n);
  const d = s(e && e.d, 10), t = s(e && e.t, 90), u = s(e && e.u, 400);
  const a = (Array.isArray(e && e.a) ? e.a : []).filter(x => ASSETS.some(y => y.id === x));
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) || toDay(Date.parse(d)) !== d) return { error: 'pick a day' };
  if (t.length < 4) return { error: 'write what happened' };
  if (!a.length) return { error: 'pick at least one chart' };
  if (!/^https:\/\/[^\s"']+$/.test(u)) return { error: 'add a link to the news (https)' };
  return { id: s(e.id, 40).replace(/[^a-z0-9-]/gi, '') || 'x' + d.replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 7), d, ...(e.pm ? { pm: 1 } : {}), imp: 3,
    cat: CATS[e.cat] ? e.cat : 'world', a, t, x: s(e.x, 200), u };
}
/* one list, oldest first; a live read replaces a baked row of the same id */
export function allEvents(live = [], mine = []) {
  const m = new Map();
  for (const e of [...baked(), ...live, ...mine.filter(e => e && !e.error)]) m.set(e.id, e);
  return [...m.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}
/* the next scheduled ones, with their New York times */
export function upcoming(now = Date.now()) {
  const l = [...FED_NEXT.map(d => ({ d, t: etToUtc(d, '14:00'), k: 'fed', n: 'Fed rate decision' })),
    ...CPI_NEXT.map(d => ({ d, t: etToUtc(d, '08:30'), k: 'cpi', n: 'US inflation (CPI)' })), ...JOBS_NEXT.map(d => ({ d, t: etToUtc(d, '08:30'), k: 'jobs', n: 'US jobs report' }))];
  return l.filter(e => e.t > now).sort((a, b) => a.t - b.t).slice(0, 5);
}

/* ------------------------------------------------------------ prices */
const day = t => toDay(t * 1000);
export function series(r) {
  const out = [];
  const t = (r && r.timestamp) || [], c = (r && r.close) || [];
  for (let i = 0; i < t.length; i++) {
    if (!(c[i] > 0)) continue;
    /* the UTC day of a bar is its New York day: bars are stamped at midnight
       or at the open there, 04:00 to 14:30 UTC, coins at 00:00 */
    const d = day(t[i]);
    if (out.length && out[out.length - 1][0] === d) out[out.length - 1][1] = c[i];
    else if (!out.length || d > out[out.length - 1][0]) out.push([d, c[i]]);
  }
  return out;
}
/* A futures line is the nearest contract, and when that expires the next
   month's price takes its place — so the day it changes over is not a move.
   On 20 May 2026 the line fell 8.8% and oil fell 5.7%. The US crude contract
   ends three sessions before the 25th (or before the session preceding it);
   the day after, Brent's own move stands in: it changes at the turn of the
   month, never then. Gold changes at the turn of February, April, June, August
   and December; those two days read the GLD fund, which holds bars. */
export function rolls(days, kind) {
  const out = new Set();
  if (kind === 'oil') {
    for (let y = +days[0].slice(0, 4), end = +days[days.length - 1].slice(0, 4); y <= end; y++) for (let m = 1; m <= 12; m++) {
      const d25 = y + '-' + String(m).padStart(2, '0') + '-25', at = days.findIndex(d => d >= d25);
      const last = at < 0 ? -1 : at - (days[at] === d25 ? 3 : 4);
      if (last >= 0 && last + 1 < days.length) out.add(days[last + 1]);
    }
    /* the month in progress: its 25th is not in the list yet, so count on
       weekdays, with the holidays that can fall on a 25th (Christmas, Memorial
       Day when it is a Monday, Thanksgiving when it is a Thursday) */
    const now = days[days.length - 1], d25 = now.slice(0, 8) + '25';
    if (now < d25) {
      let t = Date.parse(d25);
      const wd = new Date(t).getUTCDay(), mon = d25.slice(5, 7);
      let left = [0, 6].includes(wd) || mon === '12' || (mon === '05' && wd === 1) || (mon === '11' && wd === 4) ? 4 : 3;
      while (left > 0) { t -= DAY; if (![0, 6].includes(new Date(t).getUTCDay())) left--; }
      const next = days.find(d => d > toDay(t));
      if (next) out.add(next);
    }
  }
  if (kind === 'gold') {
    for (let i = 1; i < days.length; i++) {
      if (days[i].slice(0, 7) === days[i - 1].slice(0, 7) || !['02', '04', '06', '08', '12'].includes(days[i].slice(5, 7))) continue;
      out.add(days[i]); out.add(days[i - 1]);
    }
  }
  return out;
}
const round = (v, n) => +(+v).toPrecision(n);
/* one asset, packed: first day, gaps, closes, and the corrected days */
export function pack(asset, s, helper, now = Date.now()) {
  const days = s.map(x => x[0]);
  const fix = {};
  if (helper && (asset.id === 'oil' || asset.id === 'gold')) {
    const at = new Map(helper.map((x, i) => [x[0], i]));
    for (const d of rolls(days, asset.id)) {
      const i = days.indexOf(d), j = at.get(d);
      /* the same two sessions in both, or no figure from the other */
      if (i > 0 && j > 0 && helper[j - 1][0] === days[i - 1]) fix[d] = round((helper[j][1] / helper[j - 1][1] - 1) * 100, 4);
    }
  }
  let g = '';
  for (let i = 1; i < days.length; i++) g += Math.min(35, Math.round((Date.parse(days[i]) - Date.parse(days[i - 1])) / DAY)).toString(36);
  const last = days[days.length - 1], today = toDay(now);
  /* today's bar moves until the day is over: midnight UTC for coins, the New
     York close for the rest */
  const live = last === today && (asset.kind === 'crypto' || now < etToUtc(today, '16:15'));
  const { y, ...pub } = asset;
  return { ...pub, s: days[0], g, c: s.map(x => round(x[1], 6)), ...(Object.keys(fix).length ? { fix, by: asset.id === 'oil' ? 'Brent' : 'the GLD fund' } : {}), ...(live ? { live: true } : {}) };
}
export async function readPrices({ fetcher = fetch, now = Date.now() } = {}) {
  const syms = [...ASSETS.map(a => a.y), ...HELP];
  const r = await tfetch('https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + syms.map(encodeURIComponent).join(',') + '&range=5y&interval=1d',
    { headers: { 'user-agent': 'Mozilla/5.0 (compatible; pumpbubble.fun)', accept: 'application/json' } }, 9000, fetcher);
  if (!r.ok) throw new Error('yahoo spark ' + r.status);
  const j = await r.json();
  const assets = [];
  for (const a of ASSETS) {
    const s = series(j[a.y]);
    if (s.length < 2) continue;
    assets.push(pack(a, s, a.id === 'oil' ? series(j['BZ=F']) : a.id === 'gold' ? series(j.GLD) : null, now));
  }
  if (assets.length < 5) throw new Error('yahoo spark: ' + assets.length + ' of ' + ASSETS.length + ' series');
  return { at: now, assets };
}

/* ------------------------------------------------------------ the feed */
export const PRICE_MS = 120_000, EVENT_MS = 2 * 3600_000, KEEP_S = 7 * 86400;
const mem = new Map();
/* This isolate's copy, then the data centre's, then the source; a source that
   refuses leaves the last good copy, whose age the answer carries. */
async function kept(id, ms, read, { notes, now, good = v => !!v }) {
  let hit = mem.get(id);
  if (hit && now - hit.v.at < ms) return hit.v;
  if (notes && !(hit && hit.busy)) {
    const n = await notes.get('why-' + id);
    if (n && n.at && (!hit || n.at > hit.v.at)) { hit = { v: n }; mem.set(id, hit); if (now - n.at < ms) return n; }
  }
  if (hit && hit.wait > now) return { ...hit.v, stale: true };
  const p = (pending[id] ||= read().finally(() => { pending[id] = null; }));
  try {
    const v = await p;
    if (!good(v)) throw new Error('nothing in it');
    mem.set(id, { v });
    if (notes) await notes.put('why-' + id, v, KEEP_S);
    return v;
  } catch (e) {
    if (!hit) throw e;
    /* ask again in a minute, not on every request */
    hit.wait = now + 60_000;
    return { ...hit.v, stale: true, error: String((e && e.message) || e).slice(0, 120) };
  }
}
const pending = {};
/* the operator's own events: read from the store ten minutes apart, and at once
   after the console saves one (`saved`) */
export const MINE_MS = 10 * 60_000;
const readMine = (mine, notes, now) => kept('mine', MINE_MS, async () => ({ at: now, events: (await mine()) || [] }), { notes, now }).then(v => v.events).catch(() => []);
export async function savedMine(events, { notes = null, now = Date.now() } = {}) {
  const v = { at: now, events };
  mem.set('mine', { v }); if (notes) await notes.put('why-mine', v, KEEP_S);
}
/* What traders expect of the next Fed meeting (src/odds.mjs), or null: it never
   holds the charts up and never stops them. Past the meeting, or three days old,
   it is not an expectation any more. */
export const ODDS_MS = 10 * 60_000;
let oddsRest = 0;   // a read that failed with nothing kept is not asked again for a minute
export async function fedOdds({ notes = null, fetcher = fetch, now = Date.now() } = {}) {
  if (now < oddsRest) return null;
  try {
    const o = await kept('odds', ODDS_MS, () => readOdds({ meetings: [...FED.map(x => x[0]), ...FED_NEXT], fetcher, now }), { notes, now });
    return o && o.t > now && now - o.at < 3 * 864e5 ? o : null;
  } catch { oddsRest = now + 60_000; return null; }
}

export async function chartsPayload({ notes = null, mine = async () => [], fetcher = fetch, now = Date.now() } = {}) {
  const [own, prices, live, odds] = await Promise.all([
    readMine(mine, notes, now),
    kept('prices', PRICE_MS, () => readPrices({ fetcher, now }), { notes, now }),
    kept('events', EVENT_MS, () => liveEvents({ fetcher, now }), { notes, now, good: v => v.failed.length < 5 }).catch(() => ({ events: [], failed: ['all'] })),
    fedOdds({ notes, fetcher, now }),
  ]);
  return { ok: true, at: prices.at, ...(prices.stale ? { stale: true } : {}), assets: prices.assets, cats: CATS,
    events: allEvents(live.events, own), next: upcoming(now), ...(odds ? { odds } : {}), ...(live.failed && live.failed.length ? { failed: live.failed } : {}) };
}
/* Recent days that moved far more than usual with nothing on record: what the
   operator may want to look up and add. */
export function gaps(payload, days = 45, n = 10) {
  const out = [];
  for (const p of payload.assets) {
    const a = unpack(p), from = a.day[a.n - 1] - days, i0 = Math.max(1, a.day.findIndex(d => d >= from));
    const typ = median(a.mv.slice(Math.max(1, a.n - 260)).filter(v => v != null).map(Math.abs)) || 1;
    for (const b of biggest(a, payload.events, i0, 6)) if (!b.ev.length && !b.prev.length && Math.abs(b.mv) >= 3 * typ) out.push({ a: a.id, sym: a.sym, d: b.d, mv: +b.mv.toFixed(2), pts: !!a.pts, x: Math.abs(b.mv) / typ });
  }
  return out.sort((x, y) => y.x - x.x).slice(0, n);
}
export function _reset() { oddsRest = 0; mem.clear(); for (const x of Object.keys(pending)) delete pending[x]; }
