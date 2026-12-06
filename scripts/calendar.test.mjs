/* Calendar (src/calendar.mjs): US Eastern without a timezone library, the
   Fed's schedule read off its own page, Nasdaq's one-day shift measured from
   the Wednesday-only MBA index, and a calendar that keeps what loaded when a
   read fails. */
import { usDst, etToUtc, etToday, parseFomc, measureShift, eventRows, earningRows, importance, cleanVal,
  calendarData, _resetCalendar, FED_URL, weekday, addDays } from '../src/calendar.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

console.log('time');
ok(!usDst(2026, 3, 8, 1) && usDst(2026, 3, 8, 3), 'daylight time starts 2:00 on the second Sunday of March (8 Mar 2026)');
ok(usDst(2026, 11, 1, 1) && !usDst(2026, 11, 1, 3), 'and ends 2:00 on the first Sunday of November (1 Nov 2026)');
ok(!usDst(2026, 12, 9) && usDst(2026, 7, 29) && !usDst(2026, 2, 28), 'winter and summer');
ok(etToUtc('2026-12-09', '14:00') === Date.UTC(2026, 11, 9, 19, 0), '2:00 pm in December is 19:00 UTC');
ok(etToUtc('2026-07-29', '14:00') === Date.UTC(2026, 6, 29, 18, 0), '2:00 pm in July is 18:00 UTC');
ok(etToUtc('2026-12-09', '24H') === null, 'an all-day row has no clock time');
ok(etToday(Date.UTC(2026, 11, 7, 3, 0)) === '2026-12-06', '03:00 UTC on 7 Dec is still 6 Dec in New York');
ok(weekday('2026-12-09') === 3 && addDays('2026-12-31', 1) === '2027-01-01', 'weekday and day arithmetic');

console.log('the Fed’s schedule');
const meet = (mo, d) => `<div class="row fomc-meeting"><div class="fomc-meeting__month col-xs-5"><strong>${mo}</strong></div>
  <div class="fomc-meeting__date col-xs-4">${d}</div></div>`;
const FED = `<html><div class="panel"><div class="panel-heading"><h4><a id="1">2026 FOMC Meetings</a></h4></div>
  ${meet('January', '27-28')}${meet('March', '17-18*')}${meet('Apr/May', '30-1')}${meet('May', '22 (notation vote)')}${meet('December', '8-9*')}
  </div><div class="panel"><div class="panel-heading"><h4><a id="2">2027 FOMC Meetings</a></h4></div>${meet('January', '26-27')}</div></html>`;
const ms = parseFomc(FED);
ok(ms.length === 5, 'five meetings: a one-day notation vote is not one');
ok(ms[0].start === '2026-01-27' && ms[0].end === '2026-01-28' && !ms[0].sep, 'January 27-28');
ok(ms[1].sep, '* marks a meeting with projections');
ok(ms[2].start === '2026-04-30' && ms[2].end === '2026-05-01', 'Apr/May 30-1 ends in May');
ok(ms[3].decision === Date.UTC(2026, 11, 9, 19, 0), 'the decision is 2:00 pm New York on the second day');
ok(ms[4].end === '2027-01-27', 'the next year’s section keeps its own year');
ok(parseFomc('<html>nothing</html>').length === 0, 'a page without meetings is none');

console.log('Nasdaq rows');
const mba = { country: 'United States', eventName: 'MBA Mortgage Applications', gmt: '07:00', actual: '-3.6%', consensus: '', previous: '1%' };
ok(measureShift([{ q: '2026-12-10', rows: [mba] }]) === 1, 'MBA under a Thursday date: the feed runs a day ahead');
ok(measureShift([{ q: '2026-12-09', rows: [mba] }]) === 0, 'MBA under its Wednesday: no shift');
ok(measureShift([{ q: '2026-12-08', rows: [] }]) === 1, 'no Wednesday in sight: one day, as measured');
ok(importance('US', 'Fed Interest Rate Decision') === 3 && importance('CA', 'BoC Interest Rate Decision') === 3, 'central-bank decisions lead');
ok(importance('US', 'CPI') === 2 && importance('US', 'Core CPI') === 2 && importance('US', 'Nonfarm Payrolls') === 2, 'US inflation and jobs');
ok(importance('US', 'CPI Index, n.s.a.') === 1 && importance('US', 'Redbook') === 1, 'the rest of the US is listed, not flagged');
ok(importance('DE', 'German CPI') === 2 && importance('DE', 'Bavaria CPI') === 0, 'Germany’s CPI, not a state’s');
ok(cleanVal('&nbsp;') === null && cleanVal(' 4.25% ') === '4.25%' && cleanVal('<b>1</b>') === 'b1/b', 'values: nbsp is not out yet, brackets go');
const rows = eventRows('2026-12-10', [
  { country: 'United States', eventName: 'Fed Interest Rate Decision', gmt: '14:00', actual: '&nbsp;', consensus: '4.25%', previous: '4.00%' },
  { country: 'United States', eventName: 'Fed Interest Rate Decision', gmt: '14:00', actual: '&nbsp;', consensus: '4.25%', previous: '4.00%' },
  { country: 'United States', eventName: 'Redbook', gmt: '8:55', actual: '5.1%', consensus: '', previous: '' },
  { country: 'Brazil', eventName: 'GDP', gmt: '07:00', actual: '1%', consensus: '', previous: '' },
  { country: 'Germany', eventName: 'German Factory Orders', gmt: '02:00', actual: '1%', consensus: '', previous: '' },
  { country: 'Japan', eventName: 'GDP', gmt: '24H', actual: '0.1%', consensus: '0.0%', previous: '0.0%' },
], 1);
ok(rows.length === 3, 'a duplicate row, a country not kept and a minor foreign release are dropped');
ok(rows.every(r => r.d === '2026-12-09'), 'the shift puts every row on its real day');
const fed = rows.find(r => r.n === 'Fed Interest Rate Decision');
ok(fed && fed.a === null && fed.f === '4.25%' && fed.p === '4.00%' && fed.imp === 3, 'a decision not out yet: actual null, consensus and previous kept');
ok(fed && fed.t === Date.UTC(2026, 11, 9, 19, 0), 'its time in UTC');
ok(rows.find(r => r.n === 'Redbook').tm === '08:55', 'a time without its leading zero is padded');
const jp = rows.find(r => r.c === 'JP');
ok(jp && jp.t === null && jp.tm === null, 'an all-day release has no time');
const er = earningRows('2026-12-10', [
  { symbol: 'AVGO', name: 'Broadcom Inc.', marketCap: '$1,642,510,550,000', time: 'time-after-hours', epsForecast: '$3.45', noOfEsts: '11', lastYearEPS: '$1.61' },
  { symbol: 'TINY', name: 'Tiny', marketCap: '$1,000,000', time: 'time-pre-market' },
  { symbol: 'ORCL', name: 'Oracle', marketCap: '$600,000,000,000', time: 'time-pre-market', epsForecast: '', noOfEsts: '' },
  { symbol: '<x>', name: 'bad', marketCap: '$900,000,000,000' },
  { symbol: 'NA', name: 'no cap', marketCap: 'N/A' },
]);
ok(er.length === 2 && er[0].sym === 'AVGO' && er[1].sym === 'ORCL', 'small caps, bad tickers and missing caps out; biggest first');
ok(er[0].when === 'post' && er[1].when === 'pre' && er[0].cap === 1642510550000, 'before or after the bell, cap as a number');
ok(er[1].eps === null && er[1].ests === null, 'no forecast is null');

console.log('calendarData');
const NOW = Date.UTC(2026, 11, 7, 15, 0); // Mon 7 Dec, 10:00 New York
const reads = [];
const fake = (opts = {}) => async (url) => {
  reads.push(url);
  if (url === FED_URL) return opts.fedDown ? new Response('down', { status: 503 }) : new Response(FED, { status: 200 });
  const q = new URL(url).searchParams.get('date');
  if (url.includes('economicevents')) {
    if (opts.evDown === q) return new Response('x', { status: 500 });
    const rows = [];
    /* the feed files a Wednesday release under Thursday */
    if (weekday(q) === 4) rows.push(mba);
    if (q === '2026-12-10') rows.push({ country: 'United States', eventName: 'Fed Interest Rate Decision', gmt: '14:00', actual: '&nbsp;', consensus: '4.25%', previous: '4.00%' });
    if (q === '2026-12-11') rows.push({ country: 'United States', eventName: 'CPI', gmt: '08:30', actual: '&nbsp;', consensus: '0.3%', previous: '0.2%' });
    return new Response(JSON.stringify({ data: { rows } }), { status: 200 });
  }
  if (url.includes('earnings')) {
    const rows = q === '2026-12-10' ? [{ symbol: 'AVGO', name: 'Broadcom', marketCap: '$1,600,000,000,000', time: 'time-after-hours' }] : [];
    return new Response(JSON.stringify({ data: { rows } }), { status: 200 });
  }
  return new Response('?', { status: 404 });
};
_resetCalendar();
const c = await calendarData({ now: NOW, fetcher: fake() });
ok(c.today === '2026-12-07' && c.days[0] === '2026-12-06' && c.days[c.days.length - 1] === '2026-12-13', 'yesterday to six days out, New York days');
ok(c.shift === 1, 'the shift is measured from the feed');
ok(c.events.some(e => e.n === 'Fed Interest Rate Decision' && e.d === '2026-12-09'), 'the decision lands on Wednesday 9 Dec');
ok(c.events.some(e => e.n === 'CPI' && e.d === '2026-12-10'), 'CPI on Thursday 10 Dec');
ok(c.events.filter(e => e.n === 'MBA Mortgage Applications').every(e => weekday(e.d) === 3), 'every MBA row on a Wednesday');
ok(c.earnings.length === 1 && c.earnings[0].d === '2026-12-10', 'earnings are not shifted');
ok(!reads.some(u => u.includes('earnings') && /2026-12-(12|13)/.test(u)), 'no earnings read for a weekend');
ok(c.fomc && c.fomc.next && c.fomc.next.end === '2026-12-09', 'the next Fed meeting');
ok(c.fomc.year.length === 4 && c.fomc.upcoming[0].end === '2026-12-09', 'this year’s meetings and what is ahead');
ok(Object.keys(c.errors).length === 0, 'no errors');
const n = reads.length;
await calendarData({ now: NOW, fetcher: fake() });
ok(reads.length === n, 'a second build within the lifetimes reads nothing');

_resetCalendar();
const d = await calendarData({ now: NOW, fetcher: fake({ fedDown: true, evDown: '2026-12-08' }) });
ok(d.fomc === null && /503/.test(d.errors.fomc), 'the Fed’s page down: no meetings, and the error says so');
ok(/1 of 9/.test(d.errors.economic) && d.events.some(e => e.n === 'CPI'), 'a day that did not load is counted; the rest stay');

console.log(`\n  ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
