// Which regions players may be in — the ONE list, read by the client (the Guards in the Pokemon
// League Reception Gate, client regionlock.ts) and by the server (moves, battles, mining, boosts,
// chests: server regionlock.ts). The client alone used to hold it, so a modified client could walk
// straight into a closed region and fight and catch there.
//
// ★ TO OPEN A REGION: delete it from CLOSED_REGIONS. Nothing else — client and server both follow,
//   and so do the events that pick a map by themselves: the World Boss (server worldboss.ts bossMaps),
//   the Gold Rush (server goldrushareas.ts) and Treasure Chests (server chests.ts) only ever pick a
//   map in a region that is open, so a region's maps join them the moment it is opened here.

/** Regions not yet open to players (admins pass). */
export const CLOSED_REGIONS: ReadonlySet<string> = new Set<string>(["Johto", "Hoenn"]);

/** Regions with no road of their own: the only way in is the ferry from another region, after that
 *  region's Elite Four (client ferry.ts — Twinleaf opens on the Hoenn title, Nuvema on the Sinnoh
 *  one). While the region before is shut, so is this one. */
export const REACHED_THROUGH: Readonly<Record<string, string>> = { Sinnoh: "Hoenn", Unova: "Sinnoh" };

/** Is this region out of bounds for players right now — closed, or only reachable through one that is? */
export function regionShut(region: string | null | undefined): boolean {
  let r = region ?? "";
  for (let hops = 0; r && hops < 8; hops++) {
    if (CLOSED_REGIONS.has(r)) return true;
    r = REACHED_THROUGH[r] ?? "";
  }
  return false;
}
