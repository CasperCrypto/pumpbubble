/* ==========================================================================
   pumpbubble.fun — Research: the big reports, and whether they were right.

   Asked for as "there are big reports and they are accurate, research about the
   future, market, industry". Checked, and it is only half true: a year ago the
   US government expected oil at $55 for 2026 and it averaged $96; three banks
   had Bitcoin at $143,000–150,000; the S&P 500 calls were close. So the reports
   are here with the one figure worth knowing from each, and beside them the
   scoreboard: what they said, what happened, and what they say now.

   - REPORTS: read by hand; the figure was seen on the publisher's own page, or
     (IMF, OECD, IEA, McKinsey, whose sites refuse servers) in two news reports
     quoting it. One line in our words, one link, never their text.
   - CALLS: dated forecasts with the page they were read on. What happened is a
     live price, or a figure with its own link. A miss is arithmetic, not a
     judgement; nobody is called wrong before the date they named. A rate we
     typed by hand stops being "now" at the next meeting (`nowTo`).
   - PAPERS: new titles from the feeds the Fed, the ECB and NBER publish.
   Add a report by adding a row; its Chinese goes in scripts/zh-dict.py.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { clean } from './core.mjs';
import { closeOn } from './energydesk.mjs';

export const TOPICS = { ai: 'AI', economy: 'Economy', markets: 'Markets', energy: 'Energy', crypto: 'Crypto', startups: 'Startups' };

export const REPORTS = [
  { d: '2026-12-10', by: 'World Gold Council', t: 'Gold Outlook 2027', topic: 'markets', x: 'Gold stays within 5% of today’s price if nothing changes. A weaker economy would lift it 10–20%.', u: 'https://www.gold.org/goldhub/research/gold-outlook-2027' },
  { d: '2026-12-09', by: 'US Federal Reserve', t: 'Economic projections', topic: 'economy', x: 'Its own officials see rates at 4.6% at the end of 2027, up from 4–4.25% now, and inflation down to 2.4%.', u: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20261209.htm' },
  { d: '2026-12-08', by: 'US energy agency (EIA)', t: 'Short-Term Energy Outlook', topic: 'energy', x: 'Brent oil averages $85 in 2027, down from $96, as Gulf oil comes back.', u: 'https://www.eia.gov/outlooks/steo/' },
  { d: '2026-12-07', by: 'Bank for International Settlements', t: 'Quarterly Review', topic: 'markets', x: 'Borrowing got more expensive for companies, and lenders now tell strong AI borrowers from weak ones.', u: 'https://www.bis.org/publications/qr-202612' },
  { d: '2026-12-04', by: 'OECD', t: 'Economic Outlook', topic: 'economy', x: 'The world grows 3.3% in 2027. The US slows to 2.4%.', u: 'https://www.oecd.org/en/publications/2026/12/oecd-economic-outlook-volume-2026-issue-2_a0662bef.html' },
  { d: '2026-12-02', by: 'BlackRock', t: '2027 Global Outlook', topic: 'markets', x: 'The biggest fund manager now prefers companies that earn more by using AI to those that build it.', u: 'https://www.blackrock.com/corporate/insights/blackrock-investment-institute/outlook' },
  { d: '2026-11-19', by: 'International Energy Agency', t: 'World Energy Outlook 2026', topic: 'energy', x: 'Data centers will use twice the power by 2030, about 1,000 TWh. Air conditioning adds even more by 2035.', u: 'https://www.iea.org/reports/world-energy-outlook-2026' },
  { d: '2026-11-13', by: 'US Federal Reserve', t: 'Financial Stability Report', topic: 'ai', x: '87% of the bankers and investors it asked name AI as a risk to the system. In spring it was 50%.', u: 'https://www.federalreserve.gov/publications/files/financial-stability-report-20261113.pdf' },
  { d: '2026-10-25', by: 'Y Combinator', t: 'Requests for Startups, Winter 2027', topic: 'startups', x: 'What it wants to fund next: robots made in America, supplies for data centers, business in space, AI for government.', u: 'https://www.ycombinator.com/rfs' },
  { d: '2026-10-13', by: 'IMF', t: 'World Economic Outlook', topic: 'economy', x: 'The world grows 3.1% in 2026 and 3.4% in 2027, if ships pass Hormuz again by March.', u: 'https://www.imf.org/en/Publications/WEO' },
  { d: '2026-10-08', by: 'PitchBook and NVCA', t: 'Venture Monitor, Q3 2026', topic: 'startups', x: 'US startups raised $515.8B in nine months, a record. 82.7% of it went to AI.', u: 'https://nvca.org/pitchbook-nvca-venture-monitor/' },
  { d: '2026-10-07', by: 'Nathan Benaich', t: 'State of AI Report 2026', topic: 'ai', x: 'Getting the same result from AI costs about 13 times less every year.', u: 'https://nathanbenaich.substack.com/p/state-of-ai-2026' },
  { d: '2026-08-25', by: 'McKinsey', t: 'The state of AI in 2026', topic: 'ai', x: '89% of companies use AI. Only 37% say it has added to their profit, the same as a year before.', u: 'https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai' },
  { d: '2026-04-13', by: 'Stanford University', t: 'AI Index 2026', topic: 'ai', x: 'Private money put $285.9B into US AI companies in 2025, against $12.4B in China.', u: 'https://hai.stanford.edu/ai-index/2026-ai-index-report' },
  { d: '2026-01-08', by: 'Chainalysis', t: '2026 Crypto Crime Report', topic: 'crypto', x: '$154B reached criminals’ wallets in 2025, a record, and still under 1% of all crypto moved. 84% was stablecoins.', u: 'https://www.chainalysis.com/blog/2026-crypto-crime-report-introduction/' },
];

/* `y`: the symbol whose close on `on` settles it (the last close until then).
   `is`: a figure somebody else measured, with its page. `pts`: a rate, so a
   miss is in points. */
export const CALLS = {
  2026: [
    { id: 'spx', name: 'S&P 500', ask: 'end of 2026', y: '^GSPC', on: '2026-12-31', said: '2025-12-24', u: 'https://www.bnnbloomberg.ca/business/2025/12/24/what-to-expect-in-2026-brokerage-forecasts-for-sp-500-global-gdp/',
      c: [['Bank of America', 7100], ['JPMorgan', 7500], ['Goldman Sachs', 7600], ['Morgan Stanley', 7800], ['Deutsche Bank', 8000], ['Oppenheimer', 8100]] },
    { id: 'btc', name: 'Bitcoin', ask: 'end of 2026', cur: '$', y: 'BTC-USD', on: '2026-12-31', said: '2025-12-31', u: 'https://cointelegraph.com/news/bitcoin-price-in-2026-predictions-vs-charts-and-reality',
      c: [['Citi', 143000, 'https://finance.yahoo.com/news/bitcoin-2026-price-predictions-btc-100000369.html'], ['Standard Chartered', 150000], ['Bernstein', 150000]] },
    { id: 'gold', name: 'Gold', ask: 'end of 2026', cur: '$', y: 'GC=F', on: '2026-12-31', said: '2025-11-11', u: 'https://www.mining.com/why-analysts-see-5000-gold-price/',
      c: [['Morgan Stanley', 4400], ['Goldman Sachs', 4900, 'https://www.aol.com/articles/why-gold-prices-could-soar-151852686.html'], ['JPMorgan', 5055]] },
    { id: 'brent', name: 'Brent oil', ask: 'average of 2026', cur: '$', is: 96, isU: 'https://www.ogj.com/general-interest/economics-markets/news/55423792/eia-brent-to-average-85-bbl-in-2027-as-global-oil-inventories-build', said: '2025-12-12', u: 'https://www.rigzone.com/news/eia_ups_brent_price_forecast_still_sees_drop_in_2026-12-dec-2025-182522-article/',
      c: [['US energy agency (EIA)', 55]] },
    { id: 'fed', name: 'Fed rate', ask: 'end of 2026', pts: 1, is: 4.1, isU: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20261209.htm', said: '2025-12-10', u: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20251210.htm',
      c: [['The Fed’s own officials', 3.4]] },
  ],
  2027: [
    { id: 'spx', name: 'S&P 500', ask: 'end of 2027', y: '^GSPC', on: '2027-12-31', said: '2026-12-15', u: 'https://finance.yahoo.com/markets/world-indices/articles/factbox-major-brokerages-expect-p-093505993.html',
      c: [['JPMorgan', 7700], ['Bank of America', 7800], ['Goldman Sachs', 8700], ['Morgan Stanley', 8700], ['Deutsche Bank', 9000]] },
    { id: 'btc', name: 'Bitcoin', ask: 'end of 2027', cur: '$', y: 'BTC-USD', on: '2027-12-31', said: '2026-12-11', u: 'https://cryptoticker.io/en/bitcoin-2027-bank-price-targets/',
      c: [['Standard Chartered', 100000], ['TD Cowen', 104038]] },
    { id: 'gold', name: 'Gold', ask: 'end of 2027', cur: '$', y: 'GC=F', on: '2027-12-31', said: '2026-12-03', u: 'https://admiralmarkets.com/analytics/traders-blog/gold-price-forecast-2027-goldman-ubs-morgan-stanley',
      c: [['Goldman Sachs', 4650], ['UBS', 5000], ['Morgan Stanley', 5250]] },
    { id: 'brent', name: 'Brent oil', ask: 'average of 2027', cur: '$', y: 'BZ=F', on: '2027-12-31', avg: 1, said: '2026-12-08', u: 'https://www.ogj.com/general-interest/economics-markets/news/55423792/eia-brent-to-average-85-bbl-in-2027-as-global-oil-inventories-build',
      c: [['US energy agency (EIA)', 85]] },
    { id: 'fed', name: 'Fed rate', ask: 'end of 2027', pts: 1, now: 4.1, nowTo: '2027-01-27', said: '2026-12-09', u: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20261209.htm',
      c: [['The Fed’s own officials', 4.6]] },
  ],
};

const off = (said, is, pts) => (is > 0 ? (pts ? said - is : (said / is - 1) * 100) : null);
/* A year's questions with what happened (or where it stands): `done` once the
   day named has closed. The miss is how far above (+) or below (−) the call was. */
export function scoreboard(year, prices, now = Date.now()) {
  const s = (prices && prices.s) || {}, today = new Date(now).toISOString().slice(0, 10);
  return (CALLS[year] || []).map(q => {
    let is = q.is ?? (q.nowTo > today ? q.now : null) ?? null, done = q.is != null, at = '';
    if (q.y) {
      const l = s[q.y], hit = closeOn(l, q.on);
      if (hit && l[0][0] <= q.on) { is = hit[1]; at = hit[0]; done = today > q.on; }
    }
    /* an average over the year is not settled by one price, and not by us */
    if (q.avg) done = false;
    const c = q.c.map(([who, v, u]) => [who, v, off(v, is, q.pts), u || q.u]);
    const miss = c.map(x => x[2]).filter(x => x !== null), { y, now: _n, nowTo: _t, ...pub } = q;
    return { ...pub, c, is, at, done, miss: miss.length ? miss.reduce((a, b) => a + b, 0) / miss.length : null };
  });
}

/* ------------------------------------------------------------ new papers */
export const FEEDS = [
  { by: 'Federal Reserve', u: 'https://www.federalreserve.gov/feeds/feds_notes.xml' },
  { by: 'Federal Reserve', u: 'https://www.federalreserve.gov/feeds/working_papers.xml' },
  { by: 'NBER', u: 'https://www.nber.org/rss/new.xml' },
  { by: 'ECB', u: 'https://www.ecb.europa.eu/rss/wppub.html' },
];
const ABOUT = [
  ['crypto', /\b(crypto\w*|bitcoin|stablecoins?|blockchain|tokeni[sz]\w*|defi|digital (currency|asset)s?|cbdc)\b/i],
  ['ai', /\b(ai|artificial intelligence|machine learning|llms?|large language|chatgpt|algorithms?|automation|robots?|data cent(er|re)s?)\b/i],
  ['energy', /\b(oil|gas|energy|electricity|climate|carbon|renewables?|solar|nuclear|opec)\b/i],
  ['startups', /\b(startups?|start-ups?|venture|entrepreneur\w*|patents?|innovation|young firms?)\b/i],
  ['markets', /\b(stocks?|equity|equities|bonds?|treasury|treasuries|trading|investors?|asset prices?|returns|hedge funds?|private credit|mortgages?|housing|banks?|lending|liquidity)\b/i],
  ['economy', /\b(inflation|monetary|interest rates?|fiscal|tariffs?|trade|unemployment|jobs?|wages?|labou?r|recession|growth|productivity|consumption|spending|debt)\b/i],
];
export const topicOf = t => (ABOUT.find(([, re]) => re.test(t)) || [''])[0];
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#039': "'" };
const plain = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&(amp|lt|gt|quot|apos|#0?39);/g, (m, k) => ENT[k]).replace(/&#(\d+);/g, (m, n) => (+n > 31 && +n < 65536 ? String.fromCharCode(+n) : '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export function papersFrom(xml, by) {
  return [...String(xml || '').matchAll(/<item[ >][\s\S]*?<\/item>/g)].map(m => {
    const f = n => (m[0].match(new RegExp('<' + n + '>([\\s\\S]*?)</' + n + '>')) || [])[1] || '';
    let t = plain(f('title')), who = '';
    const nber = t.match(/^(.*) -- by (.+)$/);
    if (nber) { t = nber[1]; who = nber[2]; }
    t = t.replace(/^(FEDS|IFDP) (Paper|Note): /i, '');
    const u = plain(f('link')).split('#')[0], date = Date.parse(plain(f('pubDate')));
    return /^https:\/\//.test(u) && t.length > 8 ? { t: clean(t, 160), by, who: clean(who, 90), u: u.slice(0, 300), topic: topicOf(t), d: Number.isFinite(date) ? new Date(date).toISOString().slice(0, 10) : '' } : null;
  }).filter(Boolean);
}
/* A paper without a date is dated by the day we first saw it, once the list has
   been read before; on the first read it has none. */
export async function readPapers(prev, { fetcher = fetch, now = Date.now() } = {}) {
  const old = new Map(((prev && prev.list) || []).map(p => [p.u, p])), today = new Date(now).toISOString().slice(0, 10), failed = [], got = [];
  await Promise.all(FEEDS.map(async f => {
    try {
      const r = await tfetch(f.u, { headers: { 'user-agent': 'pumpbubble.fun (+https://pumpbubble.fun)' } }, 9000, fetcher);
      if (!r.ok) throw new Error(new URL(f.u).hostname + ' ' + r.status);
      got.push(...papersFrom(await r.text(), f.by).slice(0, 40));
    } catch (e) { failed.push(String((e && e.message) || e).slice(0, 80)); }
  }));
  if (!got.length) throw new Error(failed.join(' · ').slice(0, 160) || 'no papers');
  const first = !old.size;
  for (const p of got) { const had = old.get(p.u); old.set(p.u, { ...p, d: p.d || (had ? had.d : first ? '' : today) }); }
  const list = [...old.values()].filter(p => p.topic).sort((a, b) => (b.d || '0').localeCompare(a.d || '0')).slice(0, 160);
  return { list, failed };
}

export function reportsView(prices, papers, now = Date.now()) {
  return {
    topics: TOPICS, reports: REPORTS.slice().sort((a, b) => (a.d < b.d ? 1 : -1)),
    was: scoreboard(2026, prices, now), next: scoreboard(2027, prices, now),
    papers: ((papers && papers.list) || []).slice(0, 60),
  };
}
