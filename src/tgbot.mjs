/* ==========================================================================
   pumpbubble.fun — the Telegram buybot

   A token community adds the bot to its group, an admin pastes the contract
   address, and from then on every buy is posted into the group — the format
   every community already knows from Bobby, Cherry and Major, with the group's
   own picture on it. The bot is the distribution: each alert is seen by every
   member, carries the site's name, and puts the Boost button one tap from the
   people who actually buy boosts.

   Three rules, in order of how expensive they were to learn elsewhere:

   1. **Nobody is messaged who did not ask.** A user is stored only after they
      press /start *and* pick something on the opt-in keyboard; a group is
      stored only after one of its admins ran /setup. There is no list of
      "everyone the bot has seen", because a bot that messages people who did
      not ask gets blocked, a blocked bot gets restricted by Telegram, and a
      restricted bot stops posting buys in every group at once.
   2. **Every string a token controls is escaped before it reaches a caption.**
      Ticker, name, website — all typed by whoever minted the coin. The caption
      is HTML.
   3. **Zero KV writes per buy.** The free tier allows a thousand writes a day
      and a busy token does that many buys before lunch. Config is written at
      setup and read (cached) at alert time; a buy touches nothing.

   Buys arrive from a Helius webhook (src/helius.mjs) and are read off the
   transaction's balances (src/solbuy.mjs). Solana only for now — that is where
   the groups are, and it is the one chain with a webhook we can register
   without running a server.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { tgPolling } from './tgpoll.mjs';
import { WALLETS_MAX } from './solwallets.mjs';
import { WARS_KEY, WAR_HOUR, WAR_UNTIL, WAR_COINS, countWars, nextWar, warDay, warText, warTweet } from './buywars.mjs';
import { boardSpec } from './cardspecs.mjs';
import { resolveAnyToken, pumpCoin, isCA, isMint, isEvmAddr, clean } from './core.mjs';
import { jupByMint } from './jupfeed.mjs';
import { CHAINS, isChain, poolsFrom, tokenFacts, ethUsd as evmEthUsd } from './evmbuy.mjs';
import { buyOrSwap, pumpJoin, swapPath } from './refs.mjs';
import { buysFromPayload, walletSwapsFromPayload } from './solbuy.mjs';
import { syncWebhook, webhookInfo, addrHash, KEY as HELIUS_KEY } from './helius.mjs';
import { solPolling } from './solwatch.mjs';
import { TTLS, KICK_S, KEEP_MS } from './guard.mjs';
import { otherGuard, capState, capOpen, switchOn, switchOff, stoodAside, askedFor, at as atBot, keeps, flipped, CAP_ON, CAP_OFF, SAY } from './captcha.mjs';
import { TIERS as BOOST_TIERS, AD_TIERS, paidKeys, paidNow } from './boosts.mjs';
import { UNSUB, MAX_FOLLOWS } from './audience.mjs';
import { smartWallets, topSmart, smartSignal, SMART_WATCH } from './smartset.mjs';
import { buyCardSpec } from './buycard.mjs';
import { BOT_BONUS, AD_MIN, GOLD_MIN, ROUND_HOUR, CROWN_TAPS, CROWN_PEOPLE, PRIZE_MS, MIN_MEMBERS } from './taps.mjs';
import { POSTS_KEY, REMIND_DAYS, ROTA, tapLine, remindText, planAlerts, alertText, tapTweet } from './groupnews.mjs';
import { TOP_N as CALL_TOP_N } from './callers.mjs';
import { LIMITS_KEY, LIMIT_BATCH, cleanLimits, blockedGroup, blockedUser, withBlock, sizeStep, smallText, backText, pausedText, growText } from './limits.mjs';

/* Said at every Start, because pressing Start is what puts somebody on the
   list the operator can DM (src/audience.mjs). */
export const DISCLOSURE = 'Starting me adds you to pumpbubble updates — new launches, trending tokens and sponsored drops. /stop or 🔕 any time.';

export const SITE = 'https://pumpbubble.fun';
const DEXS = 'https://api.dexscreener.com';

export const enabled = (env = {}) => !!env.TG_BOT_TOKEN;
/* our own Telegram group (TG_COMMUNITY), linked from the Start menu and the
   setup reply; only a t.me link is accepted */
/* our X account (X_PROFILE), beside the group; only an x.com profile link */
export const xProfile = (env = {}) => /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}$/.test(String(env.X_PROFILE || '')) ? env.X_PROFILE : 'https://x.com/pumpbubblefun';
export const community = (env = {}) => /^https:\/\/t\.me\/[A-Za-z0-9_]{4,40}$/.test(String(env.TG_COMMUNITY || '')) ? env.TG_COMMUNITY : 'https://t.me/pumpbubble';
const site = (env = {}) => String(env.PUBLIC_ORIGIN || SITE).replace(/\/+$/, '');

/* KV layout. Indexes are kept as plain arrays because the store has no prefix
   listing, and none of these grows past what one JSON value carries. */
export const K = {
  group: id => 'tg:group:' + id,        // one group's config
  groups: 'tg:groups',                  // [chatId] — every group its alerts run in
  paused: 'tg:paused',                  // [chatId] — set up, and paused (limits.mjs)
  mint: m => 'tg:mint:' + m,            // [chatId] — who wants alerts for this mint
  mints: 'tg:mints',                    // [{mint, pool}] — what Helius watches
  user: id => 'tg:user:' + id,          // one opted-in user
  users: 'tg:users',                    // [userId] — everyone opted in
  me: 'tg:me',                          // cached getMe
  channel: 'tg:channel',                // the public smart-money channel, set in the console
  profile: 'tg:profile',                // which version of BOT_PROFILE Telegram has, and the photo
};

const num = v => { const n = +v; return Number.isFinite(n) ? n : 0; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/* ================================================================ Telegram */

export async function tg(env, method, body) {
  const r = await tfetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/' + method, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  }, 15000);
  let j = null;
  try { j = await r.json(); } catch { /* fall through */ }
  if (!j || !j.ok) {
    const e = new Error('tg ' + method + ': ' + (j && j.description || r.status));
    e.code = j && j.error_code;
    e.description = (j && j.description) || '';
    e.params = (j && j.parameters) || {};
    throw e;
  }
  return j.result;
}

/* Telegram echoes this back on every webhook delivery, so a POST that does not
   carry it is not from Telegram. Derived from the token: nothing to store. */
export async function webhookSecret(env) {
  const buf = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(String(env.TG_BOT_TOKEN) + ':pumpbubble:tg-webhook'));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

/* Escape for Telegram's HTML parse mode. Three characters, no more — Telegram
   rejects a caption with an unknown entity, so over-escaping is its own bug. */
export const tgEsc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* A link is only a link if it is http(s). A token's "website" field is typed
   by the minter; `javascript:` has been tried. */
const okUrl = u => typeof u === 'string' && /^https?:\/\/[^\s"'<>]{4,300}$/i.test(u) ? u : '';
const attr = u => okUrl(u).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

let meMem = { at: 0, v: null };
export async function me(env, store) {
  const now = Date.now();
  if (meMem.v && now - meMem.at < 3_600_000) return meMem.v;
  try {
    const saved = await store.get(K.me);
    if (saved && saved.username && now - (saved.at || 0) < 86_400_000) {
      meMem = { at: now, v: saved }; return saved;
    }
  } catch {}
  const r = await tg(env, 'getMe');
  const v = { username: r.username || '', id: r.id, at: now };
  meMem = { at: now, v };
  try { await store.put(K.me, v); } catch {}
  return v;
}

/* Called from cron. Points Telegram at /tg/webhook if it is not already, so
   setting TG_BOT_TOKEN is the whole of turning the bot on. */
let ensuredAt = 0;
export async function ensureWebhook(env, store, audience = null) {
  if (!enabled(env)) return { enabled: false };
  if (Date.now() - ensuredAt < 3_600_000) return { enabled: true, checked: false };
  ensuredAt = Date.now();
  const want = site(env) + '/tg/webhook';
  const info = await tg(env, 'getWebhookInfo');
  let out;
  /* chat_member carries joins in groups that hide the join message; it is
     only delivered when asked for by name, so an older registration without
     it is redone */
  const upd = ['message', 'my_chat_member', 'chat_member', 'callback_query'];
  const have = (info && info.allowed_updates) || [];
  /* polled by TgPollDO (src/tgpoll.mjs): no webhook, or getUpdates is refused */
  if (tgPolling(env)) {
    if (info && info.url) await tg(env, 'deleteWebhook', { drop_pending_updates: false });
    out = { enabled: true, ok: true, polling: true, removed: !!(info && info.url) };
  } else if (info && info.url === want && upd.every(u => have.includes(u))) out = { enabled: true, ok: true, url: want, pending: info.pending_update_count };
  else {
    await tg(env, 'setWebhook', {
      url: want,
      secret_token: await webhookSecret(env),
      allowed_updates: upd,
    });
    out = { enabled: true, ok: true, url: want, set: true };
  }
  try { out.profile = await ensureProfile(env, store); }
  catch (e) { out.profile = { ok: false, error: String(e && e.message || e) }; }
  /* Keep Helius's watched set right, on the cron: a webhook that is missing,
     or watching a set other than today's (the top traders turn over), is
     synced; an unchanged one is left alone — every edit is 100 credits. */
  out.helius = await syncHelius(env, store, audience);
  return out;
}

/* ====================================================== the bot's profile */
/* Everything Telegram shows about the bot before and around a conversation,
   set by the bot itself so nothing depends on somebody remembering BotFather:
   the "/" command lists (one for private chats, one for group members, one
   for group admins — Telegram shows the most specific), the text in an empty
   chat ("What can this bot do?"), the line on its profile and on shared
   links, the Menu button, the admin rights it asks for when added to a group
   or a channel, and — only when it has none — its profile photo.

   Applied once per version of this object: the hash of it is kept in KV
   (`tg:profile`), so the cron's hourly look costs one read, and editing any
   text below re-applies everything on the next tick. */
const RIGHTS = {
  is_anonymous: false, can_manage_chat: true, can_delete_messages: false, can_manage_video_chats: false,
  can_restrict_members: false, can_promote_members: false, can_change_info: false, can_invite_users: false,
  can_post_stories: false, can_edit_stories: false, can_delete_stories: false,
};
export const BOT_PROFILE = {
  description: [
    '🫧 pumpbubble — the live pump.fun bubble map, in Telegram.',
    '',
    '➕ Free buy bot for your token’s group: every buy with your picture, a join captcha, a welcome message.',
    '👛 Track any wallet — every buy and sell, copy it in one tap.',
    '🧠 Follow pump.fun’s top traders by profit actually banked.',
    '📣 pump.fun\u2019s best callers, measured — their new calls here first.',
    '⚡ Make a token gold on the map, or advertise it.',
    '',
    'News: x.com/pumpbubblefun',
    '',
    'Tap Start below.',
  ].join('\n'),
  short: 'Free buy bot + captcha for your group. Track wallets and pump.fun’s top traders. The live bubble map.',
  commands: {
    private: [
      { command: 'start', description: '🏠 Main menu' },
      { command: 'buybot', description: '➕ Free buy bot for your group' },
      { command: 'track', description: '👛 Track a wallet: /track WALLET name' },
      { command: 'wallets', description: '📋 Your tracked wallets' },
      { command: 'toptraders', description: '🧠 Follow pump.fun’s top traders' },
      { command: 'callers', description: '📣 Top callers — their calls, first' },
      { command: 'wars', description: '⚔️ Buy wars: which community has the most buyers' },
      { command: 'boost', description: '⚡ Make a token gold on the map' },
      { command: 'ads', description: '📣 Advertise a token' },
      { command: 'help', description: '❓ How everything works' },
      { command: 'stop', description: '🔕 Stop all messages from me' },
    ],
    group: [
      { command: 'wars', description: '⚔️ Buy wars: where this token stands today' },
      { command: 'tap', description: '👆 Tap for this token — free rewards on the map' },
      { command: 'status', description: '📊 What this group is tracking' },
      { command: 'boost', description: '⚡ Make this token gold on the map' },
      { command: 'ads', description: '📣 Advertise this token' },
      { command: 'help', description: '❓ How the buy bot works' },
    ],
    admins: [
      { command: 'setup', description: '🚀 Start buy alerts — or just paste the contract address' },
      { command: 'tap', description: '👆 Invite the group to tap — free rewards on the map' },
      { command: 'wars', description: '⚔️ Buy wars: where this token stands today' },
      { command: 'settings', description: '⚙️ Picture, emoji, minimum buy, 🛡 guard' },
      { command: 'test', description: '🧪 Post a sample buy alert' },
      { command: 'welcome', description: '👋 Welcome message: /welcome Hi {name}!' },
      { command: 'status', description: '📊 What this group is tracking' },
      { command: 'boost', description: '⚡ Make this token gold on the map' },
      { command: 'ads', description: '📣 Advertise this token' },
      { command: 'stop', description: '⏹ Stop buy alerts here' },
      { command: 'help', description: '❓ All commands' },
    ],
  },
  /* what the guard needs, and nothing it does not */
  groupRights: { ...RIGHTS, can_delete_messages: true, can_restrict_members: true, can_invite_users: true, can_pin_messages: true, can_manage_topics: false },
  /* the Smart money channel: post, and edit its own posts */
  channelRights: { ...RIGHTS, can_post_messages: true, can_edit_messages: true },
};

export function profileHash(p = BOT_PROFILE) {
  const str = JSON.stringify(p);
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export async function ensureProfile(env, store) {
  if (!enabled(env)) return { enabled: false };
  const v = profileHash();
  let saved = null;
  try { saved = await store.get(K.profile); } catch {}
  if (saved && saved.v === v && saved.ok) return { ok: true, v, applied: false, photo: saved.photo || '' };
  const P = BOT_PROFILE, errors = [];
  const run = async (method, body) => {
    try { await tg(env, method, body); } catch (e) { errors.push(method + ': ' + (e.description || e.message)); }
  };
  await run('setMyCommands', { commands: P.commands.private, scope: { type: 'default' } });
  await run('setMyCommands', { commands: P.commands.private, scope: { type: 'all_private_chats' } });
  await run('setMyCommands', { commands: P.commands.group, scope: { type: 'all_group_chats' } });
  await run('setMyCommands', { commands: P.commands.admins, scope: { type: 'all_chat_administrators' } });
  await run('setMyDescription', { description: P.description });
  await run('setMyShortDescription', { short_description: P.short });
  await run('setChatMenuButton', { menu_button: { type: 'commands' } });
  await run('setMyDefaultAdministratorRights', { rights: P.groupRights });
  await run('setMyDefaultAdministratorRights', { rights: P.channelRights, for_channels: true });
  /* A picture already on the bot is the operator's (set in BotFather) and
     stays; ours goes up only on a bot with none. */
  let photo = (saved && saved.photo) || '';
  if (photo !== 'ours' && photo !== 'theirs') {
    try { photo = await ensurePhoto(env, store); }
    catch (e) { errors.push('photo: ' + (e.description || e.message)); photo = ''; }
  }
  const rec = { v, ok: !errors.length, at: Date.now(), photo, errors: errors.slice(0, 5) };
  try { await store.put(K.profile, rec); } catch {}
  return { ok: rec.ok, v, applied: true, photo, errors: rec.errors };
}

/* setMyProfilePhoto takes a new upload only (a JPG, as multipart), so the
   picture is fetched from the site — public/bot-avatar.jpg, the map's P
   bubble — and sent on as a file. */
async function ensurePhoto(env, store) {
  const bot = await me(env, store);
  const have = await tg(env, 'getUserProfilePhotos', { user_id: bot.id, limit: 1 });
  if (have && have.total_count > 0) return 'theirs';
  const r = await tfetch(site(env) + '/bot-avatar.jpg', {}, 10000);
  if (!r.ok) throw new Error('avatar ' + r.status);
  const form = new FormData();
  form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
  form.append('avatar', new Blob([await r.arrayBuffer()], { type: 'image/jpeg' }), 'avatar.jpg');
  const res = await tfetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/setMyProfilePhoto', {
    method: 'POST', body: form,
  }, 20000);
  let j = null;
  try { j = await res.json(); } catch { /* below */ }
  if (!j || !j.ok) {
    const e = new Error('setMyProfilePhoto: ' + ((j && j.description) || res.status));
    e.description = (j && j.description) || '';
    throw e;
  }
  return 'ours';
}

/* ============================================================ formatting */

export function fmtUsd(n) {
  n = num(n);
  if (n <= 0) return '—';
  if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e4) return '$' + Math.round(n).toLocaleString('en-US');
  return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/* Token amounts: 11,453,237.88 for the big ones, sensible decimals below. */
export function fmtQty(n) {
  n = num(n);
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return n.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

export function fmtSol(n) {
  n = num(n);
  return n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toFixed(4);
}

/* One emoji per `step` dollars, plus one so the smallest buy still shows one.
   Capped, because a whale buy that renders as four hundred emoji is a wall,
   not a signal. */
export function emojiRow(usd, emoji = '🟢', step = 20) {
  const n = clamp(1 + Math.floor(num(usd) / Math.max(1, num(step) || 20)), 1, 30);
  return tgEsc(emoji).repeat(n);
}

/* The alert. HTML caption plus inline keyboard.

   Header emoji says what kind of buy it was — 🆕 a new holder, 🐋 four
   figures, 🟢 otherwise. Everything from the token is escaped; every link is
   validated. */
/* Where a token's buttons go, by chain. Solana: pump.fun or DexScreener,
   Buy through the referral when one is set, else our /swap page. EVM:
   DexScreener, and Buy on our /swap page too — Relay routes Base, Ethereum
   and Robinhood Chain there, with our fee, where Uniswap earned nothing and
   had no Robinhood Chain at all. */
export function tokenLinks(env, g, token = {}) {
  const origin = site(env);
  const net = CHAINS[g.chain];
  if (net) {
    const a = String(g.token || token.addr || '');
    const chart = 'https://dexscreener.com/' + net.dex + '/' + encodeURIComponent(a);
    const sym = clean(token.sym || g.sym || '', 12);
    return {
      chart,
      buy: swapPath(g.chain, a) ? origin + swapPath(g.chain, a) : chart,
      bubble: g.chain === 'ethereum' || !sym ? origin + '/?source=trending' : origin + '/s/' + encodeURIComponent(sym) + '?source=' + g.chain,
      boost: origin + '/?boost=' + encodeURIComponent(a),
    };
  }
  const mint = token.mint || g.mint;
  return {
    chart: token.grad === false ? 'https://pump.fun/coin/' + encodeURIComponent(mint) : 'https://dexscreener.com/solana/' + encodeURIComponent(mint),
    buy: buyOrSwap(env, origin, mint),
    bubble: origin + '/s/' + encodeURIComponent(mint),
    boost: origin + '/?boost=' + encodeURIComponent(mint),
  };
}

/* Buy size in the bubble style: a name and a ten-step meter on a log scale,
   so a $20 buy and a $20,000 one both read at a glance — where a row of
   emoji runs off the screen at the top and says almost nothing at the
   bottom, and looks the same in every buy bot's alert. */
export const TIERS = [[10000, '🐋', 'WHALE'], [2500, '🦈', 'SHARK'], [500, '🐬', 'DOLPHIN'], [100, '🐟', 'FISH'], [0, '🦐', 'SHRIMP']];
export function buyTier(usd) { const u = num(usd); return TIERS.find(t => u >= t[0]) || TIERS[TIERS.length - 1]; }
export function buyMeter(usd) {
  const u = num(usd);
  const n = u > 0 ? clamp(Math.round(Math.log10(u) * 2.2 - 0.6), 1, 10) : 0;
  /* full-height blocks: they take the text's own colour on light and dark
     themes alike, where the thinner ▰▱ drew small and faint on desktop */
  return '█'.repeat(n) + '░'.repeat(10 - n);
}
/* numbers as people say them: 0.5 SOL, not 0.5000; 11.45M tokens, not
   11,453,237.88 */
const trimZ = s => s.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
export function solShort(n) {
  n = num(n);
  return trimZ(n >= 100 ? n.toFixed(1) : n >= 10 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toFixed(4));
}
export function qtyShort(n) {
  n = num(n);
  if (n >= 1e9) return trimZ((n / 1e9).toFixed(2)) + 'B';
  if (n >= 1e6) return trimZ((n / 1e6).toFixed(2)) + 'M';
  if (n >= 1e3) return Math.round(n).toLocaleString('en-US');
  if (n >= 1) return trimZ(n.toFixed(2));
  return n > 0 ? n.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : '0';
}

/* A whale, by the group's own measure ($5,000 unless it picked another in
   ⚙️ Settings → 🐋 Whale buys): the headline says so, the alert carries the
   group's whale media when it set one, and the bot reacts with 🐳. */
export const WHALES = [1000, 2500, 5000, 10000, 25000];
export const whaleAt = (g = {}) => (WHALES.includes(num(g.whaleMin)) ? num(g.whaleMin) : 5000);

/* The bot reacts to its own alert on the buys worth looking up for, with
   Telegram's big animation — it plays full size for everyone watching the
   chat (setMessageReaction, is_big). A whale gets 🐳, a top trader or a top
   caller 💯, four figures 🔥; everything else nothing, so it stays an event.
   Groups can switch it off. */
export function buyReaction({ usd, smart = null, caller = null, group = {} }) {
  if (group.react === false) return '';
  if (num(usd) >= whaleAt(group)) return '🐳';
  if ((smart && smart.rank) || (caller && caller.rank)) return '💯';
  if (num(usd) >= 1000) return '🔥';
  return '';
}

/* Two styles. `classic` (the default — "I like the old look", 2026-10-02): the size of the buy
   by name and meter, the numbers in a quote block, the token's place on the
   map — kept one tap away in ⚙️ Settings → 🎨 Style. `classic`: the format
   the communities know from Bobby and the rest, one emoji per $step, with
   the whale headline, whale media and the reaction on top. Both print the same facts and the same
   escaped strings; only the layout differs. */
export function formatBuy({ buy, token, group, solUsd, botName, env = {}, test = false, ad = null, smart = null, caller = null, rank = null }) {
  const usd = buy.usd != null ? num(buy.usd) : num(buy.sol) * num(solUsd);
  const sym = clean(token.sym || group.sym || '?', 12);
  const net = CHAINS[group.chain];
  /* what it was paid in: the chain's own coin, or the dollars a buyer used */
  const native = buy.pay || (net ? net.native : 'SOL'), paidAmt = buy.pay ? num(buy.paid) : num(buy.sol);
  const links = tokenLinks(env, group, token);
  const bubble = group.style === 'bubble';

  /* only a hash or an address of the chain's own shape becomes a link */
  const sig = String(buy.sig || '');
  const txUrl = net && /^0x[0-9a-fA-F]{64}$/.test(sig) ? `${net.explorer}/tx/${sig}`
    : !net && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig) ? `https://solscan.io/tx/${sig}` : '';
  const walletUrl = net && isEvmAddr(buy.buyer) ? `${net.explorer}/address/${buy.buyer}`
    : !net && buy.buyer && isMint(buy.buyer) ? `https://solscan.io/account/${buy.buyer}` : '';

  /* The buyer is one of pump.fun's top traders by realized profit — the
     line no other buy bot can print (src/smartset.mjs). */
  const tags = [], short = [];
  if (smart && smart.rank) {
    const who = smart.xh && /^\w{1,15}$/.test(smart.xh) ? '@' + smart.xh : clean(smart.name || '', 20);
    tags.push(`🧠 <b>SMART BUY</b> — ${tgEsc(who)}, #${Math.floor(smart.rank)} on pump.fun ${tgEsc(smart.when || '')} by profit banked (+${fmtUsd(smart.realized)})`);
    short.push(`🧠 <b>Smart buy</b> · ${tgEsc(who)} · #${Math.floor(smart.rank)} on pump.fun ${tgEsc(smart.when || '')} · +${fmtUsd(smart.realized)} banked`);
  }
  /* The KOL line: the buyer is one of the week's top callers on pump.fun —
     the Calls tab's own ranking, whose calls reach 2× most reliably. Their
     followers watch what they buy; a group seeing that line is seeing why. */
  if (caller && caller.rank) {
    const who = caller.xh && /^\w{1,15}$/.test(caller.xh) ? '@' + caller.xh : clean(caller.name || '', 20);
    const hit = caller.hit2 != null && isFinite(+caller.hit2) && caller.n > 0 ? ` — ${Math.round(+caller.hit2 * 100)}% of their ${Math.floor(caller.n)} calls hit 2×` : '';
    tags.push(`📣 <b>TOP CALLER BUY</b> — ${tgEsc(who)}, #${Math.floor(caller.rank)} caller on pump.fun this week${tgEsc(hit)}`);
    const rec = caller.hit2 != null && isFinite(+caller.hit2) && caller.n > 0 ? ` · ${Math.round(+caller.hit2 * 100)}% of ${Math.floor(caller.n)} calls hit 2×` : '';
    short.push(`📣 <b>Top caller</b> · ${tgEsc(who)} · #${Math.floor(caller.rank)} this week${tgEsc(rec)}`);
  }

  const s = group.socials || {};
  const socials = [okUrl(s.web) && `<a href="${attr(s.web)}">Web</a>`, okUrl(s.x) && `<a href="${attr(s.x)}">𝕏</a>`,
    okUrl(s.tg) && `<a href="${attr(s.tg)}">TG</a>`].filter(Boolean);
  const paid = ad && okUrl(ad.url);
  const lines = [];
  if (bubble) {
    /* Seven lines where the classic alert takes twelve: what was bought and
       for how much on top, how big that is on the meter, who bought it when
       it matters, the receipt in a quote block, and the map. No "by @bot"
       line — Telegram already shows who posted it. */
    const [, te, tn] = buyTier(usd);
    const amount = usd > 0 ? fmtUsd(usd) : solShort(paidAmt) + ' ' + native;
    lines.push(`${te} <b>${tgEsc(sym)} BUY</b> · <b>${amount}</b>${test ? ' · <i>test</i>' : ''}`);
    lines.push(`<b>${buyMeter(usd)}</b> ${tn}`);
    lines.push(...short);
    const facts = [`${solShort(paidAmt)} ${native} → <b>${qtyShort(buy.tokens)} ${tgEsc(sym)}</b>`];
    const more = [num(token.mcap) > 0 && `MCap <b>${fmtUsd(token.mcap)}</b>`, buy.newHolder && '🆕 New holder'].filter(Boolean);
    if (more.length) facts.push(more.join(' · '));
    const refs = [txUrl && `<a href="${txUrl}">Tx</a>`, walletUrl && `<a href="${walletUrl}">Buyer</a>`, ...socials];
    if (refs.length) facts.push(refs.join(' · '));
    lines.push('<blockquote>' + facts.join('\n') + '</blockquote>');
    if (paid) lines.push(`📢 <b>Ad</b> · <a href="${attr(ad.url)}">${tgEsc(clean(ad.title || '', 22))}</a>${ad.name ? ' — ' + tgEsc(clean(ad.name, 32)) : ''}`);
    const place = rank && rank.rank > 0 && rank.rank <= 50 ? `#${Math.floor(rank.rank)} trending on pumpbubble` : `${tgEsc(sym)} on pumpbubble`;
    const foot = [`🫧 <a href="${links.bubble}">${place}</a>`];
    if (!paid && botName) foot.push(`<a href="https://t.me/${tgEsc(botName)}?start=ads">📢 Your token here</a>`);
    lines.push(foot.join(' · '));
  } else {
    const whale = usd >= whaleAt(group);
    const hdr = whale ? '🐳' : usd >= 1000 ? '🐋' : buy.newHolder ? '🆕' : '🟢';
    lines.push(`${test ? '🧪 <b>TEST</b> · ' : ''}${hdr} | <b>${tgEsc(sym)} ${whale ? 'WHALE BUY' : 'BUY'}!</b>`);
    if (botName) lines.push(`<i>by @${tgEsc(botName)}</i>`);
    lines.push(...tags);
    lines.push('');
    lines.push(emojiRow(usd, group.emoji, group.step));
    lines.push('');
    lines.push(`🔷 <b>${native}</b> ${fmtSol(paidAmt)}${usd > 0 && !buy.pay ? ` (${fmtUsd(usd)})` : ''}`);
    const tx = txUrl ? ` (<a href="${txUrl}">Tx</a>)` : '';
    lines.push(`🪙 <b>${tgEsc(sym)}</b> ${fmtQty(buy.tokens)}${tx}`);
    const wallet = walletUrl ? ` (<a href="${walletUrl}">Wallet</a>)` : '';
    /* EVM buys do not know whether the wallet held before; say only what is known */
    if (buy.newHolder === undefined) { if (wallet) lines.push(`🔎 <b>Buyer:</b>${wallet}`); }
    else lines.push(`🔎 <b>Position:</b> ${buy.newHolder ? 'New Holder' : 'Holder'}${wallet}`);
    if (num(token.mcap) > 0) lines.push(`📈 <b>MCap:</b> ${fmtUsd(token.mcap)}`);
  }

  if (!bubble) {
    if (socials.length) lines.push(`📣 <b>Socials:</b> ${socials.join(' | ')}`);
    lines.push('');
    /* The sponsored line: a paid token (its ticker, its own page — never text
       or a link somebody typed), or, while the slot is unsold, the slot selling
       itself — the same idea as the rail's empty pitch. */
    if (paid) {
      lines.push(`📣 <b>Ad:</b> <a href="${attr(ad.url)}">${tgEsc(clean(ad.title || '', 22))}</a>${ad.name ? ' — ' + tgEsc(clean(ad.name, 32)) : ''}`);
    } else if (botName) {
      lines.push(`📣 <a href="https://t.me/${tgEsc(botName)}?start=ads">Your token here, under every buy</a>`);
    }
    /* where the token sits on the map right now, when it is on the trending tab */
    const place = rank && rank.rank > 0 && rank.rank <= 50 ? `#${Math.floor(rank.rank)} trending on` : `${tgEsc(sym)} on`;
    lines.push(`🫧 <a href="${links.bubble}">${place} the bubble map</a>`);
  }

  /* Chart goes to a chart; Buy through the referral where one is configured
     and to our own swap page when not — a button that says Buy and does nothing
     is worse than no button. */
  const keyboard = {
    inline_keyboard: [
      [{ text: '📊 Chart', url: links.chart }, { text: '🫧 Bubble', url: links.bubble }],
      /* Boost opens the purchase inside the bot when we know its name — the
         person tapping is already in Telegram */
      [{ text: '💲 Buy', url: links.buy }, { text: '⚡ Boost', url: botName && /^\w+$/.test(botName)
        ? 'https://t.me/' + botName + '?start=boost_' + (group.token || token.mint || group.mint) : links.boost }],
    ],
  };
  return { caption: lines.join('\n'), keyboard };
}

/* ================================================================ config */

let groupMem = new Map();          // chatId -> {at, v}
export async function getGroup(store, chatId) {
  const hit = groupMem.get(chatId);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  let v = null;
  try { v = await store.get(K.group(chatId)); } catch {}
  groupMem.set(chatId, { at: Date.now(), v });
  return v;
}

export async function putGroup(store, chatId, cfg) {
  await store.put(K.group(chatId), cfg);
  groupMem.set(chatId, { at: Date.now(), v: cfg });
  /* On one list or the other. What posts, counts or sells reads `groups`, so a
     paused group is on none of it without anybody having to remember to ask. A
     list that cannot be read is an error, never an empty one to write over. */
  for (const [key, on] of [[K.groups, !cfg.off], [K.paused, !!cfg.off]]) {
    const ids = (await store.get(key)) || [];
    if (ids.includes(chatId) !== on) await store.put(key, on ? [...ids, chatId] : ids.filter(id => id !== chatId));
  }
}

async function addTracking(store, mint, pool, chatId) {
  let chats = [];
  try { chats = (await store.get(K.mint(mint))) || []; } catch {}
  if (!chats.includes(chatId)) { chats.push(chatId); await store.put(K.mint(mint), chats); }
  let list = [];
  try { list = (await store.get(K.mints)) || []; } catch {}
  const row = list.find(r => r.mint === mint);
  if (!row) { list.push({ mint, pool: pool || '' }); await store.put(K.mints, list); }
  else if (pool && row.pool !== pool) { row.pool = pool; await store.put(K.mints, list); }
  mintsMem = { at: 0, v: null };
}

async function dropTracking(store, mint, chatId) {
  let chats = [];
  try { chats = (await store.get(K.mint(mint))) || []; } catch {}
  chats = chats.filter(c => c !== chatId);
  await store.put(K.mint(mint), chats.length ? chats : null);
  if (!chats.length) {
    let list = [];
    try { list = (await store.get(K.mints)) || []; } catch {}
    const next = list.filter(r => r.mint !== mint);
    if (next.length !== list.length) await store.put(K.mints, next);
  }
  mintsMem = { at: 0, v: null };
}

export async function removeGroup(store, chatId) {
  const g = await getGroup(store, chatId);
  if (g && g.mint) await dropTracking(store, g.mint, chatId);
  await store.put(K.group(chatId), null);
  groupMem.set(chatId, { at: Date.now(), v: null });
  for (const key of [K.groups, K.paused]) {
    let ids = [];
    try { ids = (await store.get(key)) || []; } catch {}
    const next = ids.filter(id => id !== chatId);
    if (next.length !== ids.length) await store.put(key, next);
  }
}

/* ------------------------------------------------- limits (src/limits.mjs) */
export const limits = async store => cleanLimits(await store.get(LIMITS_KEY));
export async function putLimits(store, l) { const v = cleanLimits({ ...l, at: Date.now() }); await store.put(LIMITS_KEY, v); return v; }

/* The arena keeps a seat, and a right to win, for a coin whose group runs the
   bot. When the last such group is paused or gone, both end. */
async function dropHome(ctx, g, id) {
  const key = g && (g.token || g.mint);
  if (!key || !ctx.arena) return;
  const ids = ((await ctx.store.get(K.groups)) || []).filter(x => x !== id), cfgs = await configs(ctx.store, ids);
  if (!cfgs.some(x => x && !x.off && (x.token || x.mint) === key)) await ctx.arena('home', { drop: [key] }).catch(() => null);
}

/* Paused: the bot stays and says nothing, and the coin is not read for this
   group any more — which is the point, because the reading is what costs. */
export async function pauseGroup(ctx, id, why = 'op') {
  const { store } = ctx, g = await store.get(K.group(id));
  if (!g || !(g.mint || g.token)) return { ok: false, error: 'no coin is set up in that group' };
  const { keep, ...was } = g, off = { ...was, off: why, offAt: Date.now() };
  await putGroup(store, id, off);
  const r = await untrackOld(ctx, id, g, '');
  if (r && r.meta) await putGroup(store, id, { ...off, watch: r.meta });          // an EVM coin's pools, or coming back would need DexScreener
  await resync(ctx);
  await dropHome(ctx, g, id);
  return { ok: true, status: 'paused' };
}
export async function resumeGroup(ctx, id, { keep = false } = {}) {
  const { store } = ctx, g = await store.get(K.group(id));
  if (!g || !(g.mint || g.token)) return { ok: false, error: 'no coin is set up in that group' };
  const { off, offAt, watch, ...on } = g;
  if (isChain(g.chain) && g.token) {
    const r = ctx.evm ? await ctx.evm(g.chain, 'track', { token: g.token, chatId: id, ...(watch ? { meta: watch } : {}) }).catch(e => ({ error: String((e && e.message) || e) })) : null;
    if (!r || !r.ok) return { ok: false, error: 'its coin could not be watched again (' + ((r && r.error) || 'no answer') + '). An admin there can paste the address to set it up anew.' };
  } else await addTracking(store, g.mint, g.pool, id);
  await putGroup(store, id, { ...on, ...(keep ? { keep: 1 } : {}) });
  if (ctx.sol && g.mint) await ctx.sol('track').catch(() => null);
  await resync(ctx);
  return { ok: true, status: 'tracking' };
}

/* Out of the group, from the console. Blocked first when that was asked, so
   nobody can add it back in between. */
export async function leaveGroup(ctx, id, { block = false, title = '', by = null } = {}) {
  const { env, store } = ctx;
  if (block) await putLimits(store, withBlock(await limits(store), { id, title, by }));
  await release(ctx, id, { take: 15 });                     // its captcha goes with it; who is left is unmuted by Telegram within the week
  try { await tg(env, 'leaveChat', { chat_id: id }); }
  catch (e) {
    const why = String((e && (e.description || e.message)) || '').replace(/bot\d+:[\w-]+/g, 'bot…').slice(0, 160);
    if (!LEFT_GROUP.test(why)) return { ok: false, error: 'Telegram did not take the bot out: ' + (why || 'no answer') };
  }
  if (ctx.audience) await ctx.audience('seenGroup', { group: { id, title, status: 'left', byName: 'you, from the console' } }).catch(() => null);
  const g = await store.get(K.group(id));
  await untrackOld(ctx, id, g, '');
  await removeGroup(store, id);
  await resync(ctx);
  await dropHome(ctx, g, id);
  return { ok: true, status: 'removed' };
}

/* Before a group is set up: is it allowed to be? Says so itself when not. The
   operator's pause and a block hold; a group paused for its size is counted
   again now, which is what pasting the address again is for. */
async function barred(ctx, msg) {
  const { env, store } = ctx, chatId = msg.chat.id, l = await limits(store).catch(() => cleanLimits(null));
  if (blockedGroup(l, chatId)) { await tg(env, 'leaveChat', { chat_id: chatId }).catch(() => null); return true; }
  const g = await getGroup(store, chatId);
  if ((msg.from && blockedUser(l, msg.from.id)) || (g && g.off === 'op')) { await say(env, chatId, pausedText(community(env))); return true; }
  if (!g || g.off !== 'small' || !(l.min > 0)) return false;
  const n = await tg(env, 'getChatMemberCount', { chat_id: chatId }).then(num, () => null);
  const paid = new Map(await paidKeys(store).catch(() => [])).has(g.token || g.mint);
  if (n === null || sizeStep(g, n, { min: l.min, paid }) === 'back') return false;
  await say(env, chatId, smallText(n, l.min));
  return true;
}

/* A group that became a supergroup has a new id. Telegram says so once, in an
   update; if that update was lost, every alert is refused with the new id in
   the refusal, and the group moves then (sendAlert). */
export async function moveGroup(store, from, to) {
  const g = await getGroup(store, from);
  if (!g || !(num(to) < 0) || from === to) return null;
  const v = { ...g, chatId: to };
  await putGroup(store, to, v);
  await removeGroup(store, from);
  if (g.mint && !g.off) await addTracking(store, g.mint, g.pool, to);
  return v;
}

/* What a group chose for itself, kept when /setup runs again — its links and
   pictures only on the same token, or the new token's buys would carry the old
   one's. Every choice is named here once: the two setups each had a list of
   their own, and the style, the reactions, the buy card and the whale settings
   were on neither, so running /setup again quietly reset them. */
export function keptChoices(prev, same) {
  const p = prev || {}, out = { emoji: p.emoji || '🟢', step: p.step || 20, minBuy: p.minBuy || 0, media: (same && p.media) || null };
  for (const k of ['guard', 'style', 'react', 'card', 'whaleMin', 'thread', 'wars', 'news']) if (p[k] !== undefined) out[k] = p[k];
  if (same && p.whaleMedia) out.whaleMedia = p.whaleMedia;
  return out;
}

/* The tokens groups follow ([{mint, pool}]), kept half a minute per isolate.
   A failed read is not an empty list: it keeps the last good one, or says
   `failed` — an empty list that was really a KV error is how a sync could
   strip every group's token from the feed. `fresh` skips the half minute
   (the Solana watcher, poked by /setup). */
let mintsMem = { at: 0, v: null };
export async function tracked(store, fresh = false) {
  if (!fresh && mintsMem.v && Date.now() - mintsMem.at < 30_000) return mintsMem.v;
  let list;
  try { list = (await store.get(K.mints)) || []; }
  catch {
    if (mintsMem.v) { mintsMem.at = Date.now() - 25_000; return mintsMem.v; }
    return { list: [], set: new Set(), failed: true };
  }
  const v = { list, set: new Set(list.map(r => r.mint)) };
  mintsMem = { at: Date.now(), v };
  return v;
}

/* What Helius should watch, and whether every read behind it worked. The
   groups' tokens and the followed wallets, only when Helius delivers
   (SOL_BUYS=helius) — by default the Solana watcher reads both
   (src/solwatch.mjs), and Helius delivering them too would say everything
   twice and spend credits on the busiest addresses there are. */
async function watchSet(store, audience = null, env = {}) {
  /* polled (the default): the Solana watcher reads the followed wallets too
     (src/solwallets.mjs), so Helius has nothing left to deliver and a webhook
     from before is taken down */
  if (solPolling(env)) return { addrs: [], partial: false };
  const out = [];
  let partial = false;
  if (!solPolling(env)) {
    const t = await tracked(store);
    if (t.failed) partial = true;
    for (const r of t.list) { out.push(r.mint); if (r.pool) out.push(r.pool); }
  }
  /* the wallet tracker: every wallet somebody follows, and pump.fun's top
     traders while anyone follows them as a group or a channel posts them */
  if (audience) {
    try { out.push(...((await audience('wallets')).list || [])); } catch { partial = true; }
    try {
      const fans = (await audience('smartFans')).list || [];
      let channel = null;
      try { channel = await store.get(K.channel); } catch { partial = true; }
      if (fans.length || channel) out.push(...topSmart(await smartWallets()).keys());
    } catch { partial = true; }
  }
  return { addrs: [...new Set(out)], partial };
}

export async function watchAddresses(store, audience = null, env = {}) {
  return (await watchSet(store, audience, env)).addrs;
}

/* The one way the Helius webhook changes: from a complete read only (a
   failed read must never strip or delete it), and only when the set differs
   from the one it was last given — the hash is kept with its id — or when
   there is nothing left to watch and a webhook still exists. */
export async function syncHelius(env, store, audience = null) {
  try {
    const { addrs, partial } = await watchSet(store, audience, env);
    if (partial) return { ok: false, error: 'watch list read failed — left as it was' };
    let saved = null;
    try { saved = await store.get(HELIUS_KEY); } catch { return { ok: false, error: 'could not read the webhook record' }; }
    const has = !!(saved && saved.id);
    if (!addrs.length && !has) return { ok: true, addresses: 0 };
    if (addrs.length && has && saved.h === addrHash(addrs)) return { ok: true, addresses: addrs.length, unchanged: true };
    return await syncWebhook(env, store, site(env), addrs);
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

/* The pool and the socials. Some routers list only the pool in a swap's
   accounts, so the pool is watched alongside the mint; a bonding-curve token
   has no pool yet and the mint alone is in every one of its trades.

   **pump.fun's own record first.** The first /setup in a real group asked
   DexScreener only, DexScreener answered the Worker 429 (it does that to
   Cloudflare's shared egress — see CLAUDE.md), and a token that had graduated
   to PumpSwap was set up with no pool and announced as "bonding curve".
   pump.fun names the pool itself (`pump_swap_pool`) and the socials the
   creator entered, and it answers the Worker. DexScreener only fills gaps. */
async function poolAndSocials(mint) {
  let pool = '';
  const socials = {};
  try {
    const c = await pumpCoin(mint, 8000);
    if (c && c.complete) {
      const p = c.pump_swap_pool || c.pool_address || c.raydium_pool || '';
      if (isMint(p)) pool = p;
    }
    if (c) {
      const web = okUrl(c.website), x = okUrl(c.twitter), t = okUrl(c.telegram);
      if (web) socials.web = web;
      if (x) socials.x = x;
      if (t) socials.tg = t;
    }
  } catch { /* Jupiter, then DexScreener, below */ }
  if (pool && socials.x) return { pool, socials };
  /* pump.fun refuses servers since 2026-11-13: Jupiter's row names the
     graduated pool and the creator's links (src/jupfeed.mjs), and is asked
     before DexScreener, which refuses the Worker often */
  try {
    const j = (await jupByMint([mint])).get(mint);
    if (j) {
      if (!pool && isMint(String(j.graduatedPool || ''))) pool = String(j.graduatedPool);
      const web = okUrl(j.website), x = okUrl(j.twitter), t = okUrl(j.telegram);
      if (web && !socials.web) socials.web = web;
      if (x && !socials.x) socials.x = x;
      if (t && !socials.tg) socials.tg = t;
    }
  } catch { /* DexScreener below */ }
  if (pool && socials.x) return { pool, socials };
  const dex = await dexPoolAndSocials(mint);
  return { pool: pool || dex.pool, socials: { ...dex.socials, ...socials } };
}

async function dexPoolAndSocials(mint) {
  try {
    const r = await tfetch(DEXS + '/latest/dex/tokens/' + encodeURIComponent(mint), {
      headers: { accept: 'application/json' },
    }, 9000);
    const j = await r.json();
    const pairs = ((j && j.pairs) || []).filter(p => p.chainId === 'solana')
      .sort((a, b) => num(b.liquidity && b.liquidity.usd) - num(a.liquidity && a.liquidity.usd));
    const p = pairs[0];
    if (!p) return { pool: '', socials: {} };
    const info = p.info || {};
    const socials = {};
    const web = (info.websites || []).map(w => okUrl(w && w.url)).find(Boolean);
    if (web) socials.web = web;
    for (const s of info.socials || []) {
      const u = okUrl(s && s.url);
      if (!u) continue;
      if (s.type === 'twitter' && !socials.x) socials.x = u;
      if (s.type === 'telegram' && !socials.tg) socials.tg = u;
    }
    return { pool: isMint(p.pairAddress) ? p.pairAddress : '', socials };
  } catch { return { pool: '', socials: {} }; }
}

/* ================================================================ updates */

const HELP = [
  '🫧 <b>pumpbubble buy bot</b>',
  '',
  '<b>Admins</b>',
  '/setup <code>&lt;contract address&gt;</code> — post every buy of a token: Solana, Base, Ethereum or Robinhood Chain (in a new group, pasting the address is enough)',
  '/settings — buttons for the picture or GIF on buys, emoji, minimum buy, links, and 🛡 Guard: the join captcha (on by default), welcome, clean joins',
  '/test — post a sample alert',
  '/welcome <code>text</code> — the welcome message; {name}, {group}, {sym} fill in',
  '/stop — stop posting here (asks first)',
  '',
  '<b>Everyone</b>',
  '/wars — Buy wars: which community has the most buyers today',
  '/tap — the token in Tap wars: free taps win an ad slot or a golden bubble on the map',
  '/status — what this group is tracking',
  '/boost, /ads — make the token gold on the map, or advertise it (in a private chat with me)',
  '',
  'Also for admins: /emoji 🟢 · /step 20 (dollars per emoji) · /minbuy 10k · /web, /x, /tg <code>&lt;url&gt;</code> · a photo, GIF or video with /media as its caption.',
  'A 0x address that trades on more than one chain: <code>/setup 0x… base</code>.',
].join('\n');

const adminMem = new Map();       // chat:user -> {at, ok}
async function isAdmin(env, msg) {
  const chat = msg.chat, from = msg.from;
  /* An anonymous admin posts as the group itself. */
  if (msg.sender_chat && msg.sender_chat.id === chat.id) return true;
  if (!from) return false;
  const key = chat.id + ':' + from.id;
  const hit = adminMem.get(key);
  if (hit && Date.now() - hit.at < 300_000) return hit.ok;
  /* a lookup that failed says nothing about the person: asked once more, and
     never remembered — it used to lock a real admin out for five minutes */
  for (let i = 0; i < 2; i++) {
    try {
      const m = await tg(env, 'getChatMember', { chat_id: chat.id, user_id: from.id });
      const ok = !!m && (m.status === 'creator' || m.status === 'administrator');
      adminMem.set(key, { at: Date.now(), ok });
      if (adminMem.size > 5000) adminMem.delete(adminMem.keys().next().value);
      return ok;
    } catch { /* once more */ }
  }
  return false;
}

/* `env.TG_THREAD` is set for one update only (inTopic): in a group with
   topics, the answer belongs in the topic the command came from. */
const say = (env, chatId, text, extra = {}) => tg(env, 'sendMessage', {
  chat_id: chatId, text, parse_mode: 'HTML',
  link_preview_options: { is_disabled: true }, ...(env.TG_THREAD ? { message_thread_id: env.TG_THREAD } : {}), ...extra,
}).catch(() => null);
const topicOf = msg => (msg && msg.is_topic_message && num(msg.message_thread_id) > 0 ? num(msg.message_thread_id) : 0);
const inTopic = (ctx, msg) => (topicOf(msg) ? { ...ctx, env: { ...ctx.env, TG_THREAD: topicOf(msg) } } : ctx);

/* Commands arrive as "/setup", "/setup@botname", or "/setup arg". `to` is the
   bot it was addressed to, when it was. */
export function command(text) {
  const m = String(text || '').match(/^\/([a-z_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i);
  return m ? { cmd: m[1].toLowerCase(), arg: (m[3] || '').trim(), to: m[2] || '' } : null;
}
/* An admin bot receives every message, commands for other bots included:
   "/stop@OtherBot" from an admin used to stop our alerts, and "/help@OtherBot"
   got our help. */
async function forAnother(ctx, c) {
  if (!c || !c.to) return false;
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  return !!(bot && bot.username) && c.to.toLowerCase() !== bot.username.toLowerCase();
}

export async function handleUpdate(ctx, update) {
  const { env, store } = ctx;
  if (update.my_chat_member) return onMembership(ctx, update.my_chat_member);
  if (update.callback_query) return onCallback(ctx, update.callback_query);
  if (update.chat_member) return onChatMember(ctx, update.chat_member);
  const msg = update.message;
  if (!msg || !msg.chat) return;

  /* A group that became a supergroup gets a new id; carry the config over. */
  if (msg.migrate_to_chat_id) {
    const g = await getGroup(store, msg.chat.id);
    await moveGroup(store, msg.chat.id, msg.migrate_to_chat_id);
    if (g && !g.off && isChain(g.chain) && g.token && ctx.evm) {
      await ctx.evm(g.chain, 'untrack', { token: g.token, chatId: msg.chat.id }).catch(() => null);
      await ctx.evm(g.chain, 'track', { token: g.token, chatId: msg.migrate_to_chat_id }).catch(() => null);
    }
    return;
  }

  const type = msg.chat.type;
  if (type === 'private') return onPrivate(ctx, msg);
  if (type === 'group' || type === 'supergroup') return onGroup(ctx, msg);
}

async function onMembership(ctx, m) {
  const { env, store } = ctx;
  const status = m.new_chat_member && m.new_chat_member.status;
  const chat = m.chat;
  if (!chat || chat.type === 'private') return;
  /* every group that adds the bot is remembered, set up or not, for the
     console: the ones that added it and never ran /setup are the follow-ups */
  if (ctx.audience) {
    const f = m.from || {};
    await ctx.audience('seenGroup', { group: { id: chat.id, title: chat.title, username: chat.username, type: chat.type, status,
      by: f.id, byName: [f.first_name, f.last_name].filter(Boolean).join(' '), byUser: f.username } }).catch(() => null);
  }
  if (status === 'left' || status === 'kicked') {
    /* an EVM token's watcher only notices a gone group when a buy happens —
       a quiet token was polled every few seconds for nobody */
    await untrackOld(ctx, chat.id, await getGroup(store, chat.id), '');
    await removeGroup(store, chat.id);
    await resync(ctx);
    return;
  }
  /* added back by somebody the operator blocked, or to a group that is */
  if (status === 'member' || status === 'administrator') {
    const l = await limits(store).catch(() => null);
    if (l && (blockedGroup(l, chat.id) || (m.from && blockedUser(l, m.from.id) && !(await getGroup(store, chat.id))))) {
      await tg(env, 'leaveChat', { chat_id: chat.id }).catch(() => null);
      return;
    }
  }
  if (status === 'administrator' && ctx.launch && (m.old_chat_member && m.old_chat_member.status) !== 'administrator') {
    const p = await ctx.launch('pending', { chat: chat.id }).catch(() => null);
    if (p && p.ok) await bindGroup(ctx, chat.id, p.mint).catch(() => null);
  }
  if (status === 'administrator') {
    const g = await getGroup(store, chat.id);
    if (g && g.guard && g.guard.auto === 'wait') await captchaNow(ctx, chat, g).catch(() => null);
  }
  if (status === 'member' || status === 'administrator') {
    const old = m.old_chat_member && m.old_chat_member.status;
    if (old === 'left' || old === 'kicked' || !old) {
      await say(env, chat.id,
        '🫧 <b>Thanks for adding me!</b>\n\n'
        + '<b>Admins: paste your token\u2019s contract address here</b> — that is the whole setup '
        + '(or <code>/setup &lt;address&gt;</code>). Solana, Base, Ethereum or Robinhood Chain; I post every buy from then on.\n\n'
        + `Your token also gets ${BOT_BONUS.toLocaleString('en-US')} free taps in Tap wars, and the group a 🛡 captcha for new members. /settings changes or turns off any of it.\n\n`
        + 'Type / to see all my commands.');
    }
  }
}

async function onGroup(ctx0, msg) {
  if (msg.new_chat_members || msg.left_chat_member) return onJoinLeave(ctx0, msg);
  const ctx = inTopic(ctx0, msg);
  const { env, store } = ctx;
  const chatId = msg.chat.id;
  const text = msg.text || msg.caption || '';
  const c = command(text);
  if (await forAnother(ctx, c)) return;

  /* Media becomes the group's buy picture two ways: sent with "/media" as its
     caption, or sent as a reply to the bot's upload prompt (the ⚙️ menu's
     Upload button). Admins only, either way. */
  const hasMedia = !!(msg.photo || msg.animation || msg.video);
  const rt = msg.reply_to_message;
  const toPrompt = hasMedia && !c && rt && rt.from && rt.from.is_bot
    && String(rt.text || '').startsWith(MEDIA_PROMPT);
  const toWhale = hasMedia && !c && rt && rt.from && rt.from.is_bot
    && String(rt.text || '').startsWith(WHALE_PROMPT);
  if (hasMedia && ((c && c.cmd === 'whalemedia') || toWhale)) {
    if (!await isAdmin(env, msg)) return;
    const bot = await me(env, store).catch(() => null);
    if (toWhale && bot && bot.id && rt.from.id !== bot.id) return;
    const g = await getGroup(store, chatId);
    if (!g) return say(env, chatId, 'Run /setup first, then send the media.');
    await putGroup(store, chatId, { ...g, whaleMedia: mediaOf(msg) });
    return say(env, chatId, `🐳 Saved. Every buy of ${fmtUsd(whaleAt(g))} or more will carry this.`, settingsMarkup());
  }
  if (hasMedia && ((c && c.cmd === 'media') || toPrompt)) {
    if (!await isAdmin(env, msg)) return;
    const bot = await me(env, store).catch(() => null);
    if (toPrompt && bot && bot.id && rt.from.id !== bot.id) return;
    const g = await getGroup(store, chatId);
    if (!g) return say(env, chatId, 'Run /setup first, then send the media.');
    await putGroup(store, chatId, { ...g, media: mediaOf(msg) });
    return say(env, chatId, '✅ Saved. Every buy will carry this.', settingsMarkup());
  }
  /* the answer to ⚙️ Min buy → Other */
  if (!c && text && rt && rt.from && rt.from.is_bot && String(rt.text || '').startsWith(MIN_PROMPT)) {
    if (!await isAdmin(env, msg)) return;
    const bot = await me(env, store).catch(() => null);
    if (bot && bot.id && rt.from.id !== bot.id) return;
    const g = await getGroup(store, chatId);
    return g ? setMinBuy(env, store, chatId, g, dollars(text)) : undefined;
  }
  /* A group not set up yet: an admin pasting a contract address is the
     setup, no command to remember. Only while unconfigured, so a set-up
     group's members can share addresses without moving the bot. */
  if (!c) {
    const pasted = text.trim();
    const g = isCA(pasted) ? await getGroup(store, chatId) : null;
    if (isCA(pasted) && (!g || g.off) && await isAdmin(env, msg)) return runSetup(ctx, msg, pasted, '');
    return;
  }

  /* anyone: where the token stands in Tap wars, and the button to tap */
  if (c.cmd === 'tap' || c.cmd === 'taps') {
    const g = await getGroup(store, chatId);
    if (!g) return say(env, chatId, 'Not tracking a token here yet — an admin can paste its contract address.');
    const key = g.token || g.mint;
    const tok = g.token ? { addr: g.token, chain: g.chain, sym: g.sym } : { mint: g.mint, chain: 'solana', sym: g.sym };
    let row = null, need;
    if (ctx.arena) { const st = await ctx.arena('state').catch(() => null); row = st && (st.tokens || []).find(r => String(r.key).toLowerCase() === String(key).toLowerCase()); need = st && st.round && st.round.members; }
    return tapInvite(ctx, chatId, tok, 0, row ? { taps: row.taps, rank: row.rank, lock: row.lock, ...(need ? { members: need } : {}) } : {});
  }

  const ADMIN_CMDS = new Set(['setup', 'emoji', 'step', 'minbuy', 'web', 'x', 'tg', 'stop', 'test', 'media', 'whalemedia', 'settings', 'welcome']);
  /* t.me/<bot>?startgroup=setup_<address> — from a token's card, its page or
     the launch kit: the group is set up for that token the moment an admin
     adds the bot, nothing typed. Telegram delivers it as "/start <payload>". */
  const auto = c.cmd === 'start' && /^setup_([1-9A-HJ-NP-Za-km-z]{32,44}|0x[0-9a-fA-F]{40})$/.exec(c.arg || '');
  if (auto && await isAdmin(env, msg)) return runSetup(ctx, msg, auto[1], '');
  /* startgroup=launch_<code>: the Launch Kit's creator making the token's
     official group — set up, and bound to the token's own /tg link */
  const claim = c.cmd === 'start' && /^launch_([1-9A-HJ-NP-Za-km-z]{12,24})$/.exec(c.arg || '');
  if (claim && await isAdmin(env, msg)) return launchGroup(ctx, msg, claim[1]);
  if (c.cmd === 'wars' || c.cmd === 'war' || c.cmd === 'buywars') return sendWars(ctx, chatId, await getGroup(store, chatId));
  if (c.cmd === 'help' || c.cmd === 'start') return say(env, chatId, HELP);
  /* anyone may buy for the token; the purchase itself happens in private */
  if (c.cmd === 'boost' || c.cmd === 'ads' || c.cmd === 'ad') {
    const g0 = await getGroup(store, chatId);
    const bot = await me(env, store).catch(() => null);
    const ca = g0 && (g0.token || g0.mint);
    if (!bot || !bot.username) return;
    const start = c.cmd === 'boost' ? (ca ? 'boost_' + ca : 'boost') : (ca ? 'ad_' + ca : 'ads');
    return say(env, chatId, c.cmd === 'boost'
      ? '⚡ Golden bubbles on pumpbubble.fun — the token grows past everyone on the map. Pick a size in private:'
      : '📣 Ads: a slot on the map\u2019s rail, or a line under every buy alert in every group I\u2019m in. Pick one in private:',
      { reply_markup: { inline_keyboard: [[{ text: c.cmd === 'boost' ? '⚡ Boost' : '📣 See ad slots', url: 'https://t.me/' + bot.username + '?start=' + start }]] } });
  }
  if (c.cmd === 'status') {
    const g = await getGroup(store, chatId);
    if (!g) return say(env, chatId, 'Not tracking anything here yet. /setup <code>&lt;contract address&gt;</code>');
    if (g.off) {
      const min = (await limits(store).catch(() => ({ min: 0 }))).min, n = g.off === 'small' && min ? await tg(env, 'getChatMemberCount', { chat_id: chatId }).then(num, () => null) : null;
      return say(env, chatId, n === null ? pausedText(community(env)) : smallText(n, min));
    }
    const feed = await feedState(ctx, g);
    return say(env, chatId,
      `Tracking <b>${tgEsc(g.sym)}</b> on ${tgEsc((CHAINS[g.chain] && CHAINS[g.chain].name) || 'Solana')}\n<code>${tgEsc(g.token || g.mint)}</code>\n`
      + (feed ? (feed.ok ? '🟢 Buy alerts are running\n' : FEED_DOWN + '\n') : '')
      + `emoji ${tgEsc(g.emoji)} · step $${num(g.step)} · min buy ${dol(g.minBuy)} · media ${g.media ? g.media.kind : 'none'}`,
      settingsMarkup());
  }
  if (!ADMIN_CMDS.has(c.cmd)) return;
  if (!await isAdmin(env, msg)) return say(env, chatId, 'Admins only.');

  if (c.cmd === 'setup') {
    const [addr = '', wantChain = ''] = c.arg.split(/\s+/);
    if (!isCA(addr)) return say(env, chatId, 'Send the contract address after the command:\n<code>/setup &lt;address&gt;</code>');
    return runSetup(ctx, msg, addr, wantChain);
  }

  const g = await getGroup(store, chatId);
  if (!g && c.cmd === 'stop') {
    if (ctx.audience) await ctx.audience('mute', { id: chatId }).catch(() => null);
    return say(env, chatId, 'No alerts are running here, and I will not post news here either. An admin can paste a contract address any time to start buy alerts.');
  }
  if (!g) return say(env, chatId, 'Run /setup <code>&lt;contract address&gt;</code> first.');
  return groupCommand(ctx, msg, c, g);
}

/* Is the thing that reads this group's trades reading? Null when it cannot be
   asked. A quiet token and a dead feed look the same from inside a group, and
   for days in December they were the second. */
const FEED_DOWN = '⚠️ Buy alerts are down right now — my trade source is not answering. They start again by themselves.';
async function feedState(ctx, g) {
  let s = null;
  try { s = CHAINS[g.chain] ? (ctx.evm ? await ctx.evm(g.chain, 'status') : null) : (ctx.sol && solPolling(ctx.env) ? await ctx.sol('status') : null); } catch { /* not answering */ }
  if (!s) return null;
  return { ok: !!s.okAt && Date.now() - s.okAt < 300_000 };
}

/* The Launch Kit's group: the one-time code becomes the token, the group is
   set up for it (a token seconds old may not be on pump.fun's API yet, so
   it is asked a few times), and the group becomes the token's official one. */
async function launchGroup(ctx, msg, code) {
  const { env } = ctx, chatId = msg.chat.id;
  if (await barred(ctx, msg)) return;
  const r = ctx.launch ? await ctx.launch('useClaim', { code }).catch(() => null) : null;
  if (!r || !r.ok) return say(env, chatId, 'This launch link was used already or has expired. <code>/setup &lt;address&gt;</code> sets me up for any token.');
  for (let i = 0; i < 4 && !(await resolveAnyToken(r.mint, env.IMG_SECRET).catch(() => null)); i++) await new Promise(ok => setTimeout(ok, 2500));
  await runSetup(ctx, msg, r.mint, '');
  return bindGroup(ctx, chatId, r.mint);
}

/* The group becomes what the token's own pumpbubble.fun/tg/<mint> opens: an
   invite link the bot makes, the token's picture as the group's, and a
   pinned welcome. Without admin rights yet, it waits for them. */
export async function bindGroup(ctx, chatId, mint) {
  const { env } = ctx;
  let invite = '';
  try { invite = (await tg(env, 'createChatInviteLink', { chat_id: chatId, name: 'pumpbubble' })).invite_link || ''; } catch { /* not an admin yet */ }
  if (!invite) {
    if (ctx.launch) await ctx.launch('pend', { chat: chatId, mint }).catch(() => null);
    return say(env, chatId, 'Make me an admin (with "Invite users") and this becomes your token\u2019s official group — the Telegram link in its pump.fun page will open it.');
  }
  if (ctx.launch) {
    await ctx.launch('setLinks', { mint, patch: { invite, chat: chatId } }).catch(() => null);
    await ctx.launch('clearPending', { chat: chatId }).catch(() => null);
  }
  const t = await resolveAnyToken(mint, env.IMG_SECRET).catch(() => null);
  const sym = (t && t.sym) || 'TOKEN';
  /* the token's picture as the group's, when the bot may change it */
  try {
    const raw = await pumpCoin(mint).catch(() => null);
    const src = raw && typeof raw.image_uri === 'string' && /^https:\/\//.test(raw.image_uri) ? raw.image_uri : '';
    if (src) {
      const res = await tfetch(src, {}, 8000);
      const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      if (bytes && bytes.length > 100 && bytes.length < 5e6) await tgUpload(env, 'setChatPhoto', { chat_id: chatId }, 'photo', bytes, 'token.png').catch(() => null);
    }
  } catch { /* the group keeps its own picture */ }
  const page = site(env) + '/t/' + mint;
  const sent = await say(env, chatId,
    `\u{1FAE7} <b>The official $${tgEsc(sym)} group</b>\n\n`
    + `The Telegram link on $${tgEsc(sym)}\u2019s pump.fun page opens this group. Buys post here as they happen.\n\n`
    + `<a href="${page}">Token page</a> \u00b7 <a href="https://pump.fun/coin/${mint}">pump.fun</a>`,
    { reply_markup: { inline_keyboard: [[{ text: '\u{1F7E2} Buy $' + sym, url: site(env) + '/swap?mint=' + mint }, { text: '\u{1F4C8} Chart', url: 'https://pump.fun/coin/' + mint }]] } });
  if (sent && sent.message_id) await tg(env, 'pinChatMessage', { chat_id: chatId, message_id: sent.message_id, disable_notification: true }).catch(() => null);
  return sent;
}

/* A setup that broke half-way used to say nothing at all — the webhook
   swallows errors — so an admin could only report that it "does not work".
   Now the group is told which step failed, and the log says it too. */
async function runSetup(ctx, msg, addr, wantChain) {
  const { env } = ctx, chatId = msg.chat.id;
  try {
    if (await barred(ctx, msg)) return;
    return await setupToken(ctx, msg, addr, wantChain);
  } catch (e) {
    const why = String((e && e.message) || e).replace(/bot\d+:[\w-]+/g, 'bot…').slice(0, 200);
    console.log(JSON.stringify({ ev: 'tg-setup-error', chat: chatId, addr, error: why }));
    return say(env, chatId, `⚠️ Setup did not finish: <code>${tgEsc(why)}</code>\n`
      + `Run /setup <code>${tgEsc(addr)}</code> in a minute — if it fails again, tell us in <a href="${community(env)}">our Telegram group</a>.`);
  }
}

async function setupToken(ctx, msg, addr, wantChain) {
  const { env, store } = ctx;
  const chatId = msg.chat.id;
  {
    if (isEvmAddr(addr)) return setupEvm(ctx, msg, addr.toLowerCase(), wantChain.toLowerCase());
    const t = await resolveAnyToken(addr, env.IMG_SECRET);
    if (!t) return say(env, chatId, 'No token found at that address.');
    if (t.chain && t.chain !== 'solana') return say(env, chatId, 'Buy alerts are Solana-only for now.');
    const { pool, socials } = await poolAndSocials(addr);
    const prev = await getGroup(store, chatId);
    await untrackOld(ctx, chatId, prev, 'solana:' + addr);
    /* Switching to a different token keeps the group's own choices (emoji,
       step, minimum, the guard) and drops what belonged to the old token —
       its links and its picture — or the new token's buys would link to the
       old one's X account. Re-running /setup on the same token keeps it all. */
    const same = !!(prev && prev.mint === addr);
    const cap = await captchaAtSetup(ctx, msg.chat, prev);
    const cfg = {
      chatId, mint: addr, pool, chain: 'solana', token: '',
      sym: clean(t.sym, 12), name: clean(t.name, 48),
      /* a link the admins set themselves wins over the token's own */
      socials: { ...socials, ...(same && prev.socials || {}) },
      ...keptChoices(prev, same), ...(cap.guard ? { guard: cap.guard } : {}),
      ...(topicOf(msg) ? { thread: topicOf(msg) } : {}),
      by: msg.from && msg.from.id, at: Date.now(), ...sinceSet(prev),
    };
    await putGroup(store, chatId, cfg);
    await addTracking(store, addr, pool, chatId);
    /* polled (the default): wake the Solana watcher so the first buy lands in
       seconds, not on its next read of the list; Helius has nothing to do */
    const polled = solPolling(env);
    if (polled && ctx.sol) await ctx.sol('track').catch(() => null);
    const sync = polled ? { ok: true } : await resync(ctx);
    const tapTok = { mint: addr, chain: 'solana', sym: cfg.sym, name: cfg.name, img: t.img || '', mcap: t.mcap || 0 };
    const gift = await tapHeadStart(ctx, tapTok, chatId);
    const feed = polled ? await feedState(ctx, cfg) : null;
    const warn = sync && sync.ok ? (feed && !feed.ok ? '\n\n' + FEED_DOWN : '') : `\n\n⚠️ Saved, but the buy feed could not be registered: ${tgEsc(sync && sync.error || 'unknown')}`;
    /* graduation comes from pump.fun's own flag, not from whether a pool
       lookup happened to answer */
    const out = await say(env, chatId,
      `✅ Tracking <b>${tgEsc(cfg.sym)}</b> — ${tgEsc(cfg.name)}\n`
      + `MCap ${fmtUsd(t.mcap)} · ${t.grad === false ? 'bonding curve' : 'graduated'}\n\n`
      + 'Every buy will post here. Set the picture, emoji and minimum buy with the buttons below.\n'
      + `⚔️ Once a day at ${WAR_HOUR}:00 UTC I also post its place in Buy wars, and now and then our news. The settings turn both off.\n`
      + cap.line
      + `Questions or ideas: <a href="${community(env)}">our Telegram group</a> · news on <a href="${xProfile(env)}">X</a>.` + await sizeNote(ctx, chatId) + warn,
      settingsMarkup(cap.row));
    if (gift) await tapInvite(ctx, chatId, tapTok, gift).catch(() => null);
    return out;
  }
}

/* when this group first set a coin up: running /setup again does not restart
   the days a new group has to grow, nor undo the operator's word on its size */
const sinceSet = prev => ({ first: (prev && (num(prev.first) || num(prev.at))) || Date.now(), ...(prev && prev.keep ? { keep: 1 } : {}) });
/* a new group under the smallest size is told on the day, not after three */
async function sizeNote(ctx, chatId) {
  const { min } = await limits(ctx.store).catch(() => ({ min: 0 }));
  if (!(min > 0)) return '';
  const n = await tg(ctx.env, 'getChatMemberCount', { chat_id: chatId }).then(num, () => null);
  return n !== null && n < min ? '\n' + growText(min) : '';
}

/* Every admin command but /setup, on a group that has run it. */
async function groupCommand(ctx, msg, c, g) {
  const { env, store } = ctx;
  const chatId = msg.chat.id;
  /* groups run several bots, and a bare /stop is seen by all of them: one tap
     more, so stopping another bot does not wipe this one's setup */
  if (c.cmd === 'stop') {
    const v = settingsView(g, 'stop');
    return say(env, chatId, v.text, { reply_markup: { inline_keyboard: v.kb } });
  }
  if (c.cmd === 'welcome') {
    /* Plain text: escaped when sent, so an admin cannot break the caption,
       and the placeholders are filled after escaping. Empty resets it. */
    const text = c.arg.slice(0, 600);
    const guard = { ttl: 5, ...(g.guard || {}), text, welcome: text ? true : !!(g.guard && g.guard.welcome) };
    await putGroup(store, chatId, { ...g, guard });
    return say(env, chatId, text
      ? '✅ Welcome message saved and switched on. It shows once someone new arrives, and replaces the one before.'
      : 'Welcome message reset to the default.', settingsMarkup());
  }
  if (c.cmd === 'settings') {
    const v = settingsView(g, 'main', topicOf(msg));
    return say(env, chatId, v.text, { reply_markup: { inline_keyboard: v.kb } });
  }
  if (c.cmd === 'media') {
    return say(env, chatId, 'Send a photo, GIF or video with <code>/media</code> as its caption — or use ⚙️ Settings → Media.', settingsMarkup());
  }
  if (c.cmd === 'emoji') {
    const e = (c.arg.split(/\s+/)[0] || '').slice(0, 16);
    if (!e || /[<>&\w]/.test(e)) return say(env, chatId, 'Send one emoji: <code>/emoji 🔥</code>');
    await putGroup(store, chatId, { ...g, emoji: e });
    return say(env, chatId, `Buy bar: ${tgEsc(e).repeat(5)}`);
  }
  if (c.cmd === 'step' || c.cmd === 'minbuy') {
    const v = dollars(c.arg);
    if (c.cmd === 'minbuy') return setMinBuy(env, store, chatId, g, v);
    if (v === null || !(v >= 1 && v <= 100000)) return say(env, chatId, 'Dollars per emoji, 1–100000: <code>/step 20</code>');
    await putGroup(store, chatId, { ...g, step: v });
    return say(env, chatId, `One emoji per ${dol(v)}.`);
  }
  if (c.cmd === 'web' || c.cmd === 'x' || c.cmd === 'tg') {
    const u = okUrl(c.arg.split(/\s+/)[0] || '');
    const socials = { ...(g.socials || {}) };
    if (u) socials[c.cmd] = u; else delete socials[c.cmd];
    await putGroup(store, chatId, { ...g, socials });
    return say(env, chatId, u ? `Saved: ${tgEsc(u)}` : `Removed the ${c.cmd} link.`);
  }
  if (c.cmd === 'test') return sendTest(ctx, chatId, g);
}

/* A test that does not arrive has to say why: the group's own permissions are
   the usual reason, and only its admins can change them. */
async function sendTest(ctx, chatId, g, opts = {}) {
  const note = {};
  const sent = await sendTestAlert(ctx, chatId, g, { ...opts, note });
  if (!sent) await say(ctx.env, chatId, '⚠️ Telegram refused the test alert: <code>' + tgEsc(note.why || 'no answer') + '</code>\nCheck what this group lets me send, then try /test again.');
  else if (note.noMedia) await say(ctx.env, chatId, 'ℹ️ This group does not let me send ' + (note.noMedia === 'photo' ? 'photos' : note.noMedia === 'video' ? 'videos' : 'GIFs')
    + ', so buys post as text. Make me an admin, or allow media in the group\u2019s permissions, to get the picture back.');
  return sent;
}
async function sendTestAlert(ctx, chatId, g, { whale = false, note = null } = {}) {
  const { env, store } = ctx;
  /* a whale test is a buy a fifth over the group's whale line, so the
     headline, the whale media and the 🐳 reaction all show */
  const wantUsd = whale ? whaleAt(g) * 1.2 : 0;
  const opts = usd => ({ whale: usd >= whaleAt(g), react: buyReaction({ usd, group: g }), note });
  if (isChain(g.chain)) {
    const eth = await evmEthUsd();
    const t = await tokenInfo(env, g.token);
    const price = num(t && t.price);
    const amt = whale && eth > 0 ? wantUsd / eth : 0.05;
    const buy = { sol: amt, usd: amt * eth, tokens: price > 0 && eth > 0 ? (amt * eth) / price : 1_000_000, buyer: '', sig: '' };
    const bot = await me(env, store).catch(() => ({ username: '' }));
    const token = { sym: g.sym, mcap: t && t.mcap, addr: g.token };
    const { caption, keyboard } = formatBuy({ buy, token, group: g, solUsd: eth, botName: bot.username, env, test: true, ad: await alertAd(store) });
    return sendAlert(env, store, chatId, g, caption, keyboard, { ...opts(buy.usd),
      card: buyCardSpec({ buy: { ...buy, newHolder: true }, token: { ...token, img: (t && t.img) || '' }, usd: buy.usd, payWith: 'ETH', whale: buy.usd >= whaleAt(g) }) });
  }
  const t = await tokenInfo(env, g.mint);
  const solUsd = num(ctx.solUsd);
  const price = num(t && t.price);
  const sol = whale && solUsd > 0 ? wantUsd / solUsd : 0.5;
  const buy = {
    sol, tokens: price > 0 && solUsd > 0 ? (sol * solUsd) / price : 1_000_000,
    buyer: '', sig: '', newHolder: true,
  };
  const bot = await me(env, store).catch(() => ({ username: '' }));
  const { caption, keyboard } = formatBuy({ buy, token: t || g, group: g, solUsd, botName: bot.username, env, test: true, ad: await alertAd(store) });
  return sendAlert(env, store, chatId, g, caption, keyboard, { ...opts(sol * solUsd),
    card: buyCardSpec({ buy, token: t || g, usd: sol * solUsd, payWith: 'SOL', whale: sol * solUsd >= whaleAt(g) }) });
}

/* ================================================================ EVM */
/* /setup with a 0x address. The chain is where the token trades deepest
   among Base, Ethereum and Robinhood Chain, unless the admin names one; the
   pools come from DexScreener once, here, and after that the chain's
   EvmWatch Durable Object reads swaps straight from the chain. */
async function setupEvm(ctx, msg, addr, want) {
  const { env, store } = ctx;
  const chatId = msg.chat.id;
  if (!ctx.evm) return say(env, chatId, 'Buy alerts for Base, Ethereum and Robinhood Chain are not switched on in this deployment.');
  let pairs = null;
  try {
    const r = await tfetch(DEXS + '/latest/dex/tokens/' + addr, { headers: { accept: 'application/json' } }, 9000);
    if (r.ok) pairs = ((await r.json()) || {}).pairs || [];
  } catch {}
  if (!pairs) return say(env, chatId, 'Could not reach DexScreener to find this token\u2019s pools — try again in a minute.');
  const liq = p => (p && p.liquidity && p.liquidity.usd) || 0;
  const onChain = pairs.filter(p => isChain(p.chainId));
  if (!onChain.length) return say(env, chatId, 'No pools found for that address on ' + Object.values(CHAINS).map(c => c.name).join(', ') + '.');
  let chain = isChain(want) ? want : '';
  if (!chain) {
    const depth = {};
    for (const p of onChain) depth[p.chainId] = (depth[p.chainId] || 0) + liq(p);
    chain = Object.entries(depth).sort((a, b) => b[1] - a[1])[0][0];
  }
  const mine = onChain.filter(p => p.chainId === chain).sort((a, b) => liq(b) - liq(a));
  if (!mine.length) return say(env, chatId, `No pools on ${CHAINS[chain].name} for that address.`);
  const pools = poolsFrom(mine, addr, chain);
  if (!pools.length) return say(env, chatId, `Found it on ${CHAINS[chain].name}, but none of its pools trade against ETH or a dollar stablecoin, so its buys cannot be priced yet.`);
  const facts = await tokenFacts(chain, addr, env).catch(() => ({ dec: 18, supply: 0 }));
  const top = mine[0];
  const me_ = String(top.baseToken && top.baseToken.address || '').toLowerCase() === addr ? top.baseToken : top.quoteToken;
  const info = top.info || {};
  const socials = {};
  const web = (info.websites || []).map(w => okUrl(w && w.url)).find(Boolean);
  if (web) socials.web = web;
  for (const s of info.socials || []) {
    const u = okUrl(s && s.url);
    if (u && s.type === 'twitter' && !socials.x) socials.x = u;
    if (u && s.type === 'telegram' && !socials.tg) socials.tg = u;
  }
  const prev = await getGroup(store, chatId);
  const same = !!(prev && prev.chain === chain && prev.token === addr);
  const cap = await captchaAtSetup(ctx, msg.chat, prev);
  await untrackOld(ctx, chatId, prev, chain + ':' + addr);
  const cfg = {
    chatId, chain, token: addr, mint: '', pool: '',
    sym: clean(me_ && me_.symbol, 12) || '?', name: clean(me_ && (me_.name || me_.symbol), 48) || 'unknown',
    socials: { ...socials, ...(same && prev.socials || {}) },
    ...keptChoices(prev, same), ...(cap.guard ? { guard: cap.guard } : {}),
    ...(topicOf(msg) ? { thread: topicOf(msg) } : {}),
    by: msg.from && msg.from.id, at: Date.now(), ...sinceSet(prev),
  };
  await putGroup(store, chatId, cfg);
  const r = await ctx.evm(chain, 'track', { token: addr, chatId, meta: { sym: cfg.sym, dec: facts.dec, supply: facts.supply, pools } })
    .catch(e => ({ ok: false, error: String(e && e.message || e) }));
  const warn = r && r.ok ? '' : `\n\n⚠️ Saved, but the ${CHAINS[chain].name} watcher did not answer: ${tgEsc(r && r.error || 'unknown')}`;
  const tapTok = { addr, chain, sym: cfg.sym, name: cfg.name, img: okUrl(info.imageUrl) || '', mcap: num(top.marketCap) || num(top.fdv) };
  const gift = await tapHeadStart(ctx, tapTok, chatId);
  const dexes = [...new Set(pools.map(p => p.dex).filter(Boolean))].join(', ');
  const out = await say(env, chatId,
    `✅ Tracking <b>${tgEsc(cfg.sym)}</b> — ${tgEsc(cfg.name)} on ${CHAINS[chain].name}\n`
    + `MCap ${fmtUsd(num(top.marketCap) || num(top.fdv))} · watching ${pools.length} pool${pools.length > 1 ? 's' : ''}${dexes ? ' (' + tgEsc(dexes) + ')' : ''}\n\n`
    + 'Every buy will post here. Set the picture, emoji and minimum buy with the buttons below.\n'
    + 'Now and then I also post our news. The settings turn that off.\n'
    + cap.line
    + `Questions or ideas: <a href="${community(env)}">our Telegram group</a> · news on <a href="${xProfile(env)}">X</a>.` + await sizeNote(ctx, chatId) + warn,
    settingsMarkup(cap.row));
  if (gift) await tapInvite(ctx, chatId, tapTok, gift).catch(() => null);
  return out;
}

/* Tap wars' head start for a token whose group installed the bot — the
   reason for a project to pick us over another buy bot. Once per token;
   returns how many taps were given (0 when the token had them already). */
async function tapHeadStart(ctx, tok, chatId) {
  if (!ctx.arena) return 0;
  /* how many people the group has decides whether its token may win (taps.mjs) */
  const members = await tg(ctx.env, 'getChatMemberCount', { chat_id: chatId }).then(num, () => null);
  const r = await ctx.arena('grant', { tok, n: BOT_BONUS, bot: true, members }).catch(() => null);
  return r && r.ok && r.granted ? r.granted : 0;
}

/* Where a group taps for its token: the Tap wars tab with the token pinned. */
const tapUrl = (env, tok) => site(env) + '/?source=taps&pin=' + encodeURIComponent(tok.addr || tok.mint || '');

/* The group is told it got the taps, as a message of its own for the
   members (the setup reply is for the admin): what they are, what tapping
   wins, and one button to go and tap. Taps are free; the rewards are the
   arena's own, so nothing here is a promise the arena does not keep. */
export function tapInviteText(sym, { granted = 0, taps = null, rank = null, lock = '', members = MIN_MEMBERS } = {}) {
  const S = '$' + tgEsc(sym);
  const head = granted
    ? `🎁 <b>${S} just got ${granted.toLocaleString('en-US')} free taps</b> in Tap wars on pumpbubble.fun`
    : `👆 <b>Tap for ${S}</b> in Tap wars on pumpbubble.fun`;
  const now = taps != null ? `\n${S} has <b>${Math.round(taps).toLocaleString('en-US')} taps</b>${rank && taps > 0 ? ` · #${rank} in this round` : ''}.` : '';
  return head + now
    + '\n\nTapping is free, and every tap counts for ' + S + ':\n'
    + `• most taps by ${ROUND_HOUR}:00 UTC → a free ad slot for a day (from ${CROWN_TAPS} taps and ${CROWN_PEOPLE} people)\n`
    + `• ${AD_MIN.toLocaleString('en-US')} taps → a free ad slot for ${PRIZE_MS / 36e5} hours\n`
    + `• ${GOLD_MIN.toLocaleString('en-US')} taps → a golden bubble for ${PRIZE_MS / 36e5} hours\n\n`
    + (lock === 'small' ? `🔒 A group needs ${members} members for its coin to win. Invite a few more, or boost ${S}.\n\n` : '')
    + `Only coins whose group runs this bot can win. Everyone starts from zero at ${ROUND_HOUR}:00 UTC, and while ${S} is boosted every tap counts double.`;
}
async function tapInvite(ctx, chatId, tok, granted, state = {}) {
  return say(ctx.env, chatId, tapInviteText(tok.sym, { granted, ...state }),
    { reply_markup: { inline_keyboard: [[{ text: '👆 Tap for $' + clean(tok.sym, 12) + ' — free', url: tapUrl(ctx.env, tok) }]] } });
}

/* Stop following whatever this group followed before, unless it is the same
   token (`key` is chain:address). Solana leaves the Helius list; EVM leaves
   its chain's watcher. */
async function untrackOld(ctx, chatId, prev, key) {
  if (!prev) return;
  const evm = isChain(prev.chain) && prev.token;
  const prevKey = evm ? prev.chain + ':' + prev.token : prev.mint ? 'solana:' + prev.mint : '';
  if (!prevKey || prevKey === key) return;
  if (evm) return ctx.evm ? ctx.evm(prev.chain, 'untrack', { token: prev.token, chatId }).catch(() => null) : null;
  else { await dropTracking(ctx.store, prev.mint, chatId); if (key) await resync(ctx); }
}

/* Called by a chain's EvmWatch with the buys of one poll. Returns what it
   sent and any chat that no longer follows the token, so the watcher can
   drop it — the watcher's own list heals itself instead of trusting that
   every stop reached it. */
export async function onEvmBuys(ctx, chain, buys, chatsByToken, ethPrice) {
  const { env, store } = ctx;
  let sent = 0;
  const stale = [], moved = [];
  const bot = await me(env, store).catch(() => ({ username: '' }));
  for (const b of buys || []) {
    for (const chatId of (chatsByToken && chatsByToken[b.token]) || []) {
      const g = await getGroup(store, chatId);
      if (!g || g.off || g.chain !== chain || g.token !== b.token) { stale.push({ token: b.token, chatId }); continue; }
      if (num(g.minBuy) > 0 && b.usd < num(g.minBuy)) continue;
      if (!allowed(chatId)) continue;
      const buy = { sol: b.eth, usd: b.usd, tokens: b.tokens, buyer: b.buyer || '', sig: b.tx };
      const token = { sym: g.sym, mcap: b.mcap, addr: b.token };
      const { caption, keyboard } = formatBuy({ buy, token, group: g, solUsd: ethPrice, botName: bot.username, env, ad: await alertAd(store) });
      const art = await tokenInfo(env, b.token).catch(() => null);
      const note = {}, posted = await sendAlert(env, store, chatId, g, caption, keyboard,
        { note, whale: num(b.usd) >= whaleAt(g), react: buyReaction({ usd: b.usd, group: g }),
          card: buyCardSpec({ buy, token: { ...token, img: (art && art.img) || '' }, usd: num(b.usd), payWith: 'ETH', whale: num(b.usd) >= whaleAt(g) }) });
      if (note.movedTo) moved.push({ token: b.token, chatId, to: note.movedTo });
      if (posted) {
        sent++;
        if (b.ts) {
          const lat = Date.now() / 1000 - b.ts;
          LAT.push(lat); if (LAT.length > 100) LAT.shift();
          console.log(JSON.stringify({ ev: 'buy-alert', chain, sym: g.sym, latencyS: +lat.toFixed(1) }));
        }
      }
    }
  }
  return { sent, stale, moved };
}

/* ================================================================== shop */
/* Boosts and ads, bought in a private chat with the bot through the very
   routes the site uses (ctx.self → /api/boost/order, /api/boost/sweep): one
   order system, one gold-share cap, one sweep, one treasury. Nothing here
   prices anything itself. */

const when = t => new Date(t).toUTCString().replace(/^\w+, /, '').replace(/:\d\d GMT$/, ' UTC');

async function askForToken(ctx, chatId, what) {
  return say(ctx.env, chatId, (what === 'boost'
    ? '⚡ <b>Boost a token</b> — its bubble turns gold and grows past everyone on pumpbubble.fun.'
    : '📣 <b>Advertise</b> — a slot on the map\u2019s rail, or a line under every buy alert in every group I\u2019m in.')
    + '\n\nSend me the token\u2019s contract address — Solana, Base, Ethereum or Robinhood Chain.');
}

export function shopKeyboard(ca, what = '') {
  const b = Object.values(BOOST_TIERS).map(t => ({ text: `⚡ ${t.label} $${t.usd} · ×${t.mult} · ${t.hours}h`, callback_data: `buy:b:${t.id}:${ca}` }));
  const a = Object.values(AD_TIERS).map(t => ({ text: t.review ? `📨 ${t.label} $${t.usd} · to everyone on my list` : `📣 ${t.label} $${t.usd} · ${t.hours}h`, callback_data: `buy:a:${t.id}:${ca}` }));
  return what === 'ad' ? [...a.map(x => [x]), ...b.map(x => [x])] : [...b.map(x => [x]), ...a.map(x => [x])];
}

async function shopFor(ctx, chatId, ca, what = '') {
  const { env } = ctx;
  const t = await resolveAnyToken(isEvmAddr(ca) ? ca.toLowerCase() : ca, env.IMG_SECRET).catch(() => null);
  if (!t) {
    if (isMint(ca)) return say(env, chatId, 'That is not a token I can find — is it a wallet? I can tell you every time it buys or sells.',
      { reply_markup: { inline_keyboard: [[{ text: '👛 Track this wallet', callback_data: 'trk:add:' + ca }]] } });
    return say(env, chatId, 'No token found at that address. Check it and send it again.');
  }
  const chain = (CHAINS[t.chain] && CHAINS[t.chain].name) || (t.chain === 'solana' || !t.chain ? 'Solana' : t.chain);
  const key = isEvmAddr(ca) ? ca.toLowerCase() : ca;
  /* Somebody pasting a token may want to buy it, not promote it: the swap
     and the chart come first, the shop below them. */
  const top = isMint(key)
    ? [[{ text: '🛒 Buy $' + clean(t.sym, 12), url: buyOrSwap(env, site(env), key) },
        { text: '📊 Chart', url: (t.grad === false ? 'https://pump.fun/coin/' : 'https://dexscreener.com/solana/') + encodeURIComponent(key) }]]
    : [[...(swapPath(t.chain, key) ? [{ text: '🛒 Buy $' + clean(t.sym, 12), url: site(env) + swapPath(t.chain, key) }] : []),
        { text: '📊 Chart', url: 'https://dexscreener.com/' + encodeURIComponent((CHAINS[t.chain] && CHAINS[t.chain].dex) || t.chain || 'ethereum') + '/' + encodeURIComponent(key) }]];
  /* one tap from here to buy alerts in the project's group: the startgroup
     link carries the address, so the bot sets itself up on arrival */
  const bot = await me(env, ctx.store).catch(() => null);
  const addKb = bot && /^\w+$/.test(bot.username || '') ? [[{ text: '➕ Buy alerts for $' + clean(t.sym, 12) + ' in my group', url: addToGroupUrl(bot, key) }]] : [];
  return say(env, chatId,
    `<b>$${tgEsc(t.sym)}</b> — ${tgEsc(t.name)} · ${tgEsc(chain)}${t.mcap ? ' · MCap ' + fmtUsd(t.mcap) : ''}\n\n`
    + (isMint(key) || swapPath(t.chain, key) ? '🛒 Buy it from your own wallet, or promote it:\n\n' : 'Promote it:\n\n')
    + '⚡ <b>Boost</b>: a golden bubble on the map, sized by what was paid, fading over its hours.\n'
    + '📣 <b>Map ad</b>: a slot on the moving rail above the map.\n'
    + '📣 <b>Buy-alert ad</b>: your token on a line under every buy alert, in every group I post in.\n'
    + '📨 <b>DM blast</b>: your token in a sponsored DM to everyone on my list' + (await audienceLine(ctx)) + ', sent after review.\n\n'
    + 'Promotions are paid in SOL.',
    { reply_markup: { inline_keyboard: [...top, ...addKb, ...shopKeyboard(key, what), [MENU_BTN]] } });
}

async function onShop(ctx, q, data) {
  const { env, store } = ctx;
  const chatId = q.message && q.message.chat && q.message.chat.id;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery',
    { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  if (!chatId) return ack();
  if (data === 'shop:boost' || data === 'shop:ads') { await ack(); return askForToken(ctx, chatId, data === 'shop:boost' ? 'boost' : 'ads'); }

  if (data.startsWith('buy:')) {
    const [, kind, tier, ca] = data.split(':');
    if (!isCA(ca || '') || !ctx.self) return ack('Try again in a moment.', true);
    await ack('Making your quote…');
    const r = await ctx.self('/api/boost/order', {
      mint: ca, tier, kind: kind === 'a' ? 'ad' : 'boost', notify: chatId,
    }, String(q.from.id)).catch(() => null);
    if (!r || !r.ok) return say(env, chatId, '⚠️ ' + tgEsc((r && r.error) || 'Could not make a quote right now — try again in a minute.'));
    const o = r.order;
    const head = o.kind === 'ad' && o.tier === 'dm'
      ? `📨 <b>DM blast for $${tgEsc(o.sym)}</b> — one sponsored DM to everyone on my list${await audienceLine(ctx)}, sent once it is reviewed`
      : o.kind === 'ad'
      ? `📣 <b>${tgEsc(AD_TIERS[o.tier] ? AD_TIERS[o.tier].label : 'Ad')} for $${tgEsc(o.sym)}</b> — ${o.hours}h, `
        + (o.startsAt && o.startsAt > Date.now() + 60_000 ? 'starts ' + when(o.startsAt) : 'starts as soon as it is paid')
      : `⚡ <b>Boost $${tgEsc(o.sym)}</b> — ${tgEsc(o.tier)} ×${o.projection ? o.projection.to : o.mult} for ${o.hours}h`;
    return say(env, chatId,
      `${head}\n\n$${o.usd} — send exactly\n<code>${o.amountSol}</code> SOL\nto\n<code>${tgEsc(o.treasury)}</code>\n\n`
      + 'The exact amount is how your payment is found: send it in SOL, not in dollars, in one transfer, from any wallet. '
      + 'Tap the amount and the address to copy them. Quote valid 30 minutes; a payment is matched for 24 hours, '
      + 'and I will message you here when it lands.',
      { reply_markup: { inline_keyboard: [[{ text: '✅ I\u2019ve paid — check', callback_data: 'chk:' + o.id }]] } });
  }

  if (data.startsWith('chk:')) {
    const id = data.slice(4);
    if (!/^ord_[A-Za-z0-9]{1,24}$/.test(id)) return ack();
    /* the same sweep the cron runs: finds the payment, activates, notifies */
    if (ctx.self) await ctx.self('/api/boost/sweep', null, String(q.from.id)).catch(() => null);
    const found = await paidById(store, id);
    if (!found) return ack('Not seen yet. Payments show within a minute or so of confirming — I will message you when it lands.', true);
    await ack('✅ Paid');
    return tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: '✅ Paid', callback_data: 'chk:' + id }]] } }).catch(() => null);
  }
  return ack();
}

async function audienceLine(ctx) {
  const r = ctx.audience ? await ctx.audience('count').catch(() => null) : null;
  return r && r.count ? ` (${r.count.toLocaleString('en-US')} people now)` : '';
}

async function paidById(store, id) {
  for (const key of ['boosts', 'ads', 'alertads', 'dmads']) {
    let list = [];
    try { list = (await store.get(key)) || []; } catch {}
    const hit = list.find(x => x && x.id === id);
    if (hit) return hit;
  }
  return null;
}

/* Called by the sweep for anything bought from the bot. */
export async function notifyPaid(env, b) {
  const chat = num(b && b.notify);
  if (!chat) return null;
  const origin = site(env);
  let text;
  if (b.kind === 'ad' && b.slot === 'dm') {
    text = `✅ <b>Payment received</b> — your DM blast for ${tgEsc(b.title)} is in review and goes out once approved. I will not charge twice if it is declined: the operator refunds it.`;
  } else if (b.kind === 'ad') {
    const t = AD_TIERS[b.slot];
    text = `✅ <b>Payment received</b> — your ${tgEsc(t ? t.label : 'ad')} for ${tgEsc(b.title)} `
      + (b.from > Date.now() + 60_000 ? `starts ${when(b.from)}` : 'is live now') + `, until ${when(b.until)}.`;
  } else {
    const link = isMint(b.mint) ? `\n\n🫧 <a href="${origin}/s/${encodeURIComponent(b.mint)}">See it on the map</a>` : `\n\n🫧 <a href="${origin}">See it on the map</a>`;
    text = `✅ <b>Payment received</b> — $${tgEsc(b.sym)} is gold on the map at ×${b.mult} until ${when(b.until)}.${link}`;
  }
  return tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
}

/* The paid line under buy alerts, read through a minute's cache. */
let adMem = { at: 0, v: null };
export async function alertAd(store) {
  const now = Date.now();
  if (now - adMem.at < 60_000) return adMem.v;
  let list = [];
  try { list = (await store.get('alertads')) || []; } catch {}
  const v = list.find(a => a && (a.from || 0) <= now && a.until > now) || null;
  adMem = { at: now, v };
  return v;
}

/* ======================================================== wallet tracker */
/* Track any Solana wallet, or pump.fun's top traders as one switch, and get
   every buy and sell in a private chat with ⚡ Copy buy — the trade opens in
   the trading bot or swap the Buy button already uses, so nothing here ever
   holds a key or anyone's money. The wallets ride the buybot's Helius webhook
   (watchAddresses); a swap is read off balances (parseWalletSwaps). */

async function trackerMenu(ctx, chatId, uid, messageId = 0) {
  const { env } = ctx;
  if (!ctx.audience) return say(env, chatId, 'The wallet tracker is not switched on in this deployment.');
  const [f, s] = await Promise.all([ctx.audience('following', { id: uid }), ctx.audience('isSmart', { id: uid })]);
  const list = (f && f.list) || [];
  const smart = !!(s && s.smart);
  const feed = solPolling(env) ? await feedState(ctx, { chain: 'solana' }) : null;
  const text = '👛 <b>Wallet tracker</b>\n\n'
    + (feed && !feed.ok ? '⚠️ Wallet alerts are down right now — my trade source is not answering. They start again by themselves.\n\n' : '')
    + `🧠 Top traders: ${smart ? `✅ following pump.fun\u2019s ${SMART_WATCH} best by profit banked — entries and full exits of 1 SOL or more` : '⬜ off'}\n`
    + (list.length ? list.map(x => `• ${tgEsc(x.label || x.wallet.slice(0, 4) + '…' + x.wallet.slice(-4))} <code>${tgEsc(x.wallet)}</code>`).join('\n') : '• no wallets yet')
    + `\n\nAdd one: <code>/track WALLET name</code> — up to ${MAX_FOLLOWS}. Every buy and sell arrives here with ⚡ Copy buy.`;
  const kb = [
    [{ text: (smart ? '✅' : '⬜') + ' Follow top traders', callback_data: 'trk:smart' }],
    ...list.map(x => [{ text: '✖ ' + (x.label || x.wallet.slice(0, 6) + '…'), callback_data: 'trk:rm:' + x.wallet }]),
  ];
  const payload = { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: kb } };
  if (messageId) return tg(env, 'editMessageText', { ...payload, message_id: messageId }).catch(() => null);
  return tg(env, 'sendMessage', payload).catch(() => null);
}

async function trackWallet(ctx, chatId, uid, wallet, label) {
  const { env } = ctx;
  if (!ctx.audience) return say(env, chatId, 'The wallet tracker is not switched on in this deployment.');
  if (!isMint(wallet)) return say(env, chatId, 'Send a Solana wallet address: <code>/track WALLET name</code>');
  if (solPolling(env)) {
    /* the watcher has room for so many: say so rather than follow in silence */
    const all = await ctx.audience('wallets').catch(() => null), list = (all && all.list) || [];
    if (list.length >= WALLETS_MAX && !list.includes(wallet)) return say(env, chatId, '👛 The wallet tracker is full right now. Try again another day — or follow the 🧠 top traders in /wallets, that has no limit.');
  }
  const r = await ctx.audience('follow', { id: uid, wallet, label: clean(label || '', 24) }).catch(() => null);
  if (!r || !r.ok) return say(env, chatId, '⚠️ ' + tgEsc((r && r.error) || 'Could not save that — try again.'));
  const sync = await resync(ctx);
  const smart = (await smartWallets().catch(() => null))?.get(wallet);
  return say(env, chatId,
    `👛 Tracking <code>${tgEsc(wallet)}</code>${label ? ' as <b>' + tgEsc(clean(label, 24)) + '</b>' : ''}.`
    + (smart ? `\n🧠 That is ${tgEsc(smart.name)}, #${smart.rank} on pump.fun ${tgEsc(smart.when)} by profit banked.` : '')
    + (sync && sync.ok ? '\n\nEvery buy and sell arrives here.' : '\n\n⚠️ Saved, but its trades are not reaching me yet: ' + tgEsc(sync && sync.error || 'the feed did not answer')),
    { reply_markup: { inline_keyboard: [[{ text: '👛 My wallets', callback_data: 'trk:menu' }]] } });
}

async function onTracker(ctx, q, act) {
  const { env } = ctx;
  const chatId = q.message && q.message.chat && q.message.chat.id;
  const uid = q.from.id;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  if (!chatId || !ctx.audience) return ack();
  if (act === 'menu') { await ack(); return trackerMenu(ctx, chatId, uid); }
  if (act === 'smart') {
    const now = !((await ctx.audience('isSmart', { id: uid })) || {}).smart;
    await ctx.audience('smart', { id: uid, on: now });
    await resync(ctx);
    await ack(now ? '🧠 Following pump.fun\u2019s top traders — their buys and sells arrive here.' : 'Stopped following the top traders.', true);
    return trackerMenu(ctx, chatId, uid, q.message.chat.type === 'private' && q.message.text && q.message.text.startsWith('👛') ? q.message.message_id : 0);
  }
  if (act === 'smartoff') {
    await ctx.audience('smart', { id: uid, on: false });
    await resync(ctx);
    return ack('Stopped the top-trader alerts. /wallets to turn them back on.', true);
  }
  if (act.startsWith('rm:')) {
    await ctx.audience('unfollow', { id: uid, wallet: act.slice(3) });
    await resync(ctx);
    await ack('Removed');
    return trackerMenu(ctx, chatId, uid, q.message.message_id);
  }
  if (act.startsWith('add:')) { await ack(); return trackWallet(ctx, chatId, uid, act.slice(4), ''); }
  return ack();
}

/* One Helius delivery, read for the tracker: who followed the wallet, who
   follows the top traders, and the public channel. Per person, twenty alerts
   a minute at most — the overflow is dropped, like the groups' feed. */
const userSent = new Map();
function allowedUser(uid) {
  const now = Date.now();
  const arr = (userSent.get(uid) || []).filter(t => now - t < 60_000);
  if (arr.length >= 20) { userSent.set(uid, arr); return false; }
  arr.push(now); userSent.set(uid, arr);
  if (userSent.size > 5000) userSent.delete(userSent.keys().next().value);
  return true;
}

let routeMem = { at: 0, wallets: new Set(), fans: [] };
async function trackerRoute(ctx) {
  if (Date.now() - routeMem.at < 60_000) return routeMem;
  const [w, f] = await Promise.all([ctx.audience('wallets').catch(() => null), ctx.audience('smartFans').catch(() => null)]);
  /* not read is not "nobody follows": the last list stands, asked again soon */
  if (!w || !w.ok || !f || !f.ok) return (routeMem = { ...routeMem, at: Date.now() - 50_000 });
  routeMem = { at: Date.now(), wallets: new Set((w && w.list) || []), fans: (f && f.list) || [] };
  return routeMem;
}

export function formatSwap({ s, token, who, smart, env = {}, solUsd = 0 }) {
  const sym = clean(token.sym || '?', 12);
  const usd = s.usd != null ? num(s.usd) : s.sol * num(solUsd);
  const money = s.pay ? `${fmtSol(s.paid)} ${s.pay}` : `${fmtSol(s.sol)} SOL${usd > 0 ? ' (' + fmtUsd(usd) + ')' : ''}`;
  const L = tokenLinks(env, { mint: s.mint, sym }, token);
  const head = s.side === 'buy' ? '🟢 <b>BUY</b>' : '🔴 <b>SELL</b>';
  const name = smart ? `🧠 ${tgEsc(smart.xh && /^\w{1,15}$/.test(smart.xh) ? '@' + smart.xh : clean(smart.name || '', 20))} · #${Math.floor(smart.rank)} on pump.fun ${tgEsc(smart.when || '')}`
    : `👛 <b>${tgEsc(who || (s.wallet.slice(0, 4) + '…' + s.wallet.slice(-4)))}</b>`;
  const lines = [
    `${head} · ${name}`,
    '',
    s.side === 'buy'
      ? `${money} → ${fmtQty(s.tokens)} <b>$${tgEsc(sym)}</b>${s.newHolder ? ' · 🆕 first buy' : ''}`
      : `${fmtQty(s.tokens)} <b>$${tgEsc(sym)}</b> → ${money}${s.closed ? ' · sold all' : ''}`,
    `${num(token.mcap) > 0 ? 'MCap ' + fmtUsd(token.mcap) + ' · ' : ''}`
      + (/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(s.sig || '') ? `<a href="https://solscan.io/tx/${s.sig}">Tx</a> · ` : '')
      + `<a href="https://solscan.io/account/${s.wallet}">Wallet</a>`,
  ];
  const keyboard = { inline_keyboard: [
    [{ text: '⚡ Copy buy', url: L.buy }, { text: '📊 Chart', url: L.chart }],
    [{ text: '🫧 Bubble', url: L.bubble }],
  ] };
  return { text: lines.join('\n'), keyboard };
}

async function onWalletTrades(ctx, payload, solUsd) {
  const { env, store } = ctx;
  if (!ctx.audience) return { swaps: 0, dms: 0 };
  const route = await trackerRoute(ctx);
  let channel = null;
  try { channel = await store.get(K.channel); } catch {}
  /* the watcher hands over the traders it watches, so the name on the alert is
     the one that was followed, whether or not pump.fun answers right now */
  const smartMap = (route.fans.length || channel) ? ctx.smartMap || topSmart(await smartWallets().catch(() => new Map())) : new Map();
  const watch = new Set([...route.wallets, ...smartMap.keys()]);
  if (!watch.size) return { swaps: 0, dms: 0 };
  const swaps = walletSwapsFromPayload(payload, watch);
  let dms = 0;
  for (const s of swaps) {
    if (!fresh('w:' + s.sig + ':' + s.wallet)) continue;
    const smart = smartMap.get(s.wallet) || null;
    /* what it was worth in SOL, for the line between news and a small trade */
    const news = smart && smartSignal(s.pay && num(solUsd) > 0 ? { ...s, sol: s.usd / num(solUsd) } : s);
    if (!news && !route.wallets.has(s.wallet)) continue;            // nobody hears about this one: nothing to look up
    const token = (await tokenInfo(env, s.mint)) || { mint: s.mint };
    /* a wallet someone tracks by name: every trade, to them — a handful of
       people, sent here; capped per person like the groups' feed */
    const named = new Set();
    if (route.wallets.has(s.wallet)) {
      const r = await ctx.audience('route', { wallets: [s.wallet] }).catch(() => null);
      for (const x of ((r && r.by && r.by[s.wallet]) || []).slice(0, 25)) {
        named.add(x.uid);
        if (!allowedUser(x.uid)) continue;
        const { text, keyboard } = formatSwap({ s, token, who: x.label, smart: x.label ? null : smart, env, solUsd });
        try {
          await tg(env, 'sendMessage', { chat_id: x.uid, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: keyboard });
          dms++;
        } catch (e) {
          if (/blocked|deactivated|chat not found/i.test(String(e.description || e.message))) await ctx.audience('purge', { id: x.uid }).catch(() => null);
        }
      }
    }
    /* followers of the top traders: entries and full exits only, handed to
       the audience object's paced queue — never a loop over every follower
       inside this request */
    if (news) {
      const uids = route.fans.filter(u => !named.has(u));
      if (uids.length) {
        const { text, keyboard } = formatSwap({ s, token, smart, env, solUsd });
        const buttons = [...keyboard.inline_keyboard, [{ text: '🔕 Stop top-trader alerts', callback_data: 'trk:smartoff' }]];
        const q = await ctx.audience('fanout', { uids, html: text, buttons }).catch(() => null);
        if (q && q.ok) dms += q.queued;
      }
    }
    /* the public channel: top traders' new positions — the free alpha feed
       that brings people to the bot */
    if (channel && news && s.side === 'buy' && allowedUser('ch')) {
      const { text, keyboard } = formatSwap({ s, token, smart, env, solUsd });
      await tg(env, 'sendMessage', { chat_id: channel.id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: keyboard }).catch(() => null);
    }
  }
  return { swaps: swaps.length, dms };
}

/* The console sets the channel: the bot must be an admin there to post. */
export async function setChannel(env, store, handle) {
  const h = String(handle || '').trim();
  if (!h) { await store.put(K.channel, null); return { ok: true, channel: null }; }
  const id = /^-?\d+$/.test(h) ? Number(h) : (h.startsWith('@') ? h : '@' + h);
  let chat;
  try { chat = await tg(env, 'getChat', { chat_id: id }); } catch (e) { return { ok: false, error: 'I cannot see that channel — add me to it as an admin first.' }; }
  const bot = await me(env, store).catch(() => null);
  try {
    const m = await tg(env, 'getChatMember', { chat_id: chat.id, user_id: bot && bot.id });
    if (!m || (m.status !== 'administrator' && m.status !== 'creator')) return { ok: false, error: 'Make me an admin of the channel so I can post.' };
  } catch { return { ok: false, error: 'Make me an admin of the channel so I can post.' }; }
  const v = { id: chat.id, title: chat.title || '', username: chat.username || '' };
  await store.put(K.channel, v);
  return { ok: true, channel: v };
}

/* ============================================================== settings */
/* Everything the slash commands do, as buttons. The commands stay — some
   admins type faster than they tap — but a group should never need /help to
   set its buy bar up. One message, edited in place as the admin moves
   through it. Callback data is `cfg:<what>[:<value>]`, under Telegram's 64
   bytes; choices are indexes into the lists below, never free text. */

export const EMOJIS = ['🟢', '🔥', '🚀', '💎', '🐸', '🫧', '⚡', '💰', '🐶', '🌕', '🦍', '👑'];
/* new amounts go at the end: a button already on screen carries its index */
export const MINBUYS = [0, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const MIN_TOP = 1e7;
export const MIN_PROMPT = '💵 Reply to this message with the minimum buy in dollars';
const dol = v => '$' + Math.round(num(v)).toLocaleString('en-US');

/* Dollars as people type them: 10000, $10,000, 10.000, 10 000, 10k, 1.5k, 1m.
   null for anything else, never 0: "/minbuy 10k" used to read as nothing typed,
   which switched the minimum off and posted every buy. */
export function dollars(text) {
  const t = String(text || '').trim().toLowerCase().replace(/^\$\s*/, '').replace(/\s*(\$|usd)$/, '');
  const m = t.match(/^(\d[\d.,\s]*?)\s*([km]?)$/);
  if (!m) return null;
  let n = m[1].trim();
  if (/^\d{1,3}([.,\s]\d{3})+$/.test(n)) n = n.replace(/\D/g, '');
  else if (/^\d+[.,]\d+$/.test(n)) n = n.replace(',', '.');
  else if (!/^\d+$/.test(n)) return null;
  const v = Math.round(+n * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1));
  return Number.isFinite(v) ? v : null;
}
export const STEPS = [5, 10, 20, 50, 100, 250];
export const MEDIA_PROMPT = '🖼 Reply to this message with a photo, GIF or video';
export const WHALE_PROMPT = '🐳 Reply to this message with the photo, GIF or video for whale buys';

async function setMinBuy(env, store, chatId, g, v) {
  if (v === null || v > MIN_TOP) return say(env, chatId, `Minimum buy in dollars, up to ${dol(MIN_TOP)}: <code>/minbuy 10000</code> or <code>/minbuy 10k</code>. <code>/minbuy 0</code> shows every buy. `
    + `Now: ${num(g.minBuy) ? dol(g.minBuy) : 'every buy'}.`, settingsMarkup());
  await putGroup(store, chatId, { ...g, minBuy: v });
  return say(env, chatId, v ? `Hiding buys under ${dol(v)}.` : 'Showing every buy.');
}

const settingsMarkup = (row = null) => ({ reply_markup: { inline_keyboard: [[{ text: '⚙️ Settings', callback_data: 'cfg:main' }], ...(row ? [row] : [])] } });

function mediaOf(msg) {
  /* Photos come as a size ladder; the last is the largest. */
  return msg.animation ? { kind: 'animation', id: msg.animation.file_id }
    : msg.video ? { kind: 'video', id: msg.video.file_id }
    : { kind: 'photo', id: msg.photo[msg.photo.length - 1].file_id };
}

const back = [{ text: '« Back', callback_data: 'cfg:main' }];
const rows = (items, per) => items.reduce((a, x, i) => (i % per ? a[a.length - 1].push(x) : a.push([x]), a), []);

export function settingsView(g, page = 'main', here = null) {
  const sym = tgEsc(g.sym || '?');
  const step = num(g.step) || 20, minBuy = num(g.minBuy);
  const links = ['web', 'x', 'tg'].filter(k => g.socials && okUrl(g.socials[k]))
    .map(k => ({ web: 'Web', x: '𝕏', tg: 'TG' })[k]);
  if (page === 'emoji') return {
    text: `😀 <b>Buy bar emoji</b> for ${sym}\nNow: ${tgEsc(g.emoji || '🟢')}\n\nAny other: <code>/emoji 🦄</code>`,
    kb: [...rows(EMOJIS.map((e, i) => ({ text: (e === g.emoji ? '✅ ' : '') + e, callback_data: 'cfg:emoji:' + i })), 4), back],
  };
  if (page === 'min') return {
    text: `💵 <b>Minimum buy</b> for ${sym}\nBuys under this are not posted. Now: ${minBuy ? dol(minBuy) : 'every buy'}`,
    kb: [...rows([...MINBUYS.map((v, i) => ({ text: (v === minBuy ? '✅ ' : '') + (v ? dol(v) : 'All'), callback_data: 'cfg:min:' + i })),
      { text: (MINBUYS.includes(minBuy) ? '' : '✅ ') + '✏️ Other', callback_data: 'cfg:min:own' }], 4), back],
  };
  if (page === 'step') return {
    text: `📊 <b>Dollars per emoji</b> for ${sym}\nA $100 buy at $20 shows ${tgEsc((g.emoji || '🟢').repeat(6))}. Now: $${step}`,
    kb: [...rows(STEPS.map((v, i) => ({ text: (v === step ? '✅ ' : '') + '$' + v, callback_data: 'cfg:step:' + i })), 3), back],
  };
  if (page === 'media') return {
    text: `🖼 <b>Buy media</b> for ${sym}\nNow: ${g.media ? g.media.kind : 'none'}\n\nTap Upload, then reply to my message with a photo, GIF or video.`,
    kb: [[{ text: '📤 Upload', callback_data: 'cfg:media:new' }],
         ...(g.media ? [[{ text: '🗑 Remove', callback_data: 'cfg:media:off' }]] : []), back],
  };
  if (page === 'links') return {
    text: `🔗 <b>Links under each buy</b> for ${sym}\nNow: ${links.join(' · ') || 'none'}\n\n`
      + 'Change with <code>/web url</code>, <code>/x url</code>, <code>/tg url</code> — the command alone removes one.',
    kb: [back],
  };
  if (page === 'guard') {
    const gd = g.guard || {}, ttl = TTLS.includes(+gd.ttl) ? +gd.ttl : 5, stay = keeps(gd), st = capState(gd);
    const on = v => v ? '✅ on' : '⬜ off';
    return {
      text: `🛡 <b>Guard</b> for this group\n\n`
        + `<b>Join captcha</b> ${on(gd.captcha)}: new members can read, and write once they verify`
        + (st === 'waits' ? '. Turns on by itself once I have the rights below' : st === 'other' ? `. Off because ${atBot(gd.aside)} is here` : '') + '\n'
        + `<b>Verify in private chat</b> ${on(gd.dm)}: the captcha opens in a chat with me, and who verifies can get pumpbubble news\n`
        + (gd.dm ? `<b>Remove who does not verify</b> ${on(!stay)}${stay ? ': everybody stays, muted for 7 days at most' : `: after ${ttl} min, free to rejoin`}\n` : `They have ${ttl} min, then they are removed and can rejoin\n`)
        + `<b>Welcome message</b> ${on(gd.welcome)}: the newest replaces the one before\n`
        + `<b>Clean joins</b> ${on(gd.clean)}: deletes the "joined" and "left" lines\n\n`
        + 'Your own welcome: <code>/welcome Hi {name}, welcome to {group}!</code>\n\n'
        + 'I need to be an admin with <b>Ban users</b> and <b>Delete messages</b>.',
      kb: [
        [{ text: (gd.captcha ? '✅' : '⬜') + ' Join captcha', callback_data: 'cfg:gcap' }],
        [{ text: (gd.dm ? '✅' : '⬜') + ' Verify in private chat', callback_data: 'cfg:gdm' }],
        ...(gd.dm ? [[{ text: (stay ? '⬜' : '✅') + ' Remove who does not verify', callback_data: 'cfg:gkick' }]] : []),
        ...(stay ? [] : [TTLS.map((m, i) => ({ text: (m === ttl ? '✅ ' : '') + m + ' min', callback_data: 'cfg:gttl:' + i }))]),
        [{ text: (gd.welcome ? '✅' : '⬜') + ' Welcome message', callback_data: 'cfg:gwel' }],
        [{ text: (gd.clean ? '✅' : '⬜') + ' Clean joins', callback_data: 'cfg:gcln' }],
        back,
      ],
    };
  }
  if (page === 'whale') {
    const at = whaleAt(g), react = g.react !== false;
    return {
      text: `🐳 <b>Whale buys</b> for ${sym}\n\n`
        + `A buy of <b>${fmtUsd(at)}</b> or more gets the 🐳 WHALE BUY headline${react ? ', a big 🐳 reaction' : ''}`
        + ` and its own media.\nWhale media: ${g.whaleMedia ? g.whaleMedia.kind : 'none — the usual media is used'}\n\n`
        + `Reactions ${react ? '✅ on' : '⬜ off'} — 🔥 from $1,000, 💯 when a top trader or top caller buys, 🐳 for a whale.`,
      kb: [[{ text: '📤 Upload whale media', callback_data: 'cfg:wmedia:new' }, ...(g.whaleMedia ? [{ text: '🗑 Remove', callback_data: 'cfg:wmedia:off' }] : [])],
           WHALES.map((v, i) => ({ text: (v === at ? '✅ ' : '') + fmtUsd(v).replace(',000', 'K').replace(',500', '.5K'), callback_data: 'cfg:wmin:' + i })),
           [{ text: (react ? '✅' : '⬜') + ' Reactions', callback_data: 'cfg:react' }, { text: '🐳 Whale test', callback_data: 'cfg:wtest' }],
           back],
    };
  }
  if (page === 'style') {
    const classic = g.style !== 'bubble';
    return {
      text: `🎨 <b>Buy style</b> for ${sym}\n\n`
        + `<b>Bubble</b>${classic ? '' : ' ✅'} — how big the buy is, by name and a meter:\n`
        + `🐬 <b>${sym} BUY</b> · <b>$620</b>\n<b>${buyMeter(620)}</b> DOLPHIN\n\n`
        + `<b>Classic</b>${classic ? ' ✅' : ''} — one ${tgEsc(g.emoji || '🟢')} per $${step}, like other buy bots:\n`
        + `${emojiRow(620, g.emoji, step)}\n\n`
        + `<b>Buy card picture</b>${g.card === false ? '' : ' ✅'} — every buy drawn as a picture with your token's art, `
        + `market cap and the buyer's position; a 🧠 top trader or 📣 top KOL is named on it. Used only when you have not set your own media.`,
      kb: [[{ text: (classic ? '' : '✅ ') + '🫧 Bubble', callback_data: 'cfg:style:bubble' },
            { text: (classic ? '✅ ' : '') + '😀 Classic', callback_data: 'cfg:style:classic' }],
           [{ text: (g.card === false ? '⬜' : '✅') + ' Buy card picture', callback_data: 'cfg:card' }],
           [{ text: '🧪 Test alert', callback_data: 'cfg:test' }], back],
    };
  }
  if (page === 'stop') return {
    text: `⏹ Stop posting ${sym} buys here?

This also switches the 🛡 Guard off. To track a different token instead, just send <code>/setup &lt;new contract address&gt;</code> — the guard and your emoji stay.`,
    kb: [[{ text: 'Yes, stop', callback_data: 'cfg:stop:yes' }, { text: 'Cancel', callback_data: 'cfg:main' }]],
  };
  const classic = g.style !== 'bubble';
  return {
    text: `⚙️ <b>${sym}</b> buy alerts\n\n` + (g.off ? '⏸ <b>Paused here.</b> /status says why.\n\n' : '')
      + `Style ${classic ? 'Classic — a row of emoji' : 'Bubble — buy size and a meter'}\n`
      + `Emoji ${tgEsc(g.emoji || '🟢')} · one per $${step}${classic ? '' : ' (classic style)'}\n`
      + `Whales from ${fmtUsd(whaleAt(g))} · reactions ${g.react !== false ? 'on' : 'off'}${g.whaleMedia ? ' · own media' : ''}\n`
      + `Min buy ${minBuy ? dol(minBuy) : 'none — every buy'}\n`
      + `Media ${g.media ? g.media.kind : 'none'}\n`
      + `Links ${links.join(' · ') || 'none'}\n\nAdmins only.`,
    kb: [
      [{ text: '🐳 Whale buys', callback_data: 'cfg:whale' }, { text: '🎨 Style: ' + (classic ? 'Classic' : 'Bubble'), callback_data: 'cfg:style' }],
      [{ text: '🖼 Media', callback_data: 'cfg:media' }, { text: 'Emoji ' + (g.emoji || '🟢'), callback_data: 'cfg:emoji' }],
      [{ text: '💵 Min buy', callback_data: 'cfg:min' }, { text: '📊 $ per emoji', callback_data: 'cfg:step' }],
      [{ text: '🧪 Test alert', callback_data: 'cfg:test' }, { text: '🔗 Links', callback_data: 'cfg:links' }],
      [{ text: '🛡 Guard', callback_data: 'cfg:guard' }, ...(g.token ? [] : [{ text: (g.wars === false ? '⬜' : '✅') + ' ⚔️ Buy wars', callback_data: 'cfg:wars' }])],
      [{ text: (g.news === false ? '⬜' : '✅') + ' 📣 News, Tap wars & offers', callback_data: 'cfg:news' }],
      [{ text: '⏹ Stop alerts', callback_data: 'cfg:stop' }],
      /* only where it would change something: opened in a topic the buys do not go to */
      ...(here !== null && here !== num(g.thread) ? [[{ text: '📍 Post buys in this topic', callback_data: 'cfg:topic' }]] : []),
    ],
  };
}

async function onSettings(ctx0, q, act) {
  const ctx = inTopic(ctx0, q.message), here = topicOf(q.message);
  const { env, store } = ctx;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery',
    { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  const chat = q.message && q.message.chat;
  if (!chat || chat.type === 'private') return ack('This button works in your group.');
  if (!await isAdmin(env, { chat, from: q.from })) return ack('Only group admins can change these.', true);
  let g = await getGroup(store, chat.id);
  if (!g) return ack('Run /setup <contract address> first.', true);

  const show = view => tg(env, 'editMessageText', {
    chat_id: chat.id, message_id: q.message.message_id, text: view.text, parse_mode: 'HTML',
    link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: view.kb },
  }).catch(() => null);
  const save = async (patch, note) => {
    g = { ...g, ...patch };
    await putGroup(store, chat.id, g);
    await ack(note);
    return show(settingsView(g, 'main', here));
  };

  const [what, val] = act.split(':');
  const i = Math.floor(num(val));
  /* the captcha from a button of its own: the setup's reply, or a message of
     ours, which must stay as it is but for the button */
  if (what === 'gset') {
    const on = val === '1';
    if (on) {
      const why = await missingRights(ctx, chat.id, chat.type);
      if (why) {
        const later = /^(Make|I need)/.test(why);
        if (later) await putGroup(store, chat.id, { ...g, guard: askedFor(g.guard) });
        return ack(why + (later ? ' Then it turns on by itself.' : ''), true);
      }
    }
    await putGroup(store, chat.id, { ...g, guard: on ? switchOn(g.guard) : switchOff(g.guard) });
    await ack(on ? '🛡 Captcha on. New members verify in a private chat with me before they can write. Nobody gets removed.' : 'Captcha off.', on);
    if (!on) await release(ctx, chat.id);
    const kb = q.message.reply_markup && q.message.reply_markup.inline_keyboard;
    return kb ? tg(env, 'editMessageReplyMarkup', { chat_id: chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: flipped(kb, on) } }).catch(() => null) : null;
  }
  const GKEY = { gcap: 'captcha', gwel: 'welcome', gcln: 'clean', gdm: 'dm', gkick: 'kick' };
  if (GKEY[what] || (what === 'gttl' && TTLS[i])) {
    let gd = { ttl: 5, ...(g.guard || {}) };
    let note;
    if (what === 'gttl') { gd.ttl = TTLS[i]; note = TTLS[i] + ' minutes to answer'; }
    else {
      /* `kick` was not written down before 2027, when removing was the only way */
      const key = GKEY[what], turnOn = key === 'kick' ? gd.kick === false : !gd[key];
      /* Say so now, not on the first join: a captcha the bot cannot enforce
         mutes nobody and deletes nothing. */
      if (turnOn && (key === 'captcha' || key === 'clean')) {
        const why = await missingRights(ctx, chat.id, key === 'captcha' ? chat.type : '');
        if (why) return ack(why, true);
      }
      /* a captcha switched on for the first time verifies in private chat
         unless the admins say otherwise: that Start is what makes a member
         reachable at all, and the toggle sits right under it */
      if (key === 'captcha') gd = turnOn ? switchOn(gd) : switchOff(gd);
      else gd[key] = turnOn;
      note = { captcha: 'Join captcha', welcome: 'Welcome message', clean: 'Clean joins', dm: 'Verify in private chat', kick: 'Removing' }[key] + (turnOn ? ' on' : ' off')
        + (key === 'dm' && turnOn && !gd.captcha ? ' — switch the join captcha on too' : '');
    }
    g = { ...g, guard: gd };
    await putGroup(store, chat.id, g);
    await ack(note);
    if (what === 'gcap' && !gd.captcha) await release(ctx, chat.id);
    return show(settingsView(g, 'guard'));
  }
  if (what === 'wars') return save({ wars: g.wars === false }, g.wars === false ? 'Buy wars on: your place, once a day at ' + WAR_HOUR + ':00 UTC' : 'Buy wars off');
  if (what === 'news') return save({ news: g.news === false }, g.news === false ? 'On: our news, a reminder every few days at most, and when your token wins or is passed' : 'News, Tap wars and offer posts off');
  if (what === 'topic') return save({ thread: here }, here ? 'Buys post in this topic now' : 'Buys post in the main chat now');
  if (what === 'wmin' && val != null && WHALES[i]) {
    g = { ...g, whaleMin: WHALES[i] };
    await putGroup(store, chat.id, g);
    await ack('Whales from ' + fmtUsd(WHALES[i]));
    return show(settingsView(g, 'whale'));
  }
  if (what === 'card') {
    g = { ...g, card: g.card === false };
    await putGroup(store, chat.id, g);
    await ack(g.card ? 'Buy card on — when no media is set' : 'Buy card off');
    return show(settingsView(g, 'style'));
  }
  if (what === 'react') {
    g = { ...g, react: g.react === false };
    await putGroup(store, chat.id, g);
    await ack(g.react ? 'Reactions on' : 'Reactions off');
    return show(settingsView(g, 'whale'));
  }
  if (what === 'wmedia' && val === 'off') {
    g = { ...g, whaleMedia: null };
    await putGroup(store, chat.id, g);
    await ack('Whale media removed');
    return show(settingsView(g, 'whale'));
  }
  if (what === 'wmedia' && val === 'new') {
    await ack();
    const who = q.from ? `<a href="tg://user?id=${num(q.from.id)}">${tgEsc(q.from.first_name || 'admin')}</a>` : '';
    return say(env, chat.id, `${WHALE_PROMPT} — it goes on every buy of ${fmtUsd(whaleAt(g))} or more. ${who}`,
      { reply_markup: { force_reply: true, selective: true, input_field_placeholder: 'Attach a photo, GIF or video' } });
  }
  if (what === 'wtest') { await ack('Sending a whale test'); return sendTest(ctx, chat.id, g, { whale: true }); }
  if (what === 'style' && (val === 'bubble' || val === 'classic')) {
    g = { ...g, style: val };
    await putGroup(store, chat.id, g);
    await ack(val === 'bubble' ? 'Bubble style — buy size and a meter' : 'Classic style — a row of emoji');
    return show(settingsView(g, 'style'));
  }
  if (what === 'emoji' && val != null && EMOJIS[i]) return save({ emoji: EMOJIS[i] }, 'Emoji ' + EMOJIS[i]);
  if (what === 'min' && val === 'own') {
    await ack();
    const who = q.from ? `<a href="tg://user?id=${num(q.from.id)}">${tgEsc(q.from.first_name || 'admin')}</a>` : '';
    return say(env, chat.id, `${MIN_PROMPT}, like 7500 or 25k. ${who}`,
      { reply_markup: { force_reply: true, selective: true, input_field_placeholder: '10k' } });
  }
  if (what === 'min' && val != null && MINBUYS[i] != null) return save({ minBuy: MINBUYS[i] }, MINBUYS[i] ? 'Hiding buys under ' + dol(MINBUYS[i]) : 'Showing every buy');
  if (what === 'step' && val != null && STEPS[i]) return save({ step: STEPS[i] }, 'One emoji per $' + STEPS[i]);
  if (what === 'media' && val === 'off') return save({ media: null }, 'Media removed');
  if (what === 'media' && val === 'new') {
    await ack();
    /* force_reply opens the reply box; selective + a mention of whoever
       tapped keeps it from opening for every member of the group */
    const who = q.from ? `<a href="tg://user?id=${num(q.from.id)}">${tgEsc(q.from.first_name || 'admin')}</a>` : '';
    return say(env, chat.id, `${MEDIA_PROMPT} — it goes on every buy. ${who}`,
      { reply_markup: { force_reply: true, selective: true, input_field_placeholder: 'Attach a photo, GIF or video' } });
  }
  if (what === 'test') { await ack('Sending a test alert'); return sendTest(ctx, chat.id, g); }
  if (what === 'stop' && val === 'yes') {
    await untrackOld(ctx, chat.id, g, '');
    if (g.guard && g.guard.captcha) await release(ctx, chat.id);
    await removeGroup(store, chat.id);
    if (ctx.audience) await ctx.audience('mute', { id: chat.id }).catch(() => null);      // stopped is stopped: no news either
    await resync(ctx);
    await ack('Stopped');
    return tg(env, 'editMessageText', { chat_id: chat.id, message_id: q.message.message_id,
      text: 'Stopped — no more buy alerts here, and the guard is off. /setup <code>&lt;contract address&gt;</code> to start again.', parse_mode: 'HTML' }).catch(() => null);
  }
  await ack();
  return show(settingsView(g, ['emoji', 'min', 'step', 'media', 'links', 'stop', 'guard', 'style', 'whale'].includes(what) ? what : 'main', here));
}

/* ================================================================= guard */
/* Joins, the captcha and the welcome. State lives in the GroupGuard Durable
   Object (src/guard.mjs has the why); this is the Telegram side. */

const PERMS = ['can_send_messages', 'can_send_audios', 'can_send_documents', 'can_send_photos',
  'can_send_videos', 'can_send_video_notes', 'can_send_voice_notes', 'can_send_polls',
  'can_send_other_messages', 'can_add_web_page_previews', 'can_invite_users'];
const perms = v => Object.fromEntries(PERMS.map(k => [k, v]));
const mention = u => `<a href="tg://user?id=${num(u && u.id)}">${tgEsc(String((u && (u.first_name || u.username)) || 'there').slice(0, 32))}</a>`;
const del = (env, chatId, id) => id ? tg(env, 'deleteMessage', { chat_id: chatId, message_id: id }).catch(() => null) : null;

async function missingRights(ctx, chatId, type = '') {
  if (type === 'group') return 'Telegram allows a captcha only in supergroups. In the group\u2019s settings make “Chat history for new members” visible, then try again.';
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  if (!bot || !bot.id) return 'Could not check my admin rights — try again.';
  let m = null;
  try { m = await tg(ctx.env, 'getChatMember', { chat_id: chatId, user_id: bot.id }); } catch {}
  if (!m || m.status !== 'administrator') return 'Make me an admin first, with Ban users and Delete messages.';
  if (!m.can_restrict_members) return 'I need the Ban users right to mute new members.';
  if (!m.can_delete_messages) return 'I need the Delete messages right.';
  return '';
}

const unmute = (env, chatId, uid) => tg(env, 'restrictChatMember', { chat_id: chatId, user_id: uid, permissions: perms(true) }).catch(() => null);

/* The captcha went off: whoever was still waiting may write again, ten now and
   the rest by the object's clock, and the "tap to verify" messages go. */
async function release(ctx, chatId, opts = {}) {
  const r = ctx.guard ? await ctx.guard(chatId, 'open', { take: 10, ...opts }).catch(() => null) : null;
  if (r) await Promise.all([...(r.drop || []).slice(0, 8).map(id => del(ctx.env, chatId, id)), ...(r.ids || []).map(u => unmute(ctx.env, chatId, u))]);
}

/* ---- on by default (src/captcha.mjs has the why) */
const guardBot = async (ctx, chatId) => {
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  return otherGuard(await tg(ctx.env, 'getChatAdministrators', { chat_id: chatId, return_bots: true }).catch(() => []), bot && bot.id);
};
/* What a /setup does about the captcha: { guard, line, row }. On for a group
   set up for the first time; one that ran without it is offered it, once a
   setup, unless its admin turned it off. */
async function captchaAtSetup(ctx, chat, prev) {
  const gd = (prev && prev.guard) || null, none = { guard: null, line: '', row: null };
  if (!ctx.guard || !capOpen(gd)) return none;
  const why = await missingRights(ctx, chat.id, chat.type);
  if (prev && !(gd && gd.auto === 'wait')) return why ? none : { guard: null, line: SAY.offer + '\n', row: [CAP_ON] };
  if (why) return { guard: { ttl: 5, ...(gd || {}), auto: 'wait' }, line: SAY.wait + '\n', row: null };
  const who = await guardBot(ctx, chat.id);
  if (who) return { guard: stoodAside(gd, who), line: SAY.aside(who) + '\n', row: [CAP_ON] };
  return { guard: switchOn(gd, true), line: SAY.on + '\n', row: [CAP_OFF] };
}
/* It waited for the rights and may have them now. True when it is on. */
async function captchaNow(ctx, chat, g) {
  if (!ctx.guard || await missingRights(ctx, chat.id, chat.type)) return false;
  const asked = !!g.guard.asked, who = asked ? '' : await guardBot(ctx, chat.id), on = !who;
  await putGroup(ctx.store, chat.id, { ...g, guard: on ? switchOn(g.guard, !asked) : stoodAside(g.guard, who) });
  await say(ctx.env, chat.id, on ? SAY.on : SAY.aside(who), { reply_markup: { inline_keyboard: [[on ? CAP_OFF : CAP_ON]] } });
  return on;
}
const waitMem = new Map();        // group → when its rights were last asked about, on a join

async function onJoinLeave(ctx, msg) {
  const { env, store } = ctx;
  const chat = msg.chat;
  const g = await getGroup(store, chat.id);
  const gd = g && g.guard;
  if (!gd) return;
  if (gd.clean) await del(env, chat.id, msg.message_id);
  /* on by default it reads the member update alone: only that says who let
     them in, and it always comes to a bot that may mute */
  if (gd.captcha && gd.auto) return;
  /* bots are added by admins, not by spammers joining a link */
  for (const u of msg.new_chat_members || []) if (u && !u.is_bot) await onJoin(ctx, chat, u, g, { by: msg.from });
}

/* A join seen as a member update: the only signal in a group that hides its
   join messages. Muting and unmuting also arrive here and are not joins. */
async function onChatMember(ctx, cm) {
  const chat = cm.chat;
  if (!chat || chat.type === 'private') return;
  const was = cm.old_chat_member && cm.old_chat_member.status;
  const now = cm.new_chat_member && cm.new_chat_member.status;
  const u = cm.new_chat_member && cm.new_chat_member.user;
  if (!u || u.is_bot) return;
  const out = was === 'left' || was === 'kicked' || !was || (was === 'restricted' && cm.old_chat_member.is_member === false);
  const joined = out && (now === 'member' || (now === 'restricted' && cm.new_chat_member.is_member));
  if (!joined) {
    /* another bot muted a newcomer: if ours is only on by default, it goes */
    if (now === 'restricted' && cm.new_chat_member.can_send_messages === false && cm.from && cm.from.is_bot) await secondGuard(ctx, chat, u, cm.from);
    return;
  }
  let g = await getGroup(ctx.store, chat.id);
  if (g && g.guard && g.guard.auto === 'wait' && Date.now() - (waitMem.get(chat.id) || 0) > 600_000) {
    waitMem.set(chat.id, Date.now());
    if (waitMem.size > 2000) waitMem.delete(waitMem.keys().next().value);
    if (await captchaNow(ctx, chat, g).catch(() => false)) g = await getGroup(ctx.store, chat.id);
  }
  if (g && g.guard) await onJoin(ctx, chat, u, g, { cm, by: cm.from });
}

async function secondGuard(ctx, chat, u, from) {
  const g = await getGroup(ctx.store, chat.id);
  if (!g || !g.guard || !g.guard.captcha || !g.guard.auto || !ctx.guard) return;
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  if (!bot || from.id === bot.id) return;
  const r = await ctx.guard(chat.id, 'other', { uid: u.id }).catch(() => null);
  if (r && r.ok) await standAside(ctx, chat, g, from, u, r.drop);
}
/* `u` stays muted: that is the other bot's check, and its to end */
async function standAside(ctx, chat, g, from, u, drop = []) {
  const who = (from && from.username) || '';
  await putGroup(ctx.store, chat.id, { ...g, guard: stoodAside(g.guard, who) });
  for (const id of drop || []) await del(ctx.env, chat.id, id);
  await release(ctx, chat.id, { skip: u.id });
  await say(ctx.env, chat.id, SAY.stepped(who), { reply_markup: { inline_keyboard: [[CAP_ON]] } });
}

/* Somebody already vouched for them: an admin added them by hand, or let them
   in. A captcha on by default also takes another bot's word, a portal's invite
   link or its approval; one an admin switched on asks everyone who came alone. */
async function vouched(ctx, chat, u, gd, cm, by) {
  const link = (cm && cm.invite_link) || null, auto = !!gd.auto;
  if (auto && link && link.creator && link.creator.is_bot) {
    const bot = await me(ctx.env, ctx.store).catch(() => null);
    if (bot && link.creator.id !== bot.id) return true;
  }
  if (!by || by.id === u.id || ((cm && cm.via_join_request) || (link && link.creates_join_request) ? !auto : false)) return false;
  return !!by.is_bot || isAdmin(ctx.env, { chat, from: by });
}

async function onJoin(ctx, chat, u, g, { cm = null, by = null } = {}) {
  const { env } = ctx;
  const gd = g.guard || {};
  if ((!gd.captcha && !gd.welcome) || !ctx.guard) return;
  const ask = !!gd.captcha && !await vouched(ctx, chat, u, gd, cm, by);
  /* already muted when they walked in: an admin's doing. Passing our captcha
     used to unmute them, so leaving and coming back was a way out of a mute. */
  const m = !ask ? null : cm ? cm.new_chat_member : await tg(env, 'getChatMember', { chat_id: chat.id, user_id: u.id }).catch(() => null);
  const mute = !!m && m.status === 'restricted' && m.can_send_messages === false;
  const j = await ctx.guard(chat.id, 'join', { uid: u.id, captcha: ask, ttlMin: gd.ttl, keep: keeps(gd), muted: mute }).catch(() => null);
  if (!j || j.dup) return;
  if (j.leave) return j.other && gd.auto ? standAside(ctx, chat, g, null, u) : undefined;
  if (j.captcha) {
    const muted = await tg(env, 'restrictChatMember', {
      chat_id: chat.id, user_id: u.id, permissions: perms(false), use_independent_chat_permissions: true,
      until_date: Math.floor((Date.now() + KEEP_MS) / 1000),          // if this bot is taken out, nobody is left muted for good
    }).then(() => true).catch(() => false);
    if (muted && gd.dm) {
      /* verify in private: the button opens a chat with the bot, and that
         Start is what puts the member on the list */
      const bot = await me(env, ctx.store).catch(() => null);
      if (bot && bot.username) {
        if (j.keep && !j.post) return;
        const m = await say(env, chat.id,
          `👋 ${mention(u)}, welcome to <b>${tgEsc(chat.title || 'the group')}</b>!\n\n`
          + (j.keep ? 'New here? Verify to write in this chat. It opens a private chat with me.'
            : `Tap below to verify — it opens a private chat with me. You have ${j.ttl} min.`),
          { reply_markup: { inline_keyboard: [[{ text: '✅ Verify', url: 'https://t.me/' + bot.username + '?start=' + codeOf(chat.id) }]] } });
        if (m && j.keep) {
          const r = await ctx.guard(chat.id, 'ask', { uid: u.id, msg: m.message_id }).catch(() => null);
          for (const id of (r && r.drop) || []) await del(env, chat.id, id);
        } else if (m) await ctx.guard(chat.id, 'msg', { uid: u.id, msg: m.message_id }).catch(() => null);
        return;
      }
    }
    if (muted) {
      const kb = [];
      j.options.forEach((e, i) => { if (i % 4 === 0) kb.push([]); kb[kb.length - 1].push({ text: e, callback_data: `cap:${u.id}:${i}` }); });
      const m = await say(env, chat.id,
        `👋 ${mention(u)}, welcome to <b>${tgEsc(chat.title || 'the group')}</b>!\n\n`
        + `Tap the ${j.target} below to unlock chat. You have ${j.ttl} min.`,
        { reply_markup: { inline_keyboard: kb } });
      if (m) await ctx.guard(chat.id, 'msg', { uid: u.id, msg: m.message_id }).catch(() => null);
      return;
    }
    /* could not mute (rights removed since it was switched on): no captcha
       nobody enforces — forget it and fall through to the welcome */
    await ctx.guard(chat.id, 'drop', { uid: u.id }).catch(() => null);
  }
  if (gd.welcome) await postWelcome(ctx, chat, u, g);
}

export function welcomeText(g, chat, u) {
  const gd = g.guard || {};
  const tpl = gd.text || '👋 Welcome {name} to {group}!\n\n🫧 ${sym} is live on the bubble map — buys post here as they happen.';
  /* function replacers: a name, title or ticker containing "$&" or "$'"
     would otherwise be expanded by replace() into pieces of the message */
  const name = mention(u), group = '<b>' + tgEsc((chat && chat.title) || 'the group') + '</b>', sym = tgEsc(g.sym || '');
  return tgEsc(tpl)
    .replace(/\{name\}/g, () => name)
    .replace(/\{group\}/g, () => group)
    .replace(/\{sym\}/g, () => sym);
}

async function postWelcome(ctx, chat, u, g) {
  const { env } = ctx;
  const has = g.mint || g.token;
  const L = has ? tokenLinks(env, g) : null;
  const buttons = L ? [[
    { text: '📊 Chart', url: L.chart }, { text: '💲 Buy', url: L.buy }, { text: '🫧 Bubble', url: L.bubble },
  ]] : [];
  const m = await say(env, chat.id, welcomeText(g, chat, u), buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {});
  if (!m) return;
  const r = await ctx.guard(chat.id, 'welcome', { msg: m.message_id }).catch(() => null);
  if (r && r.prev) await del(env, chat.id, r.prev);
}

async function onCaptcha(ctx, q, rest) {
  const { env, store } = ctx;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery',
    { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  const [uidS, iS] = rest.split(':');
  const uid = Math.floor(num(uidS));
  const chat = q.message && q.message.chat;
  if (!chat || !ctx.guard) return ack();
  if (!q.from || q.from.id !== uid) return ack('This check is for the new member.', true);
  const r = await ctx.guard(chat.id, 'answer', { uid, i: Math.floor(num(iS)) }).catch(() => null);
  if (!r || r.result === 'none' || r.result === 'expired') {
    await ack('This check has expired.', true);
    return del(env, chat.id, q.message.message_id);
  }
  if (r.result === 'wrong') return ack(`❌ Not that one — ${r.left} ${r.left === 1 ? 'try' : 'tries'} left.`, true);
  if (r.result === 'fail') {
    await ack('❌ Wrong. You can rejoin in a minute.', true);
    await kick(env, chat.id, uid);
    return del(env, chat.id, q.message.message_id);
  }
  /* passed: "True for all permissions lifts restrictions" — the member falls
     back to the group's own defaults, not to more than them */
  await tg(env, 'restrictChatMember', { chat_id: chat.id, user_id: uid, permissions: perms(true) }).catch(() => null);
  await ack('✅ Verified — welcome!');
  await del(env, chat.id, q.message.message_id);
  const g = await getGroup(store, chat.id);
  if (g && g.guard && g.guard.welcome) await postWelcome(ctx, chat, q.from, g);
}

const codeOf = id => 'v_' + (id < 0 ? 'm' + (-id) : String(id));
const chatFromCode = code => { const s = String(code || ''); return s.startsWith('m') ? -Number(s.slice(1)) : Number(s); };

async function verifyStart(ctx, msg, arg) {
  const { env } = ctx;
  const code = arg.slice(2);
  const chatId = chatFromCode(code);
  const uid = msg.from.id;
  const p = ctx.guard ? await ctx.guard(chatId, 'peek', { uid }).catch(() => null) : null;
  if (p && p.wait) return say(env, msg.chat.id, `Wait ${p.wait} seconds, then try again.`, await againKb(ctx, chatId));
  if (!p || !p.ok) return say(env, msg.chat.id, 'Nothing to verify right now. If you just joined a group, tap its ✅ Verify button again — or rejoin if the time ran out.');
  let title = 'the group';
  try { const ch = await tg(env, 'getChat', { chat_id: chatId }); if (ch && ch.title) title = ch.title; } catch {}
  const kb = [];
  p.options.forEach((e, i) => { if (i % 4 === 0) kb.push([]); kb[kb.length - 1].push({ text: e, callback_data: `vcap:${code}:${i}` }); });
  return say(env, msg.chat.id,
    `🛡 Verify to chat in <b>${tgEsc(title)}</b>\n\nTap the ${p.target} below.\n\n<i>${DISCLOSURE}</i>`,
    { reply_markup: { inline_keyboard: kb } });
}

const againKb = async (ctx, chatId) => {
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  return bot && bot.username ? { reply_markup: { inline_keyboard: [[{ text: 'Try again', url: 'https://t.me/' + bot.username + '?start=' + codeOf(chatId) }]] } } : {};
};

async function onVerifyAnswer(ctx, q, rest) {
  const { env, store } = ctx;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery',
    { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  const [code, iS] = rest.split(':');
  const chatId = chatFromCode(code);
  const uid = q.from.id;
  const dm = q.message && q.message.chat && q.message.chat.id;
  const edit = (text, kb = {}) => tg(env, 'editMessageText', { chat_id: dm, message_id: q.message.message_id, text, parse_mode: 'HTML', ...kb }).catch(() => null);
  if (!ctx.guard || !chatId) return ack();
  const r = await ctx.guard(chatId, 'answer', { uid, i: Math.floor(num(iS)) }).catch(() => null);
  if (!r || r.result === 'none' || r.result === 'expired') { await ack(); return edit('This check has expired — rejoin the group to get a new one.'); }
  if (r.result === 'wrong') return ack(`❌ Not that one — ${r.left} ${r.left === 1 ? 'try' : 'tries'} left.`, true);
  if (r.result === 'again') { await ack(); return edit('❌ Not that one. Wait a minute, then try again.', await againKb(ctx, chatId)); }
  if (r.result === 'fail') {
    await ack();
    await kick(env, chatId, uid);
    await del(env, chatId, r.msg);
    return edit('❌ Wrong. You can rejoin the group in a minute and try again.');
  }
  await unmute(env, chatId, uid);
  await ack('✅ Verified');
  for (const id of r.drop || [r.msg]) await del(env, chatId, id);
  /* they came for the group, not for us: the way off the list is right here */
  await edit('✅ <b>Verified.</b> You can write in the group now.\n\n<i>You also get pumpbubble updates here. 🔕 turns them off.</i>', { reply_markup: { inline_keyboard: [[MENU_BTN, UNSUB]] } });
  const g = await getGroup(store, chatId);
  if (g && g.guard && g.guard.welcome) {
    let chat = { id: chatId, title: '' };
    try { const ch = await tg(env, 'getChat', { chat_id: chatId }); if (ch) chat = ch; } catch {}
    await postWelcome(ctx, chat, q.from, g);
  }
}

/* One DM from the list (the AudienceDO's sender). Every message carries the
   way out; 'gone' means blocked or deleted, and the list forgets them. */
export async function dmResult(env, id, html, buttons = [], { unsub = true, media = null, above = false, silent = false, preview = unsub } = {}) {
  try {
    /* a mass DM carries Unsubscribe; a tracker alert carries its own way out */
    const sent = await sendMsg(env, id, { html, media, above, silent, preview, buttons: [...(Array.isArray(buttons) ? buttons : []), ...(unsub ? [[UNSUB]] : [])] });
    return { r: 'ok', ...(media && !media.id ? { file: fileOf(sent) } : {}) };
  } catch (e) { return refusal(e); }
}

/* One message with its picture, GIF or video. `media` is { kind, id } for a file
   Telegram already has, or { kind, bytes, type, name } for one it does not. */
const SENDS = { photo: 'sendPhoto', animation: 'sendAnimation', video: 'sendVideo', document: 'sendDocument' };
export function sendMsg(env, chatId, { html = '', buttons = [], media = null, above = false, silent = false, preview = false } = {}, { thread = 0 } = {}) {
  const base = { chat_id: chatId, parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons }, ...(thread ? { message_thread_id: thread } : {}), ...(silent ? { disable_notification: true } : {}) };
  const method = media && SENDS[media.kind];
  if (!method) return tg(env, 'sendMessage', { ...base, text: html, link_preview_options: { is_disabled: !preview } });
  const body = { ...base, caption: html, ...(above && media.kind !== 'document' ? { show_caption_above_media: true } : {}) };
  return media.id ? tg(env, method, { ...body, [media.kind]: media.id })
    : tgUpload(env, method, body, media.kind, media.bytes, media.name || 'file', { type: media.type, ms: 60_000 });
}
/* the file Telegram made of an upload, to send again without the bytes: a GIF or a
   silent video comes back as an animation whatever it was sent as */
export const fileOf = m => { const k = m && ['animation', 'video', 'document'].find(x => m[x] && m[x].file_id);
  return m && m.photo && m.photo.length ? { kind: 'photo', id: m.photo[m.photo.length - 1].file_id } : k ? { kind: k, id: m[k].file_id } : null; };

/* why Telegram said no, in the words the senders go by (src/audience.mjs) */
export function refusal(e) {
  const why = String((e && (e.description || e.message)) || '').replace(/bot\d+:[\w-]+/g, 'bot…').slice(0, 200);
  if (/blocked|deactivated|chat not found|user not found|PEER_ID_INVALID|initiate conversation/i.test(why)) return { r: 'gone', why };
  if ((e && e.code) === 429 || /too many requests/i.test(why)) return { r: 'limited', why, after: num(e.params && e.params.retry_after) || 5 };
  if (/can.t parse|message (text |caption )?is (empty|too long)|BUTTON_|unsupported|URL host|URL is invalid|wrong HTTP URL|PHOTO_INVALID|IMAGE_PROCESS_FAILED|PHOTO_SAVE_FILE|file is too big|wrong (remote )?file/i.test(why)) return { r: 'bad', why };
  return { r: 'fail', why };
}

/* The console's list of groups: every group configured with /setup, joined
   with every group that ever added the bot (the AudienceDO keeps those, set
   up or not), and Telegram's own title, @username and member count, read
   live — for the first 20, since the free plan allows a Worker invocation 50
   subrequests and each group costs two — and kept for five minutes. */
let groupListAt = 0, groupLive = new Map();   // id → { at, title, username, type, members, lost }
export async function groupList(ctx, { fresh = false, live: ask = true } = {}) {
  /* what Telegram said is kept five minutes; what the operator can change with a
     button is read every time, or a removed group would still be on the list */
  if (!fresh && Date.now() - groupListAt < 300_000) ask = false;
  const { env, store } = ctx;
  const [run, paused, posts] = await Promise.all([store.get(K.groups), store.get(K.paused), store.get(POSTS_KEY).catch(() => null)]);
  const ids = [...new Set([...(run || []), ...(paused || [])])], counted = (posts && posts.mem) || {};
  const seen = ctx.audience ? (((await ctx.audience('groups').catch(() => null)) || {}).list || []) : [];
  const by = new Map();
  for (const s of seen) by.set(String(s.id), { id: s.id, seen: s });
  for (const id of ids) by.set(String(id), { ...(by.get(String(id)) || { id: +id }), configured: true });
  const rows = [...by.values()];
  const conf = rows.filter(r => r.configured);
  const cfgs = store.getMany ? await store.getMany(conf.map(r => K.group(r.id))).catch(() => null) : null;
  for (const [i, r] of conf.entries()) r.cfg = cfgs ? cfgs[i] : await getGroup(store, r.id).catch(() => null);
  const gone = r => !r.configured && r.seen && (r.seen.status === 'left' || r.seen.status === 'kicked');
  /* twenty a call, the ones never read or read longest ago first: each press
     of Refresh reads twenty more, and what was read stays */
  const seenAt = r => (groupLive.get(String(r.id)) || {}).at || 0;
  const live = !ask ? [] : rows.filter(r => !gone(r)).sort((a, b) => seenAt(a) - seenAt(b) || (b.configured ? 1 : 0) - (a.configured ? 1 : 0)).slice(0, 20);
  for (let i = 0; i < live.length; i += 5) {
    await Promise.all(live.slice(i, i + 5).map(async r => {
      try {
        const c = await tg(env, 'getChat', { chat_id: r.id });
        r.title = c.title || ''; r.username = c.username || ''; r.type = c.type || '';
      } catch (e) { if (/not found|kicked|forbidden|bot is not a member/i.test(String(e.description || e.message || ''))) r.lost = true; }
      if (!r.lost) { try { r.members = await tg(env, 'getChatMemberCount', { chat_id: r.id }); } catch { /* unknown */ } }
      groupLive.set(String(r.id), { at: Date.now(), title: r.title, username: r.username, type: r.type, members: r.members, lost: r.lost });
    }));
  }
  for (const r of rows) { const m = groupLive.get(String(r.id)); if (m && r.members === undefined && !r.title) Object.assign(r, { title: m.title, username: m.username, type: m.type, members: m.members, lost: m.lost }); }
  const rank = s => ['tracking', 'paused', 'not set up', 'removed'].indexOf(s);
  const out = rows.map(r => {
    const s = r.seen || {}, c = r.cfg || null;
    const status = r.lost || gone(r) ? 'removed' : c && c.off ? 'paused' : r.configured ? 'tracking' : 'not set up';
    const daily = (counted[r.id] || [null])[0];                    // the once-a-day count, until Telegram is asked again
    return {
      id: r.id, status,
      title: clean(r.title || s.title || '', 80), username: r.username || s.username || '', type: r.type || s.type || '',
      members: r.members != null && Number.isFinite(+r.members) ? +r.members : daily,
      ...(c && c.off ? { off: c.off, offAt: c.offAt || 0 } : c && c.keep ? { keep: true } : {}),
      token: c ? { sym: c.sym || '', chain: c.chain || 'solana', addr: c.mint || c.token || '' } : null,
      guard: !!(c && c.guard && (c.guard.captcha || c.guard.welcome || c.guard.clean)),
      captcha: capState(c && c.guard), ...(c && c.guard && c.guard.aside ? { aside: c.guard.aside } : {}),
      welcome: !!(c && c.guard && c.guard.welcome),
      news: c ? c.news !== false : !s.mute,                       // whether it takes our posts
      setupAt: (c && c.at) || 0, addedAt: s.addedAt || 0, leftAt: s.leftAt || 0,
      by: s.by ? { id: s.by, name: s.byName || '', user: s.byUser || '' } : (c && c.by ? { id: c.by, name: '', user: '' } : null),
    };
  }).sort((a, b) => rank(a.status) - rank(b.status) || (b.members || 0) - (a.members || 0) || (b.addedAt || 0) - (a.addedAt || 0));
  if (ask) groupListAt = Date.now();
  return out;
}

/* A ban this short lifts itself: removed now, free to rejoin in a minute. */
const kick = (env, chatId, uid) => tg(env, 'banChatMember', {
  chat_id: chatId, user_id: uid, until_date: Math.floor(Date.now() / 1000) + KICK_S,
}).catch(() => null);

/* Called by the GroupGuard alarm with whoever let their captcha run out, and
   whoever waited in a group that has switched it off (`free`). */
export async function guardExpire(env, chatId, list, free = []) {
  for (const uid of free) await unmute(env, chatId, uid);
  for (const p of list || []) {
    await kick(env, chatId, p.uid);
    await del(env, chatId, p.msg);
  }
}

/* Private chat: /start offers the opt-in keyboard and stores nothing until a
   choice is made. /stop forgets the user entirely. */
async function onPrivate(ctx, msg) {
  const { env, store } = ctx;
  const c = command(msg.text || '');
  const uid = msg.from && msg.from.id;
  if (!uid) return;
  if (c && c.cmd === 'stop') {
    await forgetUser(store, uid);
    if (ctx.audience) { await ctx.audience('purge', { id: uid }).catch(() => null); await resync(ctx); }
    return say(env, msg.chat.id, 'Done — nothing more from me. /start any time.');
  }
  /* anyone talking to the bot in private has pressed Start: on the list */
  if (ctx.audience && !(msg.from && msg.from.is_bot)) {
    const arg = c && c.cmd === 'start' ? String(c.arg || '') : '';
    await ctx.audience('add', {
      id: uid, src: c && c.cmd === 'start' ? (arg || 'start').split('_')[0] : 'chat',
      name: [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' '), user: msg.from.username || '',
      /* a captcha's Start names its group: the console counts who each group brought */
      ...(/^v_m?\d{1,20}$/.test(arg) ? { via: chatFromCode(arg.slice(2)) } : {}),
    }).catch(() => null);
  }
  if (c && c.cmd === 'start' && /^v_m?\d{1,20}$/.test(c.arg || '')) return verifyStart(ctx, msg, c.arg);
  /* a pasted contract address is the start of a purchase */
  const pasted = String(msg.text || '').trim();
  if (!c && isCA(pasted)) return shopFor(ctx, msg.chat.id, pasted);
  /* Nothing typed here goes unanswered: a half-pasted address says so, and
     anything else points at what the bot can do. A photo or a sticker (no
     text) gets nothing — there is nothing to say about it. */
  if (!c) {
    if (!pasted) return;
    const partial = /^(0x[0-9a-fA-F]{6,}|[1-9A-HJ-NP-Za-km-z]{20,})$/.test(pasted);
    return say(env, msg.chat.id, partial
      ? 'That looks like part of an address — paste the whole thing, from a token\u2019s page or a wallet.'
      : 'Paste a token address to buy or boost it, or a wallet address to track it. Everything else is in the menu:',
      { reply_markup: { inline_keyboard: [[MENU_BTN, { text: '❓ How it works', callback_data: 'help:menu' }]] } });
  }
  if (c.cmd === 'start' && c.arg) {
    const [what, ca] = [c.arg.split('_')[0], c.arg.slice(c.arg.indexOf('_') + 1)];
    if ((what === 'boost' || what === 'ad') && isCA(ca)) return shopFor(ctx, msg.chat.id, ca, what);
    /* t.me/<bot>?start=track_<wallet> — "Follow in Telegram" on the wallet page */
    if (what === 'track' && isMint(ca)) return trackWallet(ctx, msg.chat.id, uid, ca, '');
    if (what === 'boost' || what === 'ads' || what === 'ad') return askForToken(ctx, msg.chat.id, what);
  }
  if (c.cmd === 'boost' || c.cmd === 'ads' || c.cmd === 'ad') return askForToken(ctx, msg.chat.id, c.cmd);
  if (c.cmd === 'track') {
    const [wallet = '', ...rest] = c.arg.split(/\s+/);
    if (!wallet) return trackerMenu(ctx, msg.chat.id, uid);
    return trackWallet(ctx, msg.chat.id, uid, wallet, rest.join(' '));
  }
  if (c.cmd === 'untrack') {
    const wallet = c.arg.split(/\s+/)[0] || '';
    if (!ctx.audience) return;
    await ctx.audience('unfollow', { id: uid, wallet });
    await resync(ctx);
    return say(env, msg.chat.id, 'Stopped tracking <code>' + tgEsc(wallet) + '</code>.');
  }
  /* the operator's console tests a DM by id, and Telegram's apps show nobody theirs */
  if (c.cmd === 'id') return say(env, msg.chat.id, 'Your Telegram ID: <code>' + num(uid) + '</code>');
  if (c.cmd === 'wallets' || c.cmd === 'tracker') return trackerMenu(ctx, msg.chat.id, uid);
  if (c.cmd === 'start' || c.cmd === 'menu') return sendMenu(ctx, msg.chat.id);
  if (c.cmd === 'help') return sendHelp(ctx, msg.chat.id, 'menu');
  if (c.cmd === 'buybot' || c.cmd === 'setup') return sendHelp(ctx, msg.chat.id, 'group');
  if (c.cmd === 'toptraders' || c.cmd === 'smart') return sendHelp(ctx, msg.chat.id, 'traders');
  if (c.cmd === 'wars' || c.cmd === 'war' || c.cmd === 'buywars') return sendWars(ctx, msg.chat.id, null);
  if (c.cmd === 'callers' || c.cmd === 'calls') return sendCallers(ctx, msg.chat.id, uid);
  return say(env, msg.chat.id, 'I don\u2019t know that command. Type / to see mine, or:',
    { reply_markup: { inline_keyboard: [[MENU_BTN, { text: '❓ How it works', callback_data: 'help:menu' }]] } });
}

/* ============================================================== menus */
/* What somebody sees in a private chat. The first screen says what the bot
   is for in four lines and puts each behind a button; the detail is one tap
   down, in Help, edited in place so the chat does not fill with menus. The
   disclosure stays on the first screen: it is the condition the mass DM
   was built on (see CLAUDE.md). */
export const MENU_BTN = { text: '🏠 Menu', callback_data: 'menu' };
const addToGroupUrl = (bot, ca = '') => 'https://t.me/' + bot.username + '?startgroup=setup' + (ca ? '_' + ca : '') + '&admin=delete_messages+restrict_members+pin_messages+invite_users';

export function mainMenu(env, bot) {
  const text = '🫧 <b>pumpbubble</b> — the live pump.fun bubble map, in Telegram.\n\n'
    + '➕ <b>Buy bot</b> — free buy alerts, a join captcha and a welcome for your token\u2019s group\n'
    + '👛 <b>Wallet tracker</b> — every buy and sell of any wallet, copied in one tap\n'
    + '🧠 <b>Top traders</b> — follow pump.fun\u2019s best, by profit actually banked\n'
    + '📣 <b>Callers</b> — pump.fun\u2019s best callers, measured; their calls here first\n'
    + '⚡ <b>Promote</b> — make a token gold on the map, or advertise it\n\n'
    + 'Or just paste a token or wallet address here.\n\n'
    + '<i>' + DISCLOSURE + '</i>';
  const kb = [];
  /* Add-to-group asks for the admin rights the guard needs up front —
     Telegram's startgroup link can request them — so an owner is not sent
     back to promote the bot by hand before the captcha works. */
  if (bot && /^\w+$/.test(bot.username || '')) kb.push([{ text: '➕ Add the buy bot to my group', url: addToGroupUrl(bot) }]);
  kb.push([{ text: '👛 Wallet tracker', callback_data: 'trk:menu' }, { text: '🧠 Follow top traders', callback_data: 'trk:smart' }]);
  kb.push([{ text: '📣 Top callers', callback_data: 'call:menu' }, { text: '🔥 Live calls', url: site(env) + '/?source=calls' }]);
  kb.push([{ text: '⚡ Boost a token', callback_data: 'shop:boost' }, { text: '📣 Advertise', callback_data: 'shop:ads' }]);
  kb.push([{ text: '🫧 Open the map', url: site(env) }, { text: '💬 Community', url: community(env) }]);
  kb.push([{ text: '𝕏 Follow on X', url: xProfile(env) }, { text: '❓ How it works', callback_data: 'help:menu' }]);
  kb.push([UNSUB]);
  if (pumpJoin(env)) kb.push([{ text: '🟢 New to pump.fun? Create an account', url: pumpJoin(env) }]);
  return { text, keyboard: kb };
}

export function helpScreen(env, bot, topic) {
  const back = [{ text: '⬅️ Back', callback_data: 'help:menu' }, MENU_BTN];
  const add = bot && /^\w+$/.test(bot.username || '') ? [{ text: '➕ Add the buy bot to my group', url: addToGroupUrl(bot) }] : null;
  const T = {
    menu: {
      text: '❓ <b>How it works</b> — pick a topic:',
      keyboard: [
        [{ text: '➕ Buy bot for my group', callback_data: 'help:group' }],
        [{ text: '👛 Wallet tracker', callback_data: 'help:wallets' }, { text: '🧠 Top traders', callback_data: 'help:traders' }],
        [{ text: '📣 Callers', callback_data: 'help:callers' }],
        [{ text: '⚡ Boosts and ads', callback_data: 'help:promote' }, { text: '🔕 Messages and safety', callback_data: 'help:privacy' }],
        [MENU_BTN],
      ],
    },
    group: {
      text: '➕ <b>Buy bot for your group</b> — free\n\n'
        + '1. Tap <b>Add the buy bot to my group</b>, pick the group, and keep the admin rights it asks for — the captcha needs them.\n'
        + '2. In the group, paste the token\u2019s contract address — that is the setup (or send <code>/setup &lt;address&gt;</code>). Solana, Base, Ethereum and Robinhood Chain all work. (Faster still: paste the address here and tap <b>Buy alerts in my group</b>; the bot arrives set up.)\n'
        + '3. Send /settings for buttons: a picture or GIF on every buy, the emoji, a minimum buy, and 🛡 Guard — join captcha, welcome message, clean joins.\n\n'
        + `A token\u2019s first setup also gets ${BOT_BONUS.toLocaleString('en-US')} free Tap wars taps, and the group is invited to tap: ${AD_MIN.toLocaleString('en-US')} taps in a day win a free ad slot for ${PRIZE_MS / 36e5} hours, ${GOLD_MIN.toLocaleString('en-US')} a golden bubble. Only coins whose group runs this bot can win. /tap shows where it stands.`,
      keyboard: [...(add ? [add] : []), back],
    },
    wallets: {
      text: '👛 <b>Wallet tracker</b>\n\n'
        + '• Paste a wallet address here, or send <code>/track WALLET name</code>.\n'
        + '• Every buy and sell arrives here within seconds, with <b>⚡ Copy buy</b> — it opens the same trade in your own wallet.\n'
        + '• Up to ' + MAX_FOLLOWS + ' wallets. /wallets lists them; tap ✖ to drop one.',
      keyboard: [[{ text: '👛 My wallets', callback_data: 'trk:menu' }], back],
    },
    traders: {
      text: '🧠 <b>Top traders</b>\n\n'
        + 'pump.fun\u2019s top traders by profit actually banked — not paper gains. Follow them with one tap and their bigger buys and exits (1 SOL or more) arrive here, with ⚡ Copy buy.\n\n'
        + 'Their buys are also marked 🧠 SMART BUY in every group running the bot.',
      keyboard: [[{ text: '🧠 Follow top traders', callback_data: 'trk:smart' }, { text: '🫧 See them', url: site(env) + '/?source=traders' }], back],
    },
    callers: {
      text: '📣 <b>Callers</b>\n\n'
        + 'On pump.fun anyone can make a public call on a coin they hold. pumpbubble ranks the callers by how often their calls reach 2×, '
        + 'adjusted for how many they made, so one lucky call does not top the board.\n\n'
        + 'Every call shows what a follower kept — the peak, and where it is now — and whether the caller still holds it.\n\n'
        + 'Follow the top callers and each new call arrives here the moment it is made, with Buy and Chart.',
      keyboard: [[{ text: '📣 Top callers', callback_data: 'call:menu' }, { text: '🔥 Live calls', url: site(env) + '/?source=calls' }], back],
    },
    promote: {
      text: '⚡ <b>Boosts and ads</b>\n\n'
        + '• <b>Boost</b>: the token\u2019s bubble turns gold and grows past everyone on the map, fading over its hours.\n'
        + '• <b>Map ad</b>: a slot on the moving rail above the map.\n'
        + '• <b>Buy-alert ad</b>: a line under every buy alert, in every group I post in.\n\n'
        + 'Send me the token\u2019s address, pick one and pay in SOL. I message you here the moment it is live.',
      keyboard: [[{ text: '⚡ Boost a token', callback_data: 'shop:boost' }, { text: '📣 Advertise', callback_data: 'shop:ads' }], back],
    },
    privacy: {
      text: '🔕 <b>Messages and safety</b>\n\n'
        + DISCLOSURE + '\n\n'
        + '• /stop — stop everything and forget you.\n'
        + '• 🔕 on any update — stop the updates only; wallet alerts you asked for keep coming.\n'
        + '• I never ask for a private key, a seed phrase or a payment to \u201cverify\u201d. Anyone who does is not me.',
      keyboard: [[UNSUB], back],
    },
  };
  return T[topic] || T.menu;
}

/* Show a screen: edit the message a button sits on when there is one, send a
   new one otherwise (or when the edit is refused). */
async function showScreen(env, chatId, messageId, text, keyboard) {
  const payload = { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: keyboard } };
  if (messageId) {
    try { return await tg(env, 'editMessageText', { ...payload, message_id: messageId }); }
    catch (e) { if (/not modified/i.test(e.description || '')) return null; }
  }
  return tg(env, 'sendMessage', payload).catch(() => null);
}
async function sendMenu(ctx, chatId, messageId = 0) {
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  const m = mainMenu(ctx.env, bot);
  return showScreen(ctx.env, chatId, messageId, m.text, m.keyboard);
}
async function sendHelp(ctx, chatId, topic, messageId = 0) {
  const bot = await me(ctx.env, ctx.store).catch(() => null);
  const h = helpScreen(ctx.env, bot, topic);
  return showScreen(ctx.env, chatId, messageId, h.text, h.keyboard);
}

/* ============================================================== callers */
/* The week's top callers (src/callers.mjs, read from the CallersDO), and the
   switch that sends their new calls here. The ranking is explained in one
   line on the screen itself: a board people act on has to say what it
   measures. */
const pctOf = x => Math.round((+x || 0) * 100) + '%';
export function callersScreen(env, rows, on) {
  const list = (rows || []).slice(0, 10).map(r => `${r.rank}. <b>${tgEsc(r.xh ? '@' + r.xh : r.name)}</b>${r.verified ? ' ✓' : ''}`
    + ` — ${pctOf(r.hit2)} of ${r.n} calls hit 2×` + (r.med ? `, median peak ${(+r.med).toFixed(1)}×` : '')).join('\n');
  const text = '📣 <b>Top callers this week</b>\n'
    + '<i>Ranked by how often their calls reach 2×, adjusted for how many they made — one lucky call does not top the board.</i>\n\n'
    + (list || 'The board is filling up: the first records arrive within a few minutes.')
    + '\n\n' + (on
      ? `✅ Each new call from the top ${CALL_TOP_N} arrives here the moment it is made.`
      : `Follow them and each new call from the top ${CALL_TOP_N} arrives here the moment it is made, with Buy and Chart.`);
  const keyboard = [
    [{ text: on ? '✅ Following top callers' : '📣 Follow top callers', callback_data: 'call:follow' }],
    [{ text: '🔥 Live calls', url: site(env) + '/?source=calls' }, { text: '🏆 Full board', url: site(env) + '/?source=callers' }],
    [MENU_BTN],
  ];
  return { text, keyboard };
}
async function sendCallers(ctx, chatId, uid, messageId = 0) {
  let rows = [], on = false;
  if (ctx.callers) { try { rows = ((await ctx.callers('board', { window: 'weekly' })) || {}).rows || []; } catch { rows = []; } }
  if (ctx.audience && uid) { try { on = !!((await ctx.audience('isCallFan', { id: uid })) || {}).calls; } catch { on = false; } }
  const s = callersScreen(ctx.env, rows, on);
  return showScreen(ctx.env, chatId, messageId, s.text, s.keyboard);
}
async function onCalls(ctx, q, act) {
  const { env } = ctx;
  const chatId = q.message && q.message.chat && q.message.chat.id;
  const uid = q.from.id;
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => {});
  if (!chatId) return ack();
  const mid = q.message && q.message.message_id;
  if (act === 'menu') { await ack(); return sendCallers(ctx, chatId, uid, mid); }
  if (!ctx.audience) return ack('Call alerts are not switched on in this deployment.', true);
  if (act === 'follow') {
    const now = !((await ctx.audience('isCallFan', { id: uid }).catch(() => null)) || {}).calls;
    await ctx.audience('callFan', { id: uid, on: now }).catch(() => null);
    await ack(now ? '📣 Following the top callers — their new calls arrive here.' : 'Stopped the call alerts.', true);
    return sendCallers(ctx, chatId, uid, mid);
  }
  if (act === 'off') {
    await ctx.audience('callFan', { id: uid, on: false }).catch(() => null);
    return ack('Stopped the call alerts. /callers to turn them back on.', true);
  }
  return ack();
}

/* One new call from a top caller, as a DM. The caller's record comes first
   — it is why the message exists — then the coin, the thesis in their words,
   the address to check, and a line saying a record is not a promise. */
export function formatCallAlert(env, call, caller) {
  const who = caller && caller.xh ? '@' + caller.xh : (caller && caller.name) || 'a top caller';
  const html = `📣 <b>NEW CALL</b> — ${tgEsc(who)}${caller && caller.verified ? ' ✓' : ''}\n`
    + (caller ? `#${Math.floor(+caller.rank || 0)} caller this week · ${pctOf(caller.hit2)} of ${Math.floor(+caller.n || 0)} calls reached 2×`
      + (caller.med ? ` · median peak ${(+caller.med).toFixed(1)}×` : '') + '\n' : '')
    + `\n<b>$${tgEsc(clean(call.sym, 12))}</b>${call.name ? ' — ' + tgEsc(clean(call.name, 48)) : ''}\n`
    + `Called at ${fmtUsd(call.mcapAtCall)} market cap\n`
    + (call.thesis ? `\n\u201c${tgEsc(clean(call.thesis, 180))}\u201d\n` : '')
    + `\n<code>${tgEsc(call.mint)}</code>\n`
    + '<i>A caller\u2019s record is not a promise. Not financial advice.</i>';
  const origin = site(env);
  const buttons = [
    [{ text: '🛒 Buy $' + clean(call.sym, 12), url: buyOrSwap(env, origin, call.mint) },
     { text: '📊 Chart', url: 'https://pump.fun/coin/' + encodeURIComponent(call.mint) }],
    [{ text: '📣 All calls', url: origin + '/?source=calls' }, { text: '🔕 Stop call alerts', callback_data: 'call:off' }],
  ];
  return { html, buttons };
}

async function onCallback(ctx, q) {
  const { env, store } = ctx;
  const data = String(q.data || '');
  const uid = q.from && q.from.id;
  const chatId = q.message && q.message.chat && q.message.chat.id;
  if (uid && data === 'unsub') {
    await forgetUser(store, uid);
    if (ctx.audience) await ctx.audience('remove', { id: uid }).catch(() => null);
    await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: 'Unsubscribed — nothing more from me. /start to come back.', show_alert: true }).catch(() => {});
    if (chatId) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return;
  }
  if (uid && (data === 'menu' || data.startsWith('help:'))) {
    await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
    if (!chatId) return;
    const mid = q.message && q.message.message_id;
    return data === 'menu' ? sendMenu(ctx, chatId, mid) : sendHelp(ctx, chatId, data.slice(5), mid);
  }
  if (uid && data.startsWith('call:')) return onCalls(ctx, q, data.slice(5));
  if (uid && data.startsWith('vcap:')) return onVerifyAnswer(ctx, q, data.slice(5));
  if (uid && data.startsWith('cfg:')) return onSettings(ctx, q, data.slice(4));
  if (uid && (data.startsWith('shop:') || data.startsWith('buy:') || data.startsWith('chk:'))) return onShop(ctx, q, data);
  if (uid && data.startsWith('trk:')) return onTracker(ctx, q, data.slice(4));
  if (uid && data.startsWith('cap:')) return onCaptcha(ctx, q, data.slice(4));
  if (!uid || !data.startsWith('sub:')) { await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => {}); return; }
  const pick = data.slice(4);
  if (pick === 'none') {
    await forgetUser(store, uid);
    if (ctx.audience) await ctx.audience('remove', { id: uid }).catch(() => null);
    await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: 'Nothing will be sent.' }).catch(() => {});
    if (chatId) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return;
  }
  let u = null;
  try { u = await store.get(K.user(uid)); } catch {}
  const subs = { ...(u && u.subs || {}) };
  subs[pick] = !subs[pick];
  await store.put(K.user(uid), { id: uid, chatId: chatId || uid, subs, at: Date.now() });
  let ids = [];
  try { ids = (await store.get(K.users)) || []; } catch {}
  if (!ids.includes(uid)) { ids.push(uid); await store.put(K.users, ids); }
  await tg(env, 'answerCallbackQuery', {
    callback_query_id: q.id,
    text: (subs[pick] ? 'Subscribed: ' : 'Unsubscribed: ') + (pick === 'index' ? 'Daily Bubble Index' : 'Trending tokens'),
  }).catch(() => {});
  if (chatId) {
    await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [
      [{ text: (subs.index ? '✅ ' : '') + '🫧 Daily Bubble Index', callback_data: 'sub:index' }],
      [{ text: (subs.trend ? '✅ ' : '') + '🔥 Trending tokens', callback_data: 'sub:trend' }],
      [{ text: 'No thanks', callback_data: 'sub:none' }],
    ] } }).catch(() => {});
  }
}

async function forgetUser(store, uid) {
  await store.put(K.user(uid), null);
  let ids = [];
  try { ids = (await store.get(K.users)) || []; } catch {}
  const next = ids.filter(id => id !== uid);
  if (next.length !== ids.length) await store.put(K.users, next);
}

async function resync(ctx) {
  if (!solPolling(ctx.env)) return syncHelius(ctx.env, ctx.store, ctx.audience);
  if (!ctx.sol) return { ok: false, error: 'the watcher is not running here' };
  await ctx.sol('track').catch(() => null);                       // look at the list again now, not in five minutes
  const f = await feedState(ctx, { chain: 'solana' });
  return f && f.ok ? { ok: true } : { ok: false, error: 'my trade source is not answering right now' };
}

/* Whom the Solana watcher follows for the tracker: wallets people named, and
   pump.fun's best while anyone follows them or the channel posts them. Throws
   when the list could not be read, which is not "nobody". */
export async function followed(ctx, prev = null) {
  const [w, f] = await Promise.all([ctx.audience('wallets'), ctx.audience('smartFans')]);
  if (!w || !w.ok || !f || !f.ok) throw new Error('could not read who is followed');
  const channel = await ctx.store.get(K.channel);
  let smart = [], smartAt = 0;
  if (f.list.length || channel) {
    smart = (prev && prev.smart) || []; smartAt = (prev && prev.smartAt) || 0;
    if (!smart.length || Date.now() - smartAt > 3600_000) {
      const now = [...topSmart(await smartWallets().catch(() => new Map())).values()];
      if (now.length) { smart = now; smartAt = Date.now(); }       // pump.fun did not answer: the last names still trade
    }
  }
  return { named: w.list || [], smart, smartAt };
}

/* ================================================================= trades */

let tokenMem = new Map();          // mint -> {at, v}
async function tokenInfo(env, mint) {
  const hit = tokenMem.get(mint);
  if (hit && Date.now() - hit.at < 20_000) return hit.v;
  let v = null;
  try { v = await resolveAnyToken(mint, env.IMG_SECRET); } catch {}
  tokenMem.set(mint, { at: Date.now(), v });
  if (tokenMem.size > 500) tokenMem.delete(tokenMem.keys().next().value);
  return v;
}

/* Telegram allows ~20 messages a minute into one group. Past that, buys are
   dropped rather than queued: an alert about a buy from three minutes ago is
   noise, and a queue that never drains is a memory leak with a delay. */
const sentMem = new Map();         // chatId -> [ts]
function allowed(chatId) {
  const now = Date.now();
  const arr = (sentMem.get(chatId) || []).filter(t => now - t < 60_000);
  if (arr.length >= 18) { sentMem.set(chatId, arr); return false; }
  arr.push(now); sentMem.set(chatId, arr);
  return true;
}

/* Helius retries a delivery it thinks failed, and one transaction can appear
   in two payloads. A buy is posted once per signature per isolate. */
const seenSigs = new Set();
function fresh(sig) {
  if (!sig) return true;
  if (seenSigs.has(sig)) return false;
  seenSigs.add(sig);
  if (seenSigs.size > 4000) { const it = seenSigs.values(); for (let i = 0; i < 1000; i++) seenSigs.delete(it.next().value); }
  return true;
}

/* The buy card (src/buycard.mjs) is drawn in the CardDO — hundreds of
   milliseconds of CPU, which a free-plan Worker request does not have and a
   Durable Object does. Anything short of a PNG back is no card. */
export async function buyCardPng(env, spec) {
  if (!env.CARDS || !spec) return null;
  try {
    const stub = env.CARDS.get(env.CARDS.idFromName('cards'));
    const r = await tfetch('https://cards/', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(spec) }, 12000, (u, i) => stub.fetch(u, i));
    if (!r.ok || !/image\/png/.test(r.headers.get('content-type') || '')) return null;
    const buf = await r.arrayBuffer();
    return buf.byteLength > 1000 ? buf : null;
  } catch { return null; }
}

/* A photo upload: Telegram takes a new file only as multipart. */
export async function tgUpload(env, method, fields, fileField, bytes, filename, { type = 'image/png', ms = 20000 } = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v != null) form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  form.append(fileField, new Blob([bytes], { type }), filename);
  const res = await tfetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/' + method, { method: 'POST', body: form }, ms);
  let j = null;
  try { j = await res.json(); } catch { /* below */ }
  if (!j || !j.ok) {
    const e = new Error(method + ': ' + ((j && j.description) || res.status));
    e.code = j && j.error_code;
    e.description = (j && j.description) || '';
    e.params = (j && j.parameters) || {};
    throw e;
  }
  return j.result;
}

/* A group's own media always wins; the card is for the groups that set none,
   and any group can switch it off (⚙️ Settings → 🎨 Style). */
const wantsCard = (g, m) => !m && g.card !== false;

/* Why Telegram refused an alert decides what happens next, and only one kind of
   refusal ends a group's setup: the bot is not in the group any more. It used
   to be any "not enough rights", so a group that lets nobody but admins post
   pictures lost its token, emoji and captcha on its first alert. */
export const LEFT_GROUP = /kicked|not a member|chat not found|was deleted|deactivated/i;
export const NO_MEDIA = /not enough rights to send (photo|animation|gif|video|media|document)|CHAT_SEND_\w+_FORBIDDEN/i;
const DEAD_FILE = /wrong file identifier|wrong remote file|failed to get HTTP URL|file is too big|WEBPAGE_MEDIA_EMPTY/i;
export const NO_TOPIC = /message thread not found|TOPIC_(CLOSED|DELETED|ID_INVALID)/i;

export async function sendAlert(env, store, chatId, g, caption, keyboard, { whale = false, react = '', card = null, note = null, photo = null } = {}) {
  const at = () => ({ chat_id: chatId, parse_mode: 'HTML', reply_markup: keyboard, ...(g.thread ? { message_thread_id: g.thread } : {}) });
  const text = () => tg(env, 'sendMessage', { ...at(), text: caption, link_preview_options: { is_disabled: true } });
  const useWhale = !!(whale && g.whaleMedia);
  /* `photo`: this very picture, a file id or the bytes, and never the group's
     own media: '' when it could not be drawn, which is the words alone */
  const m = photo !== null ? null : useWhale ? g.whaleMedia : g.media;
  const png = photo !== null ? (typeof photo === 'string' ? null : photo) : card && wantsCard(g, m) ? await buyCardPng(env, card) : null;
  const words = e => String((e && (e.description || e.message)) || '');
  const post = async () => {
    const base = { ...at(), caption };
    if (photo && typeof photo === 'string') return tg(env, 'sendPhoto', { ...base, photo });
    if (m && m.kind === 'photo') return tg(env, 'sendPhoto', { ...base, photo: m.id });
    if (m && m.kind === 'animation') return tg(env, 'sendAnimation', { ...base, animation: m.id });
    if (m && m.kind === 'video') return tg(env, 'sendVideo', { ...base, video: m.id });
    if (png) return tgUpload(env, 'sendPhoto', base, 'photo', png, 'buy.png');
    return text();
  };
  let sent = null, plain = !(m || png || photo);
  /* each refusal is answered once: a moved group, a topic that is gone, and
     then the alert as text — a picture Telegram will not take is never a
     missed buy */
  for (let i = 0; i < 4 && !sent; i++) {
    try { sent = plain ? await text() : await post(); break; }
    catch (e) {
      const d = words(e), to = num(e.params && e.params.migrate_to_chat_id);
      if (note) note.why = d.replace(/bot\d+:[\w-]+/g, 'bot…').slice(0, 200);
      if (to < 0 && to !== chatId) { g = (await moveGroup(store, chatId, to).catch(() => null)) || g; chatId = to; if (note) note.movedTo = to; continue; }
      if (LEFT_GROUP.test(d)) { await removeGroup(store, chatId).catch(() => {}); return null; }
      if (NO_TOPIC.test(d) && g.thread) { g = { ...g, thread: 0 }; await putGroup(store, chatId, g).catch(() => {}); continue; }
      /* no answer at all may still have been posted: only a drawn card is tried
         again as text, as before */
      if (plain || e.code === 429 || (!e.description && !png)) return null;
      if (m && DEAD_FILE.test(d)) { g = { ...g, ...(useWhale ? { whaleMedia: null } : { media: null }) }; await putGroup(store, chatId, g).catch(() => {}); }
      if (NO_MEDIA.test(d) && note) note.noMedia = m ? m.kind : 'photo';
      plain = true;
    }
  }
  /* the big animated reaction, on the buys that earn one; a group that
     limits its reactions simply refuses it, which costs nothing */
  if (sent && sent.message_id && react) {
    await tg(env, 'setMessageReaction', { chat_id: chatId, message_id: sent.message_id,
      reaction: [{ type: 'emoji', emoji: react }], is_big: true }).catch(() => null);
  }
  return sent;
}

/* A Helius delivery: every buy of a tracked mint, fanned out to every group
   that asked for it. `solUsd` comes from the caller because the price cache
   lives in api.mjs. Returns counts so the route can report what it did. */
export const LAT = [];              // seconds, block to posted, this isolate
/* The week's top callers as a wallet lookup for the buy alert: the Calls
   watcher's own board (2× hit rate at the lower edge of its Wilson
   interval), its top fifty, kept ten minutes per isolate. A failed read
   keeps the last good list. */
let callerMem = { at: 0, v: new Map() };
export async function topCallers(ctx, now = Date.now()) {
  if (!ctx || !ctx.callers) return callerMem.v;
  if (callerMem.v.size && now - callerMem.at < 600_000) return callerMem.v;
  let rows = [];
  try { rows = ((await ctx.callers('board', { window: 'weekly' })) || {}).rows || []; } catch { rows = []; }
  const m = new Map();
  for (const r of rows.slice(0, 50)) if (r && r.wallet) m.set(r.wallet, { name: r.name || '', xh: r.xh || '', rank: r.rank, hit2: r.hit2, n: r.n });
  if (m.size || !callerMem.v.size) callerMem = { at: now, v: m };
  else callerMem.at = now - 540_000;
  return callerMem.v;
}

/* ================================================================ Buy wars */

/* The buttons under a ranking. Gold is the map's and does not move a place here,
   so the button says what it does. */
export function warButtons(env, war, mint, botName, tap = false) {
  const r = mint && (war.rows || []).find(x => x.mint === mint), origin = site(env);
  const kb = [];
  if (r) kb.push([{ text: `⚡ Make $${r.sym} gold on the map`, url: botName ? 'https://t.me/' + botName + '?start=boost_' + mint : origin + '/?boost=' + mint }]);
  if (r && tap) kb.push([{ text: `👆 Tap for $${r.sym} — free`, url: tapUrl(env, { mint }) }]);
  if (!r && botName) kb.push([{ text: '➕ Put your token in — free', url: 'https://t.me/' + botName + '?startgroup=setup' }]);
  kb.push([...(r && war.day ? [{ text: '𝕏 Share it', url: warTweet(war, mint, origin) }] : []), { text: '🏆 Full ranking', url: origin + '/wars' }]);
  return { inline_keyboard: kb };
}

/* /wars: how it stands this minute. Kept five minutes, so a group asking again
   and again is one request to Jupiter. */
let warMem = { at: 0, v: null };
export async function warNow(ctx, now = Date.now()) {
  if (warMem.v && now - warMem.at < 300_000) return warMem.v;
  const rows = await countWars(ctx.store);
  warMem = { at: now, v: { day: warDay(now), at: now, rows } };
  return warMem.v;
}
export function _resetWars() { warMem = { at: 0, v: null }; }
async function sendWars(ctx, chatId, g) {
  const { env, store } = ctx;
  let w = null;
  try { w = await warNow(ctx); } catch { return say(env, chatId, '⚔️ I could not count the buyers right now. Try /wars again in a minute.'); }
  if (w.rows.length < WAR_COINS) return say(env, chatId, '⚔️ Not enough coins with buyers to rank right now. Try again later.');
  const mint = (g && !g.token && g.mint) || '', ranked = w.rows.some(r => r.mint === mint);
  const note = g && g.token ? 'Solana coins only for now.' : mint && !ranked ? `$${tgEsc(clean(g.sym || '', 12))} has too few buyers today to be ranked.` : '';
  const bot = await me(env, store).catch(() => null);
  return say(env, chatId, warText(w, mint, { live: true, note }), { reply_markup: warButtons(env, w, ranked ? mint : '', bot && bot.username) });
}

/* The daily count and its posts, called every few minutes from WAR_HOUR on and
   doing a part each time. A group leaves the queue before its post goes out:
   a tick cut off in the middle costs somebody a post, never gives it twice. */
export const WAR_BATCH = 18;
export async function warsTick(env, store, { now = Date.now(), http, png = buyCardPng, arena = null } = {}) {
  if (!enabled(env)) return { ok: true, off: true };
  const day = warDay(now), h = new Date(now).getUTCHours();
  let w = (await store.get(WARS_KEY)) || {};
  const line = async rows => {
    const ids = rows.length >= WAR_COINS ? (await store.get(K.groups)) || [] : [], ranked = new Set(rows.map(r => r.mint)), cfgs = await configs(store, ids);
    return ids.filter((id, i) => { const g = cfgs[i]; return g && !g.token && g.wars !== false && ranked.has(g.mint); });
  };
  if (w.day !== day) {
    if (h < WAR_HOUR || h >= WAR_UNTIL) return { ok: true, waiting: true };
    const rows = await countWars(store, { http });
    /* Counted either way, for the page and its picture. Posted only once the
       operator has seen the post and turned it on in the console — and turned on
       later the same evening, it goes out then (`quiet`). */
    const queue = w.on ? await line(rows) : [];
    w = { ...nextWar(w, rows, now), on: !!w.on, quiet: !w.on, queue, groups: queue.length, sent: 0, failed: 0, why: '', file: '' };
    await store.put(WARS_KEY, w);
  }
  if (!w.on) return { ok: true, off: true };
  if (w.quiet && h < WAR_UNTIL) {
    const queue = await line(w.rows || []);
    w = { ...w, quiet: false, queue, groups: queue.length };
    await store.put(WARS_KEY, w);
  }
  if (!(w.queue || []).length) return { ok: true, done: true, sent: 0 };
  const batch = w.queue.slice(0, WAR_BATCH);
  w = { ...w, queue: w.queue.slice(WAR_BATCH) };
  await store.put(WARS_KEY, w);
  const bot = await me(env, store).catch(() => null), cfgs = await configs(store, batch);
  let photo = w.file || (await png(env, boardSpec('wars', w.rows.slice(0, 10).map(r => ({ ...r, rawImg: r.img })), 'h24', { at: w.at })));
  const st = arena ? await arena('state').catch(() => null) : null;
  for (const [i, id] of batch.entries()) {
    const g = cfgs[i];
    if (!g || g.off || g.token || g.wars === false || !w.rows.some(r => r.mint === g.mint)) continue;
    const note = {};
    const extra = g.news === false ? '' : tapLine(st, g.mint);
    const text = warText(w, g.mint, { note: `Every day at ${WAR_HOUR}:00 UTC. Admins can turn it off in /settings.`, extra });
    const sent = await sendAlert(env, store, id, g, text, warButtons(env, w, g.mint, bot && bot.username, !!extra), { photo: photo || '', note });
    if (sent) {
      w.sent++;
      /* uploaded once; after that Telegram has it, and an id is enough */
      const p = Array.isArray(sent.photo) && sent.photo.length ? sent.photo[sent.photo.length - 1].file_id : '';
      if (p && !w.file) { w.file = p; photo = p; }
    } else { w.failed++; w.why = note.why || 'no answer'; }
  }
  await store.put(WARS_KEY, w);
  console.log(JSON.stringify({ ev: 'wars', day, sent: w.sent, failed: w.failed, left: w.queue.length }));
  return { ok: true, sent: w.sent, failed: w.failed, left: w.queue.length };
}
const configs = async (store, ids) => (!ids.length ? [] : store.getMany ? store.getMany(ids.map(id => K.group(id))) : Promise.all(ids.map(id => getGroup(store, id))));

/* ---------------------------------------------- Tap wars and offers, to groups */
const newsKb = (env, botName, kind, sym, key, evm) => {
  const S = '$' + clean(String(sym || '').replace(/^\$+/, ''), 12), bot = p => (botName ? 'https://t.me/' + botName + '?start=' + p : site(env) + '/');
  const tap = { text: `👆 Tap for ${S} — free`, url: tapUrl(env, evm ? { addr: key } : { mint: key }) };
  const gold = { text: `⚡ Make ${S} gold — from $${BOOST_TIERS.spark.usd}`, url: bot('boost_' + key) };
  return { inline_keyboard: kind === 'captcha' ? [[CAP_ON]] : kind === 'boost' ? [[gold], [tap]] : kind === 'ad' ? [[{ text: '📣 Get a map ad', url: bot('ads') }], [tap]]
    : kind === 'pass' ? [[tap], [{ text: `⚡ Boost ${S}: every tap counts double`, url: bot('boost_' + key) }]]
      : kind === 'taps' ? [[tap], [gold]]
        : [...(kind === 'gold' ? [[{ text: `⚡ Keep ${S} gold — ${BOOST_TIERS.spark.hours} hours from $${BOOST_TIERS.spark.usd}`, url: bot('boost_' + key) }]] : []), [tap], [{ text: '𝕏 Share it', url: tapTweet(clean(sym, 12), key, site(env), kind === 'gold' ? 'went gold' : kind === 'crown' ? 'won the round' : 'won a free ad slot') }]] };
};
const NEWS_BATCH = 16, HOME_BATCH = 6, COUNT_BATCH = 8;
/* more to list: the next five-minute run takes them, though it starts a few seconds early */
const HOME_AGAIN = 3600_000 - 200_000;

/* The list of coins to read, held against the groups that asked for them: a coin
   nobody follows any more is read all day for nobody (25 coins for 24 groups on
   2026-12-29), and a running group whose coin fell off the list would wait for
   buys that never come. A coin goes only when two looks an hour apart agree, and
   not at all when the groups themselves could not be read. */
async function tidyCoins(store, before = {}) {
  const ids = (await store.get(K.groups)) || [], cfgs = await configs(store, ids);
  if (!ids.length || cfgs.filter(Boolean).length < ids.length * .8) return {};
  const run = ids.map((id, i) => ({ id, g: cfgs[i] })).filter(x => x.g && !x.g.off && x.g.mint), want = new Set(run.map(x => x.g.mint));
  const list = (await store.get(K.mints)) || [], loose = {}, gone = [];
  for (const { mint } of list) if (!want.has(mint)) { loose[mint] = (before[mint] || 0) + 1; if (loose[mint] > 1) gone.push(mint); }
  if (gone.length) {
    await store.put(K.mints, list.filter(r => !gone.includes(r.mint)));
    for (const m of gone) { await store.put(K.mint(m), null); delete loose[m]; }
    mintsMem = { at: 0, v: null };
  }
  let back = 0;
  const have = new Set(list.map(r => r.mint)), names = [...want], chats = new Map();
  const rows = store.getMany ? await store.getMany(names.map(m => K.mint(m))) : await Promise.all(names.map(m => store.get(K.mint(m))));
  names.forEach((m, i) => chats.set(m, rows[i] || []));
  for (const { id, g } of run) if (!have.has(g.mint) || !chats.get(g.mint).includes(id)) { await addTracking(store, g.mint, g.pool, id); back++; }
  if (gone.length || back) console.log(JSON.stringify({ ev: 'coins-tidy', gone: gone.length, back }));
  return loose;
}

/* Groups under the operator's smallest size are paused and those that have grown
   come back, a few a run. The size used to decide is asked for now: the daily
   count only says whom to look at. */
async function limitPass(ctx, p, lim, now) {
  const { env, store } = ctx, paused = (await store.get(K.paused)) || [], mem = { ...(p.mem || {}) };
  const done = more => ({ ...p, mem, limAt: lim.at, limGo: more });
  let todo = [];
  if (lim.min > 0 || paused.length) {
    const ids = [...((await store.get(K.groups)) || []), ...paused], cfgs = await configs(store, ids);
    const paid = new Map(await paidKeys(store, now)), rule = g => ({ min: lim.min, now, paid: paid.has(g.token || g.mint) });
    todo = ids.map((id, i) => ({ id, g: cfgs[i] })).filter(x => sizeStep(x.g, (mem[x.id] || [null])[0], rule(x.g)));
    for (const { id, g } of todo.slice(0, LIMIT_BATCH)) {
      const n = await tg(env, 'getChatMemberCount', { chat_id: id }).then(num, () => null);
      if (n !== null) mem[id] = [n, now];
      const step = sizeStep(g, n, rule(g));
      if (!step) continue;
      const r = step === 'pause' ? await pauseGroup(ctx, id, 'small') : await resumeGroup(ctx, id);
      console.log(JSON.stringify({ ev: 'group-size', step, members: n, min: lim.min, ok: r.ok, ...(r.error ? { error: r.error } : {}) }));
      if (!r.ok) continue;
      const key = g.token || g.mint, bot = await me(env, store).catch(() => null);
      await sendAlert(env, store, id, (await store.get(K.group(id))) || g, step === 'pause' ? smallText(n, lim.min) : backText,
        step === 'pause' && bot && bot.username ? { inline_keyboard: [[{ text: '⚡ Boost $' + clean(g.sym || '', 12), url: 'https://t.me/' + bot.username + '?start=boost_' + key }]] } : undefined, { photo: '' });
    }
  }
  const out = done(todo.length > LIMIT_BATCH);
  await store.put(POSTS_KEY, out);
  return out;
}

/* Every five minutes, in the audience's object: the groups' tokens keep their
   place in the arena (whether or not anything is posted); then what happened to
   them, then the reminders, after the hour of the daily post and only to a group
   that did not get that one. Each plan is written down before it is sent, so a
   restart in the middle forgets a message rather than sending it twice. */
export async function postsTick(env, store, arena, { now = Date.now(), resolve = resolveAnyToken, evm = null, sol = null } = {}) {
  if (!enabled(env) || !arena) return { ok: true, off: true };
  let p = (await store.get(POSTS_KEY)) || {}, groups = null;
  const read = async () => {
    if (groups) return groups;
    const ids = (await store.get(K.groups)) || [], cfgs = await configs(store, ids);
    const hid = new Set(((await store.get('hidden').catch(() => null)) || []).map(h => h.key));
    groups = ids.map((id, i) => ({ id, g: cfgs[i] })).filter(x => x.g && (x.g.token || x.g.mint))
      .map(x => ({ id: x.id, g: x.g, key: x.g.token || x.g.mint, evm: !!x.g.token, sym: x.g.sym || '', news: x.g.news, wars: x.g.wars, at: num(x.g.at) })).filter(x => !hid.has(x.key));
    return groups;
  };
  /* The size limit, in a run that is not also counting: this one's requests are
     its own. After every count, and as soon as the operator changes the number. */
  const lim = await limits(store).catch(() => null), counting = now - (p.homeAt || 0) > 3600_000;
  /* a limit once saved and now not there was not read, and must not bring everybody back */
  if (!counting && lim && (lim.at || !p.limAt) && (p.limGo || (p.limAt || 0) !== lim.at)) p = await limitPass({ env, store, arena, evm, sol }, p, lim, now);
  if (counting) {
    /* how many people each group has: once a day each, the most overdue first,
       the paused ones too, or none would ever come back */
    const list = await read(), mem = { ...(p.mem || {}) };
    const all = [...list, ...((await store.get(K.paused)) || []).map(id => ({ id }))];
    const due = new Date(now).getUTCHours() === WAR_HOUR ? [] : all;          // that hour's requests are the daily post's
    for (const g of due.filter(g => now - ((mem[g.id] || [])[1] || 0) > 864e5).sort((a, b) => ((mem[a.id] || [])[1] || 0) - ((mem[b.id] || [])[1] || 0)).slice(0, COUNT_BATCH)) {
      const n = await tg(env, 'getChatMemberCount', { chat_id: g.id }).then(num, () => null);
      mem[g.id] = [n === null ? (mem[g.id] || [null])[0] : n, now];
    }
    for (const id of Object.keys(mem)) if (!all.some(g => String(g.id) === id)) delete mem[id];
    const most = new Map();
    for (const g of list) { const n = (mem[g.id] || [null])[0]; most.set(g.key, n === null ? most.get(g.key) ?? null : Math.max(n, most.get(g.key) || 0)); }
    p = { ...p, mem };
    const r = await arena('home', { keys: [...most], paid: await paidKeys(store, now).catch(() => null) }).catch(() => null);
    const miss = (r && r.missing) || [], from = Math.floor(now / 3600_000) % Math.max(1, miss.length), toks = [];
    for (const k of [...miss.slice(from), ...miss.slice(0, from)].slice(0, HOME_BATCH)) {
      const t = await resolve(k, env.IMG_SECRET).catch(() => null);
      if (t) toks.push({ mint: t.mint || '', addr: t.addr || '', chain: t.chain || 'solana', sym: t.sym, name: t.name, img: t.img || '', mcap: t.mcap || 0 });
    }
    if (toks.length) await arena('home', { toks }).catch(() => null);
    p = { ...p, homeAt: miss.length > HOME_BATCH ? now - HOME_AGAIN : now, limGo: true, loose: await tidyCoins(store, p.loose).catch(() => p.loose || {}) };
    await store.put(POSTS_KEY, p);
  }
  if (!p.on) return { ok: true, off: true };

  const st = await arena('state').catch(() => null);
  if (!st) return { ok: false, error: 'the arena did not answer' };
  const send = async (list) => {
    const bot = await me(env, store).catch(() => null);
    let sent = 0, failed = 0, why = '';
    for (const x of list) {
      const g = (await read()).find(y => y.id === x.id), note = {};
      if (g && await sendAlert(env, store, x.id, g.g, x.text, newsKb(env, bot && bot.username, x.kind, g.sym, g.key, g.evm), { photo: '', note })) sent++;
      else { failed++; why = note.why || 'no answer'; }
    }
    return { sent, failed, why };
  };
  const count = async r => { p = { ...p, sent: (p.sent || 0) + r.sent, failed: (p.failed || 0) + r.failed, ...(r.why ? { why: r.why } : {}) }; await store.put(POSTS_KEY, p); };

  /* what happened since the last look; the first look only starts the clock */
  const news = p.seen ? (st.events || []).filter(e => e.at > p.seen) : [], seen = Math.max(p.seen || now, ...(st.events || []).map(e => e.at));
  const plan = news.length ? planAlerts(news, st, await read(), p.last, now).slice(0, NEWS_BATCH) : [];
  if (seen !== p.seen || plan.length) {
    p = { ...p, seen, last: { ...(p.last || {}), ...Object.fromEntries(plan.map(x => [x.id, { ...((p.last || {})[x.id] || {}), a: now }])) } };
    await store.put(POSTS_KEY, p);
  }
  if (plan.length) { const r = await send(plan); await count(r); return { ok: true, alerts: r.sent, ...r }; }

  /* the reminders */
  const day = warDay(now), h = new Date(now).getUTCHours(), dn = Math.floor(now / 864e5);
  if (p.day !== day) {
    if (h < WAR_HOUR) return { ok: true, waiting: true };
    const w = (await store.get(WARS_KEY)) || {};
    if (w.on && h < WAR_HOUR + 2 && (w.day !== day || (w.queue || []).length)) return { ok: true, waiting: true };
    const ranked = new Set(w.on && w.day === day && (w.groups || 0) > 0 ? w.rows.map(r => r.mint) : []);
    const queue = (await read()).filter(g => g.news !== false && !(ranked.has(g.key) && !g.evm && g.wars !== false)
      && now - g.at > 2 * 864e5 && dn - num((((p.last || {})[g.id]) || {}).d) >= REMIND_DAYS).map(g => g.id);
    p = { ...p, day, queue };
    await store.put(POSTS_KEY, p);
  }
  if (!(p.queue || []).length) return { ok: true, done: true };
  const batch = p.queue.slice(0, NEWS_BATCH), list = [], last = { ...(p.last || {}) };
  for (const id of batch) {
    const g = (await read()).find(x => x.id === id), l = last[id] || {};
    /* a group with no captcha hears about that first, and again after a month */
    const cap = !!g && capOpen(g.g.guard) && dn - num(l.c) > 30, kind = cap ? 'captcha' : ROTA[num(l.i) % ROTA.length];
    const text = g && g.news !== false ? remindText(kind, g.sym, st, g.key) : '';
    if (text) { list.push({ id, kind, text }); last[id] = { ...l, d: dn, ...(cap ? { c: dn } : { i: num(l.i) + 1 }) }; }
  }
  p = { ...p, queue: p.queue.slice(NEWS_BATCH), last };
  await store.put(POSTS_KEY, p);
  const r = await send(list);
  await count(r);
  console.log(JSON.stringify({ ev: 'group-news', ...r, left: p.queue.length }));
  return { ok: true, ...r, left: p.queue.length };
}

/* every kind of post, to the operator alone, as one of the groups would see it */
export async function postsPreview(env, store, arena, chatId) {
  const st = arena ? await arena('state').catch(() => null) : null;
  const ids = (await store.get(K.groups)) || [], cfgs = await configs(store, ids);
  const all = cfgs.filter(g => g && (g.token || g.mint)), of = g => g.token || g.mint;
  const g = all.sort((a, b) => ((((st || {}).tokens || []).find(r => r.key === of(b)) || {}).taps || 0) - ((((st || {}).tokens || []).find(r => r.key === of(a)) || {}).taps || 0))[0];
  if (!g) return { ok: false, error: 'no group follows a token yet' };
  const key = of(g), bot = await me(env, store).catch(() => null), other = all.find(x => of(x) !== key), out = [];
  const list = ['captcha', 'taps', 'boost', 'ad'].map(k => [k, remindText(k, g.sym, st, key)]);
  if (other) list.push(['pass', '<i>Example, with made-up numbers:</i>\n' + alertText({ kind: 'pass', sym: other.sym, key: of(other), from: g.sym, fromKey: key, taps: 140, than: 126 }, key, st)]);
  const note = {};
  for (const [kind, text] of list) if (text && await sendAlert(env, { get: async () => null, put: async () => {} }, chatId, {}, text, newsKb(env, bot && bot.username, kind, g.sym, key, !!g.token), { photo: '', note })) out.push(kind);
  return out.length ? { ok: true, sym: g.sym, sent: out.length } : { ok: false, error: 'Telegram refused it: ' + (note.why || 'no answer') };
}

/* the same post, to the operator alone, from a count made now */
export async function warPreview(env, store, chatId, { http, png = buyCardPng, arena = null } = {}) {
  const w = nextWar((await store.get(WARS_KEY)) || {}, await countWars(store, { http }));
  if (w.rows.length < WAR_COINS) return { ok: false, error: 'only ' + w.rows.length + ' coins have enough buyers today, and it takes ' + WAR_COINS };
  const r = w.rows[Math.min(3, w.rows.length - 1)], bot = await me(env, store).catch(() => null), note = {};
  const photo = await png(env, boardSpec('wars', w.rows.slice(0, 10).map(x => ({ ...x, rawImg: x.img })), 'h24', { at: w.at }));
  const sent = await sendAlert(env, { get: async () => null, put: async () => {} }, chatId, {}, warText(w, r.mint, { note: `Every day at ${WAR_HOUR}:00 UTC. Admins can turn it off in /settings.`, extra: tapLine(arena ? await arena('state').catch(() => null) : null, r.mint) }),
    warButtons(env, w, r.mint, bot && bot.username, true), { photo: photo || '', note });
  return sent ? { ok: true, sym: r.sym, coins: w.rows.length, picture: !!photo } : { ok: false, error: 'Telegram refused it: ' + (note.why || 'no answer') };
}

/* `wallets` and `buys` say which half to do. The Solana watcher hands the two
   over apart; a Helius delivery (SOL_BUYS=helius) is both at once. */
export async function onTrade(ctx, payload, solUsd, { wallets = true, buys: withBuys = true } = {}) {
  const { env, store } = ctx;
  const w = wallets ? await onWalletTrades(ctx, payload, solUsd).catch(e => { console.log(JSON.stringify({ ev: 'wallet-error', err: String(e && e.message || e).slice(0, 160) })); return { swaps: 0, dms: 0 }; }) : { swaps: 0, dms: 0 };
  if (!withBuys) return { buys: 0, sent: 0, wallets: w };
  const { set } = await tracked(store);
  const buys = withBuys && set.size ? buysFromPayload(payload, set) : [];
  /* Every Helius delivery is a Worker request — 371,067 of them in six hours
     on 2026-09-30, which is what took the site past the free plan's 100,000 a
     day. One line per delivery says what it was for (a group's buy, a watched
     wallet's swap, or nothing we use), sampled into the dashboard's Logs by
     [observability]. */
  console.log(JSON.stringify({ ev: wallets ? 'tg-trade' : 'sol-poll', txs: Array.isArray(payload) ? payload.length : 1, buys: buys.length, swaps: w.swaps || 0 }));
  if (!set.size) return { buys: 0, sent: 0, wallets: w };
  /* small: under what the group asked to see; refused: Telegram would not take
     it, with its last words, so "seven buys, four alerts" explains itself */
  let sent = 0, skipped = 0, small = 0, refused = 0, why = '';
  const bot = await me(env, store).catch(() => ({ username: '' }));
  for (const buy of buys) {
    if (!fresh(buy.sig)) continue;
    let chats = [];
    try { chats = (await store.get(K.mint(buy.mint))) || []; } catch {}
    if (!chats.length) continue;
    const token = (await tokenInfo(env, buy.mint)) || { mint: buy.mint };
    const usd = buy.usd != null ? num(buy.usd) : buy.sol * num(solUsd);
    const smart = (await smartWallets().catch(() => null))?.get(buy.buyer) || null;
    const caller = (await topCallers(ctx).catch(() => null))?.get(buy.buyer) || null;
    for (const chatId of chats) {
      const g = await getGroup(store, chatId);
      if (!g || g.off || g.mint !== buy.mint) continue;
      if (num(g.minBuy) > 0 && usd < num(g.minBuy)) { small++; continue; }
      if (!allowed(chatId)) { skipped++; continue; }
      const { caption, keyboard } = formatBuy({ buy, token, group: g, solUsd, botName: bot.username, env, ad: await alertAd(store), smart, caller,
        rank: ctx.mapRank ? ctx.mapRank(buy.mint) : null });
      const note = {};
      if (await sendAlert(env, store, chatId, g, caption, keyboard,
        { note, whale: usd >= whaleAt(g), react: buyReaction({ usd, smart, caller, group: g }),
          card: buyCardSpec({ buy, token, usd, payWith: buy.pay || 'SOL', smart, caller, rank: ctx.mapRank ? ctx.mapRank(buy.mint) : null, whale: usd >= whaleAt(g) }) })) {
        sent++;
        /* block time to alert posted, in seconds — the number that decides
           whether this feels live next to Bobby; read with wrangler tail */
        if (buy.blockTime) {
          const lat = (Date.now() - buy.blockTime * 1000) / 1000;
          LAT.push(lat); if (LAT.length > 100) LAT.shift();
          console.log(JSON.stringify({ ev: 'buy-alert', sym: g.sym, latencyS: +lat.toFixed(1) }));
        }
      } else { refused++; why = note.why || 'no answer'; }
    }
  }
  return { buys: buys.length, sent, skipped, small, refused, why };
}

/* ================================================================ status */

export async function status(env, store) {
  const out = { enabled: enabled(env) };
  if (!out.enabled) return out;
  let groups = [], users = [], mints = [];
  try { groups = (await store.get(K.groups)) || []; } catch {}
  try { users = (await store.get(K.users)) || []; } catch {}
  try { mints = (await store.get(K.mints)) || []; } catch {}
  out.groups = groups.length; out.subscribers = users.length; out.mints = mints.length;
  try { const info = await tg(env, 'getWebhookInfo'); out.telegram = { url: info.url || '', pending: info.pending_update_count || 0, lastError: info.last_error_message || '', lastErrorAt: info.last_error_date || 0 }; }
  catch (e) { out.telegram = { error: String(e.message).replace(/bot\d+:[\w-]+/g, 'bot…') }; }
  out.helius = solPolling(env) ? null : await webhookInfo(env, store);
  try { const pr = await store.get(K.profile); if (pr) out.profile = { ok: !!pr.ok, photo: pr.photo || '', at: pr.at, errors: pr.errors || [] }; } catch {}
  if (LAT.length) {
    const s = LAT.slice().sort((a, b) => a - b);
    out.latency = { alerts: s.length, medianS: +s[s.length >> 1].toFixed(1), p90S: +s[Math.floor(s.length * 0.9)].toFixed(1) };
  }
  return out;
}

/* Broadcast to people who opted in — and only them. Chunked, because one
   request cannot send to thousands; the caller passes `after` back until
   `done`. Groups get it only when an admin turned the feed on for the group. */
export async function broadcast(env, store, { audience, text, after = 0, limit = 150, dry = false }) {
  const html = String(text || '').trim();
  if (!html) return { ok: false, error: 'empty' };
  if (!['index', 'trend'].includes(audience)) return { ok: false, error: 'audience must be index or trend' };
  let ids = [];
  try { ids = (await store.get(K.users)) || []; } catch {}
  const slice = ids.slice(after, after + limit);
  let sent = 0, eligible = 0, gone = 0;
  for (const uid of slice) {
    let u = null;
    try { u = await store.get(K.user(uid)); } catch {}
    if (!u || !u.subs || !u.subs[audience]) continue;
    eligible++;
    if (dry) continue;
    try {
      await tg(env, 'sendMessage', { chat_id: u.chatId || uid, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: false } });
      sent++;
    } catch (e) {
      /* Blocked us: forget them, which is what they asked for. */
      if (/blocked|deactivated|chat not found/i.test(String(e.description || e.message))) { await forgetUser(store, uid).catch(() => {}); gone++; }
    }
  }
  const next = after + limit;
  return { ok: true, audience, eligible, sent, gone, dry, after: next, total: ids.length, done: next >= ids.length };
}
