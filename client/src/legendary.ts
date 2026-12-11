// Which legendaries a player can actually meet, and where.
//
// The gates live HERE and nowhere else. Two things read them — the encounter roll in WorldScene,
// which decides whether a legendary appears, and `/pokemon`, which tells the player what lives on
// this map. They must agree: a list that names a Pokémon the roll would refuse to give is a lie,
// and a roll that hands over a Pokémon the list never mentioned is a surprise. One source, both
// answers.
//
// ★ THE RULE: a legendary answers to the Elite Four OF THE REGION IT LIVES IN.
// ★ THE EXCEPTION: the uber legendaries follow the original's own rules instead: 600 caught
// Pokédex entries to get onto their map, and each shows only to its crafted key in the bag.
// Dialga, Palkia, Giratina and Arceus beyond Spear Pillar (shared pillar.ts: the Fragments, the
// Azure Flute), and since 2026-12-07 Mewtwo (Legendary Map), Lugia (Silver Feather), Ho-Oh
// (Rainbow Stone), Kyogre and Groudon (the Team Aqua / Magma Totem), Rayquaza (Delta Orb),
// Zekrom and Reshiram (the Black / White Sphere).
//
// The gate is read off the MAP, not fixed per species, and it has to be: Moltres lives on Mt Ember
// (Kanto) AND Mt Silver Cave (Johto); Genesect in Mossy Cave (Johto) AND Ancient Cave R5 (Hoenn).
// One legendary, two regions, two different Elite Fours — a per-species flag simply cannot say that.
import { player, hasFlag } from "./state";
import { hasKeyItem } from "@pn/shared";
import { LEGENDARY_SPAWNS, ROAMING_LEGENDARIES, dailyRoamMap, type LegendarySpawn, type RoamingLegendary } from "./pokedata";
import { ALTERING_CAVE, ALTERING_LAND_LEGEND, alteringFishLegend, alteringSurfLegend, alteringPassActive } from "./alteringcave";

/** The flag a region's Elite Four sets (elitefour.ts E4_CHAMPION). */
export const E4_FLAG: Record<string, string> = {
  Kanto: "beatKantoE4", Johto: "beatJohtoE4", Hoenn: "beatHoennE4",
  Sinnoh: "beatSinnohE4", Unova: "beatUnovaE4",
};

/** Has this player beaten this region's Elite Four? An unknown region (event maps) is never open. */
export const beatE4Of = (region: string): boolean => {
  const flag = E4_FLAG[region];
  return !!flag && hasFlag(flag);
};

/** Why a legendary is out of reach here — undefined once it is not. */
export const e4GateReason = (region: string) =>
  beatE4Of(region) ? undefined : `Beat the ${region} Elite Four`;

/** Fixed-spawn legendaries on this map whose gate this player has passed. */
export function legendarySpawnsHere(area: string, region: string, method?: "grass" | "surf" | "fish"): LegendarySpawn[] {
  return LEGENDARY_SPAWNS.filter((s) => {
    if (!s.maps.includes(area)) return false;
    // How it is met, when asked: one with a method only that way, the rest on land or surfing.
    if (method && (s.method ? s.method !== method : method === "fish")) return false;
    if (s.needDex && player.caught.size < s.needDex) return false;
    if (s.needHeld && !(player.party[0] && player.party[0].hp > 0 && player.party[0].heldItem === s.needHeld)) return false; // the feather, on a live lead
    if (s.needItem && !hasKeyItem(player.bag, s.needItem)) return false; // its key (the Spear Pillar four)
    if (s.needE4 && !beatE4Of(region)) return false; // the region's Elite Four — the gate
    if (s.needFlag && !hasFlag(s.needFlag)) return false; // plus a quest, where one is written (Heatran)
    return true;                                     // (boostItem is a lure, never a gate)
  });
}

/** Roamers that are on this map TODAY and whose region's Elite Four this player has beaten.
 *  Their tickets are NOT checked — the Eon/Lunar Tickets are themselves Champion rewards, so they
 *  only tell you WHERE the roamer is today; they no longer decide whether you may meet it. */
export function roamersHere(area: string, region: string): RoamingLegendary[] {
  return ROAMING_LEGENDARIES.filter((r) => dailyRoamMap(r.species) === area && beatE4Of(region) && (!r.needItem || hasKeyItem(player.bag, r.needItem)));
}

/** Every legendary this player could meet on this map right now — what `/pokemon` lists.
 *  Empty until the region's Elite Four falls, which is exactly the point. */
export function legendariesHere(area: string, region: string): string[] {
  const out = [
    ...legendarySpawnsHere(area, region).map((s) => s.species),
    ...roamersHere(area, region).map((r) => r.species),
  ];
  // ★ The Altering Cave answers to its TICKET, not to an Elite Four — the ₽400,000 pass IS the gate,
  // and this is the one place in the game where that is true. Diancie is here every day; the water's
  // legendary (if there is one today) changes with the roster.
  if (area === ALTERING_CAVE && alteringPassActive()) {
    out.push(ALTERING_LAND_LEGEND);
    const fish = alteringFishLegend(); if (fish) out.push(fish);
    const surf = alteringSurfLegend(); if (surf) out.push(surf);
  }
  return [...new Set(out)];
}

/** The "Enhanced" (or Feather) item that improves THIS legendary's odds, wherever it is met.
 *
 *  ⚠ "If the legend has an Enhanced item it works on this map" — the Altering Cave's own rule. The
 *  boost item is a property of the LEGENDARY, not of the map it lives on, so a Feather of Articuno
 *  or a Thunder Stone (Enhanced) pulls just as hard on the cave's daily Articuno or Raikou as it
 *  does on their home cave. Looked up from the same tables the fixed spawns and the roamers use, so
 *  there is one answer and it can never drift.
 *
 *  A LURE, never a key: it can only improve the odds (+20%), and it must be on the LEAD.
 */
export function enhancedItemFor(species: string): string | undefined {
  return LEGENDARY_SPAWNS.find((s) => s.species === species && s.boostItem)?.boostItem
    ?? ROAMING_LEGENDARIES.find((r) => r.species === species)?.enhancedItem;
}
/** 1.2 when the (alive) lead holds this legendary's Enhanced item, else 1. */
export function enhancedBoostFor(species: string, heldByLead?: string): number {
  const item = enhancedItemFor(species);
  return item && heldByLead === item ? 1.2 : 1;
}
