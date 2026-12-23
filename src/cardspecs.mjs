/* ==========================================================================
   pumpbubble.fun — what each leaderboard card says

   Rows of a tab in, the words and numbers of its card out. No drawing and no
   network, so what a card claims can be read and tested in one place.

   The rules are the tables' own: a figure nobody measured is a dash, never a
   zero; a loss is a loss; `@` only before a real X handle; and a card says when
   its numbers were read — two of these boards have been days old before now.
   ========================================================================== */

import { C, day } from './cardkit.mjs';
import { offensive, decentName } from './decent.mjs';

const has = v => v != null && v !== '' && Number.isFinite(+v);
export function usd(v) {
  if (!has(v)) return '—';
  const n = Math.abs(+v);
  /* the steps sit where rounding would print a thousand of the smaller unit */
  if (n >= 999.995e9) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (n >= 999.5e6) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 999.5e3) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2) + 'M';
  if (n >= 999.5) return '$' + (n / 1e3).toFixed(n >= 99_950 ? 0 : 1) + 'K';
  return '$' + Math.round(n);
}
/* under a dollar is flat, not "−$0" */
export const signedUsd = v => !has(v) ? '—' : Math.abs(+v) < 1 ? '$0' : (+v > 0 ? '+' : '−') + usd(v);
export const times = v => !has(v) ? '—' : (+v >= 10 ? Math.round(+v) : (+v).toFixed(+v < 1 ? 2 : 1)) + '×';
export const pct = v => {
  if (!has(v)) return '—';
  const n = Math.abs(+v);
  return (+v >= 0 ? '+' : '−') + (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(n >= 10 ? 1 : 2)) + '%';
};
export const people = v => !has(v) ? '—' : +v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : +v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v));
const tone = v => !has(v) || Math.abs(+v) < 1 ? C.dim : +v > 0 ? C.up : C.dn;
const up = v => (has(v) ? +v >= 0 : null);
const who = t => (t.xh ? '@' + t.xh : t.sym);
const SPAN = { daily: '24 hours', weekly: '7 days', monthly: '30 days', all: 'all time', h1: '1 hour', h24: '24 hours', d7: '7 days', d30: '30 days', y1: '1 year' };
const PILL = { h1: '1H', h24: '24H', d7: '7D', d30: '30D', y1: '1Y' };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const mid = a => { const s = a.filter(has).map(Number).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

export const isPeople = srcId => /^(traders|callers|kols)/.test(srcId);

/* top: at most ten rows, already in the tab's order. `at`: when the feed was read. */
export function boardSpec(srcId, top, tf, { at = Date.now(), title = '' } = {}) {
  const period = srcId.split('-')[1] || '';
  const when = (span, ms) => [cap(SPAN[span] || ''), day(ms || at)].filter(Boolean).join('  ·  ');
  const base = t => ({ title: who(t), img: t.img || '', rawImg: t.rawImg || '' });

  if (srcId.startsWith('traders')) {
    return {
      kind: 'podium', people: true,
      title: 'Top traders ' + ({ daily: 'today', weekly: 'this week', monthly: 'this month', all: 'of all time' }[period] || ''),
      sub: 'By realized profit: money made on coins they sold, not paper gains',
      when: when(period, mid(top.map(t => t.refreshedAt))),
      hero: 'REALIZED', side: 'TOTAL',
      rows: top.map(t => ({
        ...base(t), v: t.realized, hero: { text: signedUsd(t.realized), color: tone(t.realized) },
        side: { text: signedUsd(t.total), color: tone(t.total) },
        stats: [{ label: 'Open bags', text: signedUsd(t.unrealized), color: tone(t.unrealized) },
          { label: 'Total', text: signedUsd(t.total), color: tone(t.total) },
          has(t.positions) && +t.positions > 0 ? { label: 'Coins traded', text: Math.round(t.positions).toLocaleString('en-US') } : null].filter(Boolean),
        note: +t.positions > 0 ? Math.round(t.positions).toLocaleString('en-US') + (Math.round(t.positions) === 1 ? ' coin traded' : ' coins traded') : '',
      })),
    };
  }

  if (srcId.startsWith('callers')) {
    return {
      kind: 'podium', people: true,
      title: 'Best callers ' + ({ daily: 'today', weekly: 'this week', monthly: 'this month' }[period] || ''),
      sub: 'How often the coins they called doubled. A longer record ranks higher',
      when: when(period, mid(top.map(t => t.caller && t.caller.statsAt))),
      hero: 'HIT 2×', side: 'MEDIAN PEAK',
      rows: top.map(t => {
        const c = t.caller || {};
        return {
          ...base(t), v: c.hit2, hero: { text: has(c.hit2) ? Math.round(c.hit2 * 100) + '%' : '—', color: C.up },
          side: { text: times(c.med), color: C.soft },
          stats: [{ label: 'Median peak', text: times(c.med) }, { label: 'Calls', text: has(c.n) ? String(c.n) : '—' },
            c.best ? { label: 'Best call', text: String(c.best) } : null].filter(Boolean),
          note: has(c.n) ? c.n + (+c.n === 1 ? ' call' : ' calls') : '',
        };
      }),
    };
  }

  if (srcId.startsWith('kols')) {
    /* the payouts are read every half hour, the call records less often: when
       those are old, the card says so beside them */
    const read = mid(top.map(t => t.kol && t.kol.recAt));
    const old = read && at - read > 3 * 864e5 ? day(read) : '';
    return {
      kind: 'podium', people: true,
      title: 'Top paid KOLs on pump.fun',
      sub: 'What pump.fun paid them for callouts' + ', and what the people who bought through them made' + (old ? ' (read ' + old + ')' : ''),
      when: when({ all: 'all', '1m': 'monthly', '1w': 'weekly', '1d': 'daily' }[period] || 'all', at),
      hero: 'PAID', side: 'FOLLOWERS',
      rows: top.map(t => {
        const k = t.kol || {}, made = k.tails > 0 ? k.tailPnl : null;
        return {
          ...base(t), v: k.paid, hero: { text: usd(k.paid), color: C.up },
          side: { text: signedUsd(made), color: tone(made) },
          stats: [{ label: 'Followers made', text: signedUsd(made), color: tone(made) },
            { label: 'Calls that hit 2×', text: has(k.hit2) ? Math.round(k.hit2 * 100) + '%' : '—' },
            { label: 'Followers', text: people(k.followers) }],
          note: has(k.followers) ? people(k.followers) + ' followers' : '',
        };
      }),
    };
  }

  const stats = t => [{ label: 'Market cap', text: +t.mcap > 0 ? usd(t.mcap) : '—' },
    +t.vol > 0 ? { label: 'Volume 24h', text: usd(t.vol) } : null].filter(Boolean);
  const tok = t => ({ ...base(t), title: '$' + t.sym, up: up(t.pc && t.pc[tf]), note: t.name && t.name !== t.sym ? decentName(t.name) : '' });

  /* communities, by how many wallets bought (src/buywars.mjs) */
  if (srcId === 'wars') {
    return {
      kind: 'podium', people: false,
      title: 'Buy wars',
      sub: 'Which community had the most buyers: wallets that bought more than they sold',
      when: when('h24', at),
      hero: 'BUYERS', side: 'BOUGHT',
      rows: top.map(t => ({
        ...base(t), title: '$' + t.sym, up: true, v: t.buyers, hero: { text: Math.round(t.buyers).toLocaleString('en-US'), color: C.up },
        side: { text: usd(t.vol), color: C.soft }, note: t.name && t.name !== t.sym ? decentName(t.name) : '',
        stats: [{ label: 'Bought', text: usd(t.vol) }, { label: 'Price 24h', text: pct(t.pc), color: tone(has(t.pc) ? +t.pc * 100 : null) }],
      })),
    };
  }

  if (srcId.startsWith('smart')) {
    return {
      kind: 'podium', people: false,
      title: title || 'What top traders hold',
      sub: 'Coins held right now by the most of pump.fun’s top traders',
      when: when(tf, at),
      hero: 'HELD BY', side: PILL[tf] || '24H',
      rows: top.map(t => ({
        ...tok(t), v: t.smartN, hero: { text: String(t.smartN), color: C.ink },
        side: { text: pct(t.pc[tf]), color: tone(+t.pc[tf] * 100) },
        stats: [{ label: PILL[tf] || '24H', text: pct(t.pc[tf]), color: tone(+t.pc[tf] * 100) }, ...stats(t)],
      })),
      heroTop: 'TRADERS HOLD IT',
    };
  }

  return {
    kind: 'podium', people: false,
    title: title || 'Top movers',
    sub: srcId === 'pumpfun' ? 'Biggest gains among coins over $50K with real volume' : 'Biggest gains in the last ' + (SPAN[tf] || '24 hours'),
    when: when(tf, at),
    hero: PILL[tf] || '24H', side: 'MARKET CAP',
    rows: top.map(t => ({
      ...tok(t), v: Math.abs(+t.pc[tf]), hero: { text: pct(t.pc[tf]), color: +t.pc[tf] >= 0 ? C.up : C.dn },
      side: { text: +t.mcap > 0 ? usd(t.mcap) : '—' }, stats: stats(t),
    })),
  };
}

/* one token in one window; null when that window was never measured */
export function tokenSpec(t, tf, { at = Date.now() } = {}) {
  const v = t && t.pc ? t.pc[tf] : null;
  if (!has(v) || offensive(t.sym)) return null;
  const kids = [
    +t.mcap > 0 ? { label: 'Market cap', text: usd(t.mcap) } : null,
    +t.vol > 0 ? { label: 'Volume 24h', text: usd(t.vol) } : null,
    +t.liq > 0 ? { label: 'Liquidity', text: usd(t.liq) } : null,
    +t.holders > 0 ? { label: 'Holders', text: Math.round(t.holders).toLocaleString('en-US') } : null,
  ].filter(Boolean);
  return {
    kind: 'token', sym: t.sym, name: decentName(t.name), img: t.img || '', rawImg: t.rawImg || '',
    pct: pct(v), up: +v >= 0, span: (SPAN[tf] || '').toUpperCase(), stats: kids, when: day(at),
  };
}

/* a tab's top ten as the map draws them; the order is the tab's own */
export function bubbleSpec(srcId, top, tf, { at = Date.now(), title = 'Top 10', seed } = {}) {
  return {
    kind: 'bubbles', title, seed,
    sub: srcId === 'trending' ? 'Coins with real trading and a real move, across every chain'
      : srcId === 'stocks' ? 'By market value, with their move' : srcId === 'compute' ? 'Networks that rent out GPUs, by market cap' : 'By market cap, with their move',
    when: [cap(SPAN[tf] || ''), day(at)].filter(Boolean).join('  \u00b7  '),
    rows: top.map(t => ({ sym: t.sym, pct: t.pc ? t.pc[tf] : null, img: t.img || '', rawImg: t.rawImg || '' })),
  };
}
