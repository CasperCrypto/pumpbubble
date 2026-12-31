/* ==========================================================================
   The keys that must save, kept in a Durable Object (src/dostore.mjs).

       node scripts/dostore.test.mjs

   What is pinned:
     - the bot's keys and the ones money buys go to the object, the rest to KV;
     - a key the object has never been given is read from KV, so nothing had
       to be moved by hand;
     - once the object holds a key it is the truth, a deletion (null) included,
       and an expired one reads as null rather than KV's older copy;
     - reads are cloned (callers push into what they read) and kept 30 s;
     - with KV over its daily limit, /setup's writes still land;
     - a write that cannot reach the object throws instead of going to KV.
   ========================================================================== */

import { objectStore, StoreDO, inObject, STALE_MS } from '../src/dostore.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };

/* a KV that can be switched to "over the daily limit" */
const kv = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  let full = false, reads = 0;
  return {
    available: true, m,
    fill() { full = true; },
    get reads() { return reads; },
    async get(k) { reads++; return m.has(k) ? structuredClone(m.get(k)) : null; },
    async put(k, v) { if (full) throw new Error('KV put() limit exceeded for the day.'); m.set(k, structuredClone(v)); },
  };
};
/* the object, driven through its real fetch handler over an in-memory storage */
const object = () => {
  const data = new Map();
  const storage = { get: async k => data.get(k), put: async (k, v) => { data.set(k, structuredClone(v)); }, list: async () => new Map(data) };
  const o = new StoreDO({ storage });
  let calls = 0, down = false, gate = Promise.resolve();
  const call = async body => {
    calls++;
    if (down) throw new Error('object unreachable');
    /* the runtime lets no other request in while one waits for storage */
    const r = await (gate = gate.then(() => o.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(body) }))));
    if (!r.ok) throw new Error('store ' + r.status);
    return r.json();
  };
  return { call, data, get calls() { return calls; }, down(v = true) { down = v; }, up() { down = false; } };
};

console.log('\nvisits');
{
  const base = kv({ 'stats:total': { views: 747, since: '2026-08-22' }, 'stats:2026-12-29': { day: '2026-12-29', views: 12, paths: { '/market': 12 }, refs: {}, seen: ['a'] } });
  const o = object(), A = objectStore(base, o.call), B = objectStore(base, o.call), day = 'stats:2026-12-29';
  const add = (n, seen, paths = { '/': n }) => ({ day: '2026-12-29', views: n, paths, refs: { 'x.com': 1 }, seen });
  await A.count(day, add(3, ['a', 'b']));
  ok('the first count starts from KV\'s copy', (await A.get(day)).views === 15 && (await A.get('stats:total')).views === 750 && (await A.get(day)).seen.length === 2);
  await Promise.all([A.count(day, add(2, ['c'])), B.count(day, add(5, ['b', 'd']))]);
  const d = await A.get(day), t = await A.get('stats:total');
  ok('two copies of the site adding at once lose nothing', d.views === 22 && d.seen.length === 4 && d.paths['/'] === 10 && d.refs['x.com'] === 3, JSON.stringify(d));
  ok('and it knows the day the map began to be counted', t.views === 757 && t.map === '2026-12-29' && t.since === '2026-08-22');
  ok('nothing was written to KV', base.m.get('stats:total').views === 747);
  await A.count(day, { ...add(0, []), tabs: { perps: 2, charts: 1 } }); await B.count(day, { ...add(0, []), tabs: { perps: 1 } });
  ok('tabs people opened add up the same way, and touch no visitor', JSON.stringify((await A.get(day)).tabs) === '{"perps":3,"charts":1}' && (await A.get(day)).views === 22);
  ok('only a day\'s record can be counted into', (await o.call({ op: 'count', key: 'boosts', add: add(1, []) }).catch(e => e.message)) === 'store 400');
}
{
  const S = await import('../src/stats.mjs'), today = new Date().toISOString().slice(0, 10), ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const day = (n, v) => ['stats:' + ago(n), { views: v * 2, seen: Array.from({ length: v }, (_, i) => String(i)), paths: {}, refs: {} }];
  const st = Object.fromEntries([day(0, 5), day(1, 300), day(2, 200), day(3, 90), day(4, 7), ['stats:total', { views: 900, since: '2026-08-22', map: ago(3) }]]);
  ok('visitors a day is over whole days counted in full', (await S.summary({ get: async k => st[k] || null })).perDay === 250);
  ok('only a tab\'s name is counted, once a visit', S.recordTabs('perps,perps,<b>,charts,' + 'x'.repeat(40)) === 2 && S.recordTabs('') === 0);
  ok('tabs are added up over the week, most opened first', JSON.stringify((await S.summary({ get: async k => (/\d-\d/.test(k) ? { views: 1, tabs: { charts: 1, perps: 2 } } : null) }, 7)).tabs) === '[{"tab":"perps","n":14},{"tab":"charts","n":7}]');
  ok('and is nothing at all before there is one', (await S.summary({ get: async k => (k === 'stats:total' ? { views: 9, map: today } : null) })).perDay === null);
}

console.log('\nwhich keys');
{
  ok('the bot\'s keys', inObject('tg:group:-100') && inObject('tg:mints') && inObject('tg:users'));
  ok('what money buys', ['boosts', 'pending', 'ads', 'alertads', 'dmads', 'bids', 'hidden', 'welcomed'].every(inObject));
  ok('feed copies and history stay in KV', !inObject('snap:trending') && !inObject('hist') && !inObject('basechain'));
}

console.log('\nreading and writing');
{
  let t = 1000;
  const base = kv({ 'tg:group:-1': { mint: 'OLD' }, 'snap:x': { ts: 1 } });
  const ob = object();
  const s = objectStore(base, ob.call, { now: () => t });
  ok('a key the object never had is KV\'s', (await s.get('tg:group:-1')).mint === 'OLD');
  ok('other keys never touch the object', (await s.get('snap:x')).ts === 1 && ob.calls === 1);

  base.fill();
  await s.put('tg:group:-1', { mint: 'NEW' });
  ok('with KV over its daily limit, the bot still saves', ob.data.get('tg:group:-1').v.mint === 'NEW');
  ok('and KV was not written', base.m.get('tg:group:-1').mint === 'OLD');
  ok('the same isolate reads its own write', (await s.get('tg:group:-1')).mint === 'NEW');
  let threw = '';
  try { await s.put('snap:x', { ts: 2 }); } catch (e) { threw = e.message; }
  ok('a KV key still fails the KV way', /limit exceeded/.test(threw));

  const other = objectStore(base, ob.call, { now: () => t });
  ok('another isolate reads the object, not KV', (await other.get('tg:group:-1')).mint === 'NEW');

  const list = await s.get('tg:group:-1');
  list.mint = 'MUTATED';
  ok('a read is a copy: changing it changes nothing', (await s.get('tg:group:-1')).mint === 'NEW');

  await s.put('tg:mint:abc', null);
  ok('null is a deletion, not "ask KV"', (await other.get('tg:mint:abc')) === null);
  base.m.set('tg:mint:zzz', ['stale']);
  await s.put('tg:mint:zzz', null);
  ok('a deleted key does not come back from KV', (await objectStore(base, ob.call, { now: () => t }).get('tg:mint:zzz')) === null);
}

console.log('\nthe cache and the clock');
{
  let t = 0;
  const ob = object();
  const s = objectStore(kv(), ob.call, { now: () => t });
  await s.put('boosts', [1]);
  const before = ob.calls;
  await s.get('boosts'); await s.get('boosts');
  ok('reads are kept 30 s', ob.calls === before);
  t = 31_000;
  await s.get('boosts');
  ok('and re-read after', ob.calls === before + 1);

  const real = Date.now;
  await s.put('pending', [{ id: 1 }], { ttlSec: 60 });
  Date.now = () => real() + 120_000;
  try { ok('an expired key reads as null', (await objectStore(kv({ pending: ['old'] }), ob.call).get('pending')) === null); }
  finally { Date.now = real; }
}

console.log('\nwhen the object is out of reach');
{
  const base = kv({ 'tg:groups': [-1] });
  const ob = object();
  ob.down();
  const s = objectStore(base, ob.call);
  ok('a read falls back to KV', (await s.get('tg:groups'))[0] === -1);
  let threw = false;
  try { await s.put('tg:groups', [-1, -2]); } catch { threw = true; }
  ok('a write throws rather than going to KV', threw && base.m.get('tg:groups').length === 1);
  ok('the outage is reported', !!(s.outage() && s.outage().err));
}

console.log('\nwhen the object comes back');
{
  let t = 0;
  const base = kv({ boosts: ['kv-old'] });
  const ob = object();
  ob.data.set('boosts', { v: ['real-1', 'real-2'], exp: 0 });
  ob.down();
  const s = objectStore(base, ob.call, { now: () => t });
  const seen = await s.get('boosts');
  ok('while it is down, KV\'s old copy is what a read sees', seen[0] === 'kv-old');
  ob.up();
  let threw = false;
  try { await s.put('boosts', [...seen, 'new']); } catch { threw = true; }
  ok('a write built on that copy is refused once it is back', threw && ob.data.get('boosts').v.length === 2);
  ok('and the old copy was not cached', (await s.get('boosts'))[0] === 'real-1');
  await s.put('boosts', ['real-1', 'real-2', 'new']);
  ok('after a fresh read, writes go through', ob.data.get('boosts').v.length === 3);
  t = 10_000;
  const s2 = objectStore(base, ob.call, { now: () => t });
  ob.down(); await s2.get('ads'); ob.up(); t += STALE_MS + 1;
  let ok2 = true; try { await s2.put('ads', [1]); } catch { ok2 = false; }
  ok('the refusal lasts a couple of minutes, not forever', ok2);
}

console.log('\nseveral at once');
{
  let t = 0;
  const base = kv({ 'tg:group:-1': { sym: 'KV1' }, 'tg:group:-2': { sym: 'KV2' }, 'tg:group:-3': { sym: 'KV3' } });
  const ob = object();
  ob.data.set('tg:group:-1', { v: { sym: 'A' }, exp: 0 }); ob.data.set('tg:group:-2', { v: null, exp: 0 });
  const s = objectStore(base, ob.call, { now: () => t });
  const r = await s.getMany(['tg:group:-1', 'tg:group:-2', 'tg:group:-3', 'tg:group:-4']);
  ok('each as a read of its own would answer: the object, a deletion, KV, nothing', JSON.stringify(r) === JSON.stringify([{ sym: 'A' }, null, { sym: 'KV3' }, null]), JSON.stringify(r));
  const c = ob.calls; await s.getMany(['tg:group:-1', 'tg:group:-2', 'tg:group:-3', 'tg:group:-4']);
  ok('and kept like one', ob.calls === c);
  t = 60_000; ob.down(); const c2 = ob.calls;
  const old = await s.getMany(['tg:group:-1', 'tg:group:-3']);
  ok('out of reach: KV\'s copies, after asking once', old[0].sym === 'KV1' && ob.calls === c2 + 1 && !!s.outage(), ob.calls - c2);
  ob.up(); let threw = false; try { await s.put('tg:group:-1', { sym: 'KV1', x: 1 }); } catch { threw = true; }
  ok('and nothing is saved over the real one from them', threw && ob.data.get('tg:group:-1').v.sym === 'A');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
