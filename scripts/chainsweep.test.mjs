/* ==========================================================================
   Pricing Base and Robinhood Chain a slice at a time.

       node scripts/chainsweep.test.mjs

   Until 2026-12-21 the Base sweep refreshed the same 180 tokens for ever and
   Robinhood priced nine hundred addresses in one build that was thrown away
   whenever DexScreener refused half of it.
   ========================================================================== */

import { pickDue, sweepTick, freshRecs, recsFromSnap, tooSoon, BATCH, BATCHES_PER_TICK, MAP_ROWS } from '../src/chainsweep.mjs';
import { widen, discover, KEY } from '../src/rhchain.mjs';
import { sweep } from '../src/basechain.mjs';

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n); } };
const addr = i => '0x' + i.toString(16).padStart(40, '0');
const NOW = 1_800_000_000_000, MIN = 60_000;
const rec = (mcap, at, x = {}) => ({ sym: 'S' + mcap, name: 'n', mcap, at, pc: {}, ...x });
const kv = init => ({ m: new Map(Object.entries(init)), puts: 0, async get(k) { return this.m.get(k) ?? null; }, async put(k, v) { this.puts++; this.m.set(k, JSON.parse(JSON.stringify(v))); } });
/* a DexScreener that knows `has(address)` and refuses `deny(call)` */
const dex = ({ has = () => true, deny = () => false, log = [] } = {}) => async url => {
  const list = String(url).split('/').pop().split(',');
  log.push(list);
  if (deny(log.length)) return new Response('no', { status: 429 });
  return new Response(JSON.stringify(list.filter(has).flatMap(a => [
    { baseToken: { address: a, symbol: 'T', name: 'T' }, marketCap: 5, liquidity: { usd: 1 }, priceChange: { h24: 1 } },
    { baseToken: { address: a, symbol: 'T', name: 'T' }, marketCap: 777, liquidity: { usd: 9 }, priceChange: { h24: 1 } }])));
};

console.log('\nwhat is asked');
{
  const live = {};
  for (let i = 0; i < 682; i++) live[addr(i)] = rec(682 - i, NOW - 20 * MIN);
  const seen = new Map();
  let now = NOW;
  for (let tick = 0; tick < 24; tick++, now += 5 * MIN) {
    for (const a of pickDue({ live, all: [] }, now).due) { live[a].at = now; seen.set(a, (seen.get(a) || 0) + 1); }
  }
  ok(seen.size === 682, 'two hours of ticks reach every live token (the old slice reached 180)');
  const ages = Object.keys(live).slice(0, MAP_ROWS).map(a => now - live[a].at);
  ok(Math.max(...ages) <= 25 * MIN, 'nothing on the map is older than 25 minutes (' + Math.max(...ages) / MIN + ')');
}
{
  const live = {}, all = [];
  for (let i = 0; i < 300; i++) live[addr(i)] = rec(300 - i, NOW - 60 * MIN);
  for (let i = 0; i < 1000; i++) all.push(addr(i));
  const { due, cursor } = pickDue({ live, all, cursor: 0 }, NOW);
  const max = BATCH * BATCHES_PER_TICK;
  ok(due.length === max, 'a tick asks its full allowance');
  ok(due.filter(a => !live[a]).length === max / 4, 'a quarter goes to addresses never priced');
  ok(cursor === 345, 'and the cursor moves past exactly those');
  ok(pickDue({ live: {}, all, cursor: 995 }, NOW, 10).cursor === 5, 'the cursor wraps');
  const seeds = [addr(5000)];
  ok(pickDue({ live, all, seeds }, NOW).due[0] === seeds[0], 'a pinned token goes first');
  const dead = Object.fromEntries(all.slice(300).map(a => [a, NOW - MIN]));
  ok(pickDue({ live, dead, all }, NOW).due.every(a => live[a]), 'no pool an hour ago is not asked again yet');
}

console.log('\nwhat an answer changes');
{
  const c = { live: { [addr(1)]: rec(10, NOW - 60 * MIN), [addr(2)]: rec(9, NOW - 60 * MIN), [addr(3)]: rec(8, NOW - 30 * 60 * MIN) }, dead: {}, cursor: 0 };
  const r = await sweepTick('base', c, [addr(4), addr(5)], { now: NOW, fetcher: dex({ has: a => a === addr(1) || a === addr(4) }) });
  ok(c.live[addr(1)].mcap === 777 && c.live[addr(1)].at === NOW, 'priced, by the deepest pool');
  ok(c.live[addr(4)] && r.added === 1, 'a new token joins');
  ok(c.dead[addr(5)] === NOW, 'one with no pool is remembered as such');
  ok(c.live[addr(2)].mcap === 9 && c.live[addr(2)].at === NOW - 60 * MIN, 'no pool today keeps the old price at its old age');
  ok(!c.live[addr(3)] && c.dead[addr(3)], 'and after a day it is gone');
}
{
  const live = {}; for (let i = 0; i < 400; i++) live[addr(i)] = rec(400 - i, NOW - 60 * MIN);
  const before = JSON.stringify(live), log = [];
  const r = await sweepTick('base', { live, dead: {}, cursor: 0 }, [], { now: NOW, fetcher: dex({ deny: () => true, log }) });
  ok(JSON.stringify(live) === before && r.changed === false && /429/.test(r.why), 'refused: nothing is lost, nothing is written');
  ok(log.length === 3 && r.failed === 6, 'and it stops after the first three refusals');
}
ok(freshRecs({ a: rec(5, NOW - 25 * 60 * MIN), b: rec(5, NOW) }, NOW).length === 1, 'a price a day old is not drawn');
ok(tooSoon(NOW - MIN, NOW) && !tooSoon(NOW - 5 * MIN, NOW), 'a second call within two minutes does nothing');

console.log('\nBase');
{
  const s = kv({ baseuni: { at: Date.now(), addrs: [addr(1), addr(2)], logos: {} } });
  const r = await sweep(s, { fetcher: dex() });
  ok(r.priced === 2 && s.puts === 1, 'one tick, one write');
  ok((await sweep(s, { fetcher: dex() })).skipped && s.puts === 1, 'called again at once: no write');
}

console.log('\nRobinhood Chain');
{
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [{ type: 'token', address_hash: addr(9999), address: addr(9999), symbol: 'NEW' }], next_page_params: null }));
  const reg = { addrs: Array.from({ length: 900 }, (_, i) => addr(i)), syms: [], seeds: [addr(0)], term: 0, cursor: null, live: {}, dead: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [addr(i), Date.now()])) };
  const f = await widen(reg);
  ok(reg.addrs.length <= 801 + f.added && reg.addrs.includes(addr(0)) && !reg.addrs.includes(addr(1)), 'a full registry gives up addresses with no pool, never a pinned one');
  ok(f.added >= 1, 'so discovery moves again (it had stopped at 900)');
  const s = kv({ [KEY]: { addrs: [addr(1), addr(2)], syms: ['A'], seeds: [], term: 0 },
    'snap:robinhood': { ts: Date.now() - 17 * 60 * MIN, tokens: [{ addr: addr(1), sym: 'ONE', name: 'One', mcap: 50, img: '/api/img?u=https%3A%2F%2Fx.io%2Fa.png&s=1', pc: { h24: 3 } }] } });
  const d = await discover(s, { fetcher: dex({ deny: () => true }) });
  const saved = s.m.get(KEY);
  ok(saved.live[addr(1)].sym === 'ONE' && saved.live[addr(1)].img === 'https://x.io/a.png' && s.puts === 1, 'the first sweep starts from the map\u2019s last copy, even refused, in one write');
  ok(d.sweep.failed > 0 && (await discover(s)).skipped, 'it says what failed, and does not run twice in a row');
  globalThis.fetch = real;
}
ok(Object.keys(recsFromSnap({ ts: 1, tokens: [{ addr: 'nope', mcap: 1 }] })).length === 0, 'only real contracts come out of a snapshot');

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
