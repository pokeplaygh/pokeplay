// THE ALTERING CAVE.
//
// ★ THE TICKET SELLER'S OWN DIALOGUE IS THE SPEC. He stands on Route 103 and has said this all
// along, to a cave that had no Pokémon in it:
//
//   "This cave is a special place.. The pokemon that reside in here are CHANGING ALL THE TIME.
//    You can find all sorts of RARE ITEMS in here, too."
//   "Not only that, but the pokemon ADAPT TO YOUR STRENGTH.. the stronger your pokemon are, the
//    stronger pokemon you will encounter."
//   "I can let you in, if you want to PURCHASE a ticket."
//
// Every clause of that is a mechanic, and none of them existed:
//   · CHANGING ALL THE TIME → the roster is re-rolled every day (below).
//   · RARE ITEMS            → its own drop table (drops.ts), including the Ancient Key's Loop Half.
//   · ADAPT TO YOUR STRENGTH→ the levels scale to your party, exactly like the seasonal isles.
//   · PURCHASE A TICKET     → ₽400,000 for 24 hours. It was FREE, and permanent.
//
// ⚠ WHAT WAS ACTUALLY WRONG. The cave had NO ENCOUNTER TABLE AT ALL — it is not in
// encounters.json. `resolveTable` returns nothing for a land map it doesn't know, so
// `rollEncounter` bailed out: **10% of rolls gave a legendary and the other 90% gave NOTHING.**
// You walked through the grass of a paid, gated cave and nothing happened. It also meant its three
// Mega Stones (Diancite / Gardevoirite / Mawilite, which drop NOWHERE else) could never drop, and
// the **Ancient Key's Loop Half** — the other half of the key to the whole 7-map Ancient Cave
// dungeon, which is fully built and has encounter tables nobody has ever seen — had no source.
// One missing table was holding all of it shut.
import { ALTERING_LAND_LEGEND, alteringFishLegend, alteringRosterFrom, alteringSurfLegend } from "@pn/shared";
import { RARITY_ORDER, speciesAtRarity, type Rarity, type EncSlot } from "./pokedata";
import { player } from "./state";

export const ALTERING_CAVE = "Altering Cave";
/** "The Pokémon spawn at level 80" (the original's guide). */
export const ALTERING_WILD_LEVEL = 80;

/** ₽400,000, and it buys 24 HOURS — not a permanent unlock. (The original's own server had a
 *  "Free Altering Cave" feature toggle, which only makes sense for something you normally pay for.) */
export const ALTERING_PRICE = 400_000;
export const ALTERING_HOURS = 24;
export const ALTERING_TICKET = "Altering Cave Ticket";
export const ALTERING_SCROLL = "Altering Cave Scroll";

/** Everything except the Common tier is 1.3× likelier to turn up here, and shinies 1.1×. */
export const ALTERING_TIER_BOOST = 1.3;
export const ALTERING_SHINY_BOOST = 1.1;

// --- the pass ------------------------------------------------------------------------
/** Is the player's 24-hour pass still good? (The map condition `AlteringCaveOpen` reads this.) */
export const alteringPassActive = () => (player.alteringUntil ?? 0) > Date.now();
/** Whole hours left on the pass — 0 when it has lapsed. */
export const alteringHoursLeft = () =>
  Math.max(0, Math.ceil(((player.alteringUntil ?? 0) - Date.now()) / 3_600_000));

// --- the daily roster ----------------------------------------------------------------
// The same deterministic day-seed the roaming legendaries use (`dailyRoamMap`), so the cave's
// roster is the SAME for every player on a given day — you can tell someone what is in there
// today and be right — and re-rolls at 00:00 UTC. It is not per-visit: a roster you could reroll
// by walking out and back in would make walking out and back in the correct way to play.
// ★ The arithmetic lives in shared/altering.ts: the server builds the same roster to check a cave
// wild and to set its rarity, so it must not be re-implemented here.

/** Today's roster: 4 Common, 3 Uncommon, 2 Rare, 2 Very Rare, 2 Extremely Rare — each drawn at
 *  random from EVERY species that appears at that rarity anywhere in the game. */
export function alteringRoster(): Partial<Record<Rarity, string[]>> {
  return alteringRosterFrom((rarity) => speciesAtRarity(rarity));
}

/** Today's roster as an encounter table. Levels come from the BAND (the party), so the min/max
 *  here are placeholders the band overwrites — see `levelBand()` in WorldScene. */
export function alteringTable(): EncSlot[] {
  const roster = alteringRoster();
  const slots: EncSlot[] = [];
  for (const rarity of RARITY_ORDER)
    for (const sp of roster[rarity] ?? []) slots.push({ species: sp, min: 5, max: 100, rarity });
  return slots;
}

// --- the legendaries -----------------------------------------------------------------
// ⚠ NO ELITE-FOUR GATE HERE — the ₽400,000 ticket IS the gate (user's call). This is the one place
// in the game where a legendary is not behind a region's Elite Four, and it is deliberate: you paid
// for it. See [[pokeplay-legendary-gates]] for the rule this is the exception to.

// ★ Diancie on land every day; on 10% of days one of Articuno / Suicune / Mesprit / Uxie can be
// hooked, and (independently) one of Zapdos / Raikou / Latias / Latios met while surfing. Which
// one is the day's is decided in shared/altering.ts, where the server reads it too.
export { ALTERING_LAND_LEGEND, alteringFishLegend, alteringSurfLegend };
