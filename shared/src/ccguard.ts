// The check every Collector Crypt pack payment passes, on BOTH sides (security review 2026-12-16):
//   - the server runs it on the transaction Collector Crypt builds, before it is sent to the player;
//   - the browser runs it again before the player's wallet is asked to sign (ccpacks.ts).
// It reads the raw wire bytes itself (no @solana/web3.js), so the server needs no extra packages.
// Tested in server/src/ccguard.test.ts.

/** Collector Crypt's gacha authority: the key that co-signs every pack purchase and pays its fee. */
export const CC_AUTHORITY = "GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3";
export const CC_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

import { readPnftMove, TM_PROGRAM } from "./cardpnft";

const P = {
  compute: "ComputeBudget111111111111111111111111111111",
  system: "11111111111111111111111111111111",
  token: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  token22: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ata: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  memo: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  memo1: "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
};
/** The most SOL a pack payment may take from the player for anything (rent, a tip): 0.01 SOL. */
const SOL_CAP = 10_000_000n;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) { carry += digits[i] << 8; digits[i] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

export interface WireIx { program: number; accounts: number[]; data: Uint8Array }
export interface WireTx {
  signatures: Uint8Array[];
  /** The exact bytes every signature signs. */
  message: Uint8Array;
  numRequiredSignatures: number;
  keys: string[];
  instructions: WireIx[];
  /** v0 address lookup tables (Collector Crypt's purchase uses none). */
  lookups: number;
}

/** Read a serialized Solana transaction (legacy or v0). Throws on anything malformed or truncated. */
export function parseTx(bytes: Uint8Array): WireTx {
  let at = 0;
  const need = (n: number) => { if (at + n > bytes.length) throw new Error("truncated transaction"); };
  const byte = () => { need(1); return bytes[at++]; };
  const take = (n: number) => { need(n); const s = bytes.subarray(at, at + n); at += n; return s; };
  const shortvec = () => {
    let len = 0;
    for (let shift = 0; shift < 21; shift += 7) {
      const b = byte(); len |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return len;
    }
    throw new Error("bad length");
  };
  const nSigs = shortvec();
  if (nSigs > 16) throw new Error("too many signatures");
  const signatures: Uint8Array[] = [];
  for (let i = 0; i < nSigs; i++) signatures.push(take(64));
  const msgStart = at;
  let versioned = false;
  if (bytes[at] & 0x80) { versioned = true; if ((byte() & 0x7f) !== 0) throw new Error("unknown transaction version"); }
  const numRequiredSignatures = byte(); byte(); byte();
  const nKeys = shortvec();
  if (nKeys > 64) throw new Error("too many accounts");
  const keys: string[] = [];
  for (let i = 0; i < nKeys; i++) keys.push(base58(take(32)));
  take(32); // recent blockhash
  const nIx = shortvec();
  if (nIx > 32) throw new Error("too many instructions");
  const instructions: WireIx[] = [];
  for (let i = 0; i < nIx; i++) {
    const program = byte();
    const accounts = Array.from(take(shortvec()));
    const data = take(shortvec());
    instructions.push({ program, accounts, data });
  }
  let lookups = 0;
  if (versioned) {
    lookups = shortvec();
    for (let i = 0; i < lookups; i++) { take(32); take(shortvec()); take(shortvec()); }
  }
  if (at !== bytes.length) throw new Error("trailing bytes");
  if (numRequiredSignatures !== nSigs || numRequiredSignatures > nKeys) throw new Error("signature count mismatch");
  return { signatures, message: bytes.slice(msgStart), numRequiredSignatures, keys, instructions, lookups };
}

const u64 = (d: Uint8Array, at: number) => (d.length >= at + 8 ? new DataView(d.buffer, d.byteOffset + at, 8).getBigUint64(0, true) : -1n);
const u32 = (d: Uint8Array, at: number) => (d.length >= at + 4 ? new DataView(d.buffer, d.byteOffset + at, 4).getUint32(0, true) : -1);
const usdc = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`;

/** Why this transaction must NOT be signed, or null when it is the pack payment it claims to be:
 *  signed by this wallet, moving at most the pack's price in USDC, and nothing else of value. CC's
 *  purchase is a memo plus a USDC TransferChecked; anything more is refused. */
export function checkPurchase(tx: WireTx, wallet: string, priceUsdc: number): string | null {
  const keys = tx.keys;
  // Collector Crypt's gacha authority co-signs every purchase and pays its network fee (seen on a real
  // generatePack, Dec 2026); the player signs only for the USDC. Any other fee payer is refused.
  if (keys[0] !== wallet && keys[0] !== CC_AUTHORITY) return "it was built by someone other than Collector Crypt";
  if (!keys.slice(0, tx.numRequiredSignatures).includes(wallet)) return "it isn't a payment from your wallet";
  // Lookup tables would hide which accounts (the token, the payer) an instruction really uses.
  if (tx.lookups > 0) return "it hides some of the accounts it uses";
  let paid = 0n;
  const limit = BigInt(Math.round(priceUsdc * 1e6));
  for (const ix of tx.instructions) {
    const prog = keys[ix.program];
    const d = ix.data;
    const acct = (i: number): string | undefined => keys[ix.accounts[i]];
    switch (prog) {
      case P.memo: case P.memo1: break;            // writes the order memo, moves nothing
      case P.ata:                                    // creates a token account (rent only): Create / CreateIdempotent
        if (!(d.length === 0 || (d.length === 1 && (d[0] === 0 || d[0] === 1)))) return "it asks your wallet for more than a payment";
        break;
      case P.compute:
        if (d[0] === 3 && u64(d, 1) > 5_000_000n) return "it sets an unusually high network fee";
        if (d[0] !== 2 && d[0] !== 3) return "it asks your wallet for more than a payment";
        break;
      case P.token: case P.token22: {
        if (d[0] === 12) {                          // TransferChecked: source, mint, destination, authority
          if (acct(1) !== CC_USDC_MINT || d[9] !== 6) return "it pays in a token that isn't USDC";
          if (acct(3) === wallet) paid += u64(d, 1);
        } else if (d[0] === 3) {                    // plain Transfer: source, destination, authority
          if (acct(2) === wallet) return "it moves tokens without naming which";
        } else return "it asks your wallet for more than a payment";
        break;
      }
      case P.system: {
        const kind = u32(d, 0);
        // 0 = create account (rent), 2 = transfer: either may take at most a tip's worth from the player.
        if (kind === 0 || kind === 2) {
          if (acct(0) === wallet && u64(d, 4) > SOL_CAP) return "it asks for SOL as well";
        } else return "it asks your wallet for more than a payment";
        break;
      }
      default: return "it uses a program a pack payment doesn't need";
    }
  }
  if (paid === 0n) return "it doesn't pay for the pack from your wallet";
  if (paid > limit) return `it asks for more than the pack's ${usdc(priceUsdc)}`;
  return null;
}

/** The text of every memo the transaction writes. */
export function memosOf(tx: WireTx): string[] {
  const out: string[] = [];
  for (const ix of tx.instructions) {
    const prog = tx.keys[ix.program];
    if (prog === P.memo || prog === P.memo1) out.push(new TextDecoder().decode(ix.data));
  }
  return out;
}

/** Why this transaction must NOT be signed as a GIFT of packs, or null when it is one: everything a
 *  pack payment must be (checkPurchase, with the gift's total as the price), built and co-signed by
 *  Collector Crypt, and carrying exactly the gift's own memo, "<memo>:gift" (seen on a real
 *  generateGift, Dec 2026). The friend's wallet is not in the transaction: Collector Crypt ties the
 *  gift to it by that memo. */
export function checkGift(tx: WireTx, wallet: string, totalUsdc: number, memo: string): string | null {
  if (tx.keys[0] !== CC_AUTHORITY) return "it was built by someone other than Collector Crypt";
  const bad = checkPurchase(tx, wallet, totalUsdc);
  if (bad) return bad;
  const memos = memosOf(tx);
  if (!memo || memos.length !== 1 || memos[0] !== `${memo}:gift`) return "it isn't marked as this gift";
  return null;
}

/** Lighthouse: the assertion program wallets (Phantom) add to transactions as a guard. It checks, it never moves. */
export const LIGHTHOUSE = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";

/** Why this is NOT the harmless "prove it's your wallet" transaction that opens a pack the player
 *  already owns (a gift, or one bought by card), or null when it is: signed by this wallet alone,
 *  sending 0 SOL from the wallet to itself, with Collector Crypt's one-time code as its memo. It
 *  moves nothing. A wallet may add its own network-fee settings, so those are allowed. */
export function checkChallenge(tx: WireTx, wallet: string, nonce: string): string | null {
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== wallet) return "it isn't signed by your wallet alone";
  if (tx.lookups > 0) return "it hides some of the accounts it uses";
  let transfers = 0, memos = 0;
  for (const ix of tx.instructions) {
    const prog = tx.keys[ix.program];
    const d = ix.data;
    if (prog === P.compute) {
      // Any of the network's own budget settings (units, price, heap, data size): none moves anything.
      if (d[0] === 3 && u64(d, 1) > 5_000_000n) return "it sets an unusually high network fee";
    } else if (prog === LIGHTHOUSE) {
      // Phantom's guard (2026-12-24: the owner's own gifted pack would not open). Phantom "may augment"
      // any transaction it signs with Lighthouse assertions, and an app can't turn that off. They only
      // CHECK account state and fail the transaction if it differs; they move nothing.
    } else if (prog === P.system) {
      if (u32(d, 0) !== 2 || d.length !== 12 || u64(d, 4) !== 0n) return "it moves SOL";
      if (ix.accounts.length !== 2 || ix.accounts.some((a) => tx.keys[a] !== wallet)) return "it moves SOL";
      transfers++;
    } else if (prog === P.memo) {
      if (!nonce || new TextDecoder().decode(d) !== nonce) return "it carries the wrong code";
      if (ix.accounts.some((a) => tx.keys[a] !== wallet)) return "it names another wallet";
      memos++;
    } else return `it does more than prove your wallet (it calls ${prog})`;
  }
  if (transfers !== 1 || memos !== 1) return "it isn't the proof Collector Crypt asked for";
  return null;
}

const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const CC_CARDS = "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac";

/** Why this transaction must NOT be signed as an INSTANT BUYBACK, or null when it is one: the
 *  player's one chosen card goes to Collector Crypt and at least the quoted USDC comes back, in the
 *  same transaction, so neither can happen without the other. As Collector Crypt builds it (read
 *  from a real /buyback, 2026-12-17):
 *    - Collector Crypt's gacha authority pays the fee and co-signs; the player is the only other signer;
 *    - ONE card instruction: a plain transfer of exactly `mint`, a Collector Crypt card, authorised
 *      by the player (so no other card of theirs can ride along);
 *    - the player's USDC account is named by a "create if missing" instruction for (player, USDC),
 *      which Solana itself refuses unless that address really is the player's USDC account, and
 *      the USDC is paid INTO that account by Collector Crypt;
 *    - a memo, "<memo>:buyback";
 *    - nothing else: the player's signature authorises no token or SOL movement at all.
 *  One of Collector Crypt's OLDER cards (shared cardpnft.ts; read from a real /buyback, 2027-01-01)
 *  is handed over by Token Metadata's plain move instead, paid for by Collector Crypt, and the
 *  player's token account that held the card, empty by then, is closed (Solana refuses to close one
 *  that still holds anything). Its rent, about 0.002 SOL, goes to Collector Crypt. */
export function checkBuyback(tx: WireTx, wallet: string, mint: string, minUsdcUnits: number, memo: string): string | null {
  const keys = tx.keys;
  if (keys[0] !== CC_AUTHORITY) return "it was built by someone other than Collector Crypt";
  if (tx.numRequiredSignatures !== 2 || keys[1] !== wallet) return "it isn't a sale from your wallet alone";
  if (tx.lookups > 0) return "it hides some of the accounts it uses";
  if (!(minUsdcUnits > 0)) return "it has no price";
  let cards = 0, memos = 0, received = 0n;
  let myUsdc = "", cardToken = "";
  // An older card: the token account it is in (Token Metadata itself refuses any account that isn't this card's, in this wallet).
  for (const ix of tx.instructions) { if (keys[ix.program] === TM_PROGRAM) { const m = readPnftMove(tx, ix); if (m && m.mint === mint && m.from === wallet) cardToken = keys[ix.accounts[0]] ?? ""; } }
  // First pass: which account is provably the player's USDC account.
  for (const ix of tx.instructions) {
    if (keys[ix.program] !== P.ata) continue;
    const acct = (i: number): string | undefined => keys[ix.accounts[i]];
    if (!(ix.data.length === 0 || (ix.data.length === 1 && (ix.data[0] === 0 || ix.data[0] === 1)))) return "it does more than sell one card";
    if (acct(0) === wallet) return "it makes your wallet pay for an account";
    if (acct(2) === wallet && acct(3) === CC_USDC_MINT && (acct(5) === P.token || acct(5) === undefined)) myUsdc = acct(1) ?? "";
  }
  for (const ix of tx.instructions) {
    const prog = keys[ix.program];
    const d = ix.data;
    const acct = (i: number): string | undefined => keys[ix.accounts[i]];
    switch (prog) {
      case P.ata: break; // read above
      case P.compute:
        if (d[0] !== 2 && d[0] !== 3) return "it does more than sell one card";
        break;
      case P.memo:
        if (new TextDecoder().decode(d) !== `${memo}:buyback` || !memo) return "it isn't marked as this sale";
        memos++;
        break;
      case CORE:
        // TransferV1 with no extra data: asset, collection, payer, authority, new owner.
        if (d.length !== 2 || d[0] !== 14 || d[1] !== 0) return "it does something other than hand over a card";
        if (acct(0) !== mint) return "it moves a different card";
        if (acct(1) !== CC_CARDS) return "the card isn't a Collector Crypt card";
        if (acct(3) !== wallet) return "it isn't your card to sell";
        cards++;
        break;
      case TM_PROGRAM: {
        const m = readPnftMove(tx, ix);
        if (!m) return "it does something other than hand over a card";
        if (m.mint !== mint) return "it moves a different card";
        if (m.from !== wallet || m.authority !== wallet) return "it isn't your card to sell";
        if (m.payer === wallet) return "it makes your wallet pay for an account";
        cards++;
        break;
      }
      case P.token: {
        if (d.length === 1 && d[0] === 9) { // CloseAccount: only the emptied account the older card was in
          if (!cardToken || acct(0) !== cardToken || acct(0) === myUsdc || acct(2) !== wallet || ix.accounts.length !== 3) return "it does more than sell one card";
          break;
        }
        // Only USDC paid by someone else: the player's signature must never move a token.
        if (d[0] !== 12) return "it does more than sell one card";
        if (acct(1) !== CC_USDC_MINT || d[9] !== 6) return "it pays in a token that isn't USDC";
        if (acct(3) === wallet || acct(0) === myUsdc) return "it takes tokens from your wallet";
        if (myUsdc && acct(2) === myUsdc) received += u64(d, 1);
        break;
      }
      default: return "it uses a program a card sale doesn't need";
    }
  }
  if (cards !== 1) return cards ? "it moves more than one card" : "it doesn't sell the card";
  if (memos !== 1) return "it isn't marked as this sale";
  if (!myUsdc) return "it doesn't name your USDC account";
  if (received < BigInt(Math.round(minUsdcUnits))) return "it pays you less than the price shown";
  return null;
}

/** Are two byte arrays identical? */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
