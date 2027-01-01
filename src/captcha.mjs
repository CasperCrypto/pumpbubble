/* ==========================================================================
   pumpbubble.fun — when the join captcha is on, and what a group is told

   Asked for on 2027-01-01: admins do not turn the captcha on, maybe because
   they do not know it is there, and its private chat is the only way a group's
   new members reach the DM list. So it is on from the first /setup, and turned
   off with one tap.

   What keeps a default from costing us the group:
   - nobody is removed by it (guard.mjs, `keep`): they read, and write once
     they verify;
   - it stays off where another bot already guards the door, seen among the
     admins (`otherGuard`) or by what it does (another bot mutes a newcomer),
     because two captchas lock people out of both;
   - it says so in the group, with the button to turn it off, and that people
     who verify also get our news;
   - a group that was running before is offered it and never switched: muting
     new members in somebody else's group unasked is how a bot gets removed,
     and the buy alerts leave with it;
   - a group whose admin turned it off is not asked again.

   `guard.auto`: 1 = on by default, 'wait' = will be once the bot has the
   rights, absent = an admin decided. `guard.asked`: an admin pressed the button
   and only the rights were missing. `guard.aside`: the other bot's name.
   ========================================================================== */

/* the bots token groups use at the door: Rose, Safeguard, Group Help, Shieldy, Combot, Join Captcha… */
const GUARDS = /rose|safeguard|guard|shield|captcha|combot|group_?help|portal|verif|anti_?(spam|bot)|security|protect|bouncer/i;

export function otherGuard(admins, botId) {
  const u = (Array.isArray(admins) ? admins : []).filter(a => a && a.user && a.user.is_bot && a.user.id !== botId && a.can_restrict_members !== false)
    .map(a => String(a.user.username || '')).find(n => /^\w{4,32}$/.test(n) && GUARDS.test(n));
  return u || '';
}

/* private | in group | waits (for rights) | other (another bot) | no (an admin turned it off) | off (never decided) */
export function capState(gd) {
  if (!gd) return 'off';
  if (gd.captcha) return gd.dm ? 'private' : 'in group';
  return gd.aside ? 'other' : gd.auto === 'wait' ? 'waits' : gd.captcha === false ? 'no' : 'off';
}
/* who an offer may go to */
export const capOpen = gd => capState(gd) === 'off' || capState(gd) === 'waits';

/* `auto`: by default, not by an admin. Used for the first time it verifies in
   private chat and removes nobody; a group that had it before keeps its way. */
export function switchOn(gd, auto = false) {
  const { aside, asked, auto: was, ...g } = gd || {};
  return { ttl: 5, ...g, captcha: true, dm: g.dm === undefined ? true : g.dm, ...(g.captcha === undefined && g.kick === undefined ? { kick: false } : {}), ...(auto ? { auto: 1 } : {}) };
}
export function switchOff(gd) { const { aside, asked, auto, ...g } = gd || {}; return { ttl: 5, ...g, captcha: false }; }
/* off because of another bot; turned on later it is still the gentle one */
export const stoodAside = (gd, who) => ({ ...switchOff(gd), ...(!(gd && gd.captcha !== undefined) && !(gd && gd.kick !== undefined) ? { kick: false } : {}), aside: who || 'another bot' });
/* an admin wants it and the rights are missing: on the moment they are there */
export function askedFor(gd) { const { aside, ...g } = gd || {}; return { ttl: 5, ...g, auto: 'wait', asked: 1 }; }
export const at = who => (/^\w{4,32}$/.test(String(who || '')) ? '@' + who : 'another bot');
/* nobody is removed: only where the check is in private chat, whose one link serves everybody */
export const keeps = gd => !!(gd && gd.dm && gd.kick === false);

export const CAP_ON = { text: '🛡 Turn on captcha', callback_data: 'cfg:gset:1' };
export const CAP_OFF = { text: 'Turn captcha off', callback_data: 'cfg:gset:0' };
/* the button just pressed becomes the other one, wherever it stands */
export const flipped = (kb, on) => (Array.isArray(kb) ? kb : []).map(row => row.map(b => (/^cfg:gset:/.test(b.callback_data || '') ? { ...(on ? CAP_OFF : CAP_ON) } : b)));

export const SAY = {
  on: '🛡 <b>Captcha is on.</b> New members verify in a private chat with me before they can write. Nobody gets removed. People who verify also get pumpbubble news, which they can turn off.',
  wait: '🛡 <b>Want spam bots kept out?</b> Make me an admin with <b>Ban users</b> and <b>Delete messages</b>, and my captcha turns on by itself.',
  aside: who => `🛡 I see ${at(who)} here, so my captcha stays off. One is enough.`,
  stepped: who => `🛡 ${at(who).replace(/^a/, 'A')} already checks new members here, so I turned my captcha off.`,
  offer: '🛡 <b>No captcha yet.</b> With mine, new members verify in a private chat with me before they can write.',
};

/* the offer to a group that runs without it: a reminder's words and the
   console's ready message (composer.mjs). Its button is `captcha:on` there. */
export const CAP_URL = 'captcha:on';
export const CAP_TEXT = '🛡 <b>Keep spam bots out</b>\n\nOne tap from an admin turns on our free captcha. New members verify in a private chat with me before they can write. Nobody gets removed. People who verify also get pumpbubble news, which they can turn off.\n\nRose or Safeguard already does this here? Keep it, one is enough.';
