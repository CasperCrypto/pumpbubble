/* ==========================================================================
   pumpbubble.fun — words we do not print on a picture with our name on it

   The map shows whatever trades: hiding a coin over its name would be the
   screener choosing what is real. A share card and the X account are different.
   They are ours, they carry our logo, and anybody can name a coin anything — on
   2026-12-22 a "Top movers" card was drawn with a racial slur on it, because
   the new design prints a coin's full name and that was the coin's full name.

   So: a slur in the name, and the name is left off. A slur in the ticker, and
   the coin is not on a card at all. Slurs and Nazi references only; rude,
   silly and tasteless names are what a memecoin is.
   ========================================================================== */

/* inside any word: nothing innocent contains these */
const ANYWHERE = /n[i1!|]+g{2,}(?!ard|le|ly)|f[a@4]gg?[o0]t|h[i1]tl[e3]r|h[o0]l[o0]c[a@4]ust|w[e3]tb[a@4]ck/;
/* only as a word of their own: "raccoon", "spicy" and "Nazareth" are fine,
   and a Maine Coon is a cat */
const WORD = /(^|[^a-z])(k[i1]kes?|ch[i1]nks?|sp[i1]cs?|g[o0][o0]ks?|(?<!maine )c[o0][o0]ns?|f[a@4]gs?|n[i1]g|p[a@4]kis?|tr[a@4]nn(y|ies)|n[a@4]z[i1]s?|kkk|r[a@4]pe[sd]?|r[a@4]p[i1]sts?)(?=$|[^a-z])/;

export function offensive(s) {
  const t = String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, '').toLowerCase();
  if (!t) return false;
  /* "n.i.g" and "n i g" are the word too: single letters are joined back up */
  const joined = t.replace(/\b([a-z0-9@!|])[\s._*-]+(?=[a-z0-9@!|]\b)/g, '$1');
  return [t, joined].some(x => ANYWHERE.test(x) || WORD.test(x));
}

export const decentName = s => (offensive(s) ? '' : String(s == null ? '' : s));
