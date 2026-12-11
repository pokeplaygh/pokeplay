// Server-authoritative marketplace — STAGE 3e.
//
// Listing ESCROWS the good: it's removed from the seller the moment it's listed and
// held by the listing, so it can't be used, traded, or double-sold while up. A buy
// validates funds, moves credits (buyer pays full price; seller nets price·(1−fee),
// the fee burned), and delivers the escrowed good to the BUYER's Item Box. A cancel
// returns the escrowed good to the SELLER's Item Box. Money itself stays server-owned
// — the engine returns the deltas for the caller to apply via the money intent/save,
// so an OFFLINE seller is still paid (like the hotel marketplace). No good is ever
// cloned, so nothing can be duplicated. ADDITIVE: in-memory engine, unit-tested;
// listing persistence + network wiring land at/after the flip.
import type { SrvMon } from "./progression.js";
import { sellerProceeds, MARKET_FEE } from "./economy.js";
import {
  type Inventory, takeItems, deliverItemToBox, hasItems,
  ownsPokemon, takePokemon, deliverPokemonToBox,
} from "./inventory.js";

const MAX_PRICE = 999_999_999;

export interface Listing {
  id: number;
  seller: string;
  price: number;
  kind: "item" | "pokemon";
  item?: { name: string; qty: number }; // escrowed stacked item
  mon?: SrvMon;                          // escrowed Pokémon (the actual object)
  label: string;                         // display ("3× Ultra Ball", "Lv40 Gyarados")
}

export interface ListResult { ok: boolean; message: string; listing?: Listing }
export interface BuyResult {
  ok: boolean; message: string;
  buyerSpent?: number;   // credits to deduct from the buyer
  sellerId?: string;     // who to pay
  sellerEarned?: number; // credits to credit the seller (after fee)
  fee?: number;          // credits burned
}
const fail = (message: string): ListResult & BuyResult => ({ ok: false, message });
const validPrice = (p: number) => Number.isInteger(p) && p >= 1 && p <= MAX_PRICE;

export class Market {
  private listings = new Map<number, Listing>();
  private nextId = 1;

  /** Browse the open listings (newest first). */
  open(): Listing[] { return [...this.listings.values()].reverse(); }
  get(id: number): Listing | undefined { return this.listings.get(id); }

  /** List a stacked item for sale (escrowed out of the seller's bag). */
  listItem(seller: string, inv: Inventory, name: string, qty: number, price: number): ListResult {
    if (!Number.isInteger(qty) || qty <= 0) return fail("Bad quantity.");
    if (!validPrice(price)) return fail("Bad price.");
    if (!hasItems(inv.bag, name, qty)) return fail(`You don't have ${qty}× ${name}.`);
    takeItems(inv.bag, name, qty); // escrow
    const listing: Listing = { id: this.nextId++, seller, price, kind: "item", item: { name, qty }, label: `${qty}× ${name}` };
    this.listings.set(listing.id, listing);
    return { ok: true, message: `Listed ${listing.label} for ${price}.`, listing };
  }

  /** List a Pokémon for sale (escrowed out of the seller's party/box). */
  listPokemon(seller: string, inv: Inventory, mon: SrvMon, price: number): ListResult {
    if (!validPrice(price)) return fail("Bad price.");
    if (!ownsPokemon(inv, mon)) return fail("You don't own that Pokémon.");
    takePokemon(inv, mon); // escrow
    const listing: Listing = { id: this.nextId++, seller, price, kind: "pokemon", mon, label: `Lv${mon.level} ${mon.name}` };
    this.listings.set(listing.id, listing);
    return { ok: true, message: `Listed ${listing.label} for ${price}.`, listing };
  }

  /** Cancel your own listing — the escrowed good returns to YOUR Item Box. */
  cancel(listingId: number, seller: string, sellerInv: Inventory): ListResult {
    const l = this.listings.get(listingId);
    if (!l) return fail("That listing no longer exists.");
    if (l.seller !== seller) return fail("That isn't your listing.");
    this.deliver(l, sellerInv);
    this.listings.delete(listingId);
    return { ok: true, message: `${l.label} returned to your Item Box.` };
  }

  /** Buy a listing. Validates funds, computes the credit movement, and delivers the
   *  good to the buyer's Item Box. The caller applies the money deltas (so an offline
   *  seller is still paid). Money is NOT mutated here — only the goods move. */
  buy(buyerId: string, buyerInv: Inventory, buyerMoney: number, listingId: number): BuyResult {
    const l = this.listings.get(listingId);
    if (!l) return fail("That listing no longer exists.");
    if (l.seller === buyerId) return fail("You can't buy your own listing.");
    if (!Number.isFinite(buyerMoney) || buyerMoney < l.price) return fail("You don't have enough credits.");
    this.deliver(l, buyerInv);          // good → buyer's Item Box
    this.listings.delete(listingId);    // sold
    return {
      ok: true,
      message: `Bought ${l.label}! Check your Item Box.`,
      buyerSpent: l.price,
      sellerId: l.seller,
      sellerEarned: sellerProceeds(l.price),
      fee: l.price - sellerProceeds(l.price),
    };
  }

  /** Move an escrowed good out of a listing into an Item Box (no clone). */
  private deliver(l: Listing, to: Inventory): void {
    if (l.kind === "item" && l.item) deliverItemToBox(to.itemBox, l.item.name, l.item.qty);
    else if (l.kind === "pokemon" && l.mon) deliverPokemonToBox(to.itemBox, l.mon);
  }
}

export { MARKET_FEE };
