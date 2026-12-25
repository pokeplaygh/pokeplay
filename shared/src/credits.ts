// Credits: the ORIGINAL's premium currency, as a balance again.
//
// The original sold Credits for money and priced its Credit Shop in them; prizes (tournaments,
// Clan Wars) paid Credits too. Our PokePlay Shop had been charging each item straight to the
// wallet instead, which left the prize "100 Credit Voucher" with nothing to turn into.
//
// The owner's answers (2026-12-06):
//   · keep the old credit system: a Credits balance, the shop priced in Credits;
//   · 100 Credits = $1 (so a $5 item costs 500 Credits);
//   · Credits are to be bought with $PLAY only, at the token's live market price, once it has
//     launched. Until the mint is set (Dev Panel → 🪙 $PLAY, server playtoken.ts) they are bought with SOL, as shop items
//     were before;
//   · a 100 Credit Voucher is used from the bag for 100 Credits.
// Claude's: the pack sizes.
import { TOUR_CREDIT_VOUCHER } from "./tournament";

export const CREDITS_PER_USD = 100;
/** What a shop item with this USD price costs in Credits. */
export const creditCost = (usd: number): number => Math.round(usd * CREDITS_PER_USD);
/** The packs Credits are sold in. */
export const CREDIT_PACKS = [100, 500, 1000, 2500, 5000];
export const CREDIT_VOUCHER = TOUR_CREDIT_VOUCHER;
export const VOUCHER_CREDITS = 100;
/** Every Credit Voucher and what it is worth. The 100 is ours (a prize); the other five are the
 *  original's, sold in the shop for the same number of Credits: a way to hand Credits to someone
 *  else, since a voucher can be traded and a balance cannot. */
export const CREDIT_VOUCHERS: Record<string, number> = {
  [CREDIT_VOUCHER]: VOUCHER_CREDITS, "500 Credit Voucher": 500, "1000 Credit Voucher": 1000,
  "2000 Credit Voucher": 2000, "5000 Credit Voucher": 5000, "10000 Credit Voucher": 10000,
};
export const voucherCredits = (item: string): number => (Object.prototype.hasOwnProperty.call(CREDIT_VOUCHERS, item) ? CREDIT_VOUCHERS[item] : 0);
