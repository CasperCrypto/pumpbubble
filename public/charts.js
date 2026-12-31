/* pumpbubble.fun — the Charts tab: ten prices the world watches, and what
   happened on the days they moved. Loaded the first time the tab is opened;
   the data is one read of /api/charts (src/why.mjs), the arithmetic is
   /js/whycalc.mjs, shared with the server.

   What it may say: this happened, and the price did that. Never "because".
   A big day with nothing on record says exactly that. */
import { unpack, react, byBar, biggest, onDay, usual, barFor } from '/js/whycalc.mjs';

const CSS = `
.wy{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:var(--ink);font-variant-numeric:tabular-nums}
.wy button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
.wy button:focus-visible,.wy a:focus-visible{outline:2px solid var(--mint2);outline-offset:2px}
.wy-in{max-width:1320px;margin:0 auto;padding:calc(var(--hd,120px) + 14px) 18px calc(var(--ft,0px) + 40px)}
.wy small,.wy .d{color:#98a2b5}
.wy .up{color:#3fe09a!important}.wy .dn{color:#ff7088!important}
.wy-strip{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:6px;margin-bottom:14px}
.wy-strip button{min-width:0;padding:8px 10px;border-radius:18px;background:var(--glass);transition:background .14s}
.wy-strip button:hover{background:var(--glass2)}
.wy-strip button.on{background:var(--key2);box-shadow:inset 0 1px 0 rgba(255,255,255,.28)}
.wy-strip b{display:block;font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wy-strip span{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wy-strip .p{color:#c3cbd9}
.wy-grid{display:grid;grid-template-columns:minmax(0,1fr) 384px;grid-template-areas:"c e" "l e";gap:14px 16px;align-items:start}
.wy-c{grid-area:c;min-width:0}.wy-e{grid-area:e;min-width:0;position:sticky;top:calc(var(--hd,120px) + 14px)}.wy-l{grid-area:l;min-width:0;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:14px;align-items:start}
.wy-l>div{display:grid;gap:14px;min-width:0}
.wy-h{display:flex;align-items:flex-end;flex-wrap:wrap;gap:6px 18px;margin:0 2px 10px}
.wy-h h2{font-size:16px;font-weight:600;margin:0}
.wy-h h2 small{font-weight:400;font-size:12.5px;margin-left:8px}
.wy-h .big{font-size:30px;font-weight:600;line-height:1.1;letter-spacing:-.01em}
.wy-h .ch{font-size:14px;font-weight:600;margin-left:10px;letter-spacing:0}
.wy-h .ch small{font-weight:400}
.wy-rg{margin-left:auto}
.wy .seg button{font-weight:500;font-size:13px;padding:7px 13px;color:#b4bdcd}
.wy .seg button.on{color:#fff;background:var(--key2);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
.wy-cats{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
.wy-cats button{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:99px;font-size:13px;font-weight:500;color:#b4bdcd;background:var(--glass);white-space:nowrap}
.wy-cats button:hover{background:var(--glass2)}
.wy-cats button.on{color:#fff;background:var(--key2);box-shadow:inset 0 1px 0 rgba(255,255,255,.28)}
.wy-cats i{font-style:normal;color:var(--dim)}
.wy-plot{position:relative;height:372px;border-radius:24px;background:var(--pn);box-shadow:var(--pn-in);overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.wy-plot svg.c{position:absolute;inset:0;width:100%;height:100%;display:block}
.wy-plot .g{stroke:rgba(255,255,255,.06);stroke-width:1}
.wy-plot text{fill:#8b95a8;font-size:11px}
.wy-plot .ln{fill:none;stroke:#dfe6f2;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.wy-plot .ar{fill:url(#wyA)}
.wy-plot .st{stroke:rgba(223,230,242,.38);stroke-width:1}
.wy-plot .dot{fill:#101624;stroke:#aab3c4;stroke-width:1.5}
.wy-plot .bd{fill:rgba(255,255,255,.055)}
.wy-plot .xh{stroke:rgba(255,255,255,.3);stroke-width:1}
.wy-plot .xd{fill:#fff;stroke:#101624;stroke-width:2}
.wy-pin{position:absolute;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%!important;display:grid;place-items:center;background:#1a2130!important;border:2px solid #63708a!important;color:#eef2f7;transition:transform .16s var(--spring);z-index:2}
.wy-pin .ic{width:14px;height:14px;vertical-align:0}
.wy-pin.up{border-color:#23b974!important;color:#eef2f7!important}.wy-pin.dn{border-color:#ee5570!important;color:#eef2f7!important}
.wy-pin:hover{transform:scale(1.14);z-index:4}
.wy-pin.on{background:#eef2f7!important;color:#0b0f17!important;transform:scale(1.18);z-index:5}
.wy-pin::after{content:"";position:absolute;inset:-7px}
.wy-tip{position:absolute;top:8px;z-index:6;width:216px;padding:12px 14px;border-radius:18px;background:var(--g-pane);-webkit-backdrop-filter:var(--g-pane-blur);backdrop-filter:var(--g-pane-blur);font-size:12.5px;line-height:1.4;pointer-events:none;box-shadow:0 8px 26px rgba(0,0,0,.5),var(--g-pane-in)}
.wy-tip .t{display:flex;justify-content:space-between;gap:8px;font-weight:600}
.wy-tip p{margin:5px 0 0;display:flex;gap:6px;color:#cfd6e3}
.wy-tip .ic{margin-top:2px;color:#98a2b5}
.wy-load{position:absolute;inset:0;display:grid;place-items:center;color:var(--dim);font-size:13px;text-align:center;padding:0 24px}
.wy-ev,.wy-pn{background:var(--pn);box-shadow:var(--pn-in);border-radius:24px;padding:18px 20px;min-width:0}
.wy-k{display:flex;align-items:center;gap:8px;font-size:12px;color:#98a2b5}
.wy-k .nv{margin-left:auto;display:flex;gap:6px}
.wy .nv button,.wy-act button,.wy-act a{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 15px;border-radius:99px;background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.14);font-size:13px;font-weight:500;color:var(--ink);text-decoration:none}
.wy .nv button{width:36px;padding:0;font-size:16px}
.wy .nv button:hover,.wy-act button:hover,.wy-act a:hover{background:var(--key2)}
.wy .nv button:active,.wy-act button:active,.wy-act a:active{transform:scale(.96)}
.wy .nv button:disabled{opacity:.35;cursor:default}
.wy-ev h3{font-size:20px;line-height:1.25;font-weight:600;margin:8px 0 4px;text-wrap:balance}
.wy-ev p{margin:0;color:#b7c0d0;font-size:13.5px;max-width:68ch}
.wy-mv{display:flex;gap:26px;padding-top:12px}
.wy-mv b{display:block;font-size:24px;font-weight:600;line-height:1.15;white-space:nowrap}
.wy-mv small{font-size:12px;white-space:nowrap}
.wy-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.wy-sub{font-size:12.5px;font-weight:600;margin:16px 0 6px;color:#cfd6e3}
.wy-all{display:grid;gap:1px}
.wy-all button{display:grid;grid-template-columns:70px minmax(0,1fr) 72px;align-items:center;gap:8px;min-height:27px;border-radius:7px;font-size:12.5px;padding:0 6px;margin:0 -6px}
.wy-all button:hover{background:var(--well)}
.wy-all button.on b{color:#fff}
.wy-all b{font-weight:500;color:#cfd6e3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wy-all em{position:relative;height:10px;font-style:normal}
.wy-all em::before{content:"";position:absolute;left:50%;top:-4px;bottom:-4px;width:1px;background:rgba(255,255,255,.16)}
.wy-all em i{position:absolute;top:0;bottom:0;min-width:2px}
.wy-all em i.u{left:calc(50% + 1px);background:#1fae6c;border-radius:0 4px 4px 0}
.wy-all em i.n{right:calc(50% + 1px);background:#e04c67;border-radius:4px 0 0 4px}
.wy-all span{text-align:right;white-space:nowrap}
.wy-pn h4{font-size:14px;font-weight:600;margin:0 0 2px}
.wy-pn>small{font-size:12px;display:block;margin-bottom:8px}
.wy-pn .seg{margin:0 0 8px;width:max-content;max-width:100%}
.wy-ls{max-height:430px;overflow:auto;margin:0 -10px -8px;padding-bottom:4px;overscroll-behavior:contain}
.wy-ls button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 12px;width:100%;padding:8px 10px;border-radius:9px;font-size:13px;line-height:1.35}
.wy-ls button:hover{background:var(--well)}.wy-ls button.on{background:var(--key)}
.wy-ls .n{font-weight:500}.wy-ls .n.no{color:#98a2b5;font-weight:400}
.wy-ls .m{font-weight:600;white-space:nowrap;text-align:right}
.wy-ls small{font-size:12px;grid-column:1/-1}
.wy-us div{display:grid;grid-template-columns:118px minmax(0,1fr) 52px;gap:10px;align-items:center;min-height:28px;font-size:12.5px}
.wy-us i{display:block;height:10px;border-radius:0 4px 4px 0;background:#6f86b3}
.wy-us .o i{background:#4a5468}
.wy-us b{font-weight:600;text-align:right}
.wy-od h4+small{margin-bottom:6px}
.wy-od .r{display:grid;grid-template-columns:104px minmax(0,1fr) 62px;gap:10px;align-items:center;min-height:30px;font-size:13px}
.wy-od .r i{display:block;height:12px;min-width:2px;border-radius:0 4px 4px 0;background:#4a5468}
.wy-od .r b{font-weight:600;text-align:right;white-space:nowrap}
.wy-od .r:first-of-type i{background:#6f86b3}.wy-od .r:first-of-type b{font-size:17px}
.wy-od .t{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:#98a2b5;margin-top:12px}
.wy-od .t b{font-weight:600;color:var(--ink)}
.wy-od svg{display:block;width:100%;height:64px;margin:5px 0 2px;touch-action:pan-y}
.wy-od svg path{fill:none;stroke:#9fb0d0;stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.wy-od svg line{stroke:rgba(255,255,255,.1);stroke-width:1;vector-effect:non-scaling-stroke}.wy-od svg .x{stroke:rgba(255,255,255,.45)}
.wy-od .m{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}
.wy-od .m div{padding:6px 8px;border-radius:9px;background:var(--well);font-size:12.5px;line-height:1.35;white-space:nowrap}
.wy-od .m small{display:block;font-size:11.5px}
.wy-od p{font-size:11.5px;line-height:1.5;color:#7f8a9e;margin:10px 0 0}
.wy-was{margin-top:12px;padding:9px 11px;border-radius:10px;background:var(--well);font-size:12.5px;color:#b7c0d0}.wy-was b{color:var(--ink);font-weight:600}
.wy-nx div{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:6px 0;border-top:1px solid var(--line)}
.wy-nx div:first-of-type{border-top:0}
.wy-nx span:last-child{white-space:nowrap;color:#98a2b5}
.wy-fine{font-size:11.5px;line-height:1.5;color:#7f8a9e;margin:16px 2px 0;max-width:95ch}
@media (max-width:1180px){.wy-strip{display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -16px 12px;padding:0 16px}.wy-strip::-webkit-scrollbar{display:none}.wy-strip button{flex:0 0 112px}
  .wy-grid{grid-template-columns:minmax(0,1fr) 330px}.wy-l{grid-template-columns:minmax(0,1fr)}}
@media (max-width:900px){.wy-grid{grid-template-columns:minmax(0,1fr);grid-template-areas:"c" "e" "l";gap:12px}.wy-e{position:static}.wy-l{gap:12px}.wy-l>div{display:contents}.wy-od{order:-1}.wy-ls{max-height:none}}
@media (max-width:640px){.wy-in{padding:calc(var(--hd,120px) + 10px) 12px calc(var(--ft,0px) + 34px)}.wy-strip{margin:0 -12px 10px;padding:0 12px}.wy-strip button{flex-basis:98px;padding:7px 9px}
  .wy-h{gap:8px 12px}.wy-h .big{font-size:27px}.wy-h h2{flex:1 1 100%}.wy-rg{margin:0;width:100%}.wy-rg button{flex:1;text-align:center;min-height:36px}
  .wy-cats{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -12px 10px;padding:0 12px}.wy-cats::-webkit-scrollbar{display:none}.wy-cats button{min-height:36px}
  .wy-plot{height:286px}.wy-ev{padding:12px 13px}.wy-ev h3{font-size:18px}
  .wy-all button{min-height:32px}.wy .nv button,.wy-act button,.wy-act a{min-height:40px}.wy .nv button{width:44px}.wy-pin{width:26px;height:26px;margin:-13px 0 0 -13px}}
@media (prefers-reduced-motion:reduce){.wy-pin{transition:none}}
`;
const ICON = { fed: 'landmark', macro: 'chart', world: 'globe', crypto: 'coin', company: 'brief', market: 'scale' };
const RANGES = [['1m', '1M', 31], ['3m', '3M', 92], ['1y', '1Y', 366], ['3y', '3Y', 1096], ['5y', '5Y', 9999]];
const RNAME = { '1m': 'last month', '3m': 'last 3 months', '1y': 'last 12 months', '3y': 'last 3 years', '5y': 'last 5 years' };
const KINDS = [['fed', 'Fed decision', e => e.k === 'fed'], ['cpi', 'Inflation report', e => e.k === 'cpi'], ['jobs', 'Jobs report', e => e.k === 'jobs']];

const W = { id: 'btc', range: '1y', cat: 'all', sel: null, list: 'big', data: null, A: {}, at: 0, box: null, shown: false, busy: false, err: '', bad: 0, toOdds: false };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const zh = window.PB_LANG === 'zh';
const LOC = zh ? 'zh-CN' : 'en-GB';
const date = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T00:00:00Z').toLocaleDateString(LOC, { timeZone: 'UTC', ...o });
const long = d => date(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const price = (a, v) => {
  if (v == null) return '—';
  const n = v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: v >= 10000 ? 0 : 0 }) : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return a.unit === '%' ? n + '%' : a.unit === '' ? n : '$' + n;
};
const sign = (v, z = .05) => (Math.abs(v) < z ? '' : v > 0 ? '+' : '−');
const move = (a, v, d = 1) => (v == null ? '—' : a.pts ? sign(v, .005) + Math.abs(v).toFixed(2) + ' pts' : sign(v) + Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : d) + '%');
/* a move that prints as zero wears no colour */
const cls = (v, a) => (v == null || Math.abs(v) < (a && a.pts ? .005 : .05) ? '' : v > 0 ? 'up' : 'dn');
const cur = () => W.A[W.id];
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const inIt = t => { const h = (t - Date.now()) / 36e5; return h < 1 ? 'within the hour' : h < 36 ? 'in ' + Math.round(h) + ' h' : 'in ' + Math.round(h / 24) + ' days'; };

/* ------------------------------------------------------------- data */
async function load(force) {
  if (W.busy || (!force && W.data && Date.now() - W.at < 290_000)) return;
  W.busy = true;
  clearTimeout(W.again);
  try {
    const r = await fetch('/api/charts');
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || 'http ' + r.status);
    const first = !W.data;
    W.data = j; W.at = Date.now(); W.err = ''; W.bad = 0;
    W.A = Object.fromEntries(j.assets.map(a => [a.id, unpack(a)]));
    if (!W.A[W.id]) W.id = j.assets[0].id;
    if (first) begin();
  } catch (e) {
    W.err = String((e && e.message) || e);
    /* one answer in many fails, and the next is usually fine: ask again soon, then less often */
    if (!W.data && W.bad < 4) W.again = setTimeout(() => { if (W.shown) load(); }, [1500, 4000, 10_000, 20_000][W.bad++]);
  }
  W.busy = false;
  if (W.shown) { render(); if (typeof window.stats === 'function') window.stats(); }
}
/* open on something: the event the link names, else this chart's latest big one */
function begin() {
  const want = W.want; W.want = '';
  const e = want && W.data.events.find(x => x.id === want);
  if (e) { pick(e, true); return; }
  if (/^\d{4}-\d\d-\d\d$/.test(want || '') && cur().d.includes(want)) { W.sel = { d: want }; fit(want); return; }
  latest();
}
function latest() {
  const a = cur(), l = W.data.events.filter(e => e.a.includes(W.id) && e.imp >= 3 && barFor(a, e.d, e.pm) > 0);
  W.sel = l.length ? { e: l[l.length - 1] } : null;
}
const start = (a, r = W.range) => {
  const days = RANGES.find(x => x[0] === r)[2], from = a.day[a.n - 1] - days;
  let i = a.day.findIndex(x => x >= from);
  return Math.max(0, i);
};
/* a chart five weeks old has no 1Y: its longest pill stands for everything it has */
const ranges = a => RANGES.filter((r, k) => !k || a.day[a.n - 1] - a.day[0] > RANGES[k - 1][2]);
const rangeOn = a => { const l = ranges(a); return l.some(r => r[0] === W.range) ? W.range : l[l.length - 1][0]; };
/* widen the range until the day is on screen */
function fit(d) {
  const a = cur(), i = a.d.findIndex(x => x >= d);
  while (i >= 0 && i < start(a) + 1 && W.range !== '5y') W.range = RANGES[RANGES.findIndex(x => x[0] === W.range) + 1][0];
}
const events = () => W.data.events.filter(e => W.cat === 'all' || e.cat === W.cat);
const selBar = a => (!W.sel ? -1 : W.sel.e ? barFor(a, W.sel.e.d, W.sel.e.pm) : a.d.indexOf(W.sel.d));
function pick(e, quiet) {
  W.sel = { e };
  if (!e.a.includes(W.id) && e.a.length && !W.stay) W.id = e.a.find(x => W.A[x]) || W.id;
  if (W.cat !== 'all' && e.cat !== W.cat) W.cat = 'all';
  fit(e.d);
  if (!quiet) { render(); url(); }
}
function url() {
  try {
    const u = new URL(location.href);
    u.searchParams.set('source', 'charts'); u.searchParams.set('asset', W.id);
    if (W.sel) u.searchParams.set('e', W.sel.e ? W.sel.e.id : W.sel.d); else u.searchParams.delete('e');
    history.replaceState(history.state, '', u.pathname + u.search);
  } catch {}
}

/* ----------------------------------------------------------- drawing */
function render() {
  if (!W.box) return;
  if (!W.data) {
    W.box.innerHTML = `<div class="wy"><div class="wy-load">${W.err && W.bad > 1 ? 'The charts could not load. <br>They are asked for again in a moment.' : 'Loading the charts…'}</div></div>`;
    return;
  }
  const old = W.box.querySelector('.wy'), top = old ? old.scrollTop : 0;
  const sx = old && old.querySelector('.wy-strip') ? old.querySelector('.wy-strip').scrollLeft : null, cx = old && old.querySelector('.wy-cats') ? old.querySelector('.wy-cats').scrollLeft : 0, ly = old && old.querySelector('.wy-ls') ? old.querySelector('.wy-ls').scrollTop : 0;
  const a = cur(), i0 = start(a), last = a.n - 1;
  const ch = a.pts ? a.c[last] - a.c[i0] : (a.c[last] / a.c[i0] - 1) * 100;
  const count = {}; for (const e of W.data.events) if (e.a.includes(W.id) && barFor(a, e.d, e.pm) >= i0) count[e.cat] = (count[e.cat] || 0) + 1;
  W.box.innerHTML = `<div class="wy"><div class="wy-in">
  <div class="wy-strip" role="group" aria-label="Pick a chart">${W.data.assets.map(x => { const b = W.A[x.id], m = b.mv[b.n - 1]; return `<button data-a="${x.id}" class="${x.id === W.id ? 'on' : ''}" aria-pressed="${x.id === W.id}" title="${esc(x.name)} · ${esc(long(b.d[b.n - 1]))}"><b>${esc(x.sym)}</b><span class="p nm">${esc(price(x, b.c[b.n - 1]))}</span><span class="${cls(m, x)}">${esc(move(x, m))}</span></button>`; }).join('')}</div>
  <div class="wy-grid"><section class="wy-c">
    <div class="wy-h"><h2>${esc(a.name)}${a.sub ? `<small>${esc(a.sub)}</small>` : ''}</h2>
      <div class="big"><span class="nm">${esc(price(a, a.c[last]))}</span><span class="ch ${cls(ch, a)}">${esc(move(a, ch))} <small>${i0 === 0 && a.n < 1200 ? 'since ' + esc(date(a.d[0])) : RNAME[W.range]}</small></span></div>
      <div class="seg wy-rg" role="group" aria-label="Range">${ranges(a).map(r => `<button data-r="${r[0]}" class="${r[0] === rangeOn(a) ? 'on' : ''}" aria-pressed="${r[0] === rangeOn(a)}">${r[1]}</button>`).join('')}</div></div>
    <div class="wy-cats" role="group" aria-label="Kinds of events"><button data-c="all" class="${W.cat === 'all' ? 'on' : ''}">All events</button>${Object.entries(W.data.cats).filter(([k]) => count[k] || W.cat === k).map(([k, n]) => `<button data-c="${k}" class="${W.cat === k ? 'on' : ''}" aria-pressed="${W.cat === k}">${ic(ICON[k] || 'flag')}${esc(n)} <i>${count[k] || 0}</i></button>`).join('')}</div>
    <div class="wy-plot" id="wyPlot"></div>
  </section><aside class="wy-e" id="wyEv"></aside><section class="wy-l"><div>
    <div class="wy-pn"><div class="seg" role="group"><button data-l="big" class="${W.list === 'big' ? 'on' : ''}">Biggest days</button><button data-l="all" class="${W.list === 'all' ? 'on' : ''}">All events</button></div>
      <div class="wy-ls">${W.list === 'big' ? bigRows(a, i0) : allRows(a, i0)}</div></div></div><div>
    ${oddsBox()}${usualBox(a)}
    <div class="wy-pn wy-nx"><h4>Coming up</h4>${W.data.next.map(n => `<div><span>${esc(n.n)}</span><span title="${esc(new Date(n.t).toLocaleString(LOC))}">${esc(date(n.d, { day: 'numeric', month: 'short' }))} · ${esc(inIt(n.t))}</span></div>`).join('')}</div></div>
  </section></div>
  <p class="wy-fine"><span>What happened and what the price did, side by side: that is not proof that one caused the other.</span> <span>Daily closing prices from Yahoo Finance, a little delayed.</span> ${W.data.stale ? `<span>Last read ${esc(new Date(W.data.at).toLocaleString(LOC))}.</span> ` : ''}<span>Rates, inflation and jobs come from the Fed and the US statistics office, results from company filings, the rest from the news linked on each event.</span> ${a.by ? `<span>This is a futures price: on the days its contract changes over, the move shown is ${esc(a.by)}’s.</span> ` : ''}<span>Not financial advice.</span></p>
  </div></div>`;
  const root = W.box.querySelector('.wy');
  const strip = root.querySelector('.wy-strip'), on = strip.querySelector('.on');
  if (sx != null) strip.scrollLeft = sx;
  if (on && (on.offsetLeft < strip.scrollLeft || on.offsetLeft + on.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = on.offsetLeft - 24;
  root.querySelector('.wy-cats').scrollLeft = cx; root.querySelector('.wy-ls').scrollTop = ly;
  plot(); card();
  /* last: the event card above fills in only now, and would push the page down */
  root.scrollTop = top;
  if (W.toOdds) { W.toOdds = false; const o = root.querySelector('.wy-od'); if (o) root.scrollTop = Math.max(0, o.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 14); }
}

/* what traders expect of the next Fed meeting (src/odds.mjs): a price people
   pay, turned into a chance. Worked out, never guessed; no prices, no box. */
const stepName = s => (!s ? 'No change' : (s > 0 ? 'Raise by ' : 'Cut by ') + Math.abs(s) * .25);
const chance = p => (p > .99 ? 'over 99%' : p < .01 ? 'under 1%' : Math.round(p * 100) + '%');
function oddsBox() {
  const o = W.data.odds; if (!o || o.t <= Date.now()) return '';
  const h = o.h || [], n = h.length;
  return `<div class="wy-pn wy-od"><h4>What traders expect from the Fed</h4><small><span>${esc(date(o.meet, { day: 'numeric', month: 'long' }))}</span> · <span>${esc(inIt(o.t))}</span></small>
    ${o.odds.map(x => `<div class="r"><span>${esc(stepName(x.s))}</span><i style="width:${(x.p * 100).toFixed(1)}%"></i><b>${esc(chance(x.p))}</b></div>`).join('')}
    ${n > 9 ? `<div class="t"><span>${esc(stepName(o.odds[0].s))}</span><span id="wyOdT"><span>${esc(date(h[0][0], { day: 'numeric', month: 'short' }))}</span> <b>${esc(chance(h[0][1]))}</b></span></div>
    <svg id="wyOd" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${esc(stepName(o.odds[0].s) + ': ' + chance(h[0][1]) + ' on ' + date(h[0][0]) + ', ' + chance(h[n - 1][1]) + ' on ' + date(h[n - 1][0]))}"><line x1="0" x2="100" y1="1" y2="1"/><line x1="0" x2="100" y1="50" y2="50"/><line x1="0" x2="100" y1="99" y2="99"/><path d="${h.map(([d, p], i) => (i ? 'L' : 'M') + odX(i).toFixed(2) + ' ' + (99 - p * 98).toFixed(2)).join('')}"/><line class="x" id="wyOdX" x1="-9" x2="-9" y1="0" y2="100"/></svg>` : ''}
    ${o.path.length > 1 ? `<div class="t"><span>The rate they expect after each meeting</span><span>now <b>${o.rate.toFixed(2)}%</b></span></div><div class="m">${o.path.slice(0, 8).map(([d, r]) => `<div title="${esc(date(d))}"><small>${esc(date(d, { month: 'short', ...(d.slice(0, 4) !== o.meet.slice(0, 4) ? { year: '2-digit' } : {}) }))}</small>${r.toFixed(2)}%</div>`).join('')}</div>` : ''}
    <p><span>Worked out from the price of US interest-rate futures: what traders pay for, not our forecast.</span>${o.second != null ? ` <span>A small prediction market on Hyperliquid says ${esc(chance(o.second))}.</span>` : ''}</p></div>`;
}
/* a day's place on the little line, by date: some days have no price */
const odX = i => { const h = W.data.odds.h, t = d => Date.parse(d + 'T00:00:00Z'), a = t(h[0][0]), b = t(h[h.length - 1][0]); return (t(h[i][0]) - a) / (b - a || 1) * 100; };
function odTip(ev) {
  const s = ev && ev.target.closest && ev.target.closest('#wyOd'), t = document.getElementById('wyOdT'), x = document.getElementById('wyOdX'); if (!t || !x || !W.data.odds) return;
  const h = W.data.odds.h; let k = 0;
  if (s) { const b = s.getBoundingClientRect(), q = (ev.clientX - b.left) / b.width * 100; h.forEach((_, i) => { if (Math.abs(odX(i) - q) < Math.abs(odX(k) - q)) k = i; }); }
  x.setAttribute('x1', s ? odX(k) : -9); x.setAttribute('x2', s ? odX(k) : -9);
  const d = esc(date(h[k][0], { day: 'numeric', month: 'short' })) , p = esc(chance(h[k][1])), html = `<span>${d}</span> <b>${p}</b>`; if (t.innerHTML !== html) t.innerHTML = html;
}

/* the line in neutral ink: colour is kept for which way an event's day went */
function plot(hover) {
  const box = document.getElementById('wyPlot'); if (!box) return;
  const a = cur(), w = box.clientWidth, h = box.clientHeight; if (!w) return;
  const small = w < 520, L = 10, R = small ? 46 : 58, T = 50, B = 26, i0 = start(a), n = a.n - 1 - i0;
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i < a.n; i++) { lo = Math.min(lo, a.c[i]); hi = Math.max(hi, a.c[i]); }
  const pad = (hi - lo || hi * .01) * .06; lo -= pad; hi += pad;
  const d0 = a.day[i0], dn = a.day[a.n - 1] - d0 || 1;
  const X = i => L + (a.day[i] - d0) / dn * (w - L - R), Y = v => T + (hi - v) / (hi - lo) * (h - T - B);
  W.geo = { a, i0, X, Y, w, h, L, R };
  /* round steps for the price lines */
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(s => s * mag >= raw) * mag;
  let grid = '';
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) {
    const y = Y(v).toFixed(1), t = Math.abs(v) >= 10000 ? (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K' : v.toLocaleString('en-US', { maximumFractionDigits: step < 1 ? (step < .1 ? 2 : step === .25 ? 2 : 1) : 0 });
    grid += `<line class="g" x1="${L}" x2="${w - R + 4}" y1="${y}" y2="${y}"/><text x="${w - R + 9}" y="${+y + 4}">${a.unit === '%' ? t + '%' : a.unit === '' ? t : '$' + t}</text>`;
  }
  /* months, or years on the long ranges, never closer than the labels are wide */
  const by = dn > 800 ? 'y' : 'm'; let xs = '', px = -99;
  for (let i = i0 + 1; i < a.n; i++) {
    if (dn <= 45 ? (i - i0) % 5 !== 0 : by === 'y' ? a.d[i].slice(0, 4) === a.d[i - 1].slice(0, 4) : a.d[i].slice(0, 7) === a.d[i - 1].slice(0, 7)) continue;
    const x = X(i); if (x < 24 || x - px < (small ? 46 : 58) || x > w - R - 14) continue; px = x;
    xs += `<text x="${x.toFixed(1)}" y="${h - 8}" text-anchor="middle">${esc(dn <= 45 ? date(a.d[i], { day: 'numeric', month: 'short' }) : by === 'y' ? a.d[i].slice(0, 4) : date(a.d[i], a.d[i].slice(5, 7) === '01' ? { year: 'numeric' } : { month: 'short' }))}</text>`;
  }
  let path = ''; for (let i = i0; i < a.n; i++) path += (i === i0 ? 'M' : 'L') + X(i).toFixed(1) + ' ' + Y(a.c[i]).toFixed(1);
  /* the picked day, and the week from it */
  const s = selBar(a); let band = '';
  if (s >= i0) { let j = s; while (j + 1 < a.n && a.day[j + 1] <= a.day[s] + 7) j++; band = `<rect class="bd" x="${X(s).toFixed(1)}" y="0" width="${Math.max(2, X(j) - X(s)).toFixed(1)}" height="${h - B + 4}"/><line class="xh" x1="${X(s).toFixed(1)}" x2="${X(s).toFixed(1)}" y1="0" y2="${h - B + 4}"/>`; }
  /* pins: the ones that matter most first, none on top of another; the rest are dots */
  const at = byBar(a, events()), size = small ? 26 : 28, lim = W.range === '5y' || W.range === '3y' ? 3 : 2, typ = median(a, i0);
  const cand = [];
  at.forEach((l, i) => { if (i < i0) return; const e = W.sel && W.sel.e && l.includes(W.sel.e) ? W.sel.e : l[0]; cand.push({ i, e, n: l.length, v: (W.sel && W.sel.e === e ? 1e6 : 0) + (e.imp - 2) * 2.2 + Math.abs(a.mv[i] || 0) / typ }); });
  if (W.sel && W.sel.e && s >= i0 && !cand.some(c => c.e === W.sel.e)) cand.push({ i: s, e: W.sel.e, v: 1e6 });
  cand.sort((p, q) => q.v - p.v);
  const pins = [], dots = [], most = Math.floor(w / (small ? 30 : 34));
  for (const c of cand) {
    const x = X(c.i), py = Y(a.c[c.i]);
    if ((W.cat === 'all' && c.v < 1e6 && (c.e.imp < lim || (c.e.imp < 3 && dn > 120 && Math.abs(a.mv[c.i] || 0) < 1.6 * typ))) || pins.length >= most) { dots.push(c); continue; }
    let y = null;
    for (const up of [30, 58, 86]) { const t = Math.max(size / 2 + 3, py - up); if (!pins.some(p => Math.abs(p.x - x) < size + 3 && Math.abs(p.y - t) < size + 3)) { y = t; break; } if (t <= size / 2 + 3) break; }
    if (y == null) { dots.push(c); continue; }
    pins.push({ ...c, x: Math.min(w - size / 2 - 2, Math.max(size / 2 + 2, x)), px: x, y, py });
  }
  const k = W.range === '5y' || W.range === '3y' ? 0 : 1;
  box.innerHTML = `<svg class="c" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(a.name)}, ${esc(date(a.d[i0]))} to ${esc(date(a.d[a.n - 1]))}"><defs><linearGradient id="wyA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb0d0" stop-opacity=".16"/><stop offset="1" stop-color="#9fb0d0" stop-opacity="0"/></linearGradient></defs>
    ${grid}${xs}${band}<path class="ar" d="${path}L${X(a.n - 1).toFixed(1)} ${h - B}L${X(i0).toFixed(1)} ${h - B}Z"/><path class="ln" d="${path}"/>
    ${k ? dots.map(c => `<circle class="dot" cx="${X(c.i).toFixed(1)}" cy="${Y(a.c[c.i]).toFixed(1)}" r="3"/>`).join('') : ''}
    ${pins.map(p => `<line class="st" x1="${p.px.toFixed(1)}" x2="${p.px.toFixed(1)}" y1="${p.y.toFixed(1)}" y2="${p.py.toFixed(1)}"/><circle class="dot" cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="3"/>`).join('')}<g id="wyX"></g></svg>
    ${pins.sort((p, q) => p.i - q.i).map(p => `<button class="wy-pin ${cls(a.mv[p.i], a)}${W.sel && W.sel.e === p.e ? ' on' : ''}" data-e="${esc(p.e.id)}" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px" aria-label="${esc(date(p.e.d) + ': ' + p.e.t + ', ' + move(a, a.mv[p.i]))}">${ic(ICON[p.e.cat] || 'flag')}</button>`).join('')}<div class="wy-tip" id="wyTip" hidden></div>`;
  W.at_ = at;
}
const median = (a, i0) => { const l = []; for (let i = Math.max(1, i0); i < a.n; i++) if (a.mv[i] != null) l.push(Math.abs(a.mv[i])); l.sort((x, y) => x - y); return l[l.length >> 1] || 1; };

function bar(x) {
  const { a, i0, X } = W.geo; let lo = i0, hi = a.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X(m) < x) lo = m; else hi = m; }
  return x - X(lo) < X(hi) - x ? lo : hi;
}
function tip(i) {
  const g = W.geo, t = document.getElementById('wyTip'), x = document.getElementById('wyX'); if (!g || !t || !x) return;
  if (i == null || i < 0) { t.hidden = true; x.innerHTML = ''; return; }
  const { a, X, Y, w, h } = g, l = (W.at_.get(i) || []).slice(0, 3), px = X(i);
  x.innerHTML = `<line class="xh" x1="${px}" x2="${px}" y1="0" y2="${h - 22}"/><circle class="xd" cx="${px}" cy="${Y(a.c[i])}" r="4.5"/>`;
  t.innerHTML = `<div class="t"><span>${esc(long(a.d[i]))}</span><span class="${cls(a.mv[i], a)}">${esc(move(a, a.mv[i]))}</span></div><span class="nm">${esc(price(a, a.c[i]))}</span>${a.live && i === a.n - 1 ? ' <small>so far today</small>' : ''}${a.fix && a.fix[a.d[i]] != null ? `<br><small>The contract changed; the move is ${esc(a.by)}’s</small>` : ''}${l.map(e => `<p>${ic(ICON[e.cat] || 'flag')}<span>${esc(e.t)}</span></p>`).join('')}`;
  t.hidden = false;
  t.style.left = (px > w / 2 ? Math.max(6, px - 216 - 14) : Math.min(w - 222, px + 14)) + 'px';
}

/* the picked event: what happened, what this price did, what the others did */
function card() {
  const el = document.getElementById('wyEv'); if (!el) return;
  if (!W.sel) { el.innerHTML = `<div class="wy-ev"><p>Tap a mark on the chart to see what happened that day.</p></div>`; return; }
  const a = cur(), e = W.sel.e || { d: W.sel.d, bar: true }, r = react(a, { d: e.d, pm: e.pm });
  const at = byBar(a, W.data.events), i = r ? r.i : -1, here = i >= 0 ? onDay(a, at, i) : { ev: [], prev: [] };
  const seq = order(a), k = seq.findIndex(x => x.e === W.sel.e && W.sel.e), later = r && r.d !== e.d;
  const all = W.data.assets.map(x => ({ x, r: react(W.A[x.id], { d: e.d, pm: e.pm }) })).filter(o => o.r && o.r.mv != null);
  const max = Math.max(1, ...all.filter(o => !o.x.pts).map(o => Math.abs(o.r.mv)));
  const more = here.ev.filter(x => x !== W.sel.e);
  el.innerHTML = `<div class="wy-ev">
    <div class="wy-k">${e.bar ? ic('calendar') : ic(ICON[e.cat] || 'flag')}<span>${esc(long(e.d))}${e.pm ? ', after the US close' : ''}</span><span class="nv"><button data-go="-1" aria-label="Earlier event" ${k > 0 || (k < 0 && seq.length) ? '' : 'disabled'}>‹</button><button data-go="1" aria-label="Later event" ${k >= 0 && k < seq.length - 1 ? '' : 'disabled'}>›</button></span></div>
    <h3>${e.bar ? (here.ev.length || here.prev.length ? 'What is on record' : 'No event on record for this day') : esc(e.t)}</h3><p>${e.bar ? (here.ev.length || here.prev.length ? '' : 'The price moved and we found no dated news that stands out. Not every move has one.') : esc(e.x)}</p>
    ${r ? `<div class="wy-mv"><div><b class="${cls(r.mv, a)}">${esc(move(a, r.mv))}</b><small>${r.now ? esc(a.sym) + ' so far today' : later ? esc(a.sym) + ' on ' + esc(date(r.d, { day: 'numeric', month: 'short' })) : esc(a.sym) + ' that day'}</small></div>${r.week != null ? `<div><b class="${cls(r.week, a)}">${esc(move(a, r.week))}</b><small>a week later</small></div>` : ''}</div>` : `<div class="wy-mv"><div><small>${esc(a.name)} has no price for that day</small></div></div>`}
    ${more.length || (here.prev.length && e.bar) ? `<div class="wy-sub">${e.bar ? 'That day' : 'Also that day'}</div><div class="wy-ls" style="margin-bottom:0">${[...more, ...(e.bar ? here.prev : [])].slice(0, 4).map(x => `<button data-e="${esc(x.id)}"><span class="n">${esc(x.t)}</span></button>`).join('')}</div>` : ''}
    ${wasBox(e)}
    <div class="wy-act">${e.u ? `<a href="${esc(e.u)}" target="_blank" rel="noopener nofollow">Read more: <span class="nm">${esc(host(e.u))}</span></a>` : ''}<button data-share="x">${ic('x')}Post on X</button><button data-share="copy">${ic('copy')}Copy link</button></div>
    <div class="wy-sub">How each one moved</div>
    <div class="wy-all">${all.map(o => `<button data-a="${o.x.id}" data-stay="1" class="${o.x.id === W.id ? 'on' : ''}"><b>${esc(o.x.sym)}</b><em>${o.x.pts || Math.abs(o.r.mv) < .05 ? '' : `<i class="${o.r.mv > 0 ? 'u' : 'n'}" style="width:${(Math.abs(o.r.mv) / max * 49).toFixed(1)}%"></i>`}</em><span class="${cls(o.r.mv, o.x)}">${esc(move(o.x, o.r.mv))}</span></button>`).join('')}</div>
  </div>`;
}
/* the last Fed decision beside what traders had given it a day or two before */
function wasBox(e) {
  const w = W.data.odds && W.data.odds.was; if (!w || e.k !== 'fed' || e.d !== w.d) return '';
  return `<div class="wy-was"><span>Traders’ odds on ${esc(date(w.on, { day: 'numeric', month: 'short' }))}:</span> ${w.odds.map(x => `<span>${esc(stepName(x.s))}</span> <b>${esc(chance(x.p))}</b>`).join(' · ')}</div>`;
}
/* the events the arrows walk: this chart's, in the chosen kind, big ones first class */
function order(a) {
  const out = [];
  for (const e of events()) if (e === (W.sel && W.sel.e) || (e.a.includes(W.id) && (e.imp >= 3 || W.cat !== 'all'))) { const i = barFor(a, e.d, e.pm); if (i > 0) out.push({ i, e }); }
  return out.sort((x, y) => x.i - y.i);
}
function bigRows(a, i0) {
  const l = biggest(a, events(), i0 + 1, W.range === '1m' ? 6 : 14);
  return l.map(b => {
    const own = b.ev[0], e = (own && own.imp >= 3 ? own : b.prev[0]) || own, before = e && b.prev.includes(e);
    const on = W.sel && ((W.sel.e && W.sel.e === e) || W.sel.d === b.d);
    return `<button ${e ? `data-e="${esc(e.id)}"` : `data-d="${b.d}"`} class="${on ? 'on' : ''}"><span class="n${e ? '' : ' no'}">${e ? esc(e.t) : 'No event on record'}</span><span class="m ${cls(b.mv, a)}">${esc(move(a, b.mv))}</span><small>${esc(date(b.d))}${before ? ' · the day after' : ''}</small></button>`;
  }).join('') || '<small>Nothing yet.</small>';
}
function allRows(a, i0) {
  const l = events().filter(e => e.a.includes(W.id)).map(e => ({ e, i: barFor(a, e.d, e.pm) })).filter(x => x.i > i0).reverse();
  return l.slice(0, 120).map(({ e, i }) => `<button data-e="${esc(e.id)}" class="${W.sel && W.sel.e === e ? 'on' : ''}"><span class="n">${esc(e.t)}</span><span class="m ${cls(a.mv[i], a)}">${esc(move(a, a.mv[i]))}</span><small>${esc(date(e.d))}</small></button>`).join('') || '<small style="padding:0 10px">No events of this kind in this range.</small>';
}
function usualBox(a) {
  const u = usual(a, W.data.events, KINDS); if (!u) return '';
  const rows = [...u.rows, { label: 'Other weekdays', v: u.other, o: 1 }], max = Math.max(...rows.map(r => r.v));
  const f = v => (a.pts ? v.toFixed(2) + ' pts' : v.toFixed(1) + '%');
  return `<div class="wy-pn wy-us"><h4>How much news days move it</h4><small>The usual size of a day, up or down, last 2 years</small>${rows.map(r => `<div class="${r.o ? 'o' : ''}"><span>${esc(r.label)}</span><i style="width:${(r.v / max * 100).toFixed(1)}%"></i><b>${esc(f(r.v))}</b></div>`).join('')}</div>`;
}

/* ------------------------------------------------------------- hands */
function wire(box) {
  box.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (b && box.contains(b)) {
      const s = b.dataset;
      if (s.a) { const keep = !!s.stay; W.id = s.a; if (!keep) { if (W.sel && !(W.sel.e && W.sel.e.a.includes(W.id))) latest(); if (W.sel && W.sel.e && barFor(cur(), W.sel.e.d, W.sel.e.pm) < start(cur())) latest(); } render(); url(); if (typeof window.stats === 'function') window.stats(); return; }
      if (s.r) { W.range = s.r; render(); return; }
      if (s.c) { W.cat = s.c === W.cat ? 'all' : s.c; if (W.cat !== 'all' && W.sel && W.sel.e && W.sel.e.cat !== W.cat) { const l = order(cur()); const m = l.filter(x => x.e.cat === W.cat); W.sel = m.length ? { e: m[m.length - 1].e } : null; } render(); return; }
      if (s.l) { W.list = s.l; render(); return; }
      if (s.go) { const l = order(cur()); let k = l.findIndex(x => W.sel && x.e === W.sel.e); if (k < 0) { const d = W.sel ? W.sel.d : '9999'; k = l.filter(x => x.e.d < d).length; } const n = l[k + +s.go]; if (n) go(n.e); return; }
      if (s.e) { const e = W.data.events.find(x => x.id === s.e); if (e) go(e, !b.classList.contains('wy-pin')); return; }
      if (s.d) { W.sel = { d: s.d }; fit(s.d); render(); url(); up(); return; }
      if (s.share) { share(s.share, b); return; }
      return;
    }
    const p = ev.target.closest('#wyPlot'); if (!p) return;
    /* a tap on the chart opens the nearest event with something on it */
    const x = ev.clientX - p.getBoundingClientRect().left, i = bar(x);
    let best = null; W.at_.forEach((l, j) => { const dx = Math.abs(W.geo.X(j) - x); if (j >= W.geo.i0 && dx < 14 && (!best || dx < best.dx)) best = { dx, e: l[0], j }; });
    if (best) { go(best.e); tip(best.j); } else tip(i);
  });
  box.addEventListener('pointermove', ev => {
    odTip(ev);
    if (ev.pointerType === 'touch') return;
    const pin = ev.target.closest('.wy-pin'), p = ev.target.closest('#wyPlot');
    if (!p) { tip(null); return; }
    const e = pin && W.data.events.find(x => x.id === pin.dataset.e);
    tip(e ? barFor(cur(), e.d, e.pm) : bar(ev.clientX - p.getBoundingClientRect().left));
  });
  box.addEventListener('pointerleave', () => tip(null));
  /* a finger drags the crosshair sideways; up and down still scrolls the page */
  box.addEventListener('touchmove', ev => { const p = ev.target.closest('#wyPlot'); if (p && ev.touches.length === 1) tip(bar(ev.touches[0].clientX - p.getBoundingClientRect().left)); }, { passive: true });
  addEventListener('keydown', ev => {
    if (!W.shown || /^(INPUT|TEXTAREA|SELECT)$/.test((ev.target || {}).tagName) || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const b = box.querySelector(`[data-go="${ev.key === 'ArrowLeft' ? -1 : 1}"]`); if (b && !b.disabled) { ev.preventDefault(); b.click(); }
  });
  new ResizeObserver(() => { if (W.shown && W.data) plot(); }).observe(box);
}
/* from a list the chart may be off screen on a phone: bring it back */
const up = () => { if (innerWidth > 900) return; const r = W.box.querySelector('.wy'), p = document.getElementById('wyPlot'); if (r && p && r.scrollTop > p.offsetTop + p.offsetHeight - 120) r.scrollTo({ top: Math.max(0, p.offsetTop - 70), behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
function go(e, scroll) { W.stay = true; pick(e); W.stay = false; if (scroll) up(); }
function share(how, b) {
  const a = cur(), e = W.sel && W.sel.e, d = e ? e.d : W.sel && W.sel.d, r = d && react(a, { d, pm: e && e.pm });
  const link = 'https://pumpbubble.fun/?source=charts&asset=' + W.id + (W.sel ? '&e=' + encodeURIComponent(e ? e.id : d) : '');
  const text = (e ? e.t + '\n' : '') + (r && r.mv != null ? a.name + ' ' + move(a, r.mv) + ' on ' + date(r.d) + '\n' : '');
  if (how === 'x') { open('https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(link) + '&via=pumpbubblefun', '_blank', 'noopener'); return; }
  navigator.clipboard.writeText(link).then(() => { b.innerHTML = ic('check') + 'Copied'; setTimeout(() => { b.innerHTML = ic('copy') + 'Copy link'; }, 1600); }).catch(() => {});
}

window.WhyCharts = {
  open(q) { if (q.asset) W.id = q.asset; if (q.e) W.want = q.e; if (q.odds) W.toOdds = true; if (W.data) { begin(); render(); } },
  show(box) {
    W.shown = true;
    if (W.box !== box) {
      W.box = box; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      wire(box); render();
      setInterval(() => { if (W.shown && !document.hidden) load(); }, 60_000);
    }
    load();
  },
  hide() {
    if (!W.shown) return;
    W.shown = false;
    /* another tab is open: a reload must not come back here */
    try { const u = new URL(location.href); if (u.searchParams.get('source') === 'charts') { for (const k of ['source', 'asset', 'e']) u.searchParams.delete(k); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch { /* only a courtesy */ }
  },
  /* the page's header figures while this tab is open */
  head() {
    if (!W.data) return null;
    const a = cur(), l = W.data.assets.map(x => W.A[x.id]).filter(x => !x.pts && x.mv[x.n - 1] != null), m = l.reduce((p, x) => (!p || Math.abs(x.mv[x.n - 1]) > Math.abs(p.mv[p.n - 1]) ? x : p), null), f = W.data.next.find(n => n.k === 'fed');
    const span = (x, v) => `${esc(x.sym)} <span class="${cls(v, x)}">${esc(move(x, v))}</span>`;
    return [['Latest day', span(a, a.mv[a.n - 1])], ['Next Fed decision', f ? esc(inIt(f.t)) : '—'], ['Moved most', m ? span(m, m.mv[m.n - 1]) : '—']];
  },
};
if (window.whyReady) window.whyReady();
