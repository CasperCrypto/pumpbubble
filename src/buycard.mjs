/* ==========================================================================
   pumpbubble.fun — the picture on a buy alert.

   A buy alert with a picture is an advert for whoever drew the picture: every
   member of every group sees it on every buy. Peak's bot does this with a
   robot; ours draws the token as the map draws it — its own art as a lit
   bubble — and puts on the image what no other buy bot knows: that the buyer
   is one of pump.fun's top traders by realized profit, or a top KOL.

   Used only when a group has not set its own media (a group's GIF always
   wins), and only when the render works: any failure is the text alert, as
   before. Rendered in the CardDO, never in a Worker request — a card costs
   hundreds of milliseconds of CPU and a free-plan Worker has ten.

   Drawn with the same kit as every other card (src/cardkit.mjs).
   ========================================================================== */

import { C, W, text, bubble, room, brand, pill, wrap, measure, printable, r1 } from './cardkit.mjs';
import { decentName } from './decent.mjs';

export const BUY_W = 1200, BUY_H = 675;
const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };

export function usdText(v) {
  const n = num(v);
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1000) return '$' + Math.round(n).toLocaleString('en-US');
  return '$' + n.toFixed(2);
}
export function shortAmt(v) {
  const n = num(v);
  const trim = x => x.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  if (n >= 1e9) return trim((n / 1e9).toFixed(2)) + 'B';
  if (n >= 1e6) return trim((n / 1e6).toFixed(2)) + 'M';
  if (n >= 1e3) return trim((n / 1e3).toFixed(1)) + 'K';
  return n >= 1 ? n.toFixed(0) : n.toPrecision(2);
}
/* what was paid: 0.507 SOL, 3.1 SOL, 41.2 SOL, 1,250 SOL */
export function paidText(v) {
  const n = num(v);
  if (n >= 100) return Math.round(n).toLocaleString('en-US');
  return n.toFixed(n < 1 ? 3 : 2).replace(/\.?0+$/, '');
}
const capText = v => { const n = num(v); return n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : n > 0 ? '$' + Math.round(n) : '—'; };

/* What the card needs to know about one buy, from what the alert already has.
   `pre` is the buyer's balance before the buy: none means a new holder, some
   means the position grew by gained / pre. */
export function buyCardSpec({ buy, token, usd, payWith = 'SOL', smart = null, caller = null, rank = null, whale = false }) {
  const pre = num(buy && buy.pre);
  const pos = buy && buy.newHolder ? 'NEW HOLDER' : pre > 0 && num(buy.tokens) > 0 ? '+' + Math.min(999, (num(buy.tokens) / pre) * 100).toFixed(1) + '%' : '';
  let tag = whale ? 'WHALE BUY' : 'NEW BUY', line = '';
  if (smart) { tag = 'TOP TRADER BUY'; line = '#' + num(smart.rank) + ' on pump.fun ' + ({ daily: 'today', weekly: 'this week', monthly: 'this month' }[smart.period] || 'this week') + ' by realized profit'; }
  else if (caller) { tag = 'TOP KOL BUY'; line = '#' + num(caller.rank) + ' caller on pump.fun this week' + (caller.hit2 != null ? ' · ' + Math.round(num(caller.hit2) * 100) + '% of calls hit 2×' : ''); }
  return {
    sym: String((token && token.sym) || '').slice(0, 16), img: (token && (token.img || token.rawImg)) || '',
    usd: num(usd), paid: num(buy && (buy.pay ? buy.paid : buy.sol)), payWith, tokens: num(buy && buy.tokens),
    mcap: num(token && token.mcap), pos, tag, line, rank: num(rank) || 0, whale: !!whale,
  };
}

export function buildBuyCardSvg(spec, logo = null) {
  const s = spec || {};
  const sym = '$' + printable(decentName(s.sym), 'TOKEN');
  const tag = s.tag || 'NEW BUY';
  /* gold is a whale's; every other buy is the green of money coming in */
  const hot = tag === 'WHALE BUY' ? C.gold : C.up;
  const left = 60, bx = 884, by = 330, R = 214;
  const back = room({ tint: hot, seed: sym, x: bx, y: by, h: BUY_H, keepOut: [[0, 0, 670, BUY_H], [bx - R - 26, by - R - 26, bx + R + 26, by + R + 26], [0, 600, W, BUY_H]] });
  const defs = back.defs + `<linearGradient id="num" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tag === 'WHALE BUY' ? '#fff0c2' : '#9dffcf'}"/><stop offset="0.7" stop-color="${hot}"/></linearGradient>`
    + `<radialGradient id="halo"><stop offset="0.62" stop-color="${hot}" stop-opacity="0.5"/><stop offset="0.8" stop-color="${hot}" stop-opacity="0.14"/><stop offset="1" stop-color="${hot}" stop-opacity="0"/></radialGradient>`;
  let body = back.body
    + `<circle cx="${bx}" cy="${by}" r="${R * 1.62}" fill="url(#halo)"/>`
    + `<circle cx="${bx}" cy="${by}" r="${R + 26}" fill="none" stroke="${hot}" stroke-opacity="0.28" stroke-width="1.5"/>`
    + bubble('lg', bx, by, R, { logo, name: s.sym, ring: hot, width: 8, glow: 0 });

  body += pill(left, 74, tag, { size: 21, fill: hot, solid: true });
  body += text(left, 180, sym, { size: 76, face: 'black', max: 570, min: 30 });
  body += text(left - 3, 318, usdText(s.usd), { size: 130, face: 'black', fill: 'url(#num)', max: 590, min: 56 });

  /* what was swapped for what */
  const swap = [s.paid ? paidText(s.paid) + ' ' + (s.payWith || 'SOL') : '', s.tokens ? shortAmt(s.tokens) + ' ' + sym : ''].filter(Boolean).join(' for ');
  if (swap) body += text(left + 1, 366, swap, { size: 28, fill: C.soft, max: 590 });

  const chips = [['Market cap', capText(s.mcap)]];
  if (s.pos) chips.push(s.pos === 'NEW HOLDER' ? ['Holder', 'New'] : ['Position', s.pos]);
  if (s.rank > 0) chips.push(['On the map', '#' + s.rank]);
  let x = left;
  for (const [label, value] of chips) {
    const w = Math.max(150, measure(value, 28, 'black') + 40, measure(label, 16) + 40);
    body += `<rect x="${r1(x)}" y="400" width="${r1(w)}" height="86" rx="18" fill="#fff" fill-opacity="0.05" stroke="#fff" stroke-opacity="0.09"/>`
      + text(x + 20, 432, label, { size: 16, fill: C.dim }) + text(x + 20, 466, value, { size: 28, face: 'black' });
    x += w + 12;
  }

  /* who bought, when it is somebody */
  if (s.line) {
    const w = Math.min(610, measure(s.line, 21) + 46);
    body += `<rect x="${left}" y="512" width="${r1(w)}" height="50" rx="14" fill="${hot}" fill-opacity="0.13"/><rect x="${left}" y="522" width="5" height="30" rx="2.5" fill="${hot}"/>`
      + text(left + 24, 544, s.line, { size: 21, fill: hot, max: w - 40, min: 14 });
  }

  body += `<rect x="0" y="606" width="${W}" height="${BUY_H - 606}" fill="#000" opacity="0.28"/>`
    + brand(left + measure('pumpbubble.fun', 22, 'black') + 48, 641, 22)
    + text(W - 60, 648, 'Free buy bot for your group:  @pumpbubblebot', { size: 20, fill: C.dim, anchor: 'end' });
  return wrap(defs, body, BUY_H);
}
