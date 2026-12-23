/* ==========================================================================
   pumpbubble.fun — the fast half of the Insiders tab

   The companies in insiders.mjs are read one at a time, so a filing by any of
   the other six thousand never showed: on 2026-12-22 Atlassian's CEO bought
   $1.73M of his own stock and a Kodiak director's fund $163.8M, and neither was
   on the tab. EDGAR lists every filing within minutes of accepting it, so this
   reads that list instead, for the three forms that name a person and a trade:

   | form         | what it says                                  | how late                      |
   |--------------|-----------------------------------------------|-------------------------------|
   | 4            | an insider bought or sold                     | two business days, by law     |
   | 144          | an insider is about to sell, and how much     | the same day (73 of 82 on     |
   |              |                                               | 2026-12-22)                   |
   | SCHEDULE 13D | somebody holds more than 5% and may push      | five business days            |

   and one wallet: El Salvador's bitcoin office publishes the twenty addresses
   of the country's reserve, so what lands in them is on the page minutes later.

   Measured on 2026-12-22: 588 Form 4s, 82 Form 144s, 5 new 13Ds. A few dozen a
   day pass the floors below; the rest are grants, taxes, small change, and
   companies nobody asks about (at half these floors they buried the names).

   Lives inside the InsidersDO on alternate ticks (worker/index.js), because an
   invocation may make fifty requests and the other half already makes ~34. All
   of the SEC is public domain, keyless, a declared User-Agent and ≤10 requests
   a second. Wallets said to belong to named people are deliberately not here:
   a name on a wallet proves who registered the name, not who the person is.
   ========================================================================== */

import { parseForm4, fromForm4, form4Text, ISSUERS, priceUrl, priceFrom, vipOf, coCase } from './insiders.mjs';
import { filingPage } from './bigmoney.mjs';

/* ----------------------------------------------------------------- floors */

export const MIN_BUY = 250_000, MIN_SELL = 5_000_000;
/* a company in ISSUERS or a person on the VIPS list is news at any real size */
export const MIN_KNOWN = 10_000;
export const MIN_NOTICE = 5_000_000, MIN_NOTICE_KNOWN = 100_000;
/* a 5% stake in a shell is a filing, not news */
export const MIN_STAKE = 25_000_000;
const KEEP_DAYS = 21, KEEP_ROWS = 700, BACK_DAYS = 6;
/* outbound requests one tick may spend on documents, and how many at once */
const DOCS = 36, AT_ONCE = 6, GAP_MS = 750;
const SV_EVERY = 10 * 60_000, NIGHT_EVERY = 30 * 60_000, LIST_EVERY = 6 * 3600_000;

const FOLLOWED = new Set(ISSUERS.map(x => x.cik));

/* ------------------------------------------------------------------ lists */

export const currentUrl = (type, owner = 'include') => 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type='
  + encodeURIComponent(type) + '&owner=' + owner + '&count=100&output=atom';
export const FEEDS = [['4', 'only'], ['144', 'include'], ['SCHEDULE 13D', 'include']];
const FORMS = new Set(FEEDS.map(f => f[0]));
const ACC = /^\d{10}-\d{2}-\d{6}$/;

/* EDGAR's newest filings. Each is listed once per party (the company and the
   person), so a hundred entries are about fifty filings. The type asked for is
   a prefix ("4" also answers 424B2), so the entry's own term decides. */
export function currentEntries(atom) {
  const by = new Map();
  for (const m of String(atom || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const form = (e.match(/<category[^>]*\bterm="([^"]*)"/) || [])[1] || '';
    const acc = (e.match(/accession-number=([\d-]+)/) || [])[1] || '';
    const href = (e.match(/<link[^>]*\bhref="([^"]+)"/) || [])[1] || '';
    const at = (e.match(/<updated>([^<]*)</) || [])[1] || '';
    if (!FORMS.has(form) || !ACC.test(acc) || by.has(acc) || !form4Text(href)) continue;
    const t = Date.parse(at);
    by.set(acc, { acc, form, href, doc: form4Text(href), date: at.slice(0, 10), at: Number.isFinite(t) ? t : 0 });
  }
  return [...by.values()];
}

/* One day's index: every filing of that day, for the days before this started
   and for whatever a restart missed. Fixed columns, so the path is what is
   read; the same filing is listed once per party here too. */
export function indexEntries(idx) {
  const by = new Map();
  for (const l of String(idx || '').split('\n')) {
    const m = l.match(/^(4|144|SCHEDULE 13D) {2,}.*?(\d{4})-?(\d{2})-?(\d{2})\s+edgar\/data\/(\d+)\/(\d{10}-\d{2}-\d{6})\.txt\s*$/);
    if (!m || by.has(m[6])) continue;
    by.set(m[6], { acc: m[6], form: m[1], href: filingPage(m[5], m[6]),
      doc: 'https://www.sec.gov/Archives/edgar/data/' + m[5] + '/' + m[6] + '.txt', date: m[2] + '-' + m[3] + '-' + m[4], at: 0 });
  }
  return [...by.values()];
}
const quarterDir = d => 'https://www.sec.gov/Archives/edgar/daily-index/' + d.slice(0, 4) + '/QTR' + Math.ceil(+d.slice(5, 7) / 3) + '/';

/* EDGAR accepts filings from 6:00 to 22:00 New York time on weekdays. Outside
   that the lists do not move, so they are asked for twice an hour. */
export function secOpen(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(now).map(x => [x.type, x.value]));
  return !/^S/.test(p.weekday) && +p.hour >= 6 && +p.hour < 22;
}

/* ---------------------------------------------------------------- reading */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const unent = s => String(s || '').replace(/&(amp|lt|gt|quot|apos|#39);/g, (m, k) => ENT[k]);
const text = (s, n = 80) => unent(s).replace(/[<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const tag = (b, n) => { const m = String(b || '').match(new RegExp('<(?:\\w+:)?' + n + '>([^<]*)<', 'i')); return m ? m[1].trim() : ''; };
const tags = (b, n) => [...String(b || '').matchAll(new RegExp('<(?:\\w+:)?' + n + '>([^<]*)<', 'gi'))].map(m => m[1].trim());
const num = v => { const n = +String(v || '').replace(/,/g, ''); return Number.isFinite(n) ? n : 0; };
const usDate = s => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? m[3] + '-' + m[1] + '-' + m[2] : ''; };
const nice = s => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-'.(&/])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s);
/* "WORKDAY, INC." → "Workday": a short name for the table */
const company = s => coCase(text(s, 80)).replace(/\s*\/[A-Za-z]{2,3}\/?\s*$/, '')
  .replace(/[,.]?\s+(inc|corp|corporation|co|company|ltd|limited|plc|holdings|group|n\.?v|s\.?a)\.?$/i, '')
  .replace(/[,.]?\s+(inc|corp|corporation|co|ltd)\.?$/i, '').slice(0, 60);

/* A Form 144: who is about to sell, of what company, how many shares, what
   they are worth and on which day. It is a notice, filed with the order; the
   sale itself follows on a Form 4 when the seller has to file one. */
export function parse144(src) {
  const doc = (String(src || '').match(/<edgarSubmission[\s\S]*?<\/edgarSubmission>/i) || [''])[0];
  if (!doc || !/<submissionType>144</i.test(doc)) return null;
  const infos = [...doc.matchAll(/<securitiesInformation>([\s\S]*?)<\/securitiesInformation>/gi)].map(m => m[1]);
  const usd = infos.reduce((s, b) => s + num(tag(b, 'aggregateMarketValue')), 0);
  const shares = infos.reduce((s, b) => s + num(tag(b, 'noOfUnitsSold')), 0);
  const who = text(tag(doc, 'nameOfPersonForWhoseAccountTheSecuritiesAreToBeSold'), 70);
  if (!who || !(usd > 0) || !(shares > 0)) return null;
  return {
    who: nice(who), cik: +tag(doc, 'issuerCik') || 0, issuer: company(tag(doc, 'issuerName')),
    rel: tags(doc, 'relationshipToIssuer').map(x => text(x, 30)).filter(Boolean).slice(0, 2).join(' and '),
    usd: Math.round(usd), shares: Math.round(shares),
    date: infos.map(b => usDate(tag(b, 'approxSaleDate'))).filter(Boolean).sort()[0] || '',
    plan: !!tag(doc, 'planAdoptionDate'),
  };
}
export function from144(n, filing, ticker = '') {
  if (!n || !filing) return [];
  return [{
    id: 'n:' + filing.acc, src: 'ceo', kind: 'notice', who: n.who, role: (n.rel || 'Shareholder') + ', ' + n.issuer, side: 'sell',
    ticker, asset: n.issuer, lo: 0, hi: 0, usd: n.usd, shares: n.shares, price: +(n.usd / n.shares).toFixed(2), after: 0, afterUsd: 0,
    traded: n.date || filing.date, filed: filing.date, plan: n.plan, link: filing.href,
  }];
}

/* A new Schedule 13D: the largest holder it names, and their share of the
   company. It says what they hold, not that they bought it — a founder files
   one when a company lists — so its side is neither buy nor sell. */
export function parse13D(src) {
  const doc = (String(src || '').match(/<edgarSubmission[\s\S]*?<\/edgarSubmission>/i) || [''])[0];
  if (!doc || !/<submissionType>SCHEDULE 13D</i.test(doc)) return null;
  const people = [...doc.matchAll(/<reportingPersonInfo>([\s\S]*?)<\/reportingPersonInfo>/gi)].map(m => ({
    who: nice(text(tag(m[1], 'reportingPersonName'), 70)), pct: num(tag(m[1], 'percentOfClass')), shares: num(tag(m[1], 'aggregateAmountOwned')),
    person: /^IN\b/i.test(tag(m[1], 'typeOfReportingPerson')),
  })).filter(p => p.who && p.pct > 0 && p.pct <= 100 && p.shares > 0);
  /* a fund, its manager and the person behind both report the same shares: the person is the name anyone knows */
  people.sort((a, b) => b.pct - a.pct || (b.person ? 1 : 0) - (a.person ? 1 : 0));
  const top = people[0];
  return top ? { ...top, cik: +tag(doc, 'issuerCIK') || 0, issuer: company(tag(doc, 'issuerName')), date: usDate(tag(doc, 'dateOfEvent')) } : null;
}
export function from13D(d, filing, ticker, price) {
  if (!d || !filing || CLOSED_END.test(d.issuer) || !(price > 0) || !(d.shares * price >= MIN_STAKE)) return [];
  return [{
    id: 'd:' + filing.acc, src: 'stake', kind: 'stake', who: d.who, role: 'Schedule 13D', side: 'hold', ticker, asset: d.issuer,
    lo: 0, hi: 0, usd: 0, pct: +d.pct.toFixed(1), shares: Math.round(d.shares), price: 0, after: Math.round(d.shares), afterUsd: Math.round(d.shares * price),
    traded: d.date || filing.date, filed: filing.date, link: filing.href,
  }];
}

/* a closed-end or municipal fund: traded by other funds all day, nobody's company */
const CLOSED_END = /\b(funds?|trust|muni\w*|municipals?|income|allocation)\b/i;
/* What a Form 4 has to be to reach the page. A closed-end fund's 10% holder
   trades it every day (Saba, forty muni funds) and is nobody's insider; and a
   price typed in the wrong box makes a small sale a billion-dollar one. */
export function keep4(r, f) {
  if (!r || !(r.usd > 0) || (r.price > 15_000 && !/^BRK/.test(r.ticker || ''))) return false;
  if (f && f.tenPct && !f.officer && !f.director && CLOSED_END.test(f.issuer || '')) return false;
  if ((f && FOLLOWED.has(f.issuerCik)) || vipOf(r)) return r.usd >= MIN_KNOWN;
  return r.usd >= (r.side === 'buy' ? MIN_BUY : MIN_SELL);
}

/* ----------------------------------------------------------- one trade once */

const words = s => new Set(String(s || '').toLowerCase().replace(/[^a-z ]+/g, ' ').split(' ').filter(w => w.length > 2 && !/^(trust|the|and|family|revocable|living|llc|inc)$/.test(w)));
const samePerson = (a, b) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n >= 2 || (n === 1 && (x.size === 1 || y.size === 1)); };

/* Three directors of one fund each file the same purchase, and a notice of a
   sale is followed by the sale: one line each. A joint trade keeps its first
   filer and counts the others (`also`); a notice goes once the same person's
   sale of the same stock is in, from two days before the notice's date on. */
export function tidy(rows) {
  const seen = new Map(), out = [];
  for (const r of rows || []) {
    if (r.src === 'ceo' && r.kind !== 'notice' && r.usd > 0) {
      const k = [r.ticker || r.asset, r.side, r.traded, r.shares, r.usd].join('|'), had = seen.get(k);
      if (had) { if (had.who !== r.who) had.also = (had.also || 0) + 1; continue; }
      const c = { ...r }; delete c.also;
      seen.set(k, c); out.push(c);
    } else out.push(r);
  }
  const sold = new Map();
  for (const r of out) if (r.src === 'ceo' && r.kind !== 'notice' && r.side === 'sell' && r.ticker) (sold.get(r.ticker) || sold.set(r.ticker, []).get(r.ticker)).push(r);
  return out.filter(r => r.kind !== 'notice' || !(sold.get(r.ticker) || []).some(s => samePerson(s.who, r.who)
    && Date.parse(s.traded) >= Date.parse(r.traded) - 2 * 864e5));
}

/* ------------------------------------------------------------ El Salvador */

/* The office's own explorer first, then the public one it runs on: the same
   answer, byte for byte, on 2026-12-23. */
export const SV_URLS = ['https://bitcoin.gob.sv/api/v1/wallet/ONBTC', 'https://mempool.space/api/v1/wallet/ONBTC'];
/* Every transaction of the reserve netted over its addresses: moving coins from
   one to another is nothing, a coin arriving is a coin. Newest first, thirty
   days, with the balance each one left. Whether a coin was bought or moved in
   from elsewhere in the state is disputed (the IMF says the latter), so the
   page says "added". */
export function svRows(j, now = Date.now()) {
  const tx = new Map();
  for (const a of Object.values(j || {})) for (const t of (a && Array.isArray(a.transactions) ? a.transactions : [])) {
    if (!t || !/^[0-9a-f]{64}$/.test(t.txid || '') || !Number.isFinite(+t.value)) continue;
    const o = tx.get(t.txid) || { id: t.txid, at: (+t.time || 0) * 1000, v: 0 };
    o.v += +t.value; tx.set(t.txid, o);
  }
  const list = [...tx.values()].filter(t => t.at > 0).sort((a, b) => a.at - b.at);
  let bal = 0;
  const rows = [];
  for (const t of list) {
    bal += t.v;
    if (Math.abs(t.v) < 1e7 || now - t.at > 30 * 864e5) continue;          // a tenth of a coin; dust is dust
    const day = new Date(t.at).toISOString().slice(0, 10), up = t.v > 0;
    rows.push({ id: 'sv:' + t.id.slice(0, 20), src: 'treasury', live: true, kind: up ? 'add' : 'trim', who: 'El Salvador', role: 'Country reserve · its published wallets',
      side: up ? 'buy' : 'sell', ticker: 'BTC', asset: 'Bitcoin', unit: 'BTC', lo: 0, hi: 0, usd: 0, shares: +(Math.abs(t.v) / 1e8).toFixed(4), price: 0, est: true,
      after: +(bal / 1e8).toFixed(2), afterUsd: 0, traded: day, filed: day, at: t.at, link: 'https://mempool.space/tx/' + t.id });
  }
  return { rows: rows.reverse(), balance: +(bal / 1e8).toFixed(2), addresses: Object.keys(j || {}).length };
}

/* ===================================================== the watcher's half */

const isoDay = t => new Date(t).toISOString().slice(0, 10);
const nap = ms => new Promise(r => setTimeout(r, ms));

export class Wire {
  /* `get(url)` is the Insiders object's SEC fetch (throws with `.status`),
     `tickers()` BigMoney's index of the SEC's own ticker list */
  constructor(storage, get, tickers, { gap = GAP_MS } = {}) { this.s = storage; this.get = get; this.tickers = tickers; this.gap = gap; this.w = null; }
  async load() {
    if (this.w) return;
    this.w = (await this.s.get('wire')) || { v: 1, rows: [], seen: [], q: [], days: [], at: 0, listAt: 0, sv: null, err: '', errAt: 0 };
    this.seen = new Set(this.w.seen);
  }
  /* new filings into the queue, once each */
  push(list) {
    let n = 0;
    for (const e of list) {
      if (this.seen.has(e.acc)) continue;
      this.seen.add(e.acc); this.w.q.push({ ...e, tries: 0 }); n++;
    }
    return n;
  }
  async feeds(now) {
    const w = this.w;
    if (now - w.at < (secOpen(now) ? 60_000 : NIGHT_EVERY)) return 0;
    const got = await Promise.all(FEEDS.map(async ([type, owner]) => currentEntries(await (await this.get(currentUrl(type, owner))).text())));
    w.at = now;
    this.push(got.flat());
    return FEEDS.length;
  }
  /* the days before today, newest first, one a tick and only when the queue is
     short: today's filings never wait behind last week's. The directory says
     which days exist — asking for a holiday's file is answered 403, which is
     also how the SEC says stop. */
  async back(now) {
    const w = this.w;
    if (w.q.length > DOCS || now - w.listAt < (w.want && w.want.length ? 0 : LIST_EVERY)) return 0;
    if (!w.want || !w.want.length) {
      w.listAt = now;
      const dirs = [...new Set([isoDay(now), isoDay(now - 10 * 864e5)].map(quarterDir))], files = [];
      for (const d of dirs) {
        const j = await (await this.get(d + 'index.json')).json();
        for (const i of (j && j.directory && j.directory.item) || []) { const m = String(i.name || '').match(/^form\.(\d{8})\.idx$/); if (m) files.push({ day: m[1], url: d + i.name }); }
      }
      w.want = files.sort((a, b) => b.day.localeCompare(a.day)).slice(0, BACK_DAYS).filter(f => !w.days.includes(f.day));
      return dirs.length;
    }
    const f = w.want[0];
    this.push(indexEntries(await (await this.get(f.url)).text()));
    w.want.shift(); w.days = [f.day, ...w.days].slice(0, 20);
    return 1;
  }
  async read(q, ix) {
    const src = await (await this.get(q.doc)).text(), filing = { acc: q.acc, date: q.date, href: q.href };
    let rows = [];
    if (q.form === '4') {
      const f = parseForm4(src);
      rows = f ? fromForm4(f, filing, {}).filter(r => keep4(r, f)) : [];
    } else if (q.form === '144') {
      const n = parse144(src);
      if (n) {
        const known = FOLLOWED.has(n.cik) || vipOf(n);
        if (n.usd >= (known ? MIN_NOTICE_KNOWN : MIN_NOTICE)) rows = from144(n, filing, ix.cik(n.cik));
      }
    } else {
      const d = parse13D(src), t = d ? ix.cik(d.cik) : '';
      if (t) rows = from13D(d, filing, t, priceFrom(await (await this.get(priceUrl(t), { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).json()));
    }
    return q.at ? rows.map(r => ({ ...r, at: q.at })) : rows;
  }
  async docs(ix) {
    const w = this.w, fresh = [];
    /* the newest first, always */
    w.q.sort((a, b) => (b.at || Date.parse(b.date)) - (a.at || Date.parse(a.date)));
    const batch = w.q.splice(0, DOCS);
    for (let i = 0; i < batch.length; i += AT_ONCE) {
      if (i && this.gap) await nap(this.gap);
      const part = batch.slice(i, i + AT_ONCE);
      const got = await Promise.allSettled(part.map(q => this.read(q, ix)));
      let stop = null;
      got.forEach((g, k) => {
        if (g.status === 'fulfilled') { fresh.push(...g.value); return; }
        if (g.reason && (g.reason.status === 403 || g.reason.status === 429)) stop = g.reason;
        if (stop || ++part[k].tries < 3) w.q.push(part[k]);
      });
      if (stop) { w.q.push(...batch.slice(i + AT_ONCE)); this.add(fresh); throw stop; }
    }
    this.add(fresh);
    return batch.length;
  }
  add(fresh) {
    if (!fresh.length) return;
    const ids = new Set(fresh.map(r => r.id));
    this.w.rows = [...fresh, ...this.w.rows.filter(r => !ids.has(r.id))];
  }
  async salvador(now) {
    const w = this.w;
    if (now - ((w.sv && w.sv.at) || 0) < SV_EVERY) return false;
    for (const u of SV_URLS) {
      try {
        const got = svRows(await (await this.get(u)).json(), now);
        if (!got.addresses || !(got.balance > 0)) throw new Error('no addresses');
        w.sv = { ...got, at: now, err: '' };
        return true;
      } catch (e) { w.sv = { ...(w.sv || { rows: [] }), at: now, err: String(e && e.message || e).slice(0, 80) }; }
    }
    return true;
  }
  async tick(now) {
    const w = this.w;
    let did = false;
    try { did = await this.salvador(now); } catch { /* said in sv.err */ }
    try {
      if (await this.feeds(now)) did = true;
      if (await this.back(now)) did = true;
      if (w.q.length && await this.docs(await this.tickers())) did = true;
      w.err = '';
    } catch (e) {
      w.err = String(e && e.message || e).slice(0, 120); w.errAt = now;
      await this.save(now);
      if (e && (e.status === 403 || e.status === 429)) throw e;
      return true;
    }
    if (did) await this.save(now);
    return did;
  }
  async save(now) {
    const w = this.w, cut = isoDay(now - KEEP_DAYS * 864e5);
    w.rows = w.rows.filter(r => (r.filed || '') >= cut).sort((a, b) => (b.filed || '').localeCompare(a.filed || '') || (b.at || 0) - (a.at || 0)).slice(0, KEEP_ROWS);
    if (w.q.length > 4000) w.q = w.q.slice(0, 4000);
    /* nine days of filings: enough that no list still carries what falls off */
    w.seen = [...this.seen].slice(-7000);
    if (this.seen.size > 9000) this.seen = new Set(w.seen);
    await this.s.put('wire', w);
  }
  rows() { return this.w ? [...((this.w.sv && this.w.sv.rows) || []), ...this.w.rows] : []; }
  holdings(px = {}) {
    const sv = this.w && this.w.sv, p = px['BTC-USD'] ? +px['BTC-USD'].p : 0;
    return sv && sv.balance > 0 ? [{ src: 'treasury', who: 'El Salvador', role: 'Country reserve · its published wallets', t: 'BTC', shares: sv.balance, usd: p > 0 ? sv.balance * p : 0, date: isoDay(sv.at) }] : [];
  }
  status() {
    const w = this.w || { rows: [], q: [] };
    return { rows: w.rows.length, queue: w.q.length, at: w.at || 0, err: w.err || '', days: (w.days || []).length,
      sv: w.sv ? { btc: w.sv.balance || 0, at: w.sv.at, err: w.sv.err || '' } : null };
  }
}
