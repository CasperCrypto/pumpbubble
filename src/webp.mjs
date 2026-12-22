/* ==========================================================================
   pumpbubble.fun — reading WebP, for the pictures on cards

   Since December 2026 nearly every coin's picture arrives as WebP (Jupiter
   re-encodes them all), and the SVG rasteriser reads PNG, JPEG and GIF only.
   The conversion was rented from wsrv.nl, which counts requests per address —
   and Cloudflare's addresses are shared with every other Worker — so on a live
   card of ten coins six had no picture, Fartcoin's own card a question mark.

   So the format is read here: lossy (VP8 key frames, RFC 6386), lossless
   (VP8L, RFC 9649), the alpha plane, and the first frame of an animation. It
   follows the two RFCs and nothing else; scripts/webp.test.mjs compares it with
   files made by the reference encoder. The tables are in src/webptables.mjs.

   Costs a few milliseconds for a token icon, and runs only where a card is
   drawn (the CardDO). Anything it cannot read throws, and the caller falls
   back as before.
   ========================================================================== */

import { DC_Q, AC_Q, COEF_UPDATE, COEF_DEFAULT, BMODE_PROBS, LZ_DIST } from './webptables.mjs';

const MAX_PIXELS = 16_000_000;
const clip8 = v => (v < 0 ? 0 : v > 255 ? 255 : v);

/* =============================================================== container */

const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32 = (b, o) => (u24(b, o) | (b[o + 3] << 24)) >>> 0;
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/* { w, h, rgba } — straight alpha, row by row */
export function decodeWebp(b) {
  if (!b || b.length < 20 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WEBP') throw new Error('not a webp');
  return readChunks(b, 12, b.length);
}

function readChunks(b, from, end) {
  let alpha = null;
  for (let o = from; o + 8 <= end;) {
    const id = tag(b, o), n = u32(b, o + 4), at = o + 8;
    const to = Math.min(end, at + n);
    if (id === 'ALPH') alpha = b.subarray(at, to);
    else if (id === 'VP8L') return vp8l(b.subarray(at, to));
    else if (id === 'VP8 ') {
      const img = vp8(b.subarray(at, to));
      if (alpha) putAlpha(img, alpha);
      return img;
    } else if (id === 'ANMF') return readChunks(b, at + 16, to);   // the first frame is the picture
    o = at + n + (n & 1);
  }
  throw new Error('webp: no picture');
}

/* ============================================================ VP8: lossy */

class Bool {
  constructor(b, at, end) {
    this.b = b; this.p = at; this.end = end;
    this.v = 0; this.n = 0; this.range = 255;
    this.v = (this.byte() << 8) | this.byte();
  }
  byte() { return this.p < this.end ? this.b[this.p++] : 0; }
  bit(prob) {
    const split = 1 + (((this.range - 1) * prob) >> 8);
    const big = split << 8;
    let r;
    if (this.v >= big) { r = 1; this.range -= split; this.v -= big; } else { r = 0; this.range = split; }
    while (this.range < 128) {
      this.v <<= 1; this.range <<= 1;
      if (++this.n === 8) { this.n = 0; this.v |= this.byte(); }
    }
    return r;
  }
  lit(n) { let v = 0; while (n--) v = (v << 1) | this.bit(128); return v; }
  signed(n) { const v = this.lit(n); return this.bit(128) ? -v : v; }
  maybe(n) { return this.bit(128) ? this.signed(n) : 0; }
}

const ZIGZAG = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
const BANDS = [0, 1, 2, 3, 6, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7, 0];
const CATS = [[173, 148, 140], [176, 155, 140, 135], [180, 157, 141, 134, 130],
  [254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129]];

/* whole-block modes */
const DC = 0, V = 1, H = 2, TM = 3, B4 = 4;
/* 4×4 modes, in the order the probability table is indexed */
const bDC = 0, bTM = 1, bVE = 2, bHE = 3, bLD = 4, bRD = 5, bVR = 6, bVL = 7, bHD = 8, bHU = 9;
const AS_B = [bDC, bVE, bHE, bTM];

function vp8(b) {
  const frame = u24(b, 0);
  if (frame & 1) throw new Error('webp: not a key frame');
  if (b[3] !== 0x9d || b[4] !== 0x01 || b[5] !== 0x2a) throw new Error('webp: bad start code');
  const w = (b[6] | (b[7] << 8)) & 0x3fff, h = (b[8] | (b[9] << 8)) & 0x3fff;
  if (!w || !h || w * h > MAX_PIXELS) throw new Error('webp: size');
  const first = frame >> 5;
  const d = new Bool(b, 10, Math.min(b.length, 10 + first));

  d.lit(2);                                             // colour space, clamping: no use here
  const seg = { on: d.lit(1), map: 0, abs: 0, q: [0, 0, 0, 0], lf: [0, 0, 0, 0], p: [255, 255, 255] };
  if (seg.on) {
    seg.map = d.lit(1);
    if (d.lit(1)) {
      seg.abs = d.lit(1);
      for (let i = 0; i < 4; i++) seg.q[i] = d.maybe(7);
      for (let i = 0; i < 4; i++) seg.lf[i] = d.maybe(6);
    }
    if (seg.map) for (let i = 0; i < 3; i++) seg.p[i] = d.lit(1) ? d.lit(8) : 255;
  }
  const simple = d.lit(1), level = d.lit(6), sharp = d.lit(3);
  let refDelta = 0, modeDelta = 0;
  const adj = d.lit(1);
  if (adj && d.lit(1)) {
    for (let i = 0; i < 4; i++) if (d.lit(1)) { const v = d.signed(6); if (i === 0) refDelta = v; }
    for (let i = 0; i < 4; i++) if (d.lit(1)) { const v = d.signed(6); if (i === 0) modeDelta = v; }
  }
  const nParts = 1 << d.lit(2);
  const qi = d.lit(7), dY1 = d.maybe(4), dY2d = d.maybe(4), dY2a = d.maybe(4), dUVd = d.maybe(4), dUVa = d.maybe(4);
  const q = v => (v < 0 ? 0 : v > 127 ? 127 : v);
  const quant = [0, 1, 2, 3].map(i => {
    const n = q(seg.on ? (seg.abs ? seg.q[i] : qi + seg.q[i]) : qi);
    return {
      y: [DC_Q[q(n + dY1)], AC_Q[n]],
      y2: [DC_Q[q(n + dY2d)] * 2, Math.max(8, (AC_Q[q(n + dY2a)] * 155 / 100) | 0)],
      uv: [Math.min(132, DC_Q[q(n + dUVd)]), AC_Q[q(n + dUVa)]],
    };
  });
  d.lit(1);                                             // keep the probabilities for a next frame: there is none
  const coef = Uint8Array.from(COEF_DEFAULT);
  for (let i = 0; i < 1056; i++) if (d.bit(COEF_UPDATE[i])) coef[i] = d.lit(8);
  const canSkip = d.lit(1), pSkip = canSkip ? d.lit(8) : 0;

  /* the coefficient partitions, one per macroblock row in turn */
  const parts = [];
  let sizes = 10 + first, at = sizes + 3 * (nParts - 1);
  for (let i = 0; i < nParts; i++) {
    const n = i < nParts - 1 ? u24(b, sizes) : b.length - at;
    parts.push(new Bool(b, at, Math.min(b.length, at + n)));
    sizes += 3; at += n;
  }

  const mw = (w + 15) >> 4, mh = (h + 15) >> 4;
  /* planes with a one-pixel frame above and to the left, and four spare on the right */
  const ys = mw * 16 + 5, cs = mw * 8 + 1;
  const Y = new Uint8Array(ys * (mh * 16 + 1)), U = new Uint8Array(cs * (mh * 8 + 1)), W = new Uint8Array(cs * (mh * 8 + 1));
  for (const [P, s, n] of [[Y, ys, mh * 16], [U, cs, mh * 8], [W, cs, mh * 8]]) {
    P.fill(127, 0, s);
    for (let i = 1; i <= n; i++) P[i * s] = 129;
  }

  const topB = new Uint8Array(mw * 4), leftB = new Uint8Array(4);
  const topNz = new Uint8Array(mw * 9), leftNz = new Uint8Array(9);
  const filt = level ? new Uint8Array(mw * mh * 2) : null;      // per macroblock: level, inner edges too?
  const C = new Int16Array(25 * 16);
  const modes = new Uint8Array(16);

  /* one block of coefficients; the return is the position after the last one read */
  const block = (p, type, ctx, i, dq, o) => {
    const base = type * 264;
    let k = base + BANDS[i] * 33 + ctx * 11;
    for (; i < 16; i++) {
      if (!p.bit(coef[k])) return i;
      while (!p.bit(coef[k + 1])) {
        if (++i === 16) return 16;
        k = base + BANDS[i] * 33;
      }
      let v, c;
      if (!p.bit(coef[k + 2])) { v = 1; c = 1; } else {
        c = 2;
        if (!p.bit(coef[k + 3])) v = !p.bit(coef[k + 4]) ? 2 : 3 + p.bit(coef[k + 5]);
        else if (!p.bit(coef[k + 6])) {
          if (!p.bit(coef[k + 7])) v = 5 + p.bit(159);
          else { v = 7 + 2 * p.bit(165); v += p.bit(145); }
        } else {
          const hi = p.bit(coef[k + 8]), cat = 2 * hi + p.bit(coef[k + 9 + hi]);
          v = 0;
          for (const t of CATS[cat]) v = v * 2 + p.bit(t);
          v += 3 + (8 << cat);
        }
      }
      C[o + ZIGZAG[i]] = (p.bit(128) ? -v : v) * dq[i > 0 ? 1 : 0];
      k = base + BANDS[i + 1] * 33 + c * 11;
    }
    return 16;
  };

  for (let my = 0; my < mh; my++) {
    leftB.fill(bDC); leftNz.fill(0);
    const p = parts[my & (nParts - 1)];
    for (let mx = 0; mx < mw; mx++) {
      /* ---- the header of this macroblock */
      const s = seg.map ? (d.bit(seg.p[0]) ? 2 + d.bit(seg.p[2]) : d.bit(seg.p[1])) : 0;
      const skip = canSkip ? d.bit(pSkip) : 0;
      const ym = !d.bit(145) ? B4 : !d.bit(156) ? (d.bit(163) ? V : DC) : (d.bit(128) ? TM : H);
      if (ym === B4) {
        for (let i = 0; i < 16; i++) {
          const x = mx * 4 + (i & 3), y = i >> 2, t = topB[x] * 90 + leftB[y] * 9;
          const m = !d.bit(BMODE_PROBS[t]) ? bDC
            : !d.bit(BMODE_PROBS[t + 1]) ? bTM
            : !d.bit(BMODE_PROBS[t + 2]) ? bVE
            : !d.bit(BMODE_PROBS[t + 3])
              ? (!d.bit(BMODE_PROBS[t + 4]) ? bHE : !d.bit(BMODE_PROBS[t + 5]) ? bRD : bVR)
              : !d.bit(BMODE_PROBS[t + 6]) ? bLD
              : !d.bit(BMODE_PROBS[t + 7]) ? bVL
              : !d.bit(BMODE_PROBS[t + 8]) ? bHD : bHU;
          modes[i] = topB[x] = leftB[y] = m;
        }
      } else { topB.fill(AS_B[ym], mx * 4, mx * 4 + 4); leftB.fill(AS_B[ym]); }
      const cm = !d.bit(142) ? DC : !d.bit(114) ? V : d.bit(183) ? TM : H;

      /* ---- its coefficients */
      const T = mx * 9, Q = quant[s];
      let any = 0;
      if (!skip) {
        C.fill(0);
        let i0 = 0, type = 3;
        if (ym !== B4) {
          const n = block(p, 1, topNz[T + 8] + leftNz[8], 0, Q.y2, 384);
          topNz[T + 8] = leftNz[8] = n > 0 ? 1 : 0;
          if (n > 0) iwht();
          i0 = 1; type = 0;
        }
        for (let i = 0; i < 16; i++) {
          const x = i & 3, y = i >> 2, n = block(p, type, topNz[T + x] + leftNz[y], i0, Q.y, i * 16);
          topNz[T + x] = leftNz[y] = n > i0 ? 1 : 0;
          if (n > i0 || C[i * 16]) any = 1;
        }
        for (let c = 0; c < 2; c++) for (let i = 0; i < 4; i++) {
          const x = 4 + c * 2 + (i & 1), y = 4 + c * 2 + (i >> 1);
          const n = block(p, 2, topNz[T + x] + leftNz[y], 0, Q.uv, (16 + c * 4 + i) * 16);
          topNz[T + x] = leftNz[y] = n > 0 ? 1 : 0;
          if (n) any = 1;
        }
      } else {
        topNz.fill(0, T, T + 8); leftNz.fill(0, 0, 8);
        if (ym !== B4) topNz[T + 8] = leftNz[8] = 0;
      }

      /* ---- the picture: predict, then add what was coded */
      const yo = (my * 16 + 1) * ys + mx * 16 + 1;
      if (ym === B4) {
        /* the four pixels above and to the right come from the row above, for every row of blocks */
        const up = (my * 16) * ys + mx * 16 + 17;
        const tr = [0, 1, 2, 3].map(i => (my === 0 ? 127 : mx === mw - 1 ? Y[up - 1] : Y[up + i]));
        for (let i = 0; i < 16; i++) {
          const o = yo + (i >> 2) * 4 * ys + (i & 3) * 4;
          pred4(Y, ys, o, modes[i], (i & 3) === 3 ? tr : null);
          if (any) idct(Y, ys, o, i * 16);
        }
      } else {
        predict(Y, ys, yo, 16, ym, mx, my);
        if (any) for (let i = 0; i < 16; i++) idct(Y, ys, yo + (i >> 2) * 4 * ys + (i & 3) * 4, i * 16);
      }
      const co = (my * 8 + 1) * cs + mx * 8 + 1;
      for (const [P, k] of [[U, 16], [W, 20]]) {
        predict(P, cs, co, 8, cm, mx, my);
        if (any) for (let i = 0; i < 4; i++) idct(P, cs, co + (i >> 1) * 4 * cs + (i & 1) * 4, (k + i) * 16);
      }

      if (filt) {
        let l = seg.on ? (seg.abs ? seg.lf[s] : level + seg.lf[s]) : level;
        l = l < 0 ? 0 : l > 63 ? 63 : l;
        if (adj) { l += refDelta + (ym === B4 ? modeDelta : 0); l = l < 0 ? 0 : l > 63 ? 63 : l; }
        filt[(my * mw + mx) * 2] = l;
        filt[(my * mw + mx) * 2 + 1] = any || ym === B4 ? 1 : 0;
      }
    }
  }

  if (filt) for (let my = 0; my < mh; my++) for (let mx = 0; mx < mw; mx++) {
    const l = filt[(my * mw + mx) * 2], inner = filt[(my * mw + mx) * 2 + 1];
    if (!l) continue;
    let il = l;
    if (sharp) { il >>= sharp > 4 ? 2 : 1; if (il > 9 - sharp) il = 9 - sharp; }
    if (!il) il = 1;
    const hev = l >= 40 ? 2 : l >= 15 ? 1 : 0;
    const sub = l * 2 + il, mb = sub + 4;
    const yo = (my * 16 + 1) * ys + mx * 16 + 1, co = (my * 8 + 1) * cs + mx * 8 + 1;
    if (simple) {
      if (mx) edgeSimple(Y, yo, 1, ys, 16, mb);
      if (inner) for (let i = 4; i < 16; i += 4) edgeSimple(Y, yo + i, 1, ys, 16, sub);
      if (my) edgeSimple(Y, yo, ys, 1, 16, mb);
      if (inner) for (let i = 4; i < 16; i += 4) edgeSimple(Y, yo + i * ys, ys, 1, 16, sub);
      continue;
    }
    if (mx) { edge(Y, yo, 1, ys, 16, mb, il, hev, true); edge(U, co, 1, cs, 8, mb, il, hev, true); edge(W, co, 1, cs, 8, mb, il, hev, true); }
    if (inner) {
      for (let i = 4; i < 16; i += 4) edge(Y, yo + i, 1, ys, 16, sub, il, hev, false);
      edge(U, co + 4, 1, cs, 8, sub, il, hev, false); edge(W, co + 4, 1, cs, 8, sub, il, hev, false);
    }
    if (my) { edge(Y, yo, ys, 1, 16, mb, il, hev, true); edge(U, co, cs, 1, 8, mb, il, hev, true); edge(W, co, cs, 1, 8, mb, il, hev, true); }
    if (inner) {
      for (let i = 4; i < 16; i += 4) edge(Y, yo + i * ys, ys, 1, 16, sub, il, hev, false);
      edge(U, co + 4 * cs, cs, 1, 8, sub, il, hev, false); edge(W, co + 4 * cs, cs, 1, 8, sub, il, hev, false);
    }
  }

  return toRgb(Y, ys, U, W, cs, w, h);

  /* the sixteen DC values of the luma blocks, coded as one block of their own */
  function iwht() {
    const o = 384, t = new Int32Array(16);
    for (let i = 0; i < 4; i++) {
      const a = C[o + i] + C[o + 12 + i], b1 = C[o + 4 + i] + C[o + 8 + i];
      const c = C[o + 4 + i] - C[o + 8 + i], e = C[o + i] - C[o + 12 + i];
      t[i] = a + b1; t[4 + i] = c + e; t[8 + i] = a - b1; t[12 + i] = e - c;
    }
    for (let i = 0; i < 4; i++) {
      const j = i * 4, a = t[j] + t[j + 3], b1 = t[j + 1] + t[j + 2], c = t[j + 1] - t[j + 2], e = t[j] - t[j + 3];
      C[j * 16] = (a + b1 + 3) >> 3; C[(j + 1) * 16] = (c + e + 3) >> 3;
      C[(j + 2) * 16] = (a - b1 + 3) >> 3; C[(j + 3) * 16] = (e - c + 3) >> 3;
    }
  }

  function idct(P, st, o, c) {
    const t = TMP;
    let some = 0;
    for (let i = 0; i < 16; i++) some |= C[c + i];
    if (!some) return;
    for (let i = 0; i < 4; i++) {
      const i0 = C[c + i], i4 = C[c + 4 + i], i8 = C[c + 8 + i], i12 = C[c + 12 + i];
      const a = i0 + i8, b1 = i0 - i8;
      const c1 = ((i4 * 35468) >> 16) - (i12 + ((i12 * 20091) >> 16));
      const d1 = i4 + ((i4 * 20091) >> 16) + ((i12 * 35468) >> 16);
      t[i] = a + d1; t[12 + i] = a - d1; t[4 + i] = b1 + c1; t[8 + i] = b1 - c1;
    }
    for (let y = 0; y < 4; y++) {
      const i0 = t[y * 4], i1 = t[y * 4 + 1], i2 = t[y * 4 + 2], i3 = t[y * 4 + 3], q0 = o + y * st;
      const a = i0 + i2, b1 = i0 - i2;
      const c1 = ((i1 * 35468) >> 16) - (i3 + ((i3 * 20091) >> 16));
      const d1 = i1 + ((i1 * 20091) >> 16) + ((i3 * 35468) >> 16);
      P[q0] = clip8(P[q0] + ((a + d1 + 4) >> 3)); P[q0 + 3] = clip8(P[q0 + 3] + ((a - d1 + 4) >> 3));
      P[q0 + 1] = clip8(P[q0 + 1] + ((b1 + c1 + 4) >> 3)); P[q0 + 2] = clip8(P[q0 + 2] + ((b1 - c1 + 4) >> 3));
    }
  }
}
const TMP = new Int32Array(16);

function predict(P, st, o, n, mode, mx, my) {
  if (mode === DC) {
    let sum = 0, k = 0;
    if (my) { for (let i = 0; i < n; i++) sum += P[o - st + i]; k += n; }
    if (mx) { for (let i = 0; i < n; i++) sum += P[o - 1 + i * st]; k += n; }
    const v = k ? ((sum + (k >> 1)) / k) | 0 : 128;
    for (let y = 0; y < n; y++) P.fill(v, o + y * st, o + y * st + n);
  } else if (mode === V) {
    for (let y = 0; y < n; y++) P.copyWithin(o + y * st, o - st, o - st + n);
  } else if (mode === H) {
    for (let y = 0; y < n; y++) P.fill(P[o - 1 + y * st], o + y * st, o + y * st + n);
  } else {
    const c = corner(P, st, o);
    for (let y = 0; y < n; y++) {
      const l = P[o - 1 + y * st] - c;
      for (let x = 0; x < n; x++) P[o + y * st + x] = clip8(P[o - st + x] + l);
    }
  }
}
/* the pixel up and to the left, which the frame around the plane already holds */
const corner = (P, st, o) => P[o - st - 1];

const E = new Int32Array(13);
function pred4(P, st, o, m, tr) {
  const up = o - st;
  for (let i = 0; i < 4; i++) { E[3 - i] = P[o - 1 + i * st]; E[5 + i] = P[up + i]; E[9 + i] = tr ? tr[i] : P[up + 4 + i]; }
  E[4] = P[up - 1];
  const a3 = i => (E[i - 1] + 2 * E[i] + E[i + 1] + 2) >> 2, a2 = i => (E[i] + E[i + 1] + 1) >> 1;
  const set = (r, c, v) => { P[o + r * st + c] = v; };
  switch (m) {
    case bDC: {
      let v = 4;
      for (let i = 0; i < 4; i++) v += E[i] + E[5 + i];
      for (let y = 0; y < 4; y++) P.fill(v >> 3, o + y * st, o + y * st + 4);
      break;
    }
    case bTM: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) set(y, x, clip8(E[3 - y] + E[5 + x] - E[4])); break;
    case bVE: for (let x = 0; x < 4; x++) { const v = a3(5 + x); for (let y = 0; y < 4; y++) set(y, x, v); } break;
    case bHE: for (let y = 0; y < 4; y++) { const v = y < 3 ? a3(3 - y) : (E[1] + 3 * E[0] + 2) >> 2; P.fill(v, o + y * st, o + y * st + 4); } break;
    case bLD: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) set(y, x, x + y < 6 ? a3(6 + x + y) : (E[11] + 3 * E[12] + 2) >> 2); break;
    case bRD: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) set(y, x, a3(4 - y + x)); break;
    case bVR:
      set(3, 0, a3(2)); set(2, 0, a3(3));
      for (let i = 0; i < 4; i++) { const v = a3(4 + i); set(1, i, v); if (i < 3) set(3, i + 1, v); }
      for (let i = 0; i < 4; i++) { const v = a2(4 + i); set(0, i, v); if (i < 3) set(2, i + 1, v); }
      break;
    case bVL: {
      const A = 5;
      set(0, 0, a2(A)); set(1, 0, a3(A + 1));
      let v = a2(A + 1); set(2, 0, v); set(0, 1, v);
      v = a3(A + 2); set(1, 1, v); set(3, 0, v);
      v = a2(A + 2); set(2, 1, v); set(0, 2, v);
      v = a3(A + 3); set(3, 1, v); set(1, 2, v);
      v = a2(A + 3); set(2, 2, v); set(0, 3, v);
      v = a3(A + 4); set(3, 2, v); set(1, 3, v);
      set(2, 3, a3(A + 5)); set(3, 3, a3(A + 6));
      break;
    }
    case bHD: {
      set(3, 0, a2(0)); set(3, 1, a3(1));
      let v = a2(1); set(2, 0, v); set(3, 2, v);
      v = a3(2); set(2, 1, v); set(3, 3, v);
      v = a2(2); set(2, 2, v); set(1, 0, v);
      v = a3(3); set(2, 3, v); set(1, 1, v);
      v = a2(3); set(1, 2, v); set(0, 0, v);
      v = a3(4); set(1, 3, v); set(0, 1, v);
      set(0, 2, a3(5)); set(0, 3, a3(6));
      break;
    }
    default: {                                          // bHU, from the left column downwards
      const L0 = E[3], L1 = E[2], L2 = E[1], L3 = E[0];
      const row = [(L0 + L1 + 1) >> 1, (L0 + 2 * L1 + L2 + 2) >> 2, (L1 + L2 + 1) >> 1, (L1 + 2 * L2 + L3 + 2) >> 2,
        (L2 + L3 + 1) >> 1, (L2 + 3 * L3 + 2) >> 2, L3, L3, L3, L3];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) set(y, x, row[y * 2 + x]);
    }
  }
}

/* ---- the loop filter */
const s8 = v => (v < -128 ? -128 : v > 127 ? 127 : v);
const abs = v => (v < 0 ? -v : v);

function edgeSimple(P, o, a, along, n, lim) {
  for (let i = 0; i < n; i++, o += along) {
    const p1 = P[o - 2 * a], p0 = P[o - a], q0 = P[o], q1 = P[o + a];
    if (abs(p0 - q0) * 2 + (abs(p1 - q1) >> 1) > lim) continue;
    common(P, o, a, p1, p0, q0, q1, true);
  }
}
function common(P, o, a, p1, p0, q0, q1, outer) {
  const v = s8((outer ? s8(p1 - q1) : 0) + 3 * (q0 - p0));
  const f = s8(v + 4) >> 3, g = s8(v + 3) >> 3;
  P[o] = clip8(q0 - f); P[o - a] = clip8(p0 + g);
  return f;
}
function edge(P, o, a, along, n, lim, il, hevT, mb) {
  for (let i = 0; i < n; i++, o += along) {
    const p3 = P[o - 4 * a], p2 = P[o - 3 * a], p1 = P[o - 2 * a], p0 = P[o - a];
    const q0 = P[o], q1 = P[o + a], q2 = P[o + 2 * a], q3 = P[o + 3 * a];
    if (abs(p0 - q0) * 2 + (abs(p1 - q1) >> 1) > lim) continue;
    if (abs(p3 - p2) > il || abs(p2 - p1) > il || abs(p1 - p0) > il
      || abs(q1 - q0) > il || abs(q2 - q1) > il || abs(q3 - q2) > il) continue;
    const hev = abs(p1 - p0) > hevT || abs(q1 - q0) > hevT;
    if (hev) { common(P, o, a, p1, p0, q0, q1, true); continue; }
    if (mb) {
      const v = s8(s8(p1 - q1) + 3 * (q0 - p0));
      let f = (27 * v + 63) >> 7; P[o] = clip8(q0 - f); P[o - a] = clip8(p0 + f);
      f = (18 * v + 63) >> 7; P[o + a] = clip8(q1 - f); P[o - 2 * a] = clip8(p1 + f);
      f = (9 * v + 63) >> 7; P[o + 2 * a] = clip8(q2 - f); P[o - 3 * a] = clip8(p2 + f);
    } else {
      const f = (common(P, o, a, p1, p0, q0, q1, false) + 1) >> 1;
      P[o + a] = clip8(q1 - f); P[o - 2 * a] = clip8(p1 + f);
    }
  }
}

/* YUV to RGB, the half-size colour planes smoothed between their samples (3:1
   towards the nearer one, both ways) as the reference decoder does */
function toRgb(Y, ys, U, W, cs, w, h) {
  const rgba = new Uint8Array(w * h * 4);
  const cw = (w + 1) >> 1, ch = (h + 1) >> 1;
  for (let y = 0; y < h; y++) {
    const cy = y >> 1, ny = Math.min(ch - 1, Math.max(0, cy + (y & 1 ? 1 : -1)));
    const r0 = (cy + 1) * cs + 1, r1 = (ny + 1) * cs + 1, yo = (y + 1) * ys + 1;
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      const cx = x >> 1, nx = Math.min(cw - 1, Math.max(0, cx + (x & 1 ? 1 : -1)));
      const u = (9 * U[r0 + cx] + 3 * U[r0 + nx] + 3 * U[r1 + cx] + U[r1 + nx] + 8) >> 4;
      const v = (9 * W[r0 + cx] + 3 * W[r0 + nx] + 3 * W[r1 + cx] + W[r1 + nx] + 8) >> 4;
      const l = (Y[yo + x] * 19077) >> 8;
      rgba[o] = clip8((l + ((v * 26149) >> 8) - 14234) >> 6);
      rgba[o + 1] = clip8((l - ((u * 6419) >> 8) - ((v * 13320) >> 8) + 8708) >> 6);
      rgba[o + 2] = clip8((l + ((u * 33050) >> 8) - 17685) >> 6);
      rgba[o + 3] = 255;
    }
  }
  return { w, h, rgba };
}

/* the alpha plane beside a lossy picture */
function putAlpha(img, a) {
  const { w, h, rgba } = img, how = a[0] & 3, filter = (a[0] >> 2) & 3;
  let plane;
  if (how === 0) plane = a.subarray(1);
  else {
    const px = argbImage(new Bits(a.subarray(1)), w, h, true);
    plane = new Uint8Array(w * h);
    for (let i = 0; i < plane.length; i++) plane[i] = (px[i] >>> 8) & 255;
  }
  if (plane.length < w * h) return;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = x ? out[i - 1] : 0, t = y ? out[i - w] : 0, tl = x && y ? out[i - w - 1] : 0;
    const p = !x && !y ? 0
      : filter === 0 ? 0
      : filter === 1 ? (x ? l : t)
      : filter === 2 ? (y ? t : l)
      : !y ? l : !x ? t : clip8(l + t - tl);
    out[i] = plane[i] + p;
    rgba[i * 4 + 3] = out[i];
  }
}

/* ========================================================= VP8L: lossless */

class Bits {
  constructor(b) { this.b = b; this.p = 0; this.v = 0; this.n = 0; this.over = 0; }
  read(k) {
    let r = 0, got = 0;
    while (got < k) {
      if (!this.n) {
        if (this.p < this.b.length) this.v = this.b[this.p++];
        else { this.v = 0; if (++this.over > 64) throw new Error('webp: cut short'); }
        this.n = 8;
      }
      const t = Math.min(k - got, this.n);
      r |= (this.v & ((1 << t) - 1)) << got;
      this.v >>= t; this.n -= t; got += t;
    }
    return r >>> 0;
  }
}

/* canonical prefix codes, read a bit at a time from per-length counts */
function codeOf(lengths) {
  const count = new Uint16Array(16);
  let used = 0, last = 0;
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) { count[lengths[i]]++; used++; last = i; }
  if (used <= 1) return { one: last };
  const next = new Uint16Array(16), syms = new Uint16Array(used);
  for (let i = 1; i < 16; i++) next[i] = next[i - 1] + count[i - 1];
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) syms[next[lengths[i]]++] = i;
  return { count, syms };
}
function sym(r, c) {
  if (c.one != null) return c.one;
  let code = 0, first = 0, index = 0;
  for (let len = 1; len < 16; len++) {
    code |= r.read(1);
    const n = c.count[len];
    if (code - first < n) return c.syms[index + code - first];
    index += n; first = (first + n) << 1; code <<= 1;
  }
  throw new Error('webp: bad code');
}
const LEN_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
function readCode(r, size) {
  const L = new Uint8Array(size);
  if (r.read(1)) {
    const two = r.read(1), a = r.read(r.read(1) ? 8 : 1);
    if (a < size) L[a] = 1;
    if (two) { const b = r.read(8); if (b < size) L[b] = 1; }
    return codeOf(L);
  }
  const cl = new Uint8Array(19), n = 4 + r.read(4);
  for (let i = 0; i < n; i++) cl[LEN_ORDER[i]] = r.read(3);
  const c = codeOf(cl);
  let left = r.read(1) ? 2 + r.read(2 + 2 * r.read(3)) : size, prev = 8;
  for (let i = 0; i < size && left > 0; left--) {
    const s = sym(r, c);
    if (s < 16) { L[i++] = s; if (s) prev = s; continue; }
    const v = s === 16 ? prev : 0;
    let k = s === 16 ? 3 + r.read(2) : s === 17 ? 3 + r.read(3) : 11 + r.read(7);
    while (k-- && i < size) L[i++] = v;
  }
  return codeOf(L);
}
const extra = (r, s) => { if (s < 4) return s + 1; const e = (s - 2) >> 1; return ((2 + (s & 1)) << e) + r.read(e) + 1; };

/* one image stream: the picture itself, or one of the small ones that steer it */
function stream(r, w, h, main) {
  const cacheBits = r.read(1) ? r.read(4) : 0;
  let groups = 1, bits = 0, meta = null, mw = 0;
  if (main && r.read(1)) {
    bits = r.read(3) + 2; mw = (w + (1 << bits) - 1) >> bits;
    meta = stream(r, mw, (h + (1 << bits) - 1) >> bits, false);
    for (let i = 0; i < meta.length; i++) { meta[i] = (meta[i] >>> 8) & 0xffff; if (meta[i] >= groups) groups = meta[i] + 1; }
  }
  const sizes = [280 + (cacheBits ? 1 << cacheBits : 0), 256, 256, 256, 40];
  const G = [];
  for (let i = 0; i < groups; i++) G.push(sizes.map(n => readCode(r, n)));
  const out = new Uint32Array(w * h), cache = cacheBits ? new Uint32Array(1 << cacheBits) : null;
  const keep = v => { cache[Math.imul(0x1e35a7bd, v) >>> (32 - cacheBits)] = v; };
  for (let i = 0; i < out.length;) {
    const x = i % w, y = (i / w) | 0;
    const g = G[meta ? meta[(y >> bits) * mw + (x >> bits)] : 0];
    const s = sym(r, g[0]);
    if (s < 256) {
      const red = sym(r, g[1]), blue = sym(r, g[2]), al = sym(r, g[3]);
      const v = ((al << 24) | (red << 16) | (s << 8) | blue) >>> 0;
      out[i++] = v; if (cache) keep(v);
    } else if (s < 280) {
      let len = extra(r, s - 256);
      const code = extra(r, sym(r, g[4]));
      const dist = code > 120 ? code - 120 : Math.max(1, LZ_DIST[code * 2 - 2] + LZ_DIST[code * 2 - 1] * w);
      if (dist > i) throw new Error('webp: bad distance');
      while (len-- && i < out.length) { const v = out[i - dist]; out[i++] = v; if (cache) keep(v); }
    } else {
      const v = cache ? cache[s - 280] : 0;
      out[i++] = v; if (cache) keep(v);
    }
  }
  return out;
}

const addPx = (a, b) => ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0) & 0xff00ff00)
  | (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff)) >>> 0;
const avg = (a, b) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0;
const each = f => (a, b, c) => ((f(a >>> 24, b >>> 24, c >>> 24) << 24) | (f((a >>> 16) & 255, (b >>> 16) & 255, (c >>> 16) & 255) << 16)
  | (f((a >>> 8) & 255, (b >>> 8) & 255, (c >>> 8) & 255) << 8) | f(a & 255, b & 255, c & 255)) >>> 0;
const addSubFull = each((a, b, c) => clip8(a + b - c));
const addSubHalf = each((a, b) => clip8(a + (((a - b) / 2) | 0)));
function select(L, T, C) {
  let pl = 0, pt = 0;
  for (let s = 0; s < 32; s += 8) {
    const l = (L >>> s) & 255, t = (T >>> s) & 255, c = (C >>> s) & 255;
    pl += abs(t - c); pt += abs(l - c);
  }
  return pl < pt ? L : T;
}

function argbImage(r, w0, h, bare) {
  const steps = [];
  let w = w0;
  while (r.read(1)) {
    const kind = r.read(2);
    if (steps.some(s => s.kind === kind)) throw new Error('webp: transform twice');
    if (kind < 2) {
      const bits = r.read(3) + 2;
      steps.push({ kind, bits, w, tw: (w + (1 << bits) - 1) >> bits, d: stream(r, (w + (1 << bits) - 1) >> bits, (h + (1 << bits) - 1) >> bits, false) });
    } else if (kind === 2) steps.push({ kind, w });
    else {
      const n = r.read(8) + 1, d = stream(r, n, 1, false);
      for (let i = 1; i < n; i++) d[i] = addPx(d[i], d[i - 1]);
      const bits = n <= 2 ? 3 : n <= 4 ? 2 : n <= 16 ? 1 : 0;
      steps.push({ kind, w, bits, d });
      w = (w + (1 << bits) - 1) >> bits;
    }
  }
  let px = stream(r, w, h, true);
  for (const s of steps.reverse()) {
    const W0 = s.w;
    if (s.kind === 2) {
      for (let i = 0; i < px.length; i++) { const g = (px[i] >>> 8) & 255; px[i] = addPx(px[i], ((g << 16) | g) >>> 0) & 0xffffffff; px[i] = px[i] >>> 0; }
    } else if (s.kind === 1) {
      const t = v => (v << 24) >> 24;
      for (let y = 0; y < h; y++) for (let x = 0; x < W0; x++) {
        const c = s.d[(y >> s.bits) * s.tw + (x >> s.bits)], i = y * W0 + x, v = px[i];
        const g = t((v >>> 8) & 255);
        const red = (((v >>> 16) & 255) + ((t(c & 255) * g) >> 5)) & 255;
        const blue = ((v & 255) + ((t((c >>> 8) & 255) * g) >> 5) + ((t((c >>> 16) & 255) * t(red)) >> 5)) & 255;
        px[i] = ((v & 0xff00ff00) | (red << 16) | blue) >>> 0;
      }
    } else if (s.kind === 0) {
      for (let y = 0; y < h; y++) for (let x = 0; x < W0; x++) {
        const i = y * W0 + x;
        let p;
        if (!x && !y) p = 0xff000000;
        else if (!y) p = px[i - 1];
        else if (!x) p = px[i - W0];
        else {
          const L = px[i - 1], T = px[i - W0], TL = px[i - W0 - 1], TR = px[i - W0 + 1];
          switch ((s.d[(y >> s.bits) * s.tw + (x >> s.bits)] >>> 8) & 15) {
            case 1: p = L; break;
            case 2: p = T; break;
            case 3: p = TR; break;
            case 4: p = TL; break;
            case 5: p = avg(avg(L, TR), T); break;
            case 6: p = avg(L, TL); break;
            case 7: p = avg(L, T); break;
            case 8: p = avg(TL, T); break;
            case 9: p = avg(T, TR); break;
            case 10: p = avg(avg(L, TL), avg(T, TR)); break;
            case 11: p = select(L, T, TL); break;
            case 12: p = addSubFull(L, T, TL); break;
            case 13: p = addSubHalf(avg(L, T), TL, 0); break;
            default: p = 0xff000000;
          }
        }
        px[i] = addPx(px[i], p >>> 0);
      }
    } else {
      const out = new Uint32Array(W0 * h), rw = (W0 + (1 << s.bits) - 1) >> s.bits;
      const per = 8 >> s.bits, mask = (1 << per) - 1, low = (1 << s.bits) - 1;
      for (let y = 0; y < h; y++) for (let x = 0; x < W0; x++) {
        const v = (px[y * rw + (x >> s.bits)] >>> 8) & 255;
        const k = s.bits ? (v >> ((x & low) * per)) & mask : v;
        out[y * W0 + x] = k < s.d.length ? s.d[k] : 0;
      }
      px = out;
    }
  }
  return px;
}

function vp8l(b) {
  if (b[0] !== 0x2f) throw new Error('webp: bad lossless header');
  const r = new Bits(b.subarray(1));
  const w = r.read(14) + 1, h = r.read(14) + 1, hasAlpha = r.read(1);
  if (r.read(3)) throw new Error('webp: version');
  if (w * h > MAX_PIXELS) throw new Error('webp: size');
  const px = argbImage(r, w, h);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0, o = 0; i < px.length; i++, o += 4) {
    const v = px[i];
    rgba[o] = (v >>> 16) & 255; rgba[o + 1] = (v >>> 8) & 255; rgba[o + 2] = v & 255; rgba[o + 3] = hasAlpha ? v >>> 24 : 255;
  }
  return { w, h, rgba };
}

/* ================================================== out again, as a PNG */

/* no larger than `max` on its long side: averaged over whole areas, with the
   colour weighted by its alpha so a transparent edge does not darken */
export function shrink(img, max) {
  const k = Math.max(img.w, img.h) / max;
  if (k <= 1) return img;
  const w = Math.max(1, Math.round(img.w / k)), h = Math.max(1, Math.round(img.h / k));
  const out = new Uint8Array(w * h * 4), s = img.rgba;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * img.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * img.h / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * img.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * img.w / w));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        const o = (j * img.w + i) * 4, al = s[o + 3];
        r += s[o] * al; g += s[o + 1] * al; b += s[o + 2] * al; a += al; n++;
      }
      const o = (y * w + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / n;
    }
  }
  return { w, h, rgba: out };
}

let CRC = null;
function crc(b) {
  if (!CRC) { CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CRC[i] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export async function encodePng({ w, h, rgba }) {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (id, data) => {
    const c = new Uint8Array(12 + data.length), v = new DataView(c.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) c[4 + i] = id.charCodeAt(i);
    c.set(data, 8);
    v.setUint32(8 + data.length, crc(c.subarray(4, 8 + data.length)));
    return c;
  };
  const head = new Uint8Array(13), hv = new DataView(head.buffer);
  hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 6;
  const all = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of all) { out.set(a, o); o += a.length; }
  return out;
}

export async function webpToPng(bytes, max = 320) {
  return encodePng(shrink(decodeWebp(bytes), max));
}
