// Renders promo.html frame by frame and muxes it with the score.
//   node marketing/cinematic/render.mjs                -> out/pumpbubble-cinematic.mp4
//   node marketing/cinematic/render.mjs --stills 3,9.5 -> out/still-<t>.png
//   node marketing/cinematic/render.mjs --workers 4
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
mkdirSync(OUT, { recursive: true });
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = pathToFileURL(join(HERE, 'promo.html')).href;

async function open(browser) {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.error('pageerror', e.message));
  await p.goto(URL_ + '?t=0');
  await p.evaluate(() => window.READY);
  return p;
}

const browser = await chromium.launch({ args: ['--disable-web-security', '--allow-file-access-from-files'] });
const stills = arg('--stills');
if (stills) {
  const p = await open(browser);
  for (const t of stills.split(',').map(Number)) {
    await p.evaluate(t => window.render(t), t);
    await p.screenshot({ path: join(OUT, `still-${t}.png`) });
    console.log('still', t);
  }
  await browser.close();
  process.exit(0);
}

const workers = +arg('--workers', 4);
const page0 = await open(browser);
const { DUR, FPS } = await page0.evaluate(() => ({ DUR: window.DUR, FPS: window.FPS }));
await page0.close();
const total = Math.round(DUR * FPS);
const per = Math.ceil(total / workers);
const t0 = Date.now();
let done = 0;
const segs = [];
await Promise.all([...Array(workers)].map(async (_, w) => {
  const from = w * per, to = Math.min(total, from + per);
  if (from >= to) return;
  const seg = join(OUT, `seg${w}.mp4`); segs[w] = seg;
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), seg], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise(r => ff.on('close', r));
  const p = await open(browser);
  for (let f = from; f < to; f++) {
    await p.evaluate(t => window.render(t), f / FPS);
    const buf = await p.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (++done % 60 === 0) {
      const s = (Date.now() - t0) / 1000;
      console.log(`${done}/${total} frames · ${s.toFixed(0)}s · eta ${(s / done * (total - done)).toFixed(0)}s`);
    }
  }
  ff.stdin.end(); await closed; await p.close();
}));
await browser.close();

const list = join(OUT, 'segs.txt');
writeFileSync(list, segs.filter(Boolean).map(s => `file '${s}'`).join('\n'));
const final = join(OUT, 'pumpbubble-cinematic.mp4');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', join(OUT, 'score.wav'),
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', final], { stdio: 'inherit' });
segs.filter(Boolean).forEach(s => rmSync(s)); rmSync(list);
console.log(final, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
