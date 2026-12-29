/* ==========================================================================
   pumpbubble.fun — the door in front of the Tap wars object.

   Every request to a Durable Object, and every alarm, comes out of one
   allowance all of them share: 100,000 a day on the free plan. On 2026-12-29
   it was gone before 20:28 UTC, and with it the buy alerts, the bot's settings,
   the console and the board itself, until midnight. Tap wars was the largest
   caller that day, and the one part of the site where a stranger decides how
   many requests are made: the per-address limits live inside the object, so a
   script that had used up its 1,500 taps still cost a request for each further
   try, and nothing ended it.

   So three things are decided here, before the object is asked:
     - an address that has had its day is told so from memory;
     - a game that has spent its own share of the day rests until 00:00 UTC, so
       it can never again take the bot down with it (the object says when);
     - the board is read once per data centre every few seconds, not once per
       copy of the site.
   What one copy of the site learns is left in the edge cache for the others,
   which costs no allowance and may be lost at any time: then the object is
   asked once more.
   ========================================================================== */

/* The game's share. 9,800 requests were an ordinary half day; the watchers and
   the bot need about 45,000 in a whole one. */
export const ARENA_DAY = 30_000;
export const nextDay = now => (Math.floor(now / 864e5) + 1) * 864e5;

/* asked by the object of its own meter (src/dometer.mjs) */
export const restUntil = (busy, now, max = ARENA_DAY) => {
  const day = new Date(now).toISOString().slice(0, 10);
  return busy && busy.day === day && (busy.fetches || 0) + (busy.alarms || 0) >= max ? nextDay(now) : 0;
};

export const FREE_TIER = /free tier|exceeded allowed/i;

const FRESH_MS = 8000, RESTING_MS = 300_000, LAST_S = 86_400;

/* an address is not written anywhere as it is */
const tag = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return ((b >>> 0) * 4096 + (a >>> 20)).toString(36); };

/* One per copy of the site. It holds what was learned and nothing that belongs
   to a request: `call(op, body)` reaches the object and comes with every use, as
   does `keep`, which lets a note be written after the answer has gone. */
export function tapGate({ notes = null, now = () => Date.now() } = {}) {
  let rest = 0, restAsked = 0, board = null, boardAt = 0, staleAt = 0;
  const had = new Map();                       // address → { until, asked }
  const note = async id => { try { return notes ? await notes.get(id) : null; } catch { return null; } };
  const leave = (keep, id, v, s) => { if (!notes || !(s > 0)) return; const p = Promise.resolve(notes.put(id, v, Math.ceil(s))).catch(() => null); if (keep) keep(p); };
  const rests = (until, keep) => { if (until > now() && until !== rest) { rest = until; leave(keep, 'rest', { until }, (until - now()) / 1000); } };
  const took = (v, at) => { board = v; boardAt = at; staleAt = 0; };

  return {
    /* 0, or when the game is back */
    async resting() {
      if (rest > now()) return rest;
      rest = 0;
      if (now() - restAsked > 60_000) { restAsked = now(); const n = await note('rest'); if (n && n.until > now()) rest = n.until; }
      return rest;
    },
    /* has this address had its day? */
    async done(ip) {
      const t = now(); let m = had.get(ip);
      if (!m || (m.until <= t && t - m.asked > 120_000)) {
        const n = await note('tap/' + tag(ip));
        if (had.size > 5000) had.clear();
        had.set(ip, m = { until: n && n.until > t ? n.until : 0, asked: t });
      }
      return m.until > t;
    },
    async tap(call, body, keep) {
      const r = await call('tap', body), t = now();
      if (r && r.rest) rests(r.rest, keep);
      if (r && r.ok && r.left <= 0 && body.ip) {
        const until = nextDay(t);
        had.set(body.ip, { until, asked: t });
        leave(keep, 'tap/' + tag(body.ip), { until }, (until - t) / 1000);
      }
      /* the answer carries the board as it now stands, so the next look at it
         is not a second request */
      const { state, ...out } = r || {};
      if (state) took(state, t);
      return out;
    },
    /* The board, at most `max` ms old. Only the game's own tab needs it to the
       second; the rail and the gold on other tabs do not. */
    async state(call, { max = FRESH_MS, keep = null } = {}) {
      const t = now(), age = rest > t ? RESTING_MS : max;
      if (board && t - Math.max(boardAt, staleAt) < Math.max(age, staleAt ? 60_000 : 0)) return board;
      const n = await note('board');
      if (n && n.v && n.at > boardAt && t - n.at < age) { took(n.v, n.at); if (n.v.rest) rests(n.v.rest, keep); return board; }
      try {
        const v = await call('state');
        if (!v || !Array.isArray(v.tokens)) throw new Error((v && v.error) || 'no board');
        took(v, now());
        if (v.rest) rests(v.rest, keep);
        leave(keep, 'board', { at: boardAt, v }, LAST_S);
        return board;
      } catch (e) {
        /* out of reach: the last board anybody read, saying so. Asked again in
           a minute, not by every visitor. */
        const last = n && n.v && n.at > boardAt ? n : board ? { v: board, at: boardAt } : null;
        const free = FREE_TIER.test(String((e && e.message) || e));
        /* nobody has read one: paused is what it is, not empty */
        if (!last) return free ? { tokens: [], gold: [], ad: [], events: [], round: null, rest: nextDay(t) } : null;
        const on = l => (l || []).filter(r => !r.until || r.until > t);
        board = { ...last.v, gold: on(last.v.gold), ad: on(last.v.ad), rest: free ? nextDay(t) : last.v.rest || 0, stale: last.at };
        boardAt = last.at; staleAt = t;
        return board;
      }
    },
    forget() { boardAt = 0; staleAt = 0; board = null; },
  };
}
