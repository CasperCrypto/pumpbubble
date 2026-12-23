/* ==========================================================================
   What the bot does when Telegram says no, and what an admin's group keeps.

       node scripts/refusals.test.mjs

   Learned from reading the whole bot on 2026-12-23. Until then:
     - a group that lets nobody but admins post pictures lost its token, emoji
       and captcha on its first alert ("not enough rights" read as "removed");
     - /setup run again reset the style, the reactions and the whale settings;
     - "/stop@OtherBot" from an admin stopped this bot;
     - one failed lookup locked a real admin out for five minutes;
     - a refused test said nothing at all.
   ========================================================================== */
import { handleUpdate, sendAlert, dmResult, keptChoices, moveGroup, onEvmBuys } from '../src/tgbot.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}  — got ${a}, want ${b}`); } };

const MINT = 'HeLLqoYv5ANb8mPo1sQzXcX5HNSFTnxqh7Jr3LNrpump';
const env = { TG_BOT_TOKEN: '1:TEST', PUBLIC_ORIGIN: 'https://pumpbubble.fun' };
const mem = () => { const m = new Map(); return { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async k => { m.delete(k); }, _m: m }; };
let calls = [], say = () => null;
const no = (description, error_code = 400, parameters) => ({ status: error_code, body: { ok: false, error_code, description, parameters } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('pump.fun/coins-v2/mints')) return Response.json(JSON.parse(opts.body).mints.filter(m => m === MINT).map(mint => ({ mint, symbol: 'HELL', name: 'Hell', usd_market_cap: 1_580_000, complete: true, twitter: 'https://x.com/hell_coin' })));
  const m = u.match(/api\.telegram\.org\/bot[^/]+\/(\w+)$/);
  if (!m) return new Response('{}', { status: 404 });
  const body = opts.body instanceof FormData ? Object.fromEntries(opts.body) : JSON.parse(opts.body || '{}');
  calls.push({ method: m[1], body });
  const r = say(m[1], body);
  if (r) return new Response(JSON.stringify(r.body), { status: r.status });
  const result = { getMe: { id: 42, is_bot: true, username: 'pumpbubblebot' }, getChatMember: { status: 'administrator' }, sendMessage: { message_id: calls.length }, sendPhoto: { message_id: calls.length }, sendAnimation: { message_id: calls.length } }[m[1]] ?? true;
  return Response.json({ ok: true, result });
};
const take = () => calls.splice(0);
const methods = () => take().map(c => c.method);
const texts = () => take().filter(c => c.method === 'sendMessage').map(c => c.body.text);
const KEY = 'tg:group:-100';
const G = { chatId: -100, mint: MINT, sym: 'HELL', emoji: '🔥', chain: 'solana' };

console.log('\n  an alert Telegram refuses');
{
  const go = async (g, answer, opts = {}) => { const store = mem(); await store.put(KEY, g); say = answer; take(); const sent = await sendAlert(env, store, -100, g, 'buy', {}, opts); say = () => null; return { sent: !!sent, store, calls: take() }; };
  const gif = { ...G, media: { kind: 'animation', id: 'gif1' } };
  let r = await go(gif, m => (m === 'sendAnimation' ? no('Bad Request: not enough rights to send animations to the chat') : null));
  is('no GIFs allowed here: the buy posts as text', [r.sent, r.calls.map(c => c.method)], [true, ['sendAnimation', 'sendMessage']]);
  is('and the group keeps its setup, its GIF too', [(await r.store.get(KEY)).sym, (await r.store.get(KEY)).media.id], ['HELL', 'gif1']);
  r = await go(gif, m => (m === 'sendAnimation' ? no('Bad Request: wrong file identifier/HTTP URL specified') : null));
  is('a dead file is dropped, the buy still posts', [r.sent, (await r.store.get(KEY)).media], [true, null]);
  r = await go({ ...G, media: { kind: 'photo', id: 'p1' }, whaleMedia: { kind: 'animation', id: 'w1' } }, m => (m === 'sendAnimation' ? no('Bad Request: wrong file identifier') : null), { whale: true });
  is('a dead whale file drops only itself', [r.sent, (await r.store.get(KEY)).whaleMedia, (await r.store.get(KEY)).media.id], [true, null, 'p1']);
  r = await go(G, () => no('Bad Request: not enough rights to send text messages to the chat'));
  is('muted: not sent, and nothing is forgotten', [r.sent, (await r.store.get(KEY)).sym], [false, 'HELL']);
  r = await go(G, () => no('Bad Request: CHAT_WRITE_FORBIDDEN'));
  is('nor when posting is closed for now', (await r.store.get(KEY)).sym, 'HELL');
  r = await go(G, () => no('Forbidden: bot was kicked from the supergroup chat', 403));
  is('kicked: the group is let go', [r.sent, await r.store.get(KEY)], [false, null]);
  r = await go(G, () => no('Too Many Requests: retry after 9', 429, { retry_after: 9 }));
  is('told to slow down: one try, not three', r.calls.length, 1);
  r = await go({ ...G, thread: 77 }, (m, b) => (b.message_thread_id ? no('Bad Request: message thread not found') : null));
  is('its topic was deleted: the main chat gets it', [r.sent, r.calls.map(c => c.body.message_thread_id || 0), (await r.store.get(KEY)).thread], [true, [77, 0], 0]);
  r = await go({ ...G, thread: 77 }, () => null);
  is('a topic that is there is posted in', r.calls[0].body.message_thread_id, 77);
  r = await go(G, (m, b) => (b.chat_id === -100 ? no('Bad Request: group chat was upgraded to a supergroup chat', 400, { migrate_to_chat_id: -100999 }) : null));
  is('the group became a supergroup: posted there, and moved', [r.sent, r.calls.map(c => c.body.chat_id), await r.store.get(KEY), (await r.store.get('tg:group:-100999')).sym, (await r.store.get('tg:mint:' + MINT)) || []], [true, [-100, -100999], null, 'HELL', [-100999]]);
  is('a move to nowhere changes nothing', await moveGroup(r.store, -100999, 5), null);
}

console.log('\n  a message to one person');
{
  const of = async answer => { say = answer; const r = await dmResult(env, 7, 'hi'); say = () => null; take(); return [r.r, r.after || 0]; };
  is('delivered', await of(() => null), ['ok', 0]);
  is('blocked', await of(() => no('Forbidden: bot was blocked by the user', 403)), ['gone', 0]);
  is('never pressed Start', await of(() => no('Bad Request: chat not found')), ['gone', 0]);
  is('told to wait, and how long', await of(() => no('Too Many Requests: retry after 12', 429, { retry_after: 12 })), ['limited', 12]);
  is('a message it cannot read', await of(() => no("Bad Request: can't parse entities: Unsupported start tag \"x\"")), ['bad', 0]);
  is('a button it will not take', await of(() => no('Bad Request: BUTTON_URL_INVALID')), ['bad', 0]);
  is('its own trouble', await of(() => no('Internal Server Error', 500)), ['fail', 0]);
}

console.log('\n  what a group keeps');
{
  is('a new group starts plain', keptChoices(null, false), { emoji: '🟢', step: 20, minBuy: 0, media: null });
  const mine = { emoji: '🦄', step: 50, minBuy: 10, media: { id: 'm' }, whaleMedia: { id: 'w' }, whaleMin: 2500, style: 'bubble', react: false, card: false, thread: 4, guard: { captcha: true } };
  is('the same token again: everything', keptChoices(mine, true), { emoji: '🦄', step: 50, minBuy: 10, media: { id: 'm' }, guard: { captcha: true }, style: 'bubble', react: false, card: false, whaleMin: 2500, thread: 4, whaleMedia: { id: 'w' } });
  const other = keptChoices(mine, false);
  is('another token: the choices, not the old one\'s pictures', [other.media, other.whaleMedia, other.style, other.whaleMin], [null, undefined, 'bubble', 2500]);
}

console.log('\n  in the group');
{
  const store = mem(), polls = { okAt: Date.now() };
  const ctx = { env: { ...env, SOL_BUYS: 'poll' }, store, sol: async op => (op === 'status' ? { ok: true, ...polls } : { ok: true }) };
  let id = 1;
  /* the bot keeps a group a minute in memory, so a group changed behind its
     back is written under an id it has not read yet */
  const up = (text, extra = {}, chat = -100) => handleUpdate(ctx, { update_id: ++id, message: { message_id: id, text, chat: { id: chat, type: 'supergroup', title: 'T' }, from: { id: 777, first_name: 'A' }, ...extra } });
  await up('/setup@OtherBot ' + MINT); is('a command for another bot is not ours', [methods().filter(m => m !== 'getMe'), await store.get(KEY)], [[], null]);
  await up('/setup@PumpBubbleBot ' + MINT); is('ours, however it is spelled', [(await store.get(KEY)).sym, take().length > 0], ['HELL', true]);
  const g = await store.get(KEY), K2 = 'tg:group:-102';
  await store.put(K2, { ...g, chatId: -102, style: 'bubble', react: false, whaleMin: 2500, whaleMedia: { kind: 'photo', id: 'w' }, card: false, socials: { ...g.socials, x: 'https://x.com/ours' } });
  await up('/setup ' + MINT, {}, -102); const again = await store.get(K2); take();
  is('/setup again keeps what the admins chose', [again.style, again.react, again.whaleMin, again.whaleMedia.id, again.card, again.socials.x], ['bubble', false, 2500, 'w', false, 'https://x.com/ours']);
  await up('/stop@OtherBot'); is('stopping another bot leaves this one alone', [methods().filter(m => m !== 'getMe'), (await store.get(KEY)).sym], [[], 'HELL']);
  await up('/stop'); const ask = take().find(c => c.method === 'sendMessage');
  is('/stop asks first', [/Stop posting/.test(ask.body.text), ask.body.reply_markup.inline_keyboard[0][0].callback_data, (await store.get(KEY)).sym], [true, 'cfg:stop:yes', 'HELL']);
  await up('/status'); is('/status says the alerts are running', /Buy alerts are running/.test(texts().join()), true);
  polls.okAt = Date.now() - 3600_000;
  await up('/status'); is('or that they are not', /alerts are down/.test(texts().join()), true);
  polls.okAt = Date.now();

  say = (m, b) => (m === 'sendMessage' && /BUY/.test(b.text || '') ? no('Bad Request: not enough rights to send text messages to the chat') : null);
  await up('/test'); say = () => null;
  is('a refused test says why', texts().some(t => /refused the test/.test(t) && /not enough rights/.test(t)), true);
  await store.put('tg:group:-103', { ...G, chatId: -103, media: { kind: 'animation', id: 'g' } });
  say = m => (m === 'sendAnimation' ? no('Bad Request: not enough rights to send animations to the chat') : null);
  await up('/test', {}, -103); say = () => null;
  is('a picture the group forbids: posted as text, and told', texts().some(t => /does not let me send GIFs/.test(t)), true);

  /* topics */
  const T = { message_thread_id: 31, is_topic_message: true };
  await up('/status', T); is('asked in a topic, answered in it', take().filter(c => c.method === 'sendMessage').map(c => c.body.message_thread_id), [31]);
  await up('/settings', T); const kb = take().find(c => c.method === 'sendMessage').body.reply_markup.inline_keyboard.flat();
  is('settings there offers to post there', kb.some(b => b.callback_data === 'cfg:topic'), true);
  await handleUpdate(ctx, { update_id: ++id, callback_query: { id: 'q', data: 'cfg:topic', from: { id: 777 }, message: { message_id: 9, chat: { id: -100, type: 'supergroup' }, text: 'x', ...T } } });
  is('one tap moves the buys', [(await store.get(KEY)).thread, take().some(c => c.method === 'answerCallbackQuery' && /topic/.test(c.body.text))], [31, true]);
  await up('/settings', T); is('and the button is gone', take().find(c => c.method === 'sendMessage').body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === 'cfg:topic'), false);
  await up('/status', { message_thread_id: 5 }); is('a reply chain is not a topic', take().filter(c => c.method === 'sendMessage').map(c => c.body.message_thread_id || 0), [0]);
}

console.log('\n  an admin whose lookup fails once');
{
  const store = mem(); await store.put('tg:group:-200', { ...G, chatId: -200 });
  let n = 0;
  say = m => (m === 'getChatMember' && !n++ ? no('Internal Server Error', 500) : null);
  const at = (text, uid = 888) => handleUpdate({ env, store }, { update_id: 9000 + n, message: { message_id: 1, text, chat: { id: -200, type: 'supergroup' }, from: { id: uid } } });
  await at('/minbuy 10'); is('is asked about again', [n, (await store.get('tg:group:-200')).minBuy], [2, 10]);
  n = -99; say = m => (m === 'getChatMember' && n < 0 ? no('Internal Server Error', 500) : null); take();
  await at('/minbuy 20', 889); const first = texts().join(); n = 1;
  await at('/minbuy 30', 889); is('and a failure is not remembered as a no', [/Admins only/.test(first), (await store.get('tg:group:-200')).minBuy], [true, 30]);
  say = () => null; take();
}

console.log('\n  a Base group that became a supergroup');
{
  const T = '0x' + 'ab'.repeat(20), store = mem();
  await store.put('tg:group:-300', { chatId: -300, chain: 'base', token: T, sym: 'MAC', emoji: '🔵' });
  say = (m, b) => (/^send/.test(m) && +b.chat_id === -300 ? no('Bad Request: group chat was upgraded to a supergroup chat', 400, { migrate_to_chat_id: -100300 }) : null);
  const r = await onEvmBuys({ env, store }, 'base', [{ token: T, eth: 0.1, usd: 300, tokens: 5, buyer: '', tx: '0x' + '1'.repeat(64), mcap: 1e6 }], { [T]: [-300] }, 3000);
  say = () => null; take();
  is('the alert goes out and its watcher is told', [r.sent, r.moved, r.stale], [1, [{ token: T, chatId: -300, to: -100300 }], []]);
  /* a $10K minimum: just under stays quiet, just over is posted */
  await store.put('tg:group:-301', { chatId: -301, chain: 'base', token: T, sym: 'MAC', emoji: '🔵', minBuy: 10000 });
  const buy = (usd, n) => ({ token: T, eth: 3, usd, tokens: 5, buyer: '', tx: '0x' + String(n).repeat(64), mcap: 1e6 });
  const big = await onEvmBuys({ env, store }, 'base', [buy(9999, 2), buy(10001, 3)], { [T]: [-301] }, 3000);
  const out = take().filter(c => /^send/.test(c.method));
  is('a $10,000 minimum posts the $10,001 buy and not the $9,999 one', [big.sent, out.length], [1, 1]);
}

console.log('\n  in private');
{
  const c = { env, store: mem() };
  await handleUpdate(c, { update_id: 1, message: { message_id: 1, text: '/id', chat: { id: 555, type: 'private' }, from: { id: 555 } } });
  is('/id tells people theirs, for the console\'s test', /555/.test(texts().join()), true);
  const c2 = { env, store: mem(), audience: async op => ({ ok: true, smart: op === 'isSmart', list: [] }) };
  await handleUpdate(c2, { update_id: 2, message: { message_id: 2, text: '/wallets', chat: { id: 556, type: 'private' }, from: { id: 556 } } });
  const w = texts().join(); is('the tracker names how many traders it follows, in figures', [/\$\{/.test(w), /following pump.fun’s 10 best/.test(w)], [false, true]);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
