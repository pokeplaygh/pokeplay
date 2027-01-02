// Server-authoritative player↔player trading — STAGE 3e.
//
// Trading is the #1 dupe/theft vector, so it's server-validated end to end:
//   • two-phase confirm — BOTH sides must confirm; ANY change to either offer
//     resets BOTH confirmations (so you can't swap your offer after the other
//     player commits — the classic trade-window scam);
//   • ownership is re-checked at EXECUTION, not when the item was offered, so a
//     player can't offer a Pokémon/item then deposit/use/sell it before settling;
//   • execution is ATOMIC — both offers are fully validated first, then moved; a
//     half-valid trade transfers nothing;
//   • goods land in the recipient's ITEM BOX (claim queue), never a live party.
// ADDITIVE: a pure engine over two Inventory views, unit-tested; networked sessions
// (offer/confirm messages) wire in at/after the flip when inventories are server-owned.
import type { SrvMon } from "./progression.js";
import {
  type Inventory, hasItems, takeItems, deliverItemToBox,
  ownsPokemon, takePokemon, deliverPokemonToBox,
} from "./inventory.js";

export interface TradeOffer {
  items: Record<string, number>; // itemName -> qty offered
  pokemon: SrvMon[];             // the actual offered Pokémon objects
}
export const emptyOffer = (): TradeOffer => ({ items: {}, pokemon: [] });

export interface TradeResult { ok: boolean; message: string; executed?: boolean }
const fail = (message: string): TradeResult => ({ ok: false, message });

/** Does `inv` still own everything in `offer`? (No mutation.) Catches: not enough
 *  of a stacked item, a Pokémon no longer in party/box, or the same Pokémon listed
 *  twice in one offer (a dupe attempt). */
export function offerIsOwned(inv: Inventory, offer: TradeOffer): boolean {
  for (const [name, qty] of Object.entries(offer.items)) if (!hasItems(inv.bag, name, qty)) return false;
  const seen = new Set<SrvMon>();
  for (const mon of offer.pokemon) {
    if (seen.has(mon)) return false; // same object offered twice
    seen.add(mon);
    if (!ownsPokemon(inv, mon)) return false;
  }
  return true;
}

/** Atomically execute a trade: validate BOTH offers are fully owned, then move each
 *  side's goods into the OTHER side's Item Box. Returns false (mutating nothing) if
 *  either offer is no longer valid. This is the security core both the session and
 *  any future direct call go through. */
export function executeTrade(invA: Inventory, offerA: TradeOffer, invB: Inventory, offerB: TradeOffer): TradeResult {
  if (!offerIsOwned(invA, offerA)) return fail("A Pokémon or item in the offer is no longer available.");
  if (!offerIsOwned(invB, offerB)) return fail("A Pokémon or item in the offer is no longer available.");
  // Both fully validated → moves below cannot fail (single-threaded). A→B then B→A.
  const move = (from: Inventory, to: Inventory, offer: TradeOffer) => {
    for (const [name, qty] of Object.entries(offer.items)) { takeItems(from.bag, name, qty); deliverItemToBox(to.itemBox, name, qty); }
    for (const mon of offer.pokemon) { takePokemon(from, mon); deliverPokemonToBox(to.itemBox, mon); }
  };
  move(invA, invB, offerA);
  move(invB, invA, offerB);
  return { ok: true, message: "Trade complete! Check your Item Box.", executed: true };
}

interface Side { id: string; inv: Inventory; offer: TradeOffer; confirmed: boolean }

/** A live trade between two players. Each mutation resets confirmations; the trade
 *  auto-executes the instant both sides are confirmed. */
export class TradeSession {
  private sides: [Side, Side];
  private finished: "open" | "done" | "cancelled" = "open";

  constructor(idA: string, invA: Inventory, idB: string, invB: Inventory) {
    if (idA === idB) throw new Error("a player can't trade with themselves");
    this.sides = [
      { id: idA, inv: invA, offer: emptyOffer(), confirmed: false },
      { id: idB, inv: invB, offer: emptyOffer(), confirmed: false },
    ];
  }

  get state() { return this.finished; }
  private side(id: string): Side | null { return this.sides.find((s) => s.id === id) ?? null; }
  /** Any offer change voids both confirmations (anti-bait). */
  private touch() { for (const s of this.sides) s.confirmed = false; }

  offerItem(id: string, name: string, qty: number): TradeResult {
    if (this.finished !== "open") return fail("This trade is closed.");
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    if (!Number.isInteger(qty) || qty <= 0) return fail("Bad quantity.");
    const already = s.offer.items[name] ?? 0;
    if (!hasItems(s.inv.bag, name, already + qty)) return fail(`You don't have that many ${name}.`);
    s.offer.items[name] = already + qty; this.touch();
    return { ok: true, message: `Offering ${s.offer.items[name]}× ${name}.` };
  }
  unofferItem(id: string, name: string, qty: number): TradeResult {
    if (this.finished !== "open") return fail("This trade is closed.");
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    const cur = s.offer.items[name] ?? 0;
    const next = Math.max(0, cur - Math.max(0, qty | 0));
    if (next === 0) delete s.offer.items[name]; else s.offer.items[name] = next;
    this.touch();
    return { ok: true, message: `Removed ${name} from the offer.` };
  }
  offerPokemon(id: string, mon: SrvMon): TradeResult {
    if (this.finished !== "open") return fail("This trade is closed.");
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    if (!ownsPokemon(s.inv, mon)) return fail("You don't own that Pokémon.");
    if (s.offer.pokemon.includes(mon)) return fail("That Pokémon is already in the offer.");
    s.offer.pokemon.push(mon); this.touch();
    return { ok: true, message: `Offering ${mon.name}.` };
  }
  unofferPokemon(id: string, mon: SrvMon): TradeResult {
    if (this.finished !== "open") return fail("This trade is closed.");
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    const i = s.offer.pokemon.indexOf(mon);
    if (i >= 0) s.offer.pokemon.splice(i, 1);
    this.touch();
    return { ok: true, message: "Removed from the offer." };
  }

  /** Confirm this side's offer. When both sides are confirmed the trade executes
   *  atomically and the session closes. */
  confirm(id: string): TradeResult {
    if (this.finished !== "open") return fail("This trade is closed.");
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    s.confirmed = true;
    const [x, y] = this.sides;
    if (!x.confirmed || !y.confirmed) return { ok: true, message: "Waiting for the other player to confirm…" };
    const r = executeTrade(x.inv, x.offer, y.inv, y.offer);
    if (r.executed) this.finished = "done";
    else this.touch(); // an offer went stale — void confirms so both re-check
    return r;
  }
  unconfirm(id: string): TradeResult {
    const s = this.side(id); if (!s) return fail("You're not in this trade.");
    s.confirmed = false;
    return { ok: true, message: "Confirmation withdrawn." };
  }
  cancel(id: string): TradeResult {
    if (this.finished === "done") return fail("This trade already completed.");
    if (!this.side(id)) return fail("You're not in this trade.");
    this.finished = "cancelled";
    return { ok: true, message: "Trade cancelled." };
  }
}
