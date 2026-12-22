/* ==========================================================================
   Reading WebP (src/webp.mjs).

       node scripts/webp.test.mjs

   The pictures on cards are WebP and the rasteriser reads none. Every fixture
   was made by the reference encoder and its pixels hashed after the reference
   decoder read it back: ours has to agree to the last bit — lossy, lossless,
   transparent, palettes, odd sizes, the first frame of an animation. And
   anything broken has to throw, not hang and not draw noise.
   ========================================================================== */

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { decodeWebp, shrink, encodePng, webpToPng } from '../src/webp.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };
const bytes = s => new Uint8Array(Buffer.from(s, 'base64'));
const cases = JSON.parse(readFileSync(new URL('./fixtures/webp.json', import.meta.url)));

console.log('\nagainst the reference decoder');
for (const c of cases) {
  let g = null, err = '';
  try { g = decodeWebp(bytes(c.webp)); } catch (e) { err = e.message; }
  if (!g) { ok(c.name, false, err); continue; }
  const px = Uint8Array.from(g.rgba);
  for (let i = 0; i < px.length; i += 4) if (!px[i + 3]) px[i] = px[i + 1] = px[i + 2] = 0;
  ok(`${c.name}, ${c.w}×${c.h}: the same pixels`, g.w === c.w && g.h === c.h && createHash('sha256').update(px).digest('hex') === c.sha256);
}

console.log('\nwhat is not a picture');
{
  const throws = f => { try { f(); return false; } catch { return true; } };
  ok('a PNG is refused', throws(() => decodeWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))));
  ok('nothing is refused', throws(() => decodeWebp(null)) && throws(() => decodeWebp(new Uint8Array(0))));
  ok('a container with no picture in it is refused', throws(() => decodeWebp(new Uint8Array([...'RIFF'].map(c => c.charCodeAt(0)).concat([4, 0, 0, 0], [...'WEBP'].map(c => c.charCodeAt(0)), new Array(12).fill(0))))));
  /* cut short anywhere, or with bytes flipped: an answer or an error, quickly, never a hang */
  const t = Date.now();
  let survived = true;
  for (const c of cases) {
    const b = bytes(c.webp);
    for (let k = 1; k < 8; k++) try { decodeWebp(b.subarray(0, Math.floor(b.length * k / 8))); } catch (e) { if (!(e instanceof Error)) survived = false; }
    for (let k = 0; k < 40; k++) { const x = Uint8Array.from(b); x[20 + (k * 7919) % Math.max(1, x.length - 20)] ^= 1 << (k % 8); try { decodeWebp(x); } catch (e) { if (!(e instanceof Error)) survived = false; } }
  }
  ok('damaged files end, one way or the other', survived && Date.now() - t < 20000, (Date.now() - t) + 'ms');
}

console.log('\nout as a PNG');
{
  const img = decodeWebp(bytes(cases[0].webp));
  const small = shrink(img, 32);
  ok('shrunk to fit, keeping its shape', small.w === 32 && small.h === Math.round(32 * img.h / img.w), small.w + 'x' + small.h);
  ok('a small one is left alone', shrink(img, 500) === img);
  const clear = shrink({ w: 2, h: 2, rgba: new Uint8Array([200, 10, 10, 255, 0, 0, 0, 0, 200, 10, 10, 255, 0, 0, 0, 0]) }, 1);
  ok('a transparent neighbour does not darken the colour', clear.rgba[0] === 200 && clear.rgba[3] === 127, [...clear.rgba].join());
  const png = await encodePng({ w: 2, h: 1, rgba: new Uint8Array([1, 2, 3, 255, 4, 5, 6, 128]) });
  const at = Buffer.from(png).indexOf('IDAT');
  const len = Buffer.from(png).readUInt32BE(at - 4);
  ok('a PNG any reader opens', Buffer.from(png).subarray(1, 4).toString() === 'PNG' && inflateSync(Buffer.from(png).subarray(at + 4, at + 4 + len)).equals(Buffer.from([0, 1, 2, 3, 255, 4, 5, 6, 128])));
  ok('in one step', Buffer.from(await webpToPng(bytes(cases[1].webp), 64)).readUInt32BE(20) === 64);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
