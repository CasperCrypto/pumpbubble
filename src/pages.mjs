/* ==========================================================================
   pumpbubble.fun — pages written to be found (the boards). /market and /board
   live in seo.mjs; these are the leaderboards and the KOL pages.

   The map is a canvas and its tables are drawn by JavaScript, so a crawler
   that reads HTML finds almost nothing (measured on /market's first version:
   196 indexable words on the homepage, not one coin name). These pages carry
   each board as server-rendered text: a one-paragraph answer with the
   numbers in it, the table, how it is measured, and the questions people
   type. Search engines index them; AI assistants that search the web (ChatGPT
   search reads Bing, Claude and Perplexity their own crawlers) quote them —
   which is what "showing up in ChatGPT" actually means.

   Rules: answer first, with a date; every number is measured and says how;
   every string a stranger controls (usernames, tickers) is escaped; no page
   claims more than its data (a missing record is a dash, never a zero).
   ========================================================================== */

import { unpack, biggest, onDay, byBar } from '../public/js/whycalc.mjs';
import { stepName, pctOf } from './odds.mjs';
import { mostRead } from './kols.mjs';

export const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const ORIGIN = 'https://pumpbubble.fun';

export function money(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e4) return '$' + Math.round(v / 1e3) + 'K';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(v).toLocaleString('en-US');
}
export const mult = x => (x == null || !Number.isFinite(+x) || +x <= 0) ? '—' : (+x >= 10 ? Math.round(+x) : (+x).toFixed(+x < 1 ? 2 : +x >= 2 ? 1 : 2)) + '×';
export const pct = x => (x == null || !Number.isFinite(+x)) ? '—' : Math.round(+x * 100) + '%';
export const chg = x => (x == null || !Number.isFinite(+x)) ? '—' : (+x >= 0 ? '+' : '−') + Math.abs(+x).toFixed(Math.abs(+x) >= 100 ? 0 : 1) + '%';
export const count = n => (n == null || !Number.isFinite(+n)) ? '—' : +n >= 1e6 ? (+n / 1e6).toFixed(1) + 'M' : +n >= 1e4 ? Math.round(+n / 1e3) + 'K' : Math.round(+n).toLocaleString('en-US');
export const day = now => new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function median(xs) {
  const a = xs.filter(x => x != null && Number.isFinite(+x)).map(Number).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/* A URL-safe name for a KOL's own page. pump.fun usernames are letters,
   digits and underscores in practice; anything else is dropped, never encoded. */
export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 40);

/* The pages. `src` is the feed each reads, `say` is its line on /data, and `top`
   puts it in the navigation: with all of them there nobody read any. */
export const PAGES = [
  { path: '/insiders', nav: 'Insider trades', src: null, top: 1, grp: 'Who is buying', say: 'What Trump, Congress, CEOs and famous investors bought and sold, and how late they said so.' },
  { path: '/fund-bets', nav: 'Hedge fund bets', src: null, grp: 'Who is buying', say: 'Where hedge funds are bullish or bearish: 15 markets, once a week.' },
  { path: '/perp-traders', nav: 'Perp traders', src: null, grp: 'Who is buying', say: 'What the 100 best traders of the month on Hyperliquid hold: long or short.' },
  { path: '/bitcoin-etf-flows', nav: 'Bitcoin ETF flows', src: null, top: 1, grp: 'Who is buying', say: 'Money into and out of the US spot Bitcoin ETFs, by day and by fund.' },
  { path: '/big-tech-spending', nav: 'Big Tech spending', src: null, grp: 'Why markets move', say: 'What Amazon, Alphabet, Microsoft, Meta, Oracle, Nvidia and Apple spend on data centers, and what they buy.' },
  { path: '/why/bitcoin', nav: 'Why it moved', src: null, top: 1, grp: 'Why markets move', say: 'The biggest days of Bitcoin, stocks, gold and oil, with what was in the news.' },
  { path: '/fed-odds', nav: 'Fed odds', src: null, top: 1, grp: 'Why markets move', say: 'The odds of the next Fed decision, from US rate futures.' },
  { path: '/price-predictions', nav: 'Price predictions', src: null, top: 1, grp: 'Why markets move', say: 'What banks expect for 2027, and how wrong they were about 2026.' },
  { path: '/oil-tankers', nav: 'Oil tankers', src: null, grp: 'Why markets move', say: 'How many tankers pass Hormuz, Suez, Malacca and Panama, against a year ago.' },
  { path: '/gpu-prices', nav: 'GPU prices', src: null, grp: 'Why markets move', say: 'What an hour of an H100 or RTX 4090 costs on an open market.' },
  { path: '/kols', nav: 'KOL rewards', src: 'kols-all', top: 1, grp: 'Memecoins', say: 'What pump.fun pays its KOLs, and what their followers made or lost.' },
  { path: '/callers', nav: 'Top callers', src: 'callers-weekly', grp: 'Memecoins', say: 'Who called coins that really doubled this week.' },
  { path: '/traders', nav: 'Top traders', src: 'traders-weekly', grp: 'Memecoins', say: 'Pump.fun traders by profit they really took.' },
  { path: '/trending', nav: 'Trending', src: 'trending', top: 1, grp: 'Memecoins', say: 'The coins trading hardest for their size right now.' },
  { path: '/robinhood', nav: 'Robinhood Chain', src: 'robinhood', grp: 'Memecoins', say: 'The tokens of Robinhood Chain, clones removed.' },
  { path: '/wars', nav: 'Buy wars', src: null, grp: 'Memecoins', say: 'Communities ranked each day by how many people bought.' },
  { path: '/bot', nav: 'Buy bot', src: null, top: 1, grp: 'Free tools', say: 'Free buy alerts for a Telegram group.' },
  { path: '/ai', nav: 'For ChatGPT & Claude', src: null, grp: 'Free tools', say: 'Ask ChatGPT, Claude or Cursor about any of this and get today’s numbers.' },
];
/* one page a chart: /why/nvidia answers "why did Nvidia drop" with the days and what happened on them */
export const WHY = { bitcoin: 'btc', ethereum: 'eth', solana: 'sol', 'sp-500': 'spx', nvidia: 'nvda', anthropic: 'ant', gold: 'gold', oil: 'oil', 'us-dollar': 'usd', 'us-10-year-rate': 'us10y' };
export const isSeoPath = p => p === '/data' || p === '/privacy' || PAGES.some(x => x.path === p) || /^\/insider\/[a-z0-9-]{2,40}$/.test(p) || (p.startsWith('/why/') && Object.hasOwn(WHY, p.slice(5))) || /^\/kol\/[a-z0-9_-]{1,40}$/.test(p);

const STYLE = `:root{--bg:#070910;--ink:#eef2f8;--dim:#8a93a6;--line:rgba(255,255,255,.10);--mint:#28e08c;--mint2:#3df09b;--gold:#f5c542;--rose:#ff4d6d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.65 ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--mint2)}.wrap{max-width:1080px;margin:0 auto;padding:0 16px 80px}
header{padding:26px 0 6px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.mark{width:26px;height:26px;border-radius:50%;display:block;background:#000;box-shadow:0 0 22px rgba(40,224,140,.45)}
.wordmark{font-weight:700;font-size:19px;letter-spacing:-.02em;text-decoration:none;color:var(--ink)}
nav{margin-left:auto;display:flex;gap:14px;flex-wrap:wrap;font-size:13px;font-weight:600}nav a{color:var(--dim);text-decoration:none}nav a:hover,nav a.on{color:var(--ink)}
h1{font-size:clamp(26px,4.6vw,40px);line-height:1.12;letter-spacing:-.03em;margin:18px 0 10px;font-weight:700}
h2{font-size:21px;font-weight:700;letter-spacing:-.02em;margin:40px 0 10px}h3{font-size:16px;font-weight:600;margin:20px 0 4px}
p{max-width:72ch}.lede{font-size:17px;color:#c9d1de}.muted,.updated{color:var(--dim)}.updated{font-size:12px}
.cta{display:inline-block;margin:14px 0 4px;padding:12px 20px 14px;border-radius:14px;background:#28e08c;color:#04170d;box-shadow:inset 0 -3px 0 #129a5b;font-weight:700;text-decoration:none}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:22px 0}
.stat{border:1px solid var(--line);border-radius:14px;padding:12px 14px;background:rgba(255,255,255,.03)}
.stat b{display:block;font-size:22px;font-weight:700;letter-spacing:-.02em}.stat>span{font-size:12px;color:var(--dim)}
.tw{overflow-x:auto;border:1px solid var(--line);border-radius:14px;margin-top:12px}
table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
th,td{padding:9px 10px;text-align:right;border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap}
thead th{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);border-bottom:1px solid var(--line)}
th.n,td.n{text-align:left}td.r,th.r{color:var(--dim);width:40px}td.n small{display:block;color:var(--dim);font-size:12px}
small.p{display:none}td.dl{white-space:normal;min-width:260px}
@media(max-width:600px){.w,${[3, 4, 5, 6, 7, 8, 9].map(i => `.h${i} td:nth-child(${i})`).join(',')}{display:none}small.p{display:block;color:var(--dim);font-size:12px}td.n,td.dl,td.am{white-space:normal;min-width:0;overflow-wrap:break-word}td.am small{white-space:nowrap}.tw th,.tw td{padding-left:7px;padding-right:7px}.tw table{font-size:13.5px}.tw tr>:first-child{padding-left:14px}.tw tr>:last-child{padding-right:14px}}
@media(max-width:350px){.tw table{font-size:12.5px}small.p,td.n small{font-size:11px}}
.up{color:var(--mint2)}.dn{color:var(--rose)}.mid{color:var(--gold)}
.faq h3{margin-top:18px}.faq p{margin:4px 0 0;color:#c9d1de}
footer{margin-top:52px;padding-top:20px;border-top:1px solid var(--line);color:var(--dim);font-size:13px}`;

/* Google Analytics on these pages and the map (public/ga.js), off until GA_ID is set.
   The id is checked: it goes into the page as it is. */
let GA = '';
export function setGa(id) { GA = /^G-[A-Z0-9]{4,16}$/.test(String(id || '')) ? String(id) : ''; return GA; }
export const gaTag = () => (GA ? `<script src="/ga.js" data-id="${GA}" defer></script>` : '');

export function layout({ path, title, desc, h1, lead, stats = [], body = '', method = '', faq = [], jsonld = [], live, ogImage, now, ctaText, dated = true, fresh = 'refreshed continuously on the live board' }) {
  const url = ORIGIN + path;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'pumpbubble.fun', item: ORIGIN + '/' },
      { '@type': 'ListItem', position: 2, name: h1, item: url }] },
    ...(faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : []),
    ...jsonld,
  ];
  /* `<` in JSON-LD would end the script element early: a username could carry it */
  const ldText = ld.map(o => JSON.stringify(o).replace(/</g, '\\u003c')).map(t => `<script type="application/ld+json">${t}</script>`).join('\n');
  const link = p => `<a href="${p.path}"${p.path === path ? ' class="on"' : ''}>${esc(p.nav)}</a>`;
  const navHtml = PAGES.filter(p => p.top).map(link).join('') + link({ path: '/data', nav: 'All data' });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<link rel="alternate" type="text/markdown" href="${url}.md" title="This page as Markdown">
<link rel="icon" href="/favicon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="pumpbubble.fun">
<meta property="og:url" content="${url}"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(ogImage || ORIGIN + '/og.jpg')}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@pumpbubblefun">
<meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(ogImage || ORIGIN + '/og.jpg')}">
<style>${STYLE}</style>
<link rel="stylesheet" href="/glass.css">
${ldText}${gaTag()}
</head>
<body><div class="wrap">
<header><a href="/" aria-label="pumpbubble.fun"><img class="mark" src="/mark.png" alt="" width="26" height="26"></a><a class="wordmark" href="/">pumpbubble.fun</a><nav>${navHtml}</nav></header>
<h1>${esc(h1)}</h1>
<p class="lede">${lead}</p>
<a class="cta" href="${esc(live)}">${esc(ctaText || 'Open the live board →')}</a>
${dated ? `<p class="updated">Updated <time datetime="${new Date(now).toISOString()}">${esc(day(now))}, ${new Date(now).toISOString().slice(11, 16)} UTC</time> · ${esc(fresh)}</p>` : ''}
${stats.length ? `<div class="stats">${stats.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>` : ''}
${body}
${method ? `<h2>How this is measured</h2>${method}` : ''}
${faq.length ? `<h2>Questions</h2><div class="faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}</div>` : ''}
<footer>pumpbubble.fun — live bubble maps and leaderboards for crypto: memecoins, crypto, stocks, and who is buying. Free to use; not financial advice.<br>
${[...PAGES, { path: '/data', nav: 'All data' }].map(link).join(' · ').replace(/ class="on"/g, '')} · <a href="/market">Crypto market</a> · <a href="/partners">Partners &amp; API</a> · <a href="https://x.com/pumpbubblefun" rel="noopener">X</a> · <a href="https://t.me/pumpbubble" rel="noopener">Telegram</a> · <a href="/privacy">Privacy</a> · <a href="/llms.txt">llms.txt</a></footer>
</div></body></html>`;
}

/* a column whose head carries `w` is for wide screens: a phone gets the rest, without a sideways scroll */
export const table = (head, rows) => `<div class="tw"><table class="${head.map(([, c], i) => (/\bw\b/.test(c || '') ? 'h' + (i + 1) : '')).filter(Boolean).join(' ')}"><thead><tr>${head.map(([h, c]) => `<th class="${c || ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const who = t => t.xh ? `${esc(t.sym)}<small>@${esc(t.xh)}</small>` : esc(t.sym);
/* what a KOL's buyers made: null until somebody bought through a call */
const made = k => (k && k.tails > 0 && k.tailPnl != null ? k.tailPnl : null);
export const signed = v => (v == null ? '—' : (v < 0 ? '−' : '+') + (Math.abs(v) < 1 ? '$0' : money(Math.abs(v))));
const madeTone = v => (v == null ? '' : v < 0 ? 'dn' : 'up');

/* ---------------------------------------------------------------- KOLs */
export function kolsPage(tokens, now = Date.now()) {
  const rows = (tokens || []).filter(t => t && t.kol);
  const withRec = rows.filter(t => t.kol.n);
  const paid = rows.reduce((s, t) => s + (t.kol.paid || 0), 0);
  const top = rows[0];
  const medPeak = median(withRec.map(t => t.kol.medPeak));
  const medHit = median(withRec.map(t => t.kol.hit2));
  const fol = mostRead(rows.map(t => t.kol)) ? rows.filter(t => t.kol.tails >= 100 && made(t.kol) != null) : [];
  const lost = fol.length ? fol.reduce((s, t) => s + made(t.kol), 0) : null;
  const buys = fol.reduce((s, t) => s + t.kol.tails, 0);
  const losing = fol.length ? fol.filter(t => made(t.kol) < 0).length / fol.length : null;
  const lead = top
    ? `As of ${esc(day(now))}, pump.fun has paid the ${rows.length} biggest earners on its callout-rewards board <b>${money(paid)}</b> in USDC. The #1, <b>${esc(top.sym)}</b>, has received <b>${money(top.kol.paid)}</b> over ${esc(String(top.kol.payouts || 0))} payouts.`
      + (lost != null ? ` The people who bought through their calls ${lost < 0 ? 'lost' : 'made'} <b class="${madeTone(lost)}">${money(Math.abs(lost))}</b> together, counted 24 hours after each of ${count(buys)} buys: ${pct(losing)} of these KOLs cost their followers money. The median call peaked at ${mult(medPeak)}.` : '')
    : 'The board is filling — open the live board for the current numbers.';
  const body = `<h2>pump.fun KOLs by callout rewards</h2>
<p class="muted">Ranked by what pump.fun has paid, all time. Followers made is what everyone who bought through the KOL's calls was up or down, together, 24 hours after buying.</p>
${table([['#', 'r'], ['KOL', 'n'], ['Rewards'], ['Payouts', 'w'], ['Followers', 'w'], ['Followers made'], ['Calls', 'w'], ['Median peak', 'w'], ['Hit 2×', 'w']],
    rows.slice(0, 100).map(t => { const k = t.kol; const s = slug(t.sym);
      return `<tr><td class="r">${esc(String(t.rank || ''))}</td><td class="n">${s ? `<a href="/kol/${s}">${who(t)}</a>` : who(t)}</td><td class="up">${money(k.paid)}</td><td>${esc(String(k.payouts || 0))}</td><td>${count(k.followers)}</td><td class="${madeTone(made(k))}">${signed(made(k))}</td><td>${k.n == null ? '—' : esc(String(k.n))}</td><td>${mult(k.medPeak)}</td><td>${pct(k.hit2)}</td></tr>`; }))}`;
  return layout({
    path: '/kols', now, live: '/?source=kols', ogImage: ORIGIN + '/api/card?kind=table&source=kols-all&tf=h24',
    title: 'pump.fun KOL leaderboard: callout rewards, followers and how their calls did',
    desc: top ? `pump.fun has paid its top ${rows.length} KOLs ${money(paid)} in callout rewards. #1 ${top.sym}: ${money(top.kol.paid)}.${lost != null ? ` People who bought through their calls: ${signed(lost)} after 24 hours.` : ''} Live.` : 'pump.fun callout rewards leaderboard, live.',
    h1: 'pump.fun KOL leaderboard: who gets paid to call coins',
    lead,
    stats: [[money(paid), `paid to the top ${rows.length} KOLs (USDC)`], [mult(medPeak), 'median peak of their calls'],
      [`<span class="${madeTone(lost)}">${signed(lost)}</span>`, 'what people who bought through their calls made, 24 hours on'], [pct(losing), 'of KOLs whose followers lost money'],
      [pct(medHit), 'of a typical KOL\'s calls reached 2×']],
    body,
    method: `<p>Rewards, payouts and wallets come from pump.fun's own public payout board (callout rewards, paid in USDC). Followers are each KOL's pump.fun followers. For every KOL we read the call record pump.fun publishes: how many calls, the highest multiple the coin reached after each (peak), and the people who bought through the call. Median peak is what a perfect seller got at the middle call. Followers made is pump.fun's own count of what those buyers were up or down 24 hours after buying, added together; somebody who bought through two calls counts twice. Records refresh every six hours; a KOL whose record has not been read yet shows a dash, never a zero.</p>`,
    faq: [
      ['What are pump.fun callout rewards?', 'pump.fun pays users who post "callouts" — public calls on coins they hold — a share of the trading those calls bring, in USDC. The program launched in August 2026; its payout board is public and this page is built from it.'],
      ['Who earns the most from pump.fun callouts?', top ? `As of ${day(now)}, ${top.sym} leads the all-time board with ${money(top.kol.paid)} over ${top.kol.payouts || 0} payouts. The full ranking is above and live on pumpbubble.fun.` : 'See the live board on pumpbubble.fun.'],
      ['Do pump.fun KOL calls make money for followers?', lost != null ? `${lost < 0 ? 'Mostly not' : 'Together, yes'}. Counted 24 hours after buying, the people who bought through the top KOLs' calls ${lost < 0 ? 'lost' : 'made'} ${money(Math.abs(lost))} together over ${count(buys)} buys, and ${pct(losing)} of the KOLs cost their followers money. The median call did peak at ${mult(medPeak)}, so there was a profit for whoever sold in time.` : 'The live board shows each KOL\'s median peak and what the people who bought through their calls made.'],
      ['How often is this updated?', 'The payout board is read every 30 minutes and each KOL\'s call record every six hours. The live board on pumpbubble.fun shows the current numbers.'],
    ],
    jsonld: [{ '@context': 'https://schema.org', '@type': 'Dataset', name: 'pump.fun KOL callout rewards and call record',
      description: 'Callout rewards paid by pump.fun to its top KOLs, with followers and each KOL\'s call record (calls, median and average peak, 2× hit rate, and what the people who bought through the calls made 24 hours later).',
      url: ORIGIN + '/kols', creator: { '@type': 'Organization', name: 'pumpbubble.fun', url: ORIGIN }, isAccessibleForFree: true,
      dateModified: new Date(now).toISOString(), variableMeasured: ['callout rewards (USDC)', 'followers', 'calls', 'median peak multiple', '2× hit rate', 'followers\' profit or loss after 24 hours (USD)'] }],
  });
}

/* One KOL's page. Facts only, in neutral words — the record speaks. */
export function kolPage(t, all, now = Date.now()) {
  const k = t.kol, s = slug(t.sym), name = t.sym;
  const peers = (all || []).filter(x => x && x.kol && x.kol.tails >= 100 && made(x.kol) != null);
  const per = x => made(x) / x.tails;
  const cents = v => (v < 0 ? '−$' : '+$') + Math.abs(v).toFixed(2);
  const peerPer = median(peers.map(x => per(x.kol))), m = made(k);
  const lead = `${esc(name)}${t.xh ? ` (@${esc(t.xh)} on X)` : ''} is #${esc(String(t.rank || '?'))} on pump.fun's all-time callout-rewards board, with <b>${money(k.paid)}</b> paid over ${esc(String(k.payouts || 0))} payouts and ${count(k.followers)} followers on pump.fun.`
    + (k.n ? ` Their median call, of ${k.n}, peaked at <b>${mult(k.medPeak)}</b>.` + (m != null ? ` The people who bought through those calls ${m < 0 ? 'lost' : 'made'} <b class="${madeTone(m)}">${money(Math.abs(m))}</b> together, counted 24 hours after each of ${count(k.tails)} buys.` : '') : ' Their call record is being read — the live board shows it within hours.');
  return layout({
    path: '/kol/' + s, now, live: '/?source=kols',
    title: `${name} — pump.fun KOL record: callout rewards and call performance`,
    desc: `${name}: ${money(k.paid)} in pump.fun callout rewards, ${count(k.followers)} followers.` + (k.n ? ` ${k.n} calls: median peak ${mult(k.medPeak)}, ${pct(k.hit2)} hit 2×${m != null ? `, followers ${signed(m)} after 24 hours` : ''}.` : ''),
    h1: `${name}: pump.fun KOL record`,
    lead,
    stats: [[money(k.paid), 'callout rewards (USDC)'], [count(k.followers), 'followers on pump.fun'], [k.n == null ? '—' : esc(String(k.n)), 'calls'],
      [mult(k.medPeak), 'median peak'], [mult(k.avgPeak), 'average peak'], [pct(k.hit2), 'of calls reached 2×'],
      [`<span class="${madeTone(m)}">${signed(m)}</span>`, 'what people who bought through the calls made, 24 hours on'], [k.tails >= 100 && m != null ? cents(per(k)) : '—', 'per buy']],
    body: `<p class="muted">${peerPer == null ? '' : `For comparison, the typical top KOL's calls returned ${cents(peerPer)} per buy.`} <a href="/kols">See the whole leaderboard</a>.</p>`,
    method: `<p>From pump.fun's public data: its callout-rewards payout board, the KOL's profile, and their call record: the peak after each call, and what the people who bought through it were up or down 24 hours later. Not financial advice; past calls do not predict future ones.</p>`,
    faq: [
      [`How much has ${name} earned from pump.fun callout rewards?`, `${money(k.paid)} in USDC over ${k.payouts || 0} payouts, as of ${day(now)}.`],
      [`Do ${name}'s calls make money for followers?`, k.n && m != null ? `Counted 24 hours after buying, the people who bought through ${name}'s calls ${m < 0 ? 'lost' : 'made'} ${money(Math.abs(m))} together over ${count(k.tails)} buys. The median call peaked at ${mult(k.medPeak)} and ${pct(k.hit2)} reached 2×.` : 'Their record is still being read; see the live board.'],
    ],
  });
}

/* ------------------------------------------------------------- callers */
export function callersPage(tokens, now = Date.now()) {
  const rows = (tokens || []).filter(t => t && t.caller);
  const top = rows[0];
  const lead = top
    ? `As of ${esc(day(now))}, this week's best caller on pump.fun is <b>${esc(top.sym)}</b>: <b>${pct(top.caller.hit2)}</b> of their ${esc(String(top.caller.n || 0))} calls reached 2×, with a median peak of ${mult(top.caller.med)}. Callers are ranked by how often their calls reach 2×, adjusted for how many they made — so three lucky calls do not beat thirty good ones.`
    : 'The board is filling — open the live board for the current ranking.';
  return layout({
    path: '/callers', now, live: '/?source=callers', ogImage: ORIGIN + '/api/card?kind=table&source=callers-weekly&tf=h24',
    title: 'Best pump.fun callers this week: ranked by 2× hit rate',
    desc: top ? `This week's top pump.fun caller: ${top.sym}, ${pct(top.caller.hit2)} of ${top.caller.n} calls hit 2×. Ranked by hit rate, not one lucky call. Live.` : 'Best pump.fun callers, ranked by 2× hit rate. Live.',
    h1: 'Best pump.fun callers this week',
    lead,
    body: table([['#', 'r'], ['Caller', 'n'], ['Hit 2×'], ['Median peak'], ['Calls'], ['Best call', 'w']],
      rows.slice(0, 50).map(t => `<tr><td class="r">${esc(String(t.rank || ''))}</td><td class="n">${who(t)}</td><td class="up">${pct(t.caller.hit2)}</td><td>${mult(t.caller.med)}</td><td>${esc(String(t.caller.n || 0))}</td><td>${esc(t.caller.best || '—')}</td></tr>`)),
    method: `<p>From pump.fun's public callout feeds and each caller's callout statistics for the last 7 days. The ranking is the lower bound of the 95% Wilson interval of the share of calls that reached 2× at their peak, with at least 5 calls in the week — a caller who went 3 for 3 has shown less than one who went 20 for 30.</p>`,
    faq: [
      ['Who is the best caller on pump.fun?', top ? `This week, ${top.sym}: ${pct(top.caller.hit2)} of ${top.caller.n} calls reached 2×. The ranking changes daily; see the live board.` : 'See the live board on pumpbubble.fun.'],
      ['What is a pump.fun callout?', 'A public call on a coin the caller holds, pushed to their followers on pump.fun. Each call records the market cap at the moment it was made, so its result can be measured.'],
      ['Why rank by hit rate instead of average gain?', 'An average is one moonshot. The share of calls that reach 2×, adjusted for sample size, says whether a caller is consistently right.'],
    ],
  });
}

/* ------------------------------------------------------------- traders */
export function tradersPage(tokens, now = Date.now()) {
  const rows = (tokens || []).filter(t => t && t.kind === 'trader');
  const top = rows[0];
  const lead = top
    ? `As of ${esc(day(now))}, this week's top trader on pump.fun by realized profit is <b>${esc(top.sym)}</b>, with <b class="up">+${money(top.realized)}</b> banked. Realized profit is what was actually sold for more than it cost — pump.fun's own board ranks by paper gains, which can be large and unbanked.`
    : 'The board is filling — open the live board for the current ranking.';
  return layout({
    path: '/traders', now, live: '/?source=traders-weekly', ogImage: ORIGIN + '/api/card?kind=table&source=traders-weekly&tf=d7',
    title: 'Top pump.fun traders this week by realized profit (not paper gains)',
    desc: top ? `This week's top pump.fun trader by realized PnL: ${top.sym}, +${money(top.realized)} banked. Ranked by profit actually taken. Live.` : 'Top pump.fun traders by realized profit. Live.',
    h1: 'Top pump.fun traders this week, by realized profit',
    lead,
    body: table([['#', 'r'], ['Trader', 'n'], ['Banked'], ['Open', 'w'], ['Total'], ['Positions', 'w']],
      rows.slice(0, 50).map((t, i) => `<tr><td class="r">${i + 1}</td><td class="n">${who(t)}</td><td class="up">+${money(t.realized)}</td><td class="${t.unrealized >= 0 ? 'up' : 'dn'}">${t.unrealized ? (t.unrealized >= 0 ? '+' : '−') + money(Math.abs(t.unrealized)) : '—'}</td><td class="${t.total >= 0 ? 'up' : 'dn'}">${t.total ? (t.total >= 0 ? '+' : '−') + money(Math.abs(t.total)) : '—'}</td><td>${esc(String(t.positions ?? '—'))}</td></tr>`)),
    method: `<p>From pump.fun's public weekly PnL leaderboard, re-ranked by realized profit. Everyone on it is a pump.fun profile that opted in; nothing is shown that pump.fun does not publish. Open is the unrealized PnL of positions still held.</p>`,
    faq: [
      ['Who is the most profitable trader on pump.fun?', top ? `By profit actually banked this week, ${top.sym} with +${money(top.realized)}.` : 'See the live board.'],
      ['Why realized profit and not total PnL?', 'Total PnL counts open positions at today\'s price, which can vanish before they are sold. Realized profit is money already taken.'],
    ],
  });
}

/* -------------------------------------------------------------- tokens */
function tokenPage({ path, tokens, now, live, title, h1, intro, desc, faq, chainName }) {
  const rows = (tokens || []).filter(t => t && t.sym).slice(0, 50);
  const lead = rows.length
    ? `${intro} As of ${esc(day(now))} ${new Date(now).toISOString().slice(11, 16)} UTC the top ${Math.min(5, rows.length)} are ${rows.slice(0, 5).map(t => `<b>$${esc(t.sym)}</b> (${money(t.mcap)}${t.pc && t.pc.h24 != null ? ', <span class="' + (t.pc.h24 >= 0 ? 'up' : 'dn') + '">' + chg(t.pc.h24) + '</span>' : ''})`).join(', ')}.`
    : `${intro} The board is filling — open the live map.`;
  return layout({
    path, now, live, title, h1, lead, desc: desc(rows),
    body: table([['#', 'r'], ['Token', 'n'], ['Market cap'], ['24h'], ['1h', 'w'], ['24h volume', 'w'], ['Chain', 'w']],
      rows.map((t, i) => `<tr><td class="r">${i + 1}</td><td class="n">$${esc(t.sym)}<small>${esc(t.name || '')}</small></td><td>${money(t.mcap)}</td><td class="${t.pc && t.pc.h24 >= 0 ? 'up' : 'dn'}">${chg(t.pc && t.pc.h24)}</td><td class="${t.pc && t.pc.h1 >= 0 ? 'up' : 'dn'}">${chg(t.pc && t.pc.h1)}</td><td>${money(t.vol)}</td><td>${esc(chainName || t.chain || '')}</td></tr>`)),
    method: `<p>Market caps from each token's own data (pump.fun, Blockscout and DexScreener depending on the chain), price changes from DexScreener and our own market-cap history. Tokens whose market cap is not backed by liquidity or trading — thin pools, copycat tickers — are filtered out, as they are on the live map.</p>`,
    faq,
  });
}
export const trendingPage = (tokens, now = Date.now()) => tokenPage({
  path: '/trending', tokens, now, live: '/?source=trending',
  title: 'Trending crypto tokens right now: pump.fun, Base, Robinhood Chain',
  h1: 'Trending tokens right now, across chains',
  intro: 'pump.fun\'s own trending list leads, then the tokens turning over the most of their size while moving, on Base, Robinhood Chain and the wider market.',
  desc: rows => 'Trending now: ' + rows.slice(0, 6).map(t => '$' + t.sym).join(', ') + '. pump.fun, Base, Robinhood Chain, live.',
  faq: [['How is trending decided?', 'pump.fun\'s own trending list first; after it, tokens ranked by turnover (24h volume against market cap) multiplied by movement, with scam-shaped moves (+7,000% on a token hours old) and thin pools left out.']],
});
export const robinhoodPage = (tokens, now = Date.now()) => tokenPage({
  path: '/robinhood', tokens, now, live: '/?source=robinhood', chainName: 'Robinhood',
  title: 'Robinhood Chain tokens: live market caps and price changes',
  h1: 'Robinhood Chain tokens, live',
  intro: 'Every token trading on Robinhood Chain, ranked by market cap, one survivor per ticker (the chain is full of clones), with bridged assets that have no real pool filtered out.',
  desc: rows => 'Top Robinhood Chain tokens: ' + rows.slice(0, 6).map(t => '$' + t.sym + ' ' + money(t.mcap)).join(', ') + '. Live map and swap.',
  faq: [
    ['What is Robinhood Chain?', 'Robinhood\'s own blockchain (chain id 4663), where tokens launch through the Pons launchpad and trade on Uniswap-style pools.'],
    ['How do I buy a Robinhood Chain token?', 'Open the token on the live map and press Buy: pumpbubble.fun\'s swap routes the trade through Relay from your own wallet.'],
  ],
});

/* ------------------------------------------------------------ compute */
export function gpuPage(feed, now = Date.now()) {
  const gpus = ((feed && feed.gpus) || []).filter(g => g && g.usdPerHour != null);
  const h100 = gpus.find(g => g.id === 'h100');
  const lead = gpus.length
    ? `As of ${esc(day(now))}, ${h100 ? `one <b>NVIDIA H100</b> rents for <b>$${h100.usdPerHour.toFixed(2)} an hour</b>` : `GPUs rent from <b>$${Math.min(...gpus.map(g => g.usdPerHour)).toFixed(2)} an hour</b>`} on Akash's open compute market — the typical posted rate, weighted by GPUs on offer. These are what providers ask, not trades.`
    : 'GPU prices are being read — open the live board.';
  return layout({
    path: '/gpu-prices', now, live: '/?source=compute',
    title: 'GPU rental prices per hour, live: H100, A100, RTX 5090, RTX 4090',
    desc: gpus.length ? 'GPU price per hour on Akash now: ' + gpus.slice(0, 5).map(g => g.model + ' $' + g.usdPerHour.toFixed(2)).join(', ') + '. Free JSON API.' : 'Live GPU rental prices per hour.',
    h1: 'GPU rental prices per hour, live',
    lead,
    body: table([['GPU', 'n'], ['Typical $/hour'], ['From $/hour', 'w'], ['24h', 'w'], ['7d'], ['Free / listed', 'w']],
      gpus.map(g => `<tr><td class="n">${esc(g.model)}</td><td><b>$${g.usdPerHour.toFixed(2)}</b></td><td>${g.fromUsdPerHour != null ? '$' + g.fromUsdPerHour.toFixed(2) : '—'}</td><td>${chg(g.change24h)}</td><td>${chg(g.change7d)}</td><td>${g.gpusListed ? esc(String(g.gpusFree ?? '—')) + ' / ' + esc(String(g.gpusListed)) : '—'}</td></tr>`))
      + `<p>Free JSON: <a href="/api/compute/gpus">/api/compute/gpus</a> (add <code>?history=1</code> for hourly points) — please link back where you show it.</p>`,
    method: `<p>Read from Akash Network's public console API: each provider's own bid for one GPU for one hour, weighted by the GPUs on offer. "From" is the cheapest bid with a GPU actually free. Day and week changes come from our own hourly history and stay empty until a point that old exists.</p>`,
    faq: [
      ['How much does it cost to rent an H100?', h100 ? `About $${h100.usdPerHour.toFixed(2)} an hour on Akash as of ${day(now)} (posted rate). Prices on centralized clouds vary by contract.` : 'See the live board for the current posted rate.'],
      ['Is there a free GPU price API?', 'Yes: pumpbubble.fun/api/compute/gpus returns these prices as JSON, free with a link back.'],
    ],
  });
}

/* ------------------------------------------------- why it moved */
/* The Charts tab as text: this chart's biggest days of a year, each with the
   event on record, and a plain statement when there is none. */
export function whyPage(p, slug, now = Date.now()) {
  const raw = p.assets.find(a => a.id === WHY[slug]); if (!raw) return null;
  const a = unpack(raw), last = a.n - 1, i0 = Math.max(0, a.day.findIndex(d => d >= a.day[last] - 366));
  const mv = v => a.pts ? (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' points' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1) + '%';
  const px = v => { const n = v.toLocaleString('en-US', v >= 1000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return a.unit === '%' ? n + '%' : a.unit === '' ? n : '$' + n; };
  const when = d => day(Date.parse(d + 'T00:00:00Z'));
  const big = biggest(a, p.events, i0 + 1, 20), pick = b => { const own = b.ev[0]; return (own && own.imp >= 3 ? own : b.prev[0]) || own || null; };
  const top = big[0], down = big.find(b => b.mv < 0), upb = big.find(b => b.mv > 0), name = (slug === 'us-dollar' || slug === 'us-10-year-rate' || slug === 'sp-500' ? 'the ' : '') + a.name, Name = name[0].toUpperCase() + name.slice(1);
  const said = b => { const e = b && pick(b); return !b ? '' : e ? b.prev.includes(e) ? `the day after “${e.t}”` : e.t : 'no dated news on record'; };
  const today = onDay(a, byBar(a, p.events), last), te = today.ev[0] || null;
  const span_ = a.pts ? a.c[last] - a.c[i0] : (a.c[last] / a.c[i0] - 1) * 100, since = i0 === 0 ? 'since ' + when(a.d[0]) : 'over 12 months';
  const src = e => { try { return new URL(e.u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  return layout({
    path: '/why/' + slug, now, live: '/?source=charts&asset=' + a.id, ctaText: 'Open the chart',
    title: `Why did ${name} move? The biggest days and what happened`,
    desc: `${Name} is at ${px(a.c[last])}, ${mv(span_)} ${since}. ${top ? `Biggest day: ${mv(top.mv)} on ${when(top.d)} — ${said(top)}.` : ''}`,
    h1: `Why did ${name} move?`,
    lead: `As of ${esc(day(now))}, ${esc(name)} is at <b>${esc(px(a.c[last]))}</b>, ${esc(mv(span_))} ${esc(since)}. ${down ? `Its biggest one-day fall came on <b>${esc(when(down.d))}</b> (${esc(mv(down.mv))}): ${esc(said(down))}. ` : ''}${upb ? `Its biggest rise came on <b>${esc(when(upb.d))}</b> (${esc(mv(upb.mv))}): ${esc(said(upb))}.` : ''}`,
    body: '<h2>The biggest days</h2>' + table([['Day', 'n'], ['Move'], ['Price', 'w'], ['What happened', 'n'], ['Source', 'n w']],
      big.map(b => { const e = pick(b); return `<tr><td class="n">${esc(when(b.d))}</td><td><b>${esc(mv(b.mv))}</b></td><td>${esc(px(a.c[b.i]))}</td><td class="n dl">${e ? `<b>${esc(e.t)}</b>${b.prev.includes(e) ? ' <span class="muted">(the day before)</span>' : ''}<br><span class="muted">${esc(e.x || '')}</span>${/^https:\/\//.test(e.u || '') ? `<small class="p"><a href="${esc(e.u)}" rel="nofollow noopener">source</a></small>` : ''}` : '<span class="muted">No event on record</span>'}</td><td class="n">${e && /^https:\/\//.test(e.u || '') ? `<a href="${esc(e.u)}" rel="nofollow noopener" target="_blank">${esc(src(e))}</a>` : '—'}</td></tr>`; }))
      + `<p>The same for ${Object.keys(WHY).filter(s => s !== slug).map(s => `<a href="/why/${s}">${esc((p.assets.find(x => x.id === WHY[s]) || {}).name || s)}</a>`).join(' · ')}</p>`,
    method: `<p>Daily closing prices from Yahoo Finance; a move is the change from the close before. Events come from the Federal Reserve, the US Bureau of Labor Statistics, company filings and dated news reports, each linked. The table shows what happened on a day beside what the price did that day; it does not claim one caused the other, and a day with no dated news on record says so.${a.by ? ` ${esc(a.name)} is a futures price: on the days its contract changes over, the move is ${esc(a.by)}'s.` : ''} Not financial advice.</p>`,
    faq: [
      ...(down ? [[`What was ${name}'s biggest fall of the past year?`, `${mv(down.mv)} on ${when(down.d)}. On record: ${said(down)}.`]] : []),
      ...(upb ? [[`What was ${name}'s biggest gain of the past year?`, `${mv(upb.mv)} on ${when(upb.d)}. On record: ${said(upb)}.`]] : []),
      ...(a.mv[last] != null ? [[`Why did ${name} move on ${when(a.d[last])}?`, `It moved ${mv(a.mv[last])}${a.live ? ' so far that day' : ''}. ${te ? 'On record that day: ' + te.t + '.' : 'There is no dated event on record for that day.'}`]] : []),
    ],
  });
}

/* ------------------------------------------- what traders expect of the Fed */
/* src/odds.mjs in words, for the people who search for it. The odds are worked
   out from futures prices and the page says so; no prices, no figure. */
export function fedOddsPage(o, now = Date.now()) {
  const when = (d, y = true) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
  const top = o && o.odds[0], word = s => (!s ? 'no change' : `a ${s > 0 ? 'raise' : 'cut'} of ${Math.abs(s) * .25} points`), ago = n => { const t = Date.parse(o.day + 'T00:00:00Z') - n * 864e5, h = o.h.filter(([d]) => { const x = Date.parse(d + 'T00:00:00Z'); return x <= t && x > t - 5 * 864e5; }); return h.length ? h[h.length - 1] : null; };
  const week = o && ago(7), month = o && ago(30), a = p => pctOf(p), meet = o && when(o.meet), end = o && o.path[o.path.length - 1];
  return layout({
    path: '/fed-odds', now, live: '/?source=odds', ctaText: 'Open the live chart',
    title: o ? `Fed rate odds for ${meet}: ${a(top.p)} for ${top.s > 0 ? 'a raise' : top.s < 0 ? 'a cut' : 'no change'}` : 'Fed rate odds: what traders expect at the next meeting',
    desc: o ? `Traders put ${a(top.p)} on ${word(top.s)} at the Fed meeting of ${meet}. The odds for every 2027 meeting, worked out from US interest-rate futures.` : 'The odds of a Fed rate rise or cut at the next meeting, worked out from US interest-rate futures.',
    h1: 'What will the Fed do next?',
    lead: o ? `As of ${esc(day(now))}, traders put <b>${esc(a(top.p))}</b> on <b>${esc(word(top.s))}</b> at the Federal Reserve’s meeting of ${esc(meet)}.${week && month ? ` A week ago it was ${esc(a(week[1]))}, a month ago ${esc(a(month[1]))}.` : ''} They expect the rate to be about <b>${end[1].toFixed(2)}%</b> after the meeting of ${esc(when(end[0]))}, from ${o.rate.toFixed(2)}% now.`
      : 'The futures prices these odds are worked out from could not be read just now.',
    body: o ? '<h2>The next meeting</h2>' + table([['Decision', 'n'], ['Odds']], o.odds.map(x => `<tr><td class="n">${esc(stepName(x.s))}</td><td><b>${esc(a(x.p))}</b></td></tr>`))
      + '<h2>The rate traders expect after each meeting</h2>' + table([['Meeting', 'n'], ['Rate']], o.path.map(([d, r]) => `<tr><td class="n">${esc(when(d))}</td><td>${r.toFixed(2)}%</td></tr>`))
      + '<p>What each decision did to prices: <a href="/why/bitcoin">Bitcoin</a> · <a href="/why/sp-500">S&amp;P 500</a> · <a href="/why/gold">Gold</a> · <a href="/why/us-10-year-rate">US 10-year rate</a></p>' : '',
    method: `<p>A 30-day fed funds future pays 100 minus the average rate of its month, so its price says what rate traders expect. Months without a meeting give the rate between meetings; the difference before and after a meeting, in steps of a quarter point, gives the odds. Prices from Yahoo Finance, a little delayed${o ? `, last one ${esc(when(o.day))}` : ''}.${o && o.second != null ? ` A small prediction market on Hyperliquid says ${esc(a(o.second))} for the same outcome.` : ''} It is what traders pay for, not our forecast, and not financial advice.</p>`,
    faq: o ? [
      [`What are the odds of a Fed ${top.s > 0 ? 'rate hike' : top.s < 0 ? 'rate cut' : 'hold'} in ${new Date(o.meet + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })}?`, `${a(top.p)} for ${word(top.s)}, worked out from US interest-rate futures on ${when(o.day)}.`],
      ['When is the next Fed meeting?', `The decision comes on ${meet} at 2:00 pm New York time.`],
      ...(o.was ? [[`Was the Fed’s decision of ${when(o.was.d)} expected?`, `On ${when(o.was.on)} the futures put ${a(o.was.odds[0].p)} on ${word(o.was.odds[0].s)}.`]] : []),
    ] : [],
  });
}

/* ------------------------------------------------------------ the bot */
/* What a project admin needs to decide in thirty seconds: what it does, that
   it is free (and the one sponsored line that pays for it), how to set it
   up, and what an alert looks like. The example alert is labelled as one. */
export const BOT_ADD = 'https://t.me/pumpbubblebot?startgroup=setup&admin=delete_messages+restrict_members+pin_messages+invite_users';
export function botPage(now = Date.now()) {
  const feat = [
    ['Buy alerts your community already knows', 'The classic format — your emoji per $ bought, your GIF or video, a minimum buy, Chart · Buy · Bubble buttons. A cleaner style is one tap away.'],
    ['🧠 when a top trader buys', 'If the buyer is one of pump.fun\'s top traders by profit actually banked, the alert says so — "#3 on pump.fun this week". Nobody else\'s bot knows who they are.'],
    ['📣 when a top KOL buys', 'The same for the week\'s best callers, ranked by how often their calls reach 2×.'],
    ['⚔️ Buy wars, every day', 'Your community against every other one on the bot, ranked by how many wallets bought. Your place, the gap to the next one and a picture to share, once a day.'],
    ['Whale buys that land', 'Big buys get a whale headline, your second GIF, and Telegram\'s full-screen animated reaction for everyone in the chat.'],
    ['Captcha, welcome, clean joins', 'On from the start: new members verify before they can write, and nobody gets removed. It stays off where Rose or Safeguard already does this. Welcome message and join-line cleanup included.'],
    ['Solana, Base, Ethereum, Robinhood Chain', 'pump.fun coins on the curve and after graduation, and tokens on Base, Ethereum and Robinhood Chain.'],
  ];
  const mock = `<div class="tg"><div class="tgh">Example alert</div><div class="tgm"><b>🟢 $EXAMPLE Buy!</b><br>🟢🟢🟢🟢🟢🟢🟢🟢<br><br>💵 2.50 SOL ($412)<br>🪙 1,234,567 EXAMPLE<br>👤 7xKX…a91f | Txn<br>🧠 <b>SMART BUY</b> — #3 on pump.fun this week by profit banked<br>📊 MCap $1.24M<br><br><span class="tgb">Chart</span><span class="tgb">Bubble</span><span class="tgb">Buy</span><span class="tgb">Boost</span></div></div>`;
  const body = `<p class="muted">Or open <a href="https://t.me/pumpbubblebot" rel="noopener">@pumpbubblebot</a> in Telegram to see it first.</p>
<style>.feat{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;margin:18px 0}.feat div{border-radius:24px;padding:18px 20px;background:var(--pn);box-shadow:var(--pn-in)}.feat b{display:block;margin-bottom:4px}.feat span{color:#c9d1de;font-size:14px}
.tg{max-width:420px;margin:18px 0;border-radius:24px;background:#17212b;box-shadow:var(--pn-in);overflow:hidden}.tgh{font-size:13px;color:var(--dim);padding:10px 14px 0}.tgm{padding:8px 14px 14px;font-size:14px;line-height:1.5}.tgb{display:inline-block;margin:4px 6px 0 0;padding:5px 12px;border-radius:8px;background:#2b5278;font-size:13px}
ol.steps{padding-left:20px}ol.steps li{margin:8px 0}</style>
<h2>What it does</h2>
<div class="feat">${feat.map(([h, p]) => `<div><b>${esc(h)}</b><span>${esc(p)}</span></div>`).join('')}</div>
${mock}
<h2>Set up in 30 seconds</h2>
<ol class="steps"><li><a href="${BOT_ADD}" rel="noopener">Add @pumpbubblebot to your group</a> — Telegram asks for the admin rights the captcha needs.</li>
<li>In the group, send <code>/setup</code> followed by your token's contract address.</li>
<li>Tap <b>Test alert</b>, then set your GIF, emoji and minimum buy with the buttons. Done — and on its first setup your token enters Tap wars on pumpbubble.fun with 101 taps, where only tokens whose group runs the bot can win: a free ad slot, a golden bubble, the round.</li></ol>`;
  return layout({
    path: '/bot', now, live: BOT_ADD, ctaText: 'Add it to your group — free →', dated: false,
    title: 'Free Telegram buy bot for pump.fun, Base and Robinhood Chain tokens — pumpbubble',
    desc: 'Free buy alerts for your token\'s Telegram group: top-trader and KOL tags, whale reactions, captcha. Solana (pump.fun), Base, Ethereum, Robinhood Chain. 30-second setup.',
    h1: 'A free buy bot that knows who is buying',
    lead: 'Buy alerts for your token\'s Telegram group in the format your holders know — plus what no other buy bot can tell them: when one of pump.fun\'s <b>top traders</b> or <b>top KOLs</b> just bought. Free, with a captcha guard built in, for pump.fun, Base, Ethereum and Robinhood Chain tokens.',
    stats: [['Free', 'one sponsored line under alerts pays for it'], ['30 s', 'to set up'], ['4 chains', 'Solana, Base, Ethereum, Robinhood'], ['101 taps', 'free in Tap wars on first setup']],
    body,
    faq: [
      ['Is the buy bot free?', 'Yes. Alerts, the smart-money and KOL tags, whale reactions and the captcha are free. One sponsored line sits under each alert; that is what pays for it.'],
      ['How do I add a buy bot to my Telegram group?', 'Add @pumpbubblebot to the group, then send /setup followed by your token\'s contract address. A test alert confirms it works.'],
      ['Which chains does it support?', 'Solana (pump.fun tokens on the bonding curve and after graduation), Base, Ethereum and Robinhood Chain.'],
      ['What admin rights does it need?', 'Deleting messages, restricting members, pinning and inviting — what the captcha and the join cleanup use. Alerts alone need only the right to post.'],
      ['Does it message my members?', 'No. It posts in the group. Only people who open the bot\'s own chat and press Start get messages from it, and they can stop them at any time.'],
    ],
    jsonld: [{ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'pumpbubble buy bot', applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Telegram', url: ORIGIN + '/bot', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description: 'Free Telegram buy bot with top-trader and KOL tags, whale reactions and a captcha, for Solana, Base, Ethereum and Robinhood Chain tokens.' }],
  });
}

/* ------------------------------------------------ for ChatGPT and Claude */
export function aiPage(now = Date.now()) {
  const U = ORIGIN + '/mcp';
  const ask = ['What did Nancy Pelosi buy lately, and how late was it reported?', 'How much money went into Bitcoin ETFs this week?', 'What are the odds of a Fed rate raise at the next meeting?', 'Are hedge funds bullish or bearish on gold?', 'Why did Nvidia move so much in November?', 'Which pump.fun KOLs made money for their followers?'];
  return layout({
    path: '/ai', now, live: '/data', ctaText: 'See what it can read', dated: false,
    title: 'Live market data for ChatGPT, Claude and Cursor: free MCP server',
    desc: 'Give ChatGPT, Claude or Cursor live numbers: insider trades, Bitcoin ETF flows, Fed odds, hedge fund bets, pump.fun KOLs. Free, no key, one address to add.',
    h1: 'Ask ChatGPT or Claude about the market',
    lead: `Add one address, and your assistant can look up everything on pumpbubble.fun and link the page it read: <b><code>${U}</code></b>. Free, no key, read only.`,
    body: `<h2>Add it</h2>
${table([['Where', 'n'], ['How', 'n']], [
      ['Claude', 'Settings → Connectors → Add custom connector. Paste the address and choose “No sign-in”.'],
      ['ChatGPT', 'Open <a href="https://chatgpt.com/plugins" rel="noopener">chatgpt.com/plugins</a>, press +, then Add custom MCP server, and paste the address.'],
      ['Claude Code', `<code>claude mcp add --transport http pumpbubble ${U}</code>`],
      ['Cursor, VS Code and others', 'Add an MCP server of the type HTTP with the address.'],
    ].map(([a, b]) => `<tr><td class="n"><b>${a}</b></td><td class="n dl">${b}</td></tr>`))}
<h2>Then ask</h2>
<ul>${ask.map(q => `<li>${esc(q)}</li>`).join('')}</ul>
<h2>Without adding anything</h2>
<p>Every data page is also plain Markdown: put <code>.md</code> after its address, for example <a href="/insiders.md">/insiders.md</a>. <a href="/llms.txt">llms.txt</a> lists them all with today’s numbers.</p>`,
    method: '<p>The server has four tools: search, fetch (one page in full), today’s numbers, and the biggest movers. It reads the same pages people do, so each answer carries its date and how it was measured. Nothing about you or your question is stored.</p>',
    faq: [
      ['Is it free?', 'Yes, and there is no key or account. Quote any number with its date and a link to its page.'],
      ['How fresh are the numbers?', 'As fresh as the page: trending coins within a minute, ETF flows once a day, insider trades as they are filed. Each answer says its own date.'],
      ['Can an assistant trade with it?', 'No. It can only read public data: it has no wallet and no account of yours.'],
    ],
    jsonld: [{ '@context': 'https://schema.org', '@type': 'WebAPI', name: 'pumpbubble.fun MCP server', url: U, documentation: ORIGIN + '/ai', description: 'Live market data for AI assistants over the Model Context Protocol.', provider: { '@type': 'Organization', name: 'pumpbubble.fun', url: ORIGIN }, isAccessibleForFree: true }],
  });
}

/* ------------------------------------------------------------- privacy */
/* What the code does, in plain words. Change it when the code changes: what is
   counted is in stats.mjs, what the bot keeps in audience.mjs, analytics in ga.js. */
export function privacyPage(now = Date.now()) {
  return layout({
    path: '/privacy', now, live: '/', ctaText: 'Open the map →', dated: false,
    title: 'Privacy on pumpbubble.fun: what we keep, and what we do not',
    desc: 'No account, no sign-up, no selling of data. What pumpbubble.fun counts, what the Telegram bot keeps, and how to have it removed.',
    h1: 'Privacy',
    lead: 'You can use pumpbubble.fun without an account, and we do not sell data about anybody. This is what is kept, and why.',
    body: `<h2>On the website</h2>
<ul><li>We count visits ourselves: how many people came, which tabs they opened and which site sent them. To count a person once a day we keep a short code made from the IP address and the date. The address itself is not kept, and the code changes every day.</li>
<li>Your browser remembers small things for you, such as your language and the last wallet you used. They stay in your browser.</li>
<li>Tap wars gives your browser a random number, so your level and streak are still there tomorrow.</li>${GA ? `
<li>Google Analytics tells us which pages are useful. In Europe it starts only if you agree. It is not on the swap or launch pages. <a href="/privacy?ga=ask">Change your choice</a>.</li>` : ''}</ul>
<h2>When you swap, boost or launch</h2>
<p>Your own wallet signs. We never see your keys. Your wallet address and every payment are public on the blockchain, as with any wallet. We keep a record of boosts and ads that were paid for.</p>
<h2>In the Telegram bot</h2>
<p>If you press Start, the bot keeps your Telegram id, name and username, so it can send you what you asked for and our updates. Send <code>/stop</code> and you are off the list. In a group it keeps the group’s settings and who added it.</p>
<h2>Who else is involved</h2>
<p>Cloudflare hosts the site and protects it. Swaps use Jupiter and Relay, and the swap page talks to them directly.</p>
<h2>Ask, or have it removed</h2>
<p>Write to us in <a href="https://t.me/pumpbubble" rel="noopener">our Telegram group</a> or on <a href="https://x.com/pumpbubblefun" rel="noopener">X</a>, and we delete what we hold about you.</p>`,
  });
}

/* -------------------------------------------------------- sitemap, llms */
/* Buy wars: the communities that run the bot, by how many wallets bought. */
export function warsPage(w, now = Date.now()) {
  const rows = (w && w.rows) || [], top = rows[0], on = w && w.day ? day(Date.parse(w.day + 'T12:00:00Z')) : '';
  const faq = [
    ['What are Buy wars?', 'A daily ranking of the Solana communities that run the free pumpbubble buy bot in their Telegram group. The coin with the most buyers in the last 24 hours wins the day.'],
    ['How are buyers counted?', 'By wallets, not trades: a wallet counts when it bought more of the coin than it sold in the last 24 hours, as published by Jupiter. A bot trading with itself makes many buys and no buyers.'],
    ['How does a token get in?', 'Add the bot to the token’s Telegram group and paste the contract address. It is free, and the token is in the next count.'],
    ['When is the count?', 'Every day at 18:00 UTC. Each group gets its place, the gap to the next one and the picture; /wars in the group shows how it stands right now.'],
  ];
  return layout({
    path: '/wars', now: (w && w.at) || now, title: top ? `Buy wars: $${top.sym} leads with ${top.buyers.toLocaleString('en-US')} buyers — pumpbubble.fun` : 'Buy wars: which Solana community has the most buyers — pumpbubble.fun',
    desc: top ? `$${top.sym} had ${top.buyers.toLocaleString('en-US')} buyers in 24 hours, #1 of ${rows.length} Solana communities on ${on}. The daily Buy wars ranking.` : 'A daily ranking of Solana token communities by how many wallets bought in 24 hours.',
    h1: 'Buy wars', live: BOT_ADD, ctaText: 'Put your token in — free →', dated: !!top, fresh: 'counted once a day at 18:00 UTC', ogImage: top ? `${ORIGIN}/api/card?kind=wars&d=${w.day}` : undefined,
    lead: top ? `<b>$${esc(top.sym)}</b> won ${esc(on)} with <b>${top.buyers.toLocaleString('en-US')} buyers</b> in 24 hours${w.streak > 1 ? `, ${w.streak} days in a row` : ''}. ${rows.length} communities were ranked, by how many wallets bought more than they sold.`
      : 'Every day at 18:00 UTC the communities that run the free pumpbubble buy bot are ranked by how many wallets bought their coin. The first count has not been made yet.',
    body: rows.length ? table([['#', 'r'], ['Token', 'n'], ['Buyers 24h'], ['Buys', 'w'], ['Bought', 'w'], ['Price 24h']],
      rows.slice(0, 100).map(r => `<tr><td class="r">${r.rank}</td><td class="n"><a href="/t/${esc(r.mint)}">$${esc(r.sym)}</a>${r.name ? `<small>${esc(r.name)}</small>` : ''}</td><td>${r.buyers.toLocaleString('en-US')}</td><td>${r.buys == null ? '—' : r.buys.toLocaleString('en-US')}</td><td>${r.vol == null ? '—' : money(r.vol)}</td><td class="${r.pc == null ? '' : r.pc >= 0 ? 'up' : 'dn'}">${r.pc == null ? '—' : (r.pc >= 0 ? '+' : '') + r.pc.toFixed(1) + '%'}</td></tr>`)) : '',
    method: '<p>Buyers are wallets that bought more of a coin than they sold over the last 24 hours, counted by Jupiter over every trade on Solana. Coins with fewer than three are not ranked, and a coin with no published figure is left out rather than shown as zero. A boost on the map does not change a place here.</p>',
    faq,
  });
}

/* every address worth finding. `insiders` are the slugs of people with trades on record. */
export const sitePaths = (kols = [], insiders = []) => ['/', '/data', ...PAGES.map(p => p.path), '/market', '/board', '/partners', '/swap', '/launch', '/privacy',
  ...Object.keys(WHY).filter(s => s !== 'bitcoin').map(s => '/why/' + s), ...insiders.map(s => '/insider/' + s), ...kols.map(s => '/kol/' + s)];
const urlset = rows => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
  + rows.map(([u, day]) => `  <url><loc>${ORIGIN}${u}</loc>${/^\d{4}-\d\d-\d\d$/.test(day || '') ? `<lastmod>${day}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n';
/* /sitemap.xml is a FILE (public/sitemap.xml, written by scripts/sitemap.mjs): it
   was made by the Worker until 2027-01-01, so on a day the free requests ran out
   Google was handed an error, and Search Console said "couldn't fetch" for two
   months. It holds the pages that are always there. No dates in it: a file cannot
   know them, and one that says "today" on every read is one Google ignores. */
export const sitemapFile = () => urlset(sitePaths().map(p => [p]));
/* /sitemap-people.xml is the part that changes: a page a person, with the day of
   their newest filing where there is one. */
export const sitemapPeople = ({ insiders = [], kols = [] } = {}) => urlset([...insiders.map(p => ['/insider/' + p.slug, p.day]), ...kols.map(s => ['/kol/' + s])]);

/* llms.txt (llmstxt.org): what the site is, in a form a language model can
   quote, with today's headline numbers so an answer can carry them. */
export function llmsTxt({ kols = [], now = Date.now(), facts = [] } = {}) {
  const k = kols.filter(t => t && t.kol);
  const paid = k.reduce((s, t) => s + (t.kol.paid || 0), 0);
  const fol = mostRead(k.map(t => t.kol)) ? k.filter(t => t.kol.tails >= 100 && made(t.kol) != null) : [], lost = fol.reduce((s, t) => s + made(t.kol), 0);
  return `# pumpbubble.fun

> Free live bubble maps and market data: memecoins, crypto and US stocks as bubbles, and who is buying them — insider trades (Congress, the White House, CEOs, famous investors), hedge fund positions, the best Hyperliquid traders, Bitcoin ETF flows, pump.fun KOLs and callers. Also Fed odds, bank price forecasts and how they turned out, Big Tech spending, oil tanker traffic and GPU rental prices. Every bubble is a token: size is market cap, colour is price change. Unbacked market caps are filtered out. Not financial advice.

pumpbubble.fun is independent of pump.fun. Data is read from public sources (pump.fun's public endpoints, DexScreener, Blockscout, CoinPaprika, Nasdaq, Akash) and measured, never estimated: a value that could not be measured is shown as missing, not zero.
${k.length ? `\nAs of ${day(now)}: pump.fun has paid its top ${k.length} KOLs ${money(paid)} in callout rewards (USDC); the #1 is ${k[0].sym} with ${money(k[0].kol.paid)}.${fol.length ? ` The people who bought through their calls ${lost < 0 ? 'lost' : 'made'} ${money(Math.abs(lost))} together, counted 24 hours after buying.` : ''}\n` : ''}${facts.length ? `\n## Today's numbers\n\n${facts.map(f => `- ${f.text} (${f.as ? f.as + ', ' : ''}${ORIGIN}${f.path})`).join('\n')}\n` : ''}
## Who is buying, and why markets move (server-rendered, each with its date and method)

- [Insider trades](${ORIGIN}/insiders): what the White House, Congress, company bosses, famous investors and companies that hold crypto bought and sold, with the date of the trade, the date it was filed and the days between. One page a person at ${ORIGIN}/insider/<name>, for example ${ORIGIN}/insider/nancy-pelosi.
- [Hedge fund bets](${ORIGIN}/fund-bets): the net position of hedge funds in 15 US futures markets each week, and where it ranks in the last three years.
- [Perp traders](${ORIGIN}/perp-traders): how many of the 100 best traders of the month on Hyperliquid are long and short, per asset.
- [Bitcoin ETF flows](${ORIGIN}/bitcoin-etf-flows): daily net flow of the US spot Bitcoin ETFs in total and by fund.
- [Big Tech spending](${ORIGIN}/big-tech-spending): capital spending of seven companies by quarter and over 12 months, and their acquisitions and stakes.
- [Price predictions](${ORIGIN}/price-predictions): banks' forecasts for the end of 2027 (Bitcoin, S&P 500, gold, oil, the Fed rate) and how their forecasts for 2026 compared with what happened.
- [Oil tankers](${ORIGIN}/oil-tankers): tanker traffic through Hormuz, Suez, Malacca and other straits against a year ago.
- [All data pages](${ORIGIN}/data)

## For assistants and agents

- [MCP server](${ORIGIN}/mcp): add this address to ChatGPT, Claude, Cursor or any MCP client to search and read everything here with today's numbers. Streamable HTTP, no key, read only. How: ${ORIGIN}/ai
- Every page below is also Markdown: put .md after its address (${ORIGIN}/insiders.md), or send "Accept: text/markdown".
- Quote any figure with its date and a link to its page.

## Leaderboards (server-rendered, updated continuously)

- [pump.fun KOL leaderboard](${ORIGIN}/kols): callout rewards paid by pump.fun, followers, and each KOL's call record — median and average peak, 2× hit rate, and what the people who bought through their calls made or lost 24 hours later. One page per KOL at ${ORIGIN}/kol/<name>.
- [Best pump.fun callers](${ORIGIN}/callers): ranked by the share of calls that reach 2×, adjusted for sample size (Wilson lower bound).
- [Top pump.fun traders](${ORIGIN}/traders): ranked by realized profit, not paper gains.
- [Trending tokens](${ORIGIN}/trending): pump.fun's trending list plus Base, Robinhood Chain and majors by turnover × movement.
- [Robinhood Chain tokens](${ORIGIN}/robinhood): every token on Robinhood Chain (chain id 4663), one per ticker, unbacked caps filtered.
- [Buy wars](${ORIGIN}/wars): the Solana communities that run the free buy bot, ranked daily by how many wallets bought in 24 hours.
- [Why it moved](${ORIGIN}/why/bitcoin): the biggest daily moves of the last 12 months with the dated event on record for each one, with its source — also for [Ethereum](${ORIGIN}/why/ethereum), [Solana](${ORIGIN}/why/solana), [the S&P 500](${ORIGIN}/why/sp-500), [Nvidia](${ORIGIN}/why/nvidia), [Anthropic](${ORIGIN}/why/anthropic), [gold](${ORIGIN}/why/gold), [oil](${ORIGIN}/why/oil), [the US dollar](${ORIGIN}/why/us-dollar) and [the US 10-year rate](${ORIGIN}/why/us-10-year-rate).
- [Fed rate odds](${ORIGIN}/fed-odds): the odds for the Federal Reserve's next meeting and the rate traders expect after each one, worked out from US interest-rate futures.
- [GPU rental prices](${ORIGIN}/gpu-prices): H100, A100, RTX PRO 6000, RTX 5090, RTX 4090 per hour on Akash's open market.
- [Launch a token](${ORIGIN}/launch): launch a pump.fun token and get its own page, a Telegram group with the free buy bot already set up, its first X post and 101 free taps in Tap wars. Non-custodial; free apart from Solana's fees and the creator's own first buy.
- [World map](${ORIGIN}/?source=map): a world map of Akash's GPU providers (live), AWS / Google Cloud / Azure regions and AI megaprojects, shaded by electricity price in US dollars per kWh (industrial where published, wholesale otherwise) with each grid's carbon intensity; the cheapest GPU hour and the cheapest power.
- [Crypto market overview](${ORIGIN}/market): the top 250 coins with 1h to 1y changes.

## Live maps

- [The map](${ORIGIN}/): six groups of tabs. Markets (pump.fun, Crypto, Stocks, Base, Robinhood, Compute), Discover (Trending, Fresh, Signals, Tap wars), Smart money (Memecoin traders, Perp traders, Calls & KOLs, Insiders, Big funds), Perps (All perps, Funding, Liquidations), Research (Charts, Calendar, Big tech, Energy, World map, Startups, Reports), Money flows (ETF flows, Chains, Launchpads, Prediction, Casinos). Deep links: ?source=kols, ?source=best-traders, ?source=liquidations, ?source=charts, ?source=energy.

## Tools

- [Swap](${ORIGIN}/swap): swap Solana tokens (Jupiter) and Base, Ethereum and Robinhood Chain tokens (Relay) from your own wallet.
- [Telegram buy bot](${ORIGIN}/bot): free buy alerts for token communities on Solana, Base, Ethereum and Robinhood Chain, with a captcha guard and smart-money tags.
- [Free GPU price API](${ORIGIN}/api/compute/gpus): JSON, free with a link back.

## Contact

- X: https://x.com/pumpbubblefun
- Telegram: https://t.me/pumpbubble
- Partners: ${ORIGIN}/partners
`;
}
