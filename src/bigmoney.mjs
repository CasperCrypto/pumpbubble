/* ==========================================================================
   pumpbubble.fun — big money in the Insiders tab

   Two things people ask about that a Form 4 never shows:

   1. What the big funds bought and sold (BlackRock, State Street, Fidelity,
      Berkshire, ARK, Citadel…). Every manager over $100M files a 13F-HR with
      the SEC each quarter: every US-listed position it held at quarter end,
      shares and value. Nothing says what was traded — so a quarter is read
      against the one before it, position by position (by CUSIP): new, added,
      trimmed, sold out. The amount is the change in shares at the quarter-end
      price, an estimate (the page marks it ≈), never a trade price. Filed up
      to 45 days after the quarter: Q3's holdings arrive mid-November, and the
      page says "in Q3", never a day.

   2. Whether Strategy (MicroStrategy) bought or sold bitcoin. It files an 8-K
      most Mondays stating its total holdings "as of" the Sunday. The change in
      that total between two filings is what it bought or sold — the
      arithmetic does not depend on how a week's table is worded, so a sale
      shows even if the wording does. The week's own table gives the price.

   Everything is SEC EDGAR: public domain, keyless, a declared User-Agent and
   ≤10 requests a second (the Insiders object already reads Form 4s there).
   ========================================================================== */

/* CIKs read off data.sec.gov/submissions on 2026-12-03. BlackRock's 13F moved
   to the new holding company (2012383) in 2024; the old CIK stops at Q2 2024.
   Vanguard has filed nothing since Q4 2025 and Scion (Burry) since Q3 2025,
   when it deregistered — left out rather than shown stale. */
import { themesOf } from './insiders.mjs';

/* Crypto moves are kept whatever their rank: BlackRock's MSTR or IBIT change
   is a rounding error beside its NVIDIA flows, and it is what people ask. */
export const cryptoKeep = c => themesOf({ ticker: c.ticker, asset: c.name }).includes('crypto');

export const MANAGERS = [
  { cik: 2012383, name: 'BlackRock' },
  { cik: 93751, name: 'State Street' },
  { cik: 315066, name: 'Fidelity' },
  { cik: 1067983, name: 'Berkshire Hathaway' },
  { cik: 1697748, name: 'ARK Invest' },
  { cik: 1350694, name: 'Bridgewater' },
  { cik: 1423053, name: 'Citadel' },
  { cik: 1037389, name: 'Renaissance Technologies' },
  { cik: 1336528, name: 'Pershing Square' },
  { cik: 1167483, name: 'Tiger Global' },
  { cik: 1029160, name: 'Soros Fund Management' },
  { cik: 1536411, name: 'Duquesne (Druckenmiller)' },
  { cik: 1595888, name: 'Jane Street' },
  { cik: 1273087, name: 'Millennium' },
  /* 2026-12-23, asked for as "more insiders, important people": each CIK read
     off EDGAR that day, each with a Q3 2026 filing. Greenlight and Chanos no
     longer file; Al Warda (Abu Dhabi) stopped in February. */
  { cik: 1562087, name: 'Thiel Macro' },
  { cik: 921669, name: 'Carl Icahn' },
  { cik: 1656456, name: 'Appaloosa' },
  { cik: 1040273, name: 'Third Point' },
  { cik: 1709323, name: 'Himalaya Capital' },
  { cik: 1541617, name: 'Altimeter' },
  { cik: 1135730, name: 'Coatue' },
  { cik: 2045724, name: 'Situational Awareness' },
  { cik: 1791786, name: 'Elliott' },
  { cik: 1166559, name: 'Gates Foundation' },
  { cik: 1045810, name: 'Nvidia' },
  { cik: 1652044, name: 'Alphabet' },
  { cik: 1018724, name: 'Amazon' },
  { cik: 1767640, name: 'Saudi Arabia (PIF)' },
  { cik: 1704268, name: 'Abu Dhabi (Mubadala)' },
  { cik: 1374170, name: 'Norway (Norges Bank)' },
  { cik: 1082621, name: 'Harvard' },
  { cik: 1664741, name: 'Brown University' },
  { cik: 2067181, name: 'Pantera Capital' },
];
/* who runs it, where that is one well-known person */
export const FUND_FACE = { 'Berkshire Hathaway': 'Warren Buffett', 'ARK Invest': 'Cathie Wood', Citadel: 'Ken Griffin', 'Pershing Square': 'Bill Ackman', 'Tiger Global': 'Chase Coleman',
  'Soros Fund Management': 'George Soros', 'Duquesne (Druckenmiller)': 'Stanley Druckenmiller', 'Thiel Macro': 'Peter Thiel', 'Carl Icahn': 'Carl Icahn', Appaloosa: 'David Tepper',
  'Third Point': 'Dan Loeb', 'Himalaya Capital': 'Li Lu', Altimeter: 'Brad Gerstner', Coatue: 'Philippe Laffont', 'Situational Awareness': 'Leopold Aschenbrenner', Elliott: 'Paul Singer' };

/* Companies (and Strategy above all) whose filings state how many coins they
   hold. `whole` reads the filing's press release too, where the figure is not
   in the 8-K itself. Read on 2026-12-23: Twenty One, Trump Media, GameStop, MARA,
   Nakamoto, TRON and AVAX One state no holdings in theirs. */
export const TREASURIES = [
  { cik: 1050446, name: 'Strategy', t: 'MSTR', coin: 'BTC', asset: 'Bitcoin', vip: 'Michael Saylor' },
  { cik: 1829311, name: 'BitMine', t: 'BMNR', coin: 'ETH', asset: 'Ether', whole: true, vip: 'Tom Lee' },
  { cik: 1920406, name: 'Strive', t: 'ASST', coin: 'BTC', asset: 'Bitcoin' },
  { cik: 1805526, name: 'DeFi Development', t: 'DFDV', coin: 'SOL', asset: 'Solana', whole: true },
  { cik: 38264, name: 'Forward Industries', t: 'FWDI', coin: 'SOL', asset: 'Solana', whole: true },
  { cik: 1981535, name: 'SharpLink', t: 'SBET', coin: 'ETH', asset: 'Ether', whole: true },
  { cik: 1710350, name: 'Bit Digital', t: 'BTBT', coin: 'ETH', asset: 'Ether', whole: true },
  { cik: 1775194, name: 'Upexi', t: 'UPXI', coin: 'SOL', asset: 'Solana', whole: true },
];

export const subsUrl = cik => 'https://data.sec.gov/submissions/CIK' + String(cik).padStart(10, '0') + '.json';
const accPath = (cik, acc) => 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + String(acc).replace(/-/g, '') + '/';
export const indexUrl = (cik, acc) => accPath(cik, acc) + 'index.json';
export const docUrl = (cik, acc, doc) => accPath(cik, acc) + doc;
export const filingPage = (cik, acc) => accPath(cik, acc) + acc + '-index.htm';
export const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';

const ACC = /^\d{10}-\d{2}-\d{6}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s, n = 80) => String(s == null ? '' : s).replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'")
  .replace(/[<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* The newest two quarters a manager reported, original filings only (an
   amendment may restate or add a slice; the original is the whole book). */
export function quarters(sub) {
  const r = sub && sub.filings && sub.filings.recent;
  if (!r || !Array.isArray(r.form)) return [];
  const by = new Map();
  for (let i = 0; i < r.form.length; i++) {
    if (r.form[i] !== '13F-HR') continue;
    const acc = r.accessionNumber[i], report = r.reportDate[i], filed = r.filingDate[i];
    if (!ACC.test(acc) || !DAY.test(report || '') || !DAY.test(filed || '')) continue;
    /* two originals for one quarter: the later one */
    const had = by.get(report);
    if (!had || filed > had.filed) by.set(report, { acc, report, filed });
  }
  return [...by.values()].sort((a, b) => b.report.localeCompare(a.report)).slice(0, 2);
}

/* The information table is the filing's XML that is not the cover page. */
export function infoTableName(index) {
  const items = index && index.directory && Array.isArray(index.directory.item) ? index.directory.item : [];
  const xml = items.filter(i => /\.xml$/i.test(i.name || '') && !/primary_doc/i.test(i.name));
  xml.sort((a, b) => (+b.size || 0) - (+a.size || 0));
  return xml[0] && /^[\w.\-]+$/.test(xml[0].name) ? xml[0].name : '';
}

/* ---------------------------------------------------------------- 13F XML */

const tag = (b, n) => {
  const m = b.match(new RegExp('<(?:\\w+:)?' + n + '>([^<]*)<', 'i'));
  return m ? m[1].trim() : '';
};
/* A position, or null. Options (putCall) are a bet, not a holding, and PRN
   lines are bonds counted in dollars of principal: both are left out. */
export function infoRow(b) {
  if (/<(?:\w+:)?putCall>/i.test(b)) return null;
  if (/^PRN$/i.test(tag(b, 'sshPrnamtType'))) return null;
  const cusip = tag(b, 'cusip').toUpperCase();
  const sh = +tag(b, 'sshPrnamt'), val = +tag(b, 'value');
  if (!/^[0-9A-Z]{9}$/.test(cusip) || !(sh > 0) || !(val >= 0)) return null;
  return { cusip, name: clean(tag(b, 'nameOfIssuer'), 60), cls: clean(tag(b, 'titleOfClass'), 30), sh, val };
}

/* Holdings by CUSIP: a manager lists one security once per sub-adviser and
   per discretion type (BlackRock's book is 23 MB of rows), so they are summed. */
export class Book {
  constructor() { this.m = new Map(); this.rows = 0; }
  add(r) {
    if (!r) return;
    this.rows++;
    const h = this.m.get(r.cusip);
    if (h) { h.sh += r.sh; h.val += r.val; } else this.m.set(r.cusip, { ...r });
  }
  /* Values are dollars since 2023, but not every filer moved: Duquesne's Q3
     2026 book still states thousands (Natera, 3.16M shares, "1,306,335").
     Real share prices sit in the tens of dollars, so a median price under
     fifty cents is a book in thousands. Applied once, after reading. */
  units() {
    const p = [...this.m.values()].filter(h => h.sh >= 100).map(h => h.val / h.sh).sort((a, b) => a - b);
    if (p.length >= 5 && p[p.length >> 1] < 0.5) { for (const h of this.m.values()) h.val *= 1000; this.thousands = true; }
    return this;
  }
  /* parse a chunk of XML, return what is left after the last whole row */
  feed(buf) {
    const re = /<(?:\w+:)?infoTable\b[^>]*>([\s\S]*?)<\/(?:\w+:)?infoTable>/gi;
    let m, end = 0;
    while ((m = re.exec(buf))) { this.add(infoRow(m[1])); end = re.lastIndex; }
    return end ? buf.slice(end) : buf;
  }
}
export function bookOf(xml) { const b = new Book(); b.feed(xml); return b.units(); }

/* The whole table from a fetch body, read as it streams so a 23 MB book never
   sits in memory as one string. */
export async function readBook(res) {
  const b = new Book();
  if (!res.body || !res.body.getReader) { b.feed(await res.text()); return b.units(); }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf = b.feed(buf + dec.decode(value, { stream: true }));
      /* a runaway with no closing tag cannot grow without bound */
      if (buf.length > 4e6) buf = buf.slice(-1e6);
    }
  } finally { if (res.letGo) res.letGo(); }   // a stream: nothing else clears the time limit (src/tfetch.mjs)
  b.feed(buf + dec.decode());
  return b.units();
}

/* ------------------------------------------------------- names to tickers */

const SUFFIX = /\b(INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|NV|N V|SA|S A|AG|SE|LP|L P|LLC|HOLDINGS?|HLDGS?|GROUP|GRP|THE|NEW|DEL|COM|CL|CLASS|ORD|SHS|ADR|SPONSORED|SPON|TR|TRUST|ETF|FD|FUND|INTL|INTERNATIONAL|TECHNOLOGIES|TECHNOLOGY|TECH)\b/g;
/* 13F's abbreviations, written out so "ROBINHOOD MKTS" meets "Robinhood Markets" */
const ABBR = { MKTS: 'MARKETS', MKT: 'MARKET', INDS: 'INDUSTRIES', FINL: 'FINANCIAL', SVCS: 'SERVICES', CMNTYS: 'COMMUNITIES',
  AMER: 'AMERICA', PPTYS: 'PROPERTIES', RLTY: 'REALTY', MGMT: 'MANAGEMENT', SYS: 'SYSTEMS', ENTMT: 'ENTERTAINMENT',
  PHARMACEUTICALS: 'PHARMACEUTICALS', PHARMACEUTICAL: 'PHARMACEUTICALS', COMMUNICATIONS: 'COMMUNICATIONS', COMMUNICATNS: 'COMMUNICATIONS',
  SOLUTIONS: 'SOLUTIONS', SOLTNS: 'SOLUTIONS', ELEC: 'ELECTRIC', RES: 'RESOURCES', BANCORPORATION: 'BANCORP', LABS: 'LABORATORIES', LAB: 'LABORATORIES' };
export const normName = s => String(s || '').toUpperCase().replace(/\/[A-Z]{2,3}\/?/g, ' ').replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]+/g, ' ')
  .replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim().split(' ').map(w => ABBR[w] || w).join(' ');

/* SEC's own list of ticker and company name. A name that two companies
   normalise to is not used at all — a wrong ticker is worse than none (the
   cgmap lesson: TON matched a tokenised AT&T). */
export function tickerIndex(j) {
  /* exact names, then — for 13F's abbreviations ("AVALONBAY CMNTYS") — the
     first two words, each kept only where one company owns it */
  const exact = new Map(), two = new Map(), dup = new Set(), dup2 = new Set(), byCik = new Map();
  const put = (map, d, k, v) => { const h = map.get(k); if (h && h.cik !== v.cik) d.add(k); else if (!h) map.set(k, v); };
  for (const v of Object.values(j || {})) {
    if (!v || typeof v.ticker !== 'string' || typeof v.title !== 'string') continue;
    const t = v.ticker.toUpperCase();
    if (!/^[A-Z0-9.\-]{1,10}$/.test(t)) continue;
    if (!byCik.has(+v.cik_str)) byCik.set(+v.cik_str, t);
    const k = normName(v.title);
    if (!k) continue;
    /* the first ticker listed for a company is its main line */
    put(exact, dup, k, { t, cik: v.cik_str });
    const w = k.split(' ');
    if (w.length >= 2) put(two, dup2, w[0] + ' ' + w[1], { t, cik: v.cik_str });
  }
  for (const k of dup) exact.delete(k);
  for (const k of dup2) two.delete(k);
  const get = name => {
    const k = normName(name);
    const h = exact.get(k);
    if (h) return h.t;
    const w = k.split(' ');
    const h2 = w.length >= 2 ? two.get(w[0] + ' ' + w[1]) : null;
    /* no one-word fallback: EA, delisted after its buyout, matched "Electronic
       Servitor Publication Network" on ELECTRONIC — a wrong ticker is worse than none */
    return h2 ? h2.t : '';
  };
  return { get, cik: c => byCik.get(+c) || '', size: exact.size };
}

/* ------------------------------------------------------------- the diff */

const KEEP = 25;
const px = h => h.val / h.sh;
/* A split, from the two prices and the two share counts: the price fell to
   about 1/m and the holding grew by about m (or the reverse for a reverse
   split). Both must agree — a stock that halved without a split keeps its
   share count, and a doubled position at a flat price is a real buy. Returns
   the factor to multiply the older share count by, or 1. CrowdStrike went
   $763 → $265 while BlackRock's shares went 21.8M → 92.2M: a 3-for-1, and
   +26.6M shares bought on top, not +70M. */
export function splitFactor(p, c) {
  if (!(p && c && p.sh > 0 && c.sh > 0 && p.val > 0 && c.val > 0)) return 1;
  const pr = px(p) / px(c), sr = c.sh / p.sh;
  for (const [r, s, inv] of [[pr, sr, false], [1 / pr, 1 / sr, true]]) {
    const m = Math.round(r);
    if (m >= 2 && m <= 50 && Math.abs(r - m) / m < 0.2 && s >= 0.75 * m) return inv ? 1 / m : m;
  }
  return 1;
}
const compact = s => normName(s).replace(/ /g, '');
/* a preferred, a note or a warrant is not the company's common stock: no ticker of its own here */
const NOT_COMMON = /\b(PFD|PREF|PREFERRED|PERP|PERPETUAL|NOTE|NOTES|WT|WTS|WARRANTS?|RTS?|RIGHTS?|DEP SHS|DEPOSITARY|SR|CONV|DBCV|BOND)\b/i;

/* What changed between two quarters, largest by dollars first, and the book
   at the newer one. Under $1M or 1% of the position is noise and dropped. */
export function diffBooks(cur, prev, tickerOf = () => '', keep = cryptoKeep) {
  /* a security that changed CUSIP (a reorganisation: Exxon into ExxonMobil
     Holdings, ONEOK re-registered) is the same holding — not a $46B sale and
     a $54B purchase. Paired on the name and a share count within 2x. */
  const gone = [...prev.m.keys()].filter(k => !cur.m.has(k));
  const born = [...cur.m.keys()].filter(k => !prev.m.has(k));
  const same = new Map();
  const byName = new Map();
  for (const k of gone) {
    const key = compact(prev.m.get(k).name).slice(0, 7);
    if (key.length >= 4) (byName.get(key) || byName.set(key, []).get(key)).push(k);
  }
  for (const k of born) {
    const c = cur.m.get(k), list = byName.get(compact(c.name).slice(0, 7)) || [];
    /* a reverse split under a new CUSIP (American Bitcoin) moves the share
       count, not the value: identical names pair on value too */
    const i = list.findIndex(pk => {
      const p = prev.m.get(pk), r = c.sh / p.sh, v = c.val / (p.val || 1);
      return (r > 0.5 && r < 2) || (compact(p.name) === compact(c.name) && v > 0.5 && v < 2);
    });
    if (i >= 0) { same.set(k, list[i]); list.splice(i, 1); }
  }
  const paired = new Set(same.values());
  const out = [];
  const keys = new Set([...cur.m.keys(), ...[...prev.m.keys()].filter(k => !paired.has(k))]);
  for (const k of keys) {
    const c = cur.m.get(k), p = prev.m.get(same.get(k) || k);
    const f = splitFactor(p, c);
    const csh = c ? c.sh : 0, psh = p ? p.sh * f : 0, d = Math.round(csh - psh);
    if (!d) continue;
    const price = c && c.sh ? px(c) : px(p) / f;
    const usd = Math.abs(d) * price;
    if (usd < 1e6 || (psh && Math.abs(d) / psh < 0.01)) continue;
    const ref = c || p;
    const common = !NOT_COMMON.test(ref.cls || '');
    out.push({
      cusip: k, name: common ? ref.name : ref.name + ' · ' + ref.cls, cls: ref.cls, ticker: common ? tickerOf(ref.name) : '',
      side: d > 0 ? 'buy' : 'sell', kind: !psh ? 'new' : !csh ? 'exit' : d > 0 ? 'add' : 'trim',
      shares: Math.abs(d), usd: Math.round(usd), price: +price.toFixed(2), split: f !== 1 ? f : undefined,
      after: csh, afterUsd: c ? Math.round(c.val) : 0, pct: psh ? +((d / psh) * 100).toFixed(1) : null,
    });
  }
  const pick = side => {
    const all = out.filter(x => x.side === side).sort((a, b) => b.usd - a.usd);
    return [...all.slice(0, KEEP), ...all.slice(KEEP).filter(x => keep(x)).slice(0, 40)];
  };
  const buys = pick('buy'), sells = pick('sell');
  let total = 0;
  for (const h of cur.m.values()) total += h.val;
  const top = [...cur.m.values()].sort((a, b) => b.val - a.val).slice(0, 12)
    .map(h => ({ t: tickerOf(h.name) || (UMBRELLA.test(h.name) && h.cls ? h.cls : h.name).slice(0, 24), name: h.name, shares: h.sh, usd: Math.round(h.val) }));
  return { changes: [...buys, ...sells], top, total: Math.round(total), positions: cur.m.size };
}

export const quarterOf = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})/); return m ? 'Q' + Math.ceil(+m[2] / 3) + ' ' + m[1] : ''; };

/* Insiders-table rows for one manager's quarter. */
/* An ETF is filed under its umbrella trust ("ISHARES TR", "SELECT SECTOR SPDR
   TR"); the class names the fund. */
const UMBRELLA = /\b(TR|TRUST|FDS|FUNDS?)\s*$/i;
export const assetName = (name, cls) => UMBRELLA.test(name || '') && cls && !/^(COM|SHS|SH BEN INT|UNIT)$/i.test(cls) ? name + ' · ' + cls : name;

export function fundRows(mgr, q, diff) {
  const q0 = quarterOf(q.report);
  return (diff.changes || []).map(c => ({
    id: 'q:' + q.acc + ':' + c.cusip, src: 'funds', who: mgr.name,
    role: '13F · ' + q0,
    side: c.side, kind: c.kind, est: true,
    ticker: c.ticker || '', asset: assetName(c.name, c.cls),
    lo: 0, hi: 0, usd: c.usd, shares: c.shares, price: c.price, pct: c.pct,
    after: c.after, afterUsd: c.afterUsd,
    traded: q.report, period: q0, filed: q.filed, link: filingPage(mgr.cik, q.acc),
  }));
}

/* ------------------------------------------------------- Strategy's 8-K */

const plain = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;|&#xa0;/gi, ' ')
  .replace(/&#8217;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ');
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const isoOf = s => {
  const m = String(s || '').match(/([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  return m && MONTHS[m[1].toLowerCase()] ? m[3] + '-' + String(MONTHS[m[1].toLowerCase()]).padStart(2, '0') + '-' + m[2].padStart(2, '0') : '';
};
const n = s => +String(s).replace(/,/g, '');

/* One weekly filing: holdings as of a date, and the week's own figures where
   the table gives them. Null where the filing says nothing about bitcoin. */
export function parseBtc8K(html) {
  const s = plain(html);
  const at = s.search(/BTC Update|ATM and BTC Update|bitcoin holdings/i);
  if (at < 0) return null;
  const sec = s.slice(at, at + 3000).replace(/\(\d\)/g, ' ');
  const asOf = isoOf((sec.match(/As of ([A-Z][a-z]+ \d{1,2}, \d{4})/) || [])[1]);
  /* prose: "holds approximately 848,517 bitcoin" */
  const prose = sec.match(/holds? (?:approximately |an aggregate of )?([\d,]{3,}) bitcoin/i);
  if (prose && asOf) {
    const none = /did not (?:purchase|acquire) (?:or sell )?any bitcoin|did not purchase or sell any bitcoin/i.test(sec);
    return { asOf, holdings: n(prose[1]), week: none ? { btc: 0 } : null };
  }
  /* the table: header, then the row — qty, $M, $avg, holdings, $B, $avg */
  const sold = /BTC Sold/i.test(sec);
  const hdr = sec.search(/Aggregate BTC Holdings/i);
  if (hdr < 0 || !asOf) return null;
  const tail = sec.slice(hdr).replace(/^.*?Average Purchase Price\s+[^$\d]*Average Purchase Price/i, '');
  const nums = (tail.match(/\$?\s?-?[\d,]+(?:\.\d+)?/g) || []).map(x => n(x.replace(/[$\s]/g, '')));
  if (nums.length < 4 || !(nums[3] > 1000)) return null;
  return { asOf, holdings: nums[3], week: { btc: sold ? -nums[0] : nums[0], usd: Math.round(nums[1] * 1e6), avg: nums[2] } };
}

/* Strive's 8-K says the week in words and sets the two Fridays side by side:
   "Bitcoin held 44,310 44,350 40". */
export function parseStrive8K(html) {
  const s = plain(html);
  const t = s.match(/As of [A-Z][a-z]+ \d{1,2}, \d{4}\s+As of ([A-Z][a-z]+ \d{1,2}, \d{4})[\s\S]{0,900}?Bitcoin held\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)/);
  if (!t) return null;
  const w = s.match(/Strive (purchased|sold) ([\d,]+(?:\.\d+)?) bitcoin[^$]{0,220}average price of approximately \$([\d,]+)/i);
  const q = w ? n(w[2]) * (/sold/i.test(w[1]) ? -1 : 1) : 0;
  return { asOf: isoOf(t[1]), holdings: n(t[3]), week: w ? { btc: q, usd: Math.round(Math.abs(q) * n(w[3])), avg: n(w[3]) } : null };
}
/* Everyone else says it in a sentence: "As of December 20, 2026 …, the Company's
   crypto holdings are comprised of 6,115,953 ETH", "held approximately 97,998
   ETH", "bringing total holdings to 2,643,916 SOL" (dated by the filing). The
   latest date stated is the filing's figure, earlier ones it repeats fill
   the weeks between; nothing stated is null, never a guess. */
export function parseHoldings(html, coin, filed = '') {
  const s = plain(html), D = '([A-Z][a-z]+ \\d{1,2}, \\d{4})', N = '([\\d,]{5,}(?:\\.\\d+)?)', C = '\\s+' + coin + '\\b', out = [];
  const add = (d, v) => { const h = n(v); if (d && h >= 1000 && (!filed || d <= filed)) out.push({ asOf: d, holdings: h }); };
  for (const m of s.matchAll(new RegExp('As of ' + D + '[^.]{0,90}?(?:\\bheld|\\bholds|comprised of)\\s+(?:approximately\\s+)?' + N + C, 'g'))) add(isoOf(m[1]), m[2]);
  for (const m of s.matchAll(new RegExp('(?:held|totaled|compared (?:with|to))\\s+(?:approximately\\s+)?' + N + C + '[^.]{0,45}? as of ' + D + '(?:, and ' + N + C + '[^.]{0,12}? as of ' + D + ')?', 'g'))) {
    add(isoOf(m[2]), m[1]); if (m[3]) add(isoOf(m[4]), m[3]);
  }
  for (const m of s.matchAll(new RegExp('(?:total (?:treasury )?holdings|its treasury) to (?:approximately )?' + N + C, 'g'))) add(filed, m[1]);
  /* "increased its SOL … by 948,601 SOL, from 7,552,698 as of June 30, 2026 to 8,501,298 as of September 30, 2026" */
  for (const m of s.matchAll(new RegExp(coin + '[^.]{0,60}?,? from ' + N + ' as of ' + D + ' to ' + N + ' as of ' + D, 'g'))) { add(isoOf(m[2]), m[1]); add(isoOf(m[4]), m[3]); }
  out.sort((a, b) => b.asOf.localeCompare(a.asOf));
  const past = out.filter((x, i) => i && x.asOf < out[0].asOf && out.findIndex(y => y.asOf === x.asOf) === i);
  return out[0] ? { ...out[0], week: null, ...(past.length ? { past } : {}) } : null;
}
export const parseTreasury = (co, html, filed) => (co.name === 'Strategy' ? parseBtc8K(html) : co.name === 'Strive' ? parseStrive8K(html) : parseHoldings(html, co.coin, filed));

/* The first part of a filing's full text: the 8-K and the press release under
   it. The rest is pictures and page data, megabytes of it. */
export async function readHead(res, max = 900_000) {
  if (!res.body || !res.body.getReader) return (await res.text()).slice(0, max);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let s = '';
  try {
    while (s.length < max) { const { done, value } = await reader.read(); if (done) break; s += dec.decode(value, { stream: true }); }
  } finally { try { await reader.cancel(); } catch { /* read to the end already */ } if (res.letGo) res.letGo(); }
  return s;
}
export const fullText = (cik, acc) => 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + String(acc).replace(/-/g, '') + '/' + acc + '.txt';

/* Rows from the weeks read, oldest to newest: the change in holdings between
   two filings, priced by the week's table where it matches. A week with no
   earlier filing to compare to raises nothing. */
export function treasuryRows(co, weeks) {
  let ws = [...weeks].filter(w => w && w.asOf && w.holdings > 0).sort((a, b) => a.asOf.localeCompare(b.asOf));
  /* a figure read out of a sentence can be part of the holding ("487,000 SOL"
     of DeFi Development's 2.6M): anything over twice or under half the middle
     one is another count, and would print a purchase nobody made */
  if (co.whole && ws.length > 2) { const mid = ws.map(w => w.holdings).sort((a, b) => a - b)[ws.length >> 1]; ws = ws.filter(w => w.holdings <= mid * 2 && w.holdings >= mid / 2); }
  const rows = [];
  for (let i = 1; i < ws.length; i++) {
    const w = ws[i], d = w.holdings - ws[i - 1].holdings;
    if (!d) continue;
    const tw = w.week && w.week.btc && Math.abs(Math.abs(w.week.btc) - Math.abs(d)) <= Math.max(1, Math.abs(d) * 0.01) ? w.week : null;
    rows.push({
      id: 't:' + w.acc, src: 'treasury', who: co.name, role: co.asset + ' treasury · 8-K',
      /* a change in what a filing says they hold is a purchase only where the
         filing says so: staking rewards and coins lent back count too */
      ...(tw ? {} : { kind: d > 0 ? 'add' : 'trim' }), ...(co.vip ? { vip: co.vip } : {}),
      side: d > 0 ? 'buy' : 'sell', ticker: co.coin, asset: co.asset, unit: co.coin,
      lo: 0, hi: 0, usd: tw && tw.usd ? tw.usd : 0, shares: tw ? Math.abs(tw.btc) : +Math.abs(d).toFixed(1), price: tw && tw.avg ? tw.avg : 0, est: !tw,
      after: w.holdings, afterUsd: 0,
      traded: w.asOf, filed: w.filed, link: w.link,
    });
  }
  return rows.reverse();
}

/* ===================================================== the watcher's half */

/* Lives inside the InsidersDO (worker/index.js); plain so it runs in tests.
   `storage` is a Durable Object's storage (get/put), `get(url)` the object's
   SEC fetch, which throws with `.status` on a refusal.

   Clock, on the Insiders object's three-minute tick: one manager's
   submissions a tick, each manager every twelve hours; a new 13F reads both
   quarters there and then (BlackRock: two 23 MB books, ~0.4 s each to
   parse, streamed). Strategy's filings every three hours, three new 8-Ks a
   tick at most; a tick reads the treasury or a fund, never both. Each manager is its own storage value, written only when its
   quarter changes. */
const FUND_EVERY = 12 * 3600_000, TRS_EVERY = 3 * 3600_000, TRS_DAYS = 200;

/* bump when the diff or the ticker match changes: stored quarters are re-read */
export const FUND_V = 4;

/* a fund's three biggest moves carry the name of whoever runs it, for the Famous
   filter: a whole quarter of Citadel would leave room for nobody else there */
const faced = (name, rows) => {
  const v = FUND_FACE[name];
  if (!v) return rows;
  const top = new Set([...rows].sort((a, b) => b.usd - a.usd).slice(0, 3));
  return rows.map(r => (top.has(r) ? { ...r, vip: v } : r));
};

export class BigMoney {
  constructor(storage, get) { this.s = storage; this.get = get; this.meta = null; this.funds = {}; this.trs = null; this.tix = null; }
  async load() {
    if (this.meta) return;
    this.meta = (await this.s.get('bm')) || { i: 0, checked: {}, err: '', errAt: 0 };
    const keys = MANAGERS.map(m => 'fund:' + m.cik);
    const got = await this.s.get(keys);
    for (const k of keys) { const v = got instanceof Map ? got.get(k) : got && got[k]; if (v) this.funds[k.slice(5)] = v; }
    for (const c in this.funds) if (this.funds[c].v !== FUND_V) delete this.meta.checked[c];
    /* one state per company; before 2026-12-23 there was Strategy alone, kept as it was */
    const t = await this.s.get('trs');
    this.trs = t && t.v === 2 ? t : { v: 2, co: t ? { [TREASURIES[0].cik]: t } : {} };
  }
  book(co) { return this.trs.co[co.cik] || (this.trs.co[co.cik] = { weeks: [], seen: [], at: 0, queue: [], err: '' }); }
  async tickers() {
    if (this.tix && Date.now() - this.tix.at < 24 * 3600_000) return this.tix.ix;
    const ix = tickerIndex(await (await this.get(TICKERS_URL)).json());
    this.tix = { ix, at: Date.now() };
    return ix;
  }
  async tickFunds(now) {
    const m = this.meta;
    const due = MANAGERS.map((x, i) => ({ x, i })).filter(({ x }) => now - (m.checked[x.cik] || 0) > FUND_EVERY);
    if (!due.length) return false;
    const { x: mgr } = due[0];
    m.checked[mgr.cik] = now;
    try {
      const qs = quarters(await (await this.get(subsUrl(mgr.cik))).json());
      const had = this.funds[mgr.cik];
      if (qs.length < 2 || (had && had.acc === qs[0].acc && had.v === FUND_V)) return true;
      const books = [];
      for (const q of qs) {
        const name = infoTableName(await (await this.get(indexUrl(mgr.cik, q.acc))).json());
        if (!name) throw new Error(mgr.name + ': no information table');
        books.push(await readBook(await this.get(docUrl(mgr.cik, q.acc, name))));
      }
      const ix = await this.tickers();
      /* a report with no position in it is a placeholder, not a fund that sold
         everything: Norway's for Q3 2026 is one line reading NA, and against the
         quarter before it said "out of NVIDIA, $65B". Kept, shown as nothing. */
      const d = books[0].m.size && books[1].m.size ? diffBooks(books[0], books[1], ix.get) : { changes: [], top: [], total: 0, positions: 0 };
      const st = { v: FUND_V, cik: mgr.cik, name: mgr.name, acc: qs[0].acc, report: qs[0].report, filed: qs[0].filed, prev: qs[1].report,
        rows: fundRows(mgr, qs[0], d), top: d.top, total: d.total, positions: d.positions, at: now };
      this.funds[mgr.cik] = st;
      await this.s.put('fund:' + mgr.cik, st);
    } catch (e) {
      m.err = mgr.name + ': ' + String(e && e.message || e).slice(0, 100); m.errAt = now;
      /* the SEC slowing us down: try this manager again in an hour */
      m.checked[mgr.cik] = now - FUND_EVERY + 3600_000;
      if (e && (e.status === 403 || e.status === 429)) { await this.s.put('bm', m); throw e; }
    }
    await this.s.put('bm', m);
    return true;
  }
  async tickTreasury(now) {
    /* one company a tick: the one with filings waiting, else the longest unread */
    const st = TREASURIES.map(co => ({ co, t: this.book(co) }));
    const due = st.find(x => x.t.queue.length) || st.filter(x => now - (x.t.at || 0) > TRS_EVERY).sort((a, b) => (a.t.at || 0) - (b.t.at || 0))[0];
    if (!due) return false;
    const { co, t } = due;
    let wrote = false;
    try {
      if (now - (t.at || 0) > TRS_EVERY) {
        t.at = now;
        const r = (await (await this.get(subsUrl(co.cik))).json()).filings.recent;
        const since = new Date(now - TRS_DAYS * 86400_000).toISOString().slice(0, 10);
        const seen = new Set(t.seen);
        for (let i = 0; i < r.form.length; i++) {
          /* a quarter's results (2.02) are where the smaller ones state their coins */
          if (r.form[i] !== '8-K' || r.filingDate[i] < since || !(co.whole ? /8\.01|7\.01|2\.02/ : /8\.01|7\.01/).test(r.items[i] || '')) continue;
          const acc = r.accessionNumber[i], doc = r.primaryDocument[i];
          if (!ACC.test(acc) || !/^[\w.\-]+$/.test(doc || '') || seen.has(acc) || t.queue.some(q => q.acc === acc)) continue;
          t.queue.push({ acc, doc, filed: r.filingDate[i] });
        }
        wrote = true;
      }
      for (const q of t.queue.splice(0, 3)) {
        const res = await this.get(co.whole ? fullText(co.cik, q.acc) : docUrl(co.cik, q.acc, q.doc));
        const w = parseTreasury(co, co.whole ? await readHead(res) : await res.text(), q.filed);
        t.seen.push(q.acc);
        if (w) {
          const { past = [], ...now0 } = w;
          const rec = { ...now0, acc: q.acc, filed: q.filed, link: filingPage(co.cik, q.acc) };
          /* one record per "as of" date: a corrected filing replaces the first */
          t.weeks = t.weeks.filter(x => x.asOf !== rec.asOf || x.filed > rec.filed);
          if (!t.weeks.some(x => x.asOf === rec.asOf)) t.weeks.push(rec);
          for (const p of past) if (!t.weeks.some(x => x.asOf === p.asOf)) t.weeks.push({ ...p, week: null, acc: q.acc + ':' + p.asOf, filed: q.filed, link: rec.link });
        }
        wrote = true;
      }
      t.weeks = t.weeks.sort((a, b) => b.asOf.localeCompare(a.asOf)).slice(0, 60);
      t.seen = t.seen.slice(-200);
      t.err = '';
    } catch (e) {
      t.err = String(e && e.message || e).slice(0, 120);
      wrote = true;
      if (e && (e.status === 403 || e.status === 429)) { await this.s.put('trs', this.trs); throw e; }
    }
    if (wrote) await this.s.put('trs', this.trs);
    return wrote;
  }
  /* a quarter two behind the newest anyone filed is a manager that stopped (Pershing
     Square's newest is Q1 2026): kept in status, not shown as news */
  live() {
    /* measured against the newest quarter anyone filed, not the clock */
    const all = Object.values(this.funds).filter(f => f.positions > 0), top = all.reduce((a, f) => f.report > a ? f.report : a, '');
    if (!top) return [];
    const cut = new Date(Date.parse(top) - 120 * 86400_000).toISOString().slice(0, 10);
    return all.filter(f => f.report >= cut);
  }
  fundRows() { return this.live().flatMap(f => faced(f.name, f.rows || [])); }
  /* the table's share of them: each fund's biggest moves, the biggest in each
     sector, and everything crypto. One fund's whole quarter is a request away. */
  fundTop() {
    return this.live().flatMap(f => {
      const per = {};
      return faced(f.name, [...(f.rows || [])].sort((a, b) => b.usd - a.usd)).filter((r, i) => {
        const th = themesOf(r);
        let keep = i < 10 || th.includes('crypto');
        for (const k of th) if ((per[k] = (per[k] || 0) + 1) <= 2) keep = true;
        return keep;
      });
    });
  }
  trsRows() { return this.trs ? TREASURIES.flatMap(co => treasuryRows(co, (this.trs.co[co.cik] || {}).weeks || [])) : []; }
  /* holdings for Portfolios: a fund's largest positions at quarter end, and
     the treasury's coins (valued by the caller at today's price) */
  holdings(px = {}) {
    const out = [];
    for (const f of this.live()) {
      for (const h of f.top || []) out.push({ src: 'funds', who: f.name, role: '13F · ' + quarterOf(f.report),
        t: h.t, shares: h.shares, usd: h.usd, date: f.report });
    }
    for (const co of TREASURIES) {
      const w = this.trs && this.trs.co[co.cik] && this.trs.co[co.cik].weeks[0], coin = px[co.coin + '-USD'] ? +px[co.coin + '-USD'].p : 0;
      if (w) out.push({ src: 'treasury', who: co.name, role: co.asset + ' treasury · 8-K', t: co.coin, shares: w.holdings, usd: coin > 0 ? w.holdings * coin : 0, date: w.asOf });
    }
    return out;
  }
  /* the book's total, which the top twelve under-state */
  totals() { return Object.fromEntries(this.live().map(f => ['funds:' + f.name, { total: f.total, positions: f.positions, report: f.report }])); }
  status() {
    const m = this.meta || {}, co = TREASURIES.map(c => ({ c, t: ((this.trs || {}).co || {})[c.cik] || {} }));
    return {
      funds: { read: Object.keys(this.funds).length, of: MANAGERS.length, rows: this.fundRows().length,
        err: m.errAt ? m.err : '', stale: Object.values(this.funds).filter(f => !this.live().includes(f)).map(f => f.name + ' ' + f.report + (f.positions ? '' : ' (empty)')) },
      treasury: { weeks: co.reduce((n, x) => n + (x.t.weeks || []).length, 0), queue: co.reduce((n, x) => n + (x.t.queue || []).length, 0),
        at: Math.max(0, ...co.map(x => x.t.at || 0)), err: co.filter(x => x.t.err).map(x => x.c.name + ': ' + x.t.err).join(' · ').slice(0, 160),
        of: co.length, read: co.filter(x => (x.t.weeks || []).length).length },
    };
  }
}
