/* ==========================================================================
   DexScreener enrichment under refusal.

       node scripts/enrich.test.mjs

   The pump.fun tab showed five bubbles with 295 hidden because DexScreener
   refused the Worker (429 on every request, from Cloudflare's shared egress)
   and every token was left with no liquidity. What is pinned here:

     - an answer is reused for a minute instead of re-asked every build;
     - a failed request falls back to the last good answer for fifteen;
     - a token DexScreener never answered is filled from pump.fun's own
       market activity, with liquidity marked unknown, not zero;
     - without liquidity, turnover decides whether a cap is backed;
     - nothing is ever made up where no source answered.
   ========================================================================== */

import { enrich, scoreQuality, pumpCoin, pumpCoins, normalizeCoin, fetchCoin, _dexMemForTests, _actMemForTests } from '../src/core.mjs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };
const is = (n, got, want) => (got === want ? ok(n) : no(n, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

const B58 = '123456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
const mint = i => 'E' + B58[i % 50] + B58[Math.floor(i / 50) % 50] + 'x'.repeat(33) + 'pump';
const pair = (m, o = {}) => ({
  baseToken: { address: m, symbol: 'T' }, liquidity: { usd: 50_000 }, volume: { h24: 120_000, h1: 5000 },
  priceChange: { m5: 1, h1: 2, h6: 3, h24: 4 }, priceUsd: '0.01', txns: { h24: { buys: 100, sells: 90 } }, ...o,
});
const toks = n => Array.from({ length: n }, (_, i) => ({ mint: mint(i), pc: {} }));

/* pump.fun's market activity for any mint, as its batch endpoint returns it */
const activity = () => ({
  '5m': { priceChangePercent: 0.5, volumeUSD: 900, numBuys: 9, numSells: 8 },
  '1h': { priceChangePercent: 2.5, volumeUSD: 9_000, numBuys: 90, numSells: 80 },
  '6h': { priceChangePercent: -3, volumeUSD: 40_000, numBuys: 400, numSells: 390 },
  '24h': { priceChangePercent: 12.5, volumeUSD: 150_000, numBuys: 1500, numSells: 1400 },
});

const real = globalThis.fetch;
let calls = 0, pumpCalls = 0, mode = 'ok', pumpMode = 'ok';
let jupCalls = 0;
globalThis.fetch = async (url, opts) => {
  /* Jupiter's token search sits between DexScreener and pump.fun's activity;
     here it has never heard of these mints, so the pump.fun path is what is
     tested (scripts/jupfeed.test.mjs covers the Jupiter one) */
  if (String(url).includes('jup.ag')) { jupCalls++; return new Response('[]', { status: 200 }); }
  if (String(url).includes('swap-api.pump.fun')) {
    pumpCalls++;
    if (pumpMode === 'refuse') return new Response('{}', { status: 429 });
    const { addresses } = JSON.parse(opts.body);
    return new Response(JSON.stringify(Object.fromEntries(addresses.map(a => [a, activity()]))), { status: 201 });
  }
  calls++;
  if (mode === 'refuse') return new Response('{"error":"rate limited"}', { status: 429 });
  const list = String(url).split('/').pop().split(',');
  /* mints starting E1 have no pair on DexScreener */
  const body = list.filter(m => !m.startsWith('E1')).map(m => pair(m));
  return new Response(JSON.stringify(body), { status: 200 });
};

try {
  console.log('\nreuse');
  {
    _dexMemForTests().clear(); _actMemForTests().clear();
    calls = 0; pumpCalls = 0;
    const a = toks(60);
    const hitA = await enrich(a);
    is('first pass asks DexScreener', calls, 2);
    is('…and pump.fun once, for the mints DexScreener has no pair for', pumpCalls, 1);
    is('…and enriches every token one way or the other', hitA, 60);
    calls = 0; pumpCalls = 0;
    const b = toks(60);
    const hitB = await enrich(b);
    is('a second pass within a minute asks DexScreener nothing', calls, 0);
    is('…and pump.fun nothing', pumpCalls, 0);
    is('…and enriches the same tokens', hitB, hitA);
    is('…with the same numbers', b[5].liq, a[5].liq);
  }

  console.log('\nrefused');
  {
    mode = 'refuse';
    const mem = _dexMemForTests();
    for (const v of mem.values()) v.at -= 5 * 60_000;       // stale, inside the fallback window
    calls = 0;
    const c = toks(60);
    const hitC = await enrich(c);
    is('stale answers are re-asked', calls > 0, true);
    is('a refused pass falls back to the last good answer', hitC > 0, true);
    is('…with liquidity, so nothing is scored unbacked for want of it', c[5].liq, 50_000);

    mem.clear(); _actMemForTests().clear();
    const e = toks(30);
    const hitE = await enrich(e);
    is('never answered by DexScreener: pump.fun’s own activity fills it', hitE, 30);
    is('…the colour, from pump.fun', e[0].pc.h24, 12.5);
    is('…the volume, from pump.fun', e[0].vol, 150_000);
    is('…buys and sells, from pump.fun', e[0].txns.buys + '/' + e[0].txns.sells, '1500/1400');
    is('…and liquidity marked unknown, not zero', e[0].liqUnknown === true && !e[0].liq, true);

    mem.clear(); _actMemForTests().clear();
    pumpMode = 'refuse';
    const f = toks(30);
    is('both refused, nothing remembered: no data, not zero-filled data', await enrich(f), 0);
    is('…the window stays null', f[0].pc.h24 === undefined || f[0].pc.h24 === null, true);
    mode = 'ok'; pumpMode = 'ok';
  }

  console.log('\nquality without liquidity: turnover decides');
  {
    const tk = (sym, i, mcap, vol) => ({ sym, mint: mint(i), mcap, vol, liqUnknown: true, grad: true, pc: {}, created: 0, lastTrade: Date.now() });
    const realCap = tk('FART', 1, 168_000_000, 12_000_000);
    const paper = tk('AROS', 2, 4_100_000_000, 40_000);
    const dead = tk('ZERO', 3, 900_000, 0);
    scoreQuality([realCap, paper, dead], 150, 'memecoin');
    is('a big cap that trades is backed', realCap.flags.includes('thin'), false);
    is('a $4B cap trading $40k a day is paper', paper.flags.includes('thin'), true);
    is('no volume at all is paper', dead.flags.includes('thin'), true);
  }

  console.log('\n"no pair" is an answer too');
  {
    _dexMemForTests().clear(); _actMemForTests().clear();
    await enrich(toks(60));
    calls = 0; pumpCalls = 0;
    await enrich(toks(60));
    is('mints without a pair are not re-asked every build', calls + pumpCalls, 0);
  }
} finally { globalThis.fetch = real; }

/* One coin by mint. pump.fun retired GET /coins/<mint> and then
   /coins-v2/<mint> (404 "Cannot GET" both), and every single-token lookup —
   boost box, /setup, Tap wars adds — lost its record without a word. Pinned:
   only the bulk route is asked, a hundred to a request, and a record for some
   other mint is not accepted as this one. */
console.log('\n  pump.fun, by mint');
{
  const M = mint(7);
  const coin = { mint: M, symbol: 'UDR', name: 'United', usd_market_cap: 5e8, complete: true, image_uri: '',
    volume_24h_usd: 250_000, volume_1h_usd: 9_000, canonical_pool_liquidity_usd: 6e6, price_usd: 0.5, price_change_24h_bps: -478 };
  let asked = [];
  const route = ({ pump = 'ok' } = {}) => async (url, init = {}) => {
    const u = String(url);
    if (!u.includes('pump.fun')) return new Response('[]', { status: 200 });     // enrichment: nothing to add
    asked.push(u);
    if (!u.endsWith('/coins-v2/mints') || init.method !== 'POST') return new Response('{"message":"Cannot GET"}', { status: 404 });
    if (pump === 'down') return new Response('', { status: 503 });
    const { mints } = JSON.parse(init.body);
    if (mints.length > 100) return new Response('', { status: 400 });
    if (pump === 'other') return new Response(JSON.stringify([{ ...coin, mint: mint(8) }]), { status: 200 });
    return new Response(JSON.stringify(mints.map(m => ({ ...coin, mint: m }))), { status: 200 });
  };
  try {
    globalThis.fetch = route();
    is('a coin resolves through the bulk route', (await pumpCoin(M) || {}).symbol, 'UDR');
    is('in one request, and no retired route is asked', asked.length, 1);

    asked = [];
    is('two hundred and fifty coins', (await pumpCoins(Array.from({ length: 250 }, (_, i) => mint(i + 1)))).size, 250);
    is('are three requests', asked.length, 3);

    globalThis.fetch = route({ pump: 'other' });
    is('a record for another mint is refused', await pumpCoin(M), null);
    globalThis.fetch = route({ pump: 'down' });
    is('down is null, not a throw', await pumpCoin(M), null);
    asked = [];
    is('not a mint', await pumpCoin('0xabc'), null);
    is('is not asked', asked.length, 0);

    globalThis.fetch = route();
    _dexMemForTests().clear(); _actMemForTests().clear();
    const t = await fetchCoin(M, '');
    is('fetchCoin builds the token from it', t && t.sym, 'UDR');
    is('with its market cap', t && t.mcap, 5e8);
    is('and pump.fun’s own day when nobody else answers', t && [t.liq, t.vol, t.pc.h24].join(), '6000000,250000,-4.78');
    is('the windows it does not have stay unmeasured', t && [t.pc.m5, t.pc.h1, t.pc.h6].join(), ',,');
    const bare = normalizeCoin({ mint: M, symbol: 'X', usd_market_cap: 1 });
    is('no 24h change on the record is null, not zero', bare.pc.h24, null);
  } finally { globalThis.fetch = real; }
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
