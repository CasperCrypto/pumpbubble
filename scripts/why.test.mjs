/* Charts: what the publishers' pages say, the contract days, the arithmetic,
   and the rule that nothing on the page says why a price moved.
   node scripts/why.test.mjs */
import * as W from '../src/why.mjs';
import * as C from '../public/js/whycalc.mjs';
import { EVENTS } from '../src/whyevents.mjs';
import * as AUTO from '../src/whyauto.mjs';
import { whyPage, WHY, isSeoPath, sitemapXml } from '../src/pages.mjs';

let pass = 0, fail = 0;
const ok = (c, name, got) => { if (c) pass++; else { fail++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, a);

/* ---- the Fed's own words ---- */
eq(W.parseStatement('<p>the Committee decided to raise the target range for the federal funds rate by 1/4 percentage point to 4 to 4‑1/4 percent.'), { lo: 4, hi: 4.25 }, 'a rise, with non-breaking hyphens');
eq(W.parseStatement('decided to maintain the target range for the federal funds rate at 3-1/2 to 3-3/4 percent.'), { lo: 3.5, hi: 3.75 }, 'unchanged');
eq(W.parseStatement('decided to keep the target range for the federal funds rate at 0 to 1/4 percent'), { lo: 0, hi: .25 }, 'zero to a quarter');
eq(W.parseStatement('decided to lower the target range for the federal funds rate by 1/2 percentage point, to 4-3/4 to 5 percent.'), { lo: 4.75, hi: 5 }, 'half a point down');
ok(W.parseStatement('nothing about rates') === null, 'no range is null');
eq(W.fraction('3-3/4'), 3.75, '3-3/4'); eq(W.fraction('1/4'), .25, '1/4'); eq(W.fraction('x'), null, 'not a number');
ok(/Fed raises rates to 4\.00–4\.25%/.test(W.fedEvent(['2026-12-09', 4, 4.25, .25]).t) && W.fedEvent(['2026-12-09', 4, 4.25, .25]).imp === 3, 'a change is a big event');
ok(W.fedEvent(['2026-10-28', 3.75, 4, 0]).imp === 2 && /leaves rates/.test(W.fedEvent(['2026-10-28', 3.75, 4, 0]).t), 'no change is a small one');
ok(/monetary20261209a\.htm$/.test(W.statementUrl('2026-12-09')), 'the statement’s address');

/* ---- jobs, as published that morning ---- */
eq(W.parseJobs('Total nonfarm payroll employment rose by 339,000 in May, and the unemployment rate rose by 0.3 percentage point to 3.7 percent, the U.S.'), { n: 339000, u: 3.7 }, 'a change in the rate is not the rate');
eq(W.parseJobs('The unemployment rate rose to 4.3 percent in July, and nonfarm payroll employment edged up by 114,000, the U.S.'), { n: 114000, u: 4.3 }, 'the rate first');
eq(W.parseJobs('Total nonfarm payroll employment changed little in July (+73,000) and has shown little change since April. The unemployment rate, at 4.2 percent, also'), { n: 73000, u: 4.2 }, 'in brackets');
eq(W.parseJobs('Nonfarm payroll employment edged down by 92,000 in February, and the unemployment rate changed little at 4.4 percent.'), { n: -92000, u: 4.4 }, 'a loss');
eq(W.parseJobs('Total nonfarm payroll employment was little changed in November (−6,000), and the unemployment rate held at 4.0 percent.'), { n: -6000, u: 4 }, 'a loss in brackets');
ok(W.parseJobs('Consumer prices rose') === null, 'something else is null');
const entry = (d, x) => `<entry><title>t</title><published>${d}T08:30:00Z</published><content type="html">&lt;p&gt;${x}&lt;/p&gt;</content></entry>`;
eq(W.cpiFeed('<feed>' + entry('2027-01-13', 'In December, the index rose 0.2 percent, and rose 3.5 percent over the last 12 months, not seasonally adjusted.') + entry('2026-11-10', 'In October, prices rose 0.3 percent.') + '</feed>'), [['2027-01-13', '2026-12', 3.5]], 'the inflation feed; a month without a yearly figure is left out');
eq(W.jobsFeed('<feed>' + entry('2027-01-08', 'Total nonfarm payroll employment rose by 50,000 in December, and the unemployment rate was 4.1 percent.') + '</feed>'), [['2027-01-08', '2026-12', 50000, 4.1]], 'the jobs feed');

/* ---- the baked history ---- */
const inOrder = l => l.every((r, i) => !i || r[0] > l[i - 1][0]);
ok(AUTO.FED.length >= 40 && inOrder(AUTO.FED) && AUTO.FED.every(r => r[2] > r[1] && r[2] < 8), 'Fed history');
ok(AUTO.CPI.length >= 55 && inOrder(AUTO.CPI) && AUTO.CPI.every(r => r[2] > -3 && r[2] < 12), 'inflation history');
ok(AUTO.JOBS.length >= 55 && inOrder(AUTO.JOBS) && AUTO.JOBS.every(r => r[3] > 3 && r[3] < 15 && Math.abs(r[2]) < 1e6), 'jobs history: no 0.3% unemployment');
ok(AUTO.NVDA.length >= 20 && AUTO.NVDA.every(r => r[1] > 5e9 && /^https:\/\/www\.sec\.gov\//.test(r[3])), 'Nvidia’s results, fourth quarters included');

/* ---- the events written by hand ---- */
const ids = new Set(W.ASSETS.map(a => a.id)), day = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().slice(0, 10) === d;
for (const e of EVENTS) {
  const [d, a, imp, cat, t, x, u] = e;
  ok(day(d) && a.length && a.every(i => ids.has(i)) && [2, 3].includes(imp) && W.CATS[cat] && /^https:\/\//.test(u), 'row is whole: ' + d + ' ' + t);
  ok(t.length <= 64 && x.length <= 130, 'short enough to read: ' + t, [t.length, x.length]);
  ok(!/\b(because of|caused|sent (?:bitcoin|oil|gold|stocks)|as a result|due to|triggered)\b/i.test(t + ' ' + x), 'says what happened, not why the price moved: ' + t);
}
ok(EVENTS.every((e, i) => !i || e[0] >= EVENTS[i - 1][0]), 'in order of day');
/* the Chinese page reads every one of them (python3 scripts/zh-dict.py) */
globalThis.window = {}; await import('../public/js/zh.js?why'); const ZH = globalThis.window.PB_DICT.zh; delete globalThis.window;
const untold = EVENTS.flatMap(e => [e[4], e[5]]).filter(x => !ZH[x]); ok(!untold.length, 'each line has its Chinese in scripts/zh-dict.py', untold);
const all = W.allEvents();
ok(new Set(all.map(e => e.id)).size === all.length, 'every event has its own id', all.map(e => e.id).filter((x, i, l) => l.indexOf(x) !== i));
ok(W.allEvents([{ ...W.fedEvent(['2026-12-09', 4, 4.25, .25]), t: 'x' }]).filter(e => e.id === 'fed-2026-12-09').length === 1, 'a live read replaces the baked row');

/* ---- contract days ---- */
const week = (from, n) => { const l = []; for (let t = Date.parse(from); l.length < n; t += 864e5) if (![0, 6].includes(new Date(t).getUTCDay())) l.push(new Date(t).toISOString().slice(0, 10)); return l; };
/* the exchange's own calendar: Memorial Day 2026 fell on the 25th */
const d26 = week('2026-01-01', 262).filter(d => !['2026-05-25', '2026-12-25', '2026-04-03', '2026-11-26'].includes(d));
const oil = W.rolls(d26, 'oil');
for (const d of ['2026-05-20', '2026-09-23', '2026-10-21', '2026-03-23']) ok(oil.has(d), 'US crude changes contract on ' + d, [...oil]);
ok(oil.size === 12, 'once a month', oil.size);
ok(W.rolls(week('2026-05-01', 14), 'oil').has('2026-05-20'), 'known before the month’s 25th has been traded', [...W.rolls(week('2026-05-01', 14), 'oil')]);
ok([...W.rolls(d26, 'gold')].length === 10, 'gold: two days, five times a year');
const bars = (days, f) => days.map((d, i) => [d, f(i)]);
const o = W.pack(W.ASSETS.find(a => a.id === 'oil'), bars(d26, i => 100 - (i >= d26.indexOf('2026-05-20') ? 8.8 : 0)), bars(d26, i => 100 - (i >= d26.indexOf('2026-05-20') ? 5.6 : 0)), Date.parse('2027-02-01'));
ok(Math.abs(o.fix['2026-05-20'] + 5.6) < .01 && o.by === 'Brent', 'that day’s move is Brent’s', o.fix['2026-05-20']);

/* ---- the arithmetic ---- */
const mk = (days, c, more = {}) => C.unpack({ ...W.pack({ id: 'x', sym: 'X', name: 'X', kind: 'stocks', ...more }, days.map((d, i) => [d, c[i]]), null, Date.parse('2030-01-01')) });
const days = week('2026-03-02', 12), A = mk(days, [100, 110, 99, 99, 99, 99, 108.9, 108.9, 108.9, 108.9, 108.9, 54.45]);
eq(A.d, days, 'packed days come back as they were');
ok(Math.abs(A.mv[1] - 10) < 1e-6 && Math.abs(A.mv[2] + 10) < 1e-6 && A.mv[0] === null, 'a day’s move; the first day has none');
const r = C.react(A, { d: '2026-03-03' });
ok(r.i === 1 && Math.abs(r.mv - 10) < 1e-6 && Math.abs(r.week - 8.9) < .001, 'that day, and a week from it', r);
ok(C.react(A, { d: '2026-03-03', pm: 1 }).i === 2, 'news after the close counts on the next day');
ok(C.react(A, { d: '2026-03-07' }).d === '2026-03-09', 'weekend news counts on Monday');
ok(C.react(A, { d: '2025-01-01' }) === null || C.react(A, { d: '2025-01-01' }).i === undefined, 'before the first price there is nothing', C.react(A, { d: '2025-01-01' }));
ok(C.react(A, { d: '2026-03-17' }).week === null, 'a week that has not passed is not a number');
const T = mk(days, days.map((_, i) => 4 + i / 100), { pts: true });
ok(Math.abs(T.mv[3] - .01) < 1e-9, 'a rate moves in points');
const ev = [{ id: 'a', d: '2026-03-03', imp: 3, a: ['x'], t: 'A' }, { id: 'b', d: '2026-03-04', imp: 2, a: ['x'], t: 'B' }, { id: 'c', d: '2026-03-10', imp: 3, a: ['y'], t: 'C' }];
const big = C.biggest(A, ev, 1, 4);
ok(big[0].d === '2026-03-17' && !big[0].ev.length && !big[0].prev.length, 'the biggest day has nothing on record, and says so', big[0]);
const mar4 = big.find(b => b.d === '2026-03-04');
ok(mar4 && mar4.ev[0].id === 'b' && mar4.prev[0].id === 'a', 'a small event keeps the big one of the day before', mar4);
ok(!big.some(b => b.ev.some(e => e.id === 'c')), 'another chart’s event is not put on this one');
{ /* a coin trades every day: weekends move 1%, weekdays 4%, news days 6% */
  const days = Array.from({ length: 200 }, (_, i) => new Date(Date.parse('2026-01-01T00:00:00Z') + i * 864e5).toISOString().slice(0, 10));
  const news = days.filter((d, i) => i > 5 && new Date(d).getUTCDay() === 3 && i % 2), up = d => (news.includes(d) ? 1.06 : new Date(d).getUTCDay() % 6 ? 1.04 : 1.01);
  let v = 100; const A = mk(days, days.map((d, i) => (v = i ? v * (i % 2 ? up(d) : 1 / up(d)) : v)), { kind: 'coin' });
  const u = C.usual(A, news.map((d, i) => ({ id: 'n' + i, d, k: 'cpi', a: ['x'] })), [['cpi', 'Inflation', e => e.k === 'cpi']]);
  ok(u && Math.abs(u.other - 4) < .2 && u.days < 140, 'news days are held against other weekdays, not a coin’s quiet weekend', u && [u.other, u.days]); }

/* ---- the whole read, with the world played by a fake ---- */
const now = Date.parse('2027-01-29T15:00:00Z');
const ts = d26.concat(week('2027-01-04', 20)).map(d => Date.parse(d + 'T14:30:00Z') / 1000);
let asked = [];
const fake = (down = '') => async u => {
  asked.push(String(u));
  if (down && String(u).includes(down)) return new Response('no', { status: 429 });
  if (/spark/.test(u)) { const o = {}; for (const s of new URL(u).searchParams.get('symbols').split(',')) o[s] = { timestamp: ts, close: ts.map((_, i) => (i === 5 ? null : /^ZQ/.test(s) ? 95.86 : 100 + i)) }; return new Response(JSON.stringify(o)); }
  if (/cpi\.rss/.test(u)) return new Response(entry('2027-01-13', 'In December, the index rose 3.5 percent over the last 12 months.'));
  if (/empsit\.rss/.test(u)) return new Response(entry('2027-01-08', 'Total nonfarm payroll employment rose by 50,000 in December, and the unemployment rate was 4.1 percent.'));
  if (/monetary20270127a/.test(u)) return new Response('decided to maintain the target range for the federal funds rate at 4 to 4-1/4 percent.');
  if (/data\.sec\.gov/.test(u)) return new Response(JSON.stringify({ cik: '1', filings: { recent: { form: ['8-K'], items: ['2.02,9.01'], filingDate: ['2027-01-28'], acceptanceDateTime: ['2027-01-28T21:10:00.000Z'], accessionNumber: ['0001-27-000001'], primaryDocument: ['a.htm'] } } }));
  return new Response('?', { status: 404 });
};
W._reset(); asked = [];
const p = await W.chartsPayload({ fetcher: fake(), now });
ok(p.ok && p.assets.length === 10 && asked.filter(u => /spark/.test(u) && !/ZQ/.test(u)).length === 1, 'ten charts, one price request', asked.length);
ok(p.odds && p.odds.meet === '2027-03-17' && p.odds.odds[0].s === 0 && p.odds.second === undefined, 'and what traders expect of the next meeting', p.odds);
ok(['cpi-2027-01-13', 'jobs-2027-01-08', 'fed-2027-01-27', 'nvda-2027-01-28', 'ant-2027-01-28'].every(id => p.events.some(e => e.id === id)), 'new releases add themselves', p.failed);
ok(/leaves rates/.test(p.events.find(e => e.id === 'fed-2027-01-27').t), 'a decision is compared with the one before');
ok(p.next.length && p.next.every(n => n.t > now), 'what is ahead');
ok(C.unpack(p.assets[0]).n === ts.length - 1, 'a missing close is a missing day, not a zero');
asked = []; await W.chartsPayload({ fetcher: fake(), now: now + 60_000 }); ok(!asked.length, 'asked again within two minutes: nothing is read');
const late = await W.chartsPayload({ fetcher: fake('yahoo'), now: now + 10 * 60_000 });
ok(late.stale && late.at === p.at && late.assets.length === 10, 'a refusal serves the last good prices, and says they are old');
W._reset(); let threw = ''; try { await W.chartsPayload({ fetcher: fake('yahoo'), now }); } catch (e) { threw = e.message; } ok(/429/.test(threw), 'nothing to show is an error, not an empty chart', threw);
W._reset(); asked = []; const dry = await W.chartsPayload({ fetcher: fake('ZQ'), now }); ok(dry.ok && !dry.odds && dry.assets.length === 10, 'no odds: the charts stand without them');
asked = []; await W.chartsPayload({ fetcher: fake('ZQ'), now: now + 30_000 }); ok(!asked.length, 'and a failed read of them is not asked again at once', asked);
W._reset(); const half = await W.chartsPayload({ fetcher: fake('bls.gov'), now });
ok(half.failed.length === 2 && half.events.some(e => e.id === 'fed-2027-01-27'), 'one publisher down leaves the others', half.failed);
const notes = (() => { const m = new Map(); return { get: async k => m.get(k) || null, put: async (k, v) => { m.set(k, v); } }; })();
W._reset(); let reads = 0; const mine = async () => { reads++; return [W.cleanEvent({ d: '2027-01-20', t: 'Something big', u: 'https://example.com/a', a: ['btc'], cat: 'world' })]; };
ok((await W.chartsPayload({ fetcher: fake(), now, notes, mine })).events.some(e => e.t === 'Something big'), 'the operator’s own event is drawn');
W._reset(); asked = []; await W.chartsPayload({ fetcher: fake(), now: now + 1000, notes, mine }); ok(!asked.length && reads === 1, 'another isolate reads the edge copy, not the sources or the store', [asked.length, reads]);
ok(W.gaps(p).length === 0, 'steady prices have no gaps to fill');

/* ---- what the operator types ---- */
ok(W.cleanEvent({ d: '2026-02-30', t: 'abcd', u: 'https://a.b', a: ['btc'] }).error, 'a day that does not exist');
ok(W.cleanEvent({ d: '2026-02-03', t: 'abcd', u: 'javascript:alert(1)', a: ['btc'] }).error, 'a link that is not https');
ok(W.cleanEvent({ d: '2026-02-03', t: 'abcd', u: 'https://a.b/"onclick=x', a: ['btc'] }).error, 'a link that breaks out of its quotes');
ok(W.cleanEvent({ d: '2026-02-03', t: 'abcd', u: 'https://a.b', a: ['nope'] }).error, 'no chart picked');
ok(!/[<>]/.test(W.cleanEvent({ d: '2026-02-03', t: '<img src=x>', u: 'https://a.b', a: ['btc'] }).t), 'no markup');

/* ---- the pages a search engine reads ---- */
for (const s of Object.keys(WHY)) { const h = whyPage(p, s, now); ok(h && h.includes('<h1') && !/undefined|NaN|null%/.test(h) && isSeoPath('/why/' + s), '/why/' + s); }
ok(whyPage(p, 'nope') === null && !isSeoPath('/why/nope') && !isSeoPath('/why/constructor'), 'no other page exists');
ok((sitemapXml([], now).match(/\/why\//g) || []).length === Object.keys(WHY).length, 'all in the sitemap, once');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
