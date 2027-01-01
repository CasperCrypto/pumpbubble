/* Two dozen pictures in one answer: what the server writes, what the page reads. */
import fs from 'node:fs';
import vm from 'node:vm';
import { artPack, readFrames, frame, ART, PACK_MAX, PACK_CALLS } from '../src/artpack.mjs';
import { ownArt, _resetArt } from '../src/core.mjs';
let ok = 0, bad = 0;
const t = (n, c, x = '') => { if (c) ok++; else { bad++; console.log('FAIL ' + n, x); } };
const pic = (n, type = 'image/png') => new Response(new Uint8Array(n).fill(7), { headers: { 'content-type': type } });
const read = async s => { const got = new Map(); let buf = new Uint8Array(0); for await (const c of s) { const b = new Uint8Array(buf.length + c.length); b.set(buf); b.set(c, buf.length); buf = readFrames(b, (i, code, type, body) => got.set(i, { code, type, n: body.length })); } return { got, left: buf.length }; };
const urls = n => Array.from({ length: n }, (_, i) => 'https://a.test/' + i);

{ /* everything in the cache: one look each and nothing fetched */
  let looks = 0, gets = 0;
  const p = artPack(urls(24), { look: async u => { looks++; return pic(100 + +u.split('/').pop()); }, get: async () => { gets++; return pic(1); } });
  const { got, left } = await read(p.stream); await p.done;
  t('all 24 come', got.size === 24 && left === 0, got.size);
  t('each is its own picture', got.get(5).n === 105 && got.get(23).n === 123 && got.get(0).type === 'image/png');
  t('the cache is enough', looks === 24 && gets === 0, looks + ' ' + gets);
}
{ /* nothing in the cache: the calls one request may make are never passed */
  let calls = 0;
  const p = artPack(urls(40), { look: async () => { calls++; return null; }, get: async (u, spend) => { calls += 2; if (+u.split('/').pop() % 3 === 0 && spend()) calls++; return pic(10); } });
  const { got } = await read(p.stream); await p.done;
  t('no more than a pack', got.size === PACK_MAX, got.size);
  t('inside the fifty calls', calls <= PACK_CALLS && PACK_CALLS < 50, calls);
  const later = [...got.values()].filter(x => x.code === ART.LATER).length, came = [...got.values()].filter(x => x.code === ART.OK).length;
  t('the rest is told to ask again', later > 0 && later + came === 24, later + ' ' + came);
}
{ /* one with no picture, one that throws, one too slow */
  const p = artPack(urls(4), { ms: 120, get: async u => { const i = +u.split('/').pop(); if (i === 1) return new Response('x', { status: 502 }); if (i === 2) throw new Error('x'); if (i === 3) return new Promise(r => setTimeout(() => r(pic(9)), 400)); return pic(9, 'image/webp'); } });
  const t0 = Date.now(), { got } = await read(p.stream); await p.done;
  t('none is none', got.get(1).code === ART.NONE && got.get(2).code === ART.NONE);
  t('a slow one does not hold the rest', got.get(0).code === ART.OK && got.get(3).code === ART.LATER && Date.now() - t0 < 350, Date.now() - t0);
}
{ /* a frame cut in two is read once it is whole */
  const f = frame(3, 1, 'image/gif', new Uint8Array(50)), seen = [];
  const rest = readFrames(f.subarray(0, 30), i => seen.push(i)); t('half a frame is not read', !seen.length && rest.length === 30);
  readFrames(f, (i, c, ty, b) => seen.push(i, ty, b.length)); t('a whole one is', seen.join() === '3,image/gif,50', seen.join());
}
{ /* the page's own reader, lifted out and run */
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const a = html.indexOf('const cache=new Map(),ART_PX'), b = html.indexOf('/* the box holds the newest few hundred */');
  t('the page carries it', a > 0 && b > a);
  let posts = 0, singles = 0; const bodies = [], stored = new Map();
  const box = { match: async u => (stored.has(u) ? new Response(new Uint8Array(stored.get(u))) : undefined), put: async (u, r) => { stored.set(u, (await r.arrayBuffer()).byteLength); }, keys: async () => [], delete: async () => {} };
  let mode = 'ok';
  const ctx = { setTimeout, TextDecoder, DataView, Uint8Array, Blob, Response, Map, Set, Promise, JSON, self: { createImageBitmap: 1 }, window: { caches: 1 }, caches: { open: async () => box },
    createImageBitmap: async bl => ({ size: bl.size, type: bl.type }), Image: class { set src(v) { singles++; } },
    fetch: async (u, o) => { posts++; const l = JSON.parse(o.body); bodies.push(l.length); if (mode === 'full') return new Response('x', { status: 429 }); const first = posts === 1; return new Response(artPack(l.map(q => new URLSearchParams(q).get('u')), { get: async x => (first && /\/7$/.test(x) ? new Promise(() => {}) : /\/9$/.test(x) ? new Response('', { status: 502 }) : pic(40 + +x.split('/').pop())), ms: 80 }).stream); } };
  vm.createContext(ctx); vm.runInContext(html.slice(a, b) + ';globalThis.T={img,cache}', ctx);
  const L = urls(30).map(u => '/api/img?u=' + encodeURIComponent(u) + '&s=x');
  L.forEach(u => ctx.T.img(u)); L.forEach(u => ctx.T.img(u));
  await new Promise(r => setTimeout(r, 1100));
  /* the 24th did not fit the calls one request may make, and the 8th was slow */
  t('thirty pictures are two requests, and one for the two that were late', posts === 3 && bodies.join() === '24,6,2', bodies.join());
  t('they are drawn', ctx.T.img(L[3]).ok && ctx.T.img(L[3]).size === 43 && ctx.T.img(L[7]).size === 47);
  t('no picture stays a letter and is not asked again', ctx.T.img(L[9]) === null && singles === 0);
  await new Promise(r => setTimeout(r, 20));
  t('kept on the device', stored.size === 29, stored.size);
  mode = 'full'; posts = 0; ctx.T.img('/api/img?u=https%3A%2F%2Fa.test%2F77&s=x');
  await new Promise(r => setTimeout(r, 2200));
  t('a full server is asked three times, never one by one', posts === 3 && singles === 0, posts + ' ' + singles);
  ctx.T.img('/other.png'); t('anything else loads as it did', singles === 1);
}
{ /* pump.fun's own picture in place of the one we are refused */
  _resetArt(); const J = 'https://static.datapi.jup.ag/token-icons/x.webp', M = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump'; let asked = 0;
  const coins = async m => { asked++; return new Map([[M, { image_uri: 'https://cf-ipfs.com/ipfs/Qm1' }]]); };
  const rows = [{ mint: M, rawImg: J }, { mint: 'B'.repeat(40), rawImg: J }, { mint: 'C', rawImg: 'https://ipfs.io/ipfs/Qm2' }];
  await ownArt(rows, { coins, paused: () => false });
  t('its own picture, from a live gateway', rows[0].rawImg === 'https://ipfs.io/ipfs/Qm1', rows[0].rawImg);
  t('none there: Jupiter’s stays', rows[1].rawImg === J && rows[2].rawImg.endsWith('Qm2'));
  rows[0].rawImg = J; await ownArt(rows, { coins, paused: () => false }); t('each coin is asked about once', asked === 1 && rows[0].rawImg.endsWith('Qm1'), asked);
  _resetArt(); rows[0].rawImg = J; await ownArt(rows, { coins: async () => { throw new Error('403'); }, paused: () => false }); t('a refusal changes nothing', rows[0].rawImg === J);
}
console.log(`artpack: ${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
