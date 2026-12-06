/* Perps (src/perps.mjs): Hyperliquid's market data shaped into map rows.
   Open interest in dollars is the size, the 24h move is the only window,
   funding is hourly and its year figure is that rate × 8,760, and the stock
   market failing never takes the crypto one with it. */
import { perpRows, perpTokens, perpTotals, MIN_OI_USD, HL_INFO } from '../src/perps.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));

const ctx = (o) => ({ funding: '0.0000125', openInterest: '1000', prevDayPx: '100', markPx: '110', oraclePx: '110.5',
  premium: '-0.0005', dayNtlVlm: '5000000', ...o });
const MAIN = [
  { universe: [
    { name: 'BTC', maxLeverage: 40 },
    { name: 'OLD', maxLeverage: 3, isDelisted: true },
    { name: 'DUST', maxLeverage: 3 },
    { name: 'kPEPE', maxLeverage: 10 },
    { name: 'NEW', maxLeverage: 5 },
    { name: '<img>', maxLeverage: 5 },
  ] },
  [
    ctx({ openInterest: '30000', markPx: '100000', prevDayPx: '90000' }),
    ctx({ openInterest: '1e9' }),
    ctx({ openInterest: '10', markPx: '1' }),
    ctx({ openInterest: '5e9', markPx: '0.01', prevDayPx: '0.01', funding: '-0.00002' }),
    ctx({ openInterest: '1e5', markPx: '10', prevDayPx: '0', funding: null }),
    ctx({ openInterest: '1e9' }),
  ],
];
const XYZ = [
  { universe: [{ name: 'xyz:NVDA', maxLeverage: 10 }, { name: 'xyz:GOLD', maxLeverage: 20 }, { name: 'xyz:SKHX', maxLeverage: 10 }] },
  [ctx({ openInterest: '2e6', markPx: '150', prevDayPx: '150' }), ctx({ openInterest: '1000', markPx: '4000' }), ctx({ openInterest: '1e6', markPx: '500' })],
];

console.log('perpRows');
const rows = perpRows(MAIN, '');
const by = Object.fromEntries(rows.map(r => [r.sym, r]));
ok(!by.OLD, 'a delisted market is skipped');
ok(!by.DUST, `under $${MIN_OI_USD.toLocaleString()} of open interest is skipped`);
ok(!rows.some(r => /</.test(r.sym)), 'a name that is not a ticker is skipped');
ok(by.BTC && by.BTC.mcap === 30000 * 100000, 'size is open interest in dollars: contracts × mark');
ok(by.BTC && near(by.BTC.pc.h24, (100000 / 90000 - 1) * 100), '24h move is the mark against prevDayPx');
ok(by.BTC && by.BTC.pc.h1 === null && by.BTC.pc.d7 === null && by.BTC.pc.m5 === null, 'every other window is null, never zero');
ok(by.BTC && near(by.BTC.perp.fundingApr, 0.0000125 * 24 * 365 * 100), 'funding a year is the hourly rate × 8,760, in percent');
ok(by.BTC && near(by.BTC.perp.premium, -0.05), 'premium is a percent');
ok(by.BTC && by.BTC.perp.lev === 40 && by.BTC.grp === 'crypto' && by.BTC.id === 'hl:BTC', 'leverage, group and id');
ok(by.BTC && /coincap.*btc@2x/.test(by.BTC.rawImg), 'a crypto perp borrows its coin’s logo');
ok(by.kPEPE && by.kPEPE.perp.kilo && /pepe@2x/.test(by.kPEPE.rawImg) && by.kPEPE.name === 'PEPE perp', 'kPEPE: priced per thousand, the coin’s logo and name');
ok(by.kPEPE && by.kPEPE.perp.funding < 0 && by.kPEPE.perp.fundingApr < 0, 'negative funding stays negative');
ok(by.NEW && by.NEW.pc.h24 === null, 'no previous price: the 24h move is null');
ok(by.NEW && by.NEW.perp.funding === null && by.NEW.perp.fundingApr === null, 'no funding given: null, not zero');
const xr = perpRows(XYZ, 'xyz');
const xb = Object.fromEntries(xr.map(r => [r.sym, r]));
ok(xb.NVDA && xb.NVDA.grp === 'tradfi' && xb.NVDA.id === 'hl:xyz:NVDA', 'the XYZ market: prefix off the ticker, kept in the id, group tradfi');
ok(xb.NVDA && /financialmodelingprep.*NVDA\.png/.test(xb.NVDA.rawImg), 'a company takes its stock logo');
ok(xb.NVDA && xb.NVDA.pc.h24 === 0, 'a measured flat day is 0, not null');
ok(xb.GOLD && xb.GOLD.rawImg === '' && xb.GOLD.name === 'Gold perp', 'gold is a commodity: named, and no company logo borrowed');
ok(xb.SKHX && xb.SKHX.rawImg === '' && xb.SKHX.name === 'SK hynix perp', 'a ticker with no US logo asks for none');
ok(perpRows(null).length === 0 && perpRows([{}]).length === 0, 'a malformed answer is no rows');

console.log('perpTokens');
const calls = [];
const fake = (fail) => async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push({ url, body });
  if (fail === (body.dex || 'main')) return new Response('no', { status: 500 });
  return new Response(JSON.stringify(body.dex === 'xyz' ? XYZ : MAIN), { status: 200 });
};
const all = await perpTokens(fake(''));
ok(calls.length === 2 && calls.every(c => c.url === HL_INFO && c.body.type === 'metaAndAssetCtxs'), 'two reads, metaAndAssetCtxs');
ok(calls.some(c => c.body.dex === 'xyz'), 'the second read asks for the XYZ market');
ok(all.some(r => r.grp === 'tradfi') && all.some(r => r.grp === 'crypto'), 'both markets on one map');
ok(all.every((r, i) => i === 0 || all[i - 1].mcap >= r.mcap), 'largest open interest first');
const noX = await perpTokens(fake('xyz'));
ok(noX.length > 0 && noX.every(r => r.grp === 'crypto'), 'the stock market failing leaves the crypto one');
let threw = false;
try { await perpTokens(fake('main')); } catch { threw = true; }
ok(threw, 'the crypto market failing fails the build, so the last whole map stays');

console.log('perpTotals');
const t = perpTotals(all);
ok(t.n === all.length && near(t.oi, all.reduce((a, r) => a + r.perp.oi, 0)), 'open interest summed');
ok(t.longsPay >= 1 && t.shortsPay === 1, 'which side pays, counted');

console.log(`\n  ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
