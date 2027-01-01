/* A coin's picture at the size a bubble draws it.

   Measured 2027-01-01: a first visit to the map downloaded 16.9 MB, nearly all
   of it coin art as its maker uploaded it — a 3 MB drawing in a 100-pixel
   bubble. pump.fun's own picture host serves the same art cut to a size, as
   WebP, by the coin's address: 258 coins of 258 answered, about 7 KB each.

   The feed keeps the picture's own address and only notes the coin behind a
   `#`, which no server is ever sent. So whoever knows nothing of this file
   fetches the original, and when the small one is refused the original is the
   next thing tried. */
import { altGateways } from './core.mjs';

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, NOTE = /#pb=([1-9A-HJ-NP-Za-km-z]{32,44})$/;
/* the sizes the host knows: 64, 86, 128, 192, 256, 600 (anything else is a 400) */
export const smallUrl = (mint, px = 256) => `https://images.pump.fun/coin-image/${mint}?variant=${px}x${px}`;
export const noteCoin = (raw, mint) => (/^https:\/\//i.test(raw || '') && !raw.includes('#') && MINT.test(mint || '') ? raw + '#pb=' + mint : raw);
export const plainArt = url => String(url || '').replace(NOTE, '');
export const coinOf = url => (NOTE.exec(String(url || '')) || [])[1] || '';

/* A host that refuses us is left alone for a while, not asked for every coin. */
let bad = 0, until = 0;
export function smallSaid(status, now = Date.now()) {
  if (status >= 200 && status < 300) { bad = 0; return; }
  if (status === 404 || status === 400) return;      /* this coin, not us */
  if (++bad >= 4) { bad = 0; until = now + 10 * 60_000; }
}

/* Where to ask, in order: the small one, the original, the original's other gateways. */
export function artSources(url, now = Date.now()) {
  const mint = coinOf(url), own = plainArt(url);
  const list = [own, ...altGateways(own)].map(href => ({ href, small: false }));
  return mint && now >= until ? [{ href: smallUrl(mint), small: true }, ...list] : list;
}
/* One key whichever answered, so the next look finds it. */
export const artKey = url => { const m = coinOf(url); return m ? smallUrl(m) : String(url); };
