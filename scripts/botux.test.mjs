/* ==========================================================================
   What a person sees in the bot, driven end to end against a fake Telegram.

       node scripts/botux.test.mjs

   Asked for as "when I enter the bot everything must be clear — commands
   should appear, and buttons". What is pinned:

     - the bot sets its own command lists, texts, Menu button and admin
       rights, inside Telegram's limits, once per version of them;
     - its profile photo goes up only on a bot that has none;
     - every command the "/" menu offers gets a real answer, not silence;
     - /start carries the mass-DM disclosure and the add-to-group rights;
     - Help edits one message in place instead of filling the chat;
     - anything typed that is not a command or an address gets a pointer
       back to the menu.
   ========================================================================== */

import { Audience, memoryStorage as audStore, audienceOp } from '../src/audience.mjs';
import { BOT_PROFILE, profileHash, ensureProfile, handleUpdate, mainMenu, helpScreen, DISCLOSURE, MINBUYS, MIN_PROMPT } from '../src/tgbot.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (got === want ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

/* ------------------------------------------------------- a fake Telegram */
const calls = [];
let photos = 0;
const MINT = 'HeLLqoYv5ANb8mPo1sQzXcX5HNSFTnxqh7Jr3LNrpump';
const real = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('/bot-avatar.jpg')) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200 });
  /* pump.fun as it answers since 2026-12-22: the bulk lookup, and nothing by path */
  if (u.endsWith('pump.fun/coins-v2/mints') && opts.method === 'POST') return new Response(JSON.stringify(JSON.parse(opts.body).mints.filter(m => m === MINT).map(mint => ({ mint, symbol: 'HELL', name: 'Hell', usd_market_cap: 1_580_000, complete: true }))), { status: 200 });
  const m = u.match(/api\.telegram\.org\/bot[^/]+\/(\w+)$/);
  if (!m) return new Response('{}', { status: 404 });
  const method = m[1];
  const body = opts.body instanceof FormData ? opts.body : JSON.parse(opts.body || '{}');
  calls.push({ method, body });
  const result = {
    getMe: { id: 42, is_bot: true, username: 'pumpbubblebot' },
    getUserProfilePhotos: { total_count: photos, photos: [] },
    getChatMember: { status: 'administrator', can_restrict_members: true, can_delete_messages: true },
    sendMessage: { message_id: calls.length },
    editMessageText: { message_id: 7 },
    createChatInviteLink: { invite_link: 'https://t.me/+official' },
  }[method] ?? true;
  return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
};
const mem = () => { const m = new Map(); return { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, _m: m }; };
const env = { TG_BOT_TOKEN: '1:TEST', PUBLIC_ORIGIN: 'https://pumpbubble.fun', TG_COMMUNITY: 'https://t.me/pumpbubble' };
const take = () => calls.splice(0, calls.length);

try {
  /* --------------------------------------------------------- the profile */
  console.log('\nthe profile');
  const P = BOT_PROFILE;
  is('the empty-chat text fits Telegram\'s 512', P.description.length <= 512, true);
  is('the profile line fits Telegram\'s 120', P.short.length <= 120, true);
  for (const [scope, list] of Object.entries(P.commands)) {
    const bad = list.filter(c => !/^[a-z0-9_]{1,32}$/.test(c.command) || !c.description || c.description.length > 256);
    is(`${scope}: every command is a legal name with a description`, bad.length, 0);
    is(`${scope}: has /help`, list.some(c => c.command === 'help'), true);
    is(`${scope}: no command listed twice`, new Set(list.map(c => c.command)).size, list.length);
  }
  is('private chats get /start and /stop', ['start', 'stop'].every(c => P.commands.private.some(x => x.command === c)), true);
  is('group admins get /setup and /settings', ['setup', 'settings'].every(c => P.commands.admins.some(x => x.command === c)), true);
  is('every member command is in the admins\' list too (Telegram shows only the most specific)',
    P.commands.group.every(g => P.commands.admins.some(a => a.command === g.command)), true);
  is('the guard\'s rights are asked for', P.groupRights.can_restrict_members && P.groupRights.can_delete_messages, true);
  is('and nothing it does not need', P.groupRights.can_promote_members || P.groupRights.can_change_info, false);
  is('a channel is asked for posting only', P.channelRights.can_post_messages && !P.channelRights.can_delete_messages, true);

  const store = mem();
  photos = 0;
  let r = await ensureProfile(env, store);
  let sent = take();
  const scopes = sent.filter(c => c.method === 'setMyCommands').map(c => c.body.scope.type).sort().join(',');
  is('commands go to all four scopes', scopes, 'all_chat_administrators,all_group_chats,all_private_chats,default');
  is('the empty-chat text is set', sent.some(c => c.method === 'setMyDescription' && c.body.description === P.description), true);
  is('the profile line is set', sent.some(c => c.method === 'setMyShortDescription'), true);
  is('the Menu button lists commands', sent.some(c => c.method === 'setChatMenuButton' && c.body.menu_button.type === 'commands'), true);
  is('group and channel rights are both set', sent.filter(c => c.method === 'setMyDefaultAdministratorRights').length, 2);
  const up = sent.find(c => c.method === 'setMyProfilePhoto');
  is('a bot with no photo gets ours', r.photo, 'ours');
  is('uploaded as a static JPG attachment', up && JSON.parse(up.body.get('photo')).photo, 'attach://avatar');
  is('recorded as applied', r.applied && r.ok, true);

  r = await ensureProfile(env, store);
  is('the same version is not sent again', take().length, 0);
  is('and says so', r.applied, false);

  const store2 = mem();
  photos = 1;
  r = await ensureProfile(env, store2);
  sent = take();
  is('a photo already on the bot is left alone', r.photo, 'theirs');
  is('nothing is uploaded over it', sent.some(c => c.method === 'setMyProfilePhoto'), false);
  is('the version is a stable hash', profileHash(), profileHash());

  /* ------------------------------------------------------ a private chat */
  console.log('\na private chat');
  const pm = (text, id = 1) => ({ update_id: id, message: { message_id: id, text, chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Cas' } } });
  const ctx = { env, store: mem() };
  await handleUpdate(ctx, pm('/start'));
  let msg = take().find(c => c.method === 'sendMessage');
  is('/start answers', !!msg, true);
  is('with the disclosure the mass DM depends on', msg && msg.body.text.includes(DISCLOSURE), true);
  const flat = (msg && msg.body.reply_markup.inline_keyboard.flat()) || [];
  const add = flat.find(b => b.url && b.url.includes('startgroup'));
  is('the add-to-group button asks for the guard\'s rights', !!add && /admin=delete_messages\+restrict_members/.test(add.url), true);
  is('an unsubscribe button', flat.some(b => b.callback_data === 'unsub'), true);
  is('a way into help', flat.some(b => b.callback_data === 'help:menu'), true);
  is('every button fits Telegram\'s 64-byte callback limit', flat.every(b => !b.callback_data || new TextEncoder().encode(b.callback_data).length <= 64), true);
  is('no more than two buttons a row', msg.body.reply_markup.inline_keyboard.every(row => row.length <= 2), true);
  is('the first screen is short', msg.body.text.length < 900, true);

  /* every command the "/" menu offers is answered */
  for (const c of BOT_PROFILE.commands.private) {
    if (c.command === 'stop') continue;   // forgets the user; checked below
    await handleUpdate(ctx, pm('/' + c.command));
    const out = take().filter(x => x.method === 'sendMessage');
    const text = out.map(x => x.body.text).join(' ');
    is(`/${c.command} gets a real answer`, out.length > 0 && !/don’t know that command/.test(text), true);
  }
  await handleUpdate(ctx, pm('/stop'));
  is('/stop confirms', take().some(x => x.method === 'sendMessage' && /nothing more from me/.test(x.body.text)), true);

  await handleUpdate(ctx, pm('/frobnicate'));
  msg = take().find(c => c.method === 'sendMessage');
  is('an unknown command points at the menu', msg && msg.body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === 'menu'), true);

  await handleUpdate(ctx, pm('hello?'));
  msg = take().find(c => c.method === 'sendMessage');
  is('plain text is answered, not ignored', !!msg && /Paste a token address/.test(msg.body.text), true);
  await handleUpdate(ctx, pm('7V4vYUApSWg1CWBHSxaE'));
  msg = take().find(c => c.method === 'sendMessage');
  is('half an address says so', !!msg && /part of an address/.test(msg.body.text), true);

  /* help edits the message it was opened from */
  await handleUpdate(ctx, { update_id: 90, callback_query: { id: 'q1', data: 'help:group', from: { id: 555 }, message: { message_id: 7, chat: { id: 555, type: 'private' }, text: 'x' } } });
  const ed = take().find(c => c.method === 'editMessageText');
  is('a help topic replaces the menu in place', !!ed && ed.body.message_id === 7, true);
  is('the group guide starts with the add button', ed && ed.body.reply_markup.inline_keyboard[0][0].url.includes('startgroup'), true);
  is('and says where /setup goes', ed && ed.body.text.includes('/setup'), true);
  is('every topic has a way back', ['menu', 'group', 'wallets', 'traders', 'callers', 'promote', 'privacy']
    .every(t => helpScreen(env, { username: 'pumpbubblebot' }, t).keyboard.flat().some(b => b.callback_data === 'menu')), true);
  is('an unknown topic falls back to the topic list', helpScreen(env, null, 'nope').text, helpScreen(env, null, 'menu').text);
  is('the safety topic warns about fake verifications', /never ask for a private key/.test(helpScreen(env, null, 'privacy').text), true);

  /* ------------------------------------------------------------- a group */
  console.log('\na group');
  const gm = (text, id = 200) => ({ update_id: id, message: { message_id: id, text, chat: { id: -100123, type: 'supergroup', title: 'Test' }, from: { id: 777, first_name: 'Admin' } } });
  await handleUpdate(ctx, gm('/help'));
  msg = take().find(c => c.method === 'sendMessage');
  is('/help in a group lists admin and member commands', !!msg && /Admins/.test(msg.body.text) && /Everyone/.test(msg.body.text), true);
  for (const c of BOT_PROFILE.commands.admins) {
    if (c.command === 'setup' || c.command === 'stop') continue;   // setup resolves a token; stop removes the group
    await handleUpdate(ctx, gm('/' + c.command));
    is(`/${c.command} in a group gets an answer`, take().some(x => x.method === 'sendMessage'), true);
  }
  await handleUpdate(ctx, { update_id: 300, my_chat_member: { chat: { id: -100123, type: 'supergroup' }, from: { id: 777 }, date: 1,
    old_chat_member: { status: 'left', user: { id: 42 } }, new_chat_member: { status: 'administrator', user: { id: 42 } } } });
  msg = take().find(c => c.method === 'sendMessage');
  is('being added to a group says what to do next', !!msg && msg.body.text.includes('/setup') && msg.body.text.includes('Type /'), true);

  /* A /setup that broke half-way said nothing at all (2026-10-16: "I can't set
     a new token") — the webhook swallows errors. Now it says what failed. */
  console.log('\nsetting up a token');
  const full = { ...mem(), put: async () => { throw new Error('KV put() limit exceeded for the day.'); } };
  await handleUpdate({ env, store: full }, gm('/setup ' + MINT, 400));
  msg = take().find(c => c.method === 'sendMessage');
  is('a setup that fails says so, and why', !!msg && msg.body.text.includes('Setup did not finish') && msg.body.text.includes('limit exceeded'), true);
  is('and never prints the bot token', !!msg && !msg.body.text.includes('1:TEST'), true);
  const gctx = { env, store: mem() };
  await handleUpdate(gctx, gm('/setup ' + MINT, 401));
  msg = take().find(c => c.method === 'sendMessage');
  is('a setup that works confirms the token', !!msg && msg.body.text.includes('Tracking <b>HELL</b>'), true);
  /* added through t.me/<bot>?startgroup=setup_<mint>: set up with nothing typed */
  const actx = { env, store: mem() };
  await handleUpdate(actx, gm('/start@pumpbubblebot setup_' + MINT, 402));
  msg = take().find(c => c.method === 'sendMessage');
  is('a group added with a token in the link sets itself up', !!msg && msg.body.text.includes('Tracking <b>HELL</b>'), true);
  await handleUpdate(actx, gm('/start setup_nope', 403));
  msg = take().find(c => c.method === 'sendMessage');
  is('a link without a real address is only help', !!msg && /Admins/.test(msg.body.text) && !msg.body.text.includes('Tracking'), true);
  /* 2026-12-10: pasting the address is the setup; the group is told it got
     free taps and invited to tap; /tap shows where it stands */
  console.log('\npaste to set up, and the tap invite');
  const { Arena, arenaOp, BOT_BONUS: BONUS } = await import('../src/taps.mjs');
  const AR = Arena.from(null);
  /* a chat of its own: group configs are memoised per isolate, and -100123 is set up above */
  const gm2 = (text, id) => ({ update_id: id, message: { message_id: id, text, chat: { id: -100555, type: 'supergroup', title: 'Fresh' }, from: { id: 777, first_name: 'Admin' } } });
  const tctx = { env, store: mem(), arena: async (op, b = {}) => arenaOp(AR, op, b) };
  await handleUpdate(tctx, gm2(MINT, 410));
  let psent = take().filter(c => c.method === 'sendMessage').map(c => c.body);
  is('an admin pasting an address in a new group sets it up', psent.some(b => b.text.includes('Tracking <b>HELL</b>')), true);
  const inv = psent.find(b => b.text.includes('free taps'));
  is('the group is told it got the free taps', !!inv && inv.text.includes(BONUS + ' free taps'), true);
  is('and invited to tap, with the rewards', !!inv && inv.text.includes('free ad slot') && inv.text.includes('golden bubble'), true);
  is('with one button to the token in Tap wars', !!inv && inv.reply_markup.inline_keyboard[0][0].url.includes('source=taps&pin=' + MINT), true);
  is('and its coin may win from that moment', AR.state().tokens.find(r => r.key === MINT).lock === 'bot', false);
  is('no gold is given away any more', ((await tctx.store.get('boosts')) || []).length, 0);
  await handleUpdate(tctx, gm2('/setup ' + MINT, 411));
  psent = take().filter(c => c.method === 'sendMessage').map(c => c.body);
  is('a second setup gives no second gift', psent.some(b => b.text.includes('free taps')), false);
  await handleUpdate(tctx, gm2('Fx7Kj1mWYkbP1TcQy2fV2aJ8w3bZhfzW2M1Y8Lr4pump', 412));
  is('a pasted address in a set-up group moves nothing', take().some(c => c.method === 'sendMessage'), false);
  await handleUpdate(tctx, gm2('/tap', 413));
  const tp = take().find(c => c.method === 'sendMessage');
  is('/tap says where the token stands', !!tp && tp.body.text.includes(BONUS + ' taps') && tp.body.text.includes('#1'), true);
  await handleUpdate({ env, store: mem() }, { update_id: 414, message: { message_id: 414, text: '/tap', chat: { id: -100556, type: 'supergroup', title: 'New' }, from: { id: 778 } } });
  const tp2 = take().find(c => c.method === 'sendMessage');
  is('/tap before a setup says how to set up', !!tp2 && /paste its contract address/.test(tp2.body.text), true);
  /* the Launch Kit's creator, with the one-time code: the group becomes the token's official one */
  const { LaunchBook, launchOp } = await import('../src/launch.mjs');
  const lm = new Map(), LB = new LaunchBook({ get: async k => lm.get(k), put: async (k, v) => { lm.set(k, v); } });
  const lctx = { env, store: mem(), launch: (op, body = {}) => launchOp(LB, { ...body, op }) };
  const { code } = await launchOp(LB, { op: 'newClaim', mint: MINT });
  await handleUpdate(lctx, gm('/start@pumpbubblebot launch_' + code, 404));
  const said = take().filter(c => c.method === 'sendMessage').map(c => c.body.text).join(' | ');
  is("the creator's code sets the group up for the token", said.includes('Tracking <b>HELL</b>'), true);
  is('and makes it the official group', said.includes('official $HELL group'), true);
  is("the token's own Telegram link now opens it", (await launchOp(LB, { op: 'links', mint: MINT })).links.invite, 'https://t.me/+official');
  await handleUpdate(lctx, gm('/start launch_' + code, 405));
  msg = take().find(c => c.method === 'sendMessage');
  is('the same code twice is refused', !!msg && /used already/.test(msg.body.text), true);
  for (const [i, cmd] of ['/status', '/emoji 🔥', '/step 10', '/minbuy 5', '/settings', '/media', '/x https://x.com/hell', '/test', '/stop'].entries()) {
    await handleUpdate(gctx, gm(cmd, 410 + i));
    is(`${cmd.split(' ')[0]} on a set-up group gets an answer`, take().some(x => x.method === 'sendMessage'), true);
  }

  /* ------------------------------------------- the minimum buy, up to $10K and past it */
  console.log('\nthe minimum buy');
  const min = async () => (await gctx.store.get('tg:group:-100123')).minBuy;
  const typed = async (text, id) => { await handleUpdate(gctx, gm(text, id)); return (take().find(x => x.method === 'sendMessage') || { body: { text: '' } }).body.text; };
  is('/minbuy 10k is ten thousand', String([/Hiding buys under \$10,000/.test(await typed('/minbuy 10k', 430)), await min()]), String([true, 10000]));
  is('/minbuy with nothing, or a word, changes nothing and says what is set', String([/Now: \$10,000/.test(await typed('/minbuy', 431)), /Now: \$10,000/.test(await typed('/minbuy lots', 432)), await min()]), String([true, true, 10000]));
  is('/minbuy 0 shows every buy', String([/every buy/.test(await typed('/minbuy 0', 433)), await min()]), String([true, 0]));
  const tap = data => handleUpdate(gctx, { update_id: 434, callback_query: { id: 'qm', data, from: { id: 777, first_name: 'Admin' }, message: { message_id: 9, chat: { id: -100123, type: 'supergroup' }, text: 'x' } } });
  await tap('cfg:min:' + MINBUYS.indexOf(10000)); take();
  is('the $10,000 button sets it', await min(), 10000);
  await tap('cfg:min:own');
  const ask = take().find(x => x.method === 'sendMessage');
  is('Other asks for an amount, and opens the reply box', String([ask.body.text.startsWith(MIN_PROMPT), ask.body.reply_markup.force_reply]), String([true, true]));
  const answer = (text, id, from) => { const u = gm(text, id); u.message.reply_to_message = { text: ask.body.text, from }; return u; };
  const bot = { id: 42, is_bot: true };
  await handleUpdate(gctx, answer('25k', 435, bot)); take();
  is('the reply sets it', await min(), 25000);
  await handleUpdate(gctx, answer('5', 436, { id: 4242, is_bot: true })); take();
  is('a reply to some other bot does not', await min(), 25000);

  /* ------------------------------------------- the DM list and the captcha */
  console.log('\nthe DM list and the captcha');
  const AUD = new Audience(audStore());
  const dctx = { env, store: mem(), audience: async (op, b = {}) => audienceOp(AUD, { ...b, op }) };
  await handleUpdate(dctx, { update_id: 500, message: { message_id: 500, text: '/start v_m100777', chat: { id: 901, type: 'private' }, from: { id: 901, first_name: 'Vee', username: 'vee_cat' } } });
  take();
  let row = (await AUD.list({ newest: true })).rows[0];
  is('a captcha Start puts the member on the list', !!row && row.id === 901 && row.src === 'v', true);
  is('credited to the group it came from', row && row.via, -100777);
  is('with the name they show', row && row.user, 'vee_cat');
  await handleUpdate(dctx, { update_id: 501, message: { message_id: 501, text: '/start', chat: { id: 902, type: 'private' }, from: { id: 902, first_name: 'Pee' } } });
  take();
  row = (await AUD.list({ newest: true })).rows[0];
  is('a plain Start belongs to no group', row.id === 902 && row.via === undefined && row.src === 'start', true);
  /* switching the captcha on for the first time starts it in private chat */
  await dctx.store.put('tg:group:-100555', { sym: 'CAP', mint: MINT, chain: 'solana' });
  await handleUpdate(dctx, { update_id: 502, callback_query: { id: 'q2', data: 'cfg:gcap', from: { id: 777 }, message: { message_id: 9, chat: { id: -100555, type: 'supergroup', title: 'Cap' }, text: 'x' } } });
  take();
  let gcfg = await dctx.store.get('tg:group:-100555');
  is('a new captcha verifies in private chat by default', !!(gcfg.guard && gcfg.guard.captcha && gcfg.guard.dm), true);
  await handleUpdate(dctx, { update_id: 503, callback_query: { id: 'q3', data: 'cfg:gdm', from: { id: 777 }, message: { message_id: 9, chat: { id: -100555, type: 'supergroup', title: 'Cap' }, text: 'x' } } });
  await handleUpdate(dctx, { update_id: 504, callback_query: { id: 'q4', data: 'cfg:gcap', from: { id: 777 }, message: { message_id: 9, chat: { id: -100555, type: 'supergroup', title: 'Cap' }, text: 'x' } } });
  await handleUpdate(dctx, { update_id: 505, callback_query: { id: 'q5', data: 'cfg:gcap', from: { id: 777 }, message: { message_id: 9, chat: { id: -100555, type: 'supergroup', title: 'Cap' }, text: 'x' } } });
  take();
  gcfg = await dctx.store.get('tg:group:-100555');
  is('an admin who turned it off keeps it off', !!(gcfg.guard.captcha && gcfg.guard.dm === false), true);

  /* --------------------------------------------------------- the menu text */
  const m = mainMenu(env, { username: 'pumpbubblebot' });
  is('the menu offers the map and the community', m.keyboard.flat().some(b => b.url === 'https://pumpbubble.fun') && m.keyboard.flat().some(b => b.url === 'https://t.me/pumpbubble'), true);
} finally {
  globalThis.fetch = real;
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
