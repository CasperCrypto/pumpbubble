/* When the share popup may ask (public/ask.js).   node scripts/ask.test.mjs */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
let pass = 0, fail = 0;
const is = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log(`  FAIL  ${n}  — got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const w = { addEventListener() {}, document: { addEventListener() {} } }; w.window = w;
vm.runInNewContext(readFileSync(new URL('../public/ask.js', import.meta.url), 'utf8'), w);
const { may } = w.Ask, D = 864e5, T = 1_800_000_000_000;
is('the first time', [may('like', {}, T), may('boost', {}, T)], [true, true]);
is('asked yesterday: a quiet ask waits two weeks, a win does not', [may('like', { at: T - D }, T), may('boost', { at: T - D }, T), may('like', { at: T - 15 * D }, T)], [false, true, true]);
is('but not twice in a day', may('taps', { at: T - 3600e3 }, T), false);
is('each no makes the next one later, two months at most', [may('like', { at: T - 20 * D, no: 1 }, T), may('like', { at: T - 29 * D, no: 1 }, T), may('like', { at: T - 61 * D, no: 9 }, T)], [false, true, true]);
is('three noes: a win asks once a week', [may('taps', { at: T - 2 * D, no: 3 }, T), may('taps', { at: T - 8 * D, no: 3 }, T)], [false, true]);
is('somebody who posted is left alone for three months', [may('like', { at: T - 40 * D, post: T - 40 * D }, T), may('like', { at: T - 91 * D, post: T - 91 * D }, T)], [false, true]);
const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
is('the page loads it only when there is something to ask', [/<script[^>]+ask\.js/.test(page), page.includes("sc.src='/ask.js'")], [false, true]);
is('not in an embed', /function askShare\(x\)\{\s*if\(EMBED/.test(page), true);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
