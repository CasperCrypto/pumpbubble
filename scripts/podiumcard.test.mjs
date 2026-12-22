/* ==========================================================================
   The share cards: what they say, and that it fits.

       node scripts/podiumcard.test.mjs

   Three things can go wrong on a picture with our name on it: it claims
   something nobody measured, it prints somebody else's markup, or a name runs
   over the number beside it. The first is checked on the words (cardspecs),
   the second on the SVG, the third by measuring every line of text with the
   fonts' own widths.
   ========================================================================== */

import { boardSpec, tokenSpec, bubbleSpec, usd, signedUsd, pct, times } from '../src/cardspecs.mjs';
import { buildPodiumSvg } from '../src/podiumcard.mjs';
import { buildTokenSvg } from '../src/tokencard.mjs';
import { cardSvg } from '../src/cardrender.mjs';
import { offensive } from '../src/decent.mjs';
import { topMovers } from '../src/xbot.mjs';
import { buildBuyCardSvg } from '../src/buycard.mjs';
import { measure, printable, text, C, W, H, day } from '../src/cardkit.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };
const is = (n, got, want) => ok(n, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const T0 = Date.UTC(2026, 11, 22, 21, 0);
const names = ['Cupseyy', 'sernimazaki', 'trencherdeploy', 'anger_trading', 'all_ineed1', 'AlyBladee', 'filldawick', 'zeropnl', 'Jeff___86', 'ProofOfEly', 'eleventh', 'twelfth'];
const trader = (n, i, o = {}) => ({ kind: 'trader', sym: n.toLowerCase(), xh: n, img: '', realized: 84740 - i * 6000, unrealized: i % 2 ? 9300 : -16468, total: 60000 - i * 3000, positions: i === 6 ? 1 : 26, refreshedAt: T0, ...o });
const coin = (sym, i, o = {}) => ({ sym, name: 'Coin ' + sym, mcap: 1e6 / (i + 1), vol: 5e5, pc: { h24: i % 2 ? -5.6 : 21.4 }, smartN: 10 - i, heat: 100 - i, ...o });
const coins = ['Grinch', 'ZEC', 'PINO', 'ANT', 'ETCHY', 'Cheese', 'LEAN', 'MeiMei', 'TA', 'PUMP'].map((s, i) => coin(s, i));

/* every line of text on a card: where it starts and ends */
function lines(svg) {
  return [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" font-family="([^"]+)" font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g)].map(m => {
    const t = m[6].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const ls = +(m[5].match(/letter-spacing="([\d.]+)"/) || [])[1] || 0;
    const w = measure(t, +m[4], m[3] === 'Archivo Black' ? 'black' : 'text', ls), x = +m[1];
    const a = (m[5].match(/text-anchor="(\w+)"/) || [])[1] || 'start';
    return { t, y: +m[2], size: +m[4], x0: a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x, x1: a === 'end' ? x : a === 'middle' ? x + w / 2 : x + w, faint: /opacity="0\.06"/.test(m[5]) };
  });
}
/* no line leaves the card, and none runs into another on the same line */
function layout(name, svg) {
  const L = lines(svg).filter(l => !l.faint);
  const out = L.filter(l => l.x0 < 0 || l.x1 > W + 0.5 || l.y > H);
  ok(name + ': every line is on the card', out.length === 0, out.map(l => l.t).join(' | '));
  const hits = [];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j];
    if (Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.55 && a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1) hits.push(a.t + ' × ' + b.t);
  }
  ok(name + ': no line runs into another', hits.length === 0, hits.slice(0, 3).join('  '));
}

console.log('\nfigures');
{
  is('money', [usd(1209705), usd(963e3), usd(84740), usd(405), usd(12.92e9), usd(23.4e6), usd(null)].join(' '), '$1.21M $963K $84.7K $405 $12.92B $23.4M —');
  is('never a thousand of the smaller unit', [usd(999.6), usd(999_400), usd(999_600), usd(999_700_000), usd(999.999e9)].join(' '), '$1.0K $999K $1.00M $1.00B $1.00T');
  is('a loss is a loss, and a cent is flat', [signedUsd(-16468), signedUsd(9300), signedUsd(0.4), signedUsd(null)].join(' '), '−$16.5K +$9.3K $0 —');
  is('changes', [pct(29461.59), pct(-5.654), pct(0), pct(null), pct(undefined)].join(' '), '+29,462% −5.65% +0.00% — —');
  is('multiples', [times(0.0684), times(3.258), times(19.6), times(null)].join(' '), '0.07× 3.3× 20× —');
  is('a day', day(T0), '22 Dec 2026');
  is('no day is no day', day(0) + day(null) + day(NaN), '');
}

console.log('\nwhat a leaderboard says');
{
  const s = boardSpec('traders-weekly', names.slice(0, 10).map((n, i) => trader(n, i)), 'd7', { at: T0 });
  ok('people, ranked by what they realized', s.people === true && s.hero === 'REALIZED' && s.title === 'Top traders this week' && s.when === '7 days  ·  22 Dec 2026', s.when);
  ok('the open loss is on the card, in red', s.rows[0].stats[0].text === '−$16.5K' && s.rows[0].stats[0].color === C.dn);
  is('one coin is one coin', s.rows[6].note, '1 coin traded');
  const old = boardSpec('traders-weekly', [trader('a', 0, { xh: '', unrealized: null, total: null, positions: null })], 'd7', { at: T0 });
  ok('what was not read is a dash', old.rows[0].stats[0].text === '—' && old.rows[0].side.text === '—' && old.rows[0].note === '');
  is('an @ only in front of a real X handle', old.rows[0].title, 'a');
  is('the date is when the board was read, not when the card was drawn', boardSpec('traders-weekly', [trader('a', 0, { refreshedAt: Date.UTC(2026, 10, 13) })], 'd7', { at: T0 }).when, '7 days  ·  13 Nov 2026');

  const kol = (o = {}) => ({ kind: 'kol', sym: 'cupsey', xh: 'Cupseyy', kol: { paid: 1209705, hit2: 0.835, tails: 54000, tailPnl: -296000, followers: 148219, recAt: T0 - 36e5, ...o } });
  const k = boardSpec('kols-all', [kol(), kol(), kol()], 'h24', { at: T0 });
  ok('call records two months old are dated on the card', boardSpec('kols-all', [kol({ recAt: Date.UTC(2026, 9, 23) })], 'h24', { at: T0 }).sub.includes('read 23 Oct 2026'));
  ok('...and fresh ones are not', !k.sub.includes('read '), k.sub);
  ok('their followers lost money, in red', k.rows[0].side.text === '−$296K' && k.rows[0].side.color === C.dn);
  is('no record is a dash', boardSpec('kols-all', [kol({ tails: null, tailPnl: null })], 'h24', { at: T0 }).rows[0].side.text, '—');
  is('nor is a result with nobody in it a zero', boardSpec('kols-all', [kol({ tails: 0, tailPnl: 0 })], 'h24', { at: T0 }).rows[0].side.text, '—');

  const c = boardSpec('callers-weekly', [{ sym: 'w', xh: 'w', caller: { n: 47, hit2: 0.8085, med: 4.72, best: '20×+', statsAt: T0 } }], 'h24', { at: T0 });
  ok('a caller: how often, how big, how many', c.rows[0].hero.text === '81%' && c.rows[0].side.text === '4.7×' && c.rows[0].note === '47 calls');

  const m = boardSpec('smart', coins, 'h24', { at: T0 });
  ok('coins are not people, and wear the way they moved', m.people === false && m.rows[0].up === true && m.rows[1].up === false);
  is('a move nobody measured is neither', boardSpec('smart', [coin('X', 0, { pc: { h24: null } })], 'h24', { at: T0 }).rows[0].up, null);
  const v = boardSpec('pumpfun', coins, 'h24', { at: T0, title: 'Top movers on pump.fun' });
  ok('movers lead with the move', v.rows[1].hero.text === '−5.60%' && v.rows[1].hero.color === C.dn && v.title === 'Top movers on pump.fun');
  ok('an unknown market cap is a dash', boardSpec('pumpfun', [coin('X', 0, { mcap: 0 })], 'h24', { at: T0 }).rows[0].side.text === '—');
}

console.log('\nthe podium');
{
  const spec = boardSpec('traders-weekly', names.map((n, i) => trader(n, i)), 'd7', { at: T0 });
  const svg = buildPodiumSvg(spec);
  ok('ten places, no eleventh', svg.includes('@ProofOfEly') && !svg.includes('@eleventh'));
  ok('three on the podium, seven in the list', (svg.match(/id="bk\d"/g) || []).length === 3 && (svg.match(/rx="15" fill="#fff"/g) || []).length === 7);
  layout('ten traders', svg);
  const coinSvg = buildPodiumSvg(boardSpec('smart', coins, 'h24', { at: T0 }));
  layout('ten coins', coinSvg);
  /* gold on the map means somebody paid */
  const body = s => s.slice(s.indexOf('</defs>'));
  ok('people wear gold, silver and bronze', [C.gold, C.silver, C.bronze].every(c => body(svg).includes(`fill="${c}"`)));
  ok('a coin never does', ![C.gold, C.silver, C.bronze].some(c => body(coinSvg).includes(c)));

  const three = buildPodiumSvg({ ...spec, rows: spec.rows.slice(0, 3) });
  layout('three only', three);
  ok('three only: the podium moves to the middle, with no empty list', !/rx="15" fill="#fff"/.test(three) && lines(three).some(l => l.t === '@Cupseyy' && Math.abs((l.x0 + l.x1) / 2 - 600) < 2));
  let threw = '';
  try { buildPodiumSvg({ ...spec, rows: spec.rows.slice(0, 2) }); } catch (e) { threw = e.message; }
  is('two are not a podium', threw, 'not enough rows');
  const holes = buildPodiumSvg({ ...spec, rows: [spec.rows[0], null, { title: '' }, ...spec.rows.slice(1, 4)] });
  ok('a row with no name is skipped, not numbered', (holes.match(/rx="15" fill="#fff"/g) || []).length === 1);

  const long = names.slice(0, 10).map((n, i) => trader('W'.repeat(40), i, { realized: -1234567890, unrealized: -987654321, total: -1234567890, positions: 123456 }));
  layout('the longest names and numbers', buildPodiumSvg(boardSpec('traders-all', long, 'y1', { at: T0 })));
  ok('a name too long is cut with an ellipsis', buildPodiumSvg(boardSpec('traders-all', long, 'y1', { at: T0 })).includes('…'));
}

console.log('\nother people’s strings');
{
  const evil = '<img src=x onerror=alert(1)>';
  const svg = buildPodiumSvg(boardSpec('traders-weekly', [trader(evil, 0), trader('a&b"c', 1), trader('c', 2), trader(evil, 3)], 'd7', { at: T0 }));
  ok('a name is text, never markup', !svg.includes('<img') && svg.includes('a&amp;b&quot;c'));
  const spec = boardSpec('smart', coins, 'h24', { at: T0 });
  spec.rows[0].logo = 'data:image/png;base64,AA"/><script>';
  ok('a picture cannot close its attribute', !buildPodiumSvg(spec).includes('<script'));
  is('emoji are dropped', printable('🐸 PEPE 🚀'), 'PEPE');
  is('a script the font lacks is replaced whole', printable('猫猫', '???'), '???');
  is('accents stay', printable('SCHRÖDINGER'), 'SCHRÖDINGER');
  const t = tokenSpec({ sym: evil, name: evil, pc: { h24: 5 }, mcap: 1 }, 'h24', { at: T0 });
  ok('the same on a token’s card', !buildTokenSvg(t).includes('<img'));
}

console.log('\nwords that do not go on a picture of ours');
{
  /* spelled in pieces: this file is read by people too */
  const N = 'ni' + 'gga', H = 'Hit' + 'ler';
  ok('slurs, plain, dressed up and spaced out', [N, N.toUpperCase() + ' Were Back', 'n1' + 'gg4', 'my ' + N + 's', H, 'Adolf ' + H + ' Coin', 'n.i.' + 'g', 'f4' + 'ggot'].every(offensive));
  const fine = ['Raccoon', 'Maine Coon', 'Spicy Chicken', 'Nigeria', 'niggle', 'Drape', 'Grape', 'Pakistan', 'Tranquil', 'Fartcoin', 'RETARDIO', 'ANSEM', 'neet', 'Kikkoman', 'cocoon', 'Nazareth', '', null, undefined];
  is('rude is fine, and so are words that only look alike', fine.filter(offensive).join(), '');
  const bad = coin('NWB', 0, { name: N + ' Were Back', vol: 5e5, mcap: 1.1e5, pc: { h24: 180 } });
  is('a coin named with one keeps its place on a board, without the name', boardSpec('smart', [bad], 'h24', { at: T0 }).rows[0].note, '');
  is('...and has no name on its own card', tokenSpec(bad, 'h24').name, '');
  is('a ticker that is one has no card', tokenSpec({ ...bad, sym: N }, 'h24'), null);
  is('the X account posts neither', topMovers([bad, { ...bad, sym: 'OK', name: 'Fine' }, { ...bad, sym: N, name: 'x' }], 'h24', 5, 'pumpfun').map(t => t.sym).join(), 'OK');
  ok('nor does the buy card print it', buildBuyCardSvg({ sym: N, usd: 5 }).includes('$TOKEN') && !buildBuyCardSvg({ sym: N, usd: 5 }).includes(N));
}

console.log('\none token');
{
  const t = { sym: 'MOODENG', name: 'Moo Deng', mcap: 23.4e6, vol: 70700, liq: 796e3, holders: 94051, pc: { h24: 3.03, h1: 0, d7: null } };
  layout('a token', buildTokenSvg(tokenSpec(t, 'h24', { at: T0 })));
  layout('a long ticker and a huge move', buildTokenSvg(tokenSpec({ ...t, sym: 'WWWWWWWWWWWWWWWW', name: 'W'.repeat(60), pc: { h24: 1452986 } }, 'h24', { at: T0 })));
  is('a window nobody measured has no card', tokenSpec(t, 'd7'), null);
  is('nor has a token with no windows', tokenSpec({ sym: 'X' }, 'h24'), null);
  is('a measured zero has one', tokenSpec(t, 'h1').pct, '+0.00%');
  ok('up is green, down is red', buildTokenSvg(tokenSpec(t, 'h24')).includes(C.up) && buildTokenSvg(tokenSpec({ ...t, pc: { h24: -3 } }, 'h24')).includes(`fill="${C.dn}"`));
  is('only what was measured is under the number', tokenSpec({ sym: 'X', mcap: 5e6, vol: 0, liq: 0, pc: { h24: 1 } }, 'h24').stats.length, 1);
}

console.log('\nthe pictures');
{
  const spec = bubbleSpec('trending', coins.map(t => ({ ...t, img: '/api/img?u=' + t.sym })), 'h24', { at: T0, title: 'Trending right now', seed: 4 });
  const got = [];
  const a = await cardSvg(spec, async t => { got.push(t.img); return 'data:image/png;base64,AA'; });
  ok('each is asked for once', got.length === 10 && new Set(got).size === 10 && a.missing === 0 && (a.svg.match(/<image href="data:image\/png;base64,AA"/g) || []).length === 10);
  const b = await cardSvg(spec, async t => { if (/ZEC|TA$/.test(t.img)) throw new Error('gateway'); return 'data:image/png;base64,AA'; });
  is('one that fails is counted, and the card is drawn', b.missing + ' ' + /^<svg/.test(b.svg), '2 true');
  const t = Date.now();
  const c = await cardSvg(spec, u => (/PINO/.test(u.img) ? new Promise(() => {}) : Promise.resolve('data:image/png;base64,AA')), 60);
  ok('one that never comes does not hold the card', c.missing === 1 && Date.now() - t < 2000);
  is('a row with no picture to load is not missing one', (await cardSvg({ ...spec, rows: spec.rows.map(r => ({ ...r, img: '' })) }, async () => null)).missing, 0);
  const buy = await cardSvg({ sym: 'HELL', img: '/api/img?u=x', usd: 90, tag: 'NEW BUY' }, async () => 'data:image/png;base64,AA');
  ok('the bot’s buy card comes through the same door', buy.svg.includes('NEW BUY') && buy.svg.includes('$90.00') && buy.svg.includes('AA'));
  let threw = '';
  try { await cardSvg(null, async () => null); } catch (e) { threw = e.message; }
  is('nothing is not a card', threw, 'no card');
}

console.log('\nmeasured text');
{
  ok('wide letters are wider', measure('WWW', 20) > measure('iii', 20) * 2);
  ok('text is shrunk before it is cut', /font-size="1[5-9]/.test(text(0, 0, 'a fairly long line', { size: 20, max: 140 })) && !text(0, 0, 'a fairly long line', { size: 20, max: 140 }).includes('…'));
  ok('and never drawn past its room', (() => { const s = text(0, 0, 'W'.repeat(80), { size: 20, max: 200 }); return lines(s)[0].x1 <= 201; })());
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
