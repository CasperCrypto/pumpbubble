/* The door in front of the Tap wars object (src/tapgate.mjs), the counts that
   say what spent the day (src/dometer.mjs) and the copy the console reads while
   the objects are out of reach (src/dostore.mjs). On 2026-12-29 the free plan's
   100,000 object requests were gone before 20:28 UTC.
   Run: node scripts/tapgate.test.mjs */
import { tapGate, restUntil, nextDay, ARENA_DAY } from '../src/tapgate.mjs';
import { Arena, arenaOp, IP_PER_DAY } from '../src/taps.mjs';
import { addBusy, busyReport, spent } from '../src/dometer.mjs';
import { objectStore, saveCopy, withCopy, StoreDO, COPY_KEY, HOT } from '../src/dostore.mjs';
import { handle } from '../src/api.mjs';

let pass = 0, fail = 0;
const is = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('  PASS ' + name); } else { fail++; console.log(`  FAIL ${name}\n    got  ${a}\n    want ${b}`); } };
const ok = (name, c, d = '') => is(name + (c ? '' : ' ' + d), !!c, true);
const NOW = Date.UTC(2026, 11, 29, 12), MINT = 'So11111111111111111111111111111111111111112';
const notes = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, structuredClone(v)); return true; } }; };
const FREE = 'Exceeded allowed volume of requests in Durable Objects free tier.';

/* the object, counting how often it is asked */
function box({ busy = null, t = () => NOW } = {}) {
  const arena = new Arena(), o = { n: 0, by: {}, down: '', arena };
  arena.add({ mint: MINT, chain: 'solana', sym: 'AAA', name: 'A' }, '9.9.9.9', NOW);
  o.call = async (op, body = {}) => {
    o.n++; o.by[op] = (o.by[op] || 0) + 1;
    if (o.down) throw new Error(o.down);
    const rest = restUntil(busy, t());
    if (rest && op === 'tap') return { ok: false, rest };
    return { ...structuredClone(arenaOp(arena, op, body, t())), ...(rest ? { rest } : {}) };
  };
  return o;
}

console.log('\na script that keeps tapping after its day is used up');
{
  let t = NOW; const o = box({ t: () => t }), n = notes(), g = tapGate({ notes: n, now: () => t });
  let last; for (let i = 0; i < 400 && !(await g.done('1.1.1.1')); i++) { t += 4000; last = await g.tap(o.call, { key: MINT, n: 25, ip: '1.1.1.1', pid: '' }); }
  is('its 1,500 are counted', [last.left, o.by.tap], [0, IP_PER_DAY / 25]);
  const asked = o.n; for (let i = 0; i < 5000; i++) await g.done('1.1.1.1');
  is('and then it costs nothing', o.n - asked, 0);
  is('another copy of the site knows too', await tapGate({ notes: n, now: () => t }).done('1.1.1.1'), true);
  is('nobody else is stopped', await g.done('2.2.2.2'), false);
  ok('no address is written down as it is', ![...n.m.keys()].some(k => k.includes('1.1.1.1')));
  is('the page is not sent the board with every tap', 'state' in last, false);
  t = nextDay(NOW) + 1000;
  is('and it may tap again tomorrow', await g.done('1.1.1.1'), false);
}

console.log('\nthe board');
{
  let t = NOW; const o = box({ t: () => t }), n = notes(), g = tapGate({ notes: n, now: () => t });
  for (let i = 0; i < 50; i++) await g.state(o.call, { max: 60_000 });
  is('fifty looks, one request', o.n, 1);
  const g2 = tapGate({ notes: n, now: () => t }); await g2.state(o.call);
  is('another copy of the site reads the same one', o.n, 1);
  t += 9000; await g.state(o.call, { max: 60_000 }); is('the rail does not need it to the second', o.n, 1);
  await g.state(o.call); is('the game itself does', o.n, 2);
  const r = await g.tap(o.call, { key: MINT, n: 7, ip: '3.3.3.3' }), st = await g.state(o.call);
  is('a tap brings the board with it', [r.counted, st.tokens[0].taps, o.by.state], [7, 7, 2]);
  g.forget(); n.m.clear(); await g.state(o.call); is('after the operator changes something it is read again', o.by.state, 3);
}

console.log('\nthe game\'s own share of the day');
{
  const day = '2026-12-29', busy = { day, alarms: 100, fetches: ARENA_DAY - 100 };
  is('it rests until midnight', restUntil(busy, NOW), Date.UTC(2026, 11, 30));
  is('not a request before', restUntil({ ...busy, fetches: ARENA_DAY - 101 }, NOW), 0);
  is('and yesterday’s count is not today’s', restUntil({ ...busy, day: '2026-12-28' }, NOW), 0);
  let t = NOW; const o = box({ busy, t: () => t }), n = notes(), g = tapGate({ notes: n, now: () => t });
  is('the first to ask learns it', [(await g.tap(o.call, { key: MINT, n: 5, ip: 'x' })).ok, await g.resting()], [false, Date.UTC(2026, 11, 30)]);
  const m = o.n; for (let i = 0; i < 100; i++) await g.resting();
  is('nobody asks the object again', [o.n - m, await tapGate({ notes: n, now: () => t }).resting()], [0, Date.UTC(2026, 11, 30)]);
  t = nextDay(NOW); is('and it is back at midnight', await g.resting(), 0);
}

console.log('\nwhen the object cannot be asked');
{
  let t = NOW; const o = box({ t: () => t }), n = notes(), g = tapGate({ notes: n, now: () => t });
  await g.state(o.call); o.down = FREE; t += 3600e3;
  const a = o.n, st = await g.state(o.call); for (let i = 0; i < 40; i++) await g.state(o.call);
  is('the last board stays up and says it is paused', [st.tokens.length, st.rest, st.stale], [1, Date.UTC(2026, 11, 30), NOW]);
  is('asked once a minute, not by every visitor', o.n - a, 1);
  const cold = tapGate({ notes: n, now: () => t }); is('a new copy of the site shows it too', (await cold.state(o.call)).tokens.length, 1);
  o.down = ''; t += 61_000; is('and it recovers by itself', !!(await g.state(o.call)).stale, false);
  const none = await tapGate({ now: () => t }).state(async () => { throw new Error(FREE); });
  is('no board anywhere is paused, not empty', [none.tokens.length, none.rest], [0, Date.UTC(2026, 11, 30)]);
  is('and any other trouble is no board', await tapGate({ now: () => t }).state(async () => { throw new Error('x'); }), null);
}

console.log('\nthrough the site');
{
  const o = box({ t: () => Date.now() }), m = new Map(), store = { available: true, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } };
  const ctx = { env: { IMG_SECRET: 'x' }, store, arena: o.call, hist: new Map(), waitUntil() {} };
  const tap = (n, ip) => handle(new Request('https://pumpbubble.fun/api/tap', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': ip }, body: JSON.stringify({ key: MINT, n, p: '0123456789abcdef' }) }), ctx);
  const r = await tap(5, '5.5.5.5'), j = await r.json();
  is('a tap lands', [r.status, j.ok, j.counted, 'state' in j], [200, true, 5, false]);
  let s; for (let i = 0; i < 300; i++) s = (await tap(1, '5.5.5.5')).status;
  is('three hundred more in one minute are stopped at the door', [s, o.by.tap <= 60], [429, true]);
  o.down = FREE;
  const d = await tap(5, '6.6.6.6'), dj = await d.json();
  is('an outage is said in words', [d.status, /paused until 00:00 UTC/.test(dj.error), dj.rest > Date.now()], [503, true, true]);
}

console.log('\nwhat spent the day is known the day after');
{
  let b = null; for (let i = 0; i < 3; i++) b = addBusy(b, 'fetch', 10, NOW, 'tap');
  b = addBusy(b, 'fetch', 10, NOW, 'state'); b = addBusy(b, 'alarm', 10, NOW);
  is('by what was asked', [b.ops, b.alarms], [{ tap: 3, state: 1 }, 1]);
  const next = addBusy(b, 'fetch', 10, NOW + 864e5, 'state'), rep = busyReport(next, NOW + 864e5);
  is('kept beside the new day', [rep.fetches, rep.prev.day, rep.prev.fetches, rep.prev.ops.tap], [1, '2026-12-29', 4, 3]);
  is('an object nobody has asked yet still has it', busyReport(b, NOW + 864e5).prev.fetches, 4);
  is('and only one day is kept', addBusy(next, 'alarm', 1, NOW + 2 * 864e5).prev.prev, undefined);
  let many = null; for (let i = 0; i < 100; i++) many = addBusy(many, 'fetch', 1, NOW, 'op' + i);
  ok('a hundred names do not fill it', Object.keys(many.ops).length <= 41);
  const s = spent({ arena: rep, sol: busyReport(addBusy(null, 'alarm', 1000, NOW + 864e5), NOW + 864e5), store: { error: FREE } });
  is('all together', [s.read, s.reqs, s.top[0].n, s.prev.day, s.prev.reqs, s.prev.top[0].id], [2, 2, 1, '2026-12-29', 5, 'arena']);
}

console.log('\nthe copy');
{
  const kv = new Map([['tg:groups', [-1]], ['boosts', []]]), base = { available: true, get: async k => structuredClone(kv.get(k) ?? null), put: async (k, v) => { kv.set(k, structuredClone(v)); } };
  const data = new Map(), obj = new StoreDO({ storage: { get: async k => data.get(k), put: async (k, v) => { data.set(k, v); }, list: async () => new Map(data) } });
  let down = false, n = 0;
  const call = async body => { n++; if (down) throw new Error(FREE); const r = await obj.fetch(new Request('https://s/', { method: 'POST', body: JSON.stringify(body) })); return r.json(); };
  let t = NOW; const iso = () => objectStore(base, call, { now: () => t, mem: new Map(), down: { at: 0, err: '' } });
  const s = iso();
  await s.put('tg:groups', [-1, -2, -3]); await s.put('boosts', [{ sym: 'G20' }]); await s.put('tg:group:-9', null); data.set('__busy', { day: 'x' });
  const aud = async op => { if (down) throw new Error(FREE); return { ok: true, op, count: 111 }; };
  n = 0; const r = iso(); await r.get('boosts'); await r.get('hidden'); await r.get('ads'); await r.get('ourtoken'); await r.get('bids');
  is('what every visit reads is one request', [n, HOT.length], [1, 5]);
  is('saved', await saveCopy(base, call, aud, NOW), { ok: true, keys: 3 });
  ok('without the object’s own bookkeeping', !('__busy' in kv.get(COPY_KEY).rows));
  down = true; t += 3600e3;
  const c = iso(), A = withCopy(aud, c);
  is('an outage shows the copy, not October', [await c.get('tg:groups'), (await c.getMany(['boosts', 'tg:group:-9'])), c.outage().copyAt], [[-1, -2, -3], [[{ sym: 'G20' }], null], NOW]);
  is('the DM list’s counts too', [(await A('stats')).count, (await A('stats')).copyAt], [111, NOW]);
  is('but never what decides who gets a message', await A('list').catch(e => /free tier/.test(e.message)), true);
  is('a failing copy leaves the last one', [await saveCopy(base, call, aud, t).catch(() => 'failed'), kv.get(COPY_KEY).at], ['failed', NOW]);
  is('nothing is saved over the real list', await c.put('tg:groups', []).catch(() => 'refused'), 'refused');
  down = false; is('back, it reads the object again', (await iso().get('tg:groups')).length, 3);
  const half = await saveCopy(base, call, async op => { if (op === 'groups') throw new Error('x'); return { ok: true, count: 5 }; }, t);
  is('a part that could not be read keeps what was known', [half.ok, kv.get(COPY_KEY).aud.groups.count, kv.get(COPY_KEY).aud.stats.count], [true, 111, 5]);
}
{
  /* a sale saved while an older answer is on its way must not be lost to it */
  let open; const gate = new Promise(r => { open = r; });
  const base = { available: true, get: async () => null, put: async () => {} }, rows = { boosts: ['old'] };
  const call = async b => { if (b.op === 'put') { rows[b.key] = b.v; return { ok: true }; } const was = b.keys.map(k => ({ has: true, v: rows[k] ?? null })); await gate; return { rows: was }; };
  const s = objectStore(base, call), reading = s.get('hidden'); await s.put('boosts', ['old', 'sale']); open(); await reading;
  is('what was just written stands', await s.get('boosts'), ['old', 'sale']);
}
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
