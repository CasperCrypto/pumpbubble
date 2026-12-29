/* ==========================================================================
   pumpbubble.fun — the keys that must save, kept in a Durable Object.

   The free plan allows 1,000 KV writes a day for the whole account, and the
   background jobs (feed copies, history, sweeps) spend them by the evening.
   After that every KV write fails until 00:00 UTC — and among them were the
   ones that matter: on 2026-10-16 a group's /setup answered "KV put() limit
   exceeded for the day", and the same wall stands in front of the write that
   activates a paid boost. A Durable Object's storage has its own allowance,
   100,000 rows written a day, so these keys live there instead:

     - everything the Telegram bot keeps (`tg:` — groups, tracked mints,
       subscribers, its profile), and
     - everything money buys or the operator sets by hand (boosts, pending
       orders, ads, bids, the hide list).

   Everything else stays in KV; losing a feed copy for a few hours only makes
   a cold isolate slower.

   The object is the truth for these keys once it holds one. Until a key's
   first write lands there, KV's copy is read — so nothing has to be moved by
   hand, and data written before this existed is still found. Reads are kept
   per isolate for 30 seconds (KV's own edge cache holds a read for 60, so
   this is no staler than before) and cloned, because callers push into the
   lists they read. A write that cannot reach the object throws: a save that
   silently went to KV instead would be overwritten by the object's older copy
   on the next read, which is worse than an error the caller can show.
   ========================================================================== */

export const OBJECT_KEYS = new Set(['boosts', 'pending', 'ads', 'alertads', 'dmads', 'bids', 'welcomed', 'hidden', 'ourtoken', 'affiliates', 'etf']);
/* `stats:` (2026-12-29): visits are counted in the object, one request a flush.
   In KV two copies of the site adding at once lost one of the two, and each
   flush was two of the day's thousand writes. */
export const inObject = key => typeof key === 'string' && (key.startsWith('tg:') || key.startsWith('stats:') || OBJECT_KEYS.has(key));

import { mergeStats } from './stats.mjs';

const clone = v => v == null ? null : structuredClone(v);

/* `base` is the KV store ({available, get, put}); `call(body)` reaches the
   object and resolves to its JSON answer. */
/* When the object is out of reach (its free run time spent, 2026-12-21) a read
   falls back to KV's copy, which is older — often weeks older. That copy is
   never cached, and a write of a key whose last read was that copy is refused
   for STALE_MS: otherwise the first write after the object came back (00:00
   UTC) would save "KV's old list + one change" over the real one — the boost
   ledger, a group's settings, the ads. `outage()` says when it last happened,
   so the console can say its figures are not current. */
export const STALE_MS = 120_000;
export function objectStore(base, call, { ttl = 30_000, mem = new Map(), now = () => Date.now(), down = { at: 0, err: '' } } = {}) {
  const stale = new Map();
  return {
    available: base.available,
    async get(key) {
      if (!inObject(key)) return base.get(key);
      const hit = mem.get(key);
      if (hit && now() - hit.at < ttl) return clone(hit.v);
      let r = null, err = null;
      try { r = await call({ op: 'get', key }); } catch (e) { err = e; }
      if (err) {
        down.at = now(); down.err = String(err && err.message || err).slice(0, 160);
        stale.set(key, now());
        return clone(await base.get(key));
      }
      stale.delete(key);
      const v = r && r.has ? (r.v ?? null) : await base.get(key);
      mem.set(key, { at: now(), v: clone(v) });
      return clone(v);
    },
    /* Several of the object's keys in one request: every read is a request of
       the invocation's fifty, and the console lists every group there is. While
       the object is out of reach they come from KV's older copy, marked as such,
       without asking it again for each one. */
    async getMany(keys) {
      const need = keys.filter(k => inObject(k) && !(mem.get(k) && now() - mem.get(k).at < ttl));
      if (need.length > 1) {
        try {
          const r = await call({ op: 'many', keys: need });
          need.forEach((k, i) => { if (r.rows[i] && r.rows[i].has) { stale.delete(k); mem.set(k, { at: now(), v: clone(r.rows[i].v ?? null) }); } });
        } catch (e) {
          down.at = now(); down.err = String(e && e.message || e).slice(0, 160);
          const old = new Map();
          for (const k of need) { stale.set(k, now()); old.set(k, clone(await base.get(k))); }
          const out = [];
          for (const k of keys) out.push(old.has(k) ? old.get(k) : await this.get(k));
          return out;
        }
      }
      const out = [];
      for (const k of keys) out.push(await this.get(k));
      return out;
    },
    async put(key, value, opts = {}) {
      if (!inObject(key)) return base.put(key, value, opts);
      const st = stale.get(key);
      if (st !== undefined && now() - st < STALE_MS) throw new Error('store out of reach a moment ago; not saving over ' + key);
      const exp = opts.ttlSec ? now() + Math.max(60, opts.ttlSec) * 1000 : 0;
      try { await call({ op: 'put', key, v: value ?? null, exp }); }
      catch (e) { down.at = now(); down.err = String(e && e.message || e).slice(0, 160); throw e; }
      mem.set(key, { at: now(), v: clone(value) });
    },
    /* Add a partial count to a day's record and to the running total. The first
       time a key is met the object asks for KV's older copy to start from. */
    async count(key, add, max) {
      const send = base => call({ op: 'count', key, add, max, ...(base ? { base } : {}) });
      let r = await send(null);
      if (r && r.need) r = await send({ [key]: await base.get(key), 'stats:total': await base.get('stats:total') });
      mem.delete(key); mem.delete('stats:total');
      return r;
    },
    outage() { return down.at ? { at: down.at, agoS: Math.round((now() - down.at) / 1000), err: down.err } : null; },
  };
}

/* The object itself: one instance (`idFromName('store')`), SQLite-backed.
   A key is {v, exp}; an expired one reads as null rather than falling back to
   KV, whose copy is older still. */
export class StoreDO {
  constructor(state) { this.state = state; }
  async fetch(req) {
    let b = null;
    try { b = await req.json(); } catch { /* below */ }
    const s = this.state.storage;
    if (b && b.op === 'get' && typeof b.key === 'string') {
      const e = await s.get(b.key);
      if (e === undefined) return Response.json({ has: false });
      return Response.json({ has: true, v: e.exp && e.exp < Date.now() ? null : e.v });
    }
    if (b && b.op === 'many' && Array.isArray(b.keys)) {
      const rows = [];
      for (const k of b.keys.slice(0, 500)) {
        const e = await s.get(String(k));
        rows.push(e === undefined ? { has: false } : { has: true, v: e.exp && e.exp < Date.now() ? null : e.v });
      }
      return Response.json({ rows });
    }
    if (b && b.op === 'put' && typeof b.key === 'string') {
      await s.put(b.key, { v: b.v ?? null, exp: +b.exp || 0 });
      return Response.json({ ok: true });
    }
    if (b && b.op === 'count' && /^stats:\d{4}-\d\d-\d\d$/.test(b.key) && b.add) {
      const [day, tot] = [await s.get(b.key), await s.get('stats:total')];
      if ((!day || !tot) && !b.base) return Response.json({ need: true });
      const from = (e, k) => (e ? e.v : (b.base || {})[k]) || null;
      const next = mergeStats(from(day, b.key), from(tot, 'stats:total'), b.add, +b.max || 50_000);
      await s.put(b.key, { v: next.day, exp: Date.now() + 100 * 864e5 });
      await s.put('stats:total', { v: next.total, exp: 0 });
      return Response.json({ ok: true, views: next.day.views });
    }
    if (b && b.op === 'keys') {
      const m = await s.list({ limit: 1000 });
      return Response.json({ keys: [...m.keys()] });
    }
    return new Response('bad request', { status: 400 });
  }
}
