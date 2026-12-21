/* A pause for an upstream that has just refused us.

   Nasdaq stopped answering the Worker on 2026-12-17 and every isolate went on
   asking it on every build — thirteen requests a build on the Calendar, each
   able to hang for its whole timeout — and CoinPaprika's 402 (a quota per IP,
   shared with every Worker on the platform) was asked again every twenty
   seconds, which is how a quota stays spent. One failure now closes the gate
   for a while; the next request after that tries again. Per isolate. */

const GATES = new Map();     // name -> { until, err, at }

export function gateState(name) {
  const g = GATES.get(name);
  return g ? { ...g, paused: Date.now() < g.until } : { until: 0, err: '', at: 0, paused: false };
}
export function gatePaused(name, now = Date.now()) {
  const g = GATES.get(name);
  return !!g && now < g.until;
}
export function gateShut(name, err, ms, now = Date.now()) {
  GATES.set(name, { until: now + ms, err: String(err || '').slice(0, 120), at: now });
}
export function gateOpen(name) { GATES.delete(name); }

/* Run `fn` unless the gate is shut; a failure shuts it for `ms`. */
export async function gated(name, ms, fn, now = Date.now) {
  if (gatePaused(name, now())) throw new Error(GATES.get(name).err || name + ' paused');
  try {
    const v = await fn();
    GATES.delete(name);
    return v;
  } catch (e) {
    gateShut(name, (e && e.message) || e, ms, now());
    throw e;
  }
}
export function _resetGates() { GATES.clear(); }
