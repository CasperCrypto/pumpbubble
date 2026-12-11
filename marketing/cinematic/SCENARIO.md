# pumpbubble.fun — cinematic product film

16:9 · 1920×1080 · 30 fps · 128 BPM (one bar = 1.875 s) · 34 bars ≈ 64 s.
The picture and the score share this timeline: every cut lands on a bar line, every
hit in the music is a cut or a reveal on screen.

Everything on screen is the real product, captured from the running app
(`capture.mjs`), set in 3D and lit. The only drawn UI is the Telegram alert,
labelled *example*. The music is synthesised in `score.py` — nothing to license.

| bars | time | scene | picture | sound |
|---|---|---|---|---|
| 0–4 | 0:00 | **Cold open** | Black, letterboxed. Bubbles drift up in the dark. Three lines, one per bar: *21,700 tokens launch every day.* / *Most are dead by tonight.* / *So which ones matter?* | Sub drone, a boom on each bar, reverse swell into bar 4 |
| 4–8 | 0:07 | **Reveal** | Every bubble rushes to the centre and merges into the mark. Wordmark *pumpbubble* lands. The live map swings up out of the floor in 3D: *The whole market, as living bubbles.* | Impact. Kick and bass enter, arpeggio starts |
| 8–10 | 0:15 | **How to read it** | Camera dives into the map. *SIZE = MARKET CAP* · *COLOUR = MOMENTUM* · 5M 1H 6H 24H | Groove, hats in |
| 10–12 | 0:18 | **Trending** | The flame bubbles, tilted. *TRENDING. ON FIRE.* | Snare roll accent |
| 12–14 | 0:22 | **Any token, one tap** | Token card slides out of the map: market cap, volume, holders, buys vs sells, Buy / Chart / Share | Groove |
| 14–16 | 0:26 | **Go gold** | The Boost window in gold light. *$9 ×1.5 · $49 ×2.4 · $149 ×4.* *Paid size. Honest colour.* | Riser into the drop |
| 16–20 | 0:30 | **DROP: One map. Every market.** | A wall of panels flies past: Crypto, Stocks, Perps, Compute power, Minerals, ETF flows, Fresh, Funding — one label per beat | Full drop: braams, supersaw, impacts |
| 20–22 | 0:37 | **Smart money** | Holdings table; the top row lights up: *13 top traders hold $Punch* | Drop continues |
| 22–24 | 0:41 | **Signals** | *Signals, not guesses.* Volume surge, breakout, buy pressure rows light up | Drop, fill |
| 24–27 | 0:45 | **Buy in one tap** | Phones float in 3D around the swap: *Non-custodial · checked before you sign · Solana, Base, Ethereum, Robinhood Chain* | Lighter groove |
| 27–29 | 0:50 | **Launch, alert, trade** | Launch Kit on the left, a Telegram buy alert (example) on the right with *SMART BUY* | Breakdown, riser |
| 29–34 | 0:54 | **Outro** | Every panel orbits into one sphere, the mark, *pumpbubble.fun — see the market move.* X and Telegram | Final hit, chord tail, last boom |

Rules kept from the product: a boosted bubble is shown as paid; no Pepe; no Congress or
White House names (the disclosure reports may not be used in advertising); numbers on
screen are the app's own reads from the capture.

Build:

```bash
npm run dev            # in one terminal (NODE_USE_ENV_PROXY=1 behind a proxy)
node marketing/cinematic/capture.mjs
python3 marketing/cinematic/score.py
node marketing/cinematic/render.mjs
```
