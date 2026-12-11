// Captures the real app's screens for the cinematic promo.
//   node marketing/cinematic/capture.mjs [baseUrl]   (dev server: npm run dev)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE = process.argv[2] || 'http://localhost:8787';
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'shots');
mkdirSync(OUT, { recursive: true });
const only = process.argv[3] ? process.argv[3].split(',') : null;

const desk = [
  ['map', '/?source=pumpfun', 7000],
  ['trending', '/?source=trending', 8000],
  ['crypto', '/?source=crypto', 7000],
  ['stocks', '/?source=stocks', 7000],
  ['smart', '/?source=smart', 7000],
  ['traders', '/?source=traders', 7000],
  ['kols', '/?source=kols', 6000],
  ['insiders', '/?source=insiders', 6000],
  ['funds', '/?source=blackrock', 6000],
  ['perps', '/?source=perps', 7000],
  ['funding', '/?source=perps&view=funding', 6000],
  ['liq', '/?source=liquidations', 9000],
  ['computemap', '/?source=compute&view=map', 9000],
  ['minerals', '/?source=minerals', 9000],
  ['etf', '/?source=etf', 7000],
  ['calendar', '/?source=calendar', 7000],
  ['chains', '/?source=chains', 7000],
  ['launchpads', '/?source=launchpads', 7000],
  ['prediction', '/?source=prediction', 7000],
  ['signals', '/?source=signals', 8000],
  ['taps', '/?source=taps', 6000],
  ['fresh', '/?source=fresh', 7000],
  ['swap', '/swap', 5000],
  ['launch', '/launch', 4000],
];

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on('pageerror', e => console.log('  pageerror', e.message.slice(0, 120)));
for (const [name, path, wait] of desk) {
  if (only && !only.includes(name)) continue;
  try {
    await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await p.waitForTimeout(wait);
    await p.screenshot({ path: join(OUT, name + '.png') });
    console.log('ok', name);
  } catch (e) { console.log('fail', name, e.message.slice(0, 100)); }
}

// card + boost window on the pump.fun map
async function onMap(name, fn) {
  if (only && !only.includes(name)) return;
  await p.goto(BASE + '/?source=pumpfun', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(7000);
  await p.evaluate(fn);
  await p.waitForTimeout(1800);
  await p.screenshot({ path: join(OUT, name + '.png') });
  console.log('ok', name);
}
await onMap('card', () => { const t = S.view.filter(t => t.mint && t.pc && t.pc.h1 != null)[0] || S.view[0]; openCard(t); });
await onMap('boost', () => { const t = S.view.filter(t => t.mint)[2] || S.view[0]; openBoost(t); });
await onMap('tabs', () => openTabs());
await ctx.close();

// phones
const ph = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const q = await ph.newPage();
for (const [name, path, wait] of [['m-map', '/?source=pumpfun', 7000], ['m-trending', '/?source=trending', 8000], ['m-smart', '/?source=smart', 7000], ['m-swap', '/swap', 5000], ['m-perps', '/?source=perps', 7000]]) {
  if (only && !only.includes(name)) continue;
  await q.goto(BASE + path, { waitUntil: 'domcontentloaded' });
  await q.waitForTimeout(wait);
  await q.screenshot({ path: join(OUT, name + '.png') });
  console.log('ok', name);
}
await b.close();
