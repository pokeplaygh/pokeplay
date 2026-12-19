// Shared inventory primitives for the server-authoritative VALUE-TRANSFER features
// (trading + marketplace, STAGE 3e). Every transfer routes through these so the
// security invariants hold in ONE place:
//   • no creation — goods are only ever MOVED between owners (object identity for
//     Pokémon, integer decrement for stacked items), never cloned;
//   • ownership is checked at TRANSFER time, not offer/list time, so a player can't
//     offer an item then spend it before the deal settles;
//   • delivery always lands in the recipient's ITEM BOX (the claim queue), exactly
//     like the client's itemBox — never straight into a live party/bag.
import type { SrvMon } from "./progression.js";

export interface ItemBox {
  items: { name: string; qty: number }[];
  pokemon: SrvMon[];
}

/** The tradeable/sellable surface of an account. (At the flip these are the
 *  server-owned blob fields; the engines take them as params so they stay pure.) */
export interface Inventory {
  bag: Record<string, number>;
  party: SrvMon[];
  storage: SrvMon[];
  itemBox: ItemBox;
  /** How many of each item are untradeable copies (bound.ts). Read-only here: set by updateSave. */
  bound?: Record<string, number>;
}

const asArr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Project a save blob onto an Inventory view — defensive about old/partial shapes
 *  (missing/typo'd fields yield empty pools, never a throw). Pure (no save IO), so
 *  both the authoritative store and the shadow monitor share one projection. */
export function projectInventory(blob: unknown): Inventory {
  const b = (blob && typeof blob === "object" ? blob : {}) as Record<string, unknown>;
  const ib = (b.itemBox && typeof b.itemBox === "object" ? b.itemBox : {}) as Record<string, unknown>;
  return {
    bag: (b.bag && typeof b.bag === "object" ? b.bag : {}) as Record<string, number>,
    party: asArr<SrvMon>(b.party),
    storage: asArr<SrvMon>(b.storage),
    itemBox: { items: asArr<{ name: string; qty: number }>(ib.items), pokemon: asArr<SrvMon>(ib.pokemon) },
    ...(b.bound && typeof b.bound === "object" ? { bound: b.bound as Record<string, number> } : {}),
  };
}

// --- stacked items ---------------------------------------------------------
export const hasItems = (bag: Record<string, number>, name: string, qty: number): boolean =>
  qty > 0 && (bag[name] ?? 0) >= qty;

/** Remove `qty` of an item; returns false (and mutates nothing) if not enough. */
export function takeItems(bag: Record<string, number>, name: string, qty: number): boolean {
  if (!hasItems(bag, name, qty)) return false;
  bag[name] -= qty;
  if (bag[name] <= 0) delete bag[name];
  return true;
}

/** Stack `qty` of an item into an Item Box (the claim queue). */
export function deliverItemToBox(box: ItemBox, name: string, qty: number): void {
  if (qty <= 0) return;
  const row = box.items.find((r) => r.name === name);
  if (row) row.qty += qty;
  else box.items.push({ name, qty });
}

/** Add `qty` of an item to a live bag (mirrors the client's addItem stacking). */
export function addToBag(bag: Record<string, number>, name: string, qty = 1): void {
  if (!name || qty <= 0) return;
  bag[name] = (bag[name] ?? 0) + qty;
}

// --- Pokémon (by object identity) -----------------------------------------
/** Locate a specific Pokémon object across the party + box, or null. Identity, not
 *  value: two Pokémon with identical stats are still distinct objects. */
export function findPokemon(inv: Inventory, mon: SrvMon): { pool: SrvMon[]; index: number } | null {
  let i = inv.party.indexOf(mon);
  if (i >= 0) return { pool: inv.party, index: i };
  i = inv.storage.indexOf(mon);
  if (i >= 0) return { pool: inv.storage, index: i };
  return null;
}
export const ownsPokemon = (inv: Inventory, mon: SrvMon): boolean => findPokemon(inv, mon) !== null;

/** Remove a Pokémon from wherever it lives in `inv`; false if it isn't there. */
export function takePokemon(inv: Inventory, mon: SrvMon): boolean {
  const at = findPokemon(inv, mon);
  if (!at) return false;
  at.pool.splice(at.index, 1);
  return true;
}

/** Deliver a Pokémon into an Item Box (the SAME object — no clone, no dupe). */
export function deliverPokemonToBox(box: ItemBox, mon: SrvMon): void {
  box.pokemon.push(mon);
}
