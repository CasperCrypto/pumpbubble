/* ==========================================================================
   pumpbubble.fun — where a pool keeps its tokens, worked out rather than asked.

   The buy watcher needs the token account whose balance moves when a token
   trades. Asking for it (getTokenAccountsByOwner, getTokenLargestAccounts) is
   an indexed request, and the keyless endpoints refuse those: PublicNode says
   so in words ("Indexed requests require a personal token", 2026-12-22) and
   then rate-limits the caller for having asked — while it answers the light
   reads every time. But the address is not a secret: a PumpSwap pool and a
   pump.fun bonding curve both hold their tokens in their *associated token
   account*, which is a hash of the owner, the token program and the mint. So
   these are computed here, for both token programs (pump.fun's coins since
   create_v2 are Token-2022), and the one that exists on chain is the one.

   Coins that graduated before March 2025 trade on Raydium's v4 pools, which
   name their vaults otherwise: those are written in the pool's own account,
   at a fixed place, so one light read finds them too. Anything else (Meteora,
   Orca, Raydium's newer pools) has nothing at the computed address, and the
   watcher falls back to asking.

   Checked 2026-12-22 against pump.fun's own records: 24 bonding curves of 24
   and 24 curve token accounts of 24.

   No dependencies: base58, SHA-256 from WebCrypto, and the one piece of curve
   arithmetic a program address needs — it must NOT be a point on ed25519.
   ========================================================================== */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58decode(s) {
  let n = 0n;
  for (const c of String(s)) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error('not base58');
    n = n * 58n + BigInt(i);
  }
  const out = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of String(s)) { if (c !== '1') break; out.unshift(0); }
  return Uint8Array.from(out);
}
export function b58encode(bytes) {
  let n = 0n, s = '';
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b) break; s = '1' + s; }
  return s;
}

const P = (1n << 255n) - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const mod = a => ((a % P) + P) % P;
function pow(a, e) { let r = 1n; a = mod(a); while (e > 0n) { if (e & 1n) r = r * a % P; a = a * a % P; e >>= 1n; } return r; }

/* Is this the encoding of a curve point? x² = (y²−1)/(dy²+1) must have a root,
   and u/v is a square exactly when u·v is. */
export function onCurve(b) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i] & 127 : b[i]);
  const yy = mod(y * y), l = pow(mod(yy - 1n) * mod(D * yy + 1n), (P - 1n) / 2n);
  return l === 0n || l === 1n;
}

const PDA = new TextEncoder().encode('ProgramDerivedAddress');
export async function programAddress(seeds, program) {
  const body = [...seeds.map(s => [...s]).flat()], tail = [...b58decode(program), ...PDA];
  for (let bump = 255; bump >= 0; bump--) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from([...body, bump, ...tail])));
    if (!onCurve(h)) return b58encode(h);
  }
  throw new Error('no program address');
}

export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const PUMP_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';

export const ata = (owner, mint, program = TOKEN) =>
  programAddress([b58decode(owner), b58decode(program), b58decode(mint)], ATA_PROGRAM);
export const bondingCurve = mint =>
  programAddress([new TextEncoder().encode('bonding-curve'), b58decode(mint)], PUMP_PROGRAM);

const AMM_PROGRAM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const WSOL = 'So11111111111111111111111111111111111111112';
const utf8 = t => new TextEncoder().encode(t);

/* The PumpSwap pool a coin graduates into: known before it exists, so a coin
   set up on its curve is still followed the day it graduates. */
export async function graduatedPool(mint) {
  const authority = await programAddress([utf8('pool-authority'), b58decode(mint)], PUMP_PROGRAM);
  return programAddress([utf8('pool'), new Uint8Array(2), b58decode(authority), b58decode(mint), b58decode(WSOL)], AMM_PROGRAM);
}

/* Every account a pump.fun coin's tokens can sit in: its pool's, the pool it
   graduates into and its bonding curve's, each under both token programs. A
   malformed address gives none rather than a throw. */
export async function poolAccounts({ mint, pool }) {
  try {
    const owners = [...new Set([pool, await graduatedPool(mint), await bondingCurve(mint)].filter(Boolean))];
    return await Promise.all(owners.flatMap(o => [ata(o, mint, TOKEN), ata(o, mint, TOKEN_2022)]));
  } catch { return []; }
}

/* getMultipleAccounts' base64 record → its bytes. */
export const accountBytes = v => {
  try { return Uint8Array.from(atob(v.data[0]), c => c.charCodeAt(0)); } catch { return new Uint8Array(0); }
};

/* Does this account hold some of this token? (mint at 0, amount at 64) */
export function holds(v, mint) {
  if (!v || (v.owner !== TOKEN && v.owner !== TOKEN_2022)) return false;
  const b = accountBytes(v);
  return b.length >= 72 && b58encode(b.subarray(0, 32)) === mint && b.subarray(64, 72).some(Boolean);
}

/* The vault a Raydium v4 pool keeps this token in, or '' for any other pool. */
export const RAYDIUM_V4 = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8';
export function raydiumVault(v, mint) {
  if (!v || v.owner !== RAYDIUM_V4) return '';
  const b = accountBytes(v), at = i => b58encode(b.subarray(i, i + 32));
  if (b.length < 464) return '';
  return at(400) === mint ? at(336) : at(432) === mint ? at(368) : '';
}
