/* pumpbubble.fun — the page in another language (2026-12-07: Simplified Chinese).

   Loaded only when the visitor's language is not English (the loader in each
   page's <head> decides: ?lang=, then the saved choice, then the browser), so
   an English visit costs nothing.

   How it works, and why this way: the page is one file whose text is written
   by hundreds of templates, many of them re-rendered every 15 seconds. Threading
   a t() call through every one would touch most of the file. Instead every text
   node (and placeholder, title, aria-label) is looked up as it appears:

   1. the exact string, trimmed — every label, button, header and note;
   2. else the string with its numbers taken out ("{n}") — "in 9h 48m",
      "First pass: 0 of 1,200 accounts read", "3m ago" — and the numbers put
      back in order, untouched. A figure is never rewritten, only the words
      around it.

   A MutationObserver translates what the page draws later. A string that is not
   in the dictionary stays English rather than being guessed at. Token names,
   tickers and handles are data, not interface: the elements that carry them
   are skipped (SKIP), so a token called "Trending" keeps its name. */
(function () {
  'use strict';
  var L = window.PB_LANG;
  var D = window.PB_DICT && window.PB_DICT[L];
  if (!D) { document.documentElement.classList.remove('i18n-wait'); return; }

  var SKIP = 'script,style,textarea,input,select,code,pre,[translate="no"],.notr,.nm,.tk b,.tk small,#cName,.slot>b,.tpn .sb';
  /* the rail's own placeholders sit where a token's name would: translate those, never a name */
  var FORCE = { 'YOUR TOKEN HERE': 1, 'YOUR AD HERE': 1, 'SLOT OPEN': 1, 'Your ad here': 1, 'Slot open': 1, 'more from trading': 1, 'more from callouts': 1, 'paid KOL': 1 };
  /* sentences that carry a token's name ($SYM): a pattern, the name kept as it is */
  var RX = (window.PB_RX && window.PB_RX[L]) || [];
  /* a number as the page prints it: signed, dollar, thousands, decimals, and the
     unit that rides on it ($1.2M, -3.5%, 0.14×, 9h, 3m, 1.9y, 1,200, #4) */
  var NUM = /[#$€+\-−]*\d(?:[\d,]*\d)?(?:\.\d+)?(?:[KMBT]\b|%|×|x\b|h\b|m\b|s\b|d\b|y\b|w\b)?/g;

  function tr(s) {
    if (!s) return null;
    var t = s.replace(/\s+/g, ' ').trim();
    if (!t || !/[A-Za-z]/.test(t)) return null;
    var r = D[t];
    if (r == null) {
      var nums = [];
      var k = t.replace(NUM, function (m) { nums.push(m); return '{n}'; });
      if (nums.length && D[k] != null) {
        var i = 0;
        r = D[k].replace(/\{n\}/g, function () { return nums[i++] || ''; });
      }
    }
    if (r == null) {
      for (var j = 0; j < RX.length; j++) { var m = t.match(RX[j][0]); if (m) { r = t.replace(RX[j][0], RX[j][1]); break; } }
    }
    if (r == null) return null;
    var lead = /^\s/.test(s) ? ' ' : '', trail = /\s$/.test(s) ? ' ' : '';
    return lead + r + trail;
  }
  window.PB_T = function (s) { var r = tr(s); return r == null ? s : r.trim(); };

  function skip(el) { return !el || (el.closest && el.closest(SKIP)); }
  function doText(n) {
    if (skip(n.parentElement) && !FORCE[(n.nodeValue || '').trim()]) return;
    var r = tr(n.nodeValue);
    if (r != null && r !== n.nodeValue) n.nodeValue = r;
  }
  var ATTRS = ['placeholder', 'title', 'aria-label'];
  function doAttrs(el) {
    if (el.closest && el.closest('[translate="no"],.notr')) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i]);
      if (v) { var r = tr(v); if (r != null && r !== v) el.setAttribute(ATTRS[i], r.trim()); }
    }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || skip(root)) return;
    doAttrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) doText(n);
      else if (n.hasAttribute && (n.hasAttribute('placeholder') || n.hasAttribute('title') || n.hasAttribute('aria-label'))) doAttrs(n);
    }
  }

  function start() {
    var t = tr(document.title); if (t) document.title = t.trim();
    walk(document.body);
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    document.documentElement.classList.remove('i18n-wait');
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
