/* ==========================================================================
   pumpbubble.fun — SVG to PNG inside the Worker

   X, Telegram and Discord all refuse SVG in link previews, so a share card has
   to leave here as a raster image. There are no system fonts in a Worker, which
   is why the display face is compiled in as bytes: without it every string
   rasterises to nothing at all, silently, and the card still returns 200.

   The WASM module is ~2.4MB and is the only real dependency this project has.
   It is instantiated once per isolate, on the first card requested rather than
   at startup, so a visitor who never shares anything pays none of it.
   ========================================================================== */

import { once } from './once.mjs';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import FONT from './assets/archivo-black.ttf';
import TEXT_FONT from './assets/archivo-600.ttf';

/* initWasm throws if called twice, and several requests can land on a cold
   isolate together. "Already" means a request that has since ended did it. */
let up = false;
const slot = {};
const boot = () => up || once(slot, async () => {
  try { await initWasm(wasm); } catch (e) { if (!/already/i.test(String(e && e.message))) throw e; }
  up = true;
});

export async function svgToPng(svg, width) {
  await boot();
  const r = new Resvg(svg, {
    font: {
      fontBuffers: [new Uint8Array(FONT), new Uint8Array(TEXT_FONT)],
      defaultFontFamily: 'Archivo Black',
      loadSystemFonts: false,
    },
    fitTo: { mode: 'width', value: width },
  });
  return r.render().asPng();
}
