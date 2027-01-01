/* ==========================================================================
   pumpbubble.fun — pages to be found, part two: who is buying, and why
   markets move

   The tabs under Smart money and Research are drawn by JavaScript, so nobody
   searching "bitcoin etf flows" or "what did Pelosi buy" could ever meet them.
   Each page here is the same data as its tab, written out: the answer first
   with its date, a table, how it is measured, the questions people type.

   `fact()` is a page's one number, for its share picture (factcard.mjs) and
   llms.txt. Both come from the same row as the sentence on the page, so a
   picture can never say something the page does not.

   Rules as in pages.mjs: escape what strangers wrote, a dash for what was not
   measured, no claim about why anybody traded.
   ========================================================================== */

import { ORIGIN, PAGES, layout, table, esc, money, signed, chg, day } from './pages.mjs';

const sg = v => (v != null && Math.abs(v) < 1 ? '$0' : signed(v));

const D = s => (s && Number.isFinite(Date.parse(s + 'T00:00:00Z')) ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const d1 = s => (s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const strip = h => String(h).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const tone = v => (v == null || !v ? '' : v < 0 ? 'dn' : 'up');
const http = u => (/^https:\/\/[^\s"'<>]+$/.test(String(u || '')) ? String(u) : '');
const src = (u, t) => (http(u) ? `<a href="${esc(http(u))}" rel="noopener nofollow">${esc(t)}</a>` : esc(t));
const card = path => `${ORIGIN}/api/card?kind=fact&p=${path.slice(1)}`;
const data = (name, description, path, now, vars, extra = {}) => ({ '@context': 'https://schema.org', '@type': 'Dataset', name, description, url: ORIGIN + path,
  creator: { '@type': 'Organization', name: 'pumpbubble.fun', url: ORIGIN }, isAccessibleForFree: true, dateModified: new Date(now).toISOString(), variableMeasured: vars, ...extra });
/* a page whose numbers could not be read says so and keeps its address */
const none = (path, h1, title, live, now) => layout({ path, now, live, title, desc: title, h1, dated: false, lead: 'The figures could not be read just now. The live board has the newest copy.' });

/* ------------------------------------------------------------- insiders */
export const personSlug = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const SRC = { congress: 'Congress', whitehouse: 'White House', ceo: 'Company', funds: 'Big fund', treasury: 'Crypto company' };
const late = r => { const a = Date.parse(r.traded + 'T00:00:00Z'), b = Date.parse(r.filed + 'T00:00:00Z'); return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Math.round((b - a) / 864e5) : null; };
const days = n => (n == null ? '—' : n === 0 ? 'same day' : n === 1 ? '1 day' : n + ' days');
const DID = { new: 'bought (new)', add: 'bought more', trim: 'sold some', exit: 'sold all', notice: 'plans to sell', stake: 'holds' };
const did = r => DID[r.kind] || (r.side === 'sell' ? 'sold' : r.side === 'buy' ? 'bought' : 'holds');
const sum = r => (r.usd > 0 ? (r.src === 'funds' ? '≈' : '') + money(r.usd) : r.unit && r.shares > 0 ? Math.round(r.shares).toLocaleString('en-US') + ' ' + r.unit : r.lo > 0 ? (r.hi > 0 ? `${money(r.lo)}–${money(r.hi)}` : 'over ' + money(r.lo)) : '—');
/* "WARNER BROS DISCOVERY INC" and "Warner Bros. Discovery, Inc. - Series A" as a person writes them */
const KEEP = /^(ETF|USA|US|AI|AMD|IBM|SPDR|NV|PLC|ADR|II|III|IV|LP|LLC|ETN|S&P500|NYSE|AG|SE|SA|TR|UK|EV|TSMC)$/;
export const what = r => {
  let t = String(r.asset || r.ticker || '').replace(/\s+/g, ' ').replace(/ - (Common|Series|Class|Ordinary|American|Depositary)\b.*$/i, '').replace(/,? (Common Stock|Class [A-C]( Common)?( Stock)?|Ordinary Shares)\b.*$/i, '').trim();
  if (t.length > 5 && t === t.toUpperCase() && /[A-Z]{3}/.test(t)) t = t.split(' ').map((w, i) => (i && /^(OF|THE|AND|FOR)$/.test(w) ? w.toLowerCase() : KEEP.test(w) || w.length < 3 || /\d/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ');
  return t.slice(0, 60);
};
const tick = r => (r.ticker && r.ticker !== what(r) ? `<small>${esc(r.ticker)}</small>` : '');
const newest = (a, b) => String(b.filed || '').localeCompare(a.filed || '') || String(b.traded || '').localeCompare(a.traded || '') || (b.usd || b.lo || 0) - (a.usd || a.lo || 0);
/* who has a page: everybody on the famous list with a trade on record, newest filing first */
export function people(rows) {
  const by = new Map();
  for (const r of rows || []) { if (!r || !r.vip) continue; const s = personSlug(r.vip); if (!s) continue; (by.get(s) || by.set(s, { slug: s, name: r.vip, rows: [] }).get(s)).rows.push(r); }
  return [...by.values()].map(p => ({ ...p, rows: p.rows.sort(newest) })).sort((a, b) => newest(a.rows[0], b.rows[0]));
}
/* the headline: the largest real trade filed in the last ten days by a famous name */
function bigOne(rows, now) {
  const since = new Date(now - 10 * 864e5).toISOString().slice(0, 10), ok = r => r.vip && !DID[r.kind] && r.src === 'ceo' && r.usd >= 1e6 && r.filed >= since;
  return (rows || []).filter(ok).sort((a, b) => b.usd - a.usd)[0] || null;
}
/* What the filing says, and no more. A politician's or a boss's report also covers
   a spouse's or their own firm's trades, so they "reported" it; a fund and a
   company trade for themselves, whoever runs them. */
const firm = r => r.src === 'funds' || r.src === 'treasury';
const quarter = d => { const m = /^(\d{4})-(\d\d)/.exec(d || ''); return m ? ['first', 'second', 'third', 'fourth'][Math.floor((+m[2] - 1) / 3)] + ' quarter of ' + m[1] : 'last quarter'; };
const by1 = r => (r.vip && r.vip !== r.who && !firm(r) ? r.vip : firm(r) && r.vip && !r.who.includes(r.vip) ? `${r.who} (${r.vip})` : r.vip || r.who);
const amt = r => sum(r).replace('≈', 'about ');
export const trade = r => {
  const w = what(r), a = amt(r);
  if (r.src === 'funds') return `${by1(r)} ${r.kind === 'new' ? `opened a new position in ${w}, ${a},` : r.kind === 'exit' ? `sold all its ${w}, ${a},` : `${r.side === 'sell' ? 'sold' : 'bought'} ${a} of ${w}`} in the ${quarter(r.traded)}`;
  if (r.src === 'treasury') return `${by1(r)} reported ${r.side === 'sell' ? 'selling' : 'buying'} ${a === '—' || r.unit && a.endsWith(r.unit) ? (a === '—' ? w : a) : a + ' of ' + w} by ${D(r.traded)}`;
  if (r.kind === 'notice') return `${by1(r)} filed a plan to sell ${a} of ${w} on ${D(r.traded)}`;
  if (r.kind === 'stake') return `${by1(r)} reported a stake in ${w}, ${a}, on ${D(r.traded)}`;
  return `${by1(r)} reported ${r.side === 'sell' ? 'selling' : 'buying'} ${a} of ${w} on ${D(r.traded)}`;
};
const planned = r => (r.plan && r.side === 'sell' ? ', under a plan set up earlier' : '');
const LAGS = [['notice', 'Planned sales by bosses'], ['treasury', 'Companies that hold crypto'], ['ceo', 'Company bosses'], ['congress', 'Congress'], ['funds', 'Big funds'], ['whitehouse', 'White House']];

export const insidersFact = ({ rows }, now = Date.now()) => {
  const r = bigOne(rows, now); if (!r) return null;
  return { label: 'INSIDER TRADES', title: `${r.vip} reported ${r.side === 'sell' ? 'selling' : 'buying'} ${what(r)}`, big: money(r.usd), tone: r.side === 'sell' ? 'dn' : 'up', line: `Traded ${d1(r.traded)}, filed ${d1(r.filed)}`, text: trade(r) + planned(r), as: 'filed on ' + D(r.filed) };
};
export function insidersPage({ rows, lag }, now = Date.now()) {
  const path = '/insiders', ps = people(rows), b = bigOne(rows, now), L = k => lag && lag[k] && lag[k].med;
  if (!ps.length) return none(path, 'Insider trades: who bought and sold what', 'Insider trades of Congress, CEOs and famous investors', '/?source=insiders', now);
  const speed = [L('ceo') != null && `company bosses ${days(L('ceo'))}`, L('congress') != null && `members of Congress ${days(L('congress'))}`, L('funds') != null && `big funds ${days(L('funds'))}`].filter(Boolean);
  return layout({
    path, now, live: '/?source=insiders', ogImage: b ? card(path) : undefined, fresh: 'new filings are read every few minutes',
    title: 'Insider trades today: what Trump, Congress and CEOs buy and sell',
    desc: `${b ? trade(b) + '. ' : ''}The newest trades of ${ps.length} famous names, and how late each was reported.`,
    h1: 'Insider trades: who bought and sold what',
    lead: (b ? `The biggest trade by a famous name in the last ten days: <b>${esc(trade(b))}</b>${esc(planned(b))}. ` : '')
      + (speed.length ? `How long until you hear about a trade depends on who made it: typically ${esc(speed.join(', '))}.` : ''),
    body: '<h2>The newest trade of each person</h2>' + table([['Who', 'n'], ['What', 'n'], ['Amount'], ['Traded', 'w'], ['Reported after', 'w']],
      ps.slice(0, 80).map(p => { const r = p.rows[0]; return `<tr><td class="n"><a href="/insider/${p.slug}">${esc(p.name)}</a><small>${esc(firm(r) && r.who !== p.name ? r.who : SRC[r.src] || '')}</small></td><td class="n"><span class="${r.side === 'sell' ? 'dn' : r.side === 'buy' ? 'up' : ''}">${esc(did(r))}</span> ${esc(what(r))}${tick(r)}</td><td class="am">${esc(sum(r)).replace('–', '–<wbr>')}<small class="p">${esc(d1(r.traded))}</small></td><td class="w">${esc(d1(r.traded))}</td><td class="w">${esc(r.live ? 'live' : days(late(r)))}</td></tr>`; }))
      + (lag ? '<h2>How late each one is</h2>' + table([['Who', 'n'], ['Typical delay'], ['Slowest in ten']], LAGS.filter(([k]) => lag[k] && lag[k].n >= 5).map(([k, n]) => `<tr><td class="n">${esc(n)}</td><td>${esc(days(lag[k].med))}</td><td>${esc(days(lag[k].p90))}</td></tr>`)) : ''),
    method: '<p>From the reports the law makes them file: trades of House and Senate members (Periodic Transaction Reports), White House officials (OGE Form 278-T), company bosses and large owners (SEC Forms 4 and 144), big funds (Form 13F, once a quarter) and companies that hold crypto (Form 8-K). A person’s report also covers trades by a spouse or a firm they run. Congress and the White House report a range, not an exact amount. A fund’s amount is the change in its position at the quarter’s closing price. The typical delay is the middle report of each kind.</p>',
    faq: [
      ['How soon do politicians have to report a stock trade?', `Members of Congress have up to 45 days.${L('congress') != null ? ` The typical report on record here came ${days(L('congress'))} after the trade.` : ''}`],
      ['How soon do CEOs have to report selling their own shares?', 'Within two business days, on SEC Form 4. A planned sale is announced on Form 144, usually the same day.'],
      ...['nancy-pelosi', 'donald-trump'].map(s => ps.find(p => p.slug === s)).filter(Boolean).map(p => [`What did ${p.name} trade last?`, `${trade(p.rows[0])}, filed on ${D(p.rows[0].filed)}.`]),
      ['Is copying insider trades a good idea?', 'A report shows a trade that is already days or weeks old, and a sale can be for taxes or a planned programme. It is information, not advice.'],
    ],
    jsonld: [data('Insider trades of politicians, company bosses and famous investors', 'The newest reported trades with the date of the trade, the date of the report and the days between.', path, now, ['trade date', 'report date', 'amount (USD)', 'asset'])],
  });
}
export function insiderPage(p, now = Date.now()) {
  const rows = [...p.rows].sort(newest), r = rows[0], name = p.name, path = '/insider/' + p.slug, role = (rows.find(x => x.role && !/8-K|13F|See Remarks|^(House|Senate)$/.test(x.role)) || {}).role || '', org = [...new Set(rows.filter(firm).map(x => x.who))].filter(x => x !== p.name).slice(0, 2).join(' and '), late1 = late(r);
  const n = k => rows.filter(x => (k === 'sell' ? x.side === 'sell' : x.side === 'buy')).length, first = rows.reduce((m, x) => (x.traded && (!m || x.traded < m) ? x.traded : m), '');
  const kinds = [...new Set(rows.map(x => x.src))], big = kinds.includes('funds');
  return layout({
    path, now, live: '/?source=insiders&who=' + encodeURIComponent(name.toLowerCase().split(' ').pop()), ctaText: 'Open the live board →', fresh: 'new filings are read every few minutes',
    title: `${name} ${kinds.every(k => k === 'treasury') ? 'crypto' : 'stock'} trades: the newest buys and sales`,
    desc: `${trade(r)}, filed ${late1 == null ? 'later' : late1 === 0 ? 'the same day' : days(late1) + ' later'}. ${rows.length} trades on record, each with its filing.`,
    h1: `${name}: newest trades`,
    lead: `The newest on record: <b>${esc(trade(r))}</b>${esc(planned(r))}. It was filed on ${esc(D(r.filed))}${late1 ? `, ${esc(days(late1))} later` : ''}.${role ? ` Role on the filing: ${esc(role)}.` : ''}${org ? ` These are the trades of ${esc(org)}, not of ${esc(name)}’s own account.` : ''}`,
    stats: [[String(rows.length), 'trades on record'], [String(n('buy')), 'bought'], [String(n('sell')), 'sold'], [esc(d1(first)), 'oldest one here']],
    body: table([['What', 'n'], ['Did', 'n'], ['Amount'], ['Traded', 'w'], ['Reported', 'w'], ['Source', 'w']],
      rows.slice(0, 120).map(x => `<tr><td class="n">${esc(what(x))}${tick(x)}</td><td class="n"><span class="${x.side === 'sell' ? 'dn' : x.side === 'buy' ? 'up' : ''}">${esc(did(x))}</span></td><td class="am">${esc(sum(x)).replace('–', '–<wbr>')}<small class="p">${esc(d1(x.traded))}${http(x.link) ? ' · ' + src(x.link, 'filing') : ''}</small></td><td class="w">${esc(d1(x.traded))}</td><td class="w">${esc(d1(x.filed))}</td><td class="w">${http(x.link) ? src(x.link, 'filing') : '—'}</td></tr>`))
      + '<p class="muted"><a href="/insiders">All insider trades</a></p>',
    method: `<p>From reports filed by law; each row links its own. ${kinds.some(k => k === 'congress' || k === 'whitehouse') ? 'Politicians report a range, not an exact amount. ' : ''}${big ? 'A fund reports its positions once a quarter: a row is the change from the quarter before, at the quarter’s closing price, and nobody outside knows the day it traded. ' : ''}This is not everything a person owns. A report also covers trades by a spouse or a firm they run, and a sale can be planned long before.</p>`,
    faq: [[`What did ${name} buy or sell last?`, `${trade(r)}, filed on ${D(r.filed)}.`],
      [`Where does this come from?`, 'From public filings: each row links the report it was read from.']],
  });
}

/* ------------------------------------------------------ Bitcoin ETF flows */
const runOf = s => (s && s.n > 1 ? `, the ${s.n}${['th', 'st', 'nd', 'rd'][s.n % 100 > 10 && s.n % 100 < 14 ? 0 : s.n % 10] || 'th'} day in a row of money ${s.dir < 0 ? 'out' : 'in'}` : '');
export const etfFact = (a) => (a && a.flow != null ? { label: 'BITCOIN ETF FLOWS', title: `US Bitcoin ETFs: money ${a.flow < 0 ? 'out' : 'in'}`, big: sg(a.flow), tone: a.flow < 0 ? 'dn' : 'up', line: `${d1(a.date)}  ·  30 days: ${sg(a.d30)}`,
  text: `US spot Bitcoin ETFs: ${sg(a.flow)} on ${D(a.date)}, ${sg(a.d7)} over 7 days and ${sg(a.d30)} over 30 days`, as: '' } : null);
export function etfPage(a, credit, now = Date.now()) {
  const path = '/bitcoin-etf-flows';
  if (!a || a.flow == null) return none(path, 'Bitcoin ETF flows', 'Bitcoin ETF flows by day and by fund', '/?source=etf', now);
  const ds = (a.days || []).slice(0, 20), f = (a.funds || []).filter(x => x.flow != null || x.cum != null).sort((x, y) => (y.cum || -Infinity) - (x.cum || -Infinity)), lead = [...f].filter(x => x.flow).sort((x, y) => Math.abs(y.flow) - Math.abs(x.flow))[0];
  const c = credit || {};
  return layout({
    path, now, live: '/?source=etf', ogImage: card(path), fresh: 'each trading day is added once the funds have reported it',
    title: `Bitcoin ETF flows: ${sg(a.flow)} on ${d1(a.date)}`,
    desc: `US spot Bitcoin ETFs: ${sg(a.flow)} on ${D(a.date)}, ${sg(a.d7)} in 7 days, ${sg(a.d30)} in 30 days. By fund: IBIT, FBTC, GBTC and the rest.`,
    h1: 'Bitcoin ETF flows today',
    lead: `On <b>${esc(D(a.date))}</b>, the newest day on record, <b class="${tone(a.flow)}">${esc(money(Math.abs(a.flow)))}</b> moved ${a.flow < 0 ? 'out of' : 'into'} the US spot Bitcoin ETFs${esc(runOf(a.streak))}. Over 7 days it is <b class="${tone(a.d7)}">${esc(sg(a.d7))}</b>, over 30 days <b class="${tone(a.d30)}">${esc(sg(a.d30))}</b>.${lead ? ` The largest move that day was ${esc(lead.name)} (${esc(lead.t)}): ${esc(sg(lead.flow))}.` : ''}`,
    stats: [[`<span class="${tone(a.flow)}">${esc(sg(a.flow))}</span>`, d1(a.date)], [`<span class="${tone(a.d7)}">${esc(sg(a.d7))}</span>`, '7 days'], [`<span class="${tone(a.d30)}">${esc(sg(a.d30))}</span>`, '30 days'], [esc(sg(a.cum)), 'since launch, January 2024'], [esc(money(a.assets)), 'held by the funds']],
    body: '<h2>By fund</h2>' + table([['Fund', 'n'], ['That day'], ['7 days', 'w'], ['30 days'], ['Since launch', 'w']], f.map(x => `<tr><td class="n">${esc(x.t)}<small>${esc(x.name)}</small></td><td class="${tone(x.flow)}">${esc(sg(x.flow))}</td><td class="w ${tone(x.d7)}">${esc(sg(x.d7))}</td><td class="${tone(x.d30)}">${esc(sg(x.d30))}</td><td class="w">${esc(sg(x.cum))}</td></tr>`))
      + '<h2>Day by day</h2>' + table([['Day', 'n'], ['All funds'], ['IBIT'], ['FBTC', 'w'], ['GBTC', 'w']], ds.map(d => { const at = (t, k = '') => { const i = (a.tickers || []).indexOf(t), v = i < 0 ? null : d.cells[i]; return `<td class="${k}${tone(v)}">${esc(sg(v))}</td>`; }; return `<tr><td class="n">${esc(D(d.d))}</td><td class="${tone(d.total)}"><b>${esc(sg(d.total))}</b></td>${at('IBIT')}${at('FBTC', 'w ')}${at('GBTC', 'w ')}</tr>`; }))
      + '<p class="muted">What moved Bitcoin on those days: <a href="/why/bitcoin">the biggest days, with the news</a>.</p>',
    method: `<p>A flow is shares created minus shares redeemed, in dollars: money people really put in or took out, not the change in price. A day a fund has not reported yet is left out. Data: ${src(c.url || 'https://www.tftc.io/bitcoin-etf-flows', c.text || 'The Commoner Bitcoin ETF Tracker by TFTC')}, ${src(c.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/', c.license || 'CC BY 4.0')}.</p>`,
    faq: [
      ['How much money went into Bitcoin ETFs today?', `The newest day on record is ${D(a.date)}: ${sg(a.flow)}. Funds report after the US market closes, so a day appears the next morning.`],
      ['Which Bitcoin ETF is the biggest buyer?', f[0] ? `Since launch ${f[0].name} (${f[0].t}) took in the most: ${sg(f[0].cum)}.` : 'See the table.'],
      ['Do ETF flows move the Bitcoin price?', 'They often go the same way, and a flow alone does not prove what came first. The day-by-day table and the price can be compared on the live chart.'],
    ],
    jsonld: [data('US spot Bitcoin ETF flows', 'Daily net flow of the US spot Bitcoin ETFs, in total and by fund.', path, now, ['net flow (USD)'], { license: c.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/', isBasedOn: c.url || 'https://www.tftc.io/bitcoin-etf-flows' })],
  });
}

/* ----------------------------------------------------------- fund bets */
const place = (r, w) => (r == null ? '—' : r <= 2 ? 'the most bearish' : r >= 98 ? 'the most bullish' : r <= 10 ? 'more bearish than usual' : r >= 90 ? 'more bullish than usual' : 'as usual');
/* the rarest position, in markets where a short is not half of a hedge */
const oddOne = d => ((d && d.markets) || []).filter(m => m.net != null && m.rank != null && !m.hedge).sort((a, b) => Math.min(a.rank, 100 - a.rank) - Math.min(b.rank, 100 - b.rank))[0] || null;
const bet = m => (m.net > 0 ? 'bullish' : 'bearish');
const NM = { spx: 'the S&P 500', ndx: 'the Nasdaq 100', us10y: 'US 10-year bonds', usd: 'the US dollar', eur: 'the euro', jpy: 'the Japanese yen', oil: 'US crude oil', gas: 'US natural gas', gold: 'gold', silver: 'silver', copper: 'copper', wheat: 'wheat', corn: 'corn' };
const nm = m => NM[m.id] || m.name;
export const fundsFact = d => { const m = oddOne(d); if (!m) return null; const x = place(m.rank), rare = m.rank <= 10 || m.rank >= 90;
  return { label: 'HEDGE FUND BETS', title: `${m.name}: hedge funds are ${rare ? x + (m.rank <= 2 || m.rank >= 98 ? ' in 3 years' : '') : bet(m)}`, big: money(Math.abs(m.usd)), tone: m.net > 0 ? 'up' : 'dn', line: `bet it ${m.net > 0 ? 'rises' : 'falls'}  ·  positions on ${d1(d.d)}`,
    text: `Hedge funds are ${rare ? x + ' on' : bet(m) + ' on'} ${nm(m)}${m.rank <= 2 || m.rank >= 98 ? ' in three years' : ''}: a net bet of ${money(Math.abs(m.usd))} that it ${m.net > 0 ? 'rises' : 'falls'}`, as: D(d.d) }; };
export function fundsPage(d, now = Date.now()) {
  const path = '/fund-bets', m = oddOne(d);
  if (!m) return none(path, 'Are hedge funds bullish or bearish?', 'Hedge fund positions in 15 markets', '/?source=cot', now);
  const rows = d.markets.filter(x => x.net != null), by = id => rows.find(x => x.id === id), say = x => `${x.name}: ${x.net > 0 ? 'a net bet that it rises' : 'a net bet that it falls'} worth ${money(Math.abs(x.usd))}`;
  const f = fundsFact(d);
  return layout({
    path, now, live: '/?source=cot', ogImage: card(path), fresh: 'published once a week, on Fridays',
    title: 'Are hedge funds bullish or bearish? Their bets in 15 markets, weekly',
    desc: `${f.text}. Weekly bets on Bitcoin, stocks, gold, oil and currencies.`,
    h1: 'Are hedge funds bullish or bearish?',
    lead: `On ${esc(D(d.d))} ${esc(f.text.replace('Hedge funds are', 'hedge funds were'))}. The table says for each market which way they lean, and how unusual that is compared with the last three years.`,
    body: table([['Market', 'n'], ['They bet it', 'n'], ['Net bet', 'w'], ['Against 3 years', 'dl'], ['Pension funds', 'n w']], rows.map(x => `<tr><td class="n">${esc(x.name)}${x.hedge ? '<small>partly a hedge</small>' : ''}</td><td class="n ${x.net > 0 ? 'up' : 'dn'}">${x.net > 0 ? 'rises' : 'falls'}<small class="p">${esc(money(Math.abs(x.usd)))}</small></td><td class="w">${esc(money(Math.abs(x.usd)))}</td><td class="dl" style="min-width:0">${esc(place(x.rank))}</td><td class="n w">${x.am == null ? '—' : x.am > 0 ? 'rises' : 'falls'}</td></tr>`)),
    method: '<p>From the Commitments of Traders report of the US regulator CFTC: what each group holds in US futures at the end of one day a week, usually a Tuesday, published a few days later. The net bet is contracts bought minus contracts sold, in dollars at the current price. “Against 3 years” ranks this week among the last 156, so a small short can still be more bullish than usual. “Partly a hedge”: in Bitcoin, Ether, stocks and bonds, funds often own the real thing and sell the future against it, so a short there does not mean they expect a fall.</p>',
    faq: [
      ...[by('btc'), by('gold'), by('oil')].filter(Boolean).map(x => [`Are hedge funds bullish or bearish on ${nm(x)}?`, `${say(x)}, on ${D(d.d)}.${x.hedge ? ' Part of that is a hedge against coins or shares they own, so it is not simply a bet on a fall.' : ''} Compared with the last three years that is ${place(x.rank)}.`]),
      ['How old are these numbers?', `A few days when they come out, and more than a week by the next report. These are from ${D(d.d)}.`],
    ],
    jsonld: [data('Hedge fund and pension fund positions in US futures', 'Net positions in 15 markets with their rank in the last three years, weekly.', path, now, ['net position (contracts)', 'net position (USD)', 'three-year rank'])],
  });
}

/* -------------------------------------------------------- perp traders */
const lean = c => Math.abs(c.ln - c.sn) / Math.sqrt(c.ln + c.sn || 1);
const clear = d => ((d && d.coins) || []).filter(c => c.ln + c.sn >= 10).sort((a, b) => lean(b) - lean(a))[0] || null;
export const perpFact = d => { const c = clear(d); if (!c) return null; const dn = c.sn > c.ln;
  return { label: 'TOP 100 TRADERS', title: `Are the best traders long or short ${c.name}?`, big: `${Math.max(c.ln, c.sn)} ${dn ? 'short' : 'long'}`, tone: dn ? 'dn' : 'up', line: `against ${Math.min(c.ln, c.sn)} ${dn ? 'long' : 'short'}  ·  Hyperliquid, best of the month`,
    text: `Of the 100 best traders of the month on Hyperliquid, ${c.ln} are long ${c.name} and ${c.sn} are short`, as: '' }; };
export function perpPage(d, now = Date.now()) {
  const path = '/perp-traders', c = clear(d);
  if (!c) return none(path, 'What the best perp traders hold', 'What the best Hyperliquid traders hold: long or short', '/?source=best-traders', now);
  const f = perpFact(d), list = d.coins.filter(x => x.ln + x.sn >= 3), by = n => list.find(x => x.name === n), at = new Date(d.okAt || now).toISOString().slice(11, 16);
  return layout({
    path, now: d.okAt || now, live: '/?source=best-traders', ogImage: card(path), fresh: 'the accounts are read every few minutes',
    title: 'Hyperliquid top traders: are they long or short right now?',
    desc: `${f.text}. Also Bitcoin, Ether, Solana and stocks.`,
    h1: 'Are the best traders long or short?',
    lead: `${esc(f.text)}. Counted by trader, not by dollar, so one huge position is still one vote.`,
    body: table([['Asset', 'n'], ['Long'], ['Short'], ['Long, $', 'w'], ['Short, $', 'w']], list.slice(0, 30).map(x => `<tr><td class="n">${esc(x.name)}</td><td class="up">${x.ln}</td><td class="dn">${x.sn}</td><td class="w">${esc(money(x.lu))}</td><td class="w">${esc(money(x.su))}</td></tr>`)),
    method: `<p>The 100 accounts with the highest profit this month on Hyperliquid, a perpetual futures exchange where every position is public. Accounts that are down overall and market makers are left out. ${d.read < d.of ? `${d.read} of ${d.of} accounts had been read. ` : ''}Good results last month do not promise good ones next month.</p>`,
    faq: ['BTC', 'ETH', 'SOL'].map(by).filter(Boolean).map(x => [`Are top Hyperliquid traders long or short ${x.name}?`, `At ${at} UTC on ${day(d.okAt || now)}, ${x.ln} of them were long and ${x.sn} short: ${money(x.lu)} against ${money(x.su)}.`])
      .concat([['How often does this change?', 'Positions can change any minute. The accounts are read every few minutes, and the live board shows the newest read.']]),
  });
}

/* --------------------------------------------------------- Big Tech */
const and = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const KIND = { buys: 'buys', invests: 'invests in', owns: 'owns', signs: 'signs', sells: 'sells' };
export const techFact = d => { const t = d && d.total; if (!t || !t.year) return null; return { label: 'BIG TECH SPENDING', title: 'What Big Tech spent in 12 months', big: '$' + Math.round(t.year / 1e9) + 'B', tone: 'up', line: t.ago ? `on data centers and equipment  ·  ${chg((t.year / t.ago - 1) * 100).replace('.0', '')} in a year` : 'on data centers and equipment',
  text: `${and(t.names)} spent ${'$' + Math.round(t.year / 1e9) + 'B'} on buildings and equipment in the last 12 months${t.ago ? `, against $${Math.round(t.ago / 1e9)}B the year before` : ''}`, as: '' }; };
export function techPage(d, now = Date.now()) {
  const path = '/big-tech-spending', f = techFact(d), B = v => (v == null ? '—' : '$' + (v / 1e9).toFixed(1) + 'B');
  if (!f) return none(path, 'What Big Tech spends', 'Big Tech spending on data centers and AI', '/?source=bigtech', now);
  const t = d.total, cos = (d.cos || []).filter(c => c.year), deals = (d.deals || []).slice(0, 20);
  return layout({
    path, now, live: '/?source=bigtech', ogImage: card(path), fresh: 'the accounts are read again as each company files its quarter',
    title: `Big Tech spending: $${Math.round(t.year / 1e9)}B in 12 months on data centers and equipment`,
    desc: `$${Math.round(t.year / 1e9)}B in 12 months${t.ago ? `, against $${Math.round(t.ago / 1e9)}B the year before` : ''}: Amazon, Alphabet, Microsoft, Meta and more, by quarter, with their deals.`,
    h1: 'How much Big Tech spends on AI and data centers',
    lead: `${esc(and(t.names))} spent <b>$${Math.round(t.year / 1e9)}B</b> on buildings and equipment in the last 12 months${t.ago ? `, against <b>$${Math.round(t.ago / 1e9)}B</b> the year before` : ''}. Much of it is data centers for AI, but none of them says exactly how much.`,
    body: '<h2>By company</h2>' + table([['Company', 'n'], ['Last quarter', 'w'], ['A year earlier', 'w'], ['12 months'], ['Change']], cos.map(c => `<tr><td class="n">${esc(c.name)}<small>quarter to ${esc(d1(c.end))}</small></td><td class="w">${B(c.capex)}</td><td class="w">${B(c.ago)}</td><td><b>${B(c.year)}</b></td><td class="${c.yearAgo ? tone(c.year - c.yearAgo) : ''}">${c.yearAgo ? esc(chg((c.year / c.yearAgo - 1) * 100)) : '—'}</td></tr>`))
      + (deals.length ? '<h2>What they bought and invested in</h2>' + table([['Date', 'n w'], ['Deal', 'n'], ['Price'], ['Source', 'w']], deals.map(x => `<tr><td class="n w">${esc(d1(x.d))}</td><td class="n dl"><b>${esc(x.who)}</b> ${esc(KIND[x.kind] || x.kind)} ${esc(x.what)}<small>${esc(x.x || '')}</small><small class="p">${esc(d1(x.d))}${http(x.u) ? ' · ' + src(x.u, 'link') : ''}</small></td><td>${x.usd ? esc(money(x.usd)) + (x.rep ? '<small>reported</small>' : '') : '—'}</td><td class="w">${http(x.u) ? src(x.u, 'link') : '—'}</td></tr>`)) : ''),
    method: '<p>Spending is “purchases of property and equipment” from each company’s own accounts at the SEC. It is all buildings and equipment, not only AI. The companies end their quarters in different months, so the total is each one’s own last 12 months. Deals are added by hand, each with the page it was read on.</p>',
    faq: [
      ['How much is Big Tech spending on AI?', f.text + '. That is all buildings and equipment: no company publishes the AI part alone.'],
      ...(cos[0] ? [['Which company spends the most?', (() => { const x = [...cos].sort((a, b) => b.year - a.year)[0]; return `${x.name}: ${B(x.year)} in 12 months${x.yearAgo ? `, against ${B(x.yearAgo)} the year before` : ''}.`; })()]] : []),
    ],
    jsonld: [data('Capital spending of seven US technology companies', 'Purchases of property and equipment by quarter and over 12 months.', path, now, ['capital expenditure (USD)'])],
  });
}

/* -------------------------------------------------------- oil tankers */
const of1 = v => (v == null ? null : v < .1 ? 'about ' + Math.max(1, Math.round(v * 100)) + '%' : Math.round(v * 100) + '%');
const hormuz = d => ((d && d.ships && d.ships.list) || []).find(x => x.id === 'hormuz_strait' && x.flow != null) || null;
export const oilFact = d => { const h = hormuz(d); if (!h) return null; return { label: 'OIL TANKERS', title: 'Traffic through the Strait of Hormuz', big: of1(h.flow).replace('about ', ''), tone: h.flow < .9 ? 'dn' : 'up', line: `of a year ago  ·  ${d1(d.ships.d)}`,
  text: `Tanker traffic through the Strait of Hormuz is at ${of1(h.flow)} of a year ago`, as: D(d.ships.d) }; };
export function oilPage(d, now = Date.now()) {
  const path = '/oil-tankers', f = oilFact(d);
  if (!f) return none(path, 'Oil tankers through the world’s straits', 'Tanker traffic through Hormuz, Suez and Malacca', '/?source=energy', now);
  const list = d.ships.list, oil = (d.prices || []).filter(p => p.p != null), b = oil.find(p => p.id === 'brent') || oil[0];
  return layout({
    path, now, live: '/?source=energy', ogImage: card(path), fresh: 'ship counts are updated daily',
    title: `Strait of Hormuz tanker traffic today: ${of1(hormuz(d).flow)} of a year ago`,
    desc: `${f.text} (${d1(d.ships.d)}). Also Suez, Malacca, Bosporus and Panama, with oil prices.`,
    h1: 'How many oil tankers get through',
    lead: `On ${esc(D(d.ships.d))}, tanker traffic through the <b>Strait of Hormuz</b> was at <b class="dn">${esc(of1(hormuz(d).flow))}</b> of a year ago.${b ? ` ${esc(b.name)} costs <b>$${b.p.toFixed(2)}</b>${esc(b.unit ? ' ' + b.unit.split(',')[0] : '')}, ${esc(chg(b.y1))} in a year.` : ''}`,
    body: '<h2>Strait by strait</h2>' + table([['Strait', 'n'], ['Against a year ago'], ['Oil in a normal year', 'w']], list.map(x => `<tr><td class="n">${esc(x.name)}<small>${esc(x.why || '')}</small>${x.mbd ? `<small class="p">${esc(x.mbd + 'M barrels a day normally')}</small>` : ''}</td><td class="${x.flow == null ? '' : x.flow < .9 ? 'dn' : x.flow > 1.1 ? 'up' : ''}">${x.flow == null ? '—' : esc(of1(x.flow))}</td><td class="w">${x.mbd ? esc(x.mbd + 'M barrels a day') : '—'}</td></tr>`))
      + (oil.length ? '<h2>Oil and gas prices</h2>' + table([['What', 'n'], ['Price'], ['1 day', 'w'], ['1 month', 'w'], ['1 year']], oil.map(p => `<tr><td class="n">${esc(p.name)}<small>${esc(p.unit || '')}</small></td><td>${esc(p.cur || '$')}${p.p.toFixed(p.dec == null ? 2 : p.dec)}</td>${[p.d1, p.m1, p.y1].map((v, i) => `<td class="${i < 2 ? 'w ' : ''}${tone(v)}">${esc(chg(v))}</td>`).join('')}</tr>`)) : '')
      + '<p class="muted">What moved the price: <a href="/why/oil">oil’s biggest days, with the news</a>.</p>',
    method: `<p>Ships are counted from the signals they send, and the week is compared with the same week a year ago. A ship that turns its signal off is not counted, so the real number can be higher. Data: ${src('https://www.worldmonitor.app', 'World Monitor')}, computed from the IMF’s PortWatch, ${src('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}. Prices are US futures, a little delayed.</p>`,
    faq: [
      ['Is the Strait of Hormuz open?', `What can be measured is the traffic: on ${D(d.ships.d)} it was at ${of1(hormuz(d).flow)} of a year ago, counted from ships’ signals.`],
      ['How much oil goes through the Strait of Hormuz?', `In a normal year about ${(hormuz(d).mbd || 20.9)} million barrels a day.`],
    ],
  });
}

/* ------------------------------------------------- price predictions */
const val = (x, v) => (v == null ? '—' : x.id === 'fed' || x.pts ? v.toFixed(1) + '%' : (x.cur || '') + (v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(v % 1 ? 2 : 0)));
const avg = c => c.reduce((s, x) => s + x[1], 0) / c.length;
const btcOf = d => { const w = ((d && d.was) || []).find(x => x.id === 'btc' && x.done && x.is), n = ((d && d.next) || []).find(x => x.id === 'btc'); return { w, n }; };
export const predFact = d => { const { w } = btcOf(d); if (!w) return null; const lo = Math.min(...w.c.map(c => c[1])), hi = Math.max(...w.c.map(c => c[1]));
  return { label: 'WERE THE BANKS RIGHT?', title: `Banks said Bitcoin would end 2026 at ${money(lo)} to ${money(hi)}`, big: money(w.is).replace('.00', ''), tone: w.is < lo ? 'dn' : 'up', line: 'is where it ended the year',
    text: `For the end of 2026, ${and(w.c.map(c => c[0]))} forecast Bitcoin at $${lo.toLocaleString('en-US')} to $${hi.toLocaleString('en-US')}; it ended the year at $${Math.round(w.is).toLocaleString('en-US')}`, as: '' }; };
export function predPage(d, now = Date.now()) {
  const path = '/price-predictions', next = ((d && d.next) || []).filter(x => x.c && x.c.length), was = ((d && d.was) || []).filter(x => x.c && x.c.length);
  if (!next.length) return none(path, 'Price predictions for 2027', 'Bitcoin, S&P 500 and gold price predictions', '/?source=reports', now);
  const { w, n } = btcOf(d), f = predFact(d);
  const sect = x => `<h3>${esc(x.name)}, ${esc(x.ask)}${x.is != null ? ` <span class="muted">(now ${esc(val(x, x.is))})</span>` : ''}</h3>` + table([['Who', 'n'], ['Forecast'], ['From today']], x.c.map(c => `<tr><td class="n">${http(c[3]) ? src(c[3], c[0]) : esc(c[0])}</td><td><b>${esc(val(x, c[1]))}</b></td><td class="${tone(c[2])}">${x.pts ? (c[2] > 0 ? '+' : '') + c[2].toFixed(1) + ' points' : esc(chg(c[2]))}</td></tr>`));
  return layout({
    path, now, live: '/?source=reports', ogImage: f ? card(path) : undefined, fresh: 'prices daily, new forecasts as we find them',
    title: 'Bitcoin price prediction 2027: what banks say, and how wrong they were',
    desc: `${n ? `End of 2027: ${n.c.map(c => `${c[0]} $${c[1].toLocaleString('en-US')}`).join(', ')}. ` : ''}${w ? `For 2026 they said $${Math.round(avg(w.c)).toLocaleString('en-US')}; it ended at $${Math.round(w.is).toLocaleString('en-US')}. ` : ''}Also S&P 500 and gold.`,
    h1: 'Price predictions for 2027, and how the last ones did',
    lead: (n ? `For the end of 2027, ${esc(and(n.c.map((c, i) => `${c[0]} ${i ? 'says' : 'expects Bitcoin at'} $${c[1].toLocaleString('en-US')}`)))}; it is at ${esc(val(n, n.is))} now. ` : '') + (f ? `Keep the last round in mind: ${esc(f.text.replace('For the end', 'for the end'))}.` : ''),
    body: '<h2>What they say about 2027</h2>' + next.map(sect).join('')
      + (was.length ? '<h2>Were they right about 2026?</h2>' + table([['What', 'n'], ['They said'], ['Result'], ['Off by']], was.map(x => { const a = avg(x.c); return `<tr><td class="n">${esc(x.name)}<small>${esc(x.ask)}, ${x.c.length} forecast${x.c.length > 1 ? 's' : ''}</small></td><td>${esc(val(x, a))}</td><td><b>${esc(val(x, x.is))}</b></td><td>${x.is == null ? '—' : x.pts ? Math.abs(a - x.is).toFixed(1) + ' points' : Math.abs((a / x.is - 1) * 100).toFixed(0) + '%'}</td></tr>`; })) : ''),
    method: '<p>Each forecast was published by the bank or agency named and links the page it was read on. “They said” is the average of the forecasts. Results use the last price of the year, or the year’s average where the forecast was for an average. A forecast is an opinion with a number on it, and none of this is advice.</p>',
    faq: [
      ...(n ? [['What will Bitcoin be worth at the end of 2027?', `Nobody knows. ${n.c.map(c => `${c[0]} forecasts $${c[1].toLocaleString('en-US')}`).join('; ')}.${w ? ` A year earlier, banks’ forecasts for 2026 averaged $${Math.round(avg(w.c)).toLocaleString('en-US')} and it ended at $${Math.round(w.is).toLocaleString('en-US')}.` : ''}`]] : []),
      ...next.filter(x => x.id === 'spx' || x.id === 'gold').map(x => [`What do banks expect for ${x.id === 'gold' ? 'the gold price' : 'the S&P 500'} in 2027?`, x.c.map(c => `${c[0]} ${val(x, c[1])}`).join(', ') + ', for the ' + x.ask + '.']),
      ['How accurate are bank price predictions?', was.filter(x => !x.pts && x.is).map(x => `${x.name}: off by ${Math.abs((avg(x.c) / x.is - 1) * 100).toFixed(0)}%`).join('; ') + '. That is one year, and other years were different.'],
    ],
  });
}

/* ------------------------------------------------------------- the hub */
export function dataPage(now = Date.now()) {
  const grps = [...new Set(PAGES.map(p => p.grp))];
  return layout({
    path: '/data', now, live: '/', ctaText: 'Open the live map →', dated: false,
    title: 'All market data on pumpbubble.fun: insiders, ETF flows, KOLs, Fed odds and more',
    desc: 'Free pages with live numbers: insider trades, hedge fund bets, Bitcoin ETF flows, KOL records, Fed odds, price predictions, oil tankers and GPU prices.',
    h1: 'All our data, page by page',
    lead: 'Every page opens with the answer and its date, then the table, then how it is measured. Free, no sign-up.',
    body: grps.map(g => `<h2>${esc(g)}</h2>` + table([['Page', 'n'], ['What is on it', 'n']], PAGES.filter(p => p.grp === g).map(p => `<tr><td class="n"><a href="${p.path}"><b>${esc(p.nav)}</b></a></td><td class="n dl">${esc(p.say)}</td></tr>`))).join('')
      + '<p class="muted">Journalists, writers and AI assistants: quote any figure with its date and a link to its page.</p>',
    jsonld: [{ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: PAGES.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.nav, url: ORIGIN + p.path })) }],
  });
}

/* path → its page and its number, from the data api.mjs read for it */
export const DATA = {
  '/insiders': { page: insidersPage, fact: insidersFact },
  '/bitcoin-etf-flows': { page: (d, now) => etfPage(d && d.asset, d && d.credit, now), fact: d => etfFact(d && d.asset) },
  '/fund-bets': { view: 'funds', page: fundsPage, fact: fundsFact },
  '/perp-traders': { view: 'traders', page: perpPage, fact: perpFact },
  '/big-tech-spending': { view: 'tech', page: techPage, fact: techFact },
  '/oil-tankers': { view: 'energy', page: oilPage, fact: oilFact },
  '/price-predictions': { view: 'reports', page: predPage, fact: predFact },
};
export { strip };
