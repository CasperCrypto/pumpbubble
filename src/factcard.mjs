/* ==========================================================================
   pumpbubble.fun — one number's card: the picture behind a data page

   "US Bitcoin ETFs: money in, +$53M" in a bubble. The words come from the
   page's own fact() (datapages.mjs), so the picture under a link says what the
   page behind it says. Green and red mean up and down, never brand colour.
   ========================================================================== */
import { C, W, H, text, measure, room, brand, pill, wrap, printable, r1 } from './cardkit.mjs';

/* words broken over at most `n` lines; the last one is cut by text() if it must be */
function lines(s, size, max, n) {
  const out = [];
  for (const w of String(s).split(' ')) {
    const t = out.length ? out[out.length - 1] + ' ' + w : w;
    if (out.length && (measure(t, size, 'black', 0) <= max || out.length === n)) out[out.length - 1] = t; else if (!out.length) out.push(w); else out.push(w);
  }
  return out;
}
export function buildFactSvg(spec) {
  const hot = spec.tone === 'dn' ? C.dn : C.up, bx = 872, by = 318, R = 238, left = 60, max = 540;
  const back = room({ tint: hot, seed: spec.title, x: bx, y: by, keepOut: [[0, 0, 640, H], [bx - R - 26, by - R - 26, bx + R + 26, by + R + 26], [820, 0, W, 86]] });
  const defs = back.defs + `<radialGradient id="fb" cx="0.5" cy="1.05" r="1.05"><stop offset="0" stop-color="${hot}" stop-opacity="0.95"/><stop offset="0.5" stop-color="${hot}" stop-opacity="0.34"/><stop offset="1" stop-color="${hot}" stop-opacity="0.1"/></radialGradient>`
    + `<radialGradient id="halo"><stop offset="0.62" stop-color="${hot}" stop-opacity="0.5"/><stop offset="0.8" stop-color="${hot}" stop-opacity="0.14"/><stop offset="1" stop-color="${hot}" stop-opacity="0"/></radialGradient>`;
  let body = back.body + `<circle cx="${bx}" cy="${by}" r="${r1(R * 1.55)}" fill="url(#halo)"/>`
    + `<circle cx="${bx}" cy="${by}" r="${R}" fill="#0a1216"/><circle cx="${bx}" cy="${by}" r="${R}" fill="url(#fb)"/><circle cx="${bx}" cy="${by}" r="${R - 2}" fill="none" stroke="#fff" stroke-opacity="0.42" stroke-width="3"/>`
    + `<ellipse cx="${bx - 74}" cy="${by - 138}" rx="82" ry="38" transform="rotate(-24 ${bx - 74} ${by - 138})" fill="url(#shine)"/>`
    + text(bx, by + 34, printable(spec.big, '—'), { size: 104, face: 'black', anchor: 'middle', max: R * 1.66, min: 44 });
  body += brand(1160, 48, 22) + pill(left, 128, printable(spec.label), { size: 18, fill: hot });
  const size = 54, ls = lines(printable(spec.title), size, max, 4);
  ls.forEach((l, i) => { body += text(left, 214 + i * 62, l, { size, face: 'black', max, min: 40 }); });
  if (spec.line) body += text(left, 214 + ls.length * 62 + 4, printable(spec.line), { size: 25, fill: C.dim, max: max + 20, min: 19 });
  if (spec.when) body += text(left, 590, spec.when, { size: 17, fill: C.faint });
  return wrap(defs, body);
}
