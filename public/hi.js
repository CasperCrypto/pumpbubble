/* Visitors from Product Hunt (?ref=producthunt, which Product Hunt adds itself)
   open on the coins everybody knows. The map alone does not say that the rest
   exists, so a card names three places to start. Shown once a visit, gone with
   the first thing pressed. index.html loads this only for that link. */
(() => {
  try { if (sessionStorage.getItem('pb_hi')) return; sessionStorage.setItem('pb_hi', '1'); } catch (_) { /* private window: shown again at worst */ }
  const ROWS = [['insiders', 'landmark', 'Insider trades', 'What Congress and CEOs buy'], ['kols', 'megaphone', 'Paid influencers', 'Did their followers profit?'], ['charts', 'chart', 'News on the chart', 'What happened on the big days']];
  const st = document.createElement('style');
  st.textContent = `
#hi{position:fixed;z-index:56;right:18px;bottom:18px;width:min(348px,calc(100vw - 20px));box-sizing:border-box;padding:20px 12px 12px;border-radius:30px;color:var(--ink);background:var(--g-pane);box-shadow:0 24px 70px rgba(0,0,0,.55),var(--g-pane-in);-webkit-backdrop-filter:var(--g-blur,blur(20px));backdrop-filter:var(--g-blur,blur(20px));transform:translateY(26px);opacity:0;transition:transform .5s cubic-bezier(.2,1.2,.35,1),opacity .25s}
#hi.on{transform:none;opacity:1}
#hi h3{margin:0 48px 10px 10px;font-size:18px;font-weight:600;letter-spacing:-.01em;line-height:1.3}
#hi .r{width:100%;display:grid;grid-template-columns:40px 1fr;gap:0 12px;align-items:center;text-align:left;border:0;background:none;color:inherit;font-family:inherit;padding:9px 10px;border-radius:20px;cursor:pointer}
#hi .r:hover,#hi .r:focus-visible{background:var(--pn)}
#hi .r i{grid-row:1/3;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--pn);box-shadow:var(--pn-in)}
#hi .r .ic{width:18px;height:18px}
#hi .r b{font-size:15px;font-weight:600;line-height:1.3}#hi .r small{font-size:13px;line-height:1.35;color:var(--dim)}
#hi .x{position:absolute;right:10px;top:10px;width:40px;height:40px;border:0;border-radius:50%;background:none;color:var(--dim);display:grid;place-items:center;cursor:pointer}#hi .x:hover{color:var(--ink)}#hi .x .ic{width:17px;height:17px}
@media (max-width:819px){#hi{right:10px;left:10px;width:auto;bottom:calc(var(--ft,64px) + 10px)}}
@media (prefers-reduced-motion:reduce){#hi{transition:opacity .2s;transform:none}}`;
  document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'hi'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Where to start');
  box.innerHTML = `<button class="x" aria-label="Close">${ic('close')}</button><h3>Hi, Product Hunt. Start here:</h3>` + ROWS.map(([m, i, t, s]) => `<button class="r" data-hi="${m}"><i>${ic(i)}</i><b>${t}</b><small>${s}</small></button>`).join('');
  const shut = () => { box.classList.remove('on'); setTimeout(() => box.remove(), 300); };
  box.addEventListener('click', e => { const r = e.target.closest('[data-hi]'); if (r) { shut(); goTab(r.dataset.hi); } else if (e.target.closest('.x')) shut(); });
  /* a tab picked by hand needs no advice */
  document.addEventListener('click', e => { if (!box.contains(e.target) && e.target.closest('#mode,#groups')) shut(); }, { capture: true });
  document.body.appendChild(box); requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('on')));
})();
