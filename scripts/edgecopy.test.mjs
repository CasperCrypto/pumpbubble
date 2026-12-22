/* ==========================================================================
   The last good build in the edge cache (src/edgecopy.mjs, snapshot()).

       node scripts/edgecopy.test.mjs

   Each import of api.mjs with its own query string is a fresh isolate: no
   memory of the others, one edge cache between them. What is pinned:
     - a second isolate reads the first one's build instead of making its own;
     - an isolate that has built nothing shows the last good copy, with its own
       age, when its build is refused or comes back empty;
     - a thin build does not replace a fuller one inside three minutes, and does
       after them;
     - a bad build is never what the copy holds, and no KV write is spent;
     - refused volumes fail Smart money by name instead of emptying it.
   ========================================================================== */

import { SOURCES } from '../src/sources.mjs';
import { edgeCopies } from '../src/edgecopy.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };

const store = new Map();
const mem = { m: new Map(), async match(r) { const v = this.m.get(r.url); return v && new Response(v); }, async put(r, res) { this.m.set(r.url, await res.text()); } };
const KEY = 'https://pumpbubble.fun/__copy/smart';
const kvWrites = [];
const kv = { async get(k) { return store.has(k) ? structuredClone(store.get(k)) : null; }, async put(k, v) { kvWrites.push(k); store.set(k, v); }, async delete(k) { store.delete(k); } };

let n = 0;
const isolate = async (copies = edgeCopies(mem)) => {
  const { handle } = await import('../src/api.mjs?isolate=' + n++);
  const ctx = { env: { IMG_SECRET: 'x'.repeat(32) }, store: kv, hist: new Map(), copies, waitUntil() {} };
  return async () => { const r = await handle(new Request('https://pumpbubble.fun/api/tokens?source=smart'), ctx); return { status: r.status, ...(await r.json()) }; };
};
const coins = k => Array.from({ length: k }, (_, i) => ({ id: 'c' + i, chain: 'solana', mint: 'c' + i, sym: 'C' + i, name: 'coin', mcap: 1e6 + i, vol: 1e5, img: '', rawImg: '', pc: { h1: 1, h24: 2 }, heat: i, solid: true, flags: [] }));
let builds = 0, answer = async () => coins(90);
SOURCES.smart.fetch = () => { builds++; return answer(); };
const age = ms => { const v = JSON.parse(mem.m.get(KEY)); v.ts = Date.now() - ms; mem.m.set(KEY, JSON.stringify(v)); };
const held = () => JSON.parse(mem.m.get(KEY)).tokens.length;

console.log('\n  one build per data centre');
const a = await (await isolate())();
ok('the first isolate builds', a.count === 90 || a.tokens.length === 90, JSON.stringify(a).slice(0, 120));
const b = await (await isolate())();
ok('the second reads that build', b.tokens.length === 90 && builds === 1, builds + ' builds');

console.log('\n  a refused build');
age(20 * 60_000);
answer = async () => { throw new Error('volumes for these coins did not load (jupiter 429)'); };
let r = await (await isolate())();
ok('a fresh isolate shows the last good copy', r.status === 200 && r.tokens.length === 90, r.status + ' ' + (r.tokens || []).length);
ok('with its real age', r.age > 19 * 60_000, r.age);
answer = async () => [];
r = await (await isolate())();
ok('an empty build does the same', r.tokens.length === 90 && r.age > 19 * 60_000);
ok('and never becomes the copy', held() === 90);

console.log('\n  a thin build');
age(6 * 60_000);
answer = async () => coins(40);
r = await (await isolate())();
ok('40 of 90 is taken once the fuller build is six minutes old', r.tokens.length === 40 && held() === 40, r.tokens.length);
SOURCES.smart.ttl = 1000;
answer = async () => coins(90); age(60_000); await (await isolate())();
age(60_000); answer = async () => coins(40);
r = await (await isolate())();
ok('and refused while it is a minute old', r.tokens.length === 90 && held() === 90, r.tokens.length);
answer = async () => coins(70); age(60_000);
r = await (await isolate())();
ok('ordinary churn passes', r.tokens.length === 70);

console.log('\n  no copy to fall back on');
r = await (await isolate(null))().catch(e => ({ status: 0, e }));
ok('works without an edge cache', r.tokens.length === 70);
mem.m.clear(); answer = async () => { throw new Error('volumes for these coins did not load (jupiter 429)'); };
r = await (await isolate())();
ok('says what failed', r.status >= 500 && /did not load/.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 160));
const sick = { async match() { throw new Error('x'); }, async put() { throw new Error('x'); } };
answer = async () => coins(90);
r = await (await isolate(edgeCopies(sick)))();
ok('a cache that fails breaks nothing', r.tokens.length === 90);
ok('no KV write was spent on it', !kvWrites.includes('snap:smart'), kvWrites.join());

console.log('\n  the feeds that use it');
ok('pump.fun and every Smart money board', ['pumpfun', 'smart', 'smart-daily', 'smart-weekly', 'smart-monthly'].every(id => SOURCES[id].edge && SOURCES[id].hold === 0.6 && !SOURCES[id].shared));

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
