// SOL for a pack (solswapcheck.ts says why and where). The PLAY wallet's USDC is left alone: every pack
// is paid with USDC bought for it moments before, from that wallet's SOL.
//
// WHAT WAS BOUGHT IS WRITTEN DOWN (pack-swap.json), so nothing is ever bought twice for one pack:
//   pending: an exchange that was signed; kept until Solana says it went through or can't any more;
//   ready:   USDC bought this way that no pack has used yet (a pack that failed after the exchange).
// PP_PACKS_PAY=usdc on the game turns all of this off: packs are then paid from the wallet's USDC, as before.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { base58, buildRawTx, computeLimitIx, computePriceIx, createAtaIdempotent, readU64, type RawIx } from "@pn/shared";
import { rpc } from "./collectorcrypt.js";
import { pda, tokenAccountOf } from "./cardread.js";
import { MIN_SQRT_PRICE, ORCA, POOL, POOL_SOL, POOL_USDC, SWAP, SYSTEM, TOKEN, USDC, WSOL } from "./solswapcheck.js";

export const packsPaidInSol = () => (process.env.PP_PACKS_PAY || "sol").toLowerCase() !== "usdc";
/** The price may move this much between asking and paying; what isn't needed comes straight back. */
const SLIP = 0.01;
/** SOL always left in the wallet (network fees, and the rent of a token account while it exchanges). */
const KEEP = 20_000_000n;

// ── what was bought ───────────────────────────────────────────────────────────────────────────────
interface Book { ready: number; pending: { sig: string; usdc: number; lastValid: number; at: number } | null; /** the last one that was settled: the same one is never counted twice */ last?: string }
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "pack-swap.json");
function read(): Book {
  let text: string;
  try { text = fs.readFileSync(FILE(), "utf8"); } catch (e: any) { if (e?.code === "ENOENT") return { ready: 0, pending: null }; throw new Error("pack-swap.json can't be read"); }
  let r: any; try { r = JSON.parse(text); } catch { throw new Error("pack-swap.json is damaged"); }
  const p = r?.pending;
  return { ready: Number.isSafeInteger(r?.ready) && r.ready > 0 ? r.ready : 0, pending: p && typeof p.sig === "string" && Number.isSafeInteger(p.usdc) && Number.isFinite(p.lastValid) ? p : null, ...(typeof r?.last === "string" ? { last: r.last } : {}) };
}
function write(b: Book) { const f = FILE(); fs.writeFileSync(f + ".tmp", JSON.stringify(b)); fs.renameSync(f + ".tmp", f); }

// ── the pool ──────────────────────────────────────────────────────────────────────────────────────
export interface PoolNow { /** dollars per SOL */ price: number; tick: number; spacing: number; fee: number }
export function readPool(d: Uint8Array): PoolNow {
  const at32 = (i: number) => base58(d.subarray(i, i + 32));
  if (d.length < 245 || at32(101) !== WSOL || at32(133) !== POOL_SOL || at32(181) !== USDC || at32(213) !== POOL_USDC) throw new Error("the SOL exchange isn't what it was");
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), sq = Number(readU64(d, 65) | (readU64(d, 73) << 64n)) / 2 ** 64;
  return { price: sq * sq * 1000, tick: v.getInt32(81, true), spacing: v.getUint16(41, true), fee: v.getUint16(45, true) / 1e6 };
}
const le = (n: bigint, bytes: number) => Array.from({ length: bytes }, (_, i) => Number((n >> BigInt(8 * i)) & 255n));
const word = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));
/** The most SOL (lamports) that buying `usdc` millionths may take at this price. */
export const mostSol = (p: PoolNow, usdc: bigint) => BigInt(Math.ceil(Number(usdc) / p.price / (1 - p.fee) * (1 + SLIP) * 1000));
/** The exchange, signature empty: exactly `usdc` millionths for at most `most` lamports. */
export function buildSwap(wallet: string, blockhash: string, p: PoolNow, usdc: bigint, most: bigint): Uint8Array {
  const sol = tokenAccountOf(wallet, WSOL), usd = tokenAccountOf(wallet, USDC), span = 88 * p.spacing, first = Math.floor(p.tick / span);
  const ticks = [0, 1, 2].map((i) => pda([word("tick_array"), POOL, word(String((first - i) * span))], ORCA)); // the price goes down: this stretch and the next two
  const swap: RawIx = { program: ORCA, data: [...SWAP, ...le(usdc, 8), ...le(most, 8), ...le(MIN_SQRT_PRICE, 16), 0, 1], accounts: [
    { key: TOKEN }, { key: wallet, signer: true }, { key: POOL, writable: true }, { key: sol, writable: true }, { key: POOL_SOL, writable: true }, { key: usd, writable: true }, { key: POOL_USDC, writable: true },
    ...ticks.map((key) => ({ key, writable: true })), { key: pda([word("oracle"), POOL], ORCA) },
  ] };
  return buildRawTx(wallet, blockhash, [
    computeLimitIx(300_000), computePriceIx(200_000n),
    createAtaIdempotent(wallet, sol, wallet, WSOL, TOKEN), createAtaIdempotent(wallet, usd, wallet, USDC, TOKEN),
    { program: SYSTEM, accounts: [{ key: wallet, signer: true, writable: true }, { key: sol, writable: true }], data: [2, 0, 0, 0, ...le(most, 8)] },
    { program: TOKEN, accounts: [{ key: sol, writable: true }], data: [17] },
    swap,
    { program: TOKEN, accounts: [{ key: sol, writable: true }, { key: wallet, writable: true }, { key: wallet, signer: true }], data: [9] },
  ]);
}

// ── following one until Solana's answer is final ──────────────────────────────────────────────────
let everyMs = 2_000, waitMs = 75_000;
async function outcome(p: NonNullable<Book["pending"]>): Promise<"landed" | "failed" | "wait"> {
  // The block height FIRST: if it is past the last block that could hold the payment, a "not found" after it is final.
  const height = Number(await rpc("getBlockHeight", [{ commitment: "finalized" }]));
  const st = (await rpc("getSignatureStatuses", [[p.sig], { searchTransactionHistory: true }]))?.value?.[0];
  if (st?.err) return "failed";
  if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return "landed";
  return !st && height > p.lastValid + 20 ? "failed" : "wait";
}
async function settle(b: Book, raw?: string): Promise<Book> {
  const end = Date.now() + waitMs;
  for (let i = 1; b.pending; i++) {
    const o = await outcome(b.pending).catch(() => "wait" as const);
    if (o !== "wait") {
      const p = b.pending;
      b = { ready: b.ready + (o === "landed" ? p.usdc : 0), pending: null, last: p.sig };
      write(b);
      console.log(`[packpay] ${o === "landed" ? "bought" : "did NOT buy"} ${p.usdc / 1e6} USDC with SOL (${p.sig})`);
      break;
    }
    if (Date.now() > end) throw new Error("Solana has not confirmed the SOL exchange yet");
    if (raw && i % 4 === 0) await rpc("sendTransaction", [raw, { encoding: "base64", skipPreflight: true }]).catch(() => { /* asked again below */ });
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return b;
}

/** Make sure `usd` dollars of USDC bought with SOL are ready in the wallet. Throws, in plain words, when
 *  they are not: then nothing was given away and it can safely be tried again. */
export async function readyUsdc(wallet: string, usd: number, sign: (tx: Uint8Array, usdc: bigint) => Promise<Uint8Array>): Promise<void> {
  const want = Math.round(usd * 1e6);
  if (!Number.isSafeInteger(want) || want <= 0) throw new Error("that pack has no price");
  let b = read(), same = 0;
  if (b.pending) b = await settle(b);
  if (b.ready) { // the owner may have moved that USDC since
    const r = await rpc("getTokenAccountsByOwner", [wallet, { mint: USDC }, { encoding: "jsonParsed", commitment: "confirmed" }]);
    const have = (r?.value ?? []).reduce((t: number, a: any) => t + Number(a.account?.data?.parsed?.info?.tokenAmount?.amount ?? 0), 0);
    if (have < b.ready) { b = { ...b, ready: have }; write(b); }
  }
  for (let round = 0; b.ready < want; round++) {
    if (round === 2) throw new Error("the SOL exchange did not go through");
    const usdc = BigInt(want - b.ready);
    const info = (await rpc("getAccountInfo", [POOL, { encoding: "base64", commitment: "confirmed" }]))?.value;
    if (info?.owner !== ORCA) throw new Error("the SOL exchange can't be read");
    const pool = readPool(new Uint8Array(Buffer.from(info.data[0], "base64"))), most = mostSol(pool, usdc);
    const have = BigInt((await rpc("getBalance", [wallet, { commitment: "confirmed" }]))?.value ?? 0);
    if (have < most + KEEP) throw new Error(`the PLAY wallet needs about ${(Number(most + KEEP) / 1e9).toFixed(2)} SOL for this pack and has ${(Number(have) / 1e9).toFixed(2)}`);
    const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
    const tx = buildSwap(wallet, bh.blockhash, pool, usdc, most), sig = await sign(tx, usdc);
    if (base58(sig) === b.last) { await new Promise((r) => setTimeout(r, 1_000)); round--; if (++same > 20) throw new Error("Solana gives no new block"); continue; } // the very same exchange as the last: a newer block makes it another one
    tx.set(sig, 1);
    const raw = Buffer.from(tx).toString("base64");
    b = { ...b, pending: { sig: base58(sig), usdc: Number(usdc), lastValid: Number(bh.lastValidBlockHeight), at: Date.now() } };
    write(b); // before it is sent: a crash from here on can't forget it
    let refused = "", maybeSent = false;
    try { await rpc("sendTransaction", [raw, { encoding: "base64", preflightCommitment: "confirmed" }]); }
    catch (e) { refused = String((e as Error)?.message ?? e).slice(0, 160); maybeSent = (e as { afterUnanswered?: boolean })?.afterUnanswered === true; }
    // Refused in the try-out means it was never sent, but only when the connection that said so was the
    // first one asked. After a connection that went silent (it may have passed the exchange on first), it
    // is followed like any other until Solana's answer is final, and not sent again (2027-01-01).
    if (maybeSent && /simulation failed/i.test(refused)) { console.warn(`[packpay] the SOL exchange was refused after a connection gave no answer: following it (${refused})`); b = await settle(b); continue; }
    if (/simulation failed/i.test(refused) && !/already been processed/i.test(refused) && (await outcome(b.pending!).catch(() => "wait")) !== "landed") {
      b = { ...b, pending: null }; write(b); // Solana tried it out and said no: it was never sent
      console.warn(`[packpay] the SOL exchange was refused: ${refused}`);
      continue;
    }
    b = await settle(b, raw);
  }
}
/** A pack was paid (or may have been): that USDC is used. */
export function usedUsdc(usd: number): void {
  try { const b = read(); write({ ...b, ready: Math.max(0, b.ready - Math.round(usd * 1e6)) }); } catch (e) { console.error("[packpay] could not write pack-swap.json", e); }
}
/** For tests. */
export function _swapTiming(every: number, wait: number) { everyMs = every; waitMs = wait; }
export const _swapBook = read;
