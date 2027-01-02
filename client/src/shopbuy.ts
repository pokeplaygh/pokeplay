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
  qty?: number;          // how many were bought
  gave?: Record<string, number>; // every item delivered, by name
  mountShiny?: boolean;
  mon?: OwnedPokemon;    // the Pokémon delivered
  shiny?: boolean;
  legendary?: boolean;
  rare?: boolean;        // an Extremely Rare species: announced to everyone
}
let netTokenBuy: ((shopId: string, item: string, qty: number) => Promise<TokenBuyResult>) | null = null;
export function setNetTokenBuy(fn: (shopId: string, item: string, qty: number) => Promise<TokenBuyResult>) { netTokenBuy = fn; }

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
export async function buyFromTokenShop(shopId: string, item: ShopItem, from: string, qty = 1): Promise<string | null> {
  if (!netTokenBuy) return "This shop is closed.";
  saveNow(); // the server checks the balance on the stored save, so make sure it's current
  const r = await netTokenBuy(shopId, item.name, qty);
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
    if (r.shiny || r.legendary || r.rare) notifyGrant({ species: dispName, from, shiny: !!r.shiny, legendary: !!r.legendary });
  } else if (r.item) {
    const gave = r.gave ?? { [r.item]: 1 };
    let n = 0;
    for (const [name, c] of Object.entries(gave)) { player.bag[name] = (player.bag[name] ?? 0) + c; n += c; }
    if (r.mountShiny) notifyGrant({ species: item.name, from, shiny: true, legendary: false });
    const what = n > 1 ? `${n}× ${item.name}` : item.name;
    addSystemLine([{ t: r.mountShiny ? (n > 1 ? `Lucky! You got ${what} and one rolled SHINY!` : `Lucky! Your ${item.name} rolled SHINY! You got ${r.item}!`) : `Got ${what}!`, c: "gold" }], "system");
  }
  saveNow();
  return null;
}
