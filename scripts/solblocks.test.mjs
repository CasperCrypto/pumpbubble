/* ==========================================================================
   Buys read out of whole blocks (src/solblocks.mjs, and watch() using it).

       node scripts/solblocks.test.mjs

   A small chain with real block shapes, behind an endpoint that answers as
   Chainstack's free plan did on 2026-12-22: balances and blocks yes, a list of
   an address's trades no.
   ========================================================================== */

import { asTx, moves, readBlock, scan, plan, charge, BLOCK_MAX, BLOCK_SPAN, CARRY_SLOTS, SHARE, SAMPLE_BLOCKS, SAMPLE_EVERY, DAY_REQ } from '../src/solblocks.mjs';
import { Endpoints, watch, units, pace, CU, DAY_BLOCK_CU, BLOCK_BEHIND, BLOCK_IDLE, SLIM_EVERY } from '../src/solwatch.mjs';
import { parseBuys } from '../src/solbuy.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}  — got ${a}, want ${b}`); } };
const URL_ = 'https://solana-mainnet.core.chainstack.com/SECRETKEY';
const mint = i => 'M' + i + 'int', vault = i => 'Vau' + i + 't', pool = i => 'Poo' + i + 'l';
const NOW = Date.UTC(2026, 11, 22, 12);

/* one swap as a block holds it: the pool's account and the trader's own */
const swap = (i, sig, tokens, sol = 1, { err = null, lookup = false } = {}) => ({ version: 0,
  transaction: { signatures: [sig], accountKeys: [
    { pubkey: 'Trader' + sig, signer: true, writable: true, source: 'transaction' },
    { pubkey: vault(i), signer: false, writable: true, source: lookup ? 'lookupTable' : 'transaction' },
    { pubkey: 'Own' + sig, signer: false, writable: true, source: 'transaction' }] },
  meta: { err, fee: 5000, status: {}, preBalances: [10e9, 0, 0], postBalances: [10e9 - sol * 1e9 - 5000, 0, 0],
    preTokenBalances: [{ accountIndex: 1, mint: mint(i), owner: pool(i), uiTokenAmount: { amount: '1000000', decimals: 0, uiAmount: 1000000 } }, { accountIndex: 2, mint: mint(i), owner: 'Trader' + sig, uiTokenAmount: { amount: '500', decimals: 0, uiAmount: 500 } }],
    postTokenBalances: [{ accountIndex: 1, mint: mint(i), owner: pool(i), uiTokenAmount: { amount: String(1000000 - tokens), decimals: 0, uiAmount: 1000000 - tokens } }, { accountIndex: 2, mint: mint(i), owner: 'Trader' + sig, uiTokenAmount: { amount: String(500 + tokens), decimals: 0, uiAmount: 500 + tokens } }] } });
const b64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); };
const noWait = async () => {};

console.log('\n  one block');
{
  const t = swap(1, 'a', 40, 2, { lookup: true });
  const buy = parseBuys(asTx(t, { blockTime: 7 }, 99), new Set([mint(1)]));
  is('a buy in it reads as a buy', buy.map(b => [b.buyer, b.sol, b.tokens, b.newHolder, b.sig, b.slot, b.blockTime]), [['Tradera', 2, 40, false, 'a', 99, 7]]);
  is('how much the pool gave', [...moves(t, new Set([vault(1)]))].map(([a, d]) => [a, String(d)]), [[vault(1), '-40']]);
  is('a failed one moved nothing', moves(swap(1, 'a', 40, 1, { err: { x: 1 } }), new Set([vault(1)])).size, 0);
  is('a balance is eight bytes, little end first', [units(b64(1234567890123)), units(''), units(b64(0))].map(String), ['1234567890123', '0', '0']);
  const net = (o, status = 200) => async () => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status });
  const err = async p => { try { await p; return 'answered'; } catch (e) { return [!!e.limited, /SECRETKEY|https?:/.test(e.message)]; } };
  is('a slot nobody made a block in is empty, not an error', await readBlock(URL_, 5, [vault(1)], net({ error: { code: -32007, message: 'Slot 5 was skipped, or missing due to ledger jump to recent snapshot' } })), null);
  is('a refusal for speed says so, and never the link', await err(readBlock(URL_, 5, [vault(1)], net({ error: { code: -32005, message: "You've exceeded the RPS limit available on the current plan. https://x" } }, 429))), [true, false]);
  is('a block cut short is an error, not an empty one', await err(readBlock(URL_, 5, [vault(1)], net('{"result":{"transactions":[{"' + vault(1)))), [false, false]);
  is('a block without our accounts is not even parsed', (await readBlock(URL_, 5, ['Nobody'], net('{"result":{"transactions":[ not json'))).transactions, []);
}

console.log('\n  which blocks');
{
  const m = (i, from, to) => ({ acct: vault(i), mint: mint(i), from, to });
  const slots = p => [...p.jobs.keys()].sort((a, b) => a - b);
  is('those between the two balance reads', slots(plan([m(1, 100, 104)], null, { now: NOW })), [101, 102, 103, 104]);
  const two = plan([m(1, 100, 104), m(2, 102, 104)], null, { now: NOW });
  is('two coins share the ones they share', [slots(two), [...two.jobs.get(104)], [...two.jobs.get(101)]], [[101, 102, 103, 104], [vault(1), vault(2)], [vault(1)]]);
  const long = plan([m(1, 100, 400)], null, { now: NOW });
  is('a long gap: the newest, and what was left is said', [long.jobs.size, slots(long)[0], long.unread], [BLOCK_SPAN, 401 - BLOCK_SPAN, 300 - BLOCK_SPAN]);
  const today = '2026-12-22', heavy = { day: today, n: SHARE + 1, by: { [mint(1)]: SHARE + 1 }, at: {} };
  const hot = plan([m(1, 100, 130), m(2, 126, 130)], heavy, { now: NOW });
  is('past its share a coin is sampled, the others are not', [hot.jobs.size, [...hot.sampled], [...hot.jobs.keys()].filter(s => hot.jobs.get(s).has(vault(1))).length], [4, [vault(1)], SAMPLE_BLOCKS]);
  is('and not again until its turn', [plan([m(1, 130, 160)], hot.state, { now: NOW + 5000 }).jobs.size, plan([m(1, 130, 160)], hot.state, { now: NOW + SAMPLE_EVERY }).jobs.size], [0, SAMPLE_BLOCKS]);
  is('a new day starts even', plan([m(1, 100, 110)], heavy, { now: NOW + 86400_000 }).jobs.size, 10);
  is('ahead of the day\'s pace, only those that had a lot are sampled', [[...plan([m(1, 1, 9), m(2, 1, 9)], { ...heavy, by: { [mint(1)]: SHARE / 4 + 1, [mint(2)]: 50 } }, { now: NOW, slim: true }).sampled]], [[vault(1)]]);
  is('the day spent: everyone', plan([m(1, 1, 9), m(2, 1, 9)], null, { now: NOW, spent: true }).sampled.size, 2);
  is('the cost is split between those that wanted it', charge({ day: today, n: 10, by: { [mint(1)]: 5 }, at: {} }, 8, [mint(1), mint(2)]), { day: today, n: 18, by: { [mint(1)]: 9, [mint(2)]: 4 }, at: {} });
  const cu = n => ({ day: today, n });
  is('how soon the next look is', [pace(cu(0), { blocks: true, quiet: true, now: NOW }), pace(cu(0), { blocks: true, behind: true, now: NOW }), pace(cu(DAY_BLOCK_CU + 1), { blocks: true, behind: true, now: NOW })], [BLOCK_IDLE, BLOCK_BEHIND, SLIM_EVERY]);
  is('a quiet day of looks is under a quarter of the plan', Math.round(86400_000 / BLOCK_IDLE) < DAY_REQ / 4, true);
}

console.log('\n  reading them');
{
  const chain = new Map(); let asked = [], most = 0, now = 0, starts = [];
  const net = async (_, init) => {
    const q = JSON.parse(init.body), slot = q.params[0]; asked.push(slot); starts.push(now);
    if (refuse(slot)) return new Response('{"error":{"message":"Too many requests"}}', { status: 429 });
    return new Response(JSON.stringify({ id: 1, result: { blockTime: slot, transactions: chain.get(slot) || [] } }));
  };
  let refuse = () => false;
  const go = async (from, to, delta, o = {}) => {
    asked = []; starts = [];
    const jobs = new Map(); for (let s = from; s <= to; s++) jobs.set(s, new Set([vault(1)]));
    const left = new Map(delta === null ? [] : [[vault(1), BigInt(delta)]]);
    return scan(URL_, jobs, left, new Map([[vault(1), mint(1)]]), { fetcher: net, wait: async ms => { now += ms; }, clock: () => now, ...o });
  };
  chain.set(118, [swap(1, 'x', 30), swap(2, 'other', 9)]);
  let r = await go(101, 120, -30);
  is('newest first, and no further than the trade that explains the move', [r.hits.map(h => h.tx.transaction.signatures[0]), asked, r.unread], [['x'], [120, 119, 118, 117], 0]);
  chain.set(103, [swap(1, 'y', 12)]);
  r = await go(101, 120, -42);
  is('two trades: both, oldest first', r.hits.map(h => h.tx.transaction.signatures[0]), ['y', 'x']);
  const perSec = starts.reduce((m, t) => (m[Math.floor(t / 1000)] = (m[Math.floor(t / 1000)] || 0) + 1, m), {});
  is('never more than four a second', Math.max(...Object.values(perSec)) <= 4, true);
  now += 5000; await go(101, 120, -42, { used: 3 });
  is('fewer in the first one, when balances were just asked for', starts.filter(t => t === starts[0]).length, 1);
  chain.set(110, [swap(1, 'sell', -500, -1)]);
  r = await go(101, 120, 458);
  is('a sale counts toward the move and is not a buy', [r.hits.length, asked.length], [2, 20]);
  refuse = s => s === 103;
  r = await go(101, 120, 458);
  is('a block that was refused is handed back', [r.hits.map(h => h.slot), [...r.missed.keys()], r.read], [[118], [103], 19]);
  refuse = () => true; let e = null; try { await go(101, 120, 458); } catch (x) { e = x; }
  is('all refused: said at once, not after twenty tries', [!!e, e.limited, asked.length], [true, true, 4]);
}

console.log('\n  the watcher on a link like that');
{
  const w = { slot: 1000, bal: {}, chain: new Map(), calls: [], down: () => false, now: NOW };
  for (let i = 1; i <= 23; i++) w.bal[i] = 1_000_000;
  const plan403 = m => new Response(JSON.stringify({ id: 1, error: { code: -32002, message: 'Archive, Debug and Trace requests are not available on your current plan. Visit https://console.chainstack.com/x to upgrade..' } }), { status: 403 });
  w.fetcher = async (url, init) => {
    const q = JSON.parse(init.body), one = Array.isArray(q) ? q[0] : q; w.calls.push(one.method);
    if (/getSignaturesForAddress|getTokenAccountsByOwner/.test(one.method)) return plan403();
    if (one.method === 'getMultipleAccounts') return new Response(JSON.stringify({ id: 1, result: { context: { slot: w.slot }, value: one.params[0].map(a => ({ data: [b64(w.bal[+a.slice(3, -1)]), 'base64'] })) } }));
    if (one.method === 'getBlock') { const s = one.params[0]; return w.down(s) ? new Response('gateway', { status: 502 }) : new Response(JSON.stringify({ id: 1, result: { blockTime: Math.floor(w.now / 1000), transactions: w.chain.get(s) || [] } })); }
    throw new Error('not expected: ' + one.method);
  };
  const list = Array.from({ length: 23 }, (_, k) => ({ mint: mint(k + 1), pool: pool(k + 1) }));
  let st = { vaults: Object.fromEntries(list.map((t, k) => [t.mint, { a: [vault(k + 1)], at: NOW, pool: t.pool }])) }, disk = null;
  const trade = (i, sig, n, back = 3, sol = 1) => { const s = w.slot - back; w.bal[i] -= n; w.chain.set(s, [...(w.chain.get(s) || []), swap(i, sig, n, sol)]); };
  const poll = async () => {
    w.calls = []; w.now += 6000;
    const eps = new Endpoints([URL_]).load(disk && JSON.parse(JSON.stringify(disk))); eps.wait = noWait;       // asleep in between
    if (!disk) eps.refuse(URL_, 'getSignaturesForAddress');
    const r = await watch(list, JSON.parse(JSON.stringify(st)), eps, { now: w.now, fetcher: w.fetcher });
    st = r.st; disk = eps.dump(); w.r = r; return r.txs.map(t => t.transaction.signatures[0]);
  };
  const n = m => w.calls.filter(c => c === m).length;
  is('the first look only remembers', [await poll(), w.calls], [[], ['getMultipleAccounts']]);
  w.slot += 25; is('a quiet look is one request', [await poll(), w.calls], [[], ['getMultipleAccounts']]);
  w.slot += 25; trade(7, 'one', 40); trade(9, 'two', 5, 20);
  is('two coins traded: both buys, in the order they happened', await poll(), ['two', 'one']);
  is('and a trade list was never asked for', [n('getSignaturesForAddress'), n('getBlock') <= 25], [0, true]);
  w.slot += 25; is('once', [await poll(), n('getBlock')], [[], 0]);
  w.slot += 25; trade(3, 'late', 8, 4); w.down = s => s === w.slot - 4;
  is('its block would not come', [await poll(), st.todo.map(x => x.s)], [[], [w.slot - 4]]);
  w.down = () => false; w.slot += 25;
  is('so it is read on the next look, alone', [await poll(), n('getBlock'), st.todo.length], [['late'], 1, 0]);
  w.slot += 25; trade(3, 'gone', 8, 4); w.down = () => true;
  await poll(); is('no block came at all: a failure, and the move is still open', [!!w.r.failed, w.r.txs.length], [true, 0]);
  w.down = () => false; w.slot += 2;
  is('found when they do', await poll(), ['gone']);
  const was = w.slot; w.slot -= 10; w.bal[3] += 8; const behind = await poll(); w.slot = was + 5; w.bal[3] -= 8;
  is('a node running behind the last one is not news', [behind, n('getBlock'), await poll(), n('getBlock')], [[], 0, [], 0]);
  w.slot += 25; for (let k = 0; k < 15; k++) trade(5, 'b' + k, 2, 1 + (k % 3), k + 1);
  const got = await poll();
  is('a burst: the ten biggest, in order, and the rest counted', [got.length, w.r.skipped, got.includes('b14'), got.includes('b0')], [10, 5, true, false]);
  /* a neighbour's long poll left a gap wider than one poll can read (live, 2026-12-23) */
  w.slot += 70; trade(11, 'far', 6, 55);
  is('further back than one poll reads: not yet, and said', [await poll(), w.r.diag.blocks, w.r.diag.blocksLeft > 0, st.owe[vault(11)]], [[], BLOCK_MAX, true, '-6']);
  w.slot += 5;
  const found = await poll();
  is('the next one carries on from there and finds it', [found, st.todo.length, Object.keys(st.owe).length], [['far'], 0, 0]);
  w.slot += 5; is('once', [await poll(), n('getBlock')], [[], 0]);
  w.slot += 70; trade(12, 'first', 6, 60); await poll();
  w.slot += 10; trade(12, 'second', 4, 2);
  const both = await poll(); w.slot += 5; both.push(...await poll());
  is('a second buy while the first is still owed: both, in two looks', both, ['second', 'first']);
  w.slot += 70; trade(13, 'round', 6, 60); await poll();
  w.slot += 10; w.bal[13] += 6; w.chain.set(w.slot - 2, [swap(13, 'back', -6, -1)]);
  const back = await poll(); w.slot += 5; back.push(...await poll());
  is('sold straight back: the buy is still found', back, ['round']);
  w.slot += 90; trade(14, 'lost', 6, 80); await poll();
  w.slot += CARRY_SLOTS + 50; await poll();
  is('too long ago to be news: let go, and counted', [w.r.txs.length, st.todo.length, w.r.diag.blocksLost > 0], [0, 0, true]);
  is('what it cost is counted, by coin', [st.blk.n > 0, st.blk.by[mint(7)] > 0, st.cu.n % CU.getMultipleAccounts], [true, true, 0]);
  is('the link is in nothing that is stored', /SECRETKEY/.test(JSON.stringify([st, disk])), false);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
