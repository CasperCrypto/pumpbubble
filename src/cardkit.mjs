/* ==========================================================================
   pumpbubble.fun — what every share card is made of

   One look for all of them (2026-12-23): near-black with light coming from the
   thing being shown, pictures as lit bubbles the way the map draws them, the
   display face for the numbers and the title only, and a lighter one for
   everything else.

   Same limits as ever: resvg draws it, so no CSS, two faces compiled in, and
   an SVG string at the end. What changed is that text is measured — the letter
   widths come out of the fonts themselves (src/cardfont.mjs) — so a name is cut
   where it stops fitting instead of where a guess said.

   **Gold stays what it means on the map: somebody paid.** A podium of people
   wears gold, silver and bronze; a podium of tokens wears the colour of its
   move, because a gold token here would read as a boosted one.
   ========================================================================== */

import { BLACK_RUNS, TEXT_RUNS } from './cardfont.mjs';
import { MARK } from './cardmark.mjs';

export const W = 1200, H = 630;
export const C = {
  bg: '#05080a', ink: '#ffffff', soft: '#c4cfda', dim: '#8391a1', faint: '#5a6776',
  up: '#28e08c', dn: '#ff4d6a', gold: '#ffc93c', silver: '#dbe4ee', bronze: '#ec9a62',
};

export const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---- text */
const table = runs => { const m = new Map(); for (const [at, w] of runs) w.forEach((v, i) => m.set(at + i, v)); return m; };
const BLACK = table(BLACK_RUNS), TEXT = table(TEXT_RUNS);
const FACE = { black: ['Archivo Black', BLACK], text: ['Archivo SemiBold', TEXT] };

export function measure(s, size, face = 'text', ls = 0) {
  const m = FACE[face][1];
  let n = 0, k = 0;
  for (const ch of String(s)) { const c = ch.codePointAt(0); n += m.get(c) || BLACK.get(c) || 620; k++; }
  return n * size / 1000 + k * ls;
}

/* A name as the fonts can print it: emoji and symbols are dropped, and a name
   in a script neither face has is replaced whole rather than drawn as boxes. */
export function printable(s, instead = '') {
  const t = String(s == null ? '' : s).replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!t) return instead;
  for (const ch of t) if (!BLACK.has(ch.codePointAt(0))) return instead;
  return t;
}

/* One line of text, never wider than `max`: smaller first, down to `min`, then
   cut with an ellipsis. */
export function text(x, y, s, o = {}) {
  const { size = 20, fill = C.ink, face = 'text', anchor = 'start', ls = 0, max = 0, min = size * 0.72, op = 1 } = o;
  let t = String(s), fs = size;
  if (max) {
    const w = measure(t, size, face, ls);
    if (w > max) fs = Math.max(min, size * max / w);
    if (measure(t, fs, face, ls) > max + 0.5) {
      const a = [...t];
      while (a.length > 1 && measure(a.join('').trimEnd() + '…', fs, face, ls) > max) a.pop();
      t = a.join('').trimEnd() + '…';
    }
  }
  return `<text x="${r1(x)}" y="${r1(y)}" font-family="${FACE[face][0]}" font-size="${r1(fs)}" fill="${fill}"`
    + (anchor === 'start' ? '' : ` text-anchor="${anchor}"`) + (ls ? ` letter-spacing="${ls}"` : '')
    + (op < 1 ? ` opacity="${op}"` : '') + `>${esc(t)}</text>`;
}
export const r1 = v => Math.round(v * 10) / 10;

/* ---- the same numbers in the same hour always draw the same picture */
export function seeded(str) {
  let h = 2166136261;
  for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

/* ---- a picture as a lit bubble. `ring` is the colour that means something. */
export function bubble(id, x, y, r, { logo = '', name = '', ring = C.up, width = 4, glow = 0.34 } = {}) {
  const cr = r - width;
  let s = '';
  if (glow) s += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r * 1.5)}" fill="url(#gl-${key(ring)})" opacity="${glow}"/>`;
  s += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${ring}"/>`;
  if (logo) {
    s += `<clipPath id="${id}"><circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(cr)}"/></clipPath>`
      + `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(cr)}" fill="#0b1114"/>`
      + `<image href="${esc(logo)}" x="${r1(x - cr)}" y="${r1(y - cr)}" width="${r1(cr * 2)}" height="${r1(cr * 2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`;
  } else {
    const letter = printable(String(name).replace(/^[@$]/, ''), '?').slice(0, 1).toUpperCase();
    s += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(cr)}" fill="#101a1e"/>`
      + text(x, y + r * 0.34, letter, { size: r * 0.95, face: 'black', anchor: 'middle', fill: ring });
  }
  /* the light on it: a soft window at the top left, a darker foot */
  s += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(cr)}" fill="url(#gloss)"/>`;
  if (r > 34) s += `<ellipse cx="${r1(x - r * 0.3)}" cy="${r1(y - r * 0.58)}" rx="${r1(r * 0.34)}" ry="${r1(r * 0.15)}" transform="rotate(-24 ${r1(x - r * 0.3)} ${r1(y - r * 0.58)})" fill="url(#shine)"/>`;
  return s;
}
const key = c => String(c).replace('#', '');

/* ---- the room: light from the subject, a few bubbles drifting up */
export function room({ tint = C.up, seed = '', x = 380, y = 330, keepOut = [], glows = [], h = H } = {}) {
  const colours = [...new Set([tint, C.up, C.dn, C.gold, C.silver, C.bronze, ...glows])];
  const defs = `<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="760"><stop offset="0" stop-color="${mix(tint, C.bg, 0.2)}"/><stop offset="0.45" stop-color="${mix(tint, C.bg, 0.07)}"/><stop offset="1" stop-color="${C.bg}"/></radialGradient>`
    + colours.map(c => `<radialGradient id="gl-${key(c)}"><stop offset="0.5" stop-color="${c}" stop-opacity="0.9"/><stop offset="0.72" stop-color="${c}" stop-opacity="0.28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')
    + `<radialGradient id="gloss" cx="0.36" cy="0.24" r="0.86"><stop offset="0" stop-color="#fff" stop-opacity="0.2"/><stop offset="0.42" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.42"/></radialGradient>`
    + `<radialGradient id="shine" fx="0.44" fy="0.34"><stop offset="0" stop-color="#fff" stop-opacity="0.78"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`
    + `<radialGradient id="air" cx="0.35" cy="0.3" r="0.75"><stop offset="0" stop-color="${tint}" stop-opacity="0.05"/><stop offset="0.7" stop-color="${tint}" stop-opacity="0.1"/><stop offset="1" stop-color="${tint}" stop-opacity="0.34"/></radialGradient>`;
  const rnd = seeded(seed || 'pumpbubble');
  let body = `<rect width="${W}" height="${h}" fill="url(#bg)"/>`;
  for (let i = 0; i < 16; i++) {
    const r = 7 + rnd() * rnd() * 52, bx = rnd() * W, by = 40 + rnd() * (h - 60), op = 0.25 + rnd() * 0.5;
    if (keepOut.some(k => bx > k[0] - r && bx < k[2] + r && by > k[1] - r && by < k[3] + r)) continue;
    body += `<circle cx="${r1(bx)}" cy="${r1(by)}" r="${r1(r)}" fill="url(#air)" opacity="${r1(op)}"/>`
      + `<circle cx="${r1(bx - r * 0.34)}" cy="${r1(by - r * 0.4)}" r="${r1(r * 0.13)}" fill="#fff" opacity="${r1(op * 0.5)}"/>`;
  }
  return { defs, body };
}

export function mix(a, b, k) {
  const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v * k + y[i] * (1 - k)).toString(16).padStart(2, '0')).join('');
}

/* ---- the site's name, right-aligned at x, its middle at y */
export function brand(x, y, size = 24) {
  const name = 'pumpbubble.fun', w = measure(name, size, 'black', 0), m = size * 1.72;
  return `<clipPath id="mk"><circle cx="${r1(x - w - m * 0.5 - 10)}" cy="${r1(y)}" r="${r1(m / 2)}"/></clipPath>`
    + `<image href="${MARK}" x="${r1(x - w - m - 10)}" y="${r1(y - m / 2)}" width="${r1(m)}" height="${r1(m)}" clip-path="url(#mk)"/>`
    + text(x, y + size * 0.36, name, { size, face: 'black', anchor: 'end' });
}

export function pill(x, y, s, { size = 15, fill = C.up, ink = fill, anchor = 'start', solid = false } = {}) {
  const w = measure(s, size, 'text', 1) + size * 1.7, h = size * 2, left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  return `<rect x="${r1(left)}" y="${r1(y - h / 2)}" width="${r1(w)}" height="${r1(h)}" rx="${r1(h / 2)}" fill="${fill}"${solid ? '' : ' fill-opacity="0.13"'}/>`
    + text(left + size * 0.85, y + size * 0.36, s, { size, fill: solid ? '#04120a' : ink, ls: 1 });
}

/* title, the line that says what it means, our name and the date */
export function head({ title, sub, when, max = 760 }) {
  return text(40, 66, title, { size: 46, face: 'black', max })
    + (sub ? text(41, 99, sub, { size: 19, fill: C.dim, max: max + 40 }) : '')
    + brand(1160, 48)
    + (when ? text(1160, 99, when, { size: 17, fill: C.dim, anchor: 'end', ls: 0.5 }) : '');
}

export const wrap = (defs, body, h = H) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}"><defs>${defs}</defs>${body}</svg>`;

/* a UTC day as people write it: 22 Dec 2026 */
export function day(ms) {
  const d = new Date(+ms);
  return Number.isFinite(d.getTime()) && +ms > 0
    ? d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCFullYear() : '';
}
