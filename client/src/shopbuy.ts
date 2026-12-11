// Shared purchase path for every TOKEN shop (Prize Corner, Elite Shop, Shiny Merchant, Tower Prizes,
// the PP Shop, and the token shops still waiting on their systems).
//
// ONE path on purpose. The Prize Corner used to deliver its own purchases, and because it was a
// separate path from the ₽ mart it silently never rolled mount shinies. The SERVER now validates
// the price and balance, rolls the shiny and builds the Pokémon (server/src/tokenshop.ts); this only
// applies its answer. Any new token shop routes through here so it cannot miss a roll again.
import { player, addToParty, saveNow, notifyGrant, type OwnedPokemon } from "./state";
import { species } from "./pokedata";
import { refreshPartyBar } from "./partybar";
import { addSystemLine } from "./chat";

export type ShopItem = { name: string; cost: number; type: string };

/** The server's answer to a token-shop purchase. */
export interface TokenBuyResult {
  error?: string;
  coin?: string | null;  // the bag item spent; null when the currency is the PP balance
  balance?: number;      // what's left of that currency
  item?: string;         // the item delivered (a mount's Shiny name when it rolled)
  mountShiny?: boolean;
  mon?: OwnedPokemon;    // the Pokémon delivered
  shiny?: boolean;
  legendary?: boolean;
}
let netTokenBuy: ((shopId: string, item: string) => Promise<TokenBuyResult>) | null = null;
export function setNetTokenBuy(fn: (shopId: string, item: string) => Promise<TokenBuyResult>) { netTokenBuy = fn; }

/** Resolve a shop Pokémon's display name to its dex species key. */
export function speciesKey(name: string): string {
  const l = name.toLowerCase();
  if (species(l)) return l;
  const stripped = l.replace(/[^a-z]/g, "");
  if (species(stripped)) return stripped;
  return l.split(/[-\s]/)[0];
}

/** Buy one entry from a token shop. A Pokémon joins the party (overflowing to the PC when it's
 *  full), and anything else lands in the bag. A shiny or legendary pull is announced globally.
 *  `from` is the full source phrase, e.g. "the Elite Shop". Returns an error to show, or null. */
export async function buyFromTokenShop(shopId: string, item: ShopItem, from: string): Promise<string | null> {
  if (!netTokenBuy) return "This shop is closed.";
  saveNow(); // the server checks the balance on the stored save, so make sure it's current
  const r = await netTokenBuy(shopId, item.name);
  if (r.error) return r.error;
  const left = r.balance ?? 0;
  if (!r.coin) player.pp = Math.max(0, left);
  else if (left > 0) player.bag[r.coin] = left;
  else delete player.bag[r.coin];
  if (r.mon) {
    const dispName = species(r.mon.species)?.name ?? item.name;
    const toStorage = player.party.length >= 6; // party full -> the purchase overflows to the PC box
    addToParty(r.mon);
    refreshPartyBar();
    addSystemLine([{ t: `${r.shiny ? "Shiny " : ""}${dispName} ${toStorage ? "was sent to your PC (your party is full)!" : "joined your team!"}`, c: "gold" }], "system");
    if (r.shiny || r.legendary) notifyGrant({ species: dispName, from, shiny: !!r.shiny, legendary: !!r.legendary });
  } else if (r.item) {
    player.bag[r.item] = (player.bag[r.item] ?? 0) + 1;
    if (r.mountShiny) notifyGrant({ species: item.name, from, shiny: true, legendary: false });
    addSystemLine([{ t: r.mountShiny ? `Lucky! Your ${item.name} rolled SHINY! You got ${r.item}!` : `Got ${item.name}!`, c: "gold" }], "system");
  }
  saveNow();
  return null;
}
