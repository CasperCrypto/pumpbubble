/* ==========================================================================
   The page may not reference elements that do not exist.

       node scripts/page-refs.test.mjs

   This exists because of a real outage. Removing the caption strip under the
   map took the "N bubbles · size = mcap" element with it, but left the line
   that writes to it. getElementById returned null, setting .textContent threw
   inside rebuild(), and rebuild() is what draws the map — so every tab on
   every source hung on "loading…" forever.

   The failure was invisible from the server: all three feeds returned 200 with
   full token counts in under three seconds. Nothing but the browser console
   said otherwise, which is exactly the kind of break that survives a deploy.

   Markup and the script that drives it live in one file here, so a plain text
   check is enough to tie them together.
   ========================================================================== */

import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (n, d = '') => { pass++; console.log(`  PASS  ${n}${d ? '  — ' + d : ''}`); };
const no = (n, d = '') => { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); };

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

const declared = new Set([...html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g)].map(m => m[1]));
const referenced = [...html.matchAll(/getElementById\(\s*['"]([A-Za-z0-9_-]+)['"]\s*\)/g)]
  .map(m => m[1]);

const missing = [...new Set(referenced.filter(id => !declared.has(id)))];

if (missing.length) no('every getElementById target exists', 'missing: ' + missing.join(', '));
else ok('every getElementById target exists', referenced.length + ' references, all resolved');

/* The two controls that are the product's revenue line. If either loses its
   handler target the page still renders, so nothing else would catch it. */
for (const id of ['boostTop', 'cBoost']) {
  if (declared.has(id)) ok('boost control present', '#' + id);
  else no('boost control present', '#' + id + ' is gone');
}

/* Markup belongs in the body. A share dialog once landed above </head>
   because it was inserted before the first <script>, which is the JSON-LD in
   the head - the parser dropped it, the button silently did nothing, and no
   console error appeared to say why. */
const headEnd = html.indexOf('</head>');
const strays = [...html.slice(0, headEnd).matchAll(/<div\s+id="([A-Za-z0-9_-]+)"/g)].map(m => m[1]);
if (strays.length) no('no markup above </head>', 'found: ' + strays.join(', '));
else ok('no markup above </head>');

/* ...and below the script that uses it. This page has no defer and no
   DOMContentLoaded: the app script runs inline and wires handlers as it goes,
   so markup placed after it does not exist yet. Moving the share dialog out of
   the head put it at the end of the body instead, and sveil.querySelector
   threw on null - which killed the render loop and left every tab on
   'loading...' again, from the opposite mistake. */
const bodyScript = html.indexOf('<script>', html.indexOf('</head>'));
const late = [...html.slice(bodyScript).matchAll(/<div\s+id="([A-Za-z0-9_-]+)"/g)].map(m => m[1]);
if (late.length) no('no markup below the app script', 'found: ' + late.join(', '));
else ok('no markup below the app script');

/* The page's own formatters, lifted out of the file and run.

   `fmtPct(null)` threw for as long as any source published a window it does not
   have, because `null >= 0` is true in JavaScript: the sign guard passed and
   `null.toFixed` did not exist. It threw inside openCard, between the
   market-cap box and the line that reveals the card — so the failure looked
   like a bubble that simply would not open. No visual glitch, no failing
   route, one uncaught error in a console nobody had open, and every check this
   project runs stayed green. Stocks (no 5m, no 1h) and the two flow tabs (a
   day and a week, nothing shorter) were both dead that way.

   So these two are executed here rather than read. They are the only functions
   on the page that turn an absent number into something a reader sees, and
   "absent is not zero" is the bug this codebase keeps rediscovering. */
const lift = name => {
  const m = html.match(new RegExp('(?:const ' + name + '\\s*=|function ' + name + '\\b)'));
  if (!m) return null;
  const from = m.index;
  let src;
  if (html.slice(from).startsWith('const')) {
    src = html.slice(from, html.indexOf(';', from) + 1);
  } else {
    const open = html.indexOf('{', from);
    let d = 0, i = open;
    for (; i < html.length; i++) {
      if (html[i] === '{') d++;
      else if (html[i] === '}' && --d === 0) { i++; break; }
    }
    src = html.slice(from, i);
  }
  try { return new Function(src + ';return ' + name)(); } catch { return null; }
};

const DASH = '—';
const fmtPct = lift('fmtPct'), fmtUsd = lift('fmtUsd');
const cases = [
  ['fmtPct', fmtPct, null, DASH],
  ['fmtPct', fmtPct, undefined, DASH],
  ['fmtPct', fmtPct, NaN, DASH],
  ['fmtPct', fmtPct, 0, '+0.00%'],
  ['fmtPct', fmtPct, -5.78, '-5.78%'],
  ['fmtPct', fmtPct, 706399, '+706399%'],
  ['fmtUsd', fmtUsd, null, DASH],
  ['fmtUsd', fmtUsd, 0, DASH],
  ['fmtUsd', fmtUsd, 5.39e12, '$5.39T'],
  ['fmtUsd', fmtUsd, 2.08e9, '$2.08B'],
];
for (const [name, fn, input, want] of cases) {
  if (!fn) { no(name + ' is liftable', 'could not find it in the page'); continue; }
  let got;
  try { got = fn(input); }
  catch (e) { no(name + '(' + String(input) + ')', 'threw: ' + e.message); continue; }
  if (got === want) ok(name + '(' + String(input) + ')', got);
  else no(name + '(' + String(input) + ')', 'got ' + got + ', want ' + want);
}

/* The trader lookup's answer, drawn. On 2026-12-31 it had been throwing for
   weeks: a line meant for the ETF table (`m.credit`) sat inside tlRender(),
   where there is no `m`, so every search ended on "Reading … from pump.fun"
   and nothing else on the page looked wrong. */
{
  const grab = name => {
    const at = html.search(new RegExp('function ' + name + '\\('));
    if (at < 0) return '';
    let d = 0, i = html.indexOf('{', html.indexOf(')', at));
    for (; i < html.length; i++) { if (html[i] === '{') d++; else if (html[i] === '}' && --d === 0) { i++; break; } }
    return html.slice(at, i);
  };
  const env = `const esc=s=>String(s),ic=()=>'',fine=h=>'<details>'+h+'</details>',tlAvatar=()=>'',tlK=String,tlCls=()=>'',tlMoney=v=>v==null?'—':String(v),tlPaid=tlMoney,mult=tlMoney,since=()=>'1d ago',setTimeout=()=>0,location={origin:''};`;
  const callouts = { all: { calls: 10, hit2: 40, medPeak: 2, tailers: 5, tailPnl24h: -3 }, m1: {}, lastRound: { paid: 1, calls: 2, endsAt: 1 } };
  const profile = { wallet: 'A'.repeat(43), hasName: true, name: 'cupsey', followers: 3, xh: 'x' };
  for (const [what, r] of [
    ['with both sides', { profile, callouts, trading: { all: { realized: 1, unrealized: 0, total: 1, spent: 2 } }, compare: { all: { trade: 1, paid: 2, more: 'callouts', calloutShare: .6 } }, headline: { more: 'callouts', text: 'cupsey makes more: a.' } }],
    ['with the boards only', { profile, callouts, trading: null, via: 'boards', compare: { all: { trade: null, under: 5, paid: 2 } }, headline: null }],
    ['with nothing', { profile, callouts: null, trading: null, compare: {}, headline: null }],
  ]) {
    try {
      const out = new Function(env + grab('tlRender') + ';return tlRender')()(r);
      if (/cupsey/.test(out) && !/undefined|NaN/.test(out)) ok('the lookup draws its answer ' + what); else no('the lookup draws its answer ' + what, out.slice(0, 200));
    } catch (e) { no('the lookup draws its answer ' + what, 'threw: ' + e.message); }
  }
}

/* The bars float over every view, so a view starts below them by their measured
   height. A phone rule of the Charts view set its own padding and hid the coin
   picker under the header (2026-12-31). */
{
  const s = readFileSync(new URL('../public/charts.js', import.meta.url), 'utf8');
  const pads = [...s.matchAll(/\.wy-in\{[^}]*padding:([^;}]*)/g)].map(m => m[1]);
  if (pads.length && pads.every(v => v.includes('--hd') && v.includes('--ft'))) ok('Charts starts under the bars at every width'); else no('Charts starts under the bars at every width', pads.join(' | '));
}

/* The page's stylesheet for everything that is not the map: a page that forgets
   it falls back to the old flat look. */
for (const f of ['board', 'market', 'affiliate', 'partners', 'launch']) {
  const s = readFileSync(new URL('../public/' + f + '.html', import.meta.url), 'utf8');
  if (s.includes('href="/glass.css"')) ok(f + ' wears the glass'); else no(f + ' wears the glass', 'no /glass.css');
}

/* tick() animates generated coins and nothing else. It used to check only
   `S.live`, which a failed refresh also sets false while the real tokens stay
   on screen — so real numbers took a random walk every 2.5 s, and a window
   with no figure became one (`null + 0.3`). Run, not read. */
{
  const m = html.match(/function tick\(\)\{/);
  let src = '';
  if (m) {
    let d = 0, i = html.indexOf('{', m.index);
    for (; i < html.length; i++) { if (html[i] === '{') d++; else if (html[i] === '}' && --d === 0) { i++; break; } }
    src = html.slice(m.index, i);
  }
  const make = (S, DEMO_OK) => { try { return new Function('S', 'DEMO_OK', src + ';return tick')(S, DEMO_OK); } catch { return null; } };
  const real = () => ({ id: 'X', mcap: 1000, pc: { m5: 1, h1: null, h6: 2, h24: 3 } });
  const run = (live, demoOk, tokens) => { const S = { live, tokens }; const tick = make(S, demoOk); if (tick) tick(); return { tick, S }; };
  {
    const t = real(); const { tick } = run(false, false, [t]);
    if (!tick) no('tick() is liftable');
    else if (t.mcap === 1000 && t.pc.m5 === 1 && t.pc.h1 === null) ok('a failed refresh never moves the real numbers on screen');
    else no('a failed refresh never moves the real numbers on screen', JSON.stringify(t));
  }
  {
    const t = real(); run(false, true, [t]);
    if (t.mcap === 1000 && t.pc.h1 === null) ok('a real token in a demo page is not moved either');
    else no('a real token in a demo page is not moved either', JSON.stringify(t));
  }
  {
    const t = { ...real(), demo: true, pc: { m5: 1, h1: 1, h6: 1, h24: 1 } }; run(false, true, [t]);
    if (t.mcap !== 1000) ok('a generated coin still moves');
    else no('a generated coin still moves');
  }
}

/* The bar names the groups; the tabs live in #mode. A group, a tab or a line of
   description added in one place and not the other would be a button that opens
   an empty menu. */
{
  const strip = x => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
  const nav = (html.match(/<nav id="groups"[\s\S]*?<\/nav>/) || [''])[0], mode = (html.match(/<div id="mode">[\s\S]*?<div class="seg acc" id="tf">/) || [''])[0];
  const top = [...nav.matchAll(/data-grp="(\w+)"[^>]*>((?:<svg[\s\S]*?<\/svg>)?[^<]+)</g)].filter(m => m[1] !== 'more').map(m => m[1] + ':' + strip(m[2])).join(' | ');
  const row = [...mode.matchAll(/data-g="(\w+)" role="group" aria-label="([^"]+)"/g)].map(m => m[1] + ':' + strip(m[2])).join(' | ');
  if (top && top === row) ok('the top bar has every group of tabs, by the same name', top.split(' | ').length + ' groups');
  else no('the top bar has every group of tabs, by the same name', top + ' <> ' + row);
  const desc = (html.match(/const TAB_DESC=\{([\s\S]*?)\n\};/) || ['', ''])[1], tabs = [...mode.matchAll(/data-mode="(\w+)"/g)].map(m => m[1]);
  const bare = tabs.filter(t => !new RegExp('(^|[,\\s])' + t + ':[\'"]').test(desc));
  if (tabs.length > 20 && !bare.length) ok('every tab has its line in the menus', tabs.length + ' tabs');
  else no('every tab has its line in the menus', bare.join(', '));
  const drawn = Object.fromEntries([...(html.match(/const RS_VIEW=\{([^}]*)\}/) || ['', ''])[1].matchAll(/(\w+):'(\w+)'/g)].map(m => [m[1], m[2]]));
  const lost = Object.keys(drawn).filter(t => !tabs.includes(t));
  if (Object.keys(drawn).length === 6 && !lost.length) ok('each view of Research\'s file has a tab of its own', Object.keys(drawn).join(' ')); else no('each view of Research\'s file has a tab of its own', lost.join(', ') || 'none found');
  if (new Set(tabs).size === tabs.length) ok('no tab stands in two groups'); else no('no tab stands in two groups', tabs.filter((t, i) => tabs.indexOf(t) !== i).join(', '));
  /* every address that ever opened a tab must still open one that exists */
  const okMap = (html.match(/const OK=\{([\s\S]*?)\};/) || ['', ''])[1], held = new Set([...tabs, 'callers', 'kols', 'traders', 'packs', 'pulls', 'hits', 'bonding']);
  const goes = [...okMap.matchAll(/:'(\w+)'/g)].map(m => m[1]), dead = [...new Set(goes.filter(t => !held.has(t)))];
  if (goes.length > 100 && !dead.length) ok('every shared link opens a tab that exists', goes.length + ' names'); else no('every shared link opens a tab that exists', dead.join(', ') || goes.length);
  const links = [...nav.matchAll(/<a class="iconbtn[^"]*"[^>]*href="([^"]+)"/g)].map(m => m[1]);
  const need = ['/swap', '/launch', '/market', '/partners', '/?trader=', '?lang=zh', 'https://t.me/pumpbubblebot'];
  const gone = need.filter(n => !links.some(l => l.startsWith(n)));
  if (!gone.length) ok('More carries every link of the site', links.length + ' links'); else no('More carries every link of the site', gone.join(', '));
}

/* Every inline script must parse. A redeclared `const` inside one function is
   a SyntaxError that stops the whole page — the map, the tabs, everything —
   and nothing above notices, because it reads the page as text. That exact
   bug (a second `const cb` in openCard) was caught in the browser before it
   shipped; this catches the next one before anyone has to look. */
{
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  let bad = '';
  for (const s of scripts) { try { new Function(s); } catch (e) { bad = e.message; break; } }
  if (scripts.length && !bad) ok('every inline script parses', scripts.length + ' script' + (scripts.length > 1 ? 's' : ''));
  else no('every inline script parses', bad || 'no inline script found');
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
