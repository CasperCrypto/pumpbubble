/* ==========================================================================
   pumpbubble.fun — the console's message editor

   One place to write to the people on the DM list or to the groups the bot is
   in: words formatted where they are typed, a picture / GIF / video, coloured
   link buttons, and beside it the message as Telegram will show it. Asked for
   as "a good editor in console so I can make a message with graphic, links,
   good text edits".

   This file is the page's part: styles, markup and script, put into the
   console by src/admin.mjs. What may be sent, and the sending, is
   src/announce.mjs — nothing here is trusted by it.

   The script is String.raw so a backslash means a backslash; it may hold no
   backtick and no dollar-brace. It shares the console's own helpers ($, esc,
   api, busy, say, oStore, GR, titleOf, segLabel, ago) and gives back `cmp`.

   How the editor works, for whoever changes it:
   - the box is contenteditable with white-space:normal, so a new line is always
     a <br>; `toHtml` reads the box into Telegram's HTML and `toNodes` builds
     the box from it, or from whatever was pasted, keeping only Telegram's tags;
   - undo is ours (`snap`), because the browser's forgets every change made by
     code, which is each quote, spoiler and link;
   - a word typed after a link or a code would land inside it, so an invisible
     character follows one, and never leaves the page.
   ========================================================================== */

import { TIERS, AD_TIERS } from './boosts.mjs';
import { CROWN_TAPS, CROWN_PEOPLE, MIN_MEMBERS } from './taps.mjs';
import { TEXT_MAX, CAPTION_MAX, BTN_MAX, FOOT } from './announce.mjs';
import { CAP_URL, CAP_TEXT, CAP_ON } from './captcha.mjs';

const BOT = 'https://t.me/pumpbubblebot', SITE = 'https://pumpbubble.fun';
const b = (text, url, style) => [{ text, url, ...(style ? { style } : {}) }];

/* Ready messages. {sym} and {address} are each group's own coin. The prices are
   the shop's, so a change there is a change here. `pic` is a file of ours in
   public/ that comes with the message. New Year's goes once January is over:
   its entry, NEWS and public/news-2027.jpg. */
const view = (q, t) => `<a href="${SITE}/?source=${q}">${t}</a>`;
const NEWS = `<b>New on pumpbubble</b>
📈 ${view('charts', 'Charts')} with the news of each big day
🏦 ${view('cot', 'Big funds')}: bullish or bearish?
🐋 ${view('best-traders', 'Top perp traders')}: long or short?
🕵️ ${view('insiders', 'Insiders')}: what Congress and CEOs trade
💸 ${view('kols', 'Paid KOLs')}: did their followers profit?
🛢 ${view('energy', 'Oil routes')}, ${view('bigtech', 'Big Tech')}, ${view('startups', 'startups')}`;
export const READY = [
  { name: '🎉 New Year', pic: '/news-2027.jpg',
    people: { html: `🎉 <b>Happy New Year!</b>\nHealth, luck and a green 2027 to you.\n\n${NEWS}\n\n<b>And all the rest</b>\nMaps of memecoins, crypto and stocks, trending, Fed odds, liquidations, ETF flows, swap, token launch, Tap wars and a free buy bot.`,
      buttons: [b('🫧 Open the map', SITE, 'success'), [...b('👆 Tap wars', SITE + '/?source=taps'), ...b('➕ Bot for my group', BOT + '?startgroup=setup')]] },
    groups: { html: `🎉 <b>Happy New Year!</b>\nHealth, luck and a green 2027 to you all.\n\n${NEWS}\n\n<b>And all the rest</b>\nMaps of memecoins, crypto and stocks, trending, Fed odds, liquidations, ETF flows, swap, token launch and Tap wars.`,
      buttons: [b('🫧 Open the map', SITE, 'success'), [...b('👆 Tap for {sym}', SITE + '/?source=taps&pin={address}'), ...b('⚡ Boost {sym}', BOT + '?start=boost_{address}')]] } },
  { name: 'Tap wars',
    people: { html: '👆 <b>Tap wars has a new round every day</b>\n\nPick a coin and tap. The one with the most taps by 18:00 UTC gets a free ad slot on the map for a day.\n\nOnly coins whose group runs this bot can win. You get a level, a streak for every round you play, and a lucky tap worth ten now and then.', buttons: [b('👆 Play, it is free', SITE + '/?source=taps', 'success')] },
    groups: { html: `👆 <b>Tap for {sym}</b>\n\nTap wars has a new round every day and tapping is free. The coin with the most taps by 18:00 UTC gets a free ad slot on the map for a day.\n\nTo win it takes ${CROWN_TAPS} taps from ${CROWN_PEOPLE} people, in a group of ${MIN_MEMBERS} members or more.`, buttons: [b('👆 Tap for {sym}', SITE + '/?source=taps&pin={address}', 'success')] } },
  { name: 'Boost',
    people: { html: `⚡ <b>Make your coin gold on the map</b>\n\nA boost turns its bubble gold and bigger for ${TIERS.spark.hours} hours, from $${TIERS.spark.usd}, and every tap for it in Tap wars counts double while it lasts.`, buttons: [b('⚡ Boost a coin', BOT + '?start=boost', 'primary')] },
    groups: { html: `⚡ <b>Make {sym} gold on the map</b>\n\nA boost turns its bubble gold and bigger for ${TIERS.spark.hours} hours, from $${TIERS.spark.usd}. While it lasts, every tap for {sym} in Tap wars counts double.`, buttons: [b('⚡ Make {sym} gold', BOT + '?start=boost_{address}', 'primary')] } },
  { name: 'Map ad',
    people: { html: `📣 <b>Your coin at the top of the map</b>\n\nA map ad shows it to every visitor of pumpbubble.fun for ${AD_TIERS.rail.hours} hours. $${AD_TIERS.rail.usd}, paid in SOL, set up inside the bot.`, buttons: [b('📣 Get a map ad', BOT + '?start=ads', 'primary')] },
    groups: { html: `📣 <b>Put {sym} at the top of the map</b>\n\nA map ad shows it to every visitor of pumpbubble.fun for ${AD_TIERS.rail.hours} hours. $${AD_TIERS.rail.usd}, paid in SOL, set up inside the bot.`, buttons: [b('📣 Get a map ad', BOT + '?start=ads', 'primary')] } },
  { name: '🛡 Captcha', pick: 'nocap',
    groups: { html: CAP_TEXT, buttons: [b(CAP_ON.text, CAP_URL, 'success')] } },
  { name: 'Finish setup', pick: 'none',
    groups: { html: '🫧 <b>One step left</b>\n\nThis bot is in your group but it is not watching a coin yet. An admin can paste your coin’s contract address here, and every buy will post in this chat. It is free.', buttons: [b('See what it does', SITE + '/bot', 'primary')] } },
];
const LINKS = [
  ['Own link', '', ''], ['Open the map', '🫧 Open the map', SITE], ['Tap wars', '👆 Tap wars', SITE + '/?source=taps'], ['Buy wars ranking', '⚔️ Full ranking', SITE + '/wars'],
  ['Boost', '⚡ Boost a coin', BOT + '?start=boost'], ['Map ad', '📣 Get a map ad', BOT + '?start=ads'],
  ['Tap for their coin (groups)', '👆 Tap for {sym}', SITE + '/?source=taps&pin={address}'], ['Boost their coin (groups)', '⚡ Make {sym} gold', BOT + '?start=boost_{address}'],
  ['Turn on the captcha (groups)', CAP_ON.text, CAP_URL], ['Add the bot to a group', '➕ Add to your group', BOT + '?startgroup=setup'], ['Our Telegram', '💬 Join us', 'https://t.me/pumpbubble'], ['Our X', '𝕏 Follow us', 'https://x.com/pumpbubblefun'],
];
/* pictures the site already draws, as they are right now */
const LIVE = [['Trending now', 'kind=bubbles&source=trending&tf=h24'], ['Top movers', 'kind=board&source=pumpfun&tf=h24'], ['Buy wars', 'kind=wars'], ['Top traders this week', 'kind=table&source=traders-weekly&tf=d7'], ['Paid KOLs', 'kind=table&source=kols-all&tf=h24']];
const EMOJI = '👆 ⚡ 📣 🔥 🚀 👑 🎁 ✅ 👀 💰 📈 📉 🟢 🔴 🟡 🫧 ⚔️ 🐋 🐳 🦈 💎 🏆 🥇 🎯 🎉 🎟 ⏰ 🔔 🔒 🛡 🤖 🧠 💬 ❤️ 👇 👉 ➕ ❗ ⭐ 🌍'.split(' ');

const svg = d => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TOOLS = [
  ['b', 'Bold', '<b>B</b>'], ['i', 'Italic', '<i style="font-family:Georgia,serif">I</i>'], ['u', 'Underline', '<u>U</u>'], ['s', 'Strikethrough', '<s>S</s>'], 0,
  ['link', 'Link', svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>')],
  ['blockquote', 'Quote', svg('<path d="M4 5v14M9 8h11M9 12h11M9 16h7"/>')], ['code', 'Code: one tap copies it', svg('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>')],
  ['tg-spoiler', 'Hidden until tapped', svg('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6.6 6.6A17 17 0 0 0 2.5 12S6 19 12 19a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>')], 0,
  ['emoji', 'Emoji', svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 9.5h.01M15 9.5h.01"/>')],
  ['plain', 'Remove formatting', svg('<path d="M6 5h12M12 5l-2 14M4 21 20 9"/>')], ['undo', 'Undo', svg('<path d="M8 5 4 9l4 4"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>')], ['redo', 'Redo', svg('<path d="m16 5 4 4-4 4"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>')],
];

export const COMPOSER_CSS = `
.cmp .lbl{font-size:12px;color:var(--dim);margin:14px 0 6px}
.cmp .to{display:flex;gap:6px;margin-bottom:10px}
.cmp .to button{flex:1;padding:11px}
.cmp button[aria-pressed=true],.cmp .to button[aria-selected=true]{background:#1f6f4a;border-color:#1f6f4a}
.cmp .chips{display:flex;gap:6px;flex-wrap:wrap}
.cmp .chips button,.cmp .chips select{padding:7px 11px;font-weight:600}
.cmp .gl{max-height:230px;overflow:auto;border:1px solid var(--line);border-radius:10px;margin-top:8px}
.cmp .gl label{display:flex;gap:9px;align-items:center;padding:8px 11px;border-bottom:1px solid rgba(255,255,255,.04);cursor:pointer}
.cmp .gl label.no{opacity:.45;cursor:default}
.cmp .gl span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cmp input[type=checkbox]{width:17px;height:17px;margin:0;accent-color:#25c464;flex:none}
.cmp .cols{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
@media(min-width:900px){.cmp .cols{grid-template-columns:minmax(0,1fr) 380px}.cmp .side{position:sticky;top:64px;align-self:start}}
.cmp .drop{display:flex;gap:10px;align-items:center;flex-wrap:wrap;border:1px dashed #33415a;border-radius:12px;padding:12px}
.cmp .drop.over{border-color:#25c464;background:rgba(37,196,100,.07)}
.cmp .drop img,.cmp .drop video{width:74px;height:56px;object-fit:cover;border-radius:8px;background:#0d1117;display:block}
.cmp .tools{display:flex;gap:4px;flex-wrap:wrap;border:1px solid var(--line);border-bottom:0;border-radius:12px 12px 0 0;padding:6px;background:#141b26}
.cmp .tools button{width:36px;height:36px;padding:0;border-color:transparent;background:none;display:grid;place-items:center;font-size:15px;font-weight:400}
.cmp .tools button:hover{background:#202b3b}
.cmp .tools em{width:1px;background:var(--line);margin:6px 2px}
.cmp .bar{border:1px solid var(--line);border-bottom:0;padding:8px;background:#101722;display:flex;gap:6px;flex-wrap:wrap}
.cmp .bar .em{border:0;background:none;padding:4px;font-size:20px;line-height:1.2}
.cmp .ed{min-height:190px;max-height:460px;overflow:auto;border:1px solid var(--line);border-radius:0 0 12px 12px;padding:13px;background:#0d1117;font-size:16px;font-weight:400;line-height:1.45;outline:none;overflow-wrap:anywhere;white-space:normal}
.cmp .ed:focus{border-color:#2f7a50}
.cmp .ed.empty::before{content:attr(data-ph);color:#5d6b7d;pointer-events:none;position:absolute}
.cmp .ed a,.tgm a{color:#6ab3f3;text-decoration:none}
.cmp .ed code,.tgm code,.cmp .ed pre,.tgm pre{background:rgba(106,179,243,.12);border:0;border-radius:4px;padding:1px 4px;font:.93em ui-monospace,Menlo,Consolas,monospace;color:#9fd0ff}
.cmp .ed blockquote,.tgm blockquote{margin:3px 0;padding:4px 10px;border-left:3px solid #6ab3f3;background:rgba(106,179,243,.1);border-radius:5px}
.cmp .ed tg-spoiler{background:repeating-linear-gradient(45deg,#33415a 0 3px,#253043 3px 6px);border-radius:3px}
.cmp .cnt{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:var(--dim);margin-top:6px}
.cmp .cnt b.bad{color:#ff9aa4}
.cmp .bt{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) auto auto;gap:6px;margin-bottom:6px;align-items:center}
.cmp .bt select{padding:9px 6px}
.cmp .bt .beside{grid-column:1/-1;font-size:12px;color:var(--dim);display:flex;gap:7px;align-items:center;margin-bottom:4px}
.cmp .opts{display:flex;gap:8px 18px;flex-wrap:wrap}
.cmp .opts label{display:flex;gap:8px;align-items:center}
@media(max-width:600px){.cmp .bt{grid-template-columns:minmax(0,1fr) auto auto}.cmp .bt [data-k=text]{grid-column:1/-1}.cmp input:not([type=checkbox]),.cmp select{font-size:16px}.cmp .tools button{width:40px;height:40px}}
.tg{background:#0e1621 radial-gradient(circle at 30% 10%,#16263a,#0e1621 70%);border:1px solid var(--line);border-radius:14px;padding:14px;min-height:150px}
.tgm{background:#182533;border-radius:14px 14px 14px 4px;overflow:hidden;font-size:15px;font-weight:400;line-height:1.4;color:#f5f7fa;max-width:350px}
.tgm .pic{display:block;width:100%;max-height:330px;object-fit:cover;background:#0b121b}
.tgm .tx{padding:8px 11px 4px;white-space:pre-wrap;overflow-wrap:anywhere}
.tgm tg-spoiler{background:#55657a;color:transparent;border-radius:3px;cursor:pointer}
.tgm tg-spoiler.on{background:none;color:inherit}
.tgm .tm{text-align:right;font-size:11px;color:#6d7f92;padding:0 10px 7px}
.tgk{max-width:350px;margin-top:5px;display:grid;gap:5px}
.tgk div{display:flex;gap:5px}
.tgk span{flex:1;min-width:0;text-align:center;padding:9px 8px;border-radius:9px;background:#22303f;color:#fff;font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tgk .primary{background:#2f7fd1}.tgk .success{background:#2e9e5b}.tgk .danger{background:#c9414d}
.cmp .hist{border-top:1px solid var(--line);padding:10px 0}
.cmp .hist .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cmp progress{width:100%;height:7px;accent-color:#25c464}
`;

export const COMPOSER_HTML = `
  <div class="card cmp" data-tab="dm" id="cmp">
    <h2>Write a message</h2>
    <div class="to" role="tablist"><button type="button" data-to="groups" role="tab">To groups</button><button type="button" data-to="people" role="tab">To the DM list</button></div>
    <div id="cGroups">
      <div class="chips"><button type="button" data-set="run"></button><button type="button" data-set="none"></button><button type="button" data-set="nocap"></button><button type="button" id="cListBtn" aria-expanded="false">Choose groups</button></div>
      <div id="cList" hidden><input id="cFind" placeholder="find a group or a coin" autocomplete="off" style="width:100%;margin-top:8px"><div class="gl" id="cRows"></div></div>
      <div class="dim" id="cGsum" style="margin-top:8px">reading the groups…</div>
    </div>
    <div id="cPeople" hidden>
      <div class="row" style="margin-top:0"><select id="dmSeg" style="flex:1;min-width:220px"></select><b id="dmSegN" class="up"></b></div>
      <div class="dim" id="dmCount" style="margin-top:6px">—</div>
    </div>

    <div class="cols">
      <div>
        <div class="lbl">Start from a ready message, or write your own</div>
        <div class="chips" id="cReady"></div>

        <div class="lbl">Picture, GIF or video</div>
        <div class="drop" id="cDrop">
          <span id="cPic"></span>
          <button type="button" id="cFileBtn">Choose a file</button>
          <select id="cLive" aria-label="A picture from the site"><option value="">or a live picture from the site…</option>${LIVE.map(([n, q]) => `<option value="${q.replace(/&/g, '&amp;')}">${n}</option>`).join('')}</select>
          <button type="button" id="cPicX" hidden>Remove</button>
          <input type="file" id="cFile" accept="image/*,video/mp4" hidden>
        </div>

        <div class="lbl">Text</div>
        <div class="tools" role="toolbar" aria-label="Formatting">${TOOLS.map(t => t ? `<button type="button" data-cmd="${t[0]}" title="${t[1]}" aria-label="${t[1]}">${t[2]}</button>` : '<em></em>').join('')}</div>
        <div class="bar" id="cLinkBar" hidden><input id="cLinkUrl" placeholder="https://…" inputmode="url" autocomplete="off" spellcheck="false" style="flex:1;min-width:160px"><button type="button" class="go" id="cLinkOk">Add link</button><button type="button" id="cLinkX">Cancel</button></div>
        <div class="bar" id="cEmoji" hidden>${EMOJI.map(e => `<button type="button" class="em" data-em="${e}">${e}</button>`).join('')}</div>
        <div class="ed empty" id="cEd" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message" data-ph="Write your message…"></div>
        <div class="cnt"><span id="cHint"></span><b id="cCount"></b></div>
        <div class="chips" id="cSyms" style="margin-top:4px"><button type="button" id="cSym" title="Each group sees its own coin">Insert their coin: {sym}</button></div>

        <div class="lbl">Buttons under the message</div>
        <div id="cBtns"></div>
        <select id="cAdd" aria-label="Add a button"><option value="">+ Add a button…</option>${LINKS.map((l, i) => `<option value="${i}">${l[0]}</option>`).join('')}</select>

        <div class="lbl">Options</div>
        <div class="opts">
          <label id="cPinL"><input type="checkbox" id="cPin"> Pin it, where the bot may</label>
          <label><input type="checkbox" id="cSilent"> Send without sound</label>
          <label id="cAboveL"><input type="checkbox" id="cAbove"> Text above the picture</label>
          <label id="cPrevL"><input type="checkbox" id="cPrev"> Show a preview of the first link</label>
        </div>
      </div>
      <div class="side">
        <div class="lbl" id="cAs">Preview</div>
        <div class="tg"><div class="tgm"><div id="cShowPic"></div><div class="tx" id="cShow"></div><div class="tm" id="cTime"></div></div><div class="tgk" id="cShowB"></div></div>
      </div>
    </div>

    <h3>1. Check it on yourself</h3>
    <div class="row" style="margin-top:0">
      <input id="dmTestId" placeholder="your Telegram @username or id" autocomplete="off" spellcheck="false" style="flex:1;min-width:200px">
      <button type="button" id="dmTest">Send it to me</button>
    </div>
    <div class="res" id="dmTestMsg" role="status"></div>
    <div class="dim" style="font-size:12px;margin-top:4px">Press Start on the bot once, or Telegram will not let it write to you. The bot answers <code>/id</code> with your id.</div>
    <h3>2. Send it</h3>
    <div class="row" style="margin-top:0"><button type="button" class="go" id="cSend" style="flex:1;min-width:220px;padding:13px">Send</button><button type="button" id="dmCancel" hidden>Stop</button></div>
    <div id="cJob" style="margin-top:8px"></div>
    <h3>Sent before</h3>
    <div id="cHist" class="dim">nothing yet</div>
  </div>
`;

const JS = String.raw`
const cmp=(()=>{
const ED=$('cEd'),READY=__READY__,LINKS=__LINKS__,TEXT_MAX=__TEXT__,CAP_MAX=__CAP__,BTN_MAX=__BTN__,FOOT=__FOOT__;
let TO='groups',SEL=new Set(),picked=false,MD=null,BT=[],SAVED=null,LASTPREV='',JOB=null,HIST=[];
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const hint=(t,bad)=>{$('cHint').textContent=t||'';$('cHint').style.color=bad?'#ff9aa4':''};

/* ------------------------------------------------ the box ⇄ Telegram's HTML */
const OK={B:'b',STRONG:'b',I:'i',EM:'i',U:'u',INS:'u',S:'s',STRIKE:'s',DEL:'s',CODE:'code',PRE:'pre',A:'a',BLOCKQUOTE:'blockquote','TG-SPOILER':'tg-spoiler'};
const BLOCK=/^(DIV|P|LI|UL|OL|H[1-6]|PRE|BLOCKQUOTE|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER)$/;
const fixUrl=s=>{let u=String(s||'').trim();
  if(/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u))u='https://t.me/'+u.slice(1);
  else if(/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]\S*)?$/i.test(u))u='https://'+u;
  return /^(https?:\/\/[^\s"'<>\\]+\.[^\s"'<>\\]{2,}|tg:\/\/[^\s"'<>\\]{3,})$/i.test(u)?u:''};
function toHtml(root){
  let out='',last='\n',nl=false;
  const put=(s,seen)=>{if(nl){nl=false;out+='\n';last='\n'}out+=s;last=seen};
  const walk=n=>{
    if(n.nodeType===3){const s=n.data.replace(/\u200b/g,'').replace(/[\u00a0\n]/g,' ');if(s)put(esc(s).replace(/&quot;/g,'"'),s[s.length-1]);return}
    if(n.nodeType!==1)return;
    if(n.tagName==='BR'){put('\n','\n');return}
    let t=OK[n.tagName]||'';const block=BLOCK.test(n.tagName),href=t==='a'?fixUrl(n.getAttribute('href')):'';
    if(t==='a'&&!href)t='';
    if(block){nl=false;if(last!=='\n'){out+='\n';last='\n'}}
    else if(nl&&t&&n.textContent){nl=false;out+='\n';last='\n'}
    if(t)out+=t==='a'?'<a href="'+esc(href)+'">':'<'+t+'>';
    n.childNodes.forEach(walk);
    if(t)out+='</'+t+'>';
    if(block)nl=last!=='\n';
  };
  root.childNodes.forEach(walk);
  return out.replace(/\n<\/blockquote>/g,'</blockquote>\n').replace(/<([a-z-]+)(?: [^<>]*)?><\/\1>/g,'').replace(/^\s+|\s+$/g,'');
}
/* our own HTML, or a paste from anywhere: only Telegram's tags come through */
function toNodes(html,paste){
  const doc=new DOMParser().parseFromString(paste?html:String(html).replace(/\n/g,'<br>'),'text/html'),f=document.createDocumentFragment();
  let line=true;
  const br=to=>{to.append(el('br'));line=true};
  const walk=(n,to)=>n.childNodes.forEach(c=>{
    if(c.nodeType===3){let s=c.data;if(paste)s=s.replace(/[ \t\r\n]+/g,' ');if(paste&&line)s=s.replace(/^ /,'');if(s){to.append(s);line=false}return}
    if(c.nodeType!==1||/^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|NOSCRIPT|TEMPLATE|SVG|BUTTON|INPUT)$/i.test(c.tagName))return;
    if(c.tagName==='BR')return br(to);
    const st=c.style||{},tags=[];let t=OK[c.tagName]||'';
    if(/^H[1-6]$/.test(c.tagName))t='b';
    if(t==='b'&&/^(normal|[1-5]00)$/.test(st.fontWeight))t='';
    if(t)tags.push(t);
    if(paste){if(/^(bold|[6-9]00)$/.test(st.fontWeight)&&t!=='b')tags.push('b');if(st.fontStyle==='italic'&&t!=='i')tags.push('i');
      if(/underline/.test(st.textDecoration)&&t!=='u'&&t!=='a')tags.push('u');if(/line-through/.test(st.textDecoration)&&t!=='s')tags.push('s')}
    const block=BLOCK.test(c.tagName),quote=t==='blockquote'||t==='pre';
    if(block&&!quote&&!line)br(to);
    let into=to;
    for(const g of tags){const e=el(g);if(g==='a'){const u=fixUrl(c.getAttribute('href'));if(!u)continue;e.setAttribute('href',u)}into.append(e);into=e}
    if(quote)line=true;
    if(c.tagName==='LI')into.append('• ');
    walk(c,into);
    if(quote)line=true;else if(block&&!line)br(to);
  });
  walk(doc.body,f);
  if(paste)while(f.lastChild&&f.lastChild.nodeName==='BR')f.lastChild.remove();
  return f;
}
const tidyBox=()=>{const L=ED.lastChild;if(L&&/^(BLOCKQUOTE|PRE)$/.test(L.nodeName))ED.append(el('br'));
  const none=!ED.textContent.replace(/\u200b/g,'').trim()&&!ED.querySelector('blockquote,pre')&&ED.querySelectorAll('br').length<2;
  if(none&&!ED.textContent&&ED.querySelector('br')&&ED.children.length===1)ED.replaceChildren();
  ED.classList.toggle('empty',none)};

/* ------------------------------------------------------------- caret, undo */
const inBox=n=>n&&(n===ED||ED.contains(n));
const range=()=>{const s=getSelection();return s.rangeCount&&inBox(s.getRangeAt(0).commonAncestorContainer)?s.getRangeAt(0):null};
const back=()=>{const had=document.activeElement===ED;ED.focus({preventScroll:true});let r=had?range():null;if(!r&&SAVED&&inBox(SAVED.commonAncestorContainer))r=SAVED;     // focus alone puts the caret at the start
  if(!r){r=document.createRange();r.selectNodeContents(ED);r.collapse(false)}
  const s=getSelection();s.removeAllRanges();s.addRange(r);return r};
const near=(n,tag)=>{for(;n&&n!==ED;n=n.parentNode)if(n.nodeName===tag.toUpperCase())return n;return null};
const steps=function*(n){for(const c of n.childNodes){if(c.nodeType===3||c.nodeName==='BR')yield c;else yield* steps(c)}};
const where=()=>{const r=range();if(!r)return null;const q=document.createRange();q.selectNodeContents(ED);q.setEnd(r.endContainer,r.endOffset);
  let n=0;for(const c of steps(q.cloneContents()))n+=c.nodeType===3?c.data.length:1;return n};
const goTo=n=>{const q=document.createRange();q.selectNodeContents(ED);q.collapse(false);
  for(const c of steps(ED)){const k=c.nodeType===3?c.data.length:1;if(n<=k&&c.nodeType===3){q.setStart(c,n);q.collapse(true);break}if(n<k){q.setStartBefore(c);q.collapse(true);break}n-=k}
  const s=getSelection();s.removeAllRanges();s.addRange(q)};
let UN=[{h:'',c:0}],UI=0,typing=0,BUSY=false;
function snap(quick){const h=ED.innerHTML;if(UN[UI]&&UN[UI].h===h)return;const now=Date.now(),s={h,c:where()};
  if(quick&&now-typing<700&&UI>0&&UI===UN.length-1)UN[UI]=s;else{UN=UN.slice(Math.max(0,UI-80),UI+1).concat([s]);UI=UN.length-1}
  typing=quick?(now-typing<700?typing:now):0;if(quick&&!typing)typing=now}
function hop(d){const s=UN[UI+d];if(!s)return;UI+=d;typing=0;ED.innerHTML=s.h;ED.focus({preventScroll:true});goTo(s.c==null?1e9:s.c);sync()}

/* ------------------------------------------------------------- the buttons of the toolbar */
const unwrap=e=>{const p=e.parentNode;if(!p)return;while(e.firstChild)p.insertBefore(e.firstChild,e);e.remove();p.normalize()};
const after=e=>{const z=document.createTextNode('\u200b');e.after(z);const r=document.createRange();r.setStart(z,1);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r)};
const pick=e=>{const r=document.createRange();r.selectNodeContents(e);const s=getSelection();s.removeAllRanges();s.addRange(r)};
const wall=n=>!n||/^(BR|BLOCKQUOTE|PRE)$/.test(n.nodeName);
function lines(r){                                     // the whole lines a selection touches
  const top=n=>{while(n.parentNode!==ED)n=n.parentNode;return n};
  let a=r.startContainer===ED?ED.childNodes[r.startOffset]||ED.lastChild:top(r.startContainer),z=r.endContainer===ED?ED.childNodes[r.collapsed?r.endOffset:Math.max(0,r.endOffset-1)]||ED.lastChild:top(r.endContainer);
  if(!a)return;
  while(!wall(a.previousSibling))a=a.previousSibling;
  while(z.nodeName!=='BR'&&!wall(z.nextSibling))z=z.nextSibling;
  r.setStartBefore(a);if(z.nodeName==='BR')r.setEndBefore(z);else r.setEndAfter(z);
}
function wrap(tag){
  const r=back(),in0=near(r.commonAncestorContainer,tag);
  if(in0){const kids=[...in0.childNodes],quote=tag==='blockquote',next=in0.nextSibling;if(quote&&next&&(next.nodeName!=='BR'||next.nextSibling))in0.append(el('br'));if(quote&&in0.previousSibling&&!wall(in0.previousSibling))in0.before(el('br'));
    unwrap(in0);if(kids[0]&&kids[0].parentNode){const q=document.createRange();q.setStartBefore(kids[0]);q.setEndAfter(kids[kids.length-1].parentNode?kids[kids.length-1]:kids[0]);const s=getSelection();s.removeAllRanges();s.addRange(q)}return}
  if(tag==='blockquote')lines(r);else if(r.collapsed)return hint('Select the words first, then press it.',true);
  const e=el(tag),f=r.extractContents();
  if(tag==='code'){const t=el('div');t.append(f);for(const c of [...steps(t)])e.append(c)}
  else{f.querySelectorAll(tag==='blockquote'?'blockquote,pre':tag).forEach(unwrap);e.append(f)}
  r.insertNode(e);
  [e.previousSibling,e.nextSibling].forEach(x=>{if(x&&x.nodeType===1&&x.nodeName!=='BR'&&!x.textContent)x.remove();else if(x&&x.nodeType===3&&!x.data)x.remove()});
  if(tag==='blockquote'){if(e.nextSibling&&e.nextSibling.nodeName==='BR'&&e.nextSibling.nextSibling)e.nextSibling.remove();if(!e.textContent)e.replaceChildren(el('br'));tidyBox();pick(e);if(!e.textContent){const q=document.createRange();q.setStart(e,0);q.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(q)}}
  else{if(!e.nextSibling||e.nextSibling.nodeName==='BR')e.after(document.createTextNode('\u200b'));pick(e)}
}
function insert(x){const r=back();r.deleteContents();const f=typeof x==='string'?document.createTextNode(x):x,end=f.nodeType===11?f.lastChild:f;if(!end)return;r.insertNode(f);
  const q=document.createRange();if(end.nodeType===3)q.setStart(end,end.data.length);else q.setStartAfter(end);q.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(q);
  if(end.nodeName==='BR'&&!end.nextSibling)ED.append(el('br'))}
const LB=on=>{$('cLinkBar').hidden=!on;if(on)$('cEmoji').hidden=true};
function link(){const r=back(),a=near(r.commonAncestorContainer,'a');LB(true);$('cLinkUrl').value=a?a.getAttribute('href'):'';$('cLinkOk').textContent=a?'Save link':'Add link';$('cLinkX').textContent=a?'Remove link':'Cancel';$('cLinkX').dataset.a=a?'1':'';$('cLinkUrl').focus()}
$('cLinkOk').onclick=()=>{const u=fixUrl($('cLinkUrl').value);if(!u)return hint('That is not a full link. It should look like https://pumpbubble.fun',true);
  const r=back(),a=near(r.commonAncestorContainer,'a');
  if(a)a.setAttribute('href',u);
  else if(r.collapsed){const e=el('a','',u.replace(/^https?:\/\//,''));e.setAttribute('href',u);r.insertNode(e);after(e)}
  else{exec('createLink',false,u);const e=near(getSelection().focusNode,'a');if(e&&(!e.nextSibling||e.nextSibling.nodeName==='BR'))after(e)}
  LB(false);hint('');done()};
$('cLinkX').onclick=()=>{if($('cLinkX').dataset.a){const a=near(back().commonAncestorContainer,'a');if(a)unwrap(a);done()}LB(false)};
$('cLinkUrl').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('cLinkOk').click()}if(e.key==='Escape'){LB(false);back()}};
const done=()=>{tidyBox();snap();sync();marks()};
/* the browser reports its own commands as typing, which would join them to the words before */
const exec=(...a)=>{BUSY=true;try{document.execCommand(...a)}finally{BUSY=false}};
function cmd(c){
  hint('');
  if(c==='undo')return hop(-1);if(c==='redo')return hop(1);
  if(c==='link')return link();
  if(c==='emoji'){$('cEmoji').hidden=!$('cEmoji').hidden;LB(false);return}
  if(c==='plain'){const r=back();if(r.collapsed){r.selectNodeContents(ED)}exec('removeFormat');exec('unlink');
    const q=range();if(q)ED.querySelectorAll('code,tg-spoiler,blockquote,pre').forEach(e=>{if(q.intersectsNode(e)){if(/^(BLOCKQUOTE|PRE)$/.test(e.nodeName)&&e.nextSibling&&e.nextSibling.nodeName!=='BR')e.append(el('br'));unwrap(e)}});return done()}
  const x={b:'bold',i:'italic',u:'underline',s:'strikeThrough'}[c];
  if(x){back();exec('styleWithCSS',false,false);exec(x)}else wrap(c);
  done();
}
const tools=document.querySelector('.cmp .tools');
tools.onpointerdown=e=>{if(e.target.closest('button'))e.preventDefault()};tools.onmousedown=tools.onpointerdown;
tools.onclick=e=>{const x=e.target.closest('[data-cmd]');if(x)cmd(x.dataset.cmd)};
$('cEmoji').onpointerdown=$('cEmoji').onmousedown=e=>e.preventDefault();
$('cEmoji').onclick=e=>{const x=e.target.closest('[data-em]');if(x){insert(x.dataset.em);done()}};
$('cSym').onclick=()=>{insert('{sym}');done()};
/* which buttons are on where the caret is */
function marks(){const r=range();if(!r)return;const n=r.commonAncestorContainer,q={b:'bold',i:'italic',u:'underline',s:'strikeThrough'};
  tools.querySelectorAll('[data-cmd]').forEach(x=>{const c=x.dataset.cmd;if(/^(emoji|plain|undo|redo)$/.test(c)){if(c==='undo')x.disabled=UI<1;if(c==='redo')x.disabled=UI>=UN.length-1;return}
    let on=false;try{on=q[c]?document.queryCommandState(q[c]):!!near(n,c==='link'?'a':c)}catch(_){}x.setAttribute('aria-pressed',on)})}
document.addEventListener('selectionchange',()=>{const r=range();if(r){SAVED=r.cloneRange();marks()}});
ED.addEventListener('beforeinput',e=>{
  if(e.inputType==='insertParagraph'){e.preventDefault();
    const r=range(),q=r&&near(r.commonAncestorContainer,'blockquote');
    /* Enter on the empty last line of a quote leaves the quote */
    if(q&&r.collapsed){const t=document.createRange();t.setStart(r.startContainer,r.startOffset);t.setEnd(q,q.childNodes.length);let prev=r.startContainer===q?q.childNodes[r.startOffset-1]:r.startContainer.nodeType===3&&r.startOffset===0?r.startContainer.previousSibling:null;
      if(!t.toString().replace(/\u200b/g,'')&&prev&&prev.nodeName==='BR'){while(q.lastChild&&(q.lastChild.nodeName==='BR'||(q.lastChild.nodeType===3&&!q.lastChild.data)))q.lastChild.remove();const z=document.createTextNode('\u200b');q.after(z);const g=document.createRange();g.setStart(z,1);g.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(g);return done()}}
    document.execCommand('insertLineBreak')}
  if(e.inputType==='historyUndo'){e.preventDefault();hop(-1)}
  if(e.inputType==='historyRedo'){e.preventDefault();hop(1)}
});
ED.addEventListener('keydown',e=>{const k=e.key.toLowerCase();if(!(e.ctrlKey||e.metaKey))return;
  if(k==='z'){e.preventDefault();hop(e.shiftKey?1:-1)}else if(k==='y'){e.preventDefault();hop(1)}else if(k==='k'){e.preventDefault();link()}
  else if(k==='enter'){e.preventDefault()}});
ED.addEventListener('input',()=>{if(BUSY)return;tidyBox();snap(true);sync()});
ED.addEventListener('paste',e=>{const d=e.clipboardData;if(!d)return;const f=[...d.files].find(x=>/^(image|video)\//.test(x.type)),h=d.getData('text/html'),t=d.getData('text/plain');
  e.preventDefault();
  if(f&&!t)return attach(f);
  if(/<\/(b|i|u|s|a|code|strong|em|blockquote|tg-spoiler)>/i.test(t))insert(toNodes(t));            // somebody's Telegram HTML, typed out
  else if(h)insert(toNodes(h,true));else insert(toNodes(esc(t.replace(/\r/g,''))));
  done()});
ED.addEventListener('drop',e=>{const f=e.dataTransfer&&e.dataTransfer.files[0];if(f){e.preventDefault();e.stopPropagation();$('cDrop').classList.remove('over');attach(f)}});

/* ---------------------------------------------------------------- the picture */
async function shrink(f){
  let p;try{p=await createImageBitmap(f)}catch(_){throw new Error('This picture could not be read here. Save it as JPG or PNG and try again.')}
  const big=Math.max(p.width,p.height),small=Math.min(p.width,p.height);
  if(big/small>20)throw new Error('This picture is too long and thin for Telegram.');
  if(big<=2560&&f.size<4e6&&/^image\/(jpeg|png)$/.test(f.type))return f;
  const k=Math.min(1,2560/big),c=el('canvas');c.width=Math.round(p.width*k);c.height=Math.round(p.height*k);const g=c.getContext('2d');g.fillStyle='#0b0f15';g.fillRect(0,0,c.width,c.height);g.drawImage(p,0,0,c.width,c.height);
  return new Promise(ok=>c.toBlob(ok,'image/jpeg',.9))}
let UP=false;                                          // a picture on its way up: nothing is sent without it
let LOST='';                                           // what the line says about a coin in a message to people
async function attach(file){
  const say0=$('cFileBtn').textContent;UP=true;$('cFileBtn').disabled=true;$('cFileBtn').textContent='Uploading…';hint('');sync();
  try{
    const f=/^image\//.test(file.type)&&file.type!=='image/gif'||/\.hei[cf]$/i.test(file.name||'')?await shrink(file):file;
    const r=await fetch(BASE+'/media?name='+encodeURIComponent((file.name||'').slice(0,60)),{method:'POST',headers:{authorization:'Bearer '+PW,'content-type':'application/octet-stream'},body:f});
    const j=await r.json();if(!j.ok)throw new Error(j.error||'not uploaded');
    MD={id:j.id,kind:j.kind,src:URL.createObjectURL(f)};drawPic();sync();
  }catch(e){hint('Not added: '+e.message,true);say('Picture not added: '+e.message,true)}
  finally{UP=false;$('cFileBtn').disabled=false;$('cFileBtn').textContent=say0;$('cFile').value='';if(MD)$('cFileBtn').textContent='Change';sync()}
}
const pic=(c)=>{if(!MD||!MD.src)return null;const e=el(MD.kind==='video'?'video':'img',c);e.src=MD.src;if(MD.kind==='video'){e.muted=true;e.loop=true;e.autoplay=true;e.playsInline=true}else e.alt='';return e};
function drawPic(){$('cPic').replaceChildren(pic()||'');$('cPicX').hidden=!MD;$('cFileBtn').textContent=MD?'Change':'Choose a file';$('cShowPic').replaceChildren(pic('pic')||'');$('cAboveL').hidden=!MD;$('cPrevL').hidden=!!MD}
/* a picture kept on the server, by its id: a draft's, or an old message's */
async function fetchPic(){if(!MD||MD.src)return;const id=MD.id;
  try{const r=await fetch(BASE+'/media?id='+encodeURIComponent(id),{headers:{authorization:'Bearer '+PW}});if(!r.ok)throw 0;const b=await r.blob();if(!MD||MD.id!==id)return;
    if(/^video/.test(b.type))MD.kind='video';else if(/^image/.test(b.type)&&MD.kind==='video')MD.kind='photo';MD.src=URL.createObjectURL(b)}
  catch(_){if(MD&&MD.id===id){MD=null;hint('The picture of this message is not kept any more. Add it again.',true)}}
  drawPic();sync()}
$('cFileBtn').onclick=()=>$('cFile').click();
$('cFile').onchange=()=>{if($('cFile').files[0])attach($('cFile').files[0])};
$('cPicX').onclick=()=>{MD=null;drawPic();sync()};
$('cLive').onchange=async()=>{const q=$('cLive').value,n=$('cLive').selectedOptions[0].textContent;$('cLive').value='';if(!q)return;
  $('cFileBtn').disabled=true;hint('Drawing the picture…');
  try{const r=await fetch('/api/card?'+q);if(!r.ok)throw new Error('the site could not draw it just now, try again in a minute');const b=await r.blob();await attach(new File([b],n+'.png',{type:'image/png'}))}
  catch(e){hint('Not added: '+e.message,true)}finally{$('cFileBtn').disabled=false}};
const D0=$('cDrop');
D0.ondragover=e=>{e.preventDefault();D0.classList.add('over')};D0.ondragleave=()=>D0.classList.remove('over');
D0.ondrop=e=>{e.preventDefault();D0.classList.remove('over');const f=e.dataTransfer.files[0];if(f)attach(f)};

/* ---------------------------------------------------------------- the buttons */
const rows=()=>{const out=[];for(const x of BT){if(!x.text.trim()&&!x.url.trim())continue;const y={text:x.text.trim(),url:x.url.trim(),...(x.style?{style:x.style}:{})};if(x.beside&&out.length&&out[out.length-1].length<3)out[out.length-1].push(y);else out.push([y])}return out};
const COL=[['','Grey'],['primary','Blue'],['success','Green'],['danger','Red']];
function drawBtns(){
  $('cBtns').innerHTML=BT.map((x,i)=>'<div class="bt" data-i="'+i+'"><input data-k="text" placeholder="words on the button" maxlength="60" value="'+esc(x.text)+'"><input data-k="url" placeholder="https://…" inputmode="url" autocomplete="off" spellcheck="false" value="'+esc(x.url)+'">'
    +'<select data-k="style" aria-label="Colour">'+COL.map(c=>'<option value="'+c[0]+'"'+(c[0]===(x.style||'')?' selected':'')+'>'+c[1]+'</option>').join('')+'</select><button type="button" data-x aria-label="Remove this button">✕</button>'
    +(i?'<label class="beside"><input type="checkbox" data-k="beside"'+(x.beside?' checked':'')+'> beside the one above</label>':'')+'</div>').join('');
  $('cAdd').hidden=BT.length>=BTN_MAX;
}
$('cBtns').oninput=e=>{const w=e.target.closest('[data-i]'),k=e.target.dataset.k;if(!w||!k)return;BT[+w.dataset.i][k]=k==='beside'?e.target.checked:e.target.value;sync()};
$('cBtns').onclick=e=>{if(!e.target.closest('[data-x]'))return;BT.splice(+e.target.closest('[data-i]').dataset.i,1);drawBtns();sync()};
$('cAdd').onchange=()=>{const l=LINKS[$('cAdd').value];$('cAdd').value='';if(!l)return;BT.push({text:l[1],url:l[2],style:'',beside:false});drawBtns();sync();const w=$('cBtns').lastElementChild;if(w&&!l[2])w.querySelector('input').focus()};

/* ------------------------------------------------------------- who gets it */
const can=g=>g.status!=='removed'&&g.status!=='paused'&&g.news!==false;
const runs=()=>GR.groups.filter(g=>g.status==='tracking'),idle=()=>GR.groups.filter(g=>g.status==='not set up');
/* running without a captcha, and nobody there has said no to it */
const nocap=()=>runs().filter(g=>g.captcha==='off'||g.captcha==='waits'),SETS={run:runs,none:idle,nocap};
const chosen=()=>GR.groups.filter(g=>SEL.has(String(g.id))&&can(g));
function groups(){
  if(!picked&&GR.groups.length){picked=true;runs().filter(can).forEach(g=>SEL.add(String(g.id)))}
  for(const [k,l,list] of [['run','Running alerts',runs()],['none','Not set up yet',idle()],['nocap','No captcha',nocap()]]){const x=document.querySelector('[data-set='+k+']'),on=list.filter(can);
    x.textContent=l+' ('+on.length+')';x.disabled=!on.length;x.setAttribute('aria-pressed',on.length>0&&on.every(g=>SEL.has(String(g.id))))}
  const f=$('cFind').value.trim().toLowerCase().replace(/^[@$]/,'');
  $('cRows').innerHTML=GR.groups.filter(g=>g.status!=='removed'&&(!f||[g.title,g.username,g.token&&g.token.sym].some(v=>String(v||'').toLowerCase().includes(f)))).map(g=>
    '<label'+(can(g)?'':' class="no"')+'><input type="checkbox" value="'+esc(g.id)+'"'+(can(g)?SEL.has(String(g.id))?' checked':'':' disabled')+'><span>'+esc(g.title||'(no title)')+(g.token?' <span class="dim">$'+esc(String(g.token.sym).replace(/^\$+/,''))+'</span>':'')+'</span><small class="dim">'
    +(can(g)?g.members!=null?g.members.toLocaleString()+' members':g.status==='tracking'?'':'not set up':g.status==='paused'?'paused':'turned our posts off')+'</small></label>').join('')||'<div class="dim" style="padding:10px">no group matches</div>';
  const c=chosen(),known=c.filter(g=>g.members!=null),off=GR.groups.filter(g=>g.status!=='removed'&&g.news===false).length;
  $('cGsum').innerHTML='<b class="'+(c.length?'up':'dn')+'">'+c.length+(c.length===1?' group':' groups')+' chosen</b>'+(known.length?' · '+known.reduce((n,g)=>n+g.members,0).toLocaleString()+' members'+(known.length<c.length?' in the '+known.length+' counted so far':''):'')+(off?' · '+off+' turned our posts off and '+(off===1?'is':'are')+' left out':'');
  sync();
}
document.querySelectorAll('.cmp [data-set]').forEach(x=>x.onclick=()=>{const list=SETS[x.dataset.set]().filter(can),on=list.every(g=>SEL.has(String(g.id)));list.forEach(g=>on?SEL.delete(String(g.id)):SEL.add(String(g.id)));groups()});
$('cListBtn').onclick=()=>{const h=$('cList').hidden=!$('cList').hidden;$('cListBtn').setAttribute('aria-expanded',!h)};
$('cFind').oninput=groups;
$('cRows').onchange=e=>{const v=e.target.value;if(!v)return;e.target.checked?SEL.add(v):SEL.delete(v);const y=$('cRows').scrollTop;groups();$('cRows').scrollTop=y};
function setTo(t){TO=t==='people'?'people':'groups';document.querySelectorAll('.cmp [data-to]').forEach(x=>x.setAttribute('aria-selected',x.dataset.to===TO));
  $('cGroups').hidden=TO!=='groups';$('cPeople').hidden=TO!=='people';$('cPinL').hidden=$('cSyms').hidden=TO!=='groups';drawReady();follow();sync()}
/* A ready message left as it came turns into the other audience's own: the groups' names their coin, and a person has none.
   Words he changed stay his, and sync says what to take out. */
const asRead=h=>{const d=el('div');d.append(toNodes(h));return toHtml(d)};
function follow(){const h=words(),from=TO==='people'?'groups':'people';if(!h)return;
  const t=READY.find(t=>t[from]&&t[TO]&&asRead(t[from].html)===h&&JSON.stringify(t[from].buttons)===JSON.stringify(rows()));
  if(t){load(t[TO]);FILLED=words()}}
/* what only a group can read, in words he can act on */
function coinOnly(m){if(TO!=='people')return '';const has=s=>/\{(sym|address)\}/.test(s),b=m.buttons.flat().find(b=>has(b.text+b.url));
  return has(m.html)?'People on the DM list have no coin: take {sym} out of the text, or press a ready message again.':b?'People on the DM list have no coin: remove the button “'+b.text+'”, or press a ready message again.':''}
document.querySelectorAll('.cmp [data-to]').forEach(x=>x.onclick=()=>setTo(x.dataset.to));

/* -------------------------------------------------------------- ready messages */
const words=()=>toHtml(ED);
let FILLED='';                                         // what a ready message put there: replaced without asking
function drawReady(){$('cReady').innerHTML=READY.map((t,i)=>t[TO]?'<button type="button" data-r="'+i+'">'+esc(t.name)+'</button>':'').join('')+'<button type="button" data-r="x">Empty</button>'}
async function ready(p){hint('Adding the picture…');UP=true;sync();
  try{const q=await fetch(p);if(!q.ok)throw new Error('the picture did not load, try again');const b=await q.blob();await attach(new File([b],p.slice(1),{type:b.type}));if(MD)MD.own=p}
  catch(e){hint('Not added: '+e.message,true)}finally{UP=false;sync()}}
function load(m){ED.replaceChildren(toNodes(m.html||''));BT=[];(m.buttons||[]).forEach(row=>row.forEach((b,i)=>BT.push({text:b.text||'',url:b.url||'',style:b.style||'',beside:i>0})));tidyBox();snap();drawBtns();sync()}
$('cReady').onclick=e=>{const x=e.target.closest('[data-r]');if(x)take(READY[x.dataset.r])};
function take(t){const m=t?t[TO]:{html:'',buttons:[]},now=words();
  if(now&&now!==FILLED&&!confirm('Replace what is written?'))return;
  load(m);FILLED=words();
  const p=t&&t.pic||'';if(!t||(MD&&MD.own&&MD.own!==p)){MD=null;drawPic();sync()}      // a ready message's picture goes with it, his own stays
  if(p&&!MD)ready(p);
  const who=t&&t.pick?SETS[t.pick]().filter(can):[];if(who.length){SEL=new Set(who.map(g=>String(g.id)));picked=true;groups()}}

/* ------------------------------------------------- the preview, the count, the draft */
const msg=()=>({html:words(),buttons:rows(),media:MD?{id:MD.id}:null,above:$('cAbove').checked,silent:$('cSilent').checked,preview:$('cPrev').checked,pin:$('cPin').checked});
const plainLen=h=>toNodesText(h).length;
const toNodesText=h=>{const d=el('div');d.append(toNodes(h));let s='';for(const c of steps(d))s+=c.nodeType===3?c.data:'\n';return s};
function sync(){
  const m=msg(),g=TO==='groups'?chosen().find(x=>x.token)||chosen()[0]:null,coin=g&&g.token,S=coin?'$'+String(coin.sym).replace(/^\$+/,''):'your coin',A=coin?coin.addr:'';
  const put=s=>s.split('{sym}').join(S),foot=TO==='groups'?(!g||coin?FOOT.setup:FOOT.none):'';
  const say1=s=>s.split('{address}').join(A||'…');
  $('cShow').replaceChildren(toNodes(say1(put(m.html.split('{sym}').join('\u0001')).split('\u0001').join(esc(S)))+(foot?(m.html?'\n\n':'')+'<i>'+esc(foot)+'</i>':'')));
  $('cShow').querySelectorAll('a').forEach(a=>{a.target='_blank';a.rel='noopener'});
  if(!m.html&&!foot)$('cShow').append(el('span','dim','Your message shows here.'));
  const tm=$('cShow').parentNode;if(MD&&m.above)tm.insertBefore($('cShow'),$('cShowPic'));else tm.insertBefore($('cShowPic'),$('cShow'));
  $('cShowB').replaceChildren(...m.buttons.map(r=>{const d=el('div');r.forEach(b=>{if(TO==='groups'&&g&&!A&&b.url.includes('{address}'))return;d.append(el('span',b.style||'',put(b.text)||'…'))});return d}).filter(d=>d.childNodes.length));
  if(TO==='people'){const d=el('div');d.append(el('span','','🔕 Unsubscribe'));$('cShowB').append(d)}
  $('cAs').textContent='Preview'+(TO==='groups'&&g?', as '+(g.title||'one group')+' sees it':TO==='people'?', as each person sees it':'');
  $('cTime').textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  const max=MD?CAP_MAX:TEXT_MAX,n=plainLen(m.html.split('{sym}').join(TO==='groups'?'$WWWWWWWWWWWW':'{sym}'))+(foot?FOOT.setup.length+(m.html?2:0):0);
  $('cCount').textContent=n.toLocaleString()+' of '+max.toLocaleString()+(MD?' with a picture':'');$('cCount').className=n>max?'bad':'';
  const lost=coinOnly(m);if(lost)hint(lost,true);else if(LOST)hint('');LOST=lost;
  const k=TO==='groups'?chosen().length:SEGN;
  $('cSend').textContent=TO==='groups'?'Send to '+k+(k===1?' group':' groups'):'Send to '+(k||0).toLocaleString()+(k===1?' person':' people');
  $('cSend').disabled=!k||UP||!!lost||(JOB&&JOB.status==='sending');$('dmTest').disabled=UP;
  try{localStorage.setItem('pb_cmp',JSON.stringify({to:TO,...m,media:MD?{id:MD.id,kind:MD.kind}:null,bt:BT}))}catch(_){}
}
['cAbove','cSilent','cPrev','cPin'].forEach(i=>$(i).onchange=sync);
$('cShow').onclick=e=>{const s=e.target.closest('tg-spoiler');if(s)s.classList.toggle('on')};

/* ------------------------------------------------------------- test and send */
const testSay=(t,ok)=>{const m=$('dmTestMsg');m.textContent=t;m.className='res'+(ok==null?'':ok?' ok':' bad')};
const ids=()=>chosen().map(g=>g.id);
$('dmTestId').value=oStore('pb_dm_test')||'';
$('dmTest').onclick=()=>busy($('dmTest'),'Sending…',async()=>{
  const id=$('dmTestId').value.trim(),m=msg();
  if(!m.html&&!MD)return testSay('Write the message first.',false);
  if(!id)return testSay('Put your Telegram @username or id in the box first.',false);
  oStore('pb_dm_test',id);testSay('Sending…');
  try{const r=await api('msg.preview',{id,to:TO,msg:m,ids:ids()});LASTPREV=JSON.stringify([TO,m]);testSay('Delivered to '+r.to+(r.as?', as '+r.as+' would see it':'')+'. Check your chat with the bot.',true)}
  catch(e){testSay('Not delivered: '+e.message,false)}
});
$('cSend').onclick=async()=>{
  const m=msg(),n=TO==='groups'?ids().length:SEGN;
  if(!m.html&&!MD)return hint('Write the message first.',true);
  const who=TO==='groups'?n+(n===1?' group':' groups'):n.toLocaleString()+' people ('+segLabel(SEG)+')';
  if(!confirm('Send this to '+who+' now?'+(JSON.stringify([TO,m])===LASTPREV?'':'\n\nYou have not sent this version to yourself yet.')))return;
  await busy($('cSend'),'Starting…',async()=>{try{await api('msg.send',{to:TO,msg:m,ids:ids(),seg:SEG});say('Sending. Progress shows below the button.');await dmLoad()}catch(e){say('Not sent: '+e.message,true)}});
  sync();
};
$('dmCancel').onclick=async()=>{try{await api('dm.cancel');say('Stopped. Those it reached are listed below.');dmLoad()}catch(e){say(e.message,true)}};

/* --------------------------------------------------------- progress and history */
const WHY=x=>x.r==='ok'?'sent'+(x.plain?' without the picture: this group does not allow pictures':'')+(x.pinned===true?', pinned':x.pinned===false?', not pinned: the bot may not pin there':''):x.r==='gone'?'the bot is not in this group any more':x.r==='skip'?'left out: '+x.why:x.r==='limited'?'waiting for Telegram':'not sent: '+(nice(x.why)||'no answer');
const nice=w=>/rights to send|no rights|WRITE_FORBIDDEN|not enough rights/i.test(w||'')?'the group does not let the bot write there':/restarted/.test(w||'')?w:String(w||'').replace(/^(Bad Request|Forbidden): /,'');
const text=h=>toNodesText(h).replace(/\s+/g,' ').trim();
function status(r){
  JOB=r.job||null;HIST=r.hist||[];
  const j=JOB,live=j&&j.status==='sending';$('dmCancel').hidden=!live;
  $('cJob').innerHTML=live?'<progress max="'+j.total+'" value="'+(j.sent+j.failed+j.gone+(j.skipped||0))+'"></progress><div class="dim">Sending: '+j.sent+' of '+j.total+((j.again||[]).length?', '+j.again.length+' waiting for Telegram':'')+'. You can close this page, it goes on by itself.</div>':'';
  $('cHist').className=HIST.length?'':'dim';
  $('cHist').innerHTML=HIST.map(h=>{const g=h.to==='groups',bad=h.status==='refused'||h.failed>0,b=h.back;
    return '<div class="hist"><div class="t"><b>'+esc(text(h.html)||(h.media?'a picture':''))+'</b></div><div class="dim">'+esc(ago(h.startedAt))+' · '+(g?'groups':esc(segLabel(h.seg)))+' · '
      +(h.status==='refused'?'<span class="dn">stopped, nobody got it: '+esc(nice(h.why))+'</span>':'<span class="up">'+h.sent+' of '+h.total+' got it</span>'+(h.status==='cancelled'?' · stopped by you':'')+(h.gone?' · '+h.gone+(g?' had removed the bot':' had blocked the bot and were removed'):'')+(h.skipped?' · '+h.skipped+' left out':'')+(h.failed?' · <span class="dn">'+h.failed+' failed: '+esc(nice(h.why))+'</span>':''))
      +(b?' · <span style="color:var(--gold)">'+(b.left.length?'taking it back, '+b.ok+' of '+b.total:'taken back from '+b.ok+' of '+b.total+(b.no?' ('+esc(nice(b.why))+')':''))+'</span>':'')+'</div>'
      +'<div class="row" style="margin-top:6px"><button type="button" data-again="'+esc(h.id)+'">Use again</button>'
      +(g&&h.sent&&!b&&Date.now()-h.startedAt<47*36e5?'<button type="button" class="bad" data-back="'+esc(h.id)+'">Delete it from the groups</button>':'')
      +(g?'<button type="button" data-more="'+esc(h.id)+'">Group by group</button>':'')+'</div>'
      +(g&&OPEN===h.id?'<div class="dim" style="margin-top:6px;font-size:12.5px">'+Object.entries(h.log||{}).map(([id,x])=>'<div><b style="color:var(--ink)">'+esc(titleOf(id))+'</b>: '+esc(WHY(x))+'</div>').join('')+'</div>':'')+'</div>'}).join('')||'nothing yet';
  sync();
  return live||HIST.some(h=>h.back&&h.back.left.length);
}
let OPEN='';
$('cHist').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const h=HIST.find(x=>x.id===(b.dataset.again||b.dataset.back||b.dataset.more));if(!h)return;
  if(b.dataset.more){OPEN=OPEN===h.id?'':h.id;return status({job:JOB,hist:HIST})}
  if(b.dataset.back){if(!confirm('Delete this message from every group that got it?'))return;try{await api('msg.takeback',{id:h.id});say('Deleting it from the groups.');dmLoad()}catch(x){say(x.message,true)}return}
  const now=words();if(now&&now!==FILLED&&!confirm('Replace what is written?'))return;
  setTo(h.to==='groups'?'groups':'people');use(h);if(h.to==='groups'&&h.log){SEL=new Set(Object.keys(h.log));picked=true;groups()}$('cmp').scrollIntoView({behavior:'smooth'})};
function use(m){MD=m.media&&(m.media.mid||m.media.id)?{id:m.media.mid||m.media.id,kind:m.media.kind||'photo',src:''}:null;['above','silent','preview','pin'].forEach((k,i)=>{$(['cAbove','cSilent','cPrev','cPin'][i]).checked=!!m[k]});load(m);if(m.bt){BT=m.bt;drawBtns();sync()}drawPic();fetchPic()}

/* the draft of last time, once somebody has signed in */
function start(){let d=null;try{d=JSON.parse(localStorage.getItem('pb_cmp')||'null')}catch(_){}
  setTo(d&&d.to||'groups');if(d){use(d);follow()}else{drawPic();drawBtns()}UN=[{h:ED.innerHTML,c:null}];UI=0;marks()}
const show=()=>{showTab('dm');$('cmp').scrollIntoView({block:'start'})};
return {start,groups,status,sync,html:words,
  toGroups:list=>{SEL=new Set(list.map(String));picked=true;setTo('groups');groups();show()},
  toPeople:()=>{setTo('people');show()},
  offer:name=>{setTo('groups');take(READY.find(t=>t.name===name));show()},
  testTo:v=>{$('dmTestId').value=v;oStore('pb_dm_test',v);show();$('dmTestId').scrollIntoView({block:'center'})}};
})();
`;
const lit = v => JSON.stringify(v).replace(/</g, '\\u003c');
export const COMPOSER_JS = JS.replace('__READY__', () => lit(READY)).replace('__LINKS__', () => lit(LINKS)).replace('__TEXT__', TEXT_MAX).replace('__CAP__', CAPTION_MAX).replace('__BTN__', BTN_MAX).replace('__FOOT__', () => lit(FOOT));
