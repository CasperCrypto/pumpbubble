/* pumpbubble.fun — the Research tab: what big funds bet on, what the best
   traders hold, what big tech spends and buys, energy, startups, and the big
   reports with their hit rate. Loaded the first time the tab is opened; each
   view is one read of /api/research?view=… (src/desk.mjs).

   What it may say: this is what they filed, this is what it cost, this is how
   far off they were. Never what will happen next, and never a figure nobody
   published: a missing one is a dash.

   How it reads (the operator's rule: easy, clean, clear, less text): one
   sentence says what the view found, one short line says what it is, a
   picture carries the rest. A long list shows its first rows and a button.
   How it is measured sits in one fold at the end (`foot`). Sizes are 24 / 16 /
   14 / 13 and gaps 8 / 12 / 16 / 24; nothing in between. */

const CSS = `
.rs{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:var(--ink);font-size:14px;line-height:1.45;font-variant-numeric:tabular-nums}
.rs button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
.rs button:focus-visible,.rs a:focus-visible,.rs summary:focus-visible{outline:2px solid var(--mint2);outline-offset:2px}
.rs a{color:inherit;text-decoration:none}
.rs b{font-weight:600}
.rs-in{max-width:1200px;margin:0 auto;padding:16px 16px 48px}
.rs small,.rs .d{font-size:13px;color:#9aa5b8}
.rs .up{color:#3fe09a}.rs .dn{color:#ff7088}
.rs-nav{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin-bottom:24px}
.rs-nav button{min-width:0;padding:10px 12px;border-radius:12px;background:var(--sheet);border:1px solid var(--line);transition:background .14s,border-color .14s}
.rs-nav button:hover{background:var(--well)}
.rs-nav button.on{background:var(--key2);border-color:#51617f}
.rs-nav b{display:flex;align-items:center;gap:8px;white-space:nowrap}
.rs-nav .ic{width:16px;height:16px;color:#aab3c4;flex:none}.rs-nav .on .ic{color:#fff}
.rs-nav small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-h{display:flex;align-items:flex-start;gap:16px;margin-bottom:16px}
.rs-h>div:first-child{flex:1 1 auto;min-width:0}
.rs-h h2{font-size:24px;line-height:1.25;font-weight:600;margin:0;letter-spacing:-.01em;text-wrap:balance;max-width:42em}
.rs-h p{margin:4px 0 0;color:#aab3c4}
.rs-sh{display:flex;gap:8px;flex:none}
.rs-sh button{display:grid;place-items:center;width:40px;height:38px}
.rs-sh button,.rs .rs-b{border-radius:10px;background:var(--key);box-shadow:0 2px 0 var(--key-e);font-weight:600;white-space:nowrap}
.rs .rs-b{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:38px;padding:0 14px;font-size:13px}
.rs-sh button:hover,.rs .rs-b:hover{background:var(--key2)}
.rs-sh button:active,.rs .rs-b:active{transform:translateY(2px);box-shadow:none}
.rs-sh .ic,.rs-b .ic{width:16px;height:16px}
.rs-pn{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:16px;min-width:0}
.rs h3{font-size:16px;line-height:1.3;font-weight:600;margin:0}
.rs-top{display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px;margin-bottom:12px;min-height:34px}
.rs-top>h3{margin-right:auto}
.rs-pn>h3{margin-bottom:12px}
.rs-pn>h3+small{display:block;margin:-10px 0 12px}
.rs .seg{margin:0;width:max-content;max-width:100%}
.rs .seg button{font-weight:600;font-size:13px;padding:6px 12px;color:var(--dim);white-space:nowrap}
.rs .seg button.on{color:#fff;background:var(--key2)}
.rs-ch{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.rs-ch button{padding:6px 12px;border-radius:99px;font-size:13px;font-weight:500;color:#aab3c4;background:var(--sheet);border:1px solid var(--line);white-space:nowrap}
.rs-ch button.on{color:#fff;background:var(--key2);border-color:#51617f}
.rs-lg{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:#aab3c4}
.rs-lg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px}
.rs-2{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:16px;align-items:start}
.rs-2>div:not(.rs-pn),.rs-col{display:grid;gap:16px;min-width:0}
.rs-col{align-content:start}
.rs-ab{margin-top:24px;font-size:13px;line-height:1.55;color:#8d98ab}
.rs-ab summary{cursor:pointer;width:max-content;color:#aab3c4;padding:4px 0}
.rs-ab p{margin:4px 0 0;max-width:88ch}
.rs-ab a,.rs-who a{text-decoration:underline;text-underline-offset:2px;text-decoration-color:rgba(255,255,255,.3)}
.rs-load{padding:56px 16px;text-align:center;color:var(--dim)}
.rs-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.09);max-width:320px;margin:16px auto 0;overflow:hidden}.rs-bar i{display:block;height:100%;background:#9db7ee}
.rs-tag{display:inline-block;font-size:12px;line-height:1.5;padding:0 7px;border-radius:99px;background:rgba(255,255,255,.07);color:#aab3c4;white-space:nowrap}
.rs-more{display:block;width:calc(100% + 32px)!important;margin:0 -16px -16px;padding:12px 16px!important;text-align:center!important;font-size:13px!important;font-weight:600!important;color:#cdd6e6!important;border-top:1px solid var(--line)!important;border-radius:0 0 16px 16px}
.rs-more:hover{background:var(--well)!important}
/* rows */
.rs-t{margin:0 -16px -8px;border-top:1px solid var(--line)}
.rs-t:has(+.rs-more){margin-bottom:0}
.rs-r{display:grid;align-items:center;gap:4px 16px;padding:11px 16px;border-top:1px solid rgba(255,255,255,.05);min-width:0}
.rs-r:first-child{border-top:0}
a.rs-r:hover{background:var(--well)}
.rs-r.hd{font-size:13px;color:#8d98ab;padding-top:8px;padding-bottom:8px}
.rs-r>*{min-width:0}
.rs-r .nm{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-r .r{text-align:right;white-space:nowrap}
.rs-un{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px}
.rs-un>div{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:14px 16px;min-width:0}
.rs-un strong,.rs-big{display:block;font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-.01em;white-space:nowrap}
.rs-un strong small{letter-spacing:0;font-weight:400;margin-left:6px}
/* funds */
.rs-f{grid-template-columns:230px 140px minmax(180px,1fr) 100px}
.rs-f .nm .rs-tag{margin-left:8px;font-weight:400}
.rs-rg{position:relative;height:20px}
.rs-rg::before{content:"";position:absolute;left:0;right:0;top:9px;height:2px;border-radius:2px;background:rgba(255,255,255,.14)}
.rs-rg::after{content:"";position:absolute;left:50%;top:5px;height:10px;width:1px;background:rgba(255,255,255,.22)}
.rs-rg i{position:absolute;top:4px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#aab8d4;box-shadow:0 0 0 2px var(--sheet);z-index:1}
.rs-rg i.x{background:#ffb454}
.rs-en{display:flex;justify-content:space-between}
.rs-sp{display:block;width:100%;height:36px;overflow:visible}
.rs-sp path{fill:none;stroke:#9fb0d0;stroke-width:1.6;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.rs-spw{position:relative;margin:8px 0}
.rs-spw .o{position:absolute;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px var(--sheet)}
/* traders */
.rs-v{grid-template-columns:150px minmax(0,1fr)}
.rs-v .bars{display:grid;grid-template-columns:1fr 1fr;gap:2px;align-items:center}
.rs-v .bars span{display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap}
.rs-v .bars span:first-child{justify-content:flex-end}
.rs-v .bars i{display:block;height:16px;min-width:2px;flex:none}
.rs-v .bars .s i{background:#e04c67;border-radius:4px 0 0 4px}.rs-v .bars .l i{background:#1fae6c;border-radius:0 4px 4px 0}
.rs-w{grid-template-columns:24px 120px 110px minmax(0,1fr)}
.rs-po{display:flex;flex-wrap:wrap;gap:6px}
.rs-po span{font-size:13px;line-height:1.5;padding:2px 9px;border-radius:8px;background:var(--well);white-space:nowrap}
.rs-po span::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:#1fae6c}
.rs-po span.s::before{background:#e04c67}
/* big tech */
.rs-co{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.rs-co>div{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:14px 16px 12px;min-width:0}
.rs-co strong{display:inline-block;font-size:24px;font-weight:600;line-height:1.3;letter-spacing:-.01em}
.rs-co .ch{color:#aab3c4;margin-left:8px;font-size:13px}
.rs-qs{display:flex;align-items:flex-end;gap:3px;height:56px;margin:8px 0}
.rs-qs i{flex:1;min-width:0;border-radius:3px 3px 0 0;background:#4a5a7c}
.rs-qs i:last-child{background:#9db7ee}
.rs-qs i:hover{background:#c9d8fa}
.rs-co p{margin:0;font-size:13px;color:#aab3c4}
.rs-co .sum{background:linear-gradient(160deg,#18233c,#111827);display:flex;flex-direction:column;justify-content:center}
.rs-co .sum strong{font-size:32px}
.rs-dl{grid-template-columns:64px minmax(0,1fr) 96px;align-items:start}
.rs-dl p{margin:0;color:#9aa5b8;font-size:13px}
.rs-dl .r b{font-size:16px;line-height:1.25}
/* plain lists */
.rs-li{margin:0 -16px -8px;border-top:1px solid var(--line)}
.rs-li:has(+.rs-more){margin-bottom:0}
.rs-li>*{display:block;padding:10px 16px;border-top:1px solid rgba(255,255,255,.05)}
.rs-li>*:first-child{border-top:0}
.rs-li a:hover{background:var(--well)}
.rs-li small{display:block}
.rs-li .rw{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.rs-li .rw>:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis}
.rs-li .rw>:last-child:not(:first-child){white-space:nowrap;flex:none}
/* energy */
.rs-pr{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin-bottom:16px}
.rs-pr>div{background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:12px 14px;min-width:0}
.rs-pr b,.rs-pr small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-pr strong{display:block;font-size:22px;font-weight:600;line-height:1.35;letter-spacing:-.01em}
.rs-pr .mv{display:flex;justify-content:space-between;gap:4px;font-size:13px;white-space:nowrap}
.rs-map{border-radius:12px;overflow:hidden;background:#0a101c}
.rs-map svg{display:block;width:100%;height:auto}
.rs-map .ld{fill:#1d2839;stroke:#0a101c;stroke-width:.5}
.rs-map text{font-size:12.5px;fill:#dfe6f2;paint-order:stroke;stroke:#0a101c;stroke-width:3px;stroke-linejoin:round}
.rs-map .fg{font-weight:600}
.rs-kv{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid rgba(255,255,255,.06)}
.rs-kv>:last-child{white-space:nowrap}
.rs-pn .rs-b{margin-top:12px}
/* startups */
.rs-ra{grid-template-columns:minmax(0,1fr) 110px 190px 64px}
.rs-fi{display:grid;gap:4px;margin:0 -8px -4px}
.rs-fi button{display:grid;grid-template-columns:150px minmax(0,1fr) 76px;gap:12px;align-items:center;min-height:32px;border-radius:8px;padding:0 8px}
.rs-fi button:hover,.rs-fi button.on{background:var(--well)}
.rs-fi i{display:block;height:12px;border-radius:0 4px 4px 0;background:#6f86b3;min-width:2px}
.rs-fi span:last-child{text-align:right;white-space:nowrap}
/* reports */
.rs-ca{grid-template-columns:130px 160px minmax(120px,1fr) 100px 140px}
.rs-pl{position:relative;height:26px}
.rs-pl::before{content:"";position:absolute;left:0;right:0;top:12px;height:2px;border-radius:2px;background:rgba(255,255,255,.12)}
.rs-pl i{position:absolute;top:7px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#8ea3cc;box-shadow:0 0 0 2px var(--sheet);cursor:default}
.rs-pl u{position:absolute;top:2px;width:4px;height:22px;margin-left:-2px;border-radius:2px;background:#fff;box-shadow:0 0 0 2px var(--sheet)}
.rs-mi{display:inline-block;padding:4px 10px;border-radius:9px;font-size:13px;font-weight:600;white-space:nowrap;background:rgba(255,255,255,.07);color:#cfd6e3}
.rs-mi.g{background:rgba(31,174,108,.17);color:#5fe6a8}.rs-mi.b{background:rgba(224,76,103,.18);color:#ff8fa3}
.rs-who{margin:0 -16px -16px;padding:4px 16px 12px;border-top:1px solid var(--line);font-size:13px;color:#aab3c4}
.rs-who summary{cursor:pointer;padding:8px 0;font-weight:600;color:#cdd6e6;width:max-content}
.rs-who p{margin:0 0 6px}
.rs-rp{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.rs-rp a{display:flex;flex-direction:column;gap:8px;background:var(--sheet);border:1px solid var(--line);border-radius:16px;padding:14px 16px;min-width:0;transition:background .14s}
.rs-rp a:hover{background:var(--well)}
.rs-rp p{margin:0;font-size:15px;line-height:1.42;font-weight:500;text-wrap:pretty}
.rs-rp .k{margin-top:auto;display:flex;justify-content:space-between;gap:8px;font-size:13px;color:#9aa5b8}
.rs-rp+div .rs-b{margin-top:16px}
.rs-tip{position:fixed;z-index:60;pointer-events:none;padding:7px 11px;border-radius:9px;background:rgba(9,12,19,.96);border:1px solid rgba(255,255,255,.14);font-size:13px;line-height:1.4;color:var(--ink);white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,.4)}
.rs-tip[hidden]{display:none}
@media (max-width:1100px){.rs-pr{grid-template-columns:repeat(3,minmax(0,1fr))}.rs-co{grid-template-columns:repeat(3,minmax(0,1fr))}.rs-2{grid-template-columns:minmax(0,1fr) 300px}.rs-nav small{display:none}.rs-nav b{justify-content:center}
  .rs-f{grid-template-columns:220px 120px minmax(140px,1fr) 80px}.rs-ra{grid-template-columns:minmax(0,1fr) 90px 130px 60px}.rs-ca{grid-template-columns:110px 150px minmax(100px,1fr) 80px 136px}.rs-fi button{grid-template-columns:130px minmax(0,1fr) 70px}}
@media (max-width:860px){.rs-2{grid-template-columns:minmax(0,1fr)}.rs-rp{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-nav{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){.rs-in{padding:12px 12px 96px}
  .rs-nav{margin-bottom:20px}.rs-nav button{min-height:44px;padding:8px 6px}.rs-nav b{font-size:13px;gap:6px}.rs-nav .ic{width:14px;height:14px}
  .rs-h{gap:12px}.rs-h h2{font-size:21px}.rs-sh{flex-direction:column}.rs-sh button{height:40px}
  .rs .seg button,.rs-ch button{min-height:38px}.rs .rs-b{min-height:44px}.rs-ab summary,.rs-who summary{padding:12px 0}
  .rs-ch{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -12px 12px;padding:0 12px}.rs-ch::-webkit-scrollbar{display:none}
  .rs-un{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-un>div{padding:12px 14px}.rs-un strong{font-size:20px}.rs-un strong small{display:block;margin:0}
  .rs-r.hd{display:none}.rs-r.hd.k{display:grid}
  .rs-f{grid-template-columns:minmax(0,1fr) auto}.rs-f .rgw{grid-column:1/-1}.rs-f .wk,.rs-f.hd>:not(.rgw){display:none}
  .rs-v{grid-template-columns:98px minmax(0,1fr);gap:8px}.rs-v .bars small{display:none}
  .rs-w{grid-template-columns:24px minmax(0,1fr) auto}.rs-w .rs-po{grid-column:1/-1}
  .rs-co{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-co>div{padding:12px 14px}.rs-co .sum{grid-column:1/-1}.rs-co strong{font-size:21px}.rs-co .ch{display:block;margin:0}
  .rs-dl{grid-template-columns:minmax(0,1fr) auto}.rs-dl .dt{display:none}
  .rs-pr{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rs-ra{grid-template-columns:minmax(0,1fr) auto}.rs-ra .wh{grid-column:1;grid-row:2}.rs-ra .dt{grid-column:2;grid-row:2}
  .rs-fi button{grid-template-columns:126px minmax(0,1fr) 64px;min-height:40px}
  .rs-ca{grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;padding:14px 16px}.rs-ca .mw{grid-column:2;grid-row:1}.rs-ca .nw{grid-column:2;grid-row:2;text-align:right}.rs-ca .pl{grid-column:1/-1;grid-row:3}
  .rs-rp{grid-template-columns:minmax(0,1fr)}}
.rs-ca .lb{display:none}
@media (max-width:640px){.rs-ca .lb{display:block}.rs-map text{font-size:15px}}
`;

const VIEWS = [
  ['funds', 'scale', 'Big funds', 'what they bet on'],
  ['traders', 'trophy', 'Best traders', 'what they hold now'],
  ['tech', 'chip', 'Big tech', 'spending and deals'],
  ['energy', 'flame', 'Energy', 'oil, gas and ships'],
  ['startups', 'rocket', 'Startups', 'who raised money'],
  ['reports', 'check', 'Reports', 'and were they right'],
];
const R = { v: 'funds', d: {}, at: {}, err: {}, busy: {}, all: {}, fold: {}, box: null, shown: false, side: 'hf', mkt: 'all', raise: 'big', field: '', topic: '', year: '2026', own: null, world: null };
const $ = (s, el = R.box) => el && el.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const zh = window.PB_LANG === 'zh', L = (en, cn) => (zh ? cn : en);
const LOC = zh ? 'zh-CN' : 'en-GB';
const okUrl = u => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
const ext = u => `href="${esc(okUrl(u))}" target="_blank" rel="noopener"`;
const date = (d, o = { day: 'numeric', month: 'short' }) => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) ? new Date(t).toLocaleDateString(LOC, { timeZone: 'UTC', ...o }) : '—'; };
const my = d => date(d, { month: 'short', year: 'numeric' });
const usd = (v, z = '—') => {
  if (v == null || !Number.isFinite(v)) return z;
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  const f = (n, u) => s + '$' + (n >= 100 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')) + u;
  return a >= 999.5e9 ? f(a / 1e12, 'T') : a >= 999.5e6 ? f(a / 1e9, 'B') : a >= 999.5e3 ? f(a / 1e6, 'M') : a >= 1000 ? f(a / 1e3, 'K') : s + '$' + Math.round(a);
};
const pct = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : (Math.abs(v) < (d ? .05 : .5) ? '' : v > 0 ? '+' : '−') + Math.abs(v).toFixed(d) + '%');
const cls = (v, z = .05) => (v == null || Math.abs(v) < z ? '' : v > 0 ? 'up' : 'dn');
const num = v => Number(v).toLocaleString('en-US');
const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 6e4)); return m < 60 ? m + ' min ago' : m < 48 * 60 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };

/* a line of daily closes, its last one marked */
function spark(l, key) {
  const v = l.filter(x => x != null);
  if (v.length < 3) return '';
  const lo = Math.min(...v), k = Math.max(...v) - lo || 1, X = i => (i / (l.length - 1)) * 100, Y = x => 28 - ((x - lo) / k) * 26;
  const p = l.map((x, i) => (x == null ? '' : (i ? 'L' : 'M') + X(i).toFixed(2) + ' ' + Y(x).toFixed(2))).join('');
  return `<div class="rs-spw" data-sp="${key}"><svg class="rs-sp" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${p}"/></svg><i class="o" style="left:100%;top:${(Y(l[l.length - 1]) / 30 * 100).toFixed(1)}%"></i></div>`;
}
const head = (h, p) => `<div class="rs-h"><div><h2 class="notr">${esc(h)}</h2>${p ? `<p>${p}</p>` : ''}</div><div class="rs-sh"><button type="button" data-share="x" title="Post on X" aria-label="Post on X">${ic('x')}</button><button type="button" data-share="copy" title="Copy link" aria-label="Copy link">${ic('copy')}</button></div></div>`;
/* how it is measured, folded: one for each view, at the end */
const foot = t => `<details class="rs-ab" data-fold="about"${R.fold.about ? ' open' : ''}><summary>About these numbers</summary><p>${t}</p></details>`;
/* the first rows of a list, and the button for the rest */
const cut = (key, l, n) => (R.all[key] ? l : l.slice(0, n));
const more = (key, l, n, c = 'rs-more') => (l.length > n ? `<button type="button" class="${c}" data-all="${key}">${R.all[key] ? 'Show less' : `Show all ${num(l.length)}`}</button>` : '');
const seg = (attr, on, l) => `<div class="seg">${l.map(([k, n, c = '']) => `<button type="button" data-${attr}="${k}" class="${on === k ? 'on ' : ''}${c}">${n}</button>`).join('')}</div>`;

/* ---------------------------------------------------------------- funds */
const KIND = { crypto: 'Crypto', stocks: 'Stocks', rates: 'Rates and currencies', metals: 'Metals', energy: 'Energy', food: 'Food' };
const MK_ZH = { btc: '比特币', eth: '以太坊', spx: '标普500', ndx: '纳斯达克100', us10y: '美国10年期国债', usd: '美元', eur: '欧元', jpy: '日元', gold: '黄金', silver: '白银', copper: '铜', oil: '美国原油', gas: '美国天然气', wheat: '小麦', corn: '玉米' };
/* the same names inside a sentence */
const MK_IN = { spx: 'the S&P 500', ndx: 'the Nasdaq 100', usd: 'the US dollar', eur: 'the euro', jpy: 'the yen', gold: 'gold', silver: 'silver', copper: 'copper', wheat: 'wheat', corn: 'corn', eth: 'Ether' };
const mkIn = m => (zh ? MK_ZH[m.id] || m.name : MK_IN[m.id] || m.name);
const mk = m => (zh ? MK_ZH[m.id] || m.name : m.name);
const side = m => (R.side === 'am' ? { net: m.am, chg: m.amChg, rank: m.amRank, usd: m.amUsd } : { net: m.net, chg: m.chg, rank: m.rank, usd: m.usd });
const rankWord = r => (r == null ? '—' : r === 0 ? 'Most bearish in 3 years' : r === 100 ? 'Most bullish in 3 years' : r < 50 ? `More bearish than ${100 - r}% of weeks` : `More bullish than ${r}% of weeks`);
const odd = r => r != null && (r <= 5 || r >= 95);
const edge = s => Math.min(s.rank, 100 - s.rank);
const bet = (net, v) => `<b class="${net > 0 ? 'up' : 'dn'}">${net > 0 ? 'rises' : 'falls'}</b> <span class="notr">${usd(v == null ? null : Math.abs(v))}</span>`;
/* the least-hedged market at the edge of its range: the one line worth saying */
function fundsSay(d) {
  const l = d.markets.filter(m => !m.hedge && m.rank != null).sort((a, b) => edge(a) - edge(b)).slice(0, 2);
  const down = l.filter(m => m.rank < 50), up = l.filter(m => m.rank >= 50), nm = a => a.map(mkIn).join(L(' and ', '和'));
  if (!l.length) return L('What big funds bet on', '大基金在押注什么');
  return [down.length ? L(`Big funds have rarely been this negative on ${nm(down)}`, `大基金很少这样看空${nm(down)}`) : '', up.length ? L((down.length ? 'or' : 'Big funds have rarely been') + ` this positive on ${nm(up)}`, `很少这样看多${nm(up)}`) : ''].filter(Boolean).join(L(', ', '，'));
}
function funds(d) {
  const rows = d.markets.filter(m => side(m).net != null), un = rows.filter(m => odd(side(m).rank)).sort((a, b) => (a.hedge || 0) - (b.hedge || 0) || edge(side(a)) - edge(side(b))).slice(0, 4);
  const row = m => {
    const s = side(m), w = s.usd != null && s.net && s.chg != null ? s.usd / s.net * s.chg : null;
    return `<div class="rs-r rs-f"><span class="nm"><span class="notr">${esc(mk(m))}</span>${m.hedge && R.side === 'hf' ? '<span class="rs-tag">part hedge</span>' : ''}</span>
      <span>${bet(s.net, s.usd)}</span>
      <div class="rgw rs-rg" data-t="${esc(window.PB_T ? window.PB_T(rankWord(s.rank)) : rankWord(s.rank))}">${s.rank == null ? '' : `<i class="${odd(s.rank) ? 'x' : ''}" style="left:${Math.max(1, Math.min(99, s.rank))}%"></i>`}</div>
      <span class="wk r ${cls(w, 5e5)}">${w == null ? '—' : (w > 0 ? '+' : '') + usd(w)}</span></div>`;
  };
  return head(fundsSay(d), 'What funds hold in US futures, reported once a week.')
    + (un.length ? `<div class="rs-un">${un.map(m => { const s = side(m); return `<div><b class="notr">${esc(mk(m))}</b><strong class="${s.net > 0 ? 'up' : 'dn'}">${usd(s.usd == null ? null : Math.abs(s.usd))}<small>${s.net > 0 ? 'bet it rises' : 'bet it falls'}</small></strong><small>${rankWord(s.rank)}</small></div>`; }).join('')}</div>` : '')
    + `<div class="rs-pn"><div class="rs-top"><h3>Every market</h3>${seg('side', R.side, [['hf', 'Hedge funds'], ['am', 'Pension funds']])}</div>
      <div class="rs-t"><div class="rs-r rs-f hd k"><span>Market</span><span>They bet it</span><span class="rgw rs-en"><span>Bearish</span><span>Last 3 years</span><span>Bullish</span></span><span class="r">This week</span></div>${rows.map(row).join('')}</div></div>`
    + foot(`Positions on ${date(d.d, { day: 'numeric', month: 'long', year: 'numeric' })}. The dot shows where the bet sits between the most bearish and the most bullish week of the last 3 years; orange is rare. “Part hedge”: funds often own the real thing and sell the future against it, so read the change, not the size. Pension funds include mutual funds, and are not reported for metals, energy and food. Source: CFTC.`);
}

/* -------------------------------------------------------------- traders */
function tradersSay(d) {
  /* the clearest side, and eight against two is less clear than thirteen against four */
  const lean = x => Math.abs(x.ln - x.sn) / Math.sqrt(x.ln + x.sn), c = d.coins.filter(x => x.ln + x.sn >= 10).sort((a, b) => lean(b) - lean(a))[0];
  if (!c) return L('What the best traders hold now', '最赚钱的交易者现在持有什么');
  const dn = c.sn > c.ln;
  return L(`${c.name}: ${dn ? c.sn + ' of the best traders bet it falls, ' + c.ln + ' that it rises' : c.ln + ' of the best traders bet it rises, ' + c.sn + ' that it falls'}`,
    `最赚钱的交易者${dn ? '看空' : '看多'} ${c.name}：${dn ? c.sn + ' 人押注下跌，' + c.ln + ' 人押注上涨' : c.ln + ' 人押注上涨，' + c.sn + ' 人押注下跌'}`);
}
const TR_P = 'The 100 accounts that made the most on Hyperliquid this month.';
function traders(d) {
  if (!d.of || d.read < 20) return head(tradersSay({ coins: [] }), TR_P) + `<div class="rs-pn"><div class="rs-load">Reading their accounts: ${d.read || 0} of ${d.of || 100}<div class="rs-bar"><i style="width:${Math.round((d.read || 0) / (d.of || 100) * 100)}%"></i></div></div></div>`;
  const list = d.coins.filter(c => R.mkt === 'all' || (R.mkt === 'stk') === !!c.tradfi), top = Math.max(...list.map(c => Math.max(c.ln, c.sn)), 1);
  const w = n => (n ? Math.max(3, n / top * 62).toFixed(1) : 0) + '%', N = 12, T = 10;
  return head(tradersSay(d), TR_P)
    + `<div class="rs-pn"><div class="rs-top"><h3>How many bet on what</h3><div class="rs-lg"><span><i style="background:#e04c67"></i>it falls</span><span><i style="background:#1fae6c"></i>it rises</span></div>${seg('mkt', R.mkt, [['all', 'All'], ['cr', 'Crypto'], ['stk', 'Stocks, gold, oil']])}</div>
      <div class="rs-t">${cut('coins', list, N).map(c => `<div class="rs-r rs-v"><span class="nm notr">${esc(c.name)}</span><span class="bars notr"${c.was ? ` data-t="${esc(L('a day ago: ', '一天前：') + c.was[1] + ' / ' + c.was[0])}"` : ''}><span class="s"><small>${usd(c.su)}</small>${c.sn}<i style="width:${w(c.sn)}"></i></span><span class="l"><i style="width:${w(c.ln)}"></i>${c.ln}<small>${usd(c.lu)}</small></span></span></div>`).join('') || '<div class="rs-load">Nothing three of them hold here.</div>'}</div>${more('coins', list, N)}</div>
    <div class="rs-pn" style="margin-top:16px"><h3>The traders</h3>
      <div class="rs-t"><div class="rs-r rs-w hd"><span>#</span><span>Account</span><span class="r">This month</span><span>Biggest bets</span></div>
      ${cut('list', d.list, T).map(t => `<a class="rs-r rs-w" ${ext('https://app.hyperliquid.xyz/explorer/address/' + t.a)}><span class="d">${t.rank}</span><b class="notr">${esc(t.a.slice(0, 6) + '…' + t.a.slice(-4))}</b><span class="r up">+${usd(t.m)}</span><span class="rs-po notr">${t.pos === null ? '<small>…</small>' : t.pos.length ? t.pos.slice(0, 4).map(p => `<span class="${p[1] < 0 ? 's' : ''}">${esc(p[0])} ${usd(p[2])}</span>`).join('') : `<small>${L('nothing open', '没有持仓')}</small>`}</span></a>`).join('')}</div>${more('list', d.list, T)}</div>`
    + foot(`${d.read} of ${d.of} accounts read. Counted by trader, so one giant bet does not decide it. Accounts that trade their own size hundreds of times a month are left out: they make markets, they do not bet. A position here can be the other half of one somewhere else, and a good month is not a promise. Source: Hyperliquid’s public accounts.`);
}

/* ------------------------------------------------------------- big tech */
const techSay = d => {
  const t = d.total; if (!t) return L('What big tech does with its money', '科技巨头把钱花在哪里');
  const up = Math.round((t.year / t.ago - 1) * 100);
  return L(`Big tech spent ${usd(t.year)} on data centers and equipment in a year, up ${up}%`, `科技巨头一年在数据中心和设备上花了 ${usd(t.year)}，增长 ${up}%`);
};
const VERB = { buys: 'buys', invests: 'invests in', hires: 'takes over', owns: 'owns', builds: 'backs' };
const OWNERS = ['Nvidia', 'Alphabet', 'Amazon'];
function tech(d) {
  const t = d.total, N = innerWidth < 700 ? 6 : 9;
  const co = c => {
    const mx = Math.max(...c.q.map(x => x[1]), 1), g = c.ago > 0 ? (c.capex / c.ago - 1) * 100 : null;
    return `<div><b class="notr" style="display:block">${esc(c.name)}</b><strong>${usd(c.capex)}</strong><span class="ch">${g == null ? '' : pct(g) + ' in a year'}</span>
      <div class="rs-qs" role="img" aria-label="${esc(c.name)}: ${c.q.map(x => my(x[0]) + ' ' + usd(x[1])).join(', ')}">${c.q.map(x => `<i style="height:${Math.max(3, x[1] / mx * 100).toFixed(1)}%" data-t="${esc(L('3 months to ', '截至 ') + my(x[0]) + ' · ' + usd(x[1]))}"></i>`).join('')}</div>
      <p>${c.share == null ? '—' : c.share >= 1 ? 'More than all its sales' : `${Math.round(c.share * 100)}% of its sales`}</p></div>`;
  };
  return head(techSay(d), 'What each one spent in its last quarter. Tap a bar to see an earlier one.')
    + `<div class="rs-co">${t ? `<div class="sum"><b>All ${t.n} together</b><strong>${usd(t.year)}</strong><p>in 12 months, up from ${usd(t.ago)}</p></div>` : ''}${d.cos.map(co).join('')}</div>
    <div class="rs-2"><div class="rs-pn"><h3>What they buy and back</h3>
      <div class="rs-t">${cut('deals', d.deals, N).map(x => `<a class="rs-r rs-dl" ${ext(x.u)}><span class="dt d">${date(x.d)}</span><span><b class="notr">${esc(x.who)}</b> <span class="d">${VERB[x.kind]}</span> <b class="notr">${esc(x.what)}</b><p>${esc(x.x.replace(/ ?Price not given\.$/, ''))}</p></span><span class="r">${x.usd ? `<b>${usd(x.usd)}</b>${x.rep ? '<br><small>reported</small>' : ''}` : x.kind === 'owns' ? '' : '<small>no price</small>'}</span></a>`).join('')}</div>${more('deals', d.deals, N)}</div>
    <div class="rs-col"><div class="rs-pn"><h3>Stocks they hold</h3>${seg('own', R.own || OWNERS[0], OWNERS.map(n => [n, n, 'notr']))}<div class="rs-li" id="rsOwn" style="margin-top:12px">${own()}</div></div>
      ${d.news.length ? `<div class="rs-pn"><h3>Deals in the news</h3><div class="rs-li">${cut('news', d.news, 5).map(n => `<a class="notr" ${ext(n.u)}>${esc(n.t)}<small>${date(n.d)} · ${esc(n.host)}</small></a>`).join('')}</div>${more('news', d.news, 5)}</div>` : ''}</div></div>`
    + foot('Spending is “purchases of property and equipment” as filed with the SEC, by each company’s own quarter: all of it, not only AI, because none of them says how much is for AI. “Reported” prices come from the press, not the company. Stocks they hold are from their own quarterly filings; Microsoft, Meta, Oracle and Apple do not file one. Headlines are from Hacker News.');
}
const OWN = {};
function own() {
  const n = R.own || OWNERS[0], l = OWN[n];
  if (l === undefined) { loadOwn(n); return '<div class="d">Loading…</div>'; }
  if (!l) return '<div class="d">Not available right now.</div>';
  if (!l.length) return '<div class="d">No changes last quarter.</div>';
  return l.map(r => `<div><div class="rw"><b class="notr">${esc(r.ticker || r.asset)}</b><span class="${r.side === 'buy' ? 'up' : 'dn'}">${r.kind === 'new' ? 'new' : r.kind === 'out' ? 'sold all' : pct(r.pct)}</span></div><small>${r.afterUsd ? 'holds ' + usd(r.afterUsd) : ''}</small></div>`).join('')
    + `<div class="d notr">${esc(l[0].period || '')} · ${L('filed', '申报于')} ${date(l[0].filed)}</div>`;
}
async function loadOwn(n) {
  OWN[n] = null;
  try {
    const j = await (await fetch('/api/insiders/person?key=' + encodeURIComponent('funds:' + n))).json();
    if (!j.ok) throw 0;
    OWN[n] = j.rows.filter(r => r && r.src === 'funds').sort((a, b) => (b.afterUsd || b.usd || 0) - (a.afterUsd || a.usd || 0)).slice(0, 6);
  } catch { OWN[n] = null; setTimeout(() => { if (OWN[n] === null) delete OWN[n]; }, 20_000); }
  const el = document.getElementById('rsOwn'); if (el) el.innerHTML = own();
}

/* --------------------------------------------------------------- energy */
const EN_ZH = { wti: '美国原油', brent: '布伦特原油', gasoline: '汽油', diesel: '柴油', gas: '美国天然气', ttf: '欧洲天然气' };
const ST_ZH = { hormuz_strait: '霍尔木兹海峡', malacca_strait: '马六甲海峡', suez: '苏伊士运河', bab_el_mandeb: '曼德海峡', bosphorus: '博斯普鲁斯海峡', panama: '巴拿马运河', cape_of_good_hope: '好望角' };
const stN = s => (zh ? ST_ZH[s.id] || s.name : s.name);
function energySay(d) {
  const h = d.ships && d.ships.list.find(x => x.id === 'hormuz_strait');
  if (h && h.flow !== null && h.flow < .5) return h.flow < .05
    ? L('Almost no oil tankers are getting through the Strait of Hormuz', '几乎没有油轮通过霍尔木兹海峡')
    : L(`The Strait of Hormuz carries ${Math.round(h.flow * 100)}% of the oil tankers it did a year ago`, `霍尔木兹海峡的油轮运量只有一年前的 ${Math.round(h.flow * 100)}%`);
  const o = d.prices.find(p => p.id === 'brent');
  return o ? L(`Oil costs $${o.p.toFixed(0)} a barrel, ${pct(o.y1)} in a year`, `原油每桶 ${o.p.toFixed(0)} 美元，一年 ${pct(o.y1)}`) : L('Oil, gas and the ships that carry them', '石油、天然气和运输它们的船');
}
const FLOW = ['#e04c67', '#ffb454', '#1fae6c'], flowC = f => (f === null ? '#66748f' : FLOW[f < .5 ? 0 : f < .85 ? 1 : 2]);
function energy(d) {
  const g = d.gas, s = d.ships;
  return head(energySay(d), 'What oil and gas cost, and whether the ships are moving.')
    + `<div class="rs-pr">${d.prices.map(x => `<div><b class="notr">${esc(zh ? EN_ZH[x.id] : x.name)}</b><strong>${x.cur + x.p.toFixed(x.dec)}</strong><small>${esc(x.unit)}</small>${spark(x.s, 'p:' + x.id)}<div class="mv"><span class="${cls(x.d1)}">${pct(x.d1, 1)}</span><span><span class="d">1Y</span> <span class="${cls(x.y1, .5)}">${pct(x.y1)}</span></span></div></div>`).join('')}</div>
    <div class="rs-2"><div>${s ? `<div class="rs-pn"><div class="rs-top"><h3>Are the oil tankers getting through?</h3><div class="rs-lg"><span><i style="background:${FLOW[2]}"></i>as a year ago</span><span><i style="background:${FLOW[1]}"></i>fewer</span><span><i style="background:${FLOW[0]}"></i>far fewer</span></div></div>
      <div class="rs-map" id="rsMap"></div></div>` : ''}</div>
    <div class="rs-col">${g ? `<div class="rs-pn"><h3>US gas in storage</h3><span class="rs-big">${Math.abs(g.vsAvg).toFixed(1)}%</span><small>${g.vsAvg >= 0 ? 'more than usual' : 'less than usual'}</small><div class="rs-kv" style="margin-top:12px"><span class="d">Now</span><span>${num(g.now)} bcf</span></div><div class="rs-kv"><span class="d">Usual</span><span>${num(g.avg)} bcf</span></div></div>` : ''}
      ${d.bets.length ? `<div class="rs-pn"><h3>What funds bet</h3>${d.bets.map(m => `<div class="rs-kv"><span class="notr">${esc(mk(m))}</span><span>${bet(m.net, m.usd)}</span></div>`).join('')}<button type="button" class="rs-b" data-go="funds">${ic('scale')}All their bets</button></div>` : ''}
      <div class="rs-pn"><h3>Why did oil move?</h3><small>Its big days, with the news.</small><button type="button" class="rs-b" data-chart="oil" style="margin-top:0">${ic('chart')}Open the oil chart</button></div></div></div>`
    + foot(`Prices are the nearest futures contract, up to 10 minutes behind. ${s ? `Tankers: the 7 days to ${date(s.d)} against the same days a year before; a bigger circle carries more oil in a normal year. From the IMF’s PortWatch, computed by <a href="https://www.worldmonitor.app" target="_blank" rel="noopener">World Monitor</a> (CC BY 4.0). ` : ''}${g ? `Gas in storage on ${date(g.d)}, in billion cubic feet, from the US energy agency.` : ''}`);
}
/* Equal Earth, cut to where the oil moves */
const A1 = 1.340264, A2 = -.081106, A3 = .000893, A4 = .003796, RAD = Math.PI / 180;
function proj(lon, lat) {
  const t = Math.asin(Math.sqrt(3) / 2 * Math.sin(lat * RAD)), t2 = t * t, t6 = t2 * t2 * t2;
  return [lon * RAD * Math.cos(t) / (Math.sqrt(3) / 2 * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), -t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
/* which side of its circle a name sits on: 1 right, -1 left, 0 under */
const AT = { hormuz_strait: 1, bab_el_mandeb: 1, suez: -1, bosphorus: -1, malacca_strait: 0, panama: 1, cape_of_good_hope: 1 };
async function drawMap() {
  const el = document.getElementById('rsMap'), d = R.d.energy;
  if (!el || !d || !d.ships || el.firstChild) return;
  if (!R.world) { try { R.world = (await (await fetch('/world-110m.json')).json()).countries; } catch { return; } if (!document.getElementById('rsMap') || el.firstChild) return; }
  const phone = el.clientWidth < 520, box = phone ? [-22, 128, 60, -40] : [-112, 152, 62, -42], W = phone ? 380 : 800;
  const [x0] = proj(box[0], 0), [x1] = proj(box[1], 0), y0 = proj(0, box[2])[1], y1 = proj(0, box[3])[1], k = W / (x1 - x0), H = Math.round((y1 - y0) * k);
  const P = (lon, lat) => { const [x, y] = proj(lon, lat); return [(x - x0) * k, (y - y0) * k]; };
  let path = '';
  for (const c of R.world) for (const r of c.r) {
    let s = '', px = null;
    for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i] / 10, r[i + 1] / 10); if (px !== null && Math.abs(x - px) > W * .6) { s = ''; break; } s += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); px = x; }
    if (s) path += s + 'Z';
  }
  /* a strait nobody measured is not on it */
  const pts = d.ships.list.filter(x => x.flow !== null && Number.isFinite(x.lat) && x.lon > box[0] && x.lon < box[1]).sort((a, b) => b.mbd - a.mbd);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(pts.map(x => x.name + ' ' + Math.round(x.flow * 100) + '%').join(', '))}"><path class="ld" d="${path}"/>${pts.map(x => {
    const [cx, cy] = P(x.lon, x.lat), r = (phone ? 3.4 : 4.2) * Math.sqrt(x.mbd) * .92, c = flowC(x.flow), a = AT[x.id] ?? 1, tx = cx + a * (r + 7), ty = cy + (a ? 4.5 : r + 16);
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${c}" fill-opacity=".35" stroke="${c}" stroke-width="1.8"/><text class="notr" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${a > 0 ? 'start' : a < 0 ? 'end' : 'middle'}">${esc(phone ? stN(x).replace(/^Strait of | Canal$/g, '') : stN(x))} <tspan class="fg">${Math.round(x.flow * 100)}%</tspan></text>`;
  }).join('')}</svg>`;
}

/* ------------------------------------------------------------- startups */
const FI = { tech: 'Software and tech', health: 'Health and biotech', energy: 'Energy', industry: 'Factories and farms', finance: 'Finance', other: 'Other' };
function startupsSay(d) {
  const sum = d.fields.reduce((a, f) => a + f.usd, 0);
  if (!d.big[0]) return L('Who just raised money', '谁刚刚融到了钱');
  return L(`${num(d.n)} companies reported raising ${usd(sum)} since ${date(d.from)}`, `自${date(d.from)}以来，${num(d.n)} 家公司申报融资 ${usd(sum)}`);
}
function startups(d) {
  const all = (R.raise === 'big' ? d.big : d.fresh).filter(r => !R.field || r.field === R.field), mx = Math.max(...d.fields.map(f => f.usd), 1), N = innerWidth < 700 ? 8 : 14, ipo = d.ipo.filter(x => !x.spac);
  return head(startupsSay(d), 'US companies that took $1M or more from private investors.')
    + `<div class="rs-2"><div class="rs-col">
      ${d.fields.length > 1 ? `<div class="rs-pn"><div class="rs-top"><h3>Where the money goes</h3>${d.waiting ? `<small>still reading, ${num(d.waiting)} filings to go</small>` : ''}</div><div class="rs-fi">${d.fields.map(f => `<button type="button" data-field="${f.id}" class="${R.field === f.id ? 'on' : ''}"><span>${FI[f.id]}</span><i style="width:${(f.usd / mx * 100).toFixed(1)}%"></i><span>${usd(f.usd)}</span></button>`).join('')}</div></div>` : ''}
      <div class="rs-pn"><div class="rs-top"><h3>${R.field ? FI[R.field] : 'Who raised'}</h3>${seg('raise', R.raise, [['big', 'Biggest'], ['new', 'Newest']])}</div>
        <div class="rs-t">${cut('raises', all, N).map(r => `<a class="rs-r rs-ra" ${ext(r.u)}><span class="nm">${esc(r.name)}</span><span class="r"><b>${usd(r.sold)}</b>${r.debt ? ' <small>loan</small>' : ''}</span><span class="wh d"><span class="notr">${esc(r.where || '—')}</span>${r.year ? ` · ${L('since', '成立于')} ${r.year}` : ''}</span><span class="dt r d">${date(r.d)}</span></a>`).join('') || '<div class="rs-load">Reading the filings. The first ones show within minutes.</div>'}</div>${more('raises', all, N)}</div></div>
    <div class="rs-col">${d.launches.length ? `<div class="rs-pn"><h3>New from Y Combinator</h3>${d.agents ? `<small>${d.agents.n} of the last ${d.agents.of} are about AI agents.</small>` : ''}<div class="rs-li">${cut('yc', d.launches, 6).map(x => `<a ${ext('https://news.ycombinator.com/item?id=' + x.id)}><b class="notr">${esc(x.name)}</b><small class="notr">${esc(x.what)}</small></a>`).join('')}</div>${more('yc', d.launches, 6)}</div>` : ''}
      ${ipo.length ? `<div class="rs-pn"><h3>Going public soon</h3><div class="rs-li">${cut('ipo', ipo, 6).map(x => `<a ${ext(x.u)}><span class="rw"><b class="notr">${esc(x.name)}</b><small>${x.priced ? 'price set' : date(x.d)}</small></span></a>`).join('')}</div>${more('ipo', ipo, 6)}</div>` : ''}
      ${d.models.length ? `<div class="rs-pn"><h3>AI models rising now</h3><div class="rs-li">${d.models.slice(0, 6).map(x => `<a ${ext('https://huggingface.co/' + x.id)}><span class="rw"><b class="notr">${esc(x.name)}</b><small>${x.does}</small></span></a>`).join('')}</div></div>` : ''}</div></div>`
    + foot('US companies must tell the regulator within 15 days of taking private money. The amount is what they had raised by then; investors and valuations are not in the filing, and some companies file late or never. Funds, property and one-project companies are left out. “Going public soon”: filed in the last 45 days, no ticker yet. Sources: SEC, Hacker News, Hugging Face.');
}

/* -------------------------------------------------------------- reports */
/* every publisher in turn, and from each first what is not general economics */
function mixPapers(l) {
  const by = new Map(), out = [];
  for (const p of l) by.set(p.by, [...(by.get(p.by) || []), p]);
  const q = [...by.values()].map(a => a.slice().sort((x, y) => (x.topic === 'economy') - (y.topic === 'economy')));
  while (q.some(a => a.length)) for (const a of q) if (a.length) out.push(a.shift());
  return out;
}
const val = (q, v) => (v == null ? '—' : q.pts ? v.toFixed(1) + '%' : (q.cur || '') + num(Math.round(v)));
function reportsSay(d) {
  const b = d.was.find(q => q.id === 'btc'), o = d.was.find(q => q.id === 'brent');
  if (!b || b.miss == null || !o) return L('What the big reports say, and how right they were', '重要报告说了什么，准不准');
  return L(`A year ago banks saw Bitcoin near $150,000. It is ${val(b, b.is)}`, `一年前银行预测比特币接近 $150,000，现在是 ${val(b, b.is)}`);
}
function missW(q) {
  if (q.miss == null) return '<span class="rs-mi">—</span>';
  const m = q.miss, a = Math.abs(m);
  if (q.pts) return `<span class="rs-mi ${a < .3 ? 'g' : 'b'}">${a.toFixed(1)} points too ${m > 0 ? 'high' : 'low'}</span>`;
  return `<span class="rs-mi ${a <= 7 ? 'g' : a > 20 ? 'b' : ''}">${a < 1 ? 'spot on' : Math.round(a) + '% too ' + (m > 0 ? 'high' : 'low')}</span>`;
}
const nextW = q => (q.id === 'brent' || q.miss == null ? '' : q.pts ? `<span class="rs-mi">${q.miss > 0 ? 'up' : 'down'} ${Math.abs(q.miss).toFixed(1)} points</span>` : `<span class="rs-mi">${pct(q.miss)}</span>`);
const Q_ZH = { spx: '标普500', btc: '比特币', gold: '黄金', brent: '布伦特原油', fed: '美联储利率' };
const span = q => { const v = q.c.map(c => c[1]), a = Math.min(...v), b = Math.max(...v); return a === b ? val(q, a) : val(q, a) + '–' + (q.pts ? val(q, b) : num(Math.round(b))); };
/* each forecast a dot, what it came to a white mark, on one line */
function line(q) {
  const all = [...q.c.map(c => c[1]), ...(q.is == null ? [] : [q.is])], lo = Math.min(...all), k = Math.max(...all) - lo, X = v => (k ? 3 + (v - lo) / k * 94 : 50).toFixed(1);
  return `<div class="rs-pl pl notr">${q.c.map(c => `<i style="left:${X(c[1])}%" data-t="${esc(c[0] + ' · ' + val(q, c[1]))}"></i>`).join('')}${q.is == null ? '' : `<u style="left:${X(q.is)}%" data-t="${esc(val(q, q.is))}"></u>`}</div>`;
}
function reports(d) {
  const past = R.year === '2026', qs = past ? d.was : d.next, open = past && qs.some(q => !q.done);
  const T = d.topics, rs = d.reports.filter(r => !R.topic || r.topic === R.topic), ps = mixPapers(d.papers.filter(p => !R.topic || p.topic === R.topic)), N = 6;
  const isW = past ? (open ? 'It is' : 'It was') : 'Now';
  return head(reportsSay(d), 'How the last forecasts did, then one line from each new report.')
    + `<div class="rs-pn" style="margin-bottom:24px"><div class="rs-top"><h3>Were they right?</h3><div class="rs-lg"><span><i style="background:#8ea3cc"></i>forecasts</span><span><i style="background:#fff;border-radius:2px;width:4px;height:12px;vertical-align:-1px"></i>${past ? 'what happened' : 'now'}</span></div>${seg('year', R.year, [['2026', 'For 2026'], ['2027', 'For 2027']])}</div>
      <div class="rs-t"><div class="rs-r rs-ca hd"><span></span><span>They said</span><span></span><span>${isW}</span><span></span></div>
      ${qs.map(q => `<div class="rs-r rs-ca"><span><b class="notr">${esc(zh ? Q_ZH[q.id] : q.name)}</b><br><small>${esc(q.ask)}</small></span><span><small class="lb">They said</small><b class="notr">${span(q)}</b></span>${line(q)}<span class="nw"><small class="lb">${isW}</small><b class="notr">${!past && q.id === 'brent' ? '$' + num(Math.round(q.is)) : val(q, q.is)}</b></span><span class="mw r">${past ? missW(q) : nextW(q)}</span></div>`).join('')}</div>
      <details class="rs-who" data-fold="who"${R.fold.who ? ' open' : ''} style="margin-top:8px"><summary>Who said what</summary>${qs.map(q => `<p class="notr"><b>${esc(zh ? Q_ZH[q.id] : q.name)}</b> · ${q.c.map(c => `<a ${ext(c[3])}>${esc(c[0])} ${val(q, c[1])}</a>`).join(' · ')}</p>`).join('')}</details></div>
    <div class="rs-top"><h3>What the new reports say</h3></div>
    <div class="rs-ch"><button type="button" data-topic="" class="${R.topic ? '' : 'on'}">All</button>${Object.entries(T).map(([k, n]) => `<button type="button" data-topic="${k}" class="${R.topic === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="rs-rp">${cut('reps', rs, N).map(r => `<a ${ext(r.u)} title="${esc(r.t)}"><p>${esc(r.x)}</p><span class="k"><span class="notr">${esc(r.by)}</span><span>${my(r.d)}</span></span></a>`).join('') || '<div class="rs-load">No report on this yet.</div>'}</div><div style="text-align:center">${more('reps', rs, N, 'rs-b')}</div>
    ${ps.length ? `<div class="rs-pn" style="margin-top:24px"><h3>New research papers</h3><div class="rs-li">${cut('papers', ps, N).map(p => `<a ${ext(p.u)}><span class="notr">${esc(p.t)}</span><small><span class="notr">${esc(p.by)}</span>${p.d ? ' · ' + date(p.d) : ''}</small></a>`).join('')}</div>${more('papers', ps, N)}</div>` : ''}`
    + foot(`Forecasts as they stood in ${past ? 'late 2025' : 'December 2026'}. ${open ? 'The last closing prices of the year settle them. ' : ''}Oil is the average of the year. Reports are summed up in our words; papers are titles only, and we have not checked what they say.`);
}

/* ------------------------------------------------------------- plumbing */
const DRAW = { funds, traders, tech, energy, startups, reports };
const SAY = { funds: fundsSay, traders: tradersSay, tech: techSay, energy: energySay, startups: startupsSay, reports: reportsSay };
const EVERY = { funds: 30, traders: 1, tech: 30, energy: 5, startups: 2, reports: 10 };
async function load(v = R.v) {
  if (R.busy[v] || (R.d[v] && Date.now() - R.at[v] < EVERY[v] * 6e4)) return;
  R.busy[v] = true;
  try {
    const r = await fetch('/api/research?view=' + v), j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || 'http ' + r.status);
    R.d[v] = j; R.at[v] = Date.now(); R.err[v] = 0;
  } catch { R.err[v] = (R.err[v] || 0) + 1; if (!R.d[v] && R.err[v] < 6) setTimeout(() => { if (R.shown && R.v === v) load(v); }, 1500 * R.err[v] * R.err[v]); }
  R.busy[v] = false;
  if (R.shown && R.v === v) { render(); if (typeof window.stats === 'function') window.stats(); }
}
function render() {
  if (!R.box) return;
  const el = $('.rs'), y = el ? el.scrollTop : 0, d = R.d[R.v];
  let body;
  if (!d) body = `<div class="rs-load">${R.err[R.v] >= 3 ? 'This could not load. It tries again by itself.' : 'Loading…'}</div>`;
  else try { body = (d.old || (d.now && Date.now() - d.now > 3 * 36e5) ? `<p class="d" style="margin:0 0 8px">This copy is from ${ago(d.now)}.</p>` : '') + DRAW[R.v](d); } catch (e) { console.error(e); body = '<div class="rs-load">This could not be drawn.</div>'; }
  R.box.innerHTML = `<div class="rs"><div class="rs-in"><div class="rs-nav" role="tablist">${VIEWS.map(([k, i, n, s]) => `<button type="button" role="tab" aria-selected="${R.v === k}" data-go="${k}" class="${R.v === k ? 'on' : ''}"><b>${ic(i)}<span>${n}</span></b><small>${s}</small></button>`).join('')}</div>${body}</div></div><div class="rs-tip" hidden></div>`;
  $('.rs').scrollTop = y;
  if (R.v === 'energy') drawMap();
}
function url() {
  try { const u = new URL(location.href); u.searchParams.set('source', 'research'); u.searchParams.set('view', R.v); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch { /* the address is only a courtesy */ }
}
function go(v) {
  if (!DRAW[v]) return;
  R.v = v; R.fold = {}; render(); $('.rs').scrollTop = 0; url(); load(v);
  if (typeof window.stats === 'function') window.stats();
}
function share(how, b) {
  const link = 'https://pumpbubble.fun/?source=research&view=' + R.v, d = R.d[R.v], t = d ? SAY[R.v](d) : '';
  if (how === 'x') { open('https://x.com/intent/post?text=' + encodeURIComponent(t + '\n\n') + '&url=' + encodeURIComponent(link) + '&via=pumpbubblefun', '_blank', 'noopener'); return; }
  navigator.clipboard.writeText(link).then(() => { b.innerHTML = ic('check'); setTimeout(() => { b.innerHTML = ic('copy'); }, 1600); }).catch(() => {});
}
function tip(ev) {
  const t = $('.rs-tip'); if (!t) return;
  const q = ev && ev.target.closest('[data-t]'), sp = ev && ev.target.closest('[data-sp]');
  let s = q ? q.dataset.t : '';
  if (sp) {
    const r = sp.getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), p = R.d.energy.prices.find(x => x.id === sp.dataset.sp.slice(2)), i = Math.round(f * (p.s.length - 1));
    s = p.cur + p.s[i].toFixed(p.dec) + ' · ' + L('about ', '约 ') + my(new Date(Date.parse(p.from) + (Date.parse(p.d) - Date.parse(p.from)) * i / (p.s.length - 1)).toISOString().slice(0, 10));
  }
  t.hidden = !s; if (!s) return;
  t.textContent = s;
  t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, ev.clientX - t.offsetWidth / 2)) + 'px'; t.style.top = Math.max(8, ev.clientY - t.offsetHeight - 14) + 'px';
}
function wire(box) {
  box.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const s = b.dataset;
    if (s.go) go(s.go);
    else if (s.share) share(s.share, b);
    else if (s.all) {
      const key = s.all, less = R.all[key]; R.all[key] = !less; render();
      /* folding a long list back must not leave the reader far below it */
      if (less) { const n = $(`[data-all="${key}"]`); if (n) n.scrollIntoView({ block: 'center' }); }
    }
    else if (s.side) { R.side = s.side; render(); }
    else if (s.mkt) { R.mkt = s.mkt; render(); }
    else if (s.raise) { R.raise = s.raise; render(); }
    else if (s.field) { R.field = R.field === s.field ? '' : s.field; render(); }
    else if ('topic' in s) { R.topic = s.topic; render(); }
    else if (s.year) { R.year = s.year; render(); }
    else if (s.own) { R.own = s.own; render(); }
    else if (s.chart && window.openWhy) window.openWhy(s.chart);
  });
  /* an open fold stays open through the page's own refresh */
  box.addEventListener('toggle', ev => { const k = ev.target.dataset && ev.target.dataset.fold; if (k) R.fold[k] = ev.target.open; }, true);
  box.addEventListener('pointermove', tip);
  box.addEventListener('pointerdown', tip);
  box.addEventListener('pointerleave', () => tip(null));
  let w = innerWidth;
  addEventListener('resize', () => { if (R.shown && R.v === 'energy' && Math.abs(innerWidth - w) > 80) { w = innerWidth; render(); } });
}

window.Research = {
  open(v) { if (DRAW[v]) { R.v = v; if (R.shown) go(v); } },
  show(box) {
    R.shown = true;
    if (R.box !== box) {
      R.box = box; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      wire(box);
      setInterval(() => { if (R.shown && !document.hidden) load(); }, 60_000);
    }
    render(); url(); load();
  },
  hide() {
    if (!R.shown) return;
    R.shown = false;
    /* another tab is open: a reload must not come back here */
    try { const u = new URL(location.href); if (u.searchParams.get('source') === 'research') { u.searchParams.delete('source'); u.searchParams.delete('view'); history.replaceState(null, '', u.pathname + u.search + u.hash); } } catch { /* only a courtesy */ }
  },
  /* the page's header figures while this tab is open */
  head() {
    const d = R.d[R.v], x = n => `<span class="notr">${esc(n)}</span>`;
    if (!d) return null;
    if (R.v === 'funds') return [['Markets', String(d.markets.length)], ['Bets on a rise / a fall', `<span class="up">${d.markets.filter(m => m.net > 0).length}</span> / <span class="dn">${d.markets.filter(m => m.net < 0).length}</span>`], ['Positions on', x(date(d.d))]];
    if (R.v === 'traders') return [['Traders read', d.read + ' / ' + d.of], ['Made this month', d.list.length ? usd(d.list.reduce((a, t) => a + t.m, 0)) + '+' : '—'], ['Most held', d.coins[0] ? x(d.coins[0].name) : '—']];
    if (R.v === 'tech') return [['Spent in 12 months', d.total ? usd(d.total.year) : '—'], ['Year before', d.total ? usd(d.total.ago) : '—'], ['Biggest spender', d.cos[0] ? x(d.cos[0].name) : '—']];
    if (R.v === 'energy') { const f = id => { const p = d.prices.find(q => q.id === id); return p ? `${p.cur}${p.p.toFixed(p.dec)} <span class="${cls(p.d1)}">${pct(p.d1, 1)}</span>` : '—'; }; return [['Brent oil', f('brent')], ['US gas', f('gas')], ['Europe’s gas', f('ttf')]]; }
    if (R.v === 'startups') return [['Raised', d.n ? usd(d.fields.reduce((a, f) => a + f.usd, 0)) : '—'], ['Companies', d.n ? num(d.n) : '—'], ['Going public soon', d.n ? String(d.ipo.filter(q => !q.spac).length) : '—']];
    const far = d.was.filter(q => q.miss != null && !q.pts).sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss)), n = q => (q ? x(zh ? Q_ZH[q.id] : q.name) : '—');
    return [['Reports', String(d.reports.length)], ['Furthest off', n(far[0])], ['Closest', n(far[far.length - 1])]];
  },
};
if (window.researchReady) window.researchReady();
