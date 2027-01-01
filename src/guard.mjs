/* ==========================================================================
   pumpbubble.fun — the group guard: join captcha and the welcome message

   Asked for next to the buybot, because Safeguard is the other bot every token
   group runs: *"guard captcha for group like safeguard has, and a welcome
   message that is auto-deleted when another person comes"*. So a group that
   already has @pumpbubblebot for buys does not need a second bot to stop the
   spam that arrives the minute a token trends.

   The captcha is Safeguard's *join captcha*, not its portal: a new member is
   muted on arrival and unmuted by tapping the emoji the message names, out of
   eight. Safeguard's own docs call that mode "not as secure as a portal,
   however it can stop spam", and that is the honest claim here too. The spam
   that floods a trending group is userbots that post on arrival and never
   press anything; a script that does press buttons guesses right one time in
   four with two tries, and every miss costs it a one-minute ban.

   This file is the state of one group, plain and portable like the tap arena:
   the `GroupGuard` Durable Object in worker/index.js is the box it lives in —
   one per group, with an alarm that removes whoever let their captcha expire
   — and server/dev.mjs holds them in memory. **No join touches KV**: the free
   tier's thousand writes a day are already spent elsewhere, and a raid is a
   hundred joins a minute.

   **Two ways to wait** (2027-01-01). The captcha is on by default for a new
   group now, and a default must not cost a community its members, so there
   nobody is removed (`keep`): a newcomer reads, and writes once they verify.
   The mute carries an end date (KEEP_MS), so if the bot is taken out nobody is
   left muted for good. Every ✅ Verify button is the same link, so the newest
   message serves everybody still waiting and the old ones can go. An admin can
   have the strict way instead: N minutes, then out, free to rejoin.

   **Nobody is stored who did not stay.** A pending captcha holds the user id
   only until it is answered or runs out, and then it is gone. There is no list
   of members, verified or otherwise — the rule the buybot was built on
   (CLAUDE.md, "Nobody is messaged who did not ask") applies here unchanged.
   ========================================================================== */

export const CAPTCHA = ['🐸', '🚀', '💎', '🔥', '🐶', '🌕', '👑', '⚡', '🍕', '🎯', '🦊', '🐳', '🍀', '🎲', '🧊', '🌵'];
export const OPTIONS = 8;          // buttons on the captcha, two rows of four
export const TRIES = 2;            // then a one-minute ban; rejoining is allowed
export const TTLS = [2, 5, 10];    // minutes to answer, picked in ⚙️ Settings → Guard
export const DUP_MS = 90_000;      // one join announced twice (service message + chat_member)
export const KICK_S = 60;          // "kick": a ban this short lifts itself
export const KEEP_MS = 7 * 864e5;  // the longest anybody is muted: Telegram lifts it itself
export const KEEP_MAX = 3000;      // people waiting in one group; past it the oldest wait for KEEP_MS
export const ASK_MS = 10 * 60_000; // an old "tap to verify" goes once a newer one is up
export const ASK_MAX = 5;          // and no more than this many stand in the chat, or go out in a minute
export const WAIT_MS = 60_000;     // two wrong taps, with nobody removed: a minute's wait
export const OTHER_MS = 120_000;   // another bot muting a newcomer this soon is another captcha
export const BATCH = 20;           // people let go or removed in one run of the clock: two requests each, of fifty

export class Guard {
  constructor(s = {}) {
    this.chatId = s.chatId || 0;
    this.pending = s.pending && typeof s.pending === 'object' ? s.pending : {};
    this.lastWelcome = s.lastWelcome || 0;
    this.asks = Array.isArray(s.asks) ? s.asks : [];     // [{ m, uid, at }]: the "tap to verify" messages standing in the chat
    this.free = Array.isArray(s.free) ? s.free : [];     // to be unmuted: the captcha was switched off
    this.recent = {};              // memory only: dedupe, never persisted
    this.others = {};              // memory only: newcomers another bot muted
  }
  static from(s) { return new Guard(s || {}); }
  toJSON() {
    return { chatId: this.chatId, pending: this.pending, lastWelcome: this.lastWelcome,
      ...(this.asks.length ? { asks: this.asks } : {}), ...(this.free.length ? { free: this.free } : {}) };
  }

  /* eight emoji and which one is right */
  deal(rnd = Math.random) {
    const pool = CAPTCHA.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return { options: pool.slice(0, OPTIONS), answer: Math.min(OPTIONS - 1, Math.floor(rnd() * OPTIONS)), tries: 0 };
  }

  /* A join. With the captcha on, returns the challenge to post; the correct
     index stays here and never travels in a button. `muted`: Telegram says they
     may not write already. If that was not us, it was an admin or another bot,
     and a captcha of ours would hand them their voice back: `leave`. */
  join(uid, now, { captcha = false, ttlMin = 5, keep = false, muted = false, rnd = Math.random } = {}) {
    uid = String(uid);
    for (const k of Object.keys(this.recent)) if (now - this.recent[k] > DUP_MS) delete this.recent[k];
    for (const k of Object.keys(this.others)) if (now - this.others[k] > OTHER_MS) delete this.others[k];
    const had = this.pending[uid];
    if (this.recent[uid] || (had && !had.keep)) return { dup: true };
    this.recent[uid] = now;
    if (!captcha) return { ok: true, captcha: false };
    if (this.others[uid]) return { ok: true, captcha: false, leave: true, other: true };
    if (muted && !had) return { ok: true, captcha: false, leave: true };
    if (keep) {
      /* the emoji are dealt when they open the private chat: a raid of
         thousands costs a line each here, and most never open it */
      this.pending[uid] = { at: now, until: now + KEEP_MS, keep: 1 };
      const ids = Object.keys(this.pending);
      if (ids.length > KEEP_MAX) for (const k of ids.sort((a, b) => this.pending[a].at - this.pending[b].at).slice(0, ids.length - KEEP_MAX)) delete this.pending[k];
      /* in a raid the message already up serves everyone; Telegram takes
         twenty a minute in a group, and the buys need them */
      return { ok: true, captcha: true, keep: true, until: now + KEEP_MS, post: this.asks.filter(a => now - a.at < 60_000).length < ASK_MAX };
    }
    const { options, answer } = this.deal(rnd);
    const ttl = TTLS.includes(+ttlMin) ? +ttlMin : 5;
    const until = now + ttl * 60_000;
    /* the options stay here too, so a captcha answered in private chat can
       show the same eight the group was told about */
    this.pending[uid] = { at: now, until, answer, options, tries: 0, msg: 0 };
    return { ok: true, captcha: true, options, target: options[answer], until, ttl };
  }

  /* The captcha message's id, so an expiry or a pass can delete it. */
  setMsg(uid, msg) {
    const p = this.pending[String(uid)];
    if (p) p.msg = +msg || 0;
    return { ok: !!p };
  }

  /* "Tap to verify" went up for somebody (`keep`): which ones come down. */
  ask(uid, msg, now) {
    if (!(+msg > 0)) return { drop: [] };
    this.asks.push({ m: +msg, uid: String(uid), at: now });
    const n = this.asks.length, old = (a, i) => i < n - 1 && (now - a.at > ASK_MS || i < n - ASK_MAX);
    const drop = this.asks.filter(old).map(a => a.m);
    this.asks = this.asks.filter((a, i) => !old(a, i));
    return { drop };
  }

  /* their own message goes with them, unless it is the last one up and others
     still need its button; when nobody waits, all of them go */
  clear(uid) {
    const waiting = Object.values(this.pending).some(p => p.keep);
    if (waiting && this.asks.length === 1) return [];
    const gone = a => !waiting || a.uid === String(uid), drop = this.asks.filter(gone).map(a => a.m);
    this.asks = this.asks.filter(a => !gone(a));
    return drop;
  }

  /* Another bot just muted this person. Ours was up too: two captchas. */
  other(uid, now) {
    uid = String(uid);
    const p = this.pending[uid];
    if (!p || now - p.at > OTHER_MS) { this.others[uid] = now; return { ok: false }; }
    delete this.pending[uid];
    return { ok: true, drop: p.keep ? this.clear(uid) : p.msg ? [p.msg] : [] };
  }

  /* The captcha is off: everybody still waiting gets their voice back, `take`
     of them now and the rest by the clock. `skip` is another bot's to judge. */
  open({ skip = '', take = 0 } = {}) {
    const all = Object.entries(this.pending), ids = all.map(([u]) => u).filter(u => u !== String(skip));
    const drop = [...this.asks.map(a => a.m), ...all.map(([, p]) => p.msg || 0)].filter(Boolean);
    this.pending = {}; this.asks = [];
    this.free = [...new Set([...this.free, ...ids.slice(take).map(Number)])].slice(0, KEEP_MAX);
    return { ids: ids.slice(0, take).map(Number), drop, left: this.free.length };
  }
  freed(n = BATCH) { return this.free.splice(0, n); }

  /* The bot could not mute this member (not an admin, or lost the right):
     forget the challenge rather than leave a captcha nobody enforces. */
  drop(uid) {
    const p = this.pending[String(uid)];
    delete this.pending[String(uid)];
    return { ok: !!p, msg: p ? p.msg : 0 };
  }

  /* What the private-chat verification shows: never the answer's index. */
  peek(uid, now) {
    const p = this.pending[String(uid)];
    if (p && p.keep && p.wait > now) return { ok: false, wait: Math.ceil((p.wait - now) / 1000) };
    if (p && p.keep && !p.options) Object.assign(p, this.deal());
    if (!p || now > p.until || !p.options) return { ok: false };
    return { ok: true, options: p.options, target: p.options[p.answer], until: p.until, left: TRIES - p.tries };
  }

  answer(uid, i, now) {
    uid = String(uid);
    const p = this.pending[uid];
    if (!p) return { result: 'none' };
    /* a member removed by the captcha must meet a new one when they come back,
       so the dedupe window goes with them — a rejoin between the 60 s ban and
       the 90 s window was otherwise waved through unmuted */
    if (now > p.until) { delete this.pending[uid]; delete this.recent[uid]; return { result: 'expired', msg: p.msg }; }
    if (p.keep && !p.options) return { result: 'again' };
    if (+i === p.answer) { delete this.pending[uid]; return { result: 'ok', msg: p.msg, ...(p.keep ? { drop: this.clear(uid) } : {}) }; }
    p.tries++;
    if (p.tries >= TRIES && p.keep) { this.pending[uid] = { at: p.at, until: p.until, keep: 1, wait: now + WAIT_MS }; return { result: 'again' }; }
    if (p.tries >= TRIES) { delete this.pending[uid]; delete this.recent[uid]; return { result: 'fail', msg: p.msg }; }
    return { result: 'wrong', left: TRIES - p.tries };
  }

  /* Whose time ran out, forgotten as they are returned: a batch at a time, or
     a raid's hundreds need more requests than one run may make and the rest
     stay muted for good. Of the ones who may stay, Telegram has lifted the mute. */
  expired(now, max = BATCH) {
    const out = [];
    for (const [uid, p] of Object.entries(this.pending)) {
      if (now <= p.until || (!p.keep && out.length >= max)) continue;
      if (!p.keep) out.push({ uid: +uid, msg: p.msg });
      delete this.pending[uid]; delete this.recent[uid];
    }
    return out;
  }

  nextDue() {
    if (this.free.length) return 1;                     // at once
    let due = 0;
    for (const p of Object.values(this.pending)) if (!due || p.until < due) due = p.until;
    return due;
  }

  /* The newest welcome replaces the last one: returns the id to delete. */
  welcome(msg) {
    const prev = this.lastWelcome;
    this.lastWelcome = +msg || 0;
    return { prev: prev && prev !== this.lastWelcome ? prev : 0 };
  }
}

/* One entry point for both boxes (the Durable Object and dev's memory). */
export function runGuard(g, op, b = {}, now = Date.now()) {
  if (b.chatId) g.chatId = b.chatId;
  switch (op) {
    case 'join': return g.join(b.uid, now, { captcha: !!b.captcha, ttlMin: b.ttlMin, keep: !!b.keep, muted: !!b.muted });
    case 'ask': return g.ask(b.uid, b.msg, now);
    case 'other': return g.other(b.uid, now);
    case 'open': return g.open({ skip: b.skip, take: +b.take || 0 });
    case 'msg': return g.setMsg(b.uid, b.msg);
    case 'drop': return g.drop(b.uid);
    case 'answer': return g.answer(b.uid, b.i, now);
    case 'peek': return g.peek(b.uid, now);
    case 'welcome': return g.welcome(b.msg);
    case 'expired': return { list: g.expired(now) };
    default: return { ok: false, error: 'unknown op' };
  }
}

/* Dev and tests: groups in memory. Nothing expires on its own here — there is
   no alarm — which is fine for a laptop. */
export function memoryGuard() {
  const groups = new Map();
  return async (chatId, op, body = {}) => {
    let g = groups.get(chatId);
    if (!g) { g = new Guard({ chatId }); groups.set(chatId, g); }
    return runGuard(g, op, { ...body, chatId }, Date.now());
  };
}
