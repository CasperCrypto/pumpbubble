/* ==========================================================================
   Payments read through a list of RPCs.

   2026-12-15: Helius (SOLANA_RPC) ran out of credits, every treasury read
   failed, and scanTreasury() reported "no payments" — a paid $9 Spark never
   activated and nothing said why. This stands a dead first RPC and a working
   second one in front of the real sweep, then kills both and checks the
   failure names itself.

       node scripts/payrpc.test.mjs
   ========================================================================== */

import { createOrder, sweepPayments, addPending, listPending, paymentRpcs,
         payRpcStatus, scanStatus } from '../src/boosts.mjs';

const TREASURY = '6k8T4fXq5vt3asVnywaHgfw4ApRexGHupbUU8e3TsW1C';
const PAYER = '5ve51KvY1jCxzymY3jA6kFyEb1Qymb4r75GXvj7u1tg5';
const DEAD = 'https://mainnet.helius-rpc.test/?api-key=x';
const LIVE = 'https://solana-mainnet.g.alchemy.test/v2/key';

let pass = 0, fail = 0;
const t = (name, cond, d = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${d ? '  — ' + d : ''}`); };

let CHAIN = [];
let liveUp = true;
const calls = { dead: 0, live: 0 };
globalThis.fetch = async (url, opts) => {
  const reply = (result, status = 200) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status });
  if (String(url).startsWith(DEAD)) { calls.dead++; return new Response('{"error":"max usage reached"}', { status: 429 }); }
  if (!String(url).startsWith(LIVE) || !liveUp) { calls.live++; return new Response('nope', { status: 403 }); }
  calls.live++;
  const { method, params } = JSON.parse(opts.body);
  if (method === 'getSignaturesForAddress') {
    return reply(CHAIN.map(x => ({ signature: x.signature, blockTime: x.blockTime, slot: 1, err: null })));
  }
  if (method === 'getTransaction') {
    const x = CHAIN.find(c => c.signature === params[0]);
    if (!x) return reply(null);
    return reply({
      meta: { err: null, preBalances: [1e9, 5e9, 0], postBalances: [1e9 - x.lamports, 5e9 + x.lamports, 0] },
      transaction: { message: { accountKeys: [PAYER, TREASURY, x.reference].map(pubkey => ({ pubkey })) } },
    });
  }
  return reply(null);
};

const mem = new Map();
const store = { available: true, get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } };

console.log('\npayment RPC fallback\n');

const list = paymentRpcs({ SOLANA_RPC: DEAD, ALCHEMY_KEY: 'abcdefgh123' });
t('SOLANA_RPC first, Alchemy next, public last', list[0] === DEAD && /alchemy\.com\/v2\/abcdefgh123$/.test(list[1]) && list.length >= 3, list.join(' | '));
t('no SOLANA_RPC still gives endpoints', paymentRpcs({}).length >= 1);
t('a non-https value is ignored', !paymentRpcs({ SOLANA_RPC: 'javascript:x' }).some(u => /^javascript/.test(u)));

const order = await createOrder({ mint: '2chUTMXArsXuAZTGoxRZGjgHeFDtUBLmnSEVVUHLYQkq', sym: 'G20',
  tierId: 'spark', solPrice: 55.935, treasury: TREASURY });
await addPending(store, order);
CHAIN = [{ signature: 'sigG20paid', lamports: order.lamports, blockTime: Math.floor(Date.now() / 1000), reference: order.reference }];

const got = await sweepPayments(store, [DEAD, LIVE], TREASURY);
t('dead first RPC: payment still found and activated', got.length === 1 && got[0].sym === 'G20', JSON.stringify(got.map(b => b.sym)));
t('the dead one was tried, then the live one', calls.dead >= 1 && calls.live >= 1, JSON.stringify(calls));
t('status names the endpoint that answered', /alchemy/.test(payRpcStatus().via), payRpcStatus().via);
t('status keeps the dead endpoint\'s error', /helius/.test(payRpcStatus().lastError) && /429/.test(payRpcStatus().lastError), payRpcStatus().lastError);
t('the order left the waiting list', (await listPending(store)).length === 0);
t('scan reports no error', scanStatus().error === '');

/* both down: the failure must be visible, not "nobody paid" */
liveUp = false;
const o2 = await createOrder({ mint: '2chUTMXArsXuAZTGoxRZGjgHeFDtUBLmnSEVVUHLYQkq', sym: 'G20',
  tierId: 'spark', solPrice: 55.935, treasury: TREASURY });
await addPending(store, o2);
await new Promise(r => setTimeout(r, 5));
const none = await sweepPayments(store, [DEAD, LIVE], TREASURY);
t('every RPC down: nothing activated', Array.isArray(none) && none.length === 0);
t('every RPC down: the scan says it failed', scanStatus().error !== '', scanStatus().error);
t('the waiting order is kept for a later sweep', (await listPending(store)).length === 1);

/* 2026-12-19: the second sale pruned the first out of the ledger. */
{
  const { keepLedger, restoreSales, RESTORED_SALES } = await import('../src/boosts.mjs');
  const now = Date.parse('2026-12-19T20:15:00Z');
  const old = { sig: 'A', usd: 9, until: now - 5 * 864e5 };
  const house = { house: true, until: now - 3 * 864e5, mint: 'H' };
  const liveHouse = { house: true, until: now + 864e5, mint: 'L' };
  const kept = keepLedger([old, house, liveHouse], now);
  t('a paid sale that ended days ago stays in the ledger', kept.includes(old));
  t('an ended house slot is pruned', !kept.includes(house));
  t('a running house slot stays', kept.includes(liveHouse));
  const mem = new Map([['boosts', [{ sig: 'B', usd: 9, startedAt: now }]]]);
  const store = { get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } };
  t('the lost G20 sale is put back', await restoreSales(store) === 1);
  t('and only once', await restoreSales(store) === 0);
  const l = mem.get('boosts');
  t('in date order, nothing else touched', l[0].sig === RESTORED_SALES[0].sig && l.length === 2);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
