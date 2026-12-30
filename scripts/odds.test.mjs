/* What traders expect of the Fed (src/odds.mjs): the arithmetic against a path
   made up here, and what happens when a price is missing. */
import { fedPath, steps, around, contract, readFutures, readSecond, readOdds, stepName, pctOf } from '../src/odds.mjs';
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('  FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const near = (a, b, e = 1e-6) => a != null && Math.abs(a - b) < e;

/* a known path of rates → the month averages it implies → the path back */
const MEET = ['2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28'], RATE = [3.89, 4.14, 4.35, 4.5, 4.6, 4.7, 4.75];
const rateOn = d => RATE[MEET.filter(m => m < d).length], months = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08'];
const avg = m => { const [y, k] = m.split('-').map(Number), n = new Date(Date.UTC(y, k, 0)).getUTCDate(); let s = 0; for (let i = 1; i <= n; i++) s += rateOn(`${m}-${String(i).padStart(2, '0')}`); return s / n; };
const R = Object.fromEntries(months.map(m => [m, avg(m)]));
const P = fedPath(R, MEET);
ok(P.every((x, i) => near(x.before, RATE[i]) && near(x.after, RATE[i + 1])), 'the path comes back whole', P);
const A = fedPath({ ...R, '2026-12': undefined }, MEET.slice(1));
ok(near(A[0].before, 4.14) && near(A[0].after, 4.35), 'without the meeting before it, too', A[0]);
const Q = fedPath({ ...R, '2027-02': undefined, '2027-03': undefined }, MEET.slice(2));
ok(Q[0].before == null && near(Q[0].after, 4.5), 'no price for what the rate is now: unknown, not zero', Q[0]);
ok(near(fedPath(R, MEET.slice(2))[0].before, 4.35), 'a month with no meeting before it says the rate by itself');
const G = fedPath({ ...R, '2027-08': undefined }, MEET); ok(G[5].after == null && G[4].after == null && near(G[1].after, 4.35), 'a missing contract stops only what needs it', G.map(x => x.after));

ok(JSON.stringify(steps(4, 4.2125)) === '[{"s":1,"p":0.85},{"s":0,"p":0.15}]', '0.2125 up is 85% one step', steps(4, 4.2125));
ok(JSON.stringify(steps(4, 4)) === '[{"s":0,"p":1}]', 'no move is no change', steps(4, 4));
ok(JSON.stringify(steps(4, 3.9)) === '[{"s":0,"p":0.6},{"s":-1,"p":0.4}]', 'cuts', steps(4, 3.9));
ok(JSON.stringify(steps(4, 4.3)) === '[{"s":1,"p":0.8},{"s":2,"p":0.2}]', 'more than a step', steps(4, 4.3));
ok(steps(null, 4) === null && steps(4, null) === null && steps(4, 9) === null, 'nothing known or absurd: no odds');
ok(stepName(1) === 'Raise by 0.25' && stepName(-2) === 'Cut by 0.5' && stepName(0) === 'No change', 'names');
ok(pctOf(.85) === '85%' && pctOf(.995) === 'over 99%' && pctOf(.004) === 'under 1%', 'never 0% or 100%');
ok(contract('2027-02') === 'ZQG27.CBT' && contract('2026-12') === 'ZQZ26.CBT', 'contract names');
const T = Date.parse('2026-12-30T21:00:00Z');
ok(around(MEET, T).last === '2026-12-09' && around(MEET, T).ahead[0] === '2027-01-27', 'the last meeting and the next');
ok(around(MEET, Date.parse('2027-01-27T18:59:00Z')).ahead[0] === '2027-01-27' && around(MEET, Date.parse('2027-01-27T19:01:00Z')).ahead[0] === '2027-03-17', 'it changes at 2 pm in New York');

/* Yahoo's answer, faked: 60 days of closes, one missing here and there */
const spark = (over = {}, end = T) => { const j = {}; for (const m of [...months, '2027-09']) { const t = [], c = []; for (let i = 60; i >= 0; i--) { t.push(Math.floor((end - i * 864e5) / 1000)); c.push(R[m] == null || (over[m] && over[m](i)) ? null : +(100 - R[m]).toFixed(4)); } j[contract(m)] = { timestamp: t, close: c }; } return j; };
const reply = o => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), arrayBuffer: async () => new ArrayBuffer(0) });
let asked = 0; const yahoo = j => async () => { asked++; return reply(j); };
const f = await readFutures({ meetings: MEET, now: T, fetcher: yahoo(spark()) });
ok(asked === 1, 'one request');
ok(f.meet === '2027-01-27' && f.odds[0].s === 1 && Math.abs(f.odds[0].p - .84) < .01 && f.rate === 4.14, 'the next meeting', f.odds);
ok(f.path.length === 5 && f.path[0][1] === 4.35 && f.path[4][1] === 4.75, 'and the ones after', f.path);
ok(f.h.length > 50 && f.h.every(([, p]) => p > .8 && p < .9), 'its history', f.h.length);
ok(f.was && f.was.d === '2026-12-09' && f.was.on < '2026-12-09' && f.was.odds[0].s === 1, 'what the last one was given beforehand', f.was);
const g = await readFutures({ meetings: MEET, now: T, fetcher: yahoo(spark({ '2027-02': i => i < 2 })) });
ok(g.day === '2026-12-30' && g.odds[0].p === f.odds[0].p, 'a day left out is a price that did not change', g.day);
const g2 = await readFutures({ meetings: MEET, now: T, fetcher: yahoo(spark({ '2027-02': i => i < 25, '2027-03': i => i < 25 })) }).then(x => x.day, e => e.message);
ok(/not enough/.test(g2), 'but not one that stopped a month ago', g2);
const no = async (n, p) => { try { await p; ok(false, n); } catch (e) { ok(true, n); } };
await no('no prices, no odds', readFutures({ meetings: MEET, now: T, fetcher: yahoo({}) }));
await no('prices three weeks old are not an expectation', readFutures({ meetings: MEET, now: T, fetcher: yahoo(spark({}, T - 21 * 864e5)) }));
await no('no meeting ahead', readFutures({ meetings: ['2026-12-09'], now: T, fetcher: yahoo(spark()) }));

/* Hyperliquid's market as the second opinion */
const meta = (d = '20270127-1900') => ({ questions: [{ question: 1, name: 'template:policyRateDecision', description: `institution:Federal Open Market Committee |scheduledDecision:${d}`, namedOutcomes: [61, 62, 63] }],
  outcomes: [[61, 'NoChange'], [62, 'Decrease'], [63, 'Increase']].map(([o, n]) => ({ outcome: o, name: 'template:policyRate' + n, sideSpecs: [{ name: 'template:Yes' }, { name: 'template:No' }] })) });
const books = {}, hl = (m, book) => async (u, init) => { const b = JSON.parse(init.body); if (b.type === 'outcomeMeta') return reply(m); books[b.coin] = 1; return reply({ levels: book }); };
const bk = (a, b) => [[{ px: String(a), sz: '9' }], [{ px: String(b), sz: '9' }]];
ok(await readSecond({ meet: '2027-01-27', step: 1, fetcher: hl(meta(), bk(.87, .88)) }) === .875 && books['#630'], 'the middle of a tight market, the Yes side', books);
ok(await readSecond({ meet: '2027-01-27', step: 1, fetcher: hl(meta(), bk(.3, .9)) }) === null, 'two sides far apart say nothing');
ok(await readSecond({ meet: '2027-01-27', step: 1, fetcher: hl(meta(), [[], []]) }) === null, 'nor an empty one');
ok(await readSecond({ meet: '2027-03-17', step: 1, fetcher: hl(meta(), bk(.87, .88)) }) === null, 'another meeting is another question');
const both = await readOdds({ meetings: MEET, now: T, fetcher: async (u, i) => { if (/yahoo/.test(u)) return reply(spark()); throw new Error('down'); } });
ok(both.odds[0].s === 1 && both.second === undefined, 'the second opinion failing does not take the first with it');

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
