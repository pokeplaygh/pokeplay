// What is in the Altering Cave, server side. The cave has no table in encounters.json: its roster
// is drawn fresh each UTC day (shared/altering.ts) from every species in the tables. The server
// builds the same roster from the same file, so a cave wild can be checked like any listed one and
// its rarity no longer has to be the client's word.
//
// Yesterday's roster is honoured too: a wild rolled a moment before 00:00 UTC is fought after it.
import { ALTERING_CAVE, ALTERING_LAND_LEGEND, ALTERING_RARITIES, alteringFishLegend, alteringRosterFrom, alteringSurfLegend, rarityPools, utcDayNumber } from "@pn/shared";
import { readJson } from "./battlecheck.js";

export { ALTERING_CAVE };

let pools: Partial<Record<string, string[]>> | null = null;
const rosters = new Map<number, Map<string, string>>(); // day -> species -> rarity

function rosterOf(day: number): Map<string, string> {
  let r = rosters.get(day);
  if (!r) {
    pools ??= rarityPools(readJson("data/encounters.json", {}));
    r = new Map();
    const roster = alteringRosterFrom((rarity) => pools![rarity] ?? [], day);
    for (const rarity of ALTERING_RARITIES) for (const sp of roster[rarity] ?? []) if (!r.has(sp)) r.set(sp, rarity);
    if (rosters.size > 3) rosters.clear();
    rosters.set(day, r);
  }
  return r;
}

/** Today's cave roster as [species, rarity] (encounter.ts rolls the cave's wilds from it). */
export function alteringTable(day = utcDayNumber()): [string, string][] {
  return [...rosterOf(day)];
}

/** This species' rarity in the cave's roster (today's, else yesterday's), or undefined if it isn't in it. */
export function alteringRarity(species: string, day = utcDayNumber()): string | undefined {
  const sp = String(species).toLowerCase();
  return rosterOf(day).get(sp) ?? rosterOf(day - 1).get(sp);
}

/** Is this one of the cave's legendaries: Diancie, or the day's fishing or surfing one? */
export function alteringLegend(species: string, day = utcDayNumber()): boolean {
  const sp = String(species).toLowerCase();
  return sp === ALTERING_LAND_LEGEND || [day, day - 1].some((d) => alteringFishLegend(d) === sp || alteringSurfLegend(d) === sp);
}
