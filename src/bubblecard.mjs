/* ==========================================================================
   pumpbubble.fun — the generative share card

   The boards are a podium and a list (podiumcard.mjs).
   It is the right shape for "who moved", and the wrong shape for what this
   site actually looks like. This one draws the top ten as the map draws them —
   bubbles, packed, sized by rank, coloured by direction — so a post carries a
   picture of the product rather than a table.

   **Generative, not random.** The layout comes from a seeded PRNG, and the
   seed is the hour plus the tickers in it. So:

     - the same top ten in the same hour always renders the same image, which
       is what lets the edge cache it and what stops a timeline showing two
       different pictures of one fact;
     - the next hour, or one change in the ten, recomposes the whole field.

   Nothing here is measured or claimed — position and wobble are decoration.
   Every number on the card (rank, ticker, percentage, market cap) is the
   token's own, and a token whose window was never measured is not drawn at
   all, the same rule the rest of the project follows.

   The bubble *is* the token's picture (2026-12-23): it used to be a green ball
   with a thumbnail in it, and the thumbnail was the only part that said which
   coin it was. The colour of the move is the rim, the light it throws and the
   figure; the ticker sits on a shade at the foot, readable on any art.
   ========================================================================== */

import { C, W as CARD_W, H as CARD_H, text, bubble, room, head, wrap, printable, r1, mix } from './cardkit.mjs';
import { pct as pctText } from './cardspecs.mjs';

/* mulberry32 — small, fast, and identical in every runtime, which matters
   because the card is cached by a key that assumes it. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* The card's own seed: what is on it, and which hour it is. Not the minute —
   a picture that changes while people are opening the same link is churn, and
   the edge cache would never be hit. */
export function seedFor(rows, at = Date.now()) {
  return seedOf(rows.map(r => r.sym).join(',') + '|' + Math.floor(at / 36e5));
}

const PAD = 34;
const TOP = 126;          /* the title band is the bubbles' ceiling */
const BOT = CARD_H - 22;

/* Radii by rank, on the same idea as the map: compress the range so #10 is
   still a bubble rather than a dot. Scaled afterwards to fill the box. */
export function radii(n, rand) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    /* 1.00 down to 0.46, with a little seeded variation so two cards with the
       same count are not the same picture */
    out.push((1 - 0.54 * Math.pow(t, 0.85)) * (0.94 + rand() * 0.12));
  }
  const boxW = CARD_W - PAD * 2, boxH = BOT - TOP;
  const area = out.reduce((s, r) => s + Math.PI * r * r, 0);
  /* fill a share of the box with bubble area — high enough that they touch,
     which is what makes it read as the map */
  const k = Math.sqrt((boxW * boxH * 0.60) / area);
  return out.map(r => r * k);
}

/* Deterministic packing: seeded start, then relaxation — push apart, pull
   gently to the middle, clamp inside the box. Twelve lines instead of a
   library, and it is the same algorithm the map's physics uses in spirit. */
export function pack(rs, rand) {
  const boxW = CARD_W - PAD * 2, boxH = BOT - TOP;
  const cx = CARD_W / 2, cy = TOP + boxH / 2;
  const P = rs.map((r, i) => ({
    r,
    x: cx + (rand() - 0.5) * boxW * 0.7,
    y: cy + (rand() - 0.5) * boxH * 0.7,
    i,
  }));
  for (let pass = 0; pass < 240; pass++) {
    for (let a = 0; a < P.length; a++) {
      for (let b = a + 1; b < P.length; b++) {
        const A = P[a], B = P[b];
        let dx = B.x - A.x, dy = B.y - A.y;
        let d = Math.hypot(dx, dy);
        if (d === 0) { dx = 0.01; dy = 0.01; d = 0.014; }
        /* a touch of overlap, like the map's soft bodies */
        const want = (A.r + B.r) * 0.94;
        if (d < want) {
          const push = (want - d) / d * 0.5;
          A.x -= dx * push; A.y -= dy * push;
          B.x += dx * push; B.y += dy * push;
        }
      }
    }
    for (const p of P) {
      p.x += (cx - p.x) * 0.010;
      p.y += (cy - p.y) * 0.010;
      p.x = Math.min(CARD_W - PAD - p.r, Math.max(PAD + p.r, p.x));
      p.y = Math.min(BOT - p.r, Math.max(TOP + p.r, p.y));
    }
  }

  /* Relaxation pulls to the middle, so the cluster ends up compact and a third
     of the card is empty. Spread it back out over the frame afterwards:
     positions only, never radii, and never inward — scaling a packed cluster
     down would push bubbles through each other. */
  const minX = Math.min(...P.map(p => p.x - p.r)), maxX = Math.max(...P.map(p => p.x + p.r));
  const minY = Math.min(...P.map(p => p.y - p.r)), maxY = Math.max(...P.map(p => p.y + p.r));
  /* Each axis on its own. One factor for both fills whichever axis is tighter
     and leaves the other short, and the card is a 1.9:1 letterbox — the axis
     left short is always the wide one, which is the whole picture. Scaling the
     two independently is safe *because both factors are at least 1*: every
     pair of centres moves further apart, so a spread can separate bubbles but
     can never push one through another. Radii are untouched, so the bubbles
     themselves stay round. */
  const kx = Math.max(1, Math.min(boxW / Math.max(1, maxX - minX), 1.5));
  const ky = Math.max(1, Math.min(boxH / Math.max(1, maxY - minY), 1.5));
  if (kx > 1.001 || ky > 1.001) {
    const slackX = (boxW - (maxX - minX) * kx) / 2;
    const slackY = (boxH - (maxY - minY) * ky) / 2;
    for (const p of P) {
      p.x = PAD + slackX + (p.x - minX) * kx;
      p.y = TOP + slackY + (p.y - minY) * ky;
      p.x = Math.min(CARD_W - PAD - p.r, Math.max(PAD + p.r, p.x));
      p.y = Math.min(BOT - p.r, Math.max(TOP + p.r, p.y));
    }
  }
  return P;
}

/* rows: [{ sym, title, pct, label, up, logo }] — a row can bring its own label
   (a trader's bubble says "+$58K"), title and direction; without them it is a
   token, and the old rule holds: no measured change, no bubble. */
export function buildBubbleSvg({ rows, title = 'Trending now', sub = '', when = '', seed }) {
  const list = (rows || []).filter(r => r && r.sym && (r.label || (r.pct != null && r.pct !== '' && Number.isFinite(+r.pct)))).slice(0, 10);
  if (list.length < 3) throw new Error('not enough rows');

  const rand = rng(seed == null ? seedFor(list) : seed);
  const P = pack(radii(list.length, rand), rand);
  const isUp = r => (r.up != null ? !!r.up : +r.pct >= 0);
  const greens = list.filter(isUp).length;
  const back = room({ tint: greens * 2 >= list.length ? C.up : C.dn, seed: list.map(r => r.sym).join() + seed, x: CARD_W / 2, y: 380, keepOut: [[0, 0, CARD_W, 116]] });
  let defs = back.defs + `<linearGradient id="foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0.42" stop-color="#04070a" stop-opacity="0"/><stop offset="0.68" stop-color="#04070a" stop-opacity="0.76"/><stop offset="1" stop-color="#04070a" stop-opacity="0.93"/></linearGradient>`;
  let halo = '', body = '', ranks = '';

  list.forEach((r, i) => {
    const { x, y, r: R } = P[i], hot = isUp(r) ? C.up : C.dn, w = Math.max(3, R * 0.035);
    /* every glow goes under every bubble, so a neighbour's light never washes over a picture */
    halo += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(R * 1.5)}" fill="url(#gl-${hot.slice(1)})" opacity="0.26"/>`;
    const name = r.title ? printable(r.title, '@???') : '$' + printable(r.sym, '???');
    body += r.logo ? bubble('b' + i, x, y, R, { logo: r.logo, ring: hot, width: w, glow: 0 })
      /* no picture: the same glass, tinted, and no letter standing in for art */
      : `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(R)}" fill="${hot}"/><circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(R - w)}" fill="${mix(hot, '#071014', 0.3)}"/><circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(R - w)}" fill="url(#gloss)"/>`;
    body += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(R - w)}" fill="url(#foot)"/>`;

    /* two lines at the foot, each inside the chord at its own height */
    const label = r.label || pctText(r.pct);
    const s1 = Math.min(R * 0.31, 40), y1 = R * 0.45, s2 = Math.min(R * 0.265, 33), y2 = y1 + s2 * 1.1;
    const chord = dy => 2 * Math.sqrt(Math.max(0, (R - w) ** 2 - dy ** 2)) * 0.9;
    body += text(x, y + y1, name, { size: s1, anchor: 'middle', max: chord(y1), min: s1 * 0.5 })
      + text(x, y + y2, label, { size: s2, face: 'black', anchor: 'middle', fill: hot, max: chord(y2), min: s2 * 0.5 });

    /* the rank, on the rim, over every bubble: a neighbour used to cover it */
    const br = Math.max(11, R * 0.15);
    /* top left, unless a neighbour is there: a badge must not sit on the
       neighbour's number, which is at the foot of its bubble */
    const room = a => Math.min(...P.map((q, j) => (j === i ? 1e9 : Math.hypot(x + Math.cos(a) * (R - w) - q.x, y + Math.sin(a) * (R - w) - q.y) - q.r)));
    const a = [-2.3, -2.7, -1.9, -0.84, -0.44, -1.57, -3.1].reduce((best, c) => (room(best) > br + 2 ? best : room(c) > room(best) ? c : best)), qx = x + Math.cos(a) * (R - w), qy = y + Math.sin(a) * (R - w);
    ranks += `<circle cx="${r1(qx)}" cy="${r1(qy)}" r="${r1(br + 2.5)}" fill="#05080a"/><circle cx="${r1(qx)}" cy="${r1(qy)}" r="${r1(br)}" fill="${hot}"/>`
      + text(qx, qy + br * 0.37, String(i + 1), { size: br * 1.08, face: 'black', anchor: 'middle', fill: '#04120a' });
  });

  return wrap(defs, back.body + halo + body + ranks + head({ title, sub, when }));
}
