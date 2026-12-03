/* ETF flows (src/etfflows.mjs) against a fake SoSoValue: the order a cold
   start reads in, the T+1 row that is not a zero, a missing fund that is a
   dash, a bad key that stops the tick, and the view's sums. */
import { sweep, dueJobs, etfView, etfTick, emptyState, streak, PER_TICK, EVERY } from '../src/etfflows.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

const LISTS = {
  BTC: [{ ticker: 'IBIT', name: 'iShares Bitcoin Trust', exchange: 'NASDAQ' }, { ticker: 'FBTC', name: 'Fidelity Wise Origin', exchange: 'CBOE' },
    { ticker: '<b>', name: 'bad', exchange: 'X' }],
  ETH: [{ ticker: 'ETHA', name: 'iShares Ethereum Trust', exchange: 'NASDAQ' }],
};
const SUM = {
  BTC: [
    { date: '2026-12-02', total_net_inflow: 250e6, total_net_assets: 100e9, total_value_traded: 3e9, cum_net_inflow: 60e9 },
    { date: '2026-12-01', total_net_inflow: 100e6, total_net_assets: 99e9, total_value_traded: 2e9, cum_net_inflow: 59.75e9 },
    { date: '2026-11-28', total_net_inflow: 0, total_net_assets: 98e9, total_value_traded: 1e9, cum_net_inflow: 59.65e9 },
    { date: '2026-11-27', total_net_inflow: -40e6, total_net_assets: 98e9, total_value_traded: 1e9, cum_net_inflow: 59.65e9 },
  ],
  ETH: [],
};
const HIST = {
  /* the newest row is still settling: flows null, turnover filled */
  IBIT: [{ date: '2026-12-03', net_inflow: null, value_traded: 9e8, volume: '9e8' },
    { date: '2026-12-02', net_inflow: 200e6, net_assets: 70e9, cum_inflow: 50e9, prem_dsc: 0.001 },
    { date: '2026-12-01', net_inflow: 120e6, net_assets: 69e9, cum_inflow: 49.8e9 },
    { date: '2026-11-27', net_inflow: -10e6, net_assets: 68e9, cum_inflow: 49.7e9 }],
  /* FBTC did not report 12-01 */
  FBTC: [{ date: '2026-12-02', net_inflow: 50e6, net_assets: 20e9, cum_inflow: 12e9 },
    { date: '2026-11-27', net_inflow: -30e6, net_assets: 19e9, cum_inflow: 11.9e9 }],
  ETHA: [{ date: '2026-12-02', net_inflow: -5e6, net_assets: 10e9, cum_inflow: 4e9 },
    { date: '2026-12-01', net_inflow: -7e6, net_assets: 10e9, cum_inflow: 4e9 }],
};

let calls = [], badKey = false;
const fake = async (url, init) => {
  calls.push(url);
  const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
  if (badKey || init.headers['x-soso-api-key'] !== 'k') return reply({ code: 400101, message: 'API Key is invalid or does not exist' }, 401);
  const u = new URL(url);
  const sym = u.searchParams.get('symbol');
  if (u.pathname.endsWith('/etfs')) {
    return LISTS[sym] ? reply({ code: 0, message: 'success', data: LISTS[sym] })
      : reply({ code: 400001, message: 'Unsupported ETF category' }, 400);
  }
  if (u.pathname.endsWith('/summary-history')) return reply({ code: 0, data: SUM[sym] || [] });
  const m = u.pathname.match(/\/etfs\/([^/]+)\/history$/);
  if (m) return reply({ code: 0, data: HIST[decodeURIComponent(m[1])] || [] });
  return reply({ code: 404 }, 404);
};

const env = { SOSO_API_KEY: 'k' };
ok(etfView(null, {}).off === true, 'no key: the view is off');
ok((await etfTick({ get: async () => null, put: async () => {} }, {})).off, 'no key: the tick reads nothing');

/* cold start: lists in asset order, then Bitcoin's totals and funds */
let st = emptyState(), now = Date.UTC(2026, 11, 3, 15);
let r = await sweep(st, 'k', { f: fake, now });
ok(r.read === PER_TICK && calls.length === PER_TICK, 'a tick reads at most PER_TICK (' + calls.length + ')');
ok(calls[0].includes('symbol=BTC') && calls[1].includes('symbol=ETH'), 'Bitcoin’s list first, then Ether’s');
ok(st.assets.BTC.tickers.join() === 'IBIT,FBTC', 'a ticker that is not a ticker is dropped (' + st.assets.BTC.tickers + ')');
ok(st.assets.XRP && st.assets.XRP.none, 'an asset with no US listing is marked none, not an error');
calls = [];
r = await sweep(r.st, 'k', { f: fake, now: now + 1000 });
ok(calls.some(c => c.includes('summary-history?symbol=BTC')) && calls.some(c => c.includes('/IBIT/history')), 'tick two fills Bitcoin');
for (let i = 0; i < 4; i++) r = await sweep(r.st, 'k', { f: fake, now: now + 2000 + i });
ok(dueJobs(r.st, now + 10_000).length === 0, 'once warm, nothing is due');
ok(dueJobs(r.st, now + EVERY.sum + 10_000).some(j => j.kind === 'sum'), 'the totals come due again after an hour');

const v = etfView(r.st, env);
const btc = v.assets.find(a => a.sym === 'BTC'), eth = v.assets.find(a => a.sym === 'ETH');
ok(btc.date === '2026-12-02', 'the latest day is the last settled one, not the T+1 row (' + btc.date + ')');
ok(btc.flow === 250e6, 'the day’s total is SoSoValue’s aggregate');
ok(btc.d7 === 250e6 + 100e6 + 0 - 40e6, 'seven days sums every session in them (' + btc.d7 + ')');
ok(btc.streak.dir === 1 && btc.streak.n === 2, 'two days of inflows');
const ibit = btc.funds.find(f => f.t === 'IBIT'), fbtc = btc.funds.find(f => f.t === 'FBTC');
ok(btc.funds[0].t === 'IBIT', 'funds ranked by assets');
ok(Math.abs(ibit.share - 0.7) < 1e-9, 'share is of the asset’s total net assets');
const d1 = btc.days.find(d => d.d === '2026-12-01');
ok(d1.cells[btc.tickers.indexOf('FBTC')] === null, 'a fund that did not report a day is null, not 0');
ok(d1.cells[btc.tickers.indexOf('IBIT')] === 120e6, 'a reported day is its figure');
ok(fbtc.flow === 50e6 && fbtc.d7 === 20e6, 'a fund’s 7 days (' + fbtc.d7 + ')');
ok(eth && eth.flow === -12e6 - 0 + 7e6 - 7e6 + 0 || (eth.flow === -5e6 && eth.days[0].partial !== true), 'no aggregate: the funds’ sum stands in');
ok(eth.days.find(d => d.d === '2026-12-01').total === -7e6, 'Ether’s 1 Dec from its only fund');
ok(streak([{ flow: -1 }, { flow: 0 }, { flow: -2 }, { flow: 3 }]).n === 2, 'a zero neither extends nor breaks a run');

/* a bad key stops the tick at the first refusal */
badKey = true; calls = [];
const cold = await sweep(emptyState(), 'k', { f: fake, now });
ok(calls.length === 1 && /400101/.test(cold.st.lastError), 'a refused key stops the tick after one call');
badKey = false;

/* the store round trip */
const mem = new Map();
const store = { get: async k => mem.get(k), put: async (k, val) => { mem.set(k, JSON.parse(JSON.stringify(val))); } };
const t1 = await etfTick(store, env, { f: fake, now });
ok(t1.ok && t1.changed && mem.has('etf'), 'the tick writes its state when it read something');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
