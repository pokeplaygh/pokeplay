// Packs are paid from the PLAY wallet's SOL (the owner, 2027-01-01: "the SOL is used for it, not the
// USDC"). Collector Crypt takes USDC, so right before a pack is bought the game exchanges just enough
// SOL for exactly its price (solswap.ts), on ONE fixed pool: Orca's SOL/USDC Whirlpool (0.04% fee).
//
// This file is the shape of that exchange and the signer's rule for it. It imports nothing of the
// game's, because the signer (signer.ts) loads it. The whole transaction is written by hand: no
// address tables, every account visible, so the rule can name each one.
import { parseTx, readU64, ATA_PROGRAM, type WireTx } from "@pn/shared";

export const WSOL = "So11111111111111111111111111111111111111112", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const ORCA = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
export const POOL_SOL = "EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9", POOL_USDC = "2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXvreHUwiSUVP";
export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", SYSTEM = "11111111111111111111111111111111";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
/** sha256("global:swap")[0..8] */
export const SWAP = [0xf8, 0xc6, 0x9e, 0x91, 0xe1, 0x75, 0x87, 0xc8];
/** Going down in price (SOL in), the lowest price Orca knows: "no limit"; the most SOL it may take is the limit. */
export const MIN_SQRT_PRICE = 4295048016n;
/** The signer knows no prices (it has no network). It refuses an exchange that could cost more SOL than
 *  this price of SOL would: a taken-over game could otherwise trade the wallet's SOL away at a silly rate. */
const floorUsd = () => Number(process.env.PP_SOL_FLOOR_USD) || 15;

const u128 = (d: Uint8Array, at: number) => readU64(d, at) | (readU64(d, at + 8) << 64n);

/** Why the PLAY wallet `self` may not sign this exchange, or null. It must be exactly these steps, in
 *  this order: fees; open its own SOL and USDC token accounts; put L lamports in the first; buy exactly
 *  `usdc` (millionths) for at most L; close the SOL account, the rest back to this wallet. */
export function swapRefusal(tx: WireTx, self: string, usdc: bigint): string | null {
  if (usdc <= 0n) return "no amount was given";
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== self) return "the wallet is not its only signer";
  const ix = tx.instructions;
  if (ix.length !== 8) return "it is not the exchange's eight steps";
  const prog = (i: number) => tx.keys[ix[i].program], acc = (i: number, a: number) => tx.keys[ix[i].accounts[a]], d = (i: number) => ix[i].data;
  if (prog(0) !== COMPUTE || d(0).length !== 5 || d(0)[0] !== 2 || ((d(0)[1] | (d(0)[2] << 8) | (d(0)[3] << 16) | (d(0)[4] << 24)) >>> 0) > 400_000) return "a fee setting it doesn't allow";
  if (prog(1) !== COMPUTE || d(1).length !== 9 || d(1)[0] !== 3 || readU64(d(1), 1) > 1_000_000n) return "a fee setting it doesn't allow";
  // The token accounts: Solana's own program only opens THE account of this owner and this coin, and
  // fails otherwise, so an address that passes this step is the wallet's own.
  for (const [i, mint] of [[2, WSOL], [3, USDC]] as const) {
    if (prog(i) !== ATA_PROGRAM || d(i).length !== 1 || d(i)[0] !== 1 || ix[i].accounts.length !== 6
      || acc(i, 0) !== self || acc(i, 2) !== self || acc(i, 3) !== mint || acc(i, 4) !== SYSTEM || acc(i, 5) !== TOKEN) return "an account-opening step it doesn't allow";
  }
  const sol = acc(2, 1), usd = acc(3, 1);
  if (prog(4) !== SYSTEM || d(4).length !== 12 || d(4)[0] !== 2 || d(4)[1] || d(4)[2] || d(4)[3] || ix[4].accounts.length !== 2 || acc(4, 0) !== self || acc(4, 1) !== sol) return "a SOL transfer it doesn't allow";
  const most = readU64(d(4), 4);
  if (prog(5) !== TOKEN || d(5).length !== 1 || d(5)[0] !== 17 || ix[5].accounts.length !== 1 || acc(5, 0) !== sol) return "a step it doesn't allow";
  const s = d(6);
  if (prog(6) !== ORCA || s.length !== 42 || SWAP.some((b, i) => s[i] !== b) || ix[6].accounts.length !== 11) return "an exchange it doesn't allow";
  if (acc(6, 0) !== TOKEN || acc(6, 1) !== self || acc(6, 2) !== POOL || acc(6, 3) !== sol || acc(6, 4) !== POOL_SOL || acc(6, 5) !== usd || acc(6, 6) !== POOL_USDC) return "an exchange with other accounts";
  if (readU64(s, 8) !== usdc || s[40] !== 0 || s[41] !== 1 || u128(s, 24) !== MIN_SQRT_PRICE) return "an exchange of something else";
  if (readU64(s, 16) !== most) return "it could take more SOL than it puts in";
  if (Number(most) / 1e9 * floorUsd() > Number(usdc) / 1e6) return "it pays far too much SOL";
  if (prog(7) !== TOKEN || d(7).length !== 1 || d(7)[0] !== 9 || ix[7].accounts.length !== 3 || acc(7, 0) !== sol || acc(7, 1) !== self || acc(7, 2) !== self) return "a closing step it doesn't allow";
  return null;
}
export { parseTx };
