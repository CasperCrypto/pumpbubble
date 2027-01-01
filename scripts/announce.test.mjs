/* ==========================================================================
   A message from the console, to the DM list or to groups.

       node scripts/announce.test.mjs

   What Telegram cannot read is put right before it is sent; each group reads
   its own coin; a group that turned these off hears nothing; the picture is
   uploaded once; a restart or a Stop never posts to a group twice; a send can
   be taken back. Telegram is a fake one that refuses the way the real one does.
   ========================================================================== */

import { cleanHtml, cleanUrl, cleanMessage, fill, plain, audienceTick, previewTo, TEXT_MAX, CAPTION_MAX, FOOT } from '../src/announce.mjs';
import { Audience, memoryStorage, audienceOp, sniffMedia, GROUP_BATCH, BACK_MS } from '../src/audience.mjs';
import { READY, COMPOSER_JS, COMPOSER_HTML } from '../src/composer.mjs';
import { groupList, handleUpdate } from '../src/tgbot.mjs';
import { TIERS, AD_TIERS } from '../src/boosts.mjs';
import { existsSync, readFileSync } from 'node:fs';

const PAGE = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').split('\n').filter(l => /besttraders/.test(l) || /insiders:|taps:|charts:|kols:|energy:|startups:/.test(l)).join('\n');

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}\n        got  ${a}\n        want ${b}`); } };

console.log('\nthe words');
is('Telegram’s tags stay', cleanHtml('<b>a</b> <strong>b</strong> <i>c</i> <u>d</u> <del>e</del> <code>f</code>'), '<b>a</b> <b>b</b> <i>c</i> <u>d</u> <s>e</s> <code>f</code>');
is('any other tag is the characters typed', cleanHtml('<div onclick=x>hi</div><script>1</script>'), '&lt;div onclick=x&gt;hi&lt;/div&gt;&lt;script&gt;1&lt;/script&gt;');
is('stray characters', cleanHtml('5 < 6 & 7 > 2 &amp; &lt;'), '5 &lt; 6 &amp; 7 &gt; 2 &amp; &lt;');
is('left open: closed', cleanHtml('<b>one <i>two'), '<b>one <i>two</i></b>');
is('crossed: put in order', cleanHtml('<b>1<i>2</b>3</i>'), '<b>1<i>2</i></b><i>3</i>');
is('closed and never opened', cleanHtml('a</b>b'), 'ab');
is('nothing inside code, no quote in a quote', cleanHtml('<code>a<b>b</b></code><blockquote>x<blockquote>y</blockquote>z</blockquote>').startsWith('<code>ab</code><blockquote>xy'), true);
is('a link keeps only its address', cleanHtml('<a href="https://pumpbubble.fun/?a=1&amp;b=2" onclick="x">m</a>'), '<a href="https://pumpbubble.fun/?a=1&amp;b=2">m</a>');
is('a script is no link, its words stay', cleanHtml('<a href="javascript:alert(1)">m</a>'), 'm');
is('empty tags and long gaps go', cleanHtml('<b></b>a\n\n\n\n\n\nb<i><u></u></i>  \n'), 'a\n\n\nb');
is('counted as read', plain('<b>a &amp; b</b> <a href="https://x.com/abc">c</a>').length, 7);
is('links as typed', [cleanUrl('pumpbubble.fun/wars'), cleanUrl('@pumpbubble'), cleanUrl('https://t.me/a?start=boost_{address}'), cleanUrl('tg://user?id=1'), cleanUrl('hello'), cleanUrl('javascript:x'), cleanUrl('https://a b')],
  ['https://pumpbubble.fun/wars', 'https://t.me/pumpbubble', 'https://t.me/a?start=boost_{address}', 'tg://user?id=1', '', '', '']);

console.log('\nthe message');
const err = (m, to) => (cleanMessage(m, { to }).error || '');
is('nothing written', err({ html: ' <b></b> ' }), 'Write the message first.');
is('a picture needs no words', !!cleanMessage({ html: '', media: { id: 'mabc12345' } }).m, true);
is('too long, with and without a picture', [err({ html: 'x'.repeat(TEXT_MAX) }), /1 characters too long.*4,096/.test(err({ html: 'x'.repeat(TEXT_MAX + 1) })), /1,024 with a picture/.test(err({ html: 'x'.repeat(CAPTION_MAX + 1), media: { id: 'mabc12345' } }))], ['', true, true]);
is('a group’s last line counts too', /last line included/.test(err({ html: 'x'.repeat(TEXT_MAX - 20) }, 'groups')), true);
is('a button without a link says which', err({ html: 'a', buttons: [[{ text: 'Go', url: 'nowhere' }]] }), 'The button “Go” needs a full link, like https://pumpbubble.fun');
is('an empty button row is left out, a colour Telegram has stays', cleanMessage({ html: 'a', buttons: [[{ text: '', url: '' }], [{ text: 'A', url: 'pumpbubble.fun', style: 'success' }, { text: 'B', url: 'https://x.com', style: 'pink' }]] }).m.buttons,
  [[{ text: 'A', url: 'https://pumpbubble.fun', style: 'success' }, { text: 'B', url: 'https://x.com' }]]);
is('{sym} is for groups', [/only work in a message to groups/.test(err({ html: 'Hi {sym}' })), err({ html: 'Hi {sym}' }, 'groups')], [true, '']);
is('pin is for groups', [cleanMessage({ html: 'a', pin: true }).m.pin, cleanMessage({ html: 'a', pin: true }, { to: 'groups' }).m.pin], [false, true]);

console.log('\none group reads');
const M = cleanMessage({ html: 'Tap for {sym} <a href="https://pumpbubble.fun/t/{address}">here</a>', buttons: [[{ text: 'Boost {sym}', url: 'https://t.me/b?start=boost_{address}' }], [{ text: 'Map', url: 'https://pumpbubble.fun' }]] }, { to: 'groups' }).m;
const A = fill(M, { sym: 'PTY<b>', address: 'AbC123' }), N = fill(M, null);
is('its own coin, made safe', A.html, 'Tap for $PTYb <a href="https://pumpbubble.fun/t/AbC123">here</a>\n\n<i>' + FOOT.setup + '</i>');
is('and its own button', A.buttons[0][0], { text: 'Boost $PTYb', url: 'https://t.me/b?start=boost_AbC123' });
is('no coin: plain words, no button that needs one', [N.html, N.buttons.length], ['Tap for your coin here\n\n<i>' + FOOT.none + '</i>', 1]);

console.log('\nready messages');
for (const t of READY) for (const to of ['people', 'groups']) if (t[to]) is(`${t.name}, to ${to}`, err(t[to], to), '');
const ready = n => READY.find(t => t.name === n);
is('their prices are the shop’s', [ready('Boost').groups.html.includes('$' + TIERS.spark.usd), ready('Map ad').people.html.includes('$' + AD_TIERS.rail.usd)], [true, true]);
is('one with a picture fits under it, in every group, and its picture is ours', READY.filter(t => t.pic).map(t => [existsSync(new URL('../public' + t.pic, import.meta.url)), err({ ...t.people, media: { id: 'mabc12345' } }, 'people'), err({ ...t.groups, media: { id: 'mabc12345' } }, 'groups')]), READY.filter(t => t.pic).map(() => [true, '', '']));
is('every tab it links to is there', READY.flatMap(t => ['people', 'groups'].flatMap(k => t[k] ? [...JSON.stringify(t[k]).matchAll(/[?&]source=([a-z-]+)/g)].map(m => m[1]) : [])).filter(x => !new RegExp(`['"{, ]${x.replace('-', '\\-')}['"]?:`).test(PAGE)), []);
is('the page’s script is whole', [/__[A-Z]+__/.test(COMPOSER_JS), [...COMPOSER_JS.matchAll(/\$\('([a-zA-Z]+)'\)/g)].map(m => m[1]).filter(i => !COMPOSER_HTML.includes(`id="${i}"`))], [false, []]);

/* ---------------------------------------------------- a pretend Telegram */
const env = { TG_BOT_TOKEN: '1:T' };
let calls = [], say = () => null;
globalThis.fetch = async (url, o = {}) => {
  const method = String(url).split('/').pop();
  const up = o.body instanceof FormData, b = up ? Object.fromEntries([...o.body].map(([k, v]) => [k, v instanceof Blob ? { size: v.size, type: v.type } : v])) : JSON.parse(o.body || '{}');
  b.chat_id = +b.chat_id;
  calls.push({ method, up, ...b });
  const x = say(method, b, up);
  if (x) return new Response(JSON.stringify({ ok: false, error_code: x[0], description: x[1], parameters: x[2] }));
  const kind = { sendPhoto: 'photo', sendAnimation: 'animation', sendVideo: 'video' }[method];
  return new Response(JSON.stringify({ ok: true, result: { message_id: 100 + calls.length, ...(kind ? { [kind]: kind === 'photo' ? [{ file_id: 's' }, { file_id: 'FID' }] : { file_id: 'FID' } } : {}) } }));
};
const kv = (o = {}) => { const m = new Map(Object.entries(o)); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, getMany: async ks => ks.map(k => m.get(k) ?? null) }; };
const grp = (id, x = {}) => ['tg:group:' + id, { chatId: id, mint: 'Mint' + -id + 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', chain: 'solana', sym: 'T' + -id, at: 1, ...x }];
const setup = (n, over = {}) => { const ids = Array.from({ length: n }, (_, i) => -(i + 1)); return { a: new Audience(memoryStorage()), ids, store: kv({ 'tg:groups': ids, ...Object.fromEntries(ids.map(id => grp(id, over[id]))) }) }; };
const run = async (a, store, max = 60) => { let n = 0, r; do { r = await audienceTick(a, env, store); n++; } while (r.more && n < max); return n; };
const to = m => calls.filter(c => c.method === m).map(c => c.chat_id);
const PNG = n => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
const go = (a, ids, x = {}) => a.start({ ...cleanMessage({ html: 'Hi {sym}', ...x }, { to: 'groups' }).m, to: 'groups', ids });

console.log('\nto groups');
{
  const { a, ids, store } = setup(23, { '-5': { news: false }, '-6': { thread: 77 } });
  calls = [];
  is('starts', (await go(a, ids)).ok, true);
  is('one send at a time', (await go(a, ids)).ok, false);
  await run(a, store);
  const j = (await a.history())[0], s = to('sendMessage');
  is('every group once', [s.length, new Set(s).size, j.sent, j.status], [22, 22, 22, 'done']);
  is('not the one whose admins turned it off', [s.includes(-5), j.skipped, j.log['-5'].r], [false, 1, 'skip']);
  is('each its own coin', calls.find(c => c.chat_id === -7).text.startsWith('Hi $T7\n'), true);
  is('in the topic the group chose', calls.find(c => c.chat_id === -6).message_thread_id, 77);
}
{
  const { a, ids, store } = setup(6);
  calls = [];
  say = (m, b) => (b.chat_id === -1 && m === 'sendMessage' ? [403, 'Forbidden: bot was kicked from the supergroup chat'] : b.chat_id === -2 ? [400, 'Bad Request: not enough rights to send text messages to the chat']
    : b.chat_id === -3 && calls.filter(c => c.chat_id === -3).length === 1 ? [429, 'Too Many Requests: retry after 4', { retry_after: 4 }]
      : b.chat_id === -4 && m === 'sendMessage' ? [400, 'Bad Request: group chat was upgraded to a supergroup chat', { migrate_to_chat_id: -400 }]
        : m === 'pinChatMessage' && b.chat_id === -5 ? [400, 'Bad Request: not enough rights to manage pinned messages in the chat'] : null);
  await go(a, ids, { pin: true });
  const r = await audienceTick(a, env, store);
  is('Telegram’s pause is kept', r.wait, 4000);
  await run(a, store);
  const j = (await a.history())[0];
  is('what became of each', Object.fromEntries(Object.entries(j.log).map(([k, x]) => [k, x.r + (x.pinned === undefined ? '' : x.pinned ? '+pin' : '-pin')])), { '-1': 'gone', '-2': 'fail', '-3': 'ok+pin', '-4': 'ok+pin', '-5': 'ok-pin', '-6': 'ok+pin' });
  is('a group that moved keeps its setup', [!!store.m.get('tg:group:-400'), !!store.m.get('tg:group:-4'), j.log['-4'].to], [true, false, -400]);
  is('one that removed the bot is forgotten', [!!store.m.get('tg:group:-1'), !!store.m.get('tg:group:-2')], [false, true]);
  say = () => null;
  calls = [];
  is('taking it back', (await a.takeBack(j.id)).total, 4);
  await run(a, store);
  is('deletes each message where it is', calls.map(c => c.method + c.chat_id).sort(), ['deleteMessage-3', 'deleteMessage-400', 'deleteMessage-5', 'deleteMessage-6']);
  is('once', (await a.takeBack(j.id)).error, 'already taken back');
}
{
  const { a, ids, store } = setup(30);
  calls = [];
  say = () => [400, "Bad Request: can't parse entities: unexpected end tag"];
  await go(a, ids); await run(a, store);
  is('a message Telegram cannot read stops at once', [calls.length, (await a.job()).status], [GROUP_BATCH, 'refused']);
  say = () => null;
}
{
  /* Stop pressed while a batch is out, and a restart in the middle of one */
  const { a, ids, store } = setup(30);
  calls = [];
  await go(a, ids);
  const f = globalThis.fetch; let stopped = false;
  globalThis.fetch = async (...x) => { if (!stopped) { stopped = true; await a.cancel(); } return f(...x); };
  await run(a, store);
  globalThis.fetch = f;
  const j = (await a.history())[0];
  is('Stop holds, and what was out is written down', [j.status, j.sent, to('sendMessage').length, Object.values(j.log).filter(x => x.msg).length], ['cancelled', GROUP_BATCH, GROUP_BATCH, GROUP_BATCH]);
  await go(a, ids);
  await a.stepGroups(() => new Promise((_, no) => no(new Error('gone')))).catch(() => null);
  calls = [];
  await run(a, store);
  is('a batch cut off is not sent again', [to('sendMessage').length, (await a.job()).log['-1'].r], [30 - GROUP_BATCH, '?']);
}
{
  const { a, store } = setup(1);
  const old = await go(a, [-1]); await run(a, store);
  const h = (await a.s.get('hist')); h[0].startedAt = Date.now() - BACK_MS - 1; await a.s.put('hist', h);
  is('after two days Telegram keeps it', /48 hours/.test((await a.takeBack(old.job.id)).error), true);
}

console.log('\nthe picture');
{
  is('what a file is', [sniffMedia(PNG(40)).kind, sniffMedia(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])).kind, sniffMedia(new TextEncoder().encode('\0\0\0\x18ftypisom0000')).kind, sniffMedia(new TextEncoder().encode('<svg xmlns="x">')).error, /MP4/.test(sniffMedia(new TextEncoder().encode('\0\0\0\x18ftypqt  0000')).error), /10 MB/.test(sniffMedia(PNG(10_000_001)).error)],
    ['photo', 'animation', 'video', 'only JPG, PNG, WebP, GIF or MP4', true, true]);
  const { a, ids, store } = setup(12);
  const f = await audienceOp(a, { op: 'media.put', bytes: PNG(2_500_000), name: 'x.png' });
  is('kept whole', [(await a.getMedia(f.id)).bytes.length, (await a.getMedia(f.id)).bytes[1]], [2_500_000, 0x50]);
  calls = [];
  say = (m, b) => (b.chat_id === -1 && m === 'sendPhoto' ? [400, 'Bad Request: not enough rights to send photos to the chat'] : null);
  await go(a, ids, { media: { id: f.id }, above: true });
  await run(a, store);
  const up = calls.filter(c => c.up), j = (await a.history())[0];
  is('uploaded until Telegram has it, then sent by its id', [up.length, up[1].photo, calls.filter(c => c.photo === 'FID').length], [2, { size: 2_500_000, type: 'image/png' }, 10]);
  is('a group without pictures gets the words', [calls.filter(c => c.method === 'sendMessage').map(c => c.chat_id), j.log['-1'].plain, j.sent], [[-1], true, 12]);
  is('words above it when asked', calls.at(-1).show_caption_above_media, true);
  say = () => null; calls = [];
  await go(a, ids, { media: { id: f.id } }); await run(a, store);
  is('used again: no second upload', calls.filter(c => c.up).length, 0);
  await a.add(9);
  calls = [];
  const g = await audienceOp(a, { op: 'media.put', bytes: PNG(100) });
  is('to himself first', (await previewTo(a, env, 9, { html: 'x', buttons: [], media: { mid: g.id } })).r, 'ok');
  await a.start({ ...cleanMessage({ html: 'x', media: { id: g.id } }).m }); await run(a, store);
  is('the preview’s upload serves the send, Unsubscribe on both', [calls.map(c => c.up), calls.every(c => JSON.stringify(c.reply_markup).includes('unsub'))], [[true, false], true]);
  for (let i = 0; i < 13; i++) await audienceOp(a, { op: 'media.put', bytes: PNG(50 + i) });
  is('old ones go', [await a.getMedia(f.id), (await a.start({ html: 'x', media: { mid: f.id } })).error], [null, 'the picture is not kept any more: attach it again']);
}

console.log('\na group that never set up, and /stop');
{
  const a = new Audience(memoryStorage()), store = kv({ 'tg:groups': [] }), audience = (op, b = {}) => audienceOp(a, { ...b, op });
  await a.seenGroup({ id: -50, title: 'New', status: 'member' });
  const ctx = { env, store, audience };
  is('is listed, and can be written to', (await groupList(ctx, { live: false })).map(g => [g.id, g.status, g.news]), [[-50, 'not set up', true]]);
  say = m => null;
  const f = globalThis.fetch;
  globalThis.fetch = async (url, o) => (/getChatMember$/.test(url) ? new Response('{"ok":true,"result":{"status":"administrator"}}') : /getMe$/.test(url) ? new Response('{"ok":true,"result":{"id":42,"username":"b"}}') : f(url, o));
  calls = [];
  await handleUpdate(ctx, { update_id: 1, message: { message_id: 1, text: '/stop', chat: { id: -50, type: 'supergroup' }, from: { id: 7 } } });
  is('/stop there is answered', /will not post news/.test((calls.find(c => c.method === 'sendMessage') || {}).text || ''), true);
  await a.seenGroup({ id: -50, title: 'New', status: 'administrator' });
  is('and kept', (await groupList(ctx, { live: false }))[0].news, false);
  calls = [];
  await go(a, [-50]); await run(a, store);
  is('nothing is posted there', [to('sendMessage').length, (await a.history())[0].log['-50'].r], [0, 'skip']);
  store.m.set(...grp(-50)); await go(a, [-50]); await run(a, store);
  is('until it is set up again', to('sendMessage'), [-50]);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
