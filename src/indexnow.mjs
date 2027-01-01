/* ==========================================================================
   pumpbubble.fun — telling search engines a page changed (indexnow.org)

   Bing, and through it ChatGPT's search, Yandex, Seznam and Naver accept a list
   of changed addresses from a site that can prove it is the site: a key file at
   its root, which is public on purpose. Google does not take part; it reads
   the sitemap. Once a day: every page on a Monday and the first time, the pages
   whose numbers move each day on the others. One KV write a day.
   ========================================================================== */
import { tfetch } from './tfetch.mjs';
import { ORIGIN, PAGES, WHY } from './pages.mjs';

export const INDEXNOW_KEY = '3b5dcaa7e45cab16e4c238f457746b12', INDEXNOW_HOUR = 7;
export const daily = () => ['/', '/data', ...PAGES.map(p => p.path), ...Object.keys(WHY).filter(s => s !== 'bitcoin').map(s => '/why/' + s)];

/* `all()` gives every address on the sitemap; asked only when it is needed */
export async function indexNowTick({ get, put, all, now = Date.now(), fetcher }) {
  const at = new Date(now), today = at.toISOString().slice(0, 10);
  if (at.getUTCHours() < INDEXNOW_HOUR) return { ok: true, skipped: 'early' };
  const was = (await get('indexnow')) || null;
  if (was && (was.day === today || now - (was.tried || 0) < 3 * 36e5)) return { ok: true, skipped: 'done' };
  const full = !was || !was.day || at.getUTCDay() === 1;
  const paths = full ? await all().catch(daily) : daily();
  let status = 0, error = '';
  try {
    const r = await tfetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(ORIGIN).host, key: INDEXNOW_KEY, keyLocation: `${ORIGIN}/${INDEXNOW_KEY}.txt`, urlList: paths.map(p => ORIGIN + p) }) }, 9000, fetcher);
    status = r.status;
  } catch (e) { error = String((e && e.message) || e).slice(0, 100); }
  const ok = status === 200 || status === 202;
  /* a refusal waits three hours and keeps the last good day */
  await put('indexnow', { day: ok ? today : (was && was.day) || '', tried: now, n: paths.length, status, ...(error ? { error } : {}) });
  return { ok, status, n: paths.length, error };
}
