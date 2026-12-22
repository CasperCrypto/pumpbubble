/* ==========================================================================
   Where the money comes from — read for the console, never for a visitor.

   Asked for on 2026-12-15 ("I should see all in console: who pays for what,
   money from swaps, from the launchpad"), the day the first real sale sat
   unmatched for want of a working RPC. Four streams, each read from where the
   money actually lands, so the console can never disagree with the chain:

     treasury   boosts, ads, bids, DM blasts — the boost ledger + order list
                (api.mjs consoleOrders)
     jupiter    the /swap page's Solana fee: Jupiter pays it into token
                accounts owned by the referral account (JUP_REFERRAL). Each
                fee is a deposit into one of them, so their history *is* the
                fee history; their balance is what is not yet claimed.
     relay      the EVM swap fee: Relay's own app-fee balance for
                RELAY_FEE_RECIPIENT (keyless).
     launches   the Launch Kit earns nothing on the launch itself (PumpPortal
                keeps its 0.5%); what matters is who launched and who of them
                later paid for something — joined by mint and by wallet.

   Cached ten minutes per isolate: a console reload must not spend the RPC or
   the 50 subrequests a free-plan invocation may make. A side that fails says
   so in `error` and the rest still show.
   ========================================================================== */

import { tfetch } from './tfetch.mjs';
import { rpc, paymentRpcs } from './boosts.mjs';

const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const KNOWN = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn: 'PUMP',
};
const MAX_DECODE = 12;     // fee transactions decoded per read, newest first
const TTL = 10 * 60_000;
const mem = { at: 0, v: null, inflight: null };

const usdOf = (sym, amt, sol) => sym === 'USDC' || sym === 'USDT' ? amt : sym === 'SOL' && sol > 0 ? amt * sol : null;

export async function jupiterFees(env, solUsd) {
  const owner = String(env.JUP_REFERRAL || '');
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) return { configured: false };
  const urls = paymentRpcs(env);
  const out = { configured: true, account: owner, bps: +env.JUP_FEE_BPS || 0, accounts: [], fees: [], error: '' };
  try {
    for (const programId of TOKEN_PROGRAMS) {
      const r = await rpc(urls, 'getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed' }]);
      for (const a of (r && r.value) || []) {
        const i = a.account.data.parsed.info;
        const sym = KNOWN[i.mint] || i.mint.slice(0, 4) + '…';
        const amt = +i.tokenAmount.uiAmountString || 0;
        out.accounts.push({ address: a.pubkey, mint: i.mint, sym, unclaimed: amt, unclaimedUsd: usdOf(sym, amt, solUsd),
                            decimals: i.tokenAmount.decimals, deposits: 0, lastAt: 0 });
      }
    }
    /* every signature on a fee account is a fee paid in (or a claim out) */
    const sigs = [];
    for (const acc of out.accounts) {
      const list = await rpc(urls, 'getSignaturesForAddress', [acc.address, { limit: 100 }]);
      const ok = (list || []).filter(s => !s.err);
      acc.txs = ok.length;
      acc.lastAt = ok[0] && ok[0].blockTime ? ok[0].blockTime * 1000 : 0;
      for (const s of ok) sigs.push({ s, acc });
    }
    sigs.sort((a, b) => (b.s.blockTime || 0) - (a.s.blockTime || 0));
    for (const { s, acc } of sigs.slice(0, MAX_DECODE)) {
      const tx = await rpc(urls, 'getTransaction', [s.signature, { maxSupportedTransactionVersion: 1, encoding: 'jsonParsed' }]).catch(() => null);
      if (!tx || !tx.meta) continue;
      const keys = tx.transaction.message.accountKeys.map(k => k.pubkey || k);
      const idx = keys.indexOf(acc.address);
      const bal = list => (list || []).find(b => b.accountIndex === idx);
      const pre = +(bal(tx.meta.preTokenBalances)?.uiTokenAmount.uiAmountString || 0);
      const post = +(bal(tx.meta.postTokenBalances)?.uiTokenAmount.uiAmountString || 0);
      const d = post - pre;
      if (!d) continue;
      out.fees.push({ at: (s.blockTime || 0) * 1000, sym: acc.sym, amount: d, usd: usdOf(acc.sym, d, solUsd),
                      trader: keys[0], kind: d > 0 ? 'fee' : 'claimed', sig: s.signature });
      if (d > 0) acc.deposits++;
    }
    out.unclaimedUsd = out.accounts.reduce((a, x) => a + (x.unclaimedUsd || 0), 0);
    out.feesUsd = out.fees.filter(f => f.kind === 'fee').reduce((a, f) => a + (f.usd || 0), 0);
  } catch (e) { out.error = String(e && e.message || e).slice(0, 200); }
  return out;
}

export async function relayFees(env) {
  const addr = String(env.RELAY_FEE_RECIPIENT || '');
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return { configured: false };
  try {
    const r = await tfetch('https://api.relay.link/app-fees/' + addr + '/balances', {}, 8000);
    if (!r.ok) throw new Error('relay ' + r.status);
    const j = await r.json();
    return {
      configured: true, address: addr,
      totalUsd: +j.totalBalanceUsd || 0, availableUsd: +j.availableBalanceUsd || 0,
      balances: (j.balances || []).slice(0, 20).map(b => ({
        chain: b.chainId || b.chain || '', sym: (b.currency && b.currency.symbol) || b.symbol || '',
        amount: b.amountFormatted || b.amount || '', usd: +b.amountUsd || +b.balanceUsd || 0,
      })),
      claimAt: 'https://relay.link/claim-app-fees',
    };
  } catch (e) { return { configured: true, address: addr, error: String(e && e.message || e).slice(0, 200) }; }
}

/* Launch Kit launches, each marked with anything its token or its creator
   later paid for — the conversion that is the reason the kit exists. */
export function launchFunnel(launches, sold, pending, payments) {
  const paidBy = new Map();
  const note = (k, v) => { if (!k) return; (paidBy.get(k) || paidBy.set(k, []).get(k)).push(v); };
  for (const b of sold) if (!b.house) { const v = { what: (b.kind || 'boost') + ' ' + (b.tier || ''), usd: b.usd || 0 }; note(b.mint, v); note(b.payer, v); }
  const rows = (launches || []).map(l => {
    const paid = [...(paidBy.get(l.mint) || []), ...(paidBy.get(l.creator) || [])];
    const waiting = (payments || []).filter(p => p.payer === l.creator && p.matched && p.matched.pending);
    const quoted = (pending || []).filter(o => o.mint === l.mint);
    return { mint: l.mint, sym: l.sym, name: l.name, creator: l.creator, at: l.at, sig: l.sig,
             paidUsd: paid.reduce((a, x) => a + x.usd, 0), paid: paid.map(x => x.what),
             paidNotActive: waiting.length, quoted: quoted.length };
  });
  return { count: rows.length, paying: rows.filter(r => r.paidUsd > 0 || r.paidNotActive).length, rows };
}

export async function revenueReport(env, solUsd, force = false) {
  const now = Date.now();
  if (!force && mem.v && now - mem.at < TTL) return mem.v;
  if (mem.inflight) return mem.inflight;
  mem.inflight = (async () => {
    const [jupiter, relay] = await Promise.all([jupiterFees(env, solUsd), relayFees(env)]);
    mem.v = { at: Date.now(), jupiter, relay };
    mem.at = mem.v.at;
    return mem.v;
  })().finally(() => { mem.inflight = null; });
  return mem.inflight;
}
