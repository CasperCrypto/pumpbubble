# pumpbubble.fun — project context

Read this before changing anything. It carries the decisions that aren't obvious from the code.

## What this is

A live "bubble screener" for pump.fun tokens: every token is a liquid bubble, size = market cap
(or gain / volume), colour = price change, gold = someone paid to boost it.
Stock-market equivalent: a bubble screener. Crypto equivalent: cryptobubbles.net, but for
Solana memecoins and with a paid gamified boost layer instead of static ads.

Business model, in priority order:

1. **Boosts / golden bubbles** — DexScreener-style boosts, but gamified: a boosted bubble's size
   comes from what the community paid, NOT from market cap, and the boost **decays over time**, so
   communities have to keep pumping to stay biggest. Micro-boosts ($1–5 from individual holders)
   are expected to out-earn big team packages. *Built: self-serve, on-chain, no processor.*
2. **Ad slots** — the rail above the map. Sold slots come from KV so a slot can be filled without
   a deploy. Empty slots stay visible on purpose: they are the sales pitch. *Built, sold manually.*
3. **Trade referrals and our own swap** — a Buy button on each Solana bubble, the bot's Buy and
   ⚡ Copy buy. A trading-bot referral (Axiom / Photon / BullX / Trojan) wins when `REF_PROVIDER`
   and `REF_CODE` are set; otherwise Buy opens **our `/swap` page** (Jupiter's widget, our fee on
   every quote once `JUP_REFERRAL` is set). Expected to out-earn ads at volume, zero sales effort.
   *Built — `src/refs.mjs`, `public/swap.html`; see "The swap page".*
4. **Pro subscription** — alerts, more bubbles, saved filters, no ads. *Not built.*

## Current state

Front end is still a single self-contained `public/index.html`: no build step, no framework,
canvas 2D, hand-rolled physics and soft-body rendering.

There is now a backend, because there had to be (see Data). It is dependency-free and shared:

```
src/core.mjs     pump.fun fetch, normalise, DexScreener enrichment, history, image signing
src/boosts.mjs   tiers, Solana Pay orders, on-chain verification, decay
src/api.mjs      every HTTP route, written against web-standard Request/Response
worker/index.js  Cloudflare adapter — KV, edge image cache, cron
server/dev.mjs   Node adapter — in-memory, serves public/ too. `npm run dev`
scripts/check.mjs smoke test against any deployment. `node scripts/check.mjs <url>`
```

`src/*` runs unmodified in both runtimes: Node 22 and Workers both provide `fetch`,
`Request`/`Response` and WebCrypto. There is exactly one implementation of every route.
`src/png.mjs` is the exception: it reaches its WASM and font through wrangler's `[[rules]]`, so
api.mjs imports it on the first card (esbuild bundles the literal dynamic import inline). As a
static import it stopped `npm run dev` from starting at all, from 2026-10-01 to 2026-11-18. From a
container behind a proxy, run the dev server with `NODE_USE_ENV_PROXY=1`.

## Non-negotiable product rules

These exist because breaking them kills the product, not because of taste:

- **Boosted bubbles must be unmistakable.** Gold shell, pulsing rim, `★ ×N` label, legend line
  saying "boosted = paid, not mcap". If a paid bubble can be mistaken for a real large-cap, the map
  is lying and traffic dies.
- **Cap total gold at ~20–25% of on-screen bubble area.** Ad inventory is worth what the traffic is
  worth; over-selling destroys the thing being sold. This is *enforced*: `/api/boost/order` refuses
  a sale that would breach 25%, `/api/tokens` reports `goldShare`, and `scripts/check.mjs` fails
  above the cap.
  `goldShare()` **must mirror `sizes()`** — log-compress into the 0.30–1.00 band, *then* apply the
  boost. Measuring raw `sqrt(mcap)` instead makes big caps look far more dominant than they are on
  screen and refuses a single top-tier boost on exactly the tokens most likely to buy one.
  Measured against the live distribution: one ×4.0 whale ≈ 21% (sells), two ≈ 34% (refused),
  ~13–19 concurrent ×2.4 boosts fit. Decay reopens inventory continuously.
- **The % inside a gold bubble still shows real direction** (green/red text), even though its size
  is paid. Size is the ad; the data stays honest.
- **Never invent a number.** Live data is never nudged, smoothed or extrapolated — `tick()` only
  animates demo data. A screener that makes up movement is worthless the day someone checks.
  **Demo data never reaches the live site** (`DEMO_OK`: a `file:` page or `?demo=1` only). It used
  to seed every first paint and to replace a failed default feed — and the live/demo pill that
  labelled it had been removed from the header, so when pump.fun closed its API (below) visitors
  were shown 113 invented coins with prices. The map says "Loading the map…" or why it could not.
- **Timeframe matters more than on a stock screener.** A 24h change is meaningless for a token that
  is 40 minutes old. Always expose 5m/1h/6h/24h, never hardcode 24h.

## Architecture decisions worth knowing

### Data — why there is a backend at all

**pump.fun's API returns 403 to any request carrying an `Origin` header**, i.e. to every browser
`fetch()`. Verified directly: identical request, 200 without `Origin`, 403 with it. There is no
client-side workaround, so all token data is read server-side. This is the single fact that shapes
the whole architecture.

- **pump.fun** `frontend-api-v3.pump.fun/coins` — the spine: mint, **ticker**, **image**,
  **market cap**, graduation state, ATH, creation and last-trade time. 6 pages × 50 = 300 tokens,
  ~2s cold. Deep pagination works; no rate limiting observed at this volume.
  **One coin by mint is the bulk route, `POST /coins-v2/mints`** (`pumpCoins()`, `pumpCoin()`), since
  2026-12-22: `/coins-v2/<mint>` had been retired too, and so had the list, `GET /coins` — six dead
  requests on every build of the default map, which then showed Jupiter's lists alone (124 coins). The
  bulk record now carries the day's volume, 24h change and the pool's liquidity (within 0.45% of
  Jupiter's cap at the median), a hundred coins in ~0.35 s, so `fetchPumpFeed()` takes Jupiter's rows
  and asks pump.fun for each of `pumpseed.mjs`'s two hundred that Jupiter did not answer: 272 coins, and
  198 with Jupiter and DexScreener both refusing. `/coins-v3/<mint>` answers "Client not allowed", so it
  is not tried. Before that pump.fun had retired
  `GET /coins/<mint>` — 404 "Cannot GET" — and it was found on 2026-09-30 only because the swap
  page could not name UDR, a token on the map: every single-token lookup (the boost box, a boost
  for a token off the map, the bot's `/setup` and alert market cap, Tap wars adds) had been
  answering "no token found" for anything not already in a warm feed, which is why nothing looked
  broken from the map. `scripts/check.mjs` now resolves wrapped SOL, which is on no tab, so the
  cold path is exercised after every deploy.
- **DexScreener** `/tokens/v1/solana/{mints}` (30 per call) — price change and volume *only*.
  pump.fun exposes no change field and colour is the whole point of the map. Coverage of graduated
  pump.fun mints measured at ~98%.
- **Own history** — market-cap snapshots, tiered retention (everything under 10min, thinning with
  age: ~120 samples covers 24h instead of 8640). Fills change for anything DexScreener misses.
  Persisted to KV every 5 minutes; it is an optimisation, losing it only dulls the colours.

Snapshots are cached 10s per isolate with in-flight de-duplication, so a traffic burst cannot
become a burst of pump.fun calls. Stale data is served for up to 2 minutes rather than failing —
the front end shows the age.

**A build is also capped at 6 seconds.** Each upstream call has its own 9s timeout, but a pump.fun
snapshot makes six paged requests plus ten DexScreener ones in sequence, so one slow upstream can
stall the build for a minute — and because callers share the in-flight promise, every visitor waits
that long. Measured in production: one request hung 60s while the next returned in 1.2s, and the
page sat on "loading pump.fun…" forever. Past the deadline whatever is cached is served however old
it is, and the build finishes in the background.

### Images
Two thirds of pump.fun token art is IPFS-hosted. Hotlinking it tanks framerate, so everything goes
through `/api/img`, cached at the edge (immutable, 1 week) — one fetch per image per colo.

The proxy is **HMAC-signed**: `buildSnapshot` signs each URL, `/api/img` verifies it. Without that
it is an open relay for anyone on the internet. `scripts/check.mjs` asserts an unsigned URL is
refused; treat a failure there as a live incident.

**The page asks for pictures two dozen to a request** (2027-01-01, `src/artpack.mjs`, `POST /api/pack`, `img()` in index.html).
Measured while preparing the Product Hunt launch: a first visit made about 120 Worker requests, 116 of them pictures, so some 700
new visitors in a day would have spent the account's 100,000. It makes about a dozen now, and keeps the pictures in the browser's own
cache (`pb-art-1`). One invocation may make 50 outside calls and the edge cache counts, so what does not fit is answered LATER and
asked again. `/api/img` stays for tables, the strip and the cards. `x-pb-why` on its 502 says what each host answered.

**Jupiter's picture host rate-limits Cloudflare** (found the same day: `static.datapi.jup.ag` answers a cloud machine and says 429 to our
Worker, so 98 of the first tab's 264 coins wore a letter, Fartcoin and MOODENG among them). `ownArt()` in core.mjs takes the same coin's
picture from pump.fun's record; one coin in 272 was left on it.

Note: `cf-ipfs.com` and `cloudflare-ipfs.com` are **dead** — Cloudflare shut its public gateway
down, and pump.fun still serves those URLs for a slice of older tokens. Those are rewritten to
`ipfs.io`, which measured ~0.3s. Nothing else is rewritten; second-guessing a token's own gateway
only adds ways to fail.

### Payments
Solana Pay, no processor and no KYC. Full detail and failure modes in `docs/payments.md`; read it
before touching `src/boosts.mjs`. Three things that look like mistakes and are not:

- **The amount carries a random nonce in its final lamports.** Solana Pay puts a reference key in
  the transaction, but a trader who copies the address out of the modal sends a transaction with no
  reference in it — the unique amount is what matches that payment. Do not tidy it by rounding.
  The nonce space is ~1e6, not a few hundred: at 900 values the birthday collision across ~20
  concurrent orders is about 20%, and a collision pays the wrong person's bubble.
- **Orders are stateless and HMAC-signed, never stored.** Storing quotes would let anyone burn the
  1000 KV writes/day free tier by opening the modal in a loop. A write now happens once per sale.
- **The treasury scan is shared and cached, not per-order.** Verifying each pending order
  separately is hundreds of RPC calls a minute and burns a free Helius tier in days.

Money is compared in **integer lamports**, never floats.

**Payments are read through a list of RPCs, and a failed read says so** (2026-12-15,
`paymentRpcs()` / `payRpcStatus()` / `scanStatus()` in boosts.mjs). Helius's free credits ran out,
`SOLANA_RPC` answered nothing, and `scanTreasury()` reported "no payments" — the first real sale
(a $9 Spark from G20's deployer) sat unmatched while `/api/health` said `rpc: true` because the
secret was *set*. Now: `SOLANA_RPC`, `SOL_POLL_RPC`, Alchemy (`ALCHEMY_KEY`), then the public
endpoints, a failing one benched a minute; the blockhash route, status poll, sweep and console all
use the list. `/api/health` → `payments` and the sweep's `scan` / `rpc` name the failure. The console's
**Orders & payments** card lists every treasury payment with the order it paid for, and every
waiting order (token, tier, price) — orders are stateless, so the pending list is the only record
of who ordered what.

**A payment rounded up finds its order through the wallet** (2027-01-02, `roundedOrder()`). A HAVHAV holder typed $20 into the
wallet for a $19 Map ad: no reference, no order with that amount, and the money sat there as "a transfer, not a sale". Now a payment up
to 15% over goes to the one waiting order that fits *and whose coin the payer holds*. Short ones, two that fit, a read that failed: the
console asks (**Use it for this**, `order.settle`), and Needs attention says so. `usedSigs()` covers boosts, ads and bids, and ended
paid ads stay on record as boosts do (`/api/boost/history` → `ads`). A tiny transfer right after a payment is address poisoning: a
look-alike of the payer's address. Never refund to an address copied from the wallet's history.

**The boost ledger keeps every paid sale** (2026-12-19, `keepLedger()` in boosts.mjs). Each
activation pruned everything that had ended a day earlier, so the second sale (a G20 holder's $9
Spark) silently deleted the first (G20's dev's) from `/api/boost/history` and the console's revenue.
Now only house slots are pruned; paid sales stay (newest 2,000). The lost one is put back from the
chain by `restoreSales()` (`RESTORED_SALES`, run by the sweep, idempotent on the signature).

**The console's Revenue card reads every place money lands** (`src/revenue.mjs`, 10-minute cache):
boosts and ads sold (the ledger), Solana swap fees (the token accounts Jupiter pays into under
`JUP_REFERRAL` — their history is the fee history, their balance what is unclaimed), EVM swap fees
(Relay's `app-fees/<RELAY_FEE_RECIPIENT>/balances`, keyless) and the Launch Kit funnel (each launch,
and whether its token or creator later paid — `launchFunnel`). Measured 2026-12-15: the three fee
accounts held one transaction each, their creation on 2026-10-01 — no swap had ever paid a fee,
though a live Ultra quote carried `feeBps: 100`; Relay $0; four launches, G20's creator the first
to pay (a $9 Spark).

### Security
`docs/security.md` carries the threat model. The one thing to internalise: this page renders
**attacker-controlled strings next to a payment address**. Anyone can mint a token called
`<img src=x onerror=…>`, and the top mover is printed into the header with no interaction at all —
so an unescaped write is payment theft, not defacement. Three locks: `esc()` on write, `clean()` on
the server, CSP in `public/_headers`. Keep all three.

Editing the page to fake a boost is expected and harmless: bubble sizes come from `/api/tokens` on
every refresh, and `merge()` deliberately does not carry a client-side boost across a refresh.

### What is for sale, and where (2026-12-29)

- **The boost window sells ads too** (`buying`: `boost` / `ad`; `?boost=<address>`, `?ad=1`, `?ad=<address>`). The strip's
  "YOUR AD HERE" opened the operator's private chat; it opens the checkout now, through the same `/api/boost/order` with
  `kind: 'ad'`. `/api/boosts` → `ads` carries price and the next free slot, `groups` how many groups an alert ad reaches.
- **A Map ad is $19 a day** (2026-12-29, the operator's yes; it was $49 and none had sold, against two $9 boosts). The price is
  `AD_TIERS.rail.usd`; the page's own copy only shows until `/api/boosts` answers, and `scripts/ads.test.mjs` fails when they
  differ.
- **The window promised things nothing did**: "most picked" (on a tier nobody had bought), a glow and a pin for Pump, "the
  top of the ad rail" for Whale. The first ones are gone; a live Whale now does get a place in the strip.
- **The map's visitors were never counted** (`/` is a static file), so `/board` told bidders "12 page views today". The
  page's first `/api/ads?open=1` counts it, with the host it came from; `stats:` keys live in the StoreDO, added up by its
  `count` op so two isolates cannot lose each other's. `/api/stats` → `perDay` is visitors over whole days since then, and
  nothing is printed before there is one.

### Sizing (`sizes()`)
Market caps span 4+ orders of magnitude. A pure `sqrt(value)` radius scale makes everything except
the top 3 an invisible dot. So: **log-compress the domain into a 0.30 → 1.00 radius band**, then
scale the whole set so total bubble *area* hits a target fill of the canvas.
`fill` is tuned per bubble-count; it is deliberately high (~0.8) because the liquid look depends on
bubbles actually touching. Measured 78–80% at both test viewports.

**Boost is applied to the radius AFTER log compression** (`* (1 + boost*0.6)`), not to the metric
before it — otherwise log compression would swallow the boost and a ×2.4 would be invisible.

**Boosted tokens are excluded from the log domain, and floored at the 40th percentile.** Both
follow from the same rule — paid size comes from what was paid, not from market cap — and both were
learned the hard way:

- *Excluded from the domain:* a paid bubble's market cap must not define the scale for everyone
  else. One $9 boost on a $3,215 token stretched the domain down from $7.7M and squeezed a real 22×
  spread of market caps into a **1.21×** spread of radii. Fartcoin at $168M looked the same size as
  a $7.7M token. With boosted tokens out of the domain it is 3.33× radius / 11× area again.
- *Floored at the 40th percentile:* multiplying a bottom-of-scale radius delivers nothing — ×1.3 of
  invisible is still invisible, and the buyer sees no bubble. The floor is not higher because radii
  span only ~1.4× after compression, so a higher one puts a $9 Spark at the top of the map and
  leaves a $149 Whale nothing to buy.

`shape()` clamps its normalised input to 0..1 for this reason: a boosted cap can now fall outside
the domain, and a negative base to a fractional power is NaN, which would silently unsize the map.

### Liquid bubbles (`blob()`)
Not circles. Each bubble is a 64-vertex outline:
1. per-vertex radius = jelly wobble (two sine harmonics) minus neighbour squash
2. squash uses a **smoothstep** angular falloff, capped at 40% of R so a bubble never collapses
3. two passes of circular blur over the radius array — this is what melts facets into curves
4. drawn with **quadratic midpoint curves**, not `lineTo` — gives continuous tangents, no corners

Physics allows slight overlap (`md = touch - min(r)*0.20`) so surfaces visibly merge.
Neighbour lists are built once per frame in the last collision pass and capped at 7.

If you make deformation stronger, re-check step 3 — without enough smoothing it goes polygonal fast.

### Canvas sizing
`#stage` is a flex child, so its box is still 0 when the script first runs — sizing off it at boot
leaves a 0×0 canvas and an empty map. Three paths keep it correct: the `resize` event, a
`ResizeObserver`, and a check every 30 frames in `loop()`. The last one is not redundant:
ResizeObserver callbacks are only delivered with a rendering frame.

## Pushing deploys

**Every push to `main` deploys**, through Cloudflare's Git integration (Workers Builds); the GitHub
Action in `.github/workflows/deploy.yml` has its push trigger switched off. So a local
`npx wrangler deploy` of uncommitted work is overwritten a minute or two later by the build of
whatever was last pushed — which is exactly how the Smart money table went live at 19:26 and
vanished at 19:28, replaced by the previous commit's page. Commit and push first; deploy manually
after that only to skip the wait, since both then ship the same code. A second deploy landing a
minute after the first also restarts every isolate again, which is the likeliest cause of the
smoke test's post-deploy 502s.

## The request budget

**The cron runs one job group a minute** (2026-12-05, `scheduled()` in worker/index.js, trigger
`* * * * *`). It ran every job every five minutes in one invocation, and a free-plan invocation may
make 50 outbound requests: the pump.fun feed (~17), stock windows (~30), Base, flows and the casino
sweep (~20) did not fit, and everything late in the list failed on "Too many subrequests" — the ETF
tab's `lastError` said so, its last good read hours old. Now minute % 5 picks the group (0 feeds,
boost sweep, history · 1 stock windows, the stock list · 2 Base, flows, majors windows ·
3 casinos, ETF, compute power · 4 watcher re-arm, Telegram webhook, X poster, Stocks, Robinhood
discovery and prices), each job in its own
try, failures logged as `{ev:'cron-error', job}`. Every job still runs every five minutes; the
extra invocations are ~1,150 a day against 100,000.

**On the free plan every Worker invocation counts against 100,000 a day, per account**: every API
call, every `/api/img`, every Telegram and Helius webhook delivery, every cron tick. Static files
(the page, CSS, `public/*`) are free and unlimited — which is why the map's shell still loaded while
every route answered Cloudflare **error 1027** on 2026-09-30, and "Smart money could not refresh"
was the first symptom anyone saw. The count resets at 00:00 UTC.

**Measured from the account's analytics** (GraphQL `workersInvocationsAdaptive` and the zone's
`httpRequestsAdaptiveGroups`): ~7,700 requests a day before the bot; 187,000 on its launch day;
56,000–80,000 a day after, with pump.fun's top hundred traders on the Helius webhook; 356,000 on
2026-09-30, a frenzy day, when **`/tg/trade` took 371,067 requests in six hours** against 763 for
`/api/img` and 257 for `/api/tokens`. Durable Objects have their own allowance and were far inside
it (AudienceDO ~8,000–20,000 a day, the rest in the hundreds). The same flood also spent the free
KV reads, so the KV API answered 429 for the rest of the day.

What spends it, in the order to suspect: Helius deliveries (none since 2026-12-23, unless
`SOL_BUYS = "helius"`: every transaction of every watched address is one request, so `SMART_WATCH` is now 10, down from 100; every buy of every token a
group tracks is one too, which is the part that grows with the bot and the reason a busy bot needs
Workers Paid — one hot token can trade 20,000–30,000 times a day); each delivery logs one
`{ev:'tg-trade'}` line so the Logs split group buys from wallet swaps;
a map open in a tab (a refresh every 15 s — paused while the tab is hidden, and since 2026-12-20, when the account hit the cap and every route answered **error 1027**, 60 s after 3 idle minutes and none after 15 until the visitor moves; the rail every 5 minutes, not 1; and the page's
`<link rel="preload">` must name exactly the URL `fetchLive()` asks for first — it said
`?mode=graduated` while the page asked `?source=pumpfun`, so every visit fetched the feed twice
until 2026-10-08); the image proxy
(one request per bubble's art on a first visit; the browser caches it after). `[observability]` is
on at a tenth of requests, so the dashboard's Logs name the route that is spending it.

**The bot hears Telegram by webhook again** (2026-12-21, `TG_UPDATES = "webhook"`). Polling (below) ran one
day: by 20:00 UTC on 2026-12-21 every object answered *"Exceeded allowed duration in Durable Objects free
tier"* — the arena, the StoreDO, Calls, Insiders, ETF, the buy watchers — so Tap wars, Calls, KOLs, Insiders
and ETF flows were empty and the bot could not read a group's settings. The code stays:
with the timers fixed a poll costs only its own seconds, so it can be measured again. (It was first
switched back on the belief that the bot was in one group. That figure was KV's old copy, read while the
objects were refused: the bot is in **23 groups**, 97 people on its DM list, 2026-12-22.)

**A time limit nobody cancels keeps an object awake, and that was most of the 13,000 GB-s**
(2026-12-22, `src/tfetch.mjs`). An idle object is not billed *if it could hibernate*, and a pending
timer means it cannot. Every outside request carried `AbortSignal.timeout(8000)`, which cannot be
cancelled: it runs its eight seconds after an answer that took a tenth of one. The Solana watcher
starts one every 8 s, so by that rule it was awake all day (86,400 s × 0.128 GB ≈ 11,000 of the 13,000
every object shares), and a second poller, the Telegram one included, ran the day out. Measured in
Cloudflare's local runtime, left alone 25 s after one request: no timer and a cleared timer had been
put to sleep; a pending `setTimeout` and `AbortSignal.timeout` had not. So every limited fetch goes
through `tfetch(url, init, ms, fetcher)`, which clears its timer when the body is read (a stream calls
`r.letGo()`; an unread error answer is given up after 2 s), and `scripts/tfetch.test.mjs` fails if
`AbortSignal.timeout` comes back. `/api/health/do` → `busy` counts handler time only, so it is a floor:
objects refused on a low total mean a timer somebody left running. An object that sleeps loses its
memory between alarms, so whatever the next one needs must be in storage.

**The bot heard Telegram by polling for a day** (2026-12-20, `src/tgpoll.mjs`, the `TgPollDO`,
`TG_UPDATES = "poll"`). A webhook is one Worker invocation per update, and a bot that is an admin in a
group receives every message there — group chatter was spending the site's 100,000. One getUpdates per
alarm (2.5 s busy, 6 s after two quiet minutes) feeds each update through `handle()` in-process, so it
costs 14,400–34,560 object requests a day however busy the groups are, and no Worker requests. The cron
deletes the webhook in poll mode (getUpdates answers 409 while one is set); `TG_UPDATES = "webhook"` and a
push switch back. `/api/tg/status` → `webhook.mode` / `webhook.poll`. Helius's `/tg/trade` (the wallet
tracker) is still one Worker request per delivery.

**Durable Objects have their own free allowance, shared by every object, and running out of it
stops them silently** (2026-10-05). 100,000 requests a day (alarm invocations included), 100,000 rows
written (every `setAlarm` is one), 13,000 GB-s; past any of them, operations of that kind fail until
00:00 UTC. The Solana buy watcher, the Calls watcher and the Insiders object all stopped on
2026-10-03 ~22:30 UTC and were still stopped two days later: the Solana watcher's alarm was found
**scheduled 151,636 seconds in the past** — set, never fired, never cleared — and every fetch handler
re-armed only when `getAlarm()` was null, so nothing ever re-armed it. Now:

- `rearm()` (worker/index.js) re-arms from any request when the alarm is missing *or more than two
  minutes overdue*, and the cron re-arms the three polling objects first, before its heavy work.
- `/api/health/do` reports each one's alarm (`alarmInS`), whether a storage write still works
  (`writeErr` — the free-allowance failure names itself there), its last good read and last error.
- The spend is cut: Solana polls every 8 s busy / 20 s quiet (it was 4 / 8 — 21,600 alarms a day
  on its own) and saves cursors when a poll posted or every two minutes, Calls ticks every 30 s,
  Insiders writes its company state only when it learned something.

**The keys that must save live in a Durable Object, not KV** (2026-10-16, `src/dostore.mjs`, the
`StoreDO`, `env.STORE`). A group's `/setup` answered *"KV put() limit exceeded for the day"* at
18:28 UTC — the background jobs had spent the 1,000 free KV writes, and every write after that
failed until midnight, the bot's and a paid boost's included. Now every `tg:` key and what money
buys (`boosts`, `pending`, `ads`, `alertads`, `dmads`, `bids`, `hidden`, `welcomed`, `ourtoken`,
`affiliates`) goes through `makeStore()` to the object, whose storage allows 100,000 rows a day; the
rest stays in KV. A key the object never had is read from KV, so nothing was migrated by hand —
which also means **`wrangler kv key get` shows a stale copy of these keys** once they have been
written again. Reads are kept 30 s per isolate and cloned; a write that cannot reach the object
throws rather than landing in KV, where the object's older copy would shadow it. Until 2026-10-16
the webhook swallowed every update error, so a broken `/setup` said nothing at all: it now replies
with the failing step and logs `tg-setup-error` / `tg-update-error`, and `/api/tg/status` carries
`webhook` (whether Telegram reaches us, its pending count and last error).

**While the object is out of reach, its keys read KV's older copy — and must never be written back**
(2026-12-21, `STALE_MS` in dostore.mjs). With the objects' run time spent, the console showed no
payments, an empty DM list and no groups: nothing was lost, it was reading KV's copy from before
2026-10-16. The danger was the minute after 00:00 UTC: that copy was cached 30 s, so a sweep or a
`/setup` could save "old list + one change" over the real ledger. Now a fallback read is never cached,
a write of a key whose last read was the fallback is refused for two minutes, and the console's
overview carries `storeDown` and says its figures are not current.

**The objects' shared run time ran out too** (2026-10-17): every object answered *"Exceeded allowed
duration in Durable Objects free tier"* before 18:00 UTC — the day after `ALCHEMY_KEY` let the
Solana watcher poll every 8 s instead of backing off to three minutes against refusing RPCs. That
stops the buy alerts, Calls/KOLs, Insiders *and the StoreDO above* at once, until 00:00 UTC. Every
object class is now metered (`src/dometer.mjs`: wall time of each alarm and request per UTC day,
saved under `__busy`), and `/api/health/do` → `busy` lists each object's GB-s today against the
13,000 free — read it before guessing which one to slow down. Insiders now ticks every 3 minutes
(was 1) and Calls every minute (was 30 s). The Solana watcher was left at 8 s: alert speed is the
bot's product. Workers Paid bills overage here instead of stopping (400,000 GB-s a month included).

**The objects' daily requests ran out** (2026-12-29, before 20:28 UTC: *"Exceeded allowed volume of requests in Durable
Objects free tier"*). A third limit, 100,000 a day for all objects together, alarms included; run time stood at a tenth of its own.
**What it was cannot be shown for that day: the meter was losing most of it.** It saved every five minutes, and an object with
nothing to do sleeps within seconds and forgets (200 of 8,000 requests left in a test), so the day reads 37,574 against the 100,000
Cloudflare counted, and the ~29,000 at 13:26 was as short. Measured with the fixed meter on 2026-12-30: a quiet quarter past midnight
runs at **55,000 a day** (Solana watcher 20,000, the store 13,000, Calls 9,000, Tap wars 8,000), and three minutes with a few people
tapping at **~100,000** (Tap wars 36,000). No runaway: the ordinary load is over half the allowance and Tap wars is what grows. Now:
- **The meter saves the first four counts of each waking, then every eighth**, keeps the day before, and counts what was asked
  (`prev`, `ops`; the clients put `?op=` in the URL). `/api/health/do` → `busy.reqs`, `top`, `prev`; the console's *Cloudflare,
  today* card shows both limits. Not counted: the per-group captcha objects.
- **After the reset one object's timer stayed refused.** At 00:00 UTC every object answered, but the Solana watcher's `setAlarm`
  went on failing with the day before's error for half an hour while requests to it and its writes went through; `rearm()` swallowed
  that, so every status read "no error" and no group got a buy. Now a refused timer is said (`writeErr: "timer: …"`, the bot's
  status), a look sets the next one before it starts when nothing was read for two minutes and names the step it dies at
  (`/api/health/do` → `sol.step`), and **the minute job looks by itself while the timer is refused** (`byHand` in solwatch.mjs,
  op `look`): alerts were back within a minute of the deploy, and the timer was taken again a few minutes later.
- **Tap wars is asked through a gate** (`src/tapgate.mjs`): the per-address limits live inside the object, so a script past its
  1,500 taps still cost a request for every try. Such an address is answered from memory, a tap's answer brings the board with it,
  copies of the site share the board through the edge cache, and past `ARENA_DAY` (30,000) the game rests until 00:00 UTC, so it
  can never again take the bot and the console with it. The page sends a batch every 4 s, not 1.5.
- **What every visit reads is one request** (`HOT` in dostore.mjs), not five.
- **The console shows a recent copy in an outage** (`saveCopy`, minutes 20 and 50, KV `copy:store`): the store's keys and the DM
  list's counts and groups. It was KV's own copy from before 2026-10-16, which showed one group and no payments and read as a wipe.
  `/api/health/do` → `copy` says how old it is. Copies are for reading only: writes are still refused, and what decides who gets a message is never answered from one.
- A chain's EVM watcher looks half as often after two quiet minutes (it was 21,600 requests a day per chain).
On Workers Paid the same 100,000 a day is about $0.30 a month over the $5 (1M included, $0.15 a million after; read 2026-12-29).

**A second Cloudflare account for the bot is not the fix**: the bot shares KV and Durable Objects
with the site, its shop calls the site's own routes (those would land on the site's account anyway),
and a second free account opened to get round a limit risks both. Workers Paid ($5/month, ten
million requests a month) is, and it also lifts the CPU and KV-write limits described below.

## Conventions

- No dependencies, front end or back. If a library is genuinely needed, argue for it first.
- Mobile-first. Every layout rule starts mobile and widens at `min-width: 820px`.
- Rendering is canvas at 60fps; anything added to the per-frame loop needs to justify its cost.
  100 bubbles × 64 verts × ≤7 neighbours is the current budget. `step()` measures ~0.4ms;
  `draw()` is the expensive half and is the first place to look if frames drop.
- Test both viewports before calling something done: 1440×900 and 390×844.
- **Six groups, one question each, and every view is a tab** (2026-12-31, asked as "analyse and organize tabs … group or merge or
  move … easy to navigate"). Before: a phone's row held all 22 tabs, 2,660px, seven screens of swiping; two "Big funds" and two
  kinds of "traders" stood in different places; the world map was two switches deep; Research was a second menu under the first.

  | group | the question | tabs |
  |---|---|---|
  | Markets | what is up and down | pump.fun, Crypto, Stocks, Base, Robinhood, Compute, (Cards) |
  | Discover | what is hot and new | Trending, Fresh, Signals, Tap wars |
  | Smart money | who is buying | Memecoin traders, Perp traders, Calls & KOLs, Insiders, Big funds |
  | Perps | where the leverage is | All perps, Funding, Liquidations |
  | Research | why markets move | Charts, Calendar, Big tech, Energy, World map, Startups, Reports |
  | Money flows | where money goes | ETF flows, Chains, Launchpads, Prediction, Casinos |

  A new tab goes where its question is answered, not beside what it shares code with. `#mode` is the one list of tabs; its lit button
  decides everything (`topNav()` reads it). A new tab needs a button there, a `TAB_DESC` line, a name in the console (`TAB_NAME`),
  Chinese, and, if its mode is a view of another tab, a line in `TAB_OF`. **`goTab()` is the one way in**, for a click, a card's
  button, the ad strip and the browser's Back: setting `S.mode` by hand left the old view lying over the map.
- **The address names the open tab** (`tabUrl()`, `SRC_OF`), so a reload stays and Back goes to the tab before. Anything else that
  writes the address uses `history.replaceState(history.state, …)`: with `null` it wipes what Back needs. Every link ever shared
  still opens (`OK` in `applyDeepLink`; `scripts/page-refs.test.mjs` checks each name leads to a tab that exists).
- **Big funds is two feeds under one name**: what they bet on (`S.mode='cot'`, Research's file) and the stocks they bought
  (`S.mode='insiders'` with `S.insWho='funds'`, `fundsOn()`). `tabOf()` lights one tab for both.
- **A computer has one row over the map**: group names in the top bar (`#groups`; a click goes to the group's last tab, pointing opens
  its menu), the open group's tabs under them at the left, what sets the map at the right (timeframe, size, Filters, each hidden where
  it changes nothing), the site's links in **More**, the "unbacked hidden" note in the map's corner. The ad strip sits under the tabs
  (`order`), touching the map. Under 1200px the groups take a line of their own; the header's three figures come back at 1340 / 1440 /
  1560. Check 1024, 1200, 1280 and 1440 after adding a tab or a link.
- **A phone has the same bar at its bottom** (`phoneDock()` moves `#groups` under the map) and one row of the open group's tabs on
  top. A tap opens the group where it was left; a tap on the lit one lists its tabs, a line each. It costs the map 43px over the old
  row, and any tab is two taps away. The timeframe and the View button (`#openSheet`) float over the map in `#dock`; size and the
  site's links are in the View sheet; Share top 10 is a round button. Nodes are moved, never copied, so one set of listeners serves
  both layouts. The dock steps aside for the Tap wars bar and for views of their own.
- **Which tabs people open is counted** (`/api/seen`, `recordTabs()`, console → Money): once a visit, the landing map not counted,
  headless browsers neither. Read it before cutting or moving a tab again.
- **The phone's sub-bar is two rows at most** (2026-12-06, asked as "make mobile great UI,
  organize, easy access"). The view switch (`#smView`, `#inMode`, `#fuView`…) stays a full-width
  segmented control; every second-level filter (a board, a sector, a side, a group) sits in a
  `.subrow` that is ONE sideways-scrolling row of compact pills on a phone and `display:contents`
  on a desktop, so the desktop layout is untouched. Insiders went from four full-width rows
  (~200px) to two. `syncSubrows()` hides a `.subrow` with nothing showing (`subbar()` wraps
  `subbar0()` to call it). The note under them is two lines, a tap shows the rest. The tab row's
  pills are 40px on a phone.
  A table's summary (`.tsum`) folds to about four lines on a phone with a **More** button
  (`TSUM_OPEN`, one choice kept across the 15 s re-render); the dock's "prices N old · N unbacked
  hidden" note is hidden over tables, where it covered a row.
- **Motion answers real events, never decorates data** (2026-12-06, asked as "dopamine boost, epic,
  smooth"). A bubble whose market cap moved ≥0.3% since the last read of the *same* feed sends a
  ring (`t.ping`, drawn in `draw()`, green/red, stronger for a bigger move; ≥5% also throws
  `sparks()`); measured on the pump.fun tab: 13 of 100 bubbles over two refreshes, not a strobe.
  It is a difference between two real reads — **no number is ever tweened between them**, which
  would print figures nobody measured. A paid boost confirmed → `celebrate()` (gold shockwave,
  fountain, buzz); a swap that went through → `cheer()` in swap.html; a tap → a squish and an 8 ms
  vibration; a Tap wars tap → sparks; a header figure that changed flashes once (`.bump`, a
  MutationObserver). The selected tab glows mint and pops; the card's contents arrive in a stagger;
  the ambient blobs drift behind the page (`#aura b`, transform only, **inside `#aura`'s fixed
  screen-sized clipping box** — a `body::before` twice the screen's size let a phone swipe the whole
  page sideways onto a strip of it; the root is `overflow:hidden` too, the app scrolls in its own boxes). All of it stops
  under `prefers-reduced-motion`. The display face is **Archivo Black** (the share cards' font),
  subset to Latin, 17 KB, self-hosted at `/fonts/archivo-black.woff2` with its OFL licence beside
  it (`pyftsubset src/assets/archivo-black.ttf … --flavor=woff2`), used for **the wordmark only**
  (it was on the header figures, the card's numbers and the preview too, and on 2026-12-06 the
  verdict was "too many text and too bold fonts, looks ugly"). It is wider, so the wordmark shrinks
  under 400px to keep BOOST on screen.
- **Type is regular and semibold, not heavy** (2026-12-06, same verdict). Body text is 400; every CSS
  weight was moved down a step (900→700, 800→600, 700→600, 600→500 — about 170 rules) and the
  canvas labels one step (ticker 800, figure 700). Do not reach for 800/900 on a new control: a
  page where everything shouts reads as noise. **Less copy on screen**: the sub-bar note is one
  line (tap for the rest), a table's summary folds to three lines with **More** on every width,
  the hover preview's hint is "click for details", and the boost window, its pay box and the card's
  organic-activity line say the same in fewer words (the long form sits in a `title`).
- **The windows wear the bubble's colour** (2026-12-06, asked as "improve the windows — preview,
  token details, boosts"). `toneKey(t, window)` is the map's own order — paid gold, then trending
  fire, then the direction of the window shown, grey where unmeasured — and sets `data-tone` on the
  hover preview (`#tip`) and the token card, whose CSS reads it as `--tc`: a glow behind the
  header and a ring round the picture. The preview is a header (picture, name, the headline move
  under its window), every window as a pill with the selected one lit (`winsFor()` — the asset
  class's own windows, `winsShown()` falling back to 24h/7d/30d for venues that publish nothing
  shorter), then Mcap / Liquidity / Vol 24h and a "boosted · paid, not mcap" line. The boost
  window draws **the token's own picture** (our `/api/img` proxy URLs only, never a raw link; the stage below since 2026-12-29).
- **The page speaks Chinese** (2026-12-07, asked as "we should be also in Chinese"). Simplified
  Chinese for the map and `/swap`: `public/js/i18n.js` (the engine) + `public/js/zh.js` (the
  dictionary, **generated** by `scripts/zh-dict.py` — edit that, then run it). A loader at the top of
  each page's `<head>` picks the language — `?lang=zh|en` (saved), else the saved choice, else a
  browser whose first language is Chinese — and loads both files **only for a Chinese visit**; the body
  waits up to 2.5 s (`html.i18n-wait`) so nobody sees English flash. The engine does not thread a
  `t()` through the page's hundreds of templates: it translates every text node and
  placeholder/title/aria-label as it appears (a MutationObserver catches the 15 s re-renders) by
  exact match, then by template — numbers taken out as `{n}` and put back untouched, so **a figure is
  never rewritten** — then by `RX` patterns for sentences that carry a token's name. A string not in
  the dictionary stays English, never guessed. **Names are data**: `.nm`, `.tk b`, `.tk small`,
  `#cName`, `.slot>b` are skipped (`SKIP`), the rail's three placeholders excepted (`FORCE`). The
  dictionary was built by crawling every tab, card, sheet and window on the live site for its text
  (~970 entries, 18 KB gzipped). New interface text needs a `zh-dict.py` line or it shows in English
  on the Chinese page. The 中文 / English switch is a toolbar link (`#langBtn`; on a phone it moves into
  the View sheet with the other links); `hreflang` alternates point at `?lang=zh` / `?lang=en`.
  Canvas labels (tickers, figures) are not translated. Bot messages, share cards and the SEO pages are
  English.
- **Icons, not emoji, in the site's UI.** One hand-drawn line-icon sprite sits at the top of
  `public/index.html`'s body (`<symbol id="i-…">`), used through `ic(name, cls)`; the canvas draws
  the same shapes from the same path data (`icon2d`, `faceLabel`), so a bubble's face and a button
  never disagree. Emoji render differently on every phone and cannot take the page's colours. They
  stay where they belong: Telegram messages and the ready-made X post text. `swap.html` carries the
  few icons it uses.
- **The boost sheet's pay bar is sticky** (2026-12-10, asked as "on mobile, boost button is
  hidden"). The sheet was ~810px tall, so BOOST sat below the fold — y=770 on a 375×667 screen and
  under Safari's toolbars on every iPhone — and read as missing. `.mbtns` pins the button
  to the sheet's bottom edge. Check the pay button at
  390×664 (an iPhone's visible height in Safari), not only 390×844.
- **Liquid glass** (2026-12-31, asked as "add liquid glass, glass morphism. Better UI, more clean and clear, and less text, more
  intuitive"). One material, in one order: **the map is alive underneath, bars float over it, windows are thicker, and what is inside
  a window or a table is a tint, never glass on glass** (a blur inside a blur is mud and costs frames).
  - *Tokens* sit in `:root` of index.html: `--g-body` / `--g-blur` (bars), `--g-pane` (windows), `--pn` + `--pn-in` (panels inside a
    view), `--lit` (a button's edge), `--gold-g` / `--mint-g`. Use them; no new control gets a colour, border or shadow of its own.
    /swap carries the same set, the token page its own copy (it is served from its token's subdomain), and every other page loads
    **`public/glass.css` after its own styles** (`page-refs.test.mjs` fails a page that forgets it).
  - *The canvas is the whole window*; the bars over it are measured, never typed in: `--hd` and `--ft` are the heights of the top and
    bottom bars (a ResizeObserver on each), and a view that scrolls pads itself by them. A sticky head counts padding, so that space is
    a `::before` block in the table. `topOf(t)` keeps a flame under the bars.
  - *Glass costs frames*, so `setQuality()` steps down 3 → 0 by the measured frame time (`html[data-q]`): blur goes first, and at 0 the
    bars are solid. Look at `Q=0` as well as the full thing: it is what an old phone gets.
  - *Buttons are drops*: round, lit along the top, gold for what is paid, mint for a trade or something free, clear for the rest; what
    is chosen is one light drop that slides to the next choice (`slideThumbs()`).
  - **Less text**: a table opens with one sentence that says what it adds up to (`tbar()`), filters with three choices or more are one
    menu button each (`DROPS`, `dropHtml()`), what the view is and what its columns mean is behind the **i** (`INFO`), how it was
    measured is folded at the end (`fine()`). A line that repeats what the picture shows is taken out.
  - *Tables fit*: `fitTable()` drops the least useful columns (`.slim`, `.slim2`) when a table is wider than its window. Check 1024
    and 1200, and phones at 320, 344, 360 and 390.
- **Windows and buttons were redrawn** (2026-12-29, asked as "you didn't make a new design for these boost windows, buttons,
  colours"). *One family of buttons* (their look is the glass above since 2026-12-31), sentence case. **Gold is only something you pay us for** (Boost, an ad,
  a rank), **mint is a trade or something free**, everything else is a plain key (`--key`), and the open tab is the one light
  pill. Share top 10 was gold and is a key now. The same fills are on /swap, /board, /partners, /launch, the SEO, share and
  token pages, whose 800/900 weights went down a step too.
  *The boost window fits one screen*: a stage, the coin, three sizes as rows, one button with the price in it. The stage
  (`stage()`) is not decoration: it draws the coin among the bubbles on the map now, at their own sizes and by the map's own
  rule (`growth()` = 1 + 0.6 × (mult − 1), floored at the 40th percentile), with a dashed ring for its size today; for an ad it
  draws the strip or the line under a buy alert, with grey bars for what the group's own alert says. Beside the choices on a
  computer, above them on a phone. A ticker typed there finds coins already loaded; anything else needs its address.
  *Paying on a computer without a wallet was a dead button* ("Open wallet" followed a `solana:` link nothing there can open):
  the stage turns into a **QR code** (`public/qr.js`, our own encoder, loaded on the first order, read back by ZXing and OpenCV,
  pinned by `scripts/qr.test.mjs`) and the button checks for the payment. Check 1440×900, 390×664, 360×640 and Chinese:
  nothing in it may scroll at those sizes, the ad with no coin picked included.
- **The share popup** (2027-01-01, asked as "maybe some popup … do u like us? share it on x … make it psychological, give dopamine";
  `public/ask.js`, `askShare()` in index.html, `scripts/ask.test.mjs`). It asks **after something good**: a boost that landed, an ad that
  is in, 40 taps and the tap screen closed, or two minutes of use and three things opened (`askLike()`). Never on arrival or in an
  embed, and it waits while a window is open. The post is written already, with a real figure from the open tab (the sentence over a
  table, or a map's biggest move without the coin's name). It lies in a corner; each close makes the next ask later, and somebody who
  posted is left alone for 90 days. **No reward for posting**: a paid-for post has to say it is an advert. A finished swap has its
  own *Post it on X* button, without the amount. Counted as `askshown` / `askpost` / `askfollow` / `askclose` in `/api/seen`; the
  console's Money tab shows them. New kinds go through `askShare({kind,h,p,text,url,img,letter,gold})`.
- **The top bar's BOOST is never cut** (2026-12-10, "the boost button is cut on my mobile
  browser"). The phone bar's widths were tuned in Chromium, and the row ran past the edge at 344px
  (Samsung) by 3px, and by ~57px with a phone's larger system text — the root clips sideways
  overflow, so BOOST was cut. Now the wordmark is the one item that shrinks (`flex:0 1 auto`,
  `min-width:0`, clipped), the mark, X, Telegram, Swap and BOOST never shrink, text autosizing is off
  (`text-size-adjust:100%`) and the right padding respects the safe area. Check 320 / 344 / 360 /
  390 with the fonts scaled up, not only at default size.
- `node scripts/check.mjs <url>` before and after a deploy.

## Roadmap (suggested order)

1. Buy button with referral routing — revenue, no sales effort, doesn't touch map integrity
2. Daily boost leaderboard + "boost war" view — the shareable screenshot, i.e. free marketing
3. PumpPortal WebSocket for per-trade bubble flashes — nobody does this well, and the ingest
   already lives server-side where the socket belongs
4. Helius webhook instead of polling `/api/boost/status`, so boosts activate without a poll —
   the webhook plumbing now exists in `src/helius.mjs` for the buybot and can carry this too
5. Pre-graduation "bonding" mode via Bitquery (bonding-curve market cap), as a separate toggle

## Data quality — why bubbles get hidden

A market cap is price × supply, and price is whatever the last trade said. With a thin pool that
number is paper. Measured on a live snapshot: **fourteen separate mints shared the ticker UOTF**,
the largest showing $250M of market cap against $1.2M of liquidity, eight hours old, with a
706,399% "24h change". Ranked by market cap they owned the top of the map, which is what a first
visitor saw.

`scoreQuality()` in `src/core.mjs` scores every token on whether its cap is backed by anything:

- **mcap / liquidity** — calibrated, not guessed. Median token ~14×, established names reach 99×
  while trading millions a day, copycats 100–385×. Bar sits at 120×.
- **24h volume** — but see below.
- **copies** — how many mints in the snapshot share this ticker. This carries most of the weight.

`solid` means all three pass. The front end's "Real only" chip filters on it, defaults **on**,
**says how many it hid**, and turns off in one click.

**Never delete a token over this.** A screener that silently drops real trades is lying in the
other direction. Filter the view, disclose the count, keep the numbers visible, and never print the
word "scam" — intent is unknowable, backing is measurable. Boosted bubbles are never filtered: they
were paid for.

**Volume is absent, not zero, for bonding-curve tokens.** DexScreener only indexes graduated mints,
so a briskly trading curve reports $0. `last_trade_timestamp` from pump.fun stands in. If you ever
tighten the volume rule, re-check bonding mode first — an earlier version hid 285 of 300.

**The feed's floats are rounded to 7 significant digits** (`roundFloat`, `/api/tokens` only):
the map re-fetches it every 15 s and full-precision doubles were about a fifth of the payload.
Integers, ids and timestamps pass untouched. `?source=` also accepts names people type
(`launchpads`, `crypto`, `radar`…; `ALIASES` in sources.mjs) — `launchpads` used to answer with the
pump.fun feed under a 200. **The API reads the table too** (`aliasOf()` in `resolveSource`): until
2026-12-05 only `sourceOf()` did, so `/api/tokens?source=launchpads` still served pump.fun coins.

## Sources

`pumpfun` (default), `majors`, `stocks`. Each is an adapter in `src/sources.mjs` declaring its own
cache TTL and whether it is boostable.

- **majors** is CoinPaprika, not CoinGecko. CoinGecko's free tier rate-limits by IP and
  Cloudflare's egress is shared platform-wide, so it returned 429 from the Worker while working
  from a laptop; the documented fix is a demo key we do not have. CoinPaprika needs none and
  returns 2,000 coins in one request. The tab is labelled **Crypto** (it was "Whole market" until
  2026-10-06; `?source=crypto` and `?source=market` land on it). **Its logos come from CoinCap**
  (`assets.coincap.io/assets/icons/<symbol>@2x.png`): CoinPaprika's own logo host answers 403 to
  everyone, so the tab lost every picture at once. CoinCap covers 170 of the top 250; the rest are
  mostly wrapped and staked versions, which get a letter rather than a borrowed logo. CoinPaprika
  itself refuses some isolates at times (after the 2026-10-06 deploy, one isolate rebuilt while the
  rest served the KV copy for minutes): a failed build now waits 20 s before the next try
  (`cache.retryAt`) instead of re-asking on every request, and `/api/tokens` carries `buildError`
  whenever a feed is older than its lifetime.
- **robinhood** is Robinhood Chain, whose launchpad is Pons — its pump.fun. See
  `src/rhchain.mjs`, which exists because **nothing ranks this chain**. Pons publishes no REST API
  and its docs say to index the factory yourself; the chain's public RPC 429s after two calls;
  GeckoTerminal ranks it properly and 429s Cloudflare on every request, exactly as CoinGecko does.
  Blockscout 403s a request carrying no User-Agent at all, which is why Node's bare `fetch` fails
  against it and the project's own UA is fine.

  **Ranking by Blockscout's market cap was the first version and it was wrong.** Blockscout only
  prices what its own feed covers, so the map filled with bridged assets — LINK on top at $9bn with
  thirty-three holders — while ROBINCAT, thirteen thousand holders and trading hard, returned
  `circulating_market_cap: null` and was dropped entirely. Its other sorts are worse: by holders the
  top is airdrop spam, one token with 1.6M holders and no market at all. So Blockscout is used to
  *find* tokens and DexScreener to *judge* them — a market cap for a token with no pool is a number
  with nothing behind it.

  **Discovery is accumulated, not fetched.** Every query on this chain returns one ticker's clones —
  forty-four tokens call themselves ROBINCAT, thirty call themselves ROBIN — and both engines cap
  (DexScreener 30 cross-chain, Blockscout 50 chain-scoped). So each cron tick pages one term further
  through Blockscout's search and adds what it finds to a KV registry, and the terms are
  bootstrapped: every ticker already discovered becomes a later search term. Two traps, both of
  which silently froze it at a fixed number: a failed request left the cursor where it was while
  still reporting "more pages", and **Blockscout's cursor stops advancing after about five pages** —
  it keeps returning the same fifty rows next to a `next_page_params` that never terminates. The
  usable signal is whether a tick actually learned anything, not what the server claims.

  `scripts/rh-seed.mjs --sym ROBINCAT --go` pins a token immediately, for when discovery has not
  reached it yet. Pinned addresses are never pruned; everything else that turns out to have no pool
  is dropped when the registry nears its cap.

  **One survivor per ticker, chosen by pool depth.** Keeping the clones and letting the copy-count
  heuristic sort them out hid the real ones: PONS, with $6.7M of liquidity, was flagged as a copycat
  swarm and vanished off its own chain's map. The market-cap-to-liquidity test still runs over the
  survivors, which is what catches bridged LINK — $54.7bn of claimed market cap against **$243** of
  liquidity. Under the `major` quality tier that passed untouched, because that tier only asks
  whether a market cap exists; this source uses `memecoin`.

  It is **the whole chain, not Pons alone**. Separating a Pons launch from a bridged LINK means
  reading the factory, which is the door the RPC closes — and a tab labelled "Pons" while showing
  bridged majors would be worse than one that says what it is.
- **base** is Base, and it is the one chain here with a **canonical list**. Its own Blockscout
  instance answers 503 (eth.blockscout.com is fine from the same code, so it is theirs, not us),
  GeckoTerminal 429s Cloudflare as always, and sixteen DexScreener searches turned up twenty-seven
  unique Base tokens because every query returns one ticker's clones. CoinGecko publishes a token
  list per platform as a *static file* — `tokens.coingecko.com/base/all.json`, 2,677 addresses, not
  the rate-limited API — and that is the universe. DexScreener still supplies the ranking.

  That ordering is the point, and it is what Robinhood Chain could not have. Discovery by search
  returns whatever shares a name with a search term, which on a memecoin chain is a swarm of clones
  of whatever is hot. Starting from a list somebody maintains means a token has to have been listed
  before it can appear at all — the cheapest scam filter available. Pricing 2,677 addresses is
  ninety requests, so `src/basechain.mjs` sweeps: a slice per cron tick, tokens with a pool
  refreshed often and the rest re-checked slowly, and the map reads the cache so it never waits.

  **Art comes from the list where DexScreener has none** (2026-10-08): a quarter of the map (53 of
  220) drew letters while the list carries a logo for all 2,846 tokens. The universe record keeps
  each one as a short CoinGecko path (`logoPath`) and the map serves it at the large size
  (`logoUrl`); a record from before logos were kept is re-read once.

  **A pinned token is never ranked off the map.** $MAC prices correctly at $256k and sat outside
  the top 220 by market cap, so pinning it put it in the cache and still not on screen — which is
  not what pinning means.
- **stocks** is Nasdaq's own screener for the list, Yahoo for the prices (see Backups): every listed company in one keyless request, with sector and
  industry on each row. One company can list several share classes and *each reports the whole
  company's market cap*, so listings are grouped by company and only the largest is kept —
  Alphabet otherwise appears four times and the map shows $9.6T of a $4.2T company.
  **Logos are Financial Modeling Prep's** public, keyless `image-stock/<SYM>.png` (share classes as
  `BRK-B`): Parqet's logo CDN started answering a Cloudflare block page to every symbol (found
  2026-12-03, every stock bubble a letter). 58 of the top 60 resolve; the misses are lines with no
  company of their own.

**Timeframes are 1H / 24H / 1W / 1M / 1Y, and which ones carry data varies by source.** A window
with no data is **null, not zero**, and renders grey — zero is a claim the asset did not move,
which is a statement about the asset rather than about our data.

| source | 1H | 24H | 1W | 1M | 1Y |
|---|---|---|---|---|---|
| pumpfun | yes | yes | — | — | — |
| majors | yes | yes | yes | yes | yes |
| stocks | — | yes | — | yes | yes |
| robinhood | yes | yes | — | — | — |
| base | yes | yes | — | — | — |

CoinPaprika returns zero for 30d and 1y on the free tier, so those two windows come from elsewhere
for both asset classes, by two different shapes of the same idea.

Stocks use `src/stockwin.mjs` — Yahoo's chart endpoint, keyless and accurate, but one symbol per
request, so it fills in ~30 symbols per cron tick and caches in KV for a day. Majors use
`src/cryptowin.mjs` — DefiLlama, which takes ~60 coins per request, so the whole map rebuilds in
twelve requests once a day and needs no warm-up at all. Neither ever blocks the map; an unenriched
symbol reports null.

## When pump.fun refuses servers (2026-11-13)

**pump.fun put a Cloudflare managed challenge in front of its whole API** — frontend-api-v3,
swap-api, advanced-indexer, profile-api all answer 403 with `cf-mitigated: challenge` and a "Just a
moment…" page, to the Worker, its Durable Objects and a cloud machine alike. Found 2026-11-18,
five days in: the default map, Traders and Smart money answered 502, Trending lost pump.fun's
board, the Calls watcher ticked on nothing, the KOL board froze at its 13 Nov read (its call
records at ~23 Oct), and the page fell back to generated demo coins. **A challenge is pump.fun's
access control: it is respected, never worked around** — no browser impersonation, no solvers.

- **`src/pumpgate.mjs`**: every pump.fun request goes through `pumpFetch()`. A challenge (403 plus
  `cf-mitigated`, or an HTML 403 — a JSON 403 is an ordinary refusal) pauses pump.fun for ten
  minutes, then one request checks again. Paused requests throw at once, so a dead host costs no
  subrequests. `/api/health` → `pump` (`blocked`, `since` as this isolate saw it, `skipped`).
- **The pump.fun tab reads Jupiter's token API** (`src/jupfeed.mjs`, `normalizeJup()` and
  `fetchPumpFeed()` in core.mjs): six of its lists (trending 5m/6h/24h/1h, organic score 1h,
  recent) plus one batched search for the established coins in `src/pumpseed.mjs` (generated by
  `node scripts/pumpseed.mjs --write` from Jupiter's 5 MB verified list, which a free-plan request
  cannot parse), kept to `launchpad: "pump.fun"` and the stage asked for. Measured: 206–216
  coins in ~1.9 s, every one priced, with art. Rows arrive **priced** (change, volume, liquidity,
  holders, Jupiter's audit and organic score), so `enrich()` leaves them alone. The toolbar says
  "via Jupiter"; `/api/tokens` carries `upstream`. pump.fun is still asked first whenever the gate
  is open. Keyless lite-api.jup.ag allows ~5 requests a second per caller (calls go in paced
  bursts of four); `JUP_API_KEY` (a secret) moves to api.jup.ag and a quota of our own. **Not yet
  probed from a deployed Worker** — `/api/health` → `jupiter` is where Cloudflare's egress shows.
- **Jupiter fills what DexScreener misses** for every Solana token (`enrich()`), with liquidity,
  ahead of pump.fun's own market activity; single-coin lookups (`fetchCoin`: boost box, `/t/`,
  Tap wars, the bot) and the SOL price fall back to it too. The bot's `/setup` takes the graduated
  pool and socials from Jupiter before DexScreener.
- **Jupiter's audit** adds two stated facts to the card, neither counted against `solid`: the
  deployer still holding ≥10% (`dev`) and top holders owning ≥50% (`tophold`). Its count of the
  deployer's launches is deliberately **not** used: median 12, p90 4,590, one address at 186,426 —
  launch tooling deploys for its users (Fartcoin's deployer has 497), and even past a thousand it
  marked 41 of 216 coins.
- **What has no second source** — pump.fun's PnL boards (Traders, Smart money), its home feed and
  caller stats (Calls), its payout board and call lists (KOLs) — says so in words: the table reads
  "pump.fun is refusing requests from servers…", and an old copy carries "read 5d ago" in amber.
  A failed tab no longer draws the previous tab's tokens under its own name (`S.tokensFor`).
- **An old copy says its age.** The live pill that read "live · 14m old" is gone from the header,
  so the toolbar note says "prices 14m old" past five minutes. Measured the same day: Crypto and
  Compute 14 minutes (CoinPaprika answers Cloudflare's shared egress with **402**, a per-IP quota,
  while answering a cloud machine fine), Robinhood **5.5 hours** (its builds collapse when
  DexScreener refuses and the KV copy stands, with no `buildError` because nothing threw).
- The Solana buy watcher had **never** polled in production (`polls: 0`): Alchemy answered 429
  and every keyless RPC refuses Cloudflare. Not fixed in code — it needs a keyed RPC with headroom.

### pump.fun retired market-activity (2026-11-22)

`swap-api.pump.fun/v1/coins/market-activity/batch` answers **404 "Cannot POST"** while the rest of
pump.fun answers again. Nothing errored: Trending drew pump.fun's whole list grey with "—" on every
window (`movers.priced: 0`) and Smart money went **empty**, because a holding with no volume is
dropped. `fetchActivity()` (src/activity.mjs) now asks Jupiter's token search for every Solana mint
pump.fun did not answer and shapes its stats into the same per-window record (`jupActivity`), with
`jup` carrying liquidity, holders and audit; Trending rows then read `via: 'pump+jup'`. Distinct
buyers/sellers stay null — Jupiter has none. core.mjs calls it with `{ fallback: false }` because it
asks Jupiter itself first. `/api/health` → `activity` counts what each answered.

### The last good build, in the edge cache (2026-12-22)

Jupiter's keyless limit is per IP and the IP is Cloudflare's, so some isolates get 429 and some do
not: three requests in a row read Smart money at 90 coins, **0**, 90, and the pump.fun tab at 214, 132,
82. `src/edgecopy.mjs` keeps the last good build of the feeds marked `edge` (pump.fun, the four Smart
money boards) in the Cache API: a copy per data centre, no allowance spent (KV's 1,000 writes are
nearly gone on the `shared` feeds). `snapshot()` reads it like a KV copy: inside the feed's lifetime it
is served without building, which is also fewer calls to Jupiter; otherwise it is what a fresh isolate
falls back to, with its real age. `hold: 0.6` keeps a fuller build over a thin one for three minutes.
`smartMoney()` throws when under a tenth of its coins got volumes, because a coin with no volume is
dropped and a refusal read as an empty market. Jupiter's limits, read 2026-12-22: 30 requests a minute
keyless (per IP), 60 with a free key **for the whole organisation** — a pump.fun build is eight, so a free
key alone is not an answer; fewer builds are. `scripts/edgecopy.test.mjs`.

### Fresh (2026-11-18)

The **Fresh** tab (`fresh` source, `fetchFresh()` / `freshPasses()` in core.mjs): pump.fun coins
under 24 h old that pass every measured check — $20K+ cap, $8K+ liquidity, 40+ distinct traders in
24 h, top holders under 50%, deployer under 10%, not one-way, and trading Jupiter scores above
"low" organic (or ≥10% of volume organic). Read from Jupiter whether or not pump.fun answers,
because those fields exist nowhere else; it shares the pump.fun feed's twenty-second row memo, so
it costs no extra request. On the first live run 11 of ~200 new launches passed. The card lists the
checks and ends "checks, not a guarantee"; an empty tab says nothing passed rather than reading as
an outage (`EMPTY_OK`, `EMPTY_MODES`). Note: Jupiter's organic *score* and the organic *share* of
volume differ — GTAVI scored "medium" with 3% of volume organic — so the card prints both.

### Wallet X-ray — built and removed (2026-11-18)

A `/wallet` page read a wallet's last few hundred transactions in the visitor's browser and summed its
swaps. **Removed the same day at the operator's call**: pump.fun's own profile shows every token's
buys, sells and prices, and a partial window of public-RPC history could not match it — busy wallets
are flooded with transfers they never signed (a paid KOL's last 1,000 transactions covered nine
hours, none his own). What stayed: the swap parser lives in `public/js/solbuy.mjs` (re-exported by
`src/solbuy.mjs`), and the bot takes `?start=track_<wallet>`. Lessons: `getTransaction` needs
`maxSupportedTransactionVersion: 1`, and `signers()` returns a Set.

### Where the money is (2026-11-18 audit, ~20,000 visitors a month)

- **Swap fee** 1% on Solana (Jupiter referral) and EVM (Relay app fee) — every Buy on the map, the
  card, Fresh, the wallet page, each Live calls row (a one-tap **Buy** in the row since this audit)
  and the bot opens `/swap`.
- **pump.fun invite**: `PUMP_JOIN` is now `https://pump.fun/u/HermesCryptos` — pump.fun moved invites
  to `/u/<name>`, and the validator (`PUMP_JOIN_RE`, server and page) accepted only `/join/`, so the
  new link would have vanished from every card silently. Shown on Solana cards, the bot's Start
  menu; never behind a Buy button (it opens a sign-up, not a coin).
- **Boosts, ads, bot ads** — self-serve, unchanged. The KOL board's "Best for followers" sort and
  "where followers kept the most" line are the shareable angle for the X account.

## When DexScreener refuses the Worker

**Measured:** DexScreener answered **429 to every request from the Worker** (`/api/health` → `dex`)
while answering a laptop fine — its ~300/min limit is per IP and Cloudflare's egress IPs are shared
with every Worker on the platform. The pump.fun tab then showed **five bubbles with 295 hidden**:
no liquidity for anyone, so the quality filter called every token unbacked, and the old collapse
guard compared against the same isolate's previous build — which a fresh isolate (every isolate,
after a deploy) does not have. Robinhood showed zero rows for the same reason.

Four layers now, each answering one part:

1. **Answers are remembered** (`DEX_MEM` in core.mjs): reused for 60s instead of re-asked every
   10s build (roughly a sixth of the traffic), and a failed request falls back to the last good
   answer for 15 minutes. "No pair" is remembered too. It is DexScreener's own answer reused,
   never a number made up in its place.
2. **pump.fun's own market activity fills what DexScreener would not** (`src/activity.mjs`, moved
   out of pumptrend so core can use it without a cycle): price change, volume and buys/sells for
   Solana mints, marked `liqUnknown`. Without a pool, **turnover decides** whether a cap is backed
   (`UNKNOWN_LIQ_TURNOVER`, mcap / 24h volume): Fartcoin at $168M trading $12M passes; the $4B
   copycat swarms at the top of pump.fun's own ranking, trading $40k, do not.
3. **An absolute guard**: `minEnrich` on a source says what coverage is normal (pump.fun: 25%), so a
   build under it counts as broken on a fresh isolate too; the page gets `degraded` and **fails
   open** — every bubble, "prices refreshing" — instead of filtering on quality it could not measure.
4. **A shared feed that builds empty serves its KV copy however old**; the page shows its age.

`/api/health` carries `dex: { lastError, lastErrorAt, lastOkAt, memSize }` so the next refusal
names itself instead of looking like a grey map.

## Backups, and the switch between them (2026-12-21)

Nasdaq had refused the Worker (520) for four days and CoinPaprika answered 402: Stocks and Compute were
four days old, the Calendar had the Fed's meetings and nothing else, Robinhood was seventeen hours old.
Each feed had one source. Now (`src/backup.mjs`, `src/feedswitch.mjs`, `src/gate.mjs`, `src/releases.mjs`):

| tab | main | backup |
|---|---|---|
| Stocks, Compute's companies | **Yahoo** spark, 20 symbols a request, over Nasdaq's list | Nasdaq's screener |
| Crypto, Compute's coins | CoinPaprika | Hyperliquid's oracle prices: ~90 of the 250, ~78% of the value |
| Calendar | Nasdaq | BLS, BEA and Census's own schedules: dates and times, no figures, three weeks ahead |

- **Cap now = cap then × (price now ÷ price then)**, both "then" figures from one row of the last list
  (`basis:stocks`, `basis:coins` in KV, written once a day, taken from the shared snapshots the first
  time, never from a copy that was itself priced this way). Past 0.55×–1.9× a stock is left out (a
  split); a coin past 4× is another coin with the same letters. What a backup lacks is null.
- **Yahoo leads on Stocks because Nasdaq's screener was a session old**: 35 minutes after Monday's
  close it still carried Friday's prices and Friday's change for all 300 companies. Nasdaq is read once
  a day for the list (`/api/stocks/list`, cron group 1). Nasdaq's `volume` is **shares**: it was printed
  as dollars (AAPL "$55.2M") until this change.
- **The switch**: console → Feeds, Auto / main / backup per feed (KV `feedswitch`), no deploy. A flip
  is stamped, and copies built before it stop being served (`flippedAt`). The card also shows each
  feed's age, which source answered and its last error.
- `gate.mjs` pauses an upstream that refused (CoinPaprika 5 min, Nasdaq 10), per isolate.
- Auto waits before using the thinner copy: an hour for Crypto, half an hour for Stocks.
- **BLS's calendar file ends with the year**; its yearly page does not, so the page is read. A holiday
  row has no time, and a pattern that ran past it gave New Year's Day the JOLTS release.
- **Earnings have no permitted free backup**; the view says so while Nasdaq refuses.
- `DEV_KV=<file.json> npm run dev` starts with those keys in the store, to rehearse a stale deploy.

**Base and Robinhood are swept by one module** (`src/chainsweep.mjs`): six DexScreener requests a tick,
oldest first, in shares (the map's 220, the rest, addresses never priced). Two bugs behind it: Base took
its slice in insertion order, so the same ~180 tokens were refreshed for ever while the rest froze (a
tenth of the map was 60% off), and Robinhood priced all 900 addresses in one build that was thrown away
whenever half was refused. Its registry had also sat full at 900, which stopped discovery: addresses
with no pool now give up their place. A swept feed's `age` is its **middle price's** (`dataAt`), and it
reads as old past 15 minutes. `scripts/backup.test.mjs`, `scripts/chainsweep.test.mjs`.

**CoinPaprika's and DefiLlama's free tiers are for personal use only** (docs/sources.md): permission or
a paid plan is the operator's to get.

## Signals and the AI brief (2026-11-22)

`src/signals.mjs`, `src/aibrief.mjs`, source `signals`, the Signals tab (radar icon, after
Trending) — a table, like the other "who/what" views. Asked for as "a feature around AI, crypto,
stocks, data, so traders can trade and get information better".

- **A signal is a measured number past a threshold, and the row says which.** Volume surge (last
  hour ≥3× the day's average hour), breakout / sharp drop (1h for memecoins, Base and majors; 24h for
  stocks and as a majors fallback), buy or sell pressure (≥62% buys / ≥60% sells over ≥400 trades),
  top traders holding (≥5 of pump.fun's best by realized profit). Thresholds are per asset class
  (`RULES`), as the X poster's are. An unmeasured window raises nothing; flagged (`copycat`, `thin`,
  `oneway`, `banned`), unbacked and stable tokens raise nothing; a major's move past 300% or a
  stock's past 150% is treated as a relisting or feed glitch, not a market (Trending's rule).
- **Composed, not fetched**, from the warm copies of pump.fun, Base, Crypto, Stocks and Smart money
  (pump.fun and Smart money built against a deadline if this isolate has none). Not `shared`: it
  costs no upstream call, so a KV copy would only spend writes. One row per token; a coin on two
  feeds carries both feeds' signals.
- **The AI brief** is 3–5 sentences by Claude (`claude-opus-5-5`, effort low, `fallbacks:
  "default"`, API version `2026-10-21`; `AI_MODEL` overrides) over `briefFacts()` — tickers, the
  signals in words, caps and moves, nothing else. **Off until the `ANTHROPIC_API_KEY` secret is
  set**: no key, no brief box at all, because a templated paragraph labelled AI would be an invented
  claim. One brief per 15 minutes whatever the traffic (memory + KV `ai:brief`, concurrent askers
  share the request, a failure waits two minutes). Raw `fetch`, no SDK — the no-dependency rule.
  The page labels it "written by AI from the signals below · time · not advice".
  `GET /api/signals/brief`; `scripts/signals.test.mjs` pins the request shape with a fake HTTP.

## Trending

`src/trending.mjs`. **"Trending" had to be defined before it could be a tab**, or it becomes
whatever number happened to be sortable. Everything that publishes a ready-made list is shut to us:
GeckoTerminal's `/trending_pools` ranks every chain properly and 429s Cloudflare on every request,
and DexScreener's boost endpoints rank *paid promotion* — an advertising slot wearing the word
trending.

So it is computed from two numbers the map already measures:

- **turnover** — 24h volume over market cap. How much of the thing actually changed hands. This is
  what stops the tab being the largest caps again.
- **movement** — the 24h change. Turnover alone puts stablecoins and wrappers on top: RLUSD turns
  over 1.0× a day and never moves, and WETH on Robinhood Chain turns over 5× while tracking ETH.

**Only trending tokens** (2026-11-22): every gate below can be passed by a token nobody trades —
70 of 95 computed rows turned over under a tenth of their cap a day (O 0.8%, KHYPE 0.1%) and
drew as a grey tail that read as "everything". A computed row now also needs `MIN_TURNOVER`
(0.10× its cap traded in 24h) and `MIN_HEAT` (0.25), and the computed half is capped at
`COMPUTED_MAX` (30). The tab went from 130 bubbles to ~45. **Then to flames only** (same day,
"remove other tokens from trending, only flame trending tokens"): the tab is `TREND_MAX` (30)
tokens and every one burns (`hot` on the whole merged list, and the page draws only `t.hot` rows
there; a paid bubble is still re-added as gold). Thirty is pump.fun's list nearly whole, so computed
rows fill in only when that list is short or down. Measured in the same headless sandbox: 60 fps on a
phone; on a desktop 32 fps against 28 for the old twelve flames and 19 for the pump.fun tab, so the
flames cost nothing the map did not already spend.

Multiplied, so both must be true. Gates: backed, ≥$100k cap, ≥$50k volume, 3%–1000% move, ≥$25k
liquidity **where liquidity is measured**, and none of the `copycat`/`thin`/`new` flags.

The upper move bound is the scam gate. baton reached the top of the tab at **+7340% on a token
thirteen hours old** — a real figure, and the shape of a mint pumping rather than a market moving.
The X poster refuses the same thing for the same reason; a tab labelled Trending is making a claim,
and the claim has to survive somebody clicking through.

The liquidity floor applies only where liquidity is *known*: CoinPaprika publishes none, so a blanket
rule would delete the whole majors category for missing data rather than bad data. A pump.fun token
whose liquidity is unknown is already caught by the `thin` flag.

**Unknown age is null, not zero** (`scoreQuality`). `t.created ? … : 0` made a missing creation
timestamp read as "0 hours old", which flagged the token `new` and declared its 24h figures
meaningless — METAc, a tokenised Meta with $1.2M of liquidity, was called a fresh mint purely
because the feed it comes from carries no creation date.

It is composed in `snapshot()` rather than fetched, because it ranks the other feeds against each
other and has no upstream of its own. **Its feeds are read at once, each against a deadline**
(`within()`, 3.5 s a feed, 4.5 s for pump.fun's board): read one after another, a cold isolate
building four feeds took 40 s and more — two of six requests on 2026-10-06 got no answer inside 40 s
while the tab's own fetch gives up at 12, which is what "trending tab not working" was. A feed not
ready in time lends its last good copy, or nothing; its build carries on for the next request.

**The order of that build is the request budget.** A free-plan invocation may make 50 outbound
calls, KV reads included; a cold build of the four feeds plus pump.fun's board made about 55, and the
board — read last — kept its list and lost its prices: every row pump.fun ranks drew grey with a
dash on every window, and `movers.error` said *Too many subrequests*. Now copies that already exist
come first (`trendCopy`: this isolate's, else KV, pump.fun's up to 3 minutes old and the shared
feeds' up to 20), then the board, then at most one of the two expensive feeds is built
(`TREND_HEAVY`: pump.fun ~17 calls, Robinhood ~20). A cold build measured 35 instead of 52, with 37
of 38 board rows priced; `movers.priced` and `movers.feeds` on `/api/tokens?source=trending` say
how the last build went. **One bubble per ticker** on this tab (`mergeMovers`): pump.fun's own list
carried two MISOs and two LAMBOs, and the higher-ranked one is the one people mean. Spanning pump.fun, Base, Robinhood Chain and the wider market
on one scale is the part nobody else can copy — and it surfaces the tokenised-stock crossover by
itself: METAc, AAPLc, NVDAc on Base, SPCX and GME on Robinhood, STONKS and Nasduck on pump.fun.

**pump.fun's own Trending list leads the tab now.** Its screener column called Trending is fed by
`frontend-api-v3.pump.fun/coins/great-coins?topK=50`. That was read out of the bundle — the
screener's fetcher is `GET /coins/great-coins` with `topK = offset + limit`, paged to fifty — after
a wrong turn worth recording: watching the Explore page's network traffic found
`advanced-indexer.pump.fun/boards/movers`, which *is* a pump.fun ranking but a different one
(🌟 Movers), and drawing it under the word Trending put OnlyFees and GIGAJEAN where pump.fun's own
list showed Backpack and STONK. The user caught it against a screenshot. And `great-coins` called
without `topK` returns **five** — the five rows pump.fun badges HOT — which is why the first look at
the right endpoint also read as the wrong one. `src/pumptrend.mjs`.

The list is about thirty-five rows, Solana-first with a few Pons and BSC entries, and it carries no
volume, no price change, no holders. Two more calls fill those. `swap-api.pump.fun/v1/coins/
market-activity/batch` (POST, ≤50 addresses, windows 5m/1h/6h/24h) gives volume, buys, sells,
**distinct buyers and sellers** and price change — the distinct-buyer count this project could not
get after pump.fun removed `/trades`, now on every trending card: *28,419 buyers / 23,751 sellers
24h*. The movers board is fetched too, as extras only: holders, top-ten share, deployer holding,
transactions in the last five minutes, KOLs, for whichever trending coins also sit on it (most of
the top do; a miss leaves those fields null). All three hosts answer from the Worker.

Rules, three carried over and two learned:

- **Nothing from the list goes through `scoreQuality()`.** It carries no liquidity, and unknown
  liquidity there is `thin`, which would mark every row unbacked for want of a field. Flags are
  computed in `shapeCoin()` from what *is* measured — buys against sells (the same one-way rule),
  tickers shared across the list, age, deployer holding ≥10%, top-ten ≥50%, pump.fun's own ban
  flag. A trending coin that our pump.fun feed also carries borrows that feed's liquidity and art.
- **A window the activity endpoint did not answer is null.** The board's lifetime buy/sell counts
  and volume stand in for the sums when the board has the coin; nothing stands in for a percentage.
- **One-way still takes a token off the tab.** WSOS sat at #6 on the movers board at $44M market
  cap with 14 holders, 19 buyers and 2 sells. pump.fun's rankings do not look at that; ours does.
- **Rank-heat is divided, not subtracted.** Rows carry `heat = 1e6 / rank` so the client's heat
  sort keeps pump.fun's order and its heat sizing means something: `1e6 − rank×1000` was a 10%
  spread that drew a hundred identical bubbles once log-compressed. Computed heat never reaches a
  thousand, so every computed row (Base, the wider market) sits below the list. Fire bubbles print
  `#N pump.fun`; the card says HOT for pump.fun's first five and ✓ for its verified badge.
- **Size on this tab is rank, so the market-cap floor is only for dust** ($1K). pump.fun's list
  goes down to $4K rows and they are on the tab where pump.fun puts them.

**The trending tab ranks by heat, not market cap.** Ranking by cap put WBNB and ARB on screen and
cut the tokens the tab exists for — the signal is turnover against size, so what it finds is small
by construction and was being dropped before it could be drawn. Size follows heat too unless a size
mode was picked explicitly, or the hottest bubble is a dot beside a bridged major.

**A trending bubble's outline *is* the flame.** Two attempts failed before that, and both failed the
same way — treating fire as something drawn *near* a bubble rather than as the bubble's shape:

1. Flame tongues behind the bodies. Invisible: the map packs bubbles to ~80% of the canvas, so
   every neighbour painted straight over the tongues of the one before it.
2. Tongues in front, on an orange shell. Still read as "an orange circle with wisps beside it",
   because the silhouette is what the eye names a shape by, and the silhouette was a circle.

So `blobInto()` deforms the outline for `t.hot`: canvas y grows downward, so `-sin(a)` is 1 at the
top and 0 at the sides; cubed, the stretch concentrates into a tongue instead of inflating the upper
half, and the ripples travel round the rim over time. The bottom is untouched — fire sits on
something. Frequencies stay low because the two smoothing passes eat anything finer, which is the
warning already in the Liquid bubbles section.

The fill is a **vertical** gradient — white-hot tip, orange body, deep red base. A radial gradient
makes an evenly lit ball whatever colour it is, which was most of why attempt 2 looked like a
marble.

Fire follows gold's rule: the shell stops encoding direction, so the percentage carries it in
dark-green or dark-red, and the turnover that put it there is printed on the face. Paid outranks
hot — a gold bubble stays gold.

## Tap wars

`src/taps.mjs`, the `TapArena` Durable Object in `worker/index.js`, the `taps` source, and the bar
at the bottom of the tab. Asked for as *"a new tab where they can add any bubble token, 1000 taps
gets a free ad spot, 5k taps a mini golden bubble, if another token outbids them in taps it takes
their place"*. That is what it is, with the mechanics pinned down:

**The rules changed on 2026-12-29** (asked as "old projects are still there; one project tapped 60k times and got
free ads, but it does not use our buy bot, so why reward users that do not support us"):

| what | value | why |
|---|---|---|
| the score | taps **this round** (a day, to 18:00 UTC), everyone from zero | taps used to halve daily, so 50,000 held gold for days |
| who may win | a coin whose group runs the bot and has ≥30 members (console: `minMembers`), or that bought a boost or ad in the last 7 days (a Launch Kit launch counts) | `_lock()`: `''` / `bot` / `small`. Anybody may still play and lead |
| gold | 5,000 taps from 10 addresses, top 3, **3 hours, once a round** | a taste of the $9 boost, not a replacement for it |
| rail slot | 1,000 taps from 3 addresses, next 2, the same way | sold ads always come first |
| crown | most taps of the round among those who may win (200 taps, 3 people): a rail slot until the next round ends | |
| the board | not tapped for a day → off it | a group's coin keeps its seat unseen (`quiet`), so the bot's link still opens on it |
| per address | 100 taps / 10s, 1,500 / day, 5 adds / day | a script cannot tap faster than a thumb, and one address cannot outweigh a crowd |

Who supports us reaches the arena three ways: at setup (`grant` with `bot` and the group's member count), at a payment
(`openPrizes()` in api.mjs), and hourly from `postsTick` (`home`: `[key, members]`, eight groups counted a tick, once a
day each, none in the hour of the daily post; `paidKeys()` from the ledger). A count not made yet locks nobody. The round
these rules arrived in was finished as promised: holders kept their prize to its end (`free`). The page says one line
per coin, `prizeOf()`: what it holds and for how long, or what is missing and the one button for it.

**Ranks decide between winners**, and every flip is an event (`gold` / `ad` / `lost`, with who took it from whom).

**Why a Durable Object, the one architectural fact here.** A tap is a counter increment and KV is
the wrong tool for a counter twice over: writes are last-wins across isolates, so two people tapping
at once lose taps, and the free tier's thousand writes a day are gone in a minute of a tap war. The
DO is one process with one memory — every tap lands exactly once — and it persists from an alarm,
at most one storage write every five seconds while anyone is tapping and none while nobody is.
**No tap ever touches KV.** The class in `src/taps.mjs` is the whole logic, plain and portable; the
DO is the box it lives in, and `server/dev.mjs` holds one in memory. Tested at 58 assertions
without a DO in sight. `new_sqlite_classes` in the migration is deliberate: SQLite-backed is the
kind the free plan allows.

The Worker reads the arena through a five-second per-isolate cache (`arenaState`), busted by that
isolate's own taps so a tapper's next poll shows their count. The tab's snapshot is also composed
in `snapshot()`, like trending, with a 5s TTL, and **the collapse guard does not apply to it** —
an empty arena is a state, not an outage, and so is a shrink after pruning. The client tolerates an
empty token list on this tab for the same reason; every other feed empty still means the feed is down.

**Identity comes from the chain, never from the form.** Adding a token goes through
`resolveAnyToken()` exactly as a boost order does, so the arena cannot be told a mint is a token it
is not, and it takes any chain the boost box takes. Price change and volume for the tab come from
DexScreener, cached a minute per token; the tap counts are never cached past five seconds.

**Gold won by taps joins the paid-size pool** in `/api/tokens` the way bids do — as
`GOLD_USD` of live spend on the token's `byMint` entry — so it draws through `bonusFromSpend`, counts
toward `goldShare`, and re-adds through the existing path when the token is not in the feed being
viewed. The token carries `tapGold` so the face prints `👆 ×1.6` rather than `★` and the card says
*golden by taps, not paid for*. The rail merges the two tap winners after whatever is sold, server
side, so the client's `rail()` did not change.

`/api/tap` refuses a request whose `sec-fetch-site` says cross-site, and — when that header is
absent — one whose `Origin` is not ours. **Requiring the header to equal `same-origin` was wrong
and would have been invisible:** Safari did not send Sec-Fetch-* before 16.4, an iPhone is the most
likely device at a tap game, and every tap from one would have returned 403 with the page saying
only "taps did not land". A POST carries `Origin` whether or not Sec-Fetch exists, so that is the
fallback. A cheap first door, not a lock; the per-address caps are the control,
and the honest statement is that a tap game cannot keep a determined botter out — it can only make
winning by bot cost proxies, which cost money, which is roughly the price of the ad. Verified live:
one address reached 1,000 in 100 seconds, took the rail slot, and decayed out of it minutes later.

The client: a click on this tab is a tap (`tapHit`), the card is one button away in the bar, taps
kick the bubble for a few frames (`t.kick`, decayed in `draw()`), and a poll never eats what
somebody is typing into the add box. `?source=taps|tap|tapwars|arena`.

### The game on top of the counter (2026-12-23)

Asked as "make Tap wars more engaging, more dopamine, like TikTok, gamification; remind everyone who added
the bot about Tap wars and ads; increase sales". The live arena held **three tokens and 61 taps**: a token
left after one untapped day (so a group following the bot's link found its token gone), and the first prize
was 1,000 taps away with nothing before it.

- **A round a day, ending at 18:00 UTC** (`_round`), the hour of the groups' daily post. Most taps wins the
  *crown*: the first of the two tap-won rail slots until the next round ends. From 200 taps and **three
  addresses** — one person's day is 1,500 taps. Gold is untouched: no free gold.
- **A tapper** is a random id in their browser (`pb_tap_id`), sent in a body and never published. Level by
  lifetime taps, streak by rounds, a name made from the id (nobody types one: nothing to moderate, nothing to
  escape). Players are their own storage value.
- **Taps worth more**: a lucky one (10, every 20–60; the page is told how many taps away so it can answer at
  once), the round's first (10 × streak, to 70), a new level (10 × level), and **×2 while the token is boosted
  with money** — the sale's perk, said in the boost window; gold won by taps does not earn it. Bonuses are
  capped at 300 a day per address, so made-up ids gain a fifth, not a multiple. An IPv6 /64 is one address.
- **A combo is only for the thumb** and adds nothing. No count is invented: every number is the arena's.
- **Full screen** (`public/tapwars.js`): one token a screen, swipe for the next, phones open on it. The order is
  fixed while it is open, or a re-sort would put another token under a tapping thumb. A tap is a finger down
  and up in one place, so a swipe starting on the bubble scrolls. The canvas rests underneath.
- Batches go every 1.5 s, not 0.7: a tap costs a Worker request per batch.

**Group posts** (`src/groupnews.mjs`, `postsTick()`): a reminder every three days at most, taking turns (Tap
wars, boost, Tap wars, map ad), never on an evening the group got the Buy wars post, which carries a Tap wars
line instead; and one alert a day at most when the token won or was passed, "passed" only where two or more
people are playing. A plan is written down before it is sent. **Both Buy wars and these are off until the
operator turns them on in the console**, after "Send me a preview". `g.news === false` is a group's own switch.
The Buy wars ranking is counted either way, for `/wars`.

## Traders

`src/traders.mjs`, sources `traders-daily|weekly|monthly`, the 💰 Traders tab. pump.fun's own PnL
leaderboard, **re-ranked by realized profit** — what was actually sold for more than it cost.

The endpoint is `frontend-api-v3.pump.fun/pnl-leaderboard?period=<daily|weekly|monthly>&sort=
<combined|realized|unrealized>&limit=100`, found by hooking the leaderboard page's `fetch` and
switching its 1W tab (a cold load server-renders the first period, so nothing shows in the network
log until the period changes). Rows carry realized, unrealized and total PnL in USD and SOL,
positions count, top three positions, username, avatar, X handle and verified badge. Everyone on it
is a pump.fun profile that opted in by making a callout, so nothing is published here that pump.fun
does not publish itself; there is no losers ordering and none is built.

**Why realized, the whole reason the tab exists.** pump.fun sorts by `combined`. The day this was
built its daily #1 showed +$1.1M with **$0 realized** and its weekly #1 +$1.31M with **−$31,848
realized** — the top of pump.fun's board is paper. Here, **size is realized profit** (it goes in
`mcap`, the field that sizes every bubble) and a row with nothing realized is not on the map at all.
**Colour is the total** in the tab's window: green if the trader is up overall, red if the open
bags outweigh what was banked. The face says why — `+$58.7K` banked, `open −$95.8K` — because a red
bubble with a plus sign on it reads as a contradiction until the third line explains it. The card
shows realized / open / total / positions and where pump.fun's own board puts the same wallet
(joined from a second, optional `combined` call): cooker was #1 by realized and **not in pump.fun's
top 100 at all**.

Details that are decisions:

- **The timeframe pill is the query.** 24H → daily, 1W → weekly, 1M → monthly; 1H and 1Y fall back
  to 24H in `fixTf()`, and on this tab a pill change refetches instead of re-sorting.
- **A trader is not a token**: no `mint`, no `addr`, so the card's Boost and Buy buttons stay
  hidden by the rules they already follow; the button says **Profile** and goes to
  `pump.fun/profile/<wallet>`; Share opens the top-10 card rather than a ticker card.
- **The X handle is `xh`, never `x`** — `x` is a bubble's position on the canvas.
- **`@` only in front of a real X handle.** The first card put one in front of every pump.fun
  username, and "@MadToast" on X may be somebody else.
- **`history: false`** on these sources. `buildSnapshot` pushes every row's `mcap` into the price
  history and back-fills short windows from it, which here would have printed how a trader's profit
  moved under a price-change label. The flag is generic for any source whose `mcap` is not a cap.
- **Not `shared`.** Three feeds refreshed through KV would spend ~860 of the 1,000 free writes a
  day on a list pump.fun refreshes every few minutes; per-isolate caching at 2–5 minutes is plenty.

**Banked is trading only; callout rewards sit beside it** (2026-11-18, asked as "check we do not
show best traders by profits that came from callout payouts"). pump.fun's PnL board counts
positions (`positionsCount`, `buySpendSol`, top positions) — trades. Callout rewards are USDC
pump.fun pays callers for what their followers trade, on its separate payout board. A top trader
who is also a paid KOL earns both ways, so `/api/tokens` joins the payout board onto each trader
row (`withRewards`: all-time, and the board for the same window — daily → 1d, weekly → 1w,
monthly → 1m — matched on every Solana wallet the payout row lists) **beside banked, never added
into it**. The table shows a Callout rewards column, a line saying how many of the hundred are paid
KOLs and what they were paid against what they banked, and "Traders only" / "Paid KOLs" filters.

**Callouts against trading, same window** (2026-11-22, asked as "who earns more from callouts or
trades — if someone made more from payouts than trading he is a paid KOL rather than a trader").
pump.fun publishes no all-time trading board, so the comparison is always the same window on both
sides: daily ↔ 1d payouts, weekly ↔ 1w, monthly ↔ 1m. The Top traders table has a **Callouts vs
trading** column (split bar, "more from callouts" / "more from trading"), a **More from callouts**
filter, the card says it in words with the all-time rewards and `buySpendSol` ("spent N SOL buying"),
and a summary line names the KOLs this board cannot show. Only what is proven (`earnSplit()`,
`withRewards(…, meta)`):
- On both boards: both figures, and which is bigger.
- Not in the window's top 100 payouts (board full): "callouts under $X", where X is the #100 payout;
  "more from trading" only when banked ≥ X.
- Not on the trading board: the board is ranked by banked profit, so a full board's #100 is a bound —
  `kolsOnly` lists KOLs paid more than that bound in the window and on no row of the board, matched
  on every wallet their payout row lists. On 2026-11-22 (30 days): 56, led by PoorGoat $437K,
  HarryPaulDavies $404K, chairman $309K, all with trading profit under $35.6K.
- Never "not a trader" or "$0": a bound is printed as a bound. Allocations and tokens received
  without a buy cannot be told apart from earlier buys on pump.fun's board (its per-token PnL
  endpoint 404s), so the page shows "spent on buys" beside "banked" and draws no conclusion.

**While pump.fun refuses servers, Top traders shows its last read** (`lastTraders()` in api.mjs,
`tradersBoard()` in callers.mjs, the CallersDO's `traders` op): the Calls watcher kept every
PnL-board row it read (rank and realized, with the read's time), so the table serves the newest
read for the period — dated in amber, with "banked profit and rank only; open positions were not
part of it" — instead of an empty table. Open, total and positions are null, never guessed. On
2026-11-18 the weekly board was from 13 Nov and the daily from 1 Nov.

**Node's fetch is blocked, the Worker's is not.** From a laptop, `pnl-leaderboard` answered curl 200
and Node's built-in `fetch` 403 with Cloudflare `rule_id 0.07` — identical headers, so it is the TLS
fingerprint, not anything a header can fix. From the deployed Worker all three periods answered 200.
The project rule held again: an upstream is tested from the Worker or it has not been tested.

**Avatars pump.fun hosts can also be asked of its own image optimizer**
(`pump.fun/_next/image?url=…&w=256&q=75`, `q=75` exactly, any other quality answers 400): the same
picture as JPEG. It is the fallback since `src/webp.mjs` reads their WebP itself.

**Ready posts.** The Share top 10 popup writes the post too: an editable box with the text, an X
character count (links weigh 23, emoji 2), Copy post, and Post on X pre-filled with exactly what is
in the box — link included, which is what makes the card unfurl under it. It was asked for after
the operator started hand-typing these lists, and the generated monthly post matched the
hand-typed one name for name. `tenRows()` is the server's `pickTen()` on the client: the tab's own
order, measured rows only, so the post and the picture name the same ten in the same order.
Traders get `@handle` only when pump.fun's X field is a legal handle, else the pump.fun username;
tokens get a cashtag only when X would link it (a CJK ticker is printed bare).

**`+null` is 0, and 0 is finite** — the null-as-zero trap once more, on both sides this time.
`pickTen()` and `tenRows()` filtered on `Number.isFinite(+pc[tf])`, so after leaving Traders on 1M
the Trending post printed **+0.0% for all ten** and the share page's description said "+0%" for a
window nobody measured. Both check `!= null` first now; under three measured rows the popup says
there is nothing measured for that window instead of a card that never draws. And leaving Traders
resets the timeframe to 24H, because its 1W and 1M are its own boards and most tabs have neither.

**Cards live on the free plan's burst allowance, and sometimes lose.** Measured from `wrangler tail`:
a cold bubble card costs **~1,065 ms of CPU**; the free plan's limit is 10 ms per request, tolerated
in bursts, so a cold render is occasionally killed with *"Worker exceeded CPU time limit"* (503) and
succeeds on the next try, after which the edge serves it. This is true of every share card, not
this one. Workers Paid ($5/month) removes it; until then, open a link once before posting it.

## Smart money

`src/smartmoney.mjs`, source `smart`, the 🧠 tab. Every bubble is a token, sized by **how many of
pump.fun's top traders by realized profit hold it now** — the daily, weekly and monthly realized
boards together, each wallet once, up to 300 traders — from the `topPositions` pump.fun lists on
every leaderboard row. Coin records come from `POST frontend-api-v3.pump.fun/coins-v2/mints`
(`{"mints":[…]}`, full coin objects, 100 a call); price change and volume from market activity.
Nothing is predicted: it shows where people with a measured record of banking profit have money.

**The claim was checked before it was built.** "Top positions" could have meant what a trader made
money on and already sold — the opposite signal. Against pump.fun's per-wallet PnL
(`profile-api.pump.fun/v2/pnl/token/<wallet>/<mint>`, `amount_held`) 15 of 18 sampled were still
held; the other three were Robinhood Chain tokens that endpoint does not cover.

- **All three boards, not the pill's period.** Price change is available to 24h only; letting 1W
  choose the weekly board would have coloured bubbles by a week's move nobody measured. One day's
  board alone was 255 positions across 228 tokens; three boards make overlap happen.
- **Size is holders, tie-broken by what they banked** (`scoreOf`: count × 10 + log10 of combined
  realized), carried in `heat` so the page sizes and ranks it the way it does Trending. The face
  prints `🧠 N`; the card names the holders, richest first, `@` only on a legal X handle.
- **Dust and wrapped majors are dropped.** Top positions include tokens called `test` and `4` with
  nothing traded (`MIN_VOL`, `MIN_MCAP`); and **wrapped ETH on Solana carried Ethereum's whole
  $324B market cap**, which put the header's tracked cap at $348B. The cap-to-volume bar the pump.fun
  tab uses without liquidity (`MAX_CAP_TO_VOL`, 2000) removes them: ETH turned over 1/29,831 of its
  "cap" a day, real coins on the tab 1/50 to 1/300.
- It is a token view: Boost, Buy and Chart all work. Share top 10 reads "N TRADERS" on each bubble.

**One tab, two views, four boards — and the holdings are a table.** Traders and Smart money share
the **Memecoin traders** tab (Smart money); `#subbar` switches between *What they hold* (`S.mode='smart'`) and
*Top traders* (`'traders'`), and under *What they hold* the board tabs pick whose holdings count —
All, Today's, This week's, This month's (sources `smart`, `smart-daily|weekly|monthly`,
`smartMoney(periods)`). The board is its own control now, so the 1H/24H pills keep meaning the price
move. The boards tell different stories on the same afternoon: all boards ZCAT ×16, today's traders
goon ×7, this month's ZCAT ×12. `feedId()` is the one place tab state becomes a source id;
`lightMode()` lights that tab for either view; `?source=traders`, `traders-weekly`,
`smart-monthly` and the rest land on the right view and board.

*What they hold* is drawn as a **table, not bubbles** — asked for directly, and right: "who holds
what" is names and numbers, and a circle can carry one of them. `renderSmartTable()` takes the
rebuild's full ranked list (not the bubble limit), sorts by holders, market cap, 1H or 24H from its
headers, and a row opens the ordinary card with Chart, Buy and Boost. While it shows, the canvas is
hidden and `loop()` skips the physics and the draw — ninety bubbles animating under a table was
CPU spent on nothing.

*Top traders* is a table too now — asked for the day the holdings table shipped ("i want top
traders in tables too"). `renderTraderTable()` inside the same `#smTable`: rank, avatar, name with
✓ and the legal `@handle`, Banked (the default sort — it is the ranking), Open, Total, Positions,
what they hold, and pump.fun's own rank for the same wallet. On a phone it is rank, trader, banked,
total. The 24H / 1W / 1M pills still pick the board.

**The share card for both views is a podium and a list** (`/api/card?kind=table&source=smart*|traders-*`,
see "Share cards"). A picture of ten people and their amounts is what the people on it repost; ten
circles could carry one number each. Rows are the same `pickTen()` as every top-ten card; smart money
ranks by `heat` so the card and the table agree.

**On a phone both tables are lists** (≤700px): rank, picture, name with its second line at full
width, and one right-hand column with the two numbers that matter stacked — market cap over the 24h
move, banked over total — whose header halves each sort. `table-layout:fixed` gives the name every
pixel the numbers do not need; the first phone cut kept four number columns and squeezed names to
70px. Desktop-only cells carry `c-dt`, phone-only `c-ph`. The sub-bar goes full-width with short
board labels (All / Today / Week / Month) below 820px. **The map and the main toolbar were not
touched on purpose**: a two-row phone toolbar was built and reverted the same hour — the operator
was clear the bubble view on mobile was already right and only the tables needed work.

**Card art goes through the map's image proxy first** (`logoDataUri(t, via)`, `via` =
`ctx.fetchImage`). The first live table card had six letter discs in ten: all ipfs.io art, which
ipfs.io answered 429 to the card's direct fetch while `/api/img` served every one in ~0.1s from the
edge cache the map had already filled. The proxy is a cache hit with no upstream call, and on a miss
it walks the same gateways; the old direct path stays as the fallback. Every card kind passes it.

## Callers

`src/callers.mjs`, the `CallersDO` watcher in `worker/index.js`, sources `calls` and
`callers-daily|weekly|monthly`, the Calls tab. Asked for as "callouts on pump.fun — maybe a
leaderboard of traders by callouts; value, dopamine, flex". A pump.fun callout is a public call on
a coin the caller holds, pushed to their followers; pump.fun ranks callers behind a login (its
`/callout/leaderboard` answers 401). This ranks them in the open.

**What is public, measured 2026-09-30:**

| endpoint | what | how it behaved |
|---|---|---|
| `GET /home-feed` | ~150 live calls, pump.fun's own ranking, each with the caller's position in the coin (held, value, realized and total PnL) | fine polled every 3 s |
| `GET /home-feed/new` | the 25 newest calls — about forty a minute | fine polled every 2 s |
| `GET /users/<wallet>/callout-stats` | per day/week/month: calls, share reaching 1.2×/1.5×/2×, average and median peak multiple, time to peak, distribution | a burst of 40 in 2.4 s, no complaint |
| `GET /callout/list/<wallet>` | every call of one caller | **429, `Retry-After: 584`** after a burst of 40, locked out for minutes |

So per-caller polling is off the table: the two feeds are the stream and the stats endpoint the
record. Every call carries `multiple` (now, against the call's price) and `maxMultiplier` (the peak
since) — checked against live prices: SI at 24.2× by Jupiter's price, pump.fun said 24.7×.

**Measured, not believed:**

- **Peak and now, never only the peak.** TIGRINO peaked 19.7× after its call and sat at 0.31× —
  whoever followed and held lost 69%. The table and the card show both.
- **The ranking is the 2× hit rate at the lower edge of its 95% Wilson interval**, with a minimum
  of calls per window (2 a day, 5 a week, 10 a month). Five for five (0.57) does edge out 28 for 40
  (0.55) — that is the interval doing its job, and the test fixture says so — while 3 for 3 cannot
  beat 20 for 30. An average is one moonshot: a trader that week averaged 3.0× on a median of 1.76×.
- **Whether the caller still holds** is their own position in the feed, as of when it was read —
  "sold", "took profit", "still holding" are measurements, not verdicts.
- **The live table is calls worth reading**: from a caller with a record (5+ calls this week, a
  quarter reaching 2×) or a call 1,000+ people have looked at. The raw stream is forty a minute,
  most from accounts with generated names — the first four on the first run were ArrowWellServer,
  TideMintPapyrus, ShrubCampAction and a fourth like them.

**Why a Durable Object, again:** one process polls pump.fun once however many people are looking,
on its own 20-second alarm, and keeps the book (calls, callers, records) in memory, saved every two
minutes as one storage write. The clock schedules everything — the ranked feed every minute, the
PnL boards every half hour (their callers are fetched first: they have a record of banking), coin
market caps every three minutes — so a restart does not refetch everything on every tick. A cold
book (a fresh deploy) fetches 15 records a tick until 150 callers have one, then 6. A tick is at
most ~21 requests, inside the 50 a Worker invocation may make. The cron's `tick` restarts the
alarm if a deploy ever lost it. Verified under `wrangler dev`: 144 calls from 337 callers within
seconds of the first read, the weekly board filling as records arrive.

**Two measurements of who benefits** (2026-11-18, asked as "pump.fun might push KOLs — find
inside data"):

- **Banked while holders were under water** (`isExit`, the Top callers column and card): calls
  where the caller sold or trimmed their own position *at a profit* while a follower who bought at
  the call price is below it now. A caller holds before calling, so this is possible and common;
  it is read from their own position in pump.fun's feed, never inferred. Shown from three judged
  calls up.
- **Whom pump.fun's ranked feed promotes** (`promotion()`, the line above Live calls): the home
  feed's order is kept (`feedTop`, saved with the book), and each read measures how many of its top
  20 slots go to KOLs pump.fun pays (`paidWallets`), to callers with a 2× record, and to callers
  with no record — and the top slots' median multiple now against every other live call. A
  measurement of the feed, not a claim about intent. Both need pump.fun to answer again.

**Who earns the most from calling** (2026-11-18): Top callers carry the same payout join as
Traders (`withRewards`, the window's payout board) — a Callout rewards column, "earned $X" on the
phone line, a "Most earned" sort and a "Paid callers" filter, and a line naming the top earner
beside their hit rate. On the boards read 13 Nov, 39 of the week's top 100 callers were paid KOLs.

**On the page** both views are tables in the Smart money tables' container (`TABLE_MODES`), rows
as the feed pipeline expects: a call is a token row (`kind: 'call'`, one per call — two callers on
one coin are two rows), so the card's Chart, Buy and Boost work; a caller is a people row like a
trader (`kind: 'caller'`, Profile opens pump.fun). Table feeds skip the paid-bubble re-add
(`TABLE_FEED`) — a gold token has no place in a table of people — and may be empty (`EMPTY_OK`,
`EMPTY_MODES`) without reading as an outage. The share card is a leaderboard (`/api/card?kind=table
&source=callers-weekly`: HIT 2× / MEDIAN PEAK / CALLS).

**In the bot**: /callers shows the week's top ten and a switch; "Follow top callers" (AudienceDO
`cf:<user>`) sends each new call from the week's top 20 the moment the watcher sees it, through the
same paced fan-out queue the wallet tracker uses, with Buy (our swap), Chart and a way out. An alert
is considered once per call and only while under 15 minutes old — a restart does not replay the
past hour.

### The Calls tab's controls (2026-11-22)

Asked as "I don't understand many tabs or filters there, like top 85 traders or most calls in
profit — check and fix all filters". What was wrong and what it is now:

- **"Also top traders 85" was false.** The book never forgets a PnL-board placement, so a KOL who was
  #61 on one daily board a month ago counted as a top trader: reads up to 42 days old, and the KOL
  card printed "#97 today" from one 21 days old. `freshBoard()` / `boardReads()` (callers.mjs) keep a
  placement only from the latest read of that board (ten minutes' slack); `tradingMap()` and the
  callers' Trading profit column go through it. That column is now the **same window** as the view
  — it was the largest figure across daily, weekly and monthly. The dev server's KOL board gets the
  map too (`callers('tradingMap')`), as the Worker's CallersDO always passed it.
- **Filters and sorts were one row**: "Most earned" and "Most calls in profit" re-sorted the table
  while sitting among filters. Now `tbarRows()` gives a **Show** row (filters, each with its count,
  disabled at zero — `tchipN()`) and a **Sort** row, one plain line saying what the current choice
  means (tooltips never reach a phone), and **"What the columns mean"** as a `<details>`.
- **Names**: Top callers → **Best callers** (hit-2× rate), KOLs → **Paid KOLs** (what pump.fun paid);
  "Banked" → **Trading profit**; "Banked, holders down" → **Took profit, holders down**; "Holders up" →
  **Holders in profit**; "Calls ≥ $100K" → **Bigger coins ($100K+)** (it is the *average* call);
  "Also top traders" → **Also a top trader now**; callers gain a **Not paid** filter.
- **Callouts vs trading on Paid KOLs too** (same day: "I see all-time earnings and no all-time trading
  PnL — we need to see if they earn more from callouts or trades"). For 30D / 7D / 24H the table has
  the same comparison as Top traders (`kolEarn()`): the period's payout against that period's trading
  board — both figures when the KOL is on its latest read, else "trading under $X" from the board's
  #100 (`boardCuts()`, sent as `kols.tradeCuts`; only from a full read of 100). Filters **More from
  callouts / More from trading**, a summary count, the card says it. **All time too**: pump.fun has an
  all-time PnL board (`period=all` — its validator lists daily, weekly, monthly, all; first missed
  here), so `traders-all` exists, the Calls watcher reads it with the others, the Traders tab's last
  pill reads **All** (it rides `y1`), and Paid KOLs' All time compares all-time rewards with all-time
  trading. Checked against pump.fun on 2026-11-22: 100 rows sorted by realized, #100 at $206,450;
  PoorGoat ($827.7K rewards), chairman ($740.8K) and HarryPaulDavies ($621.1K) are not on it, so each
  banked under $206K trading all time; cupsey #30 with $411K banked against $771.5K in rewards.

## Trader lookup (2026-11-26)

`src/traderlookup.mjs`, `/api/trader/search?q=` and `/api/trader?w=<wallet>`, the **Trading vs
callouts** panel in index.html (`openLookup()`), `scripts/traderlookup.test.mjs`. Asked for as "I
still can't see if a trader made more from callouts than trades — search any trader, slingoorio,
netvyxe, and see if they make money trading or from callouts". The boards could only answer it for
the hundred wallets on them; this answers it for **any pump.fun account**, from four public reads
found in pump.fun's own API contract (the zod schemas in its app bundle carry descriptions):

| what | endpoint | note |
|---|---|---|
| people by name | `GET /users/search-v2?searchTerm=` | fuzzy, pump.fun's order; an exact username is lifted first, `@` dropped |
| profile | `GET /users/<wallet>` | followers, X handle |
| trading | `GET /portfolio-summary?user=<wallet>&periods=1d,1w,1m,all` | realized, unrealized, total, spent on buys per window; takes a username too; the account's main wallet, Solana + EVM merged; **"all" starts 2026-07-01**, pump.fun's PnL data floor |
| callouts | `GET /users/<wallet>/callout-stats` | `paidV1Usd + paidV2Usd` = confirmed USDC rewards over every wallet the person owns — netvyxe's all-time pair is $108,623.26, the payout board's figure to the cent; plus the record and what the people who bought *through* the calls made ("tailers": cohort and PnL 24 h after) |

- **Only the same window is compared.** callout-stats' weekly/monthly are the rolling 7 and 30 days,
  as portfolio-summary's 1w/1m are. Its daily window carries no payout (the open round has not
  paid; `paidV1Usd` is null there), so 24 hours is shown for trading and never compared. All time is
  rewards ever against trading since 1 July, and the panel says so on the row.
- **Verdict** (`verdict()`): losing money trading while being paid for calls is "callouts"; paid more
  than banked is "callouts"; nothing earned either way is "neither"; a side pump.fun did not answer
  is null — never zero, never a verdict. A window present with zeros (never called) *is* an answer:
  "trading". First live reads: **slingoor −$2.46M trading since 1 Jul vs $643.8K rewards**;
  **netvyxe +$155.4K vs $108.6K** (but −$12.9K trading vs $22.1K rewards over 30 days).
- **Total ≠ banked + open**: pump.fun's window PnL also marks the bags held when the window opened.
  The panel shows pump.fun's three figures as pump.fun gives them, with that in the header's title.
- **pump.fun computes an account's PnL on the first ask** — ~7 s cold for slingoor, 0.2 s after — so
  the trading read has its own 25 s deadline (`READ_MS`), a timeout is reported as `timeout`, and
  the page asks once more 2.5 s later. Both routes cache per isolate for five minutes (no KV) and
  are limited per caller (40 searches, 20 lookups a minute). Every read goes through `pumpFetch`:
  a challenge answers 503 "pump.fun is refusing requests from servers", nothing invented.
- Ways in: the search field heading Top traders, Best callers and Paid KOLs (`lookFirst()` — a
  button shaped like a field, because those tables re-render every 15 s and would eat typing), the
  **Trader lookup** toolbar link, **Trading vs callouts** on any trader/caller/KOL card, and
  `?trader=<name|wallet>`, which the panel writes into the address bar so a result can be shared.
  Post on X uses the headline sentence (`headline()`).
- **pump.fun closed `/portfolio-summary` to servers** (found 2026-12-31: 403 "Client not allowed"). That is its access control, so it is
  not asked another way. The lookup now sets the callout rewards beside pump.fun's public top-100 trading boards, which the CallersDO
  already reads (`boards` op, `withBoards()`): on the board, the figure; off it, "under $X", the last trader's. The panel had also been
  throwing on every answer (a line of the ETF table pasted into `tlRender()`), and nobody saw: `page-refs.test.mjs` draws it now.
- **Verified from a cloud machine, not from the Worker.** pump.fun answered every read here on
  2026-11-26; if Cloudflare's egress is still challenged, the panel says so. The contract also names
  `api.pump.fun`, an API-key host (`user` is "required when calling with an API key") — the
  sanctioned path for a server if the challenge stays.

## Pages to be found (SEO and AI assistants)

`src/pages.mjs`, routed in `handle()` before the share pages: `/kols`, `/kol/<name>` (one per KOL on
the all-time board), `/callers`, `/traders`, `/trending`, `/robinhood`, `/gpu-prices`, plus a dynamic
`/sitemap.xml` (every board and KOL page; the static file is gone so the Worker serves it) and
`/llms.txt` (llmstxt.org) with today's headline numbers. `/market` and `/board` stay in `seo.mjs`.

**Why:** the map is a canvas and its tables are JavaScript, so a crawler reading HTML found almost
nothing, and most AI crawlers run no JavaScript at all. ChatGPT search reads Bing's index and its own
OAI-SearchBot, Claude its Claude-SearchBot, Perplexity its own — they quote pages that answer a
question in text with a date and a number. So each page leads with a dated answer that carries the
numbers ("pump.fun has paid its top 100 KOLs $7.23M … holders at 0.16× at the median"), then the
table, "How this is measured", an FAQ, and JSON-LD (BreadcrumbList, FAQPage, Dataset on /kols).
The homepage carries a `<noscript>` summary and links for crawlers that do not run scripts.

- **Measured 2026-10-12:** Cloudflare answers **403 to GPTBot, ClaudeBot and CCBot** (its AI-crawler
  blocking — the operator's dashboard switch, Security → Bots / AI Crawl Control), while
  OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Googlebot and Bingbot get
  200. robots.txt now names them all with Allow; it cannot override the dashboard.
- Every username and ticker is escaped, and `<` is escaped inside JSON-LD — a pump.fun username can
  carry `</script>`. A missing record is a dash. A KOL not on the board is a 404, not an empty page.
- Hidden tokens (the console's hide list) stay hidden here too.

### The data pages, and being found (2027-01-01)

Asked as "improve seo, geo etc". Measured that day: a web search for *pumpbubble.fun* did not return the site at all. `src/datapages.mjs`
writes out the Smart money and Research tabs: `/insiders` (and `/insider/<name>`, one a famous person), `/bitcoin-etf-flows`, `/fund-bets`,
`/perp-traders`, `/big-tech-spending`, `/oil-tankers`, `/price-predictions`, and the hub `/data`, linked from More.
- **Each page has one number, `fact()`**: its share picture (`/api/card?kind=fact&p=insiders`, `src/factcard.mjs`), its line in `/llms.txt`
  ("Today's numbers") and its sentence come from the same row. A new page needs a `PAGES` line with `grp` and `say`, a `DATA` entry and a test row.
- **Who traded is said exactly**: a politician or boss *reported* a trade (the filing covers a spouse or their firm); a fund or a
  company trades for itself (`trade()`), a fund in a quarter, not on a day. Futures shorts that are half a hedge are never the headline.
- `robots.txt` shut crawlers out of `/api/` **and so out of `/api/card`**, which X's crawler obeys; the pictures are allowed now.
- **IndexNow** (`src/indexnow.mjs`, daily at 07 UTC, KV `indexnow` holds the last answer): Bing, so ChatGPT's search, Yandex, Seznam, Naver.
  The key file in `public/` is public by design. Google takes part in none of it: the operator adds the site to Search Console himself.
- `public/og.jpg` is the site's own preview (it was `og.png`, whose words were two redesigns old). The navigation shows the pages with `top`.
- Credits stay: TFTC on ETF flows, World Monitor on tankers (both CC BY 4.0).

### Found by search engines and assistants (2027-01-01)

Asked as "improve seo, geo, connect google analytics, fix sitemap (google console cant fetch since november), optimize speed, make us more
accessible to chatgpt, claude and ai users and agents". `scripts/seo.test.mjs` pins all of it.

- **`/sitemap.xml` is a file in `public/`** (`node scripts/sitemap.mjs --write` after adding a page; the test fails when it is old). The Worker
  made it, so it answered HEAD with 404 always and error 1027 on any day the requests ran out. People and KOLs are in
  `/sitemap-people.xml`, made by the Worker, 503 rather than empty. Which of the two stopped Google cannot be proven from outside: Google
  prints "couldn't fetch" for its own reasons too.
- **HEAD is answered as GET without the body**, for every route (`handle()` wraps `route()`). It was 404 everywhere.
- **Every data page is also Markdown** (`src/markdown.mjs`): `.md` on its address, `Accept: text/markdown`. Made from the finished HTML, so the
  two cannot differ; it reads only our `layout()` / `table()` markup. A stranger's name is escaped, or it could carry a link into an answer.
- **`/mcp` is an MCP server** (`src/mcp.mjs`), no key, read only: `search`, `fetch` (the names ChatGPT needs), `todays_numbers`,
  `market_movers`. It answers the 2026-07-28 protocol and the ones with `initialize`. `/ai` says how to add it. A boost never changes its order.
- **The map's pictures are small** (`src/smallart.mjs`): a first visit was 16.9 MB, now about 1.5. The feed's picture address ends in
  `#pb=<mint>`; our proxy asks pump.fun's picture host for 256 px WebP first and falls back to the original. Share cards ask for 600 px.
- **Google Analytics is on while `GA_ID` is in wrangler.toml** (`public/ga.js`, `G-9491M1Y9KH` since 2027-01-01). Never the Tag Manager
  container (`GTM-`): it can put any script on a page with a payment address. Europe is asked first, Global Privacy Control is a no, never on
  /swap, /launch or an embed. On a phone the question waits for the welcome and share cards to go (`askWhenClear`): it lay over their
  buttons on launch day. The page's CSP names Google's hosts for it and Cloudflare's visit counter, which the map had been blocking.
- The map has a real H1 for readers that do not see the canvas (it was only inside `<noscript>`).
- Search Console, GA4 and Bing are the operator's accounts: nothing here can sign in to them.

### Product Hunt (2027-01-01)

Product Hunt adds `?ref=producthunt` to its links: such a visit opens on Crypto at 24H with a card of three places to start
(`public/hi.js`, loaded only for it). It is presented there as a market map that shows who is buying, not as a memecoin map: in a year
the best crypto tool got 146 points, the best investing tools 200 to 415. The launch is a private draft in the operator's account
(id 1395142, six pictures, first comment); booking a day and anything public is his to approve. Its pictures carry 1 January's numbers. Their rules: never ask anybody for an upvote, not in a post,
a DM or a group; sharing the link and asking for feedback is fine.

## Outreach and /bot (2026-10-15)

Asked as "we have features, data, a bot, a swap — but no users and nobody paying". Measured that day:
the bot in **1 group, 0 subscribers**, its Solana watcher at **0 polls** (no `ALCHEMY_KEY` /
`SOL_POLL_RPC` — the keyless RPCs refuse Cloudflare). The plan: the bot is the distribution, so get
it into groups.

- **Console → Outreach** (`src/outreach.mjs`, action `outreach.leads`): graduated pump.fun coins,
  backed, $50K–$50M, 2 h–30 days old, traded in the last 30 min, linking a Telegram or X community,
  not already running the bot; Telegram first, then 24h volume. A message template with `{sym}`
  (kept in the operator's browser), Copy message, and a Contacted mark (localStorage only — nothing
  stored server-side). The feed now keeps each coin's `telegram` and `website` (core.mjs normaliser);
  links are kept only as plain https to t.me / x.com / twitter.com, any other scheme is nothing.
  Measured: 42 leads, 5 with Telegram — most communities live on X now. **Copycats paste a real
  project's links** (a pump.fun "NOS" listed Nosana's Telegram), so the card says to check.
- **The card tells him the legal line**: unrequested promotional DMs need prior consent under Polish
  Art. 398 PKE; a public reply on the project's X post is the safe channel.
- **`/bot`** (pages.mjs `botPage`, in the nav and sitemap): the bot in thirty seconds — features,
  an example alert labelled as one, three setup steps, an FAQ that says what pays for it (one
  sponsored line under alerts), SoftwareApplication JSON-LD. The outreach message links here.

## KOLs

`src/kols.mjs`, sources `kols-all|1m|1w|1d`, the third view of the Calls tab (Live calls · Top
callers · **KOLs**). Asked for on 2026-10-11 with a screenshot of somebody's KOL table — callout
rewards, average market cap of the last 100 calls, followers, median and average gain — as "we need
cool data about callers, traders, rankings". Every column of that picture turned out to be public,
on three pump.fun endpoints nobody joins (the call list has since closed; see the record below):

| what | endpoint | measured |
|---|---|---|
| callout rewards: USDC paid, payout count, last paid, wallets | `GET /payouts/leaderboard?page=0&pageSize=100[&period=1d\|1w\|1m]` — pump.fun's own confirmed-payout board, top 500, found in the app bundle's API contract | chairman $310,013 over 60 payouts at #1; 30 requests/min |
| followers, X handle | `GET /users/<wallet>` (`followers`) | Yennii56 92,122 |
| the record, per window | `GET /users/<wallet>/callout-stats` (`daily` / `weekly` / `monthly` / `allTime`): calls, median and average peak, 2× rate, and the people who bought through the calls: `tailCohort24h` buys, `tailPnl24hUsd` | one request per KOL, no refusal over 100 in a row |

**Paid is not good, so the board says both.** The order is pump.fun's (money received); beside it,
from the same period: **Followers made** — what everyone who bought through the KOL's calls was up or
down, together, 24 hours after buying, pump.fun's own count, with the figure per buy and how many buys —
then calls, median and average peak and the 2× rate. It counts **buys, not people**: somebody who
bought through two calls is in it twice, and the page says "buys".

- **Polled by the CallersDO beside the calls** (`pollKols`, its own storage key `kols`): the four
  boards every 30 minutes, then KOLs' records coldest-first and best-paid first, 5 a tick while
  warming and 2 once warm (2 on a tick that read the boards), each refreshed every 6 hours
  (followers every 12). Two requests per KOL, so a tick adds at most 12 to the calls' ~21. A 429
  stops the tick and pauses ten minutes.
- **The Solana wallet is the key.** A payout row can list an EVM wallet first; `shapePayout` takes
  the Solana one from `wallets`. A row with no Solana wallet stays on the board without a record.
- **No record yet is a dash, not a zero.** A fresh deploy shows the board within a tick and fills
  the records over about an hour (2026-12-22).
- **An empty payout answer never replaces a board**, and a board missing for a window falls back to
  all-time.
- **A window without calls or buyers is null**, not 0% and $0; a figure per buy needs 100 buys
  (`KOL_MIN_BUYS`), and a loss sorts above no answer.
- KOL rows are `kind: 'kol'` people rows: the card's button is Profile, Share opens the top-10
  table card (`/api/card?kind=table&source=kols-all`: paid, what the followers made, 2× rate,
  followers), `?source=kols|rewards|payouts` and `kols-1w` deep-link.
- **The CallersDO is recycled between alarms, so it saves on its first tick** (2026-10-11). It used
  to save two minutes after it started; measured live, every instance reported one tick, so none ever
  saved — Top callers sat at 15 records for days and this board never passed its first two. Now
  `savedAt` starts at 0, the poll schedule (`due`) is saved with the book so a fresh instance does not
  refetch the PnL boards every tick, a failed save shows in `/api/health/do` as `save: …`, and the
  book writes at most `SAVE_CALLERS` (1,000) callers, records first — a full book measured 1.46 MB
  against the 2 MB value limit.
- **Old board placements are forgotten** (2026-12-22, `forgetBoards()` in callers.mjs). They used to stay
  for good; once more than a thousand callers carried one, the save (a thousand callers) dropped people on
  today's boards for people on October's, so a board read whole came back short, `boardCuts()` was null and
  "Callouts vs trading" drew dashes for every KOL not on the trading board.
- `DEV_CALLERS=1 npm run dev` polls pump.fun from the dev server so the Calls tab has data locally;
  without it the dev watcher stays quiet.

**What the rewards pay for, measured** (`boardSummary()`, the line above the KOL table), read
2026-12-22, all time: **$23.2M** paid to the top 100, the top 10 taking **35%**. Of the 93 with a record,
**90%** cost the people who bought through their calls money: **−$9.39M** together over **1.73M** buys,
24 hours after buying. Over 30 days it was 80% and −$3.33M; over 7 days 58% and −$105K. Pay ranks *with*
the 2× rate (Spearman **+0.52**) and not with what a buy made (**−0.18**): the peak is there, the average
buyer does not catch it. The summary states sums, shares and correlations; it never says why pump.fun
pays as it does. (Until 2026-12-22 this was "hold now", the median multiple for somebody who bought at
the call price and never sold, a follower nobody was. This one is what the real ones did.)

- Filters: Followers made money / lost money (100+ buys), Also a top trader now, More from callouts / trading;
  sorts: rewards, what followers made, best per buy, 2× rate. **Trading is joined on**
  (`tradingOf`, from the PnL-board ranks the CallersDO already reads): a KOL's card says where the
  same wallets sit on pump.fun's trading boards — "on top of the rewards".
- **pump.fun closed the call lists to servers** (found 2026-12-22: `/callout/list/<wallet>` answers 403
  "Client not allowed"; the last one read was from 23 Oct). That is its access control, so it is not asked
  any more. The board had shown October's figures for two months, and the same refusal had frozen the
  follower counts, because one failed read threw away the other. The record and the profile are now read
  independently.
- **Record age is shown** (`recAt`) on the table and the KOL's card past 12 hours, on the share card past
  three days.

## Insiders

`src/insiders.mjs`, the `InsidersDO` in `worker/index.js` (`env.INSIDERS`), source `insiders`, the
Insiders tab — a table, never bubbles (he asked for a table). Asked for as "what politicians and
CEOs hold and buy — Trump bought X, Elon sold this — free data only".

**Where it comes from** — the full list, with each source's terms, is `docs/sources.md`. **No
source line on the page**: the operator wants the main UI clean, so a source whose free terms
require an on-page credit is not used (Bargo was, for a day, and was dropped for exactly that).

| who | source | freshness | amounts |
|---|---|---|---|
| Congress (House, Senate) | CongressInvests' free API over the House Clerk and Senate eFD reports — 5,374 trades on 2026-10-03, pages of 500 *not in date order*, so a sweep reads every page (one a tick, every four hours) and keeps 150 days | filed up to 45 days after a trade (the law) | ranges |
| Trump and ~40 officials | Open Cabinet's parse of OGE 278-T reports (`raw.githubusercontent.com/tbrown034/open-cabinet`) | weeks late, in batches; 73% of Trump's flagged late | ranges |
| insiders of 65 companies (`ISSUERS`, CIKs from the SEC's `company_tickers.json`) | SEC Form 4 from EDGAR | within two business days | exact, plus shares held after |

CongressInvests' rows need cleaning: its PDF reader sometimes runs the next columns into the asset
name ("Sony Group Corporation American P 12/26/2026 01/21/2026 $1,001 - …" — `cleanAsset`), takes the
year from the wrong cell (a trade "on 2026-12-26" disclosed 2026-02-09 — `tradeDate` tries a year back
and drops what still makes no sense), and lists some trades twice across pages (`dedupe`). Congress
reports may not be used commercially except by media publishing to the public (5 U.S.C. 13107): the
tab is free to view and nothing paid hangs off it — keep it that way. The SEC asks for a declared
User-Agent (`SEC_UA`) and ≤10 requests a second.

**What did not work, so it is not done that way**: Quiver Quant and Unusual Whales sell this data
(scraping them breaks their terms); OpenInsider and SECForm4 are front-ends over the same SEC filings
read here directly; the House Clerk's PTR PDFs are encrypted with CID fonts (readable later, not
needed now). EDGAR's company feed with `type=4` is a prefix match — JPMorgan's newest "type 4"
filings were all 424B2 prospectuses — so it is read with `owner=only`. A byte-range read of an
official's file from GitHub returns a range of the *gzipped* body (undecodable), so the whole file is
fetched (Trump's is 15 MB, 612 KB on the wire) and read without `JSON.parse`: every trade is an object
at most one level deep, matched by pattern, dated before it is parsed. The first pattern allowed no
nesting and silently dropped every trade after June 2026 (they carry a `read` object). This works only
because a Durable Object has 30 s of CPU per request on the free plan, where a Worker has 10 ms.

**Portfolios** (the Trades / Portfolios switch): one row per person, built in the object
(`peopleFrom`) from every row it holds, not just the table's. Company insiders' stakes are exact —
every Form 4 (grants and exercises included) updates the person's latest direct holding per company
(`holdingFrom`), valued at today's price (Yahoo, one company per tick); Congress and the White House
disclose trades, not positions, so theirs is what they bought and sold (summed bands) and how it has
done since — the close on the trade day from a year of Yahoo's daily bars (`closesOn`, three tickers a
tick, twice a day). A person's row opens their trades, headed by what they hold.

**Rows**: open-market purchases (P) and sales (S) only for Form 4s — grants, exercises, tax
withholding and gifts are paperwork — summed per filing per side (a planned sale is often forty fills),
with what the owner holds directly afterwards and its value at the average price; `plan` marks a
10b5-1 sale. Congress rows carry the move since the trade (Yahoo, see Portfolios). Newest filing first: that is
when anyone could have known. A row opens the filing.

**One person** (`/api/insiders/person?key=<src>:<name>`, the Portfolios row, a search with no rows in
the table, or `?who=pelosi`): everything the object holds for them — the table carries each source's
newest, and Pelosi's August filing was never in it, so tapping her once showed nothing. An official's
portfolio is their whole year (`officialTrades` sums every periodic trade while reading the file —
Trump: 9,006 trades, bought $470M–$1.5B), not the forty rows kept for the table; the first version
summed those forty and said he bought $1.7M–$3.9M. A company's feed also carries the filings it makes
as another company's big holder (Berkshire buying Lennar arrived in Berkshire's), so a row names the
company the filing is about (`issuerCik`), not the feed it came from.

**Sectors** (2026-10-05, asked for as "robotics, AI, magnets, defense, energy"): `THEMES` in
insiders.mjs — AI, Robotics, Magnets & rare earths, Defense, Energy, Crypto — by ticker, and by the
company's name where a report gives no ticker (the White House's "LOCKHEED MARTIN CORP"); a row can
sit in two (Palantir: AI and defense). Tagged at serve time (`withThemes`), so editing a list re-tags
everything already held. Lists rather than a classifier: a sector is a claim on the page and a list
can be argued with. `?theme=defense` opens the tab on it. 92 companies are followed, 27 of them
added for these sectors (Lockheed, RTX, Northrop, Kratos, AeroVironment, MP Materials, USA Rare Earth,
Intuitive Surgical, Symbotic, Oklo, NuScale, Constellation, Vistra, GE Vernova, Bloom Energy, C3.ai,
SoundHound…); ARM and TSMC file 20-Fs, no Form 4s, so they are tagged, not followed. Portfolios
carries **Gain on buys** — each buy's move since at the middle of its band (exact for a Form 4),
summed, marked ≈ because it is an estimate; sales are not counted.

**Clock**: one tick a minute — a Congress sweep every four hours (one page a tick until the last),
Open Cabinet's index every six hours, then one official whose filing date moved (biggest books first,
so Trump is read on the first pass), plus one company's insider feed and price, up to ten new Form 4s,
and three Congress tickers' daily closes. The table shows each source's newest (Congress 350, White
House 200, companies 250) so a year of Congress cannot crowd out the rest. A 403/429 from the SEC pauses the SEC side ten minutes.
`/api/tokens?source=insiders` → `insiders` shows each source's rows, last read and error.

### Big funds and Bitcoin treasuries (2026-12-03)

`src/bigmoney.mjs` (`BigMoney`, run inside the InsidersDO), two more filters on the Insiders tab:
**Big funds** (`src: 'funds'`) and **Bitcoin treasuries** (`src: 'treasury'`). Asked for as "what
BlackRock is buying and other big players, and if MicroStrategy sells". `?source=funds|blackrock|13f`
and `?source=strategy|mstr|treasuries` open them. `scripts/bigmoney.test.mjs`.

- **Funds are Form 13F-HR**, keyless and public domain: `MANAGERS` (BlackRock, State Street,
  Fidelity, Berkshire, ARK, Bridgewater, Citadel, Renaissance, Pershing, Tiger, Soros, Duquesne,
  Jane Street, Millennium). A row is a **quarter against the quarter before** — new stake, added,
  trimmed, out — priced at the quarter-end price (value ÷ shares in the filing), so every amount is
  marked ≈ and the row says "in Q3 2026 · filed …". 13F is filed up to 45 days after the quarter:
  this is what they held, not what they did this week, and the page says so. Options and bonds are
  skipped; a change under $1M or 1% of the position is noise. Each manager keeps its top 25 buys and
  sells **plus every crypto-themed move** (`cryptoKeep`, the Insiders `crypto` theme: MSTR, IBIT,
  COIN, CRCL…) — BlackRock's MSTR add was $157M, below its top 25.
- **Four traps, each of which printed a false trade.** A *split* doubles shares at half the price
  (CrowdStrike read +322%) — `splitFactor` adjusts when the price ratio is near an integer and the
  share ratio agrees. A *new CUSIP* for the same company (Exxon's holding-company reorganisation,
  ONEOK, American Bitcoin's reverse split) reads as an exit and a new stake — renames pair on the
  compacted name and a share or value ratio within 2×. Some books are *in thousands* (Duquesne read
  $0.0B) — `units()` scales a book whose median price is under $0.50. A *preferred or note* line
  carries the company's name (Strategy's perpetual preferreds) — it gets no ticker (`NOT_COMMON`).
- **Tickers come from the SEC's `company_tickers.json`** by name: exact, then 13F's abbreviations
  written out (`MKTS`, `CMNTYS`…), then the first two words, then one distinctive first word — a name
  two companies share gets none rather than a guess.
- **Stale filers are hidden** (`live()`): a manager whose newest report is more than 120 days behind
  the newest anyone filed (Pershing at Q1 2026 on 2026-12-03). Vanguard and Scion are not listed —
  Vanguard's 13F is filed by its sub-entities, Scion stopped filing.
- **One fund at a time, biggest moves first** (2026-12-04): BlackRock filed a few days before the
  rest, so newest-first put it hundreds of rows down and "I don't see BlackRock" was the report. The
  view has a fund picker (`#inFund`, `S.insFund`, `?source=blackrock|berkshire|ark|citadel|soros`) and
  sorts by size. **No one-word ticker match**: EA, delisted after its buyout, read as XESP
  ("Electronic Servitor…") on the word ELECTRONIC. `FUND_V` re-reads stored quarters when the diff
  or the match changes.
- **Bitcoin through the funds** (`fundsCryptoBox`, Big funds + Crypto sector): per fund, net bought or
  sold in spot bitcoin ETFs, Strategy and ether ETFs — by ticker first (13F truncates "FIDELITY WISE
  ORIGIN BITCOIN"), then by name. A 13F cannot list coins, so this is all a fund states; BlackRock's
  own bitcoin is IBIT, whose daily flows are the ETF flows tab. Crypto moves keep up to 40 rows past
  each fund's top 25. Sectors gained **Quantum** (pure plays by name — a bare /quantum/ would take
  QuantumScape, Quantum Corp and Quantum-Si) and a longer Robotics list.
- **Strategy is its weekly 8-K**, not a 13F: each "BTC Update" states total holdings as of a date;
  the row is the **difference between consecutive weeks** (the week's own table figure when it
  agrees within 1%), so a sale shows whatever the wording. 852,500 BTC on 2026-11-29. Valued at
  Yahoo's `BTC-USD`, read hourly.
- **Clock**: the InsidersDO already makes ~34 of the 50 subrequests a tick allows, so a tick reads
  *either* the treasury (submissions every 3 h, three 8-Ks a tick) *or* one fund (each every 12 h,
  two books when a new accession appears). BlackRock's information table is 23 MB, read as a stream
  (~350 ms in a Durable Object). Each manager is its own storage key (`fund:<cik>`). Status:
  `/api/tokens?source=insiders` → `insiders.funds` / `insiders.treasury`. **Verified against live SEC
  data from a cloud machine, not yet from the Worker.**

### Famous names, the SEC's live list and the delay (2026-12-23)

Asked as "find and add more insiders, important people, what stocks or crypto they buy, and if we see it
live or its delay". `src/wire.mjs` (`Wire`, in the InsidersDO), `VIPS` / `lagsOf()` in insiders.mjs, more
`MANAGERS` / `TREASURIES` in bigmoney.mjs. `scripts/wire.test.mjs`.

- **Every US-listed company, not 92.** EDGAR lists filings as it accepts them: Form 4, Form 144 (a sale
  *planned*, filed the day of it) and new Schedule 13Ds. 588 Form 4s a day, most of them noise, so there are
  floors: buys from $250K, sales from $5M, notices from $5M, stakes from $25M — and far lower for a followed
  company or a known name. At half of those the list was names nobody knows. The daily index fills what a
  restart missed.
- **Famous leads the tab** (`VIPS`, ~90 people; `FUND_FACE` for who runs a fund). Matched on the filing's
  name plus chamber or ticker, because a surname is not a person: Gregory Baszucki is not David. A search
  looks through everyone.
- **The delay is measured, and on every row**: a dot (green ≤4 days, amber ≤14, red after) and "2 days
  later"; the strip above the table gives each source's own median from its own rows, never a constant.
  Read 2026-12-23: planned sales same day, coin companies 1, company insiders 2, Congress 26, funds 47,
  White House 86. **Only El Salvador is live** (its published wallets, every ten minutes); it reads "Added",
  not bought, because the IMF disputes that they are purchases.
- **One report, 200 rows and one say** (2026-12-30, `perReport()`, `lagsOf()`): on 22 December a member filed 2,900 trades going back
  to 2019 in a single report. It took nearly all of the 3,000 Congress rows kept, so everybody else's vanished, and it made the
  delay read "580 days". A report keeps its newest 200 (40 in the main feed) and its rows say it was cut; the delay is the middle
  *report*: 23 days.
- **A notice and a stake are not trades**: `kind: 'notice'` leaves once that person's sale is filed, neither
  counts in Portfolios, a stake wears no colour.
- **Coin companies state holdings, so a row is a difference between two filings**, staking included.
  Prose can state *part* of a holding (DeFi Development's 487,000 of 2.6M SOL), so a figure 2× off the
  median is dropped; without that the page printed a purchase of two million SOL. **An empty 13F is a
  placeholder** (Norway, Q3 2026: one line reading NA), not a fund that sold $65B of Nvidia.
- **Not used: "famous" crypto wallets.** A name on an address proves nothing about who holds it.
- **The alarm alternates two halves every 90 s** (the wire; everything else), so each gets its own fifty
  requests and still runs every three minutes. The main feed carries each fund's biggest moves; picking a
  fund fetches the rest (`/api/insiders/person?key=funds:<name>`, a key the route used to refuse).

## ETF flows (2026-12-03)

`src/etfflows.mjs`, source `etf`, the **ETF flows** tab (after Insiders) — a table, like Farside's
and CoinGlass's, asked for with links to both. Daily net flow into the US spot Bitcoin, Ether, Solana,
XRP… ETFs, per fund and in total: the day's figure and its run, 7 / 30 days, net assets, since launch,
a bar per session, the funds (share, premium) and the day-by-day grid in US$ millions.
`?source=etf&asset=eth`.

- **Bitcoin needs no key** (asked the same day: "do we need an API? find one or scrape and merge").
  The Commoner Bitcoin ETF Tracker by TFTC publishes every session since launch, fund by fund, as an
  open JSON file under **CC BY 4.0** (`OPEN_URL`, `tftc.io/bitcoin-etf-flows/data.json`, ~210 KB,
  keyless). Its history is Farside's to mid-July 2026 and SoSoValue's after, so it is the figure the
  trackers quote; since-launch reads $50.70B, TFTC's own figure to the cent. The cron reads it every
  two hours (`readOpen`, an isolate memo so a file with nothing new is not re-read or re-written) and
  keeps the last 30 sessions with running totals (`shapeOpen`, ~3 ms cold). **CC BY needs a credit**:
  the view carries `credit`, printed linked in the tab's own footnote — the tab's fine print, not the
  map's UI (the same place Energy-Charts' credit sits on the Compute map). No per-fund net assets or
  premium in it, so those columns and the Traded tile are left out when nothing fills them.
- **Where the rest comes from, and why.** Farside answers servers 403 with a Cloudflare challenge
  (respected, never worked around), so do SoSoValue's dashboard endpoints and ARK's and Grayscale's
  sites; issuer sites one by one are challenges, 400s and HTML (`docs/sources.md`); CoinGlass's API is
  paid; Nasdaq's ETF market caps are rounded and missing for some funds, useless for a flow that is
  often under 0.1% of assets. There is no open Ether file. **SoSoValue's official API**
  (`openapi.sosovalue.com/openapi/v1`, header `x-soso-api-key`) answers the Worker and needs a key:
  the operator applies at sosovalue.com/developer/dashboard and sets **`SOSO_API_KEY`** (secret).
  100,000 requests a month, 20 a minute. Its docs carry no terms page; re-read them when the key is
  granted.
- **The tab is always on**; the key adds Ether, Solana, XRP… and, for Bitcoin, wins on any day both
  have (it adds per-fund net assets and the premium) while the open file fills the rest (`withOpen`).
- **Read by the cron, never by a visitor**: `etfTick()` in the scheduled handler, `PER_TICK` (6)
  reads a tick, most overdue first, Bitcoin then Ether first on a cold start — fund lists daily,
  each asset's totals hourly, each fund's month every three hours (~20,000 a month). There is no
  public sweep route, so nobody can spend the key's quota. A refused key or the minute's limit stops
  the tick. The state is one value, `etf`, in the StoreDO (in `OBJECT_KEYS`), written only by a tick
  that read something.
- **T+1**: a fund's newest row is the session still settling (flows null, turnover filled) and is
  skipped, never read as zero. A fund missing from a day is a dash. A day's total is SoSoValue's
  aggregate; without one, the sum of the funds that reported, starred as partial. A measured zero is
  printed `$0`. The tab shows ~23 sessions: the API serves the last month only, so there is no
  all-time chart until history is kept.
- `scripts/etfflows.test.mjs` drives both against fakes. The open file was read from a cloud
  machine, **not yet from the Worker** — `etf.lastError` says if Cloudflare's egress is refused.
  SoSoValue is **not yet probed with a real key**
  — the response shapes are from SoSoValue's docs (`/etfs`, `/etfs/summary-history`,
  `/etfs/<ticker>/history`); `/api/tokens?source=etf` → `etf.lastError` names a mismatch.

## Perps (2026-12-06)

`src/perps.mjs`, source `perps`, the **All perps** tab: Hyperliquid's
perpetual futures as bubbles, with a **Funding** tab beside it (`S.mode='funding'`, same feed,
`PERP_MODES`). Asked for as "Hyperliquid and perps is interesting, liquidations maps etc".
`?source=perps|hyperliquid|funding|futures`, `&view=funding`. `scripts/perps.test.mjs`.

- **Two keyless reads a build**: `POST api.hyperliquid.xyz/info` `{type:"metaAndAssetCtxs"}` (the
  crypto perps) and the same with `dex:"xyz"` (XYZ's perps on stocks, indices, commodities:
  `xyz:NVDA`, `xyz:SP500`, `xyz:GOLD`, Anthropic pre-IPO as `xyz:ANT`). Weight 20 each of the 1,200 a
  minute Hyperliquid allows an IP. The stock market failing leaves the crypto one; the crypto one
  failing fails the build. Hyperliquid's docs restrict only the rate; its terms page renders only
  in a browser and was not read.
- **Size is open interest in dollars** (contracts × mark), carried in `mcap`, so `history: false`.
  Colour is the mark against `prevDayPx` — the **only** window; every other is null, and the tab is
  pinned to 24H (`fixTf`) with the timeframe and size pills hidden. Measured on the first read:
  $9.9B open across 160 markets, $3.9B of it on XYZ.
- **Funding is hourly** (Hyperliquid settles every hour). The card and table also print it held a
  year (× 8,760), labelled as that and "not a forecast"; positive = longs pay shorts. Premium is mark
  against oracle, in percent. `kPEPE`-style tickers are priced per thousand (`perp.kilo`, "/1K").
- Logos: CoinCap for crypto (as the Crypto tab; ~27 newer coins draw a letter), FMP for XYZ
  companies, none for indices, commodities and Asian or unlisted names (`NOT_STOCK`) — a request
  known to fail is an invocation spent. Card button **Trade** → `app.hyperliquid.xyz/trade/<name>`;
  no share card (a ticker card would print a perp's move under a coin's name).
- A Hyperliquid referral code on Trade (`app.hyperliquid.xyz/join/<code>`) is still open, the
  operator's to create.

### The liquidation map (2026-12-06)

`src/liqmap.mjs` (`LiqBook`, `liqView`), the `LiqDO` (`env.LIQ`, migration `v12-liq`),
`/api/perps/liq?coin=BTC`, its own **Liquidations** tab in Perps (`S.mode='liqmap'`,
`renderLiqMap`, state in `LQ`; it reads the Perps feed but lights its own tab — it was a third view
under the Perps sub-bar for a day, and "why is it hidden there" was the verdict),
`?source=liquidations&coin=ETH` (`source=perps&view=liquidations` still lands on it).
`scripts/liqmap.test.mjs`. Asked as "liquidation maps is great", then "make great UI — maybe BTC
only? what else and why?".

- **Read, not modelled.** CoinGlass-style heatmaps guess leverage from open interest. Hyperliquid
  publishes every account's positions with the liquidation price it computed itself
  (`clearinghouseState`, weight 2), so this map adds up real positions and **states its coverage
  as a share of open interest** on every coin chip and tile. The part of the market not read is not
  drawn, never extrapolated.
- **Which accounts** (`pickAccounts`), measured: the leaderboard (`stats-data.hyperliquid.xyz/
  Mainnet/leaderboard`, 39 MB pretty-printed, 47,584 rows) is scanned as a stream with one regex
  (`rowScanner`, whitespace-tolerant — the compact pattern matched 0 rows; ~60 ms, never parsed,
  never held whole). The 800 largest accounts that traded this week hold ~25% of BTC's open
  interest but run low effective leverage — most of their liquidations sit 25%+ away and none
  within 5%. The 400 busiest by week volume (over $1,000) add ~2% of open interest and most of
  what sits near the price. 1,200 together: **BTC 28%, ETH 29%, HYPE 22%, SOL 22%**.
- **BTC is the default, the rest is free**: one account read lists every coin it holds, so a coin
  gets a chip when the read covers ≥8% of its open interest and ≥$2M (`MIN_COVER`,
  `MIN_COVERED_USD`), at most eight, BTC first. Crypto perps only; XYZ positions need a second
  read per account.
- **Clock**: the leaderboard once a day (that tick reads nothing else), otherwise the market plus
  40 accounts (ten at a time; a 429 stops the tick) — a full pass is 30 ticks. Every 90 s while
  someone viewed in the last three hours, every 10 minutes otherwise; a view pulls an idle alarm in.
  A read older than three hours is not counted. One storage key (`liq`, ~270 KB) per tick. The cron
  ticks it with the other watchers; `/api/health/do` → `liq`, `busy.objects.liq`.
- **The view** (`liqView`, computed in the object on request, 30 s isolate cache): quarter-percent
  bins over ±50% of the mark; a long's liquidation below the price and a short's above — one read
  before the price passed it is drawn at the price ("due now"), never on the wrong side. Positions
  with no liquidation price (margined so no price takes them out) are counted, shown apart, never
  drawn. Ladder `steps` at 1/2/5/10/20/50%: what a fall takes out of longs and a rise of shorts.
  The 40 largest positions in range, with distance, leverage and account (explorer link).
- **The page**: coin chips with coverage, tiles (mark, longs/shorts read with coverage, no
  liquidation price, beyond ±50%), an SVG bar chart (red longs below, green shorts above, the
  running total from today's price as a line on its own scale, the mark dashed gold) with ±10 /
  ±25 / ±50% zoom (bins merged to 0.25 / 0.5 / 1%), a hover/tap tooltip per bin, the ladder, the
  positions table (Largest / Closest). Redrawn only when the coin, zoom, sort or data changes
  (`box.dataset.lk`), so the 15 s refresh never eats a tooltip. Fetched at most once a minute.
- A cross-margin liquidation price assumes the account's other positions stay put; the footnote
  says a market-wide move brings it closer. Addresses are Hyperliquid's own public accounts.
- Found on the way: the packs table's `data-psort` handler caught every `data-psort` click first,
  so the funding table's sort chips did nothing. It is scoped to `packs` now.

## Calendar (2026-12-06)

`src/calendar.mjs`, source `calendar`, the **Calendar** tab (a table; views Market movers · All US
releases · Earnings · FOMC, `S.calView`). Asked for as "FOMC, market calendars". `?source=calendar|
fomc|fed|macro|earnings`. `scripts/calendar.test.mjs`.

- **FOMC** from the Fed's own page (`fomccalendars.htm`, parsed by `parseFomc`: `Apr/May 30-1` ends
  in May, `*` = projections, a one-day notation vote is not a meeting). Decision at 2:00 pm New York
  on the second day. The next decision heads every view with a countdown and Nasdaq's consensus and
  previous rate when its row is in range. **The traders' odds** beside it are
  our own arithmetic on futures (`src/odds.mjs`, see Charts); CME FedWatch is licensed, and Kalshi's and Polymarket's terms
  forbid redistributing their market data (checked 2026-12-06 and 12-30).
- **Releases** from `api.nasdaq.com/api/calendar/economicevents?date=` (~60 rows a day, 20
  countries, times in US Eastern). **It files each day's events under the next day's date** —
  `date=2026-12-10` held the FOMC statement of Wed 9 Dec, `date=2025-11-20` the Wednesday MBA
  index, every Tuesday release sat under a Wednesday. The earnings calendar is not shifted (NVDA
  under 2025-11-19, the day it reported). `measureShift()` re-measures it on every build from MBA
  Mortgage Applications (Wednesdays only) and assumes one day otherwise. Kept: nine economies;
  outside the US only what `importance()` flags (central banks 3, CPI/jobs/GDP/retail 2). Some
  releases are two rows (month and year) Nasdaq names identically — the footnote says so.
- **Earnings** from `api.nasdaq.com/api/calendar/earnings?date=`, weekdays only, companies of $5B+
  (`EARN_MIN_CAP`); $100B+ names ride on the day's header in Market movers.
- **ET without a library**: `usDst()` is the US rule (2:00 on the second Sunday of March to 2:00 on
  the first Sunday of November), `etToUtc()` turns "14:00" on a day into epoch ms, the page prints
  the visitor's own time. "24H" rows have no time. A release not out yet is `a: null` ("awaiting"
  once its time has passed), never a number.
- Each read is remembered on its own clock in the module (Fed 12 h, today's releases 10 min, later
  days 2 h, earnings 3 h; a failed read serves the last answer up to a day). Measured: a cold build
  ~0.6 s, 8 + 5 + 1 requests in groups of four. A build that reads nothing throws, so the snapshot
  keeps its last copy; partial failures are counted in `calendar.errors`. The header strip reads
  Next Fed decision · Market movers ahead · Next up. Day headers' colspan follows the viewport — a
  `display:none` column still counts in a colspan, which squeezed the phone table to 210 px.

## Charts: what happened on the days it moved (2026-12-30)

`src/why.mjs`, `src/whyevents.mjs`, `src/whyauto.mjs` (generated by `scripts/why-auto.mjs --write`), `public/charts.js`,
`public/js/whycalc.mjs` (the arithmetic, shared by page and server), `/api/charts`, `/why/<asset>` (pages.mjs), tab `charts`
(first in Research). Asked for as "charts of stocks or crypto with time and announcements, events, decisions there, so we
know why it goes up or down". `?source=charts&asset=nvda&e=<event id or day>`. `scripts/why.test.mjs`.

- **Ten, not more**: Bitcoin, Ether, Solana, S&P 500, Nvidia, Anthropic, gold, oil, the dollar, the US 10-year rate — what the
  world's money answers to. An asset is worth adding only if somebody keeps its events.
- **It never says why.** Headline, day, the move that day and a week later, and what the other nine did; a big day with nothing
  found says "No event on record". A row of `EVENTS` says what happened (the test refuses "caused", "due to", "triggered"), was
  looked up first and links the page. A search answer is not a source: one line about 17 December rested on one, reports named no
  single cause, and it was rewritten.
- **What adds itself**: Fed decisions, US CPI, US jobs, Nvidia's and Anthropic's results (`liveEvents()`, two hours, each
  publisher allowed to fail alone). **World news does not**: console → Map → *Charts: add what happened* (store key
  `chartevents`), which also lists recent big days with nothing on them (`gaps()`). Re-run `why-auto.mjs` now and then so the
  live read has less to add; a new hand-written row needs its Chinese in `zh-dict.py` (the test says which).
- **A day answers news from its own session**: `pm: 1` is news after New York's close and counts on the next bar; weekend news
  counts on Monday, coins trade every day. Claim `pm` only when the hour is known. A bar's day is its UTC date.
- **Futures jump when the contract changes** (`rolls()`): on 20 May 2026 Yahoo's oil line fell 8.8% and oil 5.7%. Those days carry
  Brent's move (oil) or the GLD fund's (gold) in `fix`, and the tooltip says so. The 10-year rate moves in points, not percent.
- **Cost**: one Yahoo request per data centre every two minutes while somebody looks, kept in the edge cache (`edgeNotes`, `ctx.notes`)
  with the last good copy behind it; no KV write, no Durable Object, and the page's 15 s feed poll does not run on this tab
  (`refresh()` returns early), only its own read every five minutes.
- **The view** (`ownView()`: over the stage, bubbles at rest): the line is neutral ink; colour is only which way a day went. Pins are
  placed biggest first and never overlap; at a year a routine release is a pin only when the day was a real move, else a dot. On
  a computer the event sits beside the chart and stays there; on a phone it is under it. Bitcoin's, Nvidia's… cards carry
  **What moved it** (`WHY_IDS`).

### What traders expect of the Fed (2026-12-30)

Asked as "polymarket and prediction on important events, so we can see stats and probability". `src/odds.mjs`, in `/api/charts` →
`odds`, a box on the Charts tab (`?source=odds`), a line and a column in the Calendar, `/fed-odds`, a button on the Prediction
tab. `scripts/odds.test.mjs`.

- **No Polymarket, no Kalshi**: neither lets another site republish its prices, and both are on Poland's register of illegal
  gambling sites — a price, a link or a widget of theirs is a legal question for the operator, not a design one. Politics, wars
  and elections have no other market worth quoting, so they are not here. Revisit only with written permission *and* a lawyer's yes.
- **The odds come from rate futures**, which are deep: `fedPath()` turns each month's average into the rate before and after
  every meeting (a month with no meeting settles the one before it, neighbours are solved from the later one back), `steps()` the
  difference into quarter points. Checked against a second market the same day: 87% and 88%.
- **Yahoo leaves a day out when the close did not change**; its chart endpoint shows the same price on those days. Missing days
  carry the price before, two weeks at most.
- **Hyperliquid's Fed market is the second opinion**, only when its two sides are within four points. Its volume ($1M a day) is
  not its size: about 10,000 contracts were open. Its price markets had empty sides, so a "50%" there is nobody's opinion.
- Unknown is no box, never 0%; over 99% and under 1% are said that way. It goes away when the meeting starts.

## Research: six views of public records (2026-12-31)

`src/desk.mjs` (the `DeskDO`, `env.DESK`), `public/research.js`, `/api/research?view=`, six tabs drawn by one file (`RS_VIEW` in index.html).
Asked for as six answers to a list: *what big funds bet on, what the best traders hold, big tech ("what they do, buy, invest,
acquire"), oil and energy, "y combinator, startups, whats new, trends", "big reports about the future, markets, industries"*. He said
no to Telegram alerts and to a Today page. For its first day it was one tab with six tiles, a second menu under the first; now Big funds
and Perp traders stand in Smart money, the rest in the Research group. `?source=research&view=energy` still works, as do `cot`, `best-traders`,
`bigtech`, `hormuz`, `yc`, `forecasts`. `scripts/research.test.mjs`.

| view | read with | what it must not say |
|---|---|---|
| Big funds | `fundbets.mjs`, CFTC's weekly report (its own dates: around holidays not a Tuesday), 15 markets, a rank in 3 years of weeks | in bitcoin, ether, stocks and bonds part of a fund's short is the other half of a trade (`hedge`): the headline never uses those |
| Best traders | `liqmap.mjs` `pickBest`, `bestView`: the month's 100 best on Hyperliquid, up overall, no market makers | counted by trader, not by dollar: one $300M bet is one vote |
| Big tech | `bigtech.mjs`: seven companies' accounts (SEC XBRL), `DEALS` typed by hand with a source each | "purchases of property and equipment" is all of it, not only AI: none of them says |
| Energy | `energydesk.mjs`: futures, US gas in storage, tankers through seven straits | World Monitor's status colour rests on an editorial baseline: only its ratio to a year ago is shown |
| Startups | `startups.mjs`: SEC Form D, S-1, Launch HN, Hugging Face | what had been sold when they filed, never a valuation or an investor |
| Reports | `reports.mjs`: `REPORTS`, `CALLS` typed by hand, new papers by RSS | titles we did not check say so |

- **How it reads** (asked the same day: "easy to read, clean, clear, distances, sizes, proportions, less text, more intuitive"): one
  sentence says what the view found, one short line says what it is, a picture carries the rest; a long list shows its first rows and
  *Show all*; how it is measured is one fold at the end (`foot`). Sizes 24 / 16 / 14 / 13, gaps 8 / 12 / 16 / 24, nothing in between.
  A figure stands once: a table that repeated the words beside each dot, and a list that repeated the map, were taken out. Build the
  next view the same way.
- **He believes big reports are accurate. They are not about prices**, so the view opens with the score: for the end of 2026 banks said
  Bitcoin $143,000–150,000 (about $51,000), the EIA said oil $55 (it averaged $96). `scoreboard()` settles a year from its last close;
  a rate typed by hand stops being "now" at the next meeting (`nowTo`). **Each December: type next year's forecasts into `CALLS`**, each
  number linking where it was read, and a new report when its figures could be read somewhere.
- **A cumulative figure is not a quarter**: companies file the year so far, so `quartersOf()` takes differences. Companies end their
  quarters in different months; the total says "in the last 12 months".
- **Form D is mostly not startups.** Funds, property, mergers paid in shares, and one clinic or one building set up as an LLC (they file
  as Manufacturing or Other) are left out; what is left is about ten companies a day over $1M. The first month takes a few hours to read.
- **YC's own directory is not read**: its terms forbid robots and commercial use. Launch HN posts are public.
- **The clock**: a run asks for at most 46 things (`BUDGET`), every 10 minutes, or 2 while filings are waiting: ~450 object requests a day.
  A view is kept in the edge cache (`FRESH_S`) with the last good copy behind it. `/api/health/do` → `desk.jobs` has each one's last error.
- `/api/insiders/person?key=funds:Nvidia` gives the stocks Nvidia, Alphabet and Amazon hold; the others do not file.
- Leaving Charts or a Research view takes its own words off the address; `tabUrl()` writes the next tab's.

## Compute

`src/compute.mjs`, source `compute`, the Compute tab (chip icon, after Insiders). Asked for on
2026-10-07 as "compute power is now available to trade — what can we do in pumpbubble". CME had
announced the first regulated compute futures for 5 October (`GPU1` H100 and `GPU2` B200 rental-index
futures, 730 GPU-hours a contract, settled on Silicon Data's index); a later report says the CFTC
extended its review to 9 November or later, and no first trade was confirmed — never say they trade. Measured that day: the GPU-hour
contracts themselves barely trade (Kalshi's GPU markets showed no volume, Hyperliquid's `xyz:H100`
perp no open interest), while the trades around them do (trade.xyz's AI, memory and chip perps
~$789M a day). So the tab shows both: **what a GPU hour costs**, as a strip above the map, and **who
sells compute**, as bubbles.

**Where a GPU price may come from was decided by terms, not by what answers.** All of these answered
a keyless request on 2026-10-07; most may not be used:

| source | why not |
|---|---|
| Vast.ai's marketplace | its terms forbid its prices as an input to "any index, benchmark, pricing index, price-comparison database" — this board |
| RunPod's GraphQL | its terms forbid access "through automated or non-human means" |
| Ornn's index (OCPI, the one ICE's futures will use) | free and keyless, and its terms forbid displaying even the free tier publicly without a signed agreement — **worth asking for**: the benchmark on a free map is marketing for them |
| gpurentalprices.com, FastGPU, gpu.ai (open datasets over 12–22 clouds) | CC BY 4.0: usable with a visible credit, which the operator does not want on the main UI |
| Silicon Data, CME settlements | sold / licensed market data |

So the strip reads **Akash**, the decentralized compute market: its prices are its providers' own
bids on a public chain, weighted by GPUs on offer, served keyless by its open-source console
(`console-api.akash.network/v1/gpu-prices`), no reuse restriction found. Akash's H100 read $2.72 the
day it was built, beside Ornn's $2.79 — an open market's price, which suits a crypto map anyway: the
networks' tokens are the bubbles under it. Models Akash prices that day: H100, A100, RTX PRO 6000,
RTX 5090, RTX 4090; B200, B300 and H200 appear by themselves when someone offers them priced
(`GPUS`). **Probed from a laptop only** — `compute.errors` on `/api/tokens?source=compute` is where
Cloudflare's egress shows.

- **These are posted rates, not trades, and they barely move.** Checked 2026-10-07: every Akash
  price was identical to the cent across ~21 hours; only the GPUs-free counts changed. The endpoint
  is a CDN-cached summary (5 minutes) of what providers ask, and Akash's own proposal for real-time
  pricing (AEP-35) is a draft. So the strip says "posted rates, not trades" and never "live". A
  daily, transaction-based number exists — Ornn's OCPI — and needs their agreement to show.
- Two listings of one card (the PRO 6000's server and workstation editions) are **weighted by GPU
  count**; taking the lower price put one listing with nothing free ($1.44) in front of twenty-five
  GPUs at $2.02.
- **The big number is the market's weighted price, "from" its cheapest bid — and "from" only while
  a GPU is actually free.** `boardRow` takes any number of markets and shows the middle typical
  price, so a second market (a licensed index, another network) slots in without a new shape.
- **A day's and a week's move come from our own hourly history** (KV `gpu:hist`, one point an hour,
  eight days kept, one write an hour) and are **null until a point that old exists**, like the
  casinos. The tooltip names the market and how many GPUs are free; the page itself carries no
  source text.
- The board is read in the route on its own clock (`gpuBoardCached`: ten minutes, a minute after a
  failed read, four seconds of waiting at most, then the last good board or none; `waitUntil`
  carries the read past the response). A board with no price never replaces one with prices.

**The bubbles** are 17 compute tokens and 38 companies, in five groups the sub-bar filters (All,
Chips, Memory, Servers & networks, Clouds & data centers, Tokens; `?grp=memory` deep-links one):

- **Tokens by CoinPaprika id, never by ticker** (`COMPUTE_TOKENS`): "GPU" is two coins and "IO" is a
  word. Bittensor, Internet Computer, Render, Theta, Akash, Aethir, AIOZ, Golem, USD.AI's CHIP,
  Livepeer, io.net, 0G, Phala, Nosana, iExec, Flux, GAIB. Logos from CoinGecko's image host — CoinCap's
  set (the Crypto tab's) lacks six of them.
- **Companies by what they sell** (`COMPUTE_STOCKS`): chips (NVDA, TSM, AVGO, AMD, ASML, ARM, INTC,
  MRVL, AMAT, LRCX, KLAC, ALAB, CRDO), memory (MU, SNDK, WDC, STX), servers and networks (DELL, ANET,
  SMCI, HPE, VRT, CLS, LITE, COHR, CIEN), clouds and data centers (ORCL, CRWV, NBIS, EQIX, DLR, IREN,
  HUT, GLXY, CIFR, WULF, APLD, CORZ). Microsoft, Alphabet, Amazon and Meta are left out on purpose —
  they would make it the big-tech map. SK Hynix and Samsung are not on Nasdaq's screener.
- **ARM is admitted by name** (`ADS_OK`): the screener's own rule drops depositary lines because one
  can quote the parent's cap against a fraction of a share; ARM's ADS is one ordinary share.
- **One parse, two tabs** (`memo` in sources.mjs): the CoinPaprika and Nasdaq lists are parsed once
  and shared for two minutes by Crypto/Stocks and Compute — a 2 MB response parsed twice is twice the
  CPU on a plan that gives a request ten milliseconds. Callers get copies, because a build writes
  into its tokens. A side that comes back empty fails the build (`computeAssets`), so the snapshot
  keeps the last whole map rather than drawing chips with no tokens.
- `history: false`: these rows add no second set of samples for coins and stocks other tabs track.
- **Long windows by kind**: companies take the stock windows, coins the crypto windows, matched by id
  prefix (keyed by symbol, a coin and a company sharing a ticker would trade numbers). The cron's two
  window jobs now include the Compute symbols; the crypto one takes their CoinGecko ids from
  `computeCgIds` (most sit outside the top 250 and so outside cgmap), and `refreshWindows` re-reads
  inside the day when it is asked about an id it has not tried (`tried`).
- The tab opens on 24H (`fixTf`): companies carry 24H, 1M and 1Y, coins those and 1H and 1W.
  `?source=compute|gpu|gpus`. Share top 10 works on it (`BOARD_SRC`).

**Buy on the compute tokens** (2026-10-08): RENDER, IO and NOS carry their Solana mint, ATH, AIOZ,
GLM, LPT, PHA and RLC their Ethereum contract (`mint` / `eth` in `COMPUTE_TOKENS`, read off
CoinGecko's platform listing, each quoted with a route through Jupiter or Relay before it was
added), so the card's Buy opens our swap with our fee. `chartUrl()` checks the `cg:` id before the
mint, or RENDER's Chart would have opened a pump.fun page for a coin that is not one. Tokens on
chains of their own (TAO, ICP, THETA, AKT, FLUX) have no Buy; CHIP, 0G and GAIB wait until their
pools are checked.

**The open feed** (`/api/compute/gpus`, `gpuFeed()`): the strip as free JSON, `?history=1` for the
hourly points, CORS open, `cache-control` five minutes, 60 requests a minute per caller, read from the
same `gpuBoardCached` the map uses so a caller costs no upstream call. It exists so the Akash grant
application (`docs/grants/akash.md`) can point at a live product.

**The World map** (2026-10-18, in Compute from 2026-10-19, a tab in Research since 2026-12-31 with a button left in Compute's
sub-bar: it shows power, mining and minerals as much as compute; `S.mode='worldmap'`, `?source=map`, `?source=compute&view=map`); `/compute-map`, the page it was for one
day, redirects there — asked as "I don't want a new page, I want it in the Compute tab". The map is
`public/compute-map.js`, loaded the first time it is opened, drawing into `#cmView` over the stage
while the canvas and the bubble physics rest (`mapOn()`, like the tables). Data from
`/api/compute/map` (`src/computemap.mjs`), outlines from `/world-110m.json`.

- **No library**: Equal Earth projection by its formula, one canvas, zoom by wheel, pinch,
  double-click and +/−, drag to pan, presets that fly (World, N. America, Europe, Asia). Country
  paths are built once per resize in base coordinates and drawn under a zoom transform; dots are
  drawn in screen space. Prices print on countries once they are big enough on screen.
- **Power is US dollars per kWh, by ISO code** (GB, GR — Eurostat's UK and EL are converted).
  Industrial where published openly (Eurostat for Europe, each semester at its own average ECB rate;
  EIA by US state), **wholesale** day-ahead for seven more markets (JP, KR, IN, AU, BR, SG, CH) —
  drawn striped, labelled wholesale everywhere, and **never ranked with industrial prices** (Brazil's
  wholesale $0.031 topped the first list for being incomplete, not cheap). Grey is "no open data":
  the only global industrial set is the IEA's, and it is sold. `docs/sources.md` has every source.
- **The grid**: carbon intensity and low-carbon share for 213 countries (Ember via OWID).
- **The panel** (right on a desktop, a sheet from the bottom on a phone): cheapest industrial power
  with an H100-hour of it, the cheapest GPU-hour on Akash plus its power, the megaprojects, and one
  small sources line. A country, dot or row opens a card: price and kind, an H100-hour, a 100 MW
  campus-year, the grid, and the compute there. A GPU row lights only the providers offering it.
- Akash's provider list is 3.8 MB, so the **ComputeDO** reads it (on request, at most every 30
  minutes, a failed read paused two minutes); a Worker request could not parse it in 10 ms.
- **Colour by: Power price · GPU profit · Mining profit** (2026-10-19, asked as "what value can we
  give — help others earn"). GPU profit: one GPU rented on Akash at its typical posted price × the
  network's measured utilization for that model (`/v1/gpu-breakdown`, the newest day's rows summed)
  × (1 − Akash's 2% USDC take rate, governance proposal 267), less its power ×1.3 — a month is 730
  hours. Mining profit: Bitmain's published TH/s and J/TH for the S21, S21 Pro and S21 XP at today's
  hashprice (the last 144 blocks' reward, subsidy and fees, at mempool.space's price over its
  network hashrate), less TH × J/TH × 24 h of power. Countries colour by margin; the panel has a
  model picker, "your power $/kWh" (re-renders only its own result, so typing is never cut), the
  best ten places, and what is left out (hardware, hosting, pool fees, taxes). The honest finding
  it prints: for a GPU, power is a few percent of what it earns — rent and utilization decide; for a
  miner, power decides everything (an S21 breaks even at ~$0.087/kWh on 2026-10-19).
  Utilization and the hashprice are read by the ComputeDO beside the providers (`readMarket`), each
  allowed to fail alone.
- **Published tariffs** (`scripts/tariffs.mjs` → `src/tariffs.mjs`): a third kind of price, between
  statistics and wholesale — China (30 provinces' ≥220 kV large-industry energy charge, May 2025,
  the country coloured by their median, provinces listed on its card), South Korea (KEPCO's
  industrial average from its SEC filing, replacing the wholesale price), Canada (Québec, Hydro-
  Québec Rate L average), Ethiopia (the miners' tariff from Dec 2025), Paraguay (ANDE 220 kV at full
  load). Each row carries what it is and its source, shown on the card. Japan, Taiwan, Saudi Arabia,
  Malaysia, Kazakhstan and Iceland were looked for and left out — no current figure could be
  confirmed.
- **Power prices refresh themselves** (2026-11-19, `src/powerlive.mjs`, the `PowerKeeper` in the
  ComputeDO). Until then every price was a file baked on 2026-10-19 that nobody re-ran — EIA had
  already published August while the map said July. Industrial prices (Eurostat, EIA, ECB — the
  same parsers `scripts/power-prices.mjs` now imports) are re-read twice a day, a failure retried
  after an hour, and replace the baked file only when as complete (`usable`). **Europe's day-ahead
  wholesale** comes from Energy-Charts (CC BY 4.0, in the sources line): 36 zones, five per step
  1.5 s apart, a step at most every 20 minutes, each zone every 20 hours — the API answers 429 to a
  burst of ~25. The figure is the zone's last seven days, not one day (Spain €34/MWh beside
  Germany €225 on the same day). It is the striped price where a country has no industrial figure
  (Switzerland's 2023–24 average became this week's; Montenegro is new), and a second line —
  "Wholesale day-ahead", with the zones' range for Norway, Sweden, Italy, Denmark — on every other
  European card (`whlLive`). `mapPayload` → `power` says when each last read and what failed.
  From Cloudflare's egress Energy-Charts allowed **3 zones before a 429** (its limit is per IP and the
  IP is shared), so a full pass takes a few hours; the cron nudges the object (`/power`, which never
  reads Akash's list) so steps run when nobody has the map open.
  `scripts/powerlive.test.mjs`.
- **The UK is industrial again** (2026-11-19, `src/ukpower.mjs`, `scripts/uk-power.mjs`): Eurostat no
  longer covers it, DESNZ publishes the same band (Very Large, 70–150 GWh/yr) quarterly. Including
  the Climate Change Levy, because Eurostat's figure keeps non-recoverable levies. $0.305/kWh for
  Q2 2026 — the dearest big market on the map. The workbook's address changes each release, so it is
  downloaded by hand and passed in; the script reads the .xlsx with `node:zlib`, no dependency.
  `withUk()` adds it to whichever industrial set is in use, live or baked, unless the set has GB.
- **Minerals** (2026-11-19, asked as "a map of rare earths… value around rare earth, AI, scarcity,
  for analysis and investors"): the map's fourth colour mode. 18 minerals in five groups (magnets &
  robots, batteries, chips & AI data centers, defense, stores of value), each country coloured by
  its share of world output in 2025 or of reserves (violet → gold, log scale; "none" and "no figure"
  drawn differently). The panel: output and its change, the top producer, US import reliance, top
  ten, **"in the ground, not yet mined"** (Brazil 25% of rare-earth reserves, under 1% of output),
  the export controls that name the mineral, the marked sites, and every mineral ranked by how
  concentrated it is (gallium 99% China, silicon metal 87%, magnesium 86%, tungsten 79%). A
  country's card lists its share of each, and the US card what it imports. Data:
  `scripts/minerals.mjs` → `src/minerals.mjs` (USGS MCS 2026, public domain), served by
  `/api/compute/minerals` (cached a day, fetched only when the mode opens). Sites:
  `src/mineralsites.mjs`, sixteen, each with operator and source. `?source=minerals`,
  `rare-earths` (and `&mineral=ga`) open the layer. Traps found building it: USGS writes one file
  in Windows-1252 and another in UTF-8 with a BOM (`decodeUsgs` tries strict UTF-8 first — reading
  both as 1252 matched no export control at all); and a rounded world total can be smaller than its
  own rows (gallium 900 t vs 909 t), so shares divide by the larger (`base`) — China read 100%.
  "—" is zero, NA/W/words unknown, ">N" a floor. Germanium is absent: USGS withholds it by
  country. No mineral prices: the free ones do not exist (SMM, Argus, Fastmarkets are sold).
  `scripts/minerals.test.mjs`.
- **A posted GPU price below its model's floor is not a price** (`min` in `GPUS`). Akash posted the
  B300 at $0.23/h on 2026-11-19 (one listing, nothing free) and the strip printed it. Floors are
  about a fifth of what each card rents for anywhere.
- Static data is generated, never hand-edited: `scripts/world-map.mjs`, `scripts/power-prices.mjs`,
  `scripts/wholesale-prices.mjs <unzipped Zenodo folder>`, `scripts/grid-mix.mjs` (each `--write`).
  Re-run power prices when Eurostat publishes a semester. `scripts/computemap.test.mjs` pins it.

**Not built yet, and why**: the Trade button on Hyperliquid's equity perps (builder codes: up to 0.1%
a fill, the user signs, no custody). It needs the operator's builder wallet with 100 USDC on
Hyperliquid, a US block, a look at EU rules for derivatives, and — because Hyperliquid's orders are
signed with an agent key in the browser — a signing library (secp256k1, keccak), which this
project's no-dependency rule says to argue for first.

## Cards

`src/cards.mjs`, `cardsSnapshot()` in `src/api.mjs`, the `cards` source, and four views under one
tab: **Bubbles** (`cards`), **Pack value** (`packs`), **Live pulls** (`pulls`), **Big hits**
(`hits`). Asked for on 2026-10-22 ("pokemon cards map … Collector Crypt … we need mechanics to bring
money"). Collector Crypt sells graded trading cards as packs on Solana: you pay a machine's price
in USDC, get one card, and can sell it straight back. Q3 2026: $433.5M of packs, 21,876 buyers,
548 wallets at ≥ $100K making up 83%. Jupiter's storefront, which sells their packs, took 11% of
sales by value. In one 200-pull sample, 35% of packs were sold through Jupiter.

**Switched off in production: `CARDS_TAB = "off"` in wrangler.toml.** Their Terms of Service
(revised 2026-06-09) cover their APIs and license them "solely for User's personal use" unless the
company expressly authorises commercial use, and they bar automated monitoring and copying. Their
docs and their own post ("Our APIs are open…") point to a yes, but a keyless 200 is not
permission (the Vast.ai rule). The operator is asking them in writing, alongside the partner key. Off
means the feed answers `{cards:{off:true}}` with no upstream call, and the tab button stays
`hidden`. Every `/api/tokens` answer carries `cardsOn` so the page knows. `CARDS_TAB = "on"` plus a
push turns it on. **The name is not `CARDS`**: that is the share-card Durable Object's binding,
and a var of the same name fails the deploy (caught by `npm run check:config`).

Three keyless reads on `gacha.collectorcrypt.com`, together, within the feed's 20 s lifetime and
only while somebody is looking. No Durable Object:

| read | what it gives |
|---|---|
| `/api/machines` | 127 machines: price, odds per tier, the top tier's value range, stock by tier, `instantBuyback` %, and `ev` — the expected insured value of the next pack at today's stock. 33 are Collector Crypt's own (`public`); the rest are partners' (Jupiter, Solflare, Slabz…), some adopted from a public machine (`parentCode`) |
| `/api/getAllWinners?count=200` | the latest 200 pulls (~15 min): card, insured value, machine, buyer, `memo_slug` (the storefront) |
| `…&epic=true` | the latest 200 top-tier pulls (~12 h): Big hits |

- **EV is insured value, Collector Crypt's own price for the card.** Selling back pays 85–93% of
  it, so a pack at 110% EV returns ~93% if sold back at once. The board shows both, the bubble's
  colour is EV against the price, and the card says what insured value is. Never show EV alone.
- **The pulls window is per isolate, one hour** (`mergePulls`), and its length is stated wherever
  it is used ("Packs opened, 21 min"). A machine's size is the dollars of packs it sold in that
  window, floored at $1 so an unopened machine is still a bubble. A partner's adopted copy counts
  toward its parent. A partner machine with sales of its own gets a bubble. A pull from a machine
  the list does not name has no price and no multiple, never one guessed from its code.
- 55 partner machines are named with their code (`ejup_poke_300`); those read as their storefront
  ("Jupiter pack", "$300 Jupiter").
- Card photos are ~190 KB. The API also carries a resized copy on Helius's image CDN, 160 px wide at
  ~17 KB, which is what the tables load (through `/api/img`, like all art). Only the rows sent are
  signed: 100 pulls and 100 hits.
- The timeframe and size pills are hidden on this tab, since a pack has a price and an EV, not a 1H.
  The figure rides in `pc.h24`, and `fixTf` keeps the tab on 24H. There is no share card for a machine.

**The money is not built yet: selling packs ourselves.** Collector Crypt lets a partner "adopt" a
machine and add a per-pack fee. The fee is capped at 10% of the pack price and comes out of the
player's EV. Half is paid when the pack completes and half when the card is bought back. It accrues
in µUSDC to the partner wallet and a CC admin releases it by hand. This needs **their partner API
key** (the operator is asking support@collectorcrypt.com for it, 2026-10-22). Recommended fee ~2%: big
buyers chase EV, and PackSpy publishes every site's payback (CC 98%), so a 10% fee makes our packs
visibly worse than theirs. The flow, once keyed: `/api/generatePack` → wallet signs →
`/api/submitTransaction` → `/api/openPack`, reusing /swap's wallet code. The invoiced model
(we collect payment, partnerFee 0) does not fit.

## Partners

`public/partners.html` at `/partners`, linked as **Partners** from the map's toolbar (it was "Embed")
and from the other pages' navigation. Rebuilt 2026-10-08, asked for as "invite others to partner and
how": what pumpbubble is, honest numbers (~8,000 visitors a month, the operator's figure — partners
are told it is small and priced for today), six ways to work together each with *you get / we ask*
(GPU networks, launchpads and chains, wallets and apps, data providers, projects, custom builds), how
it starts, the embed builder for **every** map (`?source=` — the old builder offered only pump.fun
and the bonding feed that no longer exists), and the free and partner embed tiers. The page claims
only what is live; roadmap items stay off it until the operator approves them.

The working list behind it — who to ask first, why each would care at our size, what to offer and
ask, and first messages for the operator to send — is `docs/partners.md`. Compute comes first: Akash
(already the strip's market; a grant for an open GPU-price API), Nosana (Solana-native, prices in NOS
per second that nobody reads), io.net (prices; grant if Launch Studio runs on their GPUs), Ornn (a
display licence), trade.xyz / Hyperliquid (builder fees).

## Share cards: one look, five drawings (redrawn 2026-12-22)

Asked for as "better design for cards, like a top 3 podium and the rest a list". Every generated
picture now comes from one kit, `src/cardkit.mjs`: the lit room, the token's or person's picture as a
glass bubble, the P bubble and pumpbubble.fun in the corner, sentence-case titles, and text that is
**measured** (`measure()`, the fonts' own advance widths in `src/cardfont.mjs`), shrunk, then cut with an
ellipsis — so no line runs into the next. `scripts/podiumcard.test.mjs` measures every line of every
board, with forty-W names too.

| card | drawing | asked for as |
|---|---|---|
| traders, callers, KOLs, smart money, top movers | `podiumcard.mjs`: three on a podium, 4–10 as a list | `kind=table`, `kind=board` |
| a tab's top ten | `bubblecard.mjs`: packed bubbles, ticker and move at the foot, rank on the rim | `kind=bubbles` |
| one token | `tokencard.mjs` | `mint=` / `sym=` |
| a buy, in a Telegram group | `buycard.mjs` | the bot |

- **What a card says is decided in `cardspecs.mjs`**, plain data with no drawing in it; the tests for
  "a dash, not a zero" and for dates are there.
- **People wear gold, silver and bronze. Coins never do** (they wear green or red): on the map gold
  means somebody paid. A whale's buy card is the one other gold thing, in its own group.
- **The date is when the board was read**, and a KOL card says when the call records were read if that is
  over three days ago.
- **Two fonts**: Archivo Black for the figure and the title, Archivo SemiBold (41 KB) for the rest. Both
  must be passed to resvg as bytes; one missing draws as nothing. `scripts/card-assets.py` builds the
  second font, the widths and the mark.
- **Drawn in the `CardDO`** (`src/cardrender.mjs`), object `share`; the buy bot's is `cards`, so a link
  going round never holds up an alert. A cold Smart money or Trending link used to answer **502, "Too many
  subrequests"** (the feed and ten pictures in one 50-call request) or 503 on CPU, and X showed no picture.
  The request now sends only the spec; without the object it draws in place. A picture gets 4.5 s
  (`ART_MS`), and a card with one missing is kept a minute instead of ten. `CARD_LOOK` in api.mjs is
  the cache version: bump it when a design changes. `scripts/check.mjs` asks for two cards.
- **Not kept for long when it is not the real thing**: a Trending card drawn before pump.fun's own list had
  loaded (a cold isolate after a deploy) showed wrapped ether and tokenised Nvidia for ten minutes; now 30 s.
  And the zone's browser-cache setting rewrites `cache-control` to four hours on anything `cache.match`
  returns, so `cardResponse` puts its own back (`x-ttl`).
- **WebP is read by our own decoder** (`src/webp.mjs`, `webptables.mjs`): most coin art is WebP, resvg reads
  none (its newest alpha neither), and wsrv.nl, which converted it, counts requests per address, which
  Cloudflare shares — six pictures of ten were missing on a live card. Lossy, lossless, alpha, the first
  frame of an animation; checked bit for bit against libwebp (`scripts/webp.test.mjs`). wsrv.nl is left for
  AVIF.
- **No slurs on a picture of ours** (`src/decent.mjs`). Printing full names put a racial slur on a Top
  movers card in the first hour. A slur in the name: the name is left off. In the ticker: no card. The X
  poster skips both. The map still shows the coin.
- The operator's hide list applies to every card and share page.

**The bubble card is generative, not random.** `seedFor()` is the tickers plus the *hour*: the same ten in
the same hour is always the same picture, which is what lets the edge cache it, and the cache key is the
seed. Packing is a seeded relaxation, then **a spread pass** that scales positions only, never radii and
never below 1, each axis on its own: it can separate bubbles but never push one through another. The
Compute tab's card is its tokens, not the chip makers.

**Finding the art** (`logoDataUri` in share.mjs). **The bytes are the truth, not the header**
(`sniffType`): an IPFS gateway answers 429 as `text/plain`, and real PNGs arrive with no type. **Ask nicely
first** (`preferReadable`): DexScreener's `format=auto` becomes `format=png`. **A CID is on every gateway**
(`altGateways`, in core.mjs so the image proxy shares it).

**A cached failure is worse than no cache, and this one lasted a week.** The image proxy fetched with
`cf: { cacheEverything: true }`, which caches by status as well as body, so one 429 from an IPFS gateway
was served for the whole `IMG_TTL`: $JEANPHIL and $Replicate wore letters **on the map** for days while
their art sat one gateway away. Now only an actual image counts as a hit, and the outbound fetch uses
`cacheTtlByStatus`.

A row whose window was never measured is not drawn; under three rows the route 404s and the page
redirects to the map.

## The rail moves

The ad rail is a slow continuous belt (`#rail.marquee`, the items twice, `translateX(-50%)`,
speed set from the belt's own width, paused under the pointer, off under
`prefers-reduced-motion`). Order: **sold slots, tap-won slots, the pitch, then the top fourteen of
the Trending tab.** The trending items exist because an empty rail is an empty rail; the pitch stays
because an empty *slot* is the sales pitch.

**A moving strip of tokens must never let a paid one pass as a ranked one**, so every item wears
what it is: `AD` on a sold slot, `👆 won` on a tap-won one, `#N trending` on a filler with its 24h
move in green or red, and the pitch is dashed gold. The old `AD` badge on the rail itself is gone —
it would have labelled the trending items as ads. Filler comes through `/api/ads` as `fill`, read
from the trending snapshot behind a 1.5s race so a cold isolate never holds the rail for a feed;
a trending item opens its card on the map, switching to the Trending tab and pinning it when the
current tab does not carry it. The client refetches the rail every minute.

**The belt must not restart when the rail refreshes.** Writing `innerHTML` destroys the animated
element, so every minute's refresh sent it back to the start — and one lap is longer than a minute,
so it never finished one. `rail()` rebuilds only when the *set* of items changes and otherwise
writes the new percentages into the elements already on screen, both copies of them. A rail-set pin
is also dropped the moment the visitor picks a tab themselves (`S.pinFromRail`), or clicking a
trending coin drags it onto the stocks map and every map after that; a deep link's pin is the
partner's and stays.

**The fill must never wait on a build, and the first version did.** It raced `snapshot()` against
1.5 seconds and lost four times in five — measured live: `fill: 0` at ~1.7s on four of five
requests, so most visitors got the empty `SLOT OPEN` placeholders the fill exists to replace. Every
`/api/ads` lands on whatever isolate Cloudflare picks, a cold one has no trending in memory, and
composing that tab is four feeds plus three pump.fun calls. `railFill()` reads what is already
warm instead — this isolate's snapshot, else the shared KV copy the cron refreshes — and caches the
derived rows a minute. 14 of 14 afterwards, at 0.15–0.37s. **Stale by a few minutes is the right
trade for a strip of logos; empty is not.**

Pausing is a pointer idea, so touch gets its own: a press adds `.hold` (released 1.2s after the
finger lifts, so a tap-to-open is never fighting the belt), and a hidden tab pauses too. Under
`prefers-reduced-motion` the rail is not a belt at all — it keeps every item and goes back to being
scrollable, because the trending fill is information, not decoration.

## Chains and launchpads

`src/flows.mjs`. Two views that are not about individual tokens: where trading is happening across
chains, and which launchpad is actually busy.

**Size is what the thing does, not what it holds.** TVL is the obvious measure and it is the wrong
one — money parked rather than money moving. For a launchpad it is not merely imperfect: a launchpad
holds nothing, and DefiLlama duly reports pump.fun and Pons at **$0 TVL**. What a launchpad does is
take fees, and those are published. Pons V2 at $5.2M in 24h against pump.fun's $1.4M is the answer
to which one is busy; TVL would have said neither exists.

| view | size | colour | 1W |
|---|---|---|---|
| Chains | 24h DEX volume | the chain's own `change_1d` from `/overview/dexs/<chain>` | its own `change_7dover7d`; no 1M |
| Launchpads | 24h fees | `change_1d`, or the day against the trailing weekly average | `change_7dover7d`; 1M `change_30dover30d` |
| Prediction | 24h volume wagered | `change_1d` | `change_7dover7d`; 1M `change_30dover30d` |
| Casinos | hot-wallet balance (off-chain casinos) / bankroll TVL (on-chain) | own history / `change_1d` | own history / `change_7d` (TVL, point to point) |

**DefiLlama's `change_7d` on the fees and DEX overviews is not a week** (fixed 2026-11-19): it is
today's single day against the single day a week ago, and `change_1m` the same thirty days back.
Under a 1W pill that read as the week's move — pump.fun showed +32.8% for a week that was +9.0%,
clanker +287% for +35%. `weekOverWeek()` / `monthOverMonth()` in flows.mjs take the period-over-
period fields, or compute them from `total7d`/`total14dto7d` and `total30d`/`total60dto30d`. The
`/protocols` list's `change_7d` (Casinos) is a TVL change and stays. Chains get no 1M: averaging
each venue's month read Base at +14,917% (venues with no previous month), and there is no
per-chain previous month to divide by.

**A launchpad card says more than fees** (2026-11-19): what the launchpad *kept* (revenue — pump.fun
kept $1.16M of $1.72M; one ~4 KB `summary/fees/<slug>?dataType=dailyRevenue` read for each of the
top eight, because the revenue overview is another 4 MB; a failed read keeps the last figure),
what was traded on it (the dexs overview by slug, where DefiLlama has a volume adapter — pump.fun's
curve $128M a day), 30-day and all-time fees, and its chains. 1M works on Launchpads and Prediction.
`scripts/flows.test.mjs`.

**These bubbles print the money on their own faces.** Relative area says which is
bigger; it does not say whether that is two billion dollars or two million, and
that is the question the two tabs exist to answer. So a chain and a launchpad do
not get the token face at all — `flowFace()` draws name, dollar figure, change,
with the money as the hero. The token layout could not have carried it: it spends
the top of the bubble on a logo and leaves `r*.31` between the ticker and the
percentage. Every line is measured with `measureText` and shrunk to fit inside
the rim rather than trusted to a radius ratio, because "$2.97B" and "$412" are
the same font size and very different widths.

**Names are a harder problem than numbers here.** A ticker is four characters; a
launchpad is "Meteora Dynamic Bonding", 23 of them, on a bubble 54 pixels across.
Shrinking the font until that fits is unreadable *and* it still spilled past the
rim onto the neighbours — on a 375px phone the tab was overlapping soup with the
fourth-biggest launchpad on the map lost inside it. `fitLabel()` tries the whole
name, then its first word (a launchpad brand is its first word: "Graphite" beats
"Graphi…"), then clips. Splitting is on whitespace only — pump.fun and BONK.fun
are one word each and cutting them at the dot would rename them.

The card is relabelled to match — "24h DEX volume" and "DEX volume share" for a
chain, "24h fees" and "7d fees" for a launchpad — and its button says **Open**
rather than Chart, because `chartUrl()` sends these to DefiLlama, which is where
the number came from. A chain has no market cap and no five-minute candle;
printing its volume under a label reading "Market cap" beside two boxes of
dashes was four wrong answers to questions nobody asked about a chain.

A chain gets no 7d *volume*: the overview breaks down by chain for 24h and 30d
only, and slicing a protocol's global weekly total across the chains it happens
to list would be arithmetic we invented. Its share of all DEX volume on the map
is free, measured, and a more direct answer to "where is the money flowing" than
another absolute figure.

**Launchpad fees are floored at $1,000 a day.** The tail there is not data: fees
span $6.75 to $5.2M across DefiLlama's sixty, with twenty-six under a thousand
dollars, and a contract that took $6.75 yesterday costs twice — it spends a
bubble slot, and it stretches the log domain so every launchpad anyone is asking
about comes out the same size. Above the floor it is thirty-four venues over 3.7
decades, the same visual range the chains map has and the one already verified to
read well. Chains need no floor: fifty-five of sixty are above $1M.

**Prediction** and **Casinos** are the third and fourth flow views, and they are separate on
purpose — they answer different questions and are sized in different units.

*Prediction* is prediction markets by 24h volume wagered: Kalshi ~$420M/day, Polymarket ~$150M,
27 venues over the $1,000 floor. Volume, because that is how a betting venue's size is stated
anywhere (handle, not revenue). The house take is joined from the fees overview by slug and shown
in the card — Polymarket keeps ~2% of what is wagered — and is a dash where DefiLlama has no
adapter. Kalshi is a CFTC-regulated US exchange and not crypto at all; DefiLlama files it in the
same category and the card says *Off Chain* out loud. It stays because leaving it out would hide
the largest fact on the tab.

**Kalshi above Polymarket was challenged as false data, and checked rather than defended.**
DefiLlama measures both the same way — Kalshi as `price × contracts` from Kalshi's own published
trade reports, Polymarket as USDC filled on-chain halved for the maker/taker double-count — so the
unit is the same. Then independently: Kalshi's public trade tape runs ~8,000 trades a minute, and
extrapolating one minute of it gives ≈$428M a day against DefiLlama's $423M. The 2.9× gap holds
over 7d (2.75×) and 30d (2.96×); it is not a spike. Polymarket won 2024, Kalshi is winning 2026 on
volume, and the tab says so.

What *was* wrong was ours: DefiLlama lists Polymarket as three protocols (International on Polygon,
the CFTC-regulated US exchange, Combos) and the map drew three bubbles, each a fifth of Kalshi
when the brand is a third. `BRANDS` in `predictionFrom()` sums a brand's listings into one bubble —
change volume-weighted, take and week summed — and the card shows the split. Merging is a
judgment, so the list is explicit and short.

*Casinos* was asked for as *"Stake, Shuffle, BC.Game"*. None of those publish anything: not in
DefiLlama under any name (the one "Stake" hit is Binance's staked ETH), no volume, no fees. A map of
casino *tokens* would omit Stake, which has none and is the largest, so that version was not built.

**They are on it now — measured from their hot wallets.** `src/casinowallets.mjs` is a registry
of 31 addresses for 15 off-chain casinos (Stake on Tron, Ethereum, Solana and Polygon; Roobet,
Rainbet, Shuffle, BC.Game, Duel…), and `src/casinos.mjs` reads their balances from public RPCs
every cron tick, in slices of eight. The number on the bubble is dollars sitting in the wallets
that pay withdrawals, priced with the majors feed. Stake reads ~$134M.

How the registry was built, because it is the part worth protecting. Public trackers (circus.fyi,
fairgambling.com) publish *biggest deposits and withdrawals* lists with full transaction hashes and
a casino name on each. **A hash is a public fact; the casino's side of that transaction is read
from the chain** — recipient of a deposit, sender of a withdrawal — so every address in the
registry came from a transaction, not from anyone's label, and carries the hash that established
it. 291 seed hashes gave 271 resolved transactions and 31 distinct addresses. Nothing the trackers
compute is stored or shown; they are a seed source, used offline by `scripts/casino-wallets.mjs`,
never called at runtime.

Verified before it was written, the cgmap way. An address with code is a contract, not a wallet —
the **USDC token contract** arrived via a malformed transaction and was rejected on `eth_getCode`.
Then per-casino sums were compared to circus.fyi's own (larger) wallet sets: Stake 76%, Duel 75%,
Roobet 72%, Rainbet 52%, 1win 55% — **every one under, none over.** A mislabelled wallet would have
blown past the reference. The gap is coverage (wallets and chains we have no hash for yet), not
error, and it closes as more hashes are fed in.

So the card says *hot wallets, on-chain*, prints how many wallets that is, and carries a line saying
it is a floor — cold storage and chains without a known address are not counted. 24h and 7d change
come from our own history points and are **null until a point that old exists**; a tab that has
run for an hour does not get to claim a daily move. One KV write per tick; a wallet that fails to
read keeps its last value with the error attached, so a bad RPC minute cannot zero a casino.

Tron reads TronGrid, then PublicNode's keyless node (`getaccount` + a `balanceOf` constant call per
stablecoin, `tronParam()`): Tronscan's API, the old fallback, answers 401 to keyless callers since
December 2026. A casino whose known wallets hold under `MIN_HOT_USD` ($10K) is hidden — BC.Game's
one wallet held $1,132 and Sportsbet.io's $11, which says something false about either. Checked
2026-12-05 by re-reading every wallet from a cloud machine: the site's totals matched within a few
percent (Rainbet $33.0M vs $33.2M, Packdraw exact).

Both kinds share the map because both are *what the house holds where we can see it*:

What DefiLlama does list is 38 on-chain casinos ("Luck Games"), and **this is the one flow view
sized by what a venue holds rather than what it does.** Deliberately: a volume adapter exists for
five of the 38, so sizing by volume draws five bubbles and calls it a market, while every one of
them publishes its **bankroll** — and bankroll is how the casino industry itself states size,
because it is what the house can pay out. Wagered and house take ride along in the card where an
adapter exists and are a dash where not. Yield lotteries (PoolTogether, Ample) are excluded: a
no-loss lottery is not a casino and would have taken the top three slots. 17 venues over $1,000;
the third DefiLlama fetch (`/protocols`, the full list) rides the same twenty-minute tick.

`?source=gamble`, `casino`, `gambling` resolve to Casinos; `bets` resolves to Prediction.

Chain volume comes from each DEX's `breakdown24h`, which is `{chain: {protocol: volume}}` — the
exact split. Dividing a multi-chain protocol's total by how many chains it lists would credit Solana
and a testnet equally. `off_chain` (Kalshi, Polymarket US) is not a chain and is dropped.

**A chain's colour is its own page, never a mix of its venues** (fixed 2026-12-05). It used to be
each venue's *global* `change_1d` weighted by its volume on the chain — a protocol's global change
is not its change on one chain, and one tiny venue wrecks the average: SMARDEX USDN, $2.3M at
+61,417%, put Ethereum at +86% the day DefiLlama's Ethereum page said +1.6%; Robinhood read +44%
against −16.7%. Now `readChainMoves()` reads `/overview/dexs/<chain>` (~300 KB each) for the five
most overdue of the top 30 on each flows refresh (every 20 min), kept in the flows blob as
`chainMoves` (no extra KV write), used for six hours, and a chain not read lately is **grey**.
Read chains also take that page's volume, so size and colour come from one answer.

The two responses are 1.8MB and 4.1MB, so a cron tick aggregates them to a few KB in KV and the map
reads that. A side that comes back empty never overwrites a side we already had. **Only a
refresh where all three answered is stamped fresh** (2026-12-06): one where a side failed keeps
that side's rows *and the old time*, so the next tick retries. Run after the Base sweep in the
same cron minute, every DefiLlama read hit "Too many subrequests", the old rows were re-stamped
as new, and the chains tab kept its pre-fix colours for hours. Flows now run first in group 2,
and `/api/flows/refresh` answers 502 when every upstream failed.

**`fmtPct(null)` threw, and the symptom was a bubble that would not open.**
`null >= 0` is true in JavaScript, so the sign guard passed and `null.toFixed`
did not exist. It threw inside `openCard`, between the market-cap box and the
line that reveals the card — no visual glitch, no failing route, one uncaught
error in a console nobody had open. Every source publishing a window it does not
have was affected, so **the stocks card was dead too** (no 5m, no 1h), not only
the two new tabs. `fmtPct` returns a dash for null now, and
`scripts/page-refs.test.mjs` lifts it and `fmtUsd` out of the page and *runs*
them, because reading a formatter is not the same as calling it with null.

That test also pins `fmtUsd(5.39e12) === '$5.39T'`. The map had no trillion rung
while the stocks tab had six of them, so NVDA read `$5390.45B` — technically
correct and not how anybody says it. The share card has had the rung since it
was written.

**The short windows were still coercing null to zero.** `pc:{m5:+t.pc.m5||0,…}` in the client mapper
was left alone when the long windows were fixed, because pump.fun always reports them. Chains and
launchpads publish a 24h figure and nothing else, so the 1H tab rendered sixty confident green
`+0.00%` bubbles for a number nobody had measured. Every window is null-preserving now.

`fixTf()` keeps the timeframe on a window the source actually has. It first lived in the tab click
handler alone, so a deep link to `?source=chains` skipped it and landed on exactly the empty tab it
existed to prevent — the same shape of bug as `?source=` only working inside `initEmbed()`. It
permits `d7` as well as `h24` now that both are measured.

**A deep link has to light its own pills.** `applyDeepLink()` set `S.mode` and
stopped, so `?source=chains` drew the chains map under a highlighted "pump.fun"
tab: the state was right and the page said otherwise, which is worse than either
being wrong alone — and the links this site generates for itself are what land
there.

## The swap page

`public/swap.html` at `/swap?mint=<mint>` (`&side=sell`, `&amount=0.5` optional),
`swapConfig()` / `buyOrSwap()` / `SWAP_CSP` in `src/refs.mjs`, `/api/swap-config`,
`scripts/swap-page.test.mjs`. **Our own swap, drawn like the map**: the token as a lit bubble
with price, 24h move, market cap, liquidity, holders and traders, measured chips (mint and freeze
authority, top-holder share, dev share, "53 traders made 29.3K trades", organic activity — never a
verdict), Buy/Sell tabs, presets (0.1–1 SOL, 25–100%), the quote's rate, impact, minimum,
fee, network cost and route, and the map's green button. After a buy: Solscan, and a gold
**"Make $X gold on the map"** — the people who just bought a token are the people who boost it.

**It is where Buy goes when no trading bot is configured** — the map card's Buy (shown on every
Solana token), the bot's Buy and ⚡ Copy buy. The old rule was "no code, no button", because a link
out to someone else's terminal with no referral spends the click and earns nothing. This keeps the
visitor on pumpbubble, and it starts earning the day the fee account exists, without a deploy: set
`JUP_REFERRAL` (the public key of a referral account under **Jupiter Ultra**'s referral project,
`DkiqsTrw1u1bYFumumC7sCG2S8K25qc2vemJFHyW2wJc`, made at referral.jup.ag with the operator's own
wallet) and `JUP_FEE_BPS` (50–255; **100, i.e. 1%, since 2026-10-01**, the operator's call —
Jupiter keeps a fifth, so 0.8% lands; Ultra's own base fee is then not charged on top). Jupiter
picks the mint each order's fee is taken in (`feeMint`: SOL first, then stablecoins), and **if the
referral token account for that mint does not exist, the trade executes without the fee** — so the
account needs SOL and USDC token accounts at least. Integrator fees also route through Metis only
(JupiterZ's RFQ quotes do not take them). A trading-bot referral still wins when both are set.
**Live since 2026-10-01**: the operator's account `CHub77…PbjBq` (SOL, USDC and PUMP token
accounts), checked against live orders — a buy, a sell, a pump.fun coin and a USDC trade all came
back `feeBps: 100` with the fee in SOL (USDC for the USDC trade); Jupiter's own rate without it is
10 bps. The quote's Fee line says "pumpbubble" only when Jupiter applied exactly our bps.

**Why our own and not Jupiter's widget.** The first version embedded Jupiter's Plugin; it worked,
and it looked like Jupiter — a fixed 360×550 black box, their lime button — which is what was asked
to change. Jupiter's Ultra API does the part that is hard (routing, slippage, priority fees,
landing the transaction) and answers the browser directly: keyless on `lite-api.jup.ag`, with
CORS for our origin on `/order`, `/execute`, `/holdings` and `/search` (checked before building).
So the page is ours and the plumbing is theirs:

- **Wallets are the Wallet Standard, not a library** — `wallet-standard:app-ready` announced,
  `wallet-standard:register-wallet` listened for; Phantom, Solflare and Backpack answer both. Only
  a wallet with `standard:connect` and a Solana signing feature on a `solana:` chain is listed;
  icons only as `data:image`. The last wallet reconnects silently. A phone with no wallet gets
  "Open in Phantom / Solflare" (their browse links, this same URL inside the wallet's browser) —
  that is the path from a Telegram Buy button.
- **Amounts are integers in base units end to end** (`toUnits`/`fromUnits`, BigInt); a float only
  reaches the screen.
- **A transaction from Jupiter is checked before any wallet sees it** (`orderOk`): same mints,
  same amount in, built for this wallet, with a request id. The wallet's preview is the last check,
  this is the one before it. A quote older than 20s is re-asked before signing; quotes refresh
  every 12s while on screen.
- **A fee account Jupiter refuses fails the whole quote** ("referralAccount is initialized under
  REFER4Zgmy… for project DkiqsTrw…" for a bad one), so the page drops the fee, keeps quoting, and
  warns in the console — the trade matters more than our cut of it.
- **The price and its 24h move come from one source.** Jupiter's price is the one traded against,
  so its change leads; ours is the fallback. Mixing them printed our +1,060,591% (a token hours
  old, measured from launch) beside Jupiter's $0.53.
- Sign-and-send-only wallets are handled (the wallet lands it; base58 of the signature for Solscan).

**The door and the picker** (2026-10-01, asked as "where is the swap button?" and "it can't be
just paste a CA — it must be the whole swap UI with pick / paste"). The map's top bar has **SWAP**
beside BOOST in the map's mint (on a phone a round icon like X and Telegram; the phone bar was
tightened — one 8px gap, 32px circles, the wordmark giving ground last — so it fits from 320px with
BOOST at the edge; it already overflowed at 360px before), and the toolbar has Swap too. `/swap`
with no token opens on the swap itself: the token side says **Select token** and opens a picker —
search by name or paste an address (Jupiter's `/ultra/v1/search` straight from the browser, so it
costs the site no request; an address Jupiter has not indexed yet is still offered, since a coin
minutes old can trade), a one-tap popular row, **the map's own Trending** (the rail's warm list
from `/api/ads`, named and priced by one multi-mint Jupiter search — 100 mints answered 100), and
**the wallet's own tokens** once connected (holdings priced by the same search, sorted by value;
tokens Jupiter does not know and dust under a cent are left out — a public test wallet held 4,045
tokens, nearly all airdropped junk). While nothing is picked, the trending list sits under the
swap too.

**Token art is the token's own URL here, so `img-src` allows `https:` on this page** — our signed
proxy only covers tokens the map has already seen. A third of that art is IPFS, and the gateway is
what fails, not the picture: WIF's icon on `nftstorage.link` redirects to `dweb.link`, which
answered 429 like ipfs.io (one operator, one limiter), while filebase and pinata served it. So dead
or limited gateways are read from filebase, a failed IPFS picture is asked of the next gateway
(`nextSrc`, the server's `altGateways` order), and only then becomes a letter.

**Base, Ethereum and Robinhood Chain go through Relay** (2026-10-01, asked as "it's possible to add
other chains?" and "we need a good tool"). Chosen on measurement: the same trades quoted on all three
candidates — Jupiter best on 3 of 3 Solana trades (a pump.fun AMM coin included, which LI.FI could
not route at all), **Relay best on 4 of 4 EVM trades**, LI.FI 0.07–0.10% behind, which was mostly its
fixed 0.25% fee. Relay is keyless with CORS `*`, and keeps none of the integrator's fee: an
`appFees` entry on each quote (1%, `RELAY_FEE_RECIPIENT`, the operator's own address, never a
request parameter), accruing in USDC, claimed at relay.link/claim-app-fees. A chain row sits at the
top of the panel; links are `/swap?chain=base&token=0x…`.

- **The check before the wallet is stricter on EVM** (`relayOk`), because an EVM transaction can do
  more than a Solana swap: quote for this wallet, these two tokens, this amount, this chain; every
  transaction from this wallet on this chain; an approval only of the token being sold, to Relay's
  own spender, for **no more than this trade** (Relay approves the exact amount; an unlimited one is
  refused); the swap only to **Relay's router, pinned** — `0xb92f…ff4f` for ETH in, `0xccc8…15be`
  for an approved token, read off live quotes and the same on all three chains — carrying exactly
  the ETH being sold. 16 refusal cases in `scripts/swap-page.test.mjs`. If Relay ever moves
  contracts, swaps fail closed with "the price moved", which is the right way to fail.
- **A price before a wallet is quoted for the burn address** (`NOBODY`): Relay simulates the trade
  against its sender, and an empty placeholder fails that simulation; the burn address holds enough
  on Base and Robinhood. Every trade is re-quoted for the signing wallet.
- **On Ethereum, a small trade with our fee attached fails Relay's simulation** (0.01 ETH → PEPE:
  "Final transaction simulation failed" with the fee, fine without; 0.1 ETH fine with it) — the
  fee's own extra step costs more gas than it is worth. So a quote that fails with the fee is asked
  again without it, as the Solana side does when Jupiter refuses the referral account.
- **Wallets are EIP-6963** (MetaMask, Rabby, Coinbase Wallet, Phantom's EVM side announce
  themselves; a lone `window.ethereum` is the fallback), silently reconnected by `eth_accounts`.
  Connecting on another network asks to switch; a wallet that does not know Robinhood Chain is
  offered it through `wallet_addEthereumChain` (its public RPC and Blockscout). Balances and
  decimals come through the wallet's own provider, so the page needs no RPC of ours; decimals for a
  token nobody named come from Relay's index, else from a tiny priced buy whose quote names them.
- **The picker ranks the map's own tokens first on these chains** (`/api/swap/tokens?chain=`, the
  warm Base or Robinhood snapshot, never a build, most traded first, the chain's own money left out):
  Relay's search for PONS on Robinhood Chain listed five clones before the real one, and its index
  does not carry the real one at all — the map's one-survivor-per-ticker rule is exactly the part a
  token search cannot do.
- Verified in a browser with a mock EIP-6963 wallet on a funded public Robinhood address (quotes
  only; the mock recorded transactions instead of sending them): reconnect, switch from Base, add
  Robinhood Chain, quote with the 1% fee, one transaction to the router for exactly 0.005 ETH on
  chain 4663, the Blockscout link; and a sale as approve-exactly-100 then swap, with the button
  walking "Approve (1 of 2) → waiting → Confirm the swap (2 of 2) → Swapping".

**The map and the bot send EVM tokens here too.** The map card's Buy now shows on a contract on
Base, Ethereum or Robinhood Chain (`evmSwap()`), and the bot's EVM buy alerts and pasted-token
replies say Buy to `swapPath()` instead of Uniswap — which earned nothing and had no Robinhood
Chain at all, so a Robinhood group's Buy button used to open a chart.

**Trust and safety on the page itself**: three plain statements under the swap (your keys stay
yours, every transaction checked before you sign, fees up front); the token's address on the
header with one-tap copy, for checking against the project's own; measured chips (Solana's
authorities and holder concentration, a thin pool, a ticker other tokens share, under a day old);
and a **price-impact guard** — at 5% the button turns gold and takes a second, deliberate press,
at 25% it refuses.

**No third-party code runs on the page**, so its policy is the map's plus `connect-src` to
Jupiter's two API hosts and Relay's, and `https:` images (`SWAP_CSP`, served by the Worker like `/embed`'s so
`_headers` merge order never matters). `docs/security.md` has the reasoning. The page has a global
`[hidden]` rule — a display rule beat the attribute twice on the map and once on the first version
of this page.

Verified in a browser with a mock Wallet Standard wallet (the real handshake, a live Jupiter
transaction for a funded public address, execute intercepted so nothing was sent): connect,
balance, quote, sign (624-byte v0 transaction, right account, `solana:mainnet`), success screen,
Jupiter's failure, the wallet's refusal, sell with percentage presets, silent reconnect, and the
phone's no-wallet sheet. **The first real trade has not been made** — a live swap needs a real
wallet and real SOL, which is the operator's to do (0.01 SOL is enough).

## The token card (2026-11-22)

Asked as "fix cards everywhere, and improve them". Audited by opening the card on the first token
of every tab, phone and desktop, and reading its text for `NaN`, `$0`, `+0.00%` and dashes. Found:

- **Invented numbers**: the Crypto feed hard-coded `m5: 0` (CoinPaprika has no 5-minute window), so
  every coin's card printed "+0.00%"; its 1h/6h/24h used `num()` (missing → 0), now `pick()`; and
  `scoreQuality('major')` set `ageH = 0`, so BTC read "1m old" — null now, and the page maps
  `ageH` null-preserving too.
- **Wrong boxes per asset class**: stocks got "5m / 1h — / —" and never their measured 1M / 1Y;
  majors never their 7d. The default boxes now follow the id: `stock:` → 24h · 1M / 1Y,
  `cg:` → 1h / 24h · 7d / 30d, everything else 5m / 1h · 6h / 24h. Stocks open on 24H (`fixTf`).
- **Headlines that said nothing**: a trader, caller, KOL or call showed "— 1 hour" or "+0.00%".
  Their headline is their figure now (banked, hit-2× rate, paid, multiple against the call). A
  token's headline is the selected window, else the shortest measured one under its own label.
- **The Trending line vanished** once rows were priced through Jupiter (`via: 'pump+jup'`).

Added (`cardExtras()`): the contract with a Copy button and its chain; a stats strip of what was
measured and nothing else — liquidity, holders, age, else price — and a buys/sells bar from counted
trades (≥20); on Signals, the thresholds the token crossed; a close button; the card scrolls on a
short phone (88dvh). **One primary action**: Buy when it shows, else the first link — three
identical green buttons gave the eye nothing to choose. Desktop panel 380px so no box wraps.

## Where the Chart button goes

`chartUrl(t)` routes by the **token**, never by the tab being viewed. Keying off `S.mode` was wrong
twice over:

- On the Trending tab the mode is `trending`, so *every* token on it fell through to the last
  branch — Base and Robinhood contracts included, which have perfectly good DexScreener pages.
- The last branch was a CoinGecko **search**. A search page is not a chart; it is a list of every
  coin sharing three letters, which for a memecoin ticker is reliably the wrong asset.

| token | destination |
|---|---|
| has a Solana mint | `pump.fun/coin/<mint>` |
| has a contract | `dexscreener.com/<chain>/<address>` |
| `stock:` id | `finance.yahoo.com/quote/<sym>` |
| `cg:` id (majors) | `coinpaprika.com/coin/<paprika-id>/` |

Majors go to CoinPaprika because that is the feed they come from, so every one of the 250 has an id
already — more than `src/cgmap.mjs` covers — and CoinGecko answers 403 to anything that is not a
browser. DexScreener accepts a **token** address and redirects to its deepest pair; verified in a
real browser, since it 403s a plain fetch. The remaining fallback is a DexScreener search rather
than a coin directory: it resolves by contract or ticker.

## Ads and boosts are not Solana-only

**The ad rail and the Boost button are never hidden.** Both used to be gated on the source's
`boostable` flag, which is false everywhere except pump.fun — so sold ad inventory was invisible on
four tabs out of five, and the Boost button was missing from exactly the tabs where somebody is
looking at a token they might buy one for. An advertiser paid for a rail most visitors never saw.

**A boost is paid in SOL to a Solana treasury, and nothing about that requires the token to be on
Solana.** The payment rail and the advertised token are independent, so the box takes any contract
address — Solana mint, Base, Ethereum, Robinhood Chain. `resolveAnyToken()` in core.mjs turns one
into a named, priced token: pump.fun first for a Solana mint (it knows graduation state and the
original art), otherwise DexScreener's `/latest/dex/tokens/<address>`, which is chain-agnostic and
says which chain each pair is on. Deepest pool wins. Verified live: POK/solana, MAC/base,
PEPE/ethereum and PONS/robinhood all quote to the same treasury.

What stays per-token is the *boost this bubble* button inside the card, which needs an identifier —
a stock has no contract, so there it is hidden.

**The chain is stamped on the token, never inferred from the address.** Reading it off the address
format guessed "base" for anything EVM, which filed a Robinhood Chain token as Base inside a payment
record. Feeds now set `chain` themselves, and a feed hit that cannot name its own chain is resolved
rather than guessed.

**Two order routes exist and they are not interchangeable.** `/api/bid/order` and
`/api/boost/order` both begin by validating `body.mint`, so a patch aimed at one landed in the
other: the boost route kept the Solana-only check *and* referenced a variable defined in the bid
route, which took boost quotes down entirely. Bids stay Solana-only on purpose — the board ranks
pump.fun tokens and nothing there has been taught to price anything else.

## The console

`src/admin.mjs`. There is no link to it anywhere and **no default path**: it lives at whatever
`ADMIN_PATH` says, and with that or `ADMIN_PASS` unset the whole block does not exist and the URL
404s like any other unknown one. A panel that answers 401 has told an attacker it is there.

The secret path is convenience; the password is the control. It is compared as a SHA-256 digest so
the comparison is fixed-cost whatever the input, arrives as a Bearer header rather than a query
parameter (those reach logs, referrers and history), and is never echoed in a response.

Failed logins are capped at **eight per ten minutes** per IP, counted **in KV**, and only a
*failure* costs an attempt. Both halves of that were wrong on the first pass and both were wrong in
the same direction — punishing the operator and not the attacker:

- Counting *every* request locked the operator out of their own console in seconds, because the
  panel refetches the overview on load and after every change. Eight requests is a few clicks.
- Counting in memory counted **per isolate**, and Cloudflare spreads requests across many: eleven
  wrong passwords in a row all returned 401 and not one was throttled. Meanwhile one person
  clicking from a single browser reliably landed on the same isolate and got locked out.

So the check is: locked-out callers are rejected on a KV read before the password is even examined,
a failure writes a counter, and a success clears it so a typo or two never strands anyone. KV is
eventually consistent, so a fast burst may land a couple of extra guesses; against a budget of
eight that is noise. Verified live — guesses 1-8 return 401 and 9 onward return 429.

Both values are Cloudflare secrets rather than `[vars]`. The repo is private, so committing them
would not publish them to the world — but git history is forever and repos change visibility,
whereas a secret can be rotated in one command without touching a commit.

It shows revenue, traffic, per-feed health, and manages the ad rail, house boosts and pinned
tokens.

**What the operator can do from it now** (asked for as "edit ads, add remove tokens, bubbles, control
size and how long"): ads are edited in place (renaming names the old title in `prevTitle`) and carry
a **show-for** time — `until`, 0 for always — after which `/api/ads` simply stops serving them. Gold
bubbles take any contract (the chain comes from `resolveAnyToken`, not a dropdown), a **size** as
the face will print it (×1.5–×6, turned into spend by `spendForBonus`, the inverse of the one sizing
curve) and a **duration**; `activeBoosts` honours `until` on house bubbles now, and old ones carry
`until` a century out. A **hide list** (KV `hidden`, 30s isolate cache) takes a token off every tab,
the rail and the share cards. **Tap wars** can be reset or pruned per token, and the arena removes a
token nobody tapped for `cfg.idleHours` (default 24, set in the console) — taps halve daily but a
halving never reaches zero, so a 5,000-tap token sat on the tab for a week after its community left.

**What the operator sees about the bot** (2026-10-01, asked as "I should see the list of users we
can mass DM, the mass DM tool there, and which groups added our bot"). The Telegram card lists
**every group that added the bot** — tracking a token, *not set up* (added by an admin who never
ran /setup: the follow-ups worth making), or removed — with Telegram's own title, @username and
member count read live for the first twenty (two calls each, inside the 50 subrequests a free-plan
invocation may make), cached five minutes. Groups that never ran /setup used to leave no trace at
all: the bot said thanks and forgot them; `my_chat_member` now records each join and leave in the
AudienceDO (`g:<id>`, who added it and when). The Mass DM card lists **who is on the list** — the
newest 300 in join order (a `recent` ring kept on each new Start) or everyone by id, 200 a page,
with a filter — and **sends a test to one id** before the list gets it, Unsubscribe button
included. Names and @usernames are kept from 2026-10-01 (people who started earlier gain theirs on
their next message); control and direction-override characters are stripped, a username is kept
only if it is a legal handle, and nothing else about a person is stored.

**The console's bot sections, rebuilt 2026-12-08** (asked as "previously I saw more data — who, when,
which group added the bot — and the mass DM list of everyone who joins by captcha or Start is
crucial"). What was wrong: the Telegram card's **Subscribers** read the old KV opt-in list
(`tg:users`), which nothing has written since the list moved into the AudienceDO, so it said **0**
while the object held everyone. Now `tgStatusFull()` (api.mjs) reads the object's count, and:

- **Every person carries where they came from**: `src` (Start, a link, `v` = a group's captcha) and,
  for a captcha Start (`v_<chat>`), `via` = that group's id — first touch wins. The AudienceDO keeps
  running totals (`stats`: by source, by group, by join day), recounted from the records once when
  missing (`STATS_V`), so the console never walks the list to draw them.
- **Groups**: the table adds the captcha mode (private chat / in group / off), **On DM list** (how many
  that group's captcha brought), when it was added and set up, who added it with their id, filters
  and a CSV export; a **History** (`gev`, last 500) lists every add, removal and promotion with who
  and when — recorded from 2026-12-08, older moves exist only as each group's latest state.
- **DM list** card: totals, today / 7 / 30 days, by source, by group, joins per day. **Mass DM sends
  to a segment** (everyone, joined in the last N days, a source, or one group's verifiers — "DM them"
  on a group row), counted off the records before the confirm; the job walks the list skipping the
  rest (`segMatch`, ≤40 pages a tick). Whole-list search by id, @username or name; CSV export of
  the list. Disclosure at Start and Unsubscribe on every DM are unchanged.
- **A captcha switched on for the first time verifies in private chat** unless the admins turn that
  off (`gd.dm === undefined` → true): an in-group captcha brings nobody onto the list, because
  Telegram lets a bot DM only people who pressed Start. Existing groups keep what they chose. On by default for new
  groups since 2027-01-01, see *The guard*.
- `audienceOp()` is the one dispatcher (the DO and the dev server); `npm run dev` with `ADMIN_PATH`
  and `ADMIN_PASS` set serves the console locally with an in-memory list.

**The console has tabs and answers where you are looking** (2026-12-23, "idk if DMs work because the test
doesn't"). Every button's answer was printed at the very bottom of a very long page and cleared after four
seconds, so a working DM test and a refused one both looked like nothing. Now `say()` is a message fixed on
screen, and a refusal stays until closed; the page is five tabs (`data-tab` on each card — a new card needs
one); **Needs attention** (`attention()`) lists what is down or waiting; the outage note is at the top. The
DM test takes an @username or an id (the bot's `/id`), says "Delivered" or Telegram's reason beside the
button, and is remembered by the browser. The mass DM waits when Telegram asks (429, four tries a person),
stops after one batch when the message itself is refused (`status: 'refused'`), and an alarm that was lost
is set again when the console looks. `TG_BOT_TOKEN` in the dev server's env runs the DM list locally; use a
test bot's.

**Messages from the console, to groups as well as people** (2026-12-29, "if bot is added to group we should be able send
there message" and "a good editor so I can make a message with graphic, links, good text edits"). `src/composer.mjs` is the
editor (its own markup, styles and script, put into the console's Messages tab), `src/announce.mjs` decides what may be sent
and posts it, `Audience` (audience.mjs) keeps the queue, the pictures and the last ten sends.
- **One message, two audiences**: the DM list (whole or a segment, Unsubscribe as before) or groups (running alerts by default,
  *not set up yet*, or picked one by one). `{sym}` and `{address}` are each group's own coin; a group with no coin reads "your
  coin" and loses a button that needs an address. Ready texts take prices from `TIERS` / `AD_TIERS`.
  A ready text may bring a picture of ours (`pic`, a file in `public/`); it leaves with the text, his own stays, and nothing can be
  sent while one is uploading. New Year's (`/news-2027.jpg`) goes at the end of January 2027.
  An untouched ready text turns into the other audience's own when he switches (`follow()`): it kept the groups' `{sym}`, and his New
  Year message to the DM list was refused (2027-01-01). In words of his own the line under the text says what to take out.
- **The groups' way out is the same switch as Tap wars & offers** (`g.news === false`, now "News, Tap wars & offers"), named in the
  last line of every post, which the operator cannot remove. In a group that never ran /setup it is `/stop` (`mute` on the
  AudienceDO's `g:` record); a confirmed /stop in a set-up group mutes it too, until /setup runs again.
- **Nothing is posted twice**: the ids are in the job and a batch is marked before it goes out, so a restart leaves a group out.
  Stop pressed while a batch is out used to be overwritten by that batch's own save; `settle()` lets it stand (DMs too).
  *Delete it from the groups* works for 47 hours, Telegram's own limit being 48.
- **A picture is uploaded to Telegram once.** It goes up raw to `<console>/media`, sits in the AudienceDO in 1 MB pieces (the
  last twelve), the first chat gets the bytes alone and everybody after that the `file_id`. In `mediaFor()` the word `id` means
  Telegram's id only: ours under that name was sent as a file id, and only the pretend Telegram's log showed it.
- **The editor is contenteditable with `white-space:normal`** so Enter is always a `<br>`; its header says why undo is ours. Its
  test is a browser one (scratch), the sending's is `scripts/announce.test.mjs`. The live pictures come from `/api/card`, which
  `npm run dev` cannot draw.
- Button colours are Telegram's own (`style`: primary, success, danger).

**Groups can be paused, left and blocked, and a size can be asked of them** (2026-12-29, "someone made a fake group, 4 members,
and buys showing there wasting our resources"; `src/limits.mjs`, `pauseGroup` / `resumeGroup` / `leaveGroup` / `barred` in
tgbot.mjs, console → Bot & groups). Every coin a group follows is read all day out of one allowance all groups share.
- **Paused** (`g.off`: `op` by hand, `small` for its size) means nothing is posted *and the coin is not read*, unless another
  group follows it. A paused group is on `tg:paused`, not on `tg:groups`: `putGroup()` keeps the two apart, so what reads
  `tg:groups` (posts, Buy wars, what an alert ad reaches) needs no check of its own. An EVM coin's pools are kept in
  `g.watch`, or coming back would need DexScreener. Its coin loses its seat and its right to win in Tap wars (`home` → `drop`).
- **Remove** is `leaveChat` and everything the group had; **Remove and block** also names the group and whoever added the bot
  (`tg:limits`). A blocked one that adds it again is left without a word. Telegram's shared accounts (the anonymous admin's id)
  are never blocked: they stand for everybody.
- **The smallest group that gets alerts** is off (0) until the operator sets it. Acted on in `limitPass()`, a few a run, on a
  count made that moment; three days' grace from the first setup (`g.first`, which /setup does not restart); a coin that paid in
  the last 7 days is never small; told why once; back by itself. *Resume* by hand sets `g.keep`: the size rule leaves it alone.
- **Coins read for nobody** are dropped by `tidyCoins()` in the hourly count (25 coins were read for 24 groups), after two looks
  an hour apart, and a running group whose coin fell off the list gets it back.
- The table says what each coin costs: its part of today's block reads (`uses` on the SolWatch). `scripts/limits.test.mjs`.

**Measured 2026-10-01 from the account's KV analytics**: 933 writes on 2026-09-29, 1,661 on
2026-09-30 (and 194,000 reads, past the 100,000 free — the Helius flood). Background jobs alone
spent most of the 1,000: history saved every five minutes by the cron *and* by every isolate, and
every shared feed's snapshot copied to KV on every rebuild. Both are cut — the snapshot copy at
most every fifteen minutes per feed (`KV_SNAP_EVERY`, keyed on the copy's own `ts`, so isolates
coordinate), history on the quarter hours — because the same budget records a paid boost.
Workers Paid is still the real fix.

**KV writes are over the free tier, and have been for a while.** Measured when the console's first
save returned *"KV put() limit exceeded for the day"*: every `shared` source writes its snapshot on
every rebuild (trending ≈1,440/day at a 60s lifetime, base ≈720, majors and robinhood ≈480, the four
flow views ≈288 each), plus history, sweeps and stats — well over 5,000 a day against 1,000. Every
one of those writes is wrapped in "next tick retries", so once the cap hits each day the site stops
saving *silently* — including the `boosts` write that activates a paid boost. Workers Paid ($5/month)
includes a million writes a month; until then, decouple the KV write interval from the TTL. **House boosts are excluded from the revenue figure** — they are the operator's own slot and
counting them would be inventing income. And the rule this project already learned about sweeps
holds here: *where money goes is never a request parameter*, so nothing in the console accepts a
destination address.

**Boosts attach by `addr || mint`, not by `mint`.** A Solana token is its mint; an ERC-20 on Base or
Robinhood Chain has no mint and is its contract address. Indexing on `mint` alone meant a house
boost on an EVM token silently did nothing — and the re-add path, which builds its "already here"
set the same way, saw `{''}` for an EVM feed, judged the boosted token absent, and added a second
copy of it: two gold $MAC bubbles, one of them carrying no data.

## Share cards and the X poster

`/s/<mint>` or `/s/<TICKER>` is a share link. Crawlers get Open Graph tags pointing at
`/api/card`, a PNG (drawings: "Share cards" above; rasterised by `src/png.mjs`).
People get a small page with the card and a way through to the map, because an image alone is a
dead end for a visitor.

**PNG, not SVG.** X, Telegram and Discord all decline SVG in link previews. That forces a
rasteriser into the Worker: `@resvg/resvg-wasm`, ~2.4MB, the only real dependency this project has.
It is instantiated lazily, on the first card rather than at startup, and the homepage was measured
before and after at 0.22s to confirm nothing else pays for it. **A Worker has no system fonts** —
the two Archivo faces are compiled in as bytes via a `[[rules]] type = "Data"` entry. Without them every
string rasterises to nothing at all, silently, and the card still returns 200.

**A window with no measured value gets no card.** `/api/card` 404s and `/s/` redirects to the map.
`pctLabel(null)` returned `+0.00%` on the first pass, because `Number(null)` is 0 — the same
coercion that had just been fixed on the map. Here it would have minted a shareable image asserting
a flat market we never measured, with our domain printed on it.

The poster (`src/xbot.mjs`) is off unless `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN` and
`X_ACCESS_SECRET` are all set; `/api/xbot/status` reports whether it is live without revealing
anything. It posts a link, never an uploaded image, so the card lands in the timeline *and* the
click comes back. OAuth 1.0a signing is split into `baseString()` and `hmacSha1B64()` so each half
is checked against something authoritative — the published example and RFC 2202 — because a wrong
signature returns a bare 401 that names none of the six steps that could be at fault.

Its filters exist for credibility, not data quality: the map still shows everything. pump.fun's top
mover is routinely a token minted minutes ago showing +1452986%, which is a real number that reads
as a scam. Posting those teaches people to scroll past us.

**The band is per asset class**, because "a move worth posting about" is not one number: a memecoin
doing +25% in a day is a Tuesday, a listed company doing +25% is a takeover. The first version
judged everything by the memecoin band and the stocks card 404'd for want of movers — the right
answer to the wrong question.

| class | min mcap | min vol | gain band |
|---|---|---|---|
| pumpfun | $50k | $10k | 25% – 1500% |
| majors | $10M | — | 10% – 500% |
| stocks | $1B | — | 3% – 100% |

Rate: once a day by default (`XBOT_PER_DAY`, max 5), at 15:00 UTC (`XBOT_HOUR`), one week's
cooldown per token. The hour is fixed so the account has a rhythm instead of firing at whatever
minute the first cron after midnight happens to run.

Four post types rotate on the day number, weighted towards the single-coin post because that is the
one a community reposts: `mover` (one token), `board` (top five), `market` (green/red across the
top 250), `stocks`. A thin feed falls through to the next type rather than skipping the day.
`/api/xbot/preview` renders what it would post right now without posting it, so the copy can be
judged before anyone hands it credentials.

**Cashtags by default; @mentions are opt-in and filtered.** pump.fun's `twitter` field is typed in
by whoever minted the coin, so it is an attacker-controlled string — a scam token can name
`@elonmusk` and we would tag him from our own account, next to a price, which reads as vouching for
it. Mentions need `XBOT_MENTIONS=1` *and* a handle that resembles the ticker or the name.
`$FONE` as a cashtag is clickable on X and is how these communities already find posts about
themselves, so the reach is there without the risk. `scripts/xbot.test.mjs` covers this specifically.

The ranked card (`/api/card?kind=board&source=…`, page at `/s/top`) exists because a leaderboard
gives five projects a reason to repost instead of one. It draws through the same `topMovers()` the
poster uses, so what a project sees on the card is what the account would say about it.

**A boosted token that is not in the feed still needs real numbers.** A boost is bought for a small
token, and small is what does not reach pump.fun's top-cap pages, so the paid bubble is re-added
from the boost record. That record holds what was *paid*, not what the token is *doing*, and it
carried a hardcoded `pc: {m5:0,h1:0,h6:0,h24:0}` and `vol: 0` — so the one token the site most wants
people to look at rendered a confident `+0.00%`. DexScreener had it at +1.22% on $27k of volume the
whole time; it was simply never asked. Re-added tokens now go through `enrich()` (cached a minute,
since the re-add happens per request rather than inside the snapshot), and start as null rather than
zero so an upstream miss greys out instead of asserting a flat market.

The bubble label draws `—` for a window with no data. Grey alone did not carry it: a grey bubble
reading `+0.00%` still says the market was flat, and nobody reads a percentage by its colour.

**A bad build must never become the cached answer.** Every upstream here fails by returning
*nothing* rather than by throwing — a 429, a timeout, a shape that moved — so `buildSnapshot`
cannot tell "the feed is down" from "the market is empty", and it caches the result either way.
Two shapes of this reached production within an hour of each other:

- An empty snapshot went into KV during a deploy. Because `shared` sources read KV back as
  authoritative, every isolate then served `tokens: []` for the whole TTL and kept re-serving it —
  the Robinhood map showed one bubble for minutes after the upstream had recovered.
- A pump.fun build returned all 301 tokens with the DexScreener pass failed. Liquidity is what
  decides whether a market cap is backed, so with none of it every bubble scored unbacked, the
  map's own filter hid 291 of them, and a healthy-looking snapshot rendered as **eight bubbles**.

So `snapshot()` now refuses to cache a build that collapsed: zero tokens, under a quarter of the
previous count, or — for sources that enrich — under a quarter of the previous `enriched`. It keeps
the last good data and retries in 20 seconds instead of the full TTL. The KV read is guarded the
same way, since a namespace may still hold an empty snapshot written by an older build.

The lesson generalises past caching: **the count of rows is not a health check.** A feed can be the
right length and still be missing the field the rest of the pipeline depends on.

**`?source=` only worked on `/embed`.** The deep-link handling lived inside `initEmbed()`, so every
share page linking back with `?source=stocks` or `?source=robinhood` quietly landed on pump.fun —
including the ones this project generates itself.

**`enrich()` turned a missing window into zero for as long as it has existed.** DexScreener omits a
window entirely when nothing traded in it — LINK on Robinhood Chain comes back as `{h24:-1.38}`
with no `h1` key at all — and `num(undefined)` is 0, so the map asserted a flat hour on a price
nothing had measured. Invisible on pump.fun, where everything trades every minute; obvious on a
chain full of quiet pairs. Absent is null now. Our own market-cap history fills gaps for **Solana
mints only** (pump.fun, Fresh): it was written under `t.mint` and read under `t.id`, so every other
feed's tokens (`mint: ''`) were pushed into one shared array under the empty key and never read back
(fixed 2026-11-26, `scripts/history.test.mjs`). It stays mint-only on purpose — every fresh isolate
parses the saved copy on a 10 ms CPU budget. And it fills only a window that is `null`: `!t.pc[k]`
used to replace a measured 0 with our estimate. pump.fun's normaliser seeds every window `null`
too; it seeded `0`, so a coin no upstream priced printed "+0.00%".

**`tick()` animates generated coins only** (`t.demo`, on a `DEMO_OK` page). It checked `S.live`
alone, which a failed refresh also sets false while the real tokens stay on screen — so for as
long as refreshes failed, real numbers took a random walk every 2.5 s and a null window became a
number (`null + 0.3`). `scripts/page-refs.test.mjs` runs it.

**A test suite that never imports a module cannot tell you the module is broken.** Moving one helper
dropped `export` from `clean` in core.mjs, so `sources.mjs` could not import it — every feed on the
site — and the whole suite passed, because nothing in it imported sources.mjs. `node --check` misses
it too: a missing export is valid syntax and only fails when the graph is linked.
`scripts/imports.test.mjs` now loads every module; `png.mjs` and `api.mjs` are skipped there because
they reach the font and the WASM through wrangler's `[[rules]]`, and `npx wrangler deploy --dry-run`
is what link-checks those.

**A green API check is not a working feature.** The client mapper copied only `m5/h1/h6/h24` out
of `pc`, so `d7`, `d30` and `y1` were dropped before they ever reached a bubble. Every long window
read `+0.00%` on every asset while `/api/tokens` returned correct numbers for all of them — and the
windows were signed off on the strength of that API response. Long windows are now carried as null
and never coerced to zero, because `||0` turns "we don't know" into "it didn't move".

Related: `scripts/page-refs.test.mjs` exists because removing the caption strip left a write to a
deleted `#cnt`, which threw inside `rebuild()` and hung every tab on "loading…" forever, while all
three feeds still answered 200 with full token counts in under three seconds. Server-side health
says nothing about whether the page draws.

**Test an upstream from the Worker, never from a laptop.** Binance answers a laptop and 403s
Cloudflare's egress; so do its `.vision`, `api1` and `.us` hosts. CryptoCompare wants a key, OKX
429s the shared egress. Kraken, Bybit and DefiLlama answer. This has now bitten twice — CoinGecko
was the first — and a candidate that has not been probed from a deployed Worker has not been tested.

DefiLlama is keyed by CoinGecko id, which the feed does not carry, so `src/cgmap.mjs` is a committed
ticker→id map built by `scripts/cgmap.mjs` (CoinGecko's list endpoint rate-limits Cloudflare, hence
offline). **Every entry is verified against a live price before it is written.** That check rejected
eleven ticker collisions on the first run: `TON` matched a tokenized AT&T stock quoting 1854% off,
and a second coin named Jupiter shadowed the real `JUP`. Ticker matching alone silently returns a
real price for the wrong asset, which on a map of coloured circles is undetectable. Regenerate with
`node scripts/cgmap.mjs --write` when the top 250 turns over.

Two traps in that file, both of which produced numbers that looked plausible. Yahoo returns **two
bars for the month in progress**, both equal to the current price, so picking "the previous monthly
close" by index compared today against today and reported every stock flat — anchors are dates, not
indices. And `fiftyDayAverageChangePercent` is price against a moving average, *not* a one-month
return; using it would have been a fabricated number wearing the right label.

**Bonding was removed.** Its screening problem was real and fixable — `real_sol_reserves` is the
honest denominator, and it correctly rejects a token claiming $141M against an empty curve — but
what survived filtering was still mostly $5–12k tokens. Deep links to `?source=bonding` still
resolve so nothing already shared breaks.

## The Launch Kit

`src/launch.mjs`, `src/tokenpage.mjs`, `public/launch.html` at `/launch`, the `LaunchDO`
(`env.LAUNCH`), routes `/api/launch/*`, `/m/<id>`, `/t/<mint>`. Asked for on 2026-10-24 as "one
click: a token on pump.fun, a website, a Telegram group with the bot". **It launches ON pump.fun,
not against it** — pump.fun takes 92% of launchpad revenue (Oct 2026) and ~21,700 tokens a day are
launched there, 79% of which trade only on their first day: creators lack what comes after the
mint, not the mint. So the token goes to pump.fun and everything after it is ours: its page, the
bot, the post, 101 free Tap wars taps.

The flow, and the line it holds — **non-custodial**:
1. The creator fills name, ticker, picture, links, first buy; the page draws the picture to
   512×512 (a small GIF goes as it is).
2. The **token's key is made in the browser** with WebCrypto Ed25519, *not extractable* — not even
   this page's code can copy it — and used for one signature.
3. `/api/launch/meta` stores the picture and the metadata JSON **content-addressed** (the id is the
   SHA-256 of the bytes) in the LaunchDO, served from `/m/<id>.<ext>` immutable with a sandbox CSP,
   or pins them to IPFS when `PINATA_JWT` is set. pump.fun no longer takes uploads from outside.
   No website given → the token's own `/t/<mint>`.
4. `/api/launch/tx` asks **PumpPortal's keyless Local Transaction API** for the create (free;
   PumpPortal keeps 0.5% of the dev buy), then **reads it** (`checkCreateTx`: two signers, the
   creator pays, the token key signs, only the programs a create uses — read off a live one — plus
   Phantom's Lighthouse) and **simulates it** for the creator's balance change. More than the dev
   buy × 1.12 + 0.05 SOL and it refuses; the page shows the measured cost before the wallet does.
5. The **wallet signs first**, then the token key signs the very message the wallet returned (so a
   wallet that adds its own checks still yields a valid transaction); a sign-and-send-only wallet
   gets the token key's signature first. `/api/launch/send` re-checks and wants both signatures.
6. `/api/launch/status` polls; `/api/launch/done` verifies on chain (it landed, it is a pump.fun
   create of this mint), records the launch, and grants the 101-tap head start (`taps` in the answer).
7. The success screen: **Create its Telegram group — bot included** (`startgroup=setup_<mint>`:
   Telegram delivers `/start setup_<mint>` and the bot runs `/setup` for that token with nothing
   typed), Post on X (the page unfurls), its page, Boost, pump.fun.

**A name is all a launch needs, and the links exist before the token does** (2026-10-24, asked as
"it must generate the Telegram, the X and the website in the same moment, so they go into the
token"). pump.fun's metadata cannot change after the create, so every link must be real at signing:
- **Website** `pumpbubble.fun/t/<mint>` — the mint key is made in the browser first, so its page's
  address is known before the launch.
- **Telegram** `pumpbubble.fun/tg/<mint>` — a bot cannot create a group (Telegram's rule), so the
  metadata carries our address, and right after the launch the creator makes the group in one tap
  with `startgroup=launch_<code>`. The **code is one-time and only the creator gets it** (from
  `/api/launch/done`): anybody can add the bot with `setup_<mint>`, but only the creator's group
  becomes the one the token's link opens — otherwise the first stranger to add the bot would own
  the token's Telegram. The bot sets the group up, makes an invite link (`createChatInviteLink`),
  sets the token's picture as the group's and pins a welcome (`bindGroup`); without admin rights
  yet, the bind waits and completes when the bot is promoted. Before that, `/tg/` opens the token
  page with a note.
- **X** `pumpbubble.fun/x/<mint>` — X accounts cannot be made by software (X's rule), so it opens a
  live `$TICKER` search until the creator points it at their account or community. **Changing it
  is signed by the creator's wallet** (`solana:signMessage`; the message is rebuilt server-side,
  minutes-old timestamps only, Ed25519 verified with WebCrypto against the creator from our record
  or pump.fun's). pump.fun's links are frozen at launch; ours can be fixed later.
- **The picture is optional**: without one, the page draws a bubble from the ticker in a colour
  from the name, live as it is typed; the ticker fills itself from the name.

**Every launch gets its own site, `<slug>.pumpbubble.fun`** (2026-10-24, asked as "and the
domain he wants to use"). The slug comes from the ticker or the creator's choice in the form
(availability live from `/api/launch/slug`); a taken name offers `bcat2`… then `bcat-<mint>`; a
list of names (`www`, `api`, `admin`, `launch`, `pumpbubble`…) is never a token's. It is
**reserved for an hour** at `/api/launch/meta` (so the website in the metadata is that address)
and **kept for good** at `/api/launch/done`; only a landed launch's slug serves a page, a lapsed
reservation is free again. `handle()` reads the host first: `www` → the main site, a slug → its
token page (canonical the subdomain, every link back to the main site, pictures relative because
the page's CSP allows images only from its own host — the subdomain serves `/api/img` and the
icons), anything else on a subdomain → the same path on the main site; `/t/<mint>` of a token with
a site redirects there.
- **It needs one DNS record by hand** (Cloudflare's custom domains take no wildcard): AAAA `*` →
  `100::`, proxied. The Worker side is the `*.pumpbubble.fun/*` route in wrangler.toml.
- **`TOKEN_SUBDOMAINS` stays "off" until that record exists** — with it off the form hides the
  address field and launches keep `/t/<mint>` as their website, so no token carries a dead link.
- A creator's own domain (`bcat.xyz`) is the next step: Cloudflare for SaaS custom hostnames, the
  creator buys and points it; buying domains for them would mean taking payments.

**One-click Telegram group** (decided 2026-10-24, waiting on the operator): a bot cannot create a
group, add a person or hand over ownership — `channels.createChannel` and `channels.editCreator`
are user-only, and the transfer needs 2FA plus a password and a session at least 24 h old. The
route is a dedicated "launcher" Telegram *user* account (MTProto, GramJS — the one dependency this
would add) that, after a launch lands, creates the supergroup with the token's picture, adds the
bot as admin (buy alerts for the CA at once), makes the community invite and a one-time owner
link; the creator joins with that link, the bot promotes them, the launcher transfers ownership
and leaves. The two-tap `launch_<code>` flow stays as the fallback. Needs from the operator: a new
number's account with 2FA, its api_id/api_hash from my.telegram.org, a one-time login in his
terminal (the session goes straight into a secret).

`/t/<mint>` works for **any** pump.fun token, not only ours: the token as a lit bubble, market
cap, 24h, curve state, Buy (our swap, 1%), Chart, its own links (https only), the buy-bot link set
up for it, Boost, Share, and "Made with pumpbubble — launch your own token". Every string a minter
typed is escaped; the page has its own strict CSP. The map card's bot link now carries the token
too.

Tested in a browser with a mock Wallet Standard wallet on a funded public address: picture stored,
PumpPortal's create built and passed, simulated cost 0.0188 SOL for a 0.01 dev buy, wallet and
token signatures in their slots, sent (and, the mock signature being fake, never landed).
**The first real launch has not been made** — that takes the operator's wallet and SOL.
`scripts/launch.test.mjs` pins the checks against a real unsigned PumpPortal create
(`scripts/fixtures/pumpportal-create.json`, built for a public address and a throwaway key).

Not built yet: a "launched with pumpbubble" board (`/api/launch/recent` already lists them), a
creator dashboard, AI help with the name and picture, our own launchpad on Meteora DBC (after
traction and a lawyer's opinion — whether a fee-taking launchpad is a CASP service under MiCA is
unsettled).

## The Telegram buybot

`src/tgbot.mjs`, `src/solbuy.mjs`, `src/helius.mjs`. A token community adds the bot to its
group, an admin runs `/setup <contract address>`, and every buy is posted into the group in the
format the communities already know from Bobby, Cherry and Major — with the group's own picture
on it, and four buttons: Chart · Bubble · Buy · **Boost**. The bot is distribution: every alert is
seen by every member, carries the site's name, and puts the Boost button one tap from the people
who buy boosts. `?boost=<address>` on the map opens the boost box with the address resolved, so a
group tapping the button is not asked to paste what it already has.

**Off until `TG_BOT_TOKEN` is set, and then on with nothing else.** Without the token the two
webhook routes do not exist (404, like the console). With it, the next cron tick registers the
Telegram webhook itself. The Helius key is read out of `SOLANA_RPC` when that is a Helius URL, so
turning the bot on adds one secret, not two — and rotating the RPC key rotates this as well.

**Nobody is messaged who did not ask.** This is the rule, and it is the product, not a nicety:

- A **group** is stored only after one of *its admins* ran `/setup`. Admin status is checked
  against `getChatMember`, cached five minutes.
- A **user** is stored only after they pressed /start *and* picked something on the opt-in
  keyboard. There is no list of "everyone the bot has seen". A captcha flow that harvests every
  verified member into a DM list was proposed and refused, because Telegram tracks a bot's block
  rate: blast 50k people who signed up to pass a captcha, 20–40% block it in the first hour, the
  bot is restricted, and the buy feed dies in every group at once. The opt-in list is smaller and
  it survives. The console's broadcast tool sends to that list only, counts recipients before it
  will enable Send, and forgets anyone who has blocked the bot.

**A buy is read off balances, not off a parser's label.** `parseBuys()` takes the raw
transaction — Helius `webhookType: raw`, which is `getTransaction`'s shape — and finds the
**signer whose token balance rose while their SOL balance fell.** That one definition covers the
pump.fun curve, PumpSwap, Raydium, Meteora and Jupiter routes without decoding any of them. The
three things it must *not* call a buy, each with a test:

- a **transfer** — tokens moved, only the fee left the receiver;
- an **airdrop** — tokens arrived, the receiver paid nothing;
- the pool side of a **sell** — tokens up, SOL down, *exactly* a buyer's balance signature,
  because the pool did buy them from the seller. The first version reported it. **A pool never
  signs**; requiring the buyer to be a signer is what tells a buy from the other side of a sell.

`newHolder` is read from the pre-balance, not from whether we had seen the wallet before. SOL
spent is net of the network fee when the buyer paid it — the fee is the chain's, not the token's.
Buys under 0.0005 SOL are rent and wrap round-trips, not purchases.

**What Telegram's refusals mean** (2026-12-23, after reading the whole bot; `sendAlert()`, `dmResult()`,
`scripts/refusals.test.mjs`). Only "kicked / not a member / chat not found" ends a group's setup. It used to
be any "not enough rights", so a group that lets nobody but admins post pictures lost its token, emoji and
captcha on its first alert; now the alert posts as text and `/test` tells the admins why. A 429 is one try;
a dead file id drops only that file; a deleted topic falls back to the main chat; "upgraded to a
supergroup" moves the group. Also from that reading: `/setup` run again kept only half of a group's choices
(`keptChoices()` names every one now — add new settings there); a command addressed to another bot
(`/stop@OtherBot`) is ignored; `/stop` asks first; a failed admin lookup is never remembered as a no;
**topics**: answers go to the topic asked in, and buys to the one `/setup` or 📍 in ⚙️ Settings chose
(`g.thread`); `/status` and `/setup` say when the trade source is down. `/api/tg/status` → `sol.small` /
`sol.refused` / `sol.refusedWhy` explain a buy that was read and not posted, and `tracker` says whether
followed wallets are being heard at all (`watched`, `trades`, `sent`, the last trade, the error).

**A buy is paid in dollars too.** Two of ten live buys were in USDC: `parseBuys()` counted native SOL only,
so they were missed, or posted as the 0.002 SOL a new token account costs. It now counts wrapped SOL as SOL
and USDC / USDT as dollars (`pay`, `paid`, `usd`), and leaves out a buy paid with some other token.

**A block there was no room for is read on the next poll** (`todo` / `owe` in solwatch.mjs). It was let go
as old news, but 28 blocks take eight seconds to read, so the next look spans 48 and a coin that trades
once an hour could lose its one buy to a busier neighbour. After `CARRY_SLOTS` it is let go and counted
(`blocksLost`).

**Zero KV writes per buy.** The free tier allows a thousand writes a day; a busy token does that
many buys before lunch. Config is written at setup, read through a 60s memory cache at alert
time, and a buy touches nothing. Market cap at alert time comes from `resolveAnyToken()` cached
20s per mint. Per group, alerts are capped at 18 a minute (Telegram allows ~20) and the overflow is
**dropped, not queued** — an alert about a buy from three minutes ago is noise, and a queue that
never drains is a memory leak with a delay. Helius retries deliveries it thinks failed, so a
signature is posted once per isolate.

**One look for every token** (2026-12-22, `watch()` in solwatch.mjs). At 00:41 UTC every endpoint refused
the Solana watcher, Alchemy with 429, and no group could get a buy. A poll asked for the signatures of
every mint and pool: 40 Alchemy units each, ~1,900 a poll with 24 tokens, 8–20 million a day against a
free **30 million a month**, 300 units and 15 requests a second. Now a poll is one `getMultipleAccounts`
(20 units, a hundred accounts) over each token's pool balance, and signatures are asked for only where
one moved: a quiet day is ~86,000 units however many groups there are. The accounts come from
`getTokenAccountsByOwner(pool)` and the mint's largest holders (the curve itself before graduation),
four a token, found again twice a day or when one empties. A token with none found is read the old way
once a minute. **Since the same afternoon it needs no key** (`src/solata.mjs`): the live status named the
two refusals — Alchemy "Monthly capacity limit exceeded", PublicNode "Indexed requests require a personal
token" — and PublicNode answers every light read. So the accounts are computed instead of asked for: a
PumpSwap pool and a bonding curve keep their tokens in their associated token account (a hash; both token
programs are tried), the pool a coin will graduate into is known before it exists, and a Raydium v4 pool
names its vault in its own account. Indexed lookups are the last resort and never go to PublicNode. It
takes ten accounts and one transaction a request (`Endpoints.cap` learns the ten from the refusal), a
hopeless endpoint sits out an hour, and what was learned is stored by host. Run from a cloud machine on 23
real coins: all found, buys read 2–6 s after the trade, no refusal at a 5 s pace. **A refusal is one request, not the poll** (the same evening): PublicNode counts by IP and Cloudflare's
IPs are shared, so from the live Worker it refused 2 of 12 single light requests at random, and the first
keyless build — three requests at once, all thrown away when one was refused, a coin's old-way read failing
the poll for everyone, then three minutes of waiting — read nothing. Replayed on real coins with 17% of
requests refused: 7 of 9 polls failed before, 0 of 9 after. Now requests go one at a time (`gentle()`: the
provider's `Retry-After`, else 0.7 s and 1.6 s, eight extra a poll), answered balances are kept, unread ones
go first next time (`st.unread`), and a provider that is only busy is asked again within 45 s. The status
lists each provider's last answer (`endpoints`), also after the object slept. **It was
not enough**: live, PublicNode answers the Worker and refuses the watcher's object every time, naming a
personal token as the way to a higher limit. Moving the object about to find a kinder IP would be dodging
that limit, so the answer is a key of our own: console → **Solana buy alerts** takes one link
(`solrpc.set` → `SolWatch.setRpc`), tries the three things a poll asks for *from the object itself*
(`tryRpc`), stores it in that object's storage only, asks it first, never shows it again, and never uses it
for payments (a dishonest endpoint could report money that never came). Chainstack's free Developer plan
fits: 3M requests a month, 5 a second, no card (read 2026-12-22); `DAY_CU` keeps the watcher under half of
that.
**That plan lists no trades** (found the same night: the console's own test refused the operator's link).
`getSignaturesForAddress` answers 403 "Archive, Debug and Trace requests are not available on your current
plan", while balances, whole blocks and single transactions are served at one unit each. So
`src/solblocks.mjs` reads the trades out of blocks: a balance read says its slot, so whatever moved the
balance is in a block between two reads (4.3 a second, 1.3–6.8 MB of JSON, not parsed unless it names one of
our accounts). Coins whose pools hold *fewer* tokens than before go first, because on active coins nine moves
in ten are sales or arbitrage. A look every 4–5 s, four blocks a second (the plan allows five requests), 28 a
poll; each coin has a share of the day (`SHARE`) and is sampled past it, the day's budget is `DAY_REQ`.
Checked against Solana's own endpoint from a cloud machine: ordinary coins 3 buys of 3, 7–10 s after the
trade; 23 of the busiest coins at once (103 trades in 45 s) 23 buys of 36. `Endpoints.refuse()` remembers a
method a plan leaves out. The console's answer now stays until the next try: it used to vanish after four
seconds, which is how a refused link looked saved. `lastReadS` now moves only when a balance or a trade list came back — a poll that read nothing used to
count as a good one. `DAY_CU` paces the month: ahead of it the watcher reads fewer and slower, never none. A
trade through a small pool that is not among the four is missed. The object sleeps between quiet polls,
so its balances, cursors, back-off and status are stored (`scripts/solobject.test.mjs` runs the real
object that way). `/api/tg/status` → `sol`: `error` now carries the provider's own words, because "slow
down" and "the month is spent" are both 429; `cuToday` is the spend.

**One Helius webhook, many addresses.** Every tracked token adds its mint *and its deepest pool*
to a single address list, rewritten on each `/setup` and `/stop`. The pool matters: some routers
list only the pool in a swap's accounts, so watching the mint alone misses them. A bonding-curve
token has no pool yet and its mint is in every one of its trades. The webhook id is kept in KV so a
redeploy updates it rather than creating a second one, and an empty list deletes it — Helius
rejects a webhook watching nothing.

**Solana buys are polled now, not delivered (2026-10-02).** Helius's free plan is 1,000,000
credits a month and every delivered transaction costs one; the top traders' wallets spent them
(the 371,067 deliveries above), the plan showed *"Service halted. Upgrade plan to restore"* on
2026-10-02 with 18 days to its reset, and from 2026-10-01 ~13:00 UTC no group got a Solana buy.
**Rotating free accounts was asked for and refused** — it is evading the provider's limit, they
link accounts, and the same wallets would drain a second one in days. Instead the `SolWatch`
Durable Object (`src/solwatch.mjs`, `env.SOL`) does for Solana what `EvmWatch` does for EVM: every
4 s (8 s after two quiet minutes) one batched `getSignaturesForAddress` over every followed mint
and pool since the last signature seen at each, then `getTransaction` for the new ones — the same
raw shape Helius delivered, so `parseBuys()` and the alert are unchanged (`onTrade(..., {wallets:
false})`). A first look at an address only stores its cursor, anything older than three minutes
is history, twenty transactions a poll at most (eight where an endpoint refuses batches — the free
plan's fifty subrequests also carry the alerts). Free endpoints in order, a failing one benched a
minute: `api.mainnet-beta.solana.com`, `solana-rpc.publicnode.com` (one getTransaction per batch),
`public.rpc.solanavibestation.com` (one method per batch); dRPC, Ankr, BlockPI, OnFinality, Omnia
and LeoRPC refused without a key. **By 2026-10-05 the keyless three refused Cloudflare too** — Solana's
own "Your IP or provider is blocked", the other two 429 — so the watcher needs a key: `SOL_POLL_RPC`,
or `ALCHEMY_KEY`, which the EVM watchers already read and which now puts Alchemy's Solana endpoint
first as well (one free sign-up for every chain's alerts). While everything refuses it backs off to
three minutes. **Alchemy's free tier refuses part of a batch per item** ("exceeded its compute
units per second capacity"): on 2026-12-05 half of the fourteen address reads in each poll came
back refused, so those tokens' buys waited for a later poll or aged past MAX_AGE_S. `fillLimited()`
re-asks the refused items four at a time with a 400 ms pause, once, for both the signature reads
and the transaction batch; `diag.retried` / `diag.filled` on `/api/tg/status` count it. Cursors older than ten minutes are dropped on load: after the two-day stop PublicNode
answered "Transaction … not found" to the old `until`, and the watcher failed every poll on it. **Probed from a laptop only** — a throwaway probe Worker was not
allowed — so `/api/tg/status` → `sol` (`rpc`, `lastReadS`, `error`) is where Cloudflare's egress
shows. `SOL_POLL_RPC` (secret) puts a keyed URL first; Helius's own RPC is never polled, its
credits are the payments'. `SOL_BUYS = "helius"` in wrangler.toml switches back to the webhook —
exactly one source at a time, or every buy posts twice. In poll mode Helius watches nothing (the
wallet tracker moved to the watcher on 2026-12-23); `syncHelius()` is the one way the webhook changes,
only from a complete read (a failed KV read used to look like an empty list, which deletes the
webhook) and only when the set's hash differs from the one stored with its id — each edit is 100
credits, and the cron used to re-PUT hourly whatever happened.

**Every string a token controls is escaped before it reaches a caption** — ticker, name, the
group's chosen emoji, every social link. The caption is HTML and it is posted into somebody
else's group. `clean()` strips the brackets server-side and `tgEsc()` escapes what is left; links
are kept only when they are `http(s)`, because a minter's "website" field has been `javascript:`.
`scripts/tgbot.test.mjs` covers all of it, and runs the caption end to end so the shape can be
read in the test output.

**What the first real group taught (2026-09-25).** `/setup` on Shurikane answered *"MCap $4,902 ·
bonding curve ⚠️ helius 530 error code: 1016"*, and was wrong in two of three ways:

- **The Helius host was wrong.** `api.helius-rpc.com` does not resolve (Cloudflare 1016 is origin
  DNS); the webhooks API is `api.helius.xyz`. The RPC is on helius-rpc.com, the REST API is not.
  `ensureWebhook()` now also registers the Helius webhook on the cron when mints are tracked and
  none exists, so a group whose setup failed heals without running `/setup` again.
- **"Bonding curve" on a graduated token.** The pool came from DexScreener only, DexScreener 429s
  the Worker, so no pool — and the label keyed off the pool. The pool now comes from pump.fun's own
  record (`pump_swap_pool`), socials too, DexScreener only fills gaps; the label reads pump.fun's
  `complete` flag.
- **The market cap was right, and DexScreener's was not.** The operator expected DexScreener's
  $354K. The PumpSwap pool held **13 SOL against 745M tokens** — about $2K by its own reserves, so
  selling 1% of supply returns ~$20 — while DexScreener priced it from a stream of dust-sized trades
  at 176× the reserve ratio (its "$3M volume" is the same trades). Checked the method on healthy
  pools before trusting it: reserves, DexScreener and pump.fun agree within ~4% on neet, TripleT,
  JEANPHIL and PAID. pump.fun's `usd_market_cap` stays the bot's figure.

**The bot sets up its own Telegram profile** (`BOT_PROFILE`, `ensureProfile`, run from the cron's
`ensureWebhook`): the "/" command lists for private chats, group members and group admins (Telegram
shows only the most specific scope, so every member command is repeated in the admins' list), the
text of an empty chat ("What can this bot do?", ≤512), the profile line (≤120), the Menu button,
and the admin rights it asks for in groups (what the guard needs) and channels (posting). Applied
once per hash of that object, kept in KV `tg:profile`; edit any text and the next tick re-applies.
Its profile photo (`public/bot-avatar.jpg`, the P bubble) goes up **only on a bot with none** —
Bot API 10.3's `setMyProfilePhoto`, a multipart upload — so a picture set in BotFather is never
overwritten. Nothing has to be done in BotFather. Asked for as "when I enter the bot everything
must be clear": the private chat is now a four-line menu with buttons, Help is one tap down and
edits in place, a pasted token offers Buy and Chart before the shop, and anything typed that is not
a command or an address gets a pointer back instead of silence. `scripts/botux.test.mjs` drives
all of it against a fake Telegram, including that every command in the menu gets an answer.

**Settings are buttons.** `/settings`, the `/setup` reply and `/status` carry a ⚙️ panel —
media, emoji, minimum buy, dollars per emoji, test alert, links, stop — one message edited in place
(`settingsView`, `onSettings`), admins only, callback data `cfg:<what>[:<index>]` with choices as
indexes into fixed lists, never free text. Media is set by replying to the bot's upload prompt
(`MEDIA_PROMPT`, `force_reply` with `selective` and a mention of whoever tapped, so the reply box
does not open for the whole group); the `/media` caption still works. Links stay typed commands —
a button cannot collect a URL.

**The guard: join captcha, welcome, clean joins** (`src/guard.mjs`, the `GroupGuard` Durable
Object, ⚙️ Settings → 🛡 Guard). Asked for so a group running the buybot does not also need
Safeguard. It is Safeguard's *join captcha*, not its portal — their own docs call that mode "not
as secure as a portal, however it can stop spam", and that is the claim here too: a new member is
muted on arrival (`restrictChatMember`, all false) and unmuted by tapping the emoji the message
names, out of eight; two wrong taps or the clock (2 / 5 / 10 min) remove them with a 60-second ban
that lifts itself, so a real person can rejoin. The answer index never travels in a button.
Passing lifts the mute with all permissions true, which Telegram defines as "back to the group's
defaults", not more. The welcome replaces the previous one (the DO returns the id to delete), and
clean joins deletes the "joined"/"left" lines. Joins arrive twice — the service message and a
`chat_member` update, the only signal in groups that hide join messages — so the DO ignores a
repeat inside 90 seconds; `ensureWebhook` re-registers the webhook when `chat_member` is missing
from its `allowed_updates`, because Telegram only delivers it when asked for by name.

**The captcha is on by default** (2027-01-01, asked as "admins don't turn on captcha … we losing a lot of users on DM list …
turn it on automatically, so they can just turn off"; `src/captcha.mjs`, `scripts/captcha.test.mjs`).
- **From a group's first `/setup`**, said in the reply with *Turn captcha off* under it, and that people who verify get our news.
  No rights yet: `guard.auto = 'wait'`, and it turns on when the bot is made an admin. Telegram allows it only in supergroups.
- **Nobody is removed by it** (`kick: false` with `dm`, `keeps()`): they read, and write once they verify. A captcha from before
  2027 has no `kick` and still removes. Every *Verify* button is one link, so old messages come down and a raid gets five, not
  hundreds. **Every mute ends by itself after 7 days** (`until_date`), so taking the bot out leaves nobody muted for good; switching it
  off lets everybody go (`release()`, the rest by the object's clock).
- **It gives way to Rose, Safeguard…**: seen among the admins (`getChatAdministrators` with `return_bots`, `otherGuard()`), or when
  another bot mutes a newcomer (`secondGuard()`). Never when an admin switched ours on by hand (`guard.auto` absent).
- **Not asked**: whom an admin added, and by default whom another bot let in. Somebody already muted when they walk in is left muted:
  leaving and coming back used to be a way out of an admin's mute.
- **Groups from before are offered it, never switched**: console → Bot & groups → *Offer it to the other N* (the ready message
  *🛡 Captcha*; its button's link is `captcha:on`, which `fill()` turns into a tap only an admin may make), a line in `/setup`, and the
  first reminder of `postsTick`. Muting people in somebody else's group unasked is how a bot gets thrown out. A group whose admin
  turned it off is not asked again (`capState()` → `no`).

**Why a Durable Object, again:** a pending captcha needs a clock (the alarm removes whoever let it
expire) and a raid is a hundred joins a minute, which KV's free writes cannot take. One DO per group
(`idFromName(chatId)`), SQLite-backed like the arena, migration `v2-guard`. **Nobody is stored who
did not stay**: a pending entry lives until it is answered or expires; there is no member list.
Switching the captcha or the cleaner on checks the bot's own rights first (`missingRights`) and
says what is missing — a captcha the bot cannot enforce mutes nobody.

**Latency is measured, not claimed.** Each posted buy logs `{ev:'buy-alert', latencyS}` — block
time to message sent — and `/status` in the console carries the median and p90 of the isolate's
last hundred. Read it with `wrangler tail` before comparing the bot to Bobby.

**Base, Ethereum and Robinhood Chain** (`src/evmbuy.mjs`, the `EvmWatch` Durable Object, one per
chain). `/setup 0x…` finds the chain where the token trades deepest (or the one named after the
address), takes up to four pools priced in ETH/WETH or a dollar stablecoin from DexScreener *once*,
reads `decimals()` and `totalSupply()`, and from then on the chain's watcher polls those pools'
Swap events every 4s (Base, Robinhood) or 12s (Ethereum, one block) with one batched `eth_getLogs`
— no DexScreener at alert time, which matters because DexScreener refuses the Worker. Market cap is
the trade's own price × supply; measured against DexScreener on live buys: $97.95M vs $97.67M,
$28.81M vs $28.78M. The buyer is the transaction's signer (`eth_getTransactionByHash`), because
routers and v4's PoolManager sit between the pool and the wallet. EVM alerts do not claim
"New Holder" — nothing here knows whether the wallet held before.

Five Swap formats, every topic read off a real transaction first: Uniswap v2, Solidly (Aerodrome
classic), Uniswap v3 (also Aerodrome CL, Ramses, "up"), Pancake v3 (also "giga"), and Uniswap v4 —
the PoolManager singleton, pool id in topic 1, Robinhood's at `0x8366…0951` read off the chain.
**The signs differ and that is the trap**: v3 reports the pool's delta, v4 the swapper's (checked
on a real Robinhood swap — −0.0026 ETH equal to the tx value, +114M tokens equal to the transfer),
v2 and Solidly carry In and Out. A transaction that buys and sells the same token is a route
through it and is not posted. Robinhood Chain trades mostly on v4 (14 of 30 sampled pairs), in
native ETH or USDG (6 decimals).

**Robinhood makes a block every 0.1 s**, measured (1,000 blocks in 101 s) — the first guess of
0.25 s made the latency estimate read 45–50 s when delivery was ~5 s. Its public RPC is fresh
(head 1–2 s old) but answers 429 to bursts; the watcher backs off, and `ALCHEMY_KEY` (one key
serves all three chains, as a secret) replaces the public endpoints. The watcher keeps its last
block in memory and saves once a minute, skips ahead rather than posting history after a restart,
and drops any chat whose group no longer follows the token. `/api/tg/status` shows each watcher's
token count, last read and last error.

**Boosts and ads are sold inside the bot too, through the same system.** A private chat with the
bot (`/start`, `/boost`, `/ads`, a pasted contract address, or the ⚡ Boost button on any alert,
which now deep-links to `t.me/<bot>?start=boost_<address>`) shows the three boost tiers and two ad
slots; a tap calls `/api/boost/order` through `ctx.self` — the site's own route, so one order
system, one gold-share cap, one unique-amount match, one sweep — and replies with the exact SOL and
the treasury to copy, and a *Check* button that runs the sweep. Buyers are told when the cron's
sweep finds their payment (`notify` on the order; only a bot-originated order may carry one, or a
web caller could point paid-notices at anyone). Rate limits key on the Telegram user.

Two ad products, `AD_TIERS` in boosts.mjs, prices the operator's to change: **Map ad** (a rail slot,
four at a time, lands in the same `ads` list the console writes) and **Buy-alert ad** (one line
under every buy alert in every group, one at a time, list `alertads`). Full inventory **queues**
rather than refusing (`adSchedule`, up to seven days out), so tomorrow's slot sells today. **The ad
is always the token itself** — ticker, name, and its own page (our `/s/` for Solana, DexScreener for
EVM) — never free text or a typed link, so nobody can buy a phishing line under every alert. While
the alert slot is unsold the line sells itself ("Your token here, under every buy").

Adding ads exposed a real bug: the pending record dropped the order's `kind`, so a bid paid after
its tab closed was swept in as a zero-hour boost and the bid never landed. `addPending` keeps
`kind` now.

**The mass DM — built on the second ask, with the conditions that protect the bot**
(`src/audience.mjs`, the `AudienceDO`, console → Mass DM). The first answer was no (harvesting
group members through a disguised verify, and selling DMs to that list); the operator asked again,
citing Major and similar bots, and it is his product. What was built:

- **Everyone who presses Start is on the list**, and is told so at that Start (`DISCLOSURE`:
  "adds you to pumpbubble updates — new launches, trending tokens and sponsored drops. /stop or 🔕
  any time"). `/stop`, 🔕 on the menu, and the **Unsubscribe button on every mass DM** remove them;
  a blocked or deleted account is forgotten on the next send.
- **Growth comes from 🛡 Guard → Verify in private chat**: a new member's captcha opens in a chat
  with the bot (`t.me/<bot>?start=v_<chat>`), the options are the same pending challenge
  (`peek`), and that Start is what makes them reachable. Telegram gives a bot no other way to DM
  a group member. The group's settings page says what the mode does.
- **The send lives in the Durable Object**, paced at 25 messages per 1.1 s tick by its alarm —
  under Telegram's ~30/s — so it runs to the end with the console closed, resumes by key cursor, and
  never sends one person the same job twice. One send at a time; Stop cancels it.
- **Paid DM blasts ($199, `AD_TIERS.dm`) wait for the operator.** They are bought in the bot's
  shop like any ad, land in KV `dmads` as `review`, and go out only on *Approve & send* in the
  console; *Decline* leaves a refund to the operator. The message is the token and nothing it
  typed, marked "Sponsored", with its chart and bubble buttons.

The risk that remains is the one that was the reason for the first no: a bot whose DMs get reported
is restricted by Telegram, and a restricted bot stops posting buys in every group at once. The
disclosure and the one-tap way out are what keep the block rate down — do not remove them to
"grow faster".

**Smart Buy, the Tap wars head start, and the wallet tracker — the answer to "why us, when there
are many buy bots".** Three things nobody else's bot can do, because they come from the map's own
data (asked for as "we need to give value — help people earn, find big traders to track and copy;
they can't copy them inside the pump.fun app"):

- **🧠 SMART BUY** on a group's alert when the buyer is one of pump.fun's top traders by realized
  profit (`src/smartset.mjs`: the Smart money tab's three boards as a wallet lookup, each wallet at
  its best rank, ten-minute cache): *"@CookerFlips, #3 on pump.fun this week by profit banked"*.
- **📣 TOP CALLER BUY** when the buyer is one of the week's top fifty callers — the KOLs, by the
  Calls tab's own ranking (`topCallers()`, the CallersDO's weekly board, ten-minute cache): *"@Bean,
  #2 caller on pump.fun this week — 63% of their 16 calls hit 2×"*. Asked for as "show if a top
  trader or KOL bought this token". A wallet that is both gets both lines.
- **Tap wars head start**: every token set up with the bot enters the arena with 101 taps
  (`BOT_BONUS`, 500 until 2026-12-10), once per token ever (`Arena.grant`, server-side, no address
  limits, decays like any tap) — a tenth of a free rail slot, so the community taps for the rest.
- **Wallet tracker** (private chat: 👛 Wallet tracker, 🧠 Follow top traders, `/track WALLET name`,
  `/untrack`, `/wallets`; a pasted address that is no token is offered as a wallet). Followed
  wallets are read by the Solana watcher (below); pump.fun's best ten join them only while somebody
  follows them or a channel posts them, refreshed hourly as the boards turn over. A swap is read off balances from the wallet's side (`parseWalletSwaps`: it signed, SOL
  native-or-wrapped, USDC or USDT one way, exactly one token the other; token-for-token routes are left out
  rather than guessed). Buys and sells arrive with **⚡ Copy buy**. Follows live in the AudienceDO
  (`w:<user>`, `f:<wallet>`, `sm:<user>`), ten per person; unsubscribing from the mass DM does not
  touch them, `/stop` or blocking the bot does. Twenty alerts a minute per person at most.
- **Followed wallets are watched by their money** (2026-12-23, `src/solwallets.mjs`). The tracker rode
  Helius, whose credits had run out ("max usage reached"), and nobody was told: three people and one
  wallet heard nothing. Now each wallet's SOL, wrapped SOL and USDC balances ride in the watcher's own
  `getMultipleAccounts` (no extra request), and when the money moves the trade is read out of the
  blocks between two looks. Money and not transactions, because of eight transactions naming the #1
  trader none was his: dust and copies, which move nothing. A top trader's move under 0.9 SOL is not
  looked into. Limits: 24 wallets (`/track` says when it is full), 15,000 blocks a day for all of them
  and 10,000 before the top traders stop, charged apart from the coins and read after them, so a
  trader who never stops cannot silence a group. Trades that do not fit in an alarm's fifty requests
  wait in `wq` for the next. The console's "last trade" is the watcher's `wtradeAt`; until 2026-12-29 it was
  the audience object's clock, which moves only for wallets followed by name, and one quiet wallet read as a
  tracker dead for 63 hours. Against Solana's own list from a cloud machine: three ordinary wallets
  3 of 3, 6–14 s after the trade; twelve bots trading non-stop, 25 of 48.
- **The public Smart money channel** (console → Smart money channel): top traders' buys of 0.5 SOL
  or more, posted with Copy buy — the free alpha feed that brings people to the bot. The console
  checks the bot is an admin there before saving.

**What the full-code review of 2026-09-25 fixed** (ten findings, each with a test):
the captcha let a removed member back in unmuted if they rejoined between the 60 s ban and the 90 s
dedupe window (a removal now clears the window); the EVM watcher re-posted up to a minute of buys
after every deploy (it saves its block whenever a poll posted buys); top-trader follows looped over
every follower inside the Helius request and would have sent every add and trim — now entries and
full exits of ≥1 SOL only (`smartSignal`), through the AudienceDO's paced queue (`enqueue`/`drain`),
and only the best 100 (`SMART_WATCH`) ride the webhook, because every one of their transactions is a
billed delivery on the same webhook as every group's buy alerts; the public `/api/tg/status` is
throttled and cached (it asked Telegram and Helius and woke three watchers per hit); the boost quote
looked up existing EVM boosts by the raw pasted address, not the lowercased one; `adSchedule`
counted the console's "until removed" ads as over (a paid Map ad became a fifth slot); the welcome
text used `String.replace` with user text as the replacement (`$'` expanded); removing the bot left
an EVM watcher polling for nobody; the console's four-slot check counted ended and queued paid ads.

**No free gold: free taps instead** (2026-12-10, the operator's call, after MGOB sat gold on the map
with no payment and no taps). The welcome gift — an hour of house gold on a token's first `/setup`
or launch (`welcomeGold`) — is removed: a free gold bubble reads as a paid one, and a map that sells
gold should not hand it out. Now a token's first setup (and a Launch Kit launch) gets **101 Tap wars
taps**, and the group is told so in a message of its own for the members (`tapInvite`, after the
admin's setup reply): what it got, that tapping is free, 1,000 taps → a free ad slot and 5,000 → a
golden bubble, the most taps take the spots and taps fade over a day, and one button —
**👆 Tap for $SYM — free** → `/?source=taps&pin=<address>`. **/tap** (anyone, any time) posts the
same invite with the token's current taps and rank, so an admin can rally the group again.

**Buy wars** (2026-12-23, `src/buywars.mjs`, `warsTick()` / `sendWars()` in tgbot.mjs). Every Solana coin
whose group runs the bot, ranked once a day at 18:00 UTC; each group is told its place, the gap to the
next one and who won, with one picture and ⚡ Make $SYM gold · 𝕏 Share it · Full ranking.
- **The score is `numNetBuyers`** (Jupiter, 24 h): wallets that bought more than they sold. Not buys: one
  coin had 236 buys and one net buyer. Not our own alerts either: they are what one free plan had time to
  read. No figure or under three buyers is no place; a count Jupiter did not answer whole is not posted,
  the next tick tries again until 23:00.
- **Where it runs**: the cron (minute group 3, from 18:00) calls the AudienceDO's `wars` op, which has fifty
  requests of its own; 18 groups a tick, the queue in the store's `tg:wars`, a group taken off it *before* its
  post goes out. The picture is uploaded once and reused by file id. It goes through `sendAlert({ photo })`,
  which never touches the group's own media.
- On by default, `g.wars === false` turns it off (⚙️ Settings), the post and the setup reply say so. The
  console's Buy wars card has the last count, one switch for all, and **Send me a preview**.
- **/wars** (anyone, five-minute memory), `/wars` on the site, `/api/card?kind=wars`. Coins wear green, not
  medals. A boost does not move a place, and the button does not suggest it.
- No prize yet: what a winner should get is the operator's call.

**Setting up is pasting the address** (same day, asked as "make it easier and quicker to set up"):
in a group the bot has not been set up in, an admin who sends a bare contract address sets it up
(`runSetup`, exactly as `/setup <address>`); once a group is set up a pasted address moves nothing,
so members can share links. The join message says so first. In a private chat, a pasted token now
offers **➕ Buy alerts for $SYM in my group** — `startgroup=setup_<address>`, so the bot arrives in
the chosen group already set up, nothing typed. `/setup` still works everywhere.

**Our own links, everywhere a user is** (2026-09-26, X added 2026-09-30): X (`X_PROFILE`,
x.com/pumpbubblefun) and the Telegram group (`TG_COMMUNITY`, t.me/pumpbubble) as round buttons
beside BOOST on every screen (on a phone the live pill gives way so BOOST never leaves the edge),
on the bot's Start menu and in the setup reply, and in the footer of every other page and every
share page; share links carry `via=pumpbubblefun` and the pages `twitter:site`, so each post
credits the account; the bot (t.me/pumpbubblebot, Telegram's add-to-group screen asking for the
guard's admin rights) as "🤖 Free buy bot" in the toolbar and "🤖 Free buy alerts for $X in your
Telegram group" on every token's card; the operator's pump.fun invite (`PUMP_JOIN`) on Solana
cards and the Start menu. **The page has no global `[hidden]` rule** — `#card .join{display:block}`
beat the attribute and put the invite on every card, stocks included, until
`#card .join[hidden]{display:none}`. And `scripts/page-refs.test.mjs` now parses every inline
script: a second `const cb` in `openCard` was a SyntaxError that killed the whole page, and the
text-level checks passed it.

**Copy trading and sniping are deep links, not custody — decided, not deferred.** ⚡ Copy buy opens
the same swap as the Buy button (the referral trading bot when `REF_PROVIDER`/`REF_CODE` are set,
our `/swap` page otherwise). Executing trades for users means holding their keys and money in a Worker; one
bug or breach empties every user at once, and the liability is the operator's. The trading bots
that already do sniping and auto-copy are the execution layer, and they pay referral for the flow.

**Classic is the alert, with the "wow" on top** (2026-10-02). A cleaner *Bubble* style was built
and made the default for a day — the size of the buy by name (🦐 SHRIMP, 🐟 FISH from $100, 🐬
DOLPHIN from $500, 🦈 SHARK from $2,500, 🐋 WHALE from $10,000), a ten-step `█░` meter on a log
scale, the receipt in a quote block in short numbers, six lines where classic takes twelve — and
the operator's verdict on seeing both in his group was "I like the old look, it's classic, but we
need something wow". So *Classic* — the format the communities know from Bobby, one of the group's
emoji per $step — is the default again, Bubble stays one tap away in ⚙️ Settings → 🎨 Style, and
the wow is what Telegram itself can do that other buy bots do not use:

- **The bot reacts to its own alert with Telegram's big animated reaction** (`setMessageReaction`,
  `is_big`), which plays full size for everyone watching the chat: 🐳 for a whale, 💯 when a top
  trader or a top caller bought, 🔥 from $1,000, nothing below that so it stays an event
  (`buyReaction`). A group that limits its reactions simply refuses the call; groups can switch it
  off. (Full-screen *message effects* exist too but Telegram allows them in private chats only.)
- **Whales by the group's own line** ($1K–$25K, default $5,000, `whaleAt`): the headline reads
  `🐳 | SYM WHALE BUY!`, and the alert carries the group's **whale media** — a second GIF or video
  for big buys, set by replying to the bot's 🐳 prompt or with a `/whalemedia` caption, because
  most groups already post with a GIF and want a bigger one for whales. A dead whale-media file
  drops only itself.
- **🐳 Whale test** in the whale page sends a whale-sized test, so a group sees the headline, the
  media and the reaction before a real whale arrives.

Both styles carry the same facts, the same escaped strings and the same buttons; Bubble keeps the
trending rank and short numbers, and a media caption is capped at 1,024 characters either way.

**The buy card** (2026-10-15, `src/buycard.mjs`, the `CardDO`): asked for after a competitor's
alerts (Peak's) arrived with a generated picture per buy — which makes every buy an advert for the
bot that drew it. Ours draws the token as the map draws it (its own art as a lit bubble, a seeded sky
of small ones), the money, what was swapped, market cap, **new holder or how much the position grew**
(`pre` on a parsed buy: gained / pre), its place on the map, and — what no other buy bot knows —
**TOP TRADER BUY / TOP KOL BUY** with the board line on the image. Gold for a whale.
- **A group's own media always wins**; the card is for groups that set none, and ⚙️ Settings → 🎨 Style
  → *Buy card picture* turns it off (`g.card === false`).
- **Rendered in the `CardDO`, never in a Worker request**: 150–500 ms of CPU a card measured in Node,
  where a free-plan Worker request has 10 ms and a Durable Object 30 s. The bot posts the PNG itself
  as a multipart `sendPhoto` (`tgUpload`); the art is kept an hour per URL in the object.
- **A card is never a missed buy**: no renderer, a failed render, or Telegram refusing the upload all
  fall back to the text alert (`scripts/buycard.test.mjs` drives each path against a fake Telegram).
- No emoji on the image (the fonts have none) — badges are drawn shapes; a ticker the
  font cannot draw becomes `$TOKEN`, every string is escaped.

**Standard format first; bubble posts later.** The buy alert's facts are deliberately the ones the
communities compare against, because that is what they judge a buybot by. What is *ours* — rank
changes, milestones, a daily map with their token lit, the Bubble Index — goes out as separate
posts so the buy feed stays clean and the bubble posts read as events. Not built yet.

Solana, Base, Ethereum and Robinhood Chain — see above for how the EVM chains are read.

## Modes

`?mode=graduated` (default) and `?mode=bonding`, cached separately, never mixed — a 24h axis means
nothing to a token forty minutes old.

**Bonding is sorted by `last_trade_timestamp`, not market cap.** Ranking live curves by size
surfaces abandoned ones: by mcap the median age was 104 days with almost nothing trading; by last
trade it is ~12 minutes with everything on screen traded inside the last minute. pump.fun's
`complete=false` parameter is what splits the two feeds.
