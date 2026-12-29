/* ==========================================================================
   pumpbubble.fun — the last good build of a feed, in Cloudflare's edge cache.

   Isolates share no memory, so a feed cached only per isolate is built once in
   every one of them, and a fresh one whose upstream refuses has nothing to
   show. Measured 2026-12-22: Jupiter's keyless API (~5 requests a second per
   IP, on an address shared with the rest of Cloudflare) answered some isolates
   429, and Smart money read 90 coins, 0, 90 on three requests in a row while the
   pump.fun tab read 214, 132, 82.

   KV already does this for the feeds marked `shared`, but the free plan's 1,000
   writes a day are nearly spent on those, and the same budget records nothing
   less than money. The Cache API costs no allowance: a copy per data centre,
   read by every isolate there. It is best effort — evicted when it likes — so it
   is only ever a second chance, never the record of anything.
   ========================================================================== */

const KEEP_S = 86_400;

export function edgeCopies(cache, origin = 'https://pumpbubble.fun') {
  const key = id => new Request(origin + '/__copy/' + encodeURIComponent(id));
  return {
    async get(id) {
      try {
        const r = await cache.match(key(id));
        if (!r) return null;
        const v = await r.json();
        return v && Array.isArray(v.tokens) && v.tokens.length ? v : null;
      } catch { return null; }
    },
    async put(id, snap) {
      try {
        await cache.put(key(id), new Response(JSON.stringify(snap), {
          headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=' + KEEP_S },
        }));
        return true;
      } catch { return false; }
    },
  };
}

/* The same cache for small things one isolate learned and the others would ask
   about again: `s` seconds is how long it may be kept. */
export function edgeNotes(cache, origin = 'https://pumpbubble.fun') {
  const key = id => new Request(origin + '/__note/' + encodeURIComponent(id));
  return {
    async get(id) {
      try { const r = await cache.match(key(id)); return r ? await r.json() : null; } catch { return null; }
    },
    async put(id, v, s) {
      try {
        await cache.put(key(id), new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=' + Math.max(1, Math.round(s)) } }));
        return true;
      } catch { return false; }
    },
  };
}
