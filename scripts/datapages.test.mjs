/* The data pages (src/datapages.mjs), their pictures and the search ping.
       node scripts/datapages.test.mjs

   Pinned: the answer comes first with its date; a picture says what its page
   says; a fund's trade is the fund's and a politician "reported" theirs; what
   strangers wrote is escaped; a page with no data says so; no Bitcoin short is
   called a bet on a fall when half of it is a hedge. */
import { DATA, people, personSlug, trade, what, insiderPage, dataPage } from '../src/datapages.mjs';
import { PAGES, isSeoPath, sitemapFile, sitemapPeople, sitePaths, llmsTxt, WHY } from '../src/pages.mjs';
import { buildFactSvg } from '../src/factcard.mjs';
import { indexNowTick, INDEXNOW_KEY, daily } from '../src/indexnow.mjs';
import { readFileSync } from 'node:fs';
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };
const is = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const NOW = Date.parse('2027-01-01T12:00:00Z');
const row = (o = {}) => ({ id: 'f:' + Math.random(), src: 'ceo', who: 'Brian Chesky', vip: 'Brian Chesky', role: 'CEO, Airbnb', side: 'sell', ticker: 'ABNB', asset: 'Airbnb', lo: 0, hi: 0, usd: 37871384, traded: '2026-12-29', filed: '2026-12-30', link: 'https://www.sec.gov/x', ...o });
const pel = row({ id: 'c', src: 'congress', who: 'Nancy Pelosi', vip: 'Nancy Pelosi', role: 'House', ticker: 'WBD', asset: 'Warner Bros. Discovery, Inc. - Series A Common', usd: 0, lo: 50001, hi: 100000, traded: '2026-10-07', filed: '2026-11-06' });
const buf = row({ id: 'q', src: 'funds', who: 'Berkshire Hathaway', vip: 'Warren Buffett', role: '13F · Q3 2026', kind: 'trim', ticker: 'BAC', asset: 'BANK OF AMER CORP', usd: 1498627014, traded: '2026-09-30', filed: '2026-11-16' });
const data = {
  '/insiders': { rows: [row(), pel, buf], lag: { ceo: { n: 513, med: 2, p90: 4 }, congress: { n: 137, med: 23, p90: 44 } } },
  '/bitcoin-etf-flows': { credit: null, asset: { sym: 'BTC', date: '2026-12-30', flow: 53145060, d7: 470108400, d30: -1510977000, cum: 49318160000, assets: 55789700000, streak: { dir: 1, n: 1 }, tickers: ['IBIT', 'FBTC', 'GBTC'],
    funds: [{ t: 'IBIT', name: 'iShares Bitcoin Trust', flow: -8745280, d7: 1, d30: 2, cum: 59712449520 }, { t: 'FBTC', name: 'Fidelity', flow: 56692150, d7: null, d30: null, cum: 1e9 }], days: [{ d: '2026-12-30', total: 53145060, cells: [-8745280, 56692150, null] }] } },
  '/fund-bets': { d: '2026-12-29', markets: [{ id: 'btc', name: 'Bitcoin', hedge: 1, net: -4845, chg: 1, rank: 0, usd: -1e9, am: 2 }, { id: 'eur', name: 'Euro', net: -84354, chg: -4229, rank: 1, usd: -11126292600, am: 238972 }] },
  '/perp-traders': { of: 100, read: 100, okAt: NOW, coins: [{ coin: 'ETH', name: 'ETH', ln: 7, sn: 16, lu: 58091108, su: 150221050 }, { coin: 'BTC', name: 'BTC', ln: 18, sn: 21, lu: 1, su: 2 }] },
  '/big-tech-spending': { total: { n: 2, names: ['Amazon', 'Meta'], year: 728988000000, ago: 383785000000 }, cos: [{ name: 'Amazon', end: '2026-09-30', capex: 77259000000, ago: 35095000000, year: 215192000000, yearAgo: null }], deals: [{ d: '2026-12-07', who: 'AMD', kind: 'buys', what: '<b>x</b>', x: '', u: 'javascript:alert(1)' }] },
  '/oil-tankers': { prices: [{ id: 'brent', name: 'Brent oil', unit: 'a barrel, world price', cur: '$', dec: 2, p: 90.33, d1: 1, m1: null, y1: 48.4 }], ships: { d: '2027-01-01', list: [{ id: 'hormuz_strait', name: 'Strait of Hormuz', why: '', flow: 0.012, mbd: 20.9 }, { id: 'cape', name: 'Cape', why: '', flow: null, mbd: 9 }] } },
  '/price-predictions': { was: [{ id: 'btc', name: 'Bitcoin', ask: 'end of 2026', cur: '$', is: 49323.19, done: true, c: [['Citi', 143000, 190, 'https://a.b/c'], ['Bernstein', 150000, 204, '']] }], next: [{ id: 'btc', name: 'Bitcoin', ask: 'end of 2027', cur: '$', is: 49571.8, c: [['TD Cowen', 104038, 110, 'https://a.b/c']] }] },
};
const html = Object.fromEntries(Object.entries(DATA).map(([p, x]) => [p, x.page(data[p], NOW)]));
for (const [p, h] of Object.entries(html)) {
  const t = (h.match(/<title>([^<]*)/) || [])[1] || '', d = (h.match(/name="description" content="([^"]*)/) || [])[1] || '';
  ok(`${p}: title, description, canonical, FAQ`, t.length > 20 && t.length <= 72 && d.length > 60 && d.length <= 185 && h.includes(`rel="canonical" href="https://pumpbubble.fun${p}"`) && h.includes('FAQPage'), `${t.length} ${d.length}`);
  ok(`${p}: nothing broken on it`, !/undefined|NaN|\[object|>null</.test(h));
  const f = DATA[p].fact(data[p], NOW);
  ok(`${p}: its picture carries its number`, !!f && f.big && h.replace(/<[^>]+>/g, '').includes(f.big.replace(/^[+−]/, '').replace(/ (long|short)$/, '').replace(/^\$(\d+)K$/, '$$$1')), f && f.big);
  ok(`${p}: says so when it has no data`, /could not be read/.test(DATA[p].page(null || {}, NOW)) && DATA[p].fact({}, NOW) === null);
  const svg = buildFactSvg({ kind: 'fact', ...f, title: '<script>' + f.title });
  ok(`${p}: the picture escapes what it is given`, svg.startsWith('<svg') && !svg.includes('<script>'));
}
is('a boss reports', trade(row()), 'Brian Chesky reported selling $37.87M of Airbnb on 29 December 2026');
is('Congress reports a range', trade(pel), 'Nancy Pelosi reported selling $50K–$100K of Warner Bros. Discovery, Inc. on 7 October 2026');
is('a fund trades for itself, in a quarter and not on a day', trade(buf), 'Berkshire Hathaway (Warren Buffett) sold about $1.50B of Bank of Amer Corp in the third quarter of 2026');
is('a company that holds coins', trade(row({ src: 'treasury', who: 'BitMine', vip: 'Tom Lee', side: 'buy', kind: 'add', asset: 'Ether', ticker: 'ETH', usd: 0, unit: 'ETH', shares: 1106, traded: '2026-12-27' })), 'BitMine (Tom Lee) reported buying 1,106 ETH by 27 December 2026');
ok('a plan is not a sale', trade(row({ kind: 'notice' })).includes('filed a plan to sell'));
is('names as people write them', [what({ asset: 'COSTCO WHSL CORP' }), what({ asset: 'NVIDIA Corporation - Common Stock' }), what({ asset: '', ticker: 'AMD' })], ['Costco Whsl Corp', 'NVIDIA Corporation', 'AMD']);
ok('a hedge is never the headline', !/Bitcoin/.test(DATA['/fund-bets'].fact(data['/fund-bets'], NOW).text) && html['/fund-bets'].includes('partly a hedge'));
ok('the ETF data keeps its credit', html['/bitcoin-etf-flows'].includes('TFTC') && html['/bitcoin-etf-flows'].includes('CC BY 4.0') && html['/oil-tankers'].includes('World Monitor'));
ok('a deal typed by a stranger is text, and its link is dropped', !html['/big-tech-spending'].includes('javascript:') && html['/big-tech-spending'].includes('&lt;b&gt;x&lt;/b&gt;'));
ok('an unmeasured strait is a dash', /Cape<small><\/small><small class="p">9M barrels a day normally<\/small><\/td><td class="">—/.test(html['/oil-tankers']));
const ps = people([row(), pel, buf, row({ vip: '', who: 'Nobody' })]);
is('a page for each famous name, newest first', ps.map(p => p.slug), ['brian-chesky', 'warren-buffett', 'nancy-pelosi']);
const one = insiderPage(ps[1], NOW);
ok('a person’s page says whose trades they are', one.includes('These are the trades of Berkshire Hathaway, not of Warren Buffett’s own account') && !/undefined|NaN/.test(one));
is('slugs', [personSlug('Robert F. Kennedy Jr.'), personSlug('<img>'), personSlug('')], ['robert-f-kennedy-jr', 'img', '']);
ok('routes', ['/data', '/insiders', '/insider/nancy-pelosi', '/price-predictions'].every(isSeoPath) && !isSeoPath('/insider/<x>') && !isSeoPath('/insider/'));
ok('the hub links every page', PAGES.every(p => dataPage(NOW).includes(`href="${p.path}"`) && p.say && p.grp));
const sm = sitemapFile() + sitemapPeople({ insiders: [{ slug: 'nancy-pelosi', day: '2026-11-06' }], kols: ['cupsey'] });
ok('the two sitemaps have them all', sitePaths(['cupsey'], ['nancy-pelosi']).every(p => sm.includes(`<loc>https://pumpbubble.fun${p}</loc>`)) && sm.includes('<lastmod>2026-11-06</lastmod>'));
ok('llms.txt carries the numbers with their date and address', llmsTxt({ now: NOW, facts: [{ path: '/insiders', text: 'X sold', as: 'filed on 1 January 2027' }] }).includes('- X sold (filed on 1 January 2027, https://pumpbubble.fun/insiders)'));
const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
ok('crawlers may fetch the share pictures and nothing else of the API', robots.split('Allow: /api/card').length === 3 && robots.split('Disallow: /api/').length === 3);

/* the ping */
ok('the key file is there', readFileSync(new URL(`../public/${INDEXNOW_KEY}.txt`, import.meta.url), 'utf8') === INDEXNOW_KEY);
{
  const kv = {}, sent = []; let status = 200;
  const go = now => indexNowTick({ get: async k => kv[k], put: async (k, v) => { kv[k] = v; }, all: async () => ['/', '/kol/x'], now, fetcher: async (u, i) => { sent.push(JSON.parse(i.body)); return new Response('', { status }); } });
  await go(Date.parse('2027-01-01T03:00:00Z')); is('not before seven', sent.length, 0);
  await go(Date.parse('2027-01-01T07:04:00Z')); is('the first time, every page', [sent[0].urlList, sent[0].host], [['https://pumpbubble.fun/', 'https://pumpbubble.fun/kol/x'], 'pumpbubble.fun']);
  await go(Date.parse('2027-01-01T09:04:00Z')); is('once a day', sent.length, 1);
  await go(Date.parse('2027-01-02T07:04:00Z')); is('the next day, the pages that move', sent[1].urlList.length, daily().length);
  status = 429; await go(Date.parse('2027-01-03T07:04:00Z')); await go(Date.parse('2027-01-03T08:04:00Z')); is('a refusal waits', sent.length, 3);
  status = 202; await go(Date.parse('2027-01-03T10:34:00Z')); is('and is tried again', [sent.length, kv.indexnow.day], [4, '2027-01-03']);
  await go(Date.parse('2027-01-04T07:04:00Z')); is('on a Monday, every page', sent[4].urlList.length, 2);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
