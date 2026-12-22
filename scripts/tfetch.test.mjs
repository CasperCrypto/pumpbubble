/* ==========================================================================
   The fetch that lets go of its timer (src/tfetch.mjs).

       node scripts/tfetch.test.mjs

   What is pinned:
     - the timer is cleared once the body is read, or the request failed;
     - an answer that never comes, headers or body, is aborted as a timeout;
     - an error answer nobody reads is given up after two seconds, not after
       the whole limit;
     - nothing in src/ or worker/ uses AbortSignal.timeout again: it cannot be
       cleared, and one pending in a Durable Object is billed as run time.
   ========================================================================== */

import fs from 'node:fs';
import { tfetch } from '../src/tfetch.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };

/* every timer the helper sets, by its delay, until it is cleared or fires */
const live = new Map();
const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
globalThis.setTimeout = (f, ms) => { const t = realSet(() => { live.delete(t); f(); }, ms); live.set(t, ms); return t; };
globalThis.clearTimeout = t => { live.delete(t); realClear(t); };
const pending = () => [...live.values()];
const wait = ms => new Promise(r => realSet(r, ms));
const awake = setInterval(() => {}, 1000);   // the limits are unref'd, so Node would leave before one fires

console.log('\n  a fetch that lets go');
for (const m of ['text', 'json', 'arrayBuffer']) {
  const r = await tfetch('https://x/', {}, 60_000, async () => new Response('{"a":1}'));
  const during = pending().length;
  const v = await r[m]();
  ok(`${m}() clears the timer`, during === 1 && pending().length === 0 && (m !== 'json' || v.a === 1), pending().join());
}
{
  const r = await tfetch('https://x/', {}, 60_000, async () => new Response('not json'));
  const e = await r.json().catch(x => x);
  ok('a body that does not parse clears it too', e instanceof SyntaxError && !pending().length);
}
{
  const e = await tfetch('https://x/', {}, 60_000, async () => { throw new Error('refused'); }).catch(x => x);
  ok('a failed request clears it and throws its own error', e.message === 'refused' && !pending().length);
}
{
  const r = await tfetch('https://x/', {}, 60_000, async () => new Response(null, { status: 204 }));
  ok('no body, no timer', r.status === 204 && !pending().length);
}
{
  const r = await tfetch('https://x/', {}, 60_000, async () => new Response('busy', { status: 429 }));
  ok('an unread error answer keeps two seconds, not sixty', pending().join() === '2000', pending().join());
  await r.text();
  ok('and reading it clears those', !pending().length);
}
{
  const r = await tfetch('https://x/', {}, 60_000, async () => new Response('streamed'));
  const rd = r.body.getReader(); while (!(await rd.read()).done);
  const before = pending().length; r.letGo();
  ok('a stream is let go by hand', before === 1 && !pending().length);
}
{
  const hang = (u, i) => new Promise((_, no) => i.signal.addEventListener('abort', () => no(i.signal.reason)));
  const e = await tfetch('https://x/', {}, 30, hang).catch(x => x);
  ok('no answer is aborted as a timeout', e.name === 'TimeoutError' && /timeout/.test(e.message) && !pending().length, String(e));
}
{
  let sig;
  await tfetch('https://x/', {}, 30, async (u, i) => { sig = i.signal; return new Response(new ReadableStream({ start() {} })); });
  await wait(60);
  ok('a body that never ends is aborted too', sig.aborted && sig.reason.name === 'TimeoutError');
}
{
  let seen;
  await (await tfetch('https://x/', { method: 'POST', headers: { a: 'b' }, body: 'q' }, 500, async (u, i) => { seen = { u, ...i }; return new Response('1'); })).text();
  ok('the request goes through as given', seen.u === 'https://x/' && seen.method === 'POST' && seen.headers.a === 'b' && seen.body === 'q');
}

console.log('\n  nobody goes back');
const files = [...fs.readdirSync('src').filter(f => f.endsWith('.mjs')).map(f => 'src/' + f), 'worker/index.js'];
const bad = files.filter(f => f !== 'src/tfetch.mjs' && fs.readFileSync(f, 'utf8').includes('AbortSignal.timeout('));
ok('no AbortSignal.timeout in src/ or worker/', !bad.length, bad.join(', '));
const loose = files.filter(f => f !== 'src/tfetch.mjs' && / tfetch\(/.test(fs.readFileSync(f, 'utf8')) && !/import \{ tfetch \}/.test(fs.readFileSync(f, 'utf8')));
ok('every file that calls tfetch imports it', !loose.length, loose.join(', '));
const method = files.filter(f => /tfetch\([^;]*,\s*[\w.]+\.fetch\)/.test(fs.readFileSync(f, 'utf8')));
ok('no unbound stub.fetch handed over', !method.length, method.join(', '));

console.log(`\n${pass} passed, ${fail} failed\n`);
clearInterval(awake);
process.exit(fail ? 1 : 0);
