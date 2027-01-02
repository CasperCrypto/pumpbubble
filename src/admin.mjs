/* ==========================================================================
   pumpbubble.fun — the operator's console

   There is no link to this anywhere on the site, and there is no default path:
   it lives at whatever `ADMIN_PATH` says, and if that or `ADMIN_PASS` is
   missing the whole thing 404s exactly like any other unknown URL. A panel that
   announces itself with a 401 has told an attacker it exists.

   The secret path is convenience, not security. The password is the control,
   and it is compared as a SHA-256 digest so the comparison cannot be timed, is
   rate limited, and is never echoed back in any response.

   The rule that matters most here is the one this project already learned about
   sweeps: **where money goes is never a request parameter.** Nothing below
   accepts a destination address. Collecting reads the treasury from the
   environment, so a request that names an attacker's wallet still pays the
   configured one.
   ========================================================================== */

import { SMART_WATCH } from './smartset.mjs';
import { COMPOSER_CSS, COMPOSER_HTML, COMPOSER_JS } from './composer.mjs';

const enc = new TextEncoder();

export function adminEnabled(env = {}) {
  return !!(env.ADMIN_PASS && env.ADMIN_PATH && String(env.ADMIN_PATH).length >= 8);
}

/* The panel's URL path, normalised to a single leading slash. */
export function adminPath(env = {}) {
  const p = String(env.ADMIN_PATH || '').replace(/^\/+|\/+$/g, '');
  return p ? '/' + p : '';
}

async function digest(s) {
  const b = await crypto.subtle.digest('SHA-256', enc.encode(String(s)));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

/* Digests are equal-length hex, so this is a fixed-cost comparison whatever the
   input was. Comparing the passwords directly would leak their common prefix
   through timing. */
export async function passOk(given, expected) {
  if (!given || !expected) return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* Bearer token, or the `p` field of a JSON body. Never a query parameter:
   those end up in logs, in referrers and in browser history. */
export async function authed(req, env) {
  if (!adminEnabled(env)) return false;
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) return false;
  return passOk(m[1].trim(), env.ADMIN_PASS);
}

/* ----------------------------------------------------------------- lockout */
/* Failed logins are counted in KV rather than in memory.

   The in-memory limiter this started with counted per isolate, and Cloudflare
   spreads requests across many: eleven wrong passwords in a row all returned
   401 and not one of them was ever throttled. It had exactly the wrong shape —
   invisible to an attacker spread across isolates, while reliably locking out
   the one person using the console from a single browser.

   KV is the one thing every isolate can see. Only failures are written, and a
   locked-out caller is rejected on the read alone, so ordinary use costs one
   read and an attacker cannot make this expensive either.

   KV is eventually consistent, so a fast burst may land a couple of extra
   guesses. Against a bounded budget that is noise. */
const FAIL_MAX = 8;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

const ipOf = req =>
  req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local';

const failKey = req => 'adminfail:' + ipOf(req);

/* True when this caller has spent its budget. */
export async function lockedOut(store, req) {
  try {
    const r = await store.get(failKey(req));
    return !!(r && r.n >= FAIL_MAX && Date.now() < r.reset);
  } catch { return false; }
}

export async function noteFailure(store, req) {
  try {
    const k = failKey(req);
    const r = await store.get(k);
    const live = r && Date.now() < r.reset;
    const next = { n: (live ? r.n : 0) + 1, reset: live ? r.reset : Date.now() + FAIL_WINDOW_MS };
    await store.put(k, next, { ttlSec: Math.ceil(FAIL_WINDOW_MS / 1000) + 60 });
  } catch { /* a lockout that cannot be recorded must not block the request */ }
}

/* A good password clears the slate, so a typo or two never strands anyone. */
export async function clearFailures(store, req) {
  try {
    const r = await store.get(failKey(req));
    if (r) await store.put(failKey(req), { n: 0, reset: 0 }, { ttlSec: 120 });
  } catch { /* nothing to do */ }
}

/* -------------------------------------------------------------------- page */
/* Served from the Worker rather than from public/, so there is no file for
   anyone to find by guessing asset names. */
export function adminPage(path) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>console</title>
<style>
:root{color-scheme:dark;--bg:#080b0f;--card:#11161e;--line:#1e2733;--ink:#e8eef6;--dim:#8b98a8;--up:#2bd46e;--dn:#ff4d5e;--gold:#ffc93c}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:500 14px/1.45 ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif;padding:20px}
h1{font-size:15px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);margin:0 0 18px}
h2{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);margin:0 0 10px}
.wrap{max-width:1000px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:14px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.stat{background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:10px;padding:12px}
.stat u{display:block;text-decoration:none;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);margin-bottom:5px}
.stat b{font-size:19px;font-variant-numeric:tabular-nums}
input,button,select{font:inherit;border-radius:9px;border:1px solid var(--line);background:#0d1117;color:var(--ink);padding:9px 11px}
button{cursor:pointer;font-weight:700;background:#1b2431}
button.go{background:linear-gradient(180deg,#8ff7b4,#25c464);color:#05210f;border:0}
button.bad{border-color:#5a2029;color:#ff9aa4}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:7px 8px;border-bottom:1px solid rgba(255,255,255,.04);font-variant-numeric:tabular-nums}
.up{color:var(--up)}.dn{color:var(--dn)}.dim{color:var(--dim)}
/* in view wherever the page is scrolled: it was a line at the very bottom,
   gone after four seconds, so every button looked as if it did nothing */
#msg{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:20;max-width:min(560px,calc(100vw - 32px));padding:11px 38px 11px 14px;border-radius:12px;
  background:#1b2431;border:1px solid #2f7a50;color:#d9ffe8;font-weight:600;box-shadow:0 10px 30px rgba(0,0,0,.5);overflow-wrap:anywhere}
#msg.bad{border-color:#a33a47;color:#ffd1d6;background:#2a161b}
#msg button{position:absolute;right:4px;top:4px;background:none;border:0;padding:6px 9px;color:inherit}
#tabs{position:sticky;top:0;z-index:10;display:flex;gap:6px;overflow-x:auto;margin:0 0 14px;padding:10px 0;background:var(--bg)}
#tabs button{flex:none;font-weight:600}
#tabs button[aria-selected=true]{background:#1f6f4a;border-color:#1f6f4a}
#tabs i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--dn);margin-left:6px;vertical-align:middle}
#attn{border-color:#5b4a1d}
#attn .row{justify-content:space-between;flex-wrap:nowrap}
.res{margin-top:8px;font-weight:600;overflow-wrap:anywhere}.res.ok{color:#6fe3a4}.res.bad{color:#ff9aa4}
#asOf{white-space:nowrap;margin-right:4px}
#oTpl{background:#0d1117;color:inherit;border:1px solid var(--line,#26303c);border-radius:10px;padding:10px;font:inherit}
/* a wide table scrolls inside its card, never the page */
@media (max-width:760px){.card>div>table,.card>div>div>table{display:block;overflow-x:auto}}
[hidden]{display:none!important}
#login{max-width:340px;margin:12vh auto}
.hide{display:none}
code{background:#0d1117;border:1px solid var(--line);border-radius:6px;padding:1px 6px;font-size:12px}
h3{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);margin:14px 0 6px;font-weight:600}
.tscroll{overflow:auto;max-height:460px;margin-top:8px;border:1px solid var(--line);border-radius:10px}
.tscroll table th{position:sticky;top:0;background:var(--card);z-index:1}
.tscroll td{white-space:nowrap}
.two{display:grid;gap:14px;grid-template-columns:1fr}
@media(min-width:760px){.two{grid-template-columns:1fr 1fr}}
.hb{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:center;font-size:13px;padding:4px 0}
.hb i{grid-column:1/-1;display:block;height:5px;border-radius:3px;background:linear-gradient(90deg,#25c464,#8ff7b4)}
.hb.gold i{background:linear-gradient(90deg,#c98a12,#ffc93c)}
.days{display:flex;align-items:flex-end;gap:2px;height:70px;margin-top:6px}
.days b{flex:1;min-width:3px;background:#25c464;border-radius:2px 2px 0 0;opacity:.85;position:relative}
.days b:hover{opacity:1;background:#8ff7b4}
.sub{font-size:11px;color:var(--dim)}
.pill{display:inline-block;font-size:11px;padding:1px 7px;border-radius:99px;border:1px solid var(--line)}
#gMinSay b{font-size:inherit;color:var(--ink)}
.mini{padding:3px 9px;font-size:11.5px;font-weight:600;border-radius:7px}.acts{display:flex;gap:5px;flex-wrap:wrap;margin-top:5px}
.ask{margin-top:7px;padding:9px 11px;border:1px solid #5a2029;border-radius:10px;background:#1a1216;white-space:normal;min-width:250px;max-width:360px}
.pill.up{border-color:#1d5b36}.pill.gold{color:var(--gold);border-color:#5b4a1d}
${COMPOSER_CSS}</style></head><body>

<div id="login" class="card">
  <h2>console</h2>
  <input id="pw" type="password" placeholder="password" style="width:100%" autocomplete="current-password">
  <div class="row"><button class="go" id="in" style="flex:1">Open</button></div>
  <div id="lmsg" class="dim" style="font-size:12px;margin-top:8px"></div>
</div>

<div id="app" class="wrap hide">
  <div style="display:flex;align-items:center;gap:10px;justify-content:space-between"><h1 style="margin:0">pumpbubble console</h1>
    <span><span class="dim" id="asOf" style="font-size:12px"></span> <button id="reload">Refresh</button></span></div>
  <div id="tabs" role="tablist"></div>
  <div id="down" hidden style="margin:0 0 14px;padding:10px 12px;border:1px solid #ff9aa4;border-radius:10px;color:#ffd1d6;background:rgba(255,80,100,.08)"></div>
  <div class="card" id="attn" hidden><h2>Needs attention</h2><div id="attnList"></div></div>

  <div class="card" data-tab="site">
    <h2>Ready posts</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      On the map, pick a tab and press <b>Share top 10</b>: this browser gets the full post for the
      official account — @handles, amounts, link — with Copy post and Post on X. Visitors never see it.</p>
    <div class="row"><span id="opState" class="dim"></span>
      <a href="/?source=traders" target="_blank" rel="noopener" style="text-decoration:none;padding:7px 12px;border-radius:9px;font-weight:700;background:linear-gradient(180deg,#8ff7b4,#25c464);color:#05210f">Open Traders</a>
      <button id="opOff">Turn off in this browser</button></div>
  </div>

  <div class="card" data-tab="home"><h2>Money</h2><div class="grid" id="money"></div></div>
  <div class="card" data-tab="home"><h2>Cloudflare, today</h2><div class="dim">The free plan's daily limits. When either runs out, buy alerts and this console stop until 00:00 UTC.</div><div id="spend"></div></div>
  <div class="card" data-tab="home"><h2>Revenue — every place money lands</h2><div id="revenue"></div></div>
  <div class="card" data-tab="home"><h2>Orders &amp; payments</h2><div id="orders"></div></div>
  <div class="card" data-tab="home"><h2>Traffic</h2><div class="grid" id="traffic"></div></div>
  <div class="card" data-tab="home"><h2>Tabs people open, 7 days</h2><div class="dim">Visits that opened each tab. The map a visit starts on is not counted.</div><div id="tabsUsed" style="margin-top:10px"></div></div>
  <div class="card" data-tab="home"><h2>Share popup, 7 days</h2><div class="dim">It asks after a boost, an ad, a run of taps or a few minutes of use. Whether they then posted, X does not tell us.</div><div class="grid" id="askUsed" style="margin-top:10px"></div></div>
  <div class="card" data-tab="site"><h2>Feeds</h2><div id="feeds"></div>
    <h2 style="margin-top:16px">Which source each feed reads</h2>
    <div class="dim">Auto uses the main source and moves to the backup when it refuses. Pick one to pin it. A change reaches visitors in a minute or two.</div>
    <div id="switches"></div></div>

  <div class="card" data-tab="bot"><h2>Solana buy alerts</h2><div id="alerts"></div>
    <div class="row" style="margin-top:10px">
      <input id="rpcUrl" type="password" autocomplete="off" spellcheck="false" placeholder="paste the https link here" style="flex:2">
      <button id="rpcSave">Test and save</button> <button class="bad hide" id="rpcClear">Remove link</button></div>
    <div id="rpcMsg" role="status" style="margin-top:8px;font-weight:600"></div>
    <div class="dim" id="rpcHelp" style="margin-top:8px">The free public sources refuse the bot, so it needs a link of its own. Free, no card:
      <a href="https://console.chainstack.com/sign-up" target="_blank" rel="noopener">sign up at Chainstack</a> (free Developer plan), create a project, add a <b>Solana Mainnet</b> node,
      open it, and under <b>Access and credentials</b> copy the <b>HTTPS</b> link. Paste it here. It is tested before it is saved, used for buy alerts only, and never shown again.</div></div>

  <div class="card" data-tab="map" id="cardCharts"><h2>Charts: add what happened</h2>
    <div class="dim">The Fed, US inflation, jobs and company results add themselves. World news does not: add it here and it is on the chart in a few minutes.</div>
    <div id="cvGaps" style="margin:10px 0"></div>
    <div class="row"><input id="cvD" type="date" aria-label="Day" style="flex:0 0 150px">
      <input id="cvT" maxlength="90" placeholder="what happened, one line" style="flex:3"></div>
    <div class="row" style="margin-top:8px"><input id="cvX" maxlength="200" placeholder="one more line (optional)" style="flex:3">
      <input id="cvU" type="url" placeholder="link to the news, https://…" style="flex:2"></div>
    <div class="row" id="cvA" style="margin-top:8px;flex-wrap:wrap;gap:6px 14px"></div>
    <div class="row" style="margin-top:8px"><select id="cvC" aria-label="Kind"></select>
      <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="cvP" style="width:auto"> came out after New York closed (4 pm)</label>
      <button class="go" id="cvSave">Add to the charts</button></div>
    <div id="cvMsg" role="status" style="margin-top:8px;font-weight:600"></div>
    <div id="cvList" style="margin-top:10px"></div></div>

  <div class="card" data-tab="map">
    <h2>Ad rail</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      Four slots. Yours come first, then slots won in Tap wars, then trending fills what is left.
      A slot whose time is up disappears by itself.</p>
    <div id="ads"></div>
    <div class="row">
      <input id="aTitle" placeholder="title" style="width:120px">
      <input id="aSub" placeholder="subtitle" style="width:150px">
      <input id="aUrl" placeholder="https://…" style="flex:1;min-width:200px">
      <input id="aImg" placeholder="image url (optional)" style="flex:1;min-width:180px">
      <select id="aHours" class="dur"></select>
      <button class="go" id="aAdd">Save slot</button>
      <button id="aCancel" class="hide">Cancel edit</button>
    </div>
  </div>

  <div class="card" data-tab="map">
    <h2>Bubbles on the map</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      Gold bubbles you place, on every tab. Size is what the bubble's face will say. Any chain —
      paste the contract. Paid boosts from buyers are listed here too.</p>
    <div id="boosts"></div>
    <div class="row">
      <input id="bMint" placeholder="contract address — any chain" style="flex:1;min-width:240px">
      <select id="bSize">
        <option value="1.5">size ×1.5</option><option value="2">size ×2</option>
        <option value="3" selected>size ×3</option><option value="4">size ×4</option><option value="6">size ×6 (max)</option>
      </select>
      <select id="bHours" class="dur"></select>
      <button class="go" id="bAdd">Save bubble</button>
    </div>
  </div>

  <div class="card" data-tab="map">
    <h2>Hidden from the map</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      Off every tab, the rail and the share cards — for scams, spam, or anything you do not want shown.</p>
    <div id="hidden"></div>
    <div class="row">
      <input id="hCa" placeholder="contract address" style="flex:1;min-width:240px">
      <input id="hNote" placeholder="note (optional)" style="width:180px">
      <button class="bad" id="hAdd">Hide</button>
    </div>
  </div>

  <div class="card" data-tab="map">
    <h2>Tap wars</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">Only coins whose group runs the bot, or that bought something in the last 7 days, can win. Free gold and free ads last 3 hours, once a round.</p>
    <div id="arena"></div>
    <div class="row">
      <span class="dim">Take coins off the board after</span>
      <input id="tIdle" style="width:70px" inputmode="numeric">
      <span class="dim">hours without a tap · a group needs</span>
      <input id="tMembers" style="width:70px" inputmode="numeric">
      <span class="dim">members to win</span>
      <button class="go" id="tIdleSave">Save</button>
    </div>
  </div>

  <div class="card" data-tab="map">
    <h2>Our token</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      The one contract address the header strip names as official. Ticker and name are read from pump.fun.</p>
    <div id="ourtoken"></div>
    <div class="row">
      <input id="tMint" placeholder="mint" style="flex:1;min-width:240px">
      <button class="go" id="tSet">Set</button>
      <button id="tClear">Clear</button>
    </div>
  </div>

  <div class="card" data-tab="map">
    <h2>Pinned tokens</h2>
    <p class="dim" style="font-size:12px;margin:0 0 8px">
      Forces a token onto a chain map even when discovery has not reached it.</p>
    <div id="seeds"></div>
    <div class="row">
      <select id="sChain"><option value="base">base</option><option value="robinhood">robinhood</option></select>
      <input id="sAddr" placeholder="0x…" style="flex:1;min-width:280px">
      <button class="go" id="sAdd">Pin</button>
    </div>
  </div>

  <div class="card" data-tab="site">
    <h2>X poster</h2>
    <div id="xbot"></div>
  </div>

  <div class="card" data-tab="bot">
    <h2>Telegram bot</h2>
    <div id="tg"></div>
  </div>

  <div class="card" data-tab="bot">
    <h2>Buy wars</h2>
    <div class="dim" style="font-size:12px;margin-bottom:6px">Once a day at 18:00 UTC every group with a ranked coin gets its place by number of buyers and in Tap wars, with a picture, a Tap and a Boost button. Nothing is sent until you turn it on. Admins can turn it off for their group in /settings. The ranking is at <a href="/wars" target="_blank" rel="noopener">/wars</a>.</div>
    <div id="wars">loading…</div>
    <div class="row"><input id="wTo" placeholder="your Telegram @username or id" autocomplete="off" spellcheck="false" style="flex:1;min-width:200px">
      <button id="wPrev">Send me a preview</button><button id="wOff">…</button></div>
    <div class="res" id="wMsg" role="status"></div>
  </div>

  <div class="card" data-tab="bot">
    <h2>Tap wars and offers, to groups</h2>
    <div class="dim" style="font-size:12px;margin-bottom:6px">For groups that do not get the Buy wars post: a reminder every 3 days, taking turns (Tap wars, a boost, Tap wars, a map ad). For every group: a message when its token wins in Tap wars, or is passed while its members are playing, one a day at most. Admins can turn these off in /settings. Nothing is sent until you turn it on.</div>
    <div id="posts">loading…</div>
    <div class="row"><button id="pPrev">Send me a preview</button><button id="pOff">…</button><span class="dim" style="font-size:12px">goes to the @username or id in the Buy wars box</span></div>
    <div class="res" id="pMsg" role="status"></div>
  </div>

  <div class="card" data-tab="bot">
    <h2>Groups — where the bot is, who added it, when</h2>
    <div class="dim" style="font-size:12px;margin-bottom:6px">Every group that added the bot. <b style="color:var(--gold)">Not set up</b> means an admin added it and never ran /setup — those are the ones worth a message.
      <b>On DM list</b> is how many people that group's captcha brought onto your list (only when the captcha verifies in private chat — Telegram lets a bot DM only people who pressed Start).</div>
    <div class="stat" style="margin-bottom:10px">
      <div class="row" style="margin-top:0"><b style="font-size:14px">Smallest group that gets buy alerts</b>
        <input id="gMin" style="width:84px" inputmode="numeric" aria-label="members"><span class="dim">members</span><button class="go" id="gMinSave">Save</button></div>
      <div class="dim" id="gMinSay" style="font-size:12px;margin-top:6px"></div>
      <div id="gBlocks"></div>
    </div>
    <div class="stat" id="gCap" style="margin-bottom:10px" hidden></div>
    <div class="row" style="margin-top:0">
      <button id="gRefresh">Refresh</button>
      <select id="gStatus"><option value="">every group</option><option value="tracking">tracking</option><option value="paused">paused</option><option value="small">small groups</option><option value="not set up">not set up</option><option value="removed">removed</option></select>
      <input id="gFind" placeholder="filter: group, @username, token, who added it" style="flex:1;min-width:180px">
      <button id="gCsv">Export CSV</button>
      <button class="go" id="gSay">Write to these groups</button>
    </div>
    <div class="dim" id="gSum" style="margin-top:6px"></div>
    <div class="tscroll"><table id="gTable"></table></div>
    <h3>History — every add, removal and promotion, newest first</h3>
    <div class="tscroll" style="max-height:320px"><table id="gEvents"></table></div>
  </div>

  <div class="card" data-tab="bot">
    <h2>Outreach — projects to invite to the bot</h2>
    <div class="dim" style="font-size:12px;margin-bottom:6px">Graduated pump.fun coins with a live community (traded in the last 30 minutes, 2 hours to 30 days old, $50K–$50M, backed) that list a Telegram or X link and do not run our bot yet. Telegram first. <b>Best channel: a public reply on their X post or community</b> — an unrequested promotional DM needs prior consent under Polish law (Art. 398 PKE); DM only where a project asks for partnership messages. One message per project; never post into their group. <b>Check the link is the coin's own</b> — copycats paste a real project's Telegram (a pump.fun "NOS" listed Nosana's).</div>
    <div class="row" style="margin-top:0"><button id="oRefresh">Refresh</button><span class="dim" id="oSum"></span>
      <label class="dim" style="margin-left:auto"><input type="checkbox" id="oHideDone"> hide contacted</label></div>
    <div class="dim" style="font-size:12px;margin-top:8px">Message — <b>{sym}</b> becomes the ticker. Edits are kept in this browser.</div>
    <textarea id="oTpl" rows="3" style="width:100%;margin-top:4px"></textarea>
    <div style="overflow-x:auto;margin-top:8px"><table id="oTable"></table></div>
  </div>

${COMPOSER_HTML}
  <div class="card" data-tab="dm">
    <h2>DM list — everyone you can message</h2>
    <div class="dim" style="font-size:12px;margin-bottom:8px">Everyone who pressed Start on the bot: from the menu, a shop or boost link, or by verifying to join a group in private chat.
      Each was told at that Start that pumpbubble sends updates and promotions; every DM carries Unsubscribe. Telegram lets a bot message nobody else.</div>
    <div class="grid" id="aStats"></div>
    <div class="two">
      <div><h3>Where they came from</h3><div id="aSrc" class="dim">—</div></div>
      <div><h3>Groups whose captcha brought them</h3><div id="aVia" class="dim">—</div></div>
    </div>
    <h3>Joined per day — last 30 days</h3>
    <div class="days" id="aDays"></div>
    <div class="row" style="justify-content:space-between;margin-top:2px"><span class="sub" id="aDay0"></span><span class="sub" id="aDayTip"></span><span class="sub">today</span></div>
  </div>

  <div class="card" data-tab="dm">
    <h2>Who is on the list</h2>
    <div class="row" style="margin-top:0">
      <button id="uNewest">Newest</button><button id="uAll">Everyone, by id</button>
      <select id="uSrc"><option value="">every source</option></select>
      <input id="uFind" placeholder="name, @username or id — Enter searches the whole list" style="flex:1;min-width:200px">
      <button id="uCsv">Export CSV</button>
    </div>
    <div class="tscroll" style="max-height:440px"><table id="uTable"></table></div>
    <div class="row"><button id="uMore" class="hide">Load more</button><span class="dim" id="uSum"></span></div>
  </div>

  <div class="card" data-tab="dm">
    <h2>Smart money channel</h2>
    <div class="dim" style="margin-bottom:6px">A public Telegram channel where the bot posts new positions of 1 SOL or more by pump.fun's ${SMART_WATCH} best traders by profit banked, with ⚡ Copy buy — the free feed that brings people to the bot. Make the bot an admin of the channel, then put its @username here (empty to switch off).</div>
    <div class="row"><input id="chName" placeholder="@yourchannel" style="flex:1"><button class="go" id="chSave">Save channel</button></div>
    <h2 style="margin-top:16px">Paid DM blasts</h2>
    <div class="dim" style="margin-bottom:6px">Bought in the bot's shop. Nothing goes out until you approve it — decline anything you would not put your name on, and refund the payer.</div>
    <div id="dmReviews"></div>
  </div>

</div>
<div id="msg" role="status" aria-live="polite" hidden></div>

<script>
const BASE=${JSON.stringify(path)};
let PW='';
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const money=n=>n>=1e6?'$'+(n/1e6).toFixed(2)+'M':n>=1e3?'$'+(n/1e3).toFixed(1)+'K':'$'+(+n||0).toFixed(2);
let D=null, EDIT_AD='';
const DUR=[[1,'1 hour'],[6,'6 hours'],[24,'24 hours'],[72,'3 days'],[168,'7 days'],[720,'30 days'],[0,'until removed']];
/* how long something still shows; a century out is how "forever" was written */
const left=u=>{if(!u||u-Date.now()>50*365*864e5)return 'always';const ms=u-Date.now();if(ms<=0)return 'expired';
  const h=ms/36e5;return h>=48?Math.round(h/24)+' days left':h>=1?Math.floor(h)+'h '+Math.round((h%1)*60)+'m left':Math.max(1,Math.round(ms/6e4))+'m left'};
/* the size the bubble's face prints — the same curve the map uses */
const face=b=>b.size>1?String(b.size):(1+Math.min(5,0.1233*Math.pow(+b.usd||0,0.637))).toFixed(1);
document.querySelectorAll('select.dur').forEach(s=>{s.innerHTML=DUR.map(([h,l])=>'<option value="'+h+'"'+(h===24?' selected':'')+'>show '+l+'</option>').join('')});

async function api(action,body){
  const r=await fetch(BASE+'/api',{method:'POST',
    headers:{'authorization':'Bearer '+PW,'content-type':'application/json'},
    body:JSON.stringify({action,...(body||{})})});
  if(r.status===401){throw new Error('unauthorised')}
  const j=await r.json();
  if(!j.ok)throw new Error(j.error||'failed');
  return j;
}
/* Mass DM: the send runs in the bot's own Durable Object at Telegram's rate,
   so this page only starts it and watches — closing the tab stops nothing. */
let DM={count:0};
const SRC={start:'pressed Start',chat:'messaged the bot',v:'group captcha',boost:'boost link',optin:'old opt-in list',ad:'ad link',buy:'buy link',
  track:'wallet tracker link',setup:'setup link',launch:'Launch Kit',help:'help link','?':'unknown'};
const srcName=k=>SRC[k]||k;
const segLabel=g=>!g?'everyone':[g.src?'from '+srcName(g.src):'',g.via?'via '+titleOf(g.via):'',g.days?'joined in the last '+(g.days===1?'24 hours':g.days+' days'):''].filter(Boolean).join(', ');
let dmT=0;
async function dmLoad(){
  try{
    const r=await api('dm.status');DM=r;
    $('dmCount').textContent=(r.count||0).toLocaleString()+' people on the list';
    const going=cmp.status(r);
    $('dmReviews').innerHTML=(r.reviews||[]).slice().reverse().map(a=>'<div class="row" style="justify-content:space-between;border-top:1px solid var(--line);padding:6px 0">'
      +'<span><b>'+esc(a.title)+'</b> '+esc(a.name||'')+' · $'+esc(a.usd)+' · '+esc((+a.sol||0).toFixed(4))+' SOL from '+esc(String(a.payer||'').slice(0,6))+'… · <a href="'+esc(a.url)+'" target="_blank" rel="noopener">token</a></span>'
      +(a.status==='review'?'<span><button class="go" data-dmok="'+esc(a.id)+'">Approve &amp; send</button> <button class="go" data-dmno="'+esc(a.id)+'">Decline</button></span>':'<span class="dim">'+esc(a.status)+'</span>')
      +'</div>').join('')||'<span class="dim">none yet</span>';
    clearTimeout(dmT);if(going)dmT=setTimeout(dmLoad,2500);
  }catch(e){$('dmCount').textContent=e.message}
}
/* who a send goes to: everyone, or one slice of the list — the count is read
   off the records before anything is sent */
let SEG=null,SEGN=0;
async function segCount(){
  SEG=null;try{SEG=JSON.parse($('dmSeg').value||'null')}catch(_){}
  $('dmSegN').textContent='…';
  try{SEGN=(await api('dm.segCount',{seg:SEG})).count||0;$('dmSegN').textContent=SEGN.toLocaleString()+(SEGN===1?' person':' people')}
  catch(e){SEGN=0;$('dmSegN').textContent=e.message}
  cmp.sync();
}
$('dmSeg').onchange=segCount;
$('chSave').onclick=async()=>{try{const r=await api('tg.channel',{channel:$('chName').value});say(r.channel?'posting to '+(r.channel.username?'@'+r.channel.username:r.channel.title):'channel off')}catch(e){say(e.message,true)}};

/* Groups: the ones tracking a token, the ones that added the bot and never
   set it up, and the ones that removed it — who added each one and when, how
   many people its captcha brought onto the DM list, and the history of every
   add and removal. Names and member counts are Telegram's own, read live. */
const ago=t=>{if(!t)return '—';const s=(Date.now()-t)/1000;
  return s<3600?Math.max(1,Math.round(s/60))+'m ago':s<86400?Math.round(s/3600)+'h ago':Math.round(s/86400)+'d ago'};
const when=t=>{if(!t)return '—';const d=new Date(t);return d.toLocaleString(undefined,{day:'numeric',month:'short',...(d.getFullYear()===new Date().getFullYear()?{}:{year:'numeric'}),hour:'2-digit',minute:'2-digit'})};
const whenCell=t=>t?esc(when(t))+'<div class="sub">'+esc(ago(t))+'</div>':'<span class="dim">—</span>';
let GR={groups:[],events:[]},GL=null,GASK='';
const first=(...a)=>{a=a.filter(Boolean);return a.length?Math.min(...a):0};
const titleOf=id=>{const g=GR.groups.find(x=>String(x.id)===String(id))||GR.events.find(x=>String(x.id)===String(id));
  return g&&g.title?g.title:'group '+id};
const tgLink=(u,label)=>u?'<a href="https://t.me/'+esc(u)+'" target="_blank" rel="noopener">'+label+'</a>':label;
const byCell=b=>!b?'<span class="dim">—</span>':(b.user?tgLink(b.user,'@'+esc(b.user)):esc(b.name||'—'))
  +'<div class="sub">'+(b.user&&b.name?esc(b.name)+' · ':'')+'id '+esc(b.id)+(b.id?' <button data-uid="'+esc(b.id)+'" style="padding:1px 6px;font-size:10px">use for test</button>':'')+'</div>';
function grpRows(){
  const st=$('gStatus').value,f=$('gFind').value.trim().toLowerCase().replace(/^[@$]/,'');
  return GR.groups.filter(x=>(!st||(st==='small'?x.status!=='removed'&&x.members!=null&&x.members<gSmall():x.status===st))&&(!f||[x.title,x.username,String(x.id),x.token&&x.token.sym,x.by&&x.by.user,x.by&&x.by.name].some(v=>String(v||'').toLowerCase().includes(f))));
}
/* the size the operator is thinking of: the one typed, else the one saved, else ten */
const gSmall=()=>{const v=$('gMin').value.trim();return +v>0?+v:(GL&&GL.min)||10};
function limRender(){
  if(!GL)return;
  const n=gSmall(),run=GR.groups.filter(x=>x.status==='tracking'),under=run.filter(x=>x.members!=null&&x.members<n&&!x.keep&&Date.now()-first(x.addedAt,x.setupAt)>3*864e5),un=run.filter(x=>x.members==null).length,off=GR.groups.filter(x=>x.off==='small').length;
  $('gStatus').querySelector('[value=small]').textContent='under '+n.toLocaleString()+' members';
  const names=under.slice(0,6).map(x=>esc(x.token?'$'+String(x.token.sym).replace(/^\\$+/,''):x.title)).join(', ')+(under.length>6?', …':''),same=GL.min>0&&n===GL.min;
  $('gMinSay').innerHTML=(GL.min?'<b>On, under '+GL.min.toLocaleString()+'.</b> '+off+' paused now.':'<b>Off.</b>')
    +(same&&!under.length?'':' '+(same?'Next':'At '+n.toLocaleString()+' it pauses')+': '+(under.length?names:'none')+'.')+(un?' '+un+' not counted yet.':'')
    +'<br>New groups get 3 days to grow. A coin that bought a boost or an ad this week is never paused.';
  const b=GL.groups.map(x=>['group',x.id,x.title||'group '+x.id,x.at]).concat(GL.users.map(x=>['person',x.id,x.user?'@'+x.user:x.name||'id '+x.id,x.at]));
  $('gBlocks').innerHTML=b.length?'<div class="sub" style="margin-top:9px">Blocked</div>'+b.map(x=>'<div class="row" style="margin-top:4px"><span>'+esc(x[2])+' <span class="dim">'+x[0]+' · '+esc(ago(x[3]))+'</span></span><button class="mini" data-gunblock="'+esc(x[1])+'">Unblock</button></div>').join(''):'';
}
/* the captcha is how a group's new members reach the DM list: who has it, and who could be asked */
function capRender(){
  const run=GR.groups.filter(x=>x.status==='tracking'),c=s=>run.filter(x=>s.includes(x.captcha)),on=c(['private','in group']),ask=c(['off','waits']),say=(n,w)=>n?n+w:'';
  $('gCap').hidden=!run.length;
  const rest=[say(c(['in group']).length,' check inside the group, which adds nobody to your list'),say(c(['other']).length,' use another bot for it'),say(c(['no']).length,' turned it off')].filter(Boolean).join(' · ');
  $('gCap').innerHTML='<div class="row" style="margin-top:0"><b style="font-size:14px">Captcha: on in '+on.length+' of '+run.length+' groups</b>'+(ask.length?'<button class="go" id="gCapGo">Offer it to the other '+ask.length+'</button>':'')+'</div>'
    +'<div class="dim" style="font-size:12px;margin-top:6px">New groups get it by themselves. '+(ask.length?'The others can turn it on with one tap: the button opens the message, and you send it.':'')+(rest?'<br>'+rest+'.':'')+'</div>';
  if($('gCapGo'))$('gCapGo').onclick=()=>cmp.offer('🛡 Captcha');
}
function grpRender(){
  limRender();capRender();
  const g=GR.groups,n=s=>g.filter(x=>x.status===s).length,rows=grpRows();
  const members=g.filter(x=>x.status!=='removed').reduce((t,x)=>t+(x.members||0),0);
  const brought=g.reduce((t,x)=>t+(x.brought||0),0);
  $('gSum').textContent=g.length+' groups ever · '+n('tracking')+' tracking · '+(n('paused')?n('paused')+' paused · ':'')+n('not set up')+' not set up · '+n('removed')+' removed · '
    +members.toLocaleString()+' members in the ones read (20 more on each Refresh) · '+brought.toLocaleString()+' people on the DM list via their captchas';
  $('gTable').innerHTML=rows.length?'<tr><th>Group</th><th>Status</th><th title="% of reading: this coin&#39;s part of what the bot read from Solana today, out of one allowance all groups share">Token</th><th>Members</th><th>Captcha</th><th>On DM list</th><th>Added</th><th>Added by</th></tr>'+rows.map(x=>{
    const nm=esc(x.title||'(no title)');
    const name=(x.username?tgLink(x.username,nm):nm)+'<div class="sub">'+(x.username?'@'+esc(x.username)+' · ':'')+(x.members!=null?x.members.toLocaleString()+(x.members===1?' member':' members'):esc(x.type||'group'))+' · <code>'+esc(x.id)+'</code>'+(x.news===false&&x.status!=='removed'?' · turned our posts off':'')+'</div>'
      +(x.status==='removed'?'':String(GASK)===String(x.id)?'<div class="ask">Take the bot out of this group? Its alerts stop at once.<div class="acts"><button class="mini bad" data-gout="'+esc(x.id)+'">Remove</button><button class="mini bad" data-gout="'+esc(x.id)+'" data-block="1">Remove and block</button><button class="mini" data-gask="">Cancel</button></div>'
        +'<div class="sub" style="margin-top:6px">Block: this group'+(x.by&&(x.by.user||x.by.name)?' and '+esc(x.by.user?'@'+x.by.user:x.by.name)+', who added it,':'')+' cannot add the bot again.</div></div>'
      :'<div class="acts">'+(x.status==='paused'?'<button class="mini" data-gon="'+esc(x.id)+'">Resume</button>':x.status==='tracking'?'<button class="mini" data-goff="'+esc(x.id)+'">Pause</button>':'')
        +(x.news===false||x.status==='paused'?'':'<button class="mini" data-gsay="'+esc(x.id)+'">Write</button>')+'<button class="mini bad" data-gask="'+esc(x.id)+'">Remove</button></div>');
    const st=x.status==='tracking'?'<span class="pill up">tracking</span>'+(x.setupAt?'<div class="sub">set up '+esc(ago(x.setupAt))+'</div>':'')
      :x.status==='paused'?'<span class="pill">paused</span><div class="sub">'+(x.off==='small'?'too small':'by you')+(x.offAt?' · '+esc(ago(x.offAt)):'')+'</div>'
      :x.status==='not set up'?'<span class="pill gold">not set up</span>':'<span class="pill">removed</span>'+(x.leftAt?'<div class="sub">'+esc(when(x.leftAt))+'</div>':'');
    const tok=x.token?'$'+esc(x.token.sym||'?')+'<div class="sub">'+esc(x.token.chain)+(x.reads>=.005?' · '+Math.round(x.reads*100)+'% of reading':'')+'</div>':'<span class="dim">—</span>';
    const cap=x.captcha==='private'?'<span class="up">private chat</span>':x.captcha==='in group'?'<span style="color:var(--gold)">in group</span><div class="sub">brings nobody</div>':'<span class="dim">'+(x.captcha==='other'?'another bot</span><div class="sub">'+(/^\\w{4,32}$/.test(x.aside)?'@'+esc(x.aside):'')+'</div>':x.captcha==='waits'?'waits for rights</span>':x.captcha==='no'?'turned off</span>':'off</span>');
    return '<tr><td>'+name+'</td><td>'+st+'</td><td>'+tok+'</td><td>'+(x.members!=null?x.members.toLocaleString():'<span class="dim">—</span>')+'</td><td>'+cap+(x.welcome?'<div class="sub">welcome on</div>':'')+'</td>'
      +'<td>'+(x.brought?'<b>'+x.brought.toLocaleString()+'</b> <button data-segvia="'+esc(x.id)+'" style="padding:1px 6px;font-size:10px">DM them</button>':'<span class="dim">0</span>')+'</td>'
      +'<td>'+whenCell(first(x.addedAt,x.setupAt))+'</td><td>'+byCell(x.by)+'</td></tr>'}).join('')
    :'<tr><td class="dim">'+(g.length?'no group matches':'no groups yet')+'</td></tr>';
  const what=e=>e.status==='left'?'<span class="dn">removed the bot</span>':e.status==='kicked'?'<span class="dn">kicked the bot</span>'
    :e.status==='administrator'?(e.was==='member'?'made the bot admin':'<span class="up">added the bot as admin</span>')
    :e.status==='member'?(e.was==='administrator'?'took admin away':'<span class="up">added the bot</span>'):esc(e.status);
  $('gEvents').innerHTML=GR.events.length?'<tr><th>When</th><th>What</th><th>Group</th><th>Who</th></tr>'+GR.events.map(e=>
    '<tr><td>'+whenCell(e.at)+'</td><td>'+what(e)+'</td><td>'+(e.username?tgLink(e.username,esc(e.title||'group')):esc(e.title||'group'))+'<div class="sub"><code>'+esc(e.id)+'</code></div></td>'
    +'<td>'+(e.by?byCell({id:e.by,name:e.byName,user:e.byUser}):e.byName?esc(e.byName):'<span class="dim">—</span>')+'</td></tr>').join('')
    :'<tr><td class="dim">nothing recorded yet — every add and removal from now on lands here</td></tr>';
}
async function grpLoad(fresh){
  try{
    const r=await api('tg.groups',{fresh:!!fresh});
    GR={groups:r.groups||[],events:r.events||[]};GL=r.limits||null;if(GL&&document.activeElement!==$('gMin'))$('gMin').value=GL.min||'';grpRender();aRender();cmp.groups();
  }catch(e){$('gSum').textContent=e.message}
}
$('gRefresh').onclick=()=>grpLoad(true);
$('gSay').onclick=()=>cmp.toGroups(grpRows().filter(x=>x.status!=='removed').map(x=>x.id));
$('gStatus').onchange=grpRender;
$('gMin').oninput=grpRender;
$('gMinSave').onclick=()=>busy($('gMinSave'),'Saving…',async()=>{const v=$('gMin').value.trim().replace(/[ ,]/g,'');if(v&&!/^\\d+$/.test(v))return say('Put a number of members, or 0 for no limit.',true);
  try{const r=await api('grp.min',{min:+v||0});GL=r.limits;$('gMin').value=GL.min||'';grpRender();
  say(GL.min?'Saved. Groups under '+GL.min.toLocaleString()+' members are paused over the next few minutes.':'Saved. No limit: paused small groups come back over the next few minutes.')}catch(e){say(e.message,true)}});
/* pause, resume, take out: done on the server first, then shown, without asking for the whole list again */
async function grpDo(b,act,id,word,x){const g=GR.groups.find(y=>String(y.id)===String(id));if(!g)return;
  await busy(b,word,async()=>{const r=await api(act,{id,...x});g.status=r.status;GL=r.limits||GL;GASK='';
    if(act==='grp.pause'){g.off='op';g.offAt=Date.now()}else{delete g.off;if(act==='grp.resume')g.keep=true;else g.leftAt=Date.now()}});
  grpRender();cmp.groups();
  const n=g.title||'the group';
  say(act==='grp.pause'?'Paused in '+n+'. The bot stays there and posts nothing.':act==='grp.resume'?'Alerts are back on in '+n+'.':'The bot left '+n+(x&&x.block?', and cannot be added there again.':'.'))}
$('gFind').oninput=grpRender;
/* a spreadsheet of what the table holds, in this browser — nothing is uploaded */
function csv(name,head,rows){
  const q=v=>{v=v==null?'':String(v);return /[",\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  const text=[head].concat(rows).map(r=>r.map(q).join(',')).join('\\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+text],{type:'text/csv'}));
  a.download=name+'-'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}
const iso=t=>t?new Date(t).toISOString():'';
$('gCsv').onclick=()=>csv('pumpbubble-groups',['group id','title','username','type','status','token','chain','members','captcha','on DM list','added','set up','left','added by id','added by name','added by username'],
  grpRows().map(x=>[x.id,x.title,x.username,x.type,x.status,x.token&&x.token.sym,x.token&&x.token.chain,x.members,x.captcha,x.brought||0,iso(x.addedAt),iso(x.setupAt),iso(x.leftAt),x.by&&x.by.id,x.by&&x.by.name,x.by&&x.by.user]));

/* The list's shape: totals, where people came from, which groups brought
   them, joins per day — and the audiences a send can pick from. */
let AS=null;
async function aLoad(){
  try{const r=await api('dm.stats');AS={count:r.count||0,...(r.stats||{})};aRender()}
  catch(e){$('aStats').innerHTML='<div class="dim">'+esc(e.message)+'</div>'}
}
function aRender(){
  if(!AS)return;
  const day=d=>new Date(Date.now()-d*864e5).toISOString().slice(0,10),bd=AS.byDay||{};
  const since=d=>Object.entries(bd).filter(([k])=>k>=day(d)).reduce((n,[,v])=>n+v,0);
  const via=Object.entries(AS.byVia||{}).sort((a,b)=>b[1]-a[1]),src=Object.entries(AS.bySrc||{}).sort((a,b)=>b[1]-a[1]);
  $('aStats').innerHTML=stat('On the list',(AS.count||0).toLocaleString(),'up')+stat('Joined today',(bd[day(0)]||0).toLocaleString())
    +stat('Last 7 days',since(6).toLocaleString())+stat('Last 30 days',since(29).toLocaleString())
    +stat('Via group captcha',((AS.bySrc||{}).v||0).toLocaleString())+stat('Groups that brought people',via.length);
  const top=Math.max(1,...src.map(x=>x[1]));
  $('aSrc').innerHTML=src.length?src.map(([k,v])=>'<div class="hb"><span>'+esc(srcName(k))+'</span><b>'+v.toLocaleString()+'</b><i style="width:'+Math.max(2,v/top*100)+'%"></i></div>').join(''):'nobody yet';
  const topv=Math.max(1,...via.map(x=>x[1]));
  $('aVia').innerHTML=via.length?via.slice(0,15).map(([k,v])=>'<div class="hb gold"><span>'+esc(titleOf(k))+' <button data-segvia="'+esc(k)+'" style="padding:1px 6px;font-size:10px">DM them</button></span><b>'+v.toLocaleString()+'</b><i style="width:'+Math.max(2,v/topv*100)+'%"></i></div>').join('')
    :'none yet — a group brings people when its captcha verifies in private chat (on by default for captchas switched on from now)';
  const days=[];for(let d=29;d>=0;d--)days.push([day(d),bd[day(d)]||0]);
  const dm=Math.max(1,...days.map(x=>x[1]));
  $('aDays').innerHTML=days.map(([k,v])=>'<b title="'+esc(k)+': '+v+'" data-day="'+esc(k)+': '+v+' joined" style="height:'+(v?Math.max(4,v/dm*100):1)+'%"></b>').join('');
  $('aDay0').textContent=days[0][0];
  /* the audiences a send can pick, with what the list knows right now */
  const cur=$('dmSeg').value;
  const opt=(v,l)=>'<option value="'+esc(JSON.stringify(v))+'">'+esc(l)+'</option>';
  $('dmSeg').innerHTML=opt(null,'Everyone on the list ('+(AS.count||0).toLocaleString()+')')
    +opt({days:1},'Joined in the last 24 hours')+opt({days:7},'Joined in the last 7 days')+opt({days:30},'Joined in the last 30 days')
    +src.map(([k,v])=>opt({src:k},'Came from: '+srcName(k)+' ('+v.toLocaleString()+')')).join('')
    +via.map(([k,v])=>opt({via:+k},'Verified in: '+titleOf(k)+' ('+v.toLocaleString()+')')).join('');
  if(cur&&[...$('dmSeg').options].some(o=>o.value===cur))$('dmSeg').value=cur;
  $('uSrc').innerHTML='<option value="">every source</option>'+src.map(([k])=>'<option value="'+esc(k)+'">'+esc(srcName(k))+'</option>').join('');
  if(!SEGN)segCount();
}
$('aDays').onmouseover=e=>{const b=e.target.closest('[data-day]');$('aDayTip').textContent=b?b.dataset.day:''};


/* Outreach: who to invite, a message ready to copy, and which ones are done.
   "Done" lives in this browser only — nothing about it is stored on the server. */
const O_TPL_DEFAULT='{sym} holders would love this: a free buy bot for your Telegram — alerts with your GIF, a 🧠 tag when a top pump.fun trader buys, whale reactions and a captcha. 30-second setup, and {sym} starts with 101 free taps in Tap wars, where taps win a free ad slot or a golden bubble. pumpbubble.fun/bot';
const oStore=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(_){return null}};
let O={leads:[],done:{}};
try{O.done=JSON.parse(oStore('pb_out_done')||'{}')||{}}catch(_){O.done={}}
/* a template saved before 2026-12-21 still promised an hour of gold, a gift that ended on 10 December */
$('oTpl').value=(oStore('pb_out_tpl')||O_TPL_DEFAULT).replace('goes gold on pumpbubble.fun for an hour','starts with 101 free taps in Tap wars, where taps win a free ad slot or a golden bubble');
$('oTpl').oninput=()=>oStore('pb_out_tpl',$('oTpl').value);
$('oHideDone').onchange=()=>oRender();
const oMsg=l=>$('oTpl').value.split('{sym}').join('$'+l.sym);
const oUsd=n=>n>=1e6?'$'+(n/1e6).toFixed(1)+'M':n>=1e3?'$'+Math.round(n/1e3)+'K':'$'+Math.round(n||0);
function oRender(){
  const hide=$('oHideDone').checked;
  const rows=O.leads.filter(l=>!(hide&&O.done[l.mint]));
  const done=O.leads.filter(l=>O.done[l.mint]).length;
  $('oSum').textContent=O.leads.length+' projects · '+O.leads.filter(l=>l.telegram).length+' with Telegram · '+done+' contacted';
  $('oTable').innerHTML=rows.length?'<tr><th>Token</th><th>Mcap</th><th>24h vol</th><th>Age</th><th>Community</th><th></th><th></th></tr>'+rows.map(l=>{
    const tk='<a href="https://pump.fun/coin/'+encodeURIComponent(l.mint)+'" target="_blank" rel="noopener">$'+esc(l.sym)+'</a> <span class="dim">'+esc((l.name||'').slice(0,24))+'</span>';
    const links=[l.telegram?'<a href="'+esc(l.telegram)+'" target="_blank" rel="noopener">Telegram</a>':'',l.twitter?'<a href="'+esc(l.twitter)+'" target="_blank" rel="noopener">X</a>':'',l.website?'<a href="'+esc(l.website)+'" target="_blank" rel="noopener">site</a>':''].filter(Boolean).join(' · ');
    const age=l.ageH>=48?Math.round(l.ageH/24)+'d':Math.round(l.ageH)+'h';
    const dn=!!O.done[l.mint];
    return '<tr'+(dn?' style="opacity:.45"':'')+'><td>'+tk+'</td><td>'+esc(oUsd(l.mcap))+'</td><td>'+esc(l.vol?oUsd(l.vol):'—')+'</td><td>'+esc(age)+'</td><td>'+links+'</td>'
      +'<td><button class="go" data-ocopy="'+esc(l.mint)+'">Copy message</button></td>'
      +'<td><button data-odone="'+esc(l.mint)+'">'+(dn?'Undo':'Contacted')+'</button></td></tr>'}).join('')
    :'<tr><td class="dim">'+(O.leads.length?'all contacted — refresh later for new ones':'nothing matches right now — refresh in a while')+'</td></tr>';
}
async function oLoad(){
  try{const r=await api('outreach.leads');O.leads=r.leads||[];oRender()}
  catch(e){$('oSum').textContent=e.message}
}
$('oRefresh').onclick=oLoad;
$('oTable').onclick=async e=>{
  const c=e.target.closest('[data-ocopy]'),d=e.target.closest('[data-odone]');
  if(c){const l=O.leads.find(x=>x.mint===c.dataset.ocopy);if(!l)return;
    try{await navigator.clipboard.writeText(oMsg(l));c.textContent='Copied'}catch(_){prompt('Copy the message:',oMsg(l))}}
  if(d){const m=d.dataset.odone;if(O.done[m])delete O.done[m];else O.done[m]=Date.now();oStore('pb_out_done',JSON.stringify(O.done));oRender()}
};

/* The DM list itself: the newest first, everyone a page at a time, or a
   search across the whole list. */
let U={rows:[],next:'',mode:'newest'};
function uRender(){
  const f=U.mode==='search'?'':$('uFind').value.trim().toLowerCase().replace(/^@/,''),sf=$('uSrc').value;
  const rows=U.rows.filter(u=>(!sf||u.src===sf)&&(!f||(u.name||'').toLowerCase().includes(f)||(u.user||'').toLowerCase().includes(f)||String(u.id).includes(f)));
  $('uTable').innerHTML='<tr><th>Name</th><th>Username</th><th>Telegram id</th><th>Joined</th><th>Came from</th><th>Group</th></tr>'+rows.map(u=>
    '<tr><td>'+esc(u.name||'—')+'</td><td>'+(u.user?tgLink(u.user,'@'+esc(u.user)):'<span class="dim">—</span>')+'</td>'
    +'<td><code>'+esc(u.id)+'</code> <button data-uid="'+esc(u.id)+'" style="padding:2px 8px;font-size:11px">use for test</button></td>'
    +'<td>'+whenCell(u.at)+'</td><td class="dim">'+esc(srcName(u.src||'?'))+'</td><td class="dim">'+(u.via?esc(titleOf(u.via)):'—')+'</td></tr>').join('')
    +(rows.length?'':'<tr><td colspan="6" class="dim">'+(U.mode==='search'?'nobody on the list matches':'nobody here')+'</td></tr>');
  $('uSum').textContent=rows.length.toLocaleString()+' shown'+(U.mode==='newest'?' (the newest)':U.mode==='search'?' (searched the whole list)':'')+(DM.count?' · '+DM.count.toLocaleString()+' on the list':'')
    +' · names are kept from 1 Oct 2026; people who started earlier show theirs the next time they message the bot';
  $('uMore').classList.toggle('hide',!U.next||U.mode!=='all');
}
async function uLoad(mode,more){
  try{
    if(!more)U={rows:[],next:'',mode};
    const r=await api('dm.list',mode==='newest'?{newest:true,limit:300}:{after:more?U.next:'',limit:500});
    U.rows=U.rows.concat(r.rows||[]);U.next=r.next||'';uRender();
  }catch(e){$('uSum').textContent=e.message}
}
async function uSearch(){
  const q=$('uFind').value.trim();if(!q)return uLoad('newest');
  try{const r=await api('dm.search',{q});U={rows:r.rows||[],next:'',mode:'search'};uRender()}catch(e){$('uSum').textContent=e.message}
}
$('uNewest').onclick=()=>uLoad('newest');
$('uAll').onclick=()=>uLoad('all');
$('uMore').onclick=()=>uLoad('all',true);
$('uSrc').onchange=uRender;
$('uFind').oninput=()=>{if(U.mode!=='search')uRender()};
$('uFind').onkeydown=e=>{if(e.key==='Enter')uSearch()};
/* the whole list as a spreadsheet: read a thousand at a time, saved in this browser */
$('uCsv').onclick=async()=>{
  const b=$('uCsv');b.disabled=true;const all=[];let after='';
  try{
    for(let i=0;i<500;i++){const r=await api('dm.list',{after,limit:1000});all.push(...(r.rows||[]));b.textContent=all.length.toLocaleString()+'…';if(!r.next)break;after=r.next}
    csv('pumpbubble-dm-list',['telegram id','name','username','joined','came from','group id','group'],
      all.map(u=>[u.id,u.name,u.user,iso(u.at),srcName(u.src||'?'),u.via||'',u.via?titleOf(u.via):'']));
    say(all.length.toLocaleString()+' people exported');
  }catch(e){say(e.message,true)}
  b.disabled=false;b.textContent='Export CSV';
};
/* Buy wars: the last count, the switch, and the post itself to the operator first */
const warsShow=w=>{
  $('wOff').textContent=w.off?'Turn on':'Turn off';$('wOff').dataset.off=w.off?'1':'';
  $('wars').innerHTML=(w.off?'<b style="color:#ff9aa4">Off</b>: no group gets a post. ':'')
    +(w.day?'Last count '+esc(w.day)+': <b>'+w.coins+'</b> coins ranked · <b>'+w.sent+'</b> of '+w.groups+' groups posted'+(w.left?' · '+w.left+' to go':'')+(w.failed?' · <b style="color:#ff9aa4">'+w.failed+' refused</b> ('+esc(w.why)+')':'')
      +(w.top.length?'<br><span class="dim">'+w.top.map(r=>r.rank+'. $'+esc(r.sym)+' '+r.buyers).join(' · ')+'</span>':'')
    :'No count yet. The first one is at '+w.hour+':00 UTC.')};
const warsLoad=()=>api('wars.status').then(warsShow).catch(e=>{$('wars').textContent=e.message});
const warsSay=(t,ok)=>{const m=$('wMsg');m.textContent=t;m.className='res'+(ok==null?'':ok?' ok':' bad')};
$('wTo').value=oStore('pb_dm_test')||'';
$('wPrev').onclick=()=>busy($('wPrev'),'Sending…',async()=>{
  const id=$('wTo').value.trim();if(!id)return warsSay('Put your Telegram @username or id in the box first.',false);
  oStore('pb_dm_test',id);warsSay('Counting the buyers…');
  try{const r=await api('wars.preview',{id});warsSay('Sent to '+r.to+', as $'+r.sym+"'s group would see it ("+r.coins+' coins ranked)'+(r.picture?'.':', without the picture: it could not be drawn just now.'),true)}
  catch(e){warsSay('Not sent: '+e.message,false)}
});
$('wOff').onclick=async()=>{
  if(!confirm($('wOff').dataset.off?'Turn Buy wars on? Every group with a ranked coin gets a post each day at 18:00 UTC.':'Turn Buy wars off for every group?'))return;
  let w=null;await busy($('wOff'),'…',async()=>{try{w=await api('wars.toggle')}catch(e){warsSay(e.message,false)}});
  if(w)warsShow(w);                                  // after busy(), which puts the button's old words back
};
/* Tap wars and offers to groups */
const postsShow=p=>{
  $('pOff').textContent=p.off?'Turn on':'Turn off';$('pOff').dataset.off=p.off?'1':'';
  $('posts').innerHTML=(p.off?'<b style="color:#ff9aa4">Off</b>: no group gets one. ':'<b style="color:#7fe3b0">On</b>. ')
    +(p.sent||p.failed?'<b>'+p.sent+'</b> sent to '+p.groups+' groups so far'+(p.left?' · '+p.left+' to go today':'')+(p.failed?' · <b style="color:#ff9aa4">'+p.failed+' refused</b> ('+esc(p.why)+')':''):'None sent yet.')};
const postsLoad=()=>api('posts.status').then(postsShow).catch(e=>{$('posts').textContent=e.message});
const postsSay=(t,ok)=>{const m=$('pMsg');m.textContent=t;m.className='res'+(ok==null?'':ok?' ok':' bad')};
$('pPrev').onclick=()=>busy($('pPrev'),'Sending…',async()=>{
  const id=$('wTo').value.trim();if(!id)return postsSay('Put your Telegram @username or id in the Buy wars box first.',false);
  oStore('pb_dm_test',id);
  try{const r=await api('posts.preview',{id});postsSay('Sent '+r.sent+' messages to '+r.to+', as $'+r.sym+"'s group would see them.",true)}
  catch(e){postsSay('Not sent: '+e.message,false)}
});
$('pOff').onclick=async()=>{
  if(!confirm($('pOff').dataset.off?'Turn these posts on for every group?':'Turn these posts off for every group?'))return;
  let p=null;await busy($('pOff'),'…',async()=>{try{p=await api('posts.toggle')}catch(e){postsSay(e.message,false)}});
  if(p)postsShow(p);
};
$('dmReviews').onclick=async e=>{
  const ok=e.target.dataset.dmok,no=e.target.dataset.dmno;if(!ok&&!no)return;
  if(ok&&!confirm('Send this sponsored DM to '+(DM.count||0)+' people?'))return;
  try{ await api(ok?'dm.approve':'dm.reject',{id:ok||no}); say(ok?'approved — sending':'declined — refund the payer'); dmLoad(); }
  catch(err){say(err.message,true)}
};

/* good news leaves by itself; a refusal stays until it is closed or replaced */
let sayT=0;
function say(t,bad){const m=$('msg');clearTimeout(sayT);m.hidden=!t;if(!t)return;
  m.className=bad?'bad':'';m.textContent=t;
  const x=document.createElement('button');x.type='button';x.textContent='✕';x.setAttribute('aria-label','close');x.onclick=()=>say('');m.append(x);
  if(!bad)sayT=setTimeout(()=>say(''),6000)}
/* one button at a time, and it says it is working */
async function busy(b,word,fn){const t=b.textContent;b.disabled=true;b.textContent=word;try{return await fn()}finally{b.disabled=false;b.textContent=t}}

const TABS=[['home','Money'],['bot','Bot & groups'],['dm','Messages'],['map','Map & ads'],['site','Feeds & posts']];
let TAB='home';try{TAB=localStorage.getItem('pb_tab')||'home'}catch(_){}
/* the site's tabs by the names a visitor sees */
const TAB_NAME={pumpfun:'pump.fun',majors:'Crypto',stocks:'Stocks',base:'Base',robinhood:'Robinhood',compute:'Compute',cards:'Cards',trending:'Trending',fresh:'Fresh',signals:'Signals',taps:'Tap wars',smart:'Memecoin traders',ptraders:'Perp traders',calls:'Calls & KOLs',insiders:'Insiders',cot:'Big funds',perps:'All perps',funding:'Funding',liqmap:'Liquidations',charts:'Charts',calendar:'Calendar',bigtech:'Big tech',energy:'Energy',worldmap:'World map',startups:'Startups',reports:'Reports',etf:'ETF flows',chains:'Chains',pads:'Launchpads',prediction:'Prediction',casinos:'Casinos'};
let ATT=[];
function showTab(t){
  if(t==='map'&&!CV.at){CV.at=1;cvLoad()}
  if(!TABS.some(x=>x[0]===t))t='home';
  if(t!==TAB)scrollTo(0,0);
  TAB=t;try{localStorage.setItem('pb_tab',t)}catch(_){}
  document.querySelectorAll('[data-tab]').forEach(c=>{c.hidden=c.dataset.tab!==t});
  $('tabs').innerHTML=TABS.map(([k,l])=>'<button role="tab" data-go="'+k+'" aria-selected="'+(k===t)+'">'+esc(l)+(ATT.some(a=>a[1]===k)?'<i></i>':'')+'</button>').join('');
}
/* what is broken or waiting for the operator, in words, each with the tab it is on */
function attention(d){
  const a=[],A=d.alerts,t=d.tg||{},O=d.orders||{},T=t.tracker,min=60e3;
  if(!A)a.push(['The Solana buy alerts are not answering.','bot']);
  else if(A.tokens&&!(A.okAt&&Date.now()-A.okAt<5*min))a.push(['Solana buy alerts are down for '+A.tokens+' token'+(A.tokens===1?'':'s')+'.','bot']);
  if(t.enabled&&t.telegram&&(t.telegram.error||!t.telegram.url))a.push(['Telegram cannot reach the bot'+(t.telegram.error?': '+t.telegram.error:'.'),'bot']);
  if(T&&(T.wallets||T.traders)&&T.feed!=='ok')a.push(['Wallet tracking is down: '+T.error+'.','bot']);
  if(O.scan&&O.scan.error)a.push(['Payments cannot be read: '+O.scan.error,'home']);
  const w=(O.payments||[]).filter(p=>p.matched&&p.matched.pending).length;
  if(w)a.push([w+' payment'+(w===1?' is':'s are')+' in but not active yet.','home']);
  const un=(O.payments||[]).filter(p=>!p.matched&&!p.own&&p.sol>=.01).length;
  if(un&&(O.pending||[]).length)a.push([un+' payment'+(un===1?'':'s')+' came in with an amount no order has. Say what it was for.','home']);
  const rv=(DM.reviews||[]).filter(r=>r.status==='review').length;
  if(rv)a.push([rv+' paid DM'+(rv===1?' waits':'s wait')+' for your approval.','dm']);
  const f=(d.feeds||[]).filter(x=>x.age>2*3600e3||(x.error&&!x.tokens));
  if(f.length)a.push(['Old or empty: '+f.map(x=>x.id).join(', ')+'.','site']);
  ATT=a;$('attn').hidden=!a.length;
  $('attnList').innerHTML=a.map(x=>'<div class="row"><span>'+esc(x[0])+'</span><button data-go="'+x[1]+'">Show</button></div>').join('');
  showTab(TAB);
}
$('reload').onclick=()=>busy($('reload'),'Reading…',async()=>{try{await load();await dmLoad();warsLoad();postsLoad();say('Up to date')}catch(e){say(e.message,true)}});

const stat=(u,b,cls)=>'<div class="stat"><u>'+esc(u)+'</u><b class="'+(cls||'')+'">'+esc(b)+'</b></div>';

/* what the day has used of the two limits that stop everything when they run out */
const PART={sol:'Solana buy alerts',callers:'Calls and KOLs',insiders:'Insiders',store:'Settings and payments',cards:'Buy pictures',share:'Share cards',audience:'DM list and group posts',arena:'Tap wars',compute:'Compute',launch:'Launch Kit',liq:'Liquidations',desk:'Research',evmBase:'Base alerts',evmEthereum:'Ethereum alerts',evmRobinhood:'Robinhood alerts'};
async function spend(){
  let b=null;try{b=((await (await fetch('/api/health/do')).json())||{}).busy}catch(e){}
  const el=$('spend');if(!b){el.innerHTML='<div class="dim">Not read.</div>';return}
  const n=x=>Math.round(x||0).toLocaleString('en-US'),who=t=>(t||[]).map(x=>esc(PART[x.id]||x.id)+' '+n(x.n)).join(' \u00b7 ');
  const bar=(name,v,max)=>{const p=Math.min(100,v/max*100);return '<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:8px"><span>'+name+'</span><span>'+n(v)+' <span class="dim">of '+n(max)+'</span></span></div><div style="height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:4px"><i style="display:block;height:100%;width:'+p.toFixed(1)+'%;background:'+(p>=90?'#ff6b7a':p>=70?'#ffc93c':'#37d67a')+'"></i></div></div>'};
  el.innerHTML=(b.read?bar('Requests',b.reqs,b.reqsFree)+bar('Run time',b.gbs,b.gbsFree)+(who(b.top)?'<div class="dim">Most today: '+who(b.top)+'</div>':'')
    :'<div style="color:#ff9aa4">Used up for today. It starts again at 00:00 UTC.</div>')
    +(b.prev?'<div class="dim" style="margin-top:4px">'+esc(b.prev.day)+': '+n(b.prev.reqs)+' requests. '+who(b.prev.top)+'</div>':'');
}

async function load(){
  const d=await api('overview');
  $('asOf').textContent=new Date().toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
  const sd=d.storeDown&&d.storeDown.agoS<600?d.storeDown:null;
  $('down').hidden=!sd;
  if(sd){
    const lim=/free tier/i.test(sd.err),back=new Date(new Date().setUTCHours(24,0,0,0)),hhmm=x=>new Date(x).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}),h=(back-Date.now())/36e5;
    $('down').innerHTML='<b>'+(lim?'Cloudflare\u2019s free daily limit is used up. Nothing was deleted.':'The storage is not answering. Nothing was deleted.')+'</b><br>'
      +(sd.copyAt?'You are looking at a copy from '+esc(hhmm(sd.copyAt))+(Date.now()-sd.copyAt>864e5?' on '+esc(new Date(sd.copyAt).toLocaleDateString()):'')+'.':'You are looking at an old copy, so some figures are missing.')
      +(lim?' Everything comes back by itself at '+esc(hhmm(back))+' your time (in '+(h>=1?Math.floor(h)+'h ':'')+Math.round(h%1*60)+'m).':'')
      +' Until then changes are not saved and buy alerts are off.'
      +'<div class="dim" style="font-size:12px;margin-top:4px">'+esc(sd.err)+'</div>';
  }
  spend();
  $('money').innerHTML=
    stat('Boosts & ads sold',money(d.money.revenueUsd))+
    stat('Sales',d.money.paidCount)+
    stat('Live boosts',d.money.liveCount)+
    stat('Treasury',d.money.treasury? d.money.treasury.slice(0,6)+'…'+d.money.treasury.slice(-4):'—');
  const O=d.orders||{},ts=x=>x?new Date(x).toISOString().slice(5,16).replace('T',' ')+' UTC':'—',
    sh=a=>a?esc(a.slice(0,6)+'…'+a.slice(-4)):'—',sol=n=>(+n||0).toFixed(6)+' SOL';
  const rpcBad=O.scan&&O.scan.error;
  $('orders').innerHTML=
    '<div class="dim" style="margin-bottom:8px">treasury read: '+(rpcBad
      ?'<b style="color:#ff9aa4">failing — '+esc(O.scan.error)+'</b> · payments cannot be matched until a Solana RPC answers'
      :'ok'+(O.rpc&&O.rpc.via?' via '+esc(O.rpc.via):'')+(O.scan&&O.scan.okAt?' · '+ts(O.scan.okAt):''))+
    (O.rpc&&O.rpc.lastError?' · last RPC error: '+esc(O.rpc.lastError):'')+'</div>'+
    '<b>Payments into the treasury (25h)</b>'+((O.payments||[]).length
      ?'<table><tr><th>when</th><th>SOL</th><th>from</th><th>for</th><th>tx</th></tr>'+O.payments.map(p=>
        '<tr><td class="dim">'+ts(p.at)+'</td><td>'+sol(p.sol)+'</td><td><code>'+sh(p.payer)+'</code></td><td>'+
        (p.matched?esc((p.matched.kind||'boost')+' '+(p.matched.tier||'')+' · $'+(p.matched.sym||'?'))+(p.matched.pending?' <b style="color:#ffc93c">paid, not active yet</b>':' <span class="up">active</span>'):(p.own||p.sol<.001||!(O.pending||[]).length?'<span class="dim">no order (a transfer, not a sale)</span>'
          :'<select data-settle="'+esc(p.sig)+'"><option value="">no order has this amount</option>'+O.pending.map(o=>'<option value="'+esc(o.id)+'">$'+esc(o.sym||'?')+' '+esc(o.kind+' '+o.tier)+' · '+sol(o.sol)+'</option>').join('')+'</select> <button data-settle-go="'+esc(p.sig)+'">Use it for this</button>'))+
        '</td><td><a href="https://solscan.io/tx/'+esc(p.sig)+'" target="_blank" rel="noopener">solscan</a></td></tr>').join('')+'</table>'
      :'<div class="dim">none read'+(rpcBad?' (the read is failing)':'')+'</div>')+
    '<b style="display:block;margin-top:10px">Waiting orders (quoted, not yet paid — kept 24h)</b>'+((O.pending||[]).length
      ?'<table><tr><th>quoted</th><th>what</th><th>token</th><th>price</th><th></th></tr>'+O.pending.map(o=>
        '<tr><td class="dim">'+ts(o.createdAt)+'</td><td>'+esc(o.kind+' '+o.tier)+'</td><td>$'+esc(o.sym||'?')+' <code class="dim">'+sh(o.mint)+'</code></td><td>$'+esc(String(o.usd))+' · '+sol(o.sol)+'</td><td class="dim">'+(o.telegram?'via bot':'')+'</td></tr>').join('')+'</table>'
      :'<div class="dim">none</div>');
  const R=(O.revenue)||{},J=R.jupiter||{},X=R.relay||{},L=R.launches||{rows:[]},usd=n=>n==null?'—':money(n);
  $('revenue').innerHTML=(R.error?'<div class="dim" style="color:#ff9aa4">'+esc(R.error)+'</div>':'')+
    '<div class="grid">'+
      stat('Boosts & ads sold',money(d.money.revenueUsd))+
      stat('Solana swap fees (recent)',J.configured?usd(J.feesUsd):'off')+
      stat('Solana fees unclaimed',J.configured?usd(J.unclaimedUsd):'off')+
      stat('EVM swap fees (Relay)',X.configured?(X.error?'error':usd(X.totalUsd)):'off')+
      stat('Launch Kit launches',L.count||0)+
      stat('Launchers who paid',L.paying||0)+
    '</div>'+
    '<b style="display:block;margin-top:10px">Swap fees — Solana (Jupiter referral '+esc(J.bps?J.bps/100+'%':'')+')</b>'+
    (!J.configured?'<div class="dim">JUP_REFERRAL not set — swaps earn nothing</div>':
      (J.error?'<div class="dim" style="color:#ff9aa4">could not read: '+esc(J.error)+'</div>':'')+
      '<div class="dim">fee accounts: '+(J.accounts||[]).map(a=>esc(a.sym)+' '+(+a.unclaimed).toLocaleString()+' unclaimed · '+(a.txs||0)+' txs'+(a.lastAt?' · last '+ts(a.lastAt):'')).join(' | ')+
      ' — claim at referral.jup.ag</div>'+
      ((J.fees||[]).length?'<table><tr><th>when</th><th>fee</th><th>trader</th><th>tx</th></tr>'+J.fees.map(f=>
        '<tr><td class="dim">'+ts(f.at)+'</td><td>'+(f.kind==='claimed'?'<span class="dim">claimed</span> ':'')+esc((+f.amount).toFixed(6)+' '+f.sym)+(f.usd!=null?' <span class="dim">'+money(Math.abs(f.usd))+'</span>':'')+'</td><td><code>'+sh(f.trader)+'</code></td><td><a href="https://solscan.io/tx/'+esc(f.sig)+'" target="_blank" rel="noopener">solscan</a></td></tr>').join('')+'</table>'
        :'<div class="dim">no swap has paid a fee yet</div>'))+
    '<b style="display:block;margin-top:10px">Swap fees — EVM (Relay)</b>'+
    (!X.configured?'<div class="dim">RELAY_FEE_RECIPIENT not set</div>':X.error?'<div class="dim" style="color:#ff9aa4">'+esc(X.error)+'</div>':
      '<div class="dim">'+money(X.totalUsd)+' earned · '+money(X.availableUsd)+' claimable at <a href="'+esc(X.claimAt)+'" target="_blank" rel="noopener">relay.link</a>'+
      ((X.balances||[]).length?' · '+X.balances.map(b=>esc(b.amount+' '+b.sym)).join(', '):'')+'</div>')+
    '<b style="display:block;margin-top:10px">Launch Kit — who launched, who then paid</b>'+
    ((L.rows||[]).length?'<table><tr><th>launched</th><th>token</th><th>creator</th><th>then paid</th></tr>'+L.rows.slice(0,40).map(l=>
      '<tr><td class="dim">'+ts(l.at)+'</td><td>$'+esc(l.sym||'?')+' <a class="dim" href="/t/'+esc(l.mint)+'" target="_blank" rel="noopener">page</a></td><td><code>'+sh(l.creator)+'</code></td><td>'+
      (l.paidUsd?'<span class="up">'+money(l.paidUsd)+'</span> <span class="dim">'+esc(l.paid.join(', '))+'</span>':'')+
      (l.paidNotActive?' <b style="color:#ffc93c">paid, not active yet</b>':'')+(l.quoted&&!l.paidUsd?' <span class="dim">quoted '+l.quoted+'×</span>':'')+
      (!l.paidUsd&&!l.paidNotActive&&!l.quoted?'<span class="dim">—</span>':'')+'</td></tr>').join('')+'</table>'
      :'<div class="dim">no launches yet</div>');
  $('traffic').innerHTML=
    stat('Views today',d.traffic.viewsToday)+
    stat('Visitors today',d.traffic.visitorsToday)+
    stat('Views 7d',d.traffic.views7d)+
    stat('Visitors 7d',d.traffic.visitors7d);
  {const all=d.traffic.tabs||[],t=all.filter(x=>!/^ask/.test(x.tab)),top=t.length?t[0].n:1,ask=k=>(all.find(x=>x.tab==='ask'+k)||{}).n||0;
    $('askUsed').innerHTML=ask('shown')?stat('Shown',ask('shown'))+stat('Pressed Post on X',ask('post'))+stat('Pressed Follow us',ask('follow'))+stat('Closed',ask('close')):'<div class="dim">Not shown to anybody yet. Counted from 1 January.</div>';
    $('tabsUsed').innerHTML=t.length?t.map(x=>'<div style="display:grid;grid-template-columns:120px 1fr 44px;gap:10px;align-items:center;padding:3px 0"><span>'+esc(TAB_NAME[x.tab]||x.tab)+'</span><i style="display:block;height:10px;border-radius:3px;background:#7f93bd;width:'+Math.max(1,Math.round(100*x.n/top))+'%"></i><b style="text-align:right">'+x.n+'</b></div>').join(''):'<div class="dim">Counted from 31 December. Nothing yet.</div>'}

  const old=ms=>{const m=Math.round(ms/60000);return m<1?Math.round(ms/1000)+'s':m<90?m+'m':m<2880?Math.round(m/60)+'h':Math.round(m/1440)+'d'};
  $('feeds').innerHTML='<table><tr><th>source</th><th>rows</th><th>backed</th><th>age</th><th>read from</th><th>last error</th></tr>'+
    d.feeds.map(f=>'<tr><td>'+esc(f.id)+'</td><td>'+f.tokens+'</td><td>'+f.solid+'</td><td class="dim"'+(f.age>36e5?' style="color:#ff9aa4"':'')+'>'+
      (f.age==null?'—':old(f.age))+'</td><td class="dim">'+esc(f.via||'main')+'</td><td class="dim">'+esc(f.error||'')+'</td></tr>').join('')+'</table>';
  const A=d.alerts;
  $('rpcClear').classList.toggle('hide',!(A&&A.own));
  $('alerts').innerHTML=!A?'<div class="dim">the watcher is not answering</div>':!A.tokens?'<div class="dim">no group follows a Solana token</div>':
    (A.okAt&&Date.now()-A.okAt<3e5
      ?'<div><b class="up">Working</b> · last read '+old(Date.now()-A.okAt)+' ago via '+esc(A.rpc)+' · '+(A.found!=null?A.found+' of ':'')+A.tokens+' tokens followed · '+A.sent+' alerts sent'+(A.small?' · '+A.small+' under a group\u2019s minimum':'')
        +(A.refused?' · <b style="color:#ff9aa4">'+A.refused+' refused by Telegram</b> ('+esc(A.refusedWhy)+')':'')+'</div>'
      :'<div><b style="color:#ff9aa4">Not working</b> · '+(A.okAt?'last read '+old(Date.now()-A.okAt)+' ago':'nothing read yet')+' · '+A.tokens+' tokens waiting</div>')+
    (A.own?'<div class="dim">your link is saved: '+esc(A.own)+(A.blocks?' · reading trades out of whole blocks':'')+'</div>':'')+
    Object.keys(A.endpoints).map(h=>'<div class="dim">'+esc(h)+' refused '+(A.endpoints[h].agoS==null?'':old(A.endpoints[h].agoS*1000)+' ago')+': '+esc(A.endpoints[h].err.split(h).join('').trim())+'</div>').join('');
  const W=d.switches||{now:{},options:{}};
  $('switches').innerHTML=Object.keys(W.options).map(k=>{const o=W.options[k],cur=W.now[k]||'auto';
    return '<div style="margin-top:10px"><b>'+esc(o.label)+'</b> '+[['auto','Auto'],[o.main,o.main],[o.backup,o.backup]].map(([v,l])=>
      '<button data-feed="'+esc(k)+'" data-val="'+esc(v)+'"'+(v===cur?' style="background:#1f6f4a" aria-pressed="true"':' aria-pressed="false"')+'>'+esc(l)+'</button>').join(' ')+
      '<div class="dim">'+esc(o.note)+'</div></div>'}).join('')+
    Object.keys(W.paused||{}).filter(k=>W.paused[k].paused).map(k=>'<div class="dim" style="color:#ff9aa4">'+esc(k)+' refused: '+esc(W.paused[k].err)+' · asked again in '+old(W.paused[k].until-Date.now())+'</div>').join('');

  D=d;attention(d);
  $('ads').innerHTML=d.ads.length
    ? '<table><tr><th>title</th><th>subtitle</th><th>link</th><th>shows</th><th></th></tr>'+d.ads.map(a=>
        '<tr><td>'+esc(a.title)+'</td><td class="dim">'+esc(a.sub||'')+'</td><td class="dim">'+esc((a.url||'').slice(0,40))+'</td>'+
        '<td class="dim">'+esc(left(a.until))+'</td>'+
        '<td style="white-space:nowrap"><button data-edit-ad="'+esc(a.title)+'">edit</button> <button class="bad" data-del-ad="'+esc(a.title)+'">remove</button></td></tr>').join('')+'</table>'
    : '<div class="dim">no slots filled — the rail shows trending and the "your ad here" pitch</div>';

  $('hidden').innerHTML=(d.hidden||[]).length
    ? '<table><tr><th>token</th><th>address</th><th>note</th><th></th></tr>'+d.hidden.slice().reverse().map(h=>
        '<tr><td>'+esc(h.sym||'?')+'</td><td class="dim"><code>'+esc(h.key.slice(0,6)+'…'+h.key.slice(-4))+'</code></td><td class="dim">'+esc(h.note||'')+'</td>'+
        '<td><button data-del-hide="'+esc(h.key)+'">unhide</button></td></tr>').join('')+'</table>'
    : '<div class="dim">nothing hidden</div>';

  if(d.arena){
    $('tIdle').value=d.arena.idleHours;$('tMembers').value=d.arena.minMembers;
    const shown=d.arena.tokens.filter(t=>!t.quiet),rest=d.arena.tokens.length-shown.length;
    const ago=t=>{if(!t)return 'never';const m=Math.round((Date.now()-t)/60000);return m<60?m+'m ago':m<2880?Math.round(m/60)+'h ago':Math.round(m/1440)+'d ago'};
    $('arena').innerHTML=(shown.length
      ? '<table><tr><th>#</th><th>token</th><th>taps</th><th>people</th><th>holds</th><th>can win</th><th>last tap</th><th></th></tr>'+shown.map((t,i)=>
          '<tr><td class="dim">'+(i+1)+'</td><td>'+esc(t.sym)+'</td><td>'+esc(String(t.taps))+'</td><td>'+esc(String(t.people||0))+'</td><td>'+(t.award==='gold'?'<b style="color:#ffc93c">gold</b>':t.award==='ad'?'rail slot':'<span class="dim">—</span>')+'</td><td>'+(t.lock==='bot'?'<span class="dim">no bot</span>':t.lock?'<span class="dim">small group</span>':'yes')+'</td>'+
          '<td class="dim">'+ago(t.lastTap)+'</td><td style="white-space:nowrap"><button data-tap-reset="'+esc(t.key)+'">reset taps</button> <button class="bad" data-tap-remove="'+esc(t.key)+'">remove</button></td></tr>').join('')+'</table>'
      : '<div class="dim">nobody is tapping</div>')+(rest?'<div class="dim" style="font-size:12px">'+rest+' more from groups with the bot, off the board until somebody taps for them</div>':'');
  }else $('arena').innerHTML='<div class="dim">the arena is not running</div>';

  $('ourtoken').innerHTML=d.token&&d.token.mint
    ? '<div><b>$'+esc(d.token.sym||'')+'</b> <span class="dim">'+esc(d.token.name||'')+'</span><br><code>'+esc(d.token.mint)+'</code></div>'
    : '<div class="dim">none - the header strip is hidden</div>';
  const live=d.boosts.filter(b=>!(b.until&&b.until<Date.now()));
  $('boosts').innerHTML=live.length
    ? '<table><tr><th>token</th><th>kind</th><th>size</th><th>shows</th><th></th></tr>'+live.map(b=>
        '<tr><td>'+esc(b.sym||b.mint.slice(0,6))+'</td><td>'+(b.house?'<span class="dim">yours</span>':'paid '+money(b.spentUsd||0))+
        '</td><td>×'+face(b)+'</td><td class="dim">'+esc(left(b.until))+
        '</td><td style="white-space:nowrap">'+(b.house?'<button data-edit-boost="'+esc(b.mint)+'">edit</button> ':'')+
        '<button class="bad" data-del-boost="'+esc(b.mint)+'">remove</button></td></tr>').join('')+'</table>'
    : '<div class="dim">no gold bubbles on the map</div>';

  $('seeds').innerHTML=Object.entries(d.seeds).map(([chain,list])=>
    '<div style="margin-bottom:6px"><b>'+esc(chain)+'</b> '+
    (list.length?list.map(a=>'<code>'+esc(a.slice(0,10))+'…</code> <button class="bad" data-del-seed="'+esc(chain)+'|'+esc(a)+'">x</button>').join(' '):'<span class="dim">none</span>')+
    '</div>').join('');

  const t=d.tg||{},au=t.audience||null;
  $('tg').innerHTML=!t.enabled
    ?'<div class="dim">not configured — set <code>TG_BOT_TOKEN</code> and the next cron tick registers the webhook</div>'
    :'<div class="grid">'+stat('Groups tracking',t.groups||0)+stat('People on the DM list',(au?au.count:t.subscribers||0).toLocaleString(),'up')
     +(au?stat('Joined today',au.today.toLocaleString())+stat('Joined this week',au.d7.toLocaleString())+stat('Via group captcha',au.captcha.toLocaleString()):'')
     +stat('Tokens watched',t.mints||0)+'</div>'
     +'<div class="dim" style="margin-top:8px">telegram webhook: '+(t.telegram&&t.telegram.url?'set'+(t.telegram.pending?' · '+t.telegram.pending+' waiting':'')+(t.telegram.lastError?' · last error: '+esc(t.telegram.lastError):''):'not set')
     +(t.telegram&&t.telegram.error?' · <b style="color:#ff9aa4">'+esc(t.telegram.error)+'</b>':'')
     +(t.tracker?'<br>wallet tracker: '+t.tracker.wallets+' wallets followed · '+t.tracker.traders+' people follow the top traders · '+t.tracker.calls+' follow the top callers · '
       +(t.tracker.feed==='ok'?t.tracker.watched+' wallets watched · '+(t.tracker.trades||0)+' trades seen · '+(t.tracker.sent||0)+' alerts sent':'<b style="color:#ff9aa4">'+esc(t.tracker.error)+'</b>')
       +(t.tracker.heardAt?' · last trade '+old(Date.now()-t.tracker.heardAt)+' ago':''):'')
     +(t.latency?' · alert delay median '+t.latency.medianS+'s, p90 '+t.latency.p90S+'s':'')+'</div>';
  $('xbot').innerHTML='<div class="dim">'+(d.xbot.configured?'configured':'not configured — no credentials set')+
    ' · posted today '+d.xbot.postedToday+'</div>'+
    (d.xbot.would?'<pre style="white-space:pre-wrap;background:#0d1117;border:1px solid var(--line);border-radius:9px;padding:10px;margin-top:8px;font-size:12px">'+esc(d.xbot.would.text)+'</pre>':'');
}

document.addEventListener('click',async e=>{
  const b=e.target.closest('button'); if(!b)return;
  if(b.dataset.go){showTab(b.dataset.go);return}
  try{
    if(b.dataset.segvia){const v=JSON.stringify({via:+b.dataset.segvia});
      if(![...$('dmSeg').options].some(o=>o.value===v))$('dmSeg').insertAdjacentHTML('beforeend','<option value="'+esc(v)+'">Verified in: '+esc(titleOf(b.dataset.segvia))+'</option>');
      cmp.toPeople();$('dmSeg').value=v;segCount();say('Audience set. Write the message, then Send.');return}
    if(b.dataset.goff){await grpDo(b,'grp.pause',b.dataset.goff,'…');return}
    if(b.dataset.gon){await grpDo(b,'grp.resume',b.dataset.gon,'…');return}
    if(b.dataset.gout){await grpDo(b,'grp.remove',b.dataset.gout,'Removing…',{block:!!b.dataset.block});return}
    if(b.dataset.gask!==undefined){GASK=b.dataset.gask;grpRender();return}
    if(b.dataset.gunblock){GL=(await api('grp.unblock',{id:b.dataset.gunblock})).limits;grpRender();say('Unblocked');return}
    if(b.dataset.gsay){cmp.toGroups([b.dataset.gsay]);return}
    if(b.dataset.uid){cmp.testTo(b.dataset.uid);say('Your test goes to '+b.dataset.uid+'.');return}
    if(b.dataset.settleGo){
      const s=document.querySelector('[data-settle="'+b.dataset.settleGo+'"]'),id=s&&s.value;
      if(!id)return say('Choose the order first',true);
      if(!confirm('Use this payment for '+s.options[s.selectedIndex].text+'? It starts right away.'))return;
      const r=await api('order.settle',{sig:b.dataset.settleGo,id});say('$'+String(r.sym||'').replace(/^\\$/,'')+' is active');return load()}
    if(b.dataset.delAd){await api('ad.remove',{title:b.dataset.delAd});say('removed');return load()}
    if(b.dataset.delBoost){await api('boost.remove',{mint:b.dataset.delBoost});say('removed');return load()}
    if(b.dataset.feed){await api('feed.switch',{feed:b.dataset.feed,value:b.dataset.val});say('source set — on the site in a minute or two');return load()}
    if(b.dataset.delHide){await api('hide.remove',{key:b.dataset.delHide});say('back on the map');return load()}
    if(b.dataset.tapReset){await api('tap.reset',{key:b.dataset.tapReset});say('taps reset');return load()}
    if(b.dataset.tapRemove){await api('tap.remove',{key:b.dataset.tapRemove});say('removed from the arena');return load()}
    if(b.dataset.editAd){
      const a=(D&&D.ads||[]).find(x=>x.title===b.dataset.editAd);if(!a)return;
      $('aTitle').value=a.title;$('aSub').value=a.sub||'';$('aUrl').value=a.url||'';$('aImg').value=a.img||'';
      EDIT_AD=a.title;$('aAdd').textContent='Save changes';$('aCancel').classList.remove('hide');$('aTitle').focus();return}
    if(b.dataset.editBoost){
      const x=(D&&D.boosts||[]).find(y=>y.mint===b.dataset.editBoost);if(!x)return;
      $('bMint').value=x.mint;
      const f=+face(x);let best='3';for(const o of $('bSize').options)if(Math.abs(+o.value-f)<Math.abs(+best-f))best=o.value;
      $('bSize').value=best;$('bMint').focus();say('change size or time, then Save bubble');return}
    if(b.dataset.delSeed){const [c,a]=b.dataset.delSeed.split('|');await api('seed.remove',{chain:c,addr:a});say('unpinned');return load()}
  }catch(err){say(err.message,true)}
});

$('in').onclick=async()=>{
  PW=$('pw').value;
  try{ await load(); showTab(TAB); cmp.start(); dmLoad().then(()=>attention(D)); warsLoad(); postsLoad(); grpLoad(); aLoad(); oLoad(); uLoad('newest'); $('login').classList.add('hide'); $('app').classList.remove('hide');
    /* unlock ready posts on the map, in this browser */
    try{localStorage.setItem('pb_op','1')}catch(_){}
    opState(); }
  catch(e){ $('lmsg').textContent=e.message; PW=''; }
};
$('pw').addEventListener('keydown',e=>{if(e.key==='Enter')$('in').click()});
function opState(){let on=false;try{on=localStorage.getItem('pb_op')==='1'}catch(_){}
  $('opState').textContent=on?'on in this browser':'off in this browser'}
$('opOff').onclick=()=>{try{localStorage.removeItem('pb_op')}catch(_){}opState()};

const adReset=()=>{$('aTitle').value=$('aSub').value=$('aUrl').value=$('aImg').value='';EDIT_AD='';
  $('aAdd').textContent='Save slot';$('aCancel').classList.add('hide')};
/* stays until the next try: a line that vanished after four seconds is how a
   refused link looked saved (2026-12-22) */
const rpcSay=(t,bad)=>{const m=$('rpcMsg');m.textContent=t;m.style.color=bad?'#ff9aa4':'#6fe3a4'};
$('rpcSave').onclick=async()=>{const b=$('rpcSave'),v=$('rpcUrl').value.trim();
  if(!v)return rpcSay('Paste the link first.',true);
  b.disabled=true;b.textContent='Testing…';rpcSay('Testing the link, a few seconds…');
  try{const r=await api('solrpc.set',{url:v});$('rpcUrl').value='';rpcSay('Saved. '+r.own+' answers, alerts start within a minute.');setTimeout(load,20000);await load().catch(()=>{})}
  catch(e){rpcSay('Not saved: '+e.message,true)}finally{b.disabled=false;b.textContent='Test and save'}};
$('rpcClear').onclick=async()=>{if(!confirm('Remove your link? Buy alerts go back to the free public sources.'))return;
  try{await api('solrpc.set',{url:''});rpcSay('Link removed.');load()}catch(e){rpcSay('Not removed: '+e.message,true)}};
/* Charts: the operator's own events, and the big days with nothing on them */
var CV=CV||{};
const cvSay=(t,bad)=>{const m=$('cvMsg');m.textContent=t;m.style.color=bad?'#ff9aa4':'#6fe3a4'};
function cvDraw(r){CV={...r,at:1};
  if(!$('cvC').options.length){$('cvC').innerHTML=Object.entries(r.cats).map(([k,n])=>'<option value="'+esc(k)+'">'+esc(n)+'</option>').join('');$('cvC').value='world';
    $('cvA').innerHTML=r.assets.map(a=>'<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" style="width:auto" value="'+esc(a.id)+'"> '+esc(a.sym)+'</label>').join('')}
  $('cvGaps').innerHTML=r.gaps.length?'<div class="dim" style="margin-bottom:6px">Big days of the last weeks with nothing on record. Press one to fill in the day:</div>'+r.gaps.map(g=>'<button data-cvg="'+esc(g.d)+'|'+esc(g.a)+'" style="margin:0 6px 6px 0">'+esc(g.sym)+' '+(g.mv>0?'+':'')+g.mv+(g.pts?' pts':'%')+' · '+esc(g.d)+'</button>').join(''):r.failed?'<div class="dim">Prices could not be read: '+esc(r.failed)+'</div>':'<div class="dim">Every big day of the last weeks has something on record.</div>';
  $('cvList').innerHTML=r.mine.map(e=>'<div class="row" style="padding:6px 0;border-top:1px solid rgba(255,255,255,.08)"><span style="flex:1"><b>'+esc(e.d)+'</b> '+esc(e.t)+' <span class="dim">'+esc(e.a.join(', '))+'</span></span><button class="bad" data-cvx="'+esc(e.id)+'">Remove</button></div>').join('')}
async function cvLoad(){try{cvDraw(await api('chart.events'))}catch(e){$('cvGaps').innerHTML='<div class="dim">Not loaded: '+esc(e.message)+'</div>'}}
$('cardCharts').addEventListener('click',async ev=>{const g=ev.target.closest('[data-cvg]'),x=ev.target.closest('[data-cvx]');
  if(g){const [d,a]=g.dataset.cvg.split('|');$('cvD').value=d;document.querySelectorAll('#cvA input').forEach(i=>i.checked=i.value===a);$('cvT').focus();
    cvSay('Now write what happened, and paste the link.');}
  if(x&&confirm('Take this off the charts?')){try{cvDraw(await api('chart.event.del',{id:x.dataset.cvx}));cvSay('Removed.')}catch(e){cvSay('Not removed: '+e.message,true)}}});
$('cvSave').onclick=async()=>{const b=$('cvSave');b.disabled=true;
  try{cvDraw(await api('chart.event.save',{event:{d:$('cvD').value,t:$('cvT').value,x:$('cvX').value,u:$('cvU').value.trim(),cat:$('cvC').value,pm:$('cvP').checked,a:[...document.querySelectorAll('#cvA input:checked')].map(i=>i.value)}}));
    $('cvT').value=$('cvX').value=$('cvU').value='';$('cvP').checked=false;cvSay('Added. It shows on the charts within a few minutes.')}
  catch(e){cvSay('Not added: '+e.message,true)}finally{b.disabled=false}};
$('aAdd').onclick=async()=>{
  try{ await api('ad.add',{title:$('aTitle').value,sub:$('aSub').value,url:$('aUrl').value,img:$('aImg').value,
      hours:+$('aHours').value,prevTitle:EDIT_AD});
    say(EDIT_AD?'slot updated':'slot added'); adReset(); load(); }
  catch(e){say(e.message,true)}
};
$('aCancel').onclick=adReset;
$('bAdd').onclick=async()=>{
  const ca=$('bMint').value.trim();if(!ca){say('paste a contract address',true);return}
  try{ const r=await api('boost.house',{ca,size:+$('bSize').value,hours:+$('bHours').value});
    $('bMint').value=''; say('$'+(r.sym||'')+' is on the map at ×'+$('bSize').value); load(); }
  catch(e){say(e.message,true)}
};
$('hAdd').onclick=async()=>{
  const ca=$('hCa').value.trim();if(!ca){say('paste a contract address',true);return}
  try{ const r=await api('hide.add',{ca,note:$('hNote').value});
    $('hCa').value=$('hNote').value=''; say((r.sym?'$'+r.sym:'token')+' hidden from the map'); load(); }
  catch(e){say(e.message,true)}
};
$('tIdleSave').onclick=async()=>{
  try{ await api('tap.config',{idleHours:+$('tIdle').value,minMembers:+$('tMembers').value}); say('saved'); load(); }
  catch(e){say(e.message,true)}
};
$('tSet').onclick=async()=>{
  try{ const r=await api('token.set',{mint:$('tMint').value});
    $('tMint').value=''; say('official token: $'+(r.sym||'')); load(); }
  catch(e){say(e.message,true)}
};
$('tClear').onclick=async()=>{
  try{ await api('token.clear',{}); say('cleared'); load(); }
  catch(e){say(e.message,true)}
};
$('sAdd').onclick=async()=>{
  try{ await api('seed.add',{chain:$('sChain').value,addr:$('sAddr').value});
    $('sAddr').value=''; say('pinned — live on the next sweep'); load(); }
  catch(e){say(e.message,true)}
};
</script>
<script>${COMPOSER_JS}</script></body></html>`;
}
