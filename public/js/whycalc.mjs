/* ==========================================================================
   pumpbubble.fun — Charts: the arithmetic, shared by the page (public/charts.js)
   and the server (src/why.mjs, the /why pages).

   One rule runs through it: a move is the change between two closes that were
   really printed, and a day nobody measured is null. Nothing is interpolated.
   ========================================================================== */

export const DAY = 864e5;
export const toDay = t => new Date(t).toISOString().slice(0, 10);
const num = d => Math.round(Date.parse(d + 'T00:00:00Z') / DAY);

/* The feed packs a series as its first day, the gaps between bars (one base-36
   digit each) and the closes. `fix` replaces a day's move where the close is
   not comparable with the one before it: see rolls() in src/why.mjs. */
export function unpack(a) {
  const n = a.c.length, day = new Array(n), d = new Array(n), mv = new Array(n);
  let t = num(a.s);
  for (let i = 0; i < n; i++) {
    if (i) t += parseInt(a.g[i - 1], 36);
    day[i] = t; d[i] = toDay(t * DAY);
    mv[i] = i ? (a.fix && a.fix[d[i]] != null ? a.fix[d[i]] : a.pts ? a.c[i] - a.c[i - 1] : (a.c[i] / a.c[i - 1] - 1) * 100) : null;
  }
  return { ...a, day, d, mv, n };
}

/* the bars that answered news of day `d`: the first session on it, or the
   first after it when it came once New York had closed. Nothing within five
   days means nothing to show. */
export function barFor(A, d, pm) {
  const t = num(d);
  let lo = 0, hi = A.n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (A.day[m] < t + (pm ? 1 : 0)) lo = m + 1; else hi = m; }
  return lo < A.n && A.day[lo] - t <= 5 ? lo : -1;
}

/* the change over bars i..j, from the close before i; days are chained, so a
   day that carries its own `fix` counts as what it really was */
export function span(A, i, j) {
  if (i < 1 || j < i || j >= A.n) return null;
  if (A.pts) return A.c[j] - A.c[i - 1];
  let k = 1;
  for (let x = i; x <= j; x++) { if (A.mv[x] == null) return null; k *= 1 + A.mv[x] / 100; }
  return (k - 1) * 100;
}

/* what one asset did about one event: the day, and a week from it (null until
   a week has passed) */
export function react(A, e) {
  const i = barFor(A, e.d, e.pm);
  if (i < 0) return null;
  let j = i;
  while (j + 1 < A.n && A.day[j + 1] <= A.day[i] + 7) j++;
  return { i, d: A.d[i], mv: A.mv[i], week: A.day[A.n - 1] >= A.day[i] + 7 ? span(A, i, j) : null, now: !!A.live && i === A.n - 1 };
}

/* which events each bar answered, for the assets they are drawn on */
export function byBar(A, events) {
  const m = new Map();
  for (const e of events) {
    if (!e.a.includes(A.id)) continue;
    const i = barFor(A, e.d, e.pm);
    if (i < 0) continue;
    if (!m.has(i)) m.set(i, []);
    m.get(i).push(e);
  }
  for (const l of m.values()) l.sort((a, b) => b.imp - a.imp);
  return m;
}

/* the largest daily moves since bar `from`, each with what is on record: the
   events of that day, and — when none of them is a big one — the big ones of
   the day before (`prev`). Neither means nothing on record, and is said so. */
export function onDay(A, at, i) {
  const ev = at.get(i) || [];
  const prev = ev.some(e => e.imp >= 3) || !(i > 0) || A.day[i] - A.day[i - 1] > 3 ? [] : (at.get(i - 1) || []).filter(e => e.imp >= 3);
  return { ev, prev };
}
export function biggest(A, events, from = 1, n = 12) {
  const at = byBar(A, events), out = [];
  for (let i = Math.max(1, from); i < A.n; i++) if (A.mv[i] != null && !(A.live && i === A.n - 1)) out.push(i);
  out.sort((x, y) => Math.abs(A.mv[y]) - Math.abs(A.mv[x]));
  return out.slice(0, n).map(i => ({ i, d: A.d[i], mv: A.mv[i], ...onDay(A, at, i) }));
}

export function median(l) {
  if (!l.length) return null;
  const a = [...l].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
/* The usual size of a day (up or down) when something regular came out, against
   a day when none of it did. Two years, and at least eight of each. Releases
   come out on weekdays, and a coin's weekend is quiet: against every other day,
   Bitcoin's news days looked bigger than they are (1.15% against 1.31%). */
export function usual(A, events, kinds, years = 2) {
  if (A.n < 60) return null;
  const from = A.day[A.n - 1] - Math.round(365.25 * years), seen = new Set(), out = [];
  for (const [key, label, test] of kinds) {
    const idx = new Set();
    for (const e of events) if (test(e)) { const i = barFor(A, e.d, e.pm); if (i > 0 && A.day[i] >= from && A.mv[i] != null) idx.add(i); }
    idx.forEach(i => seen.add(i));
    if (idx.size >= 8) out.push({ key, label, n: idx.size, v: median([...idx].map(i => Math.abs(A.mv[i]))) });
  }
  const rest = [];
  for (let i = 1; i < A.n; i++) if (A.day[i] >= from && !seen.has(i) && A.mv[i] != null && new Date(A.day[i] * DAY).getUTCDay() % 6) rest.push(Math.abs(A.mv[i]));
  return out.length ? { rows: out, other: median(rest), days: rest.length } : null;
}
