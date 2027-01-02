// Spear Pillar — the four worlds beyond it.
//
// Cynthia stands at the top of Spear Pillar with the customFunction `npcSpearPillar`, and the
// original never implemented it, so the pillar was a dead end: its only exit goes back down to Mt
// Coronet. Four whole maps sat behind her — Time, Space, the Distortion World and the Purified
// World — each holding one of the creation trio, or Arceus.
//
// The worlds run on the ORIGINAL's rules (shared pillar.ts): Cynthia lets through anyone with 600
// caught Pokédex entries, and inside, each legendary shows only to its craftable key in the bag
// (the Adamant / Lustrous / Griseous Fragment, the Azure Flute).
//
// ⚠ You land BESIDE CYNTHIA, at the top of the room, and she is the way back
// (`npcSpearPillarReturn`). Each world's map file does carry an exit tile at (18,49), copied from
// Spear Pillar itself, but in all four it is sealed inside solid wall: rows 44-54 have no floor at
// all. Landing there (as this used to) left you unable to take a step.
import { player } from "./state";
import { PILLAR_DEX_NEEDED, hasKeyItem } from "@pn/shared";
import { ROCK_ENTRY } from "@pn/shared";

export interface PillarWorld {
  map: string;      // destination map (matches WorldScene's mapIndex)
  label: string;    // what the menu calls it
  legend: string;   // who waits there — shown so the choice means something
  key: string;      // what it shows itself to (must be in the bag)
  arrive: [number, number]; // where you land: beside Cynthia (shared rocks.ts ROCK_ENTRY)
}

export const PILLAR_WORLDS: PillarWorld[] = [
  { map: "Spear Pillar (Time)", label: "The World of Time", legend: "Dialga", key: "Adamant Fragment", arrive: ROCK_ENTRY["Spear Pillar (Time)"] },
  { map: "Spear Pillar (Space)", label: "The World of Space", legend: "Palkia", key: "Lustrous Fragment", arrive: ROCK_ENTRY["Spear Pillar (Space)"] },
  { map: "Spear Pillar (Distortion World)", label: "The Distortion World", legend: "Giratina", key: "Griseous Fragment", arrive: ROCK_ENTRY["Spear Pillar (Distortion World)"] },
  { map: "Spear Pillar (Purified World)", label: "The Purified World", legend: "Arceus", key: "Azure Flute", arrive: ROCK_ENTRY["Spear Pillar (Purified World)"] },
];

/** The NPC customFunctions in the map data. */
export const isPillarNpc = (fn?: string) => fn === "npcSpearPillar";
export const isPillarReturnNpc = (fn?: string) => fn === "npcSpearPillarReturn";

/** Why the worlds are shut: undefined once the Pokédex holds 600 caught entries. Locked worlds are
 *  still SHOWN, with what they want, so the shape of the endgame stays legible. */
export const worldBlockedReason = (_w: PillarWorld) =>
  (window as any).PP_RANK === "admin" ? undefined : player.caught.size >= PILLAR_DEX_NEEDED ? undefined : `Catch ${PILLAR_DEX_NEEDED} species (${player.caught.size})`;

/** Is this world's key in the bag? Without it you can walk the world, but its legendary won't show. */
export const hasWorldKey = (w: PillarWorld) => hasKeyItem(player.bag, w.key);

/** Where the return Cynthia sends you (the same tile the exit does). */
export const PILLAR_RETURN = { map: "Spear Pillar", arrive: [18, 48] as [number, number] };
