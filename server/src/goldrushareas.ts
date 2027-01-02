// Where a Gold Rush may start by itself (the owner, 2027-01-02): only in regions players can be in.
// The full list is the spec's (shared mining.ts GOLD_RUSH_MAPS: Kanto, Johto and Sinnoh caves). Each
// cave's region is read from its maps, and a cave in a region that is closed (shared regionlock.ts) is
// left out. Nothing here names a region: open one there, and its caves join by themselves. The World
// Boss follows the same list the same way (worldboss.ts bossMaps).
import { GOLD_RUSH_MAPS, regionShut } from "@pn/shared";
import { mapNamed, readJson } from "./battlecheck.js";

/** The region a mining area is in: that of its first floor ("Mt Moon" is the maps "Mt Moon", "Mt Moon B1" …). */
export function areaRegion(area: string): string {
  const own = mapNamed(area) as { region?: string } | null;
  if (own?.region) return String(own.region);
  const floor = Object.keys(readJson<Record<string, number>>("maps/index.json", {})).find((k) => k.startsWith(area + " "));
  return String((floor ? (mapNamed(floor) as { region?: string } | null)?.region : "") ?? "");
}

/** The caves a Gold Rush can pick now. `shut` is only given by tests. */
export function goldRushAreas(shut: (region: string) => boolean = regionShut): string[] {
  return GOLD_RUSH_MAPS.filter((a) => { const r = areaRegion(a); return !!r && !shut(r); });
}
