/* Telegram updates by polling, not by webhook (2026-12-20).

   The account hit the free plan's 100,000 Worker requests a day and every
   route answered Cloudflare error 1027. A webhook is one Worker invocation per
   update, and a bot that is an admin in a group receives *every* message in
   it, so a chatty group spends the site's budget on lines the bot ignores.

   Polled from a Durable Object instead (`TgPollDO` in worker/index.js), one
   getUpdates takes up to a hundred updates in one object request, whatever the
   groups say. That spends the objects' own allowance, not the Worker's: every
   2.5 s while updates are arriving and every 6 s after two quiet minutes —
   14,400 to 34,560 requests a day however busy the groups are. A command or a
   join waits at most one interval.

   Telegram forgets an update once getUpdates is asked with a later offset, so
   the offset held in memory is enough; it is saved now and then only so a
   restarted object does not process the last batch twice.

   `TG_UPDATES = "poll"` (wrangler.toml) turns it on and deletes the webhook;
   anything else keeps the webhook. Never both: getUpdates refuses while a
   webhook is set (409). */

export const BUSY_MS = 2500;
export const IDLE_MS = 6000;
export const QUIET_MS = 120_000;
export const UPDATES = ['message', 'my_chat_member', 'chat_member', 'callback_query'];

export const tgPolling = env => String((env && env.TG_UPDATES) || '').toLowerCase() === 'poll';

/* One read: getUpdates from `offset`, each update to `onUpdate` in order (a
   failure is logged and skipped — Telegram would otherwise hand it back on
   every poll, which is a loop, not a fix). Returns the next offset. */
export async function pollUpdates({ call, offset = 0, onUpdate, limit = 100, log = () => {} }) {
  const list = await call('getUpdates', { offset, limit, timeout: 0, allowed_updates: UPDATES });
  let next = offset, handled = 0, failed = 0;
  for (const u of Array.isArray(list) ? list : []) {
    const id = u && Number(u.update_id);
    if (!Number.isFinite(id)) continue;
    if (id < offset) continue;
    next = Math.max(next, id + 1);
    try { await onUpdate(u); handled++; }
    catch (e) { failed++; log({ ev: 'tg-poll-update-error', id, error: String(e && e.message || e).slice(0, 200) }); }
  }
  return { next, handled, failed, got: Array.isArray(list) ? list.length : 0 };
}

export const nextDelay = (now, movedAt) => (now - movedAt < QUIET_MS ? BUSY_MS : IDLE_MS);
