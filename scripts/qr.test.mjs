/* public/qr.js: the code a phone wallet scans to pay. A wrong one is a payment
   that cannot be made, or (worse) a link that reads as another one, so the grids
   here were read back by two independent readers (ZXing and OpenCV, 2026-12-29)
   and are pinned by hash: any change to the encoder has to be read again. */
import { createHash } from 'node:crypto';
import { solanaPayUrl } from '../src/boosts.mjs';
await import('../public/qr.js');
const { matrix, svg } = globalThis.PBQR;
let ok = 0, bad = 0; const is = (n, a) => { if (a) ok++; else { bad++; console.log('  FAIL ' + n); } };
const hash = m => createHash('sha256').update(m.map(r => r.map(x => x ? 1 : 0).join('')).join('\n')).digest('hex').slice(0, 16);
const PIN = { hello: '683921f56b2988dd', pay: '6f1e4cb949db93eb' };
const pay = solanaPayUrl({ treasury: '6k8T4fXq5vt3asVnywaHgfw4ApRexGHupbUU8e3TsW1C', amountSol: '0.151193', reference: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', sym: 'BCAT', mint: 'x', tier: 'spark', mult: 1.5, id: 'pb_1234567890abcdef' });
if (process.argv[2] === 'print') { console.log(JSON.stringify([{ t: 'hello', m: matrix('hello').map(r => r.map(Number)), h: hash(matrix('hello')) }, { t: pay, m: matrix(pay).map(r => r.map(Number)), h: hash(matrix(pay)) }])); process.exit(); }
is('a short text is the grid that was read back', hash(matrix('hello')) === PIN.hello);
is('a pay link is the grid that was read back', hash(matrix(pay)) === PIN.pay);
is('the pay link fits a code a phone can read from a screen', matrix(pay).length <= 69);
const m = matrix(pay), n = m.length; const eye = (x, y) => [0, 1, 2, 3, 4, 5, 6].every(i => m[y][x + i] && m[y + 6][x + i] && m[y + i][x] && m[y + i][x + 6]) && m[y + 3][x + 3] && !m[y + 1][x + 1];
is('three corner squares', eye(0, 0) && eye(n - 7, 0) && eye(0, n - 7));
let threw = false; try { matrix('x'.repeat(700)); } catch { threw = true; } is('too long is refused, never cut', threw);
const out = svg(pay, 'Pay "><script>'); is('the picture is one path and carries no markup from its label', /^<svg [^>]+><path [^>]+\/><path [^>]+\/><\/svg>$/.test(out) && !/script>|"><s/.test(out));
console.log('\n  ' + ok + ' passed, ' + bad + ' failed\n'); if (bad) process.exit(1);
