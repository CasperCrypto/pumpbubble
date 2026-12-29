/* ==========================================================================
   Which groups the bot works for: pause, take out, block, and the smallest size.

       node scripts/limits.test.mjs

   A paused group posts nothing and its coin is no longer read; another group on
   the same coin is untouched; a blocked group or person cannot bring the bot
   back; a small group gets its days, is told once, and comes back by itself.
   Telegram is a pretend one.
   ========================================================================== */

import { sizeStep, cleanLimits, withBlock, withoutBlock, blockedGroup, blockedUser, smallText, GRACE_MS, LIMITS_KEY, LIMIT_BATCH } from '../src/limits.mjs';
import { handleUpdate, postsTick, warsTick, pauseGroup, resumeGroup, leaveGroup, groupList, onTrade, onEvmBuys, putGroup, limits, putLimits, settingsView } from '../src/tgbot.mjs';
import { POSTS_KEY } from '../src/groupnews.mjs';
import { Audience, memoryStorage, audienceOp } from '../src/audience.mjs';
import { Arena, arenaOp } from '../src/taps.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}\n        got  ${a}\n        want ${b}`); } };
const DAY = 864e5, NOW = Date.UTC(2026, 11, 29, 9);

console.log('\nthe rule');
const old = { at: NOW - 10 * DAY };
is('no limit set', sizeStep(old, 4, { min: 0, now: NOW }), '');
is('under it', sizeStep(old, 4, { min: 10, now: NOW }), 'pause');
is('at it', sizeStep(old, 10, { min: 10, now: NOW }), '');
is('a new group has its days', [sizeStep({ at: NOW - GRACE_MS + 1 }, 4, { min: 10, now: NOW }), sizeStep({ at: NOW, first: NOW - GRACE_MS - 1 }, 4, { min: 10, now: NOW })], ['', 'pause']);
is('a size not read changes nothing', [sizeStep(old, null, { min: 10, now: NOW }), sizeStep({ ...old, off: 'small' }, undefined, { min: 10, now: NOW })], ['', '']);
is('paid this week: never', [sizeStep(old, 4, { min: 10, now: NOW, paid: true }), sizeStep({ ...old, off: 'small' }, 4, { min: 10, now: NOW, paid: true })], ['', 'back']);
is('grown, or the limit taken away: back', [sizeStep({ ...old, off: 'small' }, 12, { min: 10, now: NOW }), sizeStep({ ...old, off: 'small' }, 4, { min: 0, now: NOW }), sizeStep({ ...old, off: 'small' }, 4, { min: 10, now: NOW })], ['back', 'back', '']);
is('the operator’s pause is the operator’s', sizeStep({ ...old, off: 'op' }, 5000, { min: 10, now: NOW }), '');
is('and so is the operator’s resume', sizeStep({ ...old, keep: 1 }, 4, { min: 10, now: NOW }), '');

console.log('\nthe list of blocks');
let L = withBlock(cleanLimits(null), { id: -7, title: 'Fake <PEARL>', by: { id: 55, name: 'X', user: 'xx' } }, NOW);
is('the group and who added it', [blockedGroup(L, -7), blockedUser(L, 55), blockedGroup(L, -8), L.groups[0].title], [true, true, false, 'Fake PEARL']);
is('never Telegram’s own shared accounts', withBlock(cleanLimits(null), { id: -7, by: { id: 1087968824 } }).users, []);
is('undone one at a time', [withoutBlock(L, 55).users.length, withoutBlock(L, 55).groups.length], [0, 1]);
is('rubbish is not a limit', [cleanLimits({ min: -4, groups: [{ id: 5 }], users: 'x' }).min, cleanLimits({ min: '12' }).min, cleanLimits({ groups: [{ id: 5 }] }).groups], [0, 12, []]);

/* ---------------------------------------------------- a pretend Telegram */
let calls = [], size = {}, no = () => null;
globalThis.fetch = async (url, o = {}) => {
  const u = String(url);
  if (!u.includes('api.telegram.org')) return new Response('{}', { status: 404 });
  const method = u.split('/').pop(), b = o.body instanceof FormData ? Object.fromEntries(o.body) : JSON.parse(o.body || '{}');
  calls.push({ method, ...b });
  const x = no(method, b);
  if (x) return new Response(JSON.stringify({ ok: false, error_code: x[0], description: x[1] }));
  const result = method === 'getMe' ? { id: 1, username: 'pumpbubblebot' } : method === 'getChatMemberCount' ? size[b.chat_id] ?? 100 : method === 'getChat' ? { id: b.chat_id, title: 'G' + b.chat_id, type: 'supergroup' }
    : method === 'getChatMember' ? { status: 'administrator' } : { message_id: calls.length };
  return new Response(JSON.stringify({ ok: true, result }));
};
const kv = (o = {}) => { const m = new Map(Object.entries(o)); return { m, get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => { v === null ? m.delete(k) : m.set(k, structuredClone(v)); }, delete: async k => { m.delete(k); }, getMany: async ks => ks.map(k => structuredClone(m.get(k) ?? null)) }; };
const M = c => c.repeat(44), EVM = '0x' + 'ab'.repeat(20);
let next = -1000;
/* two groups on one coin, one on another, one on Base — new ids every time: the
   bot keeps a group's settings a minute in memory */
async function world(extra = {}) {
  const [a, b, c, e] = [next--, next--, next--, next--], store = kv(), aud = new Audience(memoryStorage()), arena = new Arena(), evm = [], sol = [];
  const ctx = { env: { TG_BOT_TOKEN: '1:T' }, store, solUsd: 100, audience: (op, x = {}) => audienceOp(aud, { ...x, op }), arena: async (op, x = {}) => arenaOp(arena, op, x, NOW),
    evm: async (chain, op, x = {}) => { evm.push([op, x.token, x.chatId, x.meta || null]); return op === 'untrack' ? { ok: true, meta: { sym: 'E', pools: [{ a: 1 }] } } : { ok: true, okAt: Date.now() }; }, sol: async op => { sol.push(op); return { ok: true, okAt: Date.now() }; } };
  const cfg = (id, mint, x = {}) => ({ chatId: id, mint, chain: 'solana', token: '', pool: 'P' + mint[0], sym: 'S' + mint[0], emoji: '🟢', step: 20, minBuy: 0, card: false, at: NOW - 10 * DAY, ...x });
  await putGroup(store, a, cfg(a, M('A'), extra.a)); await putGroup(store, b, cfg(b, M('A'))); await putGroup(store, c, cfg(c, M('C')));
  await putGroup(store, e, { ...cfg(e, 'E'), mint: '', pool: '', chain: 'base', token: EVM });
  await store.put('tg:mints', [{ mint: M('A'), pool: 'PA' }, { mint: M('C'), pool: 'PC' }]); await store.put('tg:mint:' + M('A'), [a, b]); await store.put('tg:mint:' + M('C'), [c]);
  calls = []; no = () => null; size = {};
  return { a, b, c, e, store, aud, arena, ctx, evm, sol };
}
const said = id => calls.filter(c => c.method === 'sendMessage' && +c.chat_id === id);
const mints = async w => (await w.store.get('tg:mints')).map(m => m.mint[0]);

console.log('\npause');
{
  const w = await world();
  await w.arena.home({ keys: [M('A'), M('C')] }, NOW);
  is('the only group on its coin', [(await pauseGroup(w.ctx, w.c)).status, await mints(w), await w.store.get('tg:groups'), await w.store.get('tg:paused')], ['paused', ['A'], [w.a, w.b, w.e], [w.c]]);
  is('its coin may no longer win in Tap wars', [w.arena._lock(M('C'), NOW), w.arena._lock(M('A'), NOW)], ['bot', '']);
  is('one of two: the coin is still read for the other', [(await pauseGroup(w.ctx, w.a)).ok, await mints(w), await w.store.get('tg:mint:' + M('A')), w.arena._lock(M('A'), NOW)], [true, ['A'], [w.b], '']);
  is('nothing is said there', calls.filter(c => c.method === 'sendMessage').length, 0);
  is('twice is once', [(await pauseGroup(w.ctx, w.a)).ok, await w.store.get('tg:paused')], [true, [w.c, w.a]]);
  is('the console’s list says so', (await groupList(w.ctx, { live: false })).map(g => [g.id, g.status, g.off]).filter(x => x[1] === 'paused'), [[w.c, 'paused', 'op'], [w.a, 'paused', 'op']]);
  is('its settings say so', [/Paused here/.test(settingsView(await w.store.get('tg:group:' + w.a)).text), /Paused here/.test(settingsView(await w.store.get('tg:group:' + w.b)).text)], [true, false]);
  const upd = (id, text) => ({ update_id: 1, message: { message_id: 1, text, chat: { id, type: 'supergroup' }, from: { id: 9 } } });
  await handleUpdate(w.ctx, upd(w.a, '/emoji 🔥'));
  is('a setting changed while paused does not start it', [await w.store.get('tg:paused'), (await w.store.get('tg:group:' + w.a)).off], [[w.c, w.a], 'op']);
  calls = [];
  await handleUpdate(w.ctx, upd(w.a, '/setup ' + M('A'))); await handleUpdate(w.ctx, upd(w.a, M('A'))); await handleUpdate(w.ctx, upd(w.a, '/status'));
  is('nor does /setup, the address pasted, or /status', [said(w.a).map(c => /paused for this group/.test(c.text)), await w.store.get('tg:mint:' + M('A'))], [[true, true, true], [w.b]]);
  await w.store.put('tg:mint:' + M('A'), [w.a, w.b]); calls = [];
  is('an EVM coin’s buys: the watcher is told to drop it', (await (async () => { await pauseGroup(w.ctx, w.e); return onEvmBuys(w.ctx, 'base', [{ token: EVM, eth: 1, usd: 100, tokens: 1, tx: '0x1' }], { [EVM]: [w.e] }, 3000); })()).stale, [{ token: EVM, chatId: w.e }]);
  is('back, with what the operator said about its size', [(await resumeGroup(w.ctx, w.a, { keep: true })).status, (await w.store.get('tg:group:' + w.a)).keep, (await w.store.get('tg:group:' + w.a)).off, await w.store.get('tg:paused')], ['tracking', 1, undefined, [w.c, w.e]]);
  is('its coin is read again', [(await resumeGroup(w.ctx, w.c)).ok, await mints(w), (await w.store.get('tg:mints')).find(m => m.mint === M('C')).pool], [true, ['A', 'C'], 'PC']);
  await resumeGroup(w.ctx, w.e);
  is('an EVM coin comes back with its pools', [w.evm.filter(x => x[0] === 'track').pop()[3], (await w.store.get('tg:group:' + w.e)).watch], [{ sym: 'E', pools: [{ a: 1 }] }, undefined]);
  is('a group with no coin', (await pauseGroup(w.ctx, -5)).ok, false);
}

console.log('\ntaken out');
{
  const w = await world(), by = { id: 55, name: 'Bob', user: 'bob' };
  await w.aud.seenGroup({ id: w.c, title: 'Fake', status: 'administrator', by: 55, byName: 'Bob', byUser: 'bob' });
  is('it leaves, and all of it goes', [(await leaveGroup(w.ctx, w.c)).status, calls.filter(c => c.method === 'leaveChat').map(c => c.chat_id), await w.store.get('tg:group:' + w.c), await mints(w), (await w.store.get('tg:groups')).includes(w.c)], ['removed', [w.c], null, ['A'], false]);
  is('written in the history as the operator’s', (await w.aud.groupEvents())[0].byName, 'you, from the console');
  is('listed as removed', (await groupList(w.ctx, { live: false })).find(g => g.id === w.c).status, 'removed');
  const add = (id, from, status = 'member') => handleUpdate(w.ctx, { my_chat_member: { chat: { id, type: 'supergroup', title: 'X' }, from: { id: from }, old_chat_member: { status: 'left' }, new_chat_member: { status } } });
  calls = []; await add(w.c, 55);
  is('not blocked: it may add the bot again', [calls.some(c => c.method === 'leaveChat'), said(w.c).length], [false, 1]);
  no = m => (m === 'leaveChat' ? [400, 'Bad Request: internal'] : null);
  const r = await leaveGroup(w.ctx, w.a, { block: true });
  is('Telegram would not: said, and nothing taken apart', [r.ok, /internal/.test(r.error), !!(await w.store.get('tg:group:' + w.a))], [false, true, true]);
  no = m => (m === 'leaveChat' ? [403, 'Forbidden: bot is not a member of the supergroup chat'] : null);
  is('already out: the rest is cleaned up', [(await leaveGroup(w.ctx, w.a)).ok, await w.store.get('tg:group:' + w.a)], [true, null]);
  no = () => null;
  await leaveGroup(w.ctx, w.c, { block: true, title: 'Fake', by });
  calls = []; await add(w.c, 77);
  is('blocked: added back, it leaves without a word', [calls.map(c => c.method), said(w.c).length], [['leaveChat'], 0]);
  const fresh = next--; calls = []; await add(fresh, 55);
  is('the person cannot take it to a new group', calls.map(c => c.method), ['leaveChat']);
  calls = []; await add(next--, 77);
  is('anybody else can', calls.map(c => c.method), ['sendMessage']);
  calls = [];
  await handleUpdate(w.ctx, { message: { message_id: 1, text: M('C'), chat: { id: next--, type: 'supergroup' }, from: { id: 55 } } });
  is('nor set a coin up', [/paused for this group/.test((calls.find(c => c.method === 'sendMessage') || {}).text || ''), await mints(w)], [true, ['A']]);
  calls = []; await handleUpdate(w.ctx, { my_chat_member: { chat: { id: w.b, type: 'supergroup' }, from: { id: 55 }, old_chat_member: { status: 'member' }, new_chat_member: { status: 'administrator' } } });
  is('a group already running is not lost to it', calls.some(c => c.method === 'leaveChat'), false);
}

console.log('\nthe smallest size');
{
  const w = await world(), run = (now = NOW) => postsTick(w.ctx.env, w.store, w.ctx.arena, { now, resolve: async () => null, evm: w.ctx.evm, sol: w.ctx.sol });
  size = { [w.a]: 4, [w.b]: 60, [w.c]: 4, [w.e]: 5 };
  await run();                                                        // the hourly count
  const p = await w.store.get(POSTS_KEY);
  is('counted, nobody touched', [Object.values(p.mem).map(x => x[0]), await w.store.get('tg:paused')], [[4, 60, 4, 5], null]);
  await run(NOW + 60e3);
  is('no limit: still nobody', await w.store.get('tg:paused'), null);
  await w.store.put('boosts', [{ mint: M('C'), sig: 's', paidAt: NOW - DAY }]);
  await putLimits(w.store, { ...(await limits(w.store)), min: 10 });
  calls = []; await run(NOW + 2 * 60e3);
  is('the small ones are paused, not the coin that paid', (await w.store.get('tg:paused')).sort(), [w.a, w.e].sort());
  is('told why, once, with a way out', [said(w.a).length, said(w.a)[0].text, JSON.parse(JSON.stringify(said(w.a)[0].reply_markup)).inline_keyboard[0][0].text, said(w.c).length], [1, smallText(4, 10), '⚡ Boost $SA', 0]);
  calls = []; await run(NOW + 3 * 60e3);
  is('and not again', calls.length, 0);
  is('it stays paused through a day of runs', await (async () => { for (let h = 1; h < 26; h++) { await run(NOW + h * 3600e3 + 1); await run(NOW + h * 3600e3 + 60e3); } return [said(w.a).length, (await w.store.get('tg:paused')).includes(w.a)]; })(), [0, true]);
  /* the settings are kept a minute in memory, as in production */
  const upd = { message: { message_id: 1, text: M('A'), chat: { id: w.a, type: 'supergroup' }, from: { id: 9 } } };
  calls = []; await handleUpdate(w.ctx, upd);
  is('the address pasted: counted now, and told where it stands', said(w.a).map(c => c.text), [smallText(4, 10)]);
  size[w.a] = 25; calls = [];
  for (let h = 27; h < 52 && (await w.store.get('tg:paused')).includes(w.a); h++) { await run(NOW + h * 3600e3 + 1); await run(NOW + h * 3600e3 + 60e3); }
  is('grown: back by itself', [(await w.store.get('tg:paused')).includes(w.a), said(w.a).map(c => /back on/.test(c.text)), (await w.store.get('tg:mint:' + M('A'))).sort()], [false, [true], [w.a, w.b].sort()]);
  size[w.a] = 3; await pauseGroup(w.ctx, w.a, 'small'); calls = [];
  const kept = await w.store.get(LIMITS_KEY); await w.store.put(LIMITS_KEY, null);
  await run(NOW + 58 * 3600e3 + 1); await run(NOW + 58 * 3600e3 + 60e3);
  is('a limit that could not be read is not "no limit"', [(await w.store.get('tg:paused')).includes(w.a), said(w.a).length], [true, 0]);
  await w.store.put(LIMITS_KEY, kept);
  await putLimits(w.store, { ...(await limits(w.store)), min: 0 });
  await run(NOW + 60 * 3600e3 + 1); await run(NOW + 60 * 3600e3 + 60e3);
  is('the limit taken away: everybody back', (await w.store.get('tg:paused')) || [], []);
}
{
  /* more small groups than one run takes, and a count that fails */
  const w = await world(), ids = Array.from({ length: LIMIT_BATCH + 3 }, () => next--);
  for (const id of ids) { size[id] = 2; await putGroup(w.store, id, { chatId: id, mint: M('A'), chain: 'solana', token: '', sym: 'SA', at: NOW - 10 * DAY }); }
  const mem = Object.fromEntries(ids.map(id => [id, [2, NOW]]));
  await w.store.put(POSTS_KEY, { homeAt: NOW, mem }); await putLimits(w.store, { min: 10 });
  no = (m, b) => (m === 'getChatMemberCount' && +b.chat_id === ids[0] ? [429, 'Too Many Requests'] : null);
  const run = now => postsTick(w.ctx.env, w.store, w.ctx.arena, { now, resolve: async () => null, evm: w.ctx.evm, sol: w.ctx.sol });
  await run(NOW + 60e3);
  is('a few a run', (await w.store.get('tg:paused')).length, LIMIT_BATCH - 1);
  await run(NOW + 120e3);
  is('the rest in the next; one that cannot be counted is let be', [(await w.store.get('tg:paused')).length, (await w.store.get('tg:paused')).includes(ids[0])], [ids.length - 1, false]);
}

console.log('\ncoins read for nobody');
{
  const w = await world(), hour = h => postsTick(w.ctx.env, w.store, w.ctx.arena, { now: NOW + h * 3601e3, resolve: async () => null });
  const coins = async () => (await w.store.get('tg:mints')).map(m => m.mint[0]).join('');
  await w.store.put('tg:mints', [...(await w.store.get('tg:mints')), { mint: M('Z'), pool: '' }]); await w.store.put('tg:mint:' + M('Z'), [-99]);
  await hour(1); const one = await coins(); await hour(2);
  is('gone at the second look, with its list of groups', [one, await coins(), await w.store.get('tg:mint:' + M('Z'))], ['ACZ', 'AC', null]);
  await w.store.put('tg:mints', [{ mint: M('A'), pool: 'PA' }]); await w.store.put('tg:mint:' + M('A'), [w.a]);
  await hour(3);
  is('a running group’s coin that fell off is read again', [(await coins()), (await w.store.get('tg:mint:' + M('A'))).sort(), (await w.store.get('tg:mints')).find(m => m.mint === M('C')).pool], ['AC', [w.a, w.b].sort(), 'PC']);
  const many = w.store.getMany; w.store.getMany = async ks => ks.map(() => null);
  await hour(4); await hour(5); await hour(6);
  is('groups that could not be read cost nobody a coin', await coins(), 'AC');
  w.store.getMany = many;
  await pauseGroup(w.ctx, w.c); await hour(7);
  is('and a paused group’s stays off', await coins(), 'A');
}

console.log('\nwhat a paused group is left out of');
{
  const w = await world();
  await pauseGroup(w.ctx, w.a);
  is('the alert ad’s count and the reminders read the same list', (await w.store.get('tg:groups')).includes(w.a), false);
  /* a post planned, and a buy on its way, from a list read before the pause */
  const row = m => ({ mint: M(m), sym: 'S' + m, buyers: 9, rank: 1 });
  await w.store.put('tg:wars', { on: true, day: '2026-12-29', at: NOW, rows: ['A', 'C', 'D', 'F', 'G'].map((m, i) => ({ ...row(m), rank: i + 1, buyers: 20 - i })), queue: [w.a, w.b, w.c], groups: 3, sent: 0, failed: 0 });
  calls = []; await warsTick(w.ctx.env, w.store, { now: Date.UTC(2026, 11, 29, 18, 5), png: async () => null });
  is('Buy wars goes to the others only', [said(w.a).length, said(w.b).length, said(w.c).length], [0, 1, 1]);
  await w.store.put('tg:mint:' + M('A'), [w.a, w.b]);
  const bal = n => [{ accountIndex: 2, mint: M('A'), owner: 'Buyer', uiTokenAmount: { uiAmount: n, decimals: 6, amount: String(n * 1e6) } }];
  const tx = { slot: 1, blockTime: Math.floor(Date.now() / 1000), transaction: { signatures: ['sig1'], message: { accountKeys: [{ pubkey: 'Buyer', signer: true }, { pubkey: 'Pool', signer: false }, { pubkey: 'Ata', signer: false }] } },
    meta: { err: null, fee: 5000, preBalances: [5e9, 1e9, 0], postBalances: [4e9 - 5000, 2e9, 0], preTokenBalances: bal(0), postTokenBalances: bal(1000) } };
  calls = [];
  const r = await onTrade(w.ctx, [tx], 100, { wallets: false });
  is('and so does a buy', [r.buys, r.sent, said(w.a).length, said(w.b).length], [1, 1, 0, 1]);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
