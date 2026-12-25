// The Elite Four gauntlet — the walk from one member's room to the next.
//
// This was never implemented, and without it NO Elite Four in the game could be finished.
// Each member stands in their own room, and the map data links only the FIRST one: every
// later room has no entrance at all. Kanto is the tell. "Elite Four F1" holds Lorelei as a
// battle trainer and exits south back to Indigo Plateau; "Elite Four F1_2" is the SAME room
// after the fight — Lorelei standing aside as a plain NPC, with a north door open to F2. The
// original warped you from the room to its "_2" copy when you won, and you walked out the
// newly-opened door. That warp is what was missing.
//
// The consequences were severe and invisible: the champion could never be reached, so
// `beatKantoE4` could never be set, so Route 26 into Johto stayed locked forever, the Elite
// Shop (which wants beatKantoE4) was unreachable, and every Champion achievement was dead.
//
// Kanto keeps its "_2" rooms (they exist, and walking out through the opened door is the
// original's touch). The other regions have no "_2" copies, so their rooms chain directly.
// Every landing tile below is the bottom of the room's boss column — the same tile the
// league lobby drops you on when you enter the first room — verified walkable and unoccupied.
import { CHAMPION_ARENA_FLAG } from "@pn/shared";

export interface E4Step { map: string; x: number; y: number }

/** Beat the boss standing in KEY, and you move on to VALUE. */
export const E4_NEXT: Record<string, E4Step> = {
  // Kanto — via the post-battle "_2" copy of each room, whose north door leads onward.
  "Elite Four F1": { map: "Elite Four F1_2", x: 6, y: 9 },
  "Elite Four F2": { map: "Elite Four F2_2", x: 6, y: 9 },
  "Elite Four F3": { map: "Elite Four F3_2", x: 6, y: 9 },
  "Elite Four F4": { map: "Elite Four F4_2", x: 6, y: 17 },
  // Johto (Will, Koga, Bruno, Karen, then Lance as Champion in F5).
  "Johto Elite Four F1": { map: "Johto Elite Four F2", x: 9, y: 22 },
  "Johto Elite Four F2": { map: "Johto Elite Four F3", x: 10, y: 21 },
  "Johto Elite Four F3": { map: "Johto Elite Four F4", x: 8, y: 20 },
  "Johto Elite Four F4": { map: "Johto Elite Four F5", x: 11, y: 26 },
  // Hoenn (Sidney, Phoebe, Glacia, Drake, then Wallace).
  "Hoenn Elite Four F1": { map: "Hoenn Elite Four F2", x: 8, y: 28 },
  "Hoenn Elite Four F2": { map: "Hoenn Elite Four F3", x: 8, y: 28 },
  "Hoenn Elite Four F3": { map: "Hoenn Elite Four F4", x: 8, y: 28 },
  "Hoenn Elite Four F4": { map: "Hoenn Champion Room", x: 6, y: 19 },
  // Sinnoh (Aaron, Bertha, Flint, Lucian, then Cynthia).
  "Sinnoh Elite Four Room 1": { map: "Sinnoh Elite Four Room 2", x: 8, y: 28 },
  "Sinnoh Elite Four Room 2": { map: "Sinnoh Elite Four Room 3", x: 8, y: 28 },
  "Sinnoh Elite Four Room 3": { map: "Sinnoh Elite Four Room 4", x: 8, y: 28 },
  "Sinnoh Elite Four Room 4": { map: "Sinnoh Elite Four Champion Room", x: 6, y: 19 },
  // Unova (Shauntal, Marshal, Grimsley, Caitlin, then Iris).
  "Unova Elite Four R1": { map: "Unova Elite Four R2", x: 8, y: 28 },
  "Unova Elite Four R2": { map: "Unova Elite Four R3", x: 8, y: 28 },
  "Unova Elite Four R3": { map: "Unova Elite Four R4", x: 8, y: 28 },
  "Unova Elite Four R4": { map: "Unova Champion Room", x: 6, y: 19 },
};

/** Beating the Champion in KEY sets this flag and shows you out to VALUE. The champion rooms
 *  have NO exit of their own, so without the warp you would be sealed in with the trophy. */
export const E4_CHAMPION: Record<string, { flag: string; exit: E4Step }> = {
  "Elite Four F5": { flag: "beatKantoE4", exit: { map: "Indigo Plateau", x: 10, y: 3 } },
  "Johto Elite Four F5": { flag: "beatJohtoE4", exit: { map: "Indigo Plateau", x: 7, y: 3 } },
  "Hoenn Champion Room": { flag: "beatHoennE4", exit: { map: "Hoenn Pokemon League Lobby", x: 16, y: 3 } },
  "Sinnoh Elite Four Champion Room": { flag: "beatSinnohE4", exit: { map: "Sinnoh Pokemon League", x: 16, y: 3 } },
  "Unova Champion Room": { flag: "beatUnovaE4", exit: { map: "Unova Pokemon League", x: 16, y: 3 } },
};

/** Where a win in this room sends you: on through the gauntlet, or out with the title. */
export function eliteFourAdvance(mapName: string): E4Step | undefined {
  return E4_NEXT[mapName] ?? E4_CHAMPION[mapName]?.exit;
}
/** The `beat<Region>E4` flag earned by winning in this room, if it's a Champion's. */
export function championFlag(mapName: string): string | undefined {
  return CHAMPION_ARENA_FLAG[mapName]; // shared: the server grants the flag off the same table
}
