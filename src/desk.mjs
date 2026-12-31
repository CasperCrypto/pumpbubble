/* ==========================================================================
   pumpbubble.fun — the Research tab's reader.

   Six views (funds, traders, tech, energy, startups, reports), five of them
   from public records that move between once a minute and once a quarter. One
   object reads them on its own clock, so a visitor never waits on the SEC and
   the SEC never sees our traffic; the answers sit in the edge cache
   (`researchPayload`), so a busy day costs the object a request every couple of
   minutes, not one per visitor. "Best traders" is the liquidation reader's
   (src/liqmap.mjs), which has the accounts open anyway.

   Each job is its own stored value and is allowed to fail alone: the page then
   shows the last good copy with its age, or says that part is missing.
   One invocation may make fifty outside requests, so a tick runs the jobs that
   are due while they fit in `BUDGET`.
   ========================================================================== */

import { readBets, betsView } from './fundbets.mjs';
import { readBigTech, techView, DEALS } from './bigtech.mjs';
import { readRaises, readLaunches, startupsView, DOCS } from './startups.mjs';
import { readPrices, readEnergy, energyView } from './energydesk.mjs';
import { readPapers, reportsView } from './reports.mjs';
import { secOpen } from './wire.mjs';
import { TICKERS_URL } from './bigmoney.mjs';
import { SEC_UA } from './insiders.mjs';
import { tfetch } from './tfetch.mjs';

const M = 60_000, H = 60 * M;
export const BUDGET = 46;
export const VIEWS = ['funds', 'traders', 'tech', 'energy', 'startups', 'reports'];

/* the companies that already trade, so a filing to sell more shares is not
   mistaken for one going public; held while the object is awake */
async function listedCiks(fetcher) {
  const r = await tfetch(TICKERS_URL, { headers: { 'user-agent': SEC_UA } }, 12_000, fetcher);
  if (!r.ok) throw new Error('sec tickers ' + r.status);
  return new Set(Object.values(await r.json()).map(x => +x.cik_str));
}

/* every: how often on its own clock; live: how old a copy may be while someone
   is looking; cost: outside requests at most */
export const JOBS = {
  prices: { every: H, live: 5 * M, cost: 1, run: (prev, o) => readPrices(o) },
  energy: { every: 3 * H, live: 3 * H, cost: 3, run: (prev, o) => readEnergy(prev, o) },
  bets: { every: 3 * H, live: 3 * H, cost: 2, run: (prev, o) => readBets(o) },
  launch: { every: 2 * H, live: 2 * H, cost: 4, run: async (prev, o) => { const v = await readLaunches(o); return { ...(prev || {}), ...v }; } },
  papers: { every: 4 * H, live: 4 * H, cost: 4, run: (prev, o) => readPapers(prev, o) },
  tech: { every: 12 * H, live: 12 * H, cost: 21, run: async (prev, o) => {
    const v = await readBigTech(o);
    /* a company the SEC did not answer for keeps its last read */
    const have = new Map(v.cos.map(c => [c.sym, c]));
    for (const c of (prev && prev.cos) || []) if (!have.has(c.sym)) v.cos.push(c);
    return v;
  } },
  raises: { every: 30 * M, live: 30 * M, cost: DOCS + 6, run: (prev, o) => readRaises(prev, o) },
};
const NEEDS = { funds: ['bets', 'prices'], tech: ['tech', 'launch'], energy: ['prices', 'energy', 'bets'], startups: ['raises', 'launch'], reports: ['prices', 'papers'] };

export class Desk {
  constructor(store) { this.store = store; this.d = {}; this.meta = null; this.busy = {}; this.listed = null; }
  async load() {
    if (this.meta) return;
    let m = null;
    try { m = await this.store.get('meta'); } catch { /* none yet */ }
    this.meta = m && typeof m === 'object' ? m : {};
  }
  async part(k) {
    if (!(k in this.d)) { let v = null; try { v = await this.store.get('d:' + k); } catch { /* none */ } this.d[k] = v || null; }
    return this.d[k];
  }
  due(k, now, live = false) {
    const m = this.meta[k] || {}, j = JOBS[k];
    let every = live ? j.live : j.every;
    /* a list being filled is read as fast as the clock allows; the filings
       office is shut at night and at weekends */
    if (k === 'raises') every = m.more ? 0 : secOpen(now) ? every : 4 * H;
    if (m.err) return now - (m.try || 0) >= Math.min(every || 5 * M, (m.fails || 1) * 5 * M);
    return now - (m.at || 0) >= every;
  }
  /* one job, once at a time */
  run(k, now = Date.now(), fetcher = fetch) {
    return (this.busy[k] ||= (async () => {
      const m = (this.meta[k] ||= {});
      m.try = now;
      try {
        const prev = await this.part(k), o = { fetcher, now };
        if (k === 'raises') { this.listed ||= await listedCiks(fetcher).catch(() => null); o.listed = this.listed; }
        const v = { ...(await JOBS[k].run(prev, o)), at: now };
        this.d[k] = v;
        await this.store.put('d:' + k, v);
        m.at = now; m.err = ''; m.fails = 0;
        if (k === 'raises') m.more = v.queue.length || v.days.length < 20 ? 1 : 0;
      } catch (e) { m.err = String((e && e.message) || e).slice(0, 160); m.fails = (m.fails || 0) + 1; }
      try { await this.store.put('meta', this.meta); } catch (e) { m.err = m.err || 'save: ' + String((e && e.message) || e).slice(0, 120); }
      return !m.err;
    })().finally(() => { delete this.busy[k]; }));
  }
  async tick(now = Date.now(), fetcher = fetch) {
    await this.load();
    let left = BUDGET;
    const did = [];
    /* longest waiting first, but the big one last: it would take the budget */
    const order = Object.keys(JOBS).filter(k => this.due(k, now)).sort((a, b) => (JOBS[a].cost > 40) - (JOBS[b].cost > 40) || ((this.meta[a] || {}).at || 0) - ((this.meta[b] || {}).at || 0));
    for (const k of order) {
      if (JOBS[k].cost > left) continue;
      left -= JOBS[k].cost;
      await this.run(k, now, fetcher); did.push(k);
    }
    return did;
  }
  /* sooner while a list is still filling */
  next() { const r = (this.meta && this.meta.raises) || {}; return r.more || !r.at ? 2 * M : 10 * M; }
  async view(v, now = Date.now(), fetcher = fetch) {
    await this.load();
    const need = NEEDS[v] || [], parts = {};
    for (const k of need) {
      parts[k] = await this.part(k);
      /* nothing yet: wait for it, unless it is the slow one; otherwise answer
         with what there is and read behind the answer */
      if (this.due(k, now, true) && k !== 'raises') { const p = this.run(k, now, fetcher); if (!parts[k]) { await p; parts[k] = this.d[k]; } }
    }
    const at = Object.fromEntries(need.map(k => [k, (parts[k] && parts[k].at) || null]));
    const err = need.filter(k => (this.meta[k] || {}).err).map(k => k + ': ' + this.meta[k].err);
    return { ok: need.some(k => parts[k]), at, ...(err.length ? { err } : {}), ...draw(v, parts, now) };
  }
  status(now = Date.now()) {
    return Object.fromEntries(Object.keys(JOBS).map(k => { const m = (this.meta || {})[k] || {}; return [k, { agoMin: m.at ? Math.round((now - m.at) / M) : null, err: m.err || '', ...(m.more ? { more: 1 } : {}) }]; }));
  }
}

function draw(v, p, now) {
  const price = y => { const l = p.prices && p.prices.s && p.prices.s[y]; return l ? l[l.length - 1][1] : null; };
  if (v === 'funds') return betsView(p.bets, price);
  if (v === 'tech') return { ...techView(p.tech), deals: DEALS, news: (p.launch && p.launch.deals) || [] };
  if (v === 'energy') return { ...energyView(p.prices, p.energy, now), bets: betsView(p.bets, price).markets.filter(m => m.kind === 'energy').map(({ s, from, ...m }) => m) };
  if (v === 'startups') return startupsView(p.raises, p.launch, now);
  if (v === 'reports') return reportsView(p.prices, p.papers, now);
  return {};
}

/* ------------------------------------------------------------- the route */
/* This data centre's copy for a couple of minutes, then the object; and the
   last good copy, with its age, when the object cannot answer. */
export const FRESH_S = { funds: 600, traders: 120, tech: 600, energy: 180, startups: 300, reports: 300 };
/* while a list is still being read in, what we keep is old within the minute */
const filling = (v, x) => (v === 'traders' ? !(x.read >= x.of * .9) : v === 'startups' && (!x.n || x.waiting > 0));
const mem = new Map();
export async function researchPayload(v, { desk, traders, notes = null, now = Date.now() }) {
  if (!VIEWS.includes(v)) throw new Error('no such view');
  const fresh = FRESH_S[v] * 1000, hit = mem.get(v), ok = x => now - x.t < (filling(v, x.v) ? Math.min(fresh, 50_000) : fresh);
  if (hit && ok(hit)) return hit.v;
  if (notes) { const n = await notes.get('desk-' + v); if (n && ok(n)) { mem.set(v, n); return n.v; } if (n && (!hit || n.t > hit.t)) mem.set(v, n); }
  try {
    const got = v === 'traders' ? await traders() : await desk(v);
    if (!got || got.error || (v !== 'traders' && !got.ok)) throw new Error((got && (got.error || (got.err || [])[0])) || 'not read yet');
    const x = { t: now, v: { ...got, ok: true, view: v, now } };
    mem.set(v, x);
    if (notes) await notes.put('desk-' + v, x, 3 * 86400);
    return x.v;
  } catch (e) {
    const last = mem.get(v);
    if (last) { last.t = Math.max(last.t, now - fresh + 30_000); return { ...last.v, old: true }; }
    throw e;
  }
}
