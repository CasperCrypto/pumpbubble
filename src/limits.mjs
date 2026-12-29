/* ==========================================================================
   Which groups the bot works for.

   Anybody can add the bot to a group, and every coin a group follows is read
   all day long out of one free allowance shared by every group. A group of four
   people somebody made for a coin that is not theirs costs the same as a real
   one. So the operator can, from the console:

   - pause a group: the bot stays, posts nothing, and its coin is not read any
     more unless another group follows it. `g.off = 'op'`.
   - take the bot out of a group, and block it: the group, and whoever added the
     bot there, cannot bring it back.
   - set the smallest group that gets buy alerts. A group under it is paused by
     itself (`g.off = 'small'`), told why once, and comes back by itself.

   What a new group is owed: three days to grow before its size counts, or no
   project could start with us. And a coin somebody paid us for this week is
   never paused for being small.

   Only the rules and the words live here; tgbot.mjs does the doing.
   ========================================================================== */

export const LIMITS_KEY = 'tg:limits';
export const GRACE_MS = 3 * 864e5;
export const LIMIT_BATCH = 6;              // groups paused or brought back in one run
const BLOCKS = 500;

/* Telegram's own accounts: "a group's anonymous admin" and the service one. They
   stand for thousands of people, so blocking one would block them all. */
const SHARED = new Set([1087968824, 777000, 136817688]);

const int = v => { const n = Math.trunc(+v); return Number.isFinite(n) ? n : 0; };
const word = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f<>\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);

export function cleanLimits(v) {
  const x = v && typeof v === 'object' ? v : {};
  const min = int(x.min);
  return {
    min: min > 0 ? Math.min(min, 1e6) : 0, at: int(x.at),
    groups: (Array.isArray(x.groups) ? x.groups : []).filter(g => g && int(g.id) < 0).map(g => ({ id: int(g.id), title: word(g.title, 80), at: int(g.at) })).slice(0, BLOCKS),
    users: (Array.isArray(x.users) ? x.users : []).filter(u => u && int(u.id) > 0 && !SHARED.has(int(u.id))).map(u => ({ id: int(u.id), name: word(u.name, 48), user: word(u.user, 32), at: int(u.at) })).slice(0, BLOCKS),
  };
}

export const blockedGroup = (l, id) => l.groups.some(g => g.id === int(id));
export const blockedUser = (l, id) => l.users.some(u => u.id === int(id));

/* the same list with a group, and the person who added the bot to it, on it */
export function withBlock(l, { id, title = '', by = null }, now = Date.now()) {
  return cleanLimits({ ...l,
    groups: [{ id, title, at: now }, ...l.groups.filter(g => g.id !== int(id))],
    users: by && by.id ? [{ id: by.id, name: by.name, user: by.user, at: now }, ...l.users.filter(u => u.id !== int(by.id))] : l.users });
}
export const withoutBlock = (l, id) => cleanLimits({ ...l, groups: l.groups.filter(g => g.id !== int(id)), users: l.users.filter(u => u.id !== int(id)) });

/* What a group's size asks for: 'pause', 'back' or nothing. A size not read is
   nobody's fault and changes nothing, and what the operator paused by hand is
   the operator's to bring back — as what the operator brought back by hand
   (`keep`) is not paused again for being small. */
export function sizeStep(g, members, { min = 0, now = Date.now(), paid = false } = {}) {
  if (!g || g.off === 'op' || (g.keep && !g.off) || members === null || members === undefined || !Number.isFinite(+members)) return '';
  const small = min > 0 && +members < min && !paid && !g.keep;
  if (g.off === 'small') return small ? '' : 'back';
  return small && now - (int(g.first) || int(g.at)) > GRACE_MS ? 'pause' : '';
}

const n0 = v => int(v).toLocaleString('en-US');
export const smallText = (members, min) => `⏸ <b>Buy alerts are paused here.</b> They need a group of ${n0(min)} members or more, and this one has ${n0(members)}.\n\n`
  + 'Invite a few more and they come back by themselves within a day. An admin can also paste the coin\u2019s address to check right away.\n\n'
  + 'A coin with a boost or an ad is never paused.';
export const backText = '▶️ <b>Buy alerts are back on.</b>';
export const pausedText = community => `⏸ <b>Buy alerts are paused for this group.</b> Questions: <a href="${community}">our Telegram group</a>.`;
export const growText = min => `\n👥 Buy alerts need a group of ${n0(min)} members or more. Yours has 3 days to get there.`;
