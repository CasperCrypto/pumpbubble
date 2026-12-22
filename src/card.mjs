/* ==========================================================================
   pumpbubble.fun — the size of a share card, and the labels printed around it

   The drawings are in podiumcard, tokencard, bubblecard and buycard.mjs, over
   the shared kit in cardkit.mjs; what they say is decided in cardspecs.mjs.
   Two rules all of them hold to:

   **Green means up and red means down, never brand colour.** A card is read in
   a quarter of a second while scrolling. Colouring a loss green because green
   is the brand would be a lie told faster than anyone can check it.

   **A window with no data does not get a card.** Absent is not zero here
   either; a card claiming +0.00% because the feed had no 30-day figure is a
   fabricated screenshot with our domain printed on it.
   ========================================================================== */

export const CARD_W = 1200;
export const CARD_H = 630;

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/* Archivo Black covers Latin and not much else, and the Worker has no fallback
   font to reach for. A ticker of CJK or emoji would rasterise to blank boxes,
   so it is replaced rather than shown broken. */
const RENDERABLE = /^[\x20-\x7E -ɏ]+$/;
export const renderable = s => RENDERABLE.test(String(s || ''));

export function pctLabel(pct) {
  /* null and undefined are checked before Number(), which turns both into 0 —
     the same coercion that made every long window read +0.00% on the map. Here
     it would mint a shareable image asserting a flat market we never measured. */
  if (pct == null || pct === '') return null;
  const v = Number(pct);
  if (!Number.isFinite(v)) return null;
  const abs = Math.abs(v);
  /* Three thousand percent does not need a decimal; three does. */
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return (v >= 0 ? '+' : '-') + abs.toFixed(digits) + '%';
}

export function mcapLabel(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (v >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
  return '$' + Math.round(v);
}

/* Short forms for prose. "in 24 hour" is what the long labels produce, and the
   tweet text is the part a human actually reads. */
export const TF_SHORT = { h1: '1h', h24: '24h', d7: '7d', d30: '30d', y1: '1y' };

export const TF_LABEL = {
  h1: '1 HOUR', h24: '24 HOUR', d7: '7 DAY', d30: '30 DAY', y1: '1 YEAR',
};
