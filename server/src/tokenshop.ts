// Token shops, server side (Stage 3f): Tower Prizes, the Elite Shop, the Prize Corner, the PP Shop
// and the rest. The server reads the price from shops.json, checks the balance on the stored save,
// charges it, rolls any shiny and builds any Pokémon, so a client can't set a price or a shiny.
// Pure: it returns the save patch and the caller persists it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CURRENCY_ITEM, isLegendary, X2_MULT } from "@pn/shared";
import { getX2 } from "./worldstate.js";
import { addMonToParty } from "./box.js";
import { dexSpecies, itemDef } from "./gamedata.js";
import { projectInventory, takeItems } from "./inventory.js";
import { syncNatureOf } from "./sync.js";
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { extremelyRare } from "./boxes.js";
import { shopOverride } from "./eventcfg.js";

interface ShopItem { name: string; cost: number; type: string; }
interface Shop { id: string; currency: string; items: ShopItem[]; }

const shopsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json");
let SHOPS: Record<string, Shop> | null = null;
function shopNamed(id: string): Shop | undefined {
  if (!SHOPS) {
    SHOPS = {};
    try { for (const s of JSON.parse(fs.readFileSync(shopsPath, "utf8")) as Shop[]) SHOPS[s.id] = s; }
    catch (e: any) { console.warn("[tokenshop] could not load shops.json:", e?.message); }
  }
  if (!Object.prototype.hasOwnProperty.call(SHOPS, id)) return undefined;
  // An event shop the admins edited (Dev Panel → Event Editor) sells their list instead.
  const edited = shopOverride(id);
  return edited ? { ...SHOPS[id], items: edited } : SHOPS[id];
}

// Twins of the client's values (shopbuy.ts, casino.ts, state.ts, pokedata.ts).
const SHINY_RATE = 1024;
const SHOP_SYNC = 0.26, SHOP_SYNC_LEGENDARY = 0.63; // Synchronize passing its nature to a bought Pokemon
const MOUNT_SHINY_CHANCE = 1 / 20;
const PRIZE_MON_LEVEL = 15;
/** The Witch's Pokémon: "5% Halloween form". Only where the original drew one. */
const SHOP_FORM: Record<string, { form: string; chance: number }> = { witchShop: { form: "halloween", chance: 0.05 } };
const spriteDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/pokemon/front");
export const hasFormSprite = (species: string, form: string): boolean => fs.existsSync(path.join(spriteDir, `${species}${form}.png`));
const SHOP_LEVELS: Record<string, number> = { casinoPrizeShop: PRIZE_MON_LEVEL };

/** A shop Pokémon's display name → dex key. Twin of the client's speciesKey(). */
export function shopSpeciesKey(name: string): string {
  const l = name.toLowerCase();
  if (dexSpecies(l)) return l;
  const stripped = l.replace(/[^a-z]/g, "");
  if (dexSpecies(stripped)) return stripped;
  return l.split(/[-\s]/)[0];
}

/** What a bought item is delivered as. A mount has a 1/20 chance of its Shiny variant, when one
 *  exists, doubled during an x2 Shiny event (shared x2.ts). Everything else is delivered as itself.
 *  Used by every shop. */
export function mountDelivery(name: string, rnd: () => number = Math.random, x2 = getX2().shiny): { item: string; mountShiny: boolean } {
  const def = itemDef(name);
  const shinyName = `Shiny ${name}`;
  const canShine = !!def && (def.type === "Mount" || def.type === "SurfMount") && !name.startsWith("Shiny ") && !!itemDef(shinyName);
  const mountShiny = canShine && rnd() < MOUNT_SHINY_CHANCE * (x2 ? X2_MULT : 1);
  return { item: mountShiny ? shinyName : name, mountShiny };
}

export interface TokenBuyContext { gm: boolean; catcher?: string; rnd?: () => number; }
export interface TokenBuyDone {
  patch: Record<string, unknown>;
  coin: string | null;     // the bag item spent; null when the currency is the PP balance
  cost: number;
  balance: number;         // what's left of that currency
  item?: string;           // the item delivered (a mount's Shiny name when it rolled)
  qty?: number;            // how many were bought (items only; a Pokémon is always one)
  gave?: Record<string, number>; // every item delivered, by name
  mountShiny?: boolean;
  mon?: SrvMon;            // the Pokémon delivered
  shiny?: boolean;
  legendary?: boolean;
  rare?: boolean;          // an Extremely Rare species (announced)
}

/** The most of one item a single purchase can be for. */
export const TOKEN_BUY_MAX = 99;

/** Validate and apply one purchase against a stored save. `qty` is for items; a Pokémon is always one. */
export function buyFromTokenShop(blob: unknown, shopId: string, itemName: string, ctx: TokenBuyContext, qty = 1): TokenBuyDone | { error: string } {
  const shop = shopNamed(String(shopId));
  const usesPP = shop?.currency === "pp";
  const coin = shop ? CURRENCY_ITEM[shop.currency] : undefined;
  if (!shop || (!usesPP && !coin)) return { error: "This shop is closed." };
  const entry = shop.items.find((i) => i.name === itemName);
  if (!entry) return { error: "That isn't sold here." };

  const rnd = ctx.rnd ?? Math.random;
  const inv = structuredClone(projectInventory(blob));
  const have = usesPP ? Math.max(0, Number((blob as any)?.pp) || 0) : (inv.bag[coin!] ?? 0);
  const n = entry.type === "pokemon" ? 1 : Math.floor(Number(qty));
  if (!(n >= 1 && n <= TOKEN_BUY_MAX)) return { error: `You can buy between 1 and ${TOKEN_BUY_MAX} at a time.` };
  const cost = entry.cost * n;
  if (!(cost >= 0) || have < cost) return { error: `Not enough ${usesPP ? "Philanthropist Point" : coin}s!` };

  const out: TokenBuyDone = { patch: {}, coin: usesPP ? null : coin!, cost, balance: have - cost };
  if (!usesPP) takeItems(inv.bag, coin!, cost);

  if (entry.type === "pokemon") {
    const key = shopSpeciesKey(entry.name);
    const legendary = isLegendary(key);
    const lead = inv.party[0];
    let odds = 1 / SHINY_RATE;
    if (lead && lead.hp > 0 && (lead.heldItem === "Shiny Charm" || lead.heldItem === "Shiny Egg")) odds *= 1.25;
    if (ctx.gm) odds *= 1.2;
    const shiny = rnd() < odds;
    // Synchronize: a living lead with it can pass its nature on. The original's rates: 26% for
    // "rolls (shops, Pokemon Box and fossils)", and "Legendaries from the shop ... 63%".
    const syncFrom = syncNatureOf(inv.party as any); // the lead, or a Synchronize Stone holder
    const nature = syncFrom && rnd() < (legendary ? SHOP_SYNC_LEGENDARY : SHOP_SYNC) ? syncFrom : undefined;
    const mon = buildCaughtMon(key, SHOP_LEVELS[shop.id] ?? (legendary ? 40 : 5), shiny, ctx.catcher ?? "", undefined, { nature });
    if (!mon) return { error: "That Pokémon can't be delivered." };
    const costume = SHOP_FORM[shop.id];
    if (costume && rnd() < costume.chance && hasFormSprite(key, costume.form)) mon.form = costume.form;
    addMonToParty(inv.party, inv.storage, mon);
    out.mon = mon; out.shiny = shiny; out.legendary = legendary; out.rare = !legendary && extremelyRare(key);
    out.patch.party = inv.party; out.patch.storage = inv.storage;
  } else {
    // Each one rolls on its own, so a stack of mounts can hold a Shiny or two.
    const gave: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const got = mountDelivery(entry.name, rnd);
      gave[got.item] = (gave[got.item] ?? 0) + 1;
      out.mountShiny ||= got.mountShiny;
      if (i === 0 || got.mountShiny) out.item = got.item;
    }
    out.mountShiny = !!out.mountShiny;
    for (const [name, c] of Object.entries(gave)) inv.bag[name] = (inv.bag[name] ?? 0) + c;
    out.qty = n; out.gave = gave;
  }
  if (usesPP) out.patch.pp = out.balance;
  out.patch.bag = inv.bag;
  return out;
}
