// Which seasonal event a map belongs to. The client's ferry and the server's seasonal drops both read this.
export type SeasonName = "easter" | "summer" | "halloween" | "christmas" | "anniversary";
type Season = SeasonName;

export interface EventWorld {
  map: string;
  season: Season;
  label: string;
  arrive: [number, number]; // beside the world's own sailor, so you can always turn round and leave
  legend?: string;          // the legendary that lives here (LEGENDARY_SPAWNS, ungated to match)
  blurb: string;
}

export const EVENT_WORLDS: EventWorld[] = [
  // Easter (legendaries as in LEGENDARY_SPAWNS, the original's placement)
  { map: "Easter Paradise", season: "easter", label: "Easter Paradise", arrive: [50, 49],
    legend: "Shaymin", blurb: "A meadow that never stopped being spring." },
  { map: "Reggyrock Cavern", season: "easter", label: "Reggyrock Cavern", arrive: [33, 46],
    legend: "Regirock and Celebi", blurb: "Something older than the holiday sleeps in the rock." },
  { map: "Faraway Forest", season: "easter", label: "Faraway Forest", arrive: [49, 55],
    legend: "Mew", blurb: "The wood at the end of the world. Beedrillite is found here." },
  // Summer
  { map: "Stark Crater", season: "summer", label: "Stark Crater", arrive: [74, 75],
    legend: "Entei and Heatran", blurb: "A caldera that has not cooled in a hundred years." },
  { map: "Mythical Beach", season: "summer", label: "Mythical Beach", arrive: [74, 32],
    legend: "Victini and Manaphy", blurb: "The shore nobody charts. Gyaradosite washes up here." },
];

// --- the four isles ------------------------------------------------------------
// The map the boat lands on. Each isle is a small self-contained archipelago you then walk.

export const ISLE_SAILOR_SEASON: Record<string, Season> = {
  "Easter Meadow": "easter",
  "Mystical Forest 1": "easter",
  "Mystical Forest 5": "easter",
  "Summer Island 1": "summer",
  "Blazing Tropics": "summer",
  // Halloween — the two Witches.
  "Corn Maze": "halloween",
  "Haunted Forest 1": "halloween",
  // Christmas — the Delibirds.
  "Frostbite Maze": "christmas",
  "Christmas Town": "christmas",
  "Shifting Path": "christmas",
};

const WORLD_BY_MAP = new Map(EVENT_WORLDS.map((w) => [w.map, w]));

const EVENT_MAP_SEASON: Record<string, Season> = {};
const claim = (season: Season, maps: string[]) => { for (const m of maps) EVENT_MAP_SEASON[m] = season; };
claim("easter", [
  "Easter Paradise", "Faraway Forest", "Reggyrock Cavern",              // the instanced worlds
  "Easter Meadow", "Easter Forest", "Easter Cave",                      // the Easter Meadow isle
  "Mystical Forest 1", "Mystical Forest 2", "Mystical Forest 3",
  "Mystical Forest 4", "Mystical Forest 5", "Mystical Dungeon",         // the Mystical Forest isle
]);
claim("summer", [
  "Mythical Beach", "Stark Crater",                                     // the instanced worlds
  "Summer Island 1", "Summer Island 2", "Summer Island 3",
  "Summer Island 4", "Summer Island 5",
  "Blazing Tropics", "Blazing Forest", "Blazing Dungeon",
]);
claim("halloween", [
  "Corn Maze", "Fright Gym",                                            // no wild terrain, but still Halloween
  "Haunted Forest 1", "Haunted Forest 2", "Haunted Forest 3", "Fright Town",
  "Haunted Cave", "Haunted Cave B1", "Haunted Mansion 1F", "Haunted Mansion 2F",
  "Hidden Research Facility",
]);
claim("christmas", [
  "Santas Workshop", "Santas Frozen Workshop",                          // no wild terrain, but still Christmas
  "Frostbite Maze", "Frostbite Forest", "Frostbite Cave",
  "Shifting Path", "Shifting Path 2", "Slip Cave", "Christmas Town", "Xmas Peak",
]);

/** The season a given event map belongs to — undefined for every ordinary map. */
export function seasonOfMap(map: string): Season | undefined {
  return EVENT_MAP_SEASON[map] ?? WORLD_BY_MAP.get(map)?.season ?? ISLE_SAILOR_SEASON[map];
}

// ---- What a running event does everywhere (the original's Game Guide, the event sections) ----
/** "During events exp is boosted to 1.5x" (any running event; x2 Shiny and x2 Legendary days exist, x2.ts; an x2 EXP day does not). */
export const SEASON_EXP_MULT = 1.5;
/** "All Bug, Grass, Normal and Psychic type Pokemon used by players will receive a +25% boost to all
 *  stats other than HP during wild encounters. This boost is additive with existing stat boosts."
 *  Summer and Halloween have their own four types; the guide names none for Christmas or the Anniversary. */
export const SEASON_STAT_BOOST = 0.25;
export const SEASON_BOOSTED_TYPES: Partial<Record<SeasonName, string[]>> = {
  easter: ["Bug", "Grass", "Normal", "Psychic"],
  summer: ["Ground", "Fire", "Steel", "Water"],
  halloween: ["Dark", "Dragon", "Flying", "Ghost"],
};
/** Easter: "when you have 8 badges you have a 1/35 chance of ANY Pokemon dropping Easter Eggs. This
 *  rate is fixed and cannot be influenced" (no blessing, charm or ability moves it). */
export const EASTER_EGG_RATE = 1 / 35;
export const EASTER_EGG_BADGES = 8;
/** Christmas (ours, 2026-12-13; the original's rate is in no source): a Christmas Present from 1 in
 *  50 of ANY wild while the event runs, on the same 8 badges as the Easter Egg. Fixed, like the egg. */
export const CHRISTMAS_PRESENT_RATE = 1 / 50;
/** Easter: "Buneary, Bunnelby, Audino and Minccino will appear on all maps around the game, not just
 *  on the Easter map when you have 8 badges" (Rare). Added to every table that has wilds at all. */
export const EASTER_EVERYWHERE = ["audino", "buneary", "bunnelby", "minccino"];
export const EASTER_EVERYWHERE_RARITY = "Rare";
