// Claiming the creator rewards (the owner, 2027-01-01: "build in dev panel, no automatic claiming").
// Every trade of $PLAY on Pump.fun sets a little SOL aside for the wallet that launched it. Pump.fun's
// own programs pay that out to THAT wallet and to nobody else, whoever asks.
//
// This file is the shape of a claim and the signer's rule for it. Like solswapcheck.ts it imports
// nothing of the game's, because the signer (signer.ts) loads it. From Pump.fun's published docs and
// program descriptions (github.com/pump-fun/pump-public-docs, read 2027-01-01): since October 2026 the
// rewards can wait on the coin itself, so each claim is a "sweep" (coin -> the creator's vault) and then
// a "collect" (vault -> the creator).
import { readU64, ATA_PROGRAM, type WireTx } from "@pn/shared";
import { SYSTEM, TOKEN, WSOL } from "./solswapcheck.js";

export const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", PUMP_AMM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
/** sweep_creator_fee (the same eight bytes in both programs), collect_creator_fee_v2, collect_coin_creator_fee */
export const SWEEP = [32, 246, 191, 52, 8, 201, 73, 186], COLLECT = [207, 17, 138, 242, 4, 34, 19, 56], COLLECT_AMM = [160, 57, 89, 42, 181, 139, 43, 66];
const is = (d: Uint8Array, want: number[]) => d.length === want.length && want.every((b, i) => d[i] === b);

/** Why the PLAY wallet `self` may not sign this claim, or null. It must be exactly these steps, in this
 *  order: fees (2); sweep the coin; collect to `self`; and, only for a coin that trades on PumpSwap:
 *  open its own SOL token account; sweep the pool; collect into that account; close it, all of it back to
 *  `self`. Nothing in it can name another receiver: each sweep must go to the very vault that the collect
 *  next to it empties, and Pump.fun's programs only accept a vault that belongs to the creator named, `self`. */
export function claimRefusal(tx: WireTx, self: string): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== self) return "the wallet is not its only signer";
  const ix = tx.instructions;
  if (ix.length !== 4 && ix.length !== 8) return "it is not a claim's steps";
  const prog = (i: number) => tx.keys[ix[i].program], acc = (i: number, a: number) => tx.keys[ix[i].accounts[a]], d = (i: number) => ix[i].data;
  if (prog(0) !== COMPUTE || d(0).length !== 5 || d(0)[0] !== 2 || ((d(0)[1] | (d(0)[2] << 8) | (d(0)[3] << 16) | (d(0)[4] << 24)) >>> 0) > 400_000) return "a fee setting it doesn't allow";
  if (prog(1) !== COMPUTE || d(1).length !== 9 || d(1)[0] !== 3 || readU64(d(1), 1) > 1_000_000n) return "a fee setting it doesn't allow";
  if (prog(2) !== PUMP || !is(d(2), SWEEP) || ix[2].accounts.length !== 13 || acc(2, 0) !== self || acc(2, 3) !== WSOL || acc(2, 4) !== TOKEN || acc(2, 5) !== ATA_PROGRAM || acc(2, 6) !== SYSTEM || acc(2, 12) !== PUMP) return "a sweep it doesn't allow";
  if (prog(3) !== PUMP || !is(d(3), COLLECT) || ix[3].accounts.length !== 10 || acc(3, 0) !== self || acc(3, 4) !== WSOL || acc(3, 5) !== TOKEN || acc(3, 6) !== ATA_PROGRAM || acc(3, 7) !== SYSTEM || acc(3, 9) !== PUMP) return "a collect it doesn't allow";
  if (acc(2, 9) !== acc(3, 2)) return "a sweep to another vault";
  if (ix.length === 4) return null;
  // Solana's own program only opens THE account of this owner and this coin: an address that passes here is the wallet's own.
  if (prog(4) !== ATA_PROGRAM || d(4).length !== 1 || d(4)[0] !== 1 || ix[4].accounts.length !== 6 || acc(4, 0) !== self || acc(4, 2) !== self || acc(4, 3) !== WSOL || acc(4, 4) !== SYSTEM || acc(4, 5) !== TOKEN) return "an account-opening step it doesn't allow";
  const sol = acc(4, 1);
  if (prog(5) !== PUMP_AMM || !is(d(5), SWEEP) || ix[5].accounts.length !== 12 || acc(5, 0) !== self || acc(5, 3) !== WSOL || acc(5, 4) !== TOKEN || acc(5, 8) !== SYSTEM || acc(5, 9) !== ATA_PROGRAM || acc(5, 11) !== PUMP_AMM) return "a sweep it doesn't allow";
  if (prog(6) !== PUMP_AMM || !is(d(6), COLLECT_AMM) || ix[6].accounts.length !== 8 || acc(6, 0) !== WSOL || acc(6, 1) !== TOKEN || acc(6, 2) !== self || acc(6, 5) !== sol || acc(6, 7) !== PUMP_AMM) return "a collect it doesn't allow";
  if (acc(5, 6) !== acc(6, 3) || acc(5, 7) !== acc(6, 4)) return "a sweep to another vault";
  if (prog(7) !== TOKEN || d(7).length !== 1 || d(7)[0] !== 9 || ix[7].accounts.length !== 3 || acc(7, 0) !== sol || acc(7, 1) !== self || acc(7, 2) !== self) return "a closing step it doesn't allow";
  return null;
}
