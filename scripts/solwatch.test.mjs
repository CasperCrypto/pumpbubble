/* ==========================================================================
   Solana buy alerts, polled — the cursor rules and the RPC handling.

       node scripts/solwatch.test.mjs

   The two failures that matter: a group flooded with an hour of old buys
   (a first look, or a cursor from before a long sleep, must post nothing
   old), and a buy lost or posted twice because an endpoint misbehaved (a
   429, a refused batch, a transaction it had not caught up with yet). Every
   RPC here is a fake fetch shaped like the real answers the three free
   endpoints gave on 2026-10-02 — including PublicNode's one-getTransaction-
   per-batch refusal, word for word.
   ========================================================================== */

import { poolAccounts, bondingCurve, graduatedPool, ata, onCurve, b58decode, b58encode, raydiumVault, TOKEN, TOKEN_2022, RAYDIUM_V4 } from '../src/solata.mjs';
import { fillLimited, RETRY_CHUNK, watchList, pickNew, rpcCall, Endpoints, readTxs, readSpread, poll, rpcList, solPolling, host, LIMIT_BENCH_MS,
  RPCS, MAX_AGE_S, TX_MAX, SINGLE_MAX, TX_OPTS, watch, findVaults, overPace, spend, CU, DAY_CU, SLIM_TX, LANE_EVERY, VAULT_TTL, ownRpc, tryRpc } from '../src/solwatch.mjs';
import { buysFromPayload, parseBuys } from '../src/solbuy.mjs';
import { readFileSync } from 'node:fs';
import { addrHash } from '../src/helius.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (JSON.stringify(got) === JSON.stringify(want) ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

const MINT = 'MintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const POOL = 'PoolBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const BUYER = 'BuyerCccccccccccccccccccccccccccccccccccccc';
const NOW = 1_800_000_000_000;
const T = NOW / 1000;
const sig = (n, slot, age = 2, err = null) => ({ signature: 's' + n, slot, blockTime: T - age, err });

/* a transaction in getTransaction's json encoding: BUYER pays 1 SOL (+fee)
   and gains 1,000 of MINT */
const txOf = (n) => ({
  slot: 100 + n, blockTime: T - 2,
  transaction: { signatures: ['s' + n], message: { header: { numRequiredSignatures: 1 }, accountKeys: [BUYER, POOL, 'TokAcct111111111111111111111111111111111111'] } },
  meta: {
    err: null, fee: 5000,
    preBalances: [2_000_005_000, 0, 0], postBalances: [1_000_000_000, 0, 0],
    preTokenBalances: [{ accountIndex: 2, mint: MINT, owner: BUYER, uiTokenAmount: { uiAmount: 0, decimals: 6, amount: '0' } }],
    postTokenBalances: [{ accountIndex: 2, mint: MINT, owner: BUYER, uiTokenAmount: { uiAmount: 1000, decimals: 6, amount: '1000000000' } }],
    loadedAddresses: { writable: [], readonly: [] },
  },
});

/* A fake endpoint: answers each JSON-RPC item from `handlers`, with knobs for
   the ways the real ones refuse. Records what it was asked. */
function fakeNet(spec) {
  const asked = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    const s = spec[url] || {};
    asked.push({ url, body });
    const res = (status, obj, raw) => ({ status, ok: status >= 200 && status < 300, text: async () => raw != null ? raw : JSON.stringify(obj) });
    if (s.status429) return res(429, { jsonrpc: '2.0', error: { code: 429, message: 'Too many requests for a specific RPC call' } });
    if (s.html) return res(521, null, '<!DOCTYPE html><html>down</html>');
    const answer = (q) => {
      const h = (s.handlers || {})[q.method];
      return h ? { jsonrpc: '2.0', id: q.id, result: h(q.params) } : { jsonrpc: '2.0', id: q.id, error: { code: -32601, message: 'no' } };
    };
    if (Array.isArray(body)) {
      if (s.noTxBatch && body.some(q => q.method === 'getTransaction') && body.length > 1) {
        return res(400, { jsonrpc: '2.0', error: { code: -32600, message: "Maximum number of 'getTransaction' calls in a batch request is 1. To increase limits, get a personal token" } });
      }
      const out = body.map(answer);
      return res(200, s.reverse ? out.reverse() : out);
    }
    return res(200, answer(body));
  };
  return { fetcher, asked };
}

console.log('\nwhat to poll');
{
  is('mint and pool, deduped', watchList([{ mint: MINT, pool: POOL }, { mint: MINT, pool: '' }, { mint: 'Other111', pool: POOL }]), [MINT, POOL, 'Other111']);
  is('nothing followed, nothing polled', watchList([]), []);
  is('junk rows are skipped', watchList([null, {}, { pool: POOL }]), [POOL]);
}

console.log('\ncursors');
{
  /* first look: remember, post nothing */
  const a = pickNew({ [MINT]: [sig(9, 109), sig(8, 108)] }, {}, { now: NOW });
  is('first look posts nothing', a.sigs, []);
  is('first look remembers the newest', a.next[MINT], 's9');

  /* later: new ones, newest first, across addresses, each once */
  const b = pickNew({ [MINT]: [sig(12, 112), sig(10, 110)], [POOL]: [sig(11, 111), sig(10, 110)] }, { [MINT]: 's9', [POOL]: 's9' }, { now: NOW });
  is('new signatures, newest first, once each', b.sigs, ['s12', 's11', 's10']);
  is('each address moves to its newest', [b.next[MINT], b.next[POOL]], ['s12', 's11']);

  const c = pickNew({ [MINT]: [sig(14, 114, 2, { InstructionError: [0, 'x'] }), sig(13, 113)] }, { [MINT]: 's12' }, { now: NOW });
  is('a failed transaction is not read', c.sigs, ['s13']);

  const d = pickNew({ [MINT]: [sig(20, 120, 5), sig(19, 119, MAX_AGE_S + 60)] }, { [MINT]: 's1' }, { now: NOW });
  is('a cursor from before a long sleep posts nothing old', d.sigs, ['s20']);

  const e = pickNew({ [MINT]: [sig(21, 121), sig(20, 120)] }, { [MINT]: 's19' }, { now: NOW, seen: new Set(['s20']) });
  is('already read elsewhere: skipped', e.sigs, ['s21']);

  const f = pickNew({ [MINT]: null, [POOL]: [] }, { [MINT]: 's5', [POOL]: 's6' }, { now: NOW });
  is('a failed call keeps its cursor', [f.next[MINT], f.next[POOL], f.sigs.length], ['s5', 's6', 0]);

  const many = Array.from({ length: 30 }, (_, i) => sig(100 + i, 1000 + i)).reverse();
  const g = pickNew({ [MINT]: many }, { [MINT]: 's1' }, { now: NOW });
  is('a burst is capped, newest kept', [g.sigs.length, g.sigs[0], g.skipped], [TX_MAX, 's129', 30 - TX_MAX]);
}

console.log('\nRPC answers');
{
  const net = fakeNet({ 'https://a.test': { reverse: true, handlers: { getSlot: () => 7, getBalance: () => ({ value: 1 }) } } });
  const r = await rpcCall('https://a.test', [{ jsonrpc: '2.0', id: 1, method: 'getSlot', params: [] }, { jsonrpc: '2.0', id: 2, method: 'nope', params: [] }, { jsonrpc: '2.0', id: 3, method: 'getBalance', params: [] }], net.fetcher);
  is('a batch answers in request order, null where an item failed', r, [7, null, { value: 1 }]);

  try { await rpcCall('https://a.test', [{ jsonrpc: '2.0', id: 1, method: 'nope' }, { jsonrpc: '2.0', id: 2, method: 'nope' }], net.fetcher); no('every item failing throws'); }
  catch (e) { /a\.test/.test(e.message) ? ok('every item failing is the endpoint failing — thrown, not a quiet market') : no('every item failing', e.message); }
  const late = fakeNet({ 'https://a.test': { handlers: { getTransaction: () => null } } });
  const nulls = await rpcCall('https://a.test', [{ jsonrpc: '2.0', id: 1, method: 'getTransaction' }, { jsonrpc: '2.0', id: 2, method: 'getTransaction' }], late.fetcher);
  is('…but transactions not served yet are nulls, not a failure', [nulls, nulls.errors.length], [[null, null], 0]);

  const lim = fakeNet({ 'https://b.test': { status429: true } });
  try { await rpcCall('https://b.test', { jsonrpc: '2.0', id: 1, method: 'getSlot' }, lim.fetcher); no('429 throws'); }
  catch (e) { e.limited ? ok('429 throws as a rate limit') : no('429 throws as a rate limit', e.message); }

  const pn = fakeNet({ 'https://c.test': { noTxBatch: true, handlers: { getTransaction: () => ({}) } } });
  try { await rpcCall('https://c.test', [{ jsonrpc: '2.0', id: 1, method: 'getTransaction' }, { jsonrpc: '2.0', id: 2, method: 'getTransaction' }], pn.fetcher); no('refused batch throws'); }
  catch (e) { e.noBatch ? ok('PublicNode\'s refusal reads as "no batch"') : no('refused batch', e.message); }

  const down = fakeNet({ 'https://d.test': { html: true } });
  try { await rpcCall('https://d.test', { jsonrpc: '2.0', id: 1, method: 'getSlot' }, down.fetcher); no('an HTML error page throws'); }
  catch (e) { /521/.test(e.message) && e.message.includes('d.test') ? ok('an HTML error page throws, naming the host') : no('html', e.message); }

  is('hosts only, never a path that might hold a key', host('https://rpc.example.com/v2/SECRET?api-key=x'), 'rpc.example.com');
}

console.log('\nendpoints');
{
  const eps = new Endpoints(['https://a.test', 'https://b.test']);
  eps.sit('https://a.test', NOW);
  is('a benched endpoint sits out', eps.live(NOW + 1000), ['https://b.test']);
  is('…for a minute', eps.live(NOW + 61_000), ['https://a.test', 'https://b.test']);
  eps.sit('https://b.test', NOW);
  is('everyone benched: try them all anyway', eps.live(NOW + 1000), ['https://a.test', 'https://b.test']);

  is('the free endpoints, Solana\'s own first', RPCS[0], 'https://api.mainnet-beta.solana.com');
  is('SOL_POLL_RPC goes first', rpcList({ SOL_POLL_RPC: 'https://my.rpc/?k=1' })[0], 'https://my.rpc/?k=1');
  is('…only when it is https', rpcList({ SOL_POLL_RPC: 'http://my.rpc' })[0], RPCS[0]);
  is('the EVM watchers\' Alchemy key serves Solana too', rpcList({ ALCHEMY_KEY: 'abcdEFGH1234' })[0], 'https://solana-mainnet.g.alchemy.com/v2/abcdEFGH1234');
  is('…and a junk key is ignored', rpcList({ ALCHEMY_KEY: 'x y' })[0], RPCS[0]);
  is('polling is the default', solPolling({}), true);
  is('SOL_BUYS=helius switches it off', solPolling({ SOL_BUYS: ' Helius ' }), false);
  is('anything else keeps it on', solPolling({ SOL_BUYS: 'poll' }), true);
}

console.log('\none poll, end to end');
{
  let head = [sig(2, 102), sig(1, 101)];
  const txs = { s1: txOf(1), s2: txOf(2), s3: txOf(3) };
  let lag = new Set();                                    // signatures B has listed but not served yet
  const net = fakeNet({
    'https://a.test': { status429: true },
    'https://b.test': { noTxBatch: true, handlers: {
      getSignaturesForAddress: ([addr, o]) => {
        const rows = addr === MINT ? head : [];
        if (!o.until) return rows.slice(0, o.limit);
        const i = rows.findIndex(r => r.signature === o.until);
        return (i < 0 ? rows : rows.slice(0, i)).slice(0, o.limit);
      },
      getTransaction: ([s]) => lag.has(s) ? null : (txs[s] || null),
    } },
  });
  const eps = new Endpoints(['https://a.test', 'https://b.test']);
  const p1 = await poll([MINT, POOL], {}, eps, { now: NOW, fetcher: net.fetcher });
  is('first poll: the rate-limited endpoint is skipped', p1.rpc, 'b.test');
  is('first poll: cursors only', [p1.txs.length, p1.next[MINT]], [0, 's2']);
  is('first look asks for one signature', net.asked.find(x => x.url === 'https://b.test').body[0].params[1].limit, 1);

  head = [sig(4, 104), sig(3, 103), sig(2, 102), sig(1, 101)];
  txs.s4 = txOf(4);
  lag = new Set(['s4']);
  const p2 = await poll([MINT, POOL], p1.next, eps, { now: NOW + 4000, fetcher: net.fetcher });
  is('second poll: the new buy is read, singly where batches are refused', p2.txs.map(t => t.transaction.signatures[0]), ['s3']);
  is('…and the one not served yet comes back next time', p2.again, ['s4']);
  is('…the endpoint is remembered as one-at-a-time', eps.single.has('https://b.test'), true);

  lag = new Set();
  const p3 = await poll([MINT, POOL], p2.next, eps, { now: NOW + 8000, retry: p2.again, fetcher: net.fetcher });
  is('third poll: the late one arrives, nothing twice', p3.txs.map(t => t.transaction.signatures[0]), ['s4']);

  const buys = buysFromPayload(p2.txs, new Set([MINT]));
  is('a polled transaction is a buy to the same parser Helius fed', buys.length === 1 && [buys[0].buyer, +buys[0].sol.toFixed(4), buys[0].tokens], [BUYER, 1, 1000]);

  const p4 = await poll([], p3.next, eps, { now: NOW, fetcher: net.fetcher });
  is('nothing followed: no calls, cursors dropped', [p4.txs.length, Object.keys(p4.next).length], [0, 0]);
  const p5 = await poll([POOL], { [MINT]: 's4', [POOL]: 's0' }, eps, { now: NOW + 12000, fetcher: net.fetcher });
  is('an unfollowed address\'s cursor falls away', Object.keys(p5.next), [POOL]);
}

console.log('\nbursts and spreading');
{
  /* a capped burst reads the pool's signatures first: they are swaps */
  const mintRows = Array.from({ length: 15 }, (_, i) => sig(300 + i, 3000 + i)).reverse();
  const poolRows = [sig(250, 2500)];                                  // older than every mint one
  const h = pickNew({ [MINT]: mintRows, [POOL]: poolRows }, { [MINT]: 's1', [POOL]: 's1' }, { now: NOW, prefer: new Set([POOL]) });
  is('a capped burst takes the pool\'s first', [h.sigs[0], h.sigs.length, h.skipped], ['s250', TX_MAX, 16 - TX_MAX]);

  const net = fakeNet({
    'https://a.test': { handlers: { getTransaction: ([s]) => txOf(+s.slice(1)) } },
    'https://b.test': { status429: true },
    'https://c.test': { handlers: { getTransaction: ([s]) => txOf(+s.slice(1)) } },
  });
  const eps = new Endpoints(['https://a.test', 'https://b.test', 'https://c.test']);
  const sigs = ['s1', 's2', 's3', 's4', 's5', 's6'];
  const got = await readSpread(eps, 'https://a.test', sigs, net.fetcher, NOW);
  const hosts = [...new Set(net.asked.map(x => x.url))].sort();
  is('a poll\'s reads are spread over every endpoint', hosts, ['https://a.test', 'https://b.test', 'https://c.test']);
  is('…and the rate-limited share is read at one that answers', got.map(t => t ? t.transaction.signatures[0] : null), sigs);
  const busy = Array.from({ length: 20 }, (_, i) => sig(900 + i, 9000 + i)).reverse(), quiet = [sig(400, 4000)];
  is('one busy coin does not take the quiet one\'s turn', pickNew({ [MINT]: busy, [POOL]: quiet }, { [MINT]: 's1', [POOL]: 's1' }, { now: NOW, max: 3 }).sigs, ['s919', 's400', 's918']);
  is('…and that endpoint sits out fifteen seconds, not a minute', [eps.live(NOW + 1000).includes('https://b.test'), eps.live(NOW + LIMIT_BENCH_MS + 1).includes('https://b.test')], [false, true]);
  const rep = eps.report(NOW + 2000);
  is('status names the host and its error, nothing else', [Object.keys(rep), rep['b.test'].benched, /429/.test(rep['b.test'].err)], [['b.test'], true, true]);

  const dead = fakeNet({ 'https://a.test': { status429: true }, 'https://c.test': { html: true } });
  const eps2 = new Endpoints(['https://a.test', 'https://c.test']);
  try { await readSpread(eps2, 'https://a.test', ['s1', 's2'], dead.fetcher, NOW); no('every share failing throws'); }
  catch { ok('every share failing is a failed poll'); }
}

console.log('\nsubrequests');
{
  const net = fakeNet({ 'https://c.test': { noTxBatch: true, handlers: { getTransaction: ([s]) => txOf(+s.slice(1)) } } });
  const eps = new Endpoints(['https://c.test']);
  eps.single.add('https://c.test');
  const sigs = Array.from({ length: 12 }, (_, i) => 's' + i);
  const got = await readTxs(eps, 'https://c.test', sigs, net.fetcher);
  is(`one at a time: at most ${SINGLE_MAX} calls, the rest wait`, [net.asked.length, got.filter(Boolean).length, got.filter(x => x === null).length], [SINGLE_MAX, SINGLE_MAX, 12 - SINGLE_MAX]);
}

console.log('\nHelius set fingerprint');
{
  is('order and repeats do not change it', addrHash(['b', 'a', 'a']), addrHash(['a', 'b']));
  is('a different set does', addrHash(['a', 'b']) === addrHash(['a', 'c']), false);
  is('empty is stable', addrHash([]), addrHash([]));
}

/* Solana's v1 transactions (2026): a read capped at version 0 is refused
   outright, and on 2026-10-16 that was 8 of 10 reads on PUMP's pool. */
console.log('\nversion 1 transactions');
{
  is('the watcher asks for version 1', TX_OPTS.maxSupportedTransactionVersion, 1);
  const fx = JSON.parse(readFileSync(new URL('./fixtures/sol-v1-buy.json', import.meta.url), 'utf8'));
  is('the fixture is a v1 transaction', fx.tx.version, 1);
  const b = parseBuys(fx.tx, new Set([fx.mint]));
  is('a real v1 buy is read as one buy', b.length, 1);
  is('with what was paid and what was bought', b[0] && [+b[0].sol.toFixed(4), Math.round(b[0].tokens), b[0].newHolder], [0.6481, 18416, false]);
}

/* Alchemy's burst cap refuses part of a batch, item by item — those items
   are asked again a few at a time, once */
{
  const CU = 'Your app has exceeded its compute units per second capacity. If you have retries enabled, you can safely ignore this message.';
  const reqs = Array.from({ length: 10 }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'getSignaturesForAddress', params: ['a' + i] }));
  let calls = 0, biggest = 0;
  const fetcher = async (url, o) => {
    calls++;
    const body = JSON.parse(o.body);
    biggest = Math.max(biggest, body.length);
    /* the first, full batch: even ids answered, odd ones refused */
    const out = body.map(b => calls === 1 && b.id % 2
      ? { jsonrpc: '2.0', id: b.id, error: { code: 429, message: CU } }
      : { jsonrpc: '2.0', id: b.id, result: [{ signature: 'sig' + b.id }] });
    return new Response(JSON.stringify(out), { status: 200 });
  };
  const first = await rpcCall('https://x.test', reqs, fetcher);
  is('half a batch refused for speed is half answered', first.filter(Boolean).length, 5);
  const waits = [];
  const res = await fillLimited('https://x.test', reqs, first, fetcher, async ms => { waits.push(ms); });
  is('the refused items are asked again and land', res.filter(Boolean).length, 10);
  is('a few at a time, with a pause before each', [biggest <= 10, waits.length === Math.ceil(5 / RETRY_CHUNK)], [true, true]);
  const plain = Object.assign([null, 1], { errors: ['Transaction not found'] });
  is('a miss that is not a rate limit is not retried', (await fillLimited('https://x.test', reqs.slice(0, 2), plain, () => { throw new Error('called'); })).length, 2);
}

/* ---- one cheap look: every pool balance in one call ------------------- */
{
  console.log('\n  one look for every token');
  const A = 'https://alchemy.test/v2/KEYKEYKEY';
  const b64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); };
  const addr = (p, i) => (p + '1'.repeat(44)).slice(0, 40) + String(i).replace(/0/g, 'z').padStart(3, 'x');
  const tok = i => ({ mint: addr('Mint', i), pool: addr('Pooq', i) });
  /* a chain small enough to hold in a hand */
  const world = n => {
    const all = Array.from({ length: 30 }, (_, i) => tok(i + 1));
    const w = { list: all.slice(0, n), requests: 0, bal: {}, sigs: {}, txs: {}, calls: [], refuse: null, now: NOW, slot: 1 };
    for (let i = 1; i <= n; i++) { w.bal[addr('Vau', i)] = 1000; w.bal[addr('Who', i)] = 500; }
    w.trade = (i, sigName, { age = 1, listed = true, err = null } = {}) => {
      const v = addr('Vau', i); w.bal[v] -= 10;
      const r = { signature: sigName, slot: ++w.slot, blockTime: w.now / 1000 - age, err };
      if (listed) (w.sigs[v] = w.sigs[v] || []).unshift(r);
      w.txs[sigName] = { transaction: { signatures: [sigName] }, mint: tok(i).mint };
      return () => (w.sigs[v] = w.sigs[v] || []).unshift(r);
    };
    w.fetcher = async (url, init) => {
      const body = JSON.parse(init.body), items = Array.isArray(body) ? body : [body];
      w.requests++;
      for (const q of items) w.calls.push(q.method);
      if (w.refuse && items.some(q => w.refuse(q.method))) return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: 429, message: 'Monthly capacity limit exceeded. Visit https://dashboard.alchemy.com/settings/billing to upgrade' } }), { status: 429 });
      const one = q => {
        const [p0, p1] = q.params;
        if (q.method === 'getTokenAccountsByOwner') { const i = all.findIndex(t => t.pool === p0) + 1; return { value: i ? [{ pubkey: addr('Vau', i) }] : [] }; }
        if (q.method === 'getTokenLargestAccounts') { const i = all.findIndex(t => t.mint === p0) + 1; return { value: w.noVault ? [] : [{ address: addr('Vau', i), amount: '1000' }, { address: addr('Who', i), amount: '500' }] }; }
        if (q.method === 'getMultipleAccounts') return { value: p0.map(a => (w.bal[a] === undefined ? null : { data: [b64(w.bal[a]), 'base64'] })) };
        if (q.method === 'getSignaturesForAddress') { const l = w.sigs[p0] || []; const k = p1.until ? l.findIndex(r => r.signature === p1.until) : -1; return (k >= 0 ? l.slice(0, k) : l).slice(0, p1.limit); }
        if (q.method === 'getTransaction') return w.txs[p0] || null;
        return null;
      };
      const out = items.map(q => ({ jsonrpc: '2.0', id: q.id, result: one(q) }));
      return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]));
    };
    w.st = {}; w.retry = [];
    w.poll = async (eps = new Endpoints([A])) => {
      w.calls.length = 0; w.now += 20_000;
      const r = await watch(w.list, JSON.parse(JSON.stringify(w.st)), eps, { now: w.now, fetcher: w.fetcher, retry: w.retry });
      w.st = r.st; w.retry = r.again;                        // through JSON: what is not storable is lost, as after a sleep
      return r.txs.map(t => t.transaction.signatures[0]);
    };
    return w;
  };
  const count = w => w.calls.reduce((m, c) => (m[c] = (m[c] || 0) + 1, m), {});

  {
    const w = world(24);
    for (let i = 0; i < 8; i++) await w.poll();
    is('24 tokens found, three a poll', Object.keys(w.st.vaults).length, 24);
    await w.poll();
    is('a quiet poll is one call for all of them', count(w), { getMultipleAccounts: 1 });
    w.trade(7, 'buy1');
    is('a trade is read', await w.poll(), ['buy1']);
    is('from the one account that moved', count(w), { getMultipleAccounts: 1, getSignaturesForAddress: 1, getTransaction: 1 });
    is('and once', await w.poll(), []);
    is('after one more look at that account', count(w).getSignaturesForAddress, 1);
    await w.poll();
    is('quiet again', count(w), { getMultipleAccounts: 1 });
    w.trade(7, 'buy2'); w.trade(9, 'buy3'); w.trade(9, 'buy4');
    is('several at once', (await w.poll()).sort(), ['buy2', 'buy3', 'buy4']);
    is('none of them again', await w.poll(), []);
  }
  {
    const w = world(1);
    await w.poll();
    w.trade(1, 'old', { age: 600 });
    is('a first signature read skips what is old', await w.poll(), []);
    const w2 = world(1); w2.trade(1, 'before'); await w2.poll();
    is('a trade before the first look is not posted', await w2.poll(), []);
  }
  {
    const w = world(1); await w.poll(); await w.poll();
    const list = w.trade(1, 'late', { listed: false });
    is('a balance that moved before its signature is listed', await w.poll(), []);
    list();
    is('is read when it is, first read of that account or not', await w.poll(), ['late']);
    const quiet = w.trade(1, 'never', { listed: false }); void quiet;
    for (let i = 0; i < 4; i++) await w.poll();
    await w.poll();
    is('and given up after three polls', count(w), { getMultipleAccounts: 1 });
  }
  {
    const w = world(1); await w.poll(); await w.poll();
    w.trade(1, 'held');
    w.refuse = m => m === 'getSignaturesForAddress';
    const eps = new Endpoints([A]);
    const r = await watch(w.list, w.st, eps, { now: w.now += 20_000, fetcher: w.fetcher });
    is('refused after the look: said, not thrown', [!!r.failed, r.failed.limited, r.txs.length], [true, true, 0]);
    is('the provider\'s reason is kept, its link is not', [/Monthly capacity limit exceeded/.test(r.failed.message), /https?:|KEYKEY/.test(r.failed.message)], [true, false]);
    w.st = r.st; w.refuse = null;
    is('and the trade is found next time', await w.poll(), ['held']);
    w.refuse = () => true;
    let e = null; try { await w.poll(); } catch (x) { e = x; }
    is('refused altogether: thrown, with what is known', [!!e, Object.keys(e.st.vaults).length], [true, 1]);
  }
  {
    const w = world(3); w.refuse = () => true;
    const eps = new Endpoints([A, ...RPCS]);
    try { await w.poll(eps); } catch { /* expected */ }
    is('nobody answers: each is asked once, and not a second time the old way', w.requests, 4);
  }
  {
    const w = world(1); await w.poll(); await w.poll();
    delete w.bal[addr('Vau', 1)];
    await w.poll(); await w.poll();
    is('an account that closed sends it looking again', [count(w).getTokenLargestAccounts, count(w).getTokenAccountsByOwner], [1, 1]);
  }
  {
    const w = world(1); w.noVault = true; w.list[0].pool = '';
    await w.poll();
    is('no account known: the mint is read the old way', count(w).getSignaturesForAddress, 1);
    await w.poll();
    is('once a minute, not every poll', count(w), {});
  }
  {
    const w = world(1); await w.poll(); await w.poll();
    w.trade(1, 'mine'); await w.poll();
    w.list = [tok(2)]; w.bal[addr('Vau', 1)] = 5; await w.poll();
    is('a token nobody follows any more is dropped', JSON.stringify(w.st).includes(addr('Vau', 1)), false);
  }
  {
    const noon = Date.UTC(2026, 11, 22, 12);
    is('the day is counted apart', [spend({ day: '2026-12-21', n: 5 }, 20, noon), spend({ day: '2026-12-22', n: 5 }, 20, noon)], [{ day: '2026-12-22', n: 20 }, { day: '2026-12-22', n: 25 }]);
    is('ahead of the month\'s pace at noon', [overPace({ day: '2026-12-22', n: DAY_CU * 0.69 }, noon), overPace({ day: '2026-12-22', n: DAY_CU * 0.71 }, noon), overPace(null, noon)], [false, true, false]);
    const w = world(1); await w.poll(); await w.poll();
    for (let i = 0; i < 9; i++) w.trade(1, 'b' + i);
    w.st.cu = { day: new Date(w.now).toISOString().slice(0, 10), n: DAY_CU * 2 };
    is('and then fewer are read, never none', (await w.poll()).length, SLIM_TX);
    is('a quiet day of polls costs little', Math.round(86400 / 20 * CU.getMultipleAccounts / 1000) + 'k of ' + DAY_CU / 1000 + 'k', '86k of 900k');
  }
}

console.log('\n  no key, and nothing indexed');
{
  /* pump.fun's own records, read 2026-12-22 */
  const J = { mint: 'FeR8VBqNRSUD5NtXAj2n3j1dAHkZHfyDktKuLXD4pump', curve: '5djefnuTtaah8p2mpfpUhze8b3m4BcvFoVPMHYu1cefm', vault: 'EuGFQEjxnS8cMMpfJ4qZXjfD2oZv31g7WXzDHiWUY8Lo', pool: '3bC2e2RxcfvF9oP22LvbaNsVwoS2T98q6ErCRoayQYdq' };
  const G = { mint: '2chUTMXArsXuAZTGoxRZGjgHeFDtUBLmnSEVVUHLYQkq', curve: 'Bbr9HH6PTCYxopVibp9gBiNFDfx2i71o6uUFLi1ri7ic', vault: 'ESDvd2oJUQpvMUYWcrBkg9bgc8pbRttkU2Xd8sGvinon', pool: 'EPhReEn18bqSLJmcYT7YAS3uri1orTT2wYGvb8rTXoFY' };
  is('a coin\'s bonding curve is worked out', [await bondingCurve(J.mint), await bondingCurve(G.mint)], [J.curve, G.curve]);
  is('and the account it keeps its tokens in, under either token program', [await ata(J.curve, J.mint, TOKEN), await ata(G.curve, G.mint, TOKEN_2022)], [J.vault, G.vault]);
  is('and the pool it will graduate into, before it has', await graduatedPool(G.mint), G.pool);
  is('a wallet is on the curve, a program\'s address is not', [onCurve(b58decode('D1vX1d6zrMhLxVejY4YPmhWZVjjih5yG1cXoxHfqY16F')), onCurve(b58decode(J.curve))], [true, false]);
  is('base58 there and back, leading ones kept', b58encode(b58decode('11111111111111111111111111111112')), '11111111111111111111111111111112');
  is('a malformed address gives nothing, not a throw', await poolAccounts({ mint: '0OIl', pool: '' }), []);

  const rec = (owner, len, parts) => { const b = Buffer.alloc(len); for (const [at, v] of parts) (typeof v === 'string' ? Buffer.from(b58decode(v)) : v).copy(b, at); return { owner, data: [b.toString('base64'), 'base64'] }; };
  const amount = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const RV = 'EuGFQEjxnS8cMMpfJ4qZXjfD2oZv31g7WXzDHiWUY8Lo', SOL = 'So11111111111111111111111111111111111111112';
  const ray = rec(RAYDIUM_V4, 752, [[336, SOL], [368, RV], [400, SOL], [432, J.mint]]);
  is('a Raydium pool names its own', [raydiumVault(ray, J.mint), raydiumVault(ray, G.mint), raydiumVault({ ...ray, owner: TOKEN }, J.mint)], [RV, '', '']);

  /* PublicNode as it answered that day: ten accounts a request, one
     transaction a request, and an indexed request is refused and punished */
  const PN = 'https://solana-rpc.publicnode.com', ALC = 'https://solana-mainnet.g.alchemy.com/v2/SECRETKEY';
  const w = { bal: 1000, sigs: [], asked: [], now: NOW, most: 0 };
  const chain = a => a === J.pool ? ray : a === G.vault ? rec(TOKEN_2022, 170, [[0, G.mint], [64, amount(w.bal)]]) : a === J.vault ? rec(TOKEN, 165, [[0, J.mint]]) : a === RV ? rec(TOKEN, 165, [[0, J.mint], [64, amount(5)]]) : null;
  const cut = (v, s) => v && s ? { ...v, data: [Buffer.from(v.data[0], 'base64').subarray(s.offset, s.offset + s.length).toString('base64'), 'base64'] } : v;
  const fetcher = async (url, init) => {
    const q = JSON.parse(init.body); w.asked.push([url === PN ? 'pn' : 'alc', Array.isArray(q) ? 'batch' : q.method]);
    const no = (s, message) => new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -1, message }, id: 1 }), { status: s });
    if (url === ALC) return no(429, 'Monthly capacity limit exceeded. Visit https://x to upgrade');
    const one = x => {
      const [p, o] = x.params;
      if (x.method === 'getMultipleAccounts') { w.most = Math.max(w.most, p.length); return { value: p.map(a => cut(chain(a), o.dataSlice)) }; }
      if (x.method === 'getSignaturesForAddress') { const k = o.until ? w.sigs.findIndex(r => r.signature === o.until) : -1; return p !== G.vault ? [] : k >= 0 ? w.sigs.slice(0, k) : w.sigs; }
      if (x.method === 'getTransaction') return { transaction: { signatures: [p] } };
    };
    if (Array.isArray(q)) return q[0].method === 'getTransaction' ? no(200, 'batch size too large') : new Response(JSON.stringify(q.map(x => ({ id: x.id, result: one(x) }))));
    if (/TokenAccountsByOwner|LargestAccounts/.test(q.method)) return no(403, 'Indexed requests require a personal token. Get one at: https://x');
    if (q.method === 'getMultipleAccounts' && q.params[0].length > 10) return no(200, 'A maximum of 10 accounts is allowed. No limit on a dedicated node: https://x');
    return new Response(JSON.stringify({ id: q.id, result: one(q) }));
  };
  let st = {}, disk = {};
  const poll1 = async () => {
    w.asked = []; w.now += 20_000;
    const eps = new Endpoints([ALC, PN]).load(JSON.parse(JSON.stringify(disk)));      // asleep in between
    const r = await watch([{ mint: J.mint, pool: J.pool }, { mint: G.mint, pool: '' }], JSON.parse(JSON.stringify(st)), eps, { now: w.now, fetcher });
    st = r.st; disk = eps.dump(); return r.txs.map(t => t.transaction.signatures[0]);
  };
  await poll1();
  is('both coins are found without an indexed request', [st.vaults[J.mint].a, st.vaults[G.mint].a, w.asked.some(x => /Owner|Largest/.test(x[1]))], [[RV], [G.vault], false]);
  await poll1();
  is('a quiet poll is one request, to the one that answers', w.asked, [['pn', 'getMultipleAccounts']]);
  w.bal -= 9; w.sigs = [{ signature: 'curveBuy', slot: 9, blockTime: w.now / 1000 + 18, err: null }];
  is('a buy on the curve is read', await poll1(), ['curveBuy']);
  is('and once', await poll1(), []);
  is('a spent month is not knocked on every poll', new Endpoints([ALC, PN]).load(disk).live(w.now), [PN]);
  is('and an hour later it is asked again', new Endpoints([ALC, PN]).load(disk).live(w.now + 3700_000).length, 2);
  is('what is stored names no key', /SECRETKEY/.test(JSON.stringify(disk)), false);
}

/* PublicNode counts by IP and a Cloudflare IP is shared, so it refuses some
   requests whoever is asking. The first version read nothing for hours: three
   requests at once, all thrown away when one was refused. */
console.log('\n  an endpoint that refuses some of the time');
{
  const PN = 'https://solana-rpc.publicnode.com', DOWN = 'https://public.rpc.solanavibestation.com';
  const key = n => b58encode(Uint8Array.from({ length: 32 }, (_, i) => (i < 31 ? 7 : n)));
  const mints = Array.from({ length: 25 }, (_, i) => key(i + 1)), acct = m => 'vault-' + m;
  const known = Object.fromEntries(mints.map(m => [m, { a: [acct(m)], at: NOW, pool: '' }]));
  const make = refuse => {
    const w = { n: 0, waits: [], bal: Object.fromEntries(mints.map(m => [acct(m), 1000])), sigs: {}, read: [], methods: [] };
    w.fetcher = async (url, init) => {
      const q = JSON.parse(init.body), k = ++w.n;
      w.methods.push(Array.isArray(q) ? q[0].method : q.method);
      if (url !== PN) return new Response('error code: 521', { status: 521 });
      const no = refuse(k, q); if (no) return no === true ? new Response('', { status: 429 }) : no;
      const one = x => {
        const [p, o] = x.params;
        if (x.method === 'getMultipleAccounts') { w.read.push(...p); return { value: p.map(a => w.bal[a] === undefined ? null : { data: [Buffer.from(String(w.bal[a])).toString('base64'), 'base64'] }) }; }
        if (x.method === 'getSignaturesForAddress') return o.until ? [] : (w.sigs[p] || []);
        if (x.method === 'getTransaction') return { transaction: { signatures: [p] } };
      };
      return new Response(JSON.stringify(Array.isArray(q) ? q.map(x => ({ id: x.id, result: one(x) })) : { id: q.id, result: one(q) }));
    };
    w.eps = new Endpoints([PN, DOWN]); w.eps.cap.set(PN, 10); w.eps.wait = async ms => { w.waits.push(ms); };
    w.poll = (st, o = {}) => watch(o.list || mints.map(mint => ({ mint, pool: '' })), st, w.eps, { now: o.now || NOW, fetcher: w.fetcher });
    return w;
  };
  {
    const w = make(k => k === 2);
    const r = await w.poll({ vaults: known });
    is('one refusal in the middle is asked again after a pause, and nothing is lost', [r.diag.unread, w.waits, w.read.length, !!r.failed], [0, [700], 25, false]);
  }
  {
    /* the second ten are refused however often they are asked */
    const second = new Set(mints.slice(10, 20).map(acct));
    const w = make((k, q) => q.method === 'getMultipleAccounts' && q.params[0].some(a => second.has(a)));
    const r = await w.poll({ vaults: known });
    is('refused for good: what was answered is kept', [r.diag.unread, Object.keys(r.st.bal).length, !!r.failed], [15, 10, false]);
    is('and the status says how much was not read', /15 of 25 balances unread/.test(r.diag.warn), true);
    const w2 = make(() => false); w2.bal = { ...w.bal };
    const r2 = await w2.poll(r.st, { now: NOW + 8000 });
    is('those go first next time', w2.read.slice(0, 15).sort(), r.st.unread.slice().sort());
    is('a balance that was not read is neither moved nor empty', [r2.diag.moved, r2.txs.length, Object.values(r2.st.vaults).every(v => v.at)], [0, 0, true]);
  }
  {
    /* a buy while its account went unread is found when it is read */
    const w = make(() => false); let st = (await w.poll({ vaults: known })).st;
    w.bal[acct(mints[24])] = 990; w.sigs[acct(mints[24])] = [{ signature: 'late', slot: 9, blockTime: T + 2, err: null }];
    const no = make((k, q) => q.method === 'getMultipleAccounts' && q.params[0].includes(acct(mints[24])));
    no.bal = w.bal; no.sigs = w.sigs;
    const miss = await no.poll(st, { now: NOW + 8000 });
    const hit = await w.poll(miss.st, { now: NOW + 16_000 });
    is('a buy in an unread account waits for the next look', [miss.txs.length, hit.txs.map(t => t.transaction.signatures[0])], [0, ['late']]);
  }
  {
    const w = make(k => k === 1 && new Response('', { status: 429, headers: { 'retry-after': '3' } }));
    await w.poll({ vaults: known });
    is('the provider\'s own pause is kept', w.waits, [3000]);
    const l = make(() => new Response('', { status: 429, headers: { 'retry-after': '60' } }));
    try { await l.poll({ vaults: known }); } catch { /* expected */ }
    is('a long one is obeyed by not asking', [l.waits, l.methods.length], [[], 2]);
    const all = make(() => true); let e = null;
    try { await all.poll({ vaults: known }); } catch (x) { e = x; }
    is('refused every time: three tries, then thrown', [!!e, all.waits, all.eps.busy(NOW)], [true, [700, 1600], true]);
    const spent = make(() => new Response(JSON.stringify({ error: { message: 'Monthly capacity limit exceeded' } }), { status: 429 }));
    try { await spent.poll({ vaults: known }); } catch { /* expected */ }
    is('a spent month is not asked again, nor called busy', [spent.waits, spent.eps.busy(NOW)], [[], false]);
  }
  {
    /* ten coins nobody has looked up yet: four are, the rest wait their turn */
    const w = make(() => false); const lookups = mints.slice(0, 10).map(mint => ({ mint, pool: '' }));
    const r = await w.poll({}, { list: lookups });
    is('coins still waiting to be looked up are not read the old way', [r.diag.slow <= 2, Object.keys(r.st.vaults).length], [true, 4]);
    /* the old way refused, balances read: the poll did its job */
    const f = make((k, q) => Array.isArray(q) || /Owner|Largest/.test(q.method));
    const r2 = await f.poll({ vaults: { ...Object.fromEntries(Object.entries(known).slice(0, 5)), [mints[5]]: { a: [], at: NOW, pool: '' } } }, { list: mints.slice(0, 6).map(mint => ({ mint, pool: '' })) });
    is('one coin without an account does not fail the poll for the rest', [!!r2.failed, r2.diag.accounts, !!r2.diag.warn], [false, 5, true]);
    is('a poll adds eight requests at most by asking again', (() => { const n = f.waits.length; return n <= 8; })(), true);
  }
}

/* The link the operator pastes in the console */
console.log('\n  a data link of our own');
{
  const bad = x => !!ownRpc(x).error;
  is('a provider\'s link is taken, spaces trimmed', ownRpc('  https://solana-mainnet.core.chainstack.com/abc123 ').url, 'https://solana-mainnet.core.chainstack.com/abc123');
  is('what is not one is refused', ['', 'chainstack', 'http://a.example/k', 'https://127.0.0.1/k', 'https://[::1]/k', 'https://localhost/k', 'https://u:p@a.example/k', 'https://pumpbubble.fun/api', 'https://x.internal/k', 'https://a.example/' + 'k'.repeat(300)].map(bad), Array(10).fill(true));
  is('the WebSocket link says which one to copy', /HTTPS one/.test(ownRpc('wss://solana-mainnet.core.chainstack.com/abc').error), true);
  is('the public address without a key is refused, with one taken', [bad('https://solana-rpc.publicnode.com/'), bad('https://solana-rpc.publicnode.com/mytoken')], [true, false]);
  const net = over => async (_, init) => {
    const q = JSON.parse(init.body), o = over[q.method];
    if (o) return o();
    const result = { getMultipleAccounts: { value: [{ data: ['', 'base64'] }] }, getSignaturesForAddress: [{ signature: 'a' }, { signature: 'b' }], getTransaction: { transaction: { signatures: [q.params[0]] } } }[q.method];
    return new Response(JSON.stringify({ id: 1, result }));
  };
  const U = 'https://solana-mainnet.core.chainstack.com/SECRETKEY', wait = async () => {};
  const good = await tryRpc(U, { fetcher: net({}), wait });
  is('all three things a poll does are tried', [good.ok, good.steps.map(x => x.ok)], [true, [true, true, true]]);
  const dev = await tryRpc(U, { fetcher: net({ getMultipleAccounts: () => new Response(JSON.stringify({ id: 1, result: { value: [null] } })) }), wait });
  is('a devnet link is told apart', [dev.ok, dev.steps.length, dev.steps[0].err], [false, 1, 'this is not Solana mainnet']);
  const paid = await tryRpc(U, { fetcher: net({ getSignaturesForAddress: () => new Response(JSON.stringify({ id: 1, error: { message: 'method not available on your plan' } }), { status: 403 }) }), wait });
  is('no list of trades and no blocks either: refused, saying which', [paid.ok, paid.blocks, paid.steps[1].name, /block/.test(paid.steps[1].err)], [false, true, 'reading a block', true]);
  /* Chainstack's free plan as it answered on 2026-12-22 */
  const free = { getMultipleAccounts: () => new Response(JSON.stringify({ id: 1, result: { context: { slot: 500 }, value: [{ data: ['', 'base64'] }] } })),
    getSignaturesForAddress: () => new Response(JSON.stringify({ id: 1, error: { code: -32002, message: 'Archive, Debug and Trace requests are not available on your current plan. Visit https://console.chainstack.com/user/settings/billing to upgrade..' } }), { status: 403 }) };
  const asked = [];
  const cs = await tryRpc(U, { fetcher: net({ ...free, getBlock: () => { asked.push(1); return new Response(JSON.stringify({ id: 1, result: asked.length < 2 ? null : { blockTime: 1, transactions: [{ note: 'So11111111111111111111111111111111111111112' }] } })); } }), wait });
  is('a plan that lists no trades but hands over blocks will do', [cs.ok, cs.blocks, cs.steps.map(x => x.name)], [true, true, ['reading balances', 'reading a block']]);
  is('and an empty slot is not held against it', asked.length, 2);
  let n = 0; const busy = await tryRpc(U, { fetcher: net({ getTransaction: () => ++n < 2 ? new Response('', { status: 429 }) : new Response(JSON.stringify({ id: 1, result: { transaction: {} } })) }), wait });
  is('a busy moment is asked again', [busy.ok, n], [true, 2]);
  let m = 0; const fresh = await tryRpc(U, { fetcher: net({ getTransaction: () => new Response(JSON.stringify({ id: 1, result: ++m < 3 ? null : { transaction: {} } })) }), wait });
  is('a trade too new to be readable is waited for', [fresh.ok, m], [true, 3]);
  is('no answer carries the key', /SECRETKEY/.test(JSON.stringify([good, dev, paid, busy])), false);
  const two = new Endpoints(['https://solana-rpc.publicnode.com/tok', 'https://solana-rpc.publicnode.com']);
  two.sit('https://solana-rpc.publicnode.com', NOW, new Error('no'));
  is('two links on one host are kept apart', new Endpoints(two.urls).load(two.dump()).live(NOW + 1000), ['https://solana-rpc.publicnode.com/tok']);
  /* nobody answered and nothing is known: that is a failed look, not a quiet one */
  let e = null; try { await watch([{ mint: G0(), pool: '' }], {}, Object.assign(new Endpoints([U]), { wait }), { now: NOW, fetcher: async () => new Response('', { status: 429 }) }); } catch (x) { e = x; }
  is('a look that read nothing fails', [!!e, !!(e && e.limited), !!(e && e.st)], [true, true, true]);
}
function G0() { return 'FeR8VBqNRSUD5NtXAj2n3j1dAHkZHfyDktKuLXD4pump'; }

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
