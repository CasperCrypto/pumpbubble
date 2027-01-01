/* ==========================================================================
   The join captcha, on by default (src/captcha.mjs, src/guard.mjs, tgbot.mjs).

       node scripts/captcha.test.mjs

   A pretend Telegram that keeps who is in the group and who may write, so the
   flows are the real ones: a group sets a coin up, somebody joins, verifies in
   private and can write. What must hold: nobody is removed by the default,
   nobody stays muted when it is switched off, an admin's own mute is never
   lifted by it, and it gives way to Rose or Safeguard.
   ========================================================================== */

import { Guard, memoryGuard, KEEP_MS, ASK_MS, ASK_MAX, KEEP_MAX, BATCH } from '../src/guard.mjs';
import { otherGuard, capState, switchOn, switchOff, stoodAside, SAY, CAP_TEXT, CAP_URL } from '../src/captcha.mjs';
import { handleUpdate, guardExpire, leaveGroup } from '../src/tgbot.mjs';
import { cleanMessage, fill } from '../src/announce.mjs';
import { READY } from '../src/composer.mjs';

let pass = 0, fail = 0;
const is = (n, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x === y) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}  — got ${x}, want ${y}`); } };
const ok = (n, v) => is(n, !!v, true);
const T = 1_800_000_000_000, MIN = 60_000;

console.log('\nthe rules');
{
  const g = new Guard({ chatId: -1 });
  const a = g.join(1, T, { captcha: true, keep: true });
  is('a newcomer waits, and the message goes up', [a.captcha, a.keep, a.post], [true, true, true]);
  is('the same join told twice is one', g.join(1, T + 1000, { captcha: true, keep: true }), { dup: true });
  is('first message: nothing to take down', g.ask(1, 101, T).drop, []);
  const p = g.peek(1, T + MIN);
  is('eight emoji, dealt when they open the chat', [p.ok, p.options.length, p.options.includes(p.target)], [true, 8, true]);
  is('the same eight when they look again', g.peek(1, T + MIN).options, p.options);
  const bad = p.options.findIndex(e => e !== p.target);
  is('a miss', g.answer(1, bad, T + MIN).result, 'wrong');
  is('two misses: wait, not out', [g.answer(1, bad, T + MIN).result, g.peek(1, T + MIN + 1000).wait > 50, Object.keys(g.pending)], ['again', true, ['1']]);
  is('an old keyboard after that does nothing', g.answer(1, 0, T + MIN + 2000).result, 'again');
  const q = g.peek(1, T + 3 * MIN);
  is('a minute later, new ones; right is in, and the message goes', [g.answer(1, q.options.indexOf(q.target), T + 3 * MIN), g.asks], [{ result: 'ok', msg: undefined, drop: [101] }, []].map(x => x));
}
{
  const g = new Guard({ chatId: -1 });
  for (let i = 1; i <= 4; i++) { g.join(i, T + i * 1000, { captcha: true, keep: true }); g.ask(i, 100 + i, T + i * 1000); }
  const win = (u, t) => { const q = g.peek(u, t); return g.answer(u, q.options.indexOf(q.target), t).drop; };
  is('their own message goes, the others’ stay', win(2, T + MIN), [102]);
  g.join(5, T + ASK_MS + 5000, { captcha: true, keep: true });
  is('old ones go when a new one is up', g.ask(5, 105, T + ASK_MS + 5000).drop, [101, 103, 104]);
  is('the last one stays while others need its button', win(5, T + ASK_MS + 6000), []);
  is('and goes with the last of them', [win(1, T + ASK_MS + 7000), win(3, T + ASK_MS + 7000), win(4, T + ASK_MS + 7000)], [[], [], [105]]);
}
{
  const g = new Guard({ chatId: -1 }); let posts = 0;
  for (let i = 0; i < 200; i++) if (g.join(i + 1, T + i * 100, { captcha: true, keep: true }).post) { posts++; g.ask(i + 1, 1000 + i, T + i * 100); }
  is('a raid of 200 in 20 seconds: five messages, and everybody muted', [posts, Object.keys(g.pending).length, g.asks.length], [ASK_MAX, 200, ASK_MAX]);
  const o = g.open({ take: 10 });
  is('switched off: ten now, the rest by the clock', [o.ids.length, o.left, o.drop.length, g.nextDue()], [10, 190, 5, 1]);
  const back = Guard.from(JSON.parse(JSON.stringify(g.toJSON()))); let n = 0, runs = 0;
  while (back.free.length) { n += back.freed().length; runs++; }
  is('all of them, a batch a run, after a restart too', [n, runs, back.nextDue()], [190, Math.ceil(190 / BATCH), 0]);
}
{
  const g = new Guard({ chatId: -1 });
  for (let i = 1; i <= KEEP_MAX + 5; i++) g.join(i, T + i, { captcha: true, keep: true });
  is('a list that cannot grow without end', [Object.keys(g.pending).length, '1' in g.pending, String(KEEP_MAX + 5) in g.pending], [KEEP_MAX, false, true]);
  is('a week on, Telegram has lifted the mutes: nobody is removed', [g.expired(T + KEEP_MS + MIN).length, Object.keys(g.pending).length], [0, 0]);
  const h = new Guard({ chatId: -1 });
  for (let i = 1; i <= 50; i++) h.join(i, T, { captcha: true, ttlMin: 2 });
  is('the strict way: fifty at once go in batches one run can pay for', [h.expired(T + 3 * MIN).length, h.expired(T + 3 * MIN).length, h.expired(T + 3 * MIN).length], [20, 20, 10]);
}
{
  const g = new Guard({ chatId: -1 });
  is('muted when they walked in, not by us: left alone', g.join(9, T, { captcha: true, keep: true, muted: true }), { ok: true, captcha: false, leave: true });
  g.join(8, T, { captcha: true, keep: true });
  is('muted by us, left and came back: asked again', g.join(8, T + 2 * MIN, { captcha: true, keep: true, muted: true }).captcha, true);
  is('another bot mutes a newcomer of ours', g.other(8, T + 30_000).ok, true);
  is('or did so first', [g.other(7, T).ok, g.join(7, T + 500, { captcha: true, keep: true }).other], [false, true]);
  g.join(6, T, { captcha: true, keep: true });
  is('a mute days later is moderation, not a captcha', g.other(6, T + 3 * 864e5).ok, false);
}
{
  const bot = (username, r = true, id = 5) => ({ status: 'administrator', can_restrict_members: r, user: { id, is_bot: true, username } });
  is('the bots at the door are known by name', ['MissRose_bot', 'safeguard', 'SafeguardRobot', 'GroupHelpBot', 'shieldy_bot', 'combot', 'join_captcha_bot'].filter(n => !otherGuard([bot(n)], 42)), []);
  is('a buy bot is not one, nor one that cannot mute, nor us, nor a person', [otherGuard([bot('BobbyBuyBot'), bot('MissRose_bot', false), bot('guard_bot', true, 42), { status: 'creator', user: { id: 1, username: 'rose' } }], 42), otherGuard(null, 42)], ['', '']);
  is('states', [undefined, switchOn(null, true), { captcha: true }, { auto: 'wait' }, switchOff({}), stoodAside(null, 'MissRose_bot'), { welcome: true }].map(capState), ['off', 'private', 'in group', 'waits', 'no', 'other', 'off']);
  is('new: private chat, nobody removed', [switchOn(null).dm, switchOn(null).kick], [true, false]);
  is('one from before keeps its way', [switchOn({ captcha: false, dm: false }).dm, switchOn({ captcha: false }).kick], [false, undefined]);
  is('off because of another bot, turned on later: nobody removed either', switchOn(stoodAside(null, 'safeguard')).kick, false);
}

/* ------------------------------------------------------ a pretend Telegram */
const MINT = '9cRCn9rGT8V2imeM2BaKs13yhMEais3ruM3rPvTGpump', BOT = 42, OWNER = 777;
let calls = [], people = new Map(), admins = [], rights = { status: 'administrator', can_restrict_members: true, can_delete_messages: true }, seq = 500, ctx;
const real = globalThis.fetch;
const reply = (result, good = true) => new Response(JSON.stringify(good ? { ok: true, result } : { ok: false, description: result }), { status: good ? 200 : 400, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.includes('api.telegram.org')) {
    if (/coins-v2\/mints/.test(u)) return new Response(JSON.stringify([{ mint: MINT, symbol: 'HELL', name: 'Hell Cat', usd_market_cap: 50000, complete: true, image_uri: '', pump_swap_pool: '' }]), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 404 });
  }
  const method = u.split('/').pop(), b = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : {};
  calls.push({ method, ...b });
  if (method === 'getMe') return reply({ id: BOT, username: 'pumpbubblebot' });
  if (method === 'getChatAdministrators') return reply([{ status: 'creator', user: { id: OWNER } }, ...(b.return_bots ? admins : [])]);
  if (method === 'getChatMember') return reply(b.user_id === BOT ? { user: { id: BOT }, ...rights } : b.user_id === OWNER ? { status: 'creator', user: { id: OWNER } } : { user: { id: b.user_id }, ...(people.get(b.user_id) || { status: 'left' }) });
  if (method === 'getChatMemberCount') return reply(120);
  if (method === 'getChat') return reply({ id: b.chat_id, title: 'Hell Cats', type: 'supergroup' });
  if (method === 'restrictChatMember') {
    if (!rights.can_restrict_members) return reply('Bad Request: not enough rights to restrict/unrestrict chat member', false);
    const may = b.permissions.can_send_messages; people.set(b.user_id, may ? { status: 'member' } : { status: 'restricted', is_member: true, can_send_messages: false, until: b.until_date }); return reply(true);
  }
  if (method === 'banChatMember') { people.set(b.user_id, { status: 'kicked' }); return reply(true); }
  if (/^send|^edit/.test(method)) return reply({ message_id: ++seq });
  return reply(true);
};
const store = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { v === null ? m.delete(k) : m.set(k, v); }, getMany: async ks => ks.map(k => m.get(k) ?? null) }; };
let G = -100900, n = 1;
const group = () => { G -= 1; return { id: G, type: 'supergroup', title: 'Hell Cats' }; };
const fresh = () => { const s = store(); ctx = { env: { TG_BOT_TOKEN: 't', IMG_SECRET: 'x' }, store: s, guard: memoryGuard(), audience: async () => ({ ok: true }) }; return s; };
const take = () => { const c = calls; calls = []; return c; };
const quiet = async f => { const l = console.log; console.log = () => {}; try { return await f(); } finally { console.log = l; } };
const text = (chat, t, from = OWNER) => quiet(() => handleUpdate(ctx, { update_id: n++, message: { message_id: n, text: t, chat, from: { id: from, first_name: 'F' } } }));
const press = (chat, data, from = OWNER, kb = null) => quiet(() => handleUpdate(ctx, { update_id: n++, callback_query: { id: 'q' + n, data, from: { id: from, first_name: 'F' }, message: { message_id: 77, chat, text: 'x', ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}) } } }));
/* somebody joins: Telegram tells it twice, as the service line and as a member update */
const joins = async (chat, id, { from = id, was = { status: 'left' }, extra = {}, now = { status: 'member' } } = {}) => {
  people.set(id, now); const u = { id, first_name: 'N' + id }, by = typeof from === 'object' ? from : { id: from, first_name: 'F' };
  await quiet(() => handleUpdate(ctx, { update_id: n++, message: { message_id: n, chat, from: by, new_chat_members: [u] } }));
  await quiet(() => handleUpdate(ctx, { update_id: n++, chat_member: { chat, from: by, date: 1, old_chat_member: { user: u, ...was }, new_chat_member: { user: u, ...now }, ...extra } }));
};
const mutedBy = (chat, id, from) => quiet(() => handleUpdate(ctx, { update_id: n++, chat_member: { chat, from, date: 1, old_chat_member: { user: { id }, ...people.get(id) }, new_chat_member: { user: { id }, status: 'restricted', is_member: true, can_send_messages: false } } }));
const pm = { id: 0, type: 'private' };
const code = chat => 'v_m' + -chat.id;
const verify = async (chat, id, right = true) => {
  calls = [];
  await text({ ...pm, id }, '/start ' + code(chat), id);
  const m = calls.find(c => c.method === 'sendMessage'); if (!m || !/Tap the/.test(m.text)) return m ? m.text : '';
  const e = /Tap the (\S+) below/.exec(m.text)[1], b = m.reply_markup.inline_keyboard.flat().find(x => (x.text === e) === right);
  await press({ ...pm, id }, b.callback_data, id);
  return m.text;
};
const can = id => people.get(id).status;
const cfg = chat => ctx.store.get('tg:group:' + chat.id);
const said = cs => cs.filter(c => c.method === 'sendMessage').map(c => c.text).join('\n---\n');
const KB = cs => cs.filter(c => c.reply_markup && c.reply_markup.inline_keyboard).flatMap(c => c.reply_markup.inline_keyboard.flat());

try {
  console.log('\na new group');
  {
    fresh(); const c = group();
    await text(c, '/setup ' + MINT); let t = take();
    ok('the captcha is on from the setup', (await cfg(c)).guard.captcha && (await cfg(c)).guard.auto === 1);
    ok('said so, and that verifying brings our news', said(t).includes(SAY.on) && /pumpbubble news/.test(SAY.on));
    ok('with the button to turn it off', KB(t).some(b => b.callback_data === 'cfg:gset:0'));
    await joins(c, 11); t = take();
    is('somebody joins: muted, a week at most, one message', [can(11), Math.round((people.get(11).until * 1000 - Date.now()) / 864e5), t.filter(x => x.method === 'sendMessage').length], ['restricted', 7, 1]);
    ok('it opens the private chat, and promises no removal', KB(t)[0].url.endsWith('?start=' + code(c)) && !/min/.test(said(t)));
    const shown = await verify(c, 11);
    ok('the private chat says what Start means', /adds you to pumpbubble updates/.test(shown));
    is('verified: they can write', can(11), 'member');
    const done = take().find(x => x.method === 'editMessageText');
    ok('told so, with the way off the list beside it', /Verified/.test(done.text) && done.reply_markup.inline_keyboard.flat().some(b => b.callback_data === 'unsub'));
    await joins(c, 12); await verify(c, 12, false); calls = []; await press({ ...pm, id: 12 }, 'vcap:m' + -c.id + ':99', 12);
    is('two wrong: still in the group', [can(12), /Wait a minute/.test(take().filter(x => x.method === 'editMessageText').pop().text)], ['restricted', true]);
    ok('and too early again is told how long', /Wait \d+ seconds/.test(await verify(c, 12)));
    await joins(c, 13, { from: OWNER }); is('an admin added them by hand: not asked', can(13), 'member');
    await joins(c, 14, { from: { id: 99, is_bot: true, username: 'somebot' }, extra: { via_join_request: true } }); is('let in by another bot: not asked', can(14), 'member');
    await joins(c, 15, { extra: { invite_link: { creator: { id: 98, is_bot: true } } } }); is('through another bot’s own link: not asked', can(15), 'member');
    await joins(c, 16, { extra: { invite_link: { creator: { id: BOT, is_bot: true } } } }); is('through a link of ours: asked', can(16), 'restricted');
    await joins(c, 17, { was: { status: 'restricted', is_member: false, can_send_messages: false }, now: { status: 'restricted', is_member: true, can_send_messages: false } });
    is('an admin muted them, they left and came back: still muted, and no way round it', [can(17), /Nothing to verify/.test(await verify(c, 17))], ['restricted', true]);
    take(); await press(c, 'cfg:gset:0', 4444); is('a member cannot turn it off', [(await cfg(c)).guard.captcha, /Only group admins/.test(calls.find(x => x.method === 'answerCallbackQuery').text)], [true, true]);
    take(); await press(c, 'cfg:gset:0', OWNER, [[{ text: 'Settings', callback_data: 'cfg:main' }], [{ text: 'Turn captcha off', callback_data: 'cfg:gset:0' }]]); t = take();
    is('an admin can, in one tap: everybody waiting may write, but not the one an admin muted', [(await cfg(c)).guard.captcha, can(12), can(16), can(17)], [false, 'member', 'member', 'restricted']);
    is('only the button changes', t.find(x => x.method === 'editMessageReplyMarkup').reply_markup.inline_keyboard.flat().map(b => b.callback_data), ['cfg:main', 'cfg:gset:1']);
    await joins(c, 18); is('and then nobody is asked', can(18), 'member');
    take(); await text(c, '/setup ' + MINT); ok('set up again: their no stands, and is not argued with', (await cfg(c)).guard.captcha === false && !/captcha/i.test(said(take())));
  }

  console.log('\nno rights yet');
  {
    fresh(); const c = group(); rights = { status: 'member' };
    await text(c, '/setup ' + MINT); let t = take();
    ok('said what it needs', (await cfg(c)).guard.auto === 'wait' && said(t).includes('Ban users'));
    await joins(c, 21); is('nobody is muted meanwhile', can(21), 'member');
    rights = { status: 'administrator', can_restrict_members: true, can_delete_messages: true }; take();
    const up = { chat: c, from: { id: OWNER }, date: 1, old_chat_member: { status: 'member', user: { id: BOT } }, new_chat_member: { ...rights, user: { id: BOT } } };
    await quiet(() => handleUpdate(ctx, { update_id: n++, my_chat_member: up })); t = take();
    ok('made an admin: on by itself, and says so', (await cfg(c)).guard.captcha && said(t).includes(SAY.on));
    await joins(c, 22); is('and works', can(22), 'restricted');
    await quiet(() => handleUpdate(ctx, { update_id: n++, my_chat_member: up })); ok('once', !said(take()).includes(SAY.on));
    fresh(); const d = { ...group(), type: 'group' };
    await text(d, '/setup ' + MINT); is('a basic group cannot have one: it waits', (await cfg(d)).guard.auto, 'wait');
    take(); await press(d, 'cfg:gset:1'); ok('and the button says why', /only in supergroups/.test(calls.find(x => x.method === 'answerCallbackQuery').text));
  }

  console.log('\nRose or Safeguard is there');
  {
    fresh(); const c = group(); admins = [{ status: 'administrator', can_restrict_members: true, user: { id: 7, is_bot: true, username: 'MissRose_bot' } }];
    await text(c, '/setup ' + MINT); const t = take();
    is('seen among the admins: ours stays off, and says why', [(await cfg(c)).guard.captcha, (await cfg(c)).guard.aside, said(t).includes('@MissRose_bot')], [false, 'MissRose_bot', true]);
    await joins(c, 31); is('nobody is asked twice', can(31), 'member');
    await press(c, 'cfg:gset:1'); await joins(c, 32); is('an admin wants ours anyway: on', can(32), 'restricted');
    await mutedBy(c, 32, { id: 7, is_bot: true, username: 'MissRose_bot' }); is('and then it stays on', (await cfg(c)).guard.captcha, true);
    admins = [];
    fresh(); const d = group(); await text(d, '/setup ' + MINT); await joins(d, 33); await joins(d, 34); take();
    await mutedBy(d, 34, { id: BOT, is_bot: true, username: 'pumpbubblebot' }); is('our own mute is not another bot', (await cfg(d)).guard.captcha, true);
    await mutedBy(d, 34, { id: 8, is_bot: true, username: 'door_keeper' }); const u = take();
    is('one we did not know mutes a newcomer: ours gives way', [(await cfg(d)).guard.captcha, (await cfg(d)).guard.aside, said(u).includes('@door_keeper already checks')], [false, 'door_keeper', true]);
    is('their mute is theirs to lift; who waited for ours may write', [can(34), can(33)], ['restricted', 'member']);
  }

  console.log('\na group from before');
  {
    fresh(); const c = group(); await ctx.store.put('tg:group:' + c.id, { sym: 'HELL', mint: MINT, chain: 'solana', at: 1 });
    await joins(c, 41); is('nothing changes by itself', can(41), 'member');
    await text(c, '/setup ' + MINT); const t = take();
    ok('run again, /setup offers it', !((await cfg(c)).guard || {}).captcha && KB(t).some(b => b.callback_data === 'cfg:gset:1'));
    await press(c, 'cfg:gset:1'); await joins(c, 42); is('one tap', [(await cfg(c)).guard.captcha, can(42)], [true, 'restricted']);
    await text(c, '/stop'); await press(c, 'cfg:stop:yes'); is('/stop lets everybody go', [await cfg(c), can(42)], [null, 'member']);
    await text(c, '/setup ' + MINT); await joins(c, 43); take();
    await quiet(() => leaveGroup(ctx, c.id)); is('so does taking the bot out from the console, before it leaves', [can(43), calls.map(x => x.method).filter(m => /restrict|leave/.test(m))], ['member', ['restrictChatMember', 'leaveChat']]);
    rights = { status: 'member' }; fresh(); const d = group(); await ctx.store.put('tg:group:' + d.id, { sym: 'HELL', mint: MINT, chain: 'solana', at: 1 });
    await press(d, 'cfg:gset:1'); ok('pressed without the rights: it waits for them', (await cfg(d)).guard.asked === 1 && /by itself/.test(calls.find(x => x.method === 'answerCallbackQuery').text));
    rights = { status: 'administrator', can_restrict_members: true, can_delete_messages: true }; admins = [{ status: 'administrator', user: { id: 7, is_bot: true, username: 'MissRose_bot' } }];
    await joins(d, 44); is('then it is on, as they asked, Rose or not', [(await cfg(d)).guard.captcha, can(44)], [true, 'restricted']); admins = [];
  }

  console.log('\nthe strict way');
  {
    fresh(); const c = group(); await ctx.store.put('tg:group:' + c.id, { sym: 'HELL', mint: MINT, chain: 'solana', guard: { captcha: true, dm: true, ttl: 2 } });
    take(); await joins(c, 51); ok('a captcha from before keeps its clock', /You have 2 min/.test(said(calls)));
    people.set(52, { status: 'restricted', is_member: true, can_send_messages: false });
    await joins(c, 52, { now: people.get(52) }); is('and does not unmute whom an admin muted', /Nothing to verify/.test(await verify(c, 52)), true);
    await press(c, 'cfg:gkick'); is('its admins can stop the removing', (await cfg(c)).guard.kick, false);
    take(); await guardExpire(ctx.env, c.id, [{ uid: 51, msg: 9 }], []); is('the clock removes', can(51), 'kicked');
    await guardExpire(ctx.env, c.id, [], [52]); is('or lets go', can(52), 'member');
  }

  console.log('\nthe offer from the console');
  {
    const r = READY.find(x => x.pick === 'nocap'), { m, error } = cleanMessage(r.groups, { to: 'groups' });
    is('the ready message can be sent', error, undefined);
    const f = fill(m, { sym: 'HELL', address: MINT });
    is('its button turns the captcha on, and is no link', f.buttons, [[{ text: '🛡 Turn on captcha', style: 'success', callback_data: 'cfg:gset:1' }]]);
    is('a group with no coin does not get the button', fill(m, null).buttons, []);
    ok('not to people', /only works in a message to groups/.test(cleanMessage({ html: 'x', buttons: [[{ text: 'a', url: CAP_URL }]] }, { to: 'people' }).error));
    ok('says what it does to their members, and the news', /verify/.test(CAP_TEXT) && /Nobody gets removed/.test(CAP_TEXT) && /pumpbubble news/.test(CAP_TEXT));
  }
} finally { globalThis.fetch = real; }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
