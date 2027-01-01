/* ==========================================================================
   What the bot tells its groups about Tap wars and offers.

       node scripts/groupnews.test.mjs

   Pinned: nothing before the operator turns it on; one alert a day and one
   reminder every three days at most; nobody gets two posts for one evening;
   "you were passed" only to people who are playing; a restart in the middle
   repeats nothing; a symbol somebody minted carries no markup, and a slur in it
   is not printed.
   ========================================================================== */
import { tapLine, remindText, alertText, planAlerts, tapTweet, POSTS_KEY, REMIND_DAYS, ALERT_GAP_MS } from '../src/groupnews.mjs';
import { postsTick, postsPreview, settingsView, keptChoices, warsTick } from '../src/tgbot.mjs';
import { WARS_KEY, WAR_HOUR } from '../src/buywars.mjs';
import { memoryArena } from '../src/taps.mjs';
import { TIERS, AD_TIERS } from '../src/boosts.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}  — got ${a}, want ${b}`); } };
const ok = (n, c, d = '') => is(n, c ? true : d || false, true);
const M = i => ('Coin' + String(i).padStart(3, '0')).padEnd(40, 'x').replace(/0/g, 'z') + 'pump';
const row = (i, taps, o = {}) => ({ key: M(i), sym: 'C' + i, taps, rank: i, people: 3, award: '', ...o });
const ST = (o = {}) => ({ tokens: [row(1, 140), row(2, 126), row(3, 0)], events: [], round: { crown: null }, ...o });
const H = 36e5, D = 864e5, NOW = Date.UTC(2026, 11, 23, WAR_HOUR, 13);

console.log('\n  the words');
{
  is('the daily line: taps, place, gap, prize', tapLine(ST(), M(2)), '👆 <b>Tap wars:</b> 126 taps, #2, 14 behind $C1. The most taps by 18:00 UTC tomorrow wins a free ad slot for a day.');
  ok('no taps yet: only the prize', /^👆 <b>Tap wars:<\/b> The most taps/.test(tapLine(ST(), M(3))));
  ok('the winner is told so', /you won the round with 340 taps/.test(tapLine(ST({ round: { crown: { key: M(2), sym: 'C2', taps: 340 } } }), M(2))));
  ok('one dollar sign, not two', /Make \$JOBLESS gold/.test(remindText('boost', '$JOBLESS')));
  is('no arena, no line', tapLine(null, M(1)), '');
  for (const k of ['taps', 'boost', 'ad']) ok('a reminder says how to switch it off: ' + k, /\/settings/.test(remindText(k, 'C1', ST(), M(1))));
  ok('prices are the shop’s', remindText('boost', 'C1').includes('from $' + TIERS.spark.usd) && new RegExp('\\$' + AD_TIERS.rail.usd + '\\b').test(remindText('ad', 'C1')));
  ok('markup in a symbol is stripped', !/<img/.test(remindText('taps', '<img src=x>', ST(), M(1))));
  is('a name we would not print sends nothing', remindText('taps', 'NIGGER', ST(), M(1)), '');
  ok('…nor names a rival', !/behind/.test(tapLine(ST({ tokens: [row(1, 140, { sym: 'NIGGER' }), row(2, 126)] }), M(2))));
  ok('a post to share links to the token', decodeURIComponent(tapTweet('C1', M(1), 'https://pumpbubble.fun', 'won the round')).includes('$C1 won the round') && tapTweet('C1', M(1), 'https://x.y').includes(encodeURIComponent('?source=taps&pin=' + M(1))));
}

const passEv = { at: NOW, kind: 'pass', key: M(1), sym: 'C1', fromKey: M(2), from: 'C2', taps: 140, than: 126 };
console.log('\n  who hears what');
{
  const G = [{ id: -1, key: M(1), sym: 'C1' }, { id: -2, key: M(2), sym: 'C2' }, { id: -3, key: M(2), sym: 'C2', news: false }];
  const p = planAlerts([passEv], ST(), G, {}, NOW);
  is('the passed token’s group, not the one that switched it off', p.map(x => [x.id, x.kind]), [[-2, 'pass']]);
  ok('with both counts', /\$C1 just passed \$C2<\/b> in Tap wars: 140 to 126 taps/.test(p[0].text));
  is('nobody playing: silence', planAlerts([passEv], ST({ tokens: [row(1, 140), row(2, 126, { people: 1 })] }), G, {}, NOW).length, 0);
  is('already back in front: silence', planAlerts([passEv], ST({ tokens: [row(1, 140), row(2, 150)] }), G, {}, NOW).length, 0);
  is('one a day', planAlerts([passEv], ST(), G, { [-2]: { a: NOW - H } }, NOW).length, 0);
  is('and again the next', planAlerts([passEv], ST(), G, { [-2]: { a: NOW - ALERT_GAP_MS - 1 } }, NOW).length, 1);
  const crown = { at: NOW, kind: 'crown', key: M(2), sym: 'C2', taps: 340 };
  is('a win before a loss, and only one of them', planAlerts([passEv, crown], ST({ round: { crown: { key: M(2), taps: 340, people: 7 } } }), G, {}, NOW).map(x => x.kind), ['crown']);
  ok('in its own words', /won the tap round<\/b> with 340 taps from 7 people/.test(alertText(crown, M(2), ST({ round: { crown: { key: M(2), taps: 340, people: 7 } } }))));
  is('a slot lost again since is not announced', alertText({ kind: 'gold', key: M(1), sym: 'C1' }, M(1), ST()), '');
}

/* a Telegram that remembers */
const log = [], counted = []; let refuse = {};
globalThis.fetch = async (url, init = {}) => {
  const u = String(url && url.url || url), method = u.split('/').pop();
  if (!u.includes('api.telegram.org')) return new Response('{}', { status: 404 });
  if (method === 'getMe') return new Response(JSON.stringify({ ok: true, result: { username: 'pumpbubblebot', id: 1 } }));
  const b = JSON.parse(init.body || '{}');
  if (method === 'getChatMemberCount') { counted.push(b.chat_id); return new Response(JSON.stringify(b.chat_id === -103 ? { ok: false, error_code: 400, description: 'Bad Request: chat not found' } : { ok: true, result: 40 - b.chat_id - 100 })); }
  if (refuse[b.chat_id]) return new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' }), { status: 403 });
  log.push({ method, chat: b.chat_id, text: b.text, kb: b.reply_markup, thread: b.message_thread_id });
  return new Response(JSON.stringify({ ok: true, result: { message_id: log.length } }));
};
const env = { TG_BOT_TOKEN: '1:x' };
const store = (n, o = {}, more = {}) => { const kv = new Map([['tg:groups', Array.from({ length: n }, (_, i) => -100 - i)], ...Object.entries(more)]);
  for (let i = 0; i < n; i++) kv.set('tg:group:' + (-100 - i), { chatId: -100 - i, mint: M(i + 1), sym: 'C' + (i + 1), at: NOW - 10 * D, media: { kind: 'animation', id: 'theirs' }, ...(o[i] || {}) });
  return { kv, async get(k) { return structuredClone(kv.get(k) ?? null); }, async getMany(ks) { return ks.map(k => structuredClone(kv.get(k) ?? null)); }, async put(k, v) { kv.set(k, structuredClone(v)); }, async delete(k) { kv.delete(k); } }; };
const quiet = async f => { const l = console.log; console.log = () => {}; try { return await f(); } finally { console.log = l; } };
const fake = (st, ops = []) => async (op, b) => { ops.push([op, b]); return op === 'home' ? { ok: true, missing: b.toks ? [] : (b.keys || []).map(k => k[0]).filter(k => !st.tokens.some(t => t.key === k)) } : structuredClone(st); };
const go = (s, a, now = NOW, o = {}) => quiet(() => postsTick(env, s, a, { now, resolve: async k => ({ mint: k, sym: 'S', name: 'N', chain: 'solana' }), ...o }));

console.log('\n  who may win');
{
  const at = NOW - 5 * H, ops = [], sale = { sig: 's1', mint: M(9), startedAt: at - D }, s = store(12, { 11: { mint: M(1) } }, { boosts: [sale, { house: true, sig: 'h', mint: M(8), startedAt: at }, { sig: 's0', mint: M(7), startedAt: at - 8 * D }], ads: [{ id: 'c', title: 'by hand', until: 0 }] }), a = fake(ST(), ops);
  await go(s, a, at);
  const sent = ops[0][1], keys = new Map(sent.keys);
  is('eight groups counted at a time, the biggest group of a coin decides', [counted.length, keys.get(M(1)), keys.get(M(2)), keys.get(M(12)) === undefined], [8, 40, 41, true]);
  is('a count Telegram refused, and one not made yet, are no number', [keys.get(M(4)), keys.get(M(9))], [null, null]);
  is('who paid this week, with when it ends; not a house bubble, an old sale or an ad placed by hand', sent.paid, [[M(9), at - D + 7 * D]]);
  counted.length = 0; ops.length = 0; await go(s, a, at + H + 1000);
  is('the rest an hour later, nobody twice', [counted.length, new Map(ops[0][1].keys).get(M(1))], [4, 51]);
  counted.length = 0; await go(s, a, at + 2 * H + 2000); is('then not until tomorrow', counted.length, 0);
  await go(s, a, NOW + D); is('and never in the hour of the daily post', counted.length, 0);
  ok('the reminder says who can win', /Only coins whose group runs this bot can win/.test(remindText('taps', 'C1', ST(), M(1))));
  ok('…and tells a small group what is missing', /needs 30 members/.test(remindText('taps', 'C1', ST({ round: { members: 30 }, tokens: [row(1, 5, { lock: 'small' })] }), M(1))));
  ok('winning gold says how long, and what keeps it', /3 hours of gold, once a round. A boost keeps it gold for longer, from \$9/.test(alertText({ kind: 'gold', key: M(1), sym: 'C1' }, M(1), ST({ tokens: [row(1, 5200, { award: 'gold' })] }))));
}

console.log('\n  the sender');
{
  const ops = [], s = store(20), a = fake(ST(), ops);
  is('off until it is turned on', [(await go(s, a)).off, log.length], [true, 0]);
  is('but the groups’ tokens get their place, six at a time', [ops[0][1].keys.length, ops[1][1].toks.length], [20, 6]);
  const listed = () => ops.filter(o => o[1] && o[1].toks).length;
  await go(s, a, NOW + 60_000); is('not again a minute later', listed(), 1);
  await go(s, a, NOW + 5 * 60_000 - 3000); is('six more on the next five-minute run, even one that starts early', listed(), 2);
}
{
  const s = store(20, { 1: { news: false }, 2: { at: NOW - H }, 3: { mint: '', token: '0x' + 'ab'.repeat(20), chain: 'base' }, 4: { thread: 9 } }, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW } }), a = fake(ST());
  is('not before the hour', (await go(s, a, NOW - H)).waiting, true);
  log.length = 0; const r = await go(s, a);
  is('a batch, then the rest', [r.sent, r.left, (await go(s, a)).sent, (await go(s, a)).done], [16, 2, 2, true]);
  is('each group once; not the one that said no, nor one set up today', [log.length, new Set(log.map(x => x.chat)).size, log.some(x => [-101, -102].includes(x.chat))], [18, 18, false]);
  is('Base and the rest too, in the topic they chose', [log.some(x => x.chat === -103), log.find(x => x.chat === -104).thread], [true, 9]);
  is('in words: never their own GIF', [...new Set(log.map(x => x.method))], ['sendMessage']);
  ok('a group with no captcha hears about that first, with the button that turns it on', /captcha/.test(log[0].text) && log[0].kb.inline_keyboard[0][0].callback_data === 'cfg:gset:1');
  { const c = store(3, { 1: { guard: { captcha: true } }, 2: { guard: { captcha: false } } }, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW } }); log.length = 0; await go(c, a);
    is('not one that has it, nor one whose admin turned it off', log.map(x => [x.chat, /captcha/.test(x.text)]).sort(), [[-100, true], [-101, false], [-102, false]]); }
  const day = async i => { log.length = 0; for (let k = 0; k < 3; k++) await go(s, a, NOW + i * D); return log.length; };
  is('the next two evenings nobody but the group two days old by then, then the next kind', [await day(1), await day(2), await day(REMIND_DAYS)], [0, 1, 18]);
  ok('…which is Tap wars', /Tap wars round/.test(log[0].text));
  is('and after that', await day(2 * REMIND_DAYS), 19);
  ok('…a boost', /gold on the map/.test(log[0].text) && log[0].kb.inline_keyboard[0][0].url.includes('start=boost_'));
}
{
  const ranked = { on: true, day: '2026-12-23', groups: 2, queue: [], rows: [{ mint: M(1), rank: 1 }, { mint: M(2), rank: 2 }] };
  const s = store(3, { 1: { wars: false } }, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW }, [WARS_KEY]: ranked }), a = fake(ST()); log.length = 0;
  await go(s, a);
  is('a group that got the daily post gets no reminder; one that switched it off may', log.map(x => x.chat), [-101, -102]);
  const s2 = store(3, {}, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW }, [WARS_KEY]: { on: true, day: '2026-12-22', rows: [] } });
  is('the daily post first', (await go(s2, a)).waiting, true);
  log.length = 0; const s3 = store(2, {}, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW - H, day: '2026-12-23' } }), b = fake(ST({ events: [passEv] }));
  await go(s3, b); await go(s3, b, NOW + 300_000);
  is('an event is told once', log.map(x => [x.chat, /just passed/.test(x.text)]), [[-101, true]]);
  log.length = 0; const s4 = store(2, {}, { [POSTS_KEY]: { on: true, homeAt: NOW, day: '2026-12-23' } });
  await go(s4, b);
  is('turned on now: yesterday’s events are not news', log.length, 0);
  refuse = { [-101]: true }; log.length = 0; const s5 = store(2, {}, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW - H, day: '2026-12-23' } });
  const r = await go(s5, b); refuse = {};
  is('kicked: counted and named, not tried again', [r.failed, /kicked/.test(s5.kv.get(POSTS_KEY).why), (await go(s5, b, NOW + 300_000)).done], [1, true, true]);
  const s6 = store(2, {}, { [POSTS_KEY]: { on: true, homeAt: NOW, seen: NOW }, hidden: [{ key: M(1) }] }); log.length = 0; await go(s6, a);
  is('a token the operator hid is not promoted', log.map(x => x.chat), [-101]);
}
{
  log.length = 0; const p = await quiet(() => postsPreview(env, store(3), fake(ST()), 555));
  is('the preview is every kind, to one chat', [p.sent, [...new Set(log.map(x => x.chat))]], [5, [555]]);
  ok('…and the example says it is one', /Example, with made-up numbers/.test(log[4].text) && log[4].text.includes('\n'));
}
{
  const arena = memoryArena(); await arena('add', { tok: { mint: M(1), sym: 'C1' }, ip: 'a' });
  const s = store(2, { 1: { news: false } }, { [WARS_KEY]: { on: true, day: '2026-12-23', at: NOW, queue: [-100, -101], sent: 0, failed: 0, file: 'F', rows: [{ mint: M(1), rank: 1, sym: 'C1', buyers: 9 }, { mint: M(2), rank: 2, sym: 'C2', buyers: 8 }] } }); log.length = 0;
  const had = globalThis.fetch; globalThis.fetch = async (u, i = {}) => { if (String(u).endsWith('/sendPhoto')) { const b = JSON.parse(i.body); log.push({ chat: b.chat_id, text: b.caption, kb: b.reply_markup }); return new Response('{"ok":true,"result":{"message_id":1}}'); } return had(u, i); };
  await quiet(() => warsTick(env, s, { now: NOW, arena, png: async () => null })); globalThis.fetch = had;
  is('the daily post carries the tap line and button, except where these are off', log.map(x => [/Tap wars/.test(x.text), x.kb.inline_keyboard.flat().some(b => /Tap for/.test(b.text))]), [[true, true], [false, false]]);
  const btn = g => settingsView(g).kb.flat().find(b => b.callback_data === 'cfg:news').text;
  is('a switch in settings, kept by /setup', [btn({ sym: 'A' }), btn({ sym: 'A', news: false }), keptChoices({ news: false }, false).news], ['✅ 📣 News, Tap wars & offers', '⬜ 📣 News, Tap wars & offers', false]);
}
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
