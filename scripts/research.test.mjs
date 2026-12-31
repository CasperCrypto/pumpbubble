/* The Research tab: positions, company accounts, filings, energy, forecasts and
   the clock that reads them. Shapes are the publishers' own, cut down; no network. */
import { MARKETS, shapeCot, rankOf, betsView } from '../src/fundbets.mjs';
import { quartersOf, techView, DEALS } from '../src/bigtech.mjs';
import { parseFormD, launchesFrom, dealNews, startupsView } from '../src/startups.mjs';
import { gasFrom, shipsFrom, energyView, closeOn } from '../src/energydesk.mjs';
import { REPORTS, TOPICS, CALLS, scoreboard, reportsView, topicOf } from '../src/reports.mjs';
import { Desk, researchPayload, VIEWS, BUDGET } from '../src/desk.mjs';
import { pickBest, bestView, LiqBook, PER_TICK } from '../src/liqmap.mjs';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) pass++; else { fail++; console.log('  FAIL ' + n + (x !== '' ? '  → ' + JSON.stringify(x).slice(0, 220) : '')); } };
const near = (a, b, e = .01) => Math.abs(a - b) <= e;

/* ---------------------------------------------------------------- funds */
{
  const wk = f => Array.from({ length: 157 }, (_, i) => f(i));
  ok('a rank is the share of weeks below it', rankOf(wk(i => i)) === 100 && rankOf(wk(i => -i)) === 0, [rankOf(wk(i => i)), rankOf(wk(i => -i))]);
  ok('a short history has no rank', rankOf([1, 2, 3, 4, 5]) === null);
  ok('every market has an id, a name and a kind', MARKETS.every(m => m.id && m.name && m.kind) && new Set(MARKETS.map(m => m.id)).size === MARKETS.length);
  ok('the markets where funds hedge say so', ['btc', 'eth', 'spx', 'us10y'].every(id => MARKETS.find(m => m.id === id).hedge) && !MARKETS.find(m => m.id === 'gold').hedge);
  const v = betsView(null, null);
  ok('nothing read is no markets, not zeros', !v || !v.markets || !v.markets.some(m => m.net === 0), v);
}

/* ------------------------------------------------------------- big tech */
{
  /* companies file the year so far, not the quarter: three months are the difference */
  const fact = (start, end, val, form = '10-Q', filed = end) => ({ start, end, val, form, filed, fy: 2026, fp: 'Q' });
  const q = quartersOf([
    fact('2025-01-01', '2025-03-31', 10e9), fact('2025-01-01', '2025-06-30', 25e9), fact('2025-01-01', '2025-09-30', 45e9), fact('2025-01-01', '2025-12-31', 70e9, '10-K'),
    fact('2026-01-01', '2026-03-31', 30e9), fact('2026-01-01', '2026-06-30', 65e9),
  ]);
  const l = Object.fromEntries((Array.isArray(q) ? q : Object.entries(q)).map(x => (Array.isArray(x) ? x : [x.end, x.val])));
  ok('a quarter is the year so far less the part before', near(l['2025-06-30'], 15e9) && near(l['2025-12-31'], 25e9) && near(l['2026-06-30'], 35e9), l);
  ok('every deal has a source and a plain sentence', DEALS.length >= 15 && DEALS.every(d => /^https:\/\//.test(d.u) && d.x && d.who && d.what && /^\d{4}-\d\d-\d\d$/.test(d.d)));
  ok('a deal without a price says no figure', DEALS.filter(d => /Price not given/.test(d.x)).every(d => !d.usd));
  ok('no company read is no total', !techView(null) || !(techView(null) || {}).total);
}

/* ------------------------------------------------------------- startups */
{
  const form = ({ type = 'D', group = 'Other Technology', entity = 'Corporation', sold = 5e6, total = 8e6, pooled = 'false', merger = 'false', name = 'Bright &amp; Co Labs, Inc.' } = {}) => `<edgarSubmission><submissionType>${type}</submissionType>
    <primaryIssuer><entityName>${name}</entityName><issuerAddress><stateOrCountryDescription>CALIFORNIA</stateOrCountryDescription></issuerAddress><entityType>${entity}</entityType><yearOfInc><withinFiveYears>true</withinFiveYears><value>2024</value></yearOfInc></primaryIssuer>
    <relatedPersonsList><relatedPersonInfo><relatedPersonName><firstName>ADA</firstName><lastName>LOVE</lastName></relatedPersonName><relatedPersonRelationshipList><relationship>Executive Officer</relationship></relatedPersonRelationshipList><relationshipClarification>CEO</relationshipClarification></relatedPersonInfo></relatedPersonsList>
    <offeringData><industryGroup><industryGroupType>${group}</industryGroupType></industryGroup><typesOfSecuritiesOffered><isEquityType>true</isEquityType><isPooledInvestmentFundType>${pooled}</isPooledInvestmentFundType></typesOfSecuritiesOffered>
    <businessCombinationTransaction><isBusinessCombinationTransaction>${merger}</isBusinessCombinationTransaction></businessCombinationTransaction>
    <offeringSalesAmounts><totalOfferingAmount>${total}</totalOfferingAmount><totalAmountSold>${sold}</totalAmountSold></offeringSalesAmounts></offeringData></edgarSubmission>`;
  const f = { acc: '0001-26-000001', cik: '1', name: 'x', d: '2026-12-30' }, r = parseFormD(form(), f);
  ok('a raise is read: who, how much, where', r && r.sold === 5e6 && r.of === 8e6 && r.field === 'tech' && /Bright/.test(r.name) && !/Inc/.test(r.name) && r.year === 2024 && /Ada Love/i.test(r.who), r);
  ok('an amended filing is not a new raise', parseFormD(form({ type: 'D/A' }), f) === null);
  ok('a fund is not a startup', parseFormD(form({ pooled: 'true' }), f) === null && parseFormD(form({ group: 'Pooled Investment Fund' }), f) === null);
  ok('a building is not a startup', parseFormD(form({ group: 'Commercial' }), f) === null && parseFormD(form({ group: 'Manufacturing', entity: 'Limited Liability Company' }), f) === null);
  ok('a software company set up as an LLC still counts', parseFormD(form({ entity: 'Limited Liability Company' }), f) !== null);
  ok('shares paid out in a merger are not money raised', parseFormD(form({ merger: 'true' }), f) === null);
  ok('under a million is left out', parseFormD(form({ sold: 999_999 }), f) === null && parseFormD(form({ sold: 0 }), f) === null);
  const evil = parseFormD(form({ name: '&lt;img src=x onerror=alert(1)&gt; Labs' }), f);
  ok('a company cannot name itself as a tag', evil && !/[<>]/.test(evil.name), evil && evil.name);
  const L = launchesFrom({ hits: [{ objectID: '1', title: 'Launch HN: Acme (YC S26) – Robots that fold laundry', created_at: '2026-12-01T00:00:00Z', points: 90 }, { objectID: '2', title: 'Show HN: not a launch', created_at: '2026-12-01T00:00:00Z' }] });
  ok('a launch is split into who and what', L.length === 1 && L[0].name === 'Acme' && /fold laundry/.test(L[0].what), L);
  const v = startupsView(null, null);
  ok('nothing read yet is an empty list', v && v.n === 0 && Array.isArray(v.big) && !v.big.length, v);
}

/* --------------------------------------------------------------- energy */
{
  ok('a close on a day is that day’s or the one before', closeOn([['2026-01-02', 10], ['2026-01-05', 12]], '2026-01-04')[1] === 10 && closeOn([['2026-01-02', 10]], '2026-01-01') === null);
  ok('a page that is not the gas file is nothing', gasFrom('<html>Access Restricted</html>') === null && gasFrom('') === null);
  let s = null; try { s = shipsFrom({}); } catch { s = 'threw'; }
  ok('no shipping data is no map', !s || (s !== 'threw' && !(s.list || []).length), s);
  const e = energyView(null, null);
  ok('energy with nothing read invents nothing', e && !(e.prices || []).length && !e.gas && !e.ships, e);
}

/* -------------------------------------------------------------- reports */
{
  ok('every report has a topic, a link and one short line', REPORTS.length >= 12 && REPORTS.every(r => TOPICS[r.topic] && /^https:\/\//.test(r.u) && r.x && r.x.length <= 150 && r.by && r.t), REPORTS.filter(r => r.x.length > 150).map(r => r.t));
  ok('every forecast links to where it was read', [2026, 2027].every(y => CALLS[y].every(q => q.c.every(c => /^https:\/\//.test(c[2] || q.u)))));
  const day = (v, d) => ({ d: [d], c: [v] });
  const past = scoreboard(2026, null, Date.parse('2026-12-31T12:00:00Z'));
  ok('without a price nobody is called wrong', past.filter(q => ['spx', 'btc', 'gold'].includes(q.id)).every(q => q.is === null && q.miss === null), past.map(q => [q.id, q.is, q.miss]));
  const oil = past.find(q => q.id === 'brent');
  ok('a settled year is scored: $55 against $96 is 43% too low', oil && oil.done && near(oil.miss, -42.7, .1), oil);
  const fed = past.find(q => q.id === 'fed');
  ok('a rate is scored in points', fed && fed.pts && near(fed.miss, -.7, .01), fed);
  const later = scoreboard(2027, null, Date.parse('2027-02-10T12:00:00Z')).find(q => q.id === 'fed');
  ok('a rate typed by hand is not "now" after the next meeting', later && later.is === null, later);
  ok('the page is never sent our working fields', past.every(q => !('now' in q) && !('nowTo' in q) && !('y' in q)));
  ok('a paper finds its topic by its title', topicOf('The Limits of AI Trading') === 'ai' && topicOf('Bitcoin and Households') === 'crypto' && topicOf('Fertility and Growth') === 'economy', [topicOf('The Limits of AI Trading'), topicOf('Bitcoin and Households'), topicOf('Fertility and Growth')]);
  const v = reportsView(null, null, Date.parse('2026-12-31T12:00:00Z'));
  ok('the reports show without the papers', v.reports.length === REPORTS.length && Array.isArray(v.papers));
}

/* --------------------------------------------------------- best traders */
{
  /* [address, account value, day volume, week volume, month profit, month volume, all-time profit] */
  const row = (a, av, m, mv, all) => ['0x' + a.repeat(40).slice(0, 40), av, 0, 0, m, mv, all];
  const l = pickBest([row('a', 2e6, 5e6, 40e6, 9e6), row('b', 1e6, 8e6, 900e6, 9e6), row('c', 5e6, 9e6, 50e6, -1e6), row('d', 3e4, 9e6, 50e6, 9e6), row('e', 4e6, 7e6, 60e6, 8e6), row('f', 4e6, 7e6, 0, 8e6)]);
  const who = l.map(x => String(Array.isArray(x) ? x[0] : x.a || x)[2]);
  ok('best by the month’s profit', who[0] === 'e' && who[1] === 'a', who);
  ok('a market maker is left out', !who.includes('b'), who);
  ok('up this month but down overall is left out', !who.includes('c'), who);
  ok('a small account is left out', !who.includes('d'), who);
  const v = bestView({}, Date.now());
  ok('nobody read is nobody, not zero bets', v && !v.coins.length && !v.read, v);
}

/* a new list is read quickly, one that never answers does not hold up the rest */
{
  const mem = new Map(), A = i => '0x' + String(i).padStart(40, '0'), asked = []; let n = 0;
  const book = new LiqBook({ get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } });
  const t = 1e12;
  mem.set('liq', { accounts: Array.from({ length: 60 }, (_, i) => A(i + 1000)), cursor: 0, acct: {}, lbAt: t - 1000, best: Array.from({ length: 30 }, (_, i) => [A(i), 1e6, 2e6, 1e6]), bpos: {}, bcur: 0, ticks: 1 });
  const fetcher = async (u, o) => {
    n++; const b = JSON.parse(o.body), res = v => ({ ok: true, status: 200, json: async () => v, text: async () => JSON.stringify(v) });
    if (b.type === 'metaAndAssetCtxs') return res([{ universe: [{ name: 'BTC', szDecimals: 5 }] }, [{ markPx: '50000', openInterest: '10' }]]);
    if (b.user === A(3)) throw new Error('slow');
    if (+b.user.slice(2) < 1000 && !b.dex) asked.push(+b.user.slice(2));
    return res({ marginSummary: { accountValue: '1000000' }, assetPositions: b.dex ? [] : [{ position: { coin: 'BTC', szi: '2', entryPx: '49000', positionValue: '100000', liquidationPx: '30000', leverage: { value: 3 } } }] });
  };
  await book.load();
  await book.tick(t, fetcher);
  ok('a tick with a new list still fits in one run', n <= PER_TICK + 2, n);
  const first = asked.length; for (let i = 1; i < 8; i++) await book.tick(t + i * 90_000, fetcher);
  const v = book.best(t + 8 * 90_000);
  ok('a new list is read a dozen at a time', first >= 9 && v.read === 29, [first, v.read]);
  ok('one that never answers does not stop the others being read again', asked.filter(x => x === 5).length > 1 || asked.filter(x => x === 0).length > 1, asked.slice(-12));
  ok('and the bets are counted by trader', v.coins[0].coin === 'BTC' && v.coins[0].ln === 29 && v.coins[0].sn === 0, v.coins[0]);
}

/* ------------------------------------------------------------ the clock */
{
  const mem = new Map(), store = { get: async k => mem.get(k), put: async (k, v) => { mem.set(k, structuredClone(v)); } };
  let n = 0;
  const down = async () => { n++; throw new Error('no network'); };
  const d = new Desk(store);
  await d.load();
  for (const v of VIEWS.filter(x => x !== 'traders')) {
    let r; try { r = await d.view(v, Date.now(), down); } catch (e) { r = { threw: e.message }; }
    ok(v + ': everything down is an answer or a plain error, not a crash', r && !/undefined|not a function|Cannot read/.test(r.threw || ''), r && r.threw);
  }
  n = 0; await d.tick(Date.now() + 864e5, down);
  ok('a run never asks for more than one invocation may', n <= BUDGET && BUDGET < 50, n);
  ok('a failure is kept in words', Object.values(d.status()).some(j => /no network/.test(j.err || '')), d.status());
  ok('it sleeps minutes, not seconds', d.next(Date.now()) >= 60_000);

  /* the last good answer stands in for a reader that does not answer */
  const notes = new Map(), kept = { get: async k => { const x = notes.get(k); return x ? x.v ?? x : null; }, put: async (k, v) => { notes.set(k, v); } };
  let up = true;
  const desk = async () => { if (!up) throw new Error('object busy'); return { ok: true, markets: [{ id: 'gold', net: 5 }], d: '2026-12-28' }; };
  const a = await researchPayload('funds', { desk, traders: null, notes: kept, now: Date.now() });
  up = false;
  const b = await researchPayload('funds', { desk, traders: null, notes: kept, now: Date.now() + 40 * 60_000 }).catch(e => ({ threw: e.message }));
  ok('a view that cannot be read shows the last copy and says it is old', a.ok && b.ok && b.markets.length === 1 && b.old === true, [a, b]);
  /* half the accounts read is not kept two minutes; all of them is */
  let asked = 0, read = 40; const T = Date.now(), traders = async () => { asked++; return { of: 100, read, coins: [], list: [] }; };
  await researchPayload('traders', { desk, traders, now: T }); read = 100;
  const e = await researchPayload('traders', { desk, traders, now: T + 55_000 });
  await researchPayload('traders', { desk, traders, now: T + 110_000 });
  ok('a list still filling is asked for again within the minute', asked === 2 && e.read === 100, [asked, e.read]);
  const c = await researchPayload('energy', { desk, traders: null, notes: kept, now: Date.now() }).then(() => 'answered', e => e.message);
  ok('with no copy it says why', c === 'object busy' || /busy/.test(c), c);
}

/* ------------------------------------------------------------- the page */
{
  const js = readFileSync(new URL('../public/research.js', import.meta.url), 'utf8'), html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const tabs = (html.match(/const RS_VIEW=\{([^}]*)\}/) || ['', ''])[1];
  ok('the page draws every view the server has', VIEWS.every(v => new RegExp(`const DRAW = \\{[^}]*\\b${v}\\b`).test(js)), VIEWS);
  ok('and each one is a tab', VIEWS.every(v => tabs.includes(`:'${v}'`)), tabs);
  ok('names from a filing are escaped', ['esc(r.name)', 'esc(r.where', 'esc(x.name)', 'esc(x.what)', 'esc(n.t)', 'esc(p.t)', 'esc(r.ticker || r.asset)'].every(s => js.includes(s)));
  ok('every link that comes from outside goes through okUrl', !/href="\$\{(?!esc\(okUrl)/.test(js) && js.includes('const ext = u => `href="${esc(okUrl(u))}"'));
  ok('shipping credits its source', /World Monitor<\/a> \(CC BY 4\.0\)/.test(js));
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
