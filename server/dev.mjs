/* ==========================================================================
   pumpbubble.fun — local dev server
   Serves index.html and the same API the Worker serves, so the whole thing
   runs with `npm run dev` and no cloud account at all.

       node server/dev.mjs           → http://localhost:8787

   Storage is a Map: boosts and orders vanish on restart. That is fine for
   development; production state lives in Cloudflare KV.
   ========================================================================== */

import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/api.mjs';
import { memoryArena } from '../src/taps.mjs';
import { memoryGuard } from '../src/guard.mjs';
import { memoryCallers, defaultHttp as callersHttp } from '../src/callers.mjs';
import { withKols } from '../src/kols.mjs';
import { PowerKeeper } from '../src/powerlive.mjs';
import { readAkashSites } from '../src/computemap.mjs';
import { LiqBook } from '../src/liqmap.mjs';
import { Desk } from '../src/desk.mjs';
import { LaunchBook, launchOp } from '../src/launch.mjs';
import { artSources } from '../src/smallart.mjs';
import { etfTick } from '../src/etfflows.mjs';
import { Audience, memoryStorage as audienceStorage, audienceOp, TICK_MS } from '../src/audience.mjs';
import { audienceTick, previewTo } from '../src/announce.mjs';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = +(process.env.PORT || 8787);

/* --------------------------------------------------------------- store */
const mem = new Map();
const store = {
  available: true,                     // a Map is always there; KV may not be
  async get(k) { const v = mem.get(k); return v === undefined ? null : v; },
  async put(k, v) { mem.set(k, v); },
};

/* A seeded affiliate, so the referral flow can be exercised locally. Dev only:
   production affiliates live in KV and are added with scripts/affiliate.mjs. */
mem.set('affiliates', {
  alice: { code: 'alice', wallet: 'AL1ceWa11etAddressAAAAAAAAAAAAAAAAAAAAAAAAA',
           name: 'Alice (dev)', pct: 20, active: true, createdAt: Date.now() },
});

/* Seed a house ad so the rail is never empty in dev. */
mem.set('ads', [
  { id: 'house-1', title: 'YOUR TOKEN HERE', sub: 'ad slot open', url: 'mailto:ads@pumpbubble.fun', img: '' },
]);

/* DEV_KV=<file.json> fills the store at start: {"key": value, …}. For rehearsing
   what a deploy finds in KV, such as a feed whose source has been refusing. */
if (process.env.DEV_KV) for (const [k, v] of Object.entries(JSON.parse(await readFile(process.env.DEV_KV, 'utf8')))) mem.set(k, v);

/* A half-filled .env is worse than an empty one: a placeholder left in place
   would be used as a URL and every payment check would fail for a reason that
   looks nothing like "you forgot to paste the key". Treat it as unset. */
const real = v => (v && !/REPLACE_ME|change-me/i.test(v) ? v : '');

const env = {
  IMG_SECRET: real(process.env.IMG_SECRET) || 'dev-secret-not-for-production',
  TREASURY_WALLET: real(process.env.TREASURY_WALLET) || '6k8T4fXq5vt3asVnywaHgfw4ApRexGHupbUU8e3TsW1C',
  SOLANA_RPC: real(process.env.SOLANA_RPC) || 'https://api.mainnet-beta.solana.com',
  AD_CONTACT: real(process.env.AD_CONTACT) || 'https://t.me/casper_crypto',
  COINGECKO_KEY: real(process.env.COINGECKO_KEY) || '',
  /* the Cards tab, as in wrangler.toml: CARDS_TAB=on to work on it locally */
  CARDS_TAB: real(process.env.CARDS_TAB) || '',
  GA_ID: real(process.env.GA_ID) || '',
  /* the ETF flows tab: SoSoValue's API key, as the Worker's secret */
  SOSO_API_KEY: real(process.env.SOSO_API_KEY) || '',
  /* the console, at ADMIN_PATH with ADMIN_PASS — off unless both are set */
  ADMIN_PATH: real(process.env.ADMIN_PATH) || '',
  ADMIN_PASS: real(process.env.ADMIN_PASS) || '',
  /* the bot. Nothing here sets a webhook, so a token of a test bot is safe;
     never the live one's, or its groups hear from this machine */
  TG_BOT_TOKEN: real(process.env.TG_BOT_TOKEN) || '',
  PUBLIC_ORIGIN: 'https://pumpbubble.fun',
};
const usingPublicRpc = !real(process.env.SOLANA_RPC);

const ctx = {
  env, store,
  hist: new Map(),
  /* The tap arena, in memory — production keeps it in a Durable Object. */
  arena: memoryArena(),
  /* the group guard, in memory — production keeps one Durable Object per group */
  guard: memoryGuard(),
  /* the bot's DM list and group history, in memory — production keeps them in
     the AudienceDO, whose alarm is a timer here. */
  audience: (() => {
    const a = new Audience(audienceStorage());
    const tick = async () => {
      const r = await audienceTick(a, env, store);
      if (r.more) setTimeout(tick, Math.max(TICK_MS, r.wait || 0));
    };
    return async (op, b = {}, raw = null) => {
      if (raw) b = { ...b, bytes: new Uint8Array(await new Response(raw).arrayBuffer()) };
      if (op === 'media.get') { const f = await a.getMedia(b.id); return f ? new Response(f.bytes, { headers: { 'content-type': f.type } }) : new Response('', { status: 404 }); }
      if (op === 'preview') return previewTo(a, env, b.id, b.m, { groups: !!b.groups });
      const r = await audienceOp(a, { ...b, op }); if (r.wake != null && env.TG_BOT_TOKEN) setTimeout(tick, r.wake); delete r.wake; return r; };
  })(),
  /* the callers' watcher, in memory — production keeps it in a Durable Object */
  callers: withKols(memoryCallers(), callersHttp()),
  /* the Launch Kit's files and records, in memory — production keeps them in the LaunchDO */
  launch: (() => {
    const m = new Map(), B = new LaunchBook({ get: async k => m.get(k), put: async (k, v) => { m.set(k, v); } });
    return async (op, b = {}) => launchOp(B, { ...b, op });
  })(),
  /* the liquidation map — production keeps the book in the LiqDO on its own
     alarm; here a view starts the next tick when 20 s have passed, so a page
     left open fills the map locally within a few minutes */
  liq: (() => {
    const mem = new Map(), book = new LiqBook({ get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } });
    let at = 0, running = null;
    return async (op, q = '') => {
      await book.load();
      if (op === 'diag' || op === 'tick') return book.status();
      if (!running && Date.now() - at > (+process.env.LIQ_TICK_MS || 20_000)) { at = Date.now(); running = book.tick().finally(() => { running = null; }); }
      if (!book.s.accounts.length && running) await running;
      if (op === 'best') return book.best();
      const coin = new URLSearchParams(q.replace(/^\?/, '')).get('coin') || 'BTC';
      return book.view(coin);
    };
  })(),
  /* the Research tab's reader — production keeps it in the DeskDO on its own
     alarm; here each view starts a tick when a minute has passed */
  desk: (() => {
    const mem = new Map(), d = new Desk({ get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } });
    let at = 0, running = null;
    return async (op, v = '') => {
      await d.load();
      if (op === 'diag') return { jobs: d.status() };
      if (!running && Date.now() - at > 60_000) { at = Date.now(); running = d.tick().finally(() => { running = null; }); }
      return op === 'tick' ? { ok: true } : d.view(v);
    };
  })(),
  /* Akash's providers for /compute-map — production reads them in the ComputeDO */
  computeSites: (() => {
    let m = null;
    const mem = new Map(), keeper = new PowerKeeper({ get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } });
    return async () => {
      const power = await keeper.current().catch(() => null);
      if (!(m && Date.now() - m.at < 30 * 60_000)) m = await readAkashSites();
      return { ...m, power };
    };
  })(),
  /* Lets the shared API render /market in dev the same way the worker does. */
  async readAsset(rel) {
    try { return await readFile(normalize(join(ROOT, rel)), 'utf8'); }
    catch { return null; }
  },
  /* Dev has no edge cache; the browser cache is enough to keep the map smooth.
     Some IPFS gateways stall for many seconds, so cap the wait and let the
     front end fall back to its letter avatar.

     The same gateway walk as the Worker's imageFetcher: a rate-limited IPFS
     gateway is not a missing image, the CID is on every other gateway. Dev
     used to try only the first URL — ipfs.io answers a busy machine 429 —
     so most of the map wore letters locally that production never shows,
     and a screenshot from dev said nothing about the real page. */
  async fetchImage(target, ttl) {
    for (const { href, small } of artSources(target)) {
      let r;
      try {
        r = await fetch(href, {
          headers: { 'user-agent': 'pumpbubble.fun/1.0', ...(small ? { accept: 'image/webp,image/*' } : {}) },
          signal: AbortSignal.timeout(8000),
        });
      } catch { continue; }
      /* Same guard the Worker applies: a gateway that answers with an HTML or
         plain-text error page must not be passed through as if it were art. */
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//i.test(type)) { try { await r.body?.cancel(); } catch {} continue; }
      return new Response(r.body, {
        status: 200,
        headers: {
          'content-type': type,
          'cache-control': `public, max-age=${ttl}, immutable`,
          'access-control-allow-origin': '*',
        },
      });
    }
    return new Response('upstream unreachable', { status: 502 });
  },
};

/* ---------------------------------------------------------- static files */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.webp': 'image/webp', '.avif': 'image/avif',
};

async function serveStatic(pathname, res, extraHeaders = {}) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  /* /launch is launch.html, as Cloudflare's assets serve a page without its extension */
  else if (/^\/[a-z0-9-]+$/.test(rel)) rel += '.html';
  /* keep the resolved path inside ROOT */
  const abs = normalize(join(ROOT, rel));
  if (!abs.startsWith(normalize(ROOT))) { res.writeHead(403).end('forbidden'); return; }
  /* config files like _headers are directives, not content — Cloudflare hides
     them and so do we */
  if (/[\\/]_/.test(abs.slice(normalize(ROOT).length - 1))) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
    return;
  }
  try {
    const buf = await readFile(abs);
    res.writeHead(200, {
      'content-type': MIME[extname(abs).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
      ...extraHeaders,
    });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  }
}

/* ------------------------------------------------------------------ serve */
const server = createServer(async (req, res) => {
  const url = 'http://' + (req.headers.host || 'localhost') + req.url;

  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    body = Buffer.concat(chunks);
  }

  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body,
  });

  let out;
  try {
    out = await handle(request, ctx);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: String(e.message || e) }));
    return;
  }

  /* /embed is the same page under framing-friendly headers — see worker/index.js */
  if (!out) {
    const p = new URL(url).pathname.replace(/\/+$/, '');
    return serveStatic(p === '/embed' ? '/index.html' : new URL(url).pathname, res,
      p === '/embed' ? { 'x-robots-tag': 'noindex' } : {});
  }

  res.writeHead(out.status, Object.fromEntries(out.headers));
  if (!out.body) return res.end();

  /* A proxied image that stalls past its timeout aborts mid-stream. That
     surfaces as an 'error' event on the Readable, which is fatal to the
     process if nobody is listening — one slow IPFS gateway would take the
     whole server down. Drop the response instead. */
  const stream = Readable.fromWeb(out.body);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});

server.listen(PORT, () => {
  console.log(`pumpbubble dev  →  http://localhost:${PORT}`);
  console.log(`  api           →  http://localhost:${PORT}/api/tokens`);
  if (!env.TREASURY_WALLET) {
    console.log('  note: TREASURY_WALLET unset — boost checkout returns 503 (map still runs)');
  } else {
    console.log(`  treasury      →  ${env.TREASURY_WALLET.slice(0, 8)}…`);
  }
  console.log(usingPublicRpc
    ? '  rpc           →  public endpoint (slow, rate-limited). Put your Helius URL in .env'
    : '  rpc           →  custom endpoint configured ✓');
  /* The Calls tab's watcher is a Durable Object on its own alarm in production;
     here it ticks only when asked, so a dev server does not poll pump.fun by
     default. DEV_CALLERS=1 npm run dev */
  /* ETF flows: the Worker's cron reads the open Bitcoin file (and SoSoValue,
     with a key) every five minutes; here a slice a minute */
  {
    const tick = () => etfTick(store, env).then(r => r && r.lastError && console.log('  etf: ' + r.lastError)).catch(() => {});
    tick(); setInterval(tick, 60_000);
    console.log('  etf flows     →  open Bitcoin file' + (env.SOSO_API_KEY ? ' + SoSoValue (SOSO_API_KEY)' : '; SOSO_API_KEY adds Ether and the rest'));
  }
  if (process.env.DEV_CALLERS) {
    const tick = () => ctx.callers('tick').catch(() => {});
    tick(); setInterval(tick, 30_000);
    console.log('  callers       →  polling pump.fun every 30 s (DEV_CALLERS)');
  }
});
