/* ==========================================================================
   pumpbubble.fun — HTTP API, shared by the Worker and the local dev server.
   Written against web-standard Request/Response, which Node 22 and Workers
   both provide, so there is exactly one implementation of every route.
   ========================================================================== */

import { tapGate, nextDay, FREE_TIER } from './tapgate.mjs';
import { spent, DAY_REQS, DAY_GBS } from './dometer.mjs';
import { once } from './once.mjs';
import { ownTf } from './traders.mjs';
import { tfetch } from './tfetch.mjs';
import { artPack, PACK_MAX } from './artpack.mjs';
import { tgPolling } from './tgpoll.mjs';
import { sponsoredDm } from './audience.mjs';
import { cleanMessage, fill as fillMessage, MEDIA_MAX } from './announce.mjs';
import { buildSnapshot, verifyUrl, isMint, isCA, isEvmAddr, fetchCoin, fetchSolPrice, clean,
         signUrl, enrich, resolveAnyToken, dexStatus, _dexMemForTests, fastImage } from './core.mjs';
import { embedConfig, safeAccent } from './embed.mjs';
import { pumpJoin, buyConfig, swapConfig } from './refs.mjs';
import { pctLabel, mcapLabel, TF_LABEL, TF_SHORT, CARD_W } from './card.mjs';
import { sharePage, page, logoDataUri } from './share.mjs';
import { seedFor } from './bubblecard.mjs';
import { boardSpec, tokenSpec, bubbleSpec } from './cardspecs.mjs';
import { cardSvg } from './cardrender.mjs';
import { offensive } from './decent.mjs';
/* png.mjs reaches its WASM and font through wrangler's [[rules]], which Node
   cannot load, so it is imported on the first card rather than at startup.
   As a static import it stopped `npm run dev` from starting at all (since
   2026-10-01). esbuild bundles a literal dynamic import into the Worker. */
let pngMod = null;
/* what each data page (src/datapages.mjs) is written from: the same copy its tab is served */
async function pageData(ctx, path) {
  const P = DATA_PAGES[path];
  if (P.view) {
    const ask = (fn, ...a) => { if (!fn) throw new Error('not here'); return within(fn(...a), 9000, null); };
    return researchPayload(P.view, { desk: x => ask(ctx.desk, 'view', x), traders: () => ask(ctx.liq, 'best'), notes: ctx.notes || null });
  }
  if (path === '/insiders') {
    const s = await snapshot(ctx, sourceOf('insiders'));
    return { rows: (s.tokens || []).map(t => t.ins).filter(Boolean), lag: (s.insiders && s.insiders.lag) || null };
  }
  const e = (await snapshot(ctx, sourceOf('etf'))).etf || {};
  return { asset: (e.assets || []).find(a => a.sym === 'BTC') || null, credit: e.credit || null };
}
/* One famous person's whole record. The feed holds their newest few rows; the rest
   is one question to the Insiders object, kept ten minutes at the edge. */
async function insiderRecord(ctx, slug) {
  const p = insiderPeople((await pageData(ctx, '/insiders')).rows).find(x => x.slug === slug);
  if (!p) return null;
  const kept = ctx.notes ? await ctx.notes.get('person-' + slug) : null;
  if (kept && Date.now() - kept.t < 600_000) return { ...p, rows: kept.rows };
  const keys = [...new Set(p.rows.map(r => r.src + ':' + r.who))].slice(0, 3);
  const more = ctx.insiders ? (await Promise.all(keys.map(key => within(ctx.insiders('person', { key }), 6000, null).catch(() => null)))).flatMap(d => (d && d.rows) || []) : [];
  const rows = [...new Map([...more, ...p.rows].filter(r => r && r.id).map(r => [r.id, r])).values()];
  if (ctx.notes && more.length) await ctx.notes.put('person-' + slug, { t: Date.now(), rows: rows.slice(0, 200) }, 3600);
  return { ...p, rows };
}
/* one dated sentence a data page, for llms.txt and the assistants */
async function todaysFacts(ctx) {
  const now = Date.now();
  const all = await Promise.all(Object.entries(DATA_PAGES).map(([p, P]) =>
    within(pageData(ctx, p).then(d => { const f = d && P.fact(d, now); return f ? { path: p, text: f.text, as: f.as } : null; }).catch(() => null), 5000, null)));
  return all.filter(Boolean);
}
/* every address on the sitemaps, for IndexNow */
export async function allPaths(ctx) {
  const [k, i] = await Promise.all([snapshot(ctx, sourceOf('kols-all')).catch(() => null), pageData(ctx, '/insiders').catch(() => null)]);
  return sitePaths([...new Set(((k && k.tokens) || []).map(t => kolSlug(t.sym)).filter(Boolean))], insiderPeople(i && i.rows).map(p => p.slug));
}
const svgToPng = async (svg, w) => (pngMod || (pngMod = await import('./png.mjs'))).svgToPng(svg, w);

/* A card's picture. Drawn in the CardDO, which has the outbound calls and the CPU
   this request does not (src/cardrender.mjs); drawn here only where there is no
   such object or it is refusing. Kept at the edge, a card with pictures missing
   for a minute only, so one bad gateway does not blank it for everyone. */
const CARD_LOOK = 'v6';        // bump when the design changes: old pictures are not served again
async function cardResponse(ctx, url, key, spec, ttl = 600) {
  const store = globalThis.caches && globalThis.caches.default;
  const ck = new Request(url.origin + '/api/card/' + CARD_LOOK + '/' + key.map(k => encodeURIComponent(String(k))).join('/'));
  if (store) {
    const hit = await store.match(ck);
    if (hit) {
      /* The zone's browser-cache setting rewrites cache-control on a cached
         answer to four hours, so a card with a picture missing would sit in
         somebody's browser all evening. Ours is put back. */
      const h = new Headers(hit.headers);
      h.set('cache-control', 'public, max-age=' + (+hit.headers.get('x-ttl') || 60));
      return new Response(hit.body, { status: 200, headers: h });
    }
  }
  let png = null, missing = 0;
  if (ctx.env && ctx.env.CARDS) {
    try {
      const stub = ctx.env.CARDS.get(ctx.env.CARDS.idFromName('share'));
      const r = await tfetch('https://cards/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(spec) },
        25000, (u, i) => stub.fetch(u, i));
      if (r.ok && /image\/png/.test(r.headers.get('content-type') || '')) {
        missing = +r.headers.get('x-missing') || 0;
        png = await r.arrayBuffer();
      }
    } catch { /* drawn here instead */ }
  }
  if (!png) {
    const via = ctx.fetchImage ? (u => ctx.fetchImage(u, IMG_TTL)) : null;
    const out = await cardSvg(spec, t => logoDataUri(t, via));
    missing = out.missing;
    png = await svgToPng(out.svg, CARD_W);
  }
  const keep = missing ? Math.min(60, ttl) : ttl;
  const res = new Response(png, { headers: {
    'content-type': 'image/png', 'cache-control': 'public, max-age=' + keep, 'x-ttl': String(keep), 'access-control-allow-origin': '*',
  } });
  if (store) await store.put(ck, res.clone());
  return res;
}
import { creds as xCreds, KEY as XBOT_KEY, topMovers, build as buildPost } from './xbot.mjs';
import {
  enabled as tgEnabled, webhookSecret as tgWebhookSecret, handleUpdate as tgUpdate,
  onTrade as tgTrade, ensureWebhook as tgEnsure, status as tgStatus, broadcast as tgBroadcast, notifyPaid as tgNotifyPaid, tokenLinks as tgTokenLinks, setChannel as tgSetChannel,
  warPreview as tgWarPreview, postsPreview as tgPostsPreview, syncHelius as tgSyncHelius, groupList as tgGroups, limits as tgLimits, putLimits as tgPutLimits, pauseGroup as tgPauseGroup, resumeGroup as tgResumeGroup, leaveGroup as tgLeaveGroup, tracked as tgTracked,
} from './tgbot.mjs';
import { leads as outreachLeads } from './outreach.mjs';
import { deliveryAuth as heliusAuth } from './helius.mjs';
import { WARS_KEY, WAR_HOUR, WAR_COINS } from './buywars.mjs';
import { solPolling } from './solwatch.mjs';
import { sweepCasinos, loadHot as loadCasinoHot, totals as casinoTotals } from './casinos.mjs';
import { discover } from './rhchain.mjs';
import { SWITCHES, loadSwitches, setSwitch, flippedAt } from './feedswitch.mjs';
import { gateState } from './gate.mjs';
import { refreshUniverse, sweep as baseSweep, seed as baseSeed, loadCache as baseCache } from './basechain.mjs';
import { refreshFlows } from './flows.mjs';
import { buildTrending, mergeMovers, TREND_SOURCES } from './trending.mjs';
import { buildSignals, signalStats, briefFacts, SIG_SOURCES } from './signals.mjs';
import { getBrief, briefOn } from './aibrief.mjs';
import { pumpTrending } from './pumptrend.mjs';
import { POSTS_KEY } from './groupnews.mjs';
import { withoutBlock } from './limits.mjs';
import { GOLD_USD as TAP_GOLD_USD, AD_SLOTS as TAP_AD_SLOTS, BOT_BONUS } from './taps.mjs';
import { adminEnabled, adminPath, authed, adminPage,
         lockedOut, noteFailure, clearFailures } from './admin.mjs';
import { loadRegistry as rhRegistry, seed as rhSeed } from './rhchain.mjs';
import { loadWindows, applyWindows, refreshWindows } from './stockwin.mjs';
import {
  loadWindows as loadCryptoWin,
  applyWindows as applyCryptoWin,
  refreshWindows as refreshCryptoWin,
} from './cryptowin.mjs';
import { SOURCES, DEFAULT_SOURCE, sourceOf, aliasOf, publicSources, setCoingeckoKey, stockSyms, refreshStockList } from './sources.mjs';
import { gpuBoard, computeCgIds, gpuFeed, HIST_KEY as GPU_HIST_KEY } from './compute.mjs';
import { mapPayload } from './computemap.mjs';
import { researchPayload, VIEWS as DESK_VIEWS } from './desk.mjs';
import { chartsPayload, fedOdds, savedMine, cleanEvent, gaps as chartGaps, ASSETS as CHART_ASSETS, CATS as CHART_CATS } from './why.mjs';
import { MINERALS } from './minerals.mjs';
import { MINERAL_SITES } from './mineralsites.mjs';
import { checkLaunch, imageType, EXT, MAX_IMG, MAX_DEV_BUY, contentId, metadata, isKey, b64dec, b64enc, parseTx, checkCreateTx, signed,
         rpcUrl, rpc, simulateCost, costCap, buildCreateTx, verifyLaunch, pinFile, ownLinks, checkLinks, linksMessage, verifySig, b58dec,
         slugFrom, subOf, siteUrl } from './launch.mjs';
import { tokenPage, TOKEN_CSP } from './tokenpage.mjs';
import { pumpCoin, pumpStatus, jupStatus, feedVia } from './core.mjs';
import { searchPeople, lookupTrader, withBoards, cleanQuery } from './traderlookup.mjs';
import { activityStatus } from './activity.mjs';
import { setJupKey } from './jupfeed.mjs';
import { readCards, mergePulls, cardsBoard, cardsOn } from './cards.mjs';
import { etfView, etfOn, KEY as ETF_KEY } from './etfflows.mjs';
import { calendarData } from './calendar.mjs';
import { isSeoPath, kolsPage, kolPage, callersPage, tradersPage, trendingPage, robinhoodPage, gpuPage, whyPage, fedOddsPage, botPage, aiPage, privacyPage, warsPage, sitemapPeople, sitePaths, llmsTxt, setGa, slug as kolSlug } from './pages.mjs';
import { pageMarkdown } from './markdown.mjs';
import { mcpRoute } from './mcp.mjs';
import { DATA as DATA_PAGES, people as insiderPeople, insiderPage, dataPage } from './datapages.mjs';
import { renderMarketPage, marketTable, marketSummary, marketJsonLd,
         boardTable, boardSummary, boardJsonLd } from './seo.mjs';
import { resolveReferral, statement, getAffiliate, isCode } from './affiliates.mjs';
import { revenueReport, launchFunnel } from './revenue.mjs';
import { shouldCount, record, recordTabs, dueForFlush, flush as flushStats, summary as statsSummary } from './stats.mjs';
import { board, priceFor, standing, countClick, bidsAsBoostSpend,
         FLOOR_SOL, INCREMENT_SOL } from './bids.mjs';
import {
  TIERS, tierOf, createOrder, signOrder, readOrder, findPayment,
  activeBoosts, activateBoost, applyBoosts, goldShare, bonusFromSpend, spendForBonus,
  addPending, listPending, paidNow, sweepPayments, settleByHand, ORDER_TTL_MS, AD_TIERS, AD_QUEUE_DAYS, adSchedule,
  paymentRpcs, payRpcStatus, scanStatus, recentPayments, rpc as payRpc,
} from './boosts.mjs';

const SNAPSHOT_TTL = 10_000;      // pump.fun poll interval
const STALE_OK     = 120_000;     // serve stale rather than fail
const IMG_TTL      = 604_800;     // a token's art never changes: cache a week
const GOLD_CAP     = 0.25;        // hard ceiling on paid share of bubble area
const VIEW_N       = 100;         // bubbles the default desktop view shows

/* Gold share has to be measured against what is actually on screen. Measuring
   it across all 300 fetched tokens would dilute it and quietly allow
   over-selling, so use the default view — the top VIEW_N by market cap — plus
   any boosted token, which is pinned into the view wherever its cap sits. */
function visibleSet(tokens, byMint) {
  const top = [...tokens].sort((a, b) => b.mcap - a.mcap).slice(0, VIEW_N);
  const have = new Set(top.map(t => t.mint));
  for (const t of tokens) if (byMint.has(t.mint) && !have.has(t.mint)) top.push(t);
  return top;
}

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    ...extra,
  },
});

/* The map's feed, re-fetched every 15 s by every open tab, carried floats at
   full double precision — `23.293830063317497` for a 24h change, `ageH`,
   `mcLiq`, audit shares — about a fifth of the payload as noise. Seven
   significant digits keeps every figure exactly as drawn (and a $0.00000110
   price intact); integers, ids and timestamps pass untouched. Rounding a
   measured number is not inventing one. */
export const roundFloat = (k, v) => (typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v)) ? +v.toPrecision(7) : v;
const jsonCompact = (body, status = 200, extra = {}) => new Response(JSON.stringify(body, roundFloat), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    ...extra,
  },
});

/* ---------------------------------------------------------- rate limiting */
/* Per-isolate, in memory. Deliberately not KV: a limiter that writes to KV can
   be used to exhaust the very quota it protects. This stops the obvious abuse
   (one client hammering one colo) at zero cost. The real edge-wide limit
   belongs in a Cloudflare Rate Limiting rule — see docs/security.md. */
const hits = new Map();
function rateLimit(req, bucket, max, windowMs) {
  const ip = req.headers.get('cf-connecting-ip')
    || req.headers.get('x-forwarded-for')
    || 'local';
  const key = bucket + ':' + ip;
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now > rec.reset) {
    hits.set(key, { n: 1, reset: now + windowMs });
    if (hits.size > 10000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    return null;
  }
  if (++rec.n > max) {
    return json({ ok: false, error: 'slow down — too many requests' }, 429,
      { 'retry-after': String(Math.ceil((rec.reset - now) / 1000)) });
  }
  return null;
}

/* ------------------------------------------------------- snapshot cache */
/* One fetch per TTL per isolate, with in-flight de-duplication so a burst of
   visitors cannot fan out into a burst of pump.fun calls. */
/* One cache per mode: graduated and bonding are separate feeds with different
   lifetimes, and a shared cache would have them evicting each other every poll. */
const caches = new Map();

/* Market data for boosted tokens that are not in the feed being shown.

   A boost is bought for a small token, and small is exactly what does not make
   pump.fun's top-cap pages — so the paid bubble is re-added below, from the
   boost record. That record holds what was paid, not what the token is doing,
   and for a long time the re-added bubble therefore carried a hardcoded zero
   change and zero volume. It rendered as a confident "+0.00%" on the token the
   site most wants people to look at, and would now mint share cards saying the
   same. DexScreener has the real figures; they just were never asked for.

   Cached separately from the snapshot because the re-add happens per request,
   after it. One upstream call a minute for a handful of paid mints. */
/* Which feeds the ranked card is allowed to draw from, and what it calls them.
   A table rather than free text out of the query string: the value reaches the
   rasteriser and is printed onto an image that carries our domain. */
const BOARD_SRC = { pumpfun: 'pumpfun', majors: 'majors', stocks: 'stocks', robinhood: 'robinhood', base: 'base', trending: 'trending', compute: 'compute',
  smart: 'smart', 'smart-daily': 'smart-daily', 'smart-weekly': 'smart-weekly', 'smart-monthly': 'smart-monthly',
  traders: 'traders-daily', 'traders-daily': 'traders-daily', 'traders-weekly': 'traders-weekly', 'traders-monthly': 'traders-monthly', 'traders-all': 'traders-all',
  callers: 'callers-weekly', 'callers-daily': 'callers-daily', 'callers-weekly': 'callers-weekly', 'callers-monthly': 'callers-monthly',
  kols: 'kols-all', 'kols-all': 'kols-all', 'kols-1m': 'kols-1m', 'kols-1w': 'kols-1w', 'kols-1d': 'kols-1d' };
const MOVERS_TITLE = { pumpfun: 'Top movers on pump.fun', majors: 'Top movers in crypto', stocks: 'Biggest movers in stocks',
  robinhood: 'Top movers on Robinhood Chain', base: 'Top movers on Base', compute: 'Top movers in AI compute' };
const TEN_TITLE = {
  smart: 'What top traders hold',
  'smart-daily': 'What today\u2019s top traders hold', 'smart-weekly': 'What this week\u2019s top traders hold',
  'smart-monthly': 'What this month\u2019s top traders hold',
  trending: 'Trending right now',
  pumpfun: 'Biggest on pump.fun',
  majors: 'Biggest in crypto',
  stocks: 'Biggest companies',
  robinhood: 'Biggest on Robinhood Chain',
  base: 'Biggest on Base',
  compute: 'Biggest AI compute tokens',
};
const TEN_SHARE = {
  smart: 'What pump.fun\u2019s best traders are holding right now',
  'smart-daily': 'What today\u2019s top pump.fun traders are holding',
  'smart-weekly': 'What this week\u2019s top pump.fun traders are holding',
  'smart-monthly': 'What this month\u2019s top pump.fun traders are holding',
  'kols-all': 'Who pump.fun pays to call coins — and what their followers made',
  'kols-1m': 'Who pump.fun paid to call coins this month — and what their followers made',
  'kols-1w': 'Who pump.fun paid to call coins this week — and what their followers made',
  'kols-1d': 'Who pump.fun paid to call coins today — and what their followers made',
  'callers-daily': 'The best callers on pump.fun today — by how often their calls reach 2×',
  'callers-weekly': 'The best callers on pump.fun this week — by how often their calls reach 2×',
  'callers-monthly': 'The best callers on pump.fun this month — by how often their calls reach 2×',
  'traders-daily': 'Who actually banked on pump.fun today — realized profit, not paper gains',
  'traders-weekly': 'Who actually banked on pump.fun this week — realized profit, not paper gains',
  'traders-monthly': 'Who actually banked on pump.fun this month — realized profit, not paper gains',
  'traders-all': 'Who actually banked on pump.fun, all time — realized profit, not paper gains',
  trending: 'Trending right now — the top 10, across every chain',
  pumpfun: 'The top 10 on pump.fun right now',
  majors: 'The top 10 in crypto right now',
  stocks: 'The top 10 stocks right now',
  robinhood: 'The top 10 on Robinhood Chain right now',
  base: 'The top 10 on Base right now',
};

/* The ten the card draws: the tab's own order, not a re-ranking of it — that
   order is the product. Only rows whose window was actually measured, because
   a bubble with no percentage has nothing to say and the card would print a
   dash where the number is the point. */
function pickTen(tokens, tf) {
  /* nobody's slur goes on a picture with our name on it (src/decent.mjs) */
  tokens = (tokens || []).filter(t => t && t.sym && !t.quiet && !offensive(t.sym) && !offensive(t.xh));
  if (tokens.some(t => t.kind === 'caller')) return tokens.filter(t => t.caller).slice(0, 10);
  if (tokens.some(t => t.kind === 'kol')) return tokens.filter(t => t.kol).slice(0, 10);
  return tokens
    /* `!= null` first — Number(null) is 0, which is finite, and would have put
       an unmeasured window on the card's share page as "+0%" */
    .filter(t => t.solid !== false && t.pc && t.pc[tf] != null && Number.isFinite(Number(t.pc[tf])))
    .slice(0, 10);
}

const BOARD_TITLE = {
  pumpfun: 'Top movers on pump.fun today',
  majors: 'Top movers in crypto today',
  stocks: 'Biggest movers in stocks today',
  robinhood: 'Top movers on Robinhood Chain today',
  base: 'Top movers on Base today',
  trending: 'Trending right now across every chain',
};

/* How long a collapsed build waits before trying again. Short, because it
   means an upstream is unwell rather than a market genuinely emptying. */
const EMPTY_RETRY_MS = 20_000;
const HOLD_MS = 3 * 60_000;         // how long a fuller build outranks a thin one (see snapshot())

const boostMkt = new Map();
const BOOST_MKT_TTL = 60_000;

const KV_SNAP_EVERY = 15 * 60_000;   // a shared feed's KV copy, at most this often (see snapshot())
const cacheFor = mode => {
  if (!caches.has(mode)) caches.set(mode, { at: 0, data: null, err: null });
  return caches.get(mode);
};

/* Older links said mode=graduated|bonding. Keep them working rather than
   breaking every embed and bookmark that already exists. */
const LEGACY_MODES = { graduated: 'pumpfun', bonding: 'bonding', all: 'pumpfun' };

function resolveSource(url) {
  const q = url.searchParams.get('source') || '';
  if (SOURCES[q]) return SOURCES[q];
  /* a link to the tab, with no period in it, is the daily board */
  if (q === 'traders') return SOURCES['traders-daily'];
  if (q === 'callers') return SOURCES['callers-weekly'];
  if (q === 'kols' || q === 'kol' || q === 'rewards' || q === 'payouts') return SOURCES['kols-all'];
  /* names people type (launchpads, crypto, casino…): without this the API
     answered ?source=launchpads with the pump.fun feed under a 200 — the
     alias table existed and only sourceOf() read it */
  const alias = aliasOf(q);
  if (alias) return alias;
  const legacy = LEGACY_MODES[url.searchParams.get('mode') || ''];
  return SOURCES[legacy] || SOURCES[DEFAULT_SOURCE];
}

/* Locate one token for a share card. Goes through the same feed the map is
   built from rather than a source directly, so a card carries the merged
   figures - boosts, and the long windows filled in by cron - instead of the
   raw upstream row, which has neither. */
async function findToken(ctx, origin, { mint, sym, srcId }) {
  const order = srcId ? [srcId] : (mint ? ['pumpfun'] : ['majors', 'stocks', 'pumpfun']);
  for (const id of order) {
    if (!sourceOf(id)) continue;
    try {
      const r = await handle(new Request(origin + '/api/tokens?source=' + id), ctx);
      if (!r || !r.ok) continue;
      const j = await r.json();
      const list = (j && j.tokens) || [];
      const hit = mint
        ? list.find(t => t.mint === mint)
        : list.find(t => String(t.sym || '').toUpperCase() === sym);
      if (hit) return { t: hit, srcId: id };
    } catch { /* try the next source */ }
  }
  /* A mint the map does not currently rank is still a real token. */
  if (mint && isMint(mint)) {
    try {
      const t = await fetchCoin(mint, ctx.env.IMG_SECRET);
      if (t) return { t, srcId: 'pumpfun' };
    } catch { /* fall through */ }
  }
  return null;
}

/* ---------------------------------------------------------- hidden tokens */
/* The operator's hide list, read through a 30s per-isolate cache so a map
   poll does not cost a KV read. Busted on this isolate by the console. */
let hiddenCache = { at: 0, set: new Set() };
async function hiddenSet(ctx) {
  if (Date.now() - hiddenCache.at < 30_000) return hiddenCache.set;
  try {
    const list = (await ctx.store.get('hidden')) || [];
    hiddenCache = { at: Date.now(), set: new Set(list.map(h => h.key)) };
  } catch { hiddenCache.at = Date.now(); }
  return hiddenCache.set;
}
const isHidden = (set, t) => set.size > 0 && t && (set.has(t.addr || '') || set.has(t.mint || '') || set.has(String(t.addr || '').toLowerCase()));

/* ---------------------------------------------------------- the rail fill */
/* What fills the rail when nothing is sold: the top of the Trending tab.
   Not ads and never labelled as ads — each row carries its rank and its move
   and the page tags it "trending".

   **This never builds a snapshot.** The first version raced `snapshot()`
   against 1.5 seconds, and lost four times in five: every `/api/ads` lands on
   whatever isolate Cloudflare picks, a cold one has no trending in memory, and
   composing that tab is four feeds plus three pump.fun calls — far more than a
   second and a half. So the rail shipped empty placeholders to most visitors,
   which is exactly the thing it was built to stop. It reads what is already
   warm instead: this isolate's trending snapshot if it has one, else the
   shared KV copy the cron refreshes every five minutes, and it keeps the
   derived rows for a minute so a busy isolate reads KV once. Stale by a few
   minutes is the right trade for a strip of logos; empty is not. */
let fillCache = { at: 0, rows: [] };
async function railFill(ctx) {
  const now = Date.now();
  if (fillCache.rows.length && now - fillCache.at < 60_000) return fillCache.rows;
  let snap = cacheFor('trending').data;
  if (!snap || !snap.tokens || !snap.tokens.length) {
    try { snap = await ctx.store.get('snap:trending'); } catch { snap = null; }
  }
  const hid = await hiddenSet(ctx);
  const rows = ((snap && snap.tokens) || [])
    .filter(t => t && t.sym && t.solid !== false && !isHidden(hid, t))
    .slice(0, 14)
    .map(t => ({
      key: t.addr || t.mint || t.id, mint: t.mint || '', addr: t.addr || '', chain: t.chain || '',
      sym: t.sym, img: t.img || '',
      pc: t.pc && Number.isFinite(t.pc.h24) ? t.pc.h24
        : (t.pc && Number.isFinite(t.pc.h1) ? t.pc.h1 : null),
      rank: t.via === 'pump' ? (t.rank || 0) : 0,
    }));
  if (rows.length) fillCache = { at: now, rows };
  return rows;
}

/* ------------------------------------------------------ the swap's lists */
/* The swap page's "on the map" list for an EVM chain: that tab's tokens as the
   map already holds them — this isolate's snapshot, else the shared KV copy —
   never a build. The map has done the hard part on these chains already: one
   survivor per ticker, chosen by pool depth. A token search there cannot do
   that — Relay's search for PONS on Robinhood Chain lists five clones before
   the real one, and its index does not carry the real one at all. Most
   traded first; the chain's own money (wrapped ETH, dollars) is what a buyer
   pays with, so it is left out. */
const SWAP_LIST_SRC = { base: 'base', robinhood: 'robinhood' };
const SWAP_MONEY = /^(W?ETH|USDC|USDBC|USDT|USDG|DAI|USDE|PYUSD|RLUSD)$/i;
const swapLists = {};
async function swapList(ctx, chain) {
  const sid = SWAP_LIST_SRC[chain];
  const now = Date.now(), c = swapLists[chain];
  if (c && now - c.at < 60_000) return c.rows;
  let snap = cacheFor(sid).data;
  if (!snap || !snap.tokens || !snap.tokens.length) {
    try { snap = await ctx.store.get('snap:' + sid); } catch { snap = null; }
  }
  const hid = await hiddenSet(ctx);
  const rows = ((snap && snap.tokens) || [])
    .filter(t => t && t.addr && t.sym && t.solid !== false && !isHidden(hid, t) && (t.chain || chain) === chain && !SWAP_MONEY.test(t.sym))
    .sort((a, b) => (b.vol || 0) - (a.vol || 0))
    .slice(0, 30)
    .map(t => ({
      addr: String(t.addr).toLowerCase(), chain, sym: t.sym, name: t.name || '', img: t.img || '',
      mcap: t.mcap || 0, liq: t.liq || 0, vol: t.vol || 0, price: t.price || 0,
      pc: t.pc && Number.isFinite(t.pc.h24) ? t.pc.h24 : null,
    }));
  if (rows.length) swapLists[chain] = { at: now, rows };
  return rows;
}

/* ------------------------------------------------------------- Tap wars */
/* The arena is one Durable Object, and every visitor's map poll would be a
   request to it, out of the 100,000 a day every object shares. So the site
   asks through a gate (src/tapgate.mjs) that keeps the board for a few seconds,
   shares it between copies of the site, and turns away what would only be
   refused. A tapper sees their count land: a tap's answer brings the board. */
const gates = new WeakMap(), arenaSlot = {};
function gateOf(ctx) {
  if (ctx.gate) return ctx.gate;
  if (!gates.has(ctx.arena)) gates.set(ctx.arena, tapGate());
  return gates.get(ctx.arena);
}
async function arenaState(ctx, max = 60_000) {
  if (!ctx.arena) return null;
  return once(arenaSlot, () => gateOf(ctx).state(ctx.arena, { max, keep: keepOf(ctx) }), { keep: keepOf(ctx) });
}
const tapsMoved = ctx => { gateOf(ctx).forget(); cacheFor('taps').at = 0; };
const tapsPaused = until => json({ ok: false, error: 'Tap wars is paused until 00:00 UTC. Your taps so far are kept.', rest: until }, 503);
/* what the object said when it could not be asked */
const tapsDown = e => (FREE_TIER.test(String((e && e.message) || e)) ? tapsPaused(nextDay(Date.now())) : json({ ok: false, error: 'Tap wars did not answer, try again in a moment' }, 503));
function ipOf(req) {
  return req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local';
}
/* one IPv6 home is a whole /64, and would otherwise be as many tappers as it likes */
function ipNet(req) {
  const ip = ipOf(req);
  return ip.includes(':') && !ip.includes(',') ? ip.split('::')[0].split(':').slice(0, 4).join(':') + '::/64' : ip;
}
const TAP_KEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$|^0x[0-9a-f]{40}$/;
function tapUrl(r) {
  return r.mint ? 'https://pump.fun/coin/' + r.mint
    : 'https://dexscreener.com/' + encodeURIComponent(r.chain || 'ethereum') + '/' + r.addr;
}
const fmtTaps = n => n >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1) + 'k' : String(n);

/* The tab's tokens: the arena's rows, with price change and volume from
   DexScreener so the colour stays honest — size is taps, colour is still the
   market. Enrichment is cached a minute per token; the tap counts are not. */
const tapMkt = new Map();
/* Tap wars' prizes are for tokens that give something back; a purchase opens
   them at once (the hourly read of the ledger is the backup). */
async function openPrizes(ctx, sales) {
  const paid = paidNow(sales || []);
  if (!ctx.arena || !paid.length) return;
  await ctx.arena('home', { paid }).catch(() => null);
  tapsMoved(ctx);
}
async function tapsSnapshot(ctx) {
  const st = await arenaState(ctx, 8000);
  const rows = (st && st.tokens) || [];
  const tokens = rows.map(r => ({
    id: (r.chain && r.chain !== 'solana' ? r.chain + ':' : '') + r.key,
    chain: r.chain || 'solana', mint: r.mint || '', addr: r.addr || '',
    sym: r.sym, name: r.name, img: r.img || '',
    mcap: r.mcap || 0, vol: 0, liq: 0, price: 0,
    pc: { m5: null, h1: null, h6: null, h24: null, d7: null, d30: null, y1: null },
    grad: true, solid: true, flags: [], copies: 1,
    taps: r.taps, tapsTotal: r.tapsTotal, today: r.today || 0, people: r.people || 0, top: r.top || [], ...(r.crown ? { crown: true } : {}), tapRank: r.rank, award: r.award || '',
    ...(r.lock ? { lock: r.lock } : {}), ...(r.quiet ? { quiet: true } : {}), ...(r.until ? { prizeUntil: r.until } : {}), ...(r.used ? { used: r.used } : {}),
    goldSince: r.goldSince || 0, adSince: r.adSince || 0, added: r.added || 0,
    via: 'taps', boost: 0,
  }));
  const now = Date.now();
  const keyOf = t => t.addr || t.mint;
  const stale = tokens.filter(t => { const c = tapMkt.get(keyOf(t)); return !c || now - c.at > 60_000; });
  const byChain = new Map();
  for (const t of stale) { const c = t.chain || 'solana'; if (!byChain.has(c)) byChain.set(c, []); byChain.get(c).push(t); }
  await Promise.all([...byChain].map(async ([chain, list]) => {
    try {
      await enrich(list, chain);
      for (const t of list) tapMkt.set(keyOf(t), { at: now, pc: t.pc, vol: t.vol, liq: t.liq, price: t.price, mcap: t.dexMcap || 0 });
    } catch { /* grey is honest */ }
  }));
  for (const t of tokens) {
    const c = tapMkt.get(keyOf(t));
    delete t.rawImg; delete t.dexMcap;
    if (!c) continue;
    if (c.pc) t.pc = { m5: null, h1: null, h6: null, h24: null, d7: null, d30: null, y1: null, ...c.pc };
    t.vol = c.vol || 0; t.liq = c.liq || 0; t.price = c.price || 0;
    if (c.mcap > 0) t.mcap = c.mcap;
  }
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length,
    withArt: tokens.filter(t => t.img).length, sampleArt: '', solid: tokens.length, signed: true,
    source: 'taps', sourceLabel: 'Tap wars', boostable: true,
    tokens,
    events: (st && st.events) || [],
    arena: { ...(st && st.rest > Date.now() ? { rest: st.rest } : {}), round: (st && st.round) || null, n: rows.filter(r => !r.quiet).length, gold: ((st && st.gold) || []).map(r => r.sym), ad: ((st && st.ad) || []).map(r => r.sym) },
  };
}

/* --------------------------------------------------------------- Callers */
/* The watcher is one Durable Object (src/callers.mjs, worker/index.js), and
   every visitor's poll would otherwise be a request to it. Cached per isolate
   for a minute, its own tick, and signed here, because the image
   secret lives with the API rather than with the watcher. */
let bhMem = { at: 0, v: null };
const callCache = new Map();
async function callersRead(ctx, op, body = {}) {
  if (!ctx.callers) return null;
  const key = op + ':' + (body.window || body.period || '');
  if (!callCache.has(key)) callCache.set(key, { at: 0, data: null });
  const c = callCache.get(key);
  if (c.data && Date.now() - c.at < 60_000) return c.data;
  return once(c, async () => {
    try { const d = await ctx.callers(op, body); c.at = Date.now(); c.data = d; return d; }
    catch { return c.data || null; }
  }, { keep: keepOf(ctx) });
}
const signMem = new Map();
async function signedImg(ctx, raw) {
  if (!raw || !ctx.env.IMG_SECRET) return '';
  const u = fastImage(raw);
  const hit = signMem.get(u);
  if (hit) return hit;
  try {
    const out = '/api/img?u=' + encodeURIComponent(u) + '&s=' + await signUrl(u, ctx.env.IMG_SECRET);
    if (signMem.size > 4000) signMem.clear();
    signMem.set(u, out);
    return out;
  } catch { return ''; }
}
const NULL_PC = () => ({ m5: null, h1: null, h6: null, h24: null, d7: null, d30: null, y1: null });
const callersMeta = d => d && d.status
  ? { calls: d.status.calls, callers: d.status.callers, withStats: d.status.withStats, lastOk: d.status.lastOk,
      lastError: String(d.status.lastError || '').slice(0, 120), errors: d.status.errors || 0, ticks: d.status.ticks || 0, backoffS: Math.round((d.status.backoff || 0) / 1000) } : null;

/* Live calls as token rows: the called coin is the row, so the card's Chart,
   Buy and Boost work as they do for any token; the call rides along. One row
   per call — two callers on one coin are two rows. */
async function callsSnapshot(ctx) {
  const d = await callersRead(ctx, 'live', { limit: 150 });
  const tokens = [];
  for (const c of (d && d.rows) || []) {
    const by = c.caller || {};
    tokens.push({
      id: 'call:' + c.id, kind: 'call', chain: 'solana', mint: c.mint, addr: '',
      sym: c.sym, name: c.name, img: await signedImg(ctx, c.rawImg),
      mcap: c.mcapNow || 0, vol: 0, liq: 0, price: 0, pc: NULL_PC(),
      grad: true, solid: true, flags: [], copies: 1, boost: 0, via: 'call',
      call: {
        id: c.id, at: c.at, mcapAtCall: c.mcapAtCall, now: c.now, peak: c.peak, peakAt: c.peakAt,
        thesis: c.thesis, views: c.views, likes: c.likes, status: c.status, heldUsd: c.heldUsd, pnlUsd: c.pnlUsd, seenAt: c.seenAt,
        by: { wallet: by.wallet, name: by.name, xh: by.xh, img: await signedImg(ctx, by.avatar), verified: !!by.verified,
          rank: by.rank || 0, hit2: by.hit2, n: by.n, calls: by.calls },
      },
    });
  }
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length, withArt: tokens.filter(t => t.img).length,
    sampleArt: '', solid: tokens.length, signed: true, source: 'calls', sourceLabel: 'Live calls', boostable: true,
    tokens, callers: { ...(callersMeta(d) || {}), promo: (d && d.promo) || null },
  };
}

/* The trader board as last read (the CallersDO keeps each PnL-board row it
   saw, with the read's time): realized profit and rank only — open positions
   and totals were not kept, so they are null, never guessed. */
async function lastTraders(ctx, period) {
  const d = await callersRead(ctx, 'traders', { period });
  if (!d || !d.at || !Array.isArray(d.rows) || !d.rows.length) return null;
  const tokens = [];
  for (const r of d.rows) {
    tokens.push({
      id: 'trader:' + r.wallet, kind: 'trader', mint: '', addr: '', wallet: r.wallet,
      sym: r.name, name: r.xh ? '@' + r.xh : r.name, xh: r.xh || '', verified: !!r.verified,
      img: await signedImg(ctx, r.avatar),
      mcap: r.realized, realized: r.realized, unrealized: null, total: null, positions: null, top: [],
      rank: r.rank, pumpRank: 0, period, pc: NULL_PC(),
      vol: 0, liq: 0, price: 0, grad: true, solid: true, flags: [], copies: 1, boost: 0,
    });
  }
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length, withArt: tokens.filter(t => t.img).length,
    sampleArt: '', solid: tokens.length, signed: true, source: 'traders-' + period, sourceLabel: 'Traders', boostable: false,
    tokens, asOf: d.at,
  };
}

/* Callout rewards by wallet: the all-time payout board and the one for the
   trader board's own window (daily → 1d, weekly → 1w, monthly → 1m). */
const REWARD_WIN = { daily: '1d', weekly: '1w', monthly: '1m', all: 'all' };
/* `meta`, when given (Traders only), receives what the table needs to say who
   earned more from callouts and who from trading, over the same window, from
   pump.fun's two boards and nothing else:
   - tradeCut: the #100 trader's banked profit. The board is ranked by banked
     profit, so anyone missing from a full board banked less than this.
   - rewardCut: the #100 payout on pump.fun's payout board for the window, the
     same bound the other way round.
   - kolsOnly: KOLs paid more than tradeCut in the window who are on no row of
     the trading board, matched on every wallet their payout row lists. */
async function withRewards(ctx, tokens, period, meta = null) {
  const [all, win] = await Promise.all([
    callersRead(ctx, 'kols', { period: 'all' }),
    REWARD_WIN[period] ? callersRead(ctx, 'kols', { period: REWARD_WIN[period] }) : null,
  ]);
  const index = d => {
    const m = new Map();
    for (const r of (d && d.rows) || []) for (const w of [r.wallet, ...(r.wallets || [])]) if (w && !m.has(w)) m.set(w, r);
    return m;
  };
  const winOk = win && win.period === REWARD_WIN[period] ? win : null;
  const A = index(all), W = index(winOk);
  if (meta) {
    const traders = tokens.filter(t => t.kind === 'trader');
    const winRows = (winOk && winOk.rows) || [];
    meta.window = REWARD_WIN[period] || '';
    meta.tradeCut = traders.length >= 100 ? Math.min(...traders.map(t => +t.realized || 0)) : null;
    meta.rewardCut = winRows.length >= 100 ? Math.min(...winRows.map(r => +r.paid || 0)) : null;
    meta.rewardsAt = (winOk && winOk.at) || 0;
    if (meta.tradeCut != null) {
      const onBoard = new Set(traders.map(t => t.wallet));
      const off = winRows.filter(r => (+r.paid || 0) > meta.tradeCut
        && ![r.wallet, ...(r.wallets || [])].some(w => w && onBoard.has(w)));
      off.sort((a, b) => b.paid - a.paid);
      meta.kolsOnlyN = off.length;
      meta.kolsOnly = off.slice(0, 8).map(r => ({ name: String(r.name || '').slice(0, 24), xh: r.xh || '', paid: Math.round(r.paid) }));
    }
  }
  if (!A.size && !W.size) return tokens;
  return tokens.map(t => {
    const a = A.get(t.wallet), w = W.get(t.wallet);
    if (!a && !w) return t;
    return { ...t, rewards: {
      paid: a ? a.paid : null, payouts: a ? a.payouts : null, rank: a ? a.rank : 0,
      paidWin: w ? w.paid : null, rankWin: w ? w.rank : 0, at: (all && all.at) || 0,
    } };
  });
}

/* Top callers as people rows, like Top traders: no mint and no address, so
   the card shows Profile rather than Buy and Boost. */
async function callersSnapshot(ctx, win) {
  const d = await callersRead(ctx, 'board', { window: win });
  const tokens = [];
  for (const r of (d && d.rows) || []) {
    tokens.push({
      id: 'caller:' + r.wallet, kind: 'caller', mint: '', addr: '', wallet: r.wallet,
      sym: r.name, name: r.xh ? '@' + r.xh : r.name, xh: r.xh, verified: !!r.verified,
      img: await signedImg(ctx, r.avatar),
      mcap: Math.max(1, Math.round((r.score || 0) * 1e6)), vol: 0, liq: 0, price: 0, pc: NULL_PC(),
      grad: true, solid: true, flags: [], copies: 1, boost: 0, via: 'caller', rank: r.rank, period: win,
      caller: { n: r.n, hit2: r.hit2, hit15: r.hit15, med: r.med, avg: r.avg, ttpMs: r.ttpMs, best: r.best, score: r.score,
        banked: r.banked, soldOf: r.soldOf, exits: r.exits || null, seenCalls: r.seenCalls, lastAt: r.lastAt, statsAt: r.statsAt || 0,
        recent: r.recent || [] },
    });
  }
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length, withArt: tokens.filter(t => t.img).length,
    sampleArt: '', solid: tokens.length, signed: true, source: 'callers-' + win, sourceLabel: 'Top callers', boostable: false,
    tokens, callers: callersMeta(d),
  };
}
/* KOLs as people rows (src/kols.mjs): pump.fun's payout board, in its own
   order, with each KOL's followers, their record in the same period and what
   the people who bought through their calls made joined on. `mcap` is what pump.fun paid, so a size-sorted view agrees. */
async function kolsSnapshot(ctx, period) {
  const d = await callersRead(ctx, 'kols', { period });
  const tokens = [];
  for (const r of (d && d.rows) || []) {
    tokens.push({
      id: 'kol:' + (r.wallet || r.userId), kind: 'kol', mint: '', addr: '', wallet: r.wallet,
      sym: r.name, name: r.xh ? '@' + r.xh : r.name, xh: r.xh || '', verified: !!r.verified,
      img: await signedImg(ctx, r.avatar),
      mcap: Math.max(1, Math.round(r.paid || 0)), vol: 0, liq: 0, price: 0, pc: NULL_PC(),
      /* the window actually served — a missing one falls back to all-time */
      grad: true, solid: true, flags: [], copies: 1, boost: 0, via: 'kol', rank: r.rank, period: (d && d.period) || period,
      kol: { paid: r.paid, payouts: r.payouts, perPayout: r.perPayout, lastPaidAt: r.lastPaidAt, followers: r.followers,
        n: r.n, medPeak: r.medPeak, avgPeak: r.avgPeak, hit2: r.hit2, tails: r.tails, tailPnl: r.tailPnl,
        recAt: r.recAt || 0, trading: r.trading || null },
    });
  }
  const st = d && d.status;
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length, withArt: tokens.filter(t => t.img).length,
    sampleArt: '', solid: tokens.length, signed: true, source: 'kols-' + period, sourceLabel: 'KOLs', boostable: false,
    tokens,
    kols: st ? { at: d.at || 0, earners: d.total || 0, withRecord: st.withRec, withProfile: st.withProfile,
      lastOk: st.lastOk, lastError: String(st.lastError || '').slice(0, 120), backoffS: Math.round((st.backoff || 0) / 1000),
      summary: d.summary || null,
      /* the #100 banked profit on each PnL board's latest read (bounds for the comparison) */
      tradeCuts: d.tradeCuts || null } : null,
  };
}
/* Insiders as rows: one trade each, from Congress, the White House or a
   company's insiders (src/insiders.mjs). No mint and no address, so nothing
   here is boosted or bought; the row links to the filing itself. `name`
   carries the person and the asset so the search box finds "pelosi" and
   "nvidia" alike, and `mcap` is the trade's size so the table can rank by it. */
let insMem = { at: 0, data: null };
async function insidersSnapshot(ctx) {
  let d = insMem.data;
  if (!d || Date.now() - insMem.at > 60_000) {
    try { d = ctx.insiders ? await ctx.insiders('rows') : null; } catch { d = null; }
    if (d && d.ok) insMem = { at: Date.now(), data: d }; else d = insMem.data;
  }
  const tokens = ((d && d.rows) || []).map(r => ({
    id: 'ins:' + r.id, kind: 'insider', chain: 'mixed', mint: '', addr: '',
    sym: r.ticker || '', name: r.who + ' \u00b7 ' + (r.asset || r.ticker || ''), img: '',
    mcap: Math.max(1, r.usd || r.usdNow || r.hi || r.lo || r.afterUsd || 1), vol: 0, liq: 0, price: 0, pc: NULL_PC(),
    grad: true, solid: true, flags: [], copies: 1, boost: 0, via: 'insider', ins: r,
  }));
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length, withArt: 0,
    sampleArt: '', solid: tokens.length, signed: true, source: 'insiders', sourceLabel: 'Insiders', boostable: false,
    tokens, insiders: d ? { ...(d.status || {}), people: d.people || [] } : null,
  };
}
/* Spot crypto ETF flows (src/etfflows.mjs): drawn as tables from `etf`, so
   the feed carries no rows. The cron writes the state; this only reads it,
   so a visitor never spends the SoSoValue key's quota. */
async function etfSnapshot(ctx) {
  let st = null;
  if (etfOn(ctx.env)) { try { st = await ctx.store.get(ETF_KEY); } catch { st = null; } }
  return {
    ts: Date.now(), sol: 0, count: 0, enriched: 0, withArt: 0, sampleArt: '', solid: 0, signed: true,
    source: 'etf', sourceLabel: 'ETF flows', boostable: false, tokens: [], etf: etfView(st, ctx.env),
  };
}
/* Calendar (src/calendar.mjs): FOMC meetings, economic releases and big
   earnings, drawn as a table from `calendar`. Each upstream read is
   remembered on its own clock inside calendar.mjs; a build that reads
   nothing at all throws, so the snapshot keeps its last good copy. */
async function calendarSnapshot(ctx) {
  const [cal, odds] = await Promise.all([calendarData({ pick: (await loadSwitches(ctx.store)).calendar }), fedOdds({ notes: ctx.notes || null })]);
  if (!cal.events.length && !cal.earnings.length && !cal.fomc) throw new Error('calendar: every read failed');
  if (odds) cal.odds = { meet: odds.meet, odds: odds.odds, path: odds.path };
  return {
    ts: Date.now(), sol: 0, count: 0, enriched: 0, withArt: 0, sampleArt: '', solid: 0, signed: true,
    source: 'calendar', sourceLabel: 'Calendar', boostable: false, tokens: [], calendar: cal,
  };
}
/* Cards (src/cards.mjs): Collector Crypt's machines as bubbles, sized by
   what they sold in the window and coloured by expected card value against
   the price; the pulls and the big hits ride along for the tables. The pulls
   are kept per isolate for an hour. Images are signed here, as for every
   feed, and only for the rows that are sent. Switched off (an empty feed and
   `cards.off`) until CARDS_TAB = "on". */
let ccPulls = [];
const CARD_ROWS = 100;
async function cardsSnapshot(ctx) {
  const base = { ts: Date.now(), sol: 0, sampleArt: '', signed: true, source: 'cards', sourceLabel: 'Cards', boostable: false };
  if (!cardsOn(ctx.env)) return { ...base, count: 0, enriched: 0, withArt: 0, solid: 0, tokens: [], cards: { off: true } };
  const raw = await readCards();
  const now = Date.now();
  ccPulls = mergePulls(ccPulls, raw.pulls, now);
  const { machines, meta } = cardsBoard({ machines: raw.machines, pulls: ccPulls, hits: raw.hits }, now);
  const tokens = [];
  for (const m of machines) {
    tokens.push({
      id: 'cc:' + m.code, kind: 'machine', chain: 'solana', mint: '', addr: '',
      sym: m.sym, name: m.name, img: await signedImg(ctx, m.thumb),
      /* size is what it sold in the window; a machine nobody opened is a
         dollar, so it is still a bubble */
      mcap: Math.max(1, m.openedUsd), vol: m.openedUsd, liq: 0, price: m.price,
      pc: { ...NULL_PC(), h24: m.edge },
      grad: true, solid: true, flags: [], copies: 1, boost: 0, via: 'cards',
      mach: { code: m.code, cat: m.cat, price: m.price, ev: m.ev, back: m.back, edge: m.edge, sellBack: m.sellBack,
        odds: m.odds, epicFrom: m.epicFrom, epicTo: m.epicTo, stock: m.stock, opened: m.opened, openedUsd: m.openedUsd,
        best: m.best, public: m.public },
    });
  }
  const signRows = async rows => {
    const out = [];
    for (const p of rows.slice(0, CARD_ROWS)) {
      const { id, machine, ...rest } = p;
      out.push({ ...rest, img: await signedImg(ctx, p.img) });
    }
    return out;
  };
  return {
    ...base, count: tokens.length, enriched: tokens.length, withArt: tokens.filter(t => t.img).length, solid: tokens.length,
    tokens,
    cards: { at: meta.at, windowMin: meta.windowMin, opened: meta.opened, openedUsd: meta.openedUsd, back: meta.back, best: meta.best,
      via: meta.via.slice(0, 8), hitsH: meta.hitsH, machines: raw.machines.length,
      pullsOk: raw.pullsOk, hitsOk: raw.hitsOk,
      pulls: await signRows(meta.pulls), hits: await signRows(meta.hits) },
  };
}
/* Signals (src/signals.mjs): every measured event on the other feeds'
   copies. Copies first, as on Trending; pump.fun and Smart money, which keep
   no shared copy, are built against a deadline if this isolate has none, and
   lend their last copy when the deadline passes. */
let lastSignals = null;
async function signalFeeds(ctx) {
  return (await Promise.all(SIG_SOURCES.map(async id => {
    let m = await trendCopy(ctx, id);
    if (!m) m = await within(snapshot(ctx, sourceOf(id)).catch(() => null), TREND_FEED_MS, cacheFor(id).data);
    return m && Array.isArray(m.tokens) ? { id, tokens: m.tokens, ts: m.ts || 0 } : null;
  }))).filter(Boolean);
}
/* BTC, ETH and SOL's moves from the crypto feed, as context for the brief */
function marketContext(feeds) {
  const maj = feeds.find(f => f.id === 'majors');
  if (!maj) return null;
  const out = {};
  for (const sym of ['BTC', 'ETH', 'SOL']) {
    const t = maj.tokens.find(x => String(x.sym).toUpperCase() === sym);
    if (t && t.pc) out[sym] = { h1: t.pc.h1 ?? null, h24: t.pc.h24 ?? null };
  }
  return Object.keys(out).length ? out : null;
}
async function signalsSnapshot(ctx) {
  const feeds = await signalFeeds(ctx);
  const tokens = buildSignals(feeds);
  const stats = signalStats(tokens);
  lastSignals = { tokens, market: marketContext(feeds), at: Date.now() };
  return {
    ts: Date.now(), sol: 0, count: tokens.length, enriched: tokens.length,
    withArt: tokens.filter(t => t.img).length, sampleArt: '', solid: tokens.length, signed: true,
    source: 'signals', sourceLabel: 'Signals', boostable: true,
    signals: { ...stats, feeds: feeds.map(f => ({ id: f.id, n: f.tokens.length, ageS: Math.round((Date.now() - f.ts) / 1000) })),
      ai: briefOn(ctx.env) },
    tokens,
  };
}

/* feeds whose empty answer is a state (nothing yet), not an outage */
const EMPTY_OK = new Set(['etf', 'calendar', 'taps', 'fresh', 'signals', 'calls', 'callers-daily', 'callers-weekly', 'callers-monthly', 'insiders',
  'kols-all', 'kols-1m', 'kols-1w', 'kols-1d', 'cards']);
/* feeds drawn as tables of people or calls, where a re-added paid bubble
   would be a stray row rather than a gold bubble */
const TABLE_FEED = id => id === 'etf' || id === 'calendar' || id === 'calls' || id === 'insiders' || id === 'signals' || id.startsWith('callers-') || id.startsWith('traders-') || id.startsWith('kols-');

async function snapshot(ctx, source, force = false) {
  const src = typeof source === 'string' ? sourceOf(source) : (source || sourceOf(DEFAULT_SOURCE));
  const cache = cacheFor(src.id);
  /* the source was changed in the console: copies from before it do not count */
  const flip = await flippedAt(ctx.store, src.id);
  if (flip > (cache.flip || 0)) { cache.flip = flip; cache.at = 0; cache.retryAt = 0; }
  const now = Date.now();
  /* Each source sets its own lifetime. pump.fun tolerates a 10s poll; the free
     GeckoTerminal and CoinGecko tiers are ~30 requests a minute shared across
     all our traffic, so those feeds are cached far longer. Bitcoin's market cap
     does not move enough in ten seconds to be worth a request. */
  const ttl = src.ttl || SNAPSHOT_TTL;
  if (!force && cache.data && now - cache.at < ttl) return cache.data;
  /* A build that just failed is not retried by the very next request. */
  if (!force && cache.data && now < (cache.retryAt || 0)) return cache.data;
  /* one build at a time, shared without waiting on another visitor's promise
     (src/once.mjs), and kept alive after its own visitor has been answered */
  return raceStale(cache, once(cache, async () => {
    /* Sources marked `shared` are cached in KV as well as in memory. Isolates
       do not share memory, so a per-isolate cache multiplies our upstream
       request count by however many isolates Cloudflare is running — which is
       how a feed with a 2-minute TTL still managed to get itself 429'd. KV is
       the one cache every isolate can see. */
    const kvKey = 'snap:' + src.id;
    /* Feeds marked `edge` do the same through the edge cache, which has no
       daily allowance to spend (src/edgecopy.mjs). */
    const edge = !src.shared && src.edge && ctx.copies ? ctx.copies : null;
    const readShared = () => (edge ? edge.get(src.id) : ctx.store.get(kvKey));
    let prior = cache.data;
    if ((src.shared || edge) && !force) {
      try {
        const saved = await readShared();
        /* how old the shared copy is, whoever wrote it — the write below waits on it */
        cache.kvAt = saved && saved.ts ? saved.ts : 0;
        /* what this build is measured against in an isolate with none of its own */
        if (edge && !prior && saved && saved.ts > flip) prior = saved;
        /* Same rule on the way in. A namespace written by an older build may
           still hold an empty snapshot, and reading it back would reinstate
           exactly the outage the write guard exists to prevent. */
        if (saved && saved.tokens && saved.tokens.length && Date.now() - saved.ts < ttl && saved.ts > flip) {
          cache.data = saved; cache.at = Date.now(); cache.err = null;
          return saved;
        }
      } catch { /* KV miss is not an error, just a slower path */ }
    }

    try {
      /* Trending is composed rather than fetched: it ranks the feeds against
         each other, so it has no upstream of its own. Built here rather than in
         a source's fetch() because it needs snapshot(), and each member feed
         keeps its own cache and its own lifetime. */
      const snap = src.id === 'trending'
        ? await (async () => {
            /* The order is the budget. A free-plan invocation may make 50
               outbound calls, KV reads included, and a cold build of all four
               feeds plus pump.fun's board made about 55: the board, read last,
               kept its list but lost its prices, so every row pump.fun ranks
               drew grey with a dash on every window (2026-10-06). So: copies
               of the feeds that already exist, then the board, then at most
               one of the two expensive feeds built (TREND_HEAVY), each against
               a deadline — a build that runs out costs its own rows, not the
               board's. One after another and with no deadline, a cold build
               also took 40 s and more, past the page's own 12. */
            const copies = await Promise.all(TREND_SOURCES.map(id => trendCopy(ctx, id)));
            /* pump.fun's own board leads; see src/pumptrend.mjs. Our feeds
               lend it liquidity and art for tokens they already carry. A
               board that fails to answer leaves the computed list alone,
               which is what the tab was before the board existed. */
            const known = new Map();
            TREND_SOURCES.forEach((id, i) => {
              if ((id === 'pumpfun' || id === 'robinhood') && copies[i]) for (const t of copies[i].tokens) known.set(t.addr || t.mint, t);
            });
            let movers = [], moversError = '';
            const t0 = Date.now();
            /* A deadline, and its last good answer — one that carried prices. */
            movers = await within(pumpTrending({ secret: ctx.env.IMG_SECRET, known })
              .then(m => { if (m && m.some(t => t.pc && t.pc.h24 != null)) lastMovers = m; return m; })
              .catch(e => { moversError = String(e && e.message || e); return lastMovers; }), TREND_MOVERS_MS, null);
            if (movers === null) { moversError = moversError || 'pump.fun board slow — last good list'; movers = lastMovers; }
            const moversMs = Date.now() - t0;
            let heavy = 1;
            const feeds = (await Promise.all(TREND_SOURCES.map(async (id, i) => {
              let m = copies[i];
              if (!m && (!TREND_HEAVY.includes(id) || heavy-- > 0)) {
                m = await within(snapshot(ctx, sourceOf(id)).catch(() => null), TREND_FEED_MS, cacheFor(id).data);
              }
              return m && Array.isArray(m.tokens) ? { id, tokens: m.tokens } : null;
            }))).filter(Boolean);
            const tokens = mergeMovers(movers, buildTrending(feeds));
            return {
              ts: Date.now(), sol: 0, count: tokens.length,
              enriched: tokens.length, withArt: tokens.filter(t => t.img).length,
              sampleArt: '', solid: tokens.length, signed: true,
              source: 'trending', sourceLabel: 'Trending', boostable: true,
              /* priced: board rows that came with prices — 0 of 39 was this bug */
              movers: { n: movers.length, ms: moversMs, error: moversError,
                priced: movers.filter(t => t.pc && t.pc.h24 != null).length,
                feeds: feeds.map(f => f.id).join(',') },
              tokens,
            };
          })()
        : src.id === 'signals'
        ? await signalsSnapshot(ctx)
        : src.id === 'taps'
        ? await tapsSnapshot(ctx)
        : src.id === 'calls'
        ? await callsSnapshot(ctx)
        : src.id === 'insiders'
        ? await insidersSnapshot(ctx)
        : src.id === 'cards'
        ? await cardsSnapshot(ctx)
        : src.id === 'etf'
        ? await etfSnapshot(ctx)
        : src.id === 'calendar'
        ? await calendarSnapshot(ctx)
        : src.id.startsWith('callers-')
        ? await callersSnapshot(ctx, src.id.slice(8))
        : src.id.startsWith('kols-')
        ? await kolsSnapshot(ctx, src.id.slice(5))
        : await buildSnapshot({
            source: src,
            hist: ctx.hist,
            secret: ctx.env.IMG_SECRET,
            store: ctx.store,
          });
      /* An empty build is a failure wearing a success's clothes. Every upstream
         here fails by returning nothing rather than by throwing — a 429, a
         timeout, a shape that changed — and buildSnapshot cannot tell the
         difference between "the feed is down" and "the chain has no tokens".

         Caching that answer is what turns a blip into an outage: an empty
         snapshot went into KV during a deploy, every isolate then read it back
         as valid for the whole TTL, and the map served one bubble for minutes
         after the upstream had recovered. So an empty result never replaces
         data we already have, and never reaches KV; it just retries sooner. */
      const got = (snap.tokens && snap.tokens.length) || 0;
      const had = (prior && prior.tokens && prior.tokens.length) || 0;

      /* Not just empty — *collapsed*. A pump.fun snapshot is six paged requests
         and ten DexScreener ones; when half of them fail the build still
         succeeds, with a fraction of the feed in it. That is how a map that
         should show three hundred bubbles showed eight, and then kept showing
         eight because the result was cached like any other.

         A quarter of what we had is far outside normal churn for every source
         here, so it is treated as a bad build rather than a small market. */
      /* Token count is not enough on its own. A pump.fun build can return all
         three hundred tokens with the DexScreener pass having failed, and
         liquidity is what decides whether a market cap is backed — so every
         bubble becomes "unbacked", the map's own filter hides them, and three
         hundred tokens render as eight. That is what this looked like from the
         outside, and the snapshot behind it looked perfectly healthy by count.

         So a collapse in enrichment is treated exactly like a collapse in
         tokens, for the sources that depend on it. */
      const enrNow = snap.enriched || 0;
      const enrWas = (prior && prior.enriched) || 0;
      /* Relative to the last build in this isolate — and absolute, for a
         source that states its normal coverage. The relative check alone saw
         nothing on a fresh isolate, which after a deploy is every isolate, so
         a refused DexScreener pass went straight to the page. */
      const enrichBroke = src.enrich !== false && (
        (enrWas > 0 && enrNow < enrWas * 0.25) ||
        (src.minEnrich && got >= 20 && enrNow < got * src.minEnrich));
      /* carried to the page, which then shows everything instead of filtering
         on quality it could not measure */
      snap.degraded = !!(src.minEnrich && got >= 20 && enrNow < got * src.minEnrich);

      /* The arena is allowed to be empty, and allowed to shrink: nobody has
         added a token yet, or the idle ones were pruned. Neither is an outage. */
      /* A feed read as several lists loses some of them to a rate limit and
         still builds: 82 coins where the build before had 214. `hold` says how
         much of the last build is normal; under it that build stays, but only
         for three minutes — a feed that really shrank is not argued with. */
      /* the hour as well as the count: with Jupiter refusing, pump.fun's own
         records keep every coin on the map but carry no 1h change */
      const hour = m => ((m && m.tokens) || []).reduce((n, t) => n + (t.pc && t.pc.h1 != null ? 1 : 0), 0);
      const thin = !!src.hold && had > 0 && (got < had * src.hold || hour(snap) < hour(prior) * src.hold) && Date.now() - (prior.ts || 0) < HOLD_MS;
      const empty = !EMPTY_OK.has(src.id) && (got === 0 || (had > 0 && got < had * 0.25) || enrichBroke || thin);

      if (empty && had) {
        /* Keep the good data, and come back well before the normal lifetime. */
        cache.data = prior;
        cache.at = Date.now() - Math.max(0, ttl - EMPTY_RETRY_MS);
        return cache.data;
      }
      /* A fresh isolate has nothing to keep — but a shared feed has a copy
         in KV, however old. The Robinhood tab served zero rows to a fresh
         isolate while a good snapshot sat in KV, because the KV read only
         accepts data inside its lifetime. Stale beats empty. */
      if (empty && !had && src.shared) {
        try {
          const saved = await ctx.store.get(kvKey);
          if (saved && saved.tokens && saved.tokens.length) {
            cache.data = saved;
            cache.at = Date.now() - Math.max(0, ttl - EMPTY_RETRY_MS);
            return saved;
          }
        } catch { /* fall through */ }
      }

      cache.data = snap;
      cache.at = empty ? Date.now() - Math.max(0, ttl - EMPTY_RETRY_MS) : Date.now();
      cache.err = null; cache.retryAt = 0;
      /* The shared copy is refreshed at most every fifteen minutes, not on
         every rebuild. Every rebuild used to write it — trending alone could
         spend 1,440 writes a day — and the free plan's 1,000 KV writes a day
         are also what records a paid boost: measured 933 writes on 2026-09-29
         and 1,661 on 2026-09-30, so on a busy day a payment found after the cap
         would have gone unrecorded, silently. The copy is a convenience for
         other isolates; the boost is money. */
      if (src.shared && !empty && Date.now() - (cache.kvAt || 0) >= KV_SNAP_EVERY) {
        try { await ctx.store.put(kvKey, snap); cache.kvAt = Date.now(); } catch { /* non-fatal */ }
      }
      if (edge && !empty) await edge.put(src.id, snap);
      ctx.onSnapshot?.(snap);
      return snap;
    } catch (e) {
      cache.err = String(e && e.message || e);
      /* Back off before asking again. Without this every request retried an
         upstream that had just refused us: after the 2026-10-06 deploy most
         isolates had CoinPaprika answer each of them on every visit while they
         served a copy from KV, which is how a rate limit keeps itself going. */
      cache.retryAt = Date.now() + EMPTY_RETRY_MS;
      /* Stale data beats an empty map — the front end shows the age. */
      if (cache.data && Date.now() - cache.at < STALE_OK) return cache.data;
      /* For a shared source, fall back to whatever KV holds however old it is.
         A five-minute-old market cap is worth far more than an error page, and
         being rate-limited upstream must not empty the map. */
      if (src.shared || edge) {
        try {
          const saved = (await readShared()) || prior;
          if (saved) { cache.data = saved; return saved; }
        } catch { /* fall through to the throw */ }
      }
      /* Traders: pump.fun's PnL board as the Calls watcher last read it, dated,
         rather than an empty table while pump.fun refuses servers. */
      if (src.id.startsWith('traders-')) {
        const last = await lastTraders(ctx, src.id.slice(8)).catch(() => null);
        if (last) { cache.data = last; cache.at = Date.now(); return last; }
      }
      throw e;
    }
  }, { keep: keepOf(ctx) }));
}

/* A build that is taking too long must not become a page that never loads.

   Every upstream call has a 9s timeout, but a pump.fun snapshot makes six paged
   requests plus ten DexScreener ones in sequence, so a slow upstream can stall
   the build for a minute — and because everyone shares the in-flight promise,
   every visitor waits exactly that long. Measured in production: one request
   hung for 60 seconds while the next returned in 1.2.

   So the wait is bounded. Past the deadline, whatever is already cached is
   served however old it is, and the build carries on in the background to
   refresh it. Stale data with its age shown beats a spinner, and the front end
   already displays that age. With nothing cached there is nothing to serve, so
   the wait is the only option and the build is awaited in full. */
const BUILD_DEADLINE = 6000;

/* The Compute tab's GPU price board (src/compute.mjs), on its own clock: ten
   minutes in this isolate, a minute after a failed read, and it never holds
   the map — four seconds, then the last good board or none, with the read
   carried on by waitUntil. A board with no price at all never replaces one
   that had prices; its errors are reported on the old one. */
const gpuMem = { at: 0, data: null, good: false };
const GPU_TTL = 10 * 60_000, GPU_RETRY = 60_000, GPU_WAIT = 4000;
async function gpuBoardCached(ctx) {
  const age = Date.now() - gpuMem.at;
  if (gpuMem.data && age < (gpuMem.good ? GPU_TTL : GPU_RETRY)) return gpuMem.data;
  const read = once(gpuMem, async () => {
    try {
      const b = await gpuBoard({ store: ctx.store }), good = b.gpus.some(r => r.price != null);
      gpuMem.data = good || !gpuMem.data ? b : { ...gpuMem.data, errors: b.errors };
      gpuMem.at = Date.now(); gpuMem.good = good;
    } catch { /* the last board stands */ }
    return gpuMem.data;
  }, { keep: keepOf(ctx) });
  return within(read, GPU_WAIT, gpuMem.data);
}

/* Akash's GPU providers for /compute-map, read by the ComputeDO (a 3.8 MB
   answer is more parsing than a Worker request's CPU allows) and kept here
   ten minutes; six seconds of waiting at most, then the last copy or none. */
let sitesMem = { at: 0, v: null };
const liqMem = new Map();
async function computeSitesCached(ctx) {
  if (sitesMem.v && Date.now() - sitesMem.at < 10 * 60_000) return sitesMem.v;
  if (!ctx.computeSites) return sitesMem.v;
  const v = await within(ctx.computeSites().catch(e => ({ ...(sitesMem.v || { sites: [] }), error: String((e && e.message) || e).slice(0, 120) })), 6000, null);
  if (v && Array.isArray(v.sites) && v.sites.length) sitesMem = { at: Date.now(), v };
  return v || sitesMem.v;
}

/* A token's page, from /t/<mint> or its own <slug>.pumpbubble.fun */
const MAIN_ORIGIN = 'https://pumpbubble.fun';
async function renderToken(ctx, url, mint, site = '') {
  const [t, raw, rec] = await Promise.all([
    fetchCoin(mint, ctx.env.IMG_SECRET).catch(() => null),
    pumpCoin(mint).catch(() => null),
    ctx.launch ? ctx.launch('get', { mint }).catch(() => null) : null,
  ]);
  const headers = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': TOKEN_CSP, 'x-content-type-options': 'nosniff' };
  if (!t) {
    /* a token minutes old may not be on pump.fun's API yet */
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="8"><title>Token loading — pumpbubble.fun</title>'
      + '<body style="background:#06080d;color:#eef2f8;font:16px system-ui;text-align:center;padding:80px 16px"><p>This token is not on pump.fun yet — if it was just launched, this page fills in by itself in a few seconds.</p><p><a style="color:#3df09b" href="' + MAIN_ORIGIN + '/">Open the map</a></p>',
      { status: 404, headers: { ...headers, 'cache-control': 'no-store' } });
  }
  const origin = site ? MAIN_ORIGIN : url.origin;
  const bot = ctx.env.TG_BOT_USERNAME || 'pumpbubblebot';
  return new Response(tokenPage({ origin, t, raw: raw || {}, launched: rec && rec.ok ? rec.entry : null, bot, tgSoon: url.searchParams.get('tg') === 'soon', site }),
    { headers: { ...headers, 'cache-control': 'public, max-age=60' } });
}

/* A promise, or `fallback` once `ms` have passed — whichever comes first. */
const within = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
const TREND_FEED_MS = 3500, TREND_MOVERS_MS = 4500;
let lastMovers = [];

/* How old a feed's copy may be and still rank on Trending (which rebuilds
   every minute), and which feeds are expensive to build: pump.fun is ~17
   calls, Robinhood ~20 with its registry, Base and the wider market one or
   two. Shared copies sit in KV for up to fifteen minutes between writes. */
const TREND_REUSE_MS = { pumpfun: 3 * 60_000, base: 20 * 60_000, robinhood: 20 * 60_000, majors: 20 * 60_000 };
const TREND_HEAVY = ['pumpfun', 'robinhood'];

/* A feed's copy recent enough to rank — this isolate's, else the shared one
   in KV — without building anything. */
async function trendCopy(ctx, id) {
  const max = TREND_REUSE_MS[id] || 10 * 60_000;
  const ok = m => m && Array.isArray(m.tokens) && m.tokens.length > 0 && Date.now() - (m.ts || 0) < max;
  const mem = cacheFor(id).data;
  if (ok(mem)) return mem;
  const src = sourceOf(id);
  if (!src.shared && !(src.edge && ctx.copies)) return null;
  try { const saved = await (src.shared ? ctx.store.get('snap:' + id) : ctx.copies.get(id)); if (ok(saved)) return saved; } catch { /* a miss */ }
  return null;
}

/* what carries a load past the answer to the request that started it */
const keepOf = ctx => (ctx && ctx.waitUntil ? p => ctx.waitUntil(p) : null);

function raceStale(cache, inflight) {
  if (!cache.data) return inflight;
  return Promise.race([
    inflight,
    new Promise(resolve => setTimeout(() => resolve(cache.data), BUILD_DEADLINE)),
  ]);
}

/* The SOL price, reliably.

   Both a boost and a bid need it to price an order, and both used to read it
   off whatever snapshot happened to be cached. On a cold isolate that is empty,
   so checkout answered "no SOL price available right now" — the one error that
   costs a sale outright. It now falls through three sources, and the KV copy
   means a cold isolate never has to wait on pump.fun to quote a price. */
let solMem = { at: 0, price: 0 };
const SOL_TTL = 120_000;

async function solPriceNow(ctx) {
  const now = Date.now();
  if (solMem.price > 0 && now - solMem.at < SOL_TTL) return solMem.price;

  const cached = cacheFor('pumpfun').data?.sol;
  if (cached > 0) { solMem = { at: now, price: cached }; return cached; }

  try {
    const saved = await ctx.store.get('sol:price');
    if (saved?.price > 0 && now - saved.at < 10 * 60_000) {
      solMem = { at: now, price: saved.price };
      return saved.price;
    }
  } catch { /* KV miss just means we fetch */ }

  const fresh = await fetchSolPrice().catch(() => 0);
  if (fresh > 0) {
    solMem = { at: now, price: fresh };
    try { await ctx.store.put('sol:price', { price: fresh, at: now }); } catch {}
    return fresh;
  }

  /* Last resort: a stale KV price beats refusing the sale. A rate that is ten
     minutes old misprices an order by a fraction of a percent; refusing to
     quote loses the whole thing. */
  try {
    const saved = await ctx.store.get('sol:price');
    if (saved?.price > 0) return saved.price;
  } catch {}
  return 0;
}

/* =============================================================== routes */
let tgStatusMem = { at: 0, v: null };

/* The bot's status with the real size of its list. `status()` in tgbot.mjs
   counts the old KV opt-in list, which nothing has written since the list
   moved into the AudienceDO — the console read "Subscribers 0" while the
   object held everyone who had pressed Start. */
async function tgStatusFull(ctx) {
  const st = await tgStatus(ctx.env, ctx.store).catch(e => ({ enabled: tgEnabled(ctx.env), error: String(e.message) }));
  if (st.enabled && ctx.audience) {
    const a = await ctx.audience('stats').catch(() => null);
    if (a && a.ok) {
      const old = st.subscribers || 0, sx = a.stats || {}, byDay = sx.byDay || {};
      const today = new Date().toISOString().slice(0, 10);
      const since = d => Object.entries(byDay).filter(([k]) => k >= new Date(Date.now() - d * 864e5).toISOString().slice(0, 10)).reduce((n, [, v]) => n + v, 0);
      st.subscribers = Math.max(a.count || 0, old);
      st.audience = { count: a.count || 0, today: byDay[today] || 0, d7: since(6), d30: since(29),
        captcha: (sx.bySrc || {}).v || 0, groupsBrought: Object.keys(sx.byVia || {}).length };
    }
    const t = await ctx.audience('tracker').catch(() => null);
    if (t && t.ok) {
      st.tracker = { wallets: t.wallets || 0, traders: t.traders || 0, calls: t.calls || 0, heardAt: t.heardAt || 0 };
      /* where the trades come from, and whether it is answering: a feed that
         stopped looks like quiet wallets otherwise */
      if (solPolling(ctx.env)) {
        const s = ctx.sol ? await ctx.sol('status').catch(() => null) : null, live = !!(s && s.okAt && Date.now() - s.okAt < 300_000);
        /* the audience object's own clock moves only for a wallet followed by
           name: one quiet wallet read as a tracker dead for 63 hours (2026-12-29) */
        st.tracker.heardAt = Math.max(st.tracker.heardAt, (s && s.wtradeAt) || 0);
        Object.assign(st.tracker, { feed: live ? 'ok' : 'error', watched: (s && s.wallets) || 0, trades: (s && s.wtrades) || 0, sent: (s && s.wsent) || 0,
          error: live ? '' : String((s && s.err) || 'the Solana watcher is not answering').slice(0, 160) });
      } else {
        const h = st.helius || {};
        Object.assign(st.tracker, { feed: h.exists ? 'ok' : 'error', watched: h.addresses || 0,
          error: h.exists ? '' : String(h.error || (h.configured ? 'Helius holds no webhook for it' : 'no Helius key')).replace(/api-key=[\w-]+/g, 'api-key=…').slice(0, 160) });
      }
    }
  }
  return st;
}
let doHealthMem = { at: 0, v: null };

/* the last count, less what the operator hid since */
async function warsShown(ctx, hid) {
  const w = await ctx.store.get(WARS_KEY).catch(() => null);
  if (!w || !w.day || !Array.isArray(w.rows)) return null;
  return { ...w, rows: w.rows.filter(r => !(hid && isHidden(hid, r))).map((r, i) => ({ ...r, rank: i + 1 })) };
}

/* Whom a console test goes to: an id, or an @username of someone on the DM list
   (Telegram's apps show nobody their own id). */
async function dmTarget(ctx, raw) {
  const who = String(raw || '').trim();
  let id = /^\d{3,15}$/.test(who) ? +who : 0, name = '';
  if (ctx.audience && who) {
    const hit = ((await ctx.audience('search', { q: who, limit: 200 }).catch(() => null)) || {}).rows || [];
    const u = id ? hit.find(x => x.id === id) : hit.find(x => String(x.user || '').toLowerCase() === who.replace(/^@/, '').toLowerCase());
    if (u) { id = u.id; name = u.user ? '@' + u.user : u.name || ''; }
  }
  if (!id) return { error: who ? who + ' is not on the DM list. Open the bot in Telegram, press Start, then test again.' : 'put your Telegram @username or id in the box first' };
  return { id, to: name || 'id ' + id };
}
const dmWhy = (r, to) => r.r === 'gone' ? (/blocked/i.test(r.why) ? to + ' has blocked the bot. Unblock it in Telegram, press Start, then test again.'
    : /deactivated/i.test(r.why) ? 'that Telegram account no longer exists' : to + ' has not pressed Start on the bot. Open it in Telegram, press Start, then test again.')
  : r.r === 'bad' ? 'Telegram cannot read this message, so nobody would get it: ' + r.why
  : r.r === 'limited' ? 'Telegram asked the bot to slow down — try again in ' + r.after + ' seconds' : 'Telegram refused it: ' + r.why;

/* after a tracker-wide change made from the console */
async function tgEnsureAudience(ctx) {
  return tgSyncHelius(ctx.env, ctx.store, ctx.audience);
}

/* where a token sits on the Trending tab right now, from what this isolate
   already holds — for the buy alert's "#4 trending on the bubble map" */
function mapRank(key) {
  const d = cacheFor('trending').data;
  if (!key || !d || !Array.isArray(d.tokens)) return null;
  const i = d.tokens.findIndex(t => t && (t.addr || t.mint) === key);
  return i >= 0 ? { rank: i + 1 } : null;
}

/* **HEAD is answered like GET, without the body.** Every route here asks for
   `req.method === 'GET'`, so until 2027-01-01 a HEAD on the sitemap or on any data
   page said 404: link checkers, previews and some crawlers ask that way first and
   were told the page did not exist. */
export async function handle(req, ctx) {
  if (req.method !== 'HEAD') return route(req, ctx);
  const r = await route(new Request(req.url, { method: 'GET', headers: req.headers }), ctx);
  if (r && r.body) r.body.cancel().catch(() => {});
  return r && new Response(null, { status: r.status, headers: r.headers });
}

async function route(req, ctx) {
  setGa(ctx.env.GA_ID);
  setCoingeckoKey(ctx.env.COINGECKO_KEY);
  /* optional: Jupiter's keyed host, a quota of our own (src/jupfeed.mjs) */
  setJupKey(ctx.env.JUP_API_KEY);
  if (!ctx.mapRank) ctx.mapRank = mapRank;
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  /* <slug>.pumpbubble.fun — a launched token's own site (src/launch.mjs).
     Its page is the root; art and icons are served as on the main site;
     anything else goes to the main site. www is the main site. */
  const sub = subOf(url.hostname);
  if (sub) {
    if (sub === 'www') return Response.redirect(MAIN_ORIGIN + url.pathname + url.search, 301);
    if (path === '/') {
      const r = ctx.launch ? await ctx.launch('mintOfSlug', { slug: sub }).catch(() => null) : null;
      if (!r || !r.ok) return Response.redirect(MAIN_ORIGIN + '/launch', 302);
      return renderToken(ctx, url, r.mint, siteUrl(sub));
    }
    if (!/^\/(api\/img|favicon\.png|mark\.png|og\.png|icon-\d+\.png)$/.test(path)) return Response.redirect(MAIN_ORIGIN + url.pathname + url.search, 302);
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
      },
    });
  }

  /* Count page reads here, where every request passes, rather than from a
     script an ad blocker or our own CSP would stop. Never let counting fail a
     request — a missed pageview is not worth a 500. */
  if (ctx.store?.available && shouldCount(path, req.method)) {
    try {
      await record(req, path, ctx.env.IMG_SECRET || 'salt');
      if (dueForFlush()) {
        const p = flushStats(ctx.store);
        if (ctx.waitUntil) ctx.waitUntil(p); else await p;
      }
    } catch { /* best effort */ }
  }

  try {
    /* -------------------------------------------------- /api/compute/gpus */
    /* The Compute strip as an open feed: what one GPU rents for, an hour, on
       Akash's open market, with the day's and week's move and, on ?history=1,
       the hourly points behind them. Free with a link back — it is what the
       grant proposal to Akash offers, live before it is asked for. Read from
       the same ten-minute board the map uses, so a caller costs no upstream
       call; the edge and the caller may cache it five minutes. */
    if (path === '/api/compute/gpus') {
      const limited = rateLimit(req, 'gpuapi', 60, 60_000);
      if (limited) return limited;
      const board = await gpuBoardCached(ctx).catch(() => null);
      let hist = null;
      if (url.searchParams.get('history') === '1') {
        try { hist = await ctx.store.get(GPU_HIST_KEY); } catch { /* none yet */ }
      }
      return json(gpuFeed(board, hist), board ? 200 : 503,
        { 'cache-control': 'public, max-age=300' });
    }

    /* --------------------------------------------------- /api/compute/map */
    /* The Compute tab's map view (src/computemap.mjs): Akash's providers from
       the ComputeDO, the GPU board, and the static power, grid and data-center
       data. It was a page of its own for a day (/compute-map); asked to live in
       the tab instead, that address now opens the tab on the map. */
    /* ------------------------------------------------- the Launch Kit */
    /* src/launch.mjs has the why. Metadata and images live at /m/<id>,
       content-addressed and immutable; /api/launch/* builds, checks, sends
       and confirms a pump.fun create the creator signs; /t/<mint> is the
       token's page. No route here ever sees a private key. */
    const m = /^\/m\/([0-9a-f]{32})\.(json|png|jpg|gif|webp)$/.exec(path);
    if (m && req.method === 'GET') {
      if (!ctx.launch) return json({ ok: false }, 404);
      const f = await ctx.launch('getFile', { id: m[1] }).catch(() => null);
      if (!f || !f.ok) return new Response('not found', { status: 404 });
      return new Response(b64dec(f.b64), { headers: { 'content-type': f.type, 'cache-control': 'public, max-age=31536000, immutable',
        'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
    }
    if (path === '/api/launch/meta' && req.method === 'POST') {
      const limited = rateLimit(req, 'lmeta', 12, 3600_000);
      if (limited) return limited;
      if (!ctx.launch && !ctx.env.PINATA_JWT) return json({ ok: false, error: 'launches are not set up here' }, 503);
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
      const chk = checkLaunch(body || {});
      if (!chk.ok) return json({ ok: false, error: 'check ' + chk.errors.join(', '), fields: chk.errors }, 400);
      const dm = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
      if (!dm) return json({ ok: false, error: 'add a picture (PNG, JPG, GIF or WebP)', fields: ['image'] }, 400);
      let bytes;
      try { bytes = b64dec(dm[2]); } catch { return json({ ok: false, error: 'the picture could not be read', fields: ['image'] }, 400); }
      const type = imageType(bytes);
      if (!type) return json({ ok: false, error: 'the picture is not a PNG, JPG, GIF or WebP', fields: ['image'] }, 400);
      if (bytes.length > MAX_IMG) return json({ ok: false, error: 'the picture is over 512 KB', fields: ['image'] }, 400);
      const v = chk.value, mint = isKey(body.mint) ? body.mint : '';
      /* links the creator does not have yet are ours, and exist already:
         the page, the group's link (live once they make it), X */
      let slug = '';
      if (mint) {
        const own = ownLinks(url.origin, mint);
        /* its own <slug>.pumpbubble.fun, once the wildcard is live */
        if (!v.website && ctx.env.TOKEN_SUBDOMAINS === 'on' && ctx.launch) {
          const r = await ctx.launch('reserveSlug', { want: slugFrom(body.slug || v.symbol), mint }).catch(() => null);
          if (r && r.ok) { slug = r.slug; v.website = siteUrl(slug); }
        }
        if (!v.website) v.website = own.website;
        if (!v.telegram) v.telegram = own.telegram;
        if (!v.twitter) v.twitter = own.twitter;
      }
      try {
        let image, uri;
        if (ctx.env.PINATA_JWT) {
          image = await pinFile(ctx.env.PINATA_JWT, bytes, 'image.' + EXT[type], type);
          const mb = new TextEncoder().encode(JSON.stringify(metadata(v, image)));
          uri = await pinFile(ctx.env.PINATA_JWT, mb, 'metadata.json', 'application/json');
        } else {
          const iid = await contentId(bytes);
          await ctx.launch('putFile', { id: iid, type, b64: dm[2] });
          image = url.origin + '/m/' + iid + '.' + EXT[type];
          const mb = new TextEncoder().encode(JSON.stringify(metadata(v, image)));
          const mid = await contentId(mb);
          await ctx.launch('putFile', { id: mid, type: 'application/json', b64: b64enc(mb) });
          uri = url.origin + '/m/' + mid + '.json';
        }
        return json({ ok: true, uri, image, value: v, slug });
      } catch (e) {
        return json({ ok: false, error: 'the picture could not be stored — try again in a minute' }, 502);
      }
    }
    if (path === '/api/launch/tx' && req.method === 'POST') {
      const limited = rateLimit(req, 'ltx', 20, 3600_000);
      if (limited) return limited;
      let b = null;
      try { b = await req.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
      const chk = checkLaunch(b || {});
      const amount = +b.amount;
      const uriOk = typeof b.uri === 'string' && (b.uri.startsWith(url.origin + '/m/') || /^https:\/\/ipfs\.io\/ipfs\/[A-Za-z0-9]{20,80}$/.test(b.uri));
      if (!isKey(b.publicKey) || !isKey(b.mint) || b.publicKey === b.mint || !chk.ok || !uriOk || !(amount >= 0 && amount <= MAX_DEV_BUY)) return json({ ok: false, error: 'bad request' }, 400);
      const rpcU = rpcUrl(ctx.env);
      try {
        const bytes = await buildCreateTx({ publicKey: b.publicKey, mint: b.mint, name: chk.value.name, symbol: chk.value.symbol, uri: b.uri, amount });
        const why = checkCreateTx(parseTx(bytes), { user: b.publicKey, mint: b.mint });
        if (why) return json({ ok: false, error: 'refused: ' + why }, 502);
        const txB64 = b64enc(bytes);
        const sim = await simulateCost(rpcU, txB64, b.publicKey).catch(e => ({ err: String(e.message).slice(0, 160) }));
        if (sim.err) return json({ ok: false, error: /insufficient|0x1\b|lamports/i.test(sim.err + (sim.logs || []).join(' ')) ? 'not enough SOL in the wallet for this' : 'the launch would fail: ' + sim.err, logs: sim.logs || [] }, 400);
        if (sim.cost != null && sim.cost > costCap(amount)) return json({ ok: false, error: 'refused: it would take ' + (sim.cost / 1e9).toFixed(4) + ' SOL, more than the dev buy and fees' }, 502);
        return json({ ok: true, tx: txB64, cost: sim.cost, balance: sim.balance });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e).slice(0, 160) }, 502);
      }
    }
    if (path === '/api/launch/send' && req.method === 'POST') {
      const limited = rateLimit(req, 'lsend', 20, 3600_000);
      if (limited) return limited;
      let b = null;
      try { b = await req.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
      let bytes, tx;
      try { bytes = b64dec(b.tx); tx = parseTx(bytes); } catch { return json({ ok: false, error: 'bad transaction' }, 400); }
      const why = checkCreateTx(tx, { user: b.user, mint: b.mint });
      if (why) return json({ ok: false, error: 'refused: ' + why }, 400);
      if (!signed(bytes, tx, b.user) || !signed(bytes, tx, b.mint)) return json({ ok: false, error: 'not signed by both keys' }, 400);
      try {
        const sig = await rpc(rpcUrl(ctx.env), 'sendTransaction', [b.tx, { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 5 }]);
        return json({ ok: true, sig });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e).slice(0, 200) }, 502);
      }
    }
    if (path === '/api/launch/status') {
      const sig = url.searchParams.get('sig') || '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig)) return json({ ok: false }, 400);
      try {
        const r = await rpc(rpcUrl(ctx.env), 'getSignatureStatuses', [[sig], { searchTransactionHistory: false }]);
        const st = r && r.value && r.value[0];
        return json({ ok: true, state: st ? (st.err ? 'failed' : st.confirmationStatus || 'processed') : 'pending', err: st && st.err ? JSON.stringify(st.err).slice(0, 120) : '' });
      } catch (e) { return json({ ok: false, state: 'unknown' }, 502); }
    }
    if (path === '/api/launch/done' && req.method === 'POST') {
      let b = null;
      try { b = await req.json(); } catch { return json({ ok: false }, 400); }
      if (!isKey(b.mint) || !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(String(b.sig || ''))) return json({ ok: false }, 400);
      const v = await verifyLaunch(rpcUrl(ctx.env), b.sig, b.mint).catch(() => ({ ok: false, why: 'unreachable' }));
      if (!v.ok) return json({ ok: false, error: v.why }, 409);
      const chk = checkLaunch(b);
      const fin = ctx.launch ? await ctx.launch('finalSlug', { mint: b.mint }).catch(() => null) : null;
      const slug = (fin && fin.slug) || '';
      const entry = { mint: b.mint, sym: chk.value.symbol || '', name: chk.value.name || '', creator: v.creator, at: v.at || Date.now(), sig: b.sig, ...(slug ? { slug } : {}) };
      if (ctx.launch) await ctx.launch('record', { entry }).catch(() => null);
      /* the launch-day gift: free Tap wars taps, once per token ever (the
         same head start a buy-bot group gets; no free gold any more) */
      const taps = ctx.arena ? await ctx.arena('grant', { tok: { mint: b.mint, chain: 'solana', sym: entry.sym, name: entry.name }, n: BOT_BONUS, paid: true }).catch(() => null) : null;
      /* the creator's one-time code for the token's official Telegram group */
      const claim = ctx.launch ? await ctx.launch('newClaim', { mint: b.mint }).catch(() => null) : null;
      return json({ ok: true, page: '/t/' + b.mint, site: slug ? siteUrl(slug) : '', taps: (taps && taps.ok && taps.granted) || 0, claim: (claim && claim.code) || '' });
    }
    /* The token's own /tg and /x links (in its metadata from the launch):
       the creator's signed choice, else the group the bot made the invite
       for, else the token's page / a live search for its ticker on X. */
    const own = /^\/(tg|x)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
    if (own && req.method === 'GET' && isKey(own[2])) {
      const mint = own[2];
      const L = ctx.launch ? ((await ctx.launch('links', { mint }).catch(() => null)) || {}).links || {} : {};
      const to = u => Response.redirect(u, 302);
      if (own[1] === 'tg') return to(L.tg || L.invite || url.origin + '/t/' + mint + '?tg=soon');
      if (L.x) return to(L.x);
      let sym = L.sym || '';
      if (!sym) { const rec = ctx.launch ? await ctx.launch('get', { mint }).catch(() => null) : null; sym = (rec && rec.entry && rec.entry.sym) || ''; }
      if (!sym) { const c = await pumpCoin(mint).catch(() => null); sym = (c && c.symbol) || ''; }
      return to('https://x.com/search?q=' + encodeURIComponent(sym ? '$' + sym : mint) + '&f=live');
    }
    /* A creator points their token's links where they want, signed by the
       wallet that created it. The message is rebuilt here from the fields —
       never taken from the request — and must be minutes old. */
    if (path === '/api/launch/links' && req.method === 'POST') {
      const limited = rateLimit(req, 'llinks', 20, 3600_000);
      if (limited) return limited;
      let b = null;
      try { b = await req.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
      if (!isKey(b.mint) || !(Math.abs(Date.now() - +b.at) < 10 * 60_000)) return json({ ok: false, error: 'bad request' }, 400);
      const chk = checkLinks(b);
      if (!chk.ok) return json({ ok: false, error: 'check ' + chk.bad.join(', ') }, 400);
      const rec = ctx.launch ? await ctx.launch('get', { mint: b.mint }).catch(() => null) : null;
      const creator = (rec && rec.entry && rec.entry.creator) || ((await pumpCoin(b.mint).catch(() => null)) || {}).creator || '';
      if (!isKey(creator)) return json({ ok: false, error: 'no creator known for this token' }, 404);
      let sig = null;
      try { sig = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(b.signature) ? b58dec(b.signature) : b64dec(b.signature); } catch { sig = null; }
      const msg = linksMessage(b.mint, { x: b.x, telegram: b.telegram, website: b.website }, +b.at);
      if (!(await verifySig(creator, msg, sig))) return json({ ok: false, error: 'not signed by the token\u2019s creator' }, 403);
      /* a field not sent is left as it is; one sent empty is cleared */
      const patch = {};
      if (b.x !== undefined) patch.x = chk.links.x || null;
      if (b.telegram !== undefined) patch.tg = chk.links.tg || null;
      if (b.website !== undefined) patch.web = chk.links.web || null;
      await ctx.launch('setLinks', { mint: b.mint, patch });
      return json({ ok: true });
    }
    if (path === '/api/launch/slug') {
      const enabled = ctx.env.TOKEN_SUBDOMAINS === 'on' && !!ctx.launch;
      if (!enabled) return json({ ok: true, enabled: false });
      const want = slugFrom(url.searchParams.get('s') || '');
      const r = await ctx.launch('checkSlug', { want, mint: url.searchParams.get('mint') || '' }).catch(() => null);
      return json({ ok: true, enabled: true, want, slug: (r && r.slug) || '', free: !!(r && r.asked) });
    }
    if (path === '/api/launch/recent') {
      const list = ctx.launch ? await ctx.launch('recent', { n: 30 }).catch(() => null) : null;
      return json({ ok: true, launches: (list && list.launches) || [] }, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path.startsWith('/t/') && req.method === 'GET') {
      const mint = decodeURIComponent(path.slice(3).replace(/\/+$/, ''));
      if (!isKey(mint)) return Response.redirect(url.origin + '/', 302);
      /* a token with its own site sends its /t/ page there */
      if (ctx.env.TOKEN_SUBDOMAINS === 'on' && ctx.launch) {
        const sl = await ctx.launch('slugOf', { mint }).catch(() => null);
        if (sl && sl.ok) return Response.redirect(siteUrl(sl.slug) + url.search, 302);
      }
      return renderToken(ctx, url, mint);
    }

    /* The Perps tab's liquidation map (src/liqmap.mjs): read from the LiqDO,
       which holds the positions; kept 30 s per coin per isolate. */
    if (path === '/api/perps/liq') {
      const limited = rateLimit(req, 'liq', 60, 60_000);
      if (limited) return limited;
      const coin = String(url.searchParams.get('coin') || 'BTC');
      if (!/^[A-Za-z0-9]{1,16}$/.test(coin)) return json({ error: 'bad coin' }, 400);
      if (!ctx.liq) return json({ coin, coins: [], status: { off: true }, map: null });
      const hit = liqMem.get(coin);
      if (hit && Date.now() - hit.at < 30_000) return json(hit.v, 200, { 'cache-control': 'public, max-age=30' });
      const v = await within(ctx.liq('view', '?coin=' + encodeURIComponent(coin)).catch(e => ({ error: String((e && e.message) || e).slice(0, 120) })), 8000, null);
      if (!v || v.error) return hit ? json(hit.v) : json({ coin, coins: [], status: { err: (v && v.error) || 'timeout' }, map: null }, 503);
      liqMem.set(coin, { at: Date.now(), v });
      if (liqMem.size > 40) liqMem.delete(liqMem.keys().next().value);
      return json(v, 200, { 'cache-control': 'public, max-age=30' });
    }
    /* The Research tab (src/desk.mjs): six views of public records, read by the
       DeskDO on its own clock and kept in the edge cache. */
    if (path === '/api/research') {
      const limited = rateLimit(req, 'research', 60, 60_000);
      if (limited) return limited;
      const v = String(url.searchParams.get('view') || '');
      if (!DESK_VIEWS.includes(v)) return json({ ok: false, error: 'pick a view: ' + DESK_VIEWS.join(', ') }, 400);
      try {
        const ask = (fn, ...a) => { if (!fn) throw new Error('not here'); return within(fn(...a), 14_000, null); };
        return json(await researchPayload(v, { desk: x => ask(ctx.desk, 'view', x), traders: () => ask(ctx.liq, 'best'), notes: ctx.notes || null }), 200, { 'cache-control': 'public, max-age=60' });
      } catch (e) { return json({ ok: false, view: v, error: String((e && e.message) || e).slice(0, 140) }, 503); }
    }
    /* The Charts tab (src/why.mjs): ten price histories and the events on them.
       Everything is kept in the edge cache, the operator's own events included,
       so a view costs this request and nothing else. */
    if (path === '/api/charts') {
      const limited = rateLimit(req, 'charts', 60, 60_000);
      if (limited) return limited;
      try {
        return json(await chartsPayload({ notes: ctx.notes || null, mine: () => ctx.store.get('chartevents') }), 200, { 'cache-control': 'public, max-age=120' });
      } catch (e) { return json({ ok: false, error: String((e && e.message) || e).slice(0, 140) }, 503); }
    }
    if (path === '/api/compute/map') {
      const limited = rateLimit(req, 'cmap', 60, 60_000);
      if (limited) return limited;
      const [sites, board] = await Promise.all([computeSitesCached(ctx), gpuBoardCached(ctx).catch(() => null)]);
      return json(mapPayload({ sites, feed: gpuFeed(board, null), error: (sites && sites.error) || '' }), 200,
        { 'cache-control': 'public, max-age=300' });
    }
    if (path === '/compute-map') return Response.redirect(url.origin + '/?source=compute&view=map', 301);
    /* The Compute map's Minerals layer: USGS Mineral Commodity Summaries 2026
       (src/minerals.mjs, generated by scripts/minerals.mjs) and the marked
       mines and plants. Static, ~15 KB, fetched only when the layer opens. */
    if (path === '/api/compute/minerals') {
      const limited = rateLimit(req, 'cmin', 60, 60_000);
      if (limited) return limited;
      return json({ ...MINERALS, sites: MINERAL_SITES }, 200, { 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' });
    }

    /* ------------------------------------------------------- /api/tokens */
    /* The AI brief over Signals (src/aibrief.mjs). Off without
       ANTHROPIC_API_KEY. One brief per fifteen minutes whatever the traffic;
       the facts are the Signals table's own rows. */
    if (path === '/api/signals/brief') {
      const limited = rateLimit(req, 'brief', 30, 60_000);
      if (limited) return limited;
      const b = await getBrief({
        env: ctx.env, store: ctx.store,
        facts: async () => {
          if (!lastSignals || Date.now() - lastSignals.at > 5 * 60_000) await snapshot(ctx, sourceOf('signals'));
          return lastSignals ? briefFacts(lastSignals.tokens, { market: lastSignals.market }) : null;
        },
      });
      return json({ ok: !!b.text, ...b }, 200, { 'cache-control': b.text ? 'public, max-age=120' : 'no-store' });
    }

    if (path === '/api/tokens') {
      const limited = rateLimit(req, 'tokens', 180, 60_000);
      if (limited) return limited;

      const src = resolveSource(url);
      const snap = await snapshot(ctx, src);
      const { byMint } = await activeBoosts(ctx.store);

      /* Bids join the same paid-size pool as boosts, converted through USD, so
         the renderer needs no idea that bids exist and there is one definition
         of "paid size" rather than two that drift apart. A token that has both
         gets the sum, which is the honest answer. */
      const bidRows = await board(ctx.store);
      if (bidRows.length) {
        const asSpend = bidsAsBoostSpend(bidRows, snap.sol || 0);
        for (const [mint, b] of asSpend) {
          const cur = byMint.get(mint);
          if (cur) {
            cur.liveUsd += b.liveUsd;
            cur.spentUsd += b.spentUsd;
            cur.until = Math.max(cur.until, b.until);
            cur.rank = b.rank;
            cur.bid = true;
          } else {
            byMint.set(mint, b);
          }
        }
        for (const v of byMint.values()) v.bonus = bonusFromSpend(v.liveUsd);
      }
      /* Gold won by taps joins the same pool, as twelve dollars' worth of
         paid size — so it draws through the same curve, counts toward the
         same 25% guard, and re-adds through the same path when the token is
         not in this feed. A token that is also paid for gets the sum. */
      const arena = await arenaState(ctx);
      if (arena && arena.gold && arena.gold.length) {
        for (const r of arena.gold) {
          const cur = byMint.get(r.key);
          if (cur) { cur.liveUsd += TAP_GOLD_USD; cur.tap = r.taps; }
          else {
            byMint.set(r.key, {
              mint: r.key, sym: r.sym, name: r.name, img: r.img || '', mcap: r.mcap || 0,
              ...(r.chain && r.chain !== 'solana' ? { chain: r.chain } : {}),
              liveUsd: TAP_GOLD_USD, spentUsd: 0, until: Date.now() + 60_000, tap: r.taps, bonus: 0,
            });
          }
        }
        for (const v of byMint.values()) v.bonus = bonusFromSpend(v.liveUsd);
      }
      let tokens = applyBoosts(snap.tokens.map(t => ({ ...t })), byMint);

      /* Monthly and yearly change for stocks is filled in by cron, one slice at
         a time, and merged here. A symbol not reached yet reports null and
         renders grey rather than holding up the map. */
      if (src.id === 'stocks') {
        try { tokens = applyWindows(tokens, await loadWindows(ctx.store)); } catch {}
      }
      /* Same arrangement for the whole-market view, from Binance rather than
         Yahoo. CoinPaprika's own 30d and 1y are zero on the free tier. */
      if (src.id === 'majors') {
        try { tokens = applyCryptoWin(tokens, await loadCryptoWin(ctx.store)); } catch {}
      }
      /* A top trader who is also a paid KOL earns two ways: what they banked
         trading (pump.fun's PnL board, per position) and the USDC pump.fun
         paid them for calling (its payout board). The board ranks the first;
         the second is joined on beside it, never added into it, so the page
         can tell a trader from a KOL whose income is partly rewards. */
      let earn = null;
      if (src.id.startsWith('traders-')) {
        earn = {};
        try { tokens = await withRewards(ctx, tokens, src.id.slice(8), earn); } catch { earn = null; /* the table still works */ }
      }
      /* Top callers too: who earns the most from calling, beside how good
         the calls are (daily → 1d, weekly → 1w, monthly → 1m, as for traders) */
      if (src.id.startsWith('callers-')) {
        try { tokens = await withRewards(ctx, tokens, src.id.slice(8)); } catch { /* the table still works */ }
      }
      /* Compute mixes both, so each row takes the windows of its own kind:
         keyed by symbol, a coin and a company sharing a ticker would trade
         numbers otherwise. */
      let gpus = null;
      if (src.id === 'compute') {
        try {
          const [sw, cw] = await Promise.all([loadWindows(ctx.store), loadCryptoWin(ctx.store)]);
          applyWindows(tokens.filter(t => String(t.id).startsWith('stock:')), sw);
          applyCryptoWin(tokens.filter(t => String(t.id).startsWith('cg:')), cw);
        } catch {}
        gpus = await gpuBoardCached(ctx).catch(() => null);
      }

      /* A boosted token that dropped out of the pump.fun feed is re-added so a
         paid bubble never disappears before its time is up. */
      /* Keyed the same way applyBoosts is. Built from `mint` alone this set
         was {''} for an EVM chain, so a boosted Base token was judged absent
         and re-added next to the copy that was already there — two gold MAC
         bubbles, one of them with no data behind it. */
      const have = new Set(tokens.map(t => t.addr || t.mint));
      const readd = [];
      for (const [mint, b] of TABLE_FEED(src.id) ? [] : byMint) {
        if (have.has(mint)) continue;

        /* Art has to go through the signed proxy, exactly like every token in
           the feed. A raw ipfs.io URL is blocked by the page's own CSP
           (img-src 'self'), so a re-added bubble rendered with no picture at
           all — which is the whole point of a paid bubble, missing. The tokens
           built by buildSnapshot are signed there; these never passed through
           it, so they are signed here. */
        let img = '';
        if (b.img && ctx.env.IMG_SECRET) {
          try {
            /* Already a proxy URL if the boost was stored after this landed;
               a raw upstream URL if it was stored before. Sign only the raw
               ones, or the second signing would sign the proxy path itself. */
            img = b.img.startsWith('/api/img?')
              ? b.img
              : '/api/img?u=' + encodeURIComponent(b.img) +
                '&s=' + await signUrl(b.img, ctx.env.IMG_SECRET);
          } catch { img = ''; }
        }
        /* A paid bubble appears in whichever view the visitor is looking at,
           regardless of which feed the token came from. Scoping it to its own
           feed meant a boosted bonding token was invisible on the default map —
           the buyer paid and saw nothing, which is the one outcome that cannot
           happen here.
           The scale problem that scoping was meant to solve is handled where it
           belongs, in sizes(): a boosted bubble is sized by what was paid rather
           than by its market cap, so an out-of-place cap no longer distorts
           anything. */
        /* A boost on an EVM chain carries a contract address where a Solana
           boost carries a mint. Putting that address in `mint` would send the
           chart link to pump.fun, which has never heard of it. */
        const evm = /^0x[0-9a-fA-F]{40}$/.test(mint);
        readd.push({
          id: (b.chain ? b.chain + ':' : '') + mint,
          mint: evm ? '' : mint,
          ...(evm ? { addr: mint.toLowerCase() } : {}),
          sym: b.sym || mint.slice(0, 4), name: b.name || b.sym || 'boosted',
          img, mcap: b.mcap || 0, vol: 0,
          /* null, not zero. If nothing below fills these in, the map greys the
             bubble and the share card refuses to render — both of which say
             "we do not know" instead of "it did not move". */
          pc: { m5: null, h1: null, h6: null, h24: null },
          grad: true, solid: true, flags: [], copies: 1,
          boost: b.bonus, boostUsd: b.spentUsd, boostUntil: b.until,
        });
      }

      if (readd.length) {
        const now = Date.now();
        const keyOf = t => t.addr || t.mint;
        const stale = readd.filter(t => {
          const c = boostMkt.get(keyOf(t));
          return !c || (now - c.at) > BOOST_MKT_TTL;
        });

        /* Solana boosts go through the batched DexScreener pass; a boost on any
           other chain is resolved individually, because enrich() is told one
           chain per call and these can be on several at once. There are only
           ever a handful of paid bubbles, so one request each is cheap. */
        const evmStale = stale.filter(t => isEvmAddr(keyOf(t)));
        const solStale = stale.filter(t => !isEvmAddr(keyOf(t)));

        if (solStale.length) {
          try {
            await enrich(solStale);
            for (const t of solStale) {
              /* enrich fills rawImg when a token has no art; these already
                 carry a signed proxy URL, so the raw one would only travel
                 unused and blocked by the page's own CSP. */
              delete t.rawImg;
              boostMkt.set(keyOf(t), { at: now, pc: t.pc, vol: t.vol, price: t.price, mcap: t.mcap });
            }
          } catch { /* leave them null; grey is honest */ }
        }

        for (const t of evmStale) {
          try {
            const live = await resolveAnyToken(keyOf(t), ctx.env.IMG_SECRET);
            if (!live) continue;
            boostMkt.set(keyOf(t), {
              at: now, pc: live.pc, vol: live.vol, price: live.price, mcap: live.mcap,
            });
          } catch { /* grey is honest */ }
        }

        for (const t of readd) {
          const c = boostMkt.get(keyOf(t));
          if (!c) continue;
          if (c.pc) t.pc = c.pc;
          if (Number.isFinite(c.vol)) t.vol = c.vol;
          if (Number.isFinite(c.price)) t.price = c.price;
          /* A boost record stores the market cap at purchase. Months later that
             is a stale number wearing a live label. */
          if (Number.isFinite(c.mcap) && c.mcap > 0) t.mcap = c.mcap;
        }
        tokens.push(...readd);
      }

      /* the operator's hide list — off every tab, whatever put it there */
      const hid = await hiddenSet(ctx);
      if (hid.size) tokens = tokens.filter(t => !isHidden(hid, t));

      /* Say on the token that its gold was tapped for, not paid for. */
      for (const [k, b] of byMint) if (b.tap) {
        const t = tokens.find(x => (x.addr || x.mint) === k);
        if (t) t.tapGold = b.tap;
      }

      return jsonCompact({
        ok: true,
        ts: snap.ts,
        /* a swept chain is as old as its middle price, not as its build (dataAt) */
        age: Date.now() - (snap.dataAt || snap.ts),
        sol: snap.sol,
        source: snap.source,
        sourceLabel: snap.sourceLabel,
        boostable: snap.boostable,
        /* which upstream answered: 'jupiter' while pump.fun refuses servers */
        upstream: snap.upstream || undefined,
        /* a board served from its last read (Traders while pump.fun refuses), and when */
        asOf: snap.asOf || undefined,
        sources: publicSources(),
        /* Sent once per response rather than per token: 300 near-identical
           URLs for a button most visitors never press is wasted payload. */
        buy: buyConfig(ctx.env),
        enriched: snap.enriched,
        withArt: snap.withArt,
        signed: snap.signed,
        mode: src.id,
        solid: snap.solid,
        /* Trending only: whether pump.fun's board answered, and how fast. */
        movers: snap.movers || undefined,
        /* Signals only: counts by type, which feeds it read, whether the AI brief is on */
        signals: snap.signals || undefined,
        callers: snap.callers || undefined,
        /* Traders only: the bounds that let callouts and trading be compared (withRewards) */
        earnings: earn || undefined,
        kols: snap.kols || undefined,
        insiders: snap.insiders || undefined,
        /* Compute only: the GPU-hour price board */
        compute: gpus || undefined,
        /* Cards only: the window's totals, the pulls and the big hits */
        cards: snap.cards || undefined,
        /* on every feed, so the page knows whether to show the Cards tab */
        cardsOn: cardsOn(ctx.env) || undefined,
        /* ETF flows only: the table's data; on every feed, whether the tab shows */
        etf: snap.etf || undefined,
        etfOn: etfOn(ctx.env) || undefined,
        /* Calendar only: FOMC, releases, earnings */
        calendar: snap.calendar || undefined,
        events: snap.events || undefined,
        arena: snap.arena || undefined,
        goldShare: goldShare(visibleSet(tokens, byMint)),
        /* a swept chain's middle price is some minutes old by design; past a
           quarter of an hour the sweep is being refused */
        stale: snap.dataAt ? Date.now() - snap.dataAt > 15 * 60_000 : Date.now() - snap.ts > SNAPSHOT_TTL * 3,
        /* why a feed is older than its lifetime: its last build's error, query strings cut */
        buildError: cacheFor(src.id).err && Date.now() - snap.ts > (src.ttl || SNAPSHOT_TTL)
          ? String(cacheFor(src.id).err).replace(/\?\S*/g, '').slice(0, 120) : undefined,
        degraded: !!snap.degraded,
        tokens,
      });
    }

    /* ----------------------------------------------------------- /api/tap */
    /* Put a token in the arena. Identity is resolved from the chain, the same
       way a boost order does it, so the arena cannot be told a mint is a
       token it is not. */
    if (path === '/api/tap/add' && req.method === 'POST') {
      if (!ctx.arena) return json({ ok: false, error: 'the arena is not running' }, 503);
      const limited = rateLimit(req, 'tapadd', 12, 60_000);
      if (limited) return limited;
      const body = await req.json().catch(() => ({}));
      const ca = String(body.ca || '').trim();
      if (!isCA(ca)) return json({ ok: false, error: 'that is not a contract address' }, 400);
      const t = await resolveAnyToken(ca, ctx.env.IMG_SECRET);
      if (!t) return json({ ok: false, error: 'no market found for that address' }, 404);
      const tok = {
        mint: t.mint || '', addr: t.addr || '', chain: t.chain || 'solana',
        sym: t.sym, name: t.name, img: t.img || '', mcap: t.mcap || 0,
      };
      let r;
      try { r = await ctx.arena('add', { tok, ip: ipNet(req) }); } catch (e) { return tapsDown(e); }
      /* the next poll from this isolate sees the new row, not an older list */
      tapsMoved(ctx);
      return json(r, r.ok ? 200 : 400);
    }

    /* who is tapping: level, streak, what is left today. Their id is a random
       one made in their browser, sent in a body so it is in no log. */
    if (path === '/api/tap/me' && req.method === 'POST') {
      if (!ctx.arena) return json({ ok: false }, 503);
      const limited = rateLimit(req, 'tapme', 20, 60_000);
      if (limited) return limited;
      const body = await req.json().catch(() => ({}));
      const rest = await gateOf(ctx).resting();
      if (rest) return tapsPaused(rest);
      try { return json(await ctx.arena('me', { pid: String(body.p || ''), ip: ipNet(req) }), 200, { 'cache-control': 'no-store' }); } catch (e) { return tapsDown(e); }
    }

    /* A batch of taps. The page counts locally and sends every second or
       so; the arena applies its per-address caps and answers with the score
       as it stands. `sec-fetch-site` is stamped same-origin by a browser
       fetching from our own page and by nothing else — a cheap first door,
       not a lock; the caps are the control. */
    if (path === '/api/tap' && req.method === 'POST') {
      if (!ctx.arena) return json({ ok: false, error: 'the arena is not running' }, 503);
      /* A door, not a lock — the per-address caps are the control. Requiring
         the header to *equal* same-origin locked out every browser that does
         not send it, which includes Safari before 16.4: an iPhone is the most
         likely device at a tap game and it would have got 403 on every tap,
         silently. So a header that is present and says cross-site is refused,
         and one that is absent falls through to Origin, which a POST carries
         whether or not Sec-Fetch does. */
      const sfs = req.headers.get('sec-fetch-site');
      if (sfs && sfs !== 'same-origin') {
        return json({ ok: false, error: 'taps come from the page' }, 403);
      }
      const origin = req.headers.get('origin');
      if (origin) {
        let bad = true;
        try { bad = new URL(origin).host !== url.host; } catch { bad = true; }
        if (bad) return json({ ok: false, error: 'taps come from the page' }, 403);
      }
      /* the page sends a batch every four seconds, so sixty a minute is four
         people on one connection; nine hundred a day is one tap at a time */
      const limited = rateLimit(req, 'tap', 60, 60_000) || rateLimit(req, 'tapday', 900, 864e5);
      if (limited) return limited;
      const body = await req.json().catch(() => ({}));
      const key = String(body.key || '');
      const n = Math.floor(+body.n || 0);
      if (!TAP_KEY.test(key) || n <= 0) return json({ ok: false, error: 'bad tap' }, 400);
      /* An address that has had its day, or a game that has spent its own, is
         answered here: the object would only say the same, at a request each. */
      const gate = gateOf(ctx), rest = await gate.resting();
      if (rest) return tapsPaused(rest);
      if (await gate.done(ipNet(req))) return json({ ok: false, error: 'that is your 1,500 for today, bring friends', left: 0, limited: true }, 429);
      /* While a token is boosted its taps count double: a sale's perk, so gold
         won by taps does not earn it. A failed read is an ordinary tap. */
      const paid = await activeBoosts(ctx.store).catch(() => null);
      let r;
      try { r = await gate.tap(ctx.arena, { key, n, ip: ipNet(req), pid: String(body.p || ''), x2: !!(paid && paid.byMint.get(key)) }, keepOf(ctx)); } catch (e) { return tapsDown(e); }
      cacheFor('taps').at = 0;
      return json(r, r.ok ? 200 : r.rest ? 503 : 400);
    }

    /* --------------------------------------------------------- /api/stats */
    /* Public on purpose. Nobody bids for attention without evidence the
       attention exists, so the traffic number is part of the pitch — the same
       reason outbid.lol puts its visitor count on its own board. */
    /* which tabs a visit opened, sent once as the page is left */
    if (path === '/api/seen' && req.method === 'POST') {
      const sfs = req.headers.get('sec-fetch-site');
      if ((!sfs || sfs === 'same-origin') && !rateLimit(req, 'seen', 20, 60_000) && ctx.store?.available && recordTabs(url.searchParams.get('t')) && dueForFlush()) {
        const p = flushStats(ctx.store); if (ctx.waitUntil) ctx.waitUntil(p); else await p;
      }
      return new Response(null, { status: 204 });
    }
    if (path === '/api/stats') {
      const { tabs, ...s } = await statsSummary(ctx.store, 7);   // the tabs are the console's
      return json({ ok: true, ...s }, 200, { 'cache-control': 'public, max-age=60' });
    }

    /* --------------------------------------------------------- /api/board */
    /* The board rendered as HTML for the worker to inject. Same reason as
       /market: this is the page people link to when they take #1, and a link
       that unfurls into an empty canvas gets clicked once. */
    if (path === '/api/board') {
      const rows = await board(ctx.store);
      return json({
        ok: true,
        ts: Date.now(),
        summary: boardSummary(rows, { floor: FLOOR_SOL }),
        table: boardTable(rows, { increment: INCREMENT_SOL, floor: FLOOR_SOL }),
        jsonld: boardJsonLd(rows, 'https://pumpbubble.fun/board'),
      }, 200, { 'cache-control': 'public, max-age=15' });
    }

    /* ---------------------------------------------------------- /api/bids */
    /* The board, and what each rank costs to take. Public and unauthenticated:
       the whole mechanic depends on everyone being able to see the price of
       being #1 without committing to anything. */
    if (path === '/api/bids') {
      const rows = await board(ctx.store);
      const top = await priceFor(ctx.store, 1);
      return json({
        ok: true,
        floorSol: FLOOR_SOL,
        incrementSol: INCREMENT_SOL,
        treasury: ctx.env.TREASURY_WALLET || null,
        top,
        board: rows,
      });
    }

    /* Where a given token stands, and the cheapest way up. Quoting the gap
       rather than the full price is what makes defending a rank affordable
       enough that a bidding war actually happens. */
    if (path === '/api/bid/standing') {
      const mint = url.searchParams.get('mint') || '';
      if (!isMint(mint)) return json({ ok: false, error: 'that is not a valid token mint' }, 400);
      return json({ ok: true, ...(await standing(ctx.store, mint)) });
    }

    /* --------------------------------------------------- /api/bid/order */
    if (path === '/api/bid/order' && req.method === 'POST') {
      const limited = rateLimit(req, 'order', 30, 600_000);
      if (limited) return limited;

      /* Same three refusals as a boost: never quote a price we cannot honour. */
      if (!ctx.env.TREASURY_WALLET) return json({ ok: false, error: 'bidding is not open yet' }, 503);
      if (!ctx.store.available) return json({ ok: false, error: 'bidding is temporarily closed — storage is not configured' }, 503);

      const body = await req.json().catch(() => ({}));
      /* Bids stay Solana-only. The board ranks pump.fun tokens and nothing here
         has been taught to price anything else; widening it would be a money
         path nobody had asked for. */
      if (!isMint(body.mint)) return json({ ok: false, error: 'that is not a valid token mint' }, 400);

      const solAmount = Number(body.sol);
      if (!(solAmount >= FLOOR_SOL)) {
        return json({ ok: false, error: `the smallest bid is ${FLOOR_SOL} SOL` }, 400);
      }

      /* Identity comes from our own data, never the caller — same rule as a
         boost. A bid can name any pump.fun token, including one too small to be
         on the map, which is exactly who wants to buy visibility. */
      let tok = null;
      for (const sid of ['pumpfun', 'bonding']) {
        const s = cacheFor(sid).data;
        tok = s?.tokens.find(t => t.mint === body.mint);
        if (tok) break;
      }
      if (!tok) tok = await fetchCoin(body.mint, ctx.env.IMG_SECRET);
      if (!tok) return json({ ok: false, error: 'pump.fun has no token with that address' }, 404);

      const solPrice = await solPriceNow(ctx);
      if (!(solPrice > 0)) return json({ ok: false, error: 'no SOL price available right now' }, 503);

      const inFlight = (await listPending(ctx.store)).map(o => o.lamports);
      const refCode = isCode(body.ref) && await getAffiliate(ctx.store, body.ref) ? body.ref : '';

      let order;
      try {
        order = await createOrder({
          kind: 'bid', bidSol: solAmount, taken: inFlight,
          mint: body.mint, sym: tok.sym, name: tok.name, img: tok.img, mcap: tok.mcap,
          grad: !!tok.grad, solPrice, treasury: ctx.env.TREASURY_WALLET, ref: refCode,
        });
      } catch (e) {
        return json({ ok: false, error: String(e.message || e) }, 400);
      }

      /* Say plainly where this lands them, before they pay. Being outbid later
         is the product working, but being surprised at checkout is not. */
      const st = await standing(ctx.store, body.mint);
      const rows = await board(ctx.store);
      const after = (st.current?.sol || 0) + order.amountSol;
      const wouldBeRank = rows.filter(r => r.mint !== body.mint && r.sol > after).length + 1;
      order.projection = {
        currentSol: st.current?.sol || 0,
        afterSol: Math.round(after * 1e6) / 1e6,
        rankNow: st.current?.rank || null,
        rankAfter: wouldBeRank,
      };

      await addPending(ctx.store, order);
      const token = await signOrder(order, ctx.env.IMG_SECRET);
      return json({ ok: true, order, token });
    }

    /* Click-throughs on a ranked token. Counted here rather than in the page so
       the number belongs to us — it is the evidence the next bidder weighs. */
    if (path === '/api/bid/click') {
      const mint = url.searchParams.get('mint') || '';
      if (!isMint(mint)) return json({ ok: false, error: 'bad mint' }, 400);
      const limited = rateLimit(req, 'click', 120, 60_000);
      if (limited) return limited;
      const clicks = await countClick(ctx.store, mint);
      return json({ ok: true, clicks });
    }

    /* ------------------------------------------------------------ /market */
    /* Dev serves the rendered page here; in production the worker does it so
       the injection happens ahead of the asset layer. Same renderer either way. */
    if ((path === '/market' || path === '/board') && ctx.readAsset) {
      const shell = await ctx.readAsset(path === '/board' ? '/board.html' : '/market.html');
      if (!shell) return null;
      let body = shell;
      if (path === '/board') {
        const rows = await board(ctx.store);
        body = shell
          .replace('<!--BOARD_SUMMARY-->', boardSummary(rows, { floor: FLOOR_SOL }))
          .replace('<!--BOARD_TABLE-->', boardTable(rows, { increment: INCREMENT_SOL, floor: FLOOR_SOL }))
          .replace('<!--BOARD_JSONLD-->', boardJsonLd(rows, 'https://pumpbubble.fun/board'));
      } else {
        const snap = await snapshot(ctx, 'majors').catch(() => null);
        if (snap) body = renderMarketPage(shell, snap, 'https://pumpbubble.fun/market');
      }
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
      });
    }

    /* -------------------------------------------------------- /api/market */
    /* The market page rendered as HTML, on the server. A canvas is an empty box
       to a crawler — measured, 196 indexable words on the homepage and not one
       coin name — which is why a market-overview query finds coin360 and not
       us. The adapters serve it; the worker injects it into the page. */
    if (path === '/api/market') {
      const snap = await snapshot(ctx, 'majors').catch(() => null);
      if (!snap) return json({ ok: false, error: 'market data unavailable' }, 503);
      return json({
        ok: true,
        ts: snap.ts,
        summary: marketSummary(snap.tokens),
        table: marketTable(snap.tokens),
        jsonld: marketJsonLd(snap.tokens, { url: 'https://pumpbubble.fun/market' }),
      }, 200, { 'cache-control': 'public, max-age=60' });
    }

    /* --------------------------------------------------------- /api/embed */
    /* What this embed is allowed to do. Called by the embedded page itself, so
       partner permissions are decided here rather than trusted from a query
       string that anyone could copy off someone else's site. */
    if (path === '/api/embed') {
      const cfg = await embedConfig(url.searchParams.get('k') || '', ctx.env.IMG_SECRET);
      return json({
        ok: true,
        ...cfg,
        accent: safeAccent(cfg.accent),
        home: 'https://pumpbubble.fun',
      }, 200, { 'cache-control': 'public, max-age=60' });
    }

    /* --------------------------------------------------- /api/swap-config */
    /* The swap page's fee: our Jupiter referral account and its bps, or
       `fee: false`. Public by construction — the account is written into
       every swap it earns on. */
    if (path === '/api/swap-config') {
      return json({ ok: true, ...swapConfig(ctx.env) }, 200, { 'cache-control': 'public, max-age=300' });
    }
    if (path === '/api/swap/tokens') {
      const limited = rateLimit(req, 'swaptok', 60, 60_000);
      if (limited) return limited;
      const chain = String(url.searchParams.get('chain') || '');
      if (!SWAP_LIST_SRC[chain]) return json({ ok: false, error: 'no list for that chain' }, 400);
      return json({ ok: true, chain, tokens: await swapList(ctx, chain) }, 200, { 'cache-control': 'public, max-age=60' });
    }

    /* -------------------------------------------------- /api/trader/* */
    /* Any pump.fun account, trading against callout rewards, same windows on
       both sides (src/traderlookup.mjs). Two routes: who matches a name, and
       one wallet's figures. Each costs three or four pump.fun reads, so both
       are cached per isolate for five minutes and limited per caller. */
    if (path === '/api/trader/search' || path === '/api/trader') {
      const limited = path === '/api/trader/search'
        ? rateLimit(req, 'tsearch', 40, 60_000) : rateLimit(req, 'trader', 20, 60_000);
      if (limited) return limited;
      /* avatars through the signed proxy: the page's CSP allows images from itself only */
      const sign = async p => {
        if (p && p.avatar && ctx.env.IMG_SECRET) {
          try { p.avatar = '/api/img?u=' + encodeURIComponent(p.avatar) + '&s=' + await signUrl(p.avatar, ctx.env.IMG_SECRET); }
          catch { p.avatar = ''; }
        } else if (p) p.avatar = '';
        return p;
      };
      try {
        if (path === '/api/trader/search') {
          const q = cleanQuery(url.searchParams.get('q'));
          if (!q) return json({ ok: false, error: 'type at least two letters of a username, or a wallet' }, 400);
          const people = (await searchPeople(q)).map(p => ({ ...p }));
          await Promise.all(people.map(sign));
          return json({ ok: true, q, people }, 200, { 'cache-control': 'public, max-age=120' });
        }
        const w = (url.searchParams.get('w') || '').trim();
        if (!isMint(w)) return json({ ok: false, error: 'that is not a Solana wallet' }, 400);
        let r = await lookupTrader(w);
        if (!r.trading && r.callouts && ctx.callers) {
          try { r = withBoards(r, await ctx.callers('boards', { wallet: w })); } catch { /* the callout side still stands */ }
        }
        const out = { ...r, profile: { ...r.profile } };
        await sign(out.profile);
        /* a read that ran out of time is worth asking again; the rest is final for five minutes */
        const again = Object.values(r.errors || {}).includes('timeout');
        return json({ ok: true, ...out }, 200, { 'cache-control': again ? 'no-store' : 'public, max-age=120' });
      } catch (e) {
        if (e && e.challenge) {
          return json({ ok: false, pump: true,
            error: 'pump.fun is refusing requests from servers right now — try again in a few minutes' }, 503);
        }
        return json({ ok: false, error: 'pump.fun did not answer (' + String((e && (e.status || e.message)) || 'error').slice(0, 60) + ')' }, 502);
      }
    }

    /* --------------------------------------------------------- /api/token */
    /* Resolve one mint so the boost modal can show the art and ticker as soon
       as a contract address is pasted. Paying is the wrong moment to discover
       which token you actually named. */
    if (path === '/api/token') {
      const limited = rateLimit(req, 'token', 60, 60_000);
      if (limited) return limited;

      const mint = url.searchParams.get('mint') || '';
      if (!isCA(mint)) return json({ ok: false, error: 'that is not a valid contract address' }, 400);

      /* prefer a feed we already hold — free, and already image-signed */
      /* check every warm cache, whichever sources happen to be loaded */
      const want = isEvmAddr(mint) ? mint.toLowerCase() : mint;
      for (const [sid, c] of caches) {
        const mode = sid;
        const hit = c.data?.tokens.find(t => (t.addr || t.mint) === want);
        if (hit) return json({ ok: true, token: hit, from: mode });
      }

      /* Not in any warm feed: resolve it on whatever chain it lives on. */
      const t = await resolveAnyToken(mint, ctx.env.IMG_SECRET);
      if (!t) return json({ ok: false, error: 'no token found with that contract address' }, 404);
      return json({ ok: true, token: t, from: t.chain || 'pump.fun' });
    }

    /* ------------------------------------------------------- /api/card */
    /* The share image. A PNG rather than the SVG it is built from, because X,
       Telegram and Discord all decline SVG in link previews. */
    if (path === '/api/card') {
      const limited = rateLimit(req, 'card', 60, 60_000);
      if (limited) return limited;

      const kind = url.searchParams.get('kind') || '';
      const srcId = BOARD_SRC[url.searchParams.get('source') || { table: 'smart', bubbles: 'trending', board: 'pumpfun' }[kind]];
      /* a trading board measures its own window and no other, so a link that
         names none means that one: asked for 24 hours, the week had no rows */
      const tf = url.searchParams.get('tf') || ownTf(srcId);
      if (!TF_LABEL[tf]) return json({ ok: false, error: 'unknown timeframe' }, 400);
      const isBoard = srcId && /^(smart|traders|callers|kols)/.test(srcId);

      /* The leaderboards — people by money or by record, coins by who holds
         them, coins by how far they moved — are one card: a podium and a list. */
      /* the day's Buy wars, as posted in the groups */
      if (kind === 'wars') {
        const w = await warsShown(ctx, await hiddenSet(ctx));
        if (!w || w.rows.length < 3) return json({ ok: false, error: 'no count yet' }, 404);
        return cardResponse(ctx, url, ['wars', w.day, w.rows.length], boardSpec('wars', w.rows.slice(0, 10).map(r => ({ ...r, rawImg: r.img })), 'h24', { at: w.at }), 600);
      }
      /* a data page's one number */
      if (kind === 'fact') {
        const p = '/' + (url.searchParams.get('p') || ''), P = Object.hasOwn(DATA_PAGES, p) ? DATA_PAGES[p] : null;
        const f = P && await pageData(ctx, p).then(d => d && P.fact(d, Date.now())).catch(() => null);
        if (!f) return json({ ok: false, error: 'no number to show' }, 404);
        return cardResponse(ctx, url, ['fact', p.slice(1), f.big, f.title, f.line], { kind: 'fact', label: f.label, title: f.title, big: f.big, tone: f.tone, line: f.line }, 1800);
      }
      if (kind === 'table' || kind === 'board') {
        if (!srcId || (kind === 'table' && !isBoard)) return json({ ok: false, error: 'no such leaderboard' }, 400);
        const movers = !isBoard;
        const snap = await snapshot(ctx, sourceOf(srcId));
        const hid = await hiddenSet(ctx);
        let pool = (snap.tokens || []).filter(t => !isHidden(hid, t));
        /* holdings rank by how many hold it; people arrive ranked */
        if (srcId.startsWith('smart')) pool = [...pool].sort((a, b) => (b.heat || 0) - (a.heat || 0));
        /* the movers go through the poster's own filters, so what a project sees
           here is what the account would say about it */
        const top = movers ? topMovers(pool, tf, 10, srcId) : pickTen(pool, tf);
        if (top.length < 3) return json({ ok: false, error: 'not enough rows' }, 404);
        const spec = boardSpec(srcId, top, tf, { at: snap.ts || Date.now(), title: movers ? MOVERS_TITLE[srcId] : TEN_TITLE[srcId] });
        /* a KOL whose record is still being read is a dash for minutes, not a fact to keep */
        const half = snap.degraded || top.some(t => t.kol && t.wallet && !t.kol.recAt);
        return cardResponse(ctx, url, [kind, srcId, tf, seedFor(top, Date.now())], spec, half ? 30 : 600);
      }

      /* The top ten of a tab, drawn as the map draws them. The seed is the hour
         and the tickers, so the cache key can be the same thing and a post never
         shows two pictures of one fact. */
      if (kind === 'bubbles') {
        if (!srcId) return json({ ok: false, error: 'unknown source' }, 400);
        const snap = await snapshot(ctx, sourceOf(srcId));
        const hid = await hiddenSet(ctx);
        /* the compute tab holds chip makers too; its card is the tokens, which lead the feed */
        const pool = (snap.tokens || []).filter(t => !isHidden(hid, t) && (srcId !== 'compute' || /^cg:/.test(t.id || '')));
        const top = pickTen(pool, tf);
        if (top.length < 3) return json({ ok: false, error: 'not enough measured movers' }, 404);
        const seed = seedFor(top, Date.now());
        /* a board asked for as bubbles is still a board */
        const spec = isBoard ? boardSpec(srcId, top, tf, { at: snap.ts || Date.now(), title: TEN_TITLE[srcId] })
          : bubbleSpec(srcId, top, tf, { at: snap.ts || Date.now(), title: TEN_TITLE[srcId], seed });
        /* Trending without pump.fun's own list is a different top ten — wrapped
           ether and bridged stocks. Right after a deploy that is what a cold
           isolate has for a few seconds, so such a card is not kept. */
        const half = snap.degraded || (srcId === 'trending' && !(snap.movers && snap.movers.n > 0));
        return cardResponse(ctx, url, ['bubbles', srcId, tf, seed], spec, half ? 30 : 600);
      }

      const found = await findToken(ctx, url.origin, {
        mint: url.searchParams.get('mint') || '',
        sym: (url.searchParams.get('sym') || '').toUpperCase(),
        srcId: url.searchParams.get('source') || '',
      });
      if (!found || isHidden(await hiddenSet(ctx), found.t)) return json({ ok: false, error: 'no token by that name' }, 404);
      const spec = tokenSpec(found.t, tf);
      if (!spec) return json({ ok: false, error: 'no measured change for that window' }, 404);
      /* five minutes: long enough to absorb a post's burst of identical requests,
         short enough that the number on the card is still the one on the map */
      return cardResponse(ctx, url, ['token', found.t.addr || found.t.mint || found.t.sym, tf], spec, 300);
    }

    /* ------------------------------------------------------------- /s/ */
    /* A share link. Crawlers read the Open Graph tags and show the card;
       people get a page with a way through to the map, because an image on
       its own is a dead end for a visitor. */
    /* The ranked share page. A leaderboard gives five projects a reason to
       repost instead of one, which is the whole reason it is published. */
    /* The page behind the generative card. Same shape as /s/top: crawlers get
       the picture, people get a way through to the map. */
    /* ------------------------------------------------- pages to be found */
    /* The boards as server-rendered pages (src/pages.mjs), one page per KOL,
       the sitemap that lists them all, and llms.txt. A crawler that runs no
       JavaScript gets the numbers as text; people get a way to the live map. */
    if (path === '/mcp') {
      const limited = rateLimit(req, 'mcp', 240, 60_000);
      if (limited) return limited;
      /* a person who opens the address is shown how to use it */
      if (req.method === 'GET' && /text\/html/.test(req.headers.get('accept') || '')) return Response.redirect(url.origin + '/ai', 302);
      const read = async id => {
        if (!isSeoPath(id)) return null;
        const r = await route(new Request(url.origin + id), ctx);
        return r && r.status === 200 ? pageMarkdown(await r.text()) : null;
      };
      return await mcpRoute(req, {
        read,
        people: async () => {
          const [kols, ins] = await Promise.all([within(snapshot(ctx, sourceOf('kols-all')), 5000, null).catch(() => null), within(pageData(ctx, '/insiders'), 5000, null).catch(() => null)]);
          return { insiders: insiderPeople(ins && ins.rows), kols: ((kols && kols.tokens) || []).filter(t => t.kol && kolSlug(t.sym)).map(t => ({ name: t.sym, slug: kolSlug(t.sym) })) };
        },
        facts: () => todaysFacts(ctx),
        feed: async id => {
          const [s, hid] = await Promise.all([snapshot(ctx, sourceOf(id)), hiddenSet(ctx).catch(() => null)]);
          return { ts: s.ts, tokens: (s.tokens || []).filter(t => !(hid && isHidden(hid, t)) && !offensive(t.sym) && !offensive(t.name)) };
        },
      });
    }
    /* A data page as Markdown (src/markdown.mjs): its address with .md, or its
       address asked for as text/markdown, which is how coding agents ask. */
    const asMd = path.endsWith('.md') ? path.slice(0, -3) : /text\/markdown/.test(req.headers.get('accept') || '') ? path : '';
    if (req.method === 'GET' && asMd && isSeoPath(asMd)) {
      const r = await route(new Request(url.origin + asMd), ctx);
      if (!r || r.status !== 200) return new Response('Not here right now. All pages: ' + url.origin + '/data', { status: r ? r.status : 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      const d = pageMarkdown(await r.text());
      return new Response(d.text, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'public, max-age=300', vary: 'accept',
        link: `<${d.url}>; rel="canonical"`, 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' } });
    }
    if (req.method === 'GET' && (isSeoPath(path) || path === '/sitemap-people.xml' || path === '/llms.txt')) {
      const now = Date.now();
      const html = (body, status = 200) => new Response(body, { status, headers: {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff', vary: 'accept' } });
      const feed = async id => { try { return ((await snapshot(ctx, sourceOf(id))) || {}).tokens || []; } catch { return []; } };
      const hid = await hiddenSet(ctx).catch(() => null);
      const shown = list => hid ? list.filter(t => !isHidden(hid, t)) : list;
      if (path === '/llms.txt') {
        const [kols, facts] = await Promise.all([feed('kols-all'), todaysFacts(ctx)]);
        return new Response(llmsTxt({ kols, now, facts }), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=600' } });
      }
      if (path === '/sitemap-people.xml') {
        const [kols, who] = await Promise.all([feed('kols-all'), pageData(ctx, '/insiders').then(d => insiderPeople(d && d.rows)).catch(() => [])]);
        /* a KOL with no record yet has an empty page: not one to send anybody to */
        const slugs = [...new Set(kols.filter(t => t.kol && t.kol.n).map(t => kolSlug(t.sym)).filter(Boolean))];
        const xml = sitemapPeople({ insiders: who.map(p => ({ slug: p.slug, day: p.rows[0] && p.rows[0].filed })), kols: slugs });
        /* an empty list is an outage, and saying so keeps the last one */
        return new Response(xml, { status: who.length || slugs.length ? 200 : 503, headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
      }
      if (path === '/ai') return html(aiPage(now));
      if (path === '/privacy') return html(privacyPage(now));
      if (path.startsWith('/kol/')) {
        const all = await feed('kols-all');
        const t = all.find(x => kolSlug(x.sym) === path.slice(5));
        if (!t) return html('<!doctype html><meta charset="utf-8"><title>Not on the board — pumpbubble.fun</title><p>This KOL is not on pump.fun\'s callout-rewards board right now. <a href="/kols">See the leaderboard</a>.</p>', 404);
        return html(kolPage(t, all, now));
      }
      if (path === '/data') return html(dataPage(now));
      if (Object.hasOwn(DATA_PAGES, path)) {
        const d = await pageData(ctx, path).catch(() => null), page = DATA_PAGES[path].page(d, now);
        /* a page without its numbers is an outage, not something to index */
        return html(page, page.includes('could not be read just now') ? 503 : 200);
      }
      if (path.startsWith('/insider/')) {
        const p = await insiderRecord(ctx, path.slice(9)).catch(() => null);
        if (!p) return html('<!doctype html><meta charset="utf-8"><title>No trades on record — pumpbubble.fun</title><p>No trades on record under that name. <a href="/insiders">See all insider trades</a>.</p>', 404);
        return html(insiderPage(p, now));
      }
      if (path === '/kols') return html(kolsPage(await feed('kols-all'), now));
      if (path === '/callers') return html(callersPage(shown(await feed('callers-weekly')), now));
      if (path === '/traders') return html(tradersPage(await feed('traders-weekly'), now));
      if (path === '/trending') return html(trendingPage(shown(await feed('trending')), now));
      if (path === '/robinhood') return html(robinhoodPage(shown((await feed('robinhood')).filter(t => t.solid !== false)), now));
      if (path === '/fed-odds') { const o = await fedOdds({ notes: ctx.notes || null }); return html(fedOddsPage(o, now)); }
      if (path.startsWith('/why/')) {
        const p = await chartsPayload({ notes: ctx.notes || null, mine: () => ctx.store.get('chartevents') }).catch(() => null);
        const page = p && whyPage(p, path.slice(5), now);
        return page ? html(page) : html('<!doctype html><meta charset="utf-8"><title>Not available right now — pumpbubble.fun</title><p>The prices could not be read just now. <a href="/?source=charts">Open the charts</a>.', 503);
      }
      if (path === '/gpu-prices') return html(gpuPage(gpuFeed(await gpuBoardCached(ctx), null), now));
      if (path === '/bot') return html(botPage(now));
      if (path === '/wars') return html(warsPage(await warsShown(ctx, hid), now));
    }

    if (path === '/s/top10') {
      const srcId = BOARD_SRC[url.searchParams.get('source') || 'trending'];
      const tf = url.searchParams.get('tf') || ownTf(srcId);
      if (!TF_LABEL[tf] || !srcId) return Response.redirect(url.origin + '/', 302);

      const snap = await snapshot(ctx, sourceOf(srcId));
      const hid = await hiddenSet(ctx);
      const top = pickTen((snap.tokens || []).filter(t => !isHidden(hid, t)), tf);
      if (top.length < 3) return Response.redirect(url.origin + '/', 302);

      const qs = (srcId === 'trending' ? '' : '?source=' + srcId);
      const q = 'kind=' + (srcId.startsWith('smart') || srcId.startsWith('traders') || srcId.startsWith('callers') || srcId.startsWith('kols') ? 'table' : 'bubbles')
        + '&source=' + srcId + '&tf=' + tf;
      const desc = srcId.startsWith('kols')
        ? top.slice(0, 5).map(t => (t.xh ? '@' + t.xh : t.sym) + ' ' + (mcapLabel(t.kol.paid) || '$0') + (t.kol.tails > 0 && t.kol.tailPnl != null ? ', followers ' + (t.kol.tailPnl < 0 ? '−' : '+') + (mcapLabel(Math.abs(t.kol.tailPnl)) || '$0') : '')).join(' · ')
        : srcId.startsWith('callers')
        ? top.slice(0, 5).map(t => (t.xh ? '@' + t.xh : t.sym) + ' ' + Math.round((t.caller.hit2 || 0) * 100) + '% hit 2\u00d7').join(' · ')
        : srcId.startsWith('traders')
        ? top.slice(0, 6).map(t => (t.xh ? '@' + t.xh : t.sym) + ' +' + (mcapLabel(t.realized) || '$0')).join(' · ')
        : top.slice(0, 6).map(t => '$' + t.sym + ' ' + (Number(t.pc[tf]) >= 0 ? '+' : '')
          + Number(t.pc[tf]).toFixed(0) + '%').join(' · ');
      const share = url.origin + '/s/top10' + qs;

      return new Response(page({
        title: (TEN_SHARE[srcId] || 'Top 10') + ' — pumpbubble.fun',
        desc,
        canonical: url.origin + '/s/top10',
        cardUrl: url.origin + '/api/card?' + q,
        mapUrl: url.origin + '/?source=' + srcId,
        tweetUrl: 'https://twitter.com/intent/tweet?text='
          + encodeURIComponent(TEN_SHARE[srcId] || 'Top 10') + '&url=' + encodeURIComponent(share) + '&via=pumpbubblefun',
        alt: desc,
      }), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    if (path === '/s/top') {
      const tf = url.searchParams.get('tf') || 'h24';
      const srcId = BOARD_SRC[url.searchParams.get('source') || 'pumpfun'];
      if (!TF_LABEL[tf] || !srcId) return Response.redirect(url.origin + '/', 302);

      const snap = await snapshot(ctx, sourceOf(srcId));
      const hid = await hiddenSet(ctx);
      const top5 = topMovers((snap.tokens || []).filter(t => !isHidden(hid, t)), tf, 5, srcId);
      /* Nothing to rank is not a page. Better the map than a card asserting a
         leaderboard we could not fill. */
      if (top5.length < 3) return Response.redirect(url.origin + '/', 302);

      const q = 'kind=board&source=' + srcId + '&tf=' + tf;
      const title = BOARD_TITLE[srcId] + ' — pumpbubble.fun';
      const desc = top5.map(t => '$' + t.sym + ' ' + (Number(t.pc[tf]) >= 0 ? '+' : '')
        + Number(t.pc[tf]).toFixed(0) + '%').join(' · ');
      const share = url.origin + '/s/top'
        + (srcId === 'pumpfun' ? '' : '?source=' + srcId);

      return new Response(page({
        title, desc,
        canonical: url.origin + '/s/top',
        cardUrl: url.origin + '/api/card?' + q,
        mapUrl: url.origin + '/' + (srcId === 'pumpfun' ? '' : '?source=' + srcId),
        tweetUrl: 'https://twitter.com/intent/tweet?text='
          + encodeURIComponent(BOARD_TITLE[srcId]) + '&url=' + encodeURIComponent(share) + '&via=pumpbubblefun',
        alt: desc,
      }), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    if (path === '/s' || path.startsWith('/s/')) {
      const home = Response.redirect(url.origin + '/', 302);
      const id = decodeURIComponent(path.slice(3).replace(/\/+$/, ''));
      const tf = url.searchParams.get('tf') || 'h24';
      if (!id || !TF_LABEL[tf]) return home;

      const asMint = isMint(id);
      const found = await findToken(ctx, url.origin, {
        mint: asMint ? id : '',
        sym: asMint ? '' : id.toUpperCase(),
        srcId: url.searchParams.get('source') || '',
      });
      const t = found && !isHidden(await hiddenSet(ctx), found.t) ? found.t : null;
      const pct = t && t.pc ? t.pc[tf] : null;
      /* No measured value means no card, and no card means no page — better a
         visitor lands on the map than on an image asserting a number we do not
         have. */
      if (!t || pct == null || !Number.isFinite(Number(pct))) return home;

      /* X caches a link preview for days. Stamping the URL with the value it
         is showing means a changed number is a new URL and gets refetched,
         while an unchanged one still hits their cache. */
      const v = String(Math.round(Number(pct) * 100));
      const q = (t.mint ? 'mint=' + encodeURIComponent(t.mint)
                        : 'sym=' + encodeURIComponent(t.sym) + '&source=' + found.srcId)
        + '&tf=' + tf + '&v=' + v;
      const key = encodeURIComponent(t.mint || t.sym);
      const share = url.origin + '/s/' + key + (tf === 'h24' ? '' : '?tf=' + tf);
      const text = '$' + t.sym + ' ' + pctLabel(pct) + ' in ' + (TF_SHORT[tf] || tf);

      return new Response(sharePage({
        origin: url.origin, t, tf, pct,
        cardUrl: url.origin + '/api/card?' + q,
        mapUrl: url.origin + '/' + (found.srcId === 'pumpfun' ? '' : '?source=' + found.srcId),
        tweetUrl: 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text)
          + '&url=' + encodeURIComponent(share) + '&via=pumpbubblefun',
      }), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=120',
        },
      });
    }

    /* ---------------------------------------------------------- /api/img */
    /* Signed proxy. Unsigned URLs are refused, so this can never be used as an
       open relay. See core.mjs → image proxy. */
    if (path === '/api/img') {
      const u = url.searchParams.get('u') || '';
      const s = url.searchParams.get('s') || '';
      if (!await verifyUrl(u, s, ctx.env.IMG_SECRET)) {
        return new Response('bad signature', { status: 403 });
      }
      let target;
      try { target = new URL(u); } catch { return new Response('bad url', { status: 400 }); }
      if (target.protocol !== 'https:' && target.protocol !== 'http:') {
        return new Response('bad scheme', { status: 400 });
      }
      /* `return await`, not `return`: a bare returned promise escapes the
         try/catch below and surfaces as a 500 instead of a handled 502. */
      return await ctx.fetchImage(target.toString(), IMG_TTL);
    }

    /* -------------------------------------------------------- /api/pack */
    /* The pictures a page is missing, two dozen to a request instead of one
       (src/artpack.mjs says why). Each line is a signed link's own query. */
    if (path === '/api/pack' && req.method === 'POST') {
      const limited = rateLimit(req, 'pack', 300, 60_000);
      if (limited) return limited;
      const raw = await req.text();
      if (raw.length > 30_000) return json({ ok: false, error: 'too much at once' }, 413);
      let list; try { list = JSON.parse(raw); } catch { list = null; }
      if (!Array.isArray(list) || !list.length || list.length > PACK_MAX) return json({ ok: false, error: 'send 1 to ' + PACK_MAX + ' pictures' }, 400);
      const want = [];
      for (const q of list) {
        const p = new URLSearchParams(String(q)), u = p.get('u') || '';
        if (!/^https?:\/\//i.test(u) || !await verifyUrl(u, p.get('s') || '', ctx.env.IMG_SECRET)) return new Response('bad signature', { status: 403 });
        want.push(u);
      }
      const f = ctx.fetchImage;
      const { stream, done } = artPack(want, { look: f.look || null, get: (u, spend) => (f.get || f)(u, IMG_TTL, spend) });
      ctx.waitUntil?.(done);
      return new Response(stream, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }

    /* ------------------------------------------------------- /api/boosts */
    if (path === '/api/boosts') {
      const { live, byMint } = await activeBoosts(ctx.store);
      return json({
        ok: true,
        tiers: Object.values(TIERS),
        /* the two ads the page sells itself, with when the next free slot is */
        ads: await Promise.all(['rail', 'alert'].map(async id => {
          const t = AD_TIERS[id], ms = t.hours * 36e5, now = Date.now();
          const at = adSchedule((await ctx.store.get(t.key).catch(() => null)) || [], now, ms, t.max);
          return { id, label: t.label, usd: t.usd, hours: t.hours, startsAt: at - now > AD_QUEUE_DAYS * 864e5 ? null : at };
        })),
        /* how many groups a buy-alert ad reaches: counted, not claimed */
        groups: ((await ctx.store.get('tg:groups').catch(() => null)) || []).length,
        treasury: ctx.env.TREASURY_WALLET || null,
        active: [...byMint.values()].sort((a, b) => b.spentUsd - a.spentUsd),
        count: live.length,
      });
    }

    /* -------------------------------------------------- /api/boost/order */
    if (path === '/api/boost/order' && req.method === 'POST') {
      /* Generous on purpose: quoting is stateless and costs nothing now, and
         mobile traffic shares IPs behind carrier NAT — a tight limit would
         block real buyers long before it inconvenienced anyone abusive. */
      const limited = rateLimit(req, 'order', 30, 600_000);
      if (limited) return limited;

      /* Never quote a price we cannot honour. Without KV a paid boost cannot be
         stored, and without an RPC a payment cannot be verified — in both cases
         the buyer's money would arrive and nothing would happen. Refusing the
         sale is the only honest option, and misconfiguration is exactly when
         this matters, so it is checked per order rather than assumed at boot. */
      if (!ctx.env.TREASURY_WALLET) {
        return json({ ok: false, error: 'boosts are not open yet — no treasury wallet configured' }, 503);
      }
      if (!ctx.store.available) {
        return json({ ok: false, error: 'boosts are temporarily closed — storage is not configured' }, 503);
      }
      const body = await req.json().catch(() => ({}));
      if (!isCA(body.mint)) {
        return json({ ok: false, error: 'that is not a valid contract address' }, 400);
      }
      /* One canonical spelling of the identifier, since EVM addresses arrive
         checksummed from one source and lowercase from another. */
      const caId = isEvmAddr(body.mint) ? body.mint.toLowerCase() : body.mint;
      /* A paid ad rides this route: same token resolution, same unique
         amount, same sweep. Only the Telegram bot may name a chat to notify —
         a web caller could otherwise point paid-notices at anyone. */
      const isAd = body.kind === 'ad';
      if (isAd && !AD_TIERS[body.tier]) return json({ ok: false, error: 'unknown ad slot' }, 400);
      const notify = ctx.fromBot && Number.isFinite(+body.notify) ? +body.notify : 0;

      /* Look in whichever feed the token would actually appear on. A
         bonding-curve token is as boostable as a graduated one, and a Base or
         Robinhood contract is as boostable as either — the payment is in SOL
         to a Solana treasury regardless of where the token lives. */
      const FEEDS = isEvmAddr(caId) ? ['base', 'robinhood'] : ['pumpfun', 'bonding'];
      let snap = null, tok = null;
      for (const f of FEEDS) {
        const cand = await snapshot(ctx, f).catch(() => null);
        const hit = cand?.tokens.find(t => (t.addr || t.mint) === caId);
        if (hit) { snap = cand; tok = hit; break; }
        if (!snap) snap = cand;
      }
      /* Not in either ranked feed — ask pump.fun directly. The feeds carry the
         top 300, so a smaller coin is invisible to them, and that is precisely
         the token whose community turns up wanting to be seen. A boost pulls it
         onto the map (see /api/tokens, which re-adds paid tokens that are not in
         the feed), so this sells something real.

         Still not a free-for-all: the address has to resolve to a token that
         actually trades somewhere. */
      /* A feed hit that cannot name its own chain is resolved rather than
         guessed: the chain ends up in a payment record and a wrong one there is
         a wrong number, not a cosmetic label. */
      if (tok && !tok.chain && isEvmAddr(caId)) {
        const live = await resolveAnyToken(caId, ctx.env.IMG_SECRET);
        if (live && live.chain) tok = { ...tok, chain: live.chain };
      }
      if (!tok) {
        tok = await resolveAnyToken(caId, ctx.env.IMG_SECRET);
        if (!tok) {
          return json({
            ok: false,
            error: 'no token found with that contract address',
          }, 404);
        }
      }

      /* Inventory cap. Gold is worth exactly what the traffic is worth, so
         over-selling destroys the thing being sold — CLAUDE.md treats the ~25%
         ceiling as non-negotiable. Refuse the sale that would breach it rather
         than discovering it afterwards in the smoke test. */
      if (snap && !isAd) {
        const { byMint } = await activeBoosts(ctx.store);
        const onScreen = visibleSet(snap.tokens, byMint);
        const projected = applyBoosts(onScreen.map(t => ({ ...t })), byMint);
        const target = projected.find(t => (t.addr || t.mint) === caId);
        /* Project through the same pooled curve the map will actually use —
           adding the tier's headline multiplier here would over-estimate the
           new gold and refuse sales that are in fact within the cap. */
        if (target) {
          const cur = byMint.get(caId);
          target.boost = bonusFromSpend((cur ? cur.liveUsd : 0) + tierOf(body.tier).usd);
        }
        if (goldShare(projected) > GOLD_CAP) {
          return json({
            ok: false,
            error: 'boost slots are full right now — too much of the map is already gold. Try again as current boosts decay.',
            goldShare: goldShare(projected),
          }, 503);
        }
      }

      /* amounts already in flight — the new quote must not collide with one */
      const inFlight = (await listPending(ctx.store)).map(o => o.lamports);

      /* An unknown or malformed code is dropped rather than rejected: a bad
         referral must never stop somebody buying. */
      const refCode = isCode(body.ref) && await getAffiliate(ctx.store, body.ref) ? body.ref : '';

      const order = await createOrder({
        taken: inFlight,
        ref: refCode,
        mint: caId,
        /* Which chain the advertised token lives on. The payment is SOL to a
           Solana treasury either way; this only decides how the identifier is
           validated and how the bubble is later re-added. */
        chain: tok?.chain || (isEvmAddr(caId) ? '' : 'solana'),
        /* identity is ours, resolved server-side — never whatever the client sent.
           Carried on the signed order so a token bought from outside the ranked
           feed still renders with its real art and name once it goes gold. */
        sym: tok?.sym || '',
        name: tok?.name || '',
        img: tok?.img || '',
        mcap: tok?.mcap || 0,
        /* which feed this bubble lives in, so a paid boost is re-added to the
           right map if the token later drops out of it */
        grad: tok ? !!tok.grad : true,
        tierId: body.tier,
        kind: isAd ? 'ad' : 'boost',
        solPrice: (snap?.sol > 0 ? snap.sol : await solPriceNow(ctx)),
        treasury: ctx.env.TREASURY_WALLET,
      });
      if (notify) order.notify = notify;

      /* An ad is not a size: say when it would start instead of projecting. */
      if (isAd) {
        const t = AD_TIERS[body.tier];
        const list = (await ctx.store.get(t.key)) || [];
        const startsAt = adSchedule(list, Date.now(), t.hours * 3600 * 1000, t.max);
        if (startsAt - Date.now() > AD_QUEUE_DAYS * 864e5) {
          return json({ ok: false, error: `${t.label} slots are sold out for the next ${AD_QUEUE_DAYS} days.` }, 409);
        }
        order.startsAt = startsAt;
        await addPending(ctx.store, order);
        const token = await signOrder(order, ctx.env.IMG_SECRET);
        return json({ ok: true, order, token });
      }

      /* Quote the actual result, not the headline multiplier. Boosts pool and
         the curve flattens, so the tenth buyer on a token genuinely gets less
         than the first — which is only fair if they can see it before paying. */
      const { byMint: liveNow } = await activeBoosts(ctx.store);
      const already = liveNow.get(caId);
      const beforeUsd = already ? already.liveUsd : 0;
      const before = bonusFromSpend(beforeUsd);
      const after = bonusFromSpend(beforeUsd + order.usd);
      order.projection = {
        from: +(1 + before).toFixed(2),
        to: +(1 + after).toFixed(2),
        gain: +(after - before).toFixed(3),
        stackedOn: already ? already.count : 0,
      };

      /* Refuse to sell something that would visibly do nothing. */
      if (order.projection.gain < 0.05) {
        return json({
          ok: false,
          error: `${tok?.sym || 'this token'} is already boosted to the maximum size. Boosts decay, so this frees up over the next hours.`,
          projection: order.projection,
        }, 409);
      }

      /* Remember it server-side so the payment can be reconciled even if this
         tab never comes back — which is the normal case on mobile, where the
         wallet takes over the screen. */
      await addPending(ctx.store, order);

      const token = await signOrder(order, ctx.env.IMG_SECRET);
      return json({ ok: true, order, token });
    }

    /* ------------------------------------------------- /api/boost/status */
    /* ------------------------------------------------ /api/boost/blockhash */
    /* The one thing the page cannot get for itself to pay from a connected
       wallet: a recent blockhash for the transfer it builds. The map's CSP
       keeps connect-src at 'self', so the RPC is asked here. Ten seconds per
       isolate — a blockhash stays usable for about a minute. */
    if (path === '/api/boost/blockhash') {
      const limited = rateLimit(req, 'blockhash', 20, 60_000);
      if (limited) return limited;
      if (bhMem.v && Date.now() - bhMem.at < 10_000) return json({ ok: true, ...bhMem.v }, 200, { 'cache-control': 'no-store' });
      try {
        const res = await payRpc(paymentRpcs(ctx.env), 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
        const v = res && res.value;
        if (!v || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(v.blockhash || ''))) throw new Error('no blockhash');
        bhMem = { at: Date.now(), v: { blockhash: v.blockhash, lastValidBlockHeight: v.lastValidBlockHeight } };
        return json({ ok: true, ...bhMem.v }, 200, { 'cache-control': 'no-store' });
      } catch { return json({ ok: false, error: 'could not reach Solana' }, 502); }
    }

    if (path === '/api/boost/status') {
      /* Polling is cheap now that the treasury scan is shared and cached, so
         this only exists to stop a runaway client. */
      const limited = rateLimit(req, 'status', 90, 60_000);
      if (limited) return limited;

      const order = await readOrder(url.searchParams.get('t') || '', ctx.env.IMG_SECRET);
      /* A missing or edited order is indistinguishable from a forged one, and
         both get the same answer: this is not an order we issued. */
      if (!order) return json({ ok: false, error: 'unknown or tampered order' }, 400);

      /* If it is already paid for, say so without touching the chain. */
      const { live } = await activeBoosts(ctx.store);
      const already = live.find(b => b.id === order.id);
      if (already) return json({ ok: true, status: 'paid', order, boost: already });

      if (order.kind === 'ad' && AD_TIERS[order.tier]) {
        const ad = ((await ctx.store.get(AD_TIERS[order.tier].key)) || []).find(a => a.id === order.id);
        if (ad) return json({ ok: true, status: 'paid', order, boost: { ...ad, kind: 'ad' } });
      }

      const rpcUrl = paymentRpcs(ctx.env);

      /* Quotes stop being offered after 30 minutes, but money that arrives late
         is still money: keep checking for a day so a slow payment activates
         instead of stranding. Only the quote expires, never the payment. */
      const late = Date.now() > order.expiresAt;
      if (Date.now() > order.createdAt + 864e5) {
        return json({ ok: true, status: 'expired', order });
      }

      let payment = null;
      try { payment = await findPayment(rpcUrl, order); }
      catch (e) { return json({ ok: true, status: 'pending', note: 'rpc: ' + e.message, order }); }

      if (!payment) return json({ ok: true, status: late ? 'expired' : 'pending', order });

      /* Commission is decided here, at confirmation, from the code signed into
         the order and the wallet that actually paid — never from the client and
         never recomputed later. */
      payment.ref = await resolveReferral(ctx.store, {
        code: order.ref, usd: order.usd, payer: payment.payer,
      });
      const boost = await activateBoost(ctx.store, order, payment);
      await openPrizes(ctx, [boost]);
      return json({ ok: true, status: 'paid', order, boost });
    }

    /* -------------------------------------------------- /api/boost/sweep */
    /* Reconciles arriving payments against pending orders. Called on a timer,
       and callable by anyone — it grants nothing that the chain has not already
       paid for, so there is nothing to protect. It is what makes a payment
       survive the buyer closing the tab. */
    /* Called by cron. Enriches the next slice of stock symbols with their
       monthly and yearly change; see src/stockwin.mjs for why it is gradual. */
    if (path === '/api/stocks/windows') {
      try {
        /* the Compute tab's companies too — half of them sit below the top 300 */
        return json({ ok: true, ...(await refreshWindows(ctx.store, await stockSyms(ctx.store))) });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }
    /* Called by cron: which companies the Stocks tab prices, once a day. */
    if (path === '/api/stocks/list') {
      try {
        return json({ ok: true, ...(await refreshStockList(ctx.store)) });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e).replace(/\?\S*/g, '').slice(0, 160) }, 502);
      }
    }

    /* ------------------------------------------------------------ console */
    /* No link points here and there is no default path. With ADMIN_PATH or
       ADMIN_PASS unset this block does not exist, and the URL 404s like any
       other unknown one — a 401 would confirm that something is here. */
    if (adminEnabled(ctx.env)) {
      const root = adminPath(ctx.env);

      if (path === root) {
        return new Response(adminPage(root), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-robots-tag': 'noindex, nofollow, noarchive',
          },
        });
      }

      if ((path === root + '/api' && req.method === 'POST') || (path === root + '/media' && (req.method === 'POST' || req.method === 'GET'))) {
        /* Throttle guessing, not use.

           The first version counted every request to this endpoint, which locked
           the operator out of their own console in seconds: the panel refetches
           the overview on load and again after every change, so eight requests
           per ten minutes is a handful of clicks. Wrong. What needs slowing down
           is somebody trying passwords, and a request that carries the right one
           is not that.

           So the password is checked first and only a *failure* costs an
           attempt. Eight per ten minutes still applies to guessing, because the
           password here is short and human-chosen. The counter is per-isolate
           and in memory, so treat it as a speed bump — the secret path is what
           keeps the door from being found at all. */
        /* Checked before the password so a spent budget costs nothing to
           reject, and so an attacker cannot keep the door open by guessing. */
        if (await lockedOut(ctx.store, req)) {
          return json({ ok: false, error: 'too many attempts, wait 10 minutes' }, 429);
        }

        if (!await authed(req, ctx.env)) {
          await noteFailure(ctx.store, req);
          return json({ ok: false, error: 'no' }, 401);
        }
        /* A right answer wipes the slate: two typos should never strand the
           one person who is supposed to be here. */
        await clearFailures(ctx.store, req);

        /* A separate, generous ceiling on authenticated use, so a runaway loop
           in the page cannot hammer KV — never low enough to interrupt a
           person clicking around. */
        const busy = rateLimit(req, 'adminuse', 240, 60_000);
        if (busy) return busy;

        /* the picture of a message: up as it is, and back for the console to
           show (src/audience.mjs keeps it; nothing here is public) */
        if (path === root + '/media') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          if (req.method === 'GET') {
            const f = await ctx.audience('media.get', { id: url.searchParams.get('id') || '' });
            return new Response(f.body, { status: f.status, headers: { 'content-type': f.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
          }
          if (!req.body) return json({ ok: false, error: 'the file is empty' }, 400);
          if (+req.headers.get('content-length') > MEDIA_MAX) return json({ ok: false, error: 'the file is over ' + Math.round(MEDIA_MAX / 1e6) + ' MB' }, 413);
          const r = await ctx.audience('media.put', { name: String(url.searchParams.get('name') || '').slice(0, 60) }, req.body);
          return json(r, r.ok ? 200 : 400);
        }

        let body = {};
        try { body = await req.json(); } catch { /* empty body is a bad action */ }
        const action = String(body.action || '');

        const readAds = async () => (await ctx.store.get('ads')) || [];
        /* a paid ad that has run is a record of a sale, not a slot to edit */
        const soldAndOver = a => !!(a.sig && a.until > 0 && a.until < Date.now());
        const readBoosts = async () => (await ctx.store.get('boosts')) || [];

        /* Who ordered what, and which treasury payment paid for which order.
           Orders are stateless, so the pending list is the only record of an
           order nobody's tab came back for — without this a payment arrived
           with nobody able to say whose bubble it was (2026-12-15). */
        async function consoleOrders() {
          const pending = await listPending(ctx.store).catch(() => []);
          if (ctx.env.TREASURY_WALLET) {
            const got = await sweepPayments(ctx.store, paymentRpcs(ctx.env), ctx.env.TREASURY_WALLET,
              args => resolveReferral(ctx.store, args)).catch(() => []);
            await openPrizes(ctx, got);
            if (tgEnabled(ctx.env)) for (const x of got || []) if (x && x.notify) await tgNotifyPaid(ctx.env, x).catch(() => null);
          }
          const sold = await readBoosts().catch(() => []);
          const bySig = new Map(sold.filter(b => b.sig).map(b => [b.sig, b]));
          const ads = []; for (const k of ['ads', 'alertads', 'dmads']) {
            try { for (const a of (await ctx.store.get(k)) || []) if (a && a.sig) ads.push(a); } catch {}
          }
          const adBySig = new Map(ads.map(a => [a.sig, a]));
          const paidAt = p => pending.find(o => (p.keys || []).includes(o.reference) || p.lamports === o.lamports);
          return {
            rpc: payRpcStatus(), scan: scanStatus(),
            pending: pending.slice().reverse().map(o => ({
              id: o.id, kind: o.kind, tier: o.tier, sym: o.sym, name: o.name, mint: o.mint, chain: o.chain,
              usd: o.usd, sol: o.amountSol, createdAt: o.createdAt, telegram: !!o.notify,
            })),
            payments: recentPayments().map(p => {
              const b = bySig.get(p.signature) || adBySig.get(p.signature);
              const o = b ? null : paidAt(p);
              return {
                sig: p.signature, sol: p.lamports / 1e9, at: (p.blockTime || 0) * 1000, payer: p.payer,
                own: p.payer === ctx.env.TREASURY_WALLET,
                matched: b ? { sym: b.sym || String(b.title || '').replace(/^\$/, ''), mint: b.mint, tier: b.tier || b.slot, kind: b.slot ? 'ad' : b.kind || 'boost' }
                       : o ? { sym: o.sym, mint: o.mint, tier: o.tier, kind: o.kind, pending: true, id: o.id } : null,
              };
            }),
          };
        }

        if (action === 'overview') {
          const all = await readBoosts();
          const { live } = await activeBoosts(ctx.store);
          /* House boosts are the operator's own slot and were never paid for.
             Counting them as revenue would be inventing income. */
          const soldAds = (await Promise.all(['ads', 'alertads', 'dmads'].map(k => ctx.store.get(k).catch(() => []))))
            .flatMap(l => l || []).filter(a => a && a.sig && a.status !== 'rejected').map(a => ({ ...a, kind: 'ad', tier: a.slot }));
          const paid = all.filter(b => !b.house).concat(soldAds);
          const revenueUsd = paid.reduce((a, b) => a + (Number(b.usd) || 0), 0);

          let traffic = { viewsToday: 0, visitorsToday: 0, views7d: 0, visitors7d: 0 };
          try {
            const st = await statsSummary(ctx.store, 7);
            const days = (st && st.days) || [];
            traffic = {
              viewsToday: (st.today && st.today.views) || 0,
              visitorsToday: (st.today && st.today.visitors) || 0,
              views7d: days.reduce((a, d) => a + (d.views || 0), 0),
              visitors7d: days.reduce((a, d) => a + (d.visitors || 0), 0),
              tabs: (st && st.tabs) || [],
            };
          } catch { /* stats are a nice-to-have, not a reason to fail */ }

          const feeds = [];
          for (const id of ['pumpfun', 'majors', 'stocks', 'compute', 'robinhood', 'base', 'calendar']) {
            try {
              const snap = await snapshot(ctx, sourceOf(id));
              const toks = snap.tokens || [];
              feeds.push({
                id, tokens: toks.length,
                solid: toks.filter(t => t.solid).length,
                age: Date.now() - (snap.dataAt || snap.ts || Date.now()),
                via: snap.upstream || (snap.calendar && snap.calendar.via) || '',
                error: String(cacheFor(sourceOf(id).id).err || '').replace(/\?\S*/g, '').slice(0, 140),
              });
            } catch { feeds.push({ id, tokens: 0, solid: 0, age: null }); }
          }

          let seeds = { base: [], robinhood: [] };
          try { seeds.base = (await baseCache(ctx.store)).seeds || []; } catch {}
          try { seeds.robinhood = (await rhRegistry(ctx.store)).seeds || []; } catch {}

          const tg = await tgStatusFull(ctx);
          let xbot = { configured: !!xCreds(ctx.env), postedToday: 0, would: null };
          try {
            const st = (await ctx.store.get(XBOT_KEY)) || {};
            xbot.postedToday = st.count || 0;
          } catch {}

          return json({
            ok: true,
            /* the objects that hold the ledger, the DM list and the groups were
               out of reach: what this answer shows is KV's older copy */
            storeDown: ctx.store && ctx.store.outage ? ctx.store.outage() : null,
            money: {
              revenueUsd,
              paidCount: paid.length,
              liveCount: live.length,
              treasury: ctx.env.TREASURY_WALLET || '',
            },
            traffic, feeds,
            alerts: ctx.sol ? await ctx.sol('status').then(s => ({ tokens: s.tokens || 0, small: s.small || 0, refused: s.refused || 0, refusedWhy: String(s.refusedWhy || '').slice(0, 160), okAt: s.okAt || 0, own: s.own || '', rpc: s.rpc || '', err: s.errAt > (s.okAt || 0) ? s.err : '',
              found: s.last && s.last.found, sent: s.sent || 0, blocks: !!(s.last && s.last.mode === 'blocks'), endpoints: s.eps || {} })).catch(() => null) : null,
            switches: { now: await loadSwitches(ctx.store), options: SWITCHES,
              paused: Object.fromEntries(['nasdaq-screener', 'nasdaq-calendar', 'coinpaprika'].map(g => [g, gateState(g)])) },
            ads: (await readAds()).filter(a => !soldAndOver(a)),
            boosts: all.slice(-40).reverse(),
            orders: await (async () => {
              const o = await consoleOrders();
              /* swaps and launches beside the treasury: every place money lands */
              const sol = await solPriceNow(ctx).catch(() => 0);
              const rev = await revenueReport(ctx.env, sol, body.fresh === true).catch(e => ({ error: String(e.message || e) }));
              const launches = ctx.launch ? await ctx.launch('recent', { n: 100 }).catch(() => null) : null;
              o.revenue = { ...rev, sol,
                launches: launchFunnel((launches && launches.launches) || [], all.concat(soldAds), o.pending, o.payments) };
              return o;
            })(),
            hidden: (await ctx.store.get('hidden')) || [],
            arena: ctx.arena ? await (async () => {
              try {
                const [st, c] = await Promise.all([ctx.arena('state'), ctx.arena('cfg')]);
                return { tokens: (st.tokens || []).map(t => ({ key: t.key, sym: t.sym, taps: t.taps, award: t.award, lastTap: t.lastTap, added: t.added, people: t.people, lock: t.lock, quiet: !!t.quiet, until: t.until || 0 })),
                         idleHours: (c && c.cfg && c.cfg.idleHours) || 24, minMembers: (st.round && st.round.members) ?? 30 };
              } catch { return null; }
            })() : null,
            token: (await ctx.store.get('ourtoken')) || null,
            seeds, xbot, tg,
          });
        }

        /* The buy alerts' own data link: tested by the watcher from where it
           runs, kept in its storage, never sent back (worker/index.js). */
        if (action === 'solrpc.set') {
          if (!ctx.sol) return json({ ok: false, error: 'the buy watcher is not running here' }, 400);
          const r = await ctx.sol('setRpc', { url: String(body.url || '').slice(0, 400) }).catch(e => ({ ok: false, error: 'the watcher did not answer: ' + String(e && e.message || e).slice(0, 100) }));
          tgStatusMem = null;
          return json({ ok: !!(r && r.ok), own: (r && r.own) || '', blocks: !!(r && r.blocks), steps: (r && r.steps) || [], error: (r && r.error) || '' }, r && r.ok ? 200 : 400);
        }

        /* The Charts tab's own events: what the operator adds, and the recent big
           days that have nothing on record yet. */
        if (action === 'chart.events' || action === 'chart.event.save' || action === 'chart.event.del') {
          let mine = (await ctx.store.get('chartevents')) || [];
          if (action !== 'chart.events') {
            if (action === 'chart.event.save') {
              const e = cleanEvent(body.event);
              if (e.error) return json({ ok: false, error: e.error }, 400);
              mine = [e, ...mine.filter(x => x.id !== e.id)].slice(0, 300);
            } else mine = mine.filter(x => x.id !== String(body.id || ''));
            await ctx.store.put('chartevents', mine);
            await savedMine(mine, { notes: ctx.notes || null });
          }
          let holes = [], failed = '';
          try { holes = chartGaps(await chartsPayload({ notes: ctx.notes || null, mine: async () => mine })); } catch (e) { failed = String(e && e.message || e).slice(0, 120); }
          return json({ ok: true, mine, gaps: holes, failed, assets: CHART_ASSETS.map(a => ({ id: a.id, sym: a.sym })), cats: CHART_CATS });
        }

        if (action === 'feed.switch') {
          try {
            const now = await setSwitch(ctx.store, String(body.feed || ''), String(body.value || ''));
            return json({ ok: true, now });
          } catch (e) { return json({ ok: false, error: String(e && e.message || e).slice(0, 160) }, 400); }
        }

        if (action === 'ad.add') {
          const title = String(body.title || '').trim().slice(0, 24);
          const url = String(body.url || '').trim();
          if (!title) return json({ ok: false, error: 'title required' }, 400);
          if (url && !/^https:\/\//i.test(url)) {
            return json({ ok: false, error: 'url must be https' }, 400);
          }
          const img = String(body.img || '').trim();
          if (img && !/^https:\/\//i.test(img)) {
            return json({ ok: false, error: 'image must be https' }, 400);
          }
          /* Editing is saving under the same title; renaming names the old
             one in `prevTitle` so it is replaced rather than left behind. */
          const prev = String(body.prevTitle || '').toUpperCase();
          const hours = Math.max(0, Math.min(24 * 90, Number(body.hours) || 0));
          const ads = (await readAds()).filter(a => {
            const t = (a.title || '').toUpperCase();
            return soldAndOver(a) || (t !== title.toUpperCase() && (!prev || t !== prev));
          });
          /* the four slots are the ads showing now — paid Map ads that have
             ended or are queued for later do not hold one */
          const showing = ads.filter(a => !(a.until > 0 && a.until < Date.now()) && !(a.from > Date.now()));
          if (showing.length >= 4) return json({ ok: false, error: 'the rail has four slots — remove one first' }, 400);
          ads.push({ title, sub: String(body.sub || 'sponsored').slice(0, 40), img, url,
                     at: Date.now(), until: hours ? Date.now() + hours * 36e5 : 0 });
          await ctx.store.put('ads', ads);
          return json({ ok: true });
        }

        if (action === 'order.settle') {
          try {
            const sale = await settleByHand(ctx.store, paymentRpcs(ctx.env), ctx.env.TREASURY_WALLET,
              String(body.sig || ''), String(body.id || ''), args => resolveReferral(ctx.store, args));
            await openPrizes(ctx, [sale]);
            if (tgEnabled(ctx.env) && sale.notify) await tgNotifyPaid(ctx.env, sale).catch(() => null);
            return json({ ok: true, sym: sale.sym || sale.title });
          } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 400); }
        }

        if (action === 'ad.remove') {
          const t = String(body.title || '').toUpperCase();
          const ads = (await readAds()).filter(a => soldAndOver(a) || (a.title || '').toUpperCase() !== t);
          await ctx.store.put('ads', ads);
          return json({ ok: true });
        }

        if (action === 'boost.house') {
          const id = String(body.ca || body.mint || '').trim();
          let chain = String(body.chain || '').trim();
          const evm = /^0x[0-9a-f]{40}$/i.test(id);
          if (!evm && !isMint(id)) return json({ ok: false, error: 'not a mint or contract' }, 400);
          /* The chain comes from the token, not a dropdown: the same lookup a
             boost order uses names it. A dropdown was one more way to file a
             Robinhood token as Base. */
          if (evm && chain !== 'base' && chain !== 'robinhood') {
            try {
              const r = await resolveAnyToken(id, ctx.env.IMG_SECRET);
              chain = (r && r.chain) || '';
            } catch { chain = ''; }
            if (!chain) return json({ ok: false, error: 'could not find a market for that contract' }, 404);
          }

          /* Identity comes from the chain rather than from the form, so a house
             slot cannot be labelled as a token it is not. */
          let sym = '', name = '', img = '', mcap = 0;
          if (evm) {
            const r = await tfetch('https://api.dexscreener.com/tokens/v1/' + chain + '/' + id.toLowerCase(),
              { headers: { accept: 'application/json' } }, 9000);
            const arr = r.ok ? await r.json() : [];
            const best = (Array.isArray(arr) ? arr : []).sort((a, b) =>
              ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0))[0];
            if (!best) return json({ ok: false, error: 'no pool for that contract' }, 404);
            sym = String((best.baseToken && best.baseToken.symbol) || '').slice(0, 12);
            name = String((best.baseToken && best.baseToken.name) || sym).slice(0, 48);
            img = (best.info && best.info.imageUrl) || '';
            mcap = Number(best.marketCap) || Number(best.fdv) || 0;
          } else {
            const t = await fetchCoin(id, ctx.env.IMG_SECRET);
            if (!t) return json({ ok: false, error: 'pump.fun has no token with that address' }, 404);
            /* fetchCoin signs the art and drops rawImg, so the proxy URL is what is left;
               the re-add path keeps a URL that already starts with /api/img? as is. */
            sym = t.sym; name = t.name; img = t.img || t.rawImg || ''; mcap = t.mcap;
          }

          const key = evm ? id.toLowerCase() : id;
          const all = await readBoosts();
          /* Size as the face will print it (×1.5 … ×6), or a spend for the
             older form. Duration in hours; 0 is until removed. */
          const size = Number(body.size);
          const usd = size > 1
            ? Math.max(1, Math.round(spendForBonus(size - 1) * 100) / 100)
            : Math.max(1, Math.min(10_000, Number(body.usd) || 400));
          const hours = Math.max(0, Math.min(24 * 365, Number(body.hours) || 0));
          const next = all.filter(b => b.mint !== key);
          next.push({
            mint: key, sym, name, img, mcap,
            ...(evm ? { chain } : {}),
            usd, spentUsd: usd, tier: 'house', mult: 0, size: size > 1 ? size : 0,
            at: Date.now(), until: hours ? Date.now() + hours * 36e5 : Date.now() + 100 * 365 * 864e5,
            house: true,
          });
          await ctx.store.put('boosts', next);
          return json({ ok: true, sym });
        }

        /* The official token. Identity comes from pump.fun, never from the
           form, so the strip cannot be made to name a mint as something it is
           not; and there is exactly one, because a page naming two "official"
           addresses has said nothing. */
        if (action === 'token.set') {
          const mint = String(body.mint || '').trim();
          if (!isMint(mint)) return json({ ok: false, error: 'not a mint' }, 400);
          const t = await fetchCoin(mint, ctx.env.IMG_SECRET);
          if (!t) return json({ ok: false, error: 'pump.fun has no token with that address' }, 404);
          await ctx.store.put('ourtoken', { mint, sym: t.sym, name: t.name, at: Date.now() });
          return json({ ok: true, sym: t.sym });
        }
        if (action === 'token.clear') {
          await ctx.store.put('ourtoken', null);
          return json({ ok: true });
        }

        /* Hidden from the map: off every tab, the rail and the share cards.
           Named from the chain where possible so the list says what it is. */
        if (action === 'hide.add') {
          const id = String(body.ca || '').trim();
          if (!isCA(id)) return json({ ok: false, error: 'not a contract address' }, 400);
          const key = /^0x/i.test(id) ? id.toLowerCase() : id;
          let sym = '';
          try { const r = await resolveAnyToken(id, ctx.env.IMG_SECRET); sym = (r && r.sym) || ''; } catch {}
          const list = ((await ctx.store.get('hidden')) || []).filter(h => h.key !== key);
          list.push({ key, sym, note: String(body.note || '').slice(0, 60), at: Date.now() });
          await ctx.store.put('hidden', list.slice(-500));
          hiddenCache.at = 0;
          return json({ ok: true, sym });
        }
        if (action === 'hide.remove') {
          const key = String(body.key || '');
          await ctx.store.put('hidden', ((await ctx.store.get('hidden')) || []).filter(h => h.key !== key));
          hiddenCache.at = 0;
          return json({ ok: true });
        }

        /* Tap wars, from the console. */
        if (action === 'tap.remove' || action === 'tap.reset') {
          if (!ctx.arena) return json({ ok: false, error: 'the arena is not running' }, 503);
          const r = await ctx.arena(action === 'tap.remove' ? 'remove' : 'reset', { key: String(body.key || '') });
          tapsMoved(ctx);
          return json(r, r.ok ? 200 : 400);
        }
        if (action === 'tap.config') {
          if (!ctx.arena) return json({ ok: false, error: 'the arena is not running' }, 503);
          const r = await ctx.arena('config', { cfg: { idleHours: body.idleHours, minMembers: body.minMembers } });
          tapsMoved(ctx);
          return json(r, r.ok ? 200 : 400);
        }

        if (action === 'boost.remove') {
          const mint = String(body.mint || '').trim();
          const all = await readBoosts();
          await ctx.store.put('boosts', all.filter(b => b.mint !== mint));
          return json({ ok: true });
        }

        if (action === 'seed.add' || action === 'seed.remove') {
          const chain = String(body.chain || '');
          const addr = String(body.addr || '').trim().toLowerCase();
          if (!/^0x[0-9a-f]{40}$/.test(addr)) return json({ ok: false, error: 'not an address' }, 400);
          if (chain !== 'base' && chain !== 'robinhood') {
            return json({ ok: false, error: 'unknown chain' }, 400);
          }
          if (action === 'seed.add') {
            const r = chain === 'base' ? await baseSeed(ctx.store, [addr])
                                       : await rhSeed(ctx.store, [addr]);
            return json({ ok: true, ...r });
          }
          if (chain === 'base') {
            const c = await baseCache(ctx.store);
            await ctx.store.put('basechain', { ...c, seeds: (c.seeds || []).filter(a => a !== addr) });
          } else {
            const r = await rhRegistry(ctx.store);
            await ctx.store.put('rhchain', { ...r, seeds: (r.seeds || []).filter(a => a !== addr) });
          }
          return json({ ok: true });
        }

        /* The bot, from the console: full status, and a broadcast that goes
           only to people who opted in. `dry` counts recipients without sending,
           which is the button to press first. */
        if (action === 'tg.status') {
          return json({ ok: true, tg: await tgStatusFull(ctx) });
        }
        /* The mass DM (src/audience.mjs). `dm.status` also carries anyone the
           old KV opt-in list had, once, so nobody who opted in before is lost. */
        if (action === 'dm.status') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          let st = await ctx.audience('status');
          if (!st.count) {
            let ids = [];
            try { ids = (await ctx.store.get('tg:users')) || []; } catch {}
            for (const id of ids.slice(0, 5000)) await ctx.audience('add', { id, src: 'optin' }).catch(() => null);
            if (ids.length) st = await ctx.audience('status');
          }
          const reviews = ((await ctx.store.get('dmads')) || []).filter(a => a.status === 'review' || a.status === 'sent' || a.status === 'rejected').slice(-20);
          return json({ ok: true, count: st.count || 0, job: st.job || null, hist: st.hist || [], reviews });
        }
        /* who is on the DM list: the newest first, or every record a page at a time */
        if (action === 'dm.list') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('list', { after: String(body.after || ''), limit: Math.min(1000, Math.max(1, +body.limit || 100)), newest: !!body.newest }));
        }
        /* one person across the whole list, by id, @username or name */
        if (action === 'dm.search') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('search', { q: String(body.q || '').slice(0, 64), limit: 200 }));
        }
        /* where the list came from: by source, by group, by day */
        if (action === 'dm.stats') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('stats', { rebuild: !!body.rebuild }));
        }
        /* how many one audience reaches, before a send */
        if (action === 'dm.segCount') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('segCount', { seg: body.seg || null }));
        }
        /* A message from the console's editor (src/announce.mjs), to the DM list or
           to the groups chosen: to the operator alone first, then to everyone. */
        if (action === 'msg.preview' || action === 'msg.send') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          const groups = body.to === 'groups', c = cleanMessage(body.msg, { to: groups ? 'groups' : 'people' });
          if (c.error) return json({ ok: false, error: c.error }, 400);
          const want = new Set((Array.isArray(body.ids) ? body.ids : []).map(String));
          /* only groups the bot is in, and never one whose admins turned these off */
          const chosen = groups ? (await tgGroups(ctx, { live: false })).filter(g => want.has(String(g.id)) && g.status !== 'removed' && g.status !== 'paused' && g.news !== false) : [];
          if (groups && !chosen.length) return json({ ok: false, error: 'choose at least one group' }, 400);
          if (action === 'msg.send') return json(await ctx.audience('start', { ...c.m, label: 'console', to: groups ? 'groups' : 'people', ids: chosen.map(g => g.id), seg: groups ? null : body.seg || null }));
          const t = await dmTarget(ctx, body.id);
          if (t.error) return json({ ok: false, error: t.error }, 400);
          const as = chosen.find(g => g.token) || chosen[0], coin = as && as.token ? { sym: as.token.sym, address: as.token.addr } : null;
          const r = await ctx.audience('preview', { id: t.id, m: groups ? fillMessage(c.m, coin) : c.m, groups });
          return r.r === 'ok' ? json({ ok: true, to: t.to, as: as ? as.title : '' }) : json({ ok: false, error: dmWhy(r, t.to) }, 400);
        }
        if (action === 'msg.takeback') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('takeback', { id: String(body.id || '') }));
        }
        /* Buy wars: today's count and its posts, the switch, and the post itself sent to one person first */
        if (action === 'wars.status' || action === 'wars.toggle') {
          let w = (await ctx.store.get(WARS_KEY)) || {};
          if (action === 'wars.toggle') { const { off, ...rest } = w; w = { ...rest, on: !w.on }; await ctx.store.put(WARS_KEY, w); }
          return json({ ok: true, off: !w.on, hour: WAR_HOUR, day: w.day || '', coins: (w.rows || []).length, top: (w.rows || []).slice(0, 5), streak: w.streak || 0,
            groups: w.groups || 0, sent: w.sent || 0, failed: w.failed || 0, why: w.why || '', left: (w.queue || []).length });
        }
        if (action === 'wars.preview') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const t = await dmTarget(ctx, body.id);
          if (t.error) return json({ ok: false, error: t.error }, 400);
          const r = await tgWarPreview(ctx.env, ctx.store, t.id, { arena: ctx.arena }).catch(e => ({ ok: false, error: 'could not count the buyers: ' + String(e.message).slice(0, 80) }));
          return json(r.ok ? { ...r, to: t.to } : r, r.ok ? 200 : 400);
        }
        /* Tap wars and offers to groups: the switch, what went out, each kind sent to one person first */
        if (action === 'posts.status' || action === 'posts.toggle') {
          let p = (await ctx.store.get(POSTS_KEY)) || {};
          if (action === 'posts.toggle') { p = { ...p, on: !p.on, ...(p.on ? {} : { seen: Date.now() }) }; await ctx.store.put(POSTS_KEY, p); }
          return json({ ok: true, off: !p.on, day: p.day || '', sent: p.sent || 0, failed: p.failed || 0, why: p.why || '', left: (p.queue || []).length, groups: Object.keys(p.last || {}).length });
        }
        if (action === 'posts.preview') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const t = await dmTarget(ctx, body.id);
          if (t.error) return json({ ok: false, error: t.error }, 400);
          const r = await tgPostsPreview(ctx.env, ctx.store, ctx.arena, t.id).catch(e => ({ ok: false, error: String(e.message).slice(0, 100) }));
          return json(r.ok ? { ...r, to: t.to } : r, r.ok ? 200 : 400);
        }
        /* every group the bot is in, set up or not, and the ones it left */
        /* projects worth inviting to the bot: graduated, alive, linking a
           Telegram or X community, not already running it (src/outreach.mjs) */
        if (action === 'outreach.leads') {
          const snap = await snapshot(ctx, sourceOf('pumpfun')).catch(() => null);
          const t = await tgTracked(ctx.store).catch(() => ({ set: new Set() }));
          return json({ ok: true, leads: outreachLeads((snap && snap.tokens) || [], t.set || new Set(), Date.now()), at: (snap && snap.ts) || 0 });
        }
        if (action === 'tg.groups') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const groups = await tgGroups(ctx, { fresh: !!body.fresh });
          /* who each group brought onto the DM list, and the history of joins
             and leaves — both from the AudienceDO */
          let events = [];
          if (ctx.audience) {
            const [st, ev] = await Promise.all([ctx.audience('stats').catch(() => null), ctx.audience('groupEvents', { limit: 300 }).catch(() => null)]);
            const via = (st && st.stats && st.stats.byVia) || {};
            for (const g of groups) g.brought = via[String(g.id)] || 0;
            events = (ev && ev.list) || [];
          }
          /* what each coin costs: its part of today's reading, which every group shares */
          const u = ctx.sol ? await ctx.sol('uses').catch(() => null) : null, by = (u && u.by) || {}, all = Object.values(by).reduce((n, v) => n + (+v || 0), 0);
          if (all > 0) for (const g of groups) if (g.token && by[g.token.addr]) g.reads = by[g.token.addr] / all;
          return json({ ok: true, groups, events, limits: await tgLimits(ctx.store) });
        }
        /* One group: paused, brought back, or left for good; and the rule for all
           of them (src/limits.mjs). The id must be a group the bot knows. */
        if (action === 'grp.pause' || action === 'grp.resume' || action === 'grp.remove') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const g = (await tgGroups(ctx, { live: false })).find(x => String(x.id) === String(body.id));
          if (!g) return json({ ok: false, error: 'the bot does not know that group' }, 400);
          const r = action === 'grp.pause' ? await tgPauseGroup(ctx, g.id) : action === 'grp.resume' ? await tgResumeGroup(ctx, g.id, { keep: true })
            : await tgLeaveGroup(ctx, g.id, { block: !!body.block, title: g.title, by: g.by });
          return json({ ...r, limits: await tgLimits(ctx.store) }, r.ok ? 200 : 400);
        }
        if (action === 'grp.min') {
          const n = typeof body.min === 'number' ? Math.round(body.min) : NaN;
          if (!(n >= 0 && n <= 1e6)) return json({ ok: false, error: 'put a number of members, or 0 for no limit' }, 400);
          return json({ ok: true, limits: await tgPutLimits(ctx.store, { ...(await tgLimits(ctx.store)), min: n }) });
        }
        if (action === 'grp.unblock') return json({ ok: true, limits: await tgPutLimits(ctx.store, withoutBlock(await tgLimits(ctx.store), body.id)) });
        /* the public smart-money channel the tracker posts top traders' buys to */
        if (action === 'tg.channel') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const r = await tgSetChannel(ctx.env, ctx.store, String(body.channel || ''));
          if (r.ok && ctx.audience) { try { await tgEnsureAudience(ctx); } catch {} }
          return json(r, r.ok ? 200 : 400);
        }
        if (action === 'dm.cancel') {
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          return json(await ctx.audience('cancel'));
        }
        if (action === 'dm.approve' || action === 'dm.reject') {
          const list = (await ctx.store.get('dmads')) || [];
          const ad = list.find(a => a.id === String(body.id || ''));
          if (!ad || ad.status !== 'review') return json({ ok: false, error: 'no paid DM waiting with that id' }, 404);
          if (action === 'dm.reject') {
            ad.status = 'rejected'; ad.decidedAt = Date.now();
            await ctx.store.put('dmads', list);
            return json({ ok: true, ad });
          }
          if (!ctx.audience) return json({ ok: false, error: 'the audience object is not deployed yet' }, 503);
          const evm = isEvmAddr(ad.mint);
          const g = evm ? { chain: ad.chain, token: ad.mint, sym: String(ad.title || '').replace(/^\$/, '') } : { chain: 'solana', mint: ad.mint, sym: String(ad.title || '').replace(/^\$/, '') };
          const { html, buttons } = sponsoredDm(ad, tgTokenLinks(ctx.env, g));
          const r = await ctx.audience('start', { html, buttons, label: 'sponsored ' + ad.title });
          if (!r.ok) return json(r, 409);
          ad.status = 'sent'; ad.decidedAt = Date.now(); ad.jobId = r.job.id;
          await ctx.store.put('dmads', list);
          return json({ ok: true, ad, job: r.job });
        }
        if (action === 'tg.broadcast') {
          if (!tgEnabled(ctx.env)) return json({ ok: false, error: 'bot is not configured' }, 400);
          const r = await tgBroadcast(ctx.env, ctx.store, {
            audience: String(body.audience || ''),
            text: String(body.text || '').slice(0, 3500),
            after: Math.max(0, Number(body.after) || 0),
            dry: body.dry !== false,
          });
          return json(r, r.ok ? 200 : 400);
        }

        return json({ ok: false, error: 'unknown action' }, 400);
      }
    }

    /* Called by cron. Aggregates DefiLlama's DEX and fee overviews down to a
       few KB; the raw responses are ~6MB together and have no business inside a
       map build. See src/flows.mjs. */
    if (path === '/api/flows/refresh') {
      try {
        const r = await refreshFlows(ctx.store);
        return json({ ok: !r.error, ...r }, r.error ? 502 : 200);
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }

    /* Called by cron. Refreshes the Base token list at most once a day and
       prices one slice of it; see src/basechain.mjs. */
    /* Called by cron. Reads one slice of casino hot wallets and prices it with
       the majors feed; every wallet is refreshed within ~20 minutes. See
       src/casinos.mjs and the registry in src/casinowallets.mjs. */
    if (path === '/api/casinos/sweep') {
      try {
        const prices = {};
        try {
          const m = await snapshot(ctx, 'majors');
          for (const t of (m && m.tokens) || []) {
            if (['ETH', 'SOL', 'TRX', 'BNB', 'POL', 'MATIC'].includes(t.sym) && t.price > 0 && prices[t.sym] == null) prices[t.sym] = t.price;
          }
          if (!prices.POL && prices.MATIC) prices.POL = prices.MATIC;
        } catch { /* a wallet priced at nothing is visible as such */ }
        const r = await sweepCasinos(ctx.store, ctx.env, prices);
        return json({ ok: true, ...r, priced: Object.keys(prices) });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }

    /* What the sweep has: per-casino totals, wallet counts, ages. Public, no
       addresses — the registry is in the repo for anyone who wants them. */
    if (path === '/api/casinos/hot') {
      const blob = await loadCasinoHot(ctx.store);
      if (!blob) return json({ ok: true, at: 0, casinos: [] });
      const { by, oldest } = casinoTotals(blob);
      const casinos = Object.entries(by).map(([name, c]) => ({
        name, usd: Math.round(c.usd), wallets: c.wallets, read: c.read, chains: c.chains,
      })).sort((a, b) => b.usd - a.usd);
      return json({ ok: true, at: blob.at || 0, oldestRead: oldest, hist: (blob.hist || []).length, casinos });
    }

    if (path === '/api/base/sweep') {
      try {
        const uni = await refreshUniverse(ctx.store);
        const swept = await baseSweep(ctx.store);
        return json({ ok: true, ...uni, ...swept });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }

    /* Called by cron. Widens the Robinhood Chain registry by one tick's worth;
       see src/rhchain.mjs for why the list has to be accumulated at all. */
    if (path === '/api/robinhood/discover') {
      try {
        return json({ ok: true, ...(await discover(ctx.store)) });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }

    /* Called by cron. Rebuilds every majors long-window in one pass, at most
       once a day; see src/cryptowin.mjs for why this one needs no warm-up. */
    if (path === '/api/majors/windows') {
      try {
        const snap = await snapshot(ctx, sourceOf('majors'));
        const syms = (snap.tokens || []).map(t => t.sym).filter(Boolean);
        /* the Compute tab's tokens too, most of them outside the top 250 and
           so outside cgmap — their CoinGecko ids come from src/compute.mjs */
        let ids = {};
        try { ids = computeCgIds((await snapshot(ctx, sourceOf('compute'))).tokens); } catch { /* next day */ }
        const all = [...new Set([...syms, ...Object.keys(ids)])];
        return json({ ok: true, ...(await refreshCryptoWin(ctx.store, all, false, ids)) });
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }

    /* Whether the X poster is live, and what it has done. Booleans and
       timestamps only — never the credentials, and never the account. */
    /* What the poster would say if it ran right now, without posting it.
       The content has to be judgeable before anybody hands it credentials. */
    if (path === '/api/xbot/preview') {
      const limited = rateLimit(req, 'xpreview', 20, 60_000);
      if (limited) return limited;
      const feed = async (src) => {
        try { return (await snapshot(ctx, sourceOf(src))).tokens || []; } catch { return []; }
      };
      const [pumpfun, majors, stocks] = await Promise.all(
        [feed('pumpfun'), feed('majors'), feed('stocks')]);
      const st = (await ctx.store.get(XBOT_KEY)) || { recent: {} };
      const post = buildPost({ pumpfun, majors, stocks }, ctx.env, st, Date.now(), url.origin);
      if (!post) return json({ ok: true, would: null, why: 'nothing worth posting' });
      return json({
        ok: true,
        would: { kind: post.kind, text: post.text, chars: post.text.length,
                 card: url.origin + post.share },
      });
    }

    /* ------------------------------------------------------- Telegram buybot
       Both webhooks answer 200 quickly and do the work inside waitUntil where
       one exists: Telegram retries a slow webhook and Helius counts one, and a
       retried buy is a duplicate alert. Neither route exists at all without the
       bot token, so an unconfigured deployment 404s here like any unknown path. */
    if (path === '/tg/webhook' || path === '/tg/trade') {
      if (!tgEnabled(ctx.env)) return null;
      if (req.method !== 'POST') return json({ ok: false }, 405);

      if (path === '/tg/webhook') {
        const given = req.headers.get('x-telegram-bot-api-secret-token') || '';
        if (given !== await tgWebhookSecret(ctx.env)) return json({ ok: false }, 401);
        let update = null;
        try { update = await req.json(); } catch { return json({ ok: true }); }
        ctx.solUsd = await solPriceNow(ctx).catch(() => 0);
        /* the bot buys through the same routes the site does: one order
           system, one inventory cap, one sweep. Rate limits key on the
           Telegram user, not on Telegram's servers. */
        ctx.self = (p, body, who = 'tg') => handle(new Request(url.origin + p, {
          method: body ? 'POST' : 'GET',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': 'tg-' + who },
          body: body ? JSON.stringify(body) : undefined,
        }), { ...ctx, fromBot: true }).then(r => r ? r.json() : null);
        /* a failure is logged, never retried: Telegram would redeliver the
           same update until it stopped failing, which is a loop, not a fix */
        const work = tgUpdate(ctx, update).catch(e => console.log(JSON.stringify({
          ev: 'tg-update-error', kind: Object.keys(update || {}).find(k => k !== 'update_id') || '',
          error: String((e && e.message) || e).slice(0, 300) })));
        if (ctx.waitUntil) ctx.waitUntil(work); else await work;
        return json({ ok: true });
      }

      /* Helius sends the auth header we registered; a delivery without it is
         somebody else's POST. */
      const auth = req.headers.get('authorization') || '';
      if (!auth || auth !== await heliusAuth(ctx.env)) return json({ ok: false }, 401);
      let payload = null;
      try { payload = await req.json(); } catch { return json({ ok: true }); }
      const solUsd = await solPriceNow(ctx).catch(() => 0);
      /* the buys and the followed wallets come from the Solana watcher unless
         SOL_BUYS=helius: a delivery from a webhook not yet taken down would
         only say everything twice */
      const work = solPolling(ctx.env) ? Promise.resolve() : tgTrade(ctx, payload, solUsd).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(work); else await work;
      return json({ ok: true });
    }

    /* Called from cron: registers the Telegram webhook once the token is set,
       so turning the bot on is one secret and nothing else. */
    if (path === '/api/tg/ensure') {
      try { return json({ ok: true, ...(await tgEnsure(ctx.env, ctx.store, ctx.audience || null)) }); }
      catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 502); }
    }

    /* How the polling objects are: alarm scheduled, writes working, last
       good read. Public, throttled and cached, nothing private in it — it
       exists because their free-plan failures are otherwise silent. */
    if (path === '/api/health/do') {
      const limitedH = rateLimit(req, 'dohealth', 20, 60_000);
      if (limitedH) return limitedH;
      if (doHealthMem.v && Date.now() - doHealthMem.at < 60_000) return json(doHealthMem.v);       // reading it is some twenty requests of the allowance it reports
      const ask = async (fn, ...a) => { try { return fn ? await fn(...a) : null; } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 160) }; } };
      const pick = d => d && { alarmInS: d.alarmInS, writeErr: d.writeErr || '', error: d.error || '',
        lastOkS: d.okAt ? Math.round((Date.now() - d.okAt) / 1000) : d.lastOk ? Math.round((Date.now() - d.lastOk) / 1000) : null,
        ticks: d.ticks ?? d.polls ?? null, lastError: String(d.lastError || d.err || '').slice(0, 120), ...(d.step ? { step: d.step } : {}) };
      const [sol, callers, insiders, liq, desk] = await Promise.all([
        ask(ctx.sol, 'diag'), ask(ctx.callers, 'diag'), ask(ctx.insiders, 'diag'), ask(ctx.liq, 'diag'), ask(ctx.desk, 'diag'),
      ]);
      /* how long each object has been awake today, against the free plan's
         13,000 GB-s shared by all of them (src/dometer.mjs) */
      const busy = ctx.busy ? await ctx.busy().catch(() => null) : null;
      const copied = await ctx.store.get('tg:copied').catch(() => null);
      const used = busy ? Object.values(busy).reduce((n, b) => n + ((b && b.gbs) || 0), 0) : null;
      doHealthMem = { at: Date.now(), v: { ok: true, sol: pick(sol), callers: pick(callers), insiders: pick(insiders), liq: pick(liq), desk: desk && { ...pick(desk), jobs: desk.jobs || null },
        copy: copied && copied.at ? { agoS: Math.round((Date.now() - copied.at) / 1000), keys: copied.keys } : null,
        busy: busy ? { gbsToday: used, gbsFree: DAY_GBS, reqsFree: DAY_REQS, ...spent(busy), objects: busy } : null } };
      return json(doHealthMem.v);
    }

    /* One person's trades for the Insiders tab: everything the watcher holds
       for them. The key is the table's own (source and name), checked here. */
    if (path === '/api/insiders/person') {
      const limitedP = rateLimit(req, 'inperson', 60, 60_000);
      if (limitedP) return limitedP;
      const key = String(url.searchParams.get('key') || '');
      if (!/^(congress|whitehouse|ceo|funds|treasury|stake):[^<>"\u0000-\u001f]{1,90}$/.test(key)) return json({ ok: false, error: 'bad key' }, 400);
      if (!ctx.insiders) return json({ ok: false, error: 'not configured' }, 503);
      try {
        const d = await ctx.insiders('person', { key });
        return json({ ok: true, rows: (d && d.rows) || [] }, 200, { 'cache-control': 'public, max-age=120' });
      } catch { return json({ ok: false, error: 'unavailable' }, 502); }
    }

    if (path === '/api/tg/status') {
      /* Public, so throttled and cached: every uncached call asks Telegram,
         asks Helius (billed in credits) and wakes three chain watchers. */
      const limitedS = rateLimit(req, 'tgstatus', 30, 60_000);
      if (limitedS) return limitedS;
      if (tgStatusMem.v && Date.now() - tgStatusMem.at < 60_000) return json(tgStatusMem.v);
      const st = await tgStatusFull(ctx);
      /* Public: counts and whether it is on, never ids, never tokens. */
      /* each EVM watcher: how many tokens, when it last read the chain, its
         last error — never which groups */
      const evm = {};
      if (ctx.evm && st.enabled) {
        for (const chain of ['base', 'ethereum', 'robinhood']) {
          const s = await ctx.evm(chain, 'status').catch(() => null);
          if (s && s.tokens) evm[chain] = { tokens: s.tokens, lastReadS: s.okAt ? Math.round((Date.now() - s.okAt) / 1000) : null,
            polls: s.polls, buys: s.buys, sent: s.sent, error: s.errAt && s.errAt > (s.okAt || 0) ? s.err : '' };
        }
      }
      /* the Solana watcher the same way: which free RPC it is getting, and
         its last error if that is newer than its last good read */
      let sol = null;
      if (ctx.sol && st.enabled && solPolling(ctx.env)) {
        const s = await ctx.sol('status').catch(() => null);
        if (s && s.ok) sol = { tokens: s.tokens || 0, lastReadS: s.okAt ? Math.round((Date.now() - s.okAt) / 1000) : null,
          rpc: s.rpc || '', polls: s.polls, txs: s.txs, buys: s.buys, sent: s.sent, skipped: s.skipped, small: s.small || 0, refused: s.refused || 0, refusedWhy: s.refusedWhy || '', listReadS: s.listAt ? Math.round((Date.now() - s.listAt) / 1000) : null,
          error: s.errAt && s.errAt > (s.okAt || 0) ? s.err : '',
          last: s.last || null, cursors: s.cursors || 0, cuToday: s.cuToday || 0, endpoints: s.eps || {},
          warn: s.warnAt && Date.now() - s.warnAt < 600_000 ? s.warn : '' };
      }
      /* the wallet tracker, in counts: who follows, how many wallets are
         watched for them, and what came of it */
      const T = st.tracker, tracker = T ? { wallets: T.wallets, traders: T.traders, calls: T.calls, feed: T.feed, watched: T.watched || 0, trades: T.trades || 0, sent: T.sent || 0,
        lastTradeS: T.heardAt ? Math.round((Date.now() - T.heardAt) / 1000) : null, error: T.error || '' } : null;
      tgStatusMem = { at: Date.now(), v: { ok: true, enabled: !!st.enabled, groups: st.groups || 0, subscribers: st.subscribers || 0, mints: st.mints || 0, sol, evm, tracker,
        profile: st.profile ? { ok: st.profile.ok, photo: st.profile.photo } : null,
        /* whether Telegram can reach us — never the URL's secret or the token */
        webhook: st.telegram ? (st.telegram.error ? { ok: false, error: String(st.telegram.error).slice(0, 160) }
          : { ok: tgPolling(ctx.env) ? !st.telegram.url : !!st.telegram.url && st.telegram.url.endsWith('/tg/webhook'),
              mode: tgPolling(ctx.env) ? 'poll' : 'webhook', poll: tgPolling(ctx.env) && ctx.tgpoll ? await ctx.tgpoll('status').catch(() => null) : undefined,
              pending: st.telegram.pending || 0,
              lastError: st.telegram.lastError || '', lastErrorAgoS: st.telegram.lastErrorAt ? Math.round(Date.now() / 1000 - st.telegram.lastErrorAt) : null }) : null } };
      return json(tgStatusMem.v);
    }

    if (path === '/api/xbot/status') {
      const st = (await ctx.store.get(XBOT_KEY)) || {};
      return json({
        ok: true,
        configured: !!xCreds(ctx.env),
        postedToday: st.count || 0,
        lastPostAt: st.lastAt || 0,
        onCooldown: Object.keys(st.recent || {}).length,
      });
    }

    if (path === '/api/boost/sweep') {
      if (!ctx.env.TREASURY_WALLET) {
        return json({ ok: false, error: 'payments are not configured' }, 503);
      }
      const limited = rateLimit(req, 'sweep', 20, 60_000);
      if (limited) return limited;

      const activated = await sweepPayments(ctx.store, paymentRpcs(ctx.env), ctx.env.TREASURY_WALLET,
        args => resolveReferral(ctx.store, args));
      await openPrizes(ctx, activated);
      /* a buyer who paid from the bot hears it there, tab or no tab */
      if (tgEnabled(ctx.env)) {
        for (const b of activated) if (b && b.notify) await tgNotifyPaid(ctx.env, b).catch(() => null);
      }
      const pending = await listPending(ctx.store);
      return json({
        ok: true,
        activated: activated.map(b => ({ sym: b.sym, mint: b.mint, tier: b.tier, sig: b.sig })),
        stillPending: pending.length,
        /* a failed treasury read is not "nobody paid": say which */
        scan: scanStatus(), rpc: payRpcStatus(),
      });
    }

    /* ----------------------------------------------------- /api/affiliate */
    /* An affiliate's own statement. Built from the same public boost ledger, so
       what they see and what anyone can audit cannot disagree — which is the
       only reason to trust a commission number you did not compute yourself.
       The code is not a secret: it is in every link they share. */
    if (path === '/api/affiliate') {
      const limited = rateLimit(req, 'affiliate', 60, 60_000);
      if (limited) return limited;

      const code = (url.searchParams.get('code') || '').toLowerCase();
      if (!isCode(code)) return json({ ok: false, error: 'bad code' }, 400);
      const st = await statement(ctx.store, code);
      if (!st) return json({ ok: false, error: 'unknown affiliate code' }, 404);
      return json({ ok: true, ...st });
    }

    /* ------------------------------------------------ /api/boost/history */
    /* Public ledger. Every boost ever sold, with the transaction that paid for
       it, so anyone can check on-chain that the gold on this map was bought and
       not handed out. Being auditable is the point — publish it. */
    if (path === '/api/boost/history') {
      const all = (await ctx.store.get('boosts')) || [];
      const now = Date.now();
      return json({
        ok: true,
        count: all.length,
        treasury: ctx.env.TREASURY_WALLET || null,
        ads: (await Promise.all(['ads', 'alertads'].map(k => ctx.store.get(k)))).flatMap(l => l || [])
          .filter(a => a && a.sig).sort((a, b) => b.at - a.at).slice(0, 200)
          .map(a => ({ title: a.title, mint: a.mint, slot: a.slot, usd: a.usd, sol: a.sol, sig: a.sig,
            explorer: 'https://solscan.io/tx/' + a.sig, from: a.from, until: a.until, active: a.from <= now && a.until > now })),
        boosts: all
          .slice(-200)
          .reverse()
          .map(b => ({
            sym: b.sym, mint: b.mint, tier: b.tier, mult: b.mult,
            usd: b.usd, sol: b.sol,
            sig: b.sig,
            explorer: 'https://solscan.io/tx/' + b.sig,
            startedAt: b.startedAt, until: b.until,
            active: b.until > now,
          })),
      });
    }

    /* ---------------------------------------------------------- /api/ads */
    /* House ads live in KV so a slot can be sold without a deploy. */
    if (path === '/api/ads') {
      const raw = (await ctx.store.get('ads')) || [];
      /* Ad art goes through the signed proxy for the same reason token art
         does: the page is served img-src 'self', so any upstream URL renders as
         a broken image. A sold slot showing no logo is worse than an empty one,
         because the empty slot is at least an advert for the inventory. */
      const ads = [];
      /* a slot whose time is up is simply not served */
      for (const a of raw.filter(a => !(a.until > 0 && a.until < Date.now()) && !(a.from > Date.now()))) {
        let img = a.img || '';
        if (img && ctx.env.IMG_SECRET && !img.startsWith('/api/img?')) {
          try {
            img = '/api/img?u=' + encodeURIComponent(img) +
                  '&s=' + await signUrl(img, ctx.env.IMG_SECRET);
          } catch { img = ''; }
        }
        ads.push({ ...a, img });
      }
      /* A Whale boost comes with a place in the strip for as long as it lasts:
         the page had said so since the tiers were written, and nothing did it. */
      try {
        const { live } = await activeBoosts(ctx.store);
        for (const b of live.filter(b => b.tier === 'whale' && b.sig && !b.house)) {
          if (ads.some(a => a.mint === b.mint)) continue;
          let img = b.img || '';
          if (img && ctx.env.IMG_SECRET && !img.startsWith('/api/img?')) img = '/api/img?u=' + encodeURIComponent(img) + '&s=' + await signUrl(img, ctx.env.IMG_SECRET).catch(() => '');
          ads.push({ title: '$' + b.sym, sub: 'boosted', img, mint: b.mint, url: tapUrl((b.chain || 'solana') === 'solana' ? { mint: b.mint } : { addr: b.mint, chain: b.chain }) });
        }
      } catch { /* the rail without them */ }
      /* Slots won by taps fill whatever is not sold. Sold ads always come
         first: a free slot is what is left over, never what displaces a
         paying one. */
      try {
        const ar = await arenaState(ctx);
        const open = Math.max(0, Math.min(TAP_AD_SLOTS, 4 - ads.length));
        for (const r of ((ar && ar.ad) || []).slice(0, open)) {
          /* the crown is the last round's, and taps start again at zero: "0 taps · won free" said nothing */
          const crown = ar.round && ar.round.crown && ar.round.crown.key === (r.mint || r.addr || r.key);
          ads.push({ title: r.sym, sub: crown ? 'won the last round' : r.taps > 0 ? fmtTaps(r.taps) + ' taps · won free' : 'won free', img: r.img || '', url: tapUrl(r), tap: true });
        }
      } catch { /* the rail without them */ }
      /* The site's own token rides along: the header strip that names the
         official contract address reads it here, so the one fetch the rail
         already makes also carries the one address visitors must not get
         wrong. Only the fields the strip prints leave the record. */
      let token = null;
      try {
        const o = await ctx.store.get('ourtoken');
        if (o && isMint(String(o.mint || ''))) {
          token = { mint: String(o.mint), sym: clean(String(o.sym || ''), 12), name: clean(String(o.name || ''), 48) };
        }
      } catch { token = null; }
      if (url.searchParams.get('open') === '1' && ctx.store?.available) {
        try {
          await record(req, '/', ctx.env.IMG_SECRET || 'salt', /^[a-z0-9.-]{3,80}$/i.test(url.searchParams.get('from') || '') ? url.searchParams.get('from').toLowerCase() : '');
          if (dueForFlush()) { const p = flushStats(ctx.store); if (ctx.waitUntil) ctx.waitUntil(p); else await p; }
        } catch { /* best effort */ }
      }
      const ga = setGa(ctx.env.GA_ID);
      return json({ ok: true, ads, contact: ctx.env.AD_CONTACT || '', token, fill: await railFill(ctx), ...(ga ? { ga } : {}) });
    }

    /* ------------------------------------------------------- /api/health */
    if (path === '/api/health') {
      dexStatus.memSize = _dexMemForTests().size;
      return json({
        ok: true,
        /* the default feed's cache. This read 'graduated', a mode no source
           has had since the sources became adapters, so it said 0 tokens
           whether the map was full or empty. */
        cachedAt: cacheFor(DEFAULT_SOURCE).at,
        cachedTokens: cacheFor(DEFAULT_SOURCE).data?.count || 0,
        lastError: cacheFor(DEFAULT_SOURCE).err,
        upstream: cacheFor(DEFAULT_SOURCE).data?.upstream || '',
        modes: [...caches.keys()],
        treasury: !!ctx.env.TREASURY_WALLET,
        rpc: !!ctx.env.SOLANA_RPC,
        /* whether payments can actually be read, not whether a secret is set */
        payments: { ...payRpcStatus(), scan: scanStatus() },
        kv: !!ctx.store.available,
        imgSecret: !!ctx.env.IMG_SECRET,
        /* the one line that answers "why is nobody able to buy a boost?" */
        boostsOpen: !!(ctx.env.TREASURY_WALLET && ctx.store.available),
        dex: dexStatus,
        /* pump.fun's challenge, as this isolate last saw it (src/pumpgate.mjs),
           and the Jupiter feed that stands in for it */
        pump: { ...pumpStatus, via: feedVia.pumpfun, viaError: feedVia.error },
        jupiter: jupStatus,
        activity: activityStatus,
      });
    }

    return null;   // not an API route — the adapter serves static files
  } catch (e) {
    /* A feed that died on pump.fun's challenge says so, with when it started,
       so the page can say "pump.fun is refusing servers" instead of "502". */
    return json({ ok: false, error: String(e && e.message || e),
      pump: pumpStatus.blocked ? { blocked: true, since: pumpStatus.since } : undefined }, 502);
  }
}
