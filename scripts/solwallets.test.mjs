/* ==========================================================================
   Followed wallets, watched by their money (src/solwallets.mjs, and watch()
   using it).

       node scripts/solwallets.test.mjs

   What is pinned: which moves of money are looked into, that a wallet's trade
   comes out of the block it is in, once, and that the groups' buys are read
   first and paid for apart — a trader who never stops may not silence a group.
   ========================================================================== */

import { walletList, walletMoves, affordable, solMoved, WSOL, USDC, LIMITS, WALLETS_MAX, WALLET_DAY, SMART_DAY } from '../src/solwallets.mjs';
import { ata } from '../src/solata.mjs';
import { scan, DAY_REQ, SHARE } from '../src/solblocks.mjs';
import { Endpoints, watch, units } from '../src/solwatch.mjs';
import { walletSwapsFromPayload } from '../src/solbuy.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const j = v => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? String(x) : x)), a = j(got), b = j(want); if (a === b) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}  — got ${a}, want ${b}`); } };
const W1 = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', W2 = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH';
const NOW = Date.UTC(2026, 11, 23, 12), DAY = '2026-12-23', SOL = 1e9;
const b64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); };

console.log('\n  whom, and which accounts');
{
  const l = await walletList([W1], [W2, W1]);
  is('named first, once, with its SOL, wrapped SOL and USDC', [l.map(x => [x.w, x.kind]), l[0].a], [[[W1, 'named'], [W2, 'smart']], [W1, await ata(W1, WSOL), await ata(W1, USDC)]]);
  is('those already known are not worked out again', (await walletList([W1], [], [{ w: W1, a: ['kept'] }]))[0].a, ['kept']);
  is('and never more than the room there is', (await walletList(Array.from({ length: 40 }, () => W1).map((w, i) => w.slice(0, -2) + '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijk'[i] + 'M'), [], [])).length, WALLETS_MAX);
}

console.log('\n  whose money moved');
{
  const list = [{ w: 'N', kind: 'named', a: ['N', 'Nw', 'Nu'] }, { w: 'S', kind: 'smart', a: ['S', 'Sw', 'Su'] }];
  const look = (o, was, slot = 100) => walletMoves(list, was, new Map(['N', 'Nw', 'Nu', 'S', 'Sw', 'Su'].map(a => [a, o[a] === undefined ? { lamports: 0, data: ['', 'base64'] } : o[a]]).filter(([, v]) => v !== 'unread')), () => slot, units, NOW);
  const sol = n => ({ lamports: n * SOL, data: ['', 'base64'] }), usd = n => ({ lamports: 2039280, data: [b64(n * 1e6), 'base64'] });
  const a = look({ N: sol(10), S: sol(50), Nw: null });
  is('a first look only remembers', [a.moved.length, a.next.N.s, a.next.S.s], [0, String(10 * SOL), String(50 * SOL)]);
  const b = look({ N: sol(9.9), S: sol(49.5), Nw: null }, a.next, 120);
  is('a followed wallet: a tenth of a SOL counts; a top trader: half of one does not', b.moved.map(m => [m.w, m.ds, m.from, m.to]), [['N', -100000000n, 100, 120]]);
  is('a top trader spending 2 SOL', look({ N: sol(10), S: sol(48), Nw: null }, a.next, 120).moved.map(m => m.w), ['S']);
  is('wrapping it moved nothing', look({ N: sol(10), S: sol(10), Sw: sol(40), Nw: null }, a.next, 120).moved.length, 0);
  is('dollars count too', look({ N: sol(10), S: sol(50), Su: usd(300), Nw: null }, a.next, 120).moved.map(m => m.w), ['S']);
  is('dust and fees do not', look({ N: { lamports: 10 * SOL - 15000, data: ['', 'base64'] }, S: sol(50), Nw: null }, a.next, 120).moved.length, 0);
  const c = look({ N: 'unread', S: sol(40), Nw: null }, a.next, 120);
  is('not read is not empty: the old balance stays', [c.moved.map(m => m.w), c.next.N], [['S'], a.next.N]);
  is('a node running behind is not news', [look({ N: sol(5), S: sol(5) }, a.next, 90).moved.length, look({ N: sol(5), S: sol(5) }, a.next, 90).next.N], [0, a.next.N]);
}

console.log('\n  what there is room for');
{
  const mv = [{ w: 'N', kind: 'named' }, { w: 'S', kind: 'smart' }], who = (by, o) => affordable(mv, by, o).map(m => m.w);
  is('both on an ordinary day', who({ 'w:S': 500, M: 11000 }), ['N', 'S']);
  is('a trader who had its share waits for tomorrow', who({ 'w:S': LIMITS.smart.share + 1 }), ['N']);
  is('past their part of the day the traders stop, a followed wallet does not', who({ 'w:x': SMART_DAY + 1 }), ['N']);
  is('and past all of it both do', who({ 'w:x': WALLET_DAY + 1 }), []);
  is('a coin\'s blocks are not a wallet\'s', who({ M: 70000 }), ['N', 'S']);
  is('the day spent: nobody', who({}, { spent: true }), []);
  is('all of it is under a fifth of the day', WALLET_DAY <= DAY_REQ / 5, true);
}

/* a swap as a block holds it: `who` signs, pays `sol`, gets `n` of the coin */
const swap = (sig, who, { sol = 1, n = 40, had = 0, mint = 'Coin', acct = 'Vault', signer = true, err = null } = {}) => ({
  transaction: { signatures: [sig], accountKeys: [{ pubkey: who, signer, writable: true }, { pubkey: acct, signer: false }, { pubkey: 'Own' + who, signer: false }] },
  meta: { err, fee: 5000, preBalances: [10 * SOL, 0, 0], postBalances: [Math.round((10 - sol) * SOL) - 5000, 0, 0],
    preTokenBalances: [{ accountIndex: 1, mint, owner: 'Pool', uiTokenAmount: { amount: '1000', decimals: 0, uiAmount: 1000 } }, ...(had ? [{ accountIndex: 2, mint, owner: who, uiTokenAmount: { amount: String(had), decimals: 0, uiAmount: had } }] : [])],
    postTokenBalances: [{ accountIndex: 1, mint, owner: 'Pool', uiTokenAmount: { amount: String(1000 - n), decimals: 0, uiAmount: 1000 - n } }, { accountIndex: 2, mint, owner: who, uiTokenAmount: { amount: String(had + n), decimals: 0, uiAmount: had + n } }] } });
const dust = (sig, who) => ({ transaction: { signatures: [sig], accountKeys: [{ pubkey: 'Spam', signer: true }, { pubkey: who, signer: false }] }, meta: { err: null, fee: 5000, preBalances: [SOL, 10 * SOL], postBalances: [SOL - 5001, 10 * SOL + 1], preTokenBalances: [], postTokenBalances: [] } });

console.log('\n  out of the blocks');
{
  const chain = new Map(); let asked = [];
  const net = async (_, init) => { const s = JSON.parse(init.body).params[0]; asked.push(s); return new Response(JSON.stringify({ id: 1, result: { blockTime: s, transactions: chain.get(s) || [] } })); };
  const wal = new Map([[W1, [W1, 'wsol']]]), jobs = (a, from, to, m = new Map()) => { for (let s = from; s <= to; s++) m.set(s, new Set([...(m.get(s) || []), a])); return m; };
  const go = async (j, left, o = {}) => { asked = []; return scan('https://x', j, left, new Map([['Vault', 'Coin']]), { fetcher: net, wait: async () => {}, wal, ...o }); };
  is('how much SOL one transaction moved', [solMoved(swap('a', W1, { sol: 2 }), [W1]), solMoved(swap('a', W2), [W1])], [-2000005000n, null]);
  chain.set(108, [dust('d', W1), swap('t', W1, { sol: 2, acct: 'Elsewhere' })]);
  let r = await go(jobs(W1, 101, 120), new Map([[W1, BigInt(-2 * SOL - 5000 + 1)]]));
  is('its trade, not the dust beside it, and no further back', [r.hits.map(h => [h.tx.transaction.signatures[0], h.m, h.w]), Math.min(...asked) >= 105, r.unread], [[['t', false, true]], true, 0]);
  is('and it reads as a trade', walletSwapsFromPayload(r.hits.map(h => h.tx), new Set([W1])).map(s => [s.side, +s.sol.toFixed(3), s.newHolder]), [['buy', 2, true]]);
  is('all of it on the wallet\'s account', [r.asked, r.wasked], [asked.length, asked.length]);
  chain.set(103, [swap('g', 'Somebody', { sol: 1, n: 30 })]);
  r = await go(jobs('Vault', 101, 104, jobs(W1, 101, 120)), new Map([['Vault', -30n], [W1, BigInt(-2 * SOL - 5000 + 1)]]));
  is('a coin\'s blocks are read before a wallet\'s', [asked.slice(0, 4), r.hits.map(h => [h.tx.transaction.signatures[0], h.m, h.w])], [[104, 103, 102, 101], [['g', true, false], ['t', false, true]]]);
  is('and counted apart', [r.asked - r.wasked, r.wasked > 0], [4, true]);
  r = await go(jobs('Vault', 91, 104, jobs(W1, 60, 120)), new Map([['Vault', -999n], [W1, -99n]]), { max: 10 });
  is('no room left: the coin took it, the wallet\'s wait', [asked.every(s => s <= 104), r.rest.some(([, a]) => a.includes(W1)), r.wasked], [true, true, 0]);
}

console.log('\n  the watcher');
{
  const U = 'https://solana-mainnet.core.chainstack.com/KEY';
  const w = { slot: 1000, vault: 1000, sol: { [W1]: 10 * SOL, [W2]: 50 * SOL }, chain: new Map(), calls: [], now: NOW, down: false };
  const fetcher = async (_, init) => {
    const q = JSON.parse(init.body); w.calls.push(q.method);
    if (q.method === 'getMultipleAccounts') return new Response(JSON.stringify({ id: 1, result: { context: { slot: w.slot }, value: q.params[0].map(a => (a === 'Vault' ? { lamports: 1, data: [b64(w.vault), 'base64'] } : a in w.sol ? { lamports: w.sol[a], data: ['', 'base64'] } : null)) } }));
    if (q.method === 'getBlock') return w.down ? new Response('x', { status: 502 }) : new Response(JSON.stringify({ id: 1, result: { blockTime: Math.floor(w.now / 1000), transactions: w.chain.get(q.params[0]) || [] } }));
    throw new Error('not expected: ' + q.method);
  };
  const wallets = await walletList([W1], [W2]);
  let st = { vaults: { Coin: { a: ['Vault'], at: NOW, pool: 'Pool' } } };
  const poll = async (list = [{ mint: 'Coin', pool: 'Pool' }]) => {
    w.calls = []; w.now += 6000; w.slot += 14;
    const eps = new Endpoints([U]); eps.wait = async () => {}; eps.refuse(U, 'getSignaturesForAddress');
    const r = await watch(list, JSON.parse(JSON.stringify(st)), eps, { now: w.now, fetcher, wallets });
    st = r.st; w.r = r; return [r.txs, r.wtxs].map(x => x.map(t => t.transaction.signatures[0]));
  };
  const trade = (sig, who, o) => { const s = w.slot + 9; w.sol[who] -= Math.round((o.sol || 1) * SOL) + 5000; if (o.acct === 'Vault') w.vault -= o.n || 40; w.chain.set(s, [...(w.chain.get(s) || []), swap(sig, who, o)]); };
  is('one request for the coins and the wallets together', [await poll(), w.calls], [[[], []], ['getMultipleAccounts']]);
  is('a quiet look is that one', [await poll(), w.calls.length], [[[], []], 1]);
  trade('w1', W1, { sol: 0.2, acct: 'Else' });
  is('a followed wallet\'s small trade', await poll(), [[], ['w1']]);
  is('once', await poll(), [[], []]);
  trade('s1', W2, { sol: 0.4, acct: 'Else' });
  is('a top trader\'s small one costs no block', [await poll(), w.calls], [[[], []], ['getMultipleAccounts']]);
  trade('both', W2, { sol: 3, acct: 'Vault' });
  is('a top trader buying a group\'s coin: the group\'s alert, and the follower\'s', await poll(), [['both'], ['both']]);
  trade('late', W1, { sol: 1, acct: 'Else' }); w.down = true; await poll(); w.down = false;
  is('no block came: the money is still unexplained, and found next time', await poll(), [[], ['late']]);
  st.blk = { day: DAY, n: 0, by: { ['w:' + W2]: LIMITS.smart.share + 1 }, at: {} };
  trade('hot', W2, { sol: 5, acct: 'Else' });
  is('a trader past its share: no blocks, and said so', [await poll(), w.calls.length, w.r.diag.wskipped], [[[], []], 1, 1]);
  st.blk = { day: DAY, n: 0, by: { Coin: SHARE - 10 }, at: {} };
  trade('w2', W1, { sol: 1, acct: 'Else' }); await poll();
  is('a wallet\'s blocks are never charged to a coin', [st.blk.by.Coin, st.blk.by['w:' + W1] > 0], [SHARE - 10, true]);
  trade('alone', W1, { sol: 1, acct: 'Else' });
  is('with no coin followed at all it still works', await poll([]), [[], ['alone']]);
}

console.log('\n  an endpoint that lists trades');
{
  const U = 'https://solana-mainnet.example/KEY'; let lam = 10 * SOL, calls = []; const sigs = [];
  const tx = sig => ({ slot: 1, blockTime: NOW / 1000, transaction: { signatures: [sig], message: { header: { numRequiredSignatures: 1 }, accountKeys: [W1, 'Else', 'Own' + W1] } }, meta: { ...swap(sig, W1, { acct: 'Else' }).meta, loadedAddresses: { writable: [], readonly: [] } } });
  const fetcher = async (_, init) => {
    const body = JSON.parse(init.body), one = q => { calls.push(q.method); return q.method === 'getMultipleAccounts' ? { context: { slot: calls.length }, value: q.params[0].map(a => (a === W1 ? { lamports: lam, data: ['', 'base64'] } : null)) } : q.method === 'getSignaturesForAddress' ? sigs : tx(q.params[0]); };
    return new Response(JSON.stringify(Array.isArray(body) ? body.map(q => ({ id: q.id, result: one(q) })) : { id: 1, result: one(body) }));
  };
  const wallets = await walletList([W1], []); let st = null, now = NOW;
  const poll = async () => { now += 8000; calls = []; const eps = new Endpoints([U]); eps.wait = async () => {}; const r = await watch([], st, eps, { now, fetcher, wallets }); st = r.st; return r.wtxs.map(t => t.transaction.signatures[0]); };
  await poll(); lam -= SOL + 5000; sigs.unshift({ signature: 'z', slot: 5, blockTime: Math.floor(now / 1000) + 4, err: null });
  is('it is asked for the wallet that moved', [await poll(), calls], [['z'], ['getMultipleAccounts', 'getSignaturesForAddress', 'getTransaction']]);
  is('and a quiet wallet costs nothing more', [await poll(), calls], [[], ['getMultipleAccounts']]);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
