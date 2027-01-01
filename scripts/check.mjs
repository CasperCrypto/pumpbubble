/* Smoke test for a running pumpbubble instance — local or deployed.
 *
 *   node scripts/check.mjs                        # http://localhost:8787
 *   node scripts/check.mjs https://pumpbubble.fun
 *
 * Exits non-zero if anything essential is broken, so it can gate a deploy.   */

const BASE = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '');
let failed = 0;

const pass = (name, detail = '') => console.log(`  ok    ${name}${detail ? '  ' + detail : ''}`);
const fail = (name, why) => { failed++; console.log(`  FAIL  ${name}  ${why}`); };

async function get(path, ms = 45000) {
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(ms) });
  return { status: r.status, headers: r.headers, json: async () => r.json(), arrayBuffer: () => r.arrayBuffer(), r };
}

console.log('checking ' + BASE + '\n');

/* ------------------------------------------------------------- tokens */
let snap = null;
try {
  const t0 = Date.now();
  const res = await get('/api/tokens');
  const ms = Date.now() - t0;
  if (res.status !== 200) throw new Error('HTTP ' + res.status);
  snap = await res.json();

  if (!snap.ok || !Array.isArray(snap.tokens) || !snap.tokens.length) throw new Error('no tokens');
  pass('/api/tokens', `${snap.tokens.length} tokens in ${ms}ms`);

  /* the default feed must still be pump.fun — that is the product, and a
     silent switch to another source would change what the site is */
  if (snap.source !== 'pumpfun') fail('default source', 'expected pumpfun, got ' + snap.source);
  else pass('default source is pump.fun');
  /* pump.fun has refused servers since 2026-11-13 (Cloudflare challenge);
     the feed then reads its coins from Jupiter. Not a failure — the map is
     full — but worth seeing after every deploy. /api/health → pump says more. */
  if (snap.upstream === 'jupiter') pass('pump.fun feed', 'read from Jupiter — pump.fun is refusing servers');

  const withMcap = snap.tokens.filter(t => t.mcap > 0).length;
  const withSym  = snap.tokens.filter(t => t.sym && t.sym !== '?').length;
  const withImg  = snap.tokens.filter(t => t.img).length;
  const withChg  = snap.tokens.filter(t => t.pc && (t.pc.h1 || t.pc.h24)).length;

  /* the three fields the product is defined by */
  withMcap / snap.tokens.length > 0.98 ? pass('market caps', `${withMcap}/${snap.tokens.length}`)
    : fail('market caps', `only ${withMcap}/${snap.tokens.length}`);
  withSym / snap.tokens.length > 0.98 ? pass('tickers', `${withSym}/${snap.tokens.length}`)
    : fail('tickers', `only ${withSym}/${snap.tokens.length}`);
  withImg / snap.tokens.length > 0.90 ? pass('images', `${withImg}/${snap.tokens.length}`)
    /* zero is a different failure from a few: it means nothing was signed at
       all, which points at the signing secret rather than at the token data */
    : fail('images', withImg === 0
      ? 'none at all — the image signing secret is missing, check /api/health'
      : `only ${withImg}/${snap.tokens.length}`);
  withChg / snap.tokens.length > 0.80 ? pass('price change', `${withChg}/${snap.tokens.length}`)
    : fail('price change', `only ${withChg}/${snap.tokens.length} — DexScreener enrichment may be failing`);

  snap.age < 60000 ? pass('data freshness', snap.age + 'ms old')
    : fail('data freshness', snap.age + 'ms old — snapshot is stale');

  /* CLAUDE.md guardrail: gold must not eat the map */
  snap.goldShare <= 0.25 ? pass('gold share', (snap.goldShare * 100).toFixed(1) + '% of bubble area')
    : fail('gold share', (snap.goldShare * 100).toFixed(1) + '% — over the 25% cap, boosts are oversold');
} catch (e) {
  fail('/api/tokens', e.message);
}

/* -------------------------------------------------------------- image */
try {
  const t = snap?.tokens.find(x => x.img);
  if (!t) throw new Error('no image to test');
  const res = await get(t.img, 20000);
  const type = res.headers.get('content-type') || '';
  res.status === 200 && type.startsWith('image/')
    ? pass('image proxy', type)
    : fail('image proxy', `HTTP ${res.status} ${type}`);
} catch (e) {
  fail('image proxy', e.message);
}

/* signed proxy must refuse an unsigned URL, or it is an open relay */
try {
  const res = await get('/api/img?u=' + encodeURIComponent('https://example.com/x.png'), 15000);
  res.status === 403 ? pass('image proxy rejects unsigned URLs')
    : fail('image proxy is an OPEN RELAY', 'expected 403, got ' + res.status);
} catch (e) {
  fail('image proxy signature check', e.message);
}

/* ------------------------------------------------- pages to be found */
/* written out for search engines and assistants: one without its numbers answers 503 */
await Promise.all(['insiders', 'bitcoin-etf-flows', 'fund-bets', 'perp-traders', 'big-tech-spending', 'oil-tankers', 'price-predictions', 'insider/donald-trump', 'data'].map(async p => {
  try {
    const res = await get('/' + p, 25000), b = new TextDecoder().decode(await res.arrayBuffer()), t = (b.match(/<title>([^<]*)/) || [])[1] || '';
    res.status === 200 && !/undefined|NaN/.test(b) ? pass('page /' + p, t.slice(0, 70)) : fail('page /' + p, `HTTP ${res.status} ${t.slice(0, 60)}`);
  } catch (e) { fail('page /' + p, e.message); }
}));

/* ------------------------------------------------------- share cards */
/* The picture under every shared link. A cold one used to answer 502, and
   nothing said so: a preview that fails is simply missing on X. */
await Promise.all([['a leaderboard card', 'kind=table&source=smart&tf=h24'], ['a bubble card', 'kind=bubbles&source=pumpfun&tf=h24'], ['a number card', 'kind=fact&p=bitcoin-etf-flows']].map(async ([name, q]) => {
  try {
    const t = Date.now();
    const res = await get('/api/card?' + q, 30000);
    const type = res.headers.get('content-type') || '';
    const b = new Uint8Array(await res.arrayBuffer());
    res.status === 200 && type === 'image/png' && b[1] === 0x50 && b.length > 50_000
      ? pass(name, `${Math.round(b.length / 1024)} KB in ${((Date.now() - t) / 1000).toFixed(1)}s`)
      : fail(name, `HTTP ${res.status} ${type}, ${b.length} bytes — shared links have no picture`);
  } catch (e) {
    fail(name, e.message);
  }
}));

/* ------------------------------------------------------------- boosts */
try {
  const res = await get('/api/boosts');
  const j = await res.json();
  if (!j.ok) throw new Error('not ok');
  pass('/api/boosts', `${j.count} active, ${j.tiers.length} tiers`);
  j.treasury ? pass('treasury wallet configured', j.treasury.slice(0, 8) + '…')
    : fail('treasury wallet', 'not set — boosts cannot be sold (wrangler secret put TREASURY_WALLET)');
} catch (e) {
  fail('/api/boosts', e.message);
}

/* ------------------------------------------------------ one token by CA */
/* A token outside every warm feed has to resolve on its own. pump.fun
   retired GET /coins/<mint> and this was invisible for days: the boost box,
   /setup and Tap wars all said "no token found", while any token already on
   the map still resolved from the feed. Wrapped SOL is on no tab of ours and
   pump.fun's coin record names it, so it exercises the cold path. */
try {
  const res = await get('/api/token?mint=So11111111111111111111111111111111111111112', 20000);
  const j = await res.json();
  j.ok && j.token && j.token.sym
    ? pass('token lookup off the map', `$${j.token.sym} via ${j.from}`)
    : fail('token lookup off the map', `HTTP ${res.status} ${j.error || ''} — boost box, /setup and Tap wars adds are down`);
} catch (e) {
  fail('token lookup off the map', e.message);
}

/* ------------------------------------------------------------- swap */
/* /swap is the map's policy plus Jupiter's API in connect-src — no
   third-party script — and the map's own policy must not have moved. */
try {
  const res = await get('/swap?mint=So11111111111111111111111111111111111111112', 20000);
  const csp = res.headers.get('content-security-policy') || '';
  res.status === 200 && /script-src 'self' 'unsafe-inline';/.test(csp) && csp.includes('https://lite-api.jup.ag')
    && /frame-ancestors 'none'/.test(csp) && (csp.match(/default-src/g) || []).length === 1
    ? pass('/swap', 'own scripts only, Jupiter API, never framed')
    : fail('/swap', `HTTP ${res.status}, csp: ${csp.slice(0, 120)}`);
  const home = (await get('/', 20000)).headers.get('content-security-policy') || '';
  /connect-src 'self' https:\/\/\*\.google-analytics\.com https:\/\/\*\.analytics\.google\.com https:\/\/www\.googletagmanager\.com;/.test(home) && !home.includes('jup.ag')
    ? pass('map CSP still strict')
    : fail('map CSP', 'loosened: ' + home.slice(0, 120));
  const cfg = await (await get('/api/swap-config', 15000)).json();
  cfg.ok ? pass('/api/swap-config', (cfg.fee ? `Solana fee ${cfg.feeBps} bps` : 'no Solana fee account (JUP_REFERRAL)')
      + (cfg.evm && cfg.evm.fee ? `, EVM fee ${cfg.evm.feeBps} bps` : ', no EVM fee address (RELAY_FEE_RECIPIENT)'))
    : fail('/api/swap-config', 'not ok');
  csp.includes('https://api.relay.link') ? pass('/swap reaches Relay', 'Base, Ethereum, Robinhood Chain')
    : fail('/swap reaches Relay', 'connect-src is missing api.relay.link — EVM quotes would be blocked');
} catch (e) {
  fail('/swap', e.message);
}

/* ------------------------------------------------------------- health */
try {
  const j = await (await get('/api/health')).json();
  j.rpc ? pass('solana rpc configured') : fail('solana rpc', 'not set — payments cannot be verified');
  if (j.lastError) fail('last snapshot error', j.lastError);
} catch (e) {
  fail('/api/health', e.message);
}

/* ------------------------------------------------- the Charts tab */
/* one read of ten price histories: a missing one, an old one or a publisher
   that stopped answering shows here before anybody opens the tab */
try {
  const j = await (await get('/api/charts')).json(), min = Math.round((Date.now() - (j.at || 0)) / 6e4);
  if (!j.ok || !Array.isArray(j.assets) || j.assets.length < 10) fail('/api/charts', j.error || `${(j.assets || []).length} of 10 charts`);
  else if (min > 60) fail('/api/charts', `prices are ${min} min old`);
  else pass('/api/charts', `${j.assets.length} charts, ${j.events.length} events, ${min} min old${j.odds ? `, Fed odds ${Math.round(j.odds.odds[0].p * 100)}%` : ', NO Fed odds'}${j.failed ? ' — not read: ' + j.failed.join('; ') : ''}`);
} catch (e) {
  fail('/api/charts', e.message);
}

/* ------------------------------------------------- the Research tab */
/* six views of public records; one that cannot be read, or an old copy standing
   in for it, is said here. Just after a first deploy they need a few minutes. */
await Promise.all(['funds', 'traders', 'tech', 'energy', 'startups', 'reports'].map(async v => {
  try {
    const j = await (await get('/api/research?view=' + v)).json();
    const n = !j.ok ? 0 : { funds: () => j.markets.length, traders: () => j.read, tech: () => j.cos.length, energy: () => j.prices.length, startups: () => j.n, reports: () => j.reports.length }[v]();
    if (!j.ok) fail('research ' + v, j.error || 'no answer');
    else if (!n) fail('research ' + v, 'nothing read yet');
    else pass('research ' + v, `${n} ${{ funds: 'markets', traders: `of ${j.of} accounts`, tech: 'companies', energy: 'prices' + (j.ships ? '' : ', NO shipping'), startups: `raises, ${j.waiting} filings to go`, reports: `reports, ${j.papers && j.papers.length} papers` }[v]}${j.old ? ' — an old copy' : ''}`);
  } catch (e) { fail('research ' + v, e.message); }
}));

/* ------------------------------------------------- the bot's buy alerts */
/* On 2026-12-22 every Solana endpoint refused the watcher and 23 groups had no
   buys, while every check here passed. Just after a deploy the watcher may
   need a minute or two for its first read. */
try {
  const j = await (await get('/api/tg/status')).json();
  const s = j && j.sol;
  if (!s && j && j.enabled && j.mints) fail('buy alerts', 'the watcher does not answer');       // passed as "nobody follows a token" through the outage of 2026-12-29
  else if (!s || !s.tokens) pass('buy alerts', 'nobody follows a Solana token');
  else if (s.lastReadS != null && s.lastReadS < 300) pass('buy alerts', `${s.tokens} tokens read ${s.lastReadS}s ago via ${s.rpc}`);
  else fail('buy alerts', `${s.tokens} tokens, last read ${s.lastReadS == null ? 'never' : s.lastReadS + 's ago'} — ${s.error || 'no error given'}`);
} catch (e) {
  fail('/api/tg/status', e.message);
}

/* ------------------------------------------ the free plan's daily limits */
try {
  const b = (await (await get('/api/health/do')).json()).busy, n = x => Math.round(x).toLocaleString('en-US');
  if (!b) pass('storage limits', 'not measured here');
  else if (!b.read) fail('storage limits', 'every object refuses: ' + ((Object.values(b.objects || {})[0] || {}).error || 'no reason given'));
  else (b.reqs < b.reqsFree * .85 && b.gbs < b.gbsFree * .85 ? pass : fail)('storage limits', `${n(b.reqs)} of ${n(b.reqsFree)} requests, ${n(b.gbs)} of ${n(b.gbsFree)} run time today`);
} catch (e) {
  fail('/api/health/do', e.message);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
