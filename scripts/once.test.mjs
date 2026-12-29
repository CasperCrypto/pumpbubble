/* One load at a time, without waiting on another visitor's promise (src/once.mjs).
   Node settles every promise, so the abandoned load is played here the way the
   Workers runtime shows it: a promise that rejects with the runtime's sentence,
   or never settles, beside a record that never says it is done. Reproduced in
   workerd itself on 2026-12-29. */
import { readFileSync, readdirSync } from 'node:fs';
import { once } from '../src/once.mjs';

let pass = 0, fail = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log((ok ? '  ok    ' : '  FAIL  ') + what + (ok ? '' : `  — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)); };
const nap = ms => new Promise(r => setTimeout(r, ms));
const DEAD = () => new Error('This promise was created by a request that has since ended, so it can never settle.');

{
  let n = 0; const slot = {}, load = async () => { n++; await nap(40); return 'v' + n; };
  is('a burst is one load', await Promise.all([1, 2, 3].map(() => once(slot, load))), ['v1', 'v1', 'v1']);
  is('and the next one is a new load', await once(slot, load), 'v2');
  is('nothing is left running', slot.run, null);
}
{
  let n = 0; const slot = { run: { since: Date.now(), done: false, p: Promise.reject(DEAD()) } };
  const t = Date.now(), got = await once(slot, async () => { n++; return 'own'; });
  is('a load whose visitor left is not waited for', [got, n, Date.now() - t < 200], ['own', 1, true]);
  is('and the cache is free again', slot.run, null);
}
{
  const slot = { run: { since: Date.now(), done: false, p: new Promise(() => {}) } };
  is('one that never answers is given up on', await once(slot, async () => 'own', { wait: 60 }), 'own');
  slot.run = { since: Date.now() - 60_000, done: false, p: new Promise(() => {}) };
  const t = Date.now(); await once(slot, async () => 'own', { wait: 5000 });
  is('an old one is not waited for at all', Date.now() - t < 100, true);
}
{
  const slot = {}, bad = async () => { await nap(20); throw new Error('upstream 502'); };
  const r = await Promise.allSettled([once(slot, bad), once(slot, bad)]);
  is('a failure reaches everyone who asked, in its own words', r.map(x => x.reason && x.reason.message), ['upstream 502', 'upstream 502']);
  is('and does not stick', await once(slot, async () => 'fine'), 'fine');
}
{
  const kept = [], slot = {};
  await once(slot, async () => 1, { keep: p => kept.push(p) });
  is('the load is handed to waitUntil', kept.length, 1);
  is('an ended request refusing it does not break the load', await once(slot, async () => 2, { keep: () => { throw new Error('ended'); } }), 2);
}
/* the old shape must not come back: a promise kept in a module for the next request to await */
for (const dir of ['src', 'worker']) for (const f of readdirSync(new URL('../' + dir, import.meta.url)).filter(f => /\.m?js$/.test(f))) {
  const s = readFileSync(new URL(`../${dir}/${f}`, import.meta.url), 'utf8');
  if (dir === 'src' && /^\s*(return|await) \w+\.inflight\b/m.test(s)) is(f + ' waits on a promise kept from another request', true, false);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
