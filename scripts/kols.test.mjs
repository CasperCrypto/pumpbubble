/* ==========================================================================
   KOLs — who pump.fun pays to call, and whether following them paid.

       node scripts/kols.test.mjs

   What is pinned:
     - a payout row keeps its Solana wallet even when pump.fun lists an EVM
       one first, and is dropped only when it names nobody;
     - pump.fun's caller stats become one record per payout window, and a
       figure it did not send stays unknown;
     - an empty payout answer never replaces a board;
     - records are fetched coldest-first, best-paid first, and not again for
       six hours; a 429 stops the tick and backs off;
     - one tick stays inside its request budget, board tick or not;
     - the board joins followers and records onto pump.fun's own order.
   ========================================================================== */

import { KolBook, shapePayout, shapeProfile, shapeRecord, pollKols, withKols, median, boardSummary, spearman, tradingOf, paidWallets,
  PAYOUTS, userUrl, KOL_PERIODS, KOL_PER_TICK, KOL_WARM, REC_TTL, PAY_EVERY } from '../src/kols.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (JSON.stringify(got) === JSON.stringify(want) ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));
const near = (n, got, want, eps = 1e-9) => (got != null && Math.abs(got - want) < eps ? ok(n) : no(n, `got ${got}, want ${want}`));

const B58 = '123456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
const sol = i => (B58[i % 50] + B58[Math.floor(i / 50) % 50]).padEnd(43, 'k') + 'Z';
const NOW = Date.parse('2026-10-11T12:00:00Z');

const entry = (i, extra = {}) => ({
  rank: i + 1, userId: 'u-' + i, username: 'kol' + i, profileImageUrl: 'https://socialimages.pump.fun/p/' + i + '.png',
  isVerified: i % 2 === 0, walletAddress: sol(i), wallets: [sol(i)], totalPaidUsdc: 300000 - i * 1000, payoutCount: 60 - i,
  lastPaidAt: '2026-10-10T15:11:30.114Z', ...extra,
});

console.log('\nshapes');
{
  const r = shapePayout(entry(0, { walletAddress: '0x826fc54012f74c0cd7bccc5a6b964686322201ca', wallets: ['0x826fc54012f74c0cd7bccc5a6b964686322201ca', sol(7)] }));
  is('an EVM-first row keeps its Solana wallet', r.wallet, sol(7));
  is('paid and payouts carried', [r.paid, r.payouts, r.rank], [300000, 60, 1]);
  is('avatar must be https', shapePayout(entry(1, { profileImageUrl: 'javascript:alert(1)' })).avatar, '');
  is('a row naming nobody is dropped', shapePayout({ rank: 3, totalPaidUsdc: 5 }), null);
  is('a row with only an EVM wallet is kept, without a record to read', shapePayout(entry(2, { walletAddress: '0xabc', wallets: [] })).wallet, '');
  is('negative paid is not a payout', shapePayout(entry(3, { totalPaidUsdc: -5 })).paid, 0);

  const p = shapeProfile({ followers: 92122, following: 27, x_username: 'Yennii56', kind: 'person', is_banned: false });
  is('profile: followers, handle', [p.followers, p.xh, p.person], [92122, 'Yennii56', true]);
  is('an illegal X handle is not printed', shapeProfile({ followers: 5, x_username: 'not a handle!' }).xh, '');
  is('zero followers is zero, not unknown', shapeProfile({ followers: 0 }).followers, 0);
  is('missing followers is unknown', shapeProfile({}).followers, null);
}

console.log('\nthe record, window by window');
/* callout-stats as pump.fun sends it — cupsey's, 2026-12-22, trimmed */
const stats = (o = {}) => ({
  daily: { totalCallouts: 11, medianMultiple: 2.5, averageMultiple: 13.7, twoXPercent: 72.7, tailCohort24h: 6000, tailPnl24hUsd: 62000 },
  weekly: { totalCallouts: 20, medianMultiple: 2.9, averageMultiple: 5, twoXPercent: 80, tailCohort24h: 11000, tailPnl24hUsd: -15000 },
  monthly: { totalCallouts: 70, medianMultiple: 3.18, averageMultiple: 6.74, twoXPercent: 81.4, tailCohort24h: 27878, tailPnl24hUsd: -187480.59 },
  allTime: { totalCallouts: 309, medianMultiple: 3.4, averageMultiple: 7, twoXPercent: 83.5, tailCohort24h: 54000, tailPnl24hUsd: -296000 },
  computedAt: '2026-12-22T22:17:41.754Z', ...o });
{
  const r = shapeRecord(stats());
  is('one record per payout window', Object.keys(r).sort(), ['1d', '1m', '1w', 'all']);
  is('all time is all time', [r.all.n, r.all.medPeak, r.all.tails, r.all.tailPnl], [309, 3.4, 54000, -296000]);
  near('a percentage becomes a share', r['1m'].hit2, 0.814);
  const quiet = shapeRecord(stats({ daily: { totalCallouts: 0, medianMultiple: 0, twoXPercent: 0, tailCohort24h: 0, tailPnl24hUsd: 0 } }))['1d'];
  is('no calls today: no rate, no peak, no result — never zeros', quiet, { n: 0, medPeak: null, avgPeak: null, hit2: null, tails: 0, tailPnl: null });
  is('nobody bought through them: no result', shapeRecord({ weekly: { totalCallouts: 4, twoXPercent: 0, tailCohort24h: 0, tailPnl24hUsd: 0 } })['1w'].tailPnl, null);
  is('...and a 2× rate of zero is a rate', shapeRecord({ weekly: { totalCallouts: 4, twoXPercent: 0 } })['1w'].hit2, 0);
  is('a missing result is unknown, not nil', shapeRecord({ weekly: { totalCallouts: 4, tailCohort24h: 9 } })['1w'].tailPnl, null);
  is('an empty answer is no record', [shapeRecord({}), shapeRecord(null)], [null, null]);
  is('median of an even list', median([1, 2, 3, 10]), 2.5);
  is('median of nothing', median([]), null);
}

console.log('\nthe book');
{
  const kb = new KolBook();
  is('an empty answer does not create a board', kb.applyPayouts('all', { entries: [] }, NOW), 0);
  kb.applyPayouts('all', { entries: [0, 1, 2, 3].map(i => entry(i)), totalEarners: 812 }, NOW);
  is('an empty answer never replaces a board', (kb.applyPayouts('all', { entries: [] }, NOW + 1), kb.boards.all.rows.length), 4);
  is('total earners kept', kb.boards.all.total, 812);
  is('everyone on the board is someone to read', kb.people.size, 4);
  is('the best paid are read first', kb.needed(NOW, 2), [sol(0), sol(1)]);
  kb.applyRecord(sol(0), stats(), NOW);
  kb.applyProfile(sol(0), { followers: 118253, x_username: 'chairman' }, NOW);
  is('a KOL with a fresh record is not asked again', kb.needed(NOW + 1000, 4).includes(sol(0)), false);
  is('cold before stale: nobody without a record waits behind a refresh', kb.needed(NOW + REC_TTL + 1, 1), [sol(1)]);
  kb.failed(sol(1), NOW);
  is('a failed KOL waits a quarter of an hour', kb.needed(NOW + 60_000, 4).includes(sol(1)), false);
  kb.failed(sol(2), NOW, 429);
  is('a 429 pauses every read', kb.needed(NOW + 60_000, 4), []);

  const b = kb.board('all');
  is('the board keeps pump.fun’s order', b.rows.map(r => r.rank), [1, 2, 3, 4]);
  is('followers and handle joined', [b.rows[0].followers, b.rows[0].xh], [118253, 'chairman']);
  is('the record joined', [b.rows[0].n, b.rows[0].medPeak, b.rows[0].tailPnl], [309, 3.4, -296000]);
  kb.applyPayouts('1w', { entries: [entry(0)] }, NOW);
  is('a week’s pay is beside the week’s record', kb.board('1w').rows[0].tailPnl, -15000);
  delete kb.boards['1w'];
  is('no record yet is null, not zero', [b.rows[1].tailPnl, b.rows[1].n, b.rows[1].followers], [null, null, null]);
  is('...and an empty answer does not make one', (() => { try { kb.applyRecord(sol(1), {}, NOW); return 'stored'; } catch (e) { return e.message; } })(), 'empty record');
  near('paid per payout', b.rows[0].perPayout, 300000 / 60);
  is('a period with no board yet falls back to all-time', kb.board('1w').rows.length, 4);

  const back = KolBook.from(JSON.parse(JSON.stringify(kb.toJSON())));
  is('a saved book reads back', [back.board('all').rows[0].followers, back.board('all').rows[0].tails, back.people.size], [118253, 54000, 4]);
  const old = KolBook.from({ boards: kb.boards, people: [{ wallet: sol(0), hist: { n: 100, medNow: 0.07 }, histAt: NOW - 60 * 864e5, profile: { followers: 5 }, profileAt: NOW }] });
  is('October’s call-list record is dropped, and read anew first', [old.people.get(sol(0)).hist, old.board('all').rows[0].n, old.needed(NOW, 1)], [undefined, null, [sol(0)]]);
}

const asked = [];
const http = (fail = {}) => ({ get: async url => {
  asked.push(url);
  for (const [frag, status] of Object.entries(fail)) if (url.includes(frag)) { const e = new Error(String(status)); e.status = status; throw e; }
  if (url.startsWith(PAYOUTS)) return { entries: Array.from({ length: 40 }, (_, i) => entry(i)), totalEarners: 500 };
  if (url.includes('/callout-stats')) return stats();
  if (url.includes('/users/')) return { followers: 1000 };
  return {};
} });

console.log('\nthe tick');
{
  const kb = new KolBook();
  let out = await pollKols(kb, NOW, http());
  is('the first tick reads all four boards', asked.filter(u => u.startsWith(PAYOUTS)).length, Object.keys(KOL_PERIODS).length);
  ok('each period asked by name', asked.some(u => u.includes('period=1w')) && !asked[0].includes('period=') ? '' : 'missing');
  is('a board tick reads only the slow number of KOLs', out.people, KOL_PER_TICK);
  ok('a board tick stays inside its budget', asked.length <= 4 + 2 * KOL_PER_TICK ? `${asked.length} requests` : (no('budget', asked.length), ''));
  asked.length = 0;
  out = await pollKols(kb, NOW + 30_000, http());
  is('the boards wait half an hour', asked.filter(u => u.startsWith(PAYOUTS)).length, 0);
  is('a cold book warms faster', out.people, KOL_WARM);
  is('two requests per KOL: record and profile', asked.length, 2 * KOL_WARM);
  is('the record comes from caller stats', asked.some(u => u.endsWith('/users/' + sol(KOL_PER_TICK) + '/callout-stats')), true);
  ok('followers from the profile endpoint', asked.includes(userUrl(sol(KOL_PER_TICK))) ? '' : 'missing');
  asked.length = 0;
  out = await pollKols(kb, NOW + 60_000, http({ '/callout-stats': 429 }));
  is('a 429 stops the tick at once', asked.length, 1);
  is('and backs off', kb.needed(NOW + 90_000, 3), []);
  asked.length = 0;
  await pollKols(kb, NOW + PAY_EVERY + 1, http({ [PAYOUTS]: 429 }));
  is('a refused board read stops at the first of the four', asked.filter(u => u.startsWith(PAYOUTS)).length, 1);

  const kb2 = new KolBook();
  await pollKols(kb2, NOW, http({ 'period=1d': 500 }));
  is('one board failing keeps the others', Object.keys(kb2.boards).sort(), ['1m', '1w', 'all']);
}

console.log('\nprofiles that will not come');
{
  /* every profile refused for good: the records must still all be refreshed */
  const kb = new KolBook();
  const shut = { get: async u => { if (u.includes(PAYOUTS)) return { entries: Array.from({ length: 100 }, (_, i) => entry(i)) }; if (u.includes('/callout-stats')) return stats(); const e = new Error('403'); e.status = 403; throw e; } };
  let at = NOW;
  for (let i = 0; i < 60 * 14; i++, at += 60_000) await pollKols(kb, at, shut);
  const late = [...kb.wanted().keys()].map(w => kb.people.get(w)).filter(p => !p || !p.recAt || at - p.recAt > REC_TTL + 2 * 3600_000);
  is('after fourteen hours no record is long out of date', [kb.wanted().size, late.length], [100, 0]);
}

console.log('\na record that will not come');
{
  asked.length = 0;
  const kb = new KolBook();
  await pollKols(kb, NOW, http({ '/callout-stats': 403 }));
  const read = [...kb.people.values()].filter(p => p.profileAt === NOW);
  is('the followers are read all the same', [read.length > 0, read.every(p => p.profile.followers === 1000 && !p.rec)], [true, true]);
  is('and the KOL is left alone for a quarter of an hour', kb.needed(NOW + 60_000, 50).some(w => read.some(p => p.wallet === w)), false);
}

console.log('\nthe dev wrapper');
{
  const seen = [];
  const callers = async (op, b) => { seen.push(op); return { ok: true, from: 'callers' }; };
  const fn = withKols(callers, { get: async () => ({ entries: [entry(0)] }) });
  const r = await fn('kols', { period: 'nope' });
  is('an unknown period reads all-time', r.period, 'all');
  is('other ops go to the callers', (await fn('board')).from, 'callers');
  await fn('tick');
  is('a tick reaches the callers too', seen.includes('tick'), true);
  is('and fills the board', (await fn('kols', { period: 'all' })).rows.length, 1);
}

console.log('\nwhat the board adds up to');
{
  /* ten KOLs: pay rises as what a buy made falls; the best paid six lost */
  const rows = Array.from({ length: 10 }, (_, i) => ({ wallet: sol(100 + i), paid: (10 - i) * 1000, n: 50,
    tails: 1000, tailPnl: (i - 6 + 0.5) * 1000, hit2: 0.7 - i * 0.03, recAt: NOW - i * 3600_000 }));
  const s = boardSummary(rows);
  is('paid is the sum', s.paid, 55000);
  is('the top ten is everyone here', s.top10Share, 1);
  is('every row has a record', [s.withRecord, s.withTails], [10, 10]);
  is('the buyers, together', [s.tails, s.tailPnl], [10000, rows.reduce((x, r) => x + r.tailPnl, 0)]);
  near('six in ten cost their followers money', s.losing, 0.6);
  near('and they took this much of it', s.paidToLosing, 45 / 55);
  near('pay against what a buy made: perfectly opposed', s.payVsTail, -1);
  near('pay with the 2× rate: perfectly together', s.payVsHit2, 1);
  is('the records span what was read', s.recordsTo - s.recordsFrom, 9 * 3600_000);
  is('three calls are not a record', boardSummary([{ paid: 10, n: 3, hit2: 1, recAt: NOW }]).withRecord, 0);
  is('nor are twelve buyers a verdict', [boardSummary([{ paid: 10, n: 50, tails: 12, tailPnl: -900, recAt: NOW }]).withTails, boardSummary([{ paid: 10, tails: 12, tailPnl: -900, recAt: NOW }]).tailPnl], [0, null]);
  const half = boardSummary(rows.map((r, i) => (i < 5 ? r : { ...r, n: null, tails: null, tailPnl: null, hit2: null, recAt: 0 })));
  is('half the records read: no sum yet, and it says how far', [half.complete, half.read, half.tailPnl, half.losing, half.paid], [false, 5, null, null, 55000]);
  is('nothing to correlate with under five', spearman([1, 2], [2, 1]), null);
  near('ties are averaged', spearman([1, 1, 2, 3, 4], [1, 1, 2, 3, 4]), 1);
}

console.log('\nKOLs who also bank trading');
{
  const W1 = sol(200), W2 = sol(201);
  const trading = new Map([[W2, { weekly: { rank: 4, realized: 12_000, at: NOW }, daily: { rank: 0 } }]]);
  const t = tradingOf(trading, { wallet: W1, wallets: [W1, W2] });
  is('found under the row’s second wallet', t && t.weekly.rank, 4);
  is('a zero rank is no rank', t && t.daily, undefined);
  is('nobody on the boards is null', tradingOf(trading, { wallet: sol(202), wallets: [] }), null);
  const e = { rank: 1, username: 'two', walletAddress: '0x' + 'a'.repeat(40), wallets: ['0x' + 'a'.repeat(40), W1, W2], totalPaidUsdc: 5, payoutCount: 1 };
  const r = shapePayout(e);
  is('a payout row keeps every Solana wallet', JSON.stringify(r.wallets), JSON.stringify([W1, W2]));
  const kb = new KolBook();
  kb.applyPayouts('all', { entries: [e] }, NOW);
  is('every paid wallet is known', [...paidWallets(kb)].sort().join(), [W1, W2].sort().join());
  const b = kb.board('all', trading);
  is('the board carries the trading join', b.rows[0].trading && b.rows[0].trading.weekly.realized, 12_000);
  is('…and its summary', b.summary && b.summary.alsoTraders, 1);
  is('a window with no board says it served all-time', kb.board('1w').period, 'all');
  is('…and the window it has, it names', kb.board('all').period, 'all');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
