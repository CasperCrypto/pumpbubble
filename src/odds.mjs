/* ==========================================================================
   pumpbubble.fun — what traders expect the Fed to do.

   Asked for as "polymarket and prediction on important events, so we can see
   stats on certain things and probability". Where the odds may come from was
   decided first:

   - Polymarket and Kalshi: their terms do not let another site republish their
     prices, and both are on the Polish Finance Ministry's register of illegal
     gambling sites (hazard.mf.gov.pl, read 2026-12-30), so no prices, no links
     and no widgets of theirs.
   - US interest-rate futures (30-day fed funds, CME) say the same thing and
     are far deeper: ~64,000 February contracts changed hands on a quiet day.
     A contract pays 100 minus the average rate of its month, so the rate
     before and after each meeting can be worked out, and the odds from the two.
     Read like the gold and oil futures on the same tab: Yahoo, one request.
   - Hyperliquid's own Fed market is the second opinion. Its terms (read
     2026-12-30) put no limit on showing prices, but only ~10,000 contracts are
     open in it, so it is never the headline, and it is left out when its two
     sides are more than four points apart.

   On 2026-12-30 the two agreed: 85% and 87% for a raise on 27 January.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { etToUtc } from './calendar.mjs';
import { series } from './why.mjs';

const HL = 'https://api.hyperliquid.xyz/info';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; pumpbubble.fun/1.0)', accept: 'application/json' };
const CODE = 'FGHJKMNQUVXZ';
const ym = d => d.slice(0, 7);
const next = m => { const [y, k] = m.split('-').map(Number); return k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; };
const prev = m => { const [y, k] = m.split('-').map(Number); return k === 1 ? `${y - 1}-12` : `${y}-${String(k - 1).padStart(2, '0')}`; };
const days = m => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k, 0)).getUTCDate(); };
export const contract = m => 'ZQ' + CODE[+m.slice(5) - 1] + m.slice(2, 4) + '.CBT';

/* The rate before and after each meeting, from the month averages the futures
   price in (`R`, by month). A decision takes effect the day after. A month with
   no meeting is all one rate, so it settles the meeting before it; two meetings
   in neighbouring months are solved from the later one back. What cannot be
   worked out is null. */
export function fedPath(R, meetings) {
  const out = meetings.map(d => ({ d, before: null, after: null }));
  const in_ = m => out.find(x => ym(x.d) === m);
  for (let k = out.length - 1; k >= 0; k--) {
    const m = next(ym(out[k].d)), r = R[m], n = in_(m);
    if (r == null) continue;
    if (!n) { out[k].after = r; continue; }
    if (n.after == null) continue;
    const share = +n.d.slice(8) / days(m);
    out[k].after = (r - (1 - share) * n.after) / share;
  }
  out.forEach((x, k) => {
    if (k) { x.before = out[k - 1].after; if (x.before != null) return; }
    const m = ym(x.d), p = prev(m), share = +x.d.slice(8) / days(m);
    if (!in_(p) && R[p] != null) x.before = R[p];
    else if (R[m] != null && x.after != null) x.before = (R[m] - (1 - share) * x.after) / share;
  });
  return out;
}
/* The Fed moves in quarter points, so an expected move of 0.21 is 85% one step
   and 15% none: how the futures market itself is usually read. */
export function steps(before, after) {
  if (before == null || after == null || Math.abs(after - before) > 1.5) return null;
  const x = (after - before) / .25, n = Math.floor(x + 1e-9), f = Math.max(0, x - n);
  return [{ s: n, p: 1 - f }, { s: n + 1, p: f }].filter(o => o.p >= .005).sort((a, b) => b.p - a.p).map(o => ({ s: o.s, p: +o.p.toFixed(3) }));
}
const chance = (l, s) => { const o = l && l.find(x => x.s === s); return o ? o.p : l ? 0 : null; };

/* the last meeting held and every one ahead */
export function around(all, now) {
  const l = [...new Set(all)].sort(), t = d => etToUtc(d, '14:00'), k = l.findIndex(d => t(d) > now);
  return k < 0 ? { ahead: [], last: l[l.length - 1] || null } : { ahead: l.slice(k), last: k ? l[k - 1] : null };
}

export async function readFutures({ meetings, fetcher = fetch, now = Date.now() }) {
  const { ahead, last } = around(meetings, now);
  if (!ahead.length) throw new Error('no meeting ahead');
  const today = new Date(now).toISOString().slice(0, 10), use = last ? [last, ...ahead] : ahead;
  const months = []; for (let m = last && ym(last) < ym(today) ? ym(last) : ym(today); months.length < 18; m = next(m)) { months.push(m); if (m > ym(ahead[ahead.length - 1])) break; }
  const r = await tfetch('https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + months.map(contract).join(',') + '&range=3mo&interval=1d', { headers: UA }, 9000, fetcher);
  if (!r.ok) throw new Error('rate futures: HTTP ' + r.status);
  const j = await r.json(), S = {}, all = new Set();
  for (const m of months) { S[m] = new Map(series(j[contract(m)]).filter(([, c]) => c > 80 && c <= 100).map(([d, c]) => [d, +(100 - c).toFixed(4)])); for (const d of S[m].keys()) all.add(d); }
  const line = [...all].sort();
  /* Yahoo leaves a day out when the close did not change (its chart endpoint,
     read beside this one, prints the same price on those days), so a missing
     day is the price before it: up to two weeks, never before the first one */
  for (const m of months) { let v = null, t = 0; for (const d of line) { if (S[m].has(d)) { v = S[m].get(d); t = Date.parse(d); } else if (v != null && Date.parse(d) - t <= 14 * 864e5) S[m].set(d, v); } }
  const on = d => Object.fromEntries(months.map(m => [m, S[m].get(d)]).filter(([, v]) => v != null));
  /* the latest day the next meeting can be worked out for */
  let at = null, path = null;
  for (let i = line.length - 1; i >= Math.max(0, line.length - 5) && !path; i--) { const p = fedPath(on(line[i]), use).filter(x => ahead.includes(x.d)); if (steps(p[0].before, p[0].after)) { at = line[i]; path = p; } }
  if (!path) throw new Error('rate futures: not enough prices');
  if (now - Date.parse(at) > 6 * 864e5) throw new Error('rate futures: last price ' + at);
  const odds = steps(path[0].before, path[0].after), lead = odds[0].s, h = [];
  for (const d of line) { const x = fedPath(on(d), use).find(y => y.d === ahead[0]), p = x && chance(steps(x.before, x.after), lead); if (p != null) h.push([d, p]); }
  /* what the last decision was given the day before it */
  let was = null;
  if (last) for (const d of line.filter(x => x < last).slice(-3).reverse()) { const x = fedPath(on(d), use).find(y => y.d === last), o = x && steps(x.before, x.after); if (o) { was = { d: last, on: d, odds: o }; break; } }
  return { at: now, day: at, meet: ahead[0], t: etToUtc(ahead[0], '14:00'), rate: +path[0].before.toFixed(2), odds, h,
    path: path.filter(x => x.after != null).map(x => [x.d, +x.after.toFixed(2)]), ...(was ? { was } : {}) };
}

/* Hyperliquid writes a market as "key:value|key:value" */
const kv = s => Object.fromEntries(String(s || '').split('|').map(x => { const i = x.indexOf(':'); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1).trim()]; }));
const NAMES = { 'template:policyRateIncrease': 1, 'template:policyRateNoChange': 0, 'template:policyRateDecrease': -1 };
export async function readSecond({ meet, step, fetcher = fetch }) {
  const ask = async body => { const r = await tfetch(HL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 6000, fetcher); if (!r.ok) throw new Error('hyperliquid: HTTP ' + r.status); return r.json(); };
  const m = await ask({ type: 'outcomeMeta' });
  const q = (m.questions || []).find(x => { const f = kv(x.description); return x.name === 'template:policyRateDecision' && /^Federal Open Market Committee$/i.test(f.institution || '') && String(f.scheduledDecision || '').startsWith(meet.replace(/-/g, '')); });
  if (!q) return null;
  const o = (m.outcomes || []).find(x => q.namedOutcomes.includes(x.outcome) && NAMES[x.name] === Math.sign(step));
  if (!o) return null;
  const yes = (o.sideSpecs || []).findIndex(s => /yes$/i.test(s.name)); if (yes < 0) return null;
  const b = await ask({ type: 'l2Book', coin: '#' + (o.outcome * 10 + yes) }), [bid, offer] = (b && b.levels) || [];
  if (!bid || !bid[0] || !offer || !offer[0]) return null;
  const lo = +bid[0].px, hi = +offer[0].px;
  return hi >= lo && hi - lo <= .04 ? +((lo + hi) / 2).toFixed(3) : null;
}
export async function readOdds({ meetings, fetcher = fetch, now = Date.now() }) {
  const f = await readFutures({ meetings, fetcher, now });
  const second = await readSecond({ meet: f.meet, step: f.odds[0].s, fetcher }).catch(() => null);
  return { ...f, ...(second != null ? { second } : {}) };
}

/* "Raise by 0.25", "No change", "Cut by 0.5" */
export const stepName = s => (!s ? 'No change' : (s > 0 ? 'Raise by ' : 'Cut by ') + Math.abs(s) * .25);
export const pctOf = p => (p > .99 ? 'over 99%' : p < .01 ? 'under 1%' : Math.round(p * 100) + '%');
