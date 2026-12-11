// Shops — faithfully restored from the original game's Resources/data/shops.json.
// Each shop has an id, a currency, and a list of items {name, cost, type, category?, quantity?}.
// WIRED: the pokedollar (₽) marts, the Credit Shop, and every token shop whose currency has a
// faucet — which is now most of them:
//   · Prize Corner        — Casino Tokens, from the slots
//   · Elite Shop          — Elite Tokens, from [E] ELITE wild Pokémon (1/50, defeat OR catch)
//   · Shiny Merchant      — Shiny Orbs, from a shiny wild Pokémon (defeat OR catch)
//   · PP Exchanger        — Philanthropist Points, from donating to an Altar
//   · Prize Exchanger     — Tower Tokens, from Battle Tower wins
//   · The Witch's Exchange — Brains, a flat drop from any wild on the Halloween maps (wilddrops.ts)
//   · Santa's Christmas Shop — Christmas Coins, from rare wilds on the Christmas maps (see eventtrade.ts)
// STILL UNREACHABLE (loaded, but nothing grants their currency): clanWarsShop and pvpPrizeShop —
// the systems that would pay out (clan wars, PvP) don't exist yet.

export interface ShopItem {
  name: string;
  description?: string;
  cost: number;
  type: string;      // "item" (bag item) or "pokemon" (grants a Pokémon)
  category?: string; // creditShop only: default | deco | mount | voucher
  quantity?: number; // units granted per purchase (defaults to 1)
  season?: string;   // SEASONAL STOCK: only on sale while this event runs (e.g. the Lucky Egg was
                     // "Credit Shop only on Easter events" in the original). Hidden from the shelf
                     // out of season, and the SERVER refuses the purchase too (playbuy.ts).
}
export interface Shop {
  id: string;
  currency: string;  // pokedollar | credit | pp | elitetoken | towertoken | clanwartoken | casinotoken | pvptoken | shinyorb
  items: ShopItem[];
}

let SHOPS: Record<string, Shop> = {};

export async function loadShops(): Promise<void> {
  const data: Shop[] = await fetch("/data/shops.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => []);
  SHOPS = {};
  for (const s of data) SHOPS[s.id] = s;
}

export function getShop(id: string): Shop | undefined { return SHOPS[id]; }

export { CURRENCY_ITEM } from "@pn/shared";

/** Which ₽ shop a map's shopkeeper opens. The original resolved this server-side; we map
 *  by map name — Vermilion's mart + the Celadon Dept. Store floors have their own stock,
 *  everything else is the standard Poké Mart. */
export function martShopId(mapName: string): string {
  const n = mapName || "";
  if (/^Vermilion City Pokemart/i.test(n)) return "vermilionPokemart";
  const cel = n.match(/Celadon Department Store F([2-4])/i);
  if (cel) return `celadonF${cel[1]}`;
  return "pokemart";
}
