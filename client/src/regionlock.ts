// Regions that are finished enough to walk into, and regions that are not.
//
// The Pokémon League Reception Gate is the only door out of Kanto. Two Guards stand in it, each
// one standing ON the exit tile it protects — which is what makes them work: a present NPC blocks
// its tile, so while the Guard is there the exit behind him simply cannot be stepped on.
//
//   (19,30) → Route 26  → JOHTO   — the Guard leaves once you beat the KANTO Elite Four
//   ( 0,15) → Route 28  → HOENN   — the Guard leaves once you beat the JOHTO Elite Four
//
// Beating the Elite Four flips one flag, and that single flag both dismisses the Guard and opens
// the exit — they are two halves of the same switch, which is why you cannot hold one without the
// other by editing conditions alone.
//
// So: while a region is CLOSED, its Guard stays at his post no matter what, and tells a Champion
// the truth — the road is finished, the region is not. Everything else about him is untouched: a
// player who has NOT beaten the Elite Four still gets his original line.
//
// ★ TO OPEN A REGION: delete it from CLOSED_REGIONS (shared/src/regionlock.ts). Nothing else. The Guard goes back to obeying
// the map data, stands aside for a Champion, and the exit opens exactly as it always did.
import { hasFlag } from "./state";
import { CLOSED_REGIONS } from "@pn/shared";

/** Regions not yet open to players — the list lives in shared regionlock.ts, because the server
 *  enforces it too (a modified client can't walk past the Guards into a closed region any more). */
export { CLOSED_REGIONS };

/** Closed to players. An admin is let through (the rank is the server's: it sends it on join), so
 *  the regions can be walked and tested before they open; the test bots talk to the server
 *  directly and never meet the Guards at all. */
export const regionClosed = (region: string): boolean => CLOSED_REGIONS.has(region) && (window as any).PP_RANK !== "admin";

export interface RegionGuard {
  map: string;
  x: number;
  y: number;
  region: string; // the region the exit under his feet leads to
  flag: string;   // the flag that would normally send him home
}

/** The Guards who hold a closed region shut. Keyed by the tile they stand on — which is also the
 *  exit tile, so one entry gates both the man and the door. */
export const REGION_GUARDS: RegionGuard[] = [
  { map: "Pokemon League Reception Gate", x: 19, y: 30, region: "Johto", flag: "beatKantoE4" },
  { map: "Pokemon League Reception Gate", x: 0, y: 15, region: "Hoenn", flag: "beatJohtoE4" },
];

/** The Guard on this tile, if there is one. */
export const regionGuardAt = (map: string, x: number, y: number): RegionGuard | undefined =>
  REGION_GUARDS.find((g) => g.map === map && g.x === x && g.y === y);

/** Is this tile held shut by a Guard whose region is still closed? True → he stays, the exit under
 *  him stays sealed, whatever the map data's conditions say. */
export function tileHeldByGuard(map: string, x: number, y: number): boolean {
  const g = regionGuardAt(map, x, y);
  return !!g && regionClosed(g.region);
}

/** What this Guard says. A player who hasn't earned the badge to pass still hears his original
 *  line — he is only telling a CHAMPION something new. */
export function guardDialogue(g: RegionGuard, original: string[] | null | undefined): string[] {
  if (!hasFlag(g.flag)) return original?.length ? original : ["You can't go through here yet."];
  return [
    `Whoa there, Champion — I know what you've done.`,
    `But the road to ${g.region} isn't open to trainers yet. We're still getting it ready.`,
    `Come back soon. You'll be the first one through, I promise.`,
  ];
}

/** Doors into a region that no Guard stands in. Deep Viridian Forest 2 opens onto Route 112 for
 *  anyone with the Johto title: with Johto open and Hoenn still closed that would be a way round
 *  the Guard on the road. While the region is closed the door is too. */
const SIDE_DOORS: { map: string; target: string; region: string }[] = [
  { map: "Deep Viridian Forest 2", target: "Route 112", region: "Hoenn" },
];
export const doorHeldShut = (map: string, target: string | undefined): boolean =>
  SIDE_DOORS.some((d) => d.map === map && d.target === target && regionClosed(d.region));
