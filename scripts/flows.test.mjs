/* Launchpads, chains and prediction markets: the week and month moves are
   period against period, never DefiLlama's one-day-against-one-day change_7d. */
import { refreshFlows, padsFrom, chainsFrom, predictionFrom, chainVolumes, chainMove, readChainMoves, CHAIN_PER_TICK } from '../src/flows.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

const pump = {
  name: 'pump.fun', slug: 'pump.fun', category: 'Launchpad', chains: ['Solana'],
  total24h: 1719235, total7d: 9409551, total14dto7d: 8630372, total30d: 44925631, total60dto30d: 62426395,
  totalAllTime: 1337333661, change_1d: 22.73, change_7d: 32.77, change_1m: -22.2,
  change_7dover7d: 9.03, change_30dover30d: -28.03,
};
const noOver = { ...pump, name: 'Flap', slug: 'flap', change_7dover7d: undefined, change_30dover30d: null };
const dust = { ...pump, name: 'Dust', slug: 'dust', total24h: 7 };
const dexs = { protocols: [{ slug: 'pump.fun', total24h: 127788157, category: 'Launchpad' }] };

const pads = padsFrom({ protocols: [pump, noOver, dust] }, dexs);
const p = pads.find(r => r.sym === 'pump.fun'), f = pads.find(r => r.sym === 'Flap');
ok(p.change7d === 9.03, 'week is the last 7 days against the 7 before, not one day against one day (' + p.change7d + ')');
ok(p.change30d === -28.03, 'month is the last 30 days against the 30 before');
ok(Math.abs(f.change7d - 9.03) < 0.01, 'missing change_7dover7d is computed from total7d / total14dto7d');
ok(Math.abs(f.change30d - -28.03) < 0.01, 'missing change_30dover30d is computed from the two 30-day totals');
ok(p.traded24h === 127788157 && f.traded24h === null, 'volume traded joins by slug; absent is null');
ok(p.fees30d === 44925631 && p.feesAll === 1337333661, '30d and all-time fees carried');
ok(!pads.some(r => r.sym === 'Dust'), 'under $1,000 a day is not on the map');
ok(padsFrom({ protocols: [{ ...pump, total7d: 0, total14dto7d: 0, change_7dover7d: null }] }, null)[0].change7d === null,
  'no week reported and no totals is null, not zero');

/* chains: the move is the chain's own page, never the venues' global change */
const smardex = { name: 'SMARDEX', slug: 'smardex', category: 'Dexs', change_1d: 61416.97,
  breakdown24h: { ethereum: { SMARDEX: 2289310 } } };
const uni = { name: 'Uniswap', slug: 'uni', category: 'Dexs', change_1d: 64.98,
  breakdown24h: { ethereum: { Uniswap: 1000e6 }, solana: { Uniswap: 5 } } };
const kalshi = { name: 'Kalshi', slug: 'kalshi', category: 'Prediction Market', change_1d: -8,
  breakdown24h: { off_chain: { Kalshi: 595e6 } } };
const D = { protocols: [smardex, uni, kalshi] };
ok(!chainVolumes(D).some(([c]) => c === 'off_chain'), 'off_chain is not a chain');
let ch = chainsFrom(D);
ok(ch[0].sym === 'Ethereum' && ch[0].change === null && ch[0].change7d === null,
  'a chain whose own page was not read is grey, not a mix of its venues (' + ch[0].change + ')');
const ethPage = { total24h: 3863804325, change_1d: 1.59, total7d: 13147831124, total14dto7d: 9191674205, change_7dover7d: 43.04 };
const m = chainMove(ethPage, 1000);
ok(m.d1 === 1.59 && m.d7 === 43.04 && m.v === 3863804325, 'chain page: its day, its week over week, its volume');
ch = chainsFrom(D, { ethereum: { ...m, at: Date.now() } });
ok(ch[0].change === 1.59 && ch[0].vol === 3863804325 && ch[0].change30d === null,
  'a read chain takes its own move and volume, and no month');
ch = chainsFrom(D, { ethereum: { ...m, at: Date.now() - 7 * 3600e3 } });
ok(ch[0].change === null, 'a reading older than six hours is not used');

const asked = [];
const fake = async url => { asked.push(url); if (/solana/.test(url)) throw new Error('down'); return ethPage; };
const ranked = [['ethereum', 9], ['solana', 8], ['base', 7], ['bsc', 6], ['tron', 5], ['avax', 4], ['near', 3]];
const r1 = await readChainMoves(ranked, { solana: { d1: 3, d7: 4, v: 1, at: Date.now() - 3 * 3600e3 } }, fake);
ok(asked.length === CHAIN_PER_TICK, 'reads at most ' + CHAIN_PER_TICK + ' chains a refresh (' + asked.length + ')');
ok(r1.moves.solana && r1.moves.solana.d1 === 3, 'a failed read keeps the last reading');
ok(r1.moves.ethereum.d1 === 1.59, 'a read lands');
asked.length = 0;
const r2 = await readChainMoves(ranked, r1.moves, fake);
ok(!asked.some(u => /dexs\/ethereum\?/.test(u)), 'a chain read minutes ago is not read again');

const pm = predictionFrom({ protocols: [{ ...pump, name: 'Kalshi', slug: 'kalshi', category: 'Prediction Market' }] }, null);
ok(pm[0].change7d === 9.03 && pm[0].change30d === -28.03, 'prediction markets: week and month over the period before');

/* a refresh where an upstream failed is not fresh */
{
  const m = new Map(); const store = { get: async k => m.get(k), put: async (k, v) => m.set(k, v) };
  const old = { at: 5, chains: [{ sym: 'Old' }], pads: [], prediction: [], casinos: [], chainMoves: {} };
  m.set('flows', old);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('Too many subrequests'); };
  const r = await refreshFlows(store, true);
  ok(/every upstream failed/.test(r.error) && m.get('flows') === old, 'every upstream failing writes nothing and says why');
  globalThis.fetch = async url => /fees/.test(String(url)) ? { ok: true, status: 200, json: async () => ({ protocols: [pump] }) } : (() => { throw new Error('down'); })();
  const r2 = await refreshFlows(store, true);
  ok(m.get('flows').at === 5 && m.get('flows').chains[0].sym === 'Old' && m.get('flows').pads.length === 1,
    'a partial refresh keeps the old rows and the old time, so the next tick retries (' + JSON.stringify(r2).slice(0, 80) + ')');
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
