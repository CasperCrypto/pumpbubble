/* ==========================================================================
   pumpbubble.fun — Research: what big tech does with its money.

   Asked for as "AI spending: what they do, buy, invest, acquire". Three parts:

   1. What they spend, quarter by quarter, from the companies' own accounts as
      filed with the SEC (XBRL "company concept", public domain, keyless).
      Capital spending is all of it — data centers, chips, buildings — because
      no company reports how much of it is AI, and the page says so.
   2. Deals, `DEALS` below: checked by hand, each with its link. A price the
      company did not disclose is marked `rep` (reported by the press) or left
      out; nothing is estimated here.
   3. Deal headlines people are discussing, from Hacker News's public search
      (src/startups.mjs), so the list is not only as fresh as the last edit.

   What Nvidia, Alphabet and Amazon hold in other listed companies is already
   read from their 13Fs (src/bigmoney.mjs); the page asks for it by fund.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { SEC_UA } from './insiders.mjs';

export const COMPANIES = [
  { sym: 'AMZN', name: 'Amazon', cik: 1018724, capex: 'PaymentsToAcquireProductiveAssets', rev: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
  { sym: 'GOOGL', name: 'Alphabet', cik: 1652044, capex: 'PaymentsToAcquirePropertyPlantAndEquipment', rev: 'Revenues' },
  { sym: 'MSFT', name: 'Microsoft', cik: 789019, capex: 'PaymentsToAcquirePropertyPlantAndEquipment', rev: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
  { sym: 'META', name: 'Meta', cik: 1326801, capex: 'PaymentsToAcquirePropertyPlantAndEquipment', rev: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
  { sym: 'ORCL', name: 'Oracle', cik: 1341439, capex: 'PaymentsToAcquirePropertyPlantAndEquipment', rev: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
  { sym: 'NVDA', name: 'Nvidia', cik: 1045810, capex: 'PaymentsToAcquireProductiveAssets', rev: 'Revenues' },
  { sym: 'AAPL', name: 'Apple', cik: 320193, capex: 'PaymentsToAcquirePropertyPlantAndEquipment', rev: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
];
const BACK = 'PaymentsForRepurchaseOfCommonStock';
export const QUARTERS = 9;                    // the latest and the same one a year before, twice over
export const conceptUrl = (cik, tag) => 'https://data.sec.gov/api/xbrl/companyconcept/CIK' + String(cik).padStart(10, '0') + '/us-gaap/' + tag + '.json';

const DAY = 864e5, span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/* A cash-flow line is filed for the year so far, so only the first quarter is a
   quarter; the others are this figure less the one before it. Returns
   [[quarter's end, dollars], …], oldest first. A quarter that cannot be worked
   out is absent, not zero. */
export function quartersOf(units) {
  const by = new Map();
  for (const f of Array.isArray(units) ? units : []) {
    if (!f || !f.start || !f.end || !Number.isFinite(f.val) || !/^10-[QK]/.test(f.form || '')) continue;
    const k = f.start + '|' + f.end, had = by.get(k);
    if (!had || String(f.filed) > String(had.filed)) by.set(k, f);
  }
  const out = new Map(), all = [...by.values()];
  const q = n => n >= 80 && n <= 100;
  for (const f of all) if (q(span(f.start, f.end))) out.set(f.end, f.val);
  for (const f of all) {
    if (out.has(f.end) || span(f.start, f.end) <= 100) continue;
    /* the same year, filed one quarter earlier */
    const prev = all.find(p => p.start === f.start && q(span(p.end, f.end)));
    if (prev) out.set(f.end, f.val - prev.val);
  }
  return [...out].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export async function readBigTech({ fetcher = fetch, pause = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const jobs = COMPANIES.flatMap(c => [['capex', c.capex], ['rev', c.rev], ['back', BACK]].map(([k, tag]) => ({ c, k, tag })));
  const got = {}, failed = [];
  /* three at a time and a pause: the SEC asks for ten a second at most */
  for (let i = 0; i < jobs.length; i += 3) {
    await Promise.all(jobs.slice(i, i + 3).map(async ({ c, k, tag }) => {
      try {
        const r = await tfetch(conceptUrl(c.cik, tag), { headers: { 'user-agent': SEC_UA } }, 9000, fetcher);
        if (!r.ok) throw new Error('sec ' + r.status);
        const j = await r.json();
        (got[c.sym] ||= {})[k] = quartersOf(j && j.units && j.units.USD);
      } catch (e) { failed.push(c.sym + ' ' + k + ': ' + String((e && e.message) || e).slice(0, 60)); }
    }));
    if (i + 3 < jobs.length) await pause(350);
  }
  const cos = COMPANIES.map(c => {
    const g = got[c.sym] || {}, rev = new Map(g.rev || []), back = new Map(g.back || []);
    const q = (g.capex || []).slice(-QUARTERS).map(([end, v]) => [end, v, rev.has(end) ? rev.get(end) : null, back.has(end) ? back.get(end) : null]);
    return { sym: c.sym, name: c.name, q };
  }).filter(c => c.q.length >= 5);
  if (cos.length < 4) throw new Error('company accounts: ' + cos.length + ' of ' + COMPANIES.length + (failed[0] ? ' · ' + failed[0] : ''));
  return { cos, failed };
}

/* last quarter and twelve months, each against the year before */
export function techView(data) {
  const cos = ((data && data.cos) || []).map(c => {
    const q = c.q, n = q.length, last = q[n - 1], ago = q[n - 5] || null;
    const sum = (a, b, i) => { const p = q.slice(a, b); return p.length === 4 && p.every(x => x[i] != null) ? p.reduce((s, x) => s + x[i], 0) : null; };
    const y = sum(-4, undefined, 1), y0 = n >= 8 ? sum(-8, -4, 1) : null, r = sum(-4, undefined, 2);
    return { sym: c.sym, name: c.name, end: last[0], capex: last[1], ago: ago ? ago[1] : null, rev: last[2], back: last[3], year: y, yearAgo: y0, share: y != null && r > 0 ? y / r : null,
      q: q.map(x => [x[0], x[1]]) };
  }).sort((a, b) => b.capex - a.capex);
  const both = cos.filter(c => c.year != null && c.yearAgo != null);
  return { cos, total: both.length ? { n: both.length, names: both.map(c => c.name), year: both.reduce((s, c) => s + c.year, 0), ago: both.reduce((s, c) => s + c.yearAgo, 0) } : null };
}

/* ---- deals, checked by hand: day, company, what it did, with whom, dollars
   (null where nobody said), a line of plain words, the page it was read on.
   `rep: 1`: the price is the press's, not the company's. `kind`: buys (the
   company), invests (a stake), hires (the team and a licence), owns, builds. */
export const DEALS = [
  { d: '2026-12-07', who: 'AMD', kind: 'buys', what: 'Robotec.ai', x: 'Robot simulation software, from Warsaw. Price not given.', u: 'https://newsroom.amd.com/news/amd-deal-advances-physical-ai-robotics-simulation/' },
  { d: '2026-11-23', who: 'Amazon', kind: 'buys', what: 'most of Decart', usd: 7.5e9, rep: 1, x: 'Tools that make AI run faster, plus the founders and researchers.', u: 'https://news.bgov.com/artificial-intelligence/amazon-is-said-to-pay-7-5-billion-for-ai-startup-decarts-tech' },
  { d: '2026-11-17', who: 'Amazon', kind: 'owns', what: '14.7% of Anthropic', x: 'After the IPO, in shares with no vote.', u: 'https://techcrunch.com/2026/11/17/amazon-and-google-will-together-own-nearly-30-of-anthropic-after-its-ipo/' },
  { d: '2026-11-17', who: 'Alphabet', kind: 'owns', what: '13.7% of Anthropic', x: 'After the IPO, in shares with no vote. $10B of it bought in the IPO itself.', u: 'https://techcrunch.com/2026/11/17/amazon-and-google-will-together-own-nearly-30-of-anthropic-after-its-ipo/' },
  { d: '2026-11-04', who: 'Meta', kind: 'buys', what: 'Conductor', x: 'An app that runs several AI coders at once. Price not given.', u: 'https://techcrunch.com/2026/11/04/meta-acquires-ai-coding-startup-conductor/' },
  { d: '2026-09-28', who: 'AMD', kind: 'buys', what: 'World Labs', usd: 8.2e9, x: 'Fei-Fei Li’s lab for AI that understands 3D space. Paid in AMD stock.', u: 'https://fortune.com/2026/09/28/amd-acquires-world-labs-startup-fei-fei-li-8-2-billion/' },
  { d: '2026-09-11', who: 'Alphabet', kind: 'hires', what: 'the Mechanize team', usd: 1.5e9, rep: 1, x: 'Google takes the people and licenses the technology for training AI agents.', u: 'https://www.businessinsider.com/google-completes-deal-for-ai-agents-startup-mechanize-2026-9' },
  { d: '2026-09-02', who: 'Nvidia', kind: 'buys', what: 'Hugging Face', usd: 11.9e9, x: 'The biggest library of open AI models. Up to $1B more to keep its staff. Due to close in the first half of 2027.', u: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000078/nvda-20260902.htm' },
  { d: '2026-08-20', who: 'Nvidia', kind: 'hires', what: 'Poolside’s technology', usd: 6e9, rep: 1, x: 'A licence to its coding models, plus $1B for a stake.', u: 'https://www.newcomer.co/p/sources-poolside-strikes-6-billion' },
  { d: '2026-08-17', who: 'Nvidia', kind: 'builds', what: 'a data center campus in Ohio', x: 'Nvidia guarantees part of its value; OpenAI will be the tenant.', u: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000069/nvda-20260817.htm' },
  { d: '2026-06-16', who: 'SpaceX', kind: 'buys', what: 'Cursor', usd: 60e9, x: 'The AI coding editor. Paid in SpaceX stock.', u: 'https://www.bnnbloomberg.ca/business/artificial-intelligence/2026/06/16/spacex-to-buy-ai-coding-startup-cursor-for-us60-billion-in-enterprise-push/' },
  { d: '2026-05-18', who: 'Anthropic', kind: 'buys', what: 'Stainless', x: 'Tools that connect AI to other software. Price not given.', u: 'https://www.anthropic.com/news/anthropic-acquires-stainless' },
  { d: '2026-03-19', who: 'OpenAI', kind: 'buys', what: 'Astral', x: 'The makers of uv and Ruff, tools most Python programmers use. Price not given.', u: 'https://openai.com/index/openai-to-acquire-astral/' },
  { d: '2026-03-11', who: 'Alphabet', kind: 'buys', what: 'Wiz', usd: 32e9, x: 'Cloud security, Google’s biggest purchase. Agreed in 2025, closed this day.', u: 'https://techcrunch.com/2026/03/11/google-completes-32b-acquisition-of-wiz/' },
  { d: '2026-02-27', who: 'Amazon', kind: 'invests', what: 'OpenAI', usd: 15e9, x: 'And the right to put in $35B more by the end of 2028.', u: 'https://www.sec.gov/Archives/edgar/data/1018724/000110465926021050/tm267374d1_8k.htm' },
  { d: '2026-01-29', who: 'Apple', kind: 'buys', what: 'Q.ai', usd: 2e9, rep: 1, x: 'AI that reads speech from the face. Apple’s second-biggest purchase, after Beats.', u: 'https://www.engadget.com/big-tech/apple-acquires-qai-for-a-reported-2-billion-190017949.html' },
  { d: '2026-01-05', who: 'Microsoft', kind: 'buys', what: 'Osmos', x: 'AI that cleans up company data. Price not given.', u: 'https://blogs.microsoft.com/blog/2026/01/05/microsoft-announces-acquisition-of-osmos-to-accelerate-autonomous-data-engineering-in-fabric/' },
];
