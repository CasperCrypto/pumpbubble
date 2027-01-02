/* What search engines and assistants are given: node scripts/seo.test.mjs

   Pinned: the sitemap Google reads is a file (nothing to run out of), asking
   for a page with HEAD answers as GET does, a page and its Markdown say the
   same, a stranger's name cannot become a link in an answer, and the MCP
   server speaks both eras of the protocol. */
import { readFileSync } from 'node:fs';
import { PAGES, sitemapFile, sitemapPeople, isSeoPath, llmsTxt, aiPage, privacyPage, kolsPage, setGa, gaTag } from '../src/pages.mjs';
import { pageMarkdown } from '../src/markdown.mjs';
import { mcpRoute, TOOLS, searchPages, movers, MODERN } from '../src/mcp.mjs';
import { handle } from '../src/api.mjs';
import { noteCoin, plainArt, coinOf, artSources, artKey, smallSaid } from '../src/smallart.mjs';
import { upstreamImg } from '../src/share.mjs';
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log(`  FAIL  ${n}${d ? '  — ' + d : ''}`); } };
const is = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const file = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/* ---- sitemaps and robots ---- */
is('public/sitemap.xml is up to date (node scripts/sitemap.mjs --write)', file('public/sitemap.xml'), sitemapFile());
ok('every page is in it', PAGES.every(p => sitemapFile().includes(`<loc>https://pumpbubble.fun${p.path}</loc>`)) && isSeoPath('/ai') && isSeoPath('/privacy'));
ok('people are in the other one', sitemapPeople({ insiders: [{ slug: 'a', day: '2026-01-02' }], kols: ['b'] }).includes('/insider/a</loc><lastmod>2026-01-02</lastmod>'));
ok('robots.txt names both', /^Sitemap: https:\/\/pumpbubble\.fun\/sitemap\.xml$/m.test(file('public/robots.txt')) && /^Sitemap: .*\/sitemap-people\.xml$/m.test(file('public/robots.txt')));

/* ---- HEAD is GET without the body ---- */
const ctx = { env: {}, kv: { get: async () => null, put: async () => {} }, waitUntil() {} };
const ask = (path, o = {}) => handle(new Request('https://pumpbubble.fun' + path, o), ctx);
for (const p of ['/ai', '/privacy', '/data', '/llms.txt', '/ai.md']) {
  const g = await ask(p), h = await ask(p, { method: 'HEAD' });
  ok('HEAD ' + p, g.status === 200 && h.status === 200 && (await h.text()) === '' && h.headers.get('content-type') === g.headers.get('content-type'), g.status + '/' + h.status);
}
const neg = await ask('/ai', { headers: { accept: 'text/markdown' } });
ok('Accept: text/markdown gets Markdown', /^text\/markdown/.test(neg.headers.get('content-type')) && (await neg.text()).startsWith('# '));
ok('a browser gets the page', /^text\/html/.test((await ask('/ai', { headers: { accept: 'text/html,*/*' } })).headers.get('content-type')));
ok('/mcp in a browser leads to the page about it', (r => r.status === 302 && r.headers.get('location').endsWith('/ai'))(await ask('/mcp', { headers: { accept: 'text/html' } })));
ok('no page, no Markdown', await ask('/nope.md') === null);

/* ---- Markdown ---- */
const evil = '<b>x</b>](https://evil.example) | [free';
const hostile = pageMarkdown(`<title>T &amp; U</title><link rel="canonical" href="https://pumpbubble.fun/x"><body><h1>H</h1><p>Hi <b>there</b></p><table><tr><th>Who</th><th>$</th></tr><tr><td><a href="/kol/x">${evil.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a></td><td>1</td></tr></table></body>`);
ok('a name cannot bring its own link', hostile.title === 'T & U' && !/[^\\]\]\(https:\/\/evil/.test(hostile.text) && hostile.text.includes('](https://pumpbubble.fun/kol/x)'), hostile.text);
ok('nor another column', hostile.text.split('\n').find(l => l.includes('evil')).replace(/\\\|/g, '').split('|').length === 4);
for (const [n, h] of [['ai', aiPage()], ['privacy', privacyPage()]]) { const m = pageMarkdown(h); ok(n + ' reads whole', m.text.length > 400 && !/<[a-z/]|undefined/i.test(m.text.replace(/\\</g, '')) && m.url.endsWith('/' + n), m.text); }
ok('llms.txt says how', ['/mcp', '.md'].every(x => llmsTxt({ now: Date.now() }).includes(x)));

/* ---- Google Analytics ---- */
ok('on a phone the cookie question waits for the welcome card', /small && \(up \|\| due\)/.test(readFileSync(new URL('../public/ga.js', import.meta.url), 'utf8')));
ok('no id, no tag', setGa('') === '' && gaTag() === '' && !aiPage().includes('ga.js'));
ok('an id, the tag', setGa('G-ABC123DEF4') === 'G-ABC123DEF4' && aiPage().includes('data-id="G-ABC123DEF4"'));
ok('nonsense is no id', setGa('"><script>') === '' && gaTag() === '');
const csp = file('public/_headers');
ok('the page policy lets it through and nothing wider', csp.includes('https://www.googletagmanager.com/gtag/js') && !/(script|connect)-src[^;]*(\shttps:[\s;]|\*;|\s\*)/.test(csp.replace(/https:\/\/\*\.(google-analytics|analytics\.google)\.com/g, '')));

/* ---- MCP ---- */
const src = { people: async () => ({ insiders: [{ slug: 'nancy-pelosi', name: 'Nancy Pelosi' }], kols: [{ slug: 'cupsey', name: 'cupsey' }] }),
  read: async id => (id === '/insiders' ? { title: 'T', text: 'text', url: 'https://pumpbubble.fun/insiders', updated: '2027-01-01' } : null),
  facts: async () => [{ path: '/insiders', text: 'X sold', as: '1 January' }],
  feed: async () => ({ ts: 1, tokens: [{ sym: 'A', solid: true, pc: { h24: 5 }, mcap: 1 }, { sym: 'B', solid: true, pc: { h24: 50 }, boost: 9 }, { sym: 'C', solid: false, pc: { h24: 900 } }, { sym: 'D', solid: true, pc: { h24: null } }] }) };
const rpc = async (method, params = {}, headers = {}, id = 1) => { const r = await mcpRoute(new Request('https://x/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...(id == null ? {} : { id }), method, params }) }), src); return { s: r.status, b: r.status === 202 ? null : await r.json() }; };
const V = 'io.modelcontextprotocol/protocolVersion', M = MODERN[0], mod = (method, params = {}, h = {}) => rpc(method, { ...params, _meta: { [V]: M } }, { 'mcp-protocol-version': M, 'mcp-method': method, ...(params.name ? { 'mcp-name': params.name } : {}), ...h });
let r = await rpc('initialize', { protocolVersion: '2025-06-18' });
ok('initialize, the version asked for', r.b.result.protocolVersion === '2025-06-18' && r.b.result.capabilities.tools && r.b.result.serverInfo.name === 'pumpbubble');
is('an unknown old version gets the newest old one', (await rpc('initialize', { protocolVersion: '1999-01-01' })).b.result.protocolVersion, '2025-11-25');
is('a notification', (await rpc('notifications/initialized', {}, {}, null)).s, 202);
is('tools', (await rpc('tools/list')).b.result.tools.map(t => t.name), ['search', 'fetch', 'todays_numbers', 'market_movers']);
ok('each is read only and described', TOOLS.every(t => t.annotations.readOnlyHint && t.outputSchema && t.description));
r = await rpc('tools/call', { name: 'search', arguments: { query: 'pelosi' } });
ok('search: both shapes, the same', r.b.result.structuredContent.results[0].id === '/insider/nancy-pelosi' && r.b.result.content[0].text === JSON.stringify(r.b.result.structuredContent));
r = await rpc('tools/call', { name: 'fetch', arguments: { id: 'https://pumpbubble.fun/insiders.md?x' } });
ok('fetch takes a whole address', r.b.result.structuredContent.text === 'text');
ok('no such page is said to the model', (await rpc('tools/call', { name: 'fetch', arguments: { id: '/zzz' } })).b.result.isError === true);
is('unknown tool', (await rpc('tools/call', { name: 'rm' })).b.error.code, -32602);
r = await mod('server/discover');
ok('2026-07-28: discover', r.b.result.resultType === 'complete' && r.b.result.supportedVersions.includes(M) && r.b.result.ttlMs > 0);
ok('2026-07-28: a call', (await mod('tools/call', { name: 'todays_numbers', arguments: {} })).b.result.structuredContent.numbers[0].url === 'https://pumpbubble.fun/insiders');
r = await mod('tools/list', {}, { 'mcp-method': 'tools/call' }); is('headers must match the body', [r.s, r.b.error.code], [400, -32020]);
r = await rpc('tools/list', { _meta: { [V]: '2099-01-01' } }); is('a version from the future', [r.s, r.b.error.code], [400, -32022]);
r = await mod('nope'); is('unknown method', [r.s, r.b.error.code], [404, -32601]);
is('not JSON', (await mcpRoute(new Request('https://x/mcp', { method: 'POST', body: '{' }), src)).status, 400);
is('GET says what it is', (await mcpRoute(new Request('https://x/mcp'), src)).status, 405);
is('movers: measured and backed only, a boost moves nothing', movers((await src.feed()).tokens, {}).map(t => t.symbol), ['B', 'A']);
for (const [q, id] of [['bitcoin etf flows', '/bitcoin-etf-flows'], ['fed rate odds', '/fed-odds'], ['why did nvidia fall', '/why/nvidia'], ['hormuz oil tankers', '/oil-tankers'], ['cupsey', '/kol/cupsey'], ['What did Nancy Pelosi buy', '/insider/nancy-pelosi'], ['h100 price', '/gpu-prices'], ['hedge funds gold', '/fund-bets'], ['congress trades', '/insiders']])
  is('search: ' + q, (searchPages(q, await src.people())[0] || {}).id, id);
is('search: nothing', searchPages('the of'), []);

/* ---- small pictures ---- */
const mint = 'So11111111111111111111111111111111111111112', raw = 'https://ipfs.io/ipfs/Qmabc', u = noteCoin(raw, mint);
ok('the coin rides behind a #', plainArt(u) === raw && coinOf(u) === mint && new URL(u).pathname === '/ipfs/Qmabc' && noteCoin(raw, '0xabc') === raw && noteCoin('', mint) === '');
ok('small first, then the original and its gateways', artSources(u)[0].href.startsWith('https://images.pump.fun/coin-image/' + mint) && artSources(u)[1].href === raw && artSources(u).length === 4 && artSources(raw).length === 3);
ok('one key for both', artKey(u) === artSources(u)[0].href && artKey(raw) === raw);
smallSaid(404, 1); smallSaid(403, 1); smallSaid(403, 1); smallSaid(429, 1); ok('three refusals: still asked', artSources(u, 2)[0].small);
smallSaid(0, 1); ok('four: left alone ten minutes', !artSources(u, 2)[0].small && artSources(u, 700_000)[0].small);
ok('a card gets the address whole', upstreamImg({ img: '/api/img?u=' + encodeURIComponent(u) + '&s=x' }) === u);

console.log(`seo: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
