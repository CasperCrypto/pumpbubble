/* The liquidation map (src/liqmap.mjs): the leaderboard scanned as a stream
   whatever the whitespace and however the packets split, the two kinds of
   account picked, positions shaped, and the map built from positions only —
   longs below the price, shorts above, nothing placed for a position with no
   liquidation price, coverage against open interest, and a tick that reads
   the leaderboard alone and then forty accounts. */
import { rowScanner, pickAccounts, shapeAccount, shapeMarket, liqView, LiqBook, readLeaderboard,
  LEADERBOARD, HL_INFO, RANGE, STEP, PER_TICK, coinOk } from '../src/liqmap.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

const A = i => '0x' + String(i).padStart(40, '0');
const row = (i, av, day, week, pretty = true) => {
  const o = { ethAddress: A(i), accountValue: String(av), windowPerformances: [['day', { pnl: '1', roi: '0', vlm: String(day) }], ['week', { pnl: '1', roi: '0', vlm: String(week) }], ['month', { pnl: '0', roi: '0', vlm: '0' }]], prize: 0, displayName: null };
  return pretty ? JSON.stringify(o, null, 2) : JSON.stringify(o);
};
const file = rows => '{\n  "leaderboardRows": [\n' + rows.join(',\n') + '\n  ]\n}';

/* ---- scanning ---- */
{
  const text = file([row(1, 1000, 0, 5), row(2, '6.5e3', 1, 2, false), row(3, -10, 0, 0)]);
  const sc = rowScanner(); sc.push(text); const rows = sc.end();
  ok(rows.length === 3, 'pretty and compact rows both read');
  ok(rows[1][0] === A(2) && rows[1][1] === 6500 && rows[1][3] === 2, 'address, value (exponent) and week volume read');
  /* split into tiny pieces: a row across a packet boundary is still one row */
  const sc2 = rowScanner();
  for (let i = 0; i < text.length; i += 7) sc2.push(text.slice(i, i + 7));
  const rows2 = sc2.end();
  ok(rows2.length === 3 && rows2[2][0] === A(3), 'rows split across 7-byte chunks all read');
  const sc3 = rowScanner(); sc3.push('x'.repeat(2e6)); ok(sc3.end().length === 0, 'a file of another shape never holds megabytes or throws');
}

/* ---- picking ---- */
{
  const rows = [];
  for (let i = 1; i <= 20; i++) rows.push([A(i), 1e6 * i, 0, i % 4 === 0 ? 0 : 1e5]);   // every 4th did not trade this week
  rows.push([A(99), 5000, 0, 9e9]);       // small but the busiest
  rows.push([A(98), 500, 0, 9e10]);       // busier still, under the $1,000 floor
  const got = pickAccounts(rows, 5, 2);
  ok(got.length === 7, 'n by size plus m by volume');
  ok(got[0] === A(19) && !got.slice(0, 5).includes(A(20)), 'size first, and an account that did not trade this week is skipped');
  ok(got.includes(A(99)) && !got.includes(A(98)), 'the busy half takes the busiest over $1,000');
  ok(new Set(got).size === got.length, 'no account twice');
}

/* ---- shaping ---- */
const st = (...ps) => ({ marginSummary: { accountValue: '1000000' }, assetPositions: ps.map(p => ({ type: 'oneWay', position: p })) });
const pos = (coin, szi, value, liq, entry = 100, lev = 10) => ({ coin, szi: String(szi), positionValue: String(value), liquidationPx: liq == null ? null : String(liq), entryPx: String(entry), leverage: { type: 'cross', value: lev } });
{
  const s = shapeAccount(st(pos('BTC', 2, 200000, 90000), pos('ETH', -5, '15000', null), pos('<x>', 1, 10, 1), pos('SOL', 0, 0, 1)));
  ok(s.length === 2, 'zero and bad-name positions dropped');
  ok(s[0][0] === 'BTC' && s[0][1] === 1 && s[0][2] === 200000 && s[0][3] === 90000 && s[0][5] === 10, 'a long: side, notional, liquidation, leverage');
  ok(s[1][1] === -1 && s[1][3] === 0, 'a short with no liquidation price keeps 0, not a guess');
  ok(shapeAccount(null).length === 0 && shapeAccount({}).length === 0, 'an empty answer is no positions');
  const mk = shapeMarket([{ universe: [{ name: 'BTC' }, { name: 'OLD', isDelisted: true }] }, [{ markPx: '100000', openInterest: '10000', prevDayPx: '95000' }, { markPx: '1', openInterest: '1' }]]);
  ok(mk.BTC.oi === 1e9 && mk.BTC.mark === 100000 && !mk.OLD, 'open interest in dollars, delisted dropped');
}

/* ---- the view ---- */
{
  const now = 1e12;
  const s = {
    accounts: [A(1), A(2), A(3), A(4)],
    market: { BTC: { mark: 100000, oi: 100e6, prev: 98000 }, ETH: { mark: 3000, oi: 2e7 }, DUST: { mark: 1, oi: 1e6 } },
    acct: {
      [A(1)]: { at: now - 60e3, pos: [['BTC', 1, 10e6, 97000, 99000, 20], ['ETH', 1, 6e6, 2000, 3000, 3]] },  // long, 3% below
      [A(2)]: { at: now - 60e3, pos: [['BTC', -1, 6e6, 104900, 101000, 25], ['DUST', 1, 5e5, 0.5, 1, 2]] },  // short, 4.9% above
      [A(3)]: { at: now - 60e3, pos: [['BTC', 1, 4e6, 0, 100000, 1], ['BTC', -1, 2e6, 99000, 98000, 50]] }, // no liq; short read before the price passed it
      [A(4)]: { at: now - 4 * 3600e3, pos: [['BTC', 1, 50e6, 99500, 100000, 40]] },                    // stale: not counted
    },
  };
  const v = liqView(s, 'BTC', now);
  const m = v.map;
  ok(m && m.mark === 100000, 'a map for BTC');
  ok(m.long === 14e6 && m.short === 8e6, 'covered longs and shorts summed; the stale account is left out');
  ok(m.longSafe === 4e6 && m.shortSafe === 0, 'a position with no liquidation price is counted apart');
  ok(Math.abs(m.coverLong - 0.14) < 1e-9 && Math.abs(m.coverShort - 0.08) < 1e-9, 'coverage against open interest, per side');
  const nb = m.bins.length;
  ok(nb === Math.round(2 * RANGE / STEP), 'quarter-percent bins over ±' + RANGE + '%');
  const iL = Math.floor((-3 + RANGE) / STEP), iS = Math.floor((4.9 + RANGE) / STEP);
  ok(m.bins[iL][0] === 10e6 && m.bins[iL][2] === 1, 'the long sits in the −3% bin');
  ok(m.bins[iS][1] === 6e6, 'the short sits in the +4.9% bin');
  const due = Math.floor((STEP / 2 + RANGE) / STEP);
  ok(m.bins[due][1] === 2e6, 'a short whose price was already passed is drawn at the price, not below it');
  ok(m.bins.every((b, i) => (i * STEP - RANGE < 0 ? b[1] === 0 : b[0] === 0)), 'longs only below the mark, shorts only above');
  const s5 = m.steps.find(x => x.pct === 5), s2 = m.steps.find(x => x.pct === 2), s1 = m.steps.find(x => x.pct === 1);
  ok(s5.long === 10e6 && s5.short === 8e6, 'a 5% move takes out the long and both shorts');
  ok(s2.long === 0 && s1.short === 2e6, 'a 2% fall takes none; a 1% rise takes the short already due');
  ok(m.big[0].usd === 10e6 && m.big[0].dist === -3, 'largest positions first, with their distance');
  ok(m.positions === 4, 'four BTC positions counted');
  ok(v.coins.map(c => c.coin).join() === 'BTC,ETH', 'BTC first; DUST dropped for too little read');
  ok(liqView(s, 'NOPE', now).map === null, 'a coin with no market draws no map');
  ok(liqView({}, 'BTC', now).map === null && liqView({}, 'BTC', now).coins.length === 0, 'an empty book is no map, not a crash');
  ok(coinOk('kPEPE') && !coinOk('<b>') && !coinOk(''), 'coin names checked');
}

/* ---- the book's clock ---- */
{
  const lb = file([row(1, 5e6, 1, 1), row(2, 4e6, 1, 1), row(3, 3e6, 1, 0)].concat(Array.from({ length: 120 }, (_, i) => row(100 + i, 1e4 + i, 1, 1))));
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url === LEADERBOARD ? 'lb' : JSON.parse(init.body).type);
    if (url === LEADERBOARD) {
      /* streamed in pieces, the way a real body arrives */
      const enc = new TextEncoder().encode(lb);
      let i = 0;
      return { ok: true, body: { getReader: () => ({ read: async () => i >= enc.length ? { done: true } : { done: false, value: enc.slice(i, i += 4096) } }) } };
    }
    const b = JSON.parse(init.body);
    if (b.type === 'metaAndAssetCtxs') return { ok: true, json: async () => [{ universe: [{ name: 'BTC' }] }, [{ markPx: '100000', openInterest: '1000' }]] };
    if (b.user === A(2)) return { ok: false, status: 500 };
    return { ok: true, json: async () => st(pos('BTC', 1, 1e6, 95000)) };
  };
  const mem = new Map();
  const book = new LiqBook({ get: async k => mem.get(k), put: async (k, v) => { mem.set(k, v); } });
  const t1 = await book.tick(1e12, fetcher);
  ok(t1.did === 'leaderboard' && calls.length === 1, 'the first tick reads the leaderboard and nothing else');
  ok(book.s.accounts[0] === A(1) && !book.s.accounts.includes(A(3)), 'accounts picked; one with no week volume left out');
  const t2 = await book.tick(1e12 + 90e3, fetcher);
  ok(t2.did === 'accounts' && t2.read === PER_TICK - 1 && t2.failed === 1, 'the next reads the market and ' + PER_TICK + ' accounts; one failure counted');
  ok(calls.filter(c => c === 'clearinghouseState').length === PER_TICK && calls.includes('metaAndAssetCtxs'), 'one read per account');
  ok(book.s.cursor === PER_TICK, 'the cursor moves on');
  ok(mem.get('liq') && mem.get('liq').acct[A(1)], 'the book is saved');
  const v = book.view('BTC', 1e12 + 90e3);
  ok(v.map && v.map.long === (PER_TICK - 1) * 1e6, 'the map adds up what was read');
  /* a refused leaderboard keeps the accounts and says why */
  const book2 = new LiqBook({ get: async () => null, put: async () => {} });
  const t3 = await book2.tick(1e12, async () => ({ ok: false, status: 429 }));
  ok(t3.did === 'error' && /429/.test(book2.status().err), 'a refusal is reported, not thrown');
  let threw = false;
  try { await readLeaderboard(async () => ({ ok: true, text: async () => '{"other":1}' })); } catch { threw = true; }
  ok(threw, 'a leaderboard with no rows is an error, not an empty account list');
  ok(HL_INFO.startsWith('https://api.hyperliquid.xyz'), 'the public info endpoint');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
