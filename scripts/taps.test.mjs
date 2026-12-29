/* ==========================================================================
   Tap wars — the arena's rules.

       node scripts/taps.test.mjs

   What is pinned here is the contract the tab makes with a community: a round is
   a day and everyone starts it from nothing, a prize needs taps and people, lasts
   three hours, once a round, and only a token that gives something back can win
   one; rank decides who wears it; one address cannot out-tap a crowd.
   ========================================================================== */

import { Arena, arenaOp, AD_MIN, GOLD_MIN, AD_SLOTS, GOLD_SLOTS, PRIZE_MS, MIN_MEMBERS, GOLD_PEOPLE,
         TAP_MAX_PER_REQ, IP_PER_10S, IP_PER_DAY, ADD_PER_IP_DAY, MAX_TOKENS, BOT_BONUS,
         roundOf, roundEnds, nameOf, STREAK_BONUS, LUCKY, BONUS_IP_DAY, HOME_MS, SUPPORT_MS, PAID_MS } from '../src/taps.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (got === want ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

const T0 = 1_800_000_000_000;
const B58 = '123456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
const MINT = i => 'M' + B58[i % 50] + B58[Math.floor(i / 50) % 50] + 'x'.repeat(29) + 'pump';   // 36 base58 chars
const tok = (i, o = {}) => ({ mint: MINT(i), chain: 'solana', sym: 'T' + i, name: 'Token ' + i, img: '', mcap: 1000 * i, ...o });

/* the group of each of these runs the bot, `m` people in it */
const bots = (a, is, now, m = 200) => a.home({ keys: is.map(i => [MINT(i), m]) }, now);
/* taps from at least `p` addresses, so the people a prize asks for are there */
function many(a, key, n, now, seed = 0, p = GOLD_PEOPLE) {
  for (let i = 0; i < p; i++) a.tap(key, 1, '10.9.' + seed % 250 + '.' + i, now);
  crowd(a, key, n - p, now, seed);
}

/* Tap `n` from as many addresses as it takes, so per-IP caps do not get in
   the way of testing the ranking. */
function crowd(a, key, n, now, seed = 0) {
  let left = n, ipn = seed;
  while (left > 0) {
    const ip = '10.0.' + Math.floor(ipn / 250) + '.' + (ipn % 250);
    const r = a.tap(key, Math.min(TAP_MAX_PER_REQ, left), ip, now);
    if (!r.ok) throw new Error(r.error);
    left -= r.counted;
    if (r.counted < Math.min(TAP_MAX_PER_REQ, left + r.counted)) ipn++;
  }
}

console.log('\nadd');
{
  const a = new Arena();
  const r = a.add(tok(1), '1.1.1.1', T0);
  is('adds a resolved token', r.ok && r.row.sym, 'T1');
  is('starts at zero taps', r.row.taps, 0);
  is('adding it again returns the row, not an error', a.add(tok(1), '2.2.2.2', T0).existed, true);
  is('a ticker with its own dollar sign does not get two', a.add(tok(50, { sym: '$JOBLESS' }), '4.4.4.4', T0).row.sym, 'JOBLESS');
  is('refuses junk', a.add({ mint: 'nope' }, '1.1.1.1', T0).ok, false);
  is('refuses nothing', a.add(null, '1.1.1.1', T0).ok, false);
  for (let i = 2; i <= ADD_PER_IP_DAY; i++) a.add(tok(i), '1.1.1.1', T0);
  is('one address adds ' + ADD_PER_IP_DAY + ' a day', a.add(tok(99), '1.1.1.1', T0).ok, false);
  is('…and is fine the next day', a.add(tok(99), '1.1.1.1', T0 + 864e5 + 1).ok, true);
  const evm = a.add({ addr: '0x181f9463b85c8d40ce9ed4eb64b42fdde7824ff5', chain: 'robinhood', sym: 'FN', name: 'Factory New' }, '3.3.3.3', T0);
  is('an EVM contract keys by address', evm.key, '0x181f9463b85c8d40ce9ed4eb64b42fdde7824ff5');
}

console.log('\ntap — caps');
{
  const a = new Arena();
  a.add(tok(1), '1.1.1.1', T0);
  const k = MINT(1);
  is('a batch is capped at ' + TAP_MAX_PER_REQ, a.tap(k, 500, '9.9.9.9', T0).counted, TAP_MAX_PER_REQ);
  is('…and the page is told', a.tap(k, 500, '9.9.9.8', T0).limited, true);
  is('zero taps is refused', a.tap(k, 0, '9.9.9.9', T0).ok, false);
  is('an unknown token is refused', a.tap(MINT(77), 5, '9.9.9.9', T0).ok, false);
  /* ten-second window */
  let got = 0;
  for (let i = 0; i < 10; i++) got += a.tap(k, 50, '5.5.5.5', T0 + i * 100).counted;
  is('one address gets ' + IP_PER_10S + ' in ten seconds', got, IP_PER_10S);
  is('…then nothing', a.tap(k, 10, '5.5.5.5', T0 + 2000).counted, 0);
  is('…until the window moves', a.tap(k, 10, '5.5.5.5', T0 + 10_001).counted, 10);
  /* day */
  const b = new Arena();
  b.add(tok(1), '1.1.1.1', T0);
  let day = 0;
  for (let i = 0; i < 40; i++) day += b.tap(k, 50, '6.6.6.6', T0 + i * 11_000).counted;
  is('one address gets ' + IP_PER_DAY + ' a day', day, IP_PER_DAY);
  is('…and the reply says what is left', b.tap(k, 1, '6.6.6.6', T0 + 40 * 11_000).left, 0);
  is('…another address is unaffected', b.tap(k, 10, '7.7.7.7', T0 + 40 * 11_000).counted, 10);
}

console.log('\nrank and awards');
{
  const a = new Arena();
  for (let i = 1; i <= 8; i++) a.add(tok(i), '1.1.1.' + i, T0);
  bots(a, [1, 2, 3, 4, 5, 6, 7, 8], T0);
  many(a, MINT(1), AD_MIN - 1, T0, 100);
  let st = a.state(T0);
  is('999 taps wins nothing', st.tokens[0].award, '');
  crowd(a, MINT(1), 1, T0, 200);
  st = a.state(T0);
  is('1000 taps and first: a rail slot', st.tokens[0].award, 'ad');
  is('…recorded as an event', st.events[0].kind + ':' + st.events[0].sym, 'ad:T1');
  is('…for three hours', st.tokens[0].until - T0, PRIZE_MS);
  many(a, MINT(2), GOLD_MIN, T0, 300);
  st = a.state(T0);
  is('5000 taps: gold', st.tokens[0].sym + ':' + st.tokens[0].award, 'T2:gold');
  is('the 1000-tap token still has its rail slot', st.tokens[1].award, 'ad');
  is('gold holders do not also take a rail slot', st.ad.some(r => r.key === MINT(2)), false);
  /* fill gold */
  many(a, MINT(3), GOLD_MIN + 10, T0, 400);
  many(a, MINT(4), GOLD_MIN + 20, T0, 500);
  many(a, MINT(5), GOLD_MIN + 30, T0, 600);
  st = a.state(T0);
  is('only ' + GOLD_SLOTS + ' golds', st.gold.length, GOLD_SLOTS);
  is('the fourth 5000+ token falls to a rail slot', st.tokens[3].sym + ':' + st.tokens[3].award, 'T2:ad');
  is('rail slots are ' + AD_SLOTS, st.ad.length, AD_SLOTS);
  is('…held by the next two: T2 and T1', st.ad.map(r => r.sym).join(','), 'T2,T1');
  many(a, MINT(7), AD_MIN + 5, T0, 650);
  st = a.state(T0);
  is('T1 is pushed out of the rail by a bigger tapper', st.tokens.find(r => r.sym === 'T1').award, '');
  is('…T7 has the slot', st.ad.map(r => r.sym).join(','), 'T2,T7');
  is('…and the loss is an event', st.events.some(e => e.kind === 'lost' && e.sym === 'T1'), true);
  is('…naming who took it', st.events.find(e => e.kind === 'ad' && e.sym === 'T7').from, 'T1');
  /* outbid gold */
  many(a, MINT(6), GOLD_MIN + 100, T0, 700);
  st = a.state(T0);
  const flip = st.events.find(e => e.kind === 'gold' && e.sym === 'T6');
  is('a bigger tapper takes gold', st.tokens[0].sym, 'T6');
  is('…and the event names who lost it', flip && flip.from, 'T3');
  is('rank is 1-based in tap order', st.tokens.map(r => r.rank).join(','), '1,2,3,4,5,6,7,8');
  is('held-since is set for holders', st.tokens[0].goldSince > 0, true);
  is('…and zero for the rest', st.tokens[7].goldSince, 0);
}

console.log('\nwho may win');
{
  const a = new Arena(); for (let i = 1; i <= 4; i++) a.add(tok(i), 'x' + i, T0);
  many(a, MINT(1), GOLD_MIN * 2, T0, 100);
  let r = a.state(T0).tokens[0];
  is('twice the taps and no bot: it leads, and wins nothing', [r.sym, r.rank, r.award, r.lock].join(), 'T1,1,,bot');
  is('the tap’s own answer says so too', a.tap(MINT(1), 1, 'y', T0).lock, 'bot');
  bots(a, [1], T0, MIN_MEMBERS - 1); r = a.state(T0).tokens[0];
  is('a group of ' + (MIN_MEMBERS - 1) + ' is too small', r.award + r.lock, 'small');
  bots(a, [1], T0, MIN_MEMBERS); r = a.state(T0).tokens[0];
  is('the bot in a real group opens it at once, for taps already made', r.award + r.lock, 'gold');
  is('a count that failed does not close it', (a.home({ keys: [MINT(1)] }, T0), a.state(T0).tokens[0].award), 'gold');
  is('a day after the bot was taken out it is locked again', a._lock(MINT(1), T0 + SUPPORT_MS + 1), 'bot');
  /* or by paying */
  many(a, MINT(2), AD_MIN, T0, 300); is('no purchase', a.state(T0).tokens[1].award, '');
  a.home({ paid: [[MINT(2), T0 + PAID_MS], ['junk', T0 * 2], [MINT(3), T0 - 1]] }, T0);
  is('a boost or an ad opens the prizes for a week', [a.state(T0).tokens[1].award, a._lock(MINT(2), T0 + PAID_MS - 1), a._lock(MINT(2), T0 + PAID_MS + 1), a._lock(MINT(3), T0)].join(), 'ad,,bot,bot');
  is('…and a later list without it does not take it away', (a.home({ paid: [] }, T0 + 5), a._lock(MINT(2), T0 + 6)), '');
  /* people */
  bots(a, [4], T0); for (let i = 0; i < 26; i++) for (const ip of 'abcd') a.tap(MINT(4), 50, ip, T0 + i * 11_000);
  is('5000 taps from four people are not gold', a.state(T0 + 300_000).tokens.find(x => x.sym === 'T4').award, 'ad');
  is('the number is the operator’s', [a.config({ minMembers: 500 }).ok, a.state(T0).round.members, a._lock(MINT(4), T0), a.config({ minMembers: -1 }).ok].join(), 'true,500,small,false');
}

console.log('\nthree hours, once a round');
{
  const H = 36e5, start = T0 - 14 * H + 24 * H, a = new Arena(); a.add(tok(1), 'x', start); bots(a, [1], start);
  many(a, MINT(1), GOLD_MIN, start + H, 100);
  is('gold', a.state(start + H).tokens[0].award, 'gold');
  is('still gold just before', a.state(start + H + PRIZE_MS - 1).tokens[0].award, 'gold');
  let r = a.state(start + H + PRIZE_MS + 1).tokens[0];
  is('and then it is over: the rail hours ran under the gold', r.award + ' ' + r.used, ' gold');
  is('nothing more this round, whatever it is tapped', [r.award, r.used, (many(a, MINT(1), 2000, start + 8 * H, 300), a.state(start + 8 * H).tokens[0].award)].join(), ',gold,');
  is('and it may again the next', (bots(a, [1], start + 24 * H), many(a, MINT(1), GOLD_MIN, start + 25 * H, 500), a.state(start + 25 * H).tokens[0].award), 'gold');
  is('a prize begun in one round runs on into the next', (() => { const b = new Arena(); b.add(tok(1), 'x', start); bots(b, [1], start + 23 * H); many(b, MINT(1), GOLD_MIN, start + 23 * H, 1); b.state(start + 23 * H); const n = b.state(start + 25 * H).tokens[0]; return n.taps + n.award; })(), '0gold');
}

console.log('\nthe round these rules arrived in');
{
  const H = 36e5, start = T0 - 14 * H + 24 * H;
  const a = new Arena(); for (let i = 1; i <= 3; i++) a.add(tok(i), 'x' + i, start);
  many(a, MINT(1), 60000, start + H, 100); many(a, MINT(2), 1500, start + H, 700); a.state(start + H);
  const saved = JSON.parse(JSON.stringify(a.toJSON())); delete saved.v; delete saved.free; delete saved.sup; saved.held = { gold: [MINT(1)], ad: [] };
  const b = Arena.from(saved); let st = b.state(start + 2 * H);
  is('who held a prize keeps it, and is told what is missing', st.tokens.map(r => r.sym + r.award + '/' + r.lock).join(), 'T1gold/bot,T2/bot,T3/bot');
  const g = JSON.parse(JSON.stringify(saved)); g.tokens[MINT(3)].home = start + H; g.tokens[MINT(3)].added = start - 90 * H; g.tokens[MINT(3)].lastTap = 0;
  is('a group’s coin saved before is still a group’s coin', Arena.from(g).state(start + 2 * H).tokens.filter(r => !r.lock).map(r => r.sym + !!r.quiet).join(), 'T3true');
  is('…to the end of that round', st.tokens[0].until, roundEnds(start));
  st = Arena.from(JSON.parse(JSON.stringify(b.toJSON()))).state(start + 24 * H + 1);
  is('and then it is over, crown and all', [st.gold.length, st.ad.length, st.round.crown, st.round.last.rows[0].lock].join(), '0,0,,1');
}

console.log('\nfull arena');
{
  const a = new Arena();
  for (let i = 0; i < MAX_TOKENS; i++) a.add(tok(i), '1.1.' + Math.floor(i / 4) + '.1', T0);
  is('full', a.state(T0).n, MAX_TOKENS);
  is('one more is refused while everything is fresh', a.add(tok(999), '8.8.8.8', T0).ok, false);
  crowd(a, MINT(3), 100, T0 + 3 * 864e5, 100);          // one token still alive
  const r = a.add(tok(999), '8.8.8.8', T0 + 3 * 864e5);
  is('three days later the idle ones make room', r.ok, true);
  is('…and the tapped one survived', !!a.tokens[MINT(3)], true);
}

console.log('\nround trip');
{
  const a = new Arena();
  a.add(tok(1), '1.1.1.1', T0);
  bots(a, [1], T0); many(a, MINT(1), 1234, T0, 100);
  a.state(T0);
  const b = Arena.from(JSON.parse(JSON.stringify(a.toJSON())));
  is('taps survive serialisation', b.state(T0).tokens[0].taps, 1234);
  is('…and who runs the bot', b.state(T0).tokens[0].lock, '');
  is('awards survive serialisation', b.state(T0).tokens[0].award, 'ad');
  is('events survive serialisation', b.state(T0).events.map(e => e.kind + (e.kind === 'rung' ? e.taps : '')).join(' '), a.state(T0).events.map(e => e.kind + (e.kind === 'rung' ? e.taps : '')).join(' '));
}

console.log('\nthe 24-hour rule');
{
  const a = new Arena();
  a.add(tok(1), '1.1.1.1', T0);
  a.add(tok(2), '1.1.1.2', T0);
  bots(a, [], T0); many(a, MINT(1), GOLD_MIN, T0, 100); a.home({ paid: [[MINT(1), T0 + 9 * 864e5]] }, T0);
  is('a token tapped within the day stays', a.state(T0 + 20 * 36e5).tokens.some(r => r.sym === 'T1'), true);
  is('a token added and never tapped leaves after a day', a.state(T0 + 25 * 36e5).tokens.some(r => r.sym === 'T2'), false);
  is('the round it won keeps its slot to the end of the next one', a.state(T0 + 25 * 36e5).ad.map(r => r.sym).join(), 'T1');
  is('…and then what nobody taps is gone', a.state(T0 + 35 * 36e5).tokens.some(r => r.sym === 'T1'), false);
  is('…and says so in the feed', a.state(T0 + 35 * 36e5).events.some(e => e.kind === 'expired' && e.sym === 'T1'), true);

  const b = new Arena();
  b.add(tok(3), '1.1.1.3', T0);
  crowd(b, MINT(3), 50, T0, 100);
  crowd(b, MINT(3), 50, T0 + 23 * 36e5, 300);
  is('a tap resets the clock', b.state(T0 + 40 * 36e5).tokens.length, 1);

  const c = new Arena();
  is('the hours are the operator’s', c.config({ idleHours: 72 }).ok, true);
  c.add(tok(4), '1.1.1.4', T0);
  is('…a longer window keeps an idle token', c.state(T0 + 48 * 36e5).tokens.length, 1);
  is('…and nonsense is refused', c.config({ idleHours: 0 }).ok, false);
  is('…survives serialisation', Arena.from(JSON.parse(JSON.stringify(c.toJSON()))).cfg.idleHours, 72);
}

console.log('\nthe console');
{
  const a = new Arena();
  a.add(tok(1), '1.1.1.1', T0);
  bots(a, [1], T0); many(a, MINT(1), AD_MIN + 10, T0, 100); a.state(T0);
  is('reset takes the taps to zero', (a.reset(MINT(1), T0), a.state(T0).tokens[0].taps), 0);
  is('…and the slot with them', a.state(T0).tokens[0].award, '');
  is('remove takes it out', (a.remove(MINT(1)), a.state(T0).tokens.length), 0);
  is('removing what is not there says so', a.remove(MINT(9)).ok, false);
}

console.log('\nthe buybot head start');
{
  const a = new Arena();
  const T0 = 1_800_000_000_000;
  const tok = { mint: '7V4vYUApSWg1CWBHSxaEWZ8irJAU4q8pPmpZS3mJpump', sym: 'POK', chain: 'solana' };
  const g = a.grant(tok, BOT_BONUS, T0);
  is('a bot token enters the arena with the head start', g.granted, BOT_BONUS);
  is('and holds it as taps', a.state(T0).tokens.find(t => t.key === tok.mint).taps, BOT_BONUS);
  is('a second setup grants nothing', a.grant(tok, BOT_BONUS, T0 + 1000).granted, 0);
  is('for the round it came in', a.state(T0 + 20 * 36e5).tokens.find(t => t.key === tok.mint).taps, 0);
  const via = new Arena(); arenaOp(via, 'grant', { tok, n: BOT_BONUS, bot: true, members: 80 }, T0);
  is('a setup counts as running the bot from that moment', via._lock(tok.mint, T0), '');
  is('and a launch with the Launch Kit as a purchase', (() => { const l = new Arena(); arenaOp(l, 'grant', { tok, n: 1, paid: true }, T0); return l._lock(tok.mint, T0 + PAID_MS - 1); })(), '');
  const b = new Arena();
  for (let i = 0; i < ADD_PER_IP_DAY; i++) b.add({ mint: '1111111111111111111111111111111' + String.fromCharCode(65 + i) }, 'ip', T0);
  is('server-side, so no address limit applies', b.grant({ addr: '0x' + 'ab'.repeat(20), chain: 'base', sym: 'B' }, BOT_BONUS, T0).granted, BOT_BONUS);
  is('the head start alone is under a rail slot', BOT_BONUS < AD_MIN, true);
  is('nonsense is refused', a.grant({ mint: 'nope' }, 10, T0).ok, false);
}

console.log('\nthe round');
{
  const H = 36e5, start = 1_800_000_000_000 - 14 * H + 24 * H;      // 18:00 UTC
  is('rounds turn at 18:00 UTC', [roundOf(start - 1), roundOf(start)].join(), [roundOf(start) - 1, roundOf(start)].join());
  is('and end a day later', roundEnds(start) - start, 24 * H);
  const a = new Arena(); a.add(tok(1), 'a', start); a.add(tok(2), 'b', start); a.add(tok(3), 'c', start);
  for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) for (let i = 0; i < 2; i++) a.tap(MINT(1), 50, ip, start + H + i * 11_000);
  for (let i = 0; i < 10; i++) a.tap(MINT(2), 50, '9.9.9.9', start + H + i * 11_000);      // more taps, one person
  bots(a, [1, 2], start + 23 * H); let st = a.state(start + 2 * H);
  is('taps this round, and how many people', st.tokens.find(r => r.sym === 'T1').today + '/' + st.tokens.find(r => r.sym === 'T1').people, '300/3');
  is('nobody is crowned before it ends', st.round.crown, null);
  st = a.state(start + 24 * H + 1000);
  is('the crown goes to the most tapped by three or more people', st.round.crown.sym + ' ' + st.round.crown.taps + ' ' + st.round.crown.people, 'T1 300 3');
  is('…and takes a free rail slot under the 1,000 floor', st.ad.map(r => r.sym + (r.crown ? '*' : '')).join(), 'T1*');
  is('…says so once', st.events.filter(e => e.kind === 'crown').length + ':' + st.events.filter(e => e.kind === 'ad').length, '1:0');
  is('the round’s table is kept', st.round.last.rows.map(r => r.sym + r.n).join(), 'T2500,T1300');
  is('a new round starts at nothing', st.tokens.every(r => r.today === 0), true);
  is('the slot goes with the next round', a.state(start + 48 * H + 1000).ad.length, 0);
  const b = new Arena(); b.add(tok(1), 'a', start); for (const ip of ['1', '2', '3']) for (let i = 0; i < 2; i++) b.tap(MINT(1), 50, ip, start + i * 11_000);
  is('a round nobody looked at the end of crowns nobody', b.state(start + 60 * H).round.crown, null);
}

console.log('\na tapper');
{
  const P = '0123456789abcdef', Q = 'fedcba9876543210', seq = () => 0;       // the shortest wait for luck: 6, then 20
  const now = 1_800_000_000_000, D = 864e5;
  const a = new Arena(null, null, seq); a.add(tok(1), 'x', now); const k = MINT(1);
  let r = a.tap(k, 5, 'ip1', now, { pid: P });
  is('the first taps of a round bring the day’s bonus', r.won.streak + ' ' + r.gained, STREAK_BONUS + ' ' + (5 + STREAK_BONUS));
  is('a name nobody typed', /^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/.test(r.me.name) && nameOf(P) !== nameOf(Q), true);
  is('and never their id', JSON.stringify([r, a.state(now)]).includes(P), false);
  is('the page knows when the lucky one is', r.me.luck, 1);
  r = a.tap(k, 5, 'ip1', now + 1000, { pid: P });
  is('it lands, worth ten, and the tenth tap is level 2', [r.won.lucky, r.won.up, r.won.level, r.gained].join(), [1, 2, 20, 5 + LUCKY - 1 + 20].join());
  is('levels count the taps made, not the bonuses', r.me.taps + ' ' + r.me.title, '10 Bubble');
  is('the score is the same sum', r.score, 5 + STREAK_BONUS + 5 + LUCKY - 1 + 20);
  is('without an id a tap is a tap', a.tap(k, 5, 'ip2', now + 1000).gained, 5);
  is('…nor with a made-up one', a.tap(k, 5, 'ip2', now + 1000, { pid: '<script>' }).gained, 5);
  is('a boosted token counts double', a.tap(k, 5, 'ip2', now + 1000, { x2: true }).gained, 10);
  r = a.tap(k, 1, 'ip1', now + D, { pid: P });
  is('a second round in a row: a streak of two, and twice the bonus', r.me.streak + ' ' + r.won.streak, '2 ' + 2 * STREAK_BONUS);
  is('still standing the morning after', a.me(P, 'ip1', now + 2 * D).streak + ' ' + a.me(P, 'ip1', now + 2 * D).played, '2 false');
  is('gone after a missed one', a.me(P, 'ip1', now + 3 * D).streak, 0);
  /* one address with many made-up ids */
  const f = new Arena(null, null, seq); f.add(tok(1), 'x', now); let taps = 0, got = 0;
  for (let i = 0; i < 60; i++) { const x = f.tap(k, 25, 'farm', now + i * 11_000, { pid: i.toString(16).padStart(16, '0') }); taps += x.counted; got += x.gained; }
  is('sixty ids from one address gain a fifth, not a multiple', got - taps, BONUS_IP_DAY);
  is('and are one person to the round', f.state(now + 700_000).tokens[0].people, 1);
  is('the best of the round, by name', f.state(now + 700_000).round.tappers.length <= 5 && !!f.state(now + 700_000).round.tappers[0].name, true);
  const back = Arena.from(JSON.parse(JSON.stringify(a.toJSON())), JSON.parse(JSON.stringify(a.players)));
  is('a restarted object knows them', back.me(P, 'ip1', now + D).taps, 11);
  is('…saved apart from the tokens', JSON.stringify(a.toJSON()).includes('"luck"'), false);
}

console.log('\nrivals');
{
  const now = 1_800_000_000_000, a = new Arena(); a.add(tok(1), 'x', now); a.add(tok(2), 'y', now);
  crowd(a, MINT(1), 40, now, 1); crowd(a, MINT(2), 39, now, 10);
  is('level is not past', a.state(now).events.length, 0);
  a.tap(MINT(2), 5, 'z', now + 1000);
  const e = a.state(now + 1000).events[0];
  is('who passed whom, and the two counts', [e.kind, e.sym, e.from, e.taps, e.than].join(), 'pass,T2,T1,44,40');
  a.tap(MINT(1), 10, 'z', now + 2000); a.tap(MINT(2), 10, 'w', now + 3000);
  is('back and forth inside ten minutes is one event', a.state(now + 3000).events.filter(x => x.kind === 'pass').length, 1);
  a.tap(MINT(1), 20, 'v', now + 700_000);
  is('later it is news again', a.state(now + 700_000).events[0].kind + ' ' + a.state(now + 700_000).events[0].sym, 'pass T1');
}

console.log('\nthe groups’ tokens');
{
  const now = 1_800_000_000_000, H = 36e5, a = new Arena();
  is('who is missing', a.home({ keys: [MINT(1), 'junk'] }, now).missing.join(), MINT(1));
  a.home({ toks: [tok(1)], keys: [MINT(1)] }, now);
  crowd(a, MINT(1), 90, now, 1);
  let r = a.state(now + 30 * H).tokens[0];
  is('nobody tapped for a day: off the board, with its seat kept', [r.sym, r.taps, r.quiet, a.state(now + 30 * H).n].join(), 'T1,0,true,0');
  is('one tap and it is back', (a.tap(MINT(1), 1, 'z', now + 31 * H), !!a.state(now + 31 * H).tokens[0].quiet), false);
  const q = new Arena(); q.home({ toks: [tok(1)], keys: [MINT(1)] }, now);
  is('a seat nobody asked for is not on the board', !!q.state(now).tokens[0].quiet, true);
  is('…until somebody adds it', [q.add(tok(1), 'p', now).existed, !!q.state(now).tokens[0].quiet].join(), 'true,false');
  a.home({ keys: [MINT(1)] }, now + 90 * H);
  is('it stays as long as its group is there', a.state(now + 100 * H).tokens.length, 1);
  is('and three days after, it leaves', (a.home({ keys: [] }, now + 90 * H + HOME_MS + H), a.state(now + 90 * H + HOME_MS + H).tokens.length), 0);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
