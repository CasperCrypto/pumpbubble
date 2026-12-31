/* ==========================================================================
   pumpbubble.fun — first-party traffic counting

   Why not Plausible, GA, or Cloudflare's own beacon: the CSP on this site is
   `script-src 'self'` and `connect-src 'self'`, so every one of them would be
   blocked by the browser. Allowing them means punching a hole in the policy
   that also protects a page displaying a payment address — a poor trade for a
   pageview counter.

   Counting in the worker instead costs nothing, cannot be blocked by an ad
   blocker, needs no cookie banner, and is measured where the request actually
   arrives rather than where a script managed to run.

   It is also a sales tool. outbid.lol publishes "1,148,120 visitors since
   launch" on its own board, and that number is doing work: nobody bids for
   attention without evidence the attention exists. So this is built to be shown
   publicly, not just read in a dashboard.

   Privacy: no cookies, no fingerprinting, no third party. The visitor hash is
   SHA-256 over IP + day + a rotating salt, truncated — enough to count the same
   person once a day, useless for identifying them, and the raw IP is never
   written anywhere.
   ========================================================================== */

const DAY = () => new Date().toISOString().slice(0, 10);

/* Per-isolate accumulator. Cloudflare runs many isolates, so these are partial
   counts that get merged into KV on flush — additive for views, set-union for
   visitors, which is why both stay correct across isolates. */
let buf = null;
const fresh = () => ({ day: DAY(), views: 0, paths: {}, refs: {}, tabs: {}, seen: new Set() });
const bufFor = () => {
  if (!buf || buf.day !== DAY()) buf = fresh();
  return buf;
};

let lastFlush = 0;
const FLUSH_EVERY = 3 * 60 * 1000;
/* A day's visitor set is stored whole. Past this it stops being worth the
   bytes, and the count is reported as a floor rather than silently wrong. */
const MAX_SEEN = 50_000;

const enc = new TextEncoder();
async function visitorHash(ip, salt) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(ip + '|' + DAY() + '|' + salt));
  /* 6 bytes is ~281 trillion buckets: collisions are irrelevant at any traffic
     level this site will see, and it keeps the stored set small. */
  return [...new Uint8Array(d).slice(0, 6)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* Only real page reads are counted. API polls would swamp the number — the map
   refetches every 15 seconds — and an inflated figure shown to a bidder is a
   lie that costs more than it gains.

   The map itself is a static file and never reaches the Worker, so until
   2026-12-29 its visitors were not counted at all: the board told bidders "12
   page views today" about a site with hundreds. The page now says it was opened
   on its first request of the ad rail (`/api/ads?open=1`), which it makes
   anyway, with the host it came from; `map` in the total is the day that began,
   and nothing is averaged over days before it. */
const COUNTED = /^\/(|market|board|partners|affiliate\.html)$/;

export function shouldCount(path, method) {
  return method === 'GET' && COUNTED.test(path.replace(/\/+$/, '') || '/');
}

export async function record(req, path, salt, from = null) {
  const b = bufFor();
  b.views++;
  const key = (path.replace(/\/+$/, '') || '/');
  b.paths[key] = (b.paths[key] || 0) + 1;

  /* Referrer host only. The full URL can carry search terms and personal
     query strings, and the host is all that answers "where is traffic from". */
  const ref = from === null ? req.headers.get('referer') || '' : from ? 'https://' + from : '';
  if (ref) {
    try {
      const h = new URL(ref).host.replace(/^www\./, '');
      if (h && !/pumpbubble\.fun$/.test(h)) b.refs[h] = (b.refs[h] || 0) + 1;
    } catch { /* malformed referer: ignore */ }
  }

  const ip = req.headers.get('cf-connecting-ip') || '';
  if (ip && b.seen.size < MAX_SEEN) {
    try { b.seen.add(await visitorHash(ip, salt)); } catch { /* counting is best-effort */ }
  }
}

/* Which tabs people chose on a visit (2026-12-31): the page says it once, as it
   is left (`/api/seen?t=perps,charts`). The first tab a visit lands on is not in
   it, or every count would only say what the default is. */
export function recordTabs(list) {
  const b = bufFor();
  const t = [...new Set(String(list || '').split(','))].filter(x => /^[a-z]{2,12}$/.test(x)).slice(0, 30);
  for (const x of t) if (b.tabs[x] || Object.keys(b.tabs).length < 60) b.tabs[x] = (b.tabs[x] || 0) + 1;
  return t.length;
}

const something = b => !!b && (b.views > 0 || Object.keys(b.tabs).length > 0);
export function dueForFlush() {
  return Date.now() - lastFlush > FLUSH_EVERY && something(buf);
}

/* Views add; visitors union, which is what makes the daily number right rather
   than multiplied by however many isolates served the traffic. */
export function mergeStats(prev, total, add, max = MAX_SEEN) {
  const p = prev || { views: 0, paths: {}, refs: {}, seen: [] };
  const seen = new Set(p.seen || []);
  for (const h of add.seen || []) if (seen.size < max) seen.add(String(h));
  const day = { day: add.day, views: (p.views || 0) + add.views, paths: { ...p.paths }, refs: { ...p.refs }, tabs: { ...p.tabs }, seen: [...seen] };
  for (const [k, v] of Object.entries(add.paths || {})) day.paths[k] = (day.paths[k] || 0) + v;
  for (const [k, v] of Object.entries(add.refs || {})) if (day.refs[k] || Object.keys(day.refs).length < 200) day.refs[k] = (day.refs[k] || 0) + v;
  for (const [k, v] of Object.entries(add.tabs || {})) if (day.tabs[k] || Object.keys(day.tabs).length < 60) day.tabs[k] = (day.tabs[k] || 0) + v;
  /* A running total, so "since launch" survives the daily records expiring. */
  const t = { ...(total || { views: 0, since: add.day }) };
  t.views = (t.views || 0) + add.views;
  t.since = t.since || add.day;
  if (!t.map && (add.paths || {})['/']) t.map = add.day;
  return { day, total: t };
}

/* This isolate's partial counts, into the shared record. */
export async function flush(store) {
  const b = buf;
  if (!something(b)) return null;
  buf = fresh();
  lastFlush = Date.now();
  const dayKey = 'stats:' + b.day, add = { day: b.day, views: b.views, paths: b.paths, refs: b.refs, tabs: b.tabs, seen: [...b.seen] };
  try {
    if (store.count) return await store.count(dayKey, add, MAX_SEEN);
    const next = mergeStats(await store.get(dayKey), await store.get('stats:total'), add);
    await store.put(dayKey, next.day, { ttlSec: 100 * 24 * 3600 });
    await store.put('stats:total', next.total);
    return next.day;
  } catch {
    return null;   // losing a counter is never worth failing a request over
  }
}

/* What the public endpoint and the pages show. */
export async function summary(store, days = 7) {
  const today = DAY();
  const out = { today: { views: 0, visitors: 0 }, days: [], top: [], refs: [], tabs: [], total: 0, since: today, map: '', perDay: null };

  try {
    const dayOf = i => new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    if (store.getMany) await store.getMany(['stats:total', ...Array.from({ length: days }, (_, i) => 'stats:' + dayOf(i))]).catch(() => null);
    const total = await store.get('stats:total');
    if (total) { out.total = total.views || 0; out.since = total.since || today; out.map = total.map || ''; }

    const refs = {}, tabs = {};
    for (let i = 0; i < days; i++) {
      const d = dayOf(i);
      const rec = await store.get('stats:' + d);
      const views = rec?.views || 0;
      const visitors = (rec?.seen || []).length;
      out.days.unshift({ day: d, views, visitors });
      if (i === 0) {
        out.today = { views, visitors };
        out.top = Object.entries(rec?.paths || {})
          .sort((a, b) => b[1] - a[1]).slice(0, 8)
          .map(([path, n]) => ({ path, views: n }));
      }
      for (const [h, n] of Object.entries(rec?.refs || {})) refs[h] = (refs[h] || 0) + n;
      for (const [t, n] of Object.entries(rec?.tabs || {})) tabs[t] = (tabs[t] || 0) + n;
    }
    out.tabs = Object.entries(tabs).sort((a, b) => b[1] - a[1]).map(([tab, n]) => ({ tab, n }));
    out.refs = Object.entries(refs).sort((a, b) => b[1] - a[1]).slice(0, 12)
      .map(([host, n]) => ({ host, views: n }));
    /* visitors a day, over whole days counted in full: the figure a buyer is shown */
    const full = out.days.filter(d => out.map && d.day > out.map && d.day < today);
    if (full.length) out.perDay = Math.round(full.reduce((a, d) => a + d.visitors, 0) / full.length);
  } catch { /* an empty summary is better than an error page */ }

  /* Fold in this isolate's unflushed counts. Without this the totals include
     live traffic while the per-page and referrer breakdowns do not, so for the
     first few minutes after a flush the page split contradicts the total. */
  if (buf && buf.day === today) {
    out.today.views += buf.views;
    out.total += buf.views;

    const paths = Object.fromEntries(out.top.map(p => [p.path, p.views]));
    for (const [k, v] of Object.entries(buf.paths)) paths[k] = (paths[k] || 0) + v;
    out.top = Object.entries(paths).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([path, views]) => ({ path, views }));

    const refs = Object.fromEntries(out.refs.map(r => [r.host, r.views]));
    for (const [k, v] of Object.entries(buf.refs)) refs[k] = (refs[k] || 0) + v;
    out.refs = Object.entries(refs).sort((a, b) => b[1] - a[1]).slice(0, 12)
      .map(([host, views]) => ({ host, views }));
  }
  return out;
}
