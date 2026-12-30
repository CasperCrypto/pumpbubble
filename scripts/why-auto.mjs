/* Bakes the Charts tab's official events into src/whyauto.mjs:

     node scripts/why-auto.mjs --write

   Everything here is read from the body that published it, and every row keeps
   the page it came from:
   - the Fed's decisions, from its own statements (what the target range was set
     to), checked against its open-market table;
   - US inflation, from the BLS's flat files: the 12-month change of the
     not-seasonally-adjusted index, which is the figure the news prints and is
     never revised — on the days BLS's own schedule says it came out;
   - US jobs, from each report as it was first published: payrolls are revised
     for years, and the figure markets answered is the first one;
   - Nvidia's results: the day of the 8-K (item 2.02), the revenue from its XBRL.
   New ones are read live by src/why.mjs; this is the history. */
import fs from 'node:fs';
import { parseFomc, FED_URL } from '../src/calendar.mjs';
import { parseStatement, statementUrl, parseJobs, jobsUrl } from '../src/why.mjs';

const UA = 'pumpbubble.fun calendar (+https://pumpbubble.fun)';
const SEC = 'pumpbubble.fun insiders table (+https://pumpbubble.fun)';
const FROM = '2021-12-30';
const get = async (u, ua = UA) => { const r = await fetch(u, { headers: { 'user-agent': ua } }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); };
const today = new Date().toISOString().slice(0, 10);

/* ---- the Fed ---- */
const meetings = parseFomc(await get(FED_URL)).map(m => m.end);
const past = meetings.filter(d => d >= FROM && d <= today), ahead = meetings.filter(d => d > today);
const fed = [];
let prev = null;
for (const d of ['2021-12-15', ...past]) {
  const r = parseStatement(await get(statementUrl(d)));
  if (!r) throw new Error('no target range in the statement of ' + d);
  if (d >= FROM) fed.push([d, r.lo, r.hi, prev ? +(r.hi - prev.hi).toFixed(2) : null]);
  prev = r;
}
/* the open-market table lists changes only, on the day they took effect */
const omo = (await get('https://www.federalreserve.gov/monetarypolicy/openmarket.htm'));
const eff = [];
for (const m of omo.matchAll(/<h4[^>]*>(\d{4})<\/h4>([\s\S]*?)<\/table>/g)) {
  for (const tr of m[2].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = tr[1].replace(/<[^>]+>/g, '|').replace(/\s+/g, ' ').split('|').map(s => s.trim()).filter(Boolean);
    const t = Date.parse(c[0] + ' ' + m[1] + ' UTC');
    if (Number.isFinite(t) && /-/.test(c[c.length - 1])) eff.push([new Date(t).toISOString().slice(0, 10), c[c.length - 1]]);
  }
}
for (const [d, lo, hi, chg] of fed.filter(x => x[3])) {
  const next = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  const row = eff.find(e => e[0] === next);
  if (!row || row[1] !== lo.toFixed(2) + '-' + hi.toFixed(2)) throw new Error('the two Fed pages disagree about ' + d + ': ' + JSON.stringify([lo, hi, chg, row]));
}

/* ---- inflation ---- */
const cu = await get('https://download.bls.gov/pub/time.series/cu/cu.data.1.AllItems');
const series = id => { const o = {}; for (const l of cu.split('\n')) { const c = l.split('\t').map(s => s.trim()); if (c[0] === id && /^M(0\d|1[0-2])$/.test(c[2]) && +c[3] > 0) o[c[1] + '-' + c[2].slice(1)] = +c[3]; } return o; };
const all = series('CUUR0000SA0');
const yoy = (s, k) => { const p = (+k.slice(0, 4) - 1) + k.slice(4); return s[k] && s[p] ? Math.round((s[k] / s[p] - 1) * 1000) / 10 : null; };
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const cpi = [], cpiNext = [], jobs = [], jobsNext = [], reports = [];
for (let y = 2022; y <= new Date().getUTCFullYear() + 1; y++) {
  for (const tr of (await get('https://www.bls.gov/schedule/' + y + '/home.htm')).split('<tr')) {
    const day = tr.match(/class="date-cell">(?:<p>)?\s*[A-Za-z]+, ([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
    const what = tr.match(/class="desc-cell">(?:<p>)?\s*<strong>(Consumer Price Index|Employment Situation)\s*<\/strong>\s*for\s+([A-Z][a-z]+) (\d{4})/);
    if (!day || !what) continue;
    const d = day[3] + '-' + String(MON.indexOf(day[1]) + 1).padStart(2, '0') + '-' + day[2].padStart(2, '0');
    const m = what[3] + '-' + String(MON.indexOf(what[2]) + 1).padStart(2, '0');
    if (/^Employment/.test(what[1])) {
      if (d > today) { jobsNext.push(d); continue; }
      reports.push([d, m]);
      continue;
    }
    if (d > today) { cpiNext.push(d); continue; }
    const v = yoy(all, m);
    if (v == null) { console.log('no 12-month figure for ' + m + ', released ' + d); continue; }
    cpi.push([d, m, v]);
  }
}
for (let i = 0; i < reports.length; i += 3) {
  await Promise.all(reports.slice(i, i + 3).map(async ([d, m]) => {
    const j = parseJobs(await get(jobsUrl(d)));
    if (j) jobs.push([d, m, j.n, j.u]); else console.log('jobs report not understood: ' + d);
  }));
  await new Promise(r => setTimeout(r, 400));
}
cpi.sort((a, b) => (a[0] < b[0] ? -1 : 1));
jobs.sort((a, b) => (a[0] < b[0] ? -1 : 1));

/* ---- Nvidia ---- */
const sub = JSON.parse(await get('https://data.sec.gov/submissions/CIK0001045810.json', SEC)).filings.recent;
const revText = await get('https://data.sec.gov/api/xbrl/companyconcept/CIK0001045810/us-gaap/Revenues.json', SEC);
const rev = JSON.parse(revText).units.USD
  .filter(r => { const n = (Date.parse(r.end) - Date.parse(r.start)) / 864e5; return n > 80 && n < 100; });
/* a fourth quarter is never filed by itself: the year less its nine months */
const long = JSON.parse(revText).units.USD.map(r => ({ ...r, n: (Date.parse(r.end) - Date.parse(r.start)) / 864e5 }));
for (const y of long.filter(r => r.n > 355 && r.n < 380)) {
  const nine = long.find(r => r.start === y.start && r.n > 260 && r.n < 285);
  if (nine && !rev.some(r => r.end === y.end)) rev.push({ end: y.end, start: nine.end, val: y.val - nine.val });
}
rev.sort((a, b) => (a.end < b.end ? -1 : 1));
const quarter = d => { const q = rev.filter(r => r.end < d && Date.parse(d) - Date.parse(r.end) < 60 * 864e5); return q.length ? q[q.length - 1] : null; };
const before = q => rev.find(r => Math.abs(Date.parse(q.end) - Date.parse(r.end) - 364 * 864e5) < 12 * 864e5);
const nvda = [];
sub.form.forEach((f, i) => {
  const d = sub.filingDate[i];
  if (f !== '8-K' || !/2\.02/.test(sub.items[i]) || d < FROM) return;
  const q = quarter(d), b = q && before(q);
  const acc = sub.accessionNumber[i].replace(/-/g, '');
  /* a warning ahead of the results is not the results */
  if (+sub.acceptanceDateTime[i].slice(11, 13) < 14) return;
  nvda.push([d, q ? q.val : null, q && b ? Math.round((q.val / b.val - 1) * 100) : null, 'https://www.sec.gov/Archives/edgar/data/1045810/' + acc + '/' + sub.primaryDocument[i]]);
});
nvda.sort((a, b) => (a[0] < b[0] ? -1 : 1));

const out = `/* Generated by scripts/why-auto.mjs on ${today} — do not edit by hand.
   The Fed's statements, BLS's schedule and index files, Nvidia's SEC filings:
   all US government publications. */
export const BAKED = ${JSON.stringify(today)};
/* [day, target range from, to, change from the meeting before] */
export const FED = ${JSON.stringify(fed)};
export const FED_NEXT = ${JSON.stringify(ahead)};
/* [day it came out, the month it is about, 12-month change %] */
export const CPI = ${JSON.stringify(cpi)};
export const CPI_NEXT = ${JSON.stringify(cpiNext.sort())};
/* [day, month, payrolls as first published, unemployment %] */
export const JOBS = ${JSON.stringify(jobs)};
export const JOBS_NEXT = ${JSON.stringify(jobsNext.sort())};
/* [day filed, quarter's revenue, % on a year earlier, the filing]; all came out after the close */
export const NVDA = ${JSON.stringify(nvda)};
`;
console.log('fed', fed.length, JSON.stringify(fed.slice(-9)));
console.log('cpi', cpi.length, JSON.stringify(cpi.slice(-16)));
console.log('jobs', jobs.length, JSON.stringify(jobs));
console.log('next', ahead.slice(0, 3), cpiNext.slice(0, 3), jobsNext.slice(0, 3));
console.log('nvda', nvda.length, JSON.stringify(nvda.map(x => x.slice(0, 3))));
if (process.argv.includes('--write')) { fs.writeFileSync(new URL('../src/whyauto.mjs', import.meta.url), out); console.log('written', out.length); }
