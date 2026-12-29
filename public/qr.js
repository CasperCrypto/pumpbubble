/* A QR code as an SVG path, for one job: a Solana Pay link on a computer
   screen, scanned by the wallet on a phone. Loaded the first time an order is
   shown on a desktop. Byte mode, error correction M, versions 1–20 (up to 666
   bytes; a pay link is about 230). No library: the project has none.
   Checked against an independent reader, see scripts/qr.test.mjs. */
(function (root) {
  'use strict';
  const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
  const raw = v => { let n = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; } return n; };
  const room = v => (raw(v) >> 3) - ECC[v] * BLOCKS[v];
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
  function divisor(n) { const r = new Array(n).fill(0); r[n - 1] = 1; let root = 1; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { r[j] = mul(r[j], root); if (j + 1 < n) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; }
  function remainder(data, div) { const r = div.map(() => 0); for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); } return r; }

  function codewords(bytes, v) {
    const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }, cap = room(v) * 8;
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
    put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);
    for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    const nb = BLOCKS[v], el = ECC[v], total = raw(v) >> 3, short = nb - total % nb, len = Math.floor(total / nb), div = divisor(el), blocks = [];
    for (let i = 0, k = 0; i < nb; i++) { const d = data.slice(k, k + len - el + (i < short ? 0 : 1)); k += d.length; const e = remainder(d, div); if (i < short) d.push(0); blocks.push(d.concat(e)); }
    const out = []; for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== len - el || j >= short) out.push(b[i]); });
    return out;
  }

  /* the grid: true is a dark square */
  function matrix(text) {
    const bytes = new TextEncoder().encode(String(text));
    let v = 1; while (v <= 20 && bytes.length + (v < 10 ? 2 : 3) > room(v)) v++;
    if (v > 20) throw new Error('too long for a code');
    const n = v * 4 + 17, m = [], f = []; for (let i = 0; i < n; i++) { m.push(new Array(n).fill(false)); f.push(new Array(n).fill(false)); }
    const set = (x, y, d) => { m[y][x] = d; f[y][x] = true; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4); }
    const al = []; if (v > 1) { const c = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + c * 3 + 5) / (c * 4 - 4)) * 2; al.push(6); for (let p = n - 7; al.length < c; p -= step) al.splice(1, 0, p); }
    al.forEach((ax, i) => al.forEach((ay, j) => { const e = al.length - 1; if ((i === 0 && j === 0) || (i === 0 && j === e) || (i === e && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
    const format = mask => { let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = ((mask << 10) | r) ^ 0x5412, bit = i => ((b >>> i) & 1) !== 0;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i)); set(8, n - 8, true); };
    format(0);
    if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i++) { const d = ((b >>> i) & 1) !== 0, a = n - 11 + i % 3, c = Math.floor(i / 3); set(a, c, d); set(c, a, d); } }
    const cw = codewords(bytes, v); let k = 0;
    for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert; if (!f[y][x] && k < cw.length * 8) { m[y][x] = ((cw[k >>> 3] >>> (7 - (k & 7))) & 1) !== 0; k++; } } }
    const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
    const flip = i => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!f[y][x] && MASK[i](x, y) === 0) m[y][x] = !m[y][x]; };
    /* the standard's own penalty, short of the finder-lookalike rule: enough to avoid a hard-to-read mask */
    const cost = () => { let c = 0, dark = 0; const line = g => { for (let a = 0; a < n; a++) { let run = 1; for (let b = 1; b < n; b++) { if (g(a, b) === g(a, b - 1)) { run++; if (run === 5) c += 3; else if (run > 5) c++; } else run = 1; } } }; line((a, b) => m[a][b]); line((a, b) => m[b][a]);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y][x]) dark++; if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) c += 3; } return c + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10; };
    let best = 0, low = Infinity; for (let i = 0; i < 8; i++) { flip(i); format(i); const c = cost(); if (c < low) { low = c; best = i; } flip(i); }
    flip(best); format(best);
    return m;
  }

  /* one path, a row's dark runs at a time; the quiet zone is part of the picture */
  function svg(text, label) {
    const m = matrix(text), n = m.length, q = 3; let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) { let w = 1; while (x + w < n && m[y][x + w]) w++; d += 'M' + (x + q) + ' ' + (y + q) + 'h' + w + 'v1h-' + w + 'z'; x += w; }
    return '<svg viewBox="0 0 ' + (n + q * 2) + ' ' + (n + q * 2) + '" shape-rendering="crispEdges" role="img" aria-label="' + String(label || 'code').replace(/[^\w \-]/g, '') + '"><path fill="#fff" d="M0 0h' + (n + q * 2) + 'v' + (n + q * 2) + 'h-' + (n + q * 2) + 'z"/><path fill="#0a0d13" d="' + d + '"/></svg>';
  }
  root.PBQR = { matrix, svg };
})(typeof window !== 'undefined' ? window : globalThis);
