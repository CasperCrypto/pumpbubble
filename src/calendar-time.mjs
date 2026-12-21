/* Days and US Eastern time, for the Calendar (src/calendar.mjs) and the
   agencies' schedules (src/releases.mjs). */

/* ---- dates: US Eastern without a timezone library ---- */
export const DAY = 86_400_000;
export const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const addDays = (s, n) => ymd(parseYmd(s) + n * DAY);
export const weekday = s => new Date(parseYmd(s)).getUTCDay();
/* n-th Sunday of a month (n = 1, 2), as a day of the month */
function nthSunday(y, m, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (n - 1) * 7;
}
/* Daylight time in the US: from 2:00 on the second Sunday of March to 2:00
   on the first Sunday of November. */
export function usDst(y, m, d, h = 12) {
  if (m < 3 || m > 11) return false;
  if (m > 3 && m < 11) return true;
  if (m === 3) { const s = nthSunday(y, 3, 2); return d > s || (d === s && h >= 2); }
  const e = nthSunday(y, 11, 1); return d < e || (d === e && h < 2);
}
/* "2026-12-09" + "14:00" in New York → epoch ms */
export function etToUtc(day, hhmm) {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = String(hhmm).split(':').map(Number);
  if (![y, m, d, h, mi].every(Number.isFinite)) return null;
  return Date.UTC(y, m - 1, d, h + (usDst(y, m, d, h) ? 4 : 5), mi);
}
/* today's date in New York */
export function etToday(now = Date.now()) {
  const d = new Date(now);
  const guess = now - (usDst(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) ? 4 : 5) * 3_600_000;
  return ymd(guess);
}
