/* The fast half of the Insiders tab (src/wire.mjs): the SEC's list of filings as
   they are accepted, Forms 4 and 144, Schedule 13D, and El Salvador's published
   wallets. The filings are the real ones of 22 and 23 December 2026, cut down. */
import { currentEntries, indexEntries, parse144, from144, parse13D, from13D, keep4, tidy, svRows, secOpen, Wire, currentUrl, FEEDS, SV_URLS, MIN_BUY, MIN_SELL } from '../src/wire.mjs';
import { vipOf, withVips, famousTop, lagsOf, peopleFrom, withPrices, mergeRows, coCase, priceUrl } from '../src/insiders.mjs';
import { parseHoldings, parseStrive8K, treasuryRows, TREASURIES, MANAGERS, FUND_FACE, tickerIndex, readHead } from '../src/bigmoney.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '\n          ' + d : '')); } };
const is = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), 'got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));

const ent = (title, cik, acc, at, term) => `<entry>\n<title>${term} - ${title} (${cik}) (Reporting)</title>\n<link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/${+cik}/${acc.replace(/-/g, '')}/${acc}-index.htm"/>\n<updated>${at}</updated>\n<category scheme="https://www.sec.gov/" label="form type" term="${term}"/>\n<id>urn:tag:sec.gov,2008:accession-number=${acc}</id>\n</entry>`;
const atom = l => '<?xml version="1.0"?><feed>' + l.join('') + '</feed>';
const F4 = (o) => `<ownershipDocument><issuer><issuerCik>${o.cik}</issuerCik><issuerName>${o.co}</issuerName><issuerTradingSymbol>${o.t}</issuerTradingSymbol></issuer>`
  + `<reportingOwner><reportingOwnerId><rptOwnerName>${o.who}</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isDirector>${o.dir ? 1 : 0}</isDirector><isOfficer>${o.title ? 1 : 0}</isOfficer><isTenPercentOwner>${o.ten ? 1 : 0}</isTenPercentOwner><officerTitle>${o.title || ''}</officerTitle></reportingOwnerRelationship></reportingOwner>`
  + `<nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>${o.day || '2026-12-21'}</value></transactionDate><transactionCoding><transactionCode>${o.code}</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>${o.sh}</value></transactionShares><transactionPricePerShare><value>${o.px}</value></transactionPricePerShare><transactionAcquiredDisposedCode><value>${o.code === 'P' ? 'A' : 'D'}</value></transactionAcquiredDisposedCode></transactionAmounts><postTransactionAmounts><sharesOwnedFollowingTransaction><value>${o.after || 1000}</value></sharesOwnedFollowingTransaction></postTransactionAmounts><ownershipNature><directOrIndirectOwnership><value>D</value></directOrIndirectOwnership></ownershipNature></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`;
const F144 = (o) => `<SEC-DOCUMENT><edgarSubmission><headerData><submissionType>144</submissionType></headerData><formData><issuerInfo><issuerCik>${o.cik}</issuerCik><issuerName>${o.co}</issuerName><nameOfPersonForWhoseAccountTheSecuritiesAreToBeSold>${o.who}</nameOfPersonForWhoseAccountTheSecuritiesAreToBeSold><relationshipsToIssuer>${(o.rel || ['Officer']).map(r => '<relationshipToIssuer>' + r + '</relationshipToIssuer>').join('')}</relationshipsToIssuer></issuerInfo>`
  + (o.lots || [[o.sh, o.usd]]).map(([s, u]) => `<securitiesInformation><noOfUnitsSold>${s}</noOfUnitsSold><aggregateMarketValue>${u}</aggregateMarketValue><approxSaleDate>${o.day || '12/22/2026'}</approxSaleDate></securitiesInformation>`).join('')
  + (o.plan ? '<planAdoptionDate>06/01/2026</planAdoptionDate>' : '') + '</formData></edgarSubmission>';
const F13D = (o) => `<edgarSubmission xmlns="x"><submissionType>SCHEDULE 13D</submissionType><dateOfEvent>12/15/2026</dateOfEvent><issuerCIK>${o.cik}</issuerCIK><issuerName>${o.co}</issuerName><reportingPersons>`
  + o.p.map(([n, pct, sh, ty]) => `<reportingPersonInfo><reportingPersonName>${n}</reportingPersonName><aggregateAmountOwned>${sh}.00</aggregateAmountOwned><percentOfClass>${pct}</percentOfClass><typeOfReportingPerson>${ty}</typeOfReportingPerson></reportingPersonInfo>`).join('') + '</reportingPersons></edgarSubmission>';

console.log('\n  the SEC’s list');
{
  const e = currentEntries(atom([ent('CANNON-BROOKES MICHAEL', '0001653530', '0001650372-26-000101', '2026-12-22T18:01:07-05:00', '4'), ent('Atlassian Corp', '0001650372', '0001650372-26-000101', '2026-12-22T18:01:07-05:00', '4'),
    ent('BANK', '0000019617', '0000019617-26-000001', '2026-12-22T18:01:07-05:00', '424B2'), ent('X', '1', '0000000001-26-000002', '2026-12-22T17:00:00-05:00', 'SCHEDULE 13D/A')]));
  is('a filing listed for both its parties is one, and a prefix match or an amendment is none', e.map(x => x.acc), ['0001650372-26-000101']);
  is('with the minute the SEC took it and the full text beside its page', [e[0].at, e[0].date, e[0].doc.endsWith('/0001650372-26-000101.txt')], [Date.parse('2026-12-22T23:01:07Z'), '2026-12-22', true]);
  const ix = indexEntries('Form Type   Company Name\n-----\n4                ATLASSIAN CORP      1650372     20261222    edgar/data/1650372/0001650372-26-000101.txt         \n4                CANNON-BROOKES M    1653530     20261222    edgar/data/1653530/0001650372-26-000101.txt         \n4/A              X   9  20261222    edgar/data/9/0000000009-26-000001.txt\n144              WORKDAY, INC.       1327811     20261222    edgar/data/1327811/0001950047-26-000007.txt\n424B2            BANK 19617 20261222 edgar/data/19617/0000019617-26-000001.txt\nSCHEDULE 13D     CVR ENERGY          1376139     20261222    edgar/data/1376139/0000000005-26-000005.txt\n');
  is('a day’s index: the three forms, once each', ix.map(x => x.form + ' ' + x.date), ['4 2026-12-22', '144 2026-12-22', 'SCHEDULE 13D 2026-12-22']);
  is('asked for at every turn while EDGAR is open', [secOpen(Date.parse('2026-12-22T20:00:00Z')), secOpen(Date.parse('2026-12-23T04:30:00Z')), secOpen(Date.parse('2026-12-26T17:00:00Z')), secOpen(Date.parse('2026-12-22T11:01:00Z'))], [true, false, false, true]);
}

console.log('\n  a planned sale');
const fil = { acc: '0001950047-26-000007', date: '2026-12-22', href: 'https://www.sec.gov/Archives/edgar/data/1/2/3-index.htm' };
{
  const n = parse144(F144({ cik: 1327811, co: 'WORKDAY, INC.', who: 'DAVID A. DUFFIELD TRUST U/T/A 7/14/88', rel: ['10% Stockholder'], lots: [[100000, 16543000], [7500, 1240725]], plan: true }));
  is('who, what and how much, its lots added up', [n.who, n.issuer, n.shares, n.usd, n.date, n.plan], ['David A. Duffield Trust U/T/A 7/14/88', 'Workday', 107500, 17783725, '2026-12-22', true]);
  const r = from144(n, fil, 'WDAY')[0];
  is('a notice, not a sale', [r.kind, r.side, r.role, r.price], ['notice', 'sell', '10% Stockholder, Workday', 165.43]);
  ok('a form with no name or no value is nothing', parse144(F144({ cik: 1, co: 'X', who: '', sh: 1, usd: 1 })) === null && parse144(F144({ cik: 1, co: 'X', who: 'A', sh: 0, usd: 0 })) === null && parse144('<html>') === null);
  const sale = { id: 'f:1:sell', src: 'ceo', who: 'David A Duffield', side: 'sell', ticker: 'WDAY', traded: '2026-12-22', shares: 107500, usd: 17700000 };
  is('gone once that person’s sale is in', tidy([r, sale]).map(x => x.id), ['f:1:sell']);
  is('kept when the sale is somebody else’s, or older', [tidy([r, { ...sale, who: 'Zane Rowe' }]).length, tidy([r, { ...sale, traded: '2026-12-10' }]).length], [2, 2]);
  is('and never added to what they sold', peopleFrom([r]).length, 0);
}

console.log('\n  a stake over five percent');
{
  const d = parse13D(F13D({ cik: 1821159, co: 'EVgo Inc.', p: [['Soros Fund Management LLC', 5.8, 8300000, 'IA'], ['George Soros', 5.8, 8300000, 'IN'], ['Another', 1.2, 100, 'IN']] }));
  is('the person behind a fund, where both report the same shares', [d.who, d.pct, d.issuer, d.date], ['George Soros', 5.8, 'EVgo', '2026-12-15']);
  const r = from13D(d, fil, 'EVGO', 5)[0];
  is('held, not bought', [r.side, r.kind, r.afterUsd, vipOf(r)], ['hold', 'stake', 41500000, 'George Soros']);
  ok('a shell, an unpriced company or a bond fund is not a row', !from13D(d, fil, 'EVGO', 0.1).length && !from13D(d, fil, 'EVGO', 0).length && !from13D({ ...d, issuer: 'BlackRock MuniYield Pennsylvania Quality Fund' }, fil, 'MPA', 100).length);
}

console.log('\n  which trades are news');
{
  const f = { issuerCik: 999, issuer: 'SMALL CO', director: true }, r = { who: 'A Person', side: 'buy', usd: MIN_BUY, price: 10, ticker: 'SML' };
  ok('a stranger’s buy from the floor, a sale from a higher one', keep4(r, f) && !keep4({ ...r, usd: MIN_BUY - 1 }, f) && !keep4({ ...r, side: 'sell' }, f) && keep4({ ...r, side: 'sell', usd: MIN_SELL }, f));
  ok('a followed company or a known name at any real size', keep4({ ...r, usd: 20000 }, { ...f, issuerCik: 1318605 }) && keep4({ ...r, usd: 20000, who: 'Marc L Andreessen' }, f) && !keep4({ ...r, usd: 500 }, { ...f, issuerCik: 1318605 }));
  ok('a fund trading a bond fund is nobody’s insider', !keep4({ ...r, usd: 9e6 }, { issuerCik: 9, issuer: 'BNY MELLON STRATEGIC MUNICIPALS, INC.', tenPct: true }));
  ok('a price typed in the wrong box is not a price', !keep4({ ...r, usd: 9e9, price: 150000 }, f) && keep4({ ...r, usd: 9e6, price: 700000, ticker: 'BRK.A' }, f));
  const j = { id: 'f:1:buy', src: 'ceo', who: 'Shaul Kuba', side: 'buy', ticker: 'CMCT', traded: '2026-12-18', shares: 439000, usd: 2553932 };
  const t = tidy([j, { ...j, id: 'f:2:buy', who: 'Avraham Shemesh' }, { ...j, id: 'f:3:buy', who: 'Richard S Ressler' }, { ...j, id: 'f:4:buy', shares: 5, usd: 30 }]);
  is('three directors filing one purchase are one line', [t.length, t[0].who, t[0].also], [2, 'Shaul Kuba', 2]);
  is('and building it twice does not count them twice', tidy(t)[0].also, undefined);
}

console.log('\n  names people know');
{
  is('as the filings write them', ['Rafael E Cruz', 'Elon Musk', 'Alexander C. Karp', 'A. Mitchell McConnell, Jr.', 'Michael J Saylor'].map(who => vipOf({ who, src: 'congress' })), ['Ted Cruz', 'Elon Musk', 'Alex Karp', 'Mitch McConnell', 'Michael Saylor']);
  is('and nobody else', [vipOf({ who: 'Gregory Baszucki', ticker: 'RBLX' }), vipOf({ who: 'Ryan Cohen', ticker: 'ABC' }), vipOf({ who: 'Donald Trump Jr', src: 'ceo', ticker: 'ABTC' }), vipOf({ who: 'John Paul', src: 'congress' }), vipOf({ who: '' })], ['', '', 'Donald Trump Jr.', '', '']);
  ok('a fund’s face is a fund on the list', Object.keys(FUND_FACE).every(n => MANAGERS.some(m => m.name === n)));
  ok('no fund is on the list twice', new Set(MANAGERS.map(m => m.cik)).size === MANAGERS.length);
  is('a row keeps the name it came with', withVips([{ who: 'BitMine', vip: 'Tom Lee' }])[0].vip, 'Tom Lee');
  const seven = Array.from({ length: 7 }, (_, i) => ({ id: 'p' + i, src: 'congress', who: 'Nancy Pelosi' }));
  is('six of a famous person’s newest are always kept, a stranger’s none', famousTop([{ id: 'x', src: 'congress', who: 'A Stranger' }, ...seven, { id: 'm', src: 'ceo', who: 'Elon Musk' }]).map(r => r.id), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'm']);
  is('capitals', [coCase('DOMINOS PIZZA'), coCase('AMC ENTERTAINMENT'), coCase('eBay')], ['Dominos Pizza', 'AMC Entertainment', 'eBay']);
}

console.log('\n  coins the filings state');
{
  is('BitMine’s Sunday', parseHoldings('<p>As of December 20, 2026 at 9:00pm ET, the Company&rsquo;s crypto holdings are comprised of 6,115,953 ETH at $1,518 per ETH (per Coinbase), 216 Bitcoin (BTC)</p><p>Strategy owns 853,500 BTC</p>', 'ETH', '2026-12-21'), { asOf: '2026-12-20', holdings: 6115953, week: null });
  is('DeFi Development’s release, dated by the filing', parseHoldings('today announced that it added 4,950 SOL over the past week, bringing total holdings to 2,643,916 SOL and SOL equivalents', 'SOL', '2026-12-21'), { asOf: '2026-12-21', holdings: 2643916, week: null });
  is('two dates in one report: the later, and the one before it', parseHoldings('Treasury Holdings: As of September 30, 2026, the Company held 8,501,298 SOL and SOL equivalents. As of December 11, 2026, Forward held 8,476,153 SOL and SOL equivalents', 'SOL', '2026-12-17'), { asOf: '2026-12-11', holdings: 8476153, week: null, past: [{ asOf: '2026-09-30', holdings: 8501298 }] });
  ok('nothing stated is null, and a date after the filing is not believed', parseHoldings('We like ETH.', 'ETH', '2026-12-21') === null && parseHoldings('As of December 30, 2026, the Company held 97,998 ETH', 'ETH', '2026-12-10') === null);
  const s = parseStrive8K('during the period from December 12, 2026 through December 18, 2026, Strive purchased 40 bitcoin at an average price of approximately $45,541 per bitcoin … As of December 11, 2026 As of December 18, 2026 Change Cash and cash equivalents (in thousands) $ 425,300 $ 422,200 $ (3,100) Shares of STRC held 505,000 505,000 Bitcoin held 44,310 44,350 40 Shares outstanding');
  is('Strive’s two Fridays side by side', s, { asOf: '2026-12-18', holdings: 44350, week: { btc: 40, usd: 1821640, avg: 45541 } });
  ok('its dividend notices say nothing', parseStrive8K('Strive declared daily cash dividends for the period from January 1, 2027') === null);
  const dfdv = TREASURIES.find(t => t.name === 'DeFi Development'), wk = (asOf, holdings) => ({ asOf, holdings, week: null, acc: asOf, filed: asOf, link: '' });
  const rows = treasuryRows(dfdv, [wk('2026-09-30', 487000), wk('2026-11-02', 2600948), wk('2026-11-09', 2609829), wk('2026-12-14', 2638966)]);
  is('part of a holding is not a holding: no two-million purchase', rows.map(r => r.kind + ' ' + r.shares), ['add 29137', 'add 8881']);
  const p = withPrices(rows, { 'SOL-USD': { p: 60 }, 'BTC-USD': { p: 45000 } })[0];
  is('worth today, by its own coin', [p.usdNow, p.afterNow, p.perf], [1748220, 158337960, null]);
  let left = 3, cancelled = false;
  const head = await readHead({ body: { getReader: () => ({ read: async () => (left-- > 0 ? { done: false, value: new TextEncoder().encode('x'.repeat(100)) } : { done: true }), cancel: async () => { cancelled = true; } }) } }, 150);
  ok('only the head of a filing is read', head.length === 200 && cancelled);
}

console.log('\n  El Salvador, from the chain');
{
  const id = c => c.repeat(64), now = Date.parse('2026-12-23T12:00:00Z'), at = s => Date.parse(s) / 1000;
  const j = { a1: { transactions: [{ txid: id('a'), value: 787237429731 - 1e8, time: at('2026-01-01T00:00:00Z') }, { txid: id('b'), value: 1e8, time: at('2026-12-22T19:38:13Z') }, { txid: id('c'), value: -5e8, time: at('2026-12-20T00:00:00Z') }, { txid: id('d'), value: 546, time: at('2026-12-21T00:00:00Z') }] },
    a2: { transactions: [{ txid: id('c'), value: 5e8 - 350, time: at('2026-12-20T00:00:00Z') }, { txid: 'nonsense', value: 1e12, time: at('2026-12-22T00:00:00Z') }] } };
  const s = svRows(j, now);
  is('a coin that arrived is a row; moving five between its own wallets, dust and nonsense are not', s.rows.map(r => r.shares + ' ' + r.kind + ' ' + r.traded), ['1 add 2026-12-22']);
  is('with the balance it left, and the minute', [s.balance, s.rows[0].live, s.rows[0].at], [7872.37, true, Date.parse('2026-12-22T19:38:13Z')]);
}

console.log('\n  the reader, tick by tick');
{
  const files = new Map(), mem = new Map(), asked = [];
  const put = (acc, cik, body) => files.set('https://www.sec.gov/Archives/edgar/data/' + cik + '/' + acc.replace(/-/g, '') + '/' + acc + '.txt', body).set('https://www.sec.gov/Archives/edgar/data/' + cik + '/' + acc + '.txt', body);
  put('0000000001-26-000001', 1650372, F4({ cik: 1650372, co: 'Atlassian Corp', t: 'TEAM', who: 'Cannon-Brookes Michael', title: 'CEO, Co-Founder', dir: 1, code: 'P', sh: 13364, px: 129.45 }));
  put('0000000002-26-000002', 7, F4({ cik: 7, co: 'TINY INC', t: 'TNY', who: 'Doe Jane', dir: 1, code: 'P', sh: 100, px: 10 }));
  put('0000000003-26-000003', 1327811, F144({ cik: 1327811, co: 'WORKDAY, INC.', who: 'DAVID A. DUFFIELD TRUST', sh: 107500, usd: 17783725 }));
  put('0000000004-26-000004', 1821159, F13D({ cik: 1821159, co: 'EVgo Inc.', p: [['George Soros', 5.8, 8300000, 'IN']] }));
  put('0000000005-26-000005', 1318605, F4({ cik: 1318605, co: 'Tesla, Inc.', t: 'TSLA', who: 'MUSK ELON', title: 'CEO', dir: 1, code: 'P', sh: 1000, px: 400, day: '2026-12-18' }));
  let refuse = 0;
  const body = (u) => {
    if (u === currentUrl(...FEEDS[0])) return atom([ent('CANNON', '1650372', '0000000001-26-000001', '2026-12-22T18:01:07-05:00', '4'), ent('DOE', '7', '0000000002-26-000002', '2026-12-22T18:00:00-05:00', '4')]);
    if (u === currentUrl(...FEEDS[1])) return atom([ent('WORKDAY', '1327811', '0000000003-26-000003', '2026-12-22T17:59:00-05:00', '144')]);
    if (u === currentUrl(...FEEDS[2])) return atom([ent('EVGO', '1821159', '0000000004-26-000004', '2026-12-22T17:58:00-05:00', 'SCHEDULE 13D')]);
    if (u.endsWith('QTR4/index.json')) return JSON.stringify({ directory: { item: [{ name: 'form.20261221.idx' }, { name: 'company.20261221.idx' }] } });
    if (u.endsWith('form.20261221.idx')) return '4                MUSK ELON      1318605     20261221    edgar/data/1318605/0000000005-26-000005.txt\n4                CANNON      1650372     20261221    edgar/data/1650372/0000000001-26-000001.txt\n';
    if (u === priceUrl('EVGO')) return JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 5 } }] } });
    if (u === SV_URLS[1]) return JSON.stringify({ a: { transactions: [{ txid: 'e'.repeat(64), value: 1e8, time: Date.parse('2026-12-22T19:38:13Z') / 1000 }] } });
    return files.get(u);
  };
  const get = async u => { asked.push(u); const b = body(u); if (refuse && files.has(u)) { refuse--; throw Object.assign(new Error('429 www.sec.gov'), { status: 429 }); } if (b === undefined) throw Object.assign(new Error('404 ' + u), { status: 404 }); return new Response(b); };
  const ix = tickerIndex({ 0: { cik_str: 1327811, ticker: 'WDAY', title: 'Workday, Inc.' }, 1: { cik_str: 1821159, ticker: 'EVGO', title: 'EVgo Inc.' } });
  const store = { get: async k => structuredClone(mem.get(k)), put: async (k, v) => { mem.set(k, structuredClone(v)); } };
  const mk = async () => { const w = new Wire(store, get, async () => ix, { gap: 0 }); await w.load(); return w; };
  let now = Date.parse('2026-12-22T23:03:00Z');
  let w = await mk(); refuse = 1;
  let threw = 0; try { await w.tick(now); } catch (e) { threw = e.status; }
  ok('the SEC saying slow down stops the tick, and the filing waits its turn', threw === 429 && mem.get('wire').q.length >= 1 && /429/.test(w.status().err), JSON.stringify(w.status()));
  w = await mk(); now += 180_000; await w.tick(now);
  is('a restarted object carries on: the buy, the notice and the stake, not the small one', w.rows().filter(r => r.at && !r.live).map(r => (r.kind || r.side) + ' ' + r.ticker).sort(), ['buy TEAM', 'notice WDAY', 'stake EVGO']);
  ok('each with the minute it was filed', w.rows().filter(r => !r.live && r.filed === '2026-12-22').every(r => r.at > Date.parse('2026-12-22T22:57:00Z')));
  ok('El Salvador from the second address when the first is silent', w.rows().some(r => r.live && r.shares === 1) && w.status().sv.err === '');
  for (let i = 0; i < 4; i++) { now += 180_000; await w.tick(now); }
  ok('then the day before, from its index', w.rows().some(r => r.ticker === 'TSLA' && r.usd === 400000 && vipOf(r) === 'Elon Musk'), JSON.stringify(w.status()));
  is('no filing read twice once it was read', asked.filter(u => u.includes('0000000002-26-000002')).length <= 2 && asked.filter(u => u.includes('0000000005-26-000005')).length, 1);
  const n = asked.length; now = Date.parse('2026-12-23T05:00:00Z'); await w.tick(now); const a1 = asked.length; now += 180_000; await w.tick(now);
  ok('at night the lists are left alone', asked.length - a1 <= 1 && a1 - n <= 6, (a1 - n) + ' then ' + (asked.length - a1));
  const all = mergeRows(w.rows(), [{ id: 'c:1', src: 'congress', who: 'X', traded: '2026-11-20', filed: '2026-12-16' }]);
  is('the newest filing leads, by the minute', all.filter(r => !r.live)[0].ticker, 'TEAM');
  const lag = lagsOf(all);
  is('how late each source is, from its own rows', [lag.live.med, lag.notice.med, lag.ceo.med, lag.congress.med], [0, 0, 3, 26]);
  now = Date.parse('2027-02-01T20:00:00Z'); await w.tick(now);
  is('three weeks on, they are gone', w.w.rows.length, 0);
}

console.log('\n  ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail ? 1 : 0);
