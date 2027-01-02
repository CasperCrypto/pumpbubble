/* ==========================================================================
   Asking for a post on X (window.Ask)

   Asked for on 2027-01-01: "maybe some popup … do u like us? share it on x …
   make it psychological, give dopamine". index.html loads this the first time
   there is something to ask about (askShare there), and the rules are here.

   - It comes after something good: a boost that landed, an ad that went live, a
     run of taps, or a few minutes of real use. Never on arrival.
   - The post is written already, with a real figure from what they were looking
     at, so saying yes is one press. Nothing is promised for it: a post paid for
     with a prize is an advert that has to say so, and X limits those.
   - It lies in a corner and covers nothing that is being used. One press shuts
     it, and each "no" makes the next one later: a page that nags is not
     recommended to anybody.
   ========================================================================== */
(() => {
  const DAY = 864e5, KEY = 'pb_ask';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { return {}; } };
  const save = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (_) { /* private window: asked once more, at worst */ } };

  /* may it ask now? `like` is the quiet one, everything else is a win of theirs */
  function may(kind, s, now) {
    const since = now - (s.at || 0), no = s.no || 0;
    if (kind === 'like') return since > Math.min(60, 14 * (1 + no)) * DAY && now - (s.post || 0) > 90 * DAY;
    return since > (no >= 3 ? 7 : .8) * DAY;
  }

  const CSS = `
#ask{position:fixed;z-index:57;right:18px;bottom:18px;width:min(372px,calc(100vw - 20px));box-sizing:border-box;padding:18px;border-radius:30px;display:grid;grid-template-columns:86px 1fr;gap:4px 16px;align-items:center;
  color:var(--ink);background:var(--g-pane);box-shadow:0 24px 70px rgba(0,0,0,.55),var(--g-pane-in);-webkit-backdrop-filter:var(--g-blur,blur(20px));backdrop-filter:var(--g-blur,blur(20px));
  transform:translateY(26px) scale(.96);opacity:0;transition:transform .5s cubic-bezier(.2,1.35,.35,1),opacity .25s}
#ask.on{transform:none;opacity:1}
#ask h3{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em;line-height:1.25;padding-right:30px}
#ask p{margin:4px 0 0;font-size:14px;line-height:1.45;color:var(--dim)}
#ask q{grid-column:1/-1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;quotes:none;margin:12px 0 2px;padding:11px 14px;border-radius:18px;background:var(--pn);box-shadow:var(--pn-in);font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}
#ask .a{grid-column:1/-1;display:flex;gap:8px;margin-top:10px}
#ask .a button{flex:1;height:48px;border:0;border-radius:99px;font:600 15px/1 inherit;font-family:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--ink);background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.22);transition:transform .15s}
#ask .a button:active{transform:scale(.97)}
#ask .a .go{flex:1.7;background:linear-gradient(180deg,#fff,#dfe6f1);color:#0b0f17}
#ask .a .ic{width:16px;height:16px}
#ask .x{position:absolute;right:10px;top:10px;width:40px;height:40px;border:0;border-radius:50%;background:none;color:var(--dim);display:grid;place-items:center;cursor:pointer}
#ask .x:hover{color:var(--ink)}#ask .x .ic{width:17px;height:17px}
#ask .b{position:relative;width:86px;height:86px;border-radius:50%;display:grid;place-items:center;overflow:hidden;font-size:34px;font-weight:600;background:radial-gradient(circle at 50% 120%,rgba(95,247,180,.9),rgba(22,140,92,.55) 45%,rgba(9,40,30,.7) 78%);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.35),inset 0 -10px 22px rgba(95,247,180,.35),0 10px 34px rgba(40,224,140,.35);animation:askBob 3.4s ease-in-out infinite}
#ask.gold .b{background:radial-gradient(circle at 50% 120%,#ffe28a,rgba(214,150,20,.6) 45%,rgba(60,38,4,.75) 78%);box-shadow:inset 0 0 0 1.5px rgba(255,236,170,.6),inset 0 -10px 22px rgba(255,203,61,.4),0 10px 34px rgba(255,190,40,.4)}
#ask .b img{width:74px;height:74px;border-radius:50%;object-fit:cover}
#ask .b::after{content:'';position:absolute;inset:0;border-radius:50%;background:radial-gradient(ellipse 46% 30% at 36% 20%,rgba(255,255,255,.75),rgba(255,255,255,0) 72%),radial-gradient(circle at 50% 50%,transparent 62%,rgba(255,255,255,.16))}
#ask.pop .b{animation:askPop .32s cubic-bezier(.3,0,.7,1) forwards}
#ask canvas{position:absolute;inset:-130px;width:calc(100% + 260px);height:calc(100% + 260px);pointer-events:none}
@keyframes askBob{0%,100%{transform:translateY(2px) scale(1,.985)}50%{transform:translateY(-4px) scale(.99,1.01)}}
@keyframes askPop{45%{transform:scale(1.22)}100%{transform:scale(1.5);opacity:0}}
@media (max-width:819px){#ask{right:10px;left:10px;width:auto;bottom:calc(var(--ft,64px) + 10px)}}
@media (prefers-reduced-motion:reduce){#ask{transition:opacity .2s;transform:none}#ask .b,#ask.pop .b{animation:none}}`;

  let box = null, now = null, parts = [], raf = 0;
  const count = w => { try { navigator.sendBeacon && !navigator.webdriver && navigator.sendBeacon('/api/seen?t=ask' + w); } catch (_) { /* only a count */ } };
  const open = id => { const e = document.getElementById(id); return !!e && e.classList.contains('on'); };
  /* something of theirs is on the screen: wait */
  const busy = () => document.hidden || document.getElementById('hi') || (innerWidth < 820 && document.getElementById('gaask')) || open('veil') || open('sveil') || open('card') || open('sheet') || open('tlveil') || S.feedOpen
    || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');

  function burst(n, gold) {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const c = box.querySelector('canvas'), b = box.querySelector('.b').getBoundingClientRect(), r = c.getBoundingClientRect(), x = b.left - r.left + b.width / 2, y = b.top - r.top + b.height / 2;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 2 + Math.random() * 7; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, l: 1, r: 1.6 + Math.random() * 3.4, c: Math.random() < .3 ? '#fff' : gold ? '#ffd75e' : '#5ff7b4' }); }
    if (!raf) raf = requestAnimationFrame(paint);
  }
  function paint() {
    const c = box && box.querySelector('canvas'); if (!c) { raf = 0; return; }
    const g = c.getContext('2d'), w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (c.width !== w * d || c.height !== h * d) { c.width = w * d; c.height = h * d; }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    parts = parts.filter(p => (p.l -= .019) > 0);
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += .13; p.vx *= .985; g.globalAlpha = p.l; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill(); }
    raf = parts.length ? requestAnimationFrame(paint) : 0;
  }

  function shut() {
    if (!box) return; const b = box; box = null; now = null; parts = [];
    b.classList.remove('on'); setTimeout(() => b.remove(), 300);
  }
  function draw(x) {
    if (!document.getElementById('askCss')) { const st = document.createElement('style'); st.id = 'askCss'; st.textContent = CSS; document.head.appendChild(st); }
    now = x; box = document.createElement('div'); box.id = 'ask'; if (x.gold) box.className = 'gold';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', x.h);
    box.innerHTML = `<div class="b">${x.img ? `<img src="${esc(x.img)}" alt="">` : x.letter ? esc(x.letter) : '<img src="/icon-192.png" alt="">'}</div><div><h3>${esc(x.h)}</h3><p>${esc(x.p)}</p></div>`
      + `<q translate="no">${esc(x.text)}</q><div class="a"><button type="button" class="go" data-k="post">${ic('x', 'f')}Post on X</button>${x.kind === 'like' ? `<button type="button" data-k="follow">Follow us</button>` : ''}</div>`
      + `<button type="button" class="x" data-k="close" aria-label="Close">${ic('close')}</button><canvas aria-hidden="true"></canvas>`;
    box.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
    const im = box.querySelector('.b img'); if (im) im.onerror = () => { im.replaceWith(document.createTextNode(x.letter || 'P')); };
    document.body.appendChild(box);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!box) return; box.classList.add('on'); if (x.kind !== 'like') setTimeout(() => box && burst(46, x.gold), 260); }));
    const s = read(); save({ ...s, at: Date.now() }); count('shown');
  }
  function press(k) {
    const s = read(), x = now; count(k);
    if (k === 'close') { save({ ...s, no: (s.no || 0) + 1 }); return shut(); }
    save({ ...s, no: 0, ...(k === 'post' ? { post: Date.now() } : {}) });
    const url = k === 'follow' ? 'https://x.com/intent/follow?screen_name=pumpbubblefun'
      : x.href || 'https://x.com/intent/post?text=' + encodeURIComponent(x.text) + '&url=' + encodeURIComponent(x.url) + '&via=pumpbubblefun';
    window.open(url, '_blank', 'noopener');
    box.classList.add('pop'); burst(90, x.gold); if (navigator.vibrate) try { navigator.vibrate([12, 30, 18]); } catch (_) { /* no motor */ }
    box.querySelector('h3').textContent = 'Thank you'; box.querySelector('p').textContent = 'That helps a lot.';
    for (const q of ['q', '.a', '.x']) box.querySelector(q).style.display = 'none';
    setTimeout(shut, 2200);
  }
  addEventListener('keydown', e => { if (e.key === 'Escape' && box) press('close'); });

  window.Ask = {
    may,
    /* { kind, h, p, text, url | href, img, letter, gold }. Waits for a free screen, a minute at most. */
    show(x, tries = 0) {
      if (box || !x || !x.text || !may(x.kind, read(), Date.now())) return false;
      if (busy()) { if (tries < 15) setTimeout(() => window.Ask.show(x, tries + 1), 4000); return false; }
      draw(x); return true;
    },
    close: shut,
  };
})();
