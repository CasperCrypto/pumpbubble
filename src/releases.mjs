/* The US agencies' own release schedules — the Calendar's backup.

   Nasdaq's calendar stopped answering the Worker around 2026-12-17 and the tab
   was left with the Fed's meetings alone. The three agencies that publish most
   of what markets wait for each publish the schedule too, and works of the US
   government carry no copyright (17 U.S.C. 105):

   | agency | file | what |
   |---|---|---|
   | Bureau of Labor Statistics | bls.gov/schedule/<year>/home.htm | CPI, PPI, the jobs report, JOLTS |
   | Bureau of Economic Analysis | apps.bea.gov/API/signup/release_dates.json | GDP, PCE, trade |
   | Census Bureau | census.gov/economic-indicators/calendar-listview.html | retail sales, housing, durable goods |

   BLS also has a calendar file (bls.ics), and on 2026-12-21 it stopped at
   30 December while the page already had all of 2027: January's CPI and jobs
   report would have been missing without a word. So the page is read, for each
   year the days asked about fall in.

   They give the date and the minute, and nothing else: no forecast, no
   previous figure, no result. Those are null, and the page says why. */

import { tfetch } from './tfetch.mjs';
import { etToUtc } from './calendar-time.mjs';

export const BLS_URL = 'https://www.bls.gov/schedule/';
export const BEA_URL = 'https://apps.bea.gov/API/signup/release_dates.json';
export const CENSUS_URL = 'https://www.census.gov/economic-indicators/calendar-listview.html';
/* BLS asks automated readers to say who they are */
const UA = 'pumpbubble.fun calendar (+https://pumpbubble.fun)';

/* The agency's title → the name traders use, and how much it matters (2 = the
   Market movers view). A title not listed is not shown: state, metro and
   industry breakdowns outnumber the headline releases. */
const BLS = {
  'Consumer Price Index': ['CPI', 2], 'Producer Price Index': ['PPI', 2],
  'Employment Situation': ['Nonfarm Payrolls and Unemployment Rate', 2],
  'Job Openings and Labor Turnover Survey': ['JOLTS Job Openings', 2],
  'Employment Cost Index': ['Employment Cost Index', 1], 'Productivity and Costs': ['Productivity and Unit Labor Costs', 1],
  'U.S. Import and Export Price Indexes': ['Import and Export Prices', 1], 'Real Earnings': ['Real Earnings', 1],
};
const BEA = {
  'Gross Domestic Product': ['GDP', 2], 'Personal Income and Outlays': ['PCE Price Index, Personal Income and Spending', 2],
  'U.S. International Trade in Goods and Services': ['Trade Balance', 1], 'Corporate Profits': ['Corporate Profits', 1],
};
const CENSUS = [
  [/^Advance Monthly (Sales for )?Retail/i, 'Retail Sales', 2], [/^Advance Report.*Durable Goods/i, 'Durable Goods Orders', 2],
  [/^New Residential Construction/i, 'Housing Starts and Building Permits', 1], [/^New Residential Sales/i, 'New Home Sales', 1],
  [/^Construction Spending/i, 'Construction Spending', 1], [/^Full Report.*Manufacturers/i, 'Factory Orders', 1],
  [/^Advance Economic Indicators/i, 'Advance Goods Trade, Retail and Wholesale Inventories', 1],
];
const ev = (d, tm, n, imp, src) => ({ d, tm, t: etToUtc(d, tm), c: 'US', n, imp, a: null, f: null, p: null, src });
const dash = s => s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);

/* One row a release: date, time, "<strong>Title</strong> for December 2026". */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function parseBls(html) {
  const out = [], two = n => String(n).padStart(2, '0');
  /* a row at a time: a holiday's row has no time, and a pattern let past the
     end of it gave New Year's Day the JOLTS release of the 5th */
  for (const tr of String(html || '').split('<tr')) {
    const d = tr.match(/class="date-cell">(?:<p>)?\s*[A-Za-z]+, ([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
    const t = tr.match(/class="time-cell">(?:<p>)?\s*(\d{1,2}):(\d{2}) ([AP])M/);
    const n = tr.match(/class="desc-cell">(?:<p>)?\s*<strong>([^<]+)<\/strong>/);
    const k = n && BLS[n[1].replace(/&amp;/g, '&').replace(/\s*\((Monthly|Quarterly|Annual)\)\s*$/, '').trim()], mo = d ? MONTHS.indexOf(d[1]) + 1 : 0;
    if (!k || !t || !mo) continue;
    out.push(ev(d[3] + '-' + two(mo) + '-' + two(d[2]), two(+t[1] % 12 + (t[3] === 'P' ? 12 : 0)) + ':' + t[2], k[0], k[1], 'BLS'));
  }
  return out;
}
/* BEA's times are UTC instants; the day they fall on in New York is the UTC
   day, since every release is in the American morning. */
export function parseBea(j) {
  const out = [];
  for (const [title, k] of Object.entries(BEA)) {
    for (const s of new Set((j && j[title] && j[title].release_dates) || [])) {
      const t = Date.parse(s);
      if (!Number.isFinite(t)) continue;
      const d = new Date(t).toISOString().slice(0, 10);
      const tm = ['08:30', '10:00', '09:00', '11:00'].find(x => etToUtc(d, x) === t) || null;
      out.push({ ...ev(d, tm || '08:30', k[0], k[1], 'BEA'), tm, t });
    }
  }
  return out;
}
export function parseCensus(html) {
  const out = [], seen = new Set();
  const re = /<tr[^>]*>\s*<td[^>]*>\s*<a[^>]*>([^<]+)<\/a>\s*<\/td>\s*<td[^>]*sorttable_customkey="(\d{8})(\d{2})(\d{2})"/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const title = m[1].replace(/&amp;/g, '&').trim();
    const k = CENSUS.find(([r]) => r.test(title));
    const id = k && k[1] + m[2];
    if (!k || seen.has(id)) continue;
    seen.add(id);
    out.push(ev(dash(m[2]), m[3] + ':' + m[4], k[1], k[2], 'Census'));
  }
  return out;
}

const get = async (url, fetcher) => {
  const r = await tfetch(url, { headers: { 'user-agent': UA } }, 8000, fetcher);
  if (!r.ok) throw new Error(new URL(url).hostname + ' ' + r.status);
  return r;
};
/* Every release the three publish, soonest first. One agency failing leaves
   the other two and is named in `failed`; all three failing throws. */
export async function officialReleases(fetcher = fetch, years = [new Date().getUTCFullYear()]) {
  const reads = [
    ...years.map(y => ['BLS', get(BLS_URL + y + '/home.htm', fetcher).then(r => r.text()).then(parseBls)]),
    ['BEA', get(BEA_URL, fetcher).then(r => r.json()).then(parseBea)],
    ['Census', get(CENSUS_URL, fetcher).then(r => r.text()).then(parseCensus)],
  ];
  const res = await Promise.allSettled(reads.map(r => r[1]));
  const events = [], failed = [];
  res.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.length) events.push(...r.value);
    else if (!failed.includes(reads[i][0])) failed.push(reads[i][0]);
  });
  if (!events.length) throw new Error('no agency schedule loaded');
  return { events: events.sort((a, b) => a.t - b.t), failed };
}
