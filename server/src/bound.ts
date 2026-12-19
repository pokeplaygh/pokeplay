// Untradeable copies of ordinary items ("bound"). An event gym leader's drop (eventcfg.ts) can be any
// item in the game, and it must not be traded or sold — but the item itself has to keep working
// everywhere (a Leftovers still heals, a costume still dresses). The game's own "(untradeable)"
// items are separate entries that only exist for 37 items, so instead the save keeps a count per
// item name: `bound: { "Rare Candy": 2 }` means two of the trainer's Rare Candies can't change
// hands. Trades and the market only move the copies over that count.
//
// Which copy gets used up is not tracked: the bound count only ever shrinks to what is still owned,
// so using items spends the tradeable ones last (the safe way round).
import type { Inventory } from "./inventory.js";

export type Bound = Record<string, number>;

/** The bound counts on a save, cleaned (whole numbers above 0 only). */
export function boundOf(v: unknown): Bound {
  const out: Bound = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const q = Math.floor(Number(n));
    if (k && q > 0 && Object.prototype.hasOwnProperty.call(v, k)) out[k] = q;
  }
  return out;
}

const heldOf = (m: unknown): string => String((m as { heldItem?: unknown } | null)?.heldItem ?? "");

/** How many of an item the trainer owns: in the bag plus held by their Pokémon. */
export function ownedOf(inv: Inventory, name: string): number {
  let n = Math.max(0, Math.floor(Number(inv.bag[name]) || 0));
  for (const m of [...inv.party, ...inv.storage]) if (heldOf(m) === name) n++;
  return n;
}

/** How many of an item may change hands. */
export function freeOf(inv: Inventory, name: string): number {
  const owned = ownedOf(inv, name);
  return Math.max(0, owned - Math.min(owned, boundOf(inv.bound)[name] ?? 0));
}

/** Moving these items (from the bag) and these Pokémon (with what they hold) would take bound
 *  copies away: the reason, or null when it's fine. */
export function boundProblem(inv: Inventory, items: Record<string, number>, heldNames: string[]): string | null {
  const bound = boundOf(inv.bound);
  if (!Object.keys(bound).length) return null;
  const want: Record<string, number> = {};
  for (const [name, q] of Object.entries(items)) want[name] = (want[name] ?? 0) + Math.max(0, Math.floor(q) || 0);
  for (const h of heldNames) if (h) want[h] = (want[h] ?? 0) + 1;
  for (const [name, q] of Object.entries(want)) {
    if (!bound[name] || q <= 0) continue;
    const free = freeOf(inv, name);
    if (q > free) return free > 0 ? `Only ${free} of your ${name} can be traded: the rest are untradeable.` : `Your ${name} ${ownedOf(inv, name) > 1 ? "are" : "is"} untradeable.`;
  }
  return null;
}

/** Add `qty` bound copies of `name` (the items themselves go in the bag separately). */
export function bindItems(bound: unknown, name: string, qty: number): Bound {
  const b = boundOf(bound);
  if (qty > 0) b[name] = (b[name] ?? 0) + Math.floor(qty);
  return b;
}
