// Server-authoritative crafting — STAGE 3d.
//
// Mirrors the client's ui.ts craftMatch + doCraft: a recipe is identified by the
// EXACT set of distinct ingredient names placed in the 3×3 grid; among matches,
// prefer one the player can afford, then the fewest total ingredients. Crafting
// then validates the bag has every ingredient, consumes them, and adds the product.
// Moving authority here stops a tampered client from crafting without the materials
// (or fabricating the output item). ADDITIVE: pure mutation of a bag map, unit-
// tested now; intent wiring lands at the flip (the bag becomes server-owned).
import { recipes, isUntradeable, type Recipe } from "./gamedata.js";

const totalQty = (r: Recipe) => r.requiredIngredients.reduce((s, g) => s + g.quantity, 0);
const canAfford = (r: Recipe, bag: Record<string, number>) =>
  r.requiredIngredients.every((g) => (bag[g.itemName] ?? 0) >= g.quantity);

/** Identify the recipe a set of ingredient names makes (mirrors craftMatch): the
 *  recipe whose required-ingredient NAME SET matches exactly; ties broken by
 *  affordability first, then fewest total ingredients. `bag` only influences the
 *  affordability tie-break — null/empty still returns the cheapest match. */
export function matchRecipe(ingredientNames: string[], bag: Record<string, number> = {}): Recipe | null {
  const set = [...new Set(ingredientNames.filter(Boolean))];
  if (!set.length) return null;
  const cands = recipes().filter((r) => {
    const need = r.requiredIngredients.map((g) => g.itemName);
    return need.length === set.length && need.every((n) => set.includes(n));
  });
  if (!cands.length) return null;
  const afford = cands.filter((r) => canAfford(r, bag));
  return (afford.length ? afford : cands).sort((a, b) => totalQty(a) - totalQty(b))[0];
}

export interface CraftResult {
  ok: boolean;
  message: string;
  crafted?: string;
  quantity?: number;
  untradeable?: boolean; // client shows a confirm before crafting an untradeable item
}

/** Validate + apply a craft from the grid's ingredient names. The bag must contain
 *  every ingredient; they're consumed and the product is added. Mutates `bag` in
 *  place. Mirrors doCraft (minus the UI confirm — surfaced via `untradeable`). */
export function craft(bag: Record<string, number>, ingredientNames: string[]): CraftResult {
  const r = matchRecipe(ingredientNames, bag);
  if (!r) return { ok: false, message: "Place matching ingredients in the Materials grid." };
  if (!canAfford(r, bag)) return { ok: false, message: "You don't have enough materials." };
  for (const g of r.requiredIngredients) {
    bag[g.itemName] -= g.quantity;
    if (bag[g.itemName] <= 0) delete bag[g.itemName];
  }
  bag[r.craftedItem] = (bag[r.craftedItem] ?? 0) + r.quantity;
  return {
    ok: true,
    crafted: r.craftedItem,
    quantity: r.quantity,
    untradeable: isUntradeable(r.craftedItem),
    message: `Crafted ${r.craftedItem}${r.quantity > 1 ? ` ×${r.quantity}` : ""}!`,
  };
}
