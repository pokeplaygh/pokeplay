// Collector Crypt cards paid into the game's referee wallet with ONE signature (2026-12-18).
//
// Card trades and card wagers used to be one transaction that BOTH trainers signed. A wallet may
// change a transaction before it signs (Phantom adds its own guard instructions and says a
// transaction with several signers must be signed by it first), so two wallets could end up signing
// two different transactions and nothing would ever go through. Now each trainer signs alone: a
// transaction that moves only THEIR cards to the referee wallet. The game then passes the cards on
// (to the other trainer, or the wager's winner) or gives them back, with the referee's signature
// only (server cardescrow.ts).
//
// This file: the two transactions byte for byte, and the check the browser runs before the wallet is
// asked (and the server runs again on what the wallet signed). No Solana library.
import type { WireTx } from "./ccguard";
import { addressBytes, CORE_PROGRAM, CC_COLLECTION } from "./cardswap";
import { buildRawTx, cardMoveIx, type RawIx } from "./cardstake";
import { pnftMoveIx, pnftCloseIx, readPnftMove, TM_PROGRAM, type PnftAccounts } from "./cardpnft";
import { computeLimitIx, computePriceIx, memoIx, readU64, MEMO_PROGRAM, PLAY_CU_PRICE } from "./playtoken";

const SYSTEM = "11111111111111111111111111111111";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const LIGHTHOUSE = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
/** Cards in one deposit, at most (a trade side holds 4, a wager stake 3). */
export const CARD_DEPOSIT_MAX = 4;
/** Compute a card transaction may ask for, at most. */
export const CARD_CU_LIMIT = 400_000;
export const cardDepositMemo = (purpose: string, id: string) => `PokePlay cards ${purpose} ${id}`;
export const cardPayoutMemo = (id: string) => `PokePlay cards out ${id}`;

function cardsOk(cards: string[]): void {
  if (!cards.length || cards.length > CARD_DEPOSIT_MAX * 2) throw new Error("bad number of cards");
  if (new Set(cards).size !== cards.length) throw new Error("a card is listed twice");
  for (const c of cards) if (!addressBytes(c)) throw new Error("bad card");
}

/** `old`: the cards that are Collector Crypt's older kind (cardpnft.ts), with the accounts their move names. */
export type OldCards = Record<string, PnftAccounts>;
const moveIx = (card: string, from: string, to: string, old?: OldCards): RawIx => (old?.[card] ? pnftMoveIx(card, from, to, old[card]) : cardMoveIx(card, from, from, to));

/** The DEPOSIT: `wallet` (the only signer, and the fee payer) moves its `cards` to the referee. */
export function buildCardDeposit(wallet: string, referee: string, blockhash: string, cards: string[], memo: string, old?: OldCards): Uint8Array {
  cardsOk(cards);
  if (cards.length > CARD_DEPOSIT_MAX) throw new Error("too many cards");
  if (!addressBytes(referee) || !addressBytes(wallet) || wallet === referee) throw new Error("bad wallets");
  return buildRawTx(wallet, blockhash, [computeLimitIx(CARD_CU_LIMIT), computePriceIx(PLAY_CU_PRICE), ...cards.map((c) => moveIx(c, wallet, referee, old)), memoIx(memo)]);
}

/** The PAYOUT: the referee (the only signer, and the fee payer) hands each card to its new owner. */
export function buildCardPayout(referee: string, blockhash: string, moves: { card: string; to: string }[], memo: string, old?: OldCards): Uint8Array {
  cardsOk(moves.map((m) => m.card));
  for (const m of moves) if (!addressBytes(m.to) || m.to === referee) throw new Error("bad wallets");
  const ixs: RawIx[] = [computeLimitIx(CARD_CU_LIMIT), computePriceIx(PLAY_CU_PRICE), 
    // (an older card: the referee's emptied token account is closed in the same transaction, so the rent it paid for the receiver's comes back)
    ...moves.flatMap((m) => (old?.[m.card] ? [moveIx(m.card, referee, m.to, old), pnftCloseIx(old[m.card], referee)] : [moveIx(m.card, referee, m.to, old)])), memoIx(memo)];
  return buildRawTx(referee, blockhash, ixs);
}

/** Why the DEPOSIT must not be signed (or, on the server, accepted), or null when all it does is
 *  move exactly `cards` from `wallet` to `referee`. `signedByWallet`: the wallet has signed it, so
 *  its own guard instructions and fee settings are allowed; nothing else is.
 *  `old` (the server passes it): the accounts of each older card's move as the game built it. The
 *  card must land in exactly that token account, the one a payout looks in and pays out of. Solana
 *  lets anyone open a SECOND token account in the referee's name, and a card sent there counted as
 *  paid in but could not be paid out again (audit 2027-01-01). */
export function checkCardDeposit(tx: WireTx, wallet: string, referee: string, cards: string[], memo: string, signedByWallet = false, old?: OldCards): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== wallet) return "it isn't signed by your wallet alone";
  if (!addressBytes(referee) || referee === wallet) return "it doesn't go to the game's wallet";
  if (!cards.length || cards.length > CARD_DEPOSIT_MAX || new Set(cards).size !== cards.length) return "it doesn't move the cards you agreed on";
  const seen = new Set<string>();
  let memos = 0;
  for (const ix of tx.instructions) {
    const prog = tx.keys[ix.program];
    if (prog === COMPUTE) {
      if (signedByWallet) continue;
      const limit = ix.data.length === 5 && ix.data[0] === 2 ? (ix.data[1] | (ix.data[2] << 8) | (ix.data[3] << 16) | (ix.data[4] << 24)) >>> 0 : -1;
      const price = ix.data.length === 9 && ix.data[0] === 3 ? readU64(ix.data, 1) : -1n;
      if (!(limit >= 0 && limit <= CARD_CU_LIMIT) && !(price >= 0n && price <= PLAY_CU_PRICE)) return "its network fee is higher than it should be";
    } else if (prog === LIGHTHOUSE && signedByWallet) {
      continue;
    } else if (prog === MEMO_PROGRAM) {
      if (ix.accounts.length || new TextDecoder().decode(ix.data) !== memo) return "its note isn't this one's";
      memos++;
    } else if (prog === CORE_PROGRAM) {
      if (ix.accounts.length !== 7 || ix.data.length !== 2 || ix.data[0] !== 14 || ix.data[1] !== 0) return "it does more than move cards";
      const [asset, coll, payer, authority, to, sys, log] = ix.accounts.map((i) => tx.keys[i]);
      if (coll !== CC_COLLECTION || sys !== SYSTEM || log !== CORE_PROGRAM || payer !== wallet || authority !== wallet) return "it does more than move cards";
      if (to !== referee) return "a card goes somewhere it should not";
      if (!cards.includes(asset) || seen.has(asset)) return "it moves a card you did not put up";
      seen.add(asset);
    } else if (prog === TM_PROGRAM) { // one of Collector Crypt's older cards (cardpnft.ts)
      const m = readPnftMove(tx, ix);
      if (!m || m.from !== wallet || m.authority !== wallet || m.payer !== wallet) return "it does more than move cards";
      if (m.to !== referee) return "a card goes somewhere it should not";
      if (!cards.includes(m.mint) || seen.has(m.mint)) return "it moves a card you did not put up";
      if (old && (!old[m.mint] || m.destToken !== old[m.mint].destToken)) return "a card goes into an account it can't be paid out of";
      seen.add(m.mint);
    } else return "it calls a program a card deposit doesn't need";
  }
  if (seen.size !== cards.length) return "it doesn't move the cards you agreed on";
  if (memos !== 1) return "it has no note";
  return null;
}
