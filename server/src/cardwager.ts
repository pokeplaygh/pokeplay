// Collector Crypt cards staked on a wager battle: the server's part (shared cardstake.ts has the
// transactions and the browser's checks; wager.ts keeps the record on disk).
//
// THE REFEREE KEY. While a card wager's battle is on, the game holds the staked cards in the
// REFEREE wallet: a key made on first use and kept in the data directory (wager-referee.key,
// readable by the server's user only).
//   - it holds a card only between the stake both trainers signed and the collect after the battle;
//   - it never pays: the trainer who collects pays the network fee;
//   - it only ever signs a transaction THIS server built, which hands cards to the wager's winner
//     (or, after a draw, back to their owners). A client never hands it bytes to sign.
// If the key file were lost, the cards held at that moment could not be given back: it is part of
// the data directory's backup, and it is never replaced while it exists.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { base58, buildStake, buildSettle, readAsset, readPlugins, CC_COLLECTION, CORE_PROGRAM } from "@pn/shared";
import { rpc } from "./collectorcrypt.js";
import { signerOn, signerAddress, signerSign } from "./signclient.js";

/** Card wagers are open only where the operator said so. */
export const cardWagersOn = (): boolean => process.env.PP_CARD_WAGERS === "1";

const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
let ref: { key: crypto.KeyObject; address: string } | null = null;
function referee(): { key: crypto.KeyObject; address: string } {
  // Where the signer runs (signer.ts, the live server) this process has no key at all: only the address.
  if (signerOn()) {
    const address = signerAddress("referee");
    if (!address) throw new Error("the signer has not given the referee wallet's address yet");
    return { key: null as unknown as crypto.KeyObject, address };
  }
  if (ref) return ref;
  const file = path.join(process.env.PP_DATA_DIR || process.cwd(), "wager-referee.key");
  let seed: Buffer;
  if (fs.existsSync(file)) {
    seed = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
    if (seed.length !== 32) throw new Error("wager-referee.key is damaged: restore it from the backup (do not delete it)");
  } else {
    seed = crypto.randomBytes(32);
    fs.writeFileSync(file, seed.toString("hex") + "\n", { mode: 0o600, flag: "wx" });
    console.log("[wager] made the referee key (wager-referee.key). Keep it in the backup.");
  }
  const key = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: "der", type: "pkcs8" });
  const pub = crypto.createPublicKey(key as any).export({ format: "der", type: "spki" }).subarray(-32);
  ref = { key, address: base58(new Uint8Array(pub)) };
  return ref;
}
export const refereeAddress = (): string => referee().address;
/** At start-up, where card wagers are open: make the key NOW instead of at the first wager, so the
 *  nightly backup of the data directory holds it before any card is ever staked. */
export function readyReferee(): void {
  if (!cardWagersOn() || signerOn()) return;
  try { referee(); } catch (e: any) { console.error("[wager] the referee key could not be read or made:", e?.message); }
}
/** For tests: forget the key that was read. */
export function resetReferee(): void { ref = null; }

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const SOL_HINT = "needs a little SOL in the wallet for the network fee (about 0.00001 SOL)";
const noSol = (err: unknown, logs: string) => /InsufficientFunds|insufficient lamports|AccountNotFound/i.test(JSON.stringify(err) + logs);

/** Can these cards be staked? Each must be a Collector Crypt card in its owner's wallet, not
 *  frozen, listed or locked by anything else. */
export async function stakeShape(cards: { mint: string; owner: string }[]): Promise<{ ok: true } | { error: string }> {
  const r = await rpc("getMultipleAccounts", [cards.map((c) => c.mint), { encoding: "base64", commitment: "confirmed" }]);
  for (let i = 0; i < cards.length; i++) {
    const acc = r?.value?.[i];
    const data = acc?.data?.[0] ? new Uint8Array(Buffer.from(acc.data[0], "base64")) : null;
    const a = data ? readAsset(data) : null, plugins = data ? readPlugins(data) : null;
    if (!a || !plugins || acc.owner !== CORE_PROGRAM || a.collection !== CC_COLLECTION) return { error: "One of the cards isn't a Collector Crypt card that can be staked here." };
    if (a.owner !== cards[i].owner) return { error: "A card is not in its owner's wallet any more." };
    if (plugins.some((p) => p.type === 1) || plugins.some((p) => p.type === 5 && p.frozen)) return { error: "A card is locked or listed for sale. Take it off sale first." };
    const d = plugins.find((p) => p.type === 3);
    if (d && d.authority !== "owner") return { error: "A card is listed for sale or lent out. Take it off sale first." };
  }
  return { ok: true };
}

export interface Side { wallet: string; cards: string[] }
/** Build the stake and dry-run it on Solana. Says why it cannot go ahead, in words for both trainers. */
export async function prepareStake(a: Side, b: Side): Promise<{ tx: Uint8Array; signers: [string, string]; lastValid: number } | { error: string }> {
  const shape = await stakeShape([...a.cards.map((mint) => ({ mint, owner: a.wallet })), ...b.cards.map((mint) => ({ mint, owner: b.wallet }))]);
  if ("error" in shape) return shape;
  const bh = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const tx = buildStake(a, b, refereeAddress(), String(bh?.value?.blockhash ?? ""));
  const sim = await rpc("simulateTransaction", [b64(tx), { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
  if (sim?.value?.err) {
    const logs = (sim.value.logs ?? []).join("\n");
    console.warn(`[wager] stake dry run refused: ${JSON.stringify(sim.value.err)} ${logs.slice(-300)}`);
    if (noSol(sim.value.err, logs)) return { error: `One of you ${SOL_HINT}.` };
    return { error: "Solana would not accept this stake. Nothing was staked." };
  }
  return { tx, signers: [a.wallet, b.wallet], lastValid: Number(bh?.value?.lastValidBlockHeight) || 0 };
}

/** Build what `me` signs to collect: the referee hands them `take` (won) and `back` (their own). */
export async function prepareSettle(me: string, take: string[], back: string[]): Promise<{ tx: Uint8Array; lastValid: number; take: string[]; withheld: string[] } | { error: string }> {
  const bh = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const tx = buildSettle(me, refereeAddress(), String(bh?.value?.blockhash ?? ""), take, back);
  const sim = await rpc("simulateTransaction", [b64(tx), { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
  if (sim?.value?.err) {
    const logs = (sim.value.logs ?? []).join("\n");
    console.warn(`[wager] settle dry run refused for ${me.slice(0, 6)}…: ${JSON.stringify(sim.value.err)} ${logs.slice(-300)}`);
    return { error: noSol(sim.value.err, logs) ? `Your wallet ${SOL_HINT}.` : "Solana would not accept this right now. Try again in a moment." };
  }
  return { tx, lastValid: Number(bh?.value?.lastValidBlockHeight) || 0, take, withheld: [] };
}

/** The bytes the signers sign (a two-signature transaction). */
export const txMessage = (tx: Uint8Array): Uint8Array => tx.subarray(129);
/** Both signatures in, ready to send, and its id. */
export function withSignatures(tx: Uint8Array, first: Uint8Array, second: Uint8Array): { raw: string; signature: string } {
  if (tx[0] !== 2 || first.length !== 64 || second.length !== 64) throw new Error("bad signatures");
  const out = Buffer.from(tx);
  Buffer.from(first).copy(out, 1); Buffer.from(second).copy(out, 65);
  return { raw: out.toString("base64"), signature: base58(first) };
}
/** The referee's signature on a settle transaction this server built (its second signer). */
/** The referee's signature on any message (playescrow.ts: a $PLAY payout it pays and signs alone). */
export function refereeSignBytes(message: Uint8Array): Uint8Array {
  if (signerOn()) throw new Error("the referee key is with the signer: use refereeSignTx");
  return new Uint8Array(crypto.sign(null, message, referee().key));
}
/** The referee's signature on a transaction it pays and signs ALONE (a payout or a refund: playescrow.ts,
 *  cardescrow.ts). `tx` is the whole transaction with its signature slot still empty. On the live
 *  server the signer makes it (and refuses anything that isn't a payout's shape). */
export async function refereeSignTx(tx: Uint8Array): Promise<Uint8Array> {
  if (signerOn()) return signerSign("referee", tx);
  return new Uint8Array(crypto.sign(null, tx.subarray(65), referee().key));
}
export function refereeSign(tx: Uint8Array): Uint8Array {
  // (The two-signature collect of card wagers from before 2026-12-18. The signer does not sign those.)
  if (signerOn()) throw new Error("the old two-signature collect is not available here");
  return new Uint8Array(crypto.sign(null, Buffer.from(txMessage(tx)), referee().key));
}
