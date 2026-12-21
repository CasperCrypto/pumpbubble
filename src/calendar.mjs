/* Calendar: what moves markets this week — the Fed's meetings, the economic
   releases (CPI, payrolls, GDP, central-bank decisions) and the big companies
   reporting. The Calendar tab, a table. Asked for on 2026-12-06 as "FOMC,
   market calendars etc".

   Three public reads, none keyed:

   | what | source | note |
   |---|---|---|
   | FOMC meetings | federalreserve.gov/monetarypolicy/fomccalendars.htm | the Fed's own schedule; `*` = with projections (SEP). Decision at 2:00 pm ET on the second day |
   | economic releases | api.nasdaq.com/api/calendar/economicevents?date= | ~60 rows a day over 20 countries, times in US Eastern, actual / consensus / previous |
   | earnings | api.nasdaq.com/api/calendar/earnings?date= | every company reporting that day, market cap, EPS forecast, before / after the bell |

   **Nasdaq's economic calendar files each day's events under the next day's
   date** (measured 2026-12-06): `date=2026-12-10` carried the FOMC statement
   of Wednesday 9 December, `date=2025-11-20` the MBA mortgage index, which is
   published on Wednesdays, and every Tuesday release (NFIB, API crude) sat
   under a Wednesday. Its earnings calendar is not shifted (NVDA under
   2025-11-19, the day it reported). So the shift is measured on every build
   from the one release with a fixed weekday — MBA Mortgage Applications, every
   Wednesday — and assumed to be one day when no Wednesday is in sight.

   When Nasdaq refuses (src/gate.mjs pauses it ten minutes) the US releases
   come from the agencies' own schedules (src/releases.mjs): dates and times,
   no figures. There is no free, open list of who reports when, so earnings
   stay empty and the tab says so.

   Nothing is invented: a release not out yet has `a: null`, a consensus
   Nasdaq does not carry is null, and a time Nasdaq gives as "24H" (all day)
   has no clock time. */

import { DAY, ymd, addDays, weekday, usDst, etToUtc, etToday } from './calendar-time.mjs';
import { officialReleases } from './releases.mjs';
import { gatePaused, gateShut, gateOpen, gateState } from './gate.mjs';

export { ymd, addDays, weekday, usDst, etToUtc, etToday };

const UA = 'Mozilla/5.0 (compatible; pumpbubble.fun)';
const NASDAQ = 'https://api.nasdaq.com/api/calendar/';
export const FED_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';

/* the countries kept, as Nasdaq names them, with a short code for the table */
export const COUNTRIES = {
  'United States': 'US', 'Euro Zone': 'EU', Germany: 'DE', 'United Kingdom': 'UK', Japan: 'JP',
  China: 'CN', Canada: 'CA', Australia: 'AU', Switzerland: 'CH',
};

/* What a trader plans the week around. Central banks first: a decision, its
   statement, the press conference, the minutes, the projections. */
const CB = /Interest Rate Decision|Rate Statement|Monetary Policy (Statement|Assessment|Report)|FOMC (Statement|Minutes|Economic Projections|Press Conference)|BOC Press Conference|SNB Press Conference|ECB Press Conference|Loan Prime Rate/i;
const US_KEY = /^(Core )?(CPI|PPI)$|^(Core )?PCE Price Index|^Nonfarm Payrolls$|^Unemployment Rate$|^GDP$|^Retail Sales\b|^Core Retail Sales|^ISM (Manufacturing|Non-Manufacturing) PMI$|JOLTS Job Openings|^Initial Jobless Claims$|Michigan Consumer Sentiment$|^Average Hourly Earnings|Fed Chair|Durable Goods Orders$/i;
const WORLD_KEY = /^(German |National )?(Core )?(CPI|HICP)$|^GDP( Annualized)?$|^Unemployment Rate( s\.a\.)?$|^Employment Change$|^Retail Sales$|Lagarde Speaks|BoE Gov|BoJ Gov|Governor .* Speaks/i;
export function importance(country, name) {
  const n = String(name || '').trim();
  if (CB.test(n)) return 3;
  if (country === 'US' ? US_KEY.test(n) : WORLD_KEY.test(n)) return 2;
  return country === 'US' ? 1 : 0;
}

/* ---- the Fed's own schedule ---- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = s => MONTHS.indexOf(String(s || '').trim().slice(0, 3).toLowerCase()) + 1;
/* Every scheduled two-day meeting on the page. "Apr/May" with "30-1" ends in
   May; a one-day notation vote or an unscheduled call is not a meeting. */
export function parseFomc(html) {
  const out = [];
  const years = String(html || '').split(/(?=<h4><a id="\d+">\d{4} FOMC Meetings)/);
  for (const sec of years) {
    const ym = sec.match(/^<h4><a id="\d+">(\d{4}) FOMC Meetings/);
    if (!ym) continue;
    const y = +ym[1];
    const re = /fomc-meeting__month[^>]*><strong>([^<]+)<\/strong>[\s\S]*?fomc-meeting__date[^>]*>([^<]+)</g;
    let m;
    while ((m = re.exec(sec))) {
      const months = m[1].split('/');
      const dm = m[2].trim().match(/^(\d{1,2})-(\d{1,2})(\*?)/);
      if (!dm) continue;
      const m1 = monthOf(months[0]), m2 = monthOf(months[months.length - 1]);
      if (!m1 || !m2) continue;
      const d1 = +dm[1], d2 = +dm[2];
      /* a meeting from 31 Dec into January would carry into the next year */
      const y2 = m2 < m1 ? y + 1 : y;
      const start = `${y}-${String(m1).padStart(2, '0')}-${String(d1).padStart(2, '0')}`;
      const end = `${y2}-${String(m2).padStart(2, '0')}-${String(d2).padStart(2, '0')}`;
      out.push({ start, end, sep: dm[3] === '*', decision: etToUtc(end, '14:00') });
    }
  }
  return out.sort((a, b) => a.decision - b.decision);
}

/* ---- Nasdaq rows ---- */
/* a value as Nasdaq prints it ("4.25%", "181K"), or null when it is not out */
export function cleanVal(v) {
  const s = String(v == null ? '' : v).replace(/&nbsp;/g, ' ').replace(/[<>]/g, '').trim();
  return s ? s.slice(0, 24) : null;
}
const cleanName = v => String(v || '').replace(/&amp;/g, '&').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

/* How many days Nasdaq's `date` runs ahead of the events it lists: the
   Wednesday-only MBA index says which day it really is. */
export function measureShift(pages) {
  const votes = { 0: 0, 1: 0 };
  for (const { q, rows } of pages) {
    if (!(rows || []).some(r => r && r.country === 'United States' && /^MBA Mortgage Applications$/.test(cleanName(r.eventName)))) continue;
    if (weekday(q) === 3) votes[0]++;
    else if (weekday(addDays(q, -1)) === 3) votes[1]++;
  }
  return votes[0] > votes[1] ? 0 : 1;
}

/* One query's rows as events on their real day. Only the countries above;
   outside the US only what is important, so the table stays readable. */
export function eventRows(q, rows, shift) {
  const day = addDays(q, -shift);
  const out = [], seen = new Set();
  for (const r of rows || []) {
    const c = COUNTRIES[r && r.country];
    if (!c) continue;
    const n = cleanName(r.eventName);
    if (!n) continue;
    const imp = importance(c, n);
    if (c !== 'US' && imp < 2) continue;
    const time = /^\d{1,2}:\d{2}$/.test(String(r.gmt || '').trim()) ? String(r.gmt).trim().padStart(5, '0') : null;
    const ev = { d: day, tm: time, t: time ? etToUtc(day, time) : null, c, n, imp,
      a: cleanVal(r.actual), f: cleanVal(r.consensus), p: cleanVal(r.previous) };
    const key = [ev.tm, c, n, ev.a, ev.f, ev.p].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}

/* "$1,642,510,550,000" → 1642510550000 */
const money = s => { const n = +String(s || '').replace(/[$,]/g, ''); return Number.isFinite(n) && n > 0 ? n : null; };
export const EARN_MIN_CAP = 5e9;
export function earningRows(day, rows, minCap = EARN_MIN_CAP) {
  const out = [];
  for (const r of rows || []) {
    const cap = money(r && r.marketCap);
    const sym = String((r && r.symbol) || '').trim();
    if (!cap || cap < minCap || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) continue;
    out.push({
      d: day, sym, name: cleanName(r.name), cap,
      when: r.time === 'time-pre-market' ? 'pre' : r.time === 'time-after-hours' ? 'post' : null,
      eps: cleanVal(r.epsForecast), ests: +r.noOfEsts || null, lastEps: cleanVal(r.lastYearEPS),
      q: cleanVal(r.fiscalQuarterEnding),
    });
  }
  return out.sort((a, b) => b.cap - a.cap);
}

/* ---- reads, each remembered on its own clock ---- */
const mem = new Map();
async function remembered(key, ttl, read) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  try {
    const v = await read();
    mem.set(key, { at: Date.now(), v });
    if (mem.size > 80) mem.delete(mem.keys().next().value);
    return v;
  } catch (e) {
    /* a failed read serves the last answer for up to a day */
    if (hit && Date.now() - hit.at < DAY) return hit.v;
    throw e;
  }
}
async function getJson(url, fetcher) {
  const r = await fetcher(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(new URL(url).hostname + ' ' + r.status);
  return r.json();
}
/* how far the agencies' schedules are shown, in days */
const OFFICIAL_AHEAD = 21;
/* Three failures in a row pause Nasdaq's calendar for ten minutes: a build asks
   it thirteen times, and each can hang for its whole timeout. One day failing
   among answers is only that day. */
const GATE = 'nasdaq-calendar', PAUSE_MS = 10 * 60_000, GIVE_UP = 3;
let misses = 0;
async function nasdaqRows(kind, q, fetcher) {
  if (gatePaused(GATE)) throw new Error(gateState(GATE).err || 'nasdaq paused');
  try {
    const j = await getJson(NASDAQ + kind + '?date=' + q, fetcher);
    gateOpen(GATE); misses = 0;
    return (j && j.data && j.data.rows) || [];
  } catch (e) { if (++misses >= GIVE_UP) { misses = 0; gateShut(GATE, (e && e.message) || e, PAUSE_MS); } throw e; }
}

/* In groups of four, so a cold build is not fifteen requests in the same instant */
async function paced(items, fn, n = 4) {
  const out = [];
  for (let i = 0; i < items.length; i += n) out.push(...await Promise.allSettled(items.slice(i, i + n).map(fn)));
  return out;
}

/* The tab's data: yesterday to six days out (New York days). */
export async function calendarData({ now = Date.now(), fetcher = fetch, back = 1, ahead = 6, pick = 'auto' } = {}) {
  const today = etToday(now);
  const errors = {};
  const queries = [];
  for (let i = -back; i <= ahead + 1; i++) queries.push(addDays(today, i));
  const days = [];
  for (let i = -back; i <= ahead; i++) days.push(addDays(today, i));

  /* the console can pin the agencies' schedules; Nasdaq is then not asked */
  const nasdaq = pick !== 'official';
  const [fedR, evR, ernR] = await Promise.all([
    remembered('fed', 12 * 3_600_000, async () => {
      const r = await fetcher(FED_URL, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('federalreserve.gov ' + r.status);
      const m = parseFomc(await r.text());
      if (!m.length) throw new Error('federalreserve.gov: no meetings found');
      return m;
    }).then(v => ({ v }), e => ({ e })),
    paced(nasdaq ? queries : [], q => remembered('ev:' + q, q <= addDays(today, 1) ? 10 * 60_000 : 2 * 3_600_000,
      () => nasdaqRows('economicevents', q, fetcher)).then(rows => ({ q, rows }))),
    paced(nasdaq ? days.filter(d => d >= today && weekday(d) % 6 !== 0) : [], d => remembered('er:' + d, d === today ? 30 * 60_000 : 3 * 3_600_000,
      () => nasdaqRows('earnings', d, fetcher)).then(rows => ({ d, rows }))),
  ]);

  const pages = evR.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (pages.length < evR.length) errors.economic = `${evR.length - pages.length} of ${evR.length} days did not load`;
  const shift = measureShift(pages);
  const first = days[0];
  let last = days[days.length - 1];
  let raw = pages.flatMap(p => eventRows(p.q, p.rows, shift)), via = '';
  /* half the days or more missing: the agencies' whole week beats Nasdaq's holes */
  if (pages.length * 2 <= queries.length && pick !== 'nasdaq') {
    try {
      /* no figures to wait for, so the dates further out are worth more */
      last = addDays(today, OFFICIAL_AHEAD);
      const years = [...new Set([today, last].map(d => +d.slice(0, 4)))];
      const o = await remembered('official:' + years, 12 * 3_600_000, () => officialReleases(fetcher, years));
      raw = o.events; via = 'official';
      delete errors.economic;
      if (o.failed.length) errors.agencies = o.failed.join(', ');
    } catch (e) { errors.official = String((e && e.message) || e).slice(0, 120); if (!nasdaq) errors.economic = errors.official; }
  }
  const events = raw
    .filter(e => e.d >= first && e.d <= last)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0) || ((a.t ?? -1) - (b.t ?? -1)) || b.imp - a.imp);

  const ern = ernR.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (ern.length < ernR.length) errors.earnings = `${ernR.length - ern.length} of ${ernR.length} days did not load`;
  if (!nasdaq) errors.earnings = 'Nasdaq is switched off';
  const earnings = ern.flatMap(x => earningRows(x.d, x.rows));

  let fomc = null;
  if (fedR.v) {
    const meetings = fedR.v;
    const next = meetings.find(m => m.decision > now - 3 * 3_600_000) || null;
    const lastOne = [...meetings].reverse().find(m => m.decision <= now) || null;
    fomc = {
      next, last: lastOne,
      upcoming: meetings.filter(m => m.decision > now).slice(0, 8),
      year: meetings.filter(m => m.end.slice(0, 4) === today.slice(0, 4)),
    };
  } else errors.fomc = String(fedR.e && fedR.e.message || fedR.e).slice(0, 120);

  return { at: now, today, days, shift, events, earnings, fomc, errors, ...(via ? { via } : {}) };
}

/* tests start each case from an empty memory */
export function _resetCalendar() { mem.clear(); gateOpen(GATE); misses = 0; }
