/* ==========================================================================
   pumpbubble.fun — Tap wars

   A tab where any community can put its token and tap it. The only measure is
   how many taps a token got in this round, and a round is a day: at 18:00 UTC
   everyone starts again from nothing.

   What the taps win (rules of 2026-12-29):

     - GOLD_MIN taps from GOLD_PEOPLE people: the mini golden bubble on every
       tab of the map, for three hours, once a round;
     - AD_MIN taps from AD_PEOPLE people: a slot in the ad rail, the same way;
     - the most taps of the round: a rail slot for the whole of the next one.

   **Only for tokens that give something back** — their group runs the free buy
   bot, or they bought a boost or an ad in the last week. Anybody may tap and
   lead the board; a prize that is not theirs yet is shown locked, with the way
   to open it. Until then a token held its taps for days (they only halved) and
   anybody could win: on 2026-12-29 one that had never used the bot made 52,924
   taps from 48 addresses in eighty minutes and had days of gold coming, which is
   more than the $9 boost sells.

   Three hours and not days for the same reason: a free prize is a taste of what
   is for sale, not a replacement for it.

   Ranks still decide: with more winners than slots, whoever has more taps holds
   the slot, and a flip is recorded so the tab and the bot can say who took what
   from whom.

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

export const AD_MIN = 1000;              // taps in the round for a rail slot
export const GOLD_MIN = 5000;            // …and for gold
/* addresses, because one address's day is 1,500 taps: a slot one person can win
   in three minutes is not a community's */
export const AD_PEOPLE = 3;
export const GOLD_PEOPLE = 10;
export const PRIZE_MS = 3 * 36e5;        // how long a prize lasts, once a round
export const AD_SLOTS = 2;               // rail slots taps can win (sold ads always come first)
export const GOLD_SLOTS = 3;             // mini golden bubbles at once
/* A tap-won gold is a small one: the "paid size" it counts for is twelve
   dollars' worth, a Spark and a half — clearly gold, clearly not a Whale.
   It goes through the same bonus curve and the same 25% gold-share guard as
   money does, so the tab cannot oversell the map either. */
export const GOLD_USD = 12;
/* Who may win. A group counts when it has a few people in it (the operator sets
   the number in the console), or anyone could make an empty one for the prize. */
export const MIN_MEMBERS = 30;
export const SUPPORT_MS = 26 * 36e5;     // the bot was seen in the group this recently (it is read hourly)
export const PAID_MS = 7 * 864e5;        // what a purchase opens the prizes for

export const TAP_MAX_PER_REQ = 50;       // one batch from the page
export const IP_PER_10S = 100;           // ten a second, a fast thumb
export const IP_PER_DAY = 1500;          // one address's whole day
export const ADD_PER_IP_DAY = 5;
export const MAX_TOKENS = 150;
export const PRUNE_IDLE_MS = 48 * 36e5;  // untapped this long → gone when full
export const MAX_EVENTS = 40;
/* A token whose group runs @pumpbubblebot (or was launched with the Launch
   Kit) starts with 101 free taps in the round it arrives in — a tenth of a free
   rail slot, so the community has to tap for the rest (it replaced the hour of
   welcome gold on 2026-12-10, the operator's call). Once per token. */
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
export const HOME_MS = 3 * 864e5;        // a group's token keeps its seat this long after its group was last seen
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
    /* who gives something back: bot  key → [seen at, members or null] · paid  key → until */
    this.sup = s.sup && typeof s.sup === 'object' ? { bot: s.sup.bot || {}, paid: s.sup.paid || {} } : { bot: {}, paid: {} };
    /* saved before that was kept: the groups' coins carried the hour their group was seen */
    if (s.v !== 2) for (const [k, t] of Object.entries(this.tokens)) if (t.home) this.sup.bot[k] = [t.home, null];
    /* The round these rules arrived in is finished as it was promised: whoever
       held a prize then keeps it until that round ends. */
    this.free = s.v === 2 ? (Number.isFinite(s.free) ? s.free : null) : this.round;
    this.updatedAt = +s.updatedAt || 0;
    this.cfg = s.cfg && typeof s.cfg === 'object' ? s.cfg : { idleHours: 24 };
  }

  static from(json, players) { return new Arena(json, players); }

  /* the players are saved apart (`players`), so neither value carries the other */
  toJSON() {
    return { round: this.round, crown: this.crown, last: this.last, tokens: this.tokens, events: this.events, ips: this.ips, held: this.held, sup: this.sup, v: 2, free: this.free, updatedAt: this.updatedAt, cfg: this.cfg };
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
    /* a group's own seat, empty until now: somebody put it on the board */
    if (have) { if (this._quiet(have, now)) { have.added = now; have.seat = 0; } return { ok: true, key, row: this._row(have, now), existed: true }; }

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
      total: 0, lastTap: 0, goldSince: 0, adSince: 0,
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
        added: now, total: 0, lastTap: 0, goldSince: 0, adSince: 0,
      };
    }
    const t = this.tokens[key];
    if (t.bonus) return { ok: true, key, granted: 0, already: true };
    const give = Math.max(0, Math.min(5000, Math.floor(+n || 0)));
    this._round(now); this._seat(t);
    t.rn += give;
    t.lastTap = now;
    t.bonus = give;
    this.updatedAt = now;
    return { ok: true, key, granted: give };
  }

  /* The tokens of the groups that run the bot always have a place: their link
     used to open an arena their token had left after one quiet day. `keys` are
     refreshed, `toks` (resolved, never typed) are added; answers who is missing. */
  home({ keys = null, toks = [], paid = null, drop = [] } = {}, now = Date.now()) {
    /* its last group was paused, or the bot taken out of it: no seat, no right to win */
    for (const k of drop || []) { delete this.sup.bot[String(k)]; if (this.tokens[k]) this.tokens[k].seat = 0; }
    for (const tok of toks) {
      const key = String((tok && (tok.addr || tok.mint)) || '');
      if (!KEY_RE.test(key) || this.tokens[key]) continue;
      if (Object.keys(this.tokens).length >= MAX_TOKENS) this._prune(now);
      if (Object.keys(this.tokens).length >= MAX_TOKENS) break;
      this.tokens[key] = {
        key, mint: String(tok.mint || ''), addr: String(tok.addr || ''), chain: String(tok.chain || (tok.mint ? 'solana' : '')),
        sym: symOf(tok.sym), name: String(tok.name || tok.sym || '').slice(0, 48),
        img: typeof tok.img === 'string' ? tok.img.slice(0, 400) : '', mcap: +tok.mcap || 0,
        added: now, total: 0, lastTap: 0, goldSince: 0, adSince: 0, seat: 1,
      };
    }
    /* `keys`: a key, or [key, members] once its group has been counted */
    const missing = [];
    for (const x of keys || []) {
      const [k, m] = Array.isArray(x) ? [String(x[0]), x[1]] : [String(x), null];
      if (!KEY_RE.test(k)) continue;
      const was = this.sup.bot[k];
      this.sup.bot[k] = [now, Number.isFinite(m) ? m : was ? was[1] : null];
      if (!this.tokens[k]) missing.push(k);
    }
    for (const [k, v] of Object.entries(this.sup.bot)) if (now - v[0] > HOME_MS) delete this.sup.bot[k];
    /* `paid`: purchases still counting, [key, until], added to what is known */
    for (const x of paid || []) if (Array.isArray(x) && KEY_RE.test(String(x[0])) && +x[1] > (this.sup.paid[x[0]] || now)) this.sup.paid[String(x[0])] = +x[1];
    for (const [k, u] of Object.entries(this.sup.paid)) if (!(u > now)) delete this.sup.paid[k];
    this.updatedAt = now;
    return { ok: true, n: Object.keys(this.tokens).length, missing };
  }

  /* Why a token may not win yet: '' it may · 'bot' nobody runs the bot for it ·
     'small' its group has too few people. A group not counted yet is let be. */
  _lock(key, now) {
    if (this.sup.paid[key] > now) return '';
    const b = this.sup.bot[key];
    if (!b || now - b[0] > SUPPORT_MS) return 'bot';
    return b[1] == null || b[1] >= this.minMembers() ? '' : 'small';
  }
  minMembers() { const m = this.cfg && this.cfg.minMembers; return Number.isFinite(m) ? m : MIN_MEMBERS; }
  /* a seat nobody has used for a day: kept for its group's link, not shown */
  _quiet(t, now) {
    const idle = (this.cfg && this.cfg.idleHours > 0 ? this.cfg.idleHours : 24) * 36e5;
    return this._taps(t) === 0 && now - Math.max(t.lastTap || 0, t.seat ? 0 : t.added || 0) > idle;
  }
  _taps(t) { return t.rd === this.round ? t.rn || 0 : 0; }

  /* When the arena is full, drop what nobody is tapping. Never a token that
     holds a slot, never one tapped in the last two days. */
  _prune(now) {
    const held = new Set([...this.held.gold, ...this.held.ad]);
    for (const [key, t] of Object.entries(this.tokens)) {
      if (held.has(key) || this.sup.bot[key]) continue;
      if (now - Math.max(t.lastTap, t.added) > PRUNE_IDLE_MS) delete this.tokens[key];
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
    const crowd = rows.filter(t => t.rn >= CROWN_TAPS && (t.rp || []).length >= CROWN_PEOPLE);
    const top = crowd.find(t => !this._lock(t.key, now)) || null;
    if (top) {
      this.crown = { key: top.key, sym: symOf(top.sym), taps: Math.round(top.rn), people: top.rp.length, until: roundEnds(now) };
      this._event(now, 'crown', top.key);
    }
    this.last = { round: was, rows: rows.slice(0, 10).map(t => ({ key: t.key, sym: symOf(t.sym), n: Math.round(t.rn), people: (t.rp || []).length, ...(this._lock(t.key, now) ? { lock: 1 } : {}) })), crown: this.crown };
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
      const before = t.rn;
      t.rn += gained;
      const h = hash(String(ip || 'local')).toString(36);
      if (t.rp.length < 500 && !t.rp.includes(h)) t.rp.push(h);
      this._passed(t, before, t.rn, now);
      t.seat = 0;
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
      score: me ? me.taps : Math.round(this._taps(t)),
      rank: me ? me.rank : 0,
      award: me ? me.award : '',
      lock: me ? me.lock : '', people: me ? me.people : 0,
      /* what this address has left today — the page can say "slow down" */
      left: Math.max(0, IP_PER_DAY - r.dayN),
      limited: counted < asked,
      state: st,                       // for the site, which would ask for it next (src/tapgate.mjs); not sent to the page
    };
  }

  /* This batch took it past somebody: the moment worth telling both sides. Not
     about a handful of taps, nor twice in ten minutes for one pair. */
  _passed(t, before, after, now) {
    let o = null, os = 0;
    for (const x of Object.values(this.tokens)) {
      if (x === t) continue;
      const s = this._taps(x);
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
      taps: Math.round(this._taps(t)),
      tapsTotal: t.total,
      today: Math.round(this._taps(t)), people: on ? (t.rp || []).length : 0,
      top: on ? Object.entries(t.who || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, n]) => ({ name: nameOf(p), n: Math.round(n) })) : [],
      goldSince: t.goldSince, adSince: t.adSince, lock: this._lock(t.key, now), ...(this._quiet(t, now) ? { quiet: true } : {}),
    };
  }

  /* Ranked, with awards. Computing awards is also where flips are noticed:
     the previous holders are kept, compared, and a change becomes an event.
     Calling state() is therefore not free of side effects, on purpose — the
     arena is the one place that knows a slot changed hands. */
  state(now = Date.now()) {
    /* Nobody tapped it for a day: it leaves the board (the operator sets the
       hours in the console). A group's own token keeps its seat, unseen, so the
       bot's link still opens on it. */
    const idle = (this.cfg && this.cfg.idleHours > 0 ? this.cfg.idleHours : 24) * 36e5;
    this._round(now);
    const crown = this.crown && this.tokens[this.crown.key] && !this._lock(this.crown.key, now) ? this.crown.key : '';
    for (const [k, t] of Object.entries(this.tokens)) {
      if (k === crown || this.sup.bot[k] || now - Math.max(t.lastTap || 0, t.added || 0) <= idle) continue;
      delete this.tokens[k];
      this.events.push({ at: now, kind: 'expired', key: k, sym: t.sym, taps: 0 });
    }
    const rows = Object.values(this.tokens).map(t => this._row(t, now));
    rows.sort((a, b) => (a.quiet ? 1 : 0) - (b.quiet ? 1 : 0) || b.taps - a.taps || b.lastTap - a.lastTap || a.added - b.added);

    /* A prize starts once a round, when the taps and the people are there, and
       lasts PRIZE_MS. While more tokens hold one than there are slots, the most
       tapped wear them; the others' time runs all the same. */
    const wasGold = this.held.gold || [], wasAd = this.held.ad || [];
    const old = this.free !== null && this.free === this.round;           // a round begun under the old rules
    const holds = (r, u, w, min, people, was) => {
      const t = this.tokens[r.key];
      if (old && was.includes(r.key)) return true;
      if (r.lock) return false;
      if (t[u] > now) return true;
      return t[w] !== this.round && r.taps >= min && (r.people >= people);
    };
    const start = (k, u, w) => { const t = this.tokens[k]; if (!(t[u] > now) && !this._lock(k, now)) { t[u] = now + PRIZE_MS; t[w] = this.round; } };
    const gold = rows.filter(r => holds(r, 'gU', 'gR', GOLD_MIN, GOLD_PEOPLE, wasGold)).slice(0, GOLD_SLOTS).map(r => r.key);
    /* the crown has the first of the rail slots until its round is over */
    const ad = [...(crown && !gold.includes(crown) ? [crown] : []),
      ...rows.filter(r => r.key !== crown && !gold.includes(r.key) && holds(r, 'aU', 'aR', AD_MIN, AD_PEOPLE, wasAd)).map(r => r.key)].slice(0, AD_SLOTS);
    for (const k of gold) if (!(old && wasGold.includes(k))) start(k, 'gU', 'gR');
    for (const k of ad) if (k !== crown && !(old && wasAd.includes(k))) start(k, 'aU', 'aR');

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
      const t = this.tokens[r.key];
      if (r.award === 'gold') r.until = t.gU > now ? t.gU : roundEnds(now);
      else if (r.award === 'ad') r.until = !r.crown && t.aU > now ? t.aU : roundEnds(now);
      /* had its hours this round: what is for sale is the way to more */
      if (t.gR === this.round && !(t.gU > now)) r.used = 'gold';
      else if (t.aR === this.round && !(t.aU > now) && r.award !== 'gold') r.used = 'ad';
    }
    const tappers = Object.entries(this.players).filter(([, p]) => p.r === this.round && p.rn > 0).sort((a, b) => b[1].rn - a[1].rn).slice(0, 5)
      .map(([p, x]) => ({ name: nameOf(p), n: Math.round(x.rn), level: levelOf(x.n), streak: x.s }));
    return {
      tokens: rows,
      gold: gold.map(k => rows.find(r => r.key === k)),
      ad: ad.map(k => rows.find(r => r.key === k)),
      events: this.events.slice(-12).reverse(),
      updatedAt: this.updatedAt,
      n: rows.filter(r => !r.quiet).length,
      round: { ends: roundEnds(now), crown: this.crown, last: this.last, tappers, min: CROWN_TAPS, people: CROWN_PEOPLE, members: this.minMembers(), hours: PRIZE_MS / 36e5, ...(old ? { old: true } : {}) },
    };
  }

  _event(at, kind, key, fromKey, more = {}) {
    const t = this.tokens[key], f = fromKey ? this.tokens[fromKey] : null;
    if (!t) return;
    this.events.push({
      at, kind, key, sym: symOf(t.sym),
      taps: Math.round(this._taps(t)),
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
    this._round(now); this._seat(t); t.rn = 0; t.gU = t.aU = 0;
    return { ok: true };
  }
  config(c = {}) {
    const h = c.idleHours == null ? null : Math.round(Number(c.idleHours)), m = c.minMembers == null ? null : Math.round(Number(c.minMembers));
    if (h !== null && !(h >= 1 && h <= 720)) return { ok: false, error: 'hours must be 1–720' };
    if (m !== null && !(m >= 0 && m <= 100000)) return { ok: false, error: 'members must be 0–100,000' };
    if (h === null && m === null) return { ok: false, error: 'nothing to change' };
    this.cfg = { ...this.cfg, ...(h !== null ? { idleHours: h } : {}), ...(m !== null ? { minMembers: m } : {}) };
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
  if (op === 'grant') {
    const r = arena.grant(body.tok, body.n, now);
    if (r.ok && body.bot) arena.home({ keys: [[r.key, body.members]] }, now);
    if (r.ok && body.paid) arena.sup.paid[r.key] = now + PAID_MS;
    return r;
  }
  if (op === 'config') return arena.config(body.cfg);
  if (op === 'cfg') return { ok: true, cfg: arena.cfg };
  return arena.state(now);
}
export function memoryArena() {
  const arena = new Arena();
  return async (op, body = {}) => arenaOp(arena, op, body);
}
