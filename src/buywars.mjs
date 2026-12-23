/* ==========================================================================
   pumpbubble.fun — Buy wars

   Once a day every Solana coin whose community runs the bot is ranked against
   the others, and each group is told where it stands: its place, who is just
   ahead, by how much. No other buy bot can do it, because it takes many groups
   on one bot — and it is a reason to come back tomorrow, with a Boost button
   under it.

   **What is counted is people, not trades.** A bot trading with itself makes a
   thousand buys: on the day this was written one coin had 236 buys and one net
   buyer. Jupiter publishes, per coin and over the last 24 hours, how many
   wallets bought more than they sold (`numNetBuyers`), and that is the score.
   It counts every trade on chain, where our own alerts are what one free plan
   had time to read. A coin it gives no figure for is not ranked, never "0".

   The words and the ranking are here, with no Telegram in them; the posting is
   `warsTick()` in tgbot.mjs.
   ========================================================================== */

import { jupByMint } from './jupfeed.mjs';
import { offensive } from './decent.mjs';

export const WARS_KEY = 'tg:wars';
export const WAR_HOUR = 18;              // UTC: evening in Europe, midday in America
export const WAR_UNTIL = 23;             // a count that could not be read by then is skipped, not posted at midnight
export const WAR_COINS = 5;              // fewer than this is not a contest
export const WAR_BUYERS = 3;             // and a coin with fewer buyers than this is not in it
export const WAR_KEEP = 200;

const clean = (s, max) => String(s == null ? '' : s).replace(/[<>&"'`\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, max);
const has = v => v != null && Number.isFinite(+v);
const n0 = v => Math.round(+v).toLocaleString('en-US');
export const warDay = now => new Date(now).toISOString().slice(0, 10);
export const dayBefore = day => new Date(Date.parse(day + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
export const warDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/* coins [{ mint, sym }] and Jupiter's rows by mint → the ranking. */
export function rankWars(coins, by, { hidden = new Set() } = {}) {
  const seen = new Set(), rows = [];
  for (const c of coins || []) {
    const t = c && by.get(c.mint), s = t && t.stats24h;
    if (!s || seen.has(c.mint) || hidden.has(c.mint)) continue;
    seen.add(c.mint);
    const sym = clean(String(t.symbol || c.sym || '').replace(/^\$+/, ''), 12);
    if (!sym || offensive(sym) || !has(s.numNetBuyers) || +s.numNetBuyers < WAR_BUYERS) continue;
    rows.push({ mint: c.mint, sym, name: offensive(t.name) ? '' : clean(t.name, 40), img: /^https:\/\/[^\s"'<>]{4,400}$/.test(t.icon || '') ? t.icon : '',
      buyers: Math.round(+s.numNetBuyers), buys: has(s.numBuys) ? Math.round(+s.numBuys) : null, vol: has(s.buyVolume) ? Math.round(+s.buyVolume) : null,
      pc: has(s.priceChange) ? +(+s.priceChange).toFixed(2) : null });
  }
  rows.sort((a, b) => b.buyers - a.buyers || (b.vol || 0) - (a.vol || 0) || (a.mint < b.mint ? -1 : 1));
  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}

/* Read the ranking now. Throws when it could not be read whole: a ranking with
   a third of the coins missing would tell a group a place it does not hold. */
export async function countWars(store, { http, gap } = {}) {
  const [coins, hide] = await Promise.all([store.get('tg:mints'), store.get('hidden').catch(() => null)]);
  const list = (coins || []).filter(c => c && c.mint);
  if (!list.length) return [];
  const by = await jupByMint(list.map(c => c.mint), { http, gap });
  if (by.failed || !by.size) throw new Error('Jupiter did not answer');
  return rankWars(list, by, { hidden: new Set((hide || []).map(h => h.key)) });
}

/* Today's count joined to yesterday's: places moved, and days won in a row. */
export function nextWar(prev, rows, now = Date.now()) {
  const day = warDay(now), last = prev && prev.day === dayBefore(day) && prev.rows && prev.rows.length ? prev : null;
  const was = new Map((last ? last.rows : []).map(r => [r.mint, r.rank]));
  return { day, at: now, rows: rows.slice(0, WAR_KEEP).map(r => (was.has(r.mint) ? { ...r, was: was.get(r.mint) } : r)),
    streak: !rows.length ? 0 : last && last.rows[0].mint === rows[0].mint ? (last.streak || 1) + 1 : 1 };
}

const moved = r => (!r.was || r.was === r.rank ? '' : r.was > r.rank ? ' ▲' + (r.was - r.rank) : ' ▼' + (r.rank - r.was));
const line = (r, me) => `${r.rank}. ${me ? '<b>$' + r.sym + ' · ' + n0(r.buyers) + '</b> ◀' : '$' + r.sym + ' · ' + n0(r.buyers)}`;

/* What one group reads. `mint` empty or not ranked: the table alone. A symbol
   was stripped of markup by rankWars, so nothing here needs escaping. */
export function warText(war, mint = '', { live = false, note = '', extra = '' } = {}) {
  const rows = war.rows || [], i = rows.findIndex(r => r.mint === mint), me = rows[i], L = [];
  L.push(`⚔️ <b>BUY WARS</b> · ${live ? 'right now' : warDate(war.day)}`, '');
  if (me) {
    const next = i ? rows[i - 1] : rows[1], gap = next ? Math.abs(next.buyers - me.buyers) : 0;
    L.push(i ? `<b>$${me.sym} is #${me.rank} of ${rows.length}</b>${moved(me)}`
      : `🏆 <b>$${me.sym} ${live ? 'is #1 of ' + rows.length : 'wins the day'}</b>${!live && war.streak > 1 ? ' — ' + war.streak + ' days in a row' : ''}`);
    L.push(`${n0(me.buyers)} buyers in 24 hours${!next ? '' : gap ? ` — ${n0(gap)} ${i ? 'behind' : 'ahead of'} $${next.sym}` : ` — level with $${next.sym}`}`, '');
  }
  const show = new Set([0, 1, 2, ...(me ? [i - 1, i, i + 1] : [3, 4])]);
  let last = -1;
  rows.forEach((r, k) => { if (!show.has(k)) return; if (last >= 0 && k > last + 1) L.push('…'); L.push(line(r, k === i)); last = k; });
  if (extra) L.push('', extra);
  L.push('', '<i>Buyers: wallets that bought more than they sold.' + (note ? ' ' + note : '') + '</i>');
  return L.join('\n');
}

/* The post a member can put on X in one tap; the link unfurls as the podium. */
export function warTweet(war, mint, origin) {
  const r = (war.rows || []).find(x => x.mint === mint);
  if (!r) return '';
  const tag = /^[A-Za-z][A-Za-z0-9]{0,9}$/.test(r.sym) ? '$' + r.sym : r.sym;
  const text = r.rank === 1 ? `🏆 ${tag} wins today's Buy wars on @pumpbubblefun: ${n0(r.buyers)} buyers in 24 hours, #1 of ${war.rows.length} communities`
    : `⚔️ ${tag} is #${r.rank} of ${war.rows.length} in today's Buy wars on @pumpbubblefun: ${n0(r.buyers)} buyers in 24 hours`;
  return 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(origin + '/wars?d=' + war.day);
}
