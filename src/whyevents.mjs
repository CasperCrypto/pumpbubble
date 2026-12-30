/* ==========================================================================
   pumpbubble.fun — Charts: what happened, by hand.

   [day, assets it is drawn on, weight, kind, headline, one line, source, options]

   Every row was looked up before it was written: the day, the wording and the
   page are the source's, never memory's. The rules:
   - say what happened, never that it moved a price. The chart measures the move
     beside it; why is the reader's to judge. (A row of kind `market` is about
     the market itself — a record, a squeeze — and says what the reports said.)
   - `pm` is news from after the New York close: the first session that could
     answer it is the next one, and the chart reads that day.
   - weight 3 is on the chart at every range, 2 from a year in.
   What is official and regular — the Fed, inflation, jobs, Nvidia's results — is
   not here: scripts/why-auto.mjs and src/why.mjs read it from its publisher.
   ========================================================================== */

const COINS = ['btc', 'eth', 'sol'];
const ALL = ['btc', 'eth', 'sol', 'spx', 'nvda', 'gold', 'oil', 'usd', 'us10y'];
const WIKI = 'https://en.wikipedia.org/wiki/';
const FR = 'https://www.federalregister.gov/documents/2025/04/';
const NV = 'https://www.sec.gov/Archives/edgar/data/1045810/';
const pm = { pm: 1 };

export const EVENTS = [
  /* 2022 */
  ['2022-02-24', ALL, 3, 'world', 'Russia invades Ukraine', 'The largest war in Europe since 1945 begins.', WIKI + 'Russian_invasion_of_Ukraine'],
  ['2022-03-09', ['oil'], 3, 'world', 'The UAE calls for more OPEC oil', 'Its ambassador in Washington said it would urge OPEC to produce more.', 'https://www.malaymail.com/news/money/2022/03/10/oil-records-worst-day-since-pandemic-as-uae-calls-for-output-hike/2046520'],
  ['2022-05-09', COINS, 3, 'crypto', 'TerraUSD loses its dollar peg', 'The stablecoin fell to 66 cents that day and collapsed over the week, taking Luna with it.', 'https://fortune.com/2022/05/09/bear-market-bitcoin-crash-29k-terra-stablecoin-ust-loses-peg/'],
  ['2022-06-13', COINS, 3, 'crypto', 'Celsius freezes withdrawals', 'The crypto lender stopped withdrawals, swaps and transfers for every customer.', 'https://www.pbs.org/newshour/economy/bitcoin-prices-plunge-as-major-crypto-lender-halts-operations'],
  ['2022-09-15', ['eth'], 3, 'crypto', 'Ethereum’s Merge', 'The network switched from mining to proof of stake.', 'https://ethereum.org/roadmap/merge/'],
  ['2022-11-08', COINS, 3, 'crypto', 'Binance signs a deal to buy FTX', 'FTX could not meet its customers’ withdrawals. The agreement was non-binding.', WIKI + 'Bankruptcy_of_FTX'],
  ['2022-11-09', COINS, 3, 'crypto', 'The FTX rescue falls apart', 'Binance backed out and FTX stopped processing withdrawals.', WIKI + 'Bankruptcy_of_FTX'],
  ['2022-11-11', COINS, 2, 'crypto', 'FTX files for bankruptcy', 'More than 100 related companies filed with it, and Sam Bankman-Fried resigned.', WIKI + 'Bankruptcy_of_FTX'],
  /* 2023 */
  ['2023-03-10', ['btc', 'eth', 'spx', 'gold', 'usd', 'us10y'], 3, 'company', 'Silicon Valley Bank fails', 'The largest US bank failure since 2008. Regulators took it over.', 'https://www.fdic.gov/news/press-releases/2023/pr23016.html'],
  ['2023-10-07', ['oil', 'gold'], 3, 'world', 'Hamas attacks Israel', 'The war in Gaza begins.', WIKI + 'October_7_attacks'],
  /* 2024 */
  ['2024-01-10', COINS, 3, 'crypto', 'The US approves spot Bitcoin ETFs', 'The SEC let the first ones list. They began trading the next day.', 'https://www.sec.gov/newsroom/speeches-statements/gensler-statement-spot-bitcoin-011023', pm],
  ['2024-04-20', ['btc'], 3, 'crypto', 'Bitcoin halving', 'Block 840,000: the reward for mining a block fell from 6.25 to 3.125 bitcoin.', 'https://mempool.space/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5'],
  ['2024-05-20', ['eth'], 3, 'crypto', 'Ether ETF odds jump from 25% to 75%', 'Bloomberg’s analysts changed their estimate as the SEC asked exchanges to update their filings.', 'https://www.axios.com/2024/05/21/charted-a-surprise-ether-bump-crypto'],
  ['2024-05-23', ['eth'], 2, 'crypto', 'The SEC clears Ether ETFs to list', 'The order covers eight funds. Trading needed one more approval.', 'https://www.sec.gov/files/rules/sro/nysearca/2024/34-100224.pdf', pm],
  ['2024-08-05', [...COINS, 'spx', 'nvda', 'us10y'], 3, 'market', 'Yen trades unwind around the world', 'Japan’s Topix lost 12% in a day as investors who had borrowed in yen sold.', 'https://www.bis.org/publ/bisbull90.pdf'],
  ['2024-11-05', ALL, 3, 'world', 'Trump wins the US election', 'Polls closed that night; markets answered the next day.', WIKI + '2024_United_States_presidential_election', pm],
  ['2024-12-05', ['btc'], 3, 'market', 'Bitcoin passes $100,000 for the first time', 'Hours after Trump picked Paul Atkins to run the SEC.', 'https://www.cbsnews.com/news/bitcoin-price-trump-powell-atkins'],
  /* 2025 */
  ['2025-01-18', ['sol'], 3, 'crypto', 'Trump launches a memecoin on Solana', 'TRUMP went live days before his inauguration.', 'https://www.theblock.co/post/335585/solana-hits-new-all-time-high-dex-tokens-surge-amid-trump-memecoin-frenzy'],
  ['2025-01-27', ['nvda', 'spx'], 3, 'company', 'DeepSeek’s low-cost AI shakes chip stocks', 'Nvidia lost $589 billion of market value in a day, a record then.', 'https://www.tomshardware.com/tech-industry/artificial-intelligence/nvidia-loses-usd589-billion-in-market-cap-broad-stock-plunge-triggered-by-deepseek-ai-release'],
  ['2025-02-21', COINS, 3, 'crypto', 'Bybit is hacked for about $1.5 billion', 'The FBI named North Korea.', 'https://www.ic3.gov/psa/2025/psa250226'],
  ['2025-02-24', ['sol'], 3, 'market', 'Solana slides ahead of a big FTX unlock', 'More than 11 million SOL held by the bankrupt exchange were due for release on 1 March.', 'https://crypto.news/sol-nosedives-below-160-as-ftx-solana-unlocking-looms/'],
  ['2025-03-02', COINS, 3, 'crypto', 'Trump names coins for a US crypto reserve', 'XRP, SOL and ADA first, then BTC and ETH, in two posts on a Sunday.', 'https://www.axios.com/2025/03/02/trump-crypto-reserve-xrp-ada-sol'],
  ['2025-03-03', ['nvda', 'spx'], 3, 'world', 'Trump confirms 25% tariffs on Canada and Mexico', 'They began the next day.', 'https://fortune.com/2025/03/04/nvidia-shares-plunge-9-trump-tariff-crackdown-singapore-ai-server-arrests/'],
  ['2025-03-06', ['btc'], 2, 'crypto', 'The US sets up a Strategic Bitcoin Reserve', 'By executive order, from bitcoin the government had already seized.', 'https://www.whitehouse.gov/presidential-actions/2025/03/establishment-of-the-strategic-bitcoin-reserve-and-united-states-digital-asset-stockpile/', pm],
  ['2025-04-02', ALL, 3, 'world', 'Trump announces tariffs on almost every country', 'The “reciprocal tariff” order, signed after the US close.', FR + '07/2025-06063/regulating-imports-with-a-reciprocal-tariff-to-rectify-trade-practices-that-contribute-to-large-and', pm],
  ['2025-04-06', COINS, 3, 'market', 'The tariff sell-off reaches crypto', 'On a Sunday, with stock markets still closed.', 'https://www.nbcsandiego.com/news/business/money-report/bitcoin-drops-sunday-evening-as-cryptocurrencies-join-global-market-rout/3796536/'],
  ['2025-04-09', ALL, 3, 'world', 'Trump pauses most of the tariffs for 90 days', 'China’s rate went up instead.', FR + '15/2025-06462/modifying-reciprocal-tariff-rates-to-reflect-trading-partner-retaliation-and-alignment'],
  ['2025-04-15', ['nvda'], 3, 'company', 'The US restricts Nvidia’s H20 sales to China', 'Nvidia told investors to expect up to $5.5 billion in charges.', NV + '000104581025000082/nvda-20250409.htm', pm],
  ['2025-04-22', ['btc', 'eth', 'spx', 'nvda', 'gold', 'usd'], 3, 'world', 'Washington softens on China and on the Fed', 'Bessent called the tariff standoff unsustainable; Trump said he would not fire Powell.', 'https://www.npr.org/2025/04/23/nx-s1-5373718/stocks-trump-federal-reserve-jerome-powell-china-tariff'],
  ['2025-05-07', ['eth'], 3, 'crypto', 'Ethereum’s Pectra upgrade goes live', 'It raised staking limits and added new wallet features.', 'https://ethereum.org/roadmap/pectra/'],
  ['2025-05-08', [...COINS, 'spx', 'usd'], 2, 'world', 'The US and UK announce a trade deal', 'The first since the April tariffs.', 'https://www.whitehouse.gov/fact-sheets/2025/05/fact-sheet-u-s-uk-reach-historic-trade-deal/'],
  ['2025-05-12', ['spx', 'nvda', 'gold', 'usd', 'oil', 'us10y'], 3, 'world', 'The US and China cut tariffs for 90 days', 'Agreed at the weekend in Geneva.', 'https://www.whitehouse.gov/briefings-statements/2025/05/joint-statement-on-u-s-china-economic-and-trade-meeting-in-geneva/'],
  ['2025-06-22', [...COINS, 'gold'], 3, 'world', 'The US bombs Iran’s nuclear sites', 'Bombers and submarines hit Fordow, Natanz and Isfahan.', WIKI + '2025_United_States_strikes_on_Iranian_nuclear_sites'],
  ['2025-06-23', ['oil', 'btc', 'eth', 'spx'], 3, 'world', 'Iran fires on a US base in Qatar', 'Oil facilities were left alone, and Trump announced a ceasefire that evening.', 'https://www.thenationalnews.com/business/energy/2025/06/23/qatar-base-oil-prices-iran/'],
  ['2025-07-18', COINS, 2, 'crypto', 'The GENIUS Act becomes law', 'The first federal rules for dollar stablecoins.', 'https://www.whitehouse.gov/briefings-statements/2025/07/fact-sheet-president-donald-j-trump-signs-genius-act-into-law/'],
  ['2025-08-22', [...COINS, 'spx', 'gold', 'usd', 'us10y'], 3, 'fed', 'Powell opens the door to a rate cut', 'At Jackson Hole: the balance of risks “may warrant adjusting our policy stance”.', 'https://www.federalreserve.gov/newsevents/speech/powell20250822a.htm'],
  ['2025-10-10', [...COINS, 'spx', 'nvda'], 3, 'world', 'Trump threatens a 100% tariff on China', 'More than $19 billion of leveraged crypto bets were wiped out by the next day, the most ever (CoinGlass).', 'https://www.axios.com/2025/10/14/trump-tariffs-china-crypto'],
  ['2025-10-21', ['gold'], 3, 'market', 'Gold drops the day after a record', 'Reports put it down to investors taking profits and a stronger dollar.', 'https://www.kitco.com/news/off-the-wire/2025-10-21/gold-track-biggest-daily-drop-2020-profit-taking-stronger-dollar'],
  ['2025-12-03', ['eth'], 2, 'crypto', 'Ethereum’s Fusaka upgrade goes live', 'More room for the networks built on top of it.', 'https://ethereum.org/roadmap/fusaka/'],
  /* 2026 */
  ['2026-01-20', ['spx', 'nvda', 'gold', 'usd', 'btc', 'us10y'], 3, 'world', 'Trump threatens tariffs over Greenland', 'Eight European countries were named. Wall Street’s first session since the threat.', 'https://www.kitco.com/news/off-the-wire/2026-01-20/wall-street-ends-lower-amid-global-selloff-trump-greenland-tariff'],
  ['2026-01-30', ['gold', 'usd', 'us10y', 'btc', 'spx'], 3, 'fed', 'Trump picks Kevin Warsh to run the Fed', 'Seen as tougher on inflation than others in the running.', 'https://www.axios.com/2026/01/30/kevin-warsh-silver-price-today-gold'],
  ['2026-02-03', ['gold'], 3, 'market', 'Gold has its best day since 2008', 'Buyers came back after two days of heavy losses.', 'https://www.thestar.com.my/business/business-news/2026/02/03/gold-set-for-biggest-daily-gain-since-2008-after-two-session-rout'],
  ['2026-02-05', COINS, 3, 'market', 'Bitcoin breaks below $70,000', 'Reports describe leveraged traders forced to sell while tech shares and metals fell too.', 'https://abc7.com/post/bitcoin-plunges-lowest-level-october-2024-heres-what-know/18549331/'],
  ['2026-02-06', ['nvda', 'spx'], 3, 'company', 'Nvidia’s CEO says demand is “through the roof”', 'The Dow closed above 50,000 for the first time.', 'https://finance.yahoo.com/news/chip-stocks-soar-nvidia-ceo-204556636.html'],
  ['2026-02-20', ['spx', 'usd', 'gold', 'us10y', 'btc'], 3, 'world', 'The Supreme Court strikes down most of Trump’s tariffs', 'Six to three: the emergency-powers law does not allow them.', 'https://www.nbcnews.com/business/markets/us-stocks-jump-scotus-strikes-trump-tariffs-rcna259907'],
  ['2026-02-28', ALL, 3, 'world', 'The US and Israel go to war with Iran', 'Supreme Leader Khamenei was killed on the first day. The Strait of Hormuz was soon blocked.', 'https://www.pbs.org/newshour/world/u-s-and-israel-launch-a-major-attack-on-iran-trump-says-supreme-leader-khamenei-killed'],
  ['2026-03-06', ['oil'], 3, 'world', 'US oil passes $90 as Hormuz stays shut', 'Kuwait began cutting output because it had run out of places to store crude.', 'https://gcaptain.com/us-oil-posts-biggest-weekly-gain-ever-as-iran-war-rages-on'],
  ['2026-03-09', ['oil', 'spx', 'gold'], 3, 'world', 'Trump says the Iran war will end “very soon”', 'Said late in the US day; oil had passed $100 that morning.', 'https://www.timesofisrael.com/oil-prices-plunge-after-trump-predicts-quick-end-to-middle-east-war/', pm],
  ['2026-03-12', ['oil'], 3, 'world', 'Tankers are attacked with Hormuz still shut', 'Two were hit in Iraqi waters.', 'https://www.semafor.com/article/03/12/2026/oil-prices-rise-above-100-again-over-strait-of-hormuz-attacks'],
  ['2026-03-19', ['gold'], 3, 'market', 'Gold sinks on fears of higher rates', 'War had lifted oil, and with it the outlook for inflation.', 'https://www.nationthailand.com/business/trading-investment/40064022'],
  ['2026-03-23', ['oil', 'spx', 'gold', 'btc'], 3, 'world', 'Trump puts off strikes on Iran’s power plants', 'A five-day suspension, he said, after productive talks.', 'https://www.semafor.com/article/03/23/2026/oil-prices-drop-as-trump-delays-strikes-on-iran'],
  ['2026-03-30', ['spx', 'nvda', 'gold', 'oil'], 3, 'world', 'Report: Trump is ready to end the Iran war', 'Even with Hormuz largely closed, the Wall Street Journal reported.', 'https://fortune.com/2026/03/31/stock-market-sp-500-dow-jones-nasdaq-brent-crude-price-wall-street-iran-war-trump/', pm],
  ['2026-04-01', ['oil', 'spx', 'gold'], 3, 'world', 'Trump promises more strikes on Iran', 'An evening address, with no date for the war’s end.', 'https://www.semafor.com/article/04/02/2026/oil-prices-surge-over-more-iran-war-uncertainty', pm],
  ['2026-04-07', ALL, 3, 'world', 'The US and Iran agree a two-week ceasefire', 'It was tied to reopening the Strait of Hormuz.', 'https://www.ogj.com/general-interest/economics-markets/news/55369471/oil-prices-plunge-as-iran-war-tensions-ease-amid-tentative-hormuz-reopening', pm],
  ['2026-04-14', ['oil'], 3, 'world', 'Hopes of a second round of US–Iran talks', 'The first round, in Islamabad, had collapsed.', 'https://www.arabnews.pk/node/2639848'],
  ['2026-04-17', ['oil', 'spx', 'btc'], 3, 'world', 'Iran opens the Strait of Hormuz', 'To commercial ships, during a truce in Lebanon.', 'https://worldoil.com/news/2026/4/17/iran-reopens-strait-of-hormuz-as-oil-prices-retreat-from-recent-highs/'],
  ['2026-05-20', ['oil'], 3, 'world', 'Trump says Iran talks are in the “final stages”', 'Traders stayed wary of how the talks would end.', 'https://www.thestar.com.my/business/2026/05/21/oil-slides-as-trump-says-us-iran-talks-in-final-stages'],
  ['2026-07-13', ['oil', 'gold'], 3, 'world', 'The US says it will blockade Iran’s whole coast', 'Ports and oil terminals included, starting the next day.', 'https://www.kitco.com/news/off-the-wire/2026-07-13/oil-9-one-month-high-us-says-it-will-blockade-entire-iranian-coastline'],
  ['2026-07-27', ['oil'], 3, 'world', 'The US and Iran pause their attacks', 'Both sides had stopped striking, reports said.', 'https://www.fox5ny.com/news/oil-prices-ease-us-iran-strikes'],
  ['2026-08-05', ['gold'], 3, 'market', 'Gold jumps as the dollar and yields fall', 'Trump also spoke of “very good discussions” with Iran.', 'https://www.kitco.com/news/off-the-wire/2026-08-05/gold-climbs-over-3-weaker-dollar-eyes-mideast-developments'],
  ['2026-08-19', COINS, 3, 'market', 'The US Treasury doubles some bond buybacks', 'The SEC also proposed new rules for crypto offerings that day.', 'https://theblock.co/news/markets/2026-08-19-bitcoin-69000-ether-jumps-treasury-buybacks-sec-crypto-proposal-fuel-market-rally-412248'],
  ['2026-08-20', COINS, 3, 'market', 'The largest short squeeze on record', 'CoinShares’ words: traders who had bet on a fall were forced to buy.', 'https://coinshares.com/insights/research-data/market-update-20-08-2026/'],
  ['2026-08-28', ['btc', 'eth', 'sol', 'spx', 'gold', 'usd', 'us10y'], 2, 'fed', 'Warsh’s first Jackson Hole speech as Fed chair', 'He put getting inflation right first.', 'https://www.federalreserve.gov/newsevents/speech/warsh20260828a.htm'],
  ['2026-09-21', ['btc'], 3, 'market', 'Bitcoin ETFs take in $999 million', 'Their biggest day of 2026.', 'https://www.advisorperspectives.com/articles/2026/09/21/bitcoin-jumps-over-84-800-etf-flows-turn-positive'],
  ['2026-09-23', ['us10y'], 3, 'market', 'The 10-year rate hits its highest since 2007', 'After strong data on US business activity.', 'https://www.semafor.com/article/09/23/2026/us-10-year-treasury-yield-reaches-19-year-high'],
  ['2026-10-22', ['us10y', 'spx'], 3, 'market', 'Money moves from stocks into US bonds', 'Tech and AI shares were sold off.', 'https://investinglive.com/forex/us-10-year-yields-fall-near-5-level/'],
  ['2026-11-02', ['oil'], 3, 'world', 'Qatar mediates between the US and Iran', 'Both sides signalled they were open to talking.', 'https://www.nationthailand.com/news/world/40073041'],
  ['2026-11-04', ['oil'], 3, 'world', 'Hopes rise for an end to the Iran war', 'Investors weighed a possible end to the fighting.', 'https://www.staradvertiser.com/2026/11/04/breaking-news/oil-tumbles-9-as-investors-eye-possible-end-to-iran-war/'],
  ['2026-11-05', ['spx', 'nvda'], 3, 'world', 'AI stocks sink after the midterm elections', 'Investors weighed what Democrats’ wins could mean for AI rules and data centers.', 'https://www.foxbusiness.com/markets/stocks-nov-5-2026'],
  ['2026-11-12', ['nvda', 'spx'], 3, 'company', 'Jensen Huang resigns as Nvidia’s CEO', 'Finance chief Colette Kress took over for the time being.', NV + '000104581026000082/nvda-20261111.htm'],
  ['2026-11-19', ['ant'], 3, 'company', 'Anthropic starts trading on Nasdaq', 'Sold at $83 a share, it closed its first day at $97.17.', 'https://thenextweb.com/news/anthropic-shares-close-17-above-their-ipo-price-on-first-day-of-trading'],
  ['2026-11-20', ['nvda', 'spx', 'ant'], 3, 'company', 'Report: the SEC is looking at Nvidia’s accounting', 'Reuters cited two people. The SEC would not comment, and an inquiry is not a finding.', 'https://decrypt.co/383744/nvidia-shares-sink-to-52-week-low-after-report-sec-is-probing-accounting'],
  ['2026-11-20', ['btc', 'eth', 'sol', 'spx', 'gold', 'us10y'], 3, 'market', 'AI stocks sink and the Nasdaq loses 5%', 'Crypto, gold and US rates fell the same day.', 'https://investinglive.com/news/investinglive-americas-fx-news-wrap-20-nov-stocks-get-hammered-as-nasdaq-plunges-5-28/'],
  ['2026-11-23', ['nvda', 'spx', 'ant'], 3, 'company', 'Jensen Huang returns as Nvidia’s CEO', 'The board brought him back eleven days after he left.', NV + '000104581026000090/nvda-20261122.htm'],
  ['2026-11-30', ['ant'], 3, 'company', 'Anthropic is about to join MSCI’s indexes', 'MSCI added it from 1 December. AI stocks rose together that day.', 'https://fool.com/investing/2026/11/30/why-anthropic-stock-is-up-today'],
  ['2026-12-02', COINS, 3, 'crypto', 'The NSA urges a faster move to quantum-safe encryption', 'Eight tech companies backed the call. No break of Bitcoin’s own cryptography has been confirmed.', 'https://thequantuminsider.com/2026/12/02/nsa-faster-post-quantum-crypt'],
  ['2026-12-03', COINS, 3, 'crypto', 'Cloudflare’s CEO on the warning: “Do not ignore this”', 'He said the company had been briefed and could not give the details yet.', 'https://forklog.com/en/how-ai-fears-triggered-a-bitcoin-sell-off/'],
  ['2026-12-03', ['ant'], 2, 'company', 'Anthropic is picked for the Nasdaq-100', 'Announced in the evening, for 21 December.', 'https://news.bgov.com/artificial-intelligence/anthropic-to-join-nasdaq-100-index', pm],
  ['2026-12-05', COINS, 3, 'crypto', 'Anthropic and OpenAI say they warned Washington promptly', 'They were working with officials on what to release and when.', 'https://forklog.com/en/how-ai-fears-triggered-a-bitcoin-sell-off/'],
  ['2026-12-09', ['btc'], 2, 'crypto', 'Bitcoin developers outline a post-quantum plan', 'Backup signatures that a quantum computer could not forge.', 'https://theblock.co/newsletters/the-daily/2026-12-09-anthropic-claude-cryptography-bitcoin-developers-outline-post-quantum-plan-more-crypto-news-451620'],
  ['2026-12-17', ['nvda', 'spx', 'ant'], 3, 'market', 'AI stocks bounce back', 'Reports name no single cause. Nvidia had halved since its October high.', 'https://investinglive.com/stocks/us-stocks-surge-in-one-of-the-biggest-rallies-of-the-year-nasdaq-up-4-1/'],
  ['2026-12-21', ['ant'], 3, 'company', 'Anthropic joins the Nasdaq-100', 'A month after its first day of trading.', 'https://news.bgov.com/artificial-intelligence/anthropic-to-join-nasdaq-100-at-annual-index-review'],
  ['2026-12-22', COINS, 3, 'crypto', 'Anthropic publishes work on quantum-safe crypto', 'Rough notes on how blockchains could upgrade. Short sellers closed their bets, reports said.', 'https://news.bloomberglaw.com/crypto/bitcoin-surges-after-anthropic-research-on-quantum-threat'],
  ['2026-12-23', ['ant'], 3, 'company', 'Jefferies repeats Anthropic as a top pick', 'After the company released new Claude models.', 'https://fool.com/investing/2026/12/23/why-anthropic-stock-surged-today'],
];
