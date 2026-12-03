/* ==========================================================================
   pumpbubble.fun — spot crypto ETF flows (the ETF flows tab)

   How much money went into or out of the US spot Bitcoin, Ether, Solana, XRP…
   ETFs each trading day, fund by fund: Farside's and CoinGlass's table.

   Where it comes from, and why there. A net flow is shares created minus
   shares redeemed, priced at NAV, and each issuer publishes its own fund's
   figure — eleven Bitcoin issuers, nine Ether ones, more each month, several
   behind bot challenges (Grayscale's site answers a Vercel checkpoint, ARK's a
   Cloudflare one). Farside's table answers servers 403 with a challenge, and a
   challenge is respected here, never worked around. CoinGlass's API is paid.
   SoSoValue publishes an official API with a key (`SOSO_API_KEY`, a secret,
   applied for at sosovalue.com/developer/dashboard): 100,000 requests a month,
   20 a minute, per-fund daily history for the last month and each asset's
   daily totals. It is the aggregate that the trackers people quote use.
   Without the key this module does nothing and the tab stays hidden.

   The clock. Twenty requests a minute rules out reading every fund in one
   request, so the cron reads a slice every tick (`PER_TICK`), the most overdue
   first and Bitcoin and Ether before the rest: each asset's fund list once a
   day, its daily totals every hour, each fund's month every three hours. A
   cold start has Bitcoin whole within three ticks. About 20,000 requests a
   month. The state is one value in the StoreDO, written only by a tick that
   read something.

   What is a number and what is not. The newest row of a fund's history is
   the session still settling (T+1): flows null, turnover filled. It is not
   a zero and is skipped. A fund missing from a day is a dash, never 0. A
   day's total is SoSoValue's own aggregate for the asset; where it has none,
   the sum of the funds that reported, marked partial.
   ========================================================================== */

export const BASE = 'https://openapi.sosovalue.com/openapi/v1';
export const KEY = 'etf';
/* Bitcoin and Ether first: a cold start and a short budget fill those */
export const ASSETS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'LTC', 'LINK', 'AVAX', 'HBAR', 'DOT'];
export const NAMES = { BTC: 'Bitcoin', ETH: 'Ether', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin', LTC: 'Litecoin',
  LINK: 'Chainlink', AVAX: 'Avalanche', HBAR: 'Hedera', DOT: 'Polkadot' };

export const PER_TICK = 6;
const HOUR = 3600_000;
export const EVERY = { list: 24 * HOUR, sum: HOUR, fund: 3 * HOUR };
/* a failed read waits this long before it is due again */
const RETRY = 20 * 60_000;
/* sessions kept per asset and shown on the tab */
const DAYS = 23;

export const etfOn = env => !!(env && env.SOSO_API_KEY);

const num = v => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v
  : (typeof v === 'number' && v > 1e11) ? new Date(v).toISOString().slice(0, 10) : '';
const TICKER = /^[A-Z0-9.]{1,10}$/;
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, n);

/* One call. Resolves to `data`; throws with SoSoValue's code so the state can
   say why (400101 bad key, 42901 rate limit, 400001 no such listing). */
export async function sosoGet(path, key, f = fetch) {
  const r = await f(BASE + path, {
    headers: { 'x-soso-api-key': key, accept: 'application/json' },
    signal: AbortSignal.timeout(9000),
  });
  let j = null;
  try { j = await r.json(); } catch { /* not JSON: a challenge or an outage */ }
  if (!r.ok || !j || (j.code !== 0 && j.code !== '0')) {
    const code = j && j.code != null ? String(j.code) : String(r.status);
    const e = new Error('sosovalue ' + code + (j && j.message ? ' ' + clip(j.message, 80) : ''));
    e.code = code;
    throw e;
  }
  return j.data;
}

export function emptyState() { return { v: 1, assets: {}, funds: {}, at: 0, lastOk: 0, lastError: '', lastErrorAt: 0 }; }

/* What is due, most overdue first; within a tie, the asset's rank. A fund is
   only known once its asset's list has been read. */
export function dueJobs(st, now) {
  const jobs = [];
  ASSETS.forEach((a, rank) => {
    const s = st.assets[a] || {};
    if (s.none && now - (s.listAt || 0) < EVERY.list) return;
    const listDue = s.listAt ? s.listAt + (s.listErr ? RETRY : EVERY.list) : 0;
    if (now >= listDue) jobs.push({ kind: 'list', asset: a, due: listDue, rank });
    if (!s.tickers || !s.tickers.length) return;
    const sumDue = s.sumAt ? s.sumAt + (s.sumErr ? RETRY : EVERY.sum) : 0;
    if (now >= sumDue) jobs.push({ kind: 'sum', asset: a, due: sumDue, rank });
    for (const t of s.tickers) {
      const f = st.funds[t] || {};
      const fd = f.at ? f.at + (f.err ? RETRY : EVERY.fund) : 0;
      if (now >= fd) jobs.push({ kind: 'fund', asset: a, ticker: t, due: fd, rank });
    }
  });
  /* never read beats overdue: a cold start fills the top assets whole first */
  return jobs.sort((x, y) => ((x.due === 0) !== (y.due === 0) ? (x.due === 0 ? -1 : 1) : 0)
    || (x.due === 0 && y.due === 0 ? x.rank - y.rank || order(x) - order(y) : x.due - y.due || x.rank - y.rank));
}
const order = j => j.kind === 'list' ? 0 : j.kind === 'sum' ? 1 : 2;

const shapeSum = r => ({ d: day(r.date), flow: num(r.total_net_inflow), assets: num(r.total_net_assets),
  traded: num(r.total_value_traded), cum: num(r.cum_net_inflow) });
const shapeHist = r => ({ d: day(r.date), flow: num(r.net_inflow), assets: num(r.net_assets),
  cum: num(r.cum_inflow), prem: num(r.prem_dsc), traded: num(r.value_traded) });

/* One tick: read up to `budget` due things. Mutates and returns the state, and
   whether anything changed (only then is it worth a write). */
export async function sweep(st, key, { f = fetch, now = Date.now(), budget = PER_TICK } = {}) {
  st = st && st.v === 1 ? st : emptyState();
  if (!key) return { st, changed: false, read: 0 };
  const jobs = dueJobs(st, now).slice(0, budget);
  let changed = false, read = 0;
  for (const j of jobs) {
    const s = st.assets[j.asset] = st.assets[j.asset] || {};
    try {
      read++;
      if (j.kind === 'list') {
        const d = await sosoGet('/etfs?symbol=' + j.asset + '&country_code=US', key, f).catch(e => {
          if (e.code === '400001') return [];
          throw e;
        });
        const list = (Array.isArray(d) ? d : (d && d.list) || [])
          .filter(x => x && TICKER.test(String(x.ticker || '').toUpperCase()))
          .map(x => ({ t: String(x.ticker).toUpperCase(), name: clip(x.name, 80), ex: clip(x.exchange, 12) }));
        s.tickers = list.map(x => x.t);
        s.names = Object.fromEntries(list.map(x => [x.t, x.name]));
        s.none = !list.length;
        s.listAt = now; s.listErr = '';
      } else if (j.kind === 'sum') {
        const d = await sosoGet('/etfs/summary-history?symbol=' + j.asset + '&country_code=US&limit=' + DAYS + 7, key, f);
        const rows = (Array.isArray(d) ? d : []).map(shapeSum).filter(r => r.d)
          .sort((a, b) => b.d.localeCompare(a.d)).slice(0, DAYS + 7);
        if (rows.length) s.sum = rows;
        s.sumAt = now; s.sumErr = '';
      } else {
        const f0 = st.funds[j.ticker] = st.funds[j.ticker] || {};
        const d = await sosoGet('/etfs/' + encodeURIComponent(j.ticker) + '/history', key, f);
        const rows = (Array.isArray(d) ? d : []).map(shapeHist).filter(r => r.d)
          .sort((a, b) => b.d.localeCompare(a.d)).slice(0, DAYS + 7);
        if (rows.length) f0.rows = rows;
        f0.at = now; f0.err = '';
      }
      changed = true;
      st.lastOk = now;
    } catch (e) {
      const msg = clip(e && e.message, 120);
      if (j.kind === 'list') { s.listAt = now; s.listErr = msg; }
      else if (j.kind === 'sum') { s.sumAt = now; s.sumErr = msg; }
      else { const f0 = st.funds[j.ticker] = st.funds[j.ticker] || {}; f0.at = now; f0.err = msg; }
      st.lastError = msg; st.lastErrorAt = now; changed = true;
      /* a bad key or the minute's limit: every other call this tick would say the same */
      if (e && (e.code === '400101' || e.code === '42901' || e.code === '429' || e.code === '401')) break;
    }
  }
  if (changed) st.at = now;
  return { st, changed, read };
}

/* ---------- the view the page draws ---------- */

const settled = rows => (rows || []).filter(r => r.flow != null);

/* Consecutive sessions in the same direction, newest back. A zero neither
   extends nor breaks a run, the way the trackers count it. */
export function streak(series) {
  let dir = 0, n = 0;
  for (const r of series) {
    if (r.flow == null || r.flow === 0) continue;
    const s = r.flow > 0 ? 1 : -1;
    if (!dir) dir = s;
    if (s !== dir) break;
    n++;
  }
  return { dir, n };
}

const sumOf = rows => rows.reduce((a, r) => a + r.flow, 0);

export function assetView(st, a) {
  const s = st.assets[a];
  if (!s || s.none || !s.tickers || !s.tickers.length) return null;
  const funds = s.tickers.map(t => ({ t, name: (s.names && s.names[t]) || '', rows: settled((st.funds[t] || {}).rows) }));
  const vendor = settled(s.sum);
  /* every settled session either source knows, newest first */
  const dates = [...new Set([...vendor.map(r => r.d), ...funds.flatMap(f => f.rows.map(r => r.d))])]
    .sort((x, y) => y.localeCompare(x)).slice(0, DAYS);
  if (!dates.length) return { sym: a, name: NAMES[a] || a, warming: true, funds: [], days: [] };
  const vBy = Object.fromEntries(vendor.map(r => [r.d, r]));
  const fBy = funds.map(f => Object.fromEntries(f.rows.map(r => [r.d, r])));
  const days = dates.map(d => {
    const cells = funds.map((f, i) => fBy[i][d] ? fBy[i][d].flow : null);
    const known = cells.filter(c => c != null);
    const v = vBy[d];
    return {
      d, cells,
      total: v ? v.flow : known.length ? known.reduce((x, y) => x + y, 0) : null,
      /* no vendor total and not every fund reported: the sum is a floor-ish partial */
      partial: !v && known.length < funds.length,
    };
  });
  const latest = vendor[0] || null;
  const series = days.map(x => ({ d: x.d, flow: x.total })).filter(x => x.flow != null);
  const d0 = series[0] ? series[0].d : '';
  const back = n => { const t = new Date(d0 + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };
  const win = (rows, n) => { const cut = back(n); const w = rows.filter(r => r.d > cut); return w.length ? sumOf(w) : null; };
  const rowsFund = funds.map(f => {
    const r0 = f.rows[0] || null;
    return {
      t: f.t, name: f.name,
      d: r0 ? r0.d : '',
      /* the last day only counts as "the last day" when it is the asset's */
      flow: r0 && r0.d === d0 ? r0.flow : null,
      d7: f.rows.length ? win(f.rows, 7) : null,
      d30: f.rows.length ? win(f.rows, 30) : null,
      assets: r0 ? r0.assets : null, cum: r0 ? r0.cum : null, prem: r0 ? r0.prem : null,
      err: (st.funds[f.t] || {}).err || '',
    };
  });
  const totAssets = latest && latest.assets != null ? latest.assets
    : rowsFund.reduce((x, r) => x + (r.assets || 0), 0) || null;
  for (const r of rowsFund) r.share = totAssets && r.assets != null ? r.assets / totAssets : null;
  rowsFund.sort((x, y) => (y.assets || 0) - (x.assets || 0));
  /* the grid's columns follow the funds' order */
  const idx = rowsFund.map(r => funds.findIndex(f => f.t === r.t));
  return {
    sym: a, name: NAMES[a] || a,
    date: d0,
    flow: series[0] ? series[0].flow : null,
    assets: totAssets,
    cum: latest ? latest.cum : null,
    traded: latest ? latest.traded : null,
    d7: series.length ? win(series, 7) : null,
    d30: series.length ? win(series, 30) : null,
    streak: streak(series),
    funds: rowsFund,
    tickers: rowsFund.map(r => r.t),
    days: days.map(x => ({ d: x.d, total: x.total, partial: x.partial || undefined, cells: idx.map(i => x.cells[i]) })),
  };
}

export function etfView(st, env) {
  if (!etfOn(env)) return { off: true };
  st = st && st.v === 1 ? st : emptyState();
  const assets = ASSETS.map(a => assetView(st, a)).filter(Boolean);
  return { at: st.at || 0, lastOk: st.lastOk || 0, lastError: st.lastError || '', lastErrorAt: st.lastErrorAt || 0, assets };
}

/* The cron's slice: read the state, sweep, write it back only if a read
   happened. Called from the Worker's scheduled handler (and the dev server),
   never from a public route — a route would let anyone spend the key's quota. */
export async function etfTick(store, env, opts = {}) {
  if (!etfOn(env)) return { ok: false, off: true };
  let st = null;
  try { st = await store.get(KEY); } catch { return { ok: false, error: 'store read failed' }; }
  const r = await sweep(st, env.SOSO_API_KEY, opts);
  if (r.changed) await store.put(KEY, r.st);
  return { ok: true, read: r.read, changed: r.changed, lastError: r.st.lastError || '' };
}
