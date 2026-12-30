/* ==========================================================================
   pumpbubble.fun — how long each Durable Object is awake.

   The free plan gives every Durable Object on the account one shared
   allowance of 13,000 GB-s a day — wall-clock time while an object is
   handling a request or an alarm, at 128 MB — and past it every object stops
   with "Exceeded allowed duration in Durable Objects free tier" until 00:00
   UTC. On 2026-10-17 that happened before 18:00 UTC, the day after the Solana
   watcher started polling through Alchemy every 8 s, and nothing said which
   object had spent it: the Solana buy alerts, the Calls and KOL boards,
   Insiders and the bot's own settings store all stopped at once.

   So every object class is metered: the wall time of each alarm and each
   request, summed per UTC day (Cloudflare's day), kept in the object's own
   storage under `__busy`. An object that has nothing to do is put to sleep
   within seconds and forgets what it had not saved (2026-12-30: saved every five
   minutes, 200 of 8,000 requests were left in a test of an object that sleeps,
   and the counts of the day the requests ran out came to 37,574 of 100,000), so
   the first few of each waking are saved as they come, then every eighth. A request to
   `/__busy` answers the day so far without being metered itself.
   /api/health/do lists them all.

   Requests have an allowance of their own, 100,000 a day for all of them,
   alarms included. It ran out on 2026-12-29 some time before 20:28 UTC, when
   run time stood at a tenth of its limit, and the counts of the day went with
   it: they were cleared by the first request after midnight. So what was asked
   is counted too (`ops`), and the day before is kept beside today.

   What it cannot see: an object that is awake with nothing to do. A pending
   timer keeps one billed after its handler has returned, and that was most of
   the allowance until 2026-12-22 — src/tfetch.mjs has the measurement. So
   `busy` is a floor: when the total is far under 13,000 and the objects are
   refused anyway, look for a timer nobody clears.
   ========================================================================== */

export const DAY_GBS = 13_000;      // the free plan's daily allowance, all objects together
export const DAY_REQS = 100_000;    // …and its daily requests, alarms included
export const GB = 0.128;            // what one second of an object costs, in GB-s
const KEY = '__busy';

export const dayOf = now => new Date(now).toISOString().slice(0, 10);

export function addBusy(b, kind, ms, now, op = '') {
  const day = dayOf(now);
  let cur;
  if (b && b.day === day) cur = { ...b };
  else {
    const { prev, ...last } = b || {};
    cur = { day, alarmMs: 0, fetchMs: 0, alarms: 0, fetches: 0, ...(last.day ? { prev: last } : {}) };
  }
  if (kind === 'alarm') { cur.alarmMs += ms; cur.alarms++; } else { cur.fetchMs += ms; cur.fetches++; }
  if (kind !== 'alarm' && op) {
    const ops = { ...(cur.ops || {}) }, k = ops[op] || Object.keys(ops).length < 40 ? op : 'other';
    ops[k] = (ops[k] || 0) + 1; cur.ops = ops;
  }
  return cur;
}

const sum = b => { const s = (b.alarmMs + b.fetchMs) / 1000; return { day: b.day, s: Math.round(s), gbs: Math.round(s * GB), alarms: b.alarms, fetches: b.fetches, ...(b.ops ? { ops: b.ops } : {}) }; };

export function busyReport(b, now = Date.now()) {
  const day = dayOf(now), today = b && b.day === day ? b : null;
  /* the last day it was awake, which is not always yesterday: it says which */
  const last = today ? today.prev : b;
  return { ...sum(today || { day, alarmMs: 0, fetchMs: 0, alarms: 0, fetches: 0 }), ...(last && last.day ? { prev: sum(last) } : {}) };
}

/* What every object together has spent today, and who spent most. */
export function spent(objects) {
  const rows = Object.entries(objects || {}).filter(([, b]) => b && !b.error);
  const tot = (pick, k) => rows.reduce((n, [, b]) => n + (pick(b) ? pick(b)[k] || 0 : 0), 0);
  const top = pick => rows.map(([id, b]) => ({ id, n: pick(b) ? (pick(b).alarms || 0) + (pick(b).fetches || 0) : 0 })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 5);
  const days = rows.map(([, b]) => b.prev && b.prev.day).filter(Boolean).sort(), last = days[days.length - 1] || '';
  const today = b => b, prev = b => (b.prev && b.prev.day === last ? b.prev : null);
  return {
    read: rows.length, reqs: tot(today, 'alarms') + tot(today, 'fetches'), gbs: tot(today, 'gbs'), top: top(today),
    ...(last ? { prev: { day: last, reqs: tot(prev, 'alarms') + tot(prev, 'fetches'), gbs: tot(prev, 'gbs'), top: top(prev) } } : {}),
  };
}

/* Wraps a Durable Object class's alarm() and fetch() in place. Every class
   here keeps its state as `this.state`. */
export const SAVE_FIRST = 4, SAVE_EACH = 8;
export function meterClass(Cls, { now = () => Date.now(), saveEvery = 60_000 } = {}) {
  const P = Cls.prototype;
  if (P.__metered) return Cls;
  P.__metered = true;
  const load = async self => {
    if (self.__busy !== undefined) return;
    try { self.__busy = (await self.state.storage.get(KEY)) || null; } catch { self.__busy = null; }
  };
  const add = async (self, kind, ms, op) => {
    await load(self);
    self.__busy = addBusy(self.__busy, kind, ms, now(), op);
    self.__life = (self.__life || 0) + 1; self.__owed = (self.__owed || 0) + 1;
    if (self.__life <= SAVE_FIRST || self.__owed >= SAVE_EACH || now() - self.__busyAt >= saveEvery) {
      self.__busyAt = now(); self.__owed = 0;
      /* the answer does not wait for this to reach the disk */
      try { await self.state.storage.put(KEY, self.__busy, { allowUnconfirmed: true }); } catch { /* the allowance is out: nothing to save into */ }
    }
  };
  if (typeof P.alarm === 'function') {
    const alarm = P.alarm;
    P.alarm = async function (...a) {
      const t0 = now();
      try { return await alarm.apply(this, a); }
      finally { await add(this, 'alarm', now() - t0); }
    };
  }
  const fetch = P.fetch;
  P.fetch = async function (req, ...a) {
    let path = '', op = '';
    try { const u = new URL(req.url); path = u.pathname; op = (u.searchParams.get('op') || path.slice(1)).slice(0, 24); } catch { /* not a URL we made */ }
    if (path === '/__busy') { await load(this); return Response.json(busyReport(this.__busy, now())); }
    const t0 = now();
    try { return await fetch.call(this, req, ...a); }
    finally { await add(this, 'fetch', now() - t0, op); }
  };
  return Cls;
}
