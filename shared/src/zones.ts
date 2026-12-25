// Places with battle rules of their own, from the original's guides (its forum's Game Guide,
// the grinding guide and "The Complete Guide To Grinding Uber Legendaries").
import type { StatMults } from "./pillar";
import { PILLAR_WORLD_MAPS } from "./pillar";

/** The Battle Zone. The Game Guide: "All pokemon on these maps have 1.5x stats (except speed),
 *  but give 1.5x more experience and drops. You cannot run from Pokemon on these maps." The
 *  grinding guide names the group: Full Moon, New Moon, Stark Mountain and Routes 225 to 230. */
export const BATTLE_ZONE_MAPS = [
  "Full Moon Island", "Deep Full Moon Island", "New Moon Island", "Deep New Moon Island",
  "Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Mountain Chamber",
  "Route 225", "Route 226", "Route 227", "Route 228", "Route 229", "Route 230",
];
export const isBattleZone = (map?: string): boolean => !!map && BATTLE_ZONE_MAPS.includes(map);
export const BATTLE_ZONE_BUFF: StatMults = { hp: 1.5, atk: 1.5, def: 1.5, spa: 1.5, spd: 1.5 };
export const BATTLE_ZONE_MULT = 1.5; // EXP and drops

/** The Ancient Cave. The grinding guide: "You are unable to run here, though the pokemon have no boost." */
export const ANCIENT_CAVE_MAPS = ["Ancient Cave", "Ancient Cave R1", "Ancient Cave R2", "Ancient Cave R3", "Ancient Cave R4", "Ancient Cave R5"];

/** Where nobody runs from a wild Pokemon (an Elite aside), and Teleport does not get you out. */
export const isNoRunMap = (map?: string): boolean => !!map && (BATTLE_ZONE_MAPS.includes(map) || ANCIENT_CAVE_MAPS.includes(map) || PILLAR_WORLD_MAPS.includes(map) || map in GEN_BOOST_MAPS);

/** "Generationally boosted maps work by granting a stat boost to Pokemon of the same generation
 *  when they're in your team. Importantly, this also works with evolution lines ... However, wild
 *  Pokemon stats on the maps are also multiplied" (the uber legendaries guide, which covers these
 *  maps). The worlds beyond Spear Pillar are Generation 4's and have rules of their own (pillar.ts). */
export const GEN_BOOST_MAPS: Record<string, number> = {
  "Mewtwo's Lair": 1,
  "Tin Tower Roof": 2, "Whirl Islands B3": 2,
  "Cave of Origin": 3, "Sky Pillar 1F": 3,
  "Dragonspiral Tower 1F": 5, "Dragonspiral Tower 2F": 5,
};
/** These maps share the Spear Pillar worlds' other rules too. PPOBuddy's page for each of them
 *  (Mewtwo's Lair, Tin Tower, Whirl Islands, Cave Of Origin, Sky Pillar, Dragonspiral Tower) reads
 *  the same: "Wild Pokemon are level 100", "Wild Pokemon drop +50% money", "Unable to flee from wild
 *  Pokemon", the player's line x2.5 Attack, x2 Defense, x2.5 Special Attack, x2 Special Defense,
 *  x2 Speed, and every wild x2 HP, x1.33 Attack, x2 Defense, x1.33 Special Attack, x2 Special
 *  Defense. (Its entry requirements, 600 caught entries and a key item per legendary, are not
 *  applied: this game gates these maps on the region's Elite Four.) */
export const isBoostedWorld = (map?: string): boolean => !!map && (PILLAR_WORLD_MAPS.includes(map) || map in GEN_BOOST_MAPS);
export const genBoostOf = (map?: string): number | undefined => (map ? GEN_BOOST_MAPS[map] : undefined);
const GEN_FIRST = [0, 1, 152, 252, 387, 494, 650, 722, 810];
/** Is this National Dex number of that generation? */
export const isGenNum = (num: number, gen: number): boolean => gen >= 1 && gen <= 7 && num >= GEN_FIRST[gen] && num < GEN_FIRST[gen + 1];

/** The Water Temple: "Pokemon are lvl 110-115" (the original's Game Guide; its grinding guide meets
 *  a "Lvl 115 Lombre" there). A caught one comes down to the catch cap like any other. */
export const WATER_TEMPLE = "Water Temple";
export const WATER_TEMPLE_LEVELS: [number, number] = [110, 115];

/** Lead abilities that double wild encounters, and what they cost: "Wild Pokemon will hold less
 *  money if encountered against a lead Pokemon that has an ability which increases the encounter
 *  rates of wild Pokemon, like Arena Trap and Illuminate" (the Game Guide). It gives no figure;
 *  half is this game's, so twice the encounters pay the same per step. */
export const ENCOUNTER_UP_ABILITIES = ["Illuminate", "Arena Trap", "No Guard"];
export const ENCOUNTER_UP_MONEY = 0.5;
export const encounterUpAbility = (ability?: string | null): boolean => {
  const id = String(ability ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return ENCOUNTER_UP_ABILITIES.some((a) => a.toLowerCase().replace(/[^a-z]/g, "") === id);
};

/** Caught Pokedex entries a map asks for at its door: "Requirement of 600+ Caught Pokedex entries
 *  to enter the map" on every generation map but the Cave of Origin, whose door asks for 100
 *  Fishing and 100 Mining (PPOBuddy). The Spear Pillar worlds have Cynthia for this (pillar.ts). */
export const GEN_MAP_DEX_NEEDED = 400;
/** ★ NO DOOR ASKS FOR MORE THAN THIS (the owner's call, 2026-12-24). The original asked for 600 at
 *  its deepest doors; here every one of them asks for 400. The doors written into the map data (a
 *  type 24 condition with its own number) are held to it where they are read: client state.ts and
 *  server mapgate.ts. */
export const DEX_GATE_MAX = 400;
/** The other maps the original walls behind a caught count. The first three have it on every door
 *  in (a type 24 condition in the map data); the four event worlds carry it as `accessConditions`
 *  and are reached by the Event Sailor, who asks for it. (Frostbite Cave and Forest also have a
 *  gated door, but an ungated one too, so they are not listed: the door itself does the asking.) */
export const DEX_GATED_MAPS: Record<string, number> = {
  "Haunted Cave B1": 400, "Haunted Mansion 2F": 400, "Hidden Research Facility": 400,
  "Faraway Forest": 400, "Mythical Beach": 400, "Reggyrock Cavern": 400, "Stark Crater": 400,
  // Easter Paradise: its map data asks for nothing, but the original Game Guide says "Requires 400
  // Caught Dex" twice (owner chose the guide, 2026-12-11).
  "Easter Paradise": 400,
};
export const dexNeededFor = (map?: string): number =>
  !map ? 0 : map in GEN_BOOST_MAPS && map !== "Cave of Origin" ? GEN_MAP_DEX_NEEDED : DEX_GATED_MAPS[map] ?? 0;
