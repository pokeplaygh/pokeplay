// Is the player standing at the NPC they say they are dealing with? Gifts, quests, fossil revival
// and the starter all come from talking to someone, but their intents only checked (at most) that
// the NPC is on the player's map. This measures the distance from where the server has the player
// to the nearest NPC that fits.
//
// Reported as [npccheck], and refused only with PP_ENFORCE (enforce.ts): an NPC's position in the map file is where it starts, some of
// them wander, and the server's idea of where the player stands can trail by a step. Real play has
// to show the reach is right before anything is refused on it.
import { mapNumbered } from "./battlecheck.js";

/** How far (in tiles, counted along the grid) a player may be from the NPC they are talking to.
 *  Talking is done from the next tile, or across a counter; the rest is slack. */
export const NPC_REACH = 4;

export interface NpcLike { x: number; y: number; name?: string; npcType?: string; customFunction?: string | null; }

/** Distance to the nearest NPC on this map that fits, or null if the map has none (or isn't known). */
export function npcDistance(mapNumber: number | undefined, at: { x: number; y: number } | undefined, fits: (n: NpcLike) => boolean): number | null {
  const npcs = (mapNumber === undefined ? null : mapNumbered(mapNumber))?.npcs as NpcLike[] | undefined;
  if (!npcs || !at) return null;
  let best: number | null = null;
  for (const n of npcs) {
    if (!fits(n)) continue;
    const d = Math.abs(n.x - at.x) + Math.abs(n.y - at.y);
    if (best === null || d < best) best = d;
  }
  return best;
}

/** What's wrong with this claim to be at an NPC, or null when the player is within reach of one. */
export function npcProblem(mapNumber: number | undefined, at: { x: number; y: number } | undefined, fits: (n: NpcLike) => boolean, who: string): string | null {
  const d = npcDistance(mapNumber, at, fits);
  if (d === null) return `${who} is not on map ${mapNumber}`;
  return d <= NPC_REACH ? null : `${who} is ${d} tiles away on map ${mapNumber} (at ${at!.x},${at!.y})`;
}

export const byFunction = (fn: string) => (n: NpcLike) => n.customFunction === fn;
/** The quest NPCs carry `npcQuest<id>`. */
export const questNpc = (id: number) => byFunction(`npcQuest${id}`);
export const FOSSIL_EXPERT = byFunction("npcPokemonLabScientist");
/** Professor Oak in his own lab: the starters are on the table beside him. */
export const OAKS_LAB = "Professor Oak's Lab";
export const isOak = (n: NpcLike) => /professor oak/i.test(n.npcType ?? "");
