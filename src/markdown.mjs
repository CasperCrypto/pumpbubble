/* ==========================================================================
   pumpbubble.fun — our data pages as Markdown

   An assistant reading a page pays for every byte of it, and most of ours is
   style and navigation. Each page in pages.mjs and datapages.mjs is therefore
   also served as Markdown: at its address with `.md` on the end, to anybody
   whose Accept header asks for text/markdown, and through /mcp (mcp.mjs).

   It is made from the finished HTML, so there is one page to keep right and
   the two can never say different things. This reads OUR markup (layout() and
   table()) and nothing else: it is not a general converter.
   ========================================================================== */
import { ORIGIN } from './pages.mjs';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', rarr: '→', larr: '←', mdash: '—', ndash: '–' };
const plain = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, x, n) =>
  d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENT[n.toLowerCase()] ?? m);

/* One line of text. Tags go first and entities after, so an escaped `<b>` in a
   username stays text. A username is a stranger's: what would be Markdown in
   it is escaped, or a name could carry a link of its own into an answer. */
function line(html, cell = false) {
  const links = [], bold = [];
  let s = html.replace(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
    const t = line(text, cell);
    if (!t) return '';
    links.push(`[${t}](${plain(href).replace(/^\//, ORIGIN + '/').replace(/[()\s]/g, encodeURIComponent)})`);
    return `\u0001${links.length - 1}\u0001`;
  });
  s = s.replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi, (m, t) => { const x = line(t, cell); if (!x) return ''; bold.push(`**${x}**`); return `\u0002${bold.length - 1}\u0002`; });
  /* a small second line under a name */
  s = s.replace(/<small class="p"[\s\S]*?<\/small>/gi, '').replace(/<small\b[^>]*>([\s\S]*?)<\/small>/gi, ' ($1)').replace(/<br\s*\/?>/gi, ' ');
  s = plain(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  s = s.replace(/[\\`*_[\]<>|]/g, '\\$&').replace(/ \(\)/g, '');
  return s.replace(/\u0002(\d+)\u0002/g, (m, i) => bold[i]).replace(/\u0001(\d+)\u0001/g, (m, i) => links[i]);
}

function tableMd(html) {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r => [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => line(c[1], true) || ' '));
  if (!rows.length) return '';
  const w = rows[0].length, out = r => '| ' + r.join(' | ') + ' |';
  return [out(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(out)].join('\n');
}

const meta = (html, re) => plain((re.exec(html) || [])[1] || '').trim();

/* { title, desc, url, updated, text } of one of our pages */
export function pageMarkdown(html) {
  const title = meta(html, /<title>([\s\S]*?)<\/title>/i), desc = meta(html, /<meta name="description" content="([^"]*)"/i);
  const url = meta(html, /<link rel="canonical" href="([^"]*)"/i), updated = meta(html, /<time datetime="([^"]*)"/i);
  let b = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) || [, html])[1];
  b = b.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|svg|header|footer|nav)\b[\s\S]*?<\/\1>/gi, '').replace(/<a class="cta"[\s\S]*?<\/a>/gi, '');
  const out = [];
  /* the blocks in the order they stand */
  for (const m of b.matchAll(/<div(?: class="stat")?><b>([\s\S]*?)<\/b><span>([\s\S]*?)<\/span><\/div>|<table\b[\s\S]*?<\/table>|<h([1-4])\b[^>]*>([\s\S]*?)<\/h\3>|<p\b[^>]*>([\s\S]*?)<\/p>|<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const t = m[1] != null ? `- **${line(m[1])}** ${line(m[2])}` : /^<table/i.test(m[0]) ? tableMd(m[0])
      : m[3] ? '#'.repeat(+m[3]) + ' ' + line(m[4]) : m[6] != null ? '- ' + line(m[6]) : line(m[5]);
    if (t && t.trim()) out.push(t);
  }
  const text = out.join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n') + `\n\nSource: ${url || ORIGIN}${updated ? ` (updated ${updated})` : ''}. Free to quote with a link. Not financial advice.\n`;
  return { title, desc, url, updated, text };
}
