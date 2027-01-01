/* ==========================================================================
   pumpbubble.fun — a card's words and numbers in, its picture out

   A card used to be drawn inside the request that asked for it. On the free
   plan that request may make 50 outbound calls and spend ten milliseconds of
   CPU: building the feed took most of the first and drawing took a second of
   the second, so a cold link answered 502 ("Too many subrequests") or 503, and
   the cards that did come out were missing the pictures fetched last.

   Now the request only decides what the card says (src/cardspecs.mjs) and the
   CardDO draws it, with calls and CPU of its own. This file is what both run:
   which pictures a card needs, and which drawing it is. PNG is png.mjs's half.
   ========================================================================== */

import { buildPodiumSvg } from './podiumcard.mjs';
import { buildTokenSvg } from './tokencard.mjs';
import { buildBubbleSvg } from './bubblecard.mjs';
import { buildBuyCardSvg } from './buycard.mjs';
import { buildFactSvg } from './factcard.mjs';

const listed = spec => (spec.kind === 'podium' || spec.kind === 'bubbles' ? (spec.rows || []).slice(0, 10) : [spec]);
const ref = r => ({ img: String((r && r.img) || ''), rawImg: String((r && r.rawImg) || '') });

/* A crawler gives a link preview a few seconds. One dead IPFS gateway walks
   three hosts at eight seconds each, and a card once took sixteen — so a
   picture that is late is left off this card, and the card is kept a minute. */
export const ART_MS = 4500;
function within(p, ms) {
  let t;
  return Promise.race([p, new Promise(r => { t = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(t));
}

/* the SVG for a spec, its pictures loaded by `load({ img, rawImg })`; `missing`
   counts the ones that did not come, so the caller can keep such a card briefly */
export async function cardSvg(spec, load, ms = ART_MS) {
  if (!spec || typeof spec !== 'object') throw new Error('no card');
  const rows = listed(spec);
  const art = await Promise.all(rows.map(async r => {
    const u = ref(r);
    if (!u.img && !u.rawImg) return null;
    try { return (await within(load(u), ms)) || null; } catch { return null; }
  }));
  const missing = rows.filter((r, i) => (ref(r).img || ref(r).rawImg) && !art[i]).length;
  const withArt = { ...spec, rows: rows.map((r, i) => ({ ...r, logo: art[i] })) };
  const svg = spec.kind === 'podium' ? buildPodiumSvg(withArt)
    : spec.kind === 'bubbles' ? buildBubbleSvg(withArt)
    : spec.kind === 'token' ? buildTokenSvg({ ...spec, logo: art[0] })
    : spec.kind === 'fact' ? buildFactSvg(spec)
    : buildBuyCardSvg(spec, art[0]);
  return { svg, missing };
}
