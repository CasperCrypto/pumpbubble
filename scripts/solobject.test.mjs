/* ==========================================================================
   The Solana buy watcher as it runs: the real SolWatch object from
   worker/index.js, put to sleep after every poll.

       node scripts/solobject.test.mjs

   An idle Durable Object loses its memory between alarms (src/tfetch.mjs), so
   each poll here is a new instance over the same storage. What is pinned:
     - a buy reaches the group's chat, once, and only the next poll after it;
     - nothing is posted twice across sleeps, and nothing from before /setup;
     - a run of refusals slows the watcher down even though it sleeps, and the
       status names the provider's reason;
     - it picks up where it was when the provider answers again.
   ========================================================================== */

import { register } from 'node:module';

/* the Worker bundles a font and a WASM file as data; Node needs a stand-in */
register('data:text/javascript,' + encodeURIComponent(`
  export async function load(url, ctx, next) {
    if (/\\.(ttf|wasm|otf|woff2?)(\\?|$)/.test(url)) return { format: 'module', source: 'export default new Uint8Array(0)', shortCircuit: true };
    return next(url, ctx);
  }`));

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };

const MINT = 'So1MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', POOL = 'So1PooqBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', VAULT = 'So1VauCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const BUYER = 'So1BuyerDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
let clock = Date.now();
const realNow = Date.now; Date.now = () => clock;
const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', TRADER = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH', money = { [WALLET]: 10e9, [TRADER]: 50e9 };
let muted = '', bal = 1000, sigs = [], refuse = false, busy = false, sent = [], rpc = 0; const used = [];
/* a free plan that lists no trades and serves blocks (Chainstack, 2026-12-22) */
let blocksOnly = false, slot = 1000; const blocks = new Map(), asked = [];
const b64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); };
const tx = s => ({ slot: 1, blockTime: Math.floor(clock / 1000), transaction: { signatures: [s], message: { header: { numRequiredSignatures: 1 }, accountKeys: [BUYER, POOL, 'TokAcct111111111111111111111111111111111111'] } },
  meta: { err: null, fee: 5000, preBalances: [3_000_005_000, 0, 0], postBalances: [1_000_000_000, 0, 0], loadedAddresses: { writable: [], readonly: [] },
    preTokenBalances: [{ accountIndex: 2, mint: MINT, owner: BUYER, uiTokenAmount: { uiAmount: 0, decimals: 6, amount: '0' } }],
    postTokenBalances: [{ accountIndex: 2, mint: MINT, owner: BUYER, uiTokenAmount: { uiAmount: 1000, decimals: 6, amount: '1000000000' } }] } });
const buy = s => { bal -= 5; sigs.unshift({ signature: s, slot: sigs.length + 1, blockTime: Math.floor(clock / 1000), err: null }); };

globalThis.fetch = async (url, init = {}) => {
  const u = String(url && url.url || url);
  if (u.includes('api.telegram.org')) {
    const method = u.split('/').pop();
    if (/^send/.test(method) && muted) return new Response(JSON.stringify({ ok: false, error_code: 400, description: muted }), { status: 400 });
    if (/^send/.test(method)) sent.push({ method, body: String(init.body || '') });
    return new Response(JSON.stringify({ ok: true, result: method === 'getMe' ? { username: 'pumpbubblebot', id: 1 } : { message_id: sent.length } }));
  }
  if (u.includes('jup.ag')) return new Response(JSON.stringify([1, 2, 3, 4, 5, 6].map(i => ({ id: 'War' + i, symbol: 'W' + i, stats24h: { numNetBuyers: 10 * i, buyVolume: i } }))));
  if (!/solana|alchemy|publicnode|chainstack/.test(u)) return new Response('{}', { status: 404 });
  rpc++; used.push(new URL(u).host);
  if (busy) return new Response('', { status: 429, headers: { 'retry-after': '30' } });
  if (refuse) return new Response(JSON.stringify({ error: { code: 429, message: 'Monthly capacity limit exceeded.' } }), { status: 429 });
  const body = JSON.parse(init.body); asked.push((Array.isArray(body) ? body[0] : body).method);
  if (blocksOnly && /getSignaturesForAddress|getTokenAccountsByOwner/.test(asked[asked.length - 1]))
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32002, message: 'Archive, Debug and Trace requests are not available on your current plan. Visit https://console.chainstack.com/x to upgrade..' } }), { status: 403 });
  const one = q => {
    const [p0, p1] = q.params;
    if (q.method === 'getBlock') return { blockTime: Math.floor(clock / 1000), transactions: blocks.get(p0) || [{ note: 'So11111111111111111111111111111111111111112' }] };
    if (q.method === 'getTokenAccountsByOwner') return { value: [{ pubkey: VAULT }] };
    if (q.method === 'getTokenLargestAccounts') return { value: [{ address: VAULT, amount: '1000' }] };
    if (q.method === 'getMultipleAccounts') return { context: { slot }, value: p0.map(a => (a === WALLET || a === TRADER ? { lamports: money[a], data: ['', 'base64'] } : { lamports: 0, data: [b64(bal), 'base64'] })) };
    if (q.method === 'getSignaturesForAddress') { const k = p1.until ? sigs.findIndex(r => r.signature === p1.until) : -1; return (k >= 0 ? sigs.slice(0, k) : sigs).slice(0, p1.limit); }
    if (q.method === 'getTransaction') return tx(p0);
  };
  const out = (Array.isArray(body) ? body : [body]).map(q => ({ jsonrpc: '2.0', id: q.id, result: one(q) }));
  return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]));
};
globalThis.caches ||= { default: { match: async () => undefined, put: async () => {} } };

const kv = new Map([
  ['tg:mints', [{ mint: MINT, pool: POOL }]],
  ['tg:mint:' + MINT, [-100]],
  ['tg:group:-100', { chatId: -100, mint: MINT, sym: 'TEST', name: 'Test', minBuy: 0, emoji: '🟢', step: 10, card: false }],
  ['sol:price', { price: 150, at: clock }],
]);
const env = { TG_BOT_TOKEN: '1:x', ALCHEMY_KEY: 'testkey12345', IMG_SECRET: 'x'.repeat(32), SITE_URL: 'https://pumpbubble.fun',
  BUBBLE_KV: { async get(k, t) { const v = kv.get(k); return v === undefined ? null : (t === 'json' || (t && t.type === 'json')) ? structuredClone(v) : typeof v === 'string' ? v : JSON.stringify(v); }, async put(k, v) { try { kv.set(k, JSON.parse(v)); } catch { kv.set(k, v); } }, async delete(k) { kv.delete(k); } } };
const { SolWatch } = await import('../worker/index.js');
const disk = new Map(); let alarmAt = null;
const state = { storage: { async get(k) { const v = disk.get(k); return v === undefined ? undefined : structuredClone(v); }, async put(k, v) { disk.set(k, structuredClone(v)); }, async getAlarm() { return alarmAt; }, async setAlarm(t) { alarmAt = +t; } } };
const log = console.log; const quiet = async f => { console.log = () => {}; try { return await f(); } finally { console.log = log; } };
/* one alarm, on an object that has forgotten everything */
const poll = () => quiet(async () => { if (alarmAt) clock = Math.max(clock + 1000, alarmAt); kv.set('sol:price', { price: 150, at: clock }); const o = new SolWatch(state, env); await o.alarm(); return Math.round((alarmAt - clock) / 1000); });
const status = async () => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: '{"op":"status"}' }))).json();

console.log('\n  a buy, through an object that sleeps');
buy('beforeSetup'); clock += 30_000;
await poll(); await poll();
ok('nothing from before the first look', !sent.length, JSON.stringify(sent).slice(0, 200));
buy('sigOne');
const wait = await poll();
ok('a buy is posted on the next poll', sent.length === 1 && sent[0].body.includes('-100'), sent.length + ' ' + JSON.stringify(sent[0] || disk.get('s').stat).slice(0, 300));
ok('and the next look comes sooner', wait === 8, wait + 's');
await poll(); await poll(); await poll();
ok('once, however often it slept', sent.length === 1 && disk.get('s').stat.buys === 1, sent.length + ' sent, ' + disk.get('s').stat.buys + ' read');
let st = await status();
ok('the status survives the sleep', st.polls >= 6 && st.sent === 1 && st.tokens === 1 && st.cuToday > 0, JSON.stringify(st).slice(0, 200));

console.log('\n  refused, then answered');
refuse = true;
const waits = []; for (let i = 0; i < 4; i++) waits.push(await poll());
ok('each refusal waits longer', waits[0] === 16 && waits[1] === 30 && waits[3] >= 120, waits.join());
st = await status();
ok('and the reason is in the status', /Monthly capacity limit exceeded/.test(st.err) && !/testkey/.test(JSON.stringify(st)), st.err);
refuse = false; buy('sigTwo');
await poll();
ok('the buy made meanwhile is posted when it answers', sent.length === 2, sent.length);
ok('and the pace is back', (await poll()) <= 20);
clock += 700_000; alarmAt = clock; await poll(); await poll();   // the spent month is behind it
busy = true;
const busyWaits = []; for (let i = 0; i < 6; i++) busyWaits.push(await poll());
st = await status();
ok('only busy: asked again inside a minute, however long it lasts', Math.max(...busyWaits) <= 45, busyWaits.join());
ok('and the status names every provider\'s answer after a sleep', Object.keys(st.eps).length >= 2 && !/testkey/.test(JSON.stringify(st)), JSON.stringify(st.eps));
busy = false; buy('sigThree'); await poll();
ok('and the buy made meanwhile is posted', sent.length === 3, sent.length);
await poll(); await poll();
const before = rpc; clock = Math.max(clock, alarmAt) + 600_000; alarmAt = clock; await poll();
ok('a long quiet stretch is one request a poll', rpc - before <= 1, rpc - before);

console.log('\n  a look that dies on the way');
{
  /* 2026-12-30: after a day's storage requests ran out every restarted look
     ended before its first save, so nothing set the one after it */
  const diag = async () => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: '{"op":"diag"}' }))).json();
  clock = Math.max(clock, alarmAt) + 4 * 3600_000; alarmAt = null;
  const o = new SolWatch(state, env); o.followed = async () => { throw new Error('boom at https://node/SECRETKEY now'); };
  await quiet(() => o.alarm());
  const d = await diag();
  ok('the next one is set all the same', alarmAt - clock === 60_000, alarmAt - clock);
  ok('and the status names the step and the reason, never a link', /who the tracker follows/.test(d.step.err) && /boom/.test(d.step.err) && !/SECRETKEY/.test(JSON.stringify(d)), JSON.stringify(d.step));
  /* cut off by the runtime: nothing after the cut runs at all */
  alarmAt = null; const o2 = new SolWatch(state, env); let cut; o2.followed = () => new Promise(r => { cut = r; });
  o2.alarm(); await new Promise(r => setTimeout(r, 20));
  ok('cut off half way: set before it began, and the step is on record', alarmAt - clock === 60_000 && /who the tracker follows/.test((await diag()).step.step), alarmAt);
  const n = sent.length; await poll(); const w = await poll();
  ok('and it reads again', (await diag()).okAt === clock && w <= 20 && sent.length === n, w);
  /* storage that takes writes and refuses the timer */
  const setWas = state.storage.setAlarm, had = alarmAt; alarmAt = null;
  state.storage.setAlarm = async () => { throw new Error('Exceeded allowed volume of requests in Durable Objects free tier.'); };
  const okWas = disk.get('s'); disk.set('s', { ...okWas, stat: { ...okWas.stat, okAt: clock - 600_000 } });
  const s9 = await status(), d9 = await diag();
  /* …and the minute job looks instead */
  const { byHand } = await import('../src/solwatch.mjs');
  const sol = async (op, b = {}) => quiet(async () => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: JSON.stringify({ op, ...b }) }))).json());
  const hand = (ms, each) => byHand(sol, clock + ms, { now: () => clock, wait: async w => { clock += w; kv.set('sol:price', { price: 150, at: clock }); if (each) each(); } });
  await hand(6000); const sentWas = sent.length; let once = false;
  const looks = await hand(56_000, () => { if (!once) { once = true; buy('sigHand'); } });
  ok('the minute job looks every five seconds while the timer is refused', looks === 12, looks);
  ok('and the buy made meanwhile is posted, once', sent.length === sentWas + 1, sent.length - sentWas);
  ok('reading again: no error in the bot status', !(await status()).err || (await status()).okAt > (await status()).errAt, JSON.stringify((await status()).err));
  state.storage.setAlarm = setWas; alarmAt = had;
  ok('the timer taken again: one question, no look', (await hand(56_000)) === 0 && alarmAt > clock - 120_000, alarmAt);
  ok('a refused timer is said, in the bot status and in the health one', /timer.*Exceeded allowed volume/.test(s9.err) && /timer.*Exceeded/.test(d9.writeErr), JSON.stringify([s9.err, d9.writeErr]));
  const puts = []; const was = state.storage.put; state.storage.put = async (k, v) => { puts.push(k); return was(k, v); };
  await poll(); state.storage.put = was;
  ok('a healthy look writes no steps', !puts.includes('step'), puts.join());
}

console.log('\n  the operator\'s own link');
{
  const ask = async b => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: JSON.stringify(b) }))).json();
  const LINK = 'https://solana-mainnet.core.chainstack.com/OWNKEY';
  refuse = true; for (let i = 0; i < 4; i++) await poll();
  const no = await ask({ op: 'setRpc', url: LINK });
  ok('a link that does not answer is not kept', !no.ok && /chainstack/.test(no.error) && !(await ask({ op: 'status' })).own, JSON.stringify(no).slice(0, 160));
  refuse = false; sigs.push({ signature: 'old', slot: 0, blockTime: Math.floor(clock / 1000) - 9000, err: null });
  const yes = await ask({ op: 'setRpc', url: LINK });
  ok('one that does is, and the next look is right away', yes.ok && yes.own === 'solana-mainnet.core.chainstack.com' && alarmAt - clock <= 1000, JSON.stringify(yes).slice(0, 160));
  used.length = 0; await poll(); const had = sent.length; buy('sigOwn'); await poll();
  ok('it is asked first, and alone, after a sleep', used.length && used.every(h => h === 'solana-mainnet.core.chainstack.com'), used.join());
  ok('and the buy is posted, once', sent.length === had + 1, had + ' then ' + sent.length);
  const s2 = JSON.stringify(await ask({ op: 'status' }));
  ok('the status names the provider and never the key', /core\.chainstack\.com/.test(s2) && !/OWNKEY/.test(s2) && !/OWNKEY/.test(JSON.stringify([no, yes])));
  /* the same link on a plan that will not list trades: read out of blocks */
  await ask({ op: 'setRpc', url: '' }); blocksOnly = true;
  const free = await ask({ op: 'setRpc', url: LINK });
  ok('a plan that lists no trades is taken, on its blocks', free.ok && free.blocks === true, JSON.stringify(free).slice(0, 200));
  slot += 20; await poll(); slot += 20; await poll(); const had2 = sent.length; asked.length = 0;
  bal -= 7; const t = tx('sigBlock');
  blocks.set(slot + 12, [{ transaction: { signatures: ['sigBlock'], accountKeys: [{ pubkey: BUYER, signer: true }, { pubkey: VAULT, signer: false }, { pubkey: 'TokAcct111111111111111111111111111111111111', signer: false }] },
    meta: { ...t.meta, preTokenBalances: [...t.meta.preTokenBalances, { accountIndex: 1, mint: MINT, owner: POOL, uiTokenAmount: { uiAmount: 0, decimals: 0, amount: String(bal + 7) } }], postTokenBalances: [...t.meta.postTokenBalances, { accountIndex: 1, mint: MINT, owner: POOL, uiTokenAmount: { uiAmount: 0, decimals: 0, amount: String(bal) } }] } }]);
  slot += 20; const next = await poll();
  ok('a buy in one of them reaches the group', sent.length === had2 + 1 && sent[sent.length - 1].body.includes('-100'), had2 + ' then ' + sent.length + ' ' + asked.join());
  ok('without asking for the list again, though it slept', !asked.includes('getSignaturesForAddress') && asked.includes('getBlock'), asked.join());
  ok('the next look is soon', next <= 4, next + 's');
  slot += 20; await poll(); slot += 20; await poll();
  ok('and it is posted once', sent.length === had2 + 1, sent.length);
  const s3 = await ask({ op: 'status' });
  ok('the status says how it reads', s3.last.mode === 'blocks' && s3.okAt === clock && !/OWNKEY/.test(JSON.stringify(s3)), JSON.stringify(s3.last));
  blocksOnly = false;
  await ask({ op: 'setRpc', url: '' });
  ok('and it can be removed', !(await ask({ op: 'status' })).own);
}

console.log('\n  why a buy was not posted');
{
  const ask = async b => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: JSON.stringify(b) }))).json();
  const s0 = await ask({ op: 'status' }); await poll(); await poll();
  muted = 'Bad Request: not enough rights to send text messages to the chat'; buy('sigMuted'); await poll(); await poll(); muted = '';
  const s1 = await ask({ op: 'status' });
  ok('Telegram refused it: counted, in its words', (s1.refused || 0) === (s0.refused || 0) + 1 && /not enough rights/.test(s1.refusedWhy) && s1.sent === s0.sent, JSON.stringify([s0.refused, s1.refused, s1.refusedWhy, s0.sent, s1.sent]));
}

console.log('\n  the wallet tracker, on the same object');
{
  const { AudienceDO } = await import('../worker/index.js');
  const { _setSmartForTests } = await import('../src/smartset.mjs');
  const kv3 = new Map(); let at3 = null;
  const st3 = { get: async k => structuredClone(kv3.get(k)), put: async (k, v) => { kv3.set(k, structuredClone(v)); }, delete: async k => kv3.delete(k), getAlarm: async () => at3, setAlarm: async t => { at3 = t; },
    list: async ({ prefix = '', limit = 1e9, startAfter = '' } = {}) => new Map([...kv3].filter(([k]) => k.startsWith(prefix) && k > startAfter).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, limit)) };
  let dead = false;
  env.AUDIENCE = { idFromName: n => n, get: () => ({ fetch: async (u, init) => { if (dead) throw new Error('Exceeded allowed duration'); return new AudienceDO({ storage: st3 }, env).fetch(new Request(u, init)); } }) };
  const aud = async b => (await env.AUDIENCE.get().fetch('https://a/', { method: 'POST', body: JSON.stringify(b) })).json();
  const ask = async b => (await new SolWatch(state, env).fetch(new Request('https://sol/', { method: 'POST', body: JSON.stringify(b) }))).json();
  const drain = async () => { for (let i = 0; i < 3 && at3; i++) { at3 = null; clock += 1500; await quiet(() => new AudienceDO({ storage: st3 }, env).alarm()); } };
  _setSmartForTests([{ wallet: TRADER, name: 'cooker', xh: 'CookerFlips', rank: 3, period: 'weekly', when: 'this week', realized: 1e5 }]);
  blocksOnly = true; await ask({ op: 'setRpc', url: 'https://solana-mainnet.core.chainstack.com/OWNKEY' });
  await aud({ op: 'follow', id: 501, wallet: WALLET, label: 'whale' }); await aud({ op: 'smart', id: 502, on: true });
  await ask({ op: 'track' });
  slot += 20; await poll(); slot += 20; await poll();
  ok('both are watched after /track', (await ask({ op: 'status' })).wallets === 2, JSON.stringify((await ask({ op: 'status' })).wallets));
  const trade = (sig, who, sol, side = 1) => { money[who] -= side * sol * 1e9 + 5000;
    const own = n => (n ? [{ accountIndex: 1, mint: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', owner: who, uiTokenAmount: { uiAmount: n, decimals: 6, amount: String(n * 1e6) } }] : []);
    blocks.set(slot + 12, [...(blocks.get(slot + 12) || []), { transaction: { signatures: [sig], accountKeys: [{ pubkey: who, signer: true }, { pubkey: 'OwnCoins', signer: false }] },
      meta: { err: null, fee: 5000, preBalances: [money[who] + side * sol * 1e9 + 5000, 0], postBalances: [money[who], 0], preTokenBalances: own(side > 0 ? 0 : 1000), postTokenBalances: own(side > 0 ? 1000 : 0) } }]); };
  const to = (id, from) => sent.slice(from).filter(s => JSON.parse(s.body).chat_id === id).map(s => JSON.parse(s.body).text);
  let n0 = sent.length;
  trade('sigWal', WALLET, 0.5); slot += 20; await poll(); await drain();
  ok('a followed wallet buys: its follower hears, by the name they gave it', to(501, n0).length === 1 && /BUY/.test(to(501, n0)[0]) && /whale/.test(to(501, n0)[0]) && /0\.5/.test(to(501, n0)[0]), JSON.stringify(sent.slice(n0)).slice(0, 400));
  ok('nobody else does', sent.length === n0 + 1, sent.length - n0);
  slot += 20; await poll(); slot += 20; await poll(); await drain();
  ok('once, though it slept', sent.length === n0 + 1, sent.length - n0);
  n0 = sent.length; trade('sigTop', TRADER, 2); slot += 20; await poll(); await drain();
  ok('a top trader\'s new position reaches who follows them, with the rank', to(502, n0).length === 1 && /@CookerFlips · #3/.test(to(502, n0)[0]) && !to(501, n0).length, JSON.stringify(sent.slice(n0)).slice(0, 400));
  dead = true; n0 = sent.length; await ask({ op: 'track' }); trade('sigDead', WALLET, 1); slot += 20; await poll();
  ok('the list of followers out of reach: still watched', (await ask({ op: 'status' })).wallets === 2);
  dead = false; const s4 = await ask({ op: 'status' });
  ok('and says when the last of them traded', s4.wtradeAt > 0 && Date.now() - s4.wtradeAt < 600_000, s4.wtradeAt);
  ok('the status counts what came of it', s4.wtrades >= 2 && s4.wsent === 2, JSON.stringify([s4.wtrades, s4.wsent]));
  await aud({ op: 'unfollow', id: 501, wallet: WALLET }); await aud({ op: 'smart', id: 502, on: false }); await ask({ op: 'track' }); await poll();
  ok('nobody follows anyone: nothing is watched', (await ask({ op: 'status' })).wallets === 0);
  blocksOnly = false; await ask({ op: 'setRpc', url: '' }); delete env.AUDIENCE;
}

console.log('\n  a mass DM whose alarm was lost');
{
  const { AudienceDO } = await import('../worker/index.js');
  const kv2 = new Map(); let at = null;
  const st = { get: async k => structuredClone(kv2.get(k)), put: async (k, v) => { kv2.set(k, structuredClone(v)); }, delete: async k => kv2.delete(k), getAlarm: async () => at, setAlarm: async t => { at = t; },
    list: async ({ prefix = '', limit = 1e9, startAfter = '' } = {}) => new Map([...kv2].filter(([k]) => k.startsWith(prefix) && k > startAfter).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, limit)) };
  const A = () => new AudienceDO({ storage: st }, env);
  const ask = async b => (await A().fetch(new Request('https://a/', { method: 'POST', body: JSON.stringify(b) }))).json();
  await ask({ op: 'add', id: 7, src: 'start' }); await ask({ op: 'start', html: 'hi' });
  ok('a send sets the alarm', at > clock, at);
  at = clock - 3600_000; await ask({ op: 'status' });
  ok('an hour overdue: looking at it starts it again', at > clock, at - clock);
  const n0 = sent.length; await quiet(() => A().alarm());
  const j = (await ask({ op: 'status' })).job;
  ok('and it goes out, once', sent.length === n0 + 1 && j.status === 'done' && j.sent === 1, JSON.stringify(j));
  at = null; await ask({ op: 'status' });
  ok('a finished one wakes nothing', at === null);
}

console.log('\n  Buy wars, from the cron through the audience object');
{
  const { AudienceDO, TapArena, default: worker } = await import('../worker/index.js');
  const kv4 = new Map([['tg:mints', [1, 2, 3, 4, 5, 6].map(i => ({ mint: 'War' + i }))], ['tg:groups', [-1, -2]], ['tg:group:-1', { chatId: -1, mint: 'War6' }], ['tg:group:-2', { chatId: -2, mint: 'War1', wars: false }]]);
  const env2 = { ...env, BUBBLE_KV: { async get(k, t) { const v = kv4.get(k); return v === undefined ? null : t ? structuredClone(v) : JSON.stringify(v); }, async put(k, v) { try { kv4.set(k, JSON.parse(v)); } catch { kv4.set(k, v); } }, async delete(k) { kv4.delete(k); } } };
  const o = new AudienceDO({ storage: { get: async () => undefined, put: async () => {}, getAlarm: async () => null, setAlarm: async () => {} } }, env2), ops = [];
  env2.AUDIENCE = { idFromName: n => n, get: () => ({ fetch: async (u, init) => { ops.push(JSON.parse(init.body).op); return o.fetch(new Request(u, init)); } }) };
  const mem = new Map(), alarm = { at: null }, box = () => new TapArena({ storage: { get: async ks => new Map(ks.filter(k => mem.has(k)).map(k => [k, structuredClone(mem.get(k))])), put: async v => { for (const [k, x] of Object.entries(v)) mem.set(k, structuredClone(x)); }, getAlarm: async () => alarm.at, setAlarm: async t => { alarm.at = t; } } });
  let arena = box();
  env2.ARENA = { idFromName: n => n, get: () => ({ fetch: (u, init) => arena.fetch(new Request(u, init)) }) };
  const cron = async at => { clock = at; const jobs = []; await quiet(async () => { await worker.scheduled({ scheduledTime: at }, env2, { waitUntil: p => jobs.push(p) }); await Promise.all(jobs); }); };
  const n0 = sent.length, d = Date.UTC(2027, 0, 5);
  await cron(d + 17 * 3600e3 + 58 * 60e3);
  ok('before its hour nothing is counted', ops.includes('wars') && !kv4.get('tg:wars'), ops.join());
  ok('…but the groups’ tokens are listed to the arena', !!(kv4.get('tg:posts') || {}).homeAt, JSON.stringify(kv4.get('tg:posts')));
  await cron(d + 18 * 3600e3 + 3 * 60e3);
  const posts = () => sent.slice(n0).filter(s => /BUY WARS|Tap wars/.test(s.body));
  ok('at its hour it is counted for the page, and nobody is told before the operator says so', (kv4.get('tg:wars') || {}).rows.length === 6 && posts().length === 0, JSON.stringify(kv4.get('tg:wars')).slice(0, 200));
  kv4.set('tg:wars', { ...kv4.get('tg:wars'), on: true });
  await cron(d + 18 * 3600e3 + 8 * 60e3); await cron(d + 18 * 3600e3 + 13 * 60e3);
  const got = posts();
  ok('turned on, the group is told, once, and the one that opted out is not', got.length === 1 && JSON.parse(got[0].body).chat_id === -1 && /W6 wins the day/.test(got[0].body), JSON.stringify([ops, got]).slice(0, 300));
  ok('with the round’s line in the same post', /Tap wars:/.test(got[0].body) && /source=taps&pin=War6/.test(got[0].body), got[0] && got[0].body.slice(0, 400));
  /* the arena through its object: a player outlives a restart */
  const ask = async b => (await arena.fetch(new Request('https://a/', { method: 'POST', body: JSON.stringify(b) }))).json(), key = 'M'.padEnd(36, 'x') + 'pump', pid = '0123456789abcdef';
  await ask({ op: 'add', tok: { mint: key, sym: 'M' }, ip: '1' }); const r = await ask({ op: 'tap', key, n: 12, ip: '1', pid });
  await arena.alarm(); arena = box();
  const m = await ask({ op: 'me', pid, ip: '1' });
  ok('levels and streaks are saved, apart from the tokens', r.me.level === 2 && m.me.taps === 12 && m.me.streak === 1 && mem.has('players') && !JSON.stringify(mem.get('arena')).includes('"luck"'), JSON.stringify([r, m]).slice(0, 300));
}

Date.now = realNow;
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
