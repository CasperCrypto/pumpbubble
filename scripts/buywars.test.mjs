/* ==========================================================================
   Buy wars: the ranking, what a group reads, and the daily post.

       node scripts/buywars.test.mjs

   Pinned: buyers and not trades; no figure is no place; a ranking that could
   not be read whole is not posted; every group hears once a day and only if
   it is ranked and wants to; the picture is uploaded once; a symbol somebody
   minted cannot carry markup into a group.
   ========================================================================== */

import { rankWars, nextWar, warText, warTweet, countWars, WARS_KEY, WAR_HOUR, dayBefore } from '../src/buywars.mjs';
import { warsTick, warPreview, warButtons, settingsView, keptChoices, warNow, _resetWars, WAR_BATCH } from '../src/tgbot.mjs';
import { boardSpec } from '../src/cardspecs.mjs';
import { buildPodiumSvg } from '../src/podiumcard.mjs';
import { warsPage, isSeoPath } from '../src/pages.mjs';

let pass = 0, fail = 0;
const is = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}  — got ${a}, want ${b}`); } };
const ok = (n, c, d = '') => is(n, c ? true : d || false, true);
const M = i => ('Coin' + String(i).padStart(3, '0')).padEnd(40, 'x').replace(/0/g, 'z') + 'pump';
const jup = (i, net, o = {}) => ({ id: M(i), symbol: o.sym || 'C' + i, name: o.name || 'Coin ' + i, icon: 'https://ipfs.io/ipfs/' + i, stats24h: { numNetBuyers: net, numBuys: o.buys ?? 100, buyVolume: o.vol ?? 1000 + i, priceChange: 1.234 } });
const by = rows => new Map(rows.map(r => [r.id, r]));
const coins = n => Array.from({ length: n }, (_, i) => ({ mint: M(i + 1), sym: 'c' + (i + 1) }));

console.log('\n  the ranking');
{
  const r = rankWars(coins(8), by([jup(1, 20), jup(2, 90, { buys: 95 }), jup(3, 20, { vol: 5000 }), jup(4, undefined, { buys: 9999 }), jup(5, 1, { buys: 236 }), jup(7, 40, { sym: '<b>X"' }), jup(8, 30)]), { hidden: new Set([M(8)]) });
  is('by buyers, then by what was bought', r.map(x => [x.rank, x.sym, x.buyers]), [[1, 'C2', 90], [2, 'bX', 40], [3, 'C3', 20], [4, 'C1', 20]]);
  is('no figure, too few, unknown to Jupiter, hidden: no place', r.some(x => [M(4), M(5), M(6), M(8)].includes(x.mint)), false);
  is('a coin followed twice is one', rankWars([...coins(1), ...coins(1)], by([jup(1, 9)])).length, 1);
  is('what was not published stays unknown', rankWars(coins(1), by([{ id: M(1), symbol: 'A', stats24h: { numNetBuyers: 9 } }]))[0].vol, null);
}

const NOW = Date.UTC(2026, 11, 23, WAR_HOUR, 3), rows = rankWars(coins(8), by([1, 2, 3, 4, 5, 6, 7, 8].map(i => jup(i, 100 - i * 10))));
console.log('\n  day after day');
{
  is('the day before, over a year', dayBefore('2027-01-01'), '2026-12-31');
  const y = { day: '2026-12-22', rows: [{ mint: M(1), rank: 1 }, { mint: M(4), rank: 2 }], streak: 2 };
  const w = nextWar(y, rows, NOW);
  is('places are compared with yesterday\'s, and wins in a row counted', [w.rows[3].was, w.rows[4].was, w.streak], [2, undefined, 3]);
  is('an older count is not yesterday', (w2 => [w2.rows[3].was, w2.streak])(nextWar({ ...y, day: '2026-12-20' }, rows, NOW)), [undefined, 1]);
}

console.log('\n  what a group reads');
{
  const w = nextWar({ day: '2026-12-22', rows: [{ mint: M(1), rank: 1 }, { mint: M(6), rank: 8 }], streak: 1 }, rows, NOW);
  const t = warText(w, M(6));
  ok('its place, how it moved, and how far the next one is', /\$C6 is #6 of 8<\/b> ▲2/.test(t) && /40 buyers in 24 hours — 10 behind \$C5/.test(t), t);
  is('the top three, then those around it', t.split('\n').filter(l => /^\d+\.|^…/.test(l)).map(l => l.replace(/<[^>]+>/g, '')), ['1. $C1 · 90', '2. $C2 · 80', '3. $C3 · 70', '…', '5. $C5 · 50', '6. $C6 · 40 ◀', '7. $C7 · 30']);
  ok('the winner reads as one', /🏆 <b>\$C1 wins the day<\/b> — 2 days in a row/.test(warText(w, M(1))) && /10 ahead of \$C2/.test(warText(w, M(1))), warText(w, M(1)));
  ok('fits under a picture', warText(w, M(6), { note: 'x'.repeat(200) }).length < 1024);
  ok('no coin of its own: the table alone', !/◀/.test(warText(w, '')) && /5\. \$C5/.test(warText(w, '')));
  ok('the X post says what was counted, and links to the ranking', decodeURIComponent(warTweet(w, M(6), 'https://pumpbubble.fun')).includes("$C6 is #6 of 8 in today's Buy wars on @pumpbubblefun: 40 buyers in 24 hours&url=https://pumpbubble.fun/wars?d=2026-12-23"), warTweet(w, M(6), 'https://pumpbubble.fun'));
  const b = warButtons({ SITE_URL: 'https://pumpbubble.fun' }, w, M(6), 'pumpbubblebot').inline_keyboard.flat();
  is('gold, share, the ranking', b.map(x => x.text), ['⚡ Make $C6 gold on the map', '𝕏 Share it', '🏆 Full ranking']);
  is('and gold opens the shop on this coin', b[0].url, 'https://t.me/pumpbubblebot?start=boost_' + M(6));
}

/* a Telegram and a Jupiter that remember */
const tgLog = []; let refuse = {}, jupDown = false, jupCalls = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url && url.url || url);
  if (u.includes('jup.ag')) { jupCalls++; return jupDown ? new Response('slow', { status: 429 }) : new Response(JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8].map(i => jup(i, 100 - i * 10)))); }
  if (!u.includes('api.telegram.org')) return new Response('{}', { status: 404 });
  const method = u.split('/').pop();
  if (method === 'getMe') return new Response(JSON.stringify({ ok: true, result: { username: 'pumpbubblebot', id: 1 } }));
  const form = init.body instanceof FormData, b = form ? Object.fromEntries(init.body) : JSON.parse(init.body || '{}');
  const why = refuse[b.chat_id];
  if (why && !(why.once && why.done)) { why.done = true; return new Response(JSON.stringify({ ok: false, error_code: 400, description: why.d }), { status: 400 }); }
  tgLog.push({ method, chat: +b.chat_id, upload: form, photo: form ? 'bytes' : b.photo, text: b.caption || b.text, thread: b.message_thread_id });
  return new Response(JSON.stringify({ ok: true, result: { message_id: tgLog.length, photo: method === 'sendPhoto' ? [{ file_id: 'small' }, { file_id: 'FILE1' }] : undefined } }));
};
const env = { TG_BOT_TOKEN: '1:x', SITE_URL: 'https://pumpbubble.fun' };
const mk = (n, o = {}) => { const kv = new Map([[WARS_KEY, { on: true }], ['tg:mints', coins(8)], ['tg:groups', Array.from({ length: n }, (_, i) => -100 - i)]]);
  for (let i = 0; i < n; i++) kv.set('tg:group:' + (-100 - i), { chatId: -100 - i, mint: M((i % 8) + 1), sym: 'C', media: { kind: 'animation', id: 'theirs' }, ...(o[i] || {}) });
  return { kv, puts: 0, async get(k) { return structuredClone(kv.get(k) ?? null); }, async getMany(ks) { return ks.map(k => structuredClone(kv.get(k) ?? null)); }, async put(k, v) { this.puts++; kv.set(k, structuredClone(v)); }, async delete(k) { kv.delete(k); } }; };
const png = async () => new Uint8Array(2000).buffer, log = console.log, quiet = async f => { console.log = () => {}; try { return await f(); } finally { console.log = log; } };
const tick = (s, now = NOW, o = {}) => quiet(() => warsTick(env, s, { now, png, ...o }));

console.log('\n  the daily post');
{
  const s = mk(24, { 2: { wars: false }, 3: { token: '0xabc', chain: 'base' }, 4: { mint: 'Unranked' }, 5: { thread: 77 } });
  is('not before its hour', [await tick(s, NOW - 3600_000), jupCalls], [{ ok: true, waiting: true }, 0]);
  const a = await tick(s);
  is('a batch, then the rest', [a.sent, a.left, (await tick(s)).sent, (await tick(s)).done], [WAR_BATCH, 21 - WAR_BATCH, 21, true]);
  is('each group once', [tgLog.length, new Set(tgLog.map(x => x.chat)).size], [21, 21]);
  is('not the one that switched it off, an EVM one, or one with no place', [-102, -103, -104].some(c => tgLog.some(x => x.chat === c)), false);
  is('one upload, the rest by its id — never their own GIF', [tgLog.filter(x => x.upload).length, [...new Set(tgLog.slice(1).map(x => x.photo))]], [1, ['FILE1']]);
  is('to the topic the group chose', tgLog.find(x => x.chat === -105).thread, 77);
  is('one count for all of them', jupCalls, 1);
  ok('and it says how to turn it off', /\/settings/.test(tgLog[0].text));
  const n = tgLog.length; await tick(s, NOW + 3600_000);
  is('nothing more that day', tgLog.length, n);
  await tick(s, NOW + 864e5); await tick(s, NOW + 864e5);
  is('and again the next', [tgLog.length, s.kv.get(WARS_KEY).day, s.kv.get(WARS_KEY).streak], [2 * n, '2026-12-24', 2]);
}
{
  tgLog.length = 0; const s = mk(3); jupDown = true;
  const e = await tick(s).catch(x => x.message);
  is('Jupiter not answering: nothing is posted and nothing written', [/did not answer/.test(e), tgLog.length, s.puts], [true, 0, 0]);
  jupDown = false; await tick(s, NOW + 300_000);
  is('and the next tick does it', tgLog.length, 3);
  tgLog.length = 0; const s2 = mk(3); refuse = { '-100': { d: 'Bad Request: not enough rights to send photos to the chat', once: true }, '-101': { d: 'Forbidden: bot was kicked from the supergroup chat' } };
  const r = await tick(s2); refuse = {};
  is('no photos allowed: the words alone; kicked: counted', [tgLog.map(x => [x.chat, x.method]), r.sent, r.failed], [[[-100, 'sendMessage'], [-102, 'sendPhoto']], 2, 1]);
  is('its own media is still there', s2.kv.get('tg:group:-100').media.id, 'theirs');
  tgLog.length = 0; const s3 = mk(3); s3.kv.set(WARS_KEY, {}); await tick(s3); s3.kv.set(WARS_KEY, { off: true }); await tick(s3);
  is('until the operator turns it on: counted, for the page, and silence', [tgLog.length, s3.kv.get(WARS_KEY).rows.length, s3.kv.get(WARS_KEY).queue.length], [0, 8, 0]);
  s3.kv.set(WARS_KEY, { ...s3.kv.get(WARS_KEY), on: true }); await tick(s3, NOW + 600_000); await tick(s3, NOW + 900_000);
  is('turned on that evening, it goes out that evening, once', tgLog.length, 3);
  tgLog.length = 0; const s4 = mk(3); await tick(s4, NOW, { png: async () => null });
  is('no picture: the post goes out in words', tgLog.map(x => x.method), ['sendMessage', 'sendMessage', 'sendMessage']);
  tgLog.length = 0; const p = await warPreview(env, mk(3), 555, { png });
  is('the operator\'s preview goes to one chat and changes nothing', [p.ok, tgLog.map(x => x.chat)], [true, [555]]);
}

console.log('\n  around it');
{
  _resetWars(); jupCalls = 0; const s = mk(3);
  await warNow({ store: s }, NOW); await warNow({ store: s }, NOW + 60_000);
  is('/wars asked twice is one request', jupCalls, 1);
  const btn = g => settingsView(g).kb.flat().find(b => b.callback_data === 'cfg:wars');
  is('a switch in settings, on by default, not for EVM', [btn({ sym: 'A' }).text, btn({ sym: 'A', wars: false }).text, btn({ sym: 'A', token: '0x1' })], ['✅ ⚔️ Buy wars', '⬜ ⚔️ Buy wars', undefined]);
  is('and /setup again keeps it', keptChoices({ wars: false }, true).wars, false);
  const w = nextWar(null, rows, NOW), svg = buildPodiumSvg(boardSpec('wars', w.rows, 'h24', { at: w.at }));
  ok('the picture: buyers, no gold', /BUYERS/.test(svg) && />90</.test(svg) && !/#ffd|ffc531/i.test(svg.match(/<path d="M[^>]*fill="url\(#bk0\)/) || ''));
  const html = warsPage(w, NOW);
  ok('the page leads with the winner, and lists everyone', /\$C1 leads with 90 buyers/.test(html) && (html.match(/href="\/t\//g) || []).length === 8 && isSeoPath('/wars'));
  ok('before the first count it says so', /first count has not been made/.test(warsPage(null, NOW)));
  const evil = warsPage(nextWar(null, rankWars(coins(1), by([jup(1, 9, { sym: 'A', name: '</script><img src=x onerror=1>' })])), NOW), NOW);
  ok('a name cannot carry markup into it', !/<img src=x/.test(evil) && !/<\/script><img/.test(evil));
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
