# Data sources

Where the site's data comes from, and the terms that come with each source. Credits live here
rather than on the pages: the operator wants the main UI clean (2026-10-03), so a source whose
free terms require an on-page credit is not used.

## Insiders tab (`src/insiders.mjs`)

| Data | Source | Terms, as read on 2026-10-03 |
|---|---|---|
| Congress trades (House and Senate) | [CongressInvests API](https://congressinvests.com/), built from the [House Clerk](https://disclosures-clerk.house.gov/FinancialDisclosure) and [Senate eFD](https://efdsearch.senate.gov/) Periodic Transaction Reports | 100 calls a day keyless, no attribution asked; "for informational and research purposes"; no use of the records for commercial solicitation or advertising |
| Trump and ~40 cabinet officials' trades | [Open Cabinet](https://open-cabinet.org/) ([GitHub](https://github.com/tbrown034/open-cabinet), MIT), parsed from the [Office of Government Ethics](https://www.oge.gov/)' OGE 278-T reports | the filings are US government works, no copyright (17 U.S.C. 105); the code is MIT |
| Company insiders' trades and stakes, planned sales, new stakes over 5% | [SEC EDGAR](https://www.sec.gov/edgar/search/), Forms 4 and 144 and Schedule 13D, from its list of filings as they are accepted (`src/wire.mjs`) | public domain; a declared User-Agent and at most 10 requests a second ([fair access](https://www.sec.gov/os/accessing-edgar-data)) |
| Company CIK numbers | the SEC's [company_tickers.json](https://www.sec.gov/files/company_tickers.json) | public domain |
| Stock prices (stakes now, moves since a trade) | Yahoo Finance's chart endpoint, as `src/stockwin.mjs` already uses | keyless |
| Big funds' quarterly holdings (33 managers: BlackRock, Berkshire, Thiel Macro, Carl Icahn, Nvidia, Saudi Arabia's PIF, Harvard…) | [SEC EDGAR](https://www.sec.gov/edgar/search/), Form 13F-HR information tables (`src/bigmoney.mjs`) | public domain; same fair-access rules as Form 4 |
| Coins held by companies (Strategy, BitMine, Strive, DeFi Development, Forward Industries, SharpLink, Bit Digital, Upexi) | SEC EDGAR, their Forms 8-K | public domain |
| El Salvador's bitcoin | the government's own page of its wallets, `bitcoin.gob.sv`; [mempool.space](https://mempool.space/) serves the same list when it is down | an official publication; mempool.space's API is open, rate-limited, asked at most every ten minutes |
| Bitcoin, ether and solana prices for the reserve rows | Yahoo Finance's chart endpoint (`BTC-USD`, `ETH-USD`, `SOL-USD`) | keyless |

**The law on Congress reports**: financial disclosure reports may not be used for a commercial
purpose other than by news and communications media for dissemination to the general public
(5 U.S.C. 13107(c)). The Insiders tab is free to view and nothing paid is attached to it — keep it
that way.

**Not used, and why**: Bargo's free Congress API (its terms require a visible, above-the-fold credit
link wherever the data is shown, and it answered the Worker 429 on its first call); Quiver Quant and
Unusual Whales (they sell this data, and copying their pages breaks their terms); OpenInsider and
SECForm4 (front-ends over the same SEC filings, read here directly); the House Clerk's PTR PDFs
directly (they are encrypted PDFs with CID fonts — possible later, not needed while the API works);
wallets said to belong to a famous person (a name attached to an address does not prove whose it
is, and a wrong one would put a trade in a real person's name); companies whose filings state no
count of their coins in a form that can be read (Twenty One, Trump Media, GameStop, MARA).

## pump.fun tab while pump.fun refuses servers (`src/jupfeed.mjs`)

Since 2026-11-13 pump.fun answers every server request with a Cloudflare challenge (CLAUDE.md →
"When pump.fun refuses servers"). That is respected, not worked around; the same coins are read here:

| Data | Source | Notes, as read on 2026-11-18 |
|---|---|---|
| pump.fun's coins (name, ticker, art, market cap, liquidity, change, volume, holders, audit, organic score) | [Jupiter Tokens API v2](https://dev.jup.ag/docs/token-api) — `lite-api.jup.ag/tokens/v2/{toptrending,toporganicscore}/<interval>`, `/recent`, `/search?query=<≤100 mints>`, filtered to `launchpad: "pump.fun"` | keyless; ~5 requests a second per caller (`x-ratelimit-*`); `JUP_API_KEY` uses `api.jup.ag` with a key of our own. The site already uses Jupiter's API for /swap. **Its API terms have not been re-read for screener use — do that before relying on it long-term** |
| SOL price | `lite-api.jup.ag/price/v3` | as above |
| The established coins kept on the map | `src/pumpseed.mjs`, from Jupiter's verified list, generated offline by `scripts/pumpseed.mjs` | mints only are committed |

## Calls tab: KOLs (`src/kols.mjs`)

| Data | Source | Notes, as read on 2026-10-11 |
|---|---|---|
| Callout rewards per caller (USDC paid, payouts, last paid) | pump.fun's public payout board, `frontend-api-v3.pump.fun/payouts/leaderboard` (top 500, `period` 1d / 1w / 1m or all-time) | keyless, what pump.fun shows on its own rewards page; 30 requests a minute |
| Followers, X handle | pump.fun's public profile, `…/users/<wallet>` | keyless; the same profile pump.fun.com/profile shows |
| A caller's record per window (calls, peaks, 2× rate, what the people who bought through the calls were up or down 24 hours later) | `…/users/<wallet>/callout-stats` | keyless; read at most every six hours per KOL. Replaced `…/callout/list/<wallet>` on 2026-12-22, which answers servers "Client not allowed" and is no longer asked |

Nothing is stored that pump.fun does not publish itself; only the sums across KOLs and the figure per
buy are computed here.

## Cards tab (`src/cards.mjs`) — switched off

| Data | Source | Terms, as read on 2026-10-22 |
|---|---|---|
| Gacha machines: price, odds, stock, expected value, instant-buyback share | [Collector Crypt](https://docs.collectorcrypt.com/gacha/api) `gacha.collectorcrypt.com/api/machines` | see below |
| Pulls (card, insured value, machine, buyer, storefront) and top-tier pulls | Collector Crypt `…/api/getAllWinners?count=200` (and `&epic=true`) | see below |
| Machine art | Collector Crypt's own images (gacha site and its Vercel blob store), through our image proxy | Collector Crypt's |
| Card photos | the resized copy on Helius's image CDN (`cdn.helius-rpc.com/cdn-cgi/image/width=160,…`) that Collector Crypt's API carries as `cdn_uri`; full size from Collector Crypt's CloudFront as the fallback | the photos are Collector Crypt's |

**Why it is off (`CARDS_TAB = "off"`)**: Collector Crypt's [Terms of Service](https://collectorcrypt.com/terms-of-service)
(revised 2026-06-09) cover its "application programming interfaces" and grant a licence to the
content "solely for User's personal use" unless the company expressly authorises use "for User's own
commercial purposes". They also bar using "any robot, spider, or other automatic device … including
monitoring or copying" and commercially exploiting content displayed on the service. The endpoints
are documented publicly, and the company posts "Our APIs are open. Come chat with our team about
hosting our Gachas on your site". That reads as willing, but it is not written permission.
**Turn it on only after Collector Crypt says yes in writing**: being asked 2026-10-22, alongside the
partner API key. Card art is of third-party trading cards (Pokémon, One Piece, sports). The tab is
called "Cards" and uses no franchise logos.

## Charts tab and the /why pages (`src/why.mjs`, `src/whyevents.mjs`, `scripts/why-auto.mjs`)

| Data | Source | Notes, as read on 2026-12-30 |
|---|---|---|
| Five years of daily closes: Bitcoin, Ether, Solana, S&P 500, Nvidia, Anthropic, gold, US crude, the dollar index, the US 10-year yield (and Brent and GLD, for contract days) | Yahoo Finance's spark endpoint, one request | keyless, as the Stocks tab uses |
| Rate decisions and their dates | the [Federal Reserve](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm)'s statements, checked against its open-market table | US government, public domain |
| Inflation (12-month CPI) and jobs, on the day they came out | the [Bureau of Labor Statistics](https://www.bls.gov/schedule/): release schedule, flat files, the jobs reports as first published, and its RSS feeds for new ones | public domain; its API's daily quota is not worked around |
| Nvidia's and Anthropic's results | SEC EDGAR, Forms 8-K (item 2.02), revenue from XBRL | public domain, declared User-Agent |
| What traders expect of the Fed (`src/odds.mjs`, `/fed-odds`, the Calendar) | 30-day fed funds futures, Yahoo's spark endpoint, one request; the odds are our own arithmetic, the way the futures are usually read | keyless, as the gold and oil futures beside them |
| The second opinion on it | Hyperliquid's own Fed market (`outcomeMeta`, `l2Book`) | its Terms of Use (last updated 15 June 2026, read in a browser 2026-12-30) say nothing against showing prices; about 10,000 contracts open, so never the headline |
| Everything else that happened | written by hand from the page each row links to; nothing is copied but the fact, the day and our own wording | links only |

Looked at and not used for odds: Polymarket (Terms of 11 August 2026, §4.2: its data is not for redistribution without written
agreement) and Kalshi (its data terms, read 2026-12-06); **both are also on the Polish Finance Ministry's register of illegal
gambling domains** (hazard.mf.gov.pl, Polymarket since 8 January 2025, read 2026-12-30), so no prices, links or widgets of theirs;
Jupiter's prediction API (Polymarket's prices again); Manifold (play money, commercial use needs permission); Metaculus
(non-commercial); CME FedWatch (licensed). Hyperliquid's price markets ("Bitcoin at $45,000 before 1 January"): real, but with a few
dollars on one side, so their middle price says nothing.

Looked at and not used: FRED (its terms restrict storing and republishing), Wikipedia's current-events pages as a feed (too much
noise), news APIs (paid, or free for personal use only).

## Research tab (`src/desk.mjs` and the files it reads with)

| Data | Source | Terms, as read on 2026-12-31 |
|---|---|---|
| What funds hold in futures | [CFTC, Commitments of Traders](https://publicreporting.cftc.gov) (Traders in Financial Futures; Disaggregated) | US government work, public domain; keyless |
| What the best traders hold | Hyperliquid's public leaderboard and accounts | as the Liquidations tab |
| Big tech's spending, sales, buybacks | SEC XBRL `companyconcept` | public domain; a declared User-Agent and at most 10 requests a second |
| Their purchases and stakes | typed by hand in `src/bigtech.mjs`, each row linking what was read | facts, in our words |
| Money raised, IPO filings | SEC Form D, S-1, F-1, 424B4 (`browse-edgar`, the daily index) | as above |
| Y Combinator launches, deal headlines | Hacker News' public search (`hn.algolia.com`) | keyless; titles and links |
| AI models rising | Hugging Face `api/models` | keyless; names and links |
| Prices | Yahoo Finance's spark endpoint | as Charts |
| US gas in storage | EIA, `ir.eia.gov/ngs/wngsr.json` | US government work, public domain |
| Oil tankers through the straits | [World Monitor](https://www.worldmonitor.app) `data/v2/chokepoints`, computed from the IMF's PortWatch | **CC BY 4.0: the credit is in the view's fine print and must stay** |
| Oil a strait carries in a normal year | EIA, World Oil Transit Chokepoints (first half of 2025) | public domain |
| Forecasts and report lines | `src/reports.mjs`, typed by hand, each number linking what was read | facts, in our words, never a report's own text |
| New papers | RSS of the Federal Reserve, the ECB and NBER | titles and links only |

**Not used, and why**: **Y Combinator's own directory** (and the open copies of it): its terms forbid robots, data
mining and commercial use. **EIA's weekly oil report** (`ir.eia.gov/wpsr`): answers servers "Access Restricted".
World Monitor's red / amber / green status: it rests on an editorial baseline, so only its measured ratio is shown.
Crunchbase, PitchBook, Dealroom: sold. IMF, OECD, IEA, McKinsey and WEF pages refuse servers, so a report is listed
only when its figures could be read somewhere.

## Compute tab (`src/compute.mjs`)

| Data | Source | Terms, as read on 2026-10-07 |
|---|---|---|
| GPU rental price per hour | [Akash](https://akash.network/pricing/gpus/) console API, `console-api.akash.network/v1/gpu-prices` — providers' own bids on the Akash chain, weighted by GPUs on offer | keyless; the console is open source; no reuse restriction found |
| Compute tokens | CoinPaprika, as the Crypto tab | keyless free tier |
| Compute companies | Nasdaq's screener, as the Stocks tab | keyless |
| Token logos | the projects' own logos, from CoinGecko's image host, through our image proxy | the marks are the projects' |

**Not used, and why**: Vast.ai (its terms forbid its prices in "any index, benchmark, pricing index,
price-comparison database"); RunPod (its terms forbid access "through automated or non-human
means"); Ornn's index, OCPI (its free tier may not be displayed publicly without a signed agreement
— ask them); gpurentalprices.com, FastGPU and gpu.ai (CC BY 4.0 — a visible credit, which the main
UI does not carry); Silicon Data and CME settlement prices (licensed); Kalshi's GPU markets (no
trading to read a price from).

## Launch Kit (`src/launch.mjs`)

| Data / service | Source | Terms, as read on 2026-10-24 |
|---|---|---|
| pump.fun create transactions | [PumpPortal Local Transaction API](https://pumpportal.fun/creation) (`/api/trade-local`) | keyless; creation free, 0.5% on the dev buy (their fee page) |
| Simulation, sending, confirmation | Solana JSON-RPC (Alchemy when `ALCHEMY_KEY` is set) | the RPC provider's terms |
| Metadata and images | stored by us at `/m/<id>`, or [Pinata](https://pinata.cloud) when `PINATA_JWT` is set | ours / Pinata's free plan |

## Compute tab → Map (`src/computemap.mjs`, `public/compute-map.js`)

The map carries one small line of sources at the bottom of its panel — the operator approved that on
2026-10-18 ("small source text at bottom"), which is what lets the CC BY sources below be used.

| Data | Source | Terms, as read on 2026-10-19 |
|---|---|---|
| GPU providers, positions, GPUs, models | [Akash](https://akash.network/) console API, `console-api.akash.network/v1/providers` (positions are its IP geolocation) | keyless; no reuse restriction found |
| Industrial electricity, Europe | [Eurostat nrg_pc_205](https://ec.europa.eu/eurostat/databrowser/view/nrg_pc_205/default/table), 70–150 GWh/year, excl. VAT | reuse with the source acknowledged |
| Industrial electricity, US states | [U.S. EIA, Electric Power Monthly, table 5.6.B](https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_b) | US government work, public domain |
| Euro → dollar | [ECB reference rates](https://data.ecb.europa.eu/) (monthly averages) | free reuse with the source acknowledged |
| Wholesale power, JP KR IN AU BR SG CH | [Global Day-Ahead Electricity Price Dataset](https://zenodo.org/records/16284828) (Zenodo, 2025) | CC BY 4.0 |
| Industrial electricity, United Kingdom | [DESNZ table 3.4.2](https://www.gov.uk/government/statistical-data-sets/gas-and-electricity-prices-in-the-non-domestic-sector), Very Large band (70–150 GWh/yr, Eurostat's band), incl. Climate Change Levy, excl. VAT; `scripts/uk-power.mjs <xlsx>` each quarter | Open Government Licence v3.0, credited in the map's sources line |
| Critical minerals: production 2024–25, reserves, US import reliance, export controls | [USGS Mineral Commodity Summaries 2026 data release](https://www.usgs.gov/data/mineral-commodity-summaries-2026-data-release) (doi:10.5066/P1WKQ63T, ScienceBase 696a75d5d4be0228872d3bf8); `scripts/minerals.mjs` each February | US government work, public domain |
| Mines and plants on the Minerals layer | company sites and Wikipedia, one link per site in `src/mineralsites.mjs` | facts only, nothing copied |
| Wholesale day-ahead, 28 European countries (36 zones), live | [Energy-Charts](https://api.energy-charts.info/) (Fraunhofer ISE), data from Bundesnetzagentur \| SMARD.de — read by the ComputeDO a few zones at a time, each at most every 20 h; a 7-day average per zone | CC BY 4.0, credited in the map's sources line |
| Grid carbon intensity, low-carbon share | [Ember](https://ember-energy.org/) via [Our World in Data](https://ourworldindata.org/electricity-mix) | CC BY 4.0 |
| Published tariffs: China (30 provinces), South Korea, Québec, Ethiopia, Paraguay | each utility's or regulator's own figure, read where `scripts/tariffs.mjs` links it (China Briefing's compilation of the provincial schedules; KEPCO's SEC filing; Hydro-Québec's 2026 filing as reported; Ethiopian Electric Power's miner tariff as reported; ANDE's 220 kV tariff as reported) | facts, each with its source |
| GPU utilization by model | Akash console API, `/v1/gpu-breakdown` | keyless |
| Bitcoin reward, price, hashrate | [mempool.space](https://mempool.space/docs/api) public API | free, keyless |
| Miner specs (TH/s, J/TH) | Bitmain's published specifications for the Antminer S21 family | facts |
| Country outlines | [Natural Earth](https://www.naturalearthdata.com/) 1:110m via world-atlas 2.0.2 | public domain (world-atlas: ISC) |
| Country codes (build time only) | [i18n-iso-countries](https://www.npmjs.com/package/i18n-iso-countries) code table | MIT |
| Cloud regions | AWS, Google Cloud and Azure's own region lists | facts, compiled by hand |
| AI megaprojects | company announcements and trackers, linked per project in `src/datacenters.mjs` | facts, each with its source |

**Not used, and why**: the IEA's End-Use Prices (~150 countries — the only global industrial price
set, and sold under licence); GlobalPetrolPrices (its data is reported as CC BY-NC-ND — not for a site
that sells ads); Climatescope (it says "open data" and "All Rights Reserved" on the same page);
World Bank Doing Business electricity prices (CC BY, but 2019 — before the energy crisis, so wrong
today); from the Zenodo set, Chile (unit not confirmed), Ontario (HOEP leaves out the Global
Adjustment) and Great Britain (stops in 2020).

## ETF flows tab (`src/etfflows.mjs`)

| Data | Source | Terms, as read on 2026-12-03 |
|---|---|---|
| **Bitcoin, keyless**: daily net flow per US spot Bitcoin ETF and the day's total, every session since 2024-01-11; total net assets | [The Commoner Bitcoin ETF Tracker by TFTC](https://www.tftc.io/bitcoin-etf-flows) — `data.json` (open file, ~210 KB) | **CC BY 4.0** ([methodology, "License and how to cite"](https://www.tftc.io/bitcoin-etf-flows/methodology)): reuse allowed, commercial included, with credit. The credit is printed in the ETF tab's own footnote (not the map's UI), linked, with the licence. Its history is Farside's (to mid-July 2026) and SoSoValue's after |
| With a key, every asset: daily net flow, net assets, cumulative flow, premium per US spot crypto ETF; each asset's daily totals | [SoSoValue Open API](https://sosovalue-1.gitbook.io/sosovalue-api-doc) — `/etfs`, `/etfs/summary-history`, `/etfs/<ticker>/history` | a key from sosovalue.com/developer/dashboard (approval-gated); 100,000 requests a month, 20 a minute. The docs publish no terms, attribution or commercial-use page — **ask SoSoValue or re-read when the key is granted** |

**Not used, and why**: Farside Investors (its pages answer servers with a Cloudflare challenge, and
it publishes no reuse terms); CoinGlass (paid API); SoSoValue's keyless dashboard endpoints (behind a
challenge, and not the API they offer); issuers' own sites one by one (Grayscale and ARK answer bot
challenges, Fidelity 400, Invesco 406, VanEck redirects, iShares' "CSV" link returns its HTML page —
and twenty sites would be twenty parsers). TFTC publishes Bitcoin only; there is no open Ether file
(its `/ethereum-etf-flows/` paths 404), so Ether and the rest still need the SoSoValue key.

## Backups and the calendar's schedules (`src/backup.mjs`, `src/releases.mjs`)

| Data | Source | Terms, as read on 2026-12-21 |
|---|---|---|
| Stock prices, the day's change, volume | Yahoo Finance's spark endpoint | unofficial and undocumented, as the chart endpoint already used; no licence to redistribute |
| Which companies there are, share counts (once a day) | Nasdaq's stock screener | keyless; refuses Cloudflare at times (520 from about 2026-12-17) |
| Crypto prices when CoinPaprika refuses | Hyperliquid `info` (`metaAndAssetCtxs`), its oracle price | keyless, as the Perps tab |
| CPI, PPI, jobs report, JOLTS dates | [Bureau of Labor Statistics](https://www.bls.gov/schedule/2027/home.htm), the yearly schedule page | US government work, public domain; asks automated readers to identify themselves |
| GDP, PCE, trade dates | Bureau of Economic Analysis, `release_dates.json` | US government work, public domain |
| Retail sales, durable goods, housing dates | [Census Bureau](https://www.census.gov/economic-indicators/calendar-listview.html) | US government work, public domain |

**Two sources the site already uses are free for personal use only, and need the operator's decision:**

- **CoinPaprika** (Crypto, Compute's coins): its free plan is "Personal use
  only"; commercial use starts at $99 a month and asks for a visible "Powered by CoinPaprika".
- **DefiLlama** (Chains, Launchpads, Prediction, on-chain casinos, Crypto's 1M and 1Y): its free API is
  for personal, non-commercial use and bars republishing the data without permission, with liquidated
  damages of up to $100,000 a violation written into the terms. **Ask for written permission.**

**Not used, and why**: DexPaprika (ranks a whole chain in one request, but its free tier is
non-commercial and wants a visible credit); CoinLore (DOGE missing, USDe at three times its size);
Alpha Vantage (25 requests a day); Finnhub (personal use only); Forex Factory's weekly file (its terms
page answers 403, so they could not be read). **No free source that permits it lists upcoming
earnings**, so that view is empty while Nasdaq refuses.
