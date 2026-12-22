/* ==========================================================================
   pumpbubble.fun — KOLs: who pump.fun pays to call, and whether following
   them paid.

   pump.fun pays callers "callout rewards" in USDC (launched August 2026).
   Who earned what is public, and so is each caller's record, but they live
   on three endpoints that nobody joins:

   - `GET frontend-api-v3.pump.fun/payouts/leaderboard` — the confirmed-payout
     board: top 500, paged (`page`, `pageSize` ≤ 200), all-time or a rolling
     `period` of 1d / 1w / 1m. Each row: username, avatar, verified, the
     wallets, total paid in USDC, number of payouts, last paid. Measured
     2026-10-11: chairman $310,013 over 60 payouts at #1; 30 requests a minute.
   - `GET …/users/<wallet>` — the profile: pump.fun followers (Yennii56:
     92,122), following, the X handle.
   - `GET …/users/<wallet>/callout-stats` — the record, for the day, week, month
     and all time: calls, median and average peak, the share that reached 2×,
     and what the people who bought *through* the calls made or lost.

   What the board says that pump.fun's does not: **paid is not good.** The
   payouts board ranks by money received; the record says what a follower got.
   Peak is what a perfect seller got; pump.fun also counts everyone who bought
   through the call and what they were up or down 24 hours later, so both are
   shown. Until 2026-12-22 the second half was our own reading of each KOL's
   last hundred calls ("hold now"); pump.fun closed that list to servers after
   23 October, and this is better: real buyers, in the board's own window.

   Polled by the CallersDO, beside the calls (worker/index.js): the payout
   boards every half hour, then a few KOLs' records each tick, each refreshed
   every six hours. Nothing is stored that pump.fun does not publish itself.
   ========================================================================== */

import { clean, isMint } from './core.mjs';
import { legalX } from './callers.mjs';

const API = 'https://frontend-api-v3.pump.fun';
export const PAYOUTS = API + '/payouts/leaderboard';
export const recordUrl = w => API + '/users/' + encodeURIComponent(w) + '/callout-stats';
export const userUrl = w => API + '/users/' + encodeURIComponent(w);

/* our window id → pump.fun's `period` (absent = all-time) */
export const KOL_PERIODS = { all: '', '1m': '1m', '1w': '1w', '1d': '1d' };
/* …and its key in callout-stats: the same person, the same window, the same
   money (cupsey 2026-12-22: $1,210K on the payout board, $1,210K all time here) */
export const RECORD_KEYS = { all: 'allTime', '1m': 'monthly', '1w': 'weekly', '1d': 'daily' };
export const PAY_SIZE = 100;
export const PAY_EVERY = 30 * 60_000;
export const REC_TTL = 6 * 3600_000;
export const PROFILE_TTL = 12 * 3600_000;
export const KOL_PER_TICK = 2;          // KOLs refreshed per tick, two requests each
export const KOL_WARM = 5;              // while most have no record yet
export const KOL_MAX = 300;             // people kept (the union of the four boards)

const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };
const posNum = v => { const n = +v; return Number.isFinite(n) && n > 0 ? n : null; };
const httpsOnly = u => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,400}$/i.test(u)) ? u : '';

export function median(xs) {
  const a = xs.filter(x => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const fin = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);

/* A payout row. The Solana wallet is the one the record lives under; a row
   whose listed wallet is EVM gets its Solana one from `wallets`. */
export function shapePayout(e) {
  if (!e || typeof e !== 'object') return null;
  const ws = [e.walletAddress, ...(Array.isArray(e.wallets) ? e.wallets : [])].map(String);
  const wallet = ws.find(w => isMint(w)) || '';
  /* every Solana wallet the row lists, so a trader on the PnL board is
     matched to their rewards whichever of their wallets they trade from */
  const sol = [...new Set(ws.filter(w => isMint(w)))].slice(0, 6);
  const name = clean(e.username || '', 24);
  if (!name && !wallet) return null;
  return {
    rank: num(e.rank),
    userId: String(e.userId || '').slice(0, 64),
    wallet,
    wallets: sol,
    name: name || wallet.slice(0, 4) + '…' + wallet.slice(-4),
    avatar: httpsOnly(e.profileImageUrl),
    verified: !!e.isVerified,
    paid: Math.max(0, num(e.totalPaidUsdc)),
    payouts: num(e.payoutCount),
    lastPaidAt: Date.parse(e.lastPaidAt) || 0,
  };
}

export function shapeProfile(j) {
  if (!j || typeof j !== 'object') return null;
  return {
    followers: posNum(j.followers) || (j.followers === 0 ? 0 : null),
    following: posNum(j.following) || 0,
    xh: legalX(j.x_username),
    person: j.kind ? j.kind === 'person' : true,
    banned: !!j.is_banned,
  };
}

/* callout-stats → the record per window. A window pump.fun sent with no calls in
   it is a record of nothing (`n: 0`, the rest unknown); one it did not send is
   absent. `tails` are buys made through the calls that have a 24-hour result,
   `tailPnl` what those buys were up or down by then, together, in dollars. */
export function shapeRecord(j) {
  const out = {};
  for (const [id, key] of Object.entries(RECORD_KEYS)) {
    const s = j && typeof j === 'object' ? j[key] : null;
    if (!s || typeof s !== 'object') continue;
    const n = num(s.totalCallouts), tails = num(s.tailCohort24h);
    const pc = fin(s.twoXPercent);
    out[id] = {
      n,
      medPeak: n ? posNum(s.medianMultiple) : null, avgPeak: n ? posNum(s.averageMultiple) : null,
      hit2: n && pc != null ? Math.min(1, Math.max(0, pc / 100)) : null,
      tails, tailPnl: tails > 0 ? fin(s.tailPnl24hUsd) : null,
    };
  }
  return Object.keys(out).length ? out : null;
}

/* What a payout row's wallets banked on pump.fun's PnL boards, best rank per
   window. `trading` is a Map wallet → { daily|weekly|monthly: { rank, realized, at } }. */
export function tradingOf(trading, r) {
  const out = {};
  for (const w of new Set([r.wallet, ...(r.wallets || [])].filter(Boolean))) {
    const b = trading.get(w);
    if (!b) continue;
    for (const [win, v] of Object.entries(b)) {
      if (!v || !(v.rank > 0)) continue;
      if (!out[win] || v.rank < out[win].rank) out[win] = { rank: v.rank, realized: num(v.realized), at: num(v.at) };
    }
  }
  return Object.keys(out).length ? out : null;
}

/* Spearman's rank correlation, ties averaged. */
export function spearman(xs, ys) {
  const n = xs.length;
  if (n < 5 || ys.length !== n) return null;
  const rank = a => {
    const idx = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]);
    const r = new Array(n);
    for (let i = 0; i < n;) {
      let j = i;
      while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys);
  const mx = (n - 1) / 2;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - mx); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - mx) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/* The board in a few numbers — what the rewards pay for, measured. The first
   read of the real buyers, 2026-12-22, all time: the top 100 were paid $23.2M,
   and the people who bought through their calls were down $9.4M together 24
   hours after buying, over 1.73M buys. 90% of the 93 KOLs with a record cost
   their followers money. Pay goes with the 2× rate (+0.52), not with what a
   buy made (−0.18): the peak is there, the average buyer does not catch it. */
export const MIN_RECORD = 10;           // calls before a 2× rate means anything
export const MIN_TAILS = 100;           // buys before "followers lost" does
/* After a deploy the records come in over half an hour. A sum over the ones
   read so far is not the board's sum, and beside "paid to these 100 KOLs" it
   would read as one: nothing is added up until most of them are in. */
export const mostRead = kols => kols.length > 0 && kols.filter(k => k && k.recAt).length >= kols.length * 0.8;

export function boardSummary(rows) {
  const read = rows.filter(r => r.recAt).length, complete = mostRead(rows);
  const paid = rows.map(r => num(r.paid)).filter(x => x > 0).sort((a, b) => b - a);
  const total = paid.reduce((s, x) => s + x, 0);
  const share = k => total ? paid.slice(0, k).reduce((s, x) => s + x, 0) / total : null;
  const rec = complete ? rows.filter(r => r.n >= MIN_RECORD && r.hit2 != null) : [];
  const fol = complete ? rows.filter(r => r.tails >= MIN_TAILS && r.tailPnl != null) : [];
  const folPaid = fol.reduce((s, r) => s + num(r.paid), 0);
  const recAts = rows.map(r => num(r.recAt)).filter(x => x > 0);
  return {
    kols: rows.length,
    paid: total,
    top10Share: share(10),
    read, complete,
    withRecord: rec.length,
    medHit2: median(rec.map(r => r.hit2)),
    /* the buyers: how many KOLs have enough of them, the buys, the money */
    withTails: fol.length,
    tails: fol.reduce((s, r) => s + r.tails, 0),
    tailPnl: fol.length ? fol.reduce((s, r) => s + r.tailPnl, 0) : null,
    losing: fol.length ? fol.filter(r => r.tailPnl < 0).length / fol.length : null,
    /* of the money, how much went to KOLs whose followers lost */
    paidToLosing: folPaid ? fol.filter(r => r.tailPnl < 0).reduce((s, r) => s + num(r.paid), 0) / folPaid : null,
    payVsHit2: spearman(rec.map(r => num(r.paid)), rec.map(r => r.hit2)),
    payVsTail: spearman(fol.map(r => num(r.paid)), fol.map(r => r.tailPnl / r.tails)),
    alsoTraders: rows.filter(r => r.trading).length,
    recordsFrom: recAts.length ? Math.min(...recAts) : 0,
    recordsTo: recAts.length ? Math.max(...recAts) : 0,
  };
}

/* Every wallet pump.fun has paid callout rewards to, on any of the boards. */
export function paidWallets(kb) {
  const out = new Set();
  for (const b of Object.values((kb && kb.boards) || {})) {
    for (const r of b.rows || []) for (const w of [r.wallet, ...(r.wallets || [])]) if (w) out.add(w);
  }
  return out;
}

export class KolBook {
  constructor() {
    this.boards = {};          // period → { at, total, rows: [payout] }
    this.people = new Map();   // wallet → { profile, profileAt, rec, recAt, failAt }
    this.due = 0;              // next payout-board refresh
    this.backoff = 0;
    this.polls = { lastOk: 0, lastError: '', errors: 0 };
  }
  static from(saved) {
    const k = new KolBook();
    if (saved && typeof saved === 'object') {
      if (saved.boards && typeof saved.boards === 'object') k.boards = saved.boards;
      for (const p of saved.people || []) {
        if (!p || !p.wallet) continue;
        /* the call-list record a book saved before 2026-12-23 carries: October's */
        delete p.hist; delete p.histAt;
        k.people.set(p.wallet, p);
      }
      k.due = num(saved.due);
    }
    return k;
  }
  toJSON() {
    return { boards: this.boards, people: [...this.people.values()], due: this.due };
  }

  applyPayouts(period, json, now = Date.now()) {
    const rows = (json && Array.isArray(json.entries) ? json.entries : []).map(shapePayout).filter(Boolean);
    if (!rows.length) return 0;          // an empty answer never replaces a board
    this.boards[period] = { at: now, total: num(json.totalEarners), rows };
    for (const r of rows) if (r.wallet && !this.people.has(r.wallet)) this.people.set(r.wallet, { wallet: r.wallet });
    this.prune();
    return rows.length;
  }

  /* everyone on any board, most-paid first, so the top of the all-time board
     has its record before anyone else */
  wanted() {
    const best = new Map();
    for (const b of Object.values(this.boards)) {
      for (const r of b.rows || []) if (r.wallet) best.set(r.wallet, Math.min(best.get(r.wallet) || 1e9, r.rank || 1e9));
    }
    return best;
  }
  prune() {
    if (this.people.size <= KOL_MAX) return;
    const want = this.wanted();
    const keep = [...this.people.values()].sort((a, b) => (want.get(a.wallet) || 1e9) - (want.get(b.wallet) || 1e9)).slice(0, KOL_MAX);
    this.people = new Map(keep.map(p => [p.wallet, p]));
  }
  needed(now = Date.now(), n = KOL_PER_TICK) {
    if (now < this.backoff) return [];
    const want = this.wanted();
    const due = [];
    for (const [w, rank] of want) {
      const p = this.people.get(w) || { wallet: w };
      if (p.failAt && now - p.failAt < 15 * 60_000) continue;
      /* no record, then an old one, then only the followers: a profile address
         that refuses must not take the turns the records need */
      const need = !p.recAt ? 3 : now - p.recAt > REC_TTL ? 2 : !p.profileAt || now - p.profileAt > PROFILE_TTL ? 1 : 0;
      if (need) due.push({ w, rank, need });
    }
    due.sort((a, b) => b.need - a.need || a.rank - b.rank);
    return due.slice(0, n).map(d => d.w);
  }
  person(w) {
    if (!this.people.has(w)) this.people.set(w, { wallet: w });
    return this.people.get(w);
  }
  /* an answer with no window in it (the endpoint fails open to {}) is no record */
  applyRecord(w, json, now = Date.now()) {
    const p = this.person(w), r = shapeRecord(json);
    if (!r) throw new Error('empty record');
    p.rec = r; p.recAt = now; p.failAt = 0;
  }
  applyProfile(w, json, now = Date.now()) { const p = this.person(w); const s = shapeProfile(json); if (s) { p.profile = s; p.profileAt = now; } }
  failed(w, now = Date.now(), status = 0) {
    this.person(w).failAt = now;
    if (status === 429) this.backoff = now + 10 * 60_000;
  }

  /* The board as the page reads it: pump.fun's order (money received), with
     each KOL's followers and their record in the same window joined on.
     `trading`, when given, maps a wallet to what pump.fun's PnL boards say it
     banked (the CallersDO holds those beside this book) — the other half of
     how a KOL earns. */
  board(period = 'all', trading = null) {
    const b = this.boards[period] || this.boards.all;
    /* the period actually served: a window with no board falls back to
       all-time, and a caller labelling money "this week" must know */
    const served = this.boards[period] ? period : 'all';
    if (!b) return { period: served, rows: [], at: 0, total: 0 };
    const rows = (b.rows || []).map(r => {
      const p = (r.wallet && this.people.get(r.wallet)) || {};
      const h = (p.rec && p.rec[served]) || null, f = p.profile || null;
      return {
        ...r,
        xh: f ? f.xh : '',
        followers: f ? f.followers : null,
        n: h ? h.n : null,
        medPeak: h ? h.medPeak : null, avgPeak: h ? h.avgPeak : null, hit2: h ? h.hit2 : null,
        tails: h ? h.tails : null, tailPnl: h ? h.tailPnl : null,
        /* when the record was read: pump.fun has stopped answering before, and an
           old record must say so rather than pass for today's */
        recAt: p.recAt || 0,
        perPayout: r.payouts ? r.paid / r.payouts : null,
        trading: trading ? tradingOf(trading, r) : null,
      };
    });
    return { period: served, rows, at: b.at, total: b.total, summary: boardSummary(rows) };
  }

  status(now = Date.now()) {
    let withRec = 0, withProfile = 0;
    for (const p of this.people.values()) { if (p.rec) withRec++; if (p.profile) withProfile++; }
    return {
      boards: Object.fromEntries(Object.entries(this.boards).map(([k, v]) => [k, (v.rows || []).length])),
      people: this.people.size, withRec, withProfile, ...this.polls, backoff: Math.max(0, this.backoff - now),
    };
  }
}

/* One tick's KOL work: the four boards when due, then a few KOLs' records.
   A tick that read the boards reads only KOL_PER_TICK people, so no tick
   passes 4 + 2×KOL_PER_TICK or 2×KOL_WARM requests — beside the calls' own
   twenty-odd and the alerts, inside the fifty an invocation may make. */
export async function pollKols(kb, now = Date.now(), http) {
  const out = { boards: 0, people: 0, errors: [] };
  const note = (what, e) => { out.errors.push(what + ': ' + String((e && e.message) || e).slice(0, 80)); };
  const boardTick = now >= kb.due && now >= kb.backoff;
  if (boardTick) {
    kb.due = now + PAY_EVERY;
    for (const [id, period] of Object.entries(KOL_PERIODS)) {
      try {
        const j = await http.get(PAYOUTS + '?page=0&pageSize=' + PAY_SIZE + (period ? '&period=' + period : ''));
        if (kb.applyPayouts(id, j, now)) out.boards++;
      } catch (e) { note('payouts', e); if (e && e.status === 429) { kb.backoff = now + 10 * 60_000; break; } }
    }
  }
  let withRec = 0;
  for (const p of kb.people.values()) if (p.rec) withRec++;
  const n = !boardTick && withRec < Math.min(60, kb.people.size) ? KOL_WARM : KOL_PER_TICK;
  for (const w of kb.needed(now, n)) {
    try {
      const p = kb.person(w);
      let bad = null;
      if (!p.recAt || now - p.recAt > REC_TTL) {
        /* the profile below is a different address: a record that would not come
           once cost every follower count for two months */
        try { kb.applyRecord(w, await http.get(recordUrl(w)), now); } catch (e) { if (e && e.status === 429) throw e; bad = e; }
      }
      if (!p.profileAt || now - p.profileAt > PROFILE_TTL) kb.applyProfile(w, await http.get(userUrl(w)), now);
      if (bad) throw bad;
      out.people++;
    } catch (e) {
      kb.failed(w, now, e && e.status);
      note('kol', e);
      if (e && e.status === 429) break;
    }
  }
  if (!out.errors.length) kb.polls.lastOk = now;
  else { kb.polls.errors++; kb.polls.lastError = out.errors[0]; }
  return out;
}

/* The dev server and the tests: the callers' in-memory watcher with the KOL
   book beside it, as the CallersDO holds both. */
export function withKols(callers, http) {
  const kb = new KolBook();
  return async (op, b = {}) => {
    const now = Date.now();
    if (op === 'kols') {
      const period = KOL_PERIODS[b.period] !== undefined ? b.period : 'all';
      /* the trading boards the callers' book read, as production passes them */
      let trading = null, tradeCuts = null;
      try { const m = await callers('tradingMap'); trading = m instanceof Map ? m : null; } catch { trading = null; }
      try { tradeCuts = await callers('tradeCuts'); } catch { tradeCuts = null; }
      return { ok: true, period, ...kb.board(period, trading), tradeCuts, status: kb.status(now) };
    }
    if (op === 'tick') { try { await pollKols(kb, now, http); } catch { /* the next tick */ } }
    return callers(op, b);
  };
}
