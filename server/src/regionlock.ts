// The server's half of the region lock (the list is shared regionlock.ts). The client's Guards keep
// honest players out of a closed region; this keeps out everyone else. A map is looked up in the
// server's own copy of the map data, so the region is never the client's say-so.
import { regionShut } from "@pn/shared";
import { mapNamed, mapNumbered } from "./battlecheck.js";

/** Is this map (by name, or by number as the room tracks positions) in a region players can't be in? */
export function mapShut(map: string | number | null | undefined): boolean {
  if (map === null || map === undefined || map === "") return false;
  // TEST ONLY: e2e/regions.ts plays Johto and Hoenn start to finish as an ordinary player, to prove
  // they can be finished the day they open. Never set on staging or live.
  if (process.env.PP_OPEN_REGIONS === "1") return false;
  const m = typeof map === "number" ? mapNumbered(map) : mapNamed(String(map));
  return !!m && regionShut(m.region);
}

/** A map's region from the server's map data ("" when the map is unknown). */
export function regionOfMap(map: string | null | undefined): string {
  return map ? String(mapNamed(map)?.region ?? "") : "";
}
