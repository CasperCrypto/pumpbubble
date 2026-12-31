/* pumpbubble.fun — the Research tab: what big funds bet on, what the best
   traders hold, what big tech spends and buys, energy, startups, and the big
   reports with their hit rate. Loaded the first time the tab is opened; each
   view is one read of /api/research?view=… (src/desk.mjs).

   What it may say: this is what they filed, this is what it cost, this is how
   far off they were. Never what will happen next, and never a figure nobody
   published: a missing one is a dash. */

const CSS = `
.rs{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:var(--ink);font-variant-numeric:tabular-nums}
.rs button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
.rs button:focus-visible,.rs a:focus-visible{outline:2px solid var(--mint2);outline-offset:2px}
.rs a{color:inherit;text-decoration:none}
.rs-in{max-width:1240px;margin:0 auto;padding:12px 16px 44px}
.rs small,.rs .d{color:#98a2b5}
.rs .up{color:#3fe09a}.rs .dn{color:#ff7088}
.rs-nav{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;margin-bottom:18px}
.rs-nav button{min-width:0;padding:10px 12px;border-radius:12px;background:var(--sheet);border:1px solid var(--line);transition:background .14s,border-color .14s}
.rs-nav button:hover{background:var(--well)}
.rs-nav button.on{background:var(--key2);border-color:#51617f}
.rs-nav b{display:flex;align-items:center;gap:7px;font-weight:600;font-size:13.5px;white-space:nowrap}
.rs-nav .ic{width:15px;height:15px;color:#aab3c4;flex:none}.rs-nav .on .ic{color:#fff}
.rs-nav small{display:block;font-size:12px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-h{display:flex;align-items:flex-start;gap:12px 20px;margin:0 2px 14px}
.rs-h>div:first-child{flex:1 1 auto;min-width:0}
.rs-h h2{font-size:22px;line-height:1.25;font-weight:600;margin:0;letter-spacing:-.01em;text-wrap:balance;max-width:34em}
.rs-h p{margin:5px 0 0;font-size:13.5px;line-height:1.5;color:#aab3c4;max-width:74ch}
.rs-sh{display:flex;gap:7px;flex:none}
.rs-sh button,.rs .rs-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:0 12px;border-radius:9px;background:var(--key)!important;box-shadow:0 2px 0 var(--key-e);font-size:12.5px;font-weight:600;white-space:nowrap}
.rs-sh button:hover,.rs .rs-b:hover{background:var(--key2)!important}
.rs-sh button:active,.rs .rs-b:active{transform:translateY(2px);box-shadow:none}
.rs-pn{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:14px 16px;min-width:0}
.rs-pn>h3,.rs-h3{font-size:15px;font-weight:600;margin:0 0 2px}
.rs-pn>small,.rs-s{display:block;font-size:12.5px;line-height:1.45;color:#98a2b5;margin-bottom:10px;max-width:80ch}
.rs-top{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;margin:0 0 8px}
.rs-top h3{font-size:15px;font-weight:600;margin:0;margin-right:auto}
.rs .seg{margin:0;width:max-content;max-width:100%}
.rs .seg button{font-weight:600;font-size:12px;padding:7px 12px;color:var(--dim);white-space:nowrap}
.rs .seg button.on{color:#fff;background:var(--key2)}
.rs-ch{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
.rs-ch button{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:99px;font-size:12px;font-weight:500;color:#aab3c4;background:var(--sheet);border:1px solid var(--line);white-space:nowrap}
.rs-ch button.on{color:#fff;background:var(--key2);border-color:#51617f}
.rs-2{display:grid;grid-template-columns:minmax(0,1fr) 372px;gap:14px;align-items:start;margin-top:14px}
.rs-2>div{display:grid;gap:14px;min-width:0}
.rs-fine{font-size:11.5px;line-height:1.55;color:#7f8a9e;margin:16px 2px 0;max-width:100ch}
.rs-fine a{text-decoration:underline;text-underline-offset:2px}
.rs-load{padding:70px 24px;text-align:center;color:var(--dim);font-size:13.5px}
.rs-tag{display:inline-block;font-size:11px;font-weight:500;line-height:1.5;padding:0 7px;border-radius:99px;background:rgba(255,255,255,.07);color:#aab3c4;white-space:nowrap}
/* unusual right now */
.rs-un{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:16px}
.rs-un>div{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:12px 14px;min-width:0}
.rs-un b{display:block;font-size:14px;font-weight:600}
.rs-un strong{display:block;font-size:22px;font-weight:600;line-height:1.25;margin:3px 0 1px;white-space:nowrap}
.rs-un small{display:block;font-size:12.5px;line-height:1.4}
/* rows with a header */
.rs-t{margin:0 -16px;border-top:1px solid var(--line)}
.rs-r{display:grid;align-items:center;gap:4px 16px;padding:9px 16px;border-bottom:1px solid rgba(255,255,255,.05);font-size:13.5px;line-height:1.4;min-width:0}
.rs-r:last-child{border-bottom:0}
a.rs-r:hover{background:var(--well)}
.rs-r.hd{font-size:12px;color:#7f8a9e;padding-top:8px;padding-bottom:8px}
.rs-r .nm{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis}
.rs-r .r{text-align:right;white-space:nowrap}
.rs-r small{font-size:12px}
.rs-r>*{min-width:0}
.rs-sec{padding:10px 16px 5px;font-size:12px;font-weight:600;color:#98a2b5;background:rgba(255,255,255,.02);border-bottom:1px solid rgba(255,255,255,.05)}
.rs-f{grid-template-columns:168px 150px minmax(180px,1fr) 150px 128px}
.rs-f b{font-weight:600}
.rs-rg{position:relative;height:18px}
.rs-rg::before{content:"";position:absolute;left:0;right:0;top:8px;height:2px;border-radius:2px;background:rgba(255,255,255,.14)}
.rs-rg::after{content:"";position:absolute;left:50%;top:4px;height:10px;width:1px;background:rgba(255,255,255,.22)}
.rs-rg i{position:absolute;top:3px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#aab8d4;box-shadow:0 0 0 2px var(--sheet);z-index:1}
.rs-rg i.x{background:#ffb454}
.rs-sp{display:block;width:100%;height:30px;overflow:visible}
.rs-sp path{fill:none;stroke:#9fb0d0;stroke-width:1.6;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.rs-sp line{stroke:rgba(255,255,255,.16);stroke-width:1;vector-effect:non-scaling-stroke}
.rs-spw{position:relative}
.rs-spw .o{position:absolute;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px var(--sheet)}
/* traders */
.rs-v{grid-template-columns:150px minmax(0,1fr) 92px;gap:4px 14px}
.rs-r.hd .bars{gap:2px 18px}.rs-v .bars{display:grid;grid-template-columns:1fr 1fr;gap:2px;align-items:center}
.rs-v .bars span{display:flex;align-items:center;gap:7px;min-width:0;font-size:12.5px;white-space:nowrap}
.rs-v .bars span:first-child{justify-content:flex-end}
.rs-v .bars i{display:block;height:14px;min-width:2px;flex:none}
.rs-v .bars .s i{background:#e04c67;border-radius:4px 0 0 4px}.rs-v .bars .l i{background:#1fae6c;border-radius:0 4px 4px 0}
.rs-v .bars small{overflow:hidden;text-overflow:ellipsis}
.rs-w{grid-template-columns:28px 128px 96px minmax(0,1fr)}
.rs-po{display:flex;flex-wrap:wrap;gap:5px}
.rs-po span{font-size:12px;line-height:1.5;padding:2px 8px;border-radius:7px;background:var(--well);white-space:nowrap}
.rs-po span::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:#1fae6c}
.rs-po span.s::before{background:#e04c67}
/* big tech */
.rs-co{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.rs-co>div{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:12px 14px 10px;min-width:0}
.rs-co h4{font-size:14px;font-weight:600;margin:0;display:flex;justify-content:space-between;gap:8px}
.rs-co h4 small{font-weight:400;font-size:12px}
.rs-co strong{font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-.01em}
.rs-co .ch{font-size:13px;font-weight:600;margin-left:8px}
.rs-qs{display:flex;align-items:flex-end;gap:3px;height:62px;margin:8px 0 5px}
.rs-qs i{flex:1;min-width:0;border-radius:3px 3px 0 0;background:#4a5a7c;position:relative}
.rs-qs i:last-child{background:#9db7ee}
.rs-qs i:hover{background:#c9d8fa}
.rs-co p{margin:0;font-size:12.5px;line-height:1.45;color:#aab3c4}
.rs-co .sum{background:linear-gradient(160deg,#18233c,#111827);display:flex;flex-direction:column;justify-content:center}
.rs-co .sum strong{font-size:30px}
.rs-dl{grid-template-columns:78px minmax(0,1fr) 104px;align-items:start}
.rs-dl b{font-weight:600}
.rs-dl p{margin:1px 0 0;color:#aab3c4;font-size:12.5px;line-height:1.45}
.rs-dl .r b{font-size:15px}
.rs-li a,.rs-li .li{display:block;padding:9px 16px;margin:0 -16px;border-top:1px solid rgba(255,255,255,.05);font-size:13px;line-height:1.4}
.rs-li a:hover{background:var(--well)}
.rs-li small{font-size:12px;display:block}
.rs-li .rw{display:flex;justify-content:space-between;gap:12px}
.rs-li .rw>:last-child{white-space:nowrap}
/* energy */
.rs-pr{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}
.rs-pr>div{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:11px 13px;min-width:0}
.rs-pr b{display:block;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-pr strong{display:block;font-size:22px;font-weight:600;line-height:1.3}
.rs-pr small{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-pr .rs-sp{height:34px;margin:6px 0 5px}
.rs-pr .mv{display:flex;justify-content:space-between;gap:4px;font-size:12px}
.rs-map{position:relative;border-radius:12px;overflow:hidden;background:#0a101c;margin:0 0 10px}
.rs-map svg{display:block;width:100%;height:auto}
.rs-map .ld{fill:#1d2839;stroke:#0a101c;stroke-width:.5}
.rs-map text{font-size:12px;fill:#dfe6f2;paint-order:stroke;stroke:#0a101c;stroke-width:3px;stroke-linejoin:round}
.rs-map .sb{fill:#aab3c4;font-size:11px}
.rs-st{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) 78px;gap:3px 12px}
.rs-st .tr{height:8px;border-radius:4px;background:rgba(255,255,255,.08);position:relative}
.rs-st .tr i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;min-width:3px}
.rs-kv{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:7px 0;border-top:1px solid var(--line)}
.rs-kv>:last-child{white-space:nowrap;font-weight:600}
/* startups */
.rs-ra{grid-template-columns:minmax(0,1.5fr) 118px minmax(0,1fr) 84px}
.rs-fi{display:grid;gap:7px;margin:2px 0 4px}
.rs-fi button{display:grid;grid-template-columns:132px minmax(0,1fr) 116px;gap:10px;align-items:center;font-size:13px;min-height:26px;border-radius:7px;padding:0 6px;margin:0 -6px}
.rs-fi button:hover,.rs-fi button.on{background:var(--well)}
.rs-fi i{display:block;height:10px;border-radius:0 4px 4px 0;background:#6f86b3;min-width:2px}
.rs-fi span:last-child{text-align:right;white-space:nowrap}
/* reports */
.rs-ca{grid-template-columns:150px minmax(0,1fr) 116px 132px}
.rs-ca .c{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
.rs-ca .c a{white-space:nowrap}.rs-ca .c a:hover{text-decoration:underline;text-underline-offset:2px}
.rs-ca .c small{font-size:12.5px}
.rs-ca .is b{display:block;font-size:16px;font-weight:600}
.rs-mi{display:inline-block;padding:4px 10px;border-radius:9px;font-size:12.5px;font-weight:600;white-space:nowrap;background:rgba(255,255,255,.07);color:#cfd6e3}
.rs-mi.g{background:rgba(31,174,108,.17);color:#5fe6a8}.rs-mi.b{background:rgba(224,76,103,.18);color:#ff8fa3}
.rs-rp{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px}
.rs-rp a{display:flex;flex-direction:column;background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:13px 15px;min-width:0;transition:background .14s}
.rs-rp a:hover{background:var(--well)}
.rs-rp .k{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#98a2b5}
.rs-rp p{margin:7px 0 9px;font-size:15px;line-height:1.42;font-weight:500;text-wrap:pretty}
.rs-rp .s{margin-top:auto;font-size:12.5px;color:#aab3c4;line-height:1.4}
.rs-tip{position:fixed;z-index:60;pointer-events:none;padding:7px 10px;border-radius:9px;background:rgba(9,12,19,.96);border:1px solid rgba(255,255,255,.14);font-size:12px;line-height:1.4;color:var(--ink);white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,.4)}
.rs-tip[hidden]{display:none}
@media (max-width:1180px){.rs-pr{grid-template-columns:repeat(3,minmax(0,1fr))}.rs-co{grid-template-columns:repeat(3,minmax(0,1fr))}.rs-2{grid-template-columns:minmax(0,1fr) 320px}.rs-f{grid-template-columns:150px 136px minmax(140px,1fr) 120px 110px}}
@media (max-width:900px){.rs-2{grid-template-columns:minmax(0,1fr)}.rs-rp{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-nav small{display:none}
  .rs-nav{margin-bottom:14px}.rs-nav button{padding:9px 10px}}
@media (max-width:820px){.rs-nav{grid-template-columns:repeat(3,minmax(0,1fr))}.rs-nav b{justify-content:center}}
@media (max-width:640px){.rs-in{padding:10px 12px 96px}.rs-nav{margin-bottom:12px}.rs-nav button{min-height:42px;padding:8px 6px}.rs-nav b{font-size:13px;gap:5px}.rs-nav .ic{width:14px;height:14px}
  .rs-h{flex-direction:column;gap:10px}.rs-h h2{font-size:20px}.rs-sh button,.rs .rs-b{min-height:40px}
  .rs-un{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-un>div{padding:10px 12px}.rs-un strong{font-size:18px}
  .rs-ch{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -14px 10px;padding:0 14px}.rs-ch::-webkit-scrollbar{display:none}.rs-ch button{min-height:36px}
  .rs-pn{padding:12px 14px}.rs-t{margin:0 -14px}.rs-r,.rs-sec{padding-left:14px;padding-right:14px}.rs-li a,.rs-li .li{padding-left:14px;padding-right:14px;margin:0 -14px}
  .rs-r.hd{display:none}.rs .seg button{min-height:36px}
  .rs-f{grid-template-columns:minmax(0,1fr) auto}.rs-f .rs-spw,.rs-f .wk{display:none}.rs-f .rgw{grid-column:1/-1}
  .rs-v{grid-template-columns:minmax(0,1fr) auto}.rs-v .bars{grid-column:1/-1;grid-row:2}.rs-v .bars small{display:none}
  .rs-w{grid-template-columns:24px minmax(0,1fr) auto}.rs-w .rs-po{grid-column:1/-1}
  .rs-co{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-co>div{padding:11px 12px 9px}.rs-co .sum{grid-column:1/-1}.rs-co strong{font-size:20px}.rs-co .ch{margin:0;display:block}.rs-co h4 small{display:none}
  .rs-dl{grid-template-columns:minmax(0,1fr) auto}.rs-dl .dt{grid-column:1/-1;font-size:12px}
  .rs-pr{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-st{grid-template-columns:minmax(0,1fr) auto}.rs-st .tr{grid-column:1/-1;grid-row:2}
  .rs-ra{grid-template-columns:minmax(0,1fr) auto}.rs-ra .wh{grid-column:1;grid-row:2;font-size:12px}.rs-ra .dt{grid-column:2;grid-row:2;font-size:12px}
  .rs-fi button{grid-template-columns:118px minmax(0,1fr) 100px}
  .rs-ca{grid-template-columns:minmax(0,1fr) auto}.rs-ca .c{grid-column:1/-1;grid-row:2}.rs-ca .is{grid-column:1;grid-row:3}.rs-ca .mw{grid-column:2;grid-row:3}
  .rs-rp{grid-template-columns:minmax(0,1fr)}}
`;

const VIEWS = [
  ['funds', 'scale', 'Big funds', 'what they bet on'],
  ['traders', 'trophy', 'Best traders', 'what they hold now'],
  ['tech', 'chip', 'Big tech', 'spending and deals'],
  ['energy', 'flame', 'Energy', 'oil, gas and ships'],
  ['startups', 'rocket', 'Startups', 'who just raised money'],
  ['reports', 'check', 'Reports', 'and were they right'],
];
const R = { v: 'funds', d: {}, at: {}, err: {}, busy: {}, box: null, shown: false, side: 'hf', mkt: 'all', raise: 'big', field: '', topic: '', year: '2026', own: null, world: null };
const $ = (s, el = R.box) => el && el.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const zh = window.PB_LANG === 'zh', L = (en, cn) => (zh ? cn : en);
const LOC = zh ? 'zh-CN' : 'en-GB';
const okUrl = u => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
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

/* a line of closes or positions; `zero` draws where nothing is held */
function spark(l, { zero = false, key = '' } = {}) {
  const v = l.filter(x => x != null);
  if (v.length < 3) return '';
  let lo = Math.min(...v), hi = Math.max(...v);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const k = hi - lo || 1, X = i => (i / (l.length - 1)) * 100, Y = x => 28 - ((x - lo) / k) * 26;
  const p = l.map((x, i) => (x == null ? '' : (i ? 'L' : 'M') + X(i).toFixed(2) + ' ' + Y(x).toFixed(2))).join('');
  return `<div class="rs-spw"${key ? ` data-sp="${key}"` : ''}><svg class="rs-sp" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${zero ? `<line x1="0" x2="100" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>` : ''}<path d="${p}"/></svg><i class="o" style="left:100%;top:${(Y(l[l.length - 1]) / 30 * 100).toFixed(1)}%"></i></div>`;
}
const head = (h, p) => `<div class="rs-h"><div><h2 class="notr">${esc(h)}</h2>${p ? `<p>${p}</p>` : ''}</div><div class="rs-sh"><button type="button" data-share="x">${ic('x')}Post</button><button type="button" data-share="copy">${ic('copy')}Copy link</button></div></div>`;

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
/* the least-hedged market at the edge of its range: the one line worth saying */
function fundsSay(d) {
  const l = d.markets.filter(m => !m.hedge && m.rank != null).sort((a, b) => Math.min(a.rank, 100 - a.rank) - Math.min(b.rank, 100 - b.rank)).slice(0, 2);
  const down = l.filter(m => m.rank < 50), up = l.filter(m => m.rank >= 50), nm = a => a.map(mkIn).join(L(' and ', '和'));
  if (!l.length) return L('What big funds bet on', '大基金在押注什么');
  return [down.length ? L(`Big funds have rarely been this negative on ${nm(down)}`, `大基金很少这样看空${nm(down)}`) : '', up.length ? L((down.length ? 'or' : 'Big funds have rarely been') + ` this positive on ${nm(up)}`, `很少这样看多${nm(up)}`) : ''].filter(Boolean).join(L(', ', '，'));
}
function funds(d) {
  const rows = d.markets.filter(m => side(m).net != null), out = [];
  const un = rows.filter(m => odd(side(m).rank)).sort((a, b) => (a.hedge || 0) - (b.hedge || 0) || Math.min(side(a).rank, 100 - side(a).rank) - Math.min(side(b).rank, 100 - side(b).rank)).slice(0, 4);
  let k = '';
  for (const m of rows) {
    const s = side(m), up = s.net > 0, w = s.usd != null && s.net ? s.usd / s.net * s.chg : null;
    if (m.kind !== k) { k = m.kind; out.push(`<div class="rs-sec">${KIND[k]}</div>`); }
    out.push(`<div class="rs-r rs-f"><div><b class="notr">${esc(mk(m))}</b>${m.hedge && R.side === 'hf' ? `<br><span class="rs-tag" title="Part of this bet is the other half of a trade whose first half this report does not show">part hedge</span>` : ''}</div>
      <div><b class="${up ? 'up' : 'dn'}">${up ? 'Bet on a rise' : 'Bet on a fall'}</b><br><small>${usd(s.usd == null ? null : Math.abs(s.usd))} net</small></div>
      <div class="rgw"><div class="rs-rg">${s.rank == null ? '' : `<i class="${odd(s.rank) ? 'x' : ''}" style="left:${Math.max(1, Math.min(99, s.rank))}%"></i>`}</div><small>${rankWord(s.rank)}</small></div>
      ${R.side === 'hf' ? spark(m.s, { zero: true, key: m.id }) : '<div class="rs-spw"></div>'}
      <div class="wk r"><span class="${cls(s.chg, 1)}">${s.chg == null ? '—' : s.chg > 0 ? 'more bullish' : 'more bearish'}</span><br><small>${w == null ? '' : usd(Math.abs(w)) + ' this week'}</small></div></div>`);
  }
  return head(fundsSay(d), `Every Friday the US regulator publishes what funds held in the futures markets on Tuesday. The dot shows where that bet sits between their most bearish and most bullish week of the last 3 years.`)
    + (un.length ? `<div class="rs-un">${un.map(m => { const s = side(m); return `<div><b class="notr">${esc(mk(m))}</b><strong class="${s.net > 0 ? 'up' : 'dn'}">${usd(s.usd == null ? null : Math.abs(s.usd))}</strong><small>${s.net > 0 ? 'bet on a rise' : 'bet on a fall'}</small><small>${rankWord(s.rank)}</small></div>`; }).join('')}</div>` : '')
    + `<div class="rs-pn"><div class="rs-top"><h3>Every market</h3><div class="seg"><button type="button" data-side="hf" class="${R.side === 'hf' ? 'on' : ''}">Hedge funds</button><button type="button" data-side="am" class="${R.side === 'am' ? 'on' : ''}">Pension and mutual funds</button></div></div>
      <div class="rs-t"><div class="rs-r rs-f hd"><span>Market</span><span>Their bet</span><span>From most bearish to most bullish in 3 years</span><span>${R.side === 'hf' ? 'Last 3 years' : ''}</span><span class="r">This week</span></div>${out.join('')}</div></div>
    <p class="rs-fine">Positions on ${date(d.d, { day: 'numeric', month: 'long', year: 'numeric' })}. In bitcoin, ether, stocks and bonds, hedge funds often own the real thing and sell the future against it, so part of that bet is not a view on the price: read the change, not the size. The report on metals, energy and food does not separate pension funds. Source: CFTC, Commitments of Traders.</p>`;
}

/* -------------------------------------------------------------- traders */
const trName = c => (zh && c.tradfi ? c.name : c.name);
function tradersSay(d) {
  const c = d.coins.filter(x => x.ln + x.sn >= 10).sort((a, b) => Math.abs(b.ln - b.sn) / (b.ln + b.sn) - Math.abs(a.ln - a.sn) / (a.ln + a.sn))[0];
  if (!c) return L('What the best traders hold now', '最赚钱的交易者现在持有什么');
  const dn = c.sn > c.ln;
  return L(`The best traders are ${dn ? 'against' : 'on'} ${c.name}: ${dn ? c.sn + ' bet it falls, ' + c.ln + ' that it rises' : c.ln + ' bet it rises, ' + c.sn + ' that it falls'}`,
    `最赚钱的交易者${dn ? '看空' : '看多'} ${c.name}：${dn ? c.sn + ' 人押注下跌，' + c.ln + ' 人押注上涨' : c.ln + ' 人押注上涨，' + c.sn + ' 人押注下跌'}`);
}
function traders(d) {
  if (!d.of || d.read < 20) return head(tradersSay({ coins: [] }), '') + `<div class="rs-load">Reading the accounts of the month’s best traders: ${d.read || 0} of ${d.of || 100}. It takes about half an hour.</div>`;
  const list = d.coins.filter(c => R.mkt === 'all' || (R.mkt === 'stk') === !!c.tradfi), top = Math.max(...list.map(c => Math.max(c.ln, c.sn)), 1);
  const w = n => (n ? Math.max(3, n / top * 62).toFixed(1) : 0) + '%';
  return head(tradersSay(d), `The 100 accounts that made the most on Hyperliquid in the last month, and are up overall. Counted by trader, so one giant bet does not decide it.`)
    + `<div class="rs-pn"><div class="rs-top"><h3>Who is betting on what</h3><div class="seg">${[['all', 'All'], ['cr', 'Crypto'], ['stk', 'Stocks, gold, oil']].map(([k, n]) => `<button type="button" data-mkt="${k}" class="${R.mkt === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="rs-t"><div class="rs-r rs-v hd"><span>Market</span><span class="bars"><span>Traders who bet it falls</span><span>who bet it rises</span></span><span class="r">${d.back ? 'A day ago' : ''}</span></div>
      ${list.map(c => `<div class="rs-r rs-v"><span class="nm">${esc(trName(c))}</span><span class="bars"><span class="s"><small>${usd(c.su)}</small>${c.sn}<i style="width:${w(c.sn)}"></i></span><span class="l"><i style="width:${w(c.ln)}"></i>${c.ln}<small>${usd(c.lu)}</small></span></span><span class="r">${c.was ? `<small>${c.was[1]} / ${c.was[0]}</small>` : ''}</span></div>`).join('') || '<div class="rs-load">Nothing three of them hold here.</div>'}</div></div>
    <div class="rs-pn" style="margin-top:14px"><h3>The traders themselves</h3><small>Their biggest positions, green for a bet on a rise. Open one to see the account.</small>
      <div class="rs-t"><div class="rs-r rs-w hd"><span>#</span><span>Account</span><span class="r">Made this month</span><span>Holds</span></div>
      ${d.list.slice(0, 25).map(t => `<a class="rs-r rs-w" href="https://app.hyperliquid.xyz/explorer/address/${esc(t.a)}" target="_blank" rel="noopener"><span class="d">${t.rank}</span><span><b class="notr">${esc(t.a.slice(0, 6) + '…' + t.a.slice(-4))}</b><br><small>${usd(t.av)} in the account</small></span><span class="r up">+${usd(t.m)}</span><span class="rs-po notr">${t.pos === null ? '<small>…</small>' : t.pos.length ? t.pos.map(p => `<span class="${p[1] < 0 ? 's' : ''}">${esc(p[0])} ${usd(p[2])}</span>`).join('') + (t.n > t.pos.length ? `<small>+${t.n - t.pos.length}</small>` : '') : `<small>${L('nothing open', '没有持仓')}</small>`}</span></a>`).join('')}</div></div>
    <p class="rs-fine">${d.read} of ${d.of} accounts read, the list of accounts ${d.lbAt ? ago(d.lbAt) : '—'}. Accounts that trade their own size hundreds of times a month are left out: they make markets, they do not bet. A good month is not a promise, and a position here may be the other half of one somewhere else. Read from Hyperliquid’s public accounts.</p>`;
}

/* ------------------------------------------------------------- big tech */
const techSay = d => {
  const t = d.total; if (!t) return L('What big tech does with its money', '科技巨头把钱花在哪里');
  const up = Math.round((t.year / t.ago - 1) * 100);
  return L(`Big tech spent ${usd(t.year)} on data centers and equipment in a year, up ${up}%`, `科技巨头一年在数据中心和设备上花了 ${usd(t.year)}，增长 ${up}%`);
};
const VERB = { buys: 'buys', invests: 'invests in', hires: 'takes over', owns: 'owns', builds: 'backs' };
const NAMES = ['Nvidia', 'Alphabet', 'Amazon'];
function tech(d) {
  const co = c => {
    const mx = Math.max(...c.q.map(x => x[1]), 1), g = c.ago > 0 ? (c.capex / c.ago - 1) * 100 : null;
    return `<div><h4><span class="notr">${esc(c.name)}</span><small>to ${my(c.end)}</small></h4><strong>${usd(c.capex)}</strong><span class="ch d">${g == null ? '' : pct(g) + ' in a year'}</span>
      <div class="rs-qs" role="img" aria-label="${esc(c.name)}: ${c.q.map(x => my(x[0]) + ' ' + usd(x[1])).join(', ')}">${c.q.map(x => `<i style="height:${Math.max(3, x[1] / mx * 100).toFixed(1)}%" data-t="${esc(L('3 months to ', '截至 ') + my(x[0]) + ' · ' + usd(x[1]))}"></i>`).join('')}</div>
      <p>${c.share == null ? '' : c.share >= 1 ? 'More than all its sales' : `${Math.round(c.share * 100)}% of its sales`}${c.back === 0 ? '<br>Stopped buying back its shares' : c.back > 0 ? `<br>${usd(c.back)} on its own shares` : ''}</p></div>`;
  };
  const t = d.total;
  return head(techSay(d), `What each company put into data centers, chips and buildings in its last quarter, from its own accounts. None of them says how much of it is for AI.`)
    + `<div class="rs-co">${t ? `<div class="sum"><h4>All ${t.n} together</h4><strong>${usd(t.year)}</strong><p>in the last 12 months. The 12 months before: ${usd(t.ago)}</p></div>` : ''}${d.cos.map(co).join('')}</div>
    <div class="rs-2"><div><div class="rs-pn"><h3>What they buy, back and build</h3><small>The big moves of 2026, each with its source. “About” means the press reported the price, not the company.</small>
      <div class="rs-t">${d.deals.map(x => `<a class="rs-r rs-dl" href="${esc(okUrl(x.u))}" target="_blank" rel="noopener"><span class="dt d">${date(x.d)}</span><span><b class="notr">${esc(x.who)}</b> <span class="d">${VERB[x.kind]}</span> <b class="notr">${esc(x.what)}</b><p>${esc(x.x)}</p></span><span class="r">${x.usd ? `<b>${usd(x.usd)}</b>${x.rep ? '<br><small>about</small>' : ''}` : '<small>—</small>'}</span></a>`).join('')}</div></div></div>
    <div><div class="rs-pn"><h3>Stocks they hold</h3><small>Bought and sold last quarter, from their own filings.</small><div class="seg" style="margin-bottom:8px">${NAMES.map(n => `<button type="button" data-own="${n}" class="${(R.own || NAMES[0]) === n ? 'on' : ''} notr">${n}</button>`).join('')}</div><div class="rs-li" id="rsOwn">${own()}</div></div>
      ${d.news.length ? `<div class="rs-pn"><h3>Deals people are talking about</h3><small>Headlines from Hacker News, newest first.</small><div class="rs-li">${d.news.map(n => `<a class="notr" href="${esc(okUrl(n.u))}" target="_blank" rel="noopener">${esc(n.t)}<small>${date(n.d)} · ${esc(n.host)}</small></a>`).join('')}</div></div>` : ''}</div></div>
    <p class="rs-fine">Spending is “purchases of property and equipment” as filed with the SEC, by the company’s own quarter. Microsoft, Meta, Oracle and Apple do not file lists of the shares they hold.</p>`;
}
const OWN = {};
function own() {
  const n = R.own || NAMES[0], l = OWN[n];
  if (l === undefined) { loadOwn(n); return '<div class="li d">Loading…</div>'; }
  if (!l) return '<div class="li d">Not available right now.</div>';
  if (!l.length) return '<div class="li d">No changes last quarter.</div>';
  return l.map(r => `<div class="li"><div class="rw"><b class="notr">${esc(r.ticker || r.asset)}</b><span class="${r.side === 'buy' ? 'up' : 'dn'}">${r.kind === 'new' ? 'new' : r.kind === 'out' ? 'sold all' : pct(r.pct)}</span></div><small class="rw"><span class="notr">${esc(r.asset)}</span><span>${r.afterUsd ? 'holds ' + usd(r.afterUsd) : ''}</span></small></div>`).join('')
    + `<div class="li d">${esc(l[0].period || '')} · ${L('filed', '申报于')} ${date(l[0].filed)}</div>`;
}
async function loadOwn(n) {
  OWN[n] = null;
  try {
    const j = await (await fetch('/api/insiders/person?key=' + encodeURIComponent('funds:' + n))).json();
    if (!j.ok) throw 0;
    OWN[n] = j.rows.filter(r => r && r.src === 'funds').sort((a, b) => (b.afterUsd || b.usd || 0) - (a.afterUsd || a.usd || 0)).slice(0, 8);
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
const flowC = f => (f === null ? '#66748f' : f < .5 ? '#e04c67' : f < .85 ? '#ffb454' : '#1fae6c');
function energy(d) {
  const p = d.prices, g = d.gas, s = d.ships;
  const px = x => x.cur + x.p.toFixed(x.dec);
  return head(energySay(d), `What oil and gas cost, how much is stored, and whether the ships are moving.`)
    + `<div class="rs-pr">${p.map(x => `<div><b class="notr">${esc(zh ? EN_ZH[x.id] : x.name)}</b><small>${esc(x.unit)}</small><strong>${px(x)}</strong>${spark(x.s, { key: 'p:' + x.id })}<div class="mv"><span><span class="d">day</span> <span class="${cls(x.d1)}">${pct(x.d1, 1)}</span></span><span><span class="d">year</span> <span class="${cls(x.y1, .5)}">${pct(x.y1)}</span></span></div></div>`).join('')}</div>
    <div class="rs-2"><div>${s ? `<div class="rs-pn"><h3>Oil tankers through the world’s narrow points</h3><small>The last 7 days against the same time a year ago. A bigger circle carries more oil in a normal year.</small><div class="rs-map" id="rsMap"></div>
      <div class="rs-t">${s.list.filter(x => x.flow !== null).sort((a, b) => b.mbd - a.mbd).map(x => `<div class="rs-r rs-st"><span><b class="notr" style="font-weight:600">${esc(stN(x))}</b> <small>${esc(x.why)}</small></span><span class="tr"><i style="width:${Math.min(100, x.flow * 100).toFixed(1)}%;background:${flowC(x.flow)}"></i></span><span class="r"><b style="font-weight:600">${Math.round(x.flow * 100)}%</b></span></div>`).join('')}</div></div>` : ''}</div>
    <div>${g ? `<div class="rs-pn"><h3>US gas in storage</h3><small>What is there for the winter, counted every week.</small><div class="rs-kv"><span>Now, in billion cubic feet</span><span>${num(g.now)}</span></div><div class="rs-kv"><span>Usual for the week</span><span>${num(g.avg)}</span></div><div class="rs-kv"><span>Against the usual</span><span class="${cls(g.vsAvg)}">${pct(g.vsAvg, 1)}</span></div><div class="rs-kv"><span>Change in a week</span><span>${g.chg == null ? '—' : (g.chg > 0 ? '+' : '−') + num(Math.abs(g.chg))}</span></div></div>` : ''}
      ${d.bets.length ? `<div class="rs-pn"><h3>What funds bet on</h3><small>Hedge funds in the futures market.</small>${d.bets.map(m => `<div class="rs-kv"><span class="notr">${esc(mk(m))}</span><span class="${m.net > 0 ? 'up' : 'dn'}">${m.net > 0 ? 'a rise' : 'a fall'}</span></div><small style="display:block;margin:-4px 0 6px">${rankWord(m.rank)}</small>`).join('')}<button type="button" class="rs-b" data-go="funds">${ic('scale')}All their bets</button></div>` : ''}
      <div class="rs-pn"><h3>Why oil moved</h3><small>Every big day of the last 5 years, with what was in the news.</small><button type="button" class="rs-b" data-chart="oil">${ic('chart')}Open the oil chart</button></div></div></div>
    <p class="rs-fine">Prices are the nearest futures contract, up to 10 minutes behind. ${s ? `Shipping as of ${date(s.d)}: tanker traffic from the IMF’s PortWatch, computed by <a href="https://www.worldmonitor.app" target="_blank" rel="noopener">World Monitor</a> (CC BY 4.0); circle sizes from the US energy agency, first half of 2025. ` : ''}${g ? `Gas storage on ${date(g.d)}, US energy agency.` : ''}</p>`;
}
/* Equal Earth, cut to where the oil moves */
const A1 = 1.340264, A2 = -.081106, A3 = .000893, A4 = .003796, RAD = Math.PI / 180;
function proj(lon, lat) {
  const t = Math.asin(Math.sqrt(3) / 2 * Math.sin(lat * RAD)), t2 = t * t, t6 = t2 * t2 * t2;
  return [lon * RAD * Math.cos(t) / (Math.sqrt(3) / 2 * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), -t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
const AT = { hormuz_strait: [1, -6], bab_el_mandeb: [1, 20], suez: [-1, 6], bosphorus: [-1, -8], malacca_strait: [0, 34], panama: [0, -18], cape_of_good_hope: [1, 4] };
async function drawMap() {
  const el = document.getElementById('rsMap'), d = R.d.energy;
  if (!el || !d || !d.ships || el.firstChild) return;
  if (!R.world) { try { R.world = (await (await fetch('/world-110m.json')).json()).countries; } catch { return; } if (!document.getElementById('rsMap') || el.firstChild) return; }
  const phone = el.clientWidth < 520, box = phone ? [-22, 128, 62, -44] : [-112, 152, 64, -46], W = phone ? 380 : 800;
  const [x0] = proj(box[0], 0), [x1] = proj(box[1], 0), y0 = proj(0, box[2])[1], y1 = proj(0, box[3])[1], k = W / (x1 - x0), H = Math.round((y1 - y0) * k);
  const P = (lon, lat) => { const [x, y] = proj(lon, lat); return [(x - x0) * k, (y - y0) * k]; };
  let path = '';
  for (const c of R.world) for (const r of c.r) {
    let s = '', px = null;
    for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i] / 10, r[i + 1] / 10); if (px !== null && Math.abs(x - px) > W * .6) { s = ''; break; } s += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); px = x; }
    if (s) path += s + 'Z';
  }
  const pts = d.ships.list.filter(x => Number.isFinite(x.lat) && x.lon > box[0] && x.lon < box[1]).sort((a, b) => b.mbd - a.mbd);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(pts.map(x => x.name + ' ' + (x.flow === null ? 'not measured' : Math.round(x.flow * 100) + '%')).join(', '))}"><path class="ld" d="${path}"/>${pts.map(x => {
    const [cx, cy] = P(x.lon, x.lat), r = (phone ? 3.4 : 4.2) * Math.sqrt(x.mbd) * .92, c = flowC(x.flow), [a, dy] = AT[x.id] || [1, 4], tx = cx + a * (r + 6), ty = cy + dy + (a ? 0 : dy < 0 ? -r - 2 : r - 12);
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${c}" fill-opacity=".3" stroke="${c}" stroke-width="1.6"/>${phone && x.mbd < 4.5 && x.id !== 'bab_el_mandeb' ? '' : `<text class="notr" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${a > 0 ? 'start' : a < 0 ? 'end' : 'middle'}">${esc(stN(x))}<tspan class="sb" x="${tx.toFixed(1)}" dy="14">${x.flow === null ? L('not measured', '无数据') : Math.round(x.flow * 100) + '% ' + L('of a year ago', '（与一年前相比）')}</tspan></text>`}`;
  }).join('')}</svg>`;
}

/* ------------------------------------------------------------- startups */
const FI = { tech: 'Software and tech', health: 'Health and biotech', energy: 'Energy', industry: 'Factories and farms', finance: 'Finance', other: 'Other' };
function startupsSay(d) {
  const b = d.big[0], sum = d.fields.reduce((a, f) => a + f.usd, 0);
  if (!b) return L('Who just raised money', '谁刚刚融到了钱');
  return L(`${num(d.n)} companies reported raising ${usd(sum)} since ${date(d.from)}`, `自${date(d.from)}以来，${num(d.n)} 家公司申报融资 ${usd(sum)}`);
}
function startups(d) {
  const all = (R.raise === 'big' ? d.big : d.fresh).filter(r => !R.field || r.field === R.field).slice(0, 30), mx = Math.max(...d.fields.map(f => f.usd), 1);
  return head(startupsSay(d), `US companies must tell the regulator within 15 days of taking money from private investors. These are the ones that raised $1M or more, not counting funds, property and one-project companies.`)
    + (d.waiting ? `<p class="rs-s">Still reading the last month: ${num(d.waiting)} filings to go. The totals are of what is read so far.</p>` : '')
    + `<div class="rs-2" style="margin-top:0"><div>
      ${d.fields.length ? `<div class="rs-pn"><h3>Where the money goes</h3><small>Tap one to see only its companies.</small><div class="rs-fi">${d.fields.map(f => `<button type="button" data-field="${f.id}" class="${R.field === f.id ? 'on' : ''}"><span>${FI[f.id]}</span><i style="width:${(f.usd / mx * 100).toFixed(1)}%"></i><span>${usd(f.usd)} <small>${num(f.n)}</small></span></button>`).join('')}</div></div>` : ''}
      <div class="rs-pn"><div class="rs-top"><h3>${R.field ? FI[R.field] : 'Who raised'}</h3><div class="seg"><button type="button" data-raise="big" class="${R.raise === 'big' ? 'on' : ''}">Biggest</button><button type="button" data-raise="new" class="${R.raise === 'new' ? 'on' : ''}">Newest</button></div></div>
        <div class="rs-t"><div class="rs-r rs-ra hd"><span>Company</span><span class="r">Raised so far</span><span>Where</span><span class="r">Filed</span></div>
        ${all.map(r => `<a class="rs-r rs-ra" href="${esc(okUrl(r.u))}" target="_blank" rel="noopener"><span class="nm">${esc(r.name)}${r.who ? `<br><small style="font-weight:400">${esc(r.who)}</small>` : ''}</span><span class="r"><b style="font-weight:600">${usd(r.sold)}</b>${r.debt ? '<br><small>as a loan</small>' : r.of && r.of > r.sold * 1.02 ? `<br><small>of ${usd(r.of)}</small>` : ''}</span><span class="wh d"><span class="notr">${esc(r.where || '—')}</span>${r.year ? ` · ${L('since', '成立于')} ${r.year}` : ''}</span><span class="dt r d">${date(r.d)}</span></a>`).join('') || '<div class="rs-load">Reading the filings now. The first ones show within a few minutes.</div>'}</div></div></div>
    <div>${d.launches.length ? `<div class="rs-pn"><h3>New from Y Combinator</h3><small>${d.agents ? `Of its last ${d.agents.of} launches on Hacker News, ${d.agents.n} are about AI agents.` : 'Companies it backed, launching on Hacker News.'}</small><div class="rs-li">${d.launches.slice(0, 12).map(x => `<a href="https://news.ycombinator.com/item?id=${esc(x.id)}" target="_blank" rel="noopener"><span class="rw"><b class="notr" style="font-weight:600">${esc(x.name)}</b><small>${date(x.d)}</small></span><small class="notr">${esc(x.what)}</small></a>`).join('')}</div></div>` : ''}
      ${d.ipo.length ? `<div class="rs-pn"><h3>Filed to go public</h3><small>Companies without a ticker yet, last 45 days.</small><div class="rs-li">${d.ipo.filter(x => !x.spac).slice(0, 12).map(x => `<a class="rw" href="${esc(okUrl(x.u))}" target="_blank" rel="noopener"><b class="notr" style="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</b><small>${x.priced ? 'price set' : date(x.d)}</small></a>`).join('')}</div></div>` : ''}
      ${d.models.length ? `<div class="rs-pn"><h3>AI models rising now</h3><small>Most talked about on Hugging Face.</small><div class="rs-li">${d.models.slice(0, 8).map(x => `<a href="https://huggingface.co/${esc(x.id)}" target="_blank" rel="noopener"><span class="rw"><b class="notr" style="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</b><small>${x.does}</small></span><small class="notr">${esc(x.by)}</small></a>`).join('')}</div></div>` : ''}</div></div>
    <p class="rs-fine">Amounts are what had been sold when the company filed. The filing does not name the investors or the value of the company, some companies file late, and some never do. Source: SEC, Form D and S-1.</p>`;
}

/* -------------------------------------------------------------- reports */
/* every publisher in turn, and from each first what is not general economics */
function mixPapers(l, n = 16) {
  const by = new Map(), out = [];
  for (const p of l) by.set(p.by, [...(by.get(p.by) || []), p]);
  const q = [...by.values()].map(a => a.slice().sort((x, y) => (x.topic === 'economy') - (y.topic === 'economy')));
  while (out.length < n && q.some(a => a.length)) for (const a of q) if (a.length && out.length < n) out.push(a.shift());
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
const nextW = q => (q.id === 'brent' || q.miss == null ? '' : q.pts ? `<span class="rs-mi">${q.miss > 0 ? 'up' : 'down'} ${Math.abs(q.miss).toFixed(1)} points</span>` : `<span class="rs-mi">${pct(q.miss)} from here</span>`);
const Q_ZH = { spx: '标普500', btc: '比特币', gold: '黄金', brent: '布伦特原油', fed: '美联储利率' };
function reports(d) {
  const past = R.year === '2026', qs = past ? d.was : d.next, open = past && qs.some(q => !q.done);
  const T = d.topics, rs = d.reports.filter(r => !R.topic || r.topic === R.topic), ps = mixPapers(d.papers.filter(p => !R.topic || p.topic === R.topic));
  return head(reportsSay(d), `Big reports are worth reading and often wrong about prices. So here is how the last forecasts did, then the one thing worth knowing from each new report.`)
    + `<div class="rs-pn" style="margin-bottom:18px"><div class="rs-top"><h3>${past ? 'What they said a year ago, and what happened' : 'What they say about 2027'}</h3><div class="seg"><button type="button" data-year="2026" class="${past ? 'on' : ''}">For 2026</button><button type="button" data-year="2027" class="${past ? '' : 'on'}">For 2027</button></div></div>
      <div class="rs-t"><div class="rs-r rs-ca hd"><span></span><span>They said</span><span>${past ? 'It was' : 'Now'}</span><span>${past ? 'On average' : 'They expect'}</span></div>
      ${qs.map(q => `<div class="rs-r rs-ca"><span><b class="notr" style="font-weight:600">${esc(zh ? Q_ZH[q.id] : q.name)}</b><br><small>${esc(q.ask)}</small></span><span class="c">${q.c.map(c => `<a href="${esc(okUrl(c[3]))}" target="_blank" rel="noopener"><b style="font-weight:600">${val(q, c[1])}</b> <small>${esc(c[0])}</small></a>`).join('')}</span><span class="is"><b>${!past && q.id === 'brent' ? '$' + num(Math.round(q.is)) : val(q, q.is)}</b><small>${past ? (q.done ? '' : 'so far') : ''}</small></span><span class="mw">${past ? missW(q) : nextW(q)}</span></div>`).join('')}</div></div>
    <div class="rs-ch"><button type="button" data-topic="" class="${R.topic ? '' : 'on'}">All</button>${Object.entries(T).map(([k, n]) => `<button type="button" data-topic="${k}" class="${R.topic === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="rs-rp">${rs.map(r => `<a href="${esc(okUrl(r.u))}" target="_blank" rel="noopener"><span class="k"><span>${T[r.topic]}</span><span>${my(r.d)}</span></span><p>${esc(r.x)}</p><span class="s"><b class="notr" style="font-weight:600">${esc(r.by)}</b><br><span class="notr">${esc(r.t)}</span></span></a>`).join('') || '<div class="rs-load">No report on this yet.</div>'}</div>
    ${ps.length ? `<div class="rs-pn"><h3>New research papers</h3><small>Fresh from the US and European central banks and NBER, a network of US economists. Titles only: we have not checked what they say.</small><div class="rs-li">${ps.map(p => `<a href="${esc(okUrl(p.u))}" target="_blank" rel="noopener"><span class="rw"><span class="notr">${esc(p.t)}</span><small>${p.d ? date(p.d) : 'new'}</small></span><small class="notr">${esc(p.by)}${p.who ? ' · ' + esc(p.who) : ''}</small></a>`).join('')}</div></div>` : ''}
    <p class="rs-fine">${open ? 'The year’s last closing prices settle the table. ' : ''}Forecasts as they stood in ${past ? 'November and December 2025' : 'December 2026'}, each number linked to where it was read. The Fed’s and the energy agency’s figures are their own; oil is the average of the year. Reports are summed up in our words.</p>`;
}

/* ------------------------------------------------------------- plumbing */
const DRAW = { funds, traders, tech, energy, startups, reports };
const SAY = { funds: fundsSay, traders: tradersSay, tech: techSay, energy: energySay, startups: startupsSay, reports: reportsSay };
const EVERY = { funds: 30, traders: 2, tech: 30, energy: 5, startups: 5, reports: 10 };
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
  else try { body = DRAW[R.v](d) + (d.old || (d.now && Date.now() - d.now > 3 * 36e5) ? `<p class="rs-fine">This copy is from ${ago(d.now)}.</p>` : ''); } catch (e) { console.error(e); body = '<div class="rs-load">This could not be drawn.</div>'; }
  R.box.innerHTML = `<div class="rs"><div class="rs-in"><div class="rs-nav" role="tablist">${VIEWS.map(([k, i, n, s]) => `<button type="button" role="tab" aria-selected="${R.v === k}" data-go="${k}" class="${R.v === k ? 'on' : ''}"><b>${ic(i)}<span>${n}</span></b><small>${s}</small></button>`).join('')}</div>${body}</div></div><div class="rs-tip" hidden></div>`;
  $('.rs').scrollTop = y;
  if (R.v === 'energy') drawMap();
}
function url() {
  try { const u = new URL(location.href); u.searchParams.set('source', 'research'); u.searchParams.set('view', R.v); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch { /* the address is only a courtesy */ }
}
function go(v) {
  if (!DRAW[v]) return;
  R.v = v; render(); $('.rs').scrollTop = 0; url(); load(v);
  if (typeof window.stats === 'function') window.stats();
}
function share(how, b) {
  const link = 'https://pumpbubble.fun/?source=research&view=' + R.v, d = R.d[R.v], t = d ? SAY[R.v](d) : '';
  if (how === 'x') { open('https://x.com/intent/post?text=' + encodeURIComponent(t + '\n\n') + '&url=' + encodeURIComponent(link) + '&via=pumpbubblefun', '_blank', 'noopener'); return; }
  navigator.clipboard.writeText(link).then(() => { b.innerHTML = ic('check') + 'Copied'; setTimeout(() => { b.innerHTML = ic('copy') + 'Copy link'; }, 1600); }).catch(() => {});
}
function tip(ev) {
  const t = $('.rs-tip'); if (!t) return;
  const q = ev && ev.target.closest('[data-t]'), sp = ev && ev.target.closest('[data-sp]');
  let s = q ? q.dataset.t : '';
  if (sp) {
    const r = sp.getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), k = sp.dataset.sp;
    if (k.startsWith('p:')) { const p = R.d.energy.prices.find(x => x.id === k.slice(2)), i = Math.round(f * (p.s.length - 1)); s = p.cur + p.s[i].toFixed(p.dec) + ' · ' + L('about ', '约 ') + my(new Date(Date.parse(p.from) + (Date.parse(p.d) - Date.parse(p.from)) * i / (p.s.length - 1)).toISOString().slice(0, 10)); }
    else { const m = R.d.funds.markets.find(x => x.id === k), i = Math.round(f * (m.s.length - 1)), n = m.s[i]; s = date(new Date(Date.parse(m.d) - (m.s.length - 1 - i) * 7 * 864e5).toISOString().slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + num(Math.abs(n)) + ' ' + (n > 0 ? L('contracts on a rise', '份合约押注上涨') : L('contracts on a fall', '份合约押注下跌')); }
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
    else if (s.side) { R.side = s.side; render(); }
    else if (s.mkt) { R.mkt = s.mkt; render(); }
    else if (s.raise) { R.raise = s.raise; render(); }
    else if (s.field) { R.field = R.field === s.field ? '' : s.field; render(); }
    else if ('topic' in s) { R.topic = s.topic; render(); }
    else if (s.year) { R.year = s.year; render(); }
    else if (s.own) { R.own = s.own; render(); }
    else if (s.chart && window.openWhy) window.openWhy(s.chart);
  });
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
    if (R.v === 'traders') return [['Traders read', d.read + ' / ' + d.of], ['Made this month', usd(d.list.reduce((a, t) => a + t.m, 0)) + '+'], ['Most held', d.coins[0] ? x(d.coins[0].name) : '—']];
    if (R.v === 'tech') return [['Spent in 12 months', d.total ? usd(d.total.year) : '—'], ['Year before', d.total ? usd(d.total.ago) : '—'], ['Biggest spender', d.cos[0] ? x(d.cos[0].name) : '—']];
    if (R.v === 'energy') { const f = id => { const p = d.prices.find(q => q.id === id); return p ? `${p.cur}${p.p.toFixed(p.dec)} <span class="${cls(p.d1)}">${pct(p.d1, 1)}</span>` : '—'; }; return [['Brent oil', f('brent')], ['US gas', f('gas')], ['Europe’s gas', f('ttf')]]; }
    if (R.v === 'startups') return [['Raised', d.n ? usd(d.fields.reduce((a, f) => a + f.usd, 0)) : '—'], ['Companies', d.n ? num(d.n) : '—'], ['Filed to go public', d.n ? String(d.ipo.filter(q => !q.spac).length) : '—']];
    const far = d.was.filter(q => q.miss != null && !q.pts).sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss)), n = q => (q ? x(zh ? Q_ZH[q.id] : q.name) : '—');
    return [['Reports', String(d.reports.length)], ['Furthest off', n(far[0])], ['Closest', n(far[far.length - 1])]];
  },
};
if (window.researchReady) window.researchReady();
