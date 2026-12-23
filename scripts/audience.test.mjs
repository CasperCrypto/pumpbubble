/* ==========================================================================
   The bot's list and the mass DM.

       node scripts/audience.test.mjs

   The list counts each person once, forgets anyone who unsubscribes or
   blocks the bot, and a send walks the whole list in batches — resuming
   where it stopped, never twice to the same person, one send at a time.
   The sponsored DM carries only the token and is marked as sponsored.
   ========================================================================== */

import { Audience, memoryStorage, BATCH, TRIES_DM, sponsoredDm, audienceOp, segMatch, cleanSeg } from '../src/audience.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (got === want ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

console.log('\nthe list');
{
  const a = new Audience(memoryStorage());
  await a.add(5, 'start'); await a.add(5, 'shop'); await a.add(7, 'v');
  is('each person counts once', await a.count(), 2);
  is('a repeat Start writes nothing', (await a.add(7)).added, false);
  await a.remove(5);
  is('unsubscribe removes them', await a.count(), 1);
  is('removing twice is harmless', (await a.remove(5)).removed, false);
  is('nonsense ids are refused', (await a.add('x')).ok, false);
}

console.log('\nthe send');
{
  const a = new Audience(memoryStorage());
  const N = BATCH * 2 + 7;
  for (let i = 1; i <= N; i++) await a.add(i);
  is('an empty message is refused', (await a.start({ html: '  ' })).ok, false);
  const started = await a.start({ html: 'hi', buttons: [] });
  is('a send starts', started.ok, true);
  is('only one send at a time', (await a.start({ html: 'again' })).ok, false);
  const got = [];
  const send = async id => { got.push(id); return id === 3 ? 'gone' : id === 4 ? 'fail' : 'ok'; };
  let ticks = 0, r;
  do { r = await a.step(send); ticks++; } while (r.more && ticks < 10);
  is('everyone got it', got.length, N);
  is('nobody got it twice', new Set(got).size, N);
  is('in batches', ticks, 3);
  const j = await a.job();
  is('the job is done', j.status, 'done');
  is('sent is counted', j.sent, N - 2);
  is('a blocked account is counted and forgotten', j.gone === 1 && (await a.count()) === N - 1, true);
  is('a failure is counted, not forgotten', j.failed, 1);
  is('a finished send allows the next', (await a.start({ html: 'next' })).ok, true);
  await a.cancel();
  is('cancel stops it', (await a.job()).status, 'cancelled');
  is('a cancelled send does no more', (await a.step(send)).more, false);
}

console.log('\nwhen Telegram says no');
{
  const list = async n => { const a = new Audience(memoryStorage()); for (let i = 1; i <= n; i++) await a.add(i); await a.start({ html: 'hi' }); return a; };
  let a = await list(60), tries = 0;
  let r = await a.step(async () => { tries++; return { r: 'bad', why: "Bad Request: can't parse entities" }; });
  is('a message it cannot read stops after one batch', [r.more, tries, r.job.status].join(), [false, BATCH, 'refused'].join());
  is('and the reason is kept for the console', /parse entities/.test(r.job.why), true);
  is('nobody is forgotten for it', await a.count(), 60);

  a = await list(3); const got = []; let first = true;
  const slow = async id => { if (id === 2 && first) { first = false; return { r: 'limited', why: 'Too Many Requests: retry after 7', after: 7 }; } got.push(id); return { r: 'ok' }; };
  r = await a.step(slow);
  is('asked to slow down: the next tick waits as long as it said', [r.more, r.wait, r.job.sent].join(), [true, 7000, 2].join());
  r = await a.step(slow);
  is('then that person gets it, once', [got.join(''), r.job.status, r.job.sent, r.job.failed].join(), ['132', 'done', 3, 0].join());

  a = await list(1); let n = 0;
  do { r = await a.step(async () => ({ r: 'limited', after: 1 })); n++; } while (r.more && n < 20);
  is('not for ever', [n, r.job.failed, r.job.status].join(), [TRIES_DM, 1, 'done'].join());

  a = await list(2);
  r = await a.step(async id => (id === 1 ? { r: 'ok' } : { r: 'fail', why: 'Bad Request: something' }));
  is('one refusal among deliveries is one failure', [r.job.sent, r.job.failed, r.job.status, r.job.why].join(), [1, 1, 'done', 'Bad Request: something'].join());

  a = new Audience(memoryStorage()); await a.add(9); await a.enqueue({ uids: [9], html: 'x' });
  let m = 0; const once = async () => (m++ ? { r: 'ok' } : { r: 'limited', after: 3 });
  r = await a.drain(once); is('an alert waits as well', [r.more, r.wait].join(), [true, 3000].join());
  r = await a.drain(once); is('and is sent', [r.more, m].join(), [false, 2].join());
}

console.log('\nwhat the tracker is doing');
{
  const a = new Audience(memoryStorage());
  const W = 'So11111111111111111111111111111111111111112';
  await a.follow(1, W, 'x').catch(() => null);
  const t0 = await a.tracker();
  is('nothing heard yet is zero, not a time', t0.heardAt, 0);
  await a.route([W]);
  const t = await a.tracker();
  is('a delivery is noted', t.heardAt > 0 && t.wallets === t0.wallets, true);
}

console.log('\nthe fan-out queue');
{
  const a = new Audience(memoryStorage());
  for (let i = 1; i <= 30; i++) await a.add(i);
  const uids = Array.from({ length: BATCH + 5 }, (_, i) => i + 1);
  is('a message for many is queued, not sent inline', (await a.enqueue({ uids: [...uids, 3], html: 'entry' })).queued, uids.length);
  const got = [];
  const send = async (id, html) => { got.push(id + ':' + html); return id === 2 ? 'gone' : 'ok'; };
  let r = await a.drain(send);
  is('one batch per tick', got.length, BATCH);
  is('more to come', r.more, true);
  r = await a.drain(send);
  is('everyone once', got.length, uids.length);
  is('the queue empties', r.more, false);
  is('a blocked account is forgotten', await a.count(), 29);
  is('nothing to queue is refused', (await a.enqueue({ uids: [], html: 'x' })).ok, false);
}

console.log('\nwhere the list came from');
{
  const st = memoryStorage();
  /* people who joined before the totals existed: counted from their records */
  await st.put('u:' + String(11).padStart(15, '0'), { at: Date.parse('2026-11-01T10:00:00Z'), src: 'start' });
  await st.put('u:' + String(12).padStart(15, '0'), { at: Date.parse('2026-11-01T11:00:00Z'), src: 'v' });
  await st.put('n', 2);
  const a = new Audience(st);
  let s = await a.stats();
  is('old records are counted once on the first read', s.n, 2);
  is('by source', s.bySrc.start === 1 && s.bySrc.v === 1, true);
  is('by day', s.byDay['2026-11-01'], 2);
  await a.add(20, 'v', { name: 'Ann', via: -1001 });
  await a.add(21, 'v', { via: -1001 });
  await a.add(22, 'v', { via: -1002 });
  await a.add(23, 'start', { via: 55 });
  s = await a.stats();
  is('a captcha Start is credited to its group', s.byVia['-1001'], 2);
  is('a positive id is not a group', (await a.list({ newest: true })).rows.find(r => r.id === 23).via, undefined);
  is('totals follow every join', s.n, 6);
  await a.add(11, 'v', { via: -1002 });
  s = await a.stats();
  is('someone already on the list who verifies later is credited to that group', s.byVia['-1002'], 2);
  is('…without counting them twice', s.n, 6);
  await a.add(20, 'v', { via: -1002 });
  is('first group wins', (await a.list({ newest: true })).rows.find(r => r.id === 20).via, -1001);
  await a.remove(21);
  s = await a.stats();
  is('leaving takes them out of every total', s.n === 5 && s.byVia['-1001'] === 1 && s.bySrc.v === 3, true);
  is('the count stays in step', await a.count(), 5);
  const re = await a.stats({ rebuild: true });
  const norm = o => JSON.stringify(Object.entries(o).sort());
  is('a recount agrees with the running totals', [re.n, norm(re.bySrc), norm(re.byVia)].join('|'), [s.n, norm(s.bySrc), norm(s.byVia)].join('|'));
  const op = await audienceOp(a, { op: 'stats' });
  is('the dispatcher serves the totals', op.ok && op.count === 5 && op.stats.n === 5, true);
}

console.log('\nfinding people');
{
  const a = new Audience(memoryStorage());
  await a.add(777, 'start', { name: 'Kacey Moon', user: 'kmoon_x' });
  await a.add(778, 'start', { name: 'Bob' });
  is('by @username', (await a.search('@KMOON')).rows.map(r => r.id).join(), '777');
  is('by part of a name', (await a.search('moon')).rows.length, 1);
  is('by id', (await a.search('778')).rows[0].name, 'Bob');
  is('nothing for nothing', (await a.search('  ')).rows.length, 0);
}

console.log('\nsending to part of the list');
{
  is('no segment is everyone', cleanSeg({}), null);
  is('a segment keeps only what it knows', JSON.stringify(cleanSeg({ via: '-100', src: 'v<b>', days: 7.9, x: 1 })), JSON.stringify({ src: 'vb', via: -100, days: 7 }));
  is('a positive group id is dropped', cleanSeg({ via: 5 }), null);
  const now = Date.now();
  is('days counts back from now', segMatch({ days: 1 }, { at: now - 2 * 864e5 }, now), false);
  const a = new Audience(memoryStorage());
  for (let i = 1; i <= BATCH * 3; i++) await a.add(i, i % 3 === 0 ? 'v' : 'start', i % 3 === 0 ? { via: -42 } : {});
  is('the count of a segment', await a.segCount({ via: -42 }), BATCH);
  is('a segment nobody is in cannot start', (await a.start({ html: 'x', seg: { via: -9 } })).ok, false);
  const r0 = await a.start({ html: 'hi', seg: { via: -42 } });
  is('a segment starts with its own total', r0.ok && r0.job.total === BATCH, true);
  const got = [];
  let r, ticks = 0;
  do { r = await a.step(async id => { got.push(id); return 'ok'; }); ticks++; } while (r.more && ticks < 20);
  is('only the segment got it', got.length === BATCH && got.every(id => id % 3 === 0), true);
  is('and it finishes', (await a.job()).status, 'done');
  const w = await audienceOp(a, { op: 'start', html: 'again' });
  is('the dispatcher asks the object to wake its alarm', w.ok && w.wake > 0, true);
}

console.log('\ngroup history');
{
  const a = new Audience(memoryStorage());
  await a.seenGroup({ id: -100, title: 'Cats', status: 'member', by: 9, byName: 'Al', byUser: 'al_cat' });
  await a.seenGroup({ id: -100, title: 'Cats', status: 'member', by: 9 });
  await a.seenGroup({ id: -100, status: 'administrator', by: 10 });
  await a.seenGroup({ id: -100, status: 'left', by: 9 });
  const ev = await a.groupEvents();
  is('one line per change, newest first', ev.map(e => e.status).join(), 'left,administrator,member');
  is('who did it is kept', ev[2].byUser === 'al_cat' && ev[2].by === 9, true);
  is('a later line keeps the group\u2019s title', ev[0].title, 'Cats');
  is('what it was before', ev[1].was, 'member');
  is('the group record still says who added it', (await a.groups())[0].byUser, 'al_cat');
}

console.log('\nsponsored');
{
  const { html, buttons } = sponsoredDm({ title: '$<b>X</b>', name: '<script>' }, { chart: 'https://dexscreener.com/solana/x', bubble: 'https://pumpbubble.fun/s/x' });
  is('marked as sponsored', html.startsWith('📣 <b>Sponsored</b>'), true);
  is('the token’s strings are escaped', html.includes('<script>') || html.includes('$<b>X</b>'), false);
  is('buttons go to the token’s own pages', buttons[0].map(b => b.url).join(' '), 'https://dexscreener.com/solana/x https://pumpbubble.fun/s/x');
}

console.log('\nwho is on the list, for the console');
{
  const a = new Audience(memoryStorage());
  await a.add(30, 'start', { name: 'Ann', user: 'ann_trades' });
  await a.add(10, 'v', { name: 'Bob‮ evil', user: 'no spaces allowed' });
  await a.add(20, 'chat');
  const fresh = await a.list({ newest: true });
  is('the newest come first', fresh.rows.map(r => r.id).join(','), '20,10,30');
  is('a name is kept with the record', fresh.rows[2].name + ' @' + fresh.rows[2].user, 'Ann @ann_trades');
  is('a direction override is stripped from a name', fresh.rows[1].name, 'Bob evil');
  is('a username that is not a Telegram handle is not kept', fresh.rows[1].user, undefined);
  is('where they came from is kept', fresh.rows[1].src, 'v');
  await a.add(20, 'start', { name: 'Cy', user: 'cy_' + 'x'.repeat(3) });
  is('somebody who started before names were kept gets one on their next message', (await a.list({ newest: true })).rows[0].name, 'Cy');
  is('a repeat Start still adds nobody', await a.count(), 3);
  is('the id-ordered page', (await a.list({ limit: 2 })).rows.map(r => r.id).join(','), '10,20');
  is('and the page after it', (await a.list({ limit: 2, after: '20' })).rows.map(r => r.id).join(','), '30');
  is('a full page says where the next starts', (await a.list({ limit: 2 })).next, '20');
  await a.remove(10);
  is('someone who left is not listed', (await a.list({ newest: true })).rows.map(r => r.id).join(','), '20,30');
}

console.log('\ngroups the bot met');
{
  const a = new Audience(memoryStorage());
  is('a private chat is not a group', (await a.seenGroup({ id: 42, title: 'me' })).ok, false);
  await a.seenGroup({ id: -1001, title: 'Pons Army', username: 'ponsarmy', type: 'supergroup', status: 'administrator', by: 7, byName: 'Ann', byUser: 'ann_trades' });
  await new Promise(r => setTimeout(r, 5));
  await a.seenGroup({ id: -1002, title: 'Quiet one', type: 'group', status: 'member', by: 8 });
  const g = await a.groups();
  is('both are remembered, newest first', g.map(x => x.id).join(','), '-1002,-1001');
  is('with who added the bot', g[1].byUser, 'ann_trades');
  await a.seenGroup({ id: -1001, status: 'left' });
  const left = (await a.groups()).find(x => x.id === -1001);
  is('a removal keeps the record, marked', left.status + ' ' + (left.leftAt > 0), 'left true');
  is('and keeps who added it and its name', left.byUser + ' ' + left.title, 'ann_trades Pons Army');
  await a.seenGroup({ id: -1001, title: 'Pons Army', status: 'member', by: 9 });
  const back = (await a.groups()).find(x => x.id === -1001);
  is('added again: a new date and nobody marked as gone', (back.leftAt === 0) + ' ' + back.by, 'true 9');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
