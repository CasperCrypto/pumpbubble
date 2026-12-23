/* ==========================================================================
   pumpbubble.fun — Tap wars

   A tab where any community can put its token and tap it. Taps are the
   only measure on the tab: a bubble's size is how many taps it holds, and
   the rewards are decided by rank, not by money —

     - the top GOLD_SLOTS tokens holding at least GOLD_MIN taps wear a small
       gold shell on every tab of the map (the "mini golden bubble"), and
     - the next AD_SLOTS tokens holding at least AD_MIN taps take the open
       slots in the ad rail, free.

   Thresholds are floors, ranks decide: a token that passes one is
   eligible, and whoever holds more taps holds the slot. Being out-tapped
   takes it away, and a flip is recorded so the tab (and later the buybot)
   can say who took what from whom.

   Taps decay — a score halves every HALF_LIFE — for the same reason boosts
   do: staying on top has to cost effort now, not effort once. A community
   that tapped to gold on Monday and went quiet is below the floor by
   Wednesday, and the slot is open again.

   Everything here is a plain class over a plain object so it runs the same
   in the Node dev server (one instance in memory) and in production, where
   a Durable Object owns the single instance. That is the one architectural
   fact worth knowing: a tap is a counter increment, and KV is the wrong
   tool for a counter twice over — writes are last-wins across isolates, so
   two people tapping at once lose taps, and the free tier allows a thousand
   writes a day, which a tap war spends in a minute. A Durable Object is one
   process, one memory, atomic by construction. No tap ever touches KV.

   What keeps a bot from winning: not much, and this is the honest shape of
   any tap game. What it has is per-IP caps — a rate cap so a script cannot
   tap faster than a thumb, and a *daily* cap so one address cannot outweigh
   a community no matter how long it runs. Winning by bot therefore costs
   proxies, which costs money, which is roughly the price of the ad.
   ========================================================================== */

export const HALF_LIFE_MS = 24 * 36e5;   // a score halves in a day
export const AD_MIN = 1000;              // taps held to be eligible for a rail slot
export const GOLD_MIN = 5000;            // taps held to be eligible for gold
export const AD_SLOTS = 2;               // rail slots taps can win (sold ads always come first)
export const GOLD_SLOTS = 3;             // mini golden bubbles at once
/* A tap-won gold is a small one: the "paid size" it counts for is twelve
   dollars' worth, a Spark and a half — clearly gold, clearly not a Whale.
   It goes through the same bonus curve and the same 25% gold-share guard as
   money does, so the tab cannot oversell the map either. */
export const GOLD_USD = 12;
/* A slot, once won, is kept down to nine tenths of its floor. Without this a
   community that reached exactly 1,000 lost the slot two minutes later to
   decay, got it back on the next tap, and the event feed read as a stutter.
   Being out-tapped still takes it at any count. */
export const KEEP = 0.9;

export const TAP_MAX_PER_REQ = 50;       // one batch from the page
export const IP_PER_10S = 100;           // ten a second, a fast thumb
export const IP_PER_DAY = 1500;          // one address's whole day
export const ADD_PER_IP_DAY = 5;
export const MAX_TOKENS = 150;
export const PRUNE_IDLE_MS = 48 * 36e5;  // untapped this long and near zero → gone when full
export const PRUNE_SCORE = 25;
export const MAX_EVENTS = 40;
/* A token whose group runs @pumpbubblebot (or was launched with the Launch
   Kit) enters the arena with 101 free taps — a tenth of a free rail slot, so
   the community has to tap for the rest. It is the reason to install the bot
   (it replaced the hour of welcome gold on 2026-12-10, the operator's call),
   and it decays like any tap. Once per token. */
export const BOT_BONUS = 101;

/* The game on top of the counter (2026-12-23). The first prize was 1,000 taps
   away with nothing before it, and a token left the arena after a quiet day:
   the live tab held three tokens and 61 taps. So:

   - **a round a day**, ending when the bot's groups get their daily post. Most
     taps in the round wins the crown: one of the two free rail slots until the
     next round ends. It needs a small crowd, not a thousand taps.
   - **a tapper is somebody**: a level, a streak of rounds played, a name made
     from their random id (nobody types one, so there is nothing to moderate).
   - **some taps are worth more**, and the page says which: a lucky one, the
     first of a round, a new level, every tap while the token is boosted.
     Bonuses are given here and capped per address, so a script that makes up
     ids gains a fifth, not a multiple. */
export const ROUND_HOUR = 18;            // UTC, the hour of the groups' daily post
export const CROWN_TAPS = 200;
export const CROWN_PEOPLE = 3;           // addresses: one person's day is 1,500 taps
export const LUCKY = 10;                 // what a lucky tap is worth
export const STREAK_BONUS = 10;          // taps a round played adds at its first tap, up to a week of it
export const LEVELS = [0, 10, 50, 150, 400, 1000, 2500, 5000, 10000, 25000, 50000];
export const LEVEL_NAMES = ['Droplet', 'Bubble', 'Popper', 'Splasher', 'Foamer', 'Wave', 'Storm', 'Geyser', 'Tsunami', 'Whale', 'Ocean'];
export const BONUS_IP_DAY = 300;
export const RUNGS = [25, 50, 100, 250, 500, 1000, 2500, 5000];
export const MAX_PLAYERS = 4000;
export const HOME_MS = 3 * 864e5;        // a group's token keeps its place this long after its group was last seen
const PID = /^[0-9a-f]{16}$/;
const PASS_GAP = 10 * 60_000;

const DAY = 864e5;
export const roundOf = now => Math.floor((now - ROUND_HOUR * 36e5) / DAY);
export const roundEnds = now => (roundOf(now) + 1) * DAY + ROUND_HOUR * 36e5;
export const levelOf = n => { let l = 1; while (l < LEVELS.length && n >= LEVELS[l]) l++; return l; };
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const ADJ = ['Shiny', 'Fuzzy', 'Turbo', 'Sleepy', 'Cosmic', 'Salty', 'Neon', 'Lucky', 'Bouncy', 'Frosty', 'Golden', 'Sneaky', 'Jolly', 'Mighty', 'Fizzy', 'Swift', 'Brave', 'Cheeky', 'Electric', 'Velvet', 'Rapid', 'Sunny', 'Spicy', 'Wavy'];
const WHO = ['Otter', 'Panda', 'Fox', 'Koala', 'Shark', 'Goose', 'Frog', 'Tiger', 'Whale', 'Penguin', 'Falcon', 'Hamster', 'Lynx', 'Octopus', 'Badger', 'Moose', 'Rabbit', 'Turtle', 'Puffin', 'Raccoon', 'Gecko', 'Dolphin', 'Bison', 'Corgi'];
/* some tickers carry their own dollar sign, and the page writes one in front */
const symOf = v => String(v || '').replace(/^\$+/, '').slice(0, 12) || '?';
export const nameOf = pid => { const h = hash('n' + pid); return ADJ[h % ADJ.length] + ' ' + WHO[(h >>> 8) % WHO.length] + ' ' + (10 + (h >>> 16) % 90); };

/* What a score written at `since` is worth at `now`. */
export function decayed(score, since, now) {
  if (!(score > 0)) return 0;
  const dt = Math.max(0, now - since);
  return score * Math.pow(0.5, dt / HALF_LIFE_MS);
}

const KEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$|^0x[0-9a-f]{40}$/;

export class Arena {
  constructor(state, players, rnd = Math.random) {
    const s = state || {};
    this.rnd = rnd;
    /* pid → { n lifetime taps, r last round, rn taps in it, s streak, b best, luck taps to the next lucky one, u level's bonus given } */
    this.players = players && typeof players === 'object' ? players : {};
    this.round = Number.isFinite(s.round) ? s.round : null;
    this.crown = s.crown && typeof s.crown === 'object' ? s.crown : null;
    this.last = s.last && typeof s.last === 'object' ? s.last : null;
    /* key → row. key is addr (EVM, lowercase) or mint (Solana). */
    this.tokens = s.tokens && typeof s.tokens === 'object' ? s.tokens : {};
    this.events = Array.isArray(s.events) ? s.events.slice(-MAX_EVENTS) : [];
    /* ip → { day, dayN, adds, win, winN } — rolling counters, pruned daily */
    this.ips = s.ips && typeof s.ips === 'object' ? s.ips : {};
    /* who held what at the last look, so a change can be named */
    this.held = s.held && typeof s.held === 'object' ? s.held : { gold: [], ad: [] };
    this.updatedAt = +s.updatedAt || 0;
    this.cfg = s.cfg && typeof s.cfg === 'object' ? s.cfg : { idleHours: 24 };
  }

  static from(json, players) { return new Arena(json, players); }

  /* the players are saved apart (`players`), so neither value carries the other */
  toJSON() {
    return { round: this.round, crown: this.crown, last: this.last, tokens: this.tokens, events: this.events, ips: this.ips, held: this.held, updatedAt: this.updatedAt, cfg: this.cfg };
  }

  /* -------------------------------------------------------------- limits */
  _ip(ip, now) {
    const day = Math.floor(now / DAY);
    let r = this.ips[ip];
    if (!r || r.day !== day) { r = this.ips[ip] = { day, dayN: 0, adds: 0, win: 0, winN: 0, bonus: 0 }; }
    return r;
  }

  _pruneIps(now) {
    const day = Math.floor(now / DAY);
    for (const [ip, r] of Object.entries(this.ips)) if (r.day < day) delete this.ips[ip];
  }

  /* ----------------------------------------------------------------- add */
  /* `tok` is a resolved token from resolveAnyToken(): the identity comes from
     the chain, never from the form. */
  add(tok, ip, now = Date.now()) {
    if (!tok || typeof tok !== 'object') return { ok: false, error: 'no token' };
    const key = String(tok.addr || tok.mint || '');
    if (!KEY_RE.test(key)) return { ok: false, error: 'not a token address' };

    const have = this.tokens[key];
    if (have) return { ok: true, key, row: this._row(have, now), existed: true };

    const r = this._ip(String(ip || 'local'), now);
    if (r.adds >= ADD_PER_IP_DAY) return { ok: false, error: 'that is enough new tokens from one address for today' };

    if (Object.keys(this.tokens).length >= MAX_TOKENS) {
      this._prune(now);
      if (Object.keys(this.tokens).length >= MAX_TOKENS) return { ok: false, error: 'the arena is full — out-tap someone' };
    }

    r.adds++;
    this.tokens[key] = {
      key,
      mint: String(tok.mint || ''),
      addr: String(tok.addr || ''),
      chain: String(tok.chain || (tok.mint ? 'solana' : '')),
      sym: symOf(tok.sym),
      name: String(tok.name || tok.sym || '').slice(0, 48),
      img: typeof tok.img === 'string' ? tok.img.slice(0, 400) : '',
      mcap: +tok.mcap || 0,
      added: now,
      score: 0, since: now, total: 0, lastTap: 0,
      goldSince: 0, adSince: 0,
    };
    this.updatedAt = now;
    return { ok: true, key, row: this._row(this.tokens[key], now), existed: false };
  }

  /* The bot's head start: server-side, so no address limits — but once per
     token, ever, whoever sets it up next. */
  grant(tok, n, now = Date.now()) {
    if (!tok || typeof tok !== 'object') return { ok: false, error: 'no token' };
    const key = String(tok.addr || tok.mint || '');
    if (!KEY_RE.test(key)) return { ok: false, error: 'not a token address' };
    if (!this.tokens[key]) {
      if (Object.keys(this.tokens).length >= MAX_TOKENS) this._prune(now);
      if (Object.keys(this.tokens).length >= MAX_TOKENS) return { ok: false, error: 'the arena is full' };
      this.tokens[key] = {
        key, mint: String(tok.mint || ''), addr: String(tok.addr || ''),
        chain: String(tok.chain || (tok.mint ? 'solana' : '')),
        sym: symOf(tok.sym), name: String(tok.name || tok.sym || '').slice(0, 48),
        img: typeof tok.img === 'string' ? tok.img.slice(0, 400) : '', mcap: +tok.mcap || 0,
        added: now, score: 0, since: now, total: 0, lastTap: 0, goldSince: 0, adSince: 0,
      };
    }
    const t = this.tokens[key];
    if (t.bonus) return { ok: true, key, granted: 0, already: true };
    const give = Math.max(0, Math.min(5000, Math.floor(+n || 0)));
    t.score = decayed(t.score, t.since, now) + give;
    t.since = now;
    t.lastTap = now;
    t.bonus = give;
    this.updatedAt = now;
    return { ok: true, key, granted: give };
  }

  /* The tokens of the groups that run the bot always have a place: their link
     used to open an arena their token had left after one quiet day. `keys` are
     refreshed, `toks` (resolved, never typed) are added; answers who is missing. */
  home({ keys = [], toks = [] } = {}, now = Date.now()) {
    for (const tok of toks) {
      const key = String((tok && (tok.addr || tok.mint)) || '');
      if (!KEY_RE.test(key) || this.tokens[key]) continue;
      if (Object.keys(this.tokens).length >= MAX_TOKENS) this._prune(now);
      if (Object.keys(this.tokens).length >= MAX_TOKENS) break;
      this.tokens[key] = {
        key, mint: String(tok.mint || ''), addr: String(tok.addr || ''), chain: String(tok.chain || (tok.mint ? 'solana' : '')),
        sym: symOf(tok.sym), name: String(tok.name || tok.sym || '').slice(0, 48),
        img: typeof tok.img === 'string' ? tok.img.slice(0, 400) : '', mcap: +tok.mcap || 0,
        added: now, score: 0, since: now, total: 0, lastTap: 0, goldSince: 0, adSince: 0, home: now,
      };
    }
    const missing = [];
    for (const k of keys) { const t = this.tokens[String(k)]; if (t) t.home = now; else if (KEY_RE.test(String(k))) missing.push(String(k)); }
    return { ok: true, n: Object.keys(this.tokens).length, missing };
  }

  /* When the arena is full, drop what nobody is tapping. Never a token that
     holds a slot, never one tapped in the last two days. */
  _prune(now) {
    const held = new Set([...this.held.gold, ...this.held.ad]);
    for (const [key, t] of Object.entries(this.tokens)) {
      if (held.has(key) || now - (t.home || 0) < HOME_MS) continue;
      const idle = now - Math.max(t.lastTap, t.added);
      if (idle > PRUNE_IDLE_MS && decayed(t.score, t.since, now) < PRUNE_SCORE) delete this.tokens[key];
    }
  }

  /* ------------------------------------------------------------ the round */
  /* Six in the evening UTC: the round's best is crowned and a new one starts. */
  _round(now) {
    const r = roundOf(now);
    if (this.round === r) return;
    const was = this.round;
    this.round = r;
    this.crown = null;
    if (was === null || was !== r - 1) { this.last = null; return; }      // nobody looked for a whole round: nothing to say about it
    const rows = Object.values(this.tokens).filter(t => t.rd === was && t.rn > 0).sort((a, b) => b.rn - a.rn || a.added - b.added);
    const top = rows.find(t => t.rn >= CROWN_TAPS && (t.rp || []).length >= CROWN_PEOPLE) || null;
    if (top) {
      this.crown = { key: top.key, sym: symOf(top.sym), taps: Math.round(top.rn), people: top.rp.length, until: roundEnds(now) };
      this._event(now, 'crown', top.key);
    }
    this.last = { round: was, rows: rows.slice(0, 10).map(t => ({ key: t.key, sym: symOf(t.sym), n: Math.round(t.rn), people: (t.rp || []).length })), crown: this.crown };
  }
  _seat(t) { if (t.rd !== this.round) { t.rd = this.round; t.rn = 0; t.rp = []; t.who = {}; } }
  _luck(p, first) { return first ? 6 + Math.floor(this.rnd() * 10) : 20 + Math.floor(this.rnd() * 41); }
  _player(pid) { return this.players[pid] || (this.players[pid] = { n: 0, r: -1, rn: 0, s: 0, b: 0, luck: this._luck(null, true) }); }

  /* what the page shows about the person tapping; never their id */
  me(pid, ip, now = Date.now()) {
    this._round(now);
    if (!PID.test(String(pid || ''))) return null;
    const p = this.players[pid], n = p ? p.n : 0, l = levelOf(n), i = this._ip(String(ip || 'local'), now);
    const alive = p && p.r >= this.round - 1;                             // yesterday's streak still stands today
    return { name: nameOf(pid), level: l, title: LEVEL_NAMES[l - 1], taps: n, from: LEVELS[l - 1], next: LEVELS[l] || 0,
      streak: alive ? p.s : 0, played: !!(p && p.r === this.round), today: p && p.r === this.round ? Math.round(p.rn) : 0,
      luck: p && i.bonus + LUCKY <= BONUS_IP_DAY ? p.luck : 0, left: Math.max(0, IP_PER_DAY - i.dayN) };
  }

  /* ----------------------------------------------------------------- tap */
  tap(key, n, ip, now = Date.now(), { pid = '', x2 = false } = {}) {
    this._round(now);
    const t = this.tokens[String(key || '')];
    if (!t) return { ok: false, error: 'not in the arena' };
    const asked = Math.floor(+n || 0);
    if (asked <= 0) return { ok: false, error: 'no taps' };
    const want = Math.min(asked, TAP_MAX_PER_REQ);

    const r = this._ip(String(ip || 'local'), now);
    if (now - r.win > 10_000) { r.win = now; r.winN = 0; }
    const room = Math.max(0, Math.min(IP_PER_10S - r.winN, IP_PER_DAY - r.dayN));
    const counted = Math.min(want, room);
    const won = { lucky: 0, streak: 0, level: 0, x2: 0 };
    let gained = 0;
    if (counted > 0) {
      r.winN += counted; r.dayN += counted;
      this._seat(t);
      let bonus = 0;
      const give = v => { const g = Math.max(0, Math.min(v, BONUS_IP_DAY - (r.bonus || 0))); r.bonus = (r.bonus || 0) + g; bonus += g; return g; };
      if (PID.test(String(pid || ''))) {
        const p = this._player(pid);
        if (p.r !== this.round) {
          p.s = p.r === this.round - 1 ? p.s + 1 : 1;
          p.b = Math.max(p.b, p.s); p.r = this.round; p.rn = 0;
          won.streak = give(STREAK_BONUS * Math.min(7, p.s));
        }
        for (let left = counted; left > 0;) {
          if (left < p.luck) { p.luck -= left; break; }
          left -= p.luck; p.luck = this._luck(p);
          if ((r.bonus || 0) + LUCKY <= BONUS_IP_DAY) { give(LUCKY - 1); won.lucky++; }
        }
        const l0 = levelOf(p.n);
        p.n += counted;
        for (let l = l0 + 1; l <= levelOf(p.n); l++) won.level += give(10 * l);
        if (levelOf(p.n) > l0) won.up = levelOf(p.n);
      }
      if (x2) won.x2 = counted;                                           // a boosted token's taps count double: part of what was paid for
      gained = counted + won.x2 + bonus;
      if (PID.test(String(pid || ''))) {
        this.players[pid].rn += gained;
        t.who[pid] = (t.who[pid] || 0) + gained;
        const ids = Object.keys(t.who);
        if (ids.length > 60) delete t.who[ids.reduce((a, b) => (t.who[a] <= t.who[b] ? a : b))];
      }
      t.rn += gained;
      const h = hash(String(ip || 'local')).toString(36);
      if (t.rp.length < 500 && !t.rp.includes(h)) t.rp.push(h);
      /* decay what is there, then add — one score, one timestamp */
      const before = decayed(t.score, t.since, now);
      this._passed(t, before, before + gained, now);
      t.score = before + gained;
      t.since = now;
      t.total += counted;
      t.lastTap = now;
      this.updatedAt = now;
    }
    const st = this.state(now);
    const me = st.tokens.find(x => x.key === t.key);
    return {
      ok: true, counted, asked, gained, won,
      today: me ? me.today : 0,
      ...(pid ? { me: this.me(pid, ip, now) } : {}),
      score: me ? me.taps : Math.round(decayed(t.score, t.since, now)),
      rank: me ? me.rank : 0,
      award: me ? me.award : '',
      /* what this address has left today — the page can say "slow down" */
      left: Math.max(0, IP_PER_DAY - r.dayN),
      limited: counted < asked,
    };
  }

  /* This batch took it past somebody: the moment worth telling both sides. Not
     about a handful of taps, nor twice in ten minutes for one pair. */
  _passed(t, before, after, now) {
    let o = null, os = 0;
    for (const x of Object.values(this.tokens)) {
      if (x === t) continue;
      const s = decayed(x.score, x.since, now);
      if (s >= 10 && s >= before && s < after && (!o || s > os)) { o = x; os = s; }
    }
    if (o && !(t.over === o.key && now - (t.overAt || 0) < PASS_GAP) && !(o.over === t.key && now - (o.overAt || 0) < PASS_GAP)) {
      t.over = o.key; t.overAt = now;
      this._event(now, 'pass', t.key, o.key, { taps: Math.round(after), than: Math.round(os) });
    }
    const rung = RUNGS.filter(v => v >= 100 && before < v && after >= v).pop();
    if (rung && !(t.rungD === this.round && t.rungN >= rung)) { t.rungD = this.round; t.rungN = rung; this._event(now, 'rung', t.key, '', { taps: rung }); }
  }

  /* --------------------------------------------------------------- state */
  _row(t, now) {
    const on = t.rd === this.round;
    return {
      key: t.key, mint: t.mint, addr: t.addr, chain: t.chain, sym: symOf(t.sym), name: t.name, img: t.img,
      mcap: t.mcap, added: t.added, lastTap: t.lastTap,
      taps: Math.round(decayed(t.score, t.since, now)),
      tapsTotal: t.total,
      today: on ? Math.round(t.rn) : 0, people: on ? (t.rp || []).length : 0,
      top: on ? Object.entries(t.who || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, n]) => ({ name: nameOf(p), n: Math.round(n) })) : [],
      goldSince: t.goldSince, adSince: t.adSince,
    };
  }

  /* Ranked, with awards. Computing awards is also where flips are noticed:
     the previous holders are kept, compared, and a change becomes an event.
     Calling state() is therefore not free of side effects, on purpose — the
     arena is the one place that knows a slot changed hands. */
  state(now = Date.now()) {
    /* Nobody tapped it for a day: it leaves the arena, slot and all. Taps
       already halve daily, but a halving never reaches zero — a token at
       5,000 taps would have sat on the tab for a week after its community
       stopped. The operator sets the hours in the console. */
    const idle = (this.cfg && this.cfg.idleHours > 0 ? this.cfg.idleHours : 24) * 36e5;
    this._round(now);
    const crown = this.crown && this.tokens[this.crown.key] ? this.crown.key : '';
    for (const [k, t] of Object.entries(this.tokens)) {
      if (k !== crown && now - Math.max(t.lastTap || 0, t.added || 0) > idle) {
        /* a group's token loses its taps, and so any slot, but not its place */
        if (now - (t.home || 0) < HOME_MS) { t.score = 0; t.since = now; continue; }
        delete this.tokens[k];
        this.events.push({ at: now, kind: 'expired', key: k, sym: t.sym, taps: 0 });
      }
    }
    const rows = Object.values(this.tokens).map(t => this._row(t, now));
    rows.sort((a, b) => b.taps - a.taps || a.added - b.added);

    const prevGoldSet = new Set(this.held.gold || []), prevAdSet = new Set(this.held.ad || []);
    const gold = [], ad = [];
    for (const r of rows) {
      const goldOk = r.taps >= GOLD_MIN || (prevGoldSet.has(r.key) && r.taps >= GOLD_MIN * KEEP);
      const adOk = r.taps >= AD_MIN || ((prevAdSet.has(r.key) || prevGoldSet.has(r.key)) && r.taps >= AD_MIN * KEEP);
      if (gold.length < GOLD_SLOTS && goldOk) { gold.push(r.key); continue; }
      if (adOk) ad.push(r.key);
    }
    /* the crown holds the first of the rail slots until its round is over */
    if (crown && !gold.includes(crown)) { const i = ad.indexOf(crown); if (i >= 0) ad.splice(i, 1); ad.unshift(crown); }
    ad.length = Math.min(ad.length, AD_SLOTS);

    /* flips */
    const prevGold = this.held.gold || [], prevAd = this.held.ad || [];
    for (const k of gold) if (!prevGold.includes(k)) this._event(now, 'gold', k, prevGold.find(p => !gold.includes(p)));
    for (const k of ad) if (k !== crown && !prevAd.includes(k) && !prevGold.includes(k)) this._event(now, 'ad', k, prevAd.find(p => !ad.includes(p) && !gold.includes(p)));
    for (const k of prevGold) if (!gold.includes(k) && !ad.includes(k)) this._event(now, 'lost', k);
    for (const k of prevAd) if (!ad.includes(k) && !gold.includes(k)) this._event(now, 'lost', k);

    /* held-since timestamps live on the rows */
    for (const k of Object.keys(this.tokens)) {
      const t = this.tokens[k];
      t.goldSince = gold.includes(k) ? (t.goldSince || now) : 0;
      t.adSince = ad.includes(k) ? (t.adSince || now) : 0;
    }
    this.held = { gold, ad };

    let rank = 0;
    for (const r of rows) {
      r.rank = ++rank;
      r.award = gold.includes(r.key) ? 'gold' : ad.includes(r.key) ? 'ad' : '';
      r.goldSince = this.tokens[r.key].goldSince;
      r.adSince = this.tokens[r.key].adSince;
      if (r.key === crown) r.crown = true;
    }
    const tappers = Object.entries(this.players).filter(([, p]) => p.r === this.round && p.rn > 0).sort((a, b) => b[1].rn - a[1].rn).slice(0, 5)
      .map(([p, x]) => ({ name: nameOf(p), n: Math.round(x.rn), level: levelOf(x.n), streak: x.s }));
    return {
      tokens: rows,
      gold: gold.map(k => rows.find(r => r.key === k)),
      ad: ad.map(k => rows.find(r => r.key === k)),
      events: this.events.slice(-12).reverse(),
      updatedAt: this.updatedAt,
      n: rows.length,
      round: { ends: roundEnds(now), crown: this.crown, last: this.last, tappers, min: CROWN_TAPS, people: CROWN_PEOPLE },
    };
  }

  _event(at, kind, key, fromKey, more = {}) {
    const t = this.tokens[key], f = fromKey ? this.tokens[fromKey] : null;
    if (!t) return;
    this.events.push({
      at, kind, key, sym: symOf(t.sym),
      taps: Math.round(decayed(t.score, t.since, at)),
      ...(f ? { from: symOf(f.sym), fromKey: f.key } : {}), ...more,
    });
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
  }

  /* ---------------------------------------------------------- the console */
  remove(key) {
    const k = String(key || '');
    if (!this.tokens[k]) return { ok: false, error: 'not in the arena' };
    delete this.tokens[k];
    return { ok: true };
  }
  reset(key, now = Date.now()) {
    const t = this.tokens[String(key || '')];
    if (!t) return { ok: false, error: 'not in the arena' };
    t.score = 0; t.since = now; t.rn = 0;
    return { ok: true };
  }
  config(c = {}) {
    const h = Math.round(Number(c.idleHours));
    if (!(h >= 1 && h <= 720)) return { ok: false, error: 'hours must be 1–720' };
    this.cfg = { ...this.cfg, idleHours: h };
    return { ok: true, cfg: this.cfg };
  }

  /* housekeeping the owner calls now and then */
  sweep(now = Date.now()) {
    this._pruneIps(now);
    const ids = Object.keys(this.players);
    if (ids.length > MAX_PLAYERS) for (const p of ids.sort((a, b) => this.players[a].r - this.players[b].r || this.players[a].n - this.players[b].n).slice(0, ids.length - MAX_PLAYERS)) delete this.players[p];
    if (Object.keys(this.tokens).length >= MAX_TOKENS) this._prune(now);
  }
}

/* One instance in memory, behind the same async signature the Worker gives
   the Durable Object. This is what the Node dev server uses. */
export function arenaOp(arena, op, body = {}, now = Date.now()) {
  if (op === 'add') return arena.add(body.tok, body.ip, now);
  if (op === 'tap') return arena.tap(body.key, body.n, body.ip, now, { pid: body.pid, x2: body.x2 });
  if (op === 'me') return { ok: true, me: arena.me(body.pid, body.ip, now) };
  if (op === 'home') return arena.home(body, now);
  if (op === 'sweep') { arena.sweep(now); return { ok: true }; }
  if (op === 'remove') return arena.remove(body.key);
  if (op === 'reset') return arena.reset(body.key, now);
  if (op === 'grant') return arena.grant(body.tok, body.n, now);
  if (op === 'config') return arena.config(body.cfg);
  if (op === 'cfg') return { ok: true, cfg: arena.cfg };
  return arena.state(now);
}
export function memoryArena() {
  const arena = new Arena();
  return async (op, body = {}) => arenaOp(arena, op, body);
}
