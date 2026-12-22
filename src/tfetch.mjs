/* ==========================================================================
   pumpbubble.fun — a fetch with a time limit that lets go of its timer.

   `AbortSignal.timeout(8000)` cannot be cancelled: the timer runs its full
   eight seconds even when the answer took a tenth of one. In a Worker request
   that costs nothing. In a Durable Object a pending timer keeps the object
   from being "idle and eligible for hibernation", which is the only idle state
   Cloudflare does not bill — so the Solana watcher, starting an 8 s limit
   every 8 s, was awake around the clock: ~11,000 GB-s a day of the 13,000 every
   object shares, and none of it on our own meter, which counts handler time.

   Checked 2026-12-22 in Cloudflare's local runtime, four objects left alone
   for 25 s after one request: no timer and a cleared timer had been put to
   sleep, a pending setTimeout and AbortSignal.timeout had not.

   So every limited fetch goes through here. The timer is cleared when the body
   has been read (text, json, arrayBuffer) or the request failed. An error
   answer is often thrown away unread, so its limit drops to two seconds, after
   which the abort also closes the connection. Whoever streams `r.body` calls
   `r.letGo()` when done.
   ========================================================================== */

const UNREAD_MS = 2000;

export async function tfetch(url, init = {}, ms = 9000, fetcher = fetch) {
  const c = new AbortController();
  let t = null;
  const stop = () => { if (t !== null) clearTimeout(t); t = null; };
  const arm = after => {
    stop();
    t = setTimeout(() => { t = null; c.abort(new DOMException('no answer in ' + ms + ' ms (timeout)', 'TimeoutError')); }, after);
    if (t && typeof t.unref === 'function') t.unref();   // Node: a pending limit must not hold the process open
  };
  arm(ms);
  let r;
  try { r = await fetcher(url, { ...init, signal: c.signal }); }
  catch (e) { stop(); throw e; }
  if (!r || typeof r !== 'object') { stop(); return r; }
  for (const m of ['text', 'json', 'arrayBuffer']) {
    const read = r[m];
    if (typeof read !== 'function') continue;
    r[m] = async () => { try { return await read.call(r); } finally { stop(); } };
  }
  r.letGo = stop;
  if (r.body === null) stop();
  else if (r.ok === false) arm(Math.min(ms, UNREAD_MS));
  return r;
}
