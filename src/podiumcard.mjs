/* ==========================================================================
   pumpbubble.fun — the leaderboard card: a podium, and the rest as a list

   Asked for on 2026-12-22 ("top 3 podium and rest list"). A leaderboard is
   reposted by the people on it, so the first three get their picture, their
   name and their number at a size that survives a phone's timeline, and the
   next seven a row each.

   spec: { title, sub, when, people, hero: 'BANKED', side: 'TOTAL', rows: [
     { title, note, logo, up, v, hero: {text,color}, side: {text,color},
       stats: [{ label, text, color }] } ] }

   `v` is the number behind `hero`, for the length of the bar in a list row.
   `people: false` is a board of tokens: no medals (gold is a paid bubble), the
   ring says which way the token moved, `up` null being a move nobody measured.
   ========================================================================== */

import { C, W, H, text, bubble, room, head, wrap, mix, measure, printable, r1 } from './cardkit.mjs';

const MEDAL = [C.gold, C.silver, C.bronze];
/* where each place stands: middle of the block, its width, its top, picture radius */
const SPOT = [
  { x: 364, w: 232, top: 304, r: 76 },
  { x: 145, w: 200, top: 354, r: 60 },
  { x: 583, w: 200, top: 380, r: 60 },
];

export function buildPodiumSvg(spec) {
  const rows = (spec.rows || []).filter(r => r && r.title).slice(0, 10);
  if (rows.length < 3) throw new Error('not enough rows');
  const people = spec.people !== false;
  const tone = (r, i) => people ? MEDAL[i] : r.up == null ? '#8fa0b2' : r.up ? C.up : C.dn;
  const rest = rows.slice(3);
  /* nobody below third: the podium takes the middle of the card */
  const dx = rest.length ? 0 : W / 2 - SPOT[0].x;

  const light = people ? C.up : tone(rows[0], 0);
  const back = room({ tint: light, seed: rows.map(r => r.title).join(), x: SPOT[0].x + dx, y: 300, glows: ['#8fa0b2'],
    keepOut: rest.length ? [[700, 100, W, H], [0, 0, W, 112]] : [[0, 0, W, 112]] });
  let defs = back.defs, body = back.body;

  /* the light over first place */
  const bx = SPOT[0].x + dx, lit = tone(rows[0], 0);
  defs += `<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lit}" stop-opacity="0"/><stop offset="0.3" stop-color="${lit}" stop-opacity="0.34"/><stop offset="1" stop-color="${lit}" stop-opacity="0"/></linearGradient>`
    + `<filter id="soft" filterUnits="userSpaceOnUse" x="${bx - 260}" y="60" width="520" height="460"><feGaussianBlur stdDeviation="20"/></filter>`;
  body += `<path d="M${bx - 40} 96 L${bx + 40} 96 L${bx + 170} 460 L${bx - 170} 460 Z" fill="url(#beam)" filter="url(#soft)"/>`;

  /* second and third first, so the winner's block stands in front */
  for (const i of [1, 2, 0]) {
    const r = rows[i], s = { ...SPOT[i], x: SPOT[i].x + dx }, c = tone(r, i), L = s.x - s.w / 2, first = i === 0;
    /* a yellow darkened is olive: gold's shadow side is amber */
    const shade = c === C.gold ? '#e07800' : c, deep = mix(shade, '#000000', 0.09), on = k => mix(k > 0.3 ? c : shade, deep, k);
    defs += `<linearGradient id="bk${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${on(first ? 0.36 : 0.26)}"/><stop offset="0.34" stop-color="${on(first ? 0.14 : 0.1)}"/><stop offset="1" stop-color="${mix(shade, '#05080a', 0.05)}"/></linearGradient>`
      + `<linearGradient id="ed${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.75"/><stop offset="1" stop-color="${c}" stop-opacity="0.04"/></linearGradient>`;
    /* the block: a lit top, then its face, running off the bottom of the card */
    body += `<path d="M${L + 20} ${s.top - 16} L${L + s.w - 20} ${s.top - 16} L${L + s.w} ${s.top + 6} L${L} ${s.top + 6} Z" fill="${on(first ? 0.7 : 0.52)}"/>`
      + `<rect x="${L}" y="${s.top + 4}" width="${s.w}" height="${H - s.top + 20}" fill="url(#bk${i})"/>`
      + `<path d="M${L + 0.75} ${H} L${L + 0.75} ${s.top + 5} L${L + s.w - 0.75} ${s.top + 5} L${L + s.w - 0.75} ${H}" fill="none" stroke="url(#ed${i})" stroke-width="1.5"/>`;
    /* the place, large and quiet, behind the words */
    body += text(s.x, H - 14, String(i + 1), { size: first ? 210 : 170, face: 'black', anchor: 'middle', fill: c, op: 0.06 });

    /* the picture stands on the block */
    const cy = s.top - s.r + 4;
    body += `<ellipse cx="${s.x}" cy="${s.top - 4}" rx="${r1(s.r * 0.8)}" ry="8" fill="#000" opacity="0.4"/>`;
    body += bubble('p' + i, s.x, cy, s.r, { logo: r.logo, name: r.title, ring: c, width: first ? 5 : 4, glow: first ? 0.5 : 0.3 });
    if (first && people) body += crown(s.x, cy - s.r - 6, 58);
    /* the place on a badge at the picture's shoulder */
    const bdx = s.x + s.r * 0.74, bdy = cy + s.r * 0.68, br = first ? 21 : 18;
    body += `<circle cx="${r1(bdx)}" cy="${r1(bdy)}" r="${br + 4}" fill="#070b0d"/><circle cx="${r1(bdx)}" cy="${r1(bdy)}" r="${br}" fill="${c}"/>`
      + text(bdx, bdy + br * 0.37, String(i + 1), { size: br * 1.08, face: 'black', anchor: 'middle', fill: '#0a0e10' });

    /* who, how much, and what it is made of */
    const inner = s.w - 36;
    let y = s.top + 40;
    body += text(s.x, y, printable(r.title, '???'), { size: first ? 25 : 22, anchor: 'middle', max: inner, min: 16 });
    y += first ? 46 : 40;
    body += text(s.x, y, r.hero.text, { size: first ? 45 : 35, face: 'black', anchor: 'middle', fill: r.hero.color || C.up, max: inner, min: 20 });
    y += 23;
    body += text(s.x, y, spec.heroTop || spec.hero, { size: 13.5, anchor: 'middle', fill: C.dim, ls: 1.6, max: inner });
    const stats = (r.stats || []).filter(v => v && v.text).slice(0, 4);
    if (stats.length) {
      const step = Math.min(27, (H - 16 - (y + 14)) / stats.length);
      y += 14;
      body += `<rect x="${L + 18}" y="${y}" width="${s.w - 36}" height="1" fill="#fff" opacity="0.1"/>`;
      for (const v of stats) {
        y += step;
        const vw = measure(v.text, 17, 'text');
        body += text(L + 18, y - 3, v.label, { size: 15, fill: C.dim, max: s.w - 44 - vw })
          + text(L + s.w - 18, y - 3, v.text, { size: 17, anchor: 'end', fill: v.color || C.soft });
      }
    }
  }

  if (rest.length) {
    const X = 716, X1 = 1160, top = 148, room2 = H - 22 - top, step = Math.min(66, room2 / rest.length), h = step - 8;
    const heroX = X1 - 18, sideX = X1 - 18 - 118, big = Math.max(...rows.map(r => +r.v || 0));
    body += text(heroX, top - 13, spec.hero, { size: 12.5, anchor: 'end', fill: C.dim, ls: 1.4 });
    if (spec.side) body += text(sideX, top - 13, spec.side, { size: 12.5, anchor: 'end', fill: C.dim, ls: 1.4 });
    rest.forEach((r, k) => {
      const y = top + k * step, cy = y + h / 2, i = k + 3, share = big > 0 && +r.v > 0 ? Math.max(0.04, Math.min(1, r.v / big)) : 0;
      const ring = people ? '#33424c' : tone(r, i);
      body += `<rect x="${X}" y="${r1(y)}" width="${X1 - X}" height="${r1(h)}" rx="15" fill="#fff" fill-opacity="0.045"/>`;
      if (share) {
        body += `<clipPath id="rw${i}"><rect x="${X}" y="${r1(y)}" width="${X1 - X}" height="${r1(h)}" rx="15"/></clipPath>`
          + `<rect x="${X}" y="${r1(y + h - 3)}" width="${r1((X1 - X) * share)}" height="3" fill="${r.hero.color === C.ink ? '#8fa0b2' : r.hero.color || C.up}" opacity="0.6" clip-path="url(#rw${i})"/>`;
      }
      body += text(X + 26, cy + 7, String(i + 1), { size: 19, face: 'black', anchor: 'middle', fill: C.dim })
        + bubble('l' + i, X + 72, cy, 22, { logo: r.logo, name: r.title, ring, width: 2, glow: 0 });
      /* a name gets the room its own row leaves it */
      const sideW = r.side ? measure(r.side.text, 17, 'text') : 0, heroW = measure(r.hero.text, 23, 'black');
      const right = r.side ? Math.min(sideX - sideW, heroX - heroW) : heroX - heroW;
      const nameMax = right - (X + 104) - 12;
      const name = printable(r.title, '???'), note = printable(r.note || '');
      body += text(X + 104, note ? cy : cy + 7, name, { size: 19, max: nameMax, min: 15.5 });
      if (note) body += text(X + 104, cy + 17, note, { size: 13.5, fill: C.dim, max: nameMax, min: 12.5 });
      if (r.side) body += text(sideX, cy + 6, r.side.text, { size: 17, anchor: 'end', fill: r.side.color || C.soft, max: 96 });
      body += text(heroX, cy + 8, r.hero.text, { size: 23, face: 'black', anchor: 'end', fill: r.hero.color || C.up, max: 112 });
    });
  }

  body += head(spec);
  return wrap(defs, body);
}

/* five points, a band, and a light on it */
function crown(x, y, w) {
  const h = w * 0.62, L = x - w / 2, T = y - h, p = (a, b) => `${r1(L + a * w)} ${r1(T + b * h)}`;
  return `<path d="M${p(0.1, 1)} L${p(0, 0.3)} L${p(0.27, 0.6)} L${p(0.5, 0.06)} L${p(0.73, 0.6)} L${p(1, 0.3)} L${p(0.9, 1)} Z" fill="${C.gold}" stroke="#7a5200" stroke-opacity="0.35" stroke-width="1" stroke-linejoin="round"/>`
    + `<rect x="${r1(L + 0.1 * w)}" y="${r1(T + 0.82 * h)}" width="${r1(0.8 * w)}" height="${r1(0.18 * h)}" fill="#e39a10"/>`
    + [[0, 0.24], [0.5, 0], [1, 0.24]].map(([a, b]) => `<circle cx="${r1(L + a * w)}" cy="${r1(T + b * h)}" r="${r1(w * 0.062)}" fill="#ffe39a"/>`).join('');
}
