// Item registry — the original game's real item database (1631 items) + crafting
// recipes, loaded from /data. Drives the inventory, crafting, the admin item
// shop, and use-on-click behavior.
//
// Each EXACT name is its own item: "Poke Ball" and "Poke Ball (untradeable)" are
// distinct entries and must never be merged.

export interface ItemDef {
  id: number;
  name: string;
  type: string; // ItemType: Ball, UseOnTeam, Usable, Rod, Map, Dex, Mount, SurfMount, Dye, Currency, MegaStone, Decorative, None, Ticket, Gift, GiftMultiple, EventGiftUse, LocalUse, UseMultiple
  tradable?: boolean;
  battle?: boolean;
  consumable?: boolean;
  held?: boolean;
  slot?: string; // decorative equip slot
  dyable?: boolean;
  hm?: boolean;
  tm?: boolean;
  hidePlayer?: boolean;
  animated?: boolean;
  frameCount?: number;
  spriteOverride?: string;
}

export interface Recipe {
  craftedItem: string;
  quantity: number;
  requiredIngredients: { itemName: string; quantity: number }[];
}

// The box tables live in @pn/shared: the server opens the boxes (server/src/boxes.ts).
export { GRANT_BOXES, ITEM_BOXES, CREDIT_STORE_COSMETICS } from "@pn/shared";

/** Days a "N Day/Week/Month/Year GM Ticket" grants (null if it isn't a GM ticket). */
export function gmTicketDays(name: string): number | null {
  const m = /^(\d+)\s*(day|week|month|year)s?\s+GM Ticket/i.exec(name.replace(/\s*\(untradeable\)$/i, "").trim());
  if (!m) return null;
  const n = +m[1], unit = m[2].toLowerCase();
  return n * (unit === "year" ? 365 : unit === "month" ? 30 : unit === "week" ? 7 : 1);
}

let DEFS: ItemDef[] = [];
let RECIPES: Recipe[] = [];
const byName = new Map<string, ItemDef>();
let icons = new Set<string>();
let heldInfo: Record<string, string> = {}; // held-item name → what it does (hover tooltip text)

export async function loadItems() {
  const [defs, recs, ico, held] = await Promise.all([
    fetch("/data/items.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("/data/recipes.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("/data/item-icons.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("/data/held-item-info.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
  ]);
  DEFS = defs;
  RECIPES = recs;
  icons = new Set(ico);
  heldInfo = held || {};
  byName.clear();
  for (const d of DEFS) byName.set(d.name, d);
}

/** Hover-tooltip text describing what a HELD item does (undefined for non-held items). */
export function heldItemTip(name: string): string | undefined {
  return byName.get(name)?.held ? (heldInfo[name] || "A held item. Give it to a Pokemon (from its summary screen) to use its effect in battle.") : undefined;
}

export function itemDef(name: string): ItemDef | undefined {
  return byName.get(name);
}
export function allItems(): ItemDef[] {
  return DEFS;
}
export function recipes(): Recipe[] {
  return RECIPES;
}

/** Untradeable = the data flag isn't explicitly true (covers items with no flag
 *  and the "(untradeable)" variants). */
export function isUntradeable(name: string): boolean {
  const d = byName.get(name);
  return d ? d.tradable !== true : /\(untradeable\)/i.test(name);
}

/** Icon for an item: a real PNG when we have art, else a short text chip.
 *  Rules (per the original): untradeable variants reuse the base icon; all TMs
 *  share one chip, all HMs share one, GM tickets share one. */
export function iconInfo(name: string): { src?: string; chip?: string } {
  if (icons.has(name)) return { src: `/items/${encodeURIComponent(name)}.png` };
  const base = name.replace(/\s*\(untradeable\)$/i, "");
  if (base !== name && icons.has(base)) return { src: `/items/${encodeURIComponent(base)}.png` };
  // The item data names another item's art ("Items/Christmas Present" for every year's present).
  const over = byName.get(name)?.spriteOverride?.replace(/^Items\//, "");
  if (over && icons.has(over)) return { src: `/items/${encodeURIComponent(over)}.png` };
  // All TM/HM machines share the one capsule icon (items/tmhm.png).
  if (/^TM\b/.test(name) || byName.get(name)?.tm) return { src: `/items/tmhm.png` };
  if (/^HM\b/.test(name) || byName.get(name)?.hm) return { src: `/items/tmhm.png` };
  // GM (Gold Membership) tickets all share one icon; the duration is in the name.
  if (/GM Ticket/i.test(name)) return { src: `/items/${encodeURIComponent("GM Ticket")}.png` };
  // All credit vouchers (500/1000/… Credit Voucher) share one icon too.
  if (/Credit Voucher/i.test(name)) return { src: `/items/${encodeURIComponent("Credit Voucher")}.png` };
  return { chip: "?" };
}

/** HTML for an item's icon, wrapped in a fixed slot so the image renders at its
 *  ORIGINAL pixel size (centered, never upscaled) — like the original game. */
export function iconHtml(name: string, cls = "pn-itemicon"): string {
  const i = iconInfo(name);
  const inner = i.src
    // A failed icon is fetched ONCE more past the browser cache before it becomes "?": item art is
    // cached for a week, so a copy that once came back broken would otherwise stick (Mewtwonite X/Y).
    ? `<img class="${cls} pn-iconimg" src="${i.src}" onerror="if(!this.dataset.retry){this.dataset.retry='1';this.src=this.src.split('?')[0]+'?r='+Date.now();}else{this.replaceWith(Object.assign(document.createElement('span'),{className:'pn-itemchip',textContent:'?'}))}"/>`
    : `<span class="${cls} pn-itemchip" data-chip="${i.chip}">${i.chip}</span>`;
  return `<span class="pn-isl">${inner}</span>`;
}
