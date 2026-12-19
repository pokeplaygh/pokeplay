// Collector Crypt cards in a trade (2026-12-17).
//
// A card is a Metaplex Core asset in the player's own wallet. The game never holds it and never
// signs: when a trade with cards is confirmed, the server builds ONE Solana transaction that moves
// every card straight from its owner to the other trainer, BOTH wallets sign it, and only after it
// has landed does the game hand over the in-game half (server cardtrade.ts).
//
// This file is the part both sides share, with no Solana library:
//   - buildSwap: the transaction, byte for byte (the server builds it);
//   - checkSwap: the check the browser runs before the wallet is asked to sign: the transaction
//     moves exactly the cards this player offered, to the other signer, brings exactly the cards
//     they were promised, and does nothing else;
//   - readAsset: who owns a card, read from its account.
// Tested in server/src/cardswap.test.ts.
import { base58, type WireTx } from "./ccguard";

/** Metaplex Core, the program every Collector Crypt card on Solana lives in. */
export const CORE_PROGRAM = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
/** Collector Crypt's collection: a card is only accepted when it belongs to it. */
export const CC_COLLECTION = "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac";
const SYSTEM = "11111111111111111111111111111111";
/** Core's TransferV1, with no compression proof. */
const TRANSFER = [14, 0];
/** Cards one trainer can put in a trade. */
export const TRADE_MAX_CARDS = 4;
/** What the transaction costs its fee payer: two signatures, in lamports. */
export const SWAP_FEE_LAMPORTS = 10_000;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A Solana address as its 32 bytes, or null when it is not one. */
export function addressBytes(s: string): Uint8Array | null {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return null;
  const bytes: number[] = [];
  for (const ch of s) {
    const val = B58.indexOf(ch);
    if (val < 0) return null;
    let carry = val;
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 0xff; carry >>= 8; }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (let i = 0; i < s.length && s[i] === "1"; i++) bytes.push(0);
  const out = new Uint8Array(bytes.reverse());
  return out.length === 32 ? out : null;
}
export const isAddress = (s: unknown): s is string => typeof s === "string" && addressBytes(s) !== null;

export interface CardMove { asset: string; from: string; to: string }

/** The swap transaction (legacy format), its signature slots still empty. `payer` pays the network
 *  fee and must be one of the two trainers; both of them sign, whoever gives the cards. */
export function buildSwap(payer: string, other: string, blockhash: string, moves: CardMove[]): Uint8Array {
  if (!moves.length || moves.length > TRADE_MAX_CARDS * 2) throw new Error("bad number of cards");
  if (payer === other) throw new Error("one wallet on both sides");
  for (const m of moves) if (!((m.from === payer && m.to === other) || (m.from === other && m.to === payer))) throw new Error("a card moves outside the trade");
  if (new Set(moves.map((m) => m.asset)).size !== moves.length) throw new Error("a card is listed twice");
  // Account order: the payer, the other signer, then the rest, writable before read-only. Inside a
  // group the order is the one @solana/web3.js compiles to, so a wallet that rebuilds the
  // transaction before signing arrives at the very same bytes.
  const order = (x: string, y: string) => x.localeCompare(y, "en", { localeMatcher: "best fit", usage: "sort", sensitivity: "variant", ignorePunctuation: false, numeric: false, caseFirst: "lower" });
  const keys = [payer, other, ...moves.map((m) => m.asset).sort(order), ...[CC_COLLECTION, SYSTEM, CORE_PROGRAM].sort(order)];
  if (new Set(keys).size !== keys.length) throw new Error("an account is listed twice");
  const at = (k: string) => keys.indexOf(k);
  const out: number[] = [];
  const put = (b: ArrayLike<number>) => { for (let i = 0; i < b.length; i++) out.push(b[i]); };
  const need = (s: string) => { const b = addressBytes(s); if (!b) throw new Error("bad address"); return b; };
  out.push(2); put(new Uint8Array(128));       // two signature slots, empty
  out.push(2, 1, 3);                           // 2 signers; 1 of them read-only (the other trainer); 3 read-only others
  out.push(keys.length); for (const k of keys) put(need(k));
  put(need(blockhash));
  out.push(moves.length);
  for (const m of moves) {
    out.push(at(CORE_PROGRAM));
    // asset, collection, payer, authority (the card's owner), new owner, system program, log wrapper (none)
    const accounts = [at(m.asset), at(CC_COLLECTION), 0, at(m.from), at(m.to), at(SYSTEM), at(CORE_PROGRAM)];
    out.push(accounts.length); put(accounts);
    out.push(TRANSFER.length); put(TRANSFER);
  }
  return new Uint8Array(out);
}

/** Why this transaction must NOT be signed, or null when it is exactly this trade: `me` gives the
 *  cards in `give` to the other signer, receives the cards in `get` from them, and nothing else
 *  happens. The other trainer's wallet is whoever the second signer is: it is never shown. */
export function checkSwap(tx: WireTx, me: string, give: string[], get: string[]): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 2) return "it is not signed by exactly the two trainers";
  const signers = tx.keys.slice(0, 2);
  if (!signers.includes(me)) return "it isn't for your wallet";
  const other = signers[0] === me ? signers[1] : signers[0];
  if (other === me) return "it is not signed by exactly the two trainers";
  if (tx.instructions.length !== give.length + get.length || !tx.instructions.length) return "it doesn't move the cards in the trade";
  const gave = new Set<string>(), got = new Set<string>();
  for (const ix of tx.instructions) {
    if (tx.keys[ix.program] !== CORE_PROGRAM) return "it does more than move cards";
    if (ix.data.length !== 2 || ix.data[0] !== TRANSFER[0] || ix.data[1] !== TRANSFER[1]) return "it does more than move cards";
    if (ix.accounts.length !== 7) return "it does more than move cards";
    const [asset, coll, payer, from, to, sys, log] = ix.accounts.map((i) => tx.keys[i]);
    if (coll !== CC_COLLECTION || sys !== SYSTEM || log !== CORE_PROGRAM || payer !== tx.keys[0]) return "it does more than move cards";
    if (!asset || signers.includes(asset) || asset === CC_COLLECTION) return "it does more than move cards";
    if (from === me && to === other) { if (!give.includes(asset) || gave.has(asset)) return "it takes a card you did not offer"; gave.add(asset); }
    else if (from === other && to === me) { if (!get.includes(asset) || got.has(asset)) return "it doesn't bring the cards you were promised"; got.add(asset); }
    else return "a card goes to someone outside the trade";
  }
  if (gave.size !== give.length) return "it doesn't move the cards in the trade";
  if (got.size !== get.length) return "it doesn't bring the cards you were promised";
  return null;
}

/** A Core asset's account: who owns it, which collection it belongs to, and its name. Null when
 *  the bytes are not a Core asset. */
export function readAsset(data: Uint8Array): { owner: string; collection: string | null; name: string } | null {
  try {
    if (data.length < 42 || data[0] !== 1) return null;
    const owner = base58(data.subarray(1, 33));
    let at = 34, collection: string | null = null;
    if (data[33] === 1 || data[33] === 2) { if (data[33] === 2) collection = base58(data.subarray(34, 66)); at = 66; }
    else if (data[33] !== 0) return null;
    const len = new DataView(data.buffer, data.byteOffset + at, 4).getUint32(0, true);
    if (len > 200 || at + 4 + len > data.length) return null;
    let name = "";
    for (let i = 0; i < len; i++) name += String.fromCharCode(data[at + 4 + i]);
    return { owner, collection, name: name.replace(/[^\x20-\x7e]/g, "").trim() };
  } catch { return null; }
}
