// Ferry service — how the original game joined its landmasses.
//
// The overworld is NOT one connected map graph. Walking `exits` alone, Pallet Town reaches
// only 561 of 1229 maps: Kanto + Johto + Hoenn form one landmass, while Sinnoh, Unova, the
// Sevii Islands and several small islands are separate ones with no walkable link. The
// original bridged them by BOAT — "Sailor (Ferry Service)" NPCs stand in the port towns — and
// left their customFunctions in the map data without ever implementing them, which is why
// those regions were unreachable.
//
// The routes, the requirement for each destination and the fares are the original game's own.
// Note the requirement lives on the DESTINATION, not on the sailor: every sailor but
// Vermilion's has an empty `conditions` array in the map data, because the gate was never a
// property of the man you talk to — it is a property of the place you are going.
import { player, hasFlag, conditionsMet } from "./state";
import { dailyRoamMap } from "./pokedata";
import { hasKeyItem, OLD_SEA_MAP } from "@pn/shared";

export interface FerryPort {
  map: string;              // destination map name (matches WorldScene's mapIndex)
  region: string;           // sets the fare (see REGION_FARE)
  arrive: [number, number]; // landing tile, verified walkable against the map's collision1
  label?: string;           // what the menu calls it, when the map name reads badly
  gate?: Gate;              // what you must have done to sail HERE
  fare?: number;            // overrides the region fare
  departOnly?: boolean;     // you can board here, but it is not somewhere you can sail TO
  note?: () => string | undefined; // a live line under the port name (Mew's island today)
}

/** Today's sighting for a port, if it has one. */
export const portNote = (p: FerryPort) => p.note?.();

interface Gate { why: string; ok: () => boolean }

/** What the ferry menu calls a port. */
export const portLabel = (p: FerryPort) => p.label ?? p.map;

// --- the gates -----------------------------------------------------------------
const badge = (b: string): Gate => ({ why: `Needs the ${b} Badge`, ok: () => player.badges.has(b) });
const beat = (region: string, flag: string): Gate =>
  ({ why: `Beat the ${region} Elite Four`, ok: () => hasFlag(flag) });

// --- the fares -----------------------------------------------------------------
const REGION_FARE: Record<string, number> = {
  Kanto: 3_000, Johto: 6_000, Hoenn: 9_000, Sinnoh: 12_000, Unova: 15_000,
};
const ISLAND_FARE = 50_000; // the far islands: the Battle Zone, the two Moons, Faraway
export const ferryFare = (p: FerryPort) => p.fare ?? REGION_FARE[p.region] ?? 0;

// --- the routes ----------------------------------------------------------------
// A LINE is a set of ports a boat runs between, and it lists the sailor customFunctions that
// CREW it. A sailor offers a line only if they crew it AND their port is on it — which is what
// lets Cinnabar's two ferrymen stand a few tiles apart and run different boats.
const FERRY_LINES: { title: string; fns: string[]; ports: FerryPort[] }[] = [
  {
    // The one big ocean liner. Every "Sailor (Ferry Service)" in the game works it, wherever
    // they stand — Vermilion, Cinnabar, and the Sinnoh crew (npcTwinleafSailor) alike.
    title: "Ocean Liner",
    fns: ["npcVermilionOlivine", "npcCinnabarFerry", "npcTwinleafSailor"],
    ports: [
      // Kanto
      // "Vermilion City: Automatically unlocked once you reach Vermilion." Its Pokemon Center is map 151.
      { map: "Vermilion City", region: "Kanto", arrive: [36, 59],
        gate: { why: "Reach Vermilion City first", ok: () => !!player.visitedHeals?.[151] || player.badges.has("Thunder") } },
      { map: "Cinnabar Island", region: "Kanto", arrive: [46, 27], gate: badge("Volcano") },
      // Johto
      { map: "Olivine City", region: "Johto", arrive: [34, 72], gate: badge("Fog") },
      { map: "Blackthorn City", region: "Johto", arrive: [67, 58], gate: badge("Rising") },
      // Hoenn
      { map: "Slateport City", region: "Hoenn", arrive: [56, 18], gate: badge("Knuckle") },
      { map: "Lilycove City", region: "Hoenn", arrive: [12, 47], gate: badge("Feather") },
      // Dewford has a sailor but is not a destination in the original's table: you can sail
      // FROM it, you just cannot book a passage TO it.
      { map: "Dewford Town", region: "Hoenn", arrive: [29, 16], departOnly: true },
      // Sinnoh. Twinleaf is the way IN — there is no overland route to Sinnoh at all — so it
      // opens on the Hoenn Elite Four, and the rest open on the Sinnoh badges you then earn.
      { map: "Twinleaf Town", region: "Sinnoh", arrive: [20, 30], gate: beat("Hoenn", "beatHoennE4") },
      // Canalave's sailor (Captain Dallas) works out of the Boat Station, which opens straight
      // onto the city — so that is where the boat puts you, under the city's name.
      { map: "Canalave Boat Station", region: "Sinnoh", arrive: [8, 5], label: "Canalave City", gate: badge("Relic") },
      { map: "Snowpoint City", region: "Sinnoh", arrive: [12, 51], gate: badge("Mine") },
      { map: "Sunnyshore City", region: "Sinnoh", arrive: [30, 3], gate: badge("Beacon") },
      // Unova. Nuvema is the way in (again no overland route), so it opens on the Sinnoh Elite
      // Four; the rest open on the Unova badges.
      { map: "Nuvema Town", region: "Unova", arrive: [19, 39], gate: beat("Sinnoh", "beatSinnohE4") },
      { map: "Castelia City", region: "Unova", arrive: [67, 34], gate: badge("Insect") },
      { map: "Driftveil City", region: "Unova", arrive: [59, 33], gate: badge("Quake") },
      { map: "Undella Town", region: "Unova", arrive: [80, 25], gate: badge("Legend") },
      // The far islands: all Sinnoh-Champion content, all a flat 50,000. "Fight Area" is an
      // internal map name; to a passenger it is the Battle Zone, which is what the whole
      // landmass beyond it is called.
      { map: "Fight Area", region: "Sinnoh", arrive: [12, 23], label: "Battle Zone", fare: ISLAND_FARE, gate: beat("Sinnoh", "beatSinnohE4") },
      { map: "Full Moon Island", region: "Sinnoh", arrive: [19, 30], fare: ISLAND_FARE, gate: beat("Sinnoh", "beatSinnohE4") },
      { map: "New Moon Island", region: "Sinnoh", arrive: [29, 31], fare: ISLAND_FARE, gate: beat("Sinnoh", "beatSinnohE4") },
      // Faraway Island is where MEW roams (pokedata.ts: pool FARAWAY_ISLANDS). Every Kanto
      // legendary answers to the same gate — beating the Kanto Elite Four — so the boat does too.
      //
      // Listed under KANTO, at the far islands' 50,000 (the owner, 2026-12-26; the original's fare
      // too, below): the map data calls it a Hoenn map, but as a destination it belongs with the
      // home ports. `region` only sets the menu grouping — it changes nothing about the map itself.
      // Mew hides on a different one of the twelve islands each UTC day. The Old Sea Map used to
      // be what told you which — with the item gone, the boat itself does, or a Champion would be
      // reduced to searching twelve islands every day.
      // ★ The original's rule again: "to get there you need to have the Old Sea Map ... 125 Elite
      // Tokens from the Elite store ... Ferry trip costs 50k". (Its Mew also waited on the Johto
      // Elite Four; with Johto still closed here, the Kanto title stands in.)
      { map: "Faraway Island", region: "Kanto", arrive: [24, 28], fare: ISLAND_FARE,
        gate: { why: "Beat the Kanto Elite Four and carry an Old Sea Map (Elite Shop)", ok: () => hasFlag("beatKantoE4") && hasKeyItem(player.bag, OLD_SEA_MAP) },
        note: () => (hasFlag("beatKantoE4") ? `Mew was sighted on ${dailyRoamMap("mew") ?? "?"} today` : undefined) },
      // NOTE: the SEASONAL ISLES are deliberately NOT on this timetable. They are not ordinary
      // ports — they are open only while an admin is running their event — and they have a boat of
      // their own: the Event Sailor in the Vermilion Pokecenter (eventmaps.ts).
    ],
  },
  {
    // The Sevii Islands hopper, crewed by Bill — on Cinnabar (npcBillCinnabar) and on every
    // island (npcBillOneIslandFerryStation). Cinnabar is its gateway off the Kanto mainland.
    // Ungated and free in the data, and left that way.
    title: "Seagallop Ferry",
    fns: ["npcBillCinnabar", "npcBillOneIslandFerryStation"],
    ports: [
      // "After beating [Blaine], you can talk to Bill. He will take you to One Island" (the
      // original's walkthrough): the islands wait for the Volcano Badge.
      { map: "Cinnabar Island", region: "Kanto", arrive: [46, 27], fare: 0 },
      // The first three islands' maps are named "… Ferry Station"; to a passenger they are
      // just the island.
      { map: "One Island Ferry Station", region: "Kanto", arrive: [9, 5], label: "One Island", fare: 0, gate: badge("Volcano") },
      { map: "Two Island Ferry Station", region: "Kanto", arrive: [9, 5], label: "Two Island", fare: 0, gate: badge("Volcano") },
      { map: "Three Island Ferry Station", region: "Kanto", arrive: [9, 5], label: "Three Island", fare: 0, gate: badge("Volcano") },
      { map: "Four Island", region: "Kanto", arrive: [13, 51], fare: 0, gate: badge("Volcano") },
      { map: "Five Island", region: "Kanto", arrive: [11, 38], fare: 0, gate: badge("Volcano") },
      { map: "Six Island", region: "Kanto", arrive: [16, 40], fare: 0, gate: badge("Volcano") },
      { map: "Seven Island", region: "Kanto", arrive: [41, 91], fare: 0, gate: badge("Volcano") },
    ],
  },
];

/** Sailors who open the timetable immediately, with no dialogue first. Cinnabar's BILL has a
 *  long reunion speech authored for a story beat this game never runs — and it still carries
 *  the original engine's unsubstituted "+_root.username+" placeholder. The island Bills keep
 *  theirs: "Hey, where would you like to go?" IS the prompt. */
export const FERRY_NO_SPIEL = new Set(["npcBillCinnabar"]);

/** The sailor customFunctions in the map data. */
const FERRY_FNS = new Set(FERRY_LINES.flatMap((l) => l.fns));
export function isFerryNpc(fn?: string): boolean { return !!fn && FERRY_FNS.has(fn); }

/** The lines a given sailor works: they must CREW it and their port must be ON it. */
const linesFor = (fromMap: string, fn?: string) =>
  FERRY_LINES.filter((l) => (!fn || l.fns.includes(fn)) && l.ports.some((p) => p.map === fromMap));

/** Everywhere this sailor sails, open or not. The menu greys out the ones you cannot board yet
 *  and says what they want, so the shape of the world stays legible instead of half of it
 *  simply being absent. */
export function ferryPorts(fromMap: string, fn?: string): FerryPort[] {
  const out: FerryPort[] = [];
  for (const line of linesFor(fromMap, fn))
    for (const p of line.ports)
      if (p.map !== fromMap && !p.departOnly && !out.some((q) => q.map === p.map)) out.push(p);
  return out;
}

/** Why you cannot sail here yet — undefined once you can. */
export const portBlockedReason = (p: FerryPort) => (window as any).PP_RANK === "admin" ? undefined : (p.gate && !p.gate.ok() ? p.gate.why : undefined);

/** Is this sailor willing to talk at all? Honors their own map-data conditions. */
export function ferryOpen(conditions: unknown): boolean {
  return conditionsMet(conditions as any);
}
