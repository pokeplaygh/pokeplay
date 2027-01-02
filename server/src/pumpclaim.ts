// The creator rewards of $PLAY: how much is waiting, and claiming it into the PLAY wallet when the admin
// presses the button in the Dev Panel ($PLAY tab). NOTHING here runs by itself (the owner, 2027-01-01:
// "no automatic claiming"). pumpclaimcheck.ts says what a claim is and what the signer lets through.
//
// A claim can't lose or double anything: it only ever moves what is waiting, to the wallet it belongs to,
// so pressing twice claims the rest (usually nothing). That is why no record of it is kept.
import { base58, buildRawTx, computeLimitIx, computePriceIx, createAtaIdempotent, readU64, ATA_PROGRAM as ATA, type RawIx } from "@pn/shared";
import { rpc } from "./collectorcrypt.js";
import { pda, tokenAccountOf } from "./cardread.js";
import { playMint, playPaymentsOff, txLanded } from "./playtoken.js";
import { playWallet, signClaim } from "./packsend.js";
import { SYSTEM, TOKEN, WSOL } from "./solswapcheck.js";
import { COLLECT, COLLECT_AMM, PUMP, PUMP_AMM, SWEEP } from "./pumpclaimcheck.js";

const word = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));
const CURVE = "17b7f83760d8ac60", POOL = "f19a6d0411b16dbc";
/** Less than this is not worth a network fee (lamports). */
const LEAST = 1_000_000n;

interface Places { curve: string; vault: string; pool: string; poolVaultOwner: string; poolVault: string }
/** Where the rewards of `mint`, launched by `wallet`, can be waiting. */
export function places(mint: string, wallet: string): Places {
  const poolVaultOwner = pda([word("creator_vault"), wallet], PUMP_AMM);
  return { curve: pda([word("bonding-curve"), mint], PUMP), vault: pda([word("creator-vault"), wallet], PUMP),
    pool: pda([word("pool"), new Uint8Array([0, 0]), pda([word("pool-authority"), mint], PUMP), mint, WSOL], PUMP_AMM), poolVaultOwner, poolVault: tokenAccountOf(poolVaultOwner, WSOL) };
}
type Acc = { owner: string; lamports: number; data: [string, string] } | null;
export interface Waiting { /** lamports */ lamports: bigint; /** the coin trades on PumpSwap: where its pool keeps its SOL */ poolSol: string | null }
/** What is waiting. Throws, in plain words, when these rewards can't be claimed from here. */
export function readWaiting(wallet: string, [curve, vault, pool, poolVault]: Acc[], vaultRent: number): Waiting {
  const bytes = (a: Acc) => new Uint8Array(Buffer.from(a?.data?.[0] ?? "", "base64")), head = (d: Uint8Array) => Buffer.from(d.subarray(0, 8)).toString("hex"), key = (d: Uint8Array, i: number) => base58(d.subarray(i, i + 32));
  const u64 = (d: Uint8Array, i: number) => (d.length >= i + 8 ? readU64(d, i) : 0n); // older accounts are shorter: a missing field is 0
  const c = bytes(curve);
  if (curve?.owner !== PUMP || head(c) !== CURVE || c.length < 81) throw new Error("this token isn't a Pump.fun coin");
  if (c.length >= 115 && ![SYSTEM, WSOL].includes(key(c, 83))) throw new Error("this coin isn't traded in SOL: claim on Pump.fun");
  if (key(c, 49) !== wallet) throw new Error("Pump.fun pays this coin's rewards to another address (another launch wallet, or shared rewards): claim on Pump.fun");
  let lamports = u64(c, 125) + BigInt(Math.max(0, (vault?.lamports ?? 0) - vaultRent)), poolSol: string | null = null;
  if (pool) {
    const p = bytes(pool);
    if (pool.owner !== PUMP_AMM || head(p) !== POOL || p.length < 243) throw new Error("the coin's PumpSwap pool can't be read: claim on Pump.fun");
    if (key(p, 211) !== wallet) throw new Error("Pump.fun pays this coin's rewards to another address: claim on Pump.fun");
    poolSol = key(p, 171);
    lamports += u64(p, 279) + u64(bytes(poolVault), 64);
  }
  return { lamports, poolSol };
}

const r = (key: string) => ({ key }), w = (key: string) => ({ key, writable: true });
/** The claim, signature empty. `poolSol` null: the coin has not moved to PumpSwap yet. */
export function buildClaim(wallet: string, blockhash: string, mint: string, poolSol: string | null): Uint8Array {
  const at = places(mint, wallet), mine = tokenAccountOf(wallet, WSOL), me = { key: wallet, signer: true, writable: true };
  const event = pda([word("__event_authority")], PUMP), eventAmm = pda([word("__event_authority")], PUMP_AMM);
  const ix: RawIx[] = [computeLimitIx(350_000), computePriceIx(200_000n),
    { program: PUMP, data: SWEEP, accounts: [me, r(pda([word("global")], PUMP)), r(mint), r(WSOL), r(TOKEN), r(ATA), r(SYSTEM), w(at.curve), w(tokenAccountOf(at.curve, WSOL)), w(at.vault), w(tokenAccountOf(at.vault, WSOL)), r(event), r(PUMP)] },
    { program: PUMP, data: COLLECT, accounts: [w(wallet), w(mine), w(at.vault), w(tokenAccountOf(at.vault, WSOL)), r(WSOL), r(TOKEN), r(ATA), r(SYSTEM), r(event), r(PUMP)] },
  ];
  if (poolSol) ix.push(createAtaIdempotent(wallet, mine, wallet, WSOL, TOKEN),
    { program: PUMP_AMM, data: SWEEP, accounts: [me, r(pda([word("global_config")], PUMP_AMM)), w(at.pool), r(WSOL), r(TOKEN), w(poolSol), r(at.poolVaultOwner), w(at.poolVault), r(SYSTEM), r(ATA), r(eventAmm), r(PUMP_AMM)] },
    { program: PUMP_AMM, data: COLLECT_AMM, accounts: [r(WSOL), r(TOKEN), r(wallet), r(at.poolVaultOwner), w(at.poolVault), w(mine), r(eventAmm), r(PUMP_AMM)] },
    { program: TOKEN, data: [9], accounts: [w(mine), w(wallet), { key: wallet, signer: true }] });
  return buildRawTx(wallet, blockhash, ix);
}

async function look(mint: string, wallet: string): Promise<Waiting> {
  const at = places(mint, wallet);
  const [accs, rent] = await Promise.all([rpc("getMultipleAccounts", [[at.curve, at.vault, at.pool, at.poolVault], { encoding: "base64", commitment: "confirmed" }]), rpc("getMinimumBalanceForRentExemption", [0])]);
  if (!Array.isArray(accs?.value) || accs.value.length !== 4 || !Number.isFinite(rent)) throw new Error("Solana didn't answer");
  return readWaiting(wallet, accs.value, rent);
}
export interface ClaimStatus { wallet: string; /** SOL */ waiting: number | null; busy: boolean; note: string; last: { at: number; sol: number; sig: string } | null }
let busy = false, last: ClaimStatus["last"] = null, everyMs = 2_000, waitMs = 60_000;
/** For the Dev Panel card. Only looks. */
export async function claimStatus(): Promise<ClaimStatus> {
  const wallet = playWallet(), mint = playMint().mint, out = { wallet, waiting: null as number | null, busy, note: "", last };
  if (!wallet) return { ...out, note: "The PLAY wallet's key is not installed here." };
  if (!mint) return { ...out, note: "There is nothing to claim before $PLAY is live." };
  try { return { ...out, waiting: Number((await look(mint, wallet)).lamports) / 1e9 }; }
  catch (e) { return { ...out, note: `Can't show the rewards: ${String((e as Error)?.message ?? e).slice(0, 160)}.` }; }
}
/** The button. Claims everything that is waiting into the PLAY wallet. */
export async function claimRewards(): Promise<{ sol?: number; sig?: string; error?: string }> {
  const wallet = playWallet(), mint = playMint().mint;
  if (!wallet) return { error: "The PLAY wallet's key is not installed here." };
  if (!mint) return { error: "There is nothing to claim before $PLAY is live." };
  if (playPaymentsOff()) return { error: "Payments are off on this test server." };
  if (busy) return { error: "A claim is already on its way." };
  busy = true;
  try {
    const now = await look(mint, wallet), sol = Number(now.lamports) / 1e9;
    if (now.lamports < LEAST) return { error: `Only ${sol.toFixed(6)} SOL is waiting: not worth a claim yet.` };
    const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
    const tx = buildClaim(wallet, bh.blockhash, mint, now.poolSol), sig = await signClaim(tx), id = base58(sig), at = Date.now();
    tx.set(sig, 1);
    const raw = Buffer.from(tx).toString("base64");
    let refused = "", maybeSent = false;
    try { await rpc("sendTransaction", [raw, { encoding: "base64", preflightCommitment: "confirmed" }]); } catch (e) { refused = String((e as Error)?.message ?? e).slice(0, 160); maybeSent = (e as { afterUnanswered?: boolean })?.afterUnanswered === true; }
    // (a refusal after a connection that went silent is no proof it was never sent: that one is followed below)
    if (/simulation failed/i.test(refused) && !/already been processed/i.test(refused) && !maybeSent) { console.warn(`[claim] refused: ${refused}`); return { error: `Solana refused the claim, nothing was moved (${refused}). You can claim on Pump.fun instead.` }; }
    for (let i = 1; Date.now() - at < waitMs; i++) {
      const o = await txLanded(id, Number(bh.lastValidBlockHeight), at);
      if (o === "yes") { last = { at: Date.now(), sol, sig: id }; console.log(`[claim] claimed about ${sol} SOL of creator rewards (${id})`); return { sol, sig: id }; }
      if (o === "failed") return { error: "The claim failed on Solana: nothing was moved. Try again." };
      if (i % 4 === 0) await rpc("sendTransaction", [raw, { encoding: "base64", skipPreflight: true }]).catch(() => { /* asked again above */ });
      await new Promise((res) => setTimeout(res, everyMs));
    }
    return { error: "Solana hasn't confirmed the claim yet. Press Refresh in a minute: if the waiting amount is gone, it worked. Trying again is safe.", sig: id };
  } catch (e) { return { error: `The claim didn't go out: ${String((e as Error)?.message ?? e).slice(0, 160)}.` }; }
  finally { busy = false; }
}
/** For tests. */
export function _claimTiming(every: number, wait: number) { everyMs = every; waitMs = wait; last = null; }
