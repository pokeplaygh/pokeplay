// Collector Crypt's OLDER cards (2027-01-01): about a third of its cards are not Metaplex Core
// assets but "programmable NFTs" of the Token Metadata program (its PSA Vault and PWCC cards).
// A trade refused one with "That isn't a Collector Crypt card that can be traded here".
//
// Such a card is a token (supply 1) in its owner's token account, with a metadata account that
// names Collector Crypt's verified collection and a rule set, and a "token record" that says
// whether it is locked. It moves with ONE instruction, Token Metadata's Transfer, which checks
// every account it is given: the token accounts must be the two wallets' own, the records and the
// metadata must be this card's, the rule set must be the card's. So what the browser (and the
// signer) has to check is short: WHO gives, WHO receives, WHICH card, who pays, and that nothing
// but the programs a transfer needs is named.
//
// This file has no Solana library: the instruction, the check, and readers for the accounts. The
// addresses a transfer names are derived on the server (cardread.ts). The instruction's shape was
// dry-run against Solana with real cards (2027-01-01).
import { base58, type WireTx, type WireIx } from "./ccguard";
import type { RawIx } from "./cardstake";

export const TM_PROGRAM = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
/** Collector Crypt's collection of its older cards: a card is only accepted when its metadata names it, verified. */
export const CC_PNFT_COLLECTION = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
export const AUTH_RULES_PROGRAM = "auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg";
export const SYSVAR_INSTRUCTIONS = "Sysvar1nstructions1111111111111111111111111";
const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
/** Token Metadata's Transfer, V1 arguments: amount 1, no authorization data. */
const MOVE = [49, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0];
/** Older cards in one transaction, at most: each names seven accounts of its own, and a transaction holds 1232 bytes. */
export const PNFT_MAX_PER_TX = 2;

/** The accounts of one older card's move that are derived from the card and the two wallets. */
export interface PnftAccounts { token: string; destToken: string; metadata: string; edition: string; fromRecord: string; toRecord: string; ruleSet: string }

/** The move: `from` (who signs, and pays for the receiver's token account) hands the card `mint` to `to`. */
export const pnftMoveIx = (mint: string, from: string, to: string, a: PnftAccounts): RawIx => ({
  program: TM_PROGRAM, data: MOVE,
  accounts: [
    { key: a.token, writable: true }, { key: from }, { key: a.destToken, writable: true }, { key: to }, { key: mint },
    { key: a.metadata, writable: true }, { key: a.edition }, { key: a.fromRecord, writable: true }, { key: a.toRecord, writable: true },
    { key: from, signer: true }, { key: from, signer: true, writable: true },
    { key: SYSTEM }, { key: SYSVAR_INSTRUCTIONS }, { key: TOKEN }, { key: ATA }, { key: AUTH_RULES_PROGRAM }, { key: a.ruleSet },
  ],
});

/** What a Token Metadata instruction moves, or null when it is anything but the plain move of ONE
 *  card: the exact Transfer bytes, seventeen accounts, and the fixed programs in their places. */
export function readPnftMove(tx: WireTx, ix: WireIx): { mint: string; from: string; to: string; authority: string; payer: string; token: string; destToken: string } | null {
  if (tx.keys[ix.program] !== TM_PROGRAM || ix.accounts.length !== 17) return null;
  if (ix.data.length !== MOVE.length || !MOVE.every((v, i) => ix.data[i] === v)) return null;
  const k = ix.accounts.map((i) => tx.keys[i]);
  if (k.some((x) => !x)) return null;
  if (k[11] !== SYSTEM || k[12] !== SYSVAR_INSTRUCTIONS || k[13] !== TOKEN || k[14] !== ATA || k[15] !== AUTH_RULES_PROGRAM) return null;
  return { from: k[1], to: k[3], mint: k[4], authority: k[9], payer: k[10], token: k[0], destToken: k[2] };
}

/** Close the token account an older card was in, once the card has left it: its rent (about 0.002 SOL)
 *  goes back to its owner. Solana refuses to close an account that still holds anything. */
export const pnftCloseIx = (a: PnftAccounts, owner: string): RawIx => ({
  program: TOKEN, data: [9],
  accounts: [{ key: a.token, writable: true }, { key: owner, writable: true }, { key: owner, signer: true }],
});
/** A token program's CloseAccount, or null: which account, who gets its rent, who allows it. */
export function readTokenClose(tx: WireTx, ix: WireIx): { account: string; to: string; authority: string } | null {
  if (tx.keys[ix.program] !== TOKEN || ix.accounts.length !== 3 || ix.data.length !== 1 || ix.data[0] !== 9) return null;
  const k = ix.accounts.map((i) => tx.keys[i]);
  return k.some((x) => !x) ? null : { account: k[0], to: k[1], authority: k[2] };
}

/** A token's mint account: how many exist and its decimals. Null: not a mint. */
export function readMint(data: Uint8Array): { supply: bigint; decimals: number } | null {
  if (data.length !== 82) return null;
  return { supply: new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(36, true), decimals: data[44] };
}
/** A token account: which token, whose, how many, and whether someone else may move it. Null: not one. */
export function readTokenAccount(data: Uint8Array): { mint: string; owner: string; amount: bigint; delegated: boolean } | null {
  if (data.length < 165) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { mint: base58(data.subarray(0, 32)), owner: base58(data.subarray(32, 64)), amount: dv.getBigUint64(64, true), delegated: dv.getUint32(72, true) !== 0 };
}
/** A card's metadata account: its token, its kind (4 = programmable), its collection and its rule set. Null: not one. */
export function readMetadata(data: Uint8Array): { mint: string; standard: number | null; collection: { verified: boolean; key: string } | null; ruleSet: string | null } | null {
  try {
    if (data.length < 100 || data[0] !== 4) return null;
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const mint = base58(data.subarray(33, 65));
    let at = 65;
    for (let i = 0; i < 3; i++) { const n = dv.getUint32(at, true); if (n > 400) return null; at += 4 + n; } // name, symbol, uri
    at += 2;                                                             // seller fee
    if (data[at++] === 1) { const n = dv.getUint32(at, true); if (n > 10) return null; at += 4 + n * 34; } // creators
    at += 2;                                                             // primary sale happened, is mutable
    if (data[at++] === 1) at += 1;                                       // edition nonce
    const standard = data[at++] === 1 ? data[at++] : null;
    let collection: { verified: boolean; key: string } | null = null;
    if (data[at++] === 1) { collection = { verified: data[at] === 1, key: base58(data.subarray(at + 1, at + 33)) }; at += 33; }
    if (data[at++] === 1) at += 17;                                      // uses
    if (data[at++] === 1) at += 9;                                       // collection details
    let ruleSet: string | null = null;
    if (data[at++] === 1) { at += 1; if (data[at++] === 1) { if (at + 32 > data.length) return null; ruleSet = base58(data.subarray(at, at + 32)); } }
    if (at > data.length) return null;
    return { mint, standard, collection, ruleSet };
  } catch { return null; }
}
/** A card's token record: 0 = free to move; anything else (locked, listed), or a delegate, is not. Null: not one. */
export function readTokenRecord(data: Uint8Array): { state: number; delegated: boolean } | null {
  if (data.length < 5 || data[0] !== 11) return null;
  let at = 3;
  if (data[at++] === 1) at += 8;                                         // rule set revision
  if (at >= data.length) return null;
  return { state: data[2], delegated: data[at] === 1 };
}
