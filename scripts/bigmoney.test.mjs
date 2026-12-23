/* Big money in the Insiders tab (src/bigmoney.mjs): 13F quarters read against
   each other — splits, renamed securities, options and bonds left out — and
   Strategy's weekly 8-K, in both wordings it uses. Figures in the fixtures
   are the real ones read on 2026-12-03 (BlackRock's CrowdStrike, Exxon,
   ONEOK lines; Strategy's 23 and 30 Nov and 26 Oct filings). */
import { bookOf, readBook, diffBooks, splitFactor, quarters, infoTableName, tickerIndex, normName, parseBtc8K,
  treasuryRows, fundRows, quarterOf, BigMoney, MANAGERS, TREASURIES, subsUrl, indexUrl, docUrl, TICKERS_URL } from '../src/bigmoney.mjs';
import { withPrices, peopleFrom } from '../src/insiders.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

const row = (name, cusip, sh, val, extra = '') => `<ns1:infoTable><ns1:nameOfIssuer>${name}</ns1:nameOfIssuer><ns1:titleOfClass>COM</ns1:titleOfClass>`
  + `<ns1:cusip>${cusip}</ns1:cusip><ns1:value>${val}</ns1:value><ns1:shrsOrPrnAmt><ns1:sshPrnamt>${sh}</ns1:sshPrnamt>`
  + `<ns1:sshPrnamtType>${extra === 'PRN' ? 'PRN' : 'SH'}</ns1:sshPrnamtType></ns1:shrsOrPrnAmt>${extra === 'PUT' ? '<ns1:putCall>Put</ns1:putCall>' : ''}</ns1:infoTable>`;
const xml = rows => '<?xml version="1.0"?><ns1:informationTable xmlns:ns1="x">' + rows.join('') + '</ns1:informationTable>';

const PREV = xml([
  row('CROWDSTRIKE HLDGS INC', '22788C105', 21846397, 21846397 * 763.14),
  row('EXXON MOBIL CORP', '30231G102', 334746496, 334746496 * 136.72),
  row('ONEOK INC NEW', '682680103', 64537467, 64537467 * 86.94),
  row('NVIDIA CORPORATION', '67066G104', 1000000, 180e6),
  row('NVIDIA CORPORATION', '67066G104', 500000, 90e6),           /* a second sub-adviser's line */
  row('ELECTRONIC ARTS INC', '285512109', 30000000, 5.1e9),
  row('TINY CO', '111111111', 100, 1000),
  row('AMERICAN BITCOIN CORP.', '02522A100', 500000, 4.5e6),
]);
const CUR = xml([
  row('CROWDSTRIKE HLDGS INC', '22788C105', 92159102, 92159102 * 264.75),
  row('EXXONMOBIL HOLDINGS CORP', '30233Q108', 331225100, 331225100 * 162.75),
  row('ONEOK INC NEW', '30609A109', 62644218, 62644218 * 85.27),
  row('NVIDIA CORPORATION', '67066G104', 2000000, 2000000 * 190),
  row('NVIDIA CORPORATION', '67066G104', 999, 999 * 190, 'PUT'),  /* an option: not a holding */
  row('SK HYNIX INC', '78392B107', 10000000, 2.4e9),
  row('SOME CONVERTIBLE', '222222222', 5e8, 5e8, 'PRN'),           /* a bond: not shares */
  row('TINY CO', '111111111', 200, 2000),
  row('STRATEGY INC', '594972994', 100000, 1e7).replace('<ns1:titleOfClass>COM', '<ns1:titleOfClass>PFD SER A PERP'),
  row('AMERICAN BITCOIN CORP.', '02522A200', 100000, 5e6),
]);

const prev = bookOf(PREV), cur = bookOf(CUR);
const kb = bookOf(xml([row('NATERA INC', '632307104', 3160666, 1306335), row('AMAZON COM INC', '023135106', 772600, 192493),
  row('FOX CORP', '35137L105', 3046050, 190835), row('A', '000000001', 1000, 200), row('B', '000000002', 1000, 100)]));
ok(kb.thousands && kb.m.get('632307104').val === 1306335000, 'a book still stated in thousands is read as thousands (Duquesne)');
ok(!prev.thousands, 'a book in dollars is left alone');
ok(prev.m.get('67066G104').sh === 1500000, 'one security’s lines are summed across sub-advisers');
ok(!cur.m.has('222222222') && cur.m.get('67066G104').sh === 2000000, 'options and bonds are left out');

/* streamed in small chunks, the same book */
const enc = new TextEncoder().encode(CUR);
const body = new ReadableStream({ start(c) { for (let i = 0; i < enc.length; i += 97) c.enqueue(enc.slice(i, i + 97)); c.close(); } });
const streamed = await readBook({ body });
ok(streamed.m.size === cur.m.size && streamed.m.get('22788C105').sh === 92159102, 'a book read as a stream in 97-byte chunks is the same book');

ok(splitFactor(prev.m.get('22788C105'), cur.m.get('22788C105')) === 3, 'CrowdStrike $763 → $265 with 4.2x the shares: a 3-for-1 split');
ok(splitFactor({ sh: 100, val: 100 * 100 }, { sh: 100, val: 100 * 48 }) === 1, 'a stock that halved without more shares is not a split');
ok(splitFactor({ sh: 100, val: 100 * 100 }, { sh: 200, val: 200 * 100 }) === 1, 'a doubled position at a flat price is a buy, not a split');
ok(splitFactor({ sh: 1000, val: 1000 * 10 }, { sh: 100, val: 100 * 100 }) === 0.1, 'a 1-for-10 reverse split');

const tix = tickerIndex({
  0: { cik_str: 1045810, ticker: 'NVDA', title: 'NVIDIA CORP' },
  1: { cik_str: 1535527, ticker: 'CRWD', title: 'CrowdStrike Holdings, Inc.' },
  2: { cik_str: 1, ticker: 'AAA', title: 'Twin Name Inc' },
  5: { cik_str: 9, ticker: 'HOOD', title: 'Robinhood Markets, Inc.' },
  6: { cik_str: 10, ticker: 'XESP', title: 'Electronic Servitor Publication Network, Inc.' },
  3: { cik_str: 2, ticker: 'BBB', title: 'Twin Name Corp' },
  4: { cik_str: 3, ticker: 'AVB', title: 'AVALONBAY COMMUNITIES INC /MD/' },
});
ok(tix.get('NVIDIA CORPORATION') === 'NVDA' && tix.get('CROWDSTRIKE HLDGS INC') === 'CRWD', 'names to tickers, abbreviations included');
ok(tix.get('TWIN NAME INC') === '', 'a name two companies share gets no ticker at all');
ok(tix.get('AVALONBAY CMNTYS INC') === 'AVB', '13F abbreviations are written out (CMNTYS)');
ok(tix.get('TWIN THINGS') === '', 'a first word two companies share is not enough');
ok(tix.get('ROBINHOOD MKTS INC') === 'HOOD', 'ROBINHOOD MKTS is Robinhood Markets');
ok(tix.get('ELECTRONIC ARTS INC') === '', 'a shared first word alone never names a company (EA is not Electronic Servitor)');
ok(normName('AVALONBAY COMMUNITIES INC /MD/') === 'AVALONBAY COMMUNITIES', 'state tags like /MD/ are dropped');

const d = diffBooks(cur, prev, tix.get);
const by = Object.fromEntries(d.changes.map(c => [c.name, c]));
const crwd = by['CROWDSTRIKE HLDGS INC'];
ok(crwd && crwd.kind === 'add' && crwd.split === 3 && Math.abs(crwd.shares - (92159102 - 21846397 * 3)) <= 1, 'after the split, the shares actually bought (' + (crwd && crwd.shares) + ')');
ok(!d.changes.some(c => /EXXON/.test(c.name) && (c.kind === 'new' || c.kind === 'exit')), 'Exxon’s new CUSIP is the same holding, not a sale and a purchase');
ok(!d.changes.some(c => /ONEOK/.test(c.name) && c.usd > 1e9), 'ONEOK re-registered: only the real change, if any');
ok(by['SK HYNIX INC'].kind === 'new' && by['ELECTRONIC ARTS INC'].kind === 'exit' && by['ELECTRONIC ARTS INC'].after === 0, 'a new stake and a holding gone');
ok(by['NVIDIA CORPORATION'].ticker === 'NVDA' && by['NVIDIA CORPORATION'].shares === 500000 && by['NVIDIA CORPORATION'].usd === 95e6, 'priced at the quarter-end price');
ok(!by['TINY CO'], 'under $1M is noise');
const pref = d.changes.find(c => /STRATEGY/.test(c.name));
ok(pref && pref.ticker === '' && /PFD/.test(pref.name), 'a preferred line is not the company’s common stock: no MSTR ticker');
ok(!d.changes.some(c => /AMERICAN BITCOIN/.test(c.name) && (c.kind === 'new' || c.kind === 'exit')), 'a reverse split under a new CUSIP is not a sale and a buy');
{
  const many = n => bookOf(xml(Array.from({ length: n }, (_, i) => row('BIGCO ' + i, String(100000000 + i), 1e6, 1e9))));
  const p0 = many(40), c0 = many(40);
  for (const h of c0.m.values()) { h.sh *= 2; h.val *= 2; }
  p0.add({ cusip: '594972408', name: 'STRATEGY INC', cls: 'CL A', sh: 1e5, val: 3e7 });
  c0.add({ cusip: '594972408', name: 'STRATEGY INC', cls: 'CL A', sh: 1.1e5, val: 3.3e7 });
  const dd = diffBooks(c0, p0, nm => nm === 'STRATEGY INC' ? 'MSTR' : '');
  ok(dd.changes.length === 26 && dd.changes.some(c => c.ticker === 'MSTR'), 'a small crypto move is kept past the top 25');
}
ok(d.changes[0].side === 'buy' && d.changes[0].usd >= d.changes.filter(c => c.side === 'buy').at(-1).usd, 'largest first');

const sub = { filings: { recent: {
  form: ['13F-HR', '13F-HR/A', '8-K', '13F-HR', '13F-HR'],
  accessionNumber: ['0002012383-26-003985', '0002012383-26-003990', '0002012383-26-000001', '0002012383-26-003238', '0002012383-26-002000'],
  reportDate: ['2026-09-30', '2026-09-30', '', '2026-06-30', '2026-03-31'],
  filingDate: ['2026-11-13', '2026-11-20', '2026-11-01', '2026-08-07', '2026-05-10'],
} } };
const qs = quarters(sub);
ok(qs.length === 2 && qs[0].acc === '0002012383-26-003985' && qs[1].report === '2026-06-30', 'the newest two quarters, amendments left out');
ok(infoTableName({ directory: { item: [{ name: 'primary_doc.xml', size: 9e3 }, { name: 'form13fInfoTable.xml', size: 2e7 }, { name: 'x.html' }] } }) === 'form13fInfoTable.xml', 'the information table, not the cover page');
ok(quarterOf('2026-09-30') === 'Q3 2026', 'a quarter by name');
const fr = fundRows(MANAGERS[0], qs[0], d);
ok(fr.every(r => r.src === 'funds' && r.who === 'BlackRock' && r.est && r.period === 'Q3 2026' && /^q:/.test(r.id)), 'fund rows: the manager, the quarter, marked an estimate');

/* ---------- Strategy ---------- */
const TABLE = '<p>Item 8.01 Other Events.</p><p>BTC Update</p><p>On November 30, 2026, Strategy announced updates with respect to its bitcoin holdings:</p>'
  + '<table><tr><td>During Period November 23, 2026 to November 29, 2026</td><td>As of November 29, 2026</td></tr>'
  + '<tr><td>BTC Purchased (1)</td><td>Aggregate Purchase Price (in millions) (2)</td><td>Average Purchase Price (2)</td><td>Aggregate BTC Holdings</td>'
  + '<td>Aggregate Purchase Price (in billions) (2)</td><td>Average Purchase Price (2)</td></tr>'
  + '<tr><td>1,195</td><td>$&#160;71.5</td><td>$&#160;59,842</td><td>852,500</td><td>$&#160;64.30</td><td>$&#160;75,424</td></tr></table><p>(1) $22.8 million…</p>';
const PROSE = '<p>ATM and BTC Update</p><p>On October 26, 2026, Strategy Inc announced that, during the period from October 19, 2026 to October 25, 2026, '
  + 'Strategy did not sell any shares under its at-the-market offering program and did not purchase or sell any bitcoin. As of October 25, 2026, Strategy holds '
  + 'approximately 848,517 bitcoin that were acquired at an aggregate purchase price of $64.02 billion.</p>';
const SOLD = TABLE.replace('BTC Purchased', 'BTC Sold').replace('852,500', '849,000').replace('November 29, 2026</td></tr>', 'December 6, 2026</td></tr>');
const w1 = parseBtc8K(TABLE), w0 = parseBtc8K(PROSE);
ok(w1 && w1.asOf === '2026-11-29' && w1.holdings === 852500 && w1.week.btc === 1195 && w1.week.usd === 71.5e6 && w1.week.avg === 59842, 'the weekly table: 1,195 BTC for $71.5M, 852,500 held');
ok(w0 && w0.asOf === '2026-10-25' && w0.holdings === 848517 && w0.week.btc === 0, 'the prose week: nothing bought, 848,517 held');
const ws = parseBtc8K(SOLD);
ok(ws && ws.holdings === 849000 && ws.week.btc === -1195, 'a "BTC Sold" table reads as a sale');
ok(parseBtc8K('<p>Item 5.02 a director resigned</p>') === null, 'a filing about something else is nothing');

const weeks = [
  { ...w0, acc: 'a0', filed: '2026-10-26', link: 'l0' },
  { asOf: '2026-11-22', holdings: 851305, week: { btc: 457, usd: 29.6e6, avg: 64898 }, acc: 'a1', filed: '2026-11-23', link: 'l1' },
  { ...w1, acc: 'a2', filed: '2026-11-30', link: 'l2' },
  { asOf: '2026-12-06', holdings: 849000, week: null, acc: 'a3', filed: '2026-12-07', link: 'l3' },
];
const tr = treasuryRows(TREASURIES[0], weeks);
ok(tr.length === 3 && tr[0].side === 'sell' && tr[0].shares === 3500 && tr[0].after === 849000, 'a fall in holdings is a sale, whatever the filing called it');
ok(tr[0].est && tr[0].usd === 0, 'a sale with no matching table is not given a price');
const nov29 = tr.find(r => r.traded === '2026-11-29');
ok(nov29.side === 'buy' && nov29.shares === 1195 && nov29.usd === 71.5e6 && nov29.price === 59842 && !nov29.est, 'a buy priced by its own week');
const nov22 = tr.find(r => r.traded === '2026-11-22');
ok(nov22.shares === 851305 - 848517, 'a gap between filings is the whole change across it');
const priced = withPrices(tr, { 'BTC-USD': { p: 60000 }, BTC: { p: 1 } });
ok(priced.find(r => r.traded === '2026-11-29').afterNow === 852500 * 60000, 'Strategy’s coins at today’s bitcoin price, never a stock called BTC');

/* ---------- the watcher against a fake SEC ---------- */
const mem = new Map();
const storage = { get: async k => Array.isArray(k) ? new Map(k.filter(x => mem.has(x)).map(x => [x, mem.get(x)])) : mem.get(k), put: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
const calls = [];
const json = v => ({ ok: true, json: async () => v, text: async () => JSON.stringify(v) });
const resp = t => ({ ok: true, text: async () => t, json: async () => JSON.parse(t) });
const mstrSub = { filings: { recent: { form: ['8-K', '8-K', '8-K', '10-Q'], accessionNumber: ['0001193125-26-480940', '0001193125-26-470961', '0001193125-26-431146', '0001050446-26-000050'],
  filingDate: ['2026-11-30', '2026-11-23', '2026-10-26', '2026-11-01'], items: ['7.01,8.01', '7.01,8.01', '7.01,8.01', ''], primaryDocument: ['a.htm', 'b.htm', 'c.htm', 'q.htm'] } } };
const W2 = TABLE.replace('852,500', '851,305').replace(/November 29/g, 'November 22').replace('1,195', '457').replace('71.5', '29.6').replace('59,842', '64,898');
const get = async url => {
  calls.push(url);
  if (url === subsUrl(TREASURIES[0].cik)) return json(mstrSub);
  if (url.endsWith('/a.htm')) return resp(TABLE);
  if (url.endsWith('/b.htm')) return resp(W2);
  if (url.endsWith('/c.htm')) return resp(PROSE);
  if (url === subsUrl(MANAGERS[0].cik)) return json(sub);
  if (url === indexUrl(MANAGERS[0].cik, qs[0].acc) || url === indexUrl(MANAGERS[0].cik, qs[1].acc)) return json({ directory: { item: [{ name: 'info.xml', size: 5 }] } });
  if (url === docUrl(MANAGERS[0].cik, qs[0].acc, 'info.xml')) return resp(CUR);
  if (url === docUrl(MANAGERS[0].cik, qs[1].acc, 'info.xml')) return resp(PREV);
  if (url === TICKERS_URL) return json({ 0: { cik_str: 1045810, ticker: 'NVDA', title: 'NVIDIA CORP' } });
  if (url.includes('data.sec.gov/submissions')) return json({ filings: { recent: { form: [], accessionNumber: [], reportDate: [], filingDate: [] } } });
  const e = new Error('404'); e.status = 404; throw e;
};
const bm = new BigMoney(storage, get);
await bm.load();
const t0 = Date.UTC(2026, 11, 3, 12);
ok(await bm.tickTreasury(t0) === true && bm.book(TREASURIES[0]).queue.length === 0 && bm.book(TREASURIES[0]).weeks.length === 3, 'the treasury: three 8-Ks read in one tick, the 10-Q skipped');
ok(bm.trsRows().length === 2 && bm.trsRows()[0].shares === 1195, 'two weeks of changes from three filings');
for (let i = 1; i < TREASURIES.length; i++) ok(await bm.tickTreasury(t0 + i * 60_000) === true, 'the next company in line: ' + TREASURIES[i].name);
ok(await bm.tickTreasury(t0 + 30 * 60_000) === false, 'nothing due: the treasury does nothing, so a fund can have the tick');
await bm.tickFunds(t0);
ok(bm.funds[MANAGERS[0].cik] && bm.funds[MANAGERS[0].cik].rows.some(r => r.ticker === 'NVDA'), 'BlackRock read and diffed');
ok(mem.has('fund:' + MANAGERS[0].cik) && mem.has('bm') && mem.has('trs'), 'each piece in its own storage value');
const n0 = calls.length;
await bm.tickFunds(t0 + 1000);
ok(calls.length === n0 + 1, 'the next manager: one cheap submissions read, no books');
const again = new BigMoney(storage, get); await again.load();
ok(again.fundRows().length === bm.fundRows().length && again.book(TREASURIES[0]).weeks.length === 3, 'a restarted object has it all back');
const ppl = peopleFrom([...bm.fundRows(), ...withPrices(bm.trsRows(), { 'BTC-USD': { p: 60000 } })], bm.holdings({ 'BTC-USD': { p: 60000 } }), {}, {});
const blk = ppl.find(p => p.key === 'funds:BlackRock'), mstr = ppl.find(p => p.key === 'treasury:Strategy');
ok(blk && blk.holdUsd > 0 && blk.buys > 0, 'BlackRock is a person in Portfolios, with its book');
ok(mstr && mstr.holdUsd === 852500 * 60000, 'Strategy’s bitcoin in Portfolios at today’s price');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
