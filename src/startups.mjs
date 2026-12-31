/* ==========================================================================
   pumpbubble.fun — Research: startups. Who just raised money, who is about to
   go public, what Y Combinator's companies launch.

   - Raises: Form D, the notice a US company files within fifteen days of
     selling shares privately. SEC, public domain, keyless; ~190 a day, of which
     a dozen or so are companies raising a million or more — the rest are funds,
     property and film deals. The amount is what they had sold when they filed.
     It carries no valuation and no investors' names, and a company may file late
     or not at all, so this is "filed", never "every round".
   - Going public: S-1 and F-1 filings from companies with no ticker yet, and the
     424B4 that says the price is set.
   - Launches: YC companies introduce themselves on Hacker News as "Launch HN:
     Name (YC F26) – what it does". Read through HN's public search API. YC's own
     directory is not read: its terms forbid robots and commercial use, and an
     unofficial copy of it on GitHub carries the same terms.
   - Models: what is trending on Hugging Face, from its public API.

   Every name here was typed by a stranger: cleaned here, escaped on the page.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { clean } from './core.mjs';
import { SEC_UA, coCase } from './insiders.mjs';

const FIELD = {
  Computers: 'tech', Telecommunications: 'tech', 'Other Technology': 'tech',
  Biotechnology: 'health', Pharmaceuticals: 'health', 'Hospitals and Physicians': 'health', 'Hospitals & Physicians': 'health', 'Other Health Care': 'health', 'Health Insurance': 'health',
  'Electric Utilities': 'energy', 'Energy Conservation': 'energy', 'Other Energy': 'energy', 'Environmental Services': 'energy', 'Coal Mining': 'energy', 'Oil and Gas': 'energy', 'Oil & Gas': 'energy',
  Manufacturing: 'industry', Agriculture: 'industry', 'Airlines and Airports': 'industry', 'Airlines & Airports': 'industry',
  'Commercial Banking': 'finance', Insurance: 'finance', 'Investment Banking': 'finance', 'Other Banking and Financial Services': 'finance', 'Other Banking & Financial Services': 'finance',
  'Business Services': 'other', Retailing: 'other', Restaurants: 'other', Other: 'other', 'Tourism and Travel Services': 'other', 'Tourism & Travel Services': 'other', 'Other Travel': 'other',
};
export const FIELDS = { tech: 'Software and tech', health: 'Health and biotech', energy: 'Energy', industry: 'Factories and farms', finance: 'Finance', other: 'Other' };
export const MIN_RAISE = 1_000_000;
export const RAISE_DAYS = 30, KEEP_ROWS = 900, DOCS = 36;

/* most of a day's Form Ds are funds and property, and their names say so:
   not worth a request each */
const NOT_CO = /\b(funds?|l\.?p\.?|lllp|scsp|sicav|spv ?\w*|reit|realty|real estate|propert(y|ies)|apartments?|multifamily|investors?|investments?|partners|holdco|ventures? (i|ii|iii|iv|v|vi|\d+)|series|opportunit(y|ies)|co-?invest\w*|feeder|offshore|mortgage|musical|broadway|film|pictures|hotel|storage|homes|housing|land|drilling|trust|syndicate|a series of)\b/i;
export const worthReading = name => !NOT_CO.test(String(name || '').replace(/,/g, ' '));

const ACC = /^\d{10}-\d{2}-\d{6}$/;
const FORMS = /^(D|S-1|S-1\/A|F-1|F-1\/A|424B4)$/;
export const currentUrl = (type, start = 0) => 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=' + encodeURIComponent(type)
  + '&company=&dateb=&owner=include&start=' + start + '&count=100&output=atom';
export function currentFilings(atom) {
  const out = new Map();
  for (const m of String(atom || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1], form = (e.match(/<category[^>]*\bterm="([^"]*)"/) || [])[1] || '';
    const acc = (e.match(/accession-number=([\d-]+)/) || [])[1] || '', t = (e.match(/<title>([^<]*)</) || [])[1] || '';
    const h = t.match(/^.*? - (.+) \((\d{10})\)/), d = ((e.match(/<updated>([^<]*)</) || [])[1] || '').slice(0, 10);
    if (!FORMS.test(form) || !ACC.test(acc) || !h || out.has(acc)) continue;
    out.set(acc, { acc, form, name: unent(h[1]).trim(), cik: +h[2], d });
  }
  return [...out.values()];
}
/* one day's index: fixed columns, form first */
export function indexFilings(idx) {
  const out = new Map();
  for (const l of String(idx || '').split('\n')) {
    const m = l.match(/^(D|S-1|S-1\/A|F-1|F-1\/A|424B4) {2,}(.+?) {2,}(\d+)\s+(\d{4})-?(\d{2})-?(\d{2})\s+edgar\/data\/\d+\/(\d{10}-\d{2}-\d{6})\.txt\s*$/);
    if (m && !out.has(m[7])) out.set(m[7], { acc: m[7], form: m[1], name: m[2].trim(), cik: +m[3], d: m[4] + '-' + m[5] + '-' + m[6] });
  }
  return [...out.values()];
}
export const indexUrl = d => 'https://www.sec.gov/Archives/edgar/daily-index/' + d.slice(0, 4) + '/QTR' + Math.ceil(+d.slice(5, 7) / 3) + '/form.' + d.replace(/-/g, '') + '.idx';
const dir = f => 'https://www.sec.gov/Archives/edgar/data/' + f.cik + '/' + f.acc.replace(/-/g, '') + '/';
export const docUrl = f => dir(f) + 'primary_doc.xml';
export const pageUrl = f => dir(f) + f.acc + '-index.htm';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const unent = s => String(s || '').replace(/&(amp|lt|gt|quot|apos|#39);/g, (m, k) => ENT[k]);
const tag = (b, n) => { const m = String(b || '').match(new RegExp('<' + n + '>([^<]*)</' + n + '>')); return m ? unent(m[1]).trim() : ''; };
const block = (b, n) => (String(b || '').match(new RegExp('<' + n + '>([\\s\\S]*?)</' + n + '>')) || [])[1] || '';
const money = s => { const n = +String(s || '').replace(/,/g, ''); return Number.isFinite(n) && n > 0 ? n : null; };
/* "OPENAI GLOBAL, LLC" → "OpenAI Global" is not ours to guess: capitals only
   come down when the whole name is in them, and the legal ending goes */
export const shortName = s => clean(coCase(String(s || '')), 80).replace(/[,.]?\s+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|l\.l\.c|plc|pbc|n\.?v|s\.?a|ag|gmbh)\.?$/i, '').replace(/[,.]?\s+(inc|corp|co|ltd|llc|pbc)\.?$/i, '').slice(0, 60);

/* a Form D, or null when it is not a company raising money */
export function parseFormD(xml, f) {
  if (!/<submissionType>D<\/submissionType>/.test(xml)) return null;
  const co = block(xml, 'primaryIssuer'), off = block(xml, 'offeringData');
  const field = FIELD[tag(block(off, 'industryGroup'), 'industryGroupType')];
  if (!field || /<isPooledInvestmentFundType>true/.test(off)) return null;
  if (/<isBusinessCombinationTransaction>true/.test(off)) return null;     // shares paid out in a merger: nobody put money in
  /* one building, one clinic, one well: such deals are set up as an LLC or a partnership of
     their own and file under Manufacturing or Other; a company that takes investors is a corporation */
  if (/^(other|industry|energy)$/.test(field) && /limited (liability|partnership)|general partnership|trust/i.test(tag(co, 'entityType'))) return null;
  const am = block(off, 'offeringSalesAmounts'), sold = money(tag(am, 'totalAmountSold'));
  if (!sold || sold < MIN_RAISE) return null;
  const inc = block(co, 'yearOfInc'), year = +tag(inc, 'value') || null, types = block(off, 'typesOfSecuritiesOffered');
  /* who signs for it: the first person listed as an officer */
  const ppl = [...String(block(xml, 'relatedPersonsList')).matchAll(/<relatedPersonInfo>([\s\S]*?)<\/relatedPersonInfo>/g)].map(m => m[1]);
  const boss = ppl.find(p => /chief executive|\bceo\b/i.test(tag(p, 'relationshipClarification'))) || ppl.find(p => /Executive Officer/.test(p));
  const nm = boss ? [tag(boss, 'firstName'), tag(boss, 'lastName')].filter(x => x && !/^(n\/a|none|-+)$/i.test(x)).join(' ') : '';
  return {
    id: f.acc, name: shortName(tag(co, 'entityName') || f.name), field, sold, of: money(tag(am, 'totalOfferingAmount')),
    where: clean(coCase(tag(block(co, 'issuerAddress'), 'stateOrCountryDescription')), 30), year, young: /<(withinFiveYears|yetToBeFormed)>true/.test(inc) ? 1 : 0,
    who: clean(coCase(nm), 50), debt: /<isDebtType>true/.test(types) && !/<isEquityType>true/.test(types) ? 1 : 0,
    first: (tag(block(off, 'dateOfFirstSale'), 'value') || '').slice(0, 10), d: f.d, u: pageUrl(f),
  };
}

const SPAC = /\b(acquisition|merger|capital investment)\b.*\b(corp|co|inc|ltd|limited|company)?\b/i;
const day = t => new Date(t).toISOString().slice(0, 10);
const weekday = d => ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());

export function freshState() { return { seen: [], queue: [], rows: [], ipo: [], days: [], from: '', at: 0 }; }
/* One read: today's lists, one day of the index a time until the window is
   full, then as many documents as the request budget allows. */
export async function readRaises(st, { fetcher = fetch, now = Date.now(), docs = DOCS, pause = ms => new Promise(r => setTimeout(r, ms)), listed = null } = {}) {
  const s = { ...freshState(), ...(st || {}) }, today = day(now);
  const get = async (u, ms = 9000) => { const r = await tfetch(u, { headers: { 'user-agent': SEC_UA } }, ms, fetcher); if (!r.ok) { const e = new Error('sec ' + r.status); e.status = r.status; throw e; } return r; };
  const seen = new Set(s.seen), found = [];
  const [a, b] = await Promise.all([get(currentUrl('D')).then(r => r.text()), get(currentUrl('S-1')).then(r => r.text())]);
  found.push(...currentFilings(a), ...currentFilings(b));
  await pause(300);
  found.push(...currentFilings(await get(currentUrl('F-1')).then(r => r.text())), ...currentFilings(await get(currentUrl('424B4')).then(r => r.text())));
  /* the newest day not read yet, back to the start of the window. A day's index
     comes out in the night after it; a missing one is a holiday */
  for (let i = 1; i <= RAISE_DAYS; i++) {
    const d = day(now - i * 864e5);
    if (!weekday(d) || s.days.includes(d)) continue;
    try { found.push(...indexFilings(await get(indexUrl(d), 12_000).then(r => r.text()))); s.days.push(d); }
    catch (e) { if ((e.status === 403 || e.status === 404) && i > 2) s.days.push(d); else if (e.status !== 403 && e.status !== 404) throw e; }
    break;
  }
  s.days = s.days.filter(d => d >= day(now - (RAISE_DAYS + 3) * 864e5));
  const have = new Set(s.queue.map(q => q.acc));
  for (const f of found) {
    if (seen.has(f.acc) || have.has(f.acc)) continue;
    if (f.form === 'D') { if (worthReading(f.name)) { s.queue.push(f); have.add(f.acc); } else seen.add(f.acc); continue; }
    seen.add(f.acc);
    if (listed && listed.has(f.cik)) continue;             // already trades: a filing to sell more shares, not to go public
    const row = s.ipo.find(x => x.cik === f.cik);
    if (row) { if (f.form === '424B4') row.priced = f.d; if (f.d > row.d) { row.d = f.d; row.u = pageUrl(f); } if (f.d < row.first) row.first = f.d; }
    else if (f.form !== '424B4') s.ipo.push({ cik: f.cik, name: shortName(f.name), d: f.d, first: f.d, spac: SPAC.test(f.name) ? 1 : 0, u: pageUrl(f) });
  }
  s.queue.sort((x, y) => (x.d > y.d ? -1 : x.d < y.d ? 1 : 0));
  const take = s.queue.splice(0, docs);
  for (let i = 0; i < take.length; i += 5) {
    const part = take.slice(i, i + 5);
    const res = await Promise.allSettled(part.map(f => get(docUrl(f)).then(r => r.text()).then(x => parseFormD(x, f))));
    res.forEach((r, j) => {
      if (r.status === 'fulfilled') { seen.add(part[j].acc); if (r.value) s.rows.push(r.value); }
      else if (r.reason && r.reason.status === 404) seen.add(part[j].acc);
      else if ((part[j].tries = (part[j].tries || 0) + 1) < 3) s.queue.push(part[j]); else seen.add(part[j].acc);
    });
    if (i + 5 < take.length) await pause(600);
  }
  const old = day(now - RAISE_DAYS * 864e5);
  const by = new Map();
  for (const r of s.rows) if (r.d >= old) by.set(r.id, r);
  s.rows = [...by.values()].sort((x, y) => (x.d > y.d ? -1 : x.d < y.d ? 1 : y.sold - x.sold)).slice(0, KEEP_ROWS);
  s.ipo = s.ipo.filter(x => x.d >= day(now - 60 * 864e5)).sort((x, y) => (x.d > y.d ? -1 : 1)).slice(0, 200);
  s.queue = s.queue.filter(q => q.d >= old).slice(0, 4000);
  s.seen = [...seen].slice(-9000);
  s.from = s.days.slice().sort()[0] || today; s.at = now;
  return s;
}

/* ---- launches, deal news and models ------------------------------------ */

const HN = 'https://hn.algolia.com/api/v1/search_by_date?tags=story&';
export function launchesFrom(j) {
  return ((j && j.hits) || []).map(h => {
    const m = String(h.title || '').match(/^Launch HN: (.+?) \(YC ([WSPF]\d{2})\)\s*[–—:-]\s*(.+)$/);
    return m ? { id: String(h.objectID).replace(/\D/g, ''), name: clean(m[1], 50), batch: m[2], what: clean(m[3], 120), d: String(h.created_at).slice(0, 10), pts: +h.points || 0 } : null;
  }).filter(x => x && x.id);
}
const DEAL = /\b(acquires|to acquire|is acquiring|has acquired|agrees to acquire|acquired by|buys|to buy|is buying|merging with|(is|are) joining|joins (openai|anthropic|google|microsoft|meta|nvidia|amazon|apple|stripe))\b/i;
export function dealNews(j) {
  const out = [], seen = new Set();
  for (const h of (j && j.hits) || []) {
    const t = clean(h.title, 140), host = (() => { try { const u = new URL(h.url); return u.protocol === 'https:' ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; } })();
    if (!host || /(^|\.)(twitter|x|reddit|facebook)\.com$/.test(host) || !DEAL.test(t) || /^(ask|show|tell|launch) hn|\?$|\(?\b(19|20[01])\d\b\)?/i.test(t)) continue;
    /* the same deal posted twice: the same buyer within a week */
    const who = t.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ')[0], d = String(h.created_at).slice(0, 10);
    if (out.some(x => x.who === who && Math.abs(Date.parse(x.d) - Date.parse(d)) < 8 * 864e5) || seen.has(h.url)) continue;
    seen.add(h.url);
    out.push({ who, t, u: h.url, host, d, pts: +h.points || 0 });
  }
  return out.slice(0, 14).map(({ who, ...x }) => x);
}
const TASK = { 'text-generation': 'writes text', 'image-text-to-text': 'reads text and images', 'any-to-any': 'text, images and sound', 'text-to-image': 'makes images', 'image-to-image': 'edits images', 'text-to-video': 'makes video', 'image-to-video': 'makes video', 'text-to-speech': 'speaks', 'automatic-speech-recognition': 'understands speech', robotics: 'moves robots', 'text-to-3d': 'makes 3D', 'image-to-3d': 'makes 3D' };
export function modelsFrom(j) {
  return (Array.isArray(j) ? j : []).filter(m => m && /^[\w.-]+\/[\w.-]+$/.test(m.id || '')).slice(0, 10)
    .map(m => ({ id: m.id, by: m.id.split('/')[0], name: m.id.split('/')[1], likes: +m.likes || 0, does: TASK[m.pipeline_tag] || '', d: String(m.createdAt || '').slice(0, 10) }));
}
export async function readLaunches({ fetcher = fetch, now = Date.now() } = {}) {
  const get = async u => { const r = await tfetch(u, { headers: { accept: 'application/json', 'user-agent': 'pumpbubble.fun (+https://pumpbubble.fun)' } }, 9000, fetcher); if (!r.ok) throw new Error(new URL(u).hostname + ' ' + r.status); return r.json(); };
  const out = { failed: [] }, since = Math.floor(now / 1000) - 120 * 86400;
  await Promise.all([
    ['launches', async () => launchesFrom(await get(HN + 'query=' + encodeURIComponent('"Launch HN"') + '&hitsPerPage=60'))],
    ['deals', async () => {
      const [a, b] = await Promise.all(['acquire', 'acquires'].map(q => get(HN + 'query=' + q + '&hitsPerPage=60&numericFilters=' + encodeURIComponent('points>80,created_at_i>' + since))));
      const all = [...((a && a.hits) || []), ...((b && b.hits) || [])].sort((x, y) => y.created_at_i - x.created_at_i);
      return dealNews({ hits: all });
    }],
    ['models', async () => modelsFrom(await get('https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=12'))],
  ].map(async ([k, f]) => { try { const v = await f(); if (v.length) out[k] = v; else out.failed.push(k + ': empty'); } catch (e) { out.failed.push(k + ': ' + String((e && e.message) || e).slice(0, 80)); } }));
  if (!out.launches && !out.deals && !out.models) throw new Error(out.failed.join(' · ').slice(0, 160));
  return out;
}

/* What the page draws. The thirty days are the filing days actually read. */
export function startupsView(st, la, now = Date.now()) {
  const s = st || freshState(), rows = s.rows || [], l = la || {};
  const by = Object.fromEntries(Object.keys(FIELDS).map(k => [k, { id: k, name: FIELDS[k], n: 0, usd: 0 }]));
  for (const r of rows) { by[r.field].n++; by[r.field].usd += r.sold; }
  const launches = l.launches || [], ag = launches.filter(x => /\bagent/i.test(x.what + ' ' + x.name)).length;
  return {
    from: s.from || '', days: (s.days || []).length, waiting: (s.queue || []).length,
    fields: Object.values(by).filter(f => f.n).sort((a, b) => b.usd - a.usd),
    big: rows.slice().sort((a, b) => b.sold - a.sold).slice(0, 60), fresh: rows.slice(0, 60), n: rows.length,
    ipo: (s.ipo || []).filter(x => x.d >= day(now - 45 * 864e5)).slice(0, 40),
    launches: launches.slice(0, 40), agents: launches.length >= 20 ? { n: ag, of: launches.length, since: launches[launches.length - 1].d } : null,
    models: l.models || [],
  };
}
