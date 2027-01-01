/* ==========================================================================
   pumpbubble.fun — what the bot tells its groups about Tap wars and offers

   The words only; `postsTick()` in tgbot.mjs sends them. Three things:

   - **the daily post's line** about the tap round, under Buy wars;
   - **a reminder** for a group that gets no daily post, one every three days
     at most, taking turns: Tap wars, a boost, Tap wars, an ad. A group with no
     captcha hears about that first, once a month at most (captcha.mjs);
   - **an alert** when something happened to the group's own token: it was
     passed, or it won. One a day at most, and "you were passed" only to a
     group whose members are playing.

   A bot that groups report as spam is restricted by Telegram, and then the buy
   alerts stop in all of them at once. That is why the numbers above are small,
   why every reminder says how to switch it off, and why nothing is sent until
   the operator has seen it and turned it on in the console.
   ========================================================================== */

import { offensive } from './decent.mjs';
import { CAP_TEXT } from './captcha.mjs';
import { TIERS, AD_TIERS } from './boosts.mjs';
import { ROUND_HOUR, CROWN_TAPS, CROWN_PEOPLE, GOLD_MIN, PRIZE_MS } from './taps.mjs';

export const POSTS_KEY = 'tg:posts';
export const REMIND_DAYS = 3;
export const ALERT_GAP_MS = 20 * 36e5;
export const PLAYING = 2;                // people tapping this round before "you were passed" is worth a message
export const ROTA = ['taps', 'boost', 'taps', 'ad'];

const clean = (s, max = 12) => String(s == null ? '' : s).replace(/[<>&"'`\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, max);
const n0 = v => Math.round(+v || 0).toLocaleString('en-US');
const people = n => n0(n) + (n === 1 ? ' person' : ' people');
const taps = n => n0(n) + (Math.round(n) === 1 ? ' tap' : ' taps');
export const said = s => { const c = clean(String(s || '').replace(/^\$+/, '')); return c && !offensive(c) ? '$' + c : ''; };     // a name we would not print is not printed
const OFF = '\n\n<i>One post every few days at most. Admins can turn these off in /settings.</i>';
const HOURS = PRIZE_MS / 36e5;
const PRIZE = `The most taps by ${ROUND_HOUR}:00 UTC tomorrow wins a free ad slot for a day`;

const rowOf = (st, key) => ((st && st.tokens) || []).find(r => r.key === key) || null;
const above = (st, r) => (r && r.rank > 1 ? st.tokens.find(x => x.rank === r.rank - 1) : null);

/* one line for the daily post */
export function tapLine(st, key) {
  if (!st || !st.tokens) return '';
  const r = rowOf(st, key), c = st.round && st.round.crown;
  if (c && c.key === key) return `👑 <b>Tap wars:</b> you won the round with ${taps(c.taps)}, and the free ad slot until tomorrow.`;
  const up = above(st, r), won = c && said(c.sym) ? ` ${said(c.sym)} won the last round.` : '';
  const at = r && r.taps > 0 ? ` ${taps(r.taps)}, #${r.rank}${up && said(up.sym) && up.taps > r.taps ? `, ${n0(up.taps - r.taps)} behind ${said(up.sym)}` : ''}.` : '';
  return `👆 <b>Tap wars:</b>${at}${won} ${PRIZE}.`;
}

/* a reminder. '' when the token's own name is one we do not print */
export function remindText(kind, sym, st = null, key = '') {
  const S = said(sym);
  if (!S) return '';
  if (kind === 'captcha') return CAP_TEXT + OFF;
  if (kind === 'boost') return `⚡ <b>Make ${S} gold on the map</b>\n\nA boost turns ${S}'s bubble gold and bigger on pumpbubble.fun for ${TIERS.spark.hours} hours, from $${TIERS.spark.usd}. While it lasts, every tap for ${S} in Tap wars counts double.` + OFF;
  if (kind === 'ad') return `📣 <b>Put ${S} at the top of the map</b>\n\nA map ad shows ${S} to every visitor of pumpbubble.fun for ${AD_TIERS.rail.hours} hours. $${AD_TIERS.rail.usd}, paid in SOL, set up inside the bot.\n\nOr win a slot free: tap for ${S} in Tap wars.` + OFF;
  const r = rowOf(st, key), up = above(st, r);
  const now = r && r.taps > 0 ? `\n${S} has <b>${taps(r.taps)}</b> and is #${r.rank}${up && said(up.sym) && up.taps > r.taps ? `, ${n0(up.taps - r.taps)} behind ${said(up.sym)}` : ''}.\n` : '';
  return `👆 <b>A new Tap wars round is on</b>\n${now}\nTap for ${S}, it's free. ${PRIZE}: it takes ${CROWN_TAPS} taps from ${CROWN_PEOPLE} people or more.`
    + (r && r.lock === 'small' && st.round ? `\n\n🔒 A group needs ${n0(st.round.members)} members for its coin to win.` : '\n\nOnly coins whose group runs this bot can win.') + OFF;
}

/* something that happened to this group's token */
export function alertText(e, key, st) {
  const S = said(e.kind === 'pass' ? e.from : e.sym);
  if (!S) return '';
  if (e.kind === 'pass') { const X = said(e.sym); return e.fromKey === key && X ? `👀 <b>${X} just passed ${S}</b> in Tap wars: ${n0(e.taps)} to ${taps(e.than)}.\n\nTap to take the place back.` : ''; }
  if (e.key !== key) return '';
  const r = rowOf(st, key), c = st && st.round && st.round.crown;
  if (e.kind === 'crown') return `👑 <b>${S} won the tap round</b>${c && c.key === key ? ` with ${taps(c.taps)} from ${people(c.people)}` : ''}.\n\nIt has a free ad slot on the map until ${ROUND_HOUR}:00 UTC tomorrow.`;
  if (e.kind === 'gold' && r && r.award === 'gold') return `🏅 <b>${S} is golden on the map</b>: your taps took it past ${n0(GOLD_MIN)}.\n\nThat is ${HOURS} hours of gold, once a round. A boost keeps it gold for longer, from $${TIERS.spark.usd}.`;
  if (e.kind === 'ad' && r && r.award === 'ad') return `🎟 <b>${S} won a free ad slot</b> on the map with ${taps(r.taps)}.\n\nIt has the slot for ${HOURS} hours, unless a coin with more taps takes it. At ${n0(GOLD_MIN)} taps it turns gold.`;
  return '';
}

/* Which groups hear about which event: the token's own, once a day each, a win
   before a loss. `groups` [{ id, key, news }], `last` { id: { a } }. */
export function planAlerts(events, st, groups, last, now) {
  const rank = { crown: 0, gold: 1, ad: 2, pass: 3 }, out = new Map();
  for (const e of [...events].sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || b.at - a.at)) {
    if (!(e.kind in rank)) continue;
    const key = e.kind === 'pass' ? e.fromKey : e.key, r = rowOf(st, key);
    if (e.kind === 'pass') {
      const by = rowOf(st, e.key);
      if (!r || (r.people || 0) < PLAYING || !by || by.taps <= r.taps) continue;          // not playing, or already back in front
    }
    const text = alertText(e, key, st);
    if (!text) continue;
    for (const g of groups) {
      if (g.key !== key || g.news === false || out.has(g.id) || now - (((last || {})[g.id] || {}).a || 0) < ALERT_GAP_MS) continue;
      out.set(g.id, { id: g.id, key, kind: e.kind, sym: g.sym, text });
    }
  }
  return [...out.values()];
}

/* the post a member can put on X after a win */
export function tapTweet(sym, key, origin, won = '') {
  const c = clean(String(sym || '').replace(/^\$+/, '')), tag = /^[A-Za-z][A-Za-z0-9]{0,9}$/.test(c) ? '$' + c : c;
  return 'https://x.com/intent/post?text=' + encodeURIComponent(won ? `${tag} ${won} in Tap wars on @pumpbubblefun. Keep it there:` : `Tap for ${tag} in Tap wars on @pumpbubblefun, it's free:`)
    + '&url=' + encodeURIComponent(origin + '/?source=taps&pin=' + key);
}
