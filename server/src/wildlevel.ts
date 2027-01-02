// The highest level a wild Pokémon on a map can honestly have (security audit 2026-12-08).
//
// battle:start still takes the wild from the client, and its level was the client's word: a Lv100
// (or Lv2,000,000,000) foe that only knows Splash paid a fortune in EXP and prize money, both of
// which scale with the foe's level. The room now caps every wild at this ceiling, worked out from
// the same rules the client rolls with (client WorldScene.levelBand, pokedata legendaryLevel,
// eventmaps eventWildLevel). An honest roll is never above it, so an honest battle is unchanged;
// a forged level is quietly brought down to what the map allows.
import { isBoostedWorld, isLegendary, PILLAR_WILD_LEVEL, seasonOfMap, WATER_TEMPLE, WATER_TEMPLE_LEVELS, wildLevelBand } from "@pn/shared";
import { ALTERING_CAVE } from "./altering.js";
import { mapNamed } from "./battlecheck.js";

/** Every wild legendary is Lv60 (client pokedata.ts LEGENDARY_LEVEL, the user's call 2026-12-08). */
export const WILD_LEGENDARY_LEVEL = 60;
/** "The Pokémon spawn at level 80" in the Altering Cave (client alteringcave.ts). */
export const ALTERING_WILD_LEVEL = 80;
/** No wild is ever above this, anywhere (the Water Temple's 115 is the game's highest). */
export const WILD_LEVEL_MAX = 115;

/** The level ceiling for this wild on this map. `partyLevels`: the stored party's levels, which
 *  the seasonal event maps scale to ("(average / 1.2) + 1", client eventmaps.ts). */
export function wildLevelCeiling(mapName: string | undefined, species: string, partyLevels: number[]): number {
  const map = mapName ?? "";
  if (isBoostedWorld(map)) return PILLAR_WILD_LEVEL;
  if (isLegendary(String(species).toLowerCase())) return WILD_LEGENDARY_LEVEL;
  if (map === ALTERING_CAVE) return ALTERING_WILD_LEVEL;
  if (map === WATER_TEMPLE) return WATER_TEMPLE_LEVELS[1];
  if (seasonOfMap(map)) {
    const lv = partyLevels.filter((l) => l > 0);
    const avg = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : 1;
    return Math.min(WILD_LEVEL_MAX, Math.floor(avg / 1.2) + 2); // +1 slack: the client's party may be a level ahead
  }
  return wildLevelBand(map, String(mapNamed(map)?.region ?? ""))[1];
}

/** A level as a whole number in 1..WILD_LEVEL_MAX ("15" and 15.9 are 15; junk is 1). */
export function wholeLevel(level: unknown): number {
  const n = Math.floor(Number(level));
  return Number.isFinite(n) ? Math.max(1, Math.min(WILD_LEVEL_MAX, n)) : 1;
}
