/* public/sitemap.xml from the list of pages. Run it after adding a page:
     node scripts/sitemap.mjs --write
   scripts/seo.test.mjs fails while the file is behind the list. */
import { readFileSync, writeFileSync } from 'node:fs';
import { sitemapFile } from '../src/pages.mjs';
const F = new URL('../public/sitemap.xml', import.meta.url), want = sitemapFile();
let have = ''; try { have = readFileSync(F, 'utf8'); } catch { /* the first time */ }
if (process.argv.includes('--write')) { writeFileSync(F, want); console.log(`public/sitemap.xml: ${want.split('<url>').length - 1} pages`); }
else console.log(have === want ? 'up to date' : 'behind: run with --write');
