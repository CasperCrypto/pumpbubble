/* Which upstream a feed reads, set from the console without a deploy.

   Every feed here has a main source and a backup. `auto` is the main one until
   it refuses, then the backup until it answers again; naming one pins it. The
   choice is one small KV value, read at most once a minute per isolate, so a
   flip reaches every visitor within about a minute plus the feed's lifetime. */

export const SWITCH_KEY = 'feedswitch';
export const SWITCHES = {
  stocks: { label: 'Stocks', main: 'yahoo', backup: 'nasdaq',
    note: 'Yahoo prices the companies Nasdaq lists (the list is read once a day); Nasdaq\u2019s own prices can be a session old' },
  crypto: { label: 'Crypto', main: 'coinpaprika', backup: 'hyperliquid',
    note: 'CoinPaprika has 250 coins; Hyperliquid prices about 90 of them, most of the market by value' },
  calendar: { label: 'Calendar', main: 'nasdaq', backup: 'official',
    note: 'Nasdaq has forecasts and results; the US agencies\u2019 own schedules have dates and times only' },
};

const MEM_MS = 60_000;
/* the tabs each switch feeds: a copy built before a flip is not served after it */
const TABS = { stocks: ['stocks', 'compute'], crypto: ['majors', 'compute'], calendar: ['calendar'] };
let mem = { at: 0, v: null, flips: {} };

export function cleanSwitches(raw) {
  const out = {};
  for (const [k, s] of Object.entries(SWITCHES)) {
    const v = raw && raw[k];
    out[k] = v === s.main || v === s.backup ? v : 'auto';
  }
  return out;
}
export async function loadSwitches(store, now = Date.now()) {
  if (mem.v && now - mem.at < MEM_MS) return mem.v;
  let raw = null;
  try { raw = store ? await store.get(SWITCH_KEY) : null; }
  catch { return mem.v || cleanSwitches(null); }
  mem = { at: now, v: cleanSwitches(raw), flips: (raw && raw.at) || {} };
  return mem.v;
}
export async function setSwitch(store, feed, value) {
  const s = SWITCHES[feed];
  if (!s) throw new Error('no such feed');
  if (value !== 'auto' && value !== s.main && value !== s.backup) throw new Error('not a source for ' + feed);
  const had = await store.get(SWITCH_KEY);
  const next = { ...cleanSwitches(had), [feed]: value };
  const flips = { ...((had && had.at) || {}), [feed]: Date.now() };
  await store.put(SWITCH_KEY, { ...next, at: flips });
  mem = { at: Date.now(), v: next, flips };
  return next;
}
/* When a tab's source was last changed by hand, 0 for a tab with no switch. */
export async function flippedAt(store, tab) {
  const feeds = Object.keys(TABS).filter(k => TABS[k].includes(tab));
  if (!feeds.length) return 0;
  await loadSwitches(store);
  return Math.max(0, ...feeds.map(k => +mem.flips[k] || 0));
}
export function _resetSwitches() { mem = { at: 0, v: null, flips: {} }; }
