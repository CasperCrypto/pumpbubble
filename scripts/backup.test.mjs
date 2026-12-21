/* ==========================================================================
   The feeds' backups and the switch between them.

       node scripts/backup.test.mjs

   Written 2026-12-21, when Nasdaq had refused the Worker for four days and
   Stocks, Compute and most of the Calendar had nothing behind it.
   ========================================================================== */

import { basisOf, keepBasis, loadBasis, stockRow, yahooStocks, hlPrices, coinRow, hyperliquidCoins, withBackup, _resetBackup,
  STOCK_BASIS, SPARK_MAX } from '../src/backup.mjs';
import { cleanSwitches, loadSwitches, setSwitch, flippedAt, _resetSwitches, SWITCH_KEY } from '../src/feedswitch.mjs';
import { gated, gatePaused, _resetGates } from '../src/gate.mjs';
import { parseBls, parseBea, parseCensus, officialReleases } from '../src/releases.mjs';
import { calendarData, _resetCalendar } from '../src/calendar.mjs';

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n); } };
const near = (a, b) => Math.abs(a - b) <= Math.abs(b) * 1e-9;
const throws = async fn => { try { await fn(); return ''; } catch (e) { return String(e.message || e); } };
const kv = (init = {}) => ({ m: new Map(Object.entries(init)), puts: 0, async get(k) { return this.m.get(k) ?? null; }, async put(k, v) { this.puts++; this.m.set(k, JSON.parse(JSON.stringify(v))); } });
const NOW = Date.now(), H = 3_600_000;
const stock = (sym, price, mcap, x = {}) => ({ id: 'stock:' + sym, sym, name: sym + ' Inc', price, mcap, sector: 'Technology', ...x });
const res = (v, status = 200) => new Response(typeof v === 'string' ? v : JSON.stringify(v), { status });

console.log('\nthe list to price');
{
  const b = basisOf([stock('NVDA', 200, 5e12), stock('BAD', 0, 1e9)], [stock('NVDA', 200, 5e12), stock('CIFR', 20, 8e9)], NOW);
  ok(b.rows.length === 2 && b.rows[0].top === 1 && !b.rows[1].top, 'the tab\u2019s rows are marked, Compute\u2019s extras are not, a row without a price is dropped');
  const s = kv();
  _resetBackup();
  ok(await keepBasis(s, STOCK_BASIS, () => b, NOW) === true && s.puts === 1, 'kept once');
  ok(await keepBasis(s, STOCK_BASIS, () => b, NOW + H) === false && s.puts === 1, 'not written again the same day');
  _resetBackup();
  ok(await keepBasis(s, STOCK_BASIS, () => b, NOW + H) === false && s.puts === 1, 'nor by another isolate');
  const opts = { tab: 'stocks', compute: t => t.sym === 'CIFR', list: up => !up || up.includes('nasdaq') };
  const boot = kv({ 'snap:stocks': { ts: NOW - 96 * H, tokens: [stock('NVDA', 200, 5e12)] }, 'snap:compute': { ts: NOW - 95 * H, tokens: [stock('CIFR', 20, 8e9)] } });
  const got = await loadBasis(boot, STOCK_BASIS, opts, NOW);
  ok(got && got.rows.length === 2 && got.at === NOW - 96 * H, 'made from the last snapshots the first time, dated by the older');
  const own = kv({ 'snap:stocks': { ts: NOW, upstream: 'yahoo', tokens: [stock('NVDA', 200, 5e12)] } });
  ok(await loadBasis(own, STOCK_BASIS, opts, NOW) === null, 'never from a copy that was priced from a list itself');
  ok((await loadBasis(kv({ 'snap:stocks': { ts: NOW, upstream: 'nasdaq', tokens: [stock('NVDA', 200, 5e12)] } }), STOCK_BASIS, opts, NOW)).rows.length === 1, 'a copy Nasdaq built is one');
  ok(await loadBasis(kv({ [STOCK_BASIS]: { at: NOW - 60 * 24 * H, rows: [{ id: 'x' }] } }), STOCK_BASIS, opts, NOW) === null, 'a two-month-old list is too old to stand on');
}

console.log('\nstocks at Yahoo\u2019s prices');
{
  const b = { id: 'stock:NVDA', sym: 'NVDA', name: 'NVIDIA', px: 200, mc: 5e12, sector: 'Technology' };
  const m = { regularMarketPrice: 210, previousClose: 200, regularMarketVolume: 1e6, currency: 'USD', regularMarketTime: NOW / 1000 - 60 };
  const r = stockRow(b, m, NOW);
  ok(near(r.mcap, 5.25e12), 'cap = the old cap \u00d7 the price ratio');
  ok(near(r.pc.h24, 5) && r.pc.h1 === null && r.pc.d7 === null, 'the day\u2019s move, and null where Yahoo gave nothing');
  ok(r.vol === 210e6, 'volume in dollars');
  ok(stockRow(b, { ...m, regularMarketPrice: 100 }, NOW) === null, 'a 2-for-1 split is left out, not drawn at half');
  ok(stockRow(b, { ...m, currency: 'GBP' }, NOW) === null, 'another currency is refused');
  ok(stockRow(b, { ...m, regularMarketTime: NOW / 1000 - 10 * 86400 }, NOW) === null, 'no trade in ten days is not today\u2019s price');
  ok(stockRow(b, undefined, NOW) === null, 'a symbol Yahoo did not answer is left out');
  ok(stockRow(b, { ...m, previousClose: undefined }, NOW).pc.h24 === null, 'no previous close: the move is null, not zero');

  const rows = Array.from({ length: 45 }, (_, i) => ({ id: 'stock:S' + i, sym: i ? 'S' + i : 'BRK/B', name: 'S', px: 10, mc: (i + 1) * 1e9 }));
  const asked = [];
  const yahoo = (bad = () => false) => async url => {
    const syms = decodeURIComponent(String(url).split('symbols=')[1]).split(','); asked.push(syms);
    if (bad(syms)) return res('no', 429);
    return res({ spark: { result: syms.map(s => ({ symbol: s, response: [{ meta: { ...m, regularMarketPrice: 11, previousClose: 10 } }] })) } });
  };
  const got = await yahooStocks(rows, { fetcher: yahoo(), now: NOW });
  ok(got.length === 45 && asked.every(a => a.length <= SPARK_MAX) && asked.length === 3, 'twenty symbols a request');
  ok(asked[0][0] === 'BRK-B' && got.some(t => t.sym === 'BRK/B'), 'share classes are asked Yahoo\u2019s way and keep their own name');
  ok(got[0].mcap >= got[44].mcap, 'largest first');
  ok(/429/.test(await throws(() => yahooStocks(rows, { fetcher: yahoo(() => true), now: NOW }))), 'refused: throws, so the last whole copy stays');
  ok(/429/.test(await throws(() => yahooStocks(rows, { fetcher: yahoo(s => !s.includes('S44')), now: NOW }))), 'under half priced is not a list');
}

console.log('\ncoins at Hyperliquid\u2019s prices');
{
  const hl = [{ universe: [{ name: 'BTC' }, { name: 'kPEPE' }, { name: 'OLD', isDelisted: true }, { name: 'NEW' }] },
    [{ oraclePx: '100000', markPx: '101000', prevDayPx: '100000' }, { oraclePx: '0.01', markPx: '0.01', prevDayPx: '0.02' }, { oraclePx: '1', markPx: '1', prevDayPx: '1' }, { oraclePx: '5', markPx: '5' }]];
  const p = hlPrices(hl);
  ok(near(p.get('BTC').h24, 1), 'the day\u2019s move from the mark');
  ok(near(p.get('PEPE').px, 0.00001), 'kPEPE is priced per thousand');
  ok(!p.has('OLD') && p.get('NEW').h24 === null, 'delisted is skipped; no previous day is null');
  const btc = { id: 'cg:btc-bitcoin', sym: 'BTC', name: 'Bitcoin', px: 90000, mc: 1.8e12 };
  const r = coinRow(btc, p.get('BTC'), NOW);
  ok(near(r.mcap, 2e12) && r.pc.h1 === null && r.pc.d7 === null && r.vol === 0, 'cap from the price ratio; no 1h, 7d or volume claimed');
  ok(coinRow({ ...btc, px: 1 }, p.get('BTC'), NOW) === null, 'the same letters at another price is another coin');
  ok(coinRow({ ...btc, sym: 'USDT' }, { px: 1, h24: 0 }, NOW) === null, 'a stablecoin is not read off a perp');
  const got = await hyperliquidCoins([btc, { ...btc, id: 'cg:x', sym: 'XYZ' }], { fetcher: async () => res(hl), now: NOW });
  ok(got.length === 1, 'a coin it does not list is left out');
  const two = await hyperliquidCoins([{ ...btc, id: 'cg:other', px: 40000 }, btc], { fetcher: async () => res(hl), now: NOW });
  ok(two.length === 1 && two[0].id === btc.id, 'two coins with one ticker: the one whose price fits');
  const alike = await hyperliquidCoins([{ ...btc, id: 'cg:copy', px: 99999, mc: 1e9 }, { ...btc, px: 99000 }], { fetcher: async () => res(hl), now: NOW });
  ok(alike.length === 1 && alike[0].id === btc.id, 'priced alike: the larger one');
}

console.log('\nwhich source answers');
{
  const run = async (snap, pick, { mainOk = false, backupOk = true } = {}) => {
    _resetSwitches();
    const s = kv({ ...(snap ? { 'snap:stocks': snap } : {}), ...(pick ? { [SWITCH_KEY]: { stocks: pick } } : {}) });
    let via = null, asked = [];
    const err = await throws(async () => withBackup({ store: s, feed: 'stocks', snap: 'stocks', wait: 30 * 60_000, via: v => { via = v; },
      main: async () => { asked.push('main'); if (!mainOk) throw new Error('429 yahoo'); return [1]; },
      backup: async () => { asked.push('backup'); if (!backupOk) throw new Error('520 nasdaq'); return [2]; } }));
    return { via, err, asked: asked.join() };
  };
  const old = { ts: Date.now() - 96 * H, tokens: [{}] }, fresh = { ts: Date.now() - 10 * 60_000, tokens: [{}] };
  let r = await run(old, null, { mainOk: true });
  ok(r.via === '' && r.asked === 'main', 'auto: the main source while it answers');
  r = await run(old); ok(r.via === 'nasdaq' && r.asked === 'main,backup', 'auto: the backup when it refuses and the last copy is old');
  r = await run(fresh); ok(/429/.test(r.err) && r.asked === 'main', 'auto: a copy ten minutes old is worth more than a smaller list');
  r = await run({ ...fresh, upstream: 'nasdaq' }); ok(/429/.test(r.err), 'a copy the backup built is shared for its quarter hour');
  r = await run({ ...fresh, ts: Date.now() - 16 * 60_000, upstream: 'nasdaq' }); ok(r.via === 'nasdaq', 'and then built again');
  r = await run(null, 'nasdaq', { mainOk: true }); ok(r.asked === 'backup', 'pinned to the backup: the main source is not asked');
  r = await run(old, 'yahoo'); ok(/429/.test(r.err) && r.asked === 'main', 'pinned to the main source: no backup');
  r = await run(old, null, { backupOk: false }); ok(/520/.test(r.err) && /429/.test(r.err), 'both refusing: the error names both');
}

console.log('\nthe switch');
{
  ok(JSON.stringify(cleanSwitches({ stocks: 'evil', crypto: 'hyperliquid' })) === '{"stocks":"auto","crypto":"hyperliquid","calendar":"auto"}', 'only a known source is kept');
  _resetSwitches();
  const s = kv();
  await setSwitch(s, 'crypto', 'hyperliquid');
  ok((await loadSwitches(s)).crypto === 'hyperliquid', 'set and read back');
  ok(/not a source/.test(await throws(() => setSwitch(s, 'crypto', 'yahoo'))) && /no such/.test(await throws(() => setSwitch(s, 'x', 'auto'))), 'anything else is refused');
  _resetSwitches();
  ok(await flippedAt(s, 'majors') >= NOW && await flippedAt(s, 'compute') >= NOW && await flippedAt(s, 'stocks') === 0 && await flippedAt(s, 'base') === 0, 'every tab a switch feeds knows when it was flipped, the others do not move');
  _resetSwitches();
  ok((await loadSwitches({ get: async () => { throw new Error('kv'); } })).stocks === 'auto', 'KV out of reach: auto');
  _resetGates();
  let n = 0; const no = async () => { n++; throw new Error('402'); };
  await throws(() => gated('p', 60_000, no)); await throws(() => gated('p', 60_000, no));
  ok(n === 1 && gatePaused('p') && !gatePaused('p', Date.now() + 61_000), 'one refusal pauses an upstream for its minute');
}

console.log('\nthe agencies\u2019 schedules');
{
  const row = (d, t, n) => `<tr class="release-list-even-row"><td class="date-cell"><p>${d}</p></td>\n<td class="time-cell"><p>${t}</p></td>\n<td class="desc-cell"><p><strong>${n}</strong> for December 2026</p></td></tr>`;
  const PAGE = '<li><a href="/cpi/">Consumer Price Index</a></li>' + row('Friday, January 01, 2027', '&nbsp;', 'New Year\'s Day') + row('Friday, January 08, 2027', '08:30 AM', 'Employment Situation') + row('Wednesday, January 06, 2027', '10:00 AM', 'State Job Openings and Labor Turnover') + row('Wednesday, January 13, 2027', '08:30 AM', 'Consumer Price Index');
  const BEA = { 'Gross Domestic Product': { release_dates: ['2027-01-28T13:30:00+00:00', '2027-01-28T13:30:00+00:00'] }, 'GDP by County': { release_dates: ['2027-01-29T13:30:00+00:00'] } };
  const CEN = '<tr><td><a href="x">Advance Monthly Sales for Retail and Food Services</a></td><td sorttable_customkey="202701150830">January 15</td></tr><tr><td><a href="x">Quarterly Services</a></td><td sorttable_customkey="202701150830">x</td></tr>';
  const b = parseBls(PAGE);
  ok(b.length === 2 && b[1].n === 'CPI' && b[1].t === Date.parse('2027-01-13T13:30:00Z'), 'BLS: headline releases only, New York time made UTC');
  ok(!b.some(e => e.d === '2027-01-01'), 'a holiday row lends its date to nothing');
  ok(b.every(e => e.a === null && e.f === null && e.p === null), 'no figure is claimed');
  const g = parseBea(BEA);
  ok(g.length === 1 && g[0].d === '2027-01-28' && g[0].tm === '08:30', 'BEA: one GDP, at 8:30 New York');
  const c = parseCensus(CEN);
  ok(c.length === 1 && c[0].n === 'Retail Sales' && c[0].t === Date.parse('2027-01-15T13:30:00Z'), 'Census: retail sales, not the services survey');
  const net = (down = []) => async url => {
    const h = new URL(url).hostname;
    if (down.some(d => h.includes(d))) return res('x', 520);
    return h.includes('bls') ? res(PAGE) : h.includes('bea') ? res(BEA) : h.includes('census') ? res(CEN) : res('x', 520);
  };
  const yrs = [];
  await officialReleases(async u => { yrs.push(String(u)); return net()(u); }, [2026, 2027]);
  ok(yrs.filter(u => u.includes('bls')).join() === 'https://www.bls.gov/schedule/2026/home.htm,https://www.bls.gov/schedule/2027/home.htm', 'both years are read when the weeks ahead cross into January');
  const o = await officialReleases(net(['bea']));
  ok(o.events.length === 3 && o.failed.join() === 'BEA', 'one agency down leaves the others and is named');
  ok(/no agency/.test(await throws(() => officialReleases(net(['bls', 'bea', 'census'])))), 'all three down throws');

  _resetCalendar(); _resetGates();
  const T = Date.parse('2027-01-10T15:00:00Z');
  let nasdaq = 0;
  const counted = down => { const f = net(down); return async url => { if (String(url).includes('nasdaq')) nasdaq++; return f(url); }; };
  let d = await calendarData({ now: T, fetcher: counted([]) });
  ok(d.via === 'official' && d.events.some(e => e.n === 'CPI') && !d.errors.economic && /5 of 5/.test(d.errors.earnings), 'Nasdaq refusing: the agencies\u2019 week, and earnings say they are missing');
  ok(nasdaq <= 8, 'three refusals in a row stop the asking (' + nasdaq + ' of 14 requests made)');
  _resetCalendar(); nasdaq = 0;
  d = await calendarData({ now: T, fetcher: counted([]), pick: 'official' });
  ok(nasdaq === 0 && d.via === 'official', 'switched to the agencies: Nasdaq is not asked');
  _resetCalendar();
  d = await calendarData({ now: T, fetcher: counted([]), pick: 'nasdaq' });
  ok(!d.via && !d.events.length && d.errors.economic, 'pinned to Nasdaq: its failure is shown as one');
  _resetCalendar(); _resetGates();
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
