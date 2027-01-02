// Collector Crypt cards in a trade: the server's half (shared cardswap.ts has the transaction).
//
// The order that keeps both trainers safe:
//   1. both confirm; the server reads each card's owner from Solana and dry-runs the swap there;
//   2. the in-game half (Pokémon, items, money) is taken OUT of both inventories and held here,
//      written to disk (card-trades.json), so nothing can be spent while the wallets are asked;
//   3. both wallets sign the one transaction; the server only passes it on, it never signs;
//   4. landed on Solana: each trainer gets what the other one held. Not landed (refused, ran out,
//      failed): each trainer gets their own goods back in the Item Box. A trade that was sent is
//      only ever called "not landed" once Solana can no longer accept it (its block height passed).
// A restart in the middle loses nothing: what is on disk is settled the same way at boot.
import { readBook } from "./books.js";
import fs from "node:fs";
import path from "node:path";
import type { SrvMon } from "./progression.js";
import { type Inventory, takeItems, takePokemon, deliverItemToBox, deliverPokemonToBox } from "./inventory.js";
import type { TradeOffer } from "./trade.js";
import { rpc } from "./collectorcrypt.js";
import { buildSwap, SWAP_FEE_LAMPORTS, base58, type CardMove } from "@pn/shared";
import { readCards, tooManyOld, OLD_CARDS_LIMIT } from "./cardread.js";

export interface Held { items: Record<string, number>; pokemon: SrvMon[]; money: number }
export interface HeldSide { wallet: string; name: string; held: Held; cards: string[]; said: string }
export interface Pending {
  id: string; at: number; a: HeldSide; b: HeldSide;
  /** The unsigned transaction (base64) and who signs first (the fee payer) and second. */
  tx: string; signers: [string, string]; lastValid: number;
  sigs: Record<string, string>;
  /** "signing": the wallets are being asked. "sent": handed to Solana, outcome not known yet. */
  state: "signing" | "sent";
  signature?: string;
  /** The one-signature way (cardescrow.ts): each trainer with cards pays them into the referee
   *  wallet (`deps`: wallet -> deposit). "signing": waiting for them. "sent": every card is in and
   *  the trade is decided: it completes, also after a restart. */
  esc?: boolean; deps?: Record<string, string>;
}

/** Take an offer's goods out of an inventory (already checked by tradenet resolveOffer). */
export function hold(inv: Inventory, offer: TradeOffer, money: number): Held {
  for (const [name, qty] of Object.entries(offer.items)) if (!takeItems(inv.bag, name, qty)) throw new Error("an item left the inventory");
  for (const mon of offer.pokemon) if (!takePokemon(inv, mon)) throw new Error("a Pokémon left the inventory");
  return { items: { ...offer.items }, pokemon: [...offer.pokemon], money };
}
/** Put held goods into an Item Box (the other trainer's when the trade landed, the owner's when it did not). */
export function give(inv: Inventory, held: Held): void {
  for (const [name, qty] of Object.entries(held.items)) deliverItemToBox(inv.itemBox, name, qty);
  for (const mon of held.pokemon) deliverPokemonToBox(inv.itemBox, mon);
}

// ---------------------------------------------------------------- on disk

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "card-trades.json");
let pending: Record<string, Pending> | null = null;
function all(): Record<string, Pending> {
  if (pending) return pending;
  pending = (readBook(FILE()) ?? {}) as Record<string, Pending>; // (a damaged file is kept and said out loud, never written over: books.ts)
  if (!pending || typeof pending !== "object") pending = {};
  return pending;
}
function write(): void {
  const tmp = FILE() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(all()));
  fs.renameSync(tmp, FILE());
}
export const pendingTrades = (): Pending[] => Object.values(all());
export function savePending(p: Pending): void { all()[p.id] = p; write(); }
export function dropPending(id: string): void { delete all()[id]; write(); }

// ---------------------------------------------------------------- Solana

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/** Is each one a Collector Crypt card (of either kind, cardread.ts) in the wallet that offers it?
 *  `alreadyIn`: the cards the first one's owner has in the offer already (only so many of the older kind fit). */
export async function cardProblem(cards: { mint: string; owner: string }[], alreadyIn: string[] = []): Promise<string | null> {
  if (!cards.length) return null;
  const all = [...cards, ...alreadyIn.map((mint) => ({ mint, owner: cards[0].owner }))];
  const got = await readCards(all.map((c) => ({ mint: c.mint, maybe: [c.owner] })));
  for (let i = 0; i < cards.length; i++) {
    const c = got[i];
    if (!c) return "That isn't a Collector Crypt card that can be traded here.";
    if (c.owner !== cards[i].owner) return "That card is not in the wallet any more.";
  }
  if (tooManyOld(got)) return OLD_CARDS_LIMIT;
  return null;
}

/** Build the swap and dry-run it on Solana. Says why it cannot go ahead, in words for both trainers. */
export async function prepareSwap(a: { wallet: string; cards: string[] }, b: { wallet: string; cards: string[] }): Promise<{ tx: Uint8Array; signers: [string, string]; lastValid: number } | { error: string }> {
  // (The old two-signature swap moves cards of the newer kind only; nothing in the game starts one any more.)
  const gone = await cardProblem([...a.cards.map((mint) => ({ mint, owner: a.wallet })), ...b.cards.map((mint) => ({ mint, owner: b.wallet }))]);
  if (gone) return { error: gone === "That card is not in the wallet any more." ? "A card in the trade is not in its owner's wallet any more." : gone };
  const [balA, balB, bh] = await Promise.all([
    rpc("getBalance", [a.wallet, { commitment: "confirmed" }]), rpc("getBalance", [b.wallet, { commitment: "confirmed" }]),
    rpc("getLatestBlockhash", [{ commitment: "confirmed" }]),
  ]);
  const solA = Number(balA?.value) || 0, solB = Number(balB?.value) || 0;
  if (Math.max(solA, solB) < SWAP_FEE_LAMPORTS) return { error: "One of you needs a little SOL in the wallet for the network fee (about 0.00001 SOL)." };
  const payer = solA >= solB ? a.wallet : b.wallet, other = payer === a.wallet ? b.wallet : a.wallet;
  const moves: CardMove[] = [...a.cards.map((asset) => ({ asset, from: a.wallet, to: b.wallet })), ...b.cards.map((asset) => ({ asset, from: b.wallet, to: a.wallet }))];
  const tx = buildSwap(payer, other, String(bh?.value?.blockhash ?? ""), moves);
  const sim = await rpc("simulateTransaction", [b64(tx), { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
  if (sim?.value?.err) {
    const logs = (sim.value.logs ?? []).join("\n");
    console.warn(`[cardtrade] dry run refused: ${JSON.stringify(sim.value.err)} ${logs.slice(-300)}`);
    if (/freeze_delegate|Reject/.test(logs)) return { error: "A card in the trade is listed for sale or locked on Collector Crypt. Take it off sale there first." };
    if (/fee|rent|lamports/i.test(JSON.stringify(sim.value.err))) return { error: "One of you needs a little SOL in the wallet for the network fee (about 0.00001 SOL)." };
    return { error: "Solana would not accept this card trade. Nothing was traded." };
  }
  return { tx, signers: [payer, other], lastValid: Number(bh?.value?.lastValidBlockHeight) || 0 };
}

/** The transaction with both signatures in, ready to send, and its id (the fee payer's signature). */
export function signedSwap(p: Pending): { raw: string; signature: string } | null {
  const tx = Buffer.from(p.tx, "base64");
  const s0 = Buffer.from(p.sigs[p.signers[0]] ?? "", "base64"), s1 = Buffer.from(p.sigs[p.signers[1]] ?? "", "base64");
  if (s0.length !== 64 || s1.length !== 64) return null;
  s0.copy(tx, 1); s1.copy(tx, 65);
  return { raw: tx.toString("base64"), signature: base58(s0) };
}
/** The bytes both wallets sign. */
export const swapMessage = (p: Pending): Uint8Array => new Uint8Array(Buffer.from(p.tx, "base64").subarray(129));

export async function sendSwap(raw: string): Promise<void> {
  try { await rpc("sendTransaction", [raw, { encoding: "base64", skipPreflight: true, maxRetries: 3 }]); }
  catch (e) { console.warn(`[cardtrade] send: ${(e as Error).message}`); } // the outcome is read from the chain either way
}

/** Did it land? "yes": confirmed without an error. "no": it failed on chain, or Solana can no
 *  longer accept it (finalized block height is past its last valid one) and it is nowhere to be
 *  found. "wait": not known yet. An RPC error is always "wait": goods are never returned on a guess. */
export async function swapOutcome(p: Pending): Promise<"yes" | "no" | "wait"> {
  if (!p.signature) return "no";
  try {
    const read = async () => (await rpc("getSignatureStatuses", [[p.signature], { searchTransactionHistory: true }]))?.value?.[0];
    let st = await read();
    if (st) {
      if (st.err) return "no";
      return st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized" ? "yes" : "wait";
    }
    const height = Number(await rpc("getBlockHeight", [{ commitment: "finalized" }]));
    if (!Number.isFinite(height) || !p.lastValid || height <= p.lastValid) return "wait";
    st = await read(); // once more, now that it can no longer be accepted
    if (st) return st.err ? "no" : "wait";
    return "no";
  } catch (e) { console.warn(`[cardtrade] outcome: ${(e as Error).message}`); return "wait"; }
}
