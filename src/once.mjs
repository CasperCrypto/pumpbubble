/* One load at a time, and nobody waits on another visitor's promise.

   Every cache here shared the promise of the load in flight, so a burst of
   visitors became one upstream read. On Workers a promise belongs to the request
   that made it: when that request ends first — the visitor left, or was answered
   with an older copy at the deadline — the promise never settles, its `finally`
   never runs, and the cache keeps a load that nobody is doing. Everyone sent to
   that isolate afterwards got the runtime's own words, "This promise was created
   by a request that has since ended", as a 502, until the isolate was replaced
   (found on the default map, 2026-12-29; the payment scan had the same shape).

   So: the request that starts a load keeps it alive past its own answer
   (`keep`, waitUntil), and one that finds a load running watches the record of
   it, which is plain data, with its own timer. If the load is abandoned, the
   runtime says so at once, or it takes longer than `wait`, it does its own. */

const nap = ms => new Promise(r => setTimeout(r, ms));

/* `slot` is any object the caller keeps between requests; `.run` is ours. */
export async function once(slot, make, { wait = 8000, keep = null, old = 30_000 } = {}) {
  const r = slot.run;
  if (r && Date.now() - r.since < old) {
    let lost = false;
    r.p.catch(() => { if (!r.done) lost = true; });
    for (let t = 0, step = 15; !r.done && !lost && t < wait; t += step, step = Math.min(120, step * 1.5)) await nap(step);
    if (r.done) { if (r.ok) return r.value; throw r.error; }
  }
  const me = { since: Date.now(), done: false, ok: false, value: undefined, error: null, p: null };
  slot.run = me;
  me.p = (async () => {
    try { me.value = await make(); me.ok = true; return me.value; }
    catch (e) { me.error = e; throw e; }
    finally { me.done = true; if (slot.run === me) slot.run = null; }
  })();
  /* a load nobody is left to hear about must not surface as an unhandled error */
  const quiet = me.p.catch(() => {});
  if (keep) { try { keep(quiet); } catch { /* the request is over; the load runs as long as it is let */ } }
  return me.p;
}
