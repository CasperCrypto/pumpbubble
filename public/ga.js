/* ==========================================================================
   Google Analytics, and the question that comes before it in Europe

   Loaded only while GA_ID is set (wrangler.toml, or the Cloudflare dashboard):
   the map from the answer of its first /api/ads, the data pages from a tag in
   their head (gaTag in src/pages.mjs). Never in an embed, and never on /swap
   or /launch, where a wallet signs.

   - Nothing of Google's loads before the page has finished with its own work.
   - In Europe it asks first, and "No" is as easy as "OK". A browser that sends
     Global Privacy Control has already answered no.
   - Visits only: no advertising features. /privacy?ga=ask asks again.
   ========================================================================== */
(() => {
  const KEY = 'pb.ga', me = document.currentScript, first = (window.performance && performance.getEntriesByType && (performance.getEntriesByType('navigation')[0] || {}).name) || location.href;
  const get = () => { try { return localStorage.getItem(KEY) || ''; } catch (_) { return ''; } };
  const put = v => { try { localStorage.setItem(KEY, v); } catch (_) { /* private window: asked again next time */ } };
  /* the EU, the EEA, the UK and Switzerland, by the clock the browser keeps */
  const europe = () => {
    let z = ''; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { /* unknown: ask */ }
    return !z || /^(Europe\/|Atlantic\/(Canary|Madeira|Azores|Faroe|Reykjavik)|Arctic\/|Asia\/(Nicosia|Famagusta)|Africa\/Ceuta|America\/(Martinique|Guadeloupe|Cayenne)|Indian\/(Reunion|Mayotte))/.test(z);
  };

  function load(id) {
    if (window.gtag) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    document.head.appendChild(s);
  }

  function ask(id) {
    const zh = window.PB_LANG === 'zh', b = document.createElement('div');
    b.id = 'gaask'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', zh ? '统计 Cookie' : 'Analytics cookies');
    b.style.cssText = 'position:fixed;z-index:58;left:12px;bottom:calc(var(--ft,0px) + ' + (document.getElementById('dock') && innerWidth < 820 ? 94 : 12) + 'px);max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-radius:99px;font:14px/1.3 inherit;font-family:inherit;color:#eef2f8;background:rgba(16,20,30,.94);box-shadow:0 12px 40px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.1)';
    const t = document.createElement('span'), a = document.createElement('a');
    t.textContent = zh ? '允许访问统计 Cookie？ ' : 'Cookies to count visits? ';
    a.href = '/privacy'; a.textContent = zh ? '详情' : 'Why'; a.style.cssText = 'color:#9aa5b8';
    t.appendChild(a); b.appendChild(t);
    for (const [v, w] of [['no', zh ? '不' : 'No'], ['yes', zh ? '好' : 'OK']]) {
      const k = document.createElement('button');
      k.type = 'button'; k.textContent = w;
      k.style.cssText = 'min-width:56px;height:44px;border:0;border-radius:99px;font:600 14px/1 inherit;font-family:inherit;color:#eef2f8;background:rgba(255,255,255,.12);cursor:pointer';
      k.onclick = () => { put(v); b.remove(); if (v === 'yes') load(id); };
      b.appendChild(k);
    }
    document.body.appendChild(b);
  }

  /* One thing at a time on a phone: the question lay over the welcome card's
     buttons on the day of the Product Hunt launch. It waits while that card (hi.js,
     a few seconds after the page) or the share card is there. */
  function askWhenClear(id, n = 0) {
    const small = innerWidth < 820, up = document.getElementById('hi') || document.getElementById('ask');
    let due = /[?&]ref=producthunt\b/i.test(first) && n < 9;
    try { if (sessionStorage.getItem('pb_hi')) due = false; } catch (_) { /* private window: it waits the nine seconds */ }
    if (small && (up || due)) setTimeout(() => askWhenClear(id, n + 1), 1000); else ask(id);
  }

  function start(id) {
    if (!/^G-[A-Z0-9]{4,16}$/.test(id || '') || start.did || navigator.webdriver || navigator.globalPrivacyControl) return;
    start.did = true;
    if (/[?&]ga=ask\b/.test(location.search)) put('');
    const v = get(), go = () => (v === 'yes' ? load(id) : v === 'no' ? 0 : europe() ? askWhenClear(id) : load(id));
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 4000 }) : setTimeout(go, 1500));
    if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
  }
  window.PBGA = { start };
  if (me && me.dataset.id) start(me.dataset.id);
})();
