/* ==========================================================================
   pumpbubble.fun — one token's card

   The percentage is the hook, so it is the largest thing after the token
   itself, which is drawn as the map draws it: its own picture as a lit bubble,
   green or red by the way it moved. Under the number, only what was measured.

   Green means up and red means down, never brand colour. And a window nobody
   measured gets no card at all — see pctLabel in card.mjs.
   ========================================================================== */

import { C, W, H, text, bubble, room, brand, pill, wrap, printable, r1 } from './cardkit.mjs';

export function buildTokenSvg(spec) {
  const up = spec.up !== false, hot = up ? C.up : C.dn;
  const sym = '$' + printable(spec.sym, '???');
  const bx = 880, by = 322, R = 212, left = 60;
  const back = room({ tint: hot, seed: sym, x: bx, y: by, keepOut: [[0, 0, 660, H], [bx - R - 26, by - R - 26, bx + R + 26, by + R + 26], [820, 0, W, 86]] });
  let defs = back.defs + `<linearGradient id="num" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${up ? '#9dffcf' : '#ffb3bf'}"/><stop offset="0.7" stop-color="${hot}"/></linearGradient>`
    + `<radialGradient id="halo"><stop offset="0.62" stop-color="${hot}" stop-opacity="0.5"/><stop offset="0.8" stop-color="${hot}" stop-opacity="0.14"/><stop offset="1" stop-color="${hot}" stop-opacity="0"/></radialGradient>`;
  let body = back.body;

  /* the bubble, with two thin rings of its own light */
  body += `<circle cx="${bx}" cy="${by}" r="${R * 1.62}" fill="url(#halo)"/>`
    + `<circle cx="${bx}" cy="${by}" r="${R + 26}" fill="none" stroke="${hot}" stroke-opacity="0.28" stroke-width="1.5"/>`
    + bubble('tk', bx, by, R, { logo: spec.logo, name: spec.sym, ring: hot, width: 8, glow: 0 });

  body += brand(1160, 48, 22);
  body += pill(left, 128, spec.span || '24 HOURS', { size: 18, fill: hot });
  body += text(left, 236, sym, { size: 84, face: 'black', max: 560, min: 34 });
  const name = printable(spec.name || '');
  if (name && name.toLowerCase() !== sym.slice(1).toLowerCase()) body += text(left + 2, 274, name, { size: 24, fill: C.dim, max: 540 });
  body += text(left - 4, 412, spec.pct, { size: 138, face: 'black', fill: 'url(#num)', max: 580, min: 60 });

  const chips = (spec.stats || []).filter(v => v && v.text).slice(0, 4);
  let x = left;
  const gap = 12, room4 = 590, w = chips.length ? Math.min(188, (room4 - gap * (chips.length - 1)) / chips.length) : 0;
  for (const v of chips) {
    body += `<rect x="${r1(x)}" y="462" width="${r1(w)}" height="84" rx="18" fill="#fff" fill-opacity="0.05" stroke="#fff" stroke-opacity="0.09"/>`
      + text(x + 18, 493, v.label, { size: 16, fill: C.dim, max: w - 32 })
      + text(x + 18, 526, v.text, { size: 27, face: 'black', fill: v.color || C.ink, max: w - 32, min: 15 });
    x += w + gap;
  }
  if (spec.when) body += text(left, 590, spec.when, { size: 17, fill: C.faint });
  return wrap(defs, body);
}
