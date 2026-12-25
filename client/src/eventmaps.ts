// The seasonal event world — the isles, and the sailor who is the only door to them.
//
// ★ WHAT WAS WRONG. `npcEventSailor` is the single most common customFunction in the whole map
// dataset (29 NPCs) and it had NO implementation, so talking to one did nothing. Behind him sit
// four orphaned archipelagos and five instanced worlds — 23 maps, every one of them with art
// already on the CDN, none of them reachable and none of them holding a single wild Pokémon.
//
// ★ HOW WE KNOW WHAT HE DID. The map data says it, if you read the sailors as a pair:
//   · The ISLE sailors have `dialogue: [""]` — an empty line. An NPC with nothing to say is an NPC
//     whose whole job is to open a menu (exactly the ferry's FERRY_NO_SPIEL case).
//   · The WORLD sailors say "Leaving so soon?" and stand on maps with `exits: []` — literally zero
//     warps. The sailor IS the only way out, so he must also have been the way in.
// So: a two-way teleporter. Talk on the isle → pick a world; talk inside → he takes you home.
//
// ★ THE GATE IS ALREADY IN THE DATA. Four of the five worlds carry `accessConditions` — a key
// nothing in the codebase has ever read — of type 24, HasDexCount: 600 Pokédex entries for Faraway
// Forest and Mythical Beach, 400 for Reggyrock Cavern and Stark Crater. Easter Paradise has none in
// its map data, but the Game Guide gives it 400, which we follow. Those numbers are the original's, byte-identical in ~/pnrecon; they are
// mirrored below rather than read from the map JSON because the menu has to answer synchronously,
// for maps the client has not loaded.
//
// ★ AND THE ISLES NEED A BERTH. Nothing exits into them, so the only thing that could ever have
// reached them is a boat — the same answer as for Sinnoh and the Sevii Islands (ferry.ts). They are
// NOT on the ordinary timetable, though: they are not ordinary ports, they are open only while an
// admin is running their event, so they get a boat of their own. The EVENT SAILOR in Vermilion is the
// mainland end of it — a new NPC, the one piece of this that the original did not leave us.
//
// So the sailor has three berths, and knows which by the map he is standing on:
//   mainland (Vermilion Pokecenter) → pick an isle          isle → pick a world, or sail home
//   world                           → the only way out
import { player, hasFlag } from "./state";
import { activeSeason, seasonOpen, SEASON_LABEL, type Season } from "./season";
import { EVENT_WORLDS, ISLE_SAILOR_SEASON, seasonOfMap, dexNeededFor, type EventWorld } from "@pn/shared";
export { EVENT_WORLDS, seasonOfMap };
export type { EventWorld };

// --- the five instanced worlds -------------------------------------------------
// ★ THE WORLDS ASK FOR THE ORIGINAL'S CAUGHT COUNT (the owner's call, 2026-12-07): 600 entries for
// Faraway Forest and Mythical Beach, 400 for Reggyrock Cavern, Stark Crater and Easter
// Paradise (that last from the Game Guide; its map data has none). The numbers are the map data's `accessConditions`, kept in shared zones.ts
// (DEX_GATED_MAPS) because the sailor's menu has to answer for maps the client has not loaded;
// the server refuses wild battles there on the same count. They were off until the caught list
// became the server's. An admin rows out regardless.
/** The caught entries this world still wants from the player, or 0. */
export const worldDexShort = (map: string): number => {
  const need = dexNeededFor(map);
  return need && player.caught.size < need && (window as any).PP_RANK !== "admin" ? need : 0;
};
export interface EventIsle {
  map: string;              // the landing map (a ferry port)
  season: Season;
  label: string;            // what the timetable calls it
  arrive: [number, number]; // verified walkable, and beside the sailor — so the boat home is right there
  fare: number;
  /** Once the player has set `flag`, the boat lands here instead (same season, same row). */
  later?: { flag: string; map: string; label: string; arrive: [number, number] };
}

/** Set the first time a player walks into Christmas Town; from then on the Delibird lands there. */
export const REACHED_CHRISTMAS_TOWN = "reachedChristmasTown";

export const EVENT_ISLES: EventIsle[] = [
  { map: "Easter Meadow", season: "easter", label: "Easter Meadow", arrive: [20, 23], fare: 0 },
  { map: "Mystical Forest 1", season: "easter", label: "Mystical Forest", arrive: [24, 72], fare: 0 },
  { map: "Summer Island 1", season: "summer", label: "Summer Island", arrive: [39, 53], fare: 0 },
  { map: "Blazing Tropics", season: "summer", label: "Blazing Tropics", arrive: [68, 49], fare: 0 },
  // Halloween. The boat lands at the CORN MAZE because the original says so: its Witch tells you
  // "if you can make it through this maze you'll come across another witch" — the maze is the way
  // in, and the Haunted Forest is what it opens onto. 11 maps, including the Hidden Research
  // Facility (one of the never-imported .txt maps).
  { map: "Corn Maze", season: "halloween", label: "Corn Maze", arrive: [64, 3], fare: 0 },
  // Christmas: always SHIFTING PATH (owner, 2026-12-14), the short way in. Its Delibird is a boat
  // too, and Shifting Path 2 walks straight north into Christmas Town and Frosty's door. Lands on
  // the tile in front of the Delibird (19,48, facing down). It used to land at the Frostbite Maze
  // (its Delibird says "keep heading north to find Santa"), but that is a long ice walk; the maze
  // is still reached on foot (Christmas Town ↔ Frostbite Cave ↔ maze).
  // Once you have been to Christmas Town, the boat lands THERE, in front of its Delibird (14,13).
  { map: "Shifting Path", season: "christmas", label: "Shifting Path", arrive: [19, 49], fare: 0,
    later: { flag: REACHED_CHRISTMAS_TOWN, map: "Christmas Town", label: "Christmas Town", arrive: [14, 14] } },
];

/** Where this berth's boat actually lands for this player (its `later` stop once earned). */
export function landingOf(isle: EventIsle): EventIsle {
  const l = isle.later;
  return l && hasFlag(l.flag) ? { ...isle, map: l.map, label: l.label, arrive: l.arrive, later: undefined } : isle;
}

/** Every map a sailor stands on that is an ISLE (not a world). Several archipelagos have more than
 *  one — Mystical Forest has a sailor on the shore AND deep in the wood at map 5 — and they all do
 *  the same job, so wherever you are on the isle there is a way home. */

/** The mainland berth. This sailor is the ONE piece of the event system the original did not leave
 *  behind: its 29 sailors all stand on maps you could never get to, so there was no door from the
 *  mainland at all. He is added to the Vermilion Pokecenter (map 151) — Vermilion is the game's
 *  port city, and the Pokecenter is somewhere every trainer already goes. */
//  He stands at (12,15) facing right; you come back down at (13,15), the tile in front of him — so
//  the boat out is right there again, and you never land ON him.
export const MAINLAND_BERTH = { map: "Vermilion City Pokecenter", arrive: [13, 15] as [number, number] };
const isMainland = (map: string) => map === MAINLAND_BERTH.map;

// --- what the sailor is, wherever he is standing -------------------------------
export function isEventSailorNpc(fn?: string): boolean { return fn === "npcEventSailor"; }

const WORLD_BY_MAP = new Map(EVENT_WORLDS.map((w) => [w.map, w]));

/** The sailor's job on this map: ferry you INTO a world, or back OUT of one. Any other map (the
 *  Halloween and Christmas isles, the 2016-2018 archives) is not wired yet — he keeps his dialogue
 *  and does nothing, exactly as before, rather than throwing. */
export type SailorRole =
  | { kind: "mainland" }
  | { kind: "isle"; season: Season }
  | { kind: "world"; world: EventWorld }
  | null;

export function eventSailorRole(map: string): SailorRole {
  const world = WORLD_BY_MAP.get(map);
  if (world) return { kind: "world", world };
  if (isMainland(map)) return { kind: "mainland" };
  const season = ISLE_SAILOR_SEASON[map];
  return season ? { kind: "isle", season } : null;
}

/** True when this map is one of the five instanced worlds. */
export const isEventWorld = (map: string) => WORLD_BY_MAP.has(map);

/** The worlds an isle sailor of this season can show you. Every one of them is open: if you got as
 *  far as the isle, the season let you in, and that is the only door there is. */
export const worldsOfSeason = (season: Season) => EVENT_WORLDS.filter((w) => w.season === season);

/** Is the season that owns this isle/world running right now? */
export const eventOpen = (season: Season) => seasonOpen(season);

/** Why the sailor will not row you to this isle — undefined once he will. Out-of-season isles are
 *  still LISTED, greyed, saying which season they want: a player in July should be able to see that
 *  there is an Easter out there, rather than never learn the place exists. */
export function isleBlockedReason(isle: EventIsle): string | undefined {
  if (eventOpen(isle.season)) return undefined;
  return `Only during ${SEASON_LABEL[isle.season]}`;
}

/** The isles the mainland sailor rows to right now: ONLY the running event's (owner, 2026-12-09:
 *  "it should only show for the event that's active"). Out of season none are listed. */
export const openIsles = () => EVENT_ISLES.filter((i) => eventOpen(i.season)).map(landingOf);

/** How the mainland Event Sailor looks while each event runs. In the original, at Christmas the
 *  one in the Pokecenter is a DELIBIRD who only says "Delibird!", then asks "Would you like to go
 *  to the Event?" (owner's screenshots, 2026-12-09). The other events have their own NPC there too
 *  (PPOBuddy's NPC pages, read 2026-12-16: "Can be found in any Pokemon Center during Halloween /
 *  Easter / Summer events"): the WITCH at Halloween, the EASTER SAILOR and the SUMMER SAILOR (both
 *  drawn as the sailor). All of them stand where the Delibird does (owner, 2026-12-16). The
 *  Anniversary has no isles, so nobody stands there then (seasonalNpcPresent). The lines other than
 *  "Delibird!" are ours: the original's are not recorded anywhere we have found. */
const SPOT = { x: 23, y: 14, direction: "down" };
const MAINLAND_LOOK: Partial<Record<Season, { npcType: string; name: string; line?: string; x?: number; y?: number; direction?: string }>> = {
  // Where the original puts it (owner's screenshot, 2026-12-10): below the right end of the
  // counter, just right of the Poke Ball mat, facing down; not on the sailor's spot by the wall.
  christmas: { npcType: "Delibird", name: "Delibird", line: "Delibird!", ...SPOT },
  halloween: { npcType: "Witch", name: "Witch", line: "Hehehe... the Corn Maze is waiting for you, dearie.", ...SPOT },
  easter: { npcType: "Sailor 1", name: "Easter Sailor", line: "The Easter isles are in bloom! Care for a crossing?", ...SPOT },
  summer: { npcType: "Sailor 1", name: "Summer Sailor", line: "Sun's out, sea's calm! Care for a crossing?", ...SPOT },
};
/** Dress the mainland Event Sailor for the running event (or back as himself). Called on spawn. */
export function applySeasonalLook(mapName: string, n: any) {
  if (!isMainland(mapName) || !isEventSailorNpc(n?.customFunction)) return;
  n.__base ??= { npcType: n.npcType, name: n.name, dialogue: n.dialogue, x: n.x, y: n.y, direction: n.direction };
  const s = activeSeason();
  const look = s ? MAINLAND_LOOK[s] : undefined;
  Object.assign(n, look
    ? { npcType: look.npcType, name: look.name, dialogue: look.line ? [look.line] : n.__base.dialogue, x: look.x ?? n.__base.x, y: look.y ?? n.__base.y, direction: look.direction ?? n.__base.direction }
    : n.__base);
}

/** NPCs that only stand in the world while their event runs. The Treat Exchanger belongs to the
 *  Anniversary; the Vermilion Event Sailor only has somewhere to sail while an event WITH isles is
 *  on (the Anniversary has none). The isle sailors are NOT here: they are the boat home, and a
 *  straggler on an isle after the season ends must still be able to leave. */
export function seasonalNpcPresent(mapName: string, npcName: string, fn?: string): boolean {
  if ((npcName ?? "").trim() === "Treat Exchanger") return eventOpen("anniversary");
  if (isMainland(mapName) && isEventSailorNpc(fn)) return openIsles().length > 0;
  return true;
}

/** Can this player pay the passage? (Listed but unbookable, like the ferry's fares.) */
export const canAffordIsle = (isle: EventIsle) => player.money >= isle.fare;

// --- getting home --------------------------------------------------------------
// The instanced worlds have NO exits. If we ever lost the way back, a player who saved inside one
// would be sealed in for good — so the return point is written to the save the moment they step
// through, and there is a fallback even if that is somehow missing.

/** Remember where the player stepped into a world from. */
export function setEventReturn(map: string, x: number, y: number) {
  player.eventReturn = { map, x, y };
}

/** Where the world's sailor puts you back. Falls back to the isle that owns this world — and, if
 *  even that is not a place we know, to Vermilion's dock, which is never unreachable. */
export function eventReturnPoint(w: EventWorld): { map: string; x: number; y: number } {
  const saved = player.eventReturn;
  if (saved?.map && !isEventWorld(saved.map)) return saved; // never send them back into another world
  const isle = EVENT_ISLES.find((i) => i.season === w.season);
  if (isle) return { map: isle.map, x: isle.arrive[0], y: isle.arrive[1] };
  return mainlandReturn();
}

/** True if the player is currently stranded in an event world whose season has ended. They can
 *  always leave — the sailor never refuses the trip home — this only softens what he says. */
export const strandedOutOfSeason = (w: EventWorld) => !eventOpen(w.season);

/** The boat back to the mainland, from an isle. Always available, in season or out: the isles have
 *  no exits either, so a player who lingered past the season's end must still be able to go home. */
export const mainlandReturn = () =>
  ({ map: MAINLAND_BERTH.map, x: MAINLAND_BERTH.arrive[0], y: MAINLAND_BERTH.arrive[1] });

// --- every event map, by season -------------------------------------------------
// ISLE_SAILOR_SEASON above only knows the maps a SAILOR stands on. This is the whole
// seasonal world: the 39 maps with encounter tables, plus the four with no spawnable
// terrain at all (the Corn Maze, the Fright Gym and Santa's two workshops). It is what
// `seasonOfMap` answers from, so the level band and the token drops both see every map.

// --- what level the seasonal wilds are -------------------------------------------
// ⚠ THE BUG THIS FIXES. Every event map is `region: "Kanto"` in the map data, and not one
// of them appears in trainers.ts's Kanto band tables — so they all fell through to the
// Kanto default, [7,14]. The entire seasonal world (Gengar in the Haunted Mansion, the
// Frostbite Cave, Blazing Tropics, the instanced worlds) was spawning at level 7-14.
//
// A FIXED band cannot be right here. The isles are open for about two weeks a year and
// anyone may walk in — a Lv15 rookie and a Lv100 champion in the same fortnight — so any
// number we pick is wrong for most of them. So the seasonal wilds SCALE TO THE PLAYER:
// they roll around the player's own party average (user's call, 2026-07-12). The event is
// a fair fight whoever shows up, and the rare spawns that pay the Witch and Santa are worth
// something at every stage of the game.
//
// ⚠ Wild LEGENDARIES ignore this: rollEncounter gives them their own range, so Celebi and
// friends stay the fixed prize they are everywhere else.
const EVENT_LEVEL_SPREAD = 3;                 // ± around the party average, so a map isn't all one level
const EVENT_LEVEL_MIN = 5, EVENT_LEVEL_MAX = 100;

/** The player's party average level (1 if they somehow have no party). */
export function partyAvgLevel(): number {
  const party = player.party ?? [];
  if (!party.length) return 1;
  return Math.round(party.reduce((s, m) => s + (m?.level ?? 1), 0) / party.length);
}

/** A wild band centred on the player's own party. Used by the seasonal isles AND by the Altering
 *  Cave — whose Ticket Seller promises exactly this: "the pokemon adapt to your strength.. the
 *  stronger your pokemon are, the stronger pokemon you will encounter." One helper, so the two
 *  can never drift apart. */
export function partyScaledBand(): [number, number] {
  const avg = partyAvgLevel();
  const lo = Math.max(EVENT_LEVEL_MIN, avg - EVENT_LEVEL_SPREAD);
  const hi = Math.min(EVENT_LEVEL_MAX, Math.max(lo, avg + EVENT_LEVEL_SPREAD));
  return [lo, hi];
}

/** The original's rule for event maps (its guide): "Levels of the wild Pokémon is based from
 *  (average / 1.2) +1. The max you can get is 84 with a team of level 100s." */
export function eventWildLevel(): number {
  return Math.max(1, Math.floor(partyAvgLevel() / 1.2) + 1);
}

/** The wild band for an event map — undefined for every other map, so the caller falls
 *  back to the ordinary region/area band. */
export function eventLevelBand(map: string): [number, number] | undefined {
  if (!seasonOfMap(map)) return undefined;
  const l = eventWildLevel();
  return [l, l];
}

/** A boss on an event map: "Event Gyms go by your parties max -1 so if your Parties max is level
 *  100 you will battle level 99" (the original's guide). `_bump` is no longer used. */
export function eventBossLevel(_bump?: number): number {
  const max = Math.max(1, ...(player.party ?? []).map((m) => m?.level ?? 1));
  return Math.min(EVENT_LEVEL_MAX, Math.max(EVENT_LEVEL_MIN, max - 1));
}

/** The live season, re-exported so callers need only import this module. */
export { activeSeason, hasFlag };
