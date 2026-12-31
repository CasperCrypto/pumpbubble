/* ==========================================================================
   Tap wars, full screen (window.TapFeed)

   One token a screen, swipe up for the next: a member who follows the bot's link
   lands on their own token and a thumb-sized bubble, not on a map of all of them.
   Loaded by index.html the first time it is opened, and it uses that page's own
   functions (tapHit, rivalOf, esc, ic…); every count comes from there, and
   nothing here talks to the server.

   The order of the screens is fixed while it is open. Ranks move with every tap,
   and a list that re-sorts under a thumb would tap for somebody else.
   ========================================================================== */
(() => {
  let box = null, list = null, order = [], shown = '', fx = null, parts = [], raf = 0, clock = 0;

  const CSS = `
#tapFeed{position:fixed;inset:0;z-index:90;background:radial-gradient(90% 50% at 50% 42%,rgba(20,120,84,.30),transparent 70%),radial-gradient(80% 40% at 80% 100%,rgba(88,44,160,.28),transparent 70%),#05070c;display:flex;flex-direction:column;color:var(--ink);user-select:none;-webkit-user-select:none;overflow:hidden}
#tapFeed[hidden]{display:none}
#tapFeed .tfTop{position:relative;z-index:3;display:flex;align-items:center;gap:8px;padding:calc(10px + env(safe-area-inset-top)) 12px 6px}
#tapFeed .tfTop b{font-size:15px;font-weight:600}
#tapFeed .tfClock{font-size:12px;color:var(--dim);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tapFeed .tfX{width:40px;height:40px;border-radius:50%;border:0;background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.3);color:inherit;display:grid;place-items:center;cursor:pointer}
#tapFeed .tfStrip{position:relative;z-index:3;display:flex;gap:10px;overflow-x:auto;scrollbar-width:none;padding:4px 12px 8px}
#tapFeed .tfStrip::-webkit-scrollbar{display:none}
#tapFeed .tfS{flex:0 0 auto;width:54px;background:none;border:0;padding:0;color:var(--dim);font:500 11.5px/1.2 inherit;font-family:inherit;font-size:11.5px;cursor:pointer;text-align:center}
#tapFeed .tfS .c{display:grid;place-items:center;width:46px;height:46px;margin:0 auto 3px;border-radius:50%;padding:2px;background:rgba(255,255,255,.14)}
#tapFeed .tfS.on{color:var(--ink)}#tapFeed .tfS.on .c{background:conic-gradient(from 200deg,#ff9a3c,var(--gold),var(--mint),#ff9a3c)}
#tapFeed .tfS img,#tapFeed .tfS .ph{width:42px;height:42px;border-radius:50%;object-fit:cover;border:2px solid #050609;background:#1a2230;display:grid;place-items:center;font-weight:600;font-size:15px}
#tapFeed .tfS span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#tapFeed .tfList{position:relative;z-index:1;flex:1;min-height:0;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none;overscroll-behavior:contain}
#tapFeed .tfList::-webkit-scrollbar{display:none}
#tapFeed .tfP{position:relative;height:100%;scroll-snap-align:start;scroll-snap-stop:always;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(6px,1.6vh,14px);padding:0 64px 10px;box-sizing:border-box;text-align:center}
#tapFeed .tfB{position:relative;width:min(58vw,34vh,280px);aspect-ratio:1;border:0;padding:0;background:none;border-radius:50%;cursor:pointer;touch-action:pan-y;-webkit-tap-highlight-color:transparent}
#tapFeed .tfB svg{position:absolute;inset:-9%;width:118%;height:118%;transform:rotate(-90deg);pointer-events:none}
#tapFeed .tfB circle{fill:none;stroke-width:4}
#tapFeed .tfB .tr{stroke:rgba(255,255,255,.1)}#tapFeed .tfB .pr{stroke:var(--gold);stroke-linecap:round;transition:stroke-dashoffset .18s}
#tapFeed .tfB .pic{position:absolute;inset:0;border-radius:50%;overflow:hidden;background:#141a26;display:grid;place-items:center;font-size:72px;font-weight:600;box-shadow:0 0 70px rgba(40,224,140,.22),inset 0 0 0 2px rgba(255,255,255,.16);transition:transform .09s}
#tapFeed .tfB .pic::after{content:'';position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 32% 24%,rgba(255,255,255,.42),rgba(255,255,255,0) 34%),radial-gradient(circle at 60% 90%,rgba(0,0,0,.35),rgba(0,0,0,0) 55%)}
#tapFeed .tfB.gold .pic{box-shadow:0 0 80px rgba(255,201,60,.45),inset 0 0 0 4px var(--gold)}
#tapFeed .tfB img{width:100%;height:100%;object-fit:cover;pointer-events:none}
#tapFeed .tfB.hit .pic{transform:scale(.93)}
#tapFeed .tfN{margin-top:clamp(10px,2.4vh,20px);font-size:clamp(34px,6.4vh,52px);font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
#tapFeed .tfT{font-size:17px;font-weight:600}#tapFeed .tfT span{color:var(--dim);font-weight:500}
#tapFeed .tfTo{font-size:12.5px;color:#ffcf6b;font-weight:600;min-height:16px}
#tapFeed .tfPz{display:flex;align-items:center;gap:7px;max-width:min(330px,82vw);padding:8px 8px 8px 14px;border-radius:99px;background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.18);font-size:12.5px;line-height:1.35;text-align:left}
#tapFeed .tfPz:empty{display:none}#tapFeed .tfPz button[data-act=bot]{background:var(--mint-g);color:var(--mint-i);box-shadow:var(--lit)}#tapFeed .tfPz .ic{flex:0 0 auto;color:var(--gold)}
#tapFeed .tfPz button:not([data-act=bot]){background:var(--gold-g);color:var(--gold-i);box-shadow:var(--lit)}
#tapFeed .tfPz button{flex:0 0 auto;height:32px;padding:0 13px;border:0;border-radius:99px;font-family:inherit;font-weight:600;font-size:12px;cursor:pointer}
#tapFeed .tfP{overflow:hidden}#tapFeed .tfP.pz .tfB{width:min(52vw,27vh,250px)}#tapFeed .tfP.pz .tfTo:empty,#tapFeed .tfP.pz .tfTopT{display:none}
@media (max-height:700px){#tapFeed .tfP.pz .tfB{width:min(46vw,23vh)}#tapFeed .tfP.pz .tfN{margin-top:8px;font-size:32px}}
#tapFeed .tfVs{width:min(280px,66vw);font-size:12px}
#tapFeed .tfVs .bar{display:flex;height:8px;border-radius:999px;overflow:hidden;background:rgba(255,77,106,.75);margin-bottom:5px}
#tapFeed .tfVs .bar i{background:var(--mint);transition:width .18s}
#tapFeed .tfVs .r{display:flex;justify-content:space-between;gap:8px;font-weight:600}#tapFeed .tfVs small{color:var(--dim);font-size:12px}
#tapFeed .tfTopT{color:var(--dim);font-size:11.5px;min-height:15px}
#tapFeed .tfAct{position:absolute;right:8px;bottom:14px;display:flex;flex-direction:column;gap:12px}
#tapFeed .tfAct button{width:52px;background:none;border:0;padding:0;color:var(--ink);font:500 11.5px/1.2 inherit;font-family:inherit;font-size:11.5px;cursor:pointer}
#tapFeed .tfAct i{display:grid;place-items:center;width:48px;height:48px;margin:0 auto 4px;border-radius:50%;background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.32),inset 0 0 0 1px rgba(255,255,255,.06),0 8px 20px -6px rgba(0,0,0,.6);font-style:normal}
#tapFeed .tfAct .g i{background:var(--gold-g);color:var(--gold-i);box-shadow:var(--lit),0 8px 22px -6px rgba(255,190,40,.6);font-weight:600;font-size:15px}
#tapFeed .tfAct .ic{width:19px;height:19px}
#tapFeed .tfMe{position:relative;z-index:3;padding:8px 14px calc(10px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.05);box-shadow:inset 0 1px 0 rgba(255,255,255,.10);font-size:12.5px}
#tapFeed .tfMe .lv{flex:0 0 auto;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:14px;background:linear-gradient(160deg,var(--mint),#0c8f57);color:#03150d}
#tapFeed .tfMe .w{flex:1;min-width:0}#tapFeed .tfMe .w b{font-weight:600}#tapFeed .tfMe .w span{color:var(--dim)}
#tapFeed .tfMe .xp{height:5px;border-radius:999px;background:rgba(255,255,255,.09);margin-top:5px;overflow:hidden}#tapFeed .tfMe .xp i{display:block;height:100%;background:var(--mint);transition:width .18s}
#tapFeed .tfMe .st{flex:0 0 auto;display:flex;align-items:center;gap:3px;font-weight:700;font-size:15px;color:#ff9a3c}#tapFeed .tfMe .st.off{color:var(--dim)}
#tapFeed .tfEv{position:relative;z-index:3;height:20px;padding:0 14px;font-size:11.5px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}#tapFeed .tfEv b{color:var(--ink);font-weight:600}
#tapFeed .tfAdd input{width:min(300px,72vw);height:44px;border-radius:99px;border:0;background:var(--well);box-shadow:inset 0 1px 0 rgba(255,255,255,.1);color:inherit;font-family:inherit;font-size:16px;padding:0 14px;box-sizing:border-box;user-select:text;-webkit-user-select:text}
#tapFeed .tfAdd .go{height:44px;padding:0 22px;border:0;border-radius:99px;background:var(--mint-g);color:var(--mint-i);box-shadow:var(--lit);font-family:inherit;font-weight:600;font-size:14px;cursor:pointer}
#tapFeed .tfAdd p{margin:0;color:var(--dim);font-size:13px;max-width:290px;line-height:1.45}#tapFeed .tfAdd a{color:var(--mint2)}
#tapFeed .tfFx{position:absolute;inset:0;z-index:2;pointer-events:none;width:100%;height:100%}
#tapFeed .tfHint{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);font-size:11px;color:var(--dim)}
@media(min-width:820px){
  #tapFeed{inset:auto;left:50%;top:50%;width:430px;height:min(820px,92vh);transform:translate(-50%,-50%);border-radius:36px;box-shadow:0 0 0 100vmax rgba(0,0,0,.5),0 30px 90px rgba(0,0,0,.6),var(--g-pane-in)}
  #tapFeed .tfB{width:min(240px,30vh)}
}
@media (max-height:620px){#tapFeed .tfStrip{display:none}}`;

  const pic = t => (t.img ? `<img src="${esc(t.img)}" alt="">` : esc((t.sym || '?')[0]));
  const RC = 2 * Math.PI * 48;

  function page(t) {
    return `<section class="tfP" data-k="${esc(t.key)}">
      <button type="button" class="tfB" aria-label="Tap for $${esc(t.sym)}"><svg viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="48"/><circle class="pr" cx="50" cy="50" r="48" stroke-dasharray="${RC.toFixed(1)}" stroke-dashoffset="${RC.toFixed(1)}"/></svg><span class="pic">${pic(t)}</span></button>
      <div class="tfN">0</div>
      <div class="tfT">$${esc(t.sym)} <span></span></div>
      <div class="tfTo"></div>
      <div class="tfPz"></div>
      <div class="tfVs"></div>
      <div class="tfTopT"></div>
      <div class="tfAct"><button type="button" class="g" data-a="boost"><i>×2</i><span></span></button><button type="button" data-a="share"><i>${ic('share')}</i>Share</button><button type="button" data-a="card"><i>${ic('chart')}</i>Details</button></div>
    </section>`;
  }
  const addPage = () => {
    const have = new Set(S.tokens.map(t => t.key)), seeds = FILL.filter(x => x && x.key && x.sym && !have.has(x.key)).slice(0, 4);
    return `<section class="tfP tfAdd" data-k="">
      <div class="tfT">Put your coin in</div><p>Paste its contract address, any chain. Then send the link to your group: the round is won by a crowd.</p>
      <input id="tfCa" placeholder="contract address" autocomplete="off" spellcheck="false"><button type="button" class="go" data-a="add">Add it</button>
      ${seeds.length ? `<p>Trending now: ${seeds.map(x => `<a href="#" data-seed="${esc(x.key)}">$${esc(x.sym)}</a>`).join(' · ')}</p>` : ''}
      <p><a href="https://t.me/pumpbubblebot?startgroup=setup" target="_blank" rel="noopener">Add the free buy bot</a> to its group: only coins with the bot win prizes.</p>
    </section>`;
  };

  function build(first) {
    const want = first || shown, live = byRank();
    order = order.filter(k => live.some(t => t.key === k));
    for (const t of live) if (!order.includes(t.key)) order.push(t.key);
    if (first && order.includes(first)) order = [first, ...order.filter(k => k !== first)];
    const typed = (box.querySelector('#tfCa') || {}).value || '';
    list.innerHTML = order.map(k => page(live.find(t => t.key === k))).join('') + addPage();
    list.dataset.keys = order.join();
    if (typed) box.querySelector('#tfCa').value = typed;
    go(want && order.includes(want) ? want : order[0] || '', true);
    sync();
  }
  const el = k => [...list.children].find(p => p.dataset.k === k);
  function go(k, jump) { const p = el(k); if (!p) return; list.scrollTo({ top: p.offsetTop - list.offsetTop, behavior: jump ? 'instant' : 'smooth' }); shown = k; }

  function sync() {
    if (!box || box.hidden) return;
    const live = byRank();
    if (live.map(t => t.key).sort().join() !== order.slice().sort().join()) { build(); return; }
    const t0 = S.tokens.find(x => x.key === shown);
    if (t0) TAP.sel = t0;
    for (const p of list.children) {
      const t = p.dataset.k && live.find(x => x.key === p.dataset.k);
      if (!t) continue;
      const rv = rivalOf(t), rg = rungOf(t.taps), q = s => p.querySelector(s);
      q('.tfB').classList.toggle('gold', t.award === 'gold' || tapX2(t));
      q('.tfN').textContent = nf0(t.taps);
      q('.tfT span').textContent = (rv ? '#' + rv.rank + ' of ' + rv.of : '') + (t.award === 'gold' ? ' · gold' : t.crown ? ' · won the round' : t.award === 'ad' ? ' · free ad' : '');
      q('.pr').style.strokeDashoffset = (RC * (1 - (rg ? rg.p : 1))).toFixed(1);
      q('.tfTo').textContent = rg ? nf0(Math.ceil(rg.to - t.taps)) + ' more to ' + nf0(rg.to) + (t.lock || t.used ? '' : rg.to === 1000 ? ': a free ad' : rg.to === 5000 ? ': gold' : '') : '';
      const pz = prizeOf(t), pzHtml = pz ? `${ic(pz.i)}<span>${esc(pz.s)}</span>${prizeBtn(pz) ? `<button type="button" data-a="prize" data-act="${pz.act}">${esc(prizeBtn(pz))}</button>` : ''}` : '';
      if (q('.tfPz').dataset.h !== pzHtml) { q('.tfPz').dataset.h = pzHtml; q('.tfPz').innerHTML = pzHtml; p.classList.toggle('pz', !!pzHtml); }
      const sum = rv ? t.taps + rv.o.taps : 0;
      q('.tfVs').innerHTML = !rv ? '' : `<div class="bar"><i style="width:${(sum > 0 ? 100 * t.taps / sum : 50).toFixed(1)}%"></i></div><div class="r"><span>$${esc(t.sym)} ${nf0(t.taps)}</span><span>${nf0(rv.o.taps)} $${esc(rv.o.sym)}</span></div>`
        + `<small>${rv.ahead ? (rv.gap ? nf0(rv.gap) + ' ahead. Keep it' : 'Tied. One tap decides') : nf0(rv.gap + 1) + ' to take #' + (rv.rank - 1)}</small>`;
      q('.tfTopT').textContent = pz ? '' : t.top && t.top.length ? 'Best this round: ' + t.top.slice(0, 2).map(x => x.name + ' (' + nf0(x.n) + ')').join(', ') : t.people ? t.people + (t.people === 1 ? ' person' : ' people') + ' tapping' : '';
      q('.g span').textContent = tapX2(t) ? 'On' : 'Boost';
    }
    const strip = box.querySelector('.tfStrip');
    const key = live.map(t => t.key).join() + '|' + shown;
    if (strip.dataset.key !== key) {
      strip.dataset.key = key;
      strip.innerHTML = live.map((t, i) => `<button type="button" class="tfS${t.key === shown ? ' on' : ''}" data-go="${esc(t.key)}"><span class="c">${t.img ? `<img src="${esc(t.img)}" alt="">` : `<span class="ph">${esc((t.sym || '?')[0])}</span>`}</span><span>${i + 1}. ${esc(t.sym)}</span></button>`).join('')
        + `<button type="button" class="tfS" data-go="+"><span class="c"><span class="ph">+</span></span><span>Add</span></button>`;
      const on = strip.querySelector('.on');
      if (on) strip.scrollTo({ left: on.offsetLeft - strip.clientWidth / 2 + 27, behavior: 'smooth' });
    }
    const m = TAP.me, me = box.querySelector('.tfMe');
    if (m) {
      const p = m.next ? Math.min(1, (m.taps + TAP.n - m.from) / (m.next - m.from)) : 1;
      me.innerHTML = `<span class="lv">${m.level}</span><div class="w"><b>${esc(m.name)}</b> <span>${esc(m.title)}${m.today ? ' · ' + nf0(m.today + TAP.gain) + ' today' : ''}</span><div class="xp"><i style="width:${(p * 100).toFixed(1)}%"></i></div></div><span class="st${m.streak ? '' : ' off'}" title="rounds in a row">${ic('flame')}${m.streak}</span>`;
    }
    const e = evNow(), ev = box.querySelector('.tfEv');
    ev.innerHTML = e ? evText(e) + ' · ' + ago(e.at) : '';
    tick();
  }
  function tick() {
    const c = box && box.querySelector('.tfClock'), l = roundLeft(), w = S.arena && S.arena.round && S.arena.round.crown;
    if (c) c.textContent = (l ? 'ends in ' + l + ' · most taps win a free ad' : '') + (w && !l ? w.sym : '');
  }

  /* a few sparks on a canvas of its own; it runs only while there are any */
  function spark(x, y, n, gold) {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = box.getBoundingClientRect();
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 2 + Math.random() * (gold ? 9 : 5); parts.push({ x: x - r.left, y: y - r.top, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, l: 1, r: 1.5 + Math.random() * 2.5, c: gold ? (Math.random() < .5 ? '#ffd75e' : '#fff3c4') : (Math.random() < .5 ? '#5ff7b4' : '#fff') }); }
    if (parts.length > 220) parts.splice(0, parts.length - 220);
    if (!raf) raf = requestAnimationFrame(paint);
  }
  function paint() {
    const g = fx.getContext('2d'), w = fx.clientWidth, h = fx.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (fx.width !== w * d || fx.height !== h * d) { fx.width = w * d; fx.height = h * d; }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    parts = parts.filter(p => (p.l -= .028) > 0);
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += .16; g.globalAlpha = p.l; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill(); }
    raf = parts.length ? requestAnimationFrame(paint) : 0;
  }

  function hit(p, x, y) {
    const t = S.tokens.find(z => z.key === p.dataset.k); if (!t) return;
    const luck = TAP.me && TAP.me.luck === 1, b = p.querySelector('.tfB');
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 70);
    spark(x, y, luck ? 60 : TAP.combo > 25 ? 12 : 6, luck || tapX2(t));
    tapHit(t, { x, y: y - 30 });
  }

  function make() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement('div'); box.id = 'tapFeed'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Tap wars');
    box.innerHTML = `<div class="tfTop"><b>Tap wars</b><span class="tfClock"></span><button type="button" class="tfX" data-a="close" aria-label="Close">${ic('close')}</button></div><div class="tfStrip"></div><div class="tfList"></div><canvas class="tfFx"></canvas><div class="tfEv"></div><div class="tfMe"></div>`;
    document.body.appendChild(box);
    list = box.querySelector('.tfList'); fx = box.querySelector('.tfFx');
    /* A tap is a finger that came down and went up in one place: a swipe that
       starts on the bubble scrolls, and every finger of a two-thumb player counts. */
    const down = new Map();
    list.addEventListener('pointerdown', e => { if (e.target.closest('.tfB')) down.set(e.pointerId, { x: e.clientX, y: e.clientY, at: Date.now() }); });
    addEventListener('pointercancel', e => down.delete(e.pointerId));
    list.addEventListener('pointerup', e => {
      const d = down.get(e.pointerId); down.delete(e.pointerId);
      const b = d && e.target.closest('.tfB');
      if (b && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14 && Date.now() - d.at < 600) hit(b.closest('.tfP'), e.clientX, e.clientY);
    });
    let sc = 0;
    list.addEventListener('scroll', () => { clearTimeout(sc); sc = setTimeout(() => { const p = [...list.children][Math.round(list.scrollTop / Math.max(1, list.clientHeight))]; if (p && p.dataset.k !== shown) { shown = p.dataset.k; sync(); } }, 90); }, { passive: true });
    box.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'), g = e.target.closest('[data-go]'), s = e.target.closest('[data-seed]');
      if (s) { e.preventDefault(); add(s.dataset.seed); return; }
      if (g) { go(g.dataset.go === '+' ? '' : g.dataset.go); if (g.dataset.go !== '+') sync(); return; }
      if (!a) return;
      const t = S.tokens.find(x => x.key === shown);
      if (a.dataset.a === 'close') { try { sessionStorage.setItem('pb_tf_shut', '1'); } catch (_) {} tapFeed(false); return; }
      if (a.dataset.a === 'add') { const i = box.querySelector('#tfCa'), v = i.value.trim(); if (v) add(v); else i.focus(); return; }
      if (!t) return;
      if (a.dataset.a === 'share') { open(tapShare(t), '_blank', 'noopener'); return; }
      if (a.dataset.a === 'prize' && a.dataset.act === 'bot') { prizeGo('bot', t); return; }
      /* the shop and the card belong to the page under this one */
      tapFeed(false); if (a.dataset.a === 'boost' || a.dataset.a === 'prize') openBoost(t); else openCard(t);
    });
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'tfCa') add(e.target.value.trim()); });
    addEventListener('keydown', e => {
      if (box.hidden || /INPUT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      const i = [...list.children].findIndex(p => p.dataset.k === shown);
      if (e.key === 'Escape') tapFeed(false);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const p = list.children[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (p) { go(p.dataset.k); sync(); } }
      else if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !(e.target.closest && e.target.closest('button:not(.tfB)'))) { e.preventDefault(); const p = list.children[i], b = p && p.querySelector('.tfB'); if (b) { const r = b.getBoundingClientRect(); hit(p, r.left + r.width / 2, r.top + r.height * .4); } }
    });
  }
  async function add(ca) {
    if (!ca || TAP.busy) return;
    const had = new Set(S.tokens.map(t => t.key));
    await addToArena(ca);
    const t = TAP.sel;
    if (TAP.msg && Date.now() - TAP.msgAt < 3000) tapSay(esc(TAP.msg));
    if (t && !had.has(t.key)) build(t.key); else if (t && order.includes(t.key)) { go(t.key); sync(); }
  }

  window.TapFeed = {
    open() {
      if (!box) make();
      box.hidden = false; order = [];
      const pin = S.pin && S.tokens.find(t => t.key === S.pin || t.key === String(S.pin).toLowerCase());
      build(pin ? pin.key : TAP.sel ? TAP.sel.key : '');
      clearInterval(clock); clock = setInterval(tick, 20000);
    },
    close() { if (box) box.hidden = true; clearInterval(clock); },
    sync,
  };
})();
