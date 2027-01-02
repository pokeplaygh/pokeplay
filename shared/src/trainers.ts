// Reconstructed Kanto route-trainer teams. The original game's trainer teams lived
// server-side (not in the recovered client), so we GENERATE them: each trainer's team
// comes from its sprite CLASS (a species pool) and its AREA (a level band on the map).
// Generation is DETERMINISTIC (seeded by map + tile) so every trainer's team is fixed
// and fair, and could later be re-derived server-side to validate (anti-cheat path).
//
// Tuned "a bit harder than FireRed": slightly higher aces + fuller teams late-game.

// --- seeded RNG (mulberry32) — stable per-trainer teams ---
import { FRLG_TRAINER_TEAMS } from "./trainerteams";
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- trainer class → species pool (dex keys, roughly weak→strong) ---
const POOLS: Record<string, string[]> = {
  bug: ["caterpie", "weedle", "metapod", "kakuna", "paras", "venonat", "butterfree", "beedrill", "venomoth", "parasect", "scyther", "pinsir"],
  hiker: ["geodude", "sandshrew", "machop", "onix", "graveler", "cubone", "rhyhorn", "machoke", "marowak", "golem", "rhydon"],
  biker: ["koffing", "grimer", "voltorb", "rattata", "raticate", "weezing", "muk", "electrode", "houndour", "houndoom"],
  rocket: ["rattata", "zubat", "ekans", "sandshrew", "koffing", "grimer", "drowzee", "cubone", "machop", "raticate", "golbat", "arbok", "weezing", "muk", "hypno", "machoke"],
  scientist: ["magnemite", "voltorb", "grimer", "koffing", "ditto", "electrode", "magneton", "weezing", "porygon", "muk"],
  swimmer: ["tentacool", "horsea", "goldeen", "staryu", "shellder", "krabby", "seel", "poliwag", "tentacruel", "seadra", "seaking", "starmie", "kingler", "dewgong", "cloyster"],
  fisherman: ["magikarp", "goldeen", "poliwag", "tentacool", "krabby", "horsea", "seaking", "poliwhirl", "gyarados"],
  sailor: ["machop", "tentacool", "horsea", "krabby", "poliwag", "machoke", "poliwhirl", "wartortle"],
  gentleman: ["growlithe", "ponyta", "pikachu", "nidorino", "nidorina", "arcanine", "rapidash", "raichu"],
  fighter: ["machop", "mankey", "machoke", "primeape", "hitmonlee", "hitmonchan", "machamp"],
  beauty: ["oddish", "bellsprout", "meowth", "vulpix", "pidgey", "gloom", "weepinbell", "persian", "ninetales", "wigglytuff"],
  lass: ["pidgey", "rattata", "nidoranf", "oddish", "bellsprout", "jigglypuff", "clefairy", "meowth", "pidgeotto", "gloom", "clefable"],
  youngster: ["rattata", "pidgey", "spearow", "nidoranm", "sandshrew", "ekans", "mankey", "diglett", "geodude", "machop", "raticate", "pidgeotto", "fearow", "sandslash", "dugtrio"],
};
const DEFAULT_POOL = "youngster";

const REGION_POOLS_DATA: Record<string, Record<string, string[]>> = {
  Johto: {
    bug: ["wimpod", "ledyba", "surskit", "sewaddle", "ledian", "beautifly", "beedrill", "ariados", "illumise", "masquerain", "forretress", "pinsir"],
    hiker: ["wooper", "rockruff", "sandshrew", "aron", "rhyhorn", "onix", "sudowoodo", "gligar", "sandslash", "solrock", "gastrodon", "mudsdale"],
    biker: ["pichu", "mareep", "magnemite", "houndour", "elekid", "gloom", "murkrow", "sneasel", "arbok", "magneton", "electrode", "ampharos"],
    rocket: ["azurill", "bidoof", "helioptile", "houndour", "spinda", "beedrill", "raticate", "sneasel", "noctowl", "furfrou", "oranguru", "bewear"],
    scientist: ["pichu", "mareep", "croagunk", "skorupi", "koffing", "weepinbell", "ariados", "dedenne", "golbat", "magneton", "manectric", "ampharos"],
    swimmer: ["magikarp", "marill", "remoraid", "froakie", "chinchou", "lombre", "azumarill", "pelipper", "gastrodon", "toxapex", "samurott", "empoleon"],
    fisherman: ["magikarp", "marill", "remoraid", "froakie", "chinchou", "lombre", "azumarill", "pelipper", "gastrodon", "toxapex", "samurott", "empoleon"],
    sailor: ["magikarp", "dewpider", "croagunk", "totodile", "chinchou", "staryu", "azumarill", "seaking", "dewgong", "toxapex", "tentacruel", "primarina"],
    gentleman: ["azurill", "hoothoot", "helioptile", "doduo", "pidgeotto", "magby", "furret", "togedemaru", "zangoose", "manectric", "electrode", "magmar"],
    fighter: ["meditite", "croagunk", "mankey", "crabrawler", "breloom", "passimian", "heracross", "bewear", "poliwrath"],
    beauty: ["sunkern", "lotad", "hoothoot", "shroomish", "chikorita", "pidgeotto", "parasect", "gumshoos", "granbull", "jumpluff", "comfey", "kangaskhan"],
    lass: ["sunkern", "lotad", "hoothoot", "shroomish", "chikorita", "pidgeotto", "parasect", "gumshoos", "granbull", "jumpluff", "comfey", "kangaskhan"],
    youngster: ["sunkern", "smeargle", "jigglypuff", "ducklett", "skorupi", "spinda", "charjabug", "gumshoos", "chansey", "jumpluff", "drampa", "bewear"],
  },
  Hoenn: {
    bug: ["wurmple", "nincada", "pineco", "larvesta", "yanma", "butterfree", "ariados", "illumise", "venomoth", "ribombee", "heracross", "yanmega"],
    hiker: ["nincada", "trapinch", "drilbur", "nosepass", "corsola", "magcargo", "whiscash", "palossand", "golem", "excadrill", "flygon", "mamoswine"],
    biker: ["poochyena", "gulpin", "magnemite", "houndour", "nidorina", "charjabug", "poipole", "golbat", "absol", "electabuzz", "muk", "greninja"],
    rocket: ["poochyena", "taillow", "swablu", "tentacool", "nidorina", "chatot", "linoone", "seviper", "komala", "oranguru", "bewear", "krookodile"],
    scientist: ["tynamo", "ferroseed", "magnemite", "tentacool", "mawile", "charjabug", "dedenne", "seviper", "weezing", "toxapex", "steelix", "crobat"],
    swimmer: ["feebas", "surskit", "shellder", "slowpoke", "staryu", "corsola", "pelipper", "crawdaunt", "dewgong", "slowbro", "seismitoad", "greninja"],
    fisherman: ["feebas", "surskit", "shellder", "slowpoke", "staryu", "corsola", "pelipper", "crawdaunt", "dewgong", "slowbro", "seismitoad", "greninja"],
    sailor: ["feebas", "surskit", "carvanha", "shellos", "staryu", "pyukumuku", "sharpedo", "kingler", "relicanth", "golduck", "samurott", "blastoise"],
    gentleman: ["happiny", "taillow", "electrike", "salandit", "larvesta", "raticate", "magcargo", "zangoose", "komala", "bouffalant", "houndoom", "incineroar"],
    fighter: ["makuhita", "meditite", "timburr", "crabrawler", "medicham", "passimian", "toxicroak", "heracross", "conkeldurr", "emboar", "pheromosa", "buzzwole"],
    beauty: ["lotad", "starly", "foongus", "chikorita", "lombre", "gloom", "gumshoos", "tangela", "tropius", "komala", "vileplume", "pyroar"],
    lass: ["lotad", "starly", "foongus", "chikorita", "lombre", "gloom", "gumshoos", "tangela", "tropius", "komala", "vileplume", "pyroar"],
    youngster: ["wurmple", "nincada", "shroomish", "cacnea", "beautifly", "chatot", "gligar", "golbat", "xatu", "unfezant", "bewear", "charizard"],
  },
  Sinnoh: {
    bug: ["kricketot", "cascoon", "silcoon", "combee", "pineco", "dwebble", "ledian", "butterfree", "parasect", "ribombee", "vespiquen", "scyther"],
    hiker: ["wooper", "barboach", "baltoy", "cubone", "aron", "nosepass", "sudowoodo", "gligar", "solrock", "stunfisk", "golurk", "steelix"],
    biker: ["pichu", "foongus", "magnemite", "pawniard", "nidorino", "gloom", "haunter", "rotom", "absol", "scolipede", "electabuzz", "gengar"],
    rocket: ["azurill", "smeargle", "foongus", "trubbish", "loudred", "beedrill", "dunsparce", "persian", "girafarig", "heliolisk", "tauros", "muk"],
    scientist: ["pichu", "bronzor", "pikachu", "aron", "luxio", "dustox", "plusle", "qwilfish", "forretress", "scolipede", "dragalge", "ampharos"],
    swimmer: ["magikarp", "marill", "horsea", "binacle", "psyduck", "chinchou", "clamperl", "seadra", "alomomola", "octillery", "clawitzer", "primarina"],
    fisherman: ["magikarp", "marill", "horsea", "binacle", "psyduck", "chinchou", "clamperl", "seadra", "alomomola", "octillery", "clawitzer", "primarina"],
    sailor: ["magikarp", "surskit", "poliwag", "corphish", "skrelp", "finneon", "corsola", "seaking", "kingler", "passimian", "clawitzer", "empoleon"],
    gentleman: ["azurill", "smeargle", "ditto", "pikachu", "loudred", "plusle", "furret", "rotom", "girafarig", "oricorio", "tauros", "ursaring"],
    fighter: ["meditite", "machop", "scraggy", "machoke", "medicham", "primeape", "scrafty", "passimian", "toxicroak", "heracross", "infernape", "kommoo"],
    beauty: ["sunkern", "seedot", "hoothoot", "snubbull", "clefairy", "skiddo", "shiinotic", "castform", "fearow", "swellow", "ambipom", "abomasnow"],
    lass: ["sunkern", "seedot", "hoothoot", "snubbull", "clefairy", "skiddo", "shiinotic", "castform", "fearow", "swellow", "ambipom", "abomasnow"],
    youngster: ["sunkern", "lotad", "bidoof", "foongus", "dwebble", "kricketune", "parasect", "watchog", "purugly", "skarmory", "staraptor", "scyther"],
  },
  Unova: {
    bug: ["venipede", "dwebble", "larvesta", "ledian", "butterfree", "ariados", "illumise", "venomoth", "forretress", "accelgor", "vikavolt", "scyther"],
    hiker: ["wooper", "roggenrola", "sandile", "dwebble", "hippopotas", "palpitoad", "marowak", "quagsire", "sandslash", "stunfisk", "crustle", "steelix"],
    biker: ["pichu", "foongus", "magnemite", "houndour", "nidorina", "eelektrik", "togedemaru", "venomoth", "crawdaunt", "heliolisk", "dragalge", "gengar"],
    rocket: ["smeargle", "lillipup", "croagunk", "houndour", "beedrill", "dunsparce", "kecleon", "noctowl", "absol", "drampa", "exploud", "stoutland"],
    scientist: ["pichu", "klink", "magnemite", "voltorb", "nidorina", "eelektrik", "qwilfish", "seviper", "stunfisk", "weezing", "zebstrika", "ampharos"],
    swimmer: ["feebas", "barboach", "poliwag", "squirtle", "seel", "staryu", "poliwhirl", "quagsire", "basculin", "kingler", "relicanth", "empoleon"],
    fisherman: ["feebas", "barboach", "poliwag", "squirtle", "seel", "staryu", "poliwhirl", "quagsire", "basculin", "kingler", "relicanth", "empoleon"],
    sailor: ["feebas", "meditite", "poliwag", "timburr", "slowpoke", "finneon", "poliwhirl", "quagsire", "crawdaunt", "phione", "heracross", "blastoise"],
    gentleman: ["pichu", "tynamo", "pikachu", "growlithe", "pachirisu", "gumshoos", "kecleon", "magneton", "salazzle", "bouffalant", "houndoom", "luxray"],
    fighter: ["meditite", "croagunk", "mankey", "timburr", "heracross", "conkeldurr", "kommoo"],
    beauty: ["sunkern", "patrat", "foongus", "doduo", "cacnea", "parasect", "gumshoos", "kecleon", "carnivine", "jumpluff", "heliolisk", "exploud"],
    lass: ["sunkern", "patrat", "foongus", "doduo", "cacnea", "parasect", "gumshoos", "kecleon", "carnivine", "jumpluff", "heliolisk", "exploud"],
    youngster: ["sunkern", "wingull", "chikorita", "lombre", "beedrill", "dunsparce", "tangela", "noctowl", "ribombee", "crustle", "kangaskhan", "stoutland"],
  },
};


// npcType (e.g. "Bug Trainer 1", "Hoenn Male 3", "Rocket 1") → class key.
function classOf(npcType: string): string {
  const t = (npcType || "").toLowerCase();
  if (t.includes("bug")) return "bug";
  if (t.includes("hiker")) return "hiker";
  if (t.includes("biker")) return "biker";
  if (t.includes("rocket")) return "rocket";
  if (t.includes("scientist")) return "scientist";
  if (t.includes("diver") || t.includes("swimmer")) return "swimmer";
  if (t.includes("fisher")) return "fisherman";
  if (t.includes("sailor")) return "sailor";
  if (t.includes("gentleman")) return "gentleman";
  if (t.includes("karate") || t.includes("black belt")) return "fighter";
  if (t.includes("beauty")) return "beauty";
  if (t.includes("lass") || t.includes("female")) return "lass";
  return DEFAULT_POOL; // Male / Green Trainer / Old Man / Camper / etc. = generic
}

// --- Kanto area → route-trainer level band [min, max] by map number ---
// (gym leaders + Elite Four have hand-authored teams in gyms.ts, not here.)
const AREAS: Record<number, [number, number]> = {
  11: [5, 8], 96: [6, 9], 13: [8, 11], 14: [10, 13], 15: [9, 13], 16: [10, 13],
  121: [11, 15], 122: [12, 16], 104: [14, 18], 173: [16, 20], 136: [16, 21],
  107: [16, 21], 108: [17, 22], 54: [17, 23], 102: [18, 23], 106: [20, 26],
  109: [20, 25], 39: [22, 28], 40: [22, 28], 41: [23, 28], 42: [23, 29], 43: [24, 29],
  178: [22, 27], 179: [23, 28], 180: [23, 28], 181: [24, 29], 22: [24, 30],
  110: [24, 30], 111: [26, 32], 56: [26, 33], 127: [36, 43],
  112: [28, 34], 113: [29, 35], 114: [30, 36], 115: [32, 38], 116: [33, 38],
  34: [37, 43], 117: [32, 38], 118: [34, 40], 119: [36, 42],
  49: [34, 40], 50: [35, 41], 51: [36, 42], 52: [37, 43], 29: [40, 46],
  85: [36, 42], 86: [38, 44], 99: [40, 46], 138: [42, 48], 139: [44, 50], 140: [45, 51],
};
const DEFAULT_BAND: [number, number] = [10, 16];

/** Do we generate route-trainer teams here? Kanto is opted in map by map (its hand-tuned
 *  AREAS ramp); every other region is on wholesale — its ~563 route trainers across 130 maps
 *  could previously neither sight-aggro NOR be battled by talking to them, because this
 *  returned false for every map outside the 51 Kanto entries. */
export function hasTrainerArea(mapNumber: number, region?: string): boolean {
  return mapNumber in AREAS || (!!region && region !== "Kanto" && region in REGION_TRAINER_BAND);
}

// --- Wild-encounter level band (LOCATION-based, never rarity-based) ---
// A wild Pokémon's level comes from WHERE you are, not from what it is — so a rare
// (or fully-evolved) species in an early route is the SAME level range as its
// commons there. Kanto uses the FireRed/LeafGreen canonical per-area level ranges
// (keyed by map NAME, matching encounters.json); other regions fall back to a band.
// Every region past Kanto is ENDGAME here — you can only enter Johto once the Kanto Elite
// Four is beaten, and the order is fixed from there (see the ferry's region gates). These
// used to be a flat [6,13] for all four, so a player who cleared the Kanto E4 with a Lv60
// party walked into Johto and found Lv8 Rattatas, with a Lv58 Falkner waiting. Wilds now sit
// just UNDER each region's gyms, so the region is something you can actually train in.
const REGION_WILD_DEFAULT: Record<string, [number, number]> = {
  Kanto: [7, 14],      // FireRed bands by area override this anyway (below)
  Johto: [50, 66],     // gyms 58-78, Elite Four 80-88
  Hoenn: [72, 88],     // gyms 82-100, Elite Four 96-100
  Sinnoh: [86, 95],    // gyms 95-100 (+ boss stat multiplier)
  Unova: [90, 98],     // gyms 96-100 (+ boss stat multiplier)
};

/** Route-trainer band per region: a little ABOVE the local wilds, still under the gyms.
 *  Kanto keeps its hand-tuned per-map ramp in AREAS. */
const REGION_TRAINER_BAND: Record<string, [number, number]> = {
  Johto: [54, 72], Hoenn: [76, 92], Sinnoh: [88, 97], Unova: [92, 99],
};

/** The level at which a pool is considered "fully unlocked" — see the depth window in
 *  buildTrainerTeam. Kanto's 50 is preserved exactly, so its teams do not shift by a single
 *  Pokémon; each other region uses the top of its own trainer band. */
const REGION_POOL_SCALE: Record<string, number> = {
  Kanto: 50, Johto: 72, Hoenn: 92, Sinnoh: 97, Unova: 99,
};

// Region-native species pools, per trainer class. Built from what actually SPAWNS in each
// region (encounters.json), filtered to the class's types and sorted weak -> strong by base
// stat total. A Johto hiker sends Johto rock/ground; a Sinnoh fighter tops out at Kommo-o.
// Without this a Lv95 Unova trainer would have led with a Fearow: the Kanto pools top out at
// mid-tier and the depth window was tuned for levels <= 50.
const REGION_POOLS: Record<string, Record<string, string[]>> = REGION_POOLS_DATA;

// FireRed/LeafGreen Kanto wild level ranges, by exact map name (routes + single areas).
const KANTO_WILD_EXACT: Record<string, [number, number]> = {
  "Route 1": [2, 5], "Route 2": [2, 5], "Route 3": [6, 12], "Route 4": [8, 12],
  "Route 5": [13, 16], "Route 6": [13, 16], "Route 7": [17, 20], "Route 8": [18, 20],
  "Route 9": [14, 18], "Route 10": [14, 18], "Route 11": [12, 16], "Route 12": [24, 30],
  "Route 13": [24, 30], "Route 14": [26, 32], "Route 15": [26, 32], "Route 16": [18, 26],
  "Route 17": [24, 32], "Route 18": [24, 30], "Route 19": [5, 40], "Route 20": [5, 40],
  "Route 21": [21, 32], "Route 22": [2, 5], "Route 23": [34, 46], "Route 24": [7, 14],
  "Route 25": [8, 14],
  "Viridian Forest": [3, 6], "Deep Viridian Forest": [4, 7], "Deep Viridian Forest 2": [5, 8],
  "Power Plant": [22, 33], "Power Plant Basement": [22, 33],
  // Sevii Islands (FRLG) + a few PokePlay-custom areas at sensible post-game bands.
  "Treasure Beach": [10, 20], "Kindle Road": [30, 37], "Mt Ember": [32, 40],
  "Cape Brink": [30, 40], "Bond Bridge": [27, 37], "Berry Forest": [30, 38],
  "Lost Cave": [44, 52], "Pattern Bush": [30, 44], "Memorial Pillar": [38, 44],
  "Ruin Valley": [40, 50], "Water Path": [40, 50], "Sevault Canyon": [44, 52],
  "Distant Isles": [30, 45], "Turtle Cove": [25, 40], "Hunty's Path": [10, 20],
  "Outcast Cave": [44, 55], 
};
// Multi-floor caves / buildings: every floor shares the area band (prefix match).
const KANTO_WILD_PREFIX: [string, [number, number]][] = [
  ["Mt Moon", [7, 12]], ["Rock Tunnel", [15, 18]], ["Diglett's Cave", [15, 22]],
  ["Pokemon Tower", [14, 23]], ["Pokemon Mansion", [28, 37]], ["Cerulean Cave", [46, 67]],
  ["Mewtwo's Lair", [46, 67]], // the deepest floor of Cerulean Cave — same band
  ["Seafoam Island", [26, 40]], ["Safari Zone", [22, 31]], ["Rocket Hideout", [16, 24]],
  ["Deep Icefall Cave", [30, 46]], ["Icefall Cave", [27, 43]], ["Hellfire Cavern", [40, 55]],
];

/** Maps whose wild level the original's guide states, whatever their region (prefix match, so every
 *  floor / room counts). Legendaries keep their own level (LEGENDARY_LEVEL). */
const SOURCED_WILD_PREFIX: [string, [number, number]][] = [
  ["Faraway Island", [85, 100]],  // "Pokemon spawns are between levels 85-100"
  ["Ancient Cave", [70, 80]],     // "Spawns inside the caverns are Lv 70-80" (the entrance and R1-R5)
  ["Ancient Cavern", [70, 80]],
  ["Mossy Cave", [80, 90]],       // "Pokemon are lvl 80-90" (and its Fire / Water / Thunder Caverns)
  ["N Castle", [110, 115]],       // "N Castle and Water Temple … Pokemon are lvl 110-115"
];

/** Wild level band [min,max] for an area — FireRed levels in Kanto (by map name),
 *  else a modest region default. Location-based, never rarity-based. */
export function wildLevelBand(area: string, region: string): [number, number] {
  for (const [prefix, band] of SOURCED_WILD_PREFIX) if (area.startsWith(prefix)) return band;
  if (region === "Kanto") {
    if (KANTO_WILD_EXACT[area]) return KANTO_WILD_EXACT[area];
    for (const [prefix, band] of KANTO_WILD_PREFIX) if (area.startsWith(prefix)) return band;
  }
  return REGION_WILD_DEFAULT[region] ?? [5, 12];
}

// Team size grows with the area's ceiling.
function teamSize(maxLv: number, rnd: () => number): number {
  if (maxLv <= 10) return rnd() < 0.4 ? 2 : 1;
  if (maxLv <= 22) return rnd() < 0.7 ? 2 : 1;
  if (maxLv <= 34) return 2 + (rnd() < 0.6 ? 1 : 0);
  return 3 + (rnd() < 0.4 ? 1 : 0);
}

export interface TrainerMon { species: string; level: number; }

/** Deterministic team for a route trainer (by map + tile + sprite class + area band).
 *  `bandOverride` lets callers supply a level band for maps not in `AREAS` (e.g. gym
 *  interiors, scaled to the gym leader). */
/** Trainers whose team is written out instead of generated, by map number and the tile the map
 *  puts them on: the Kanto trainers that carry a FireRed/LeafGreen trainer's name bring that
 *  trainer's team (trainerteams.ts). Everyone else gets the seeded team below. */
export const FIXED_TRAINER_TEAMS: Record<string, TrainerMon[]> = {
  ...FRLG_TRAINER_TEAMS,
  // The Gen I Pokemaster (Jubilife's Trainer School, map 499): "if you want to battle him... Be
  // prepared" (the walkthrough). No source lists his team; a first-generation six is ours (2026-12-26).
  "499:3,4": [{ species: "dragonite", level: 100 }, { species: "gyarados", level: 100 }, { species: "alakazam", level: 100 }, { species: "gengar", level: 100 }, { species: "snorlax", level: 100 }, { species: "arcanine", level: 100 }],
};

export function buildTrainerTeam(mapNumber: number, npc: { npcType: string; x: number; y: number }, bandOverride?: [number, number], region?: string): TrainerMon[] {
  const fixed = FIXED_TRAINER_TEAMS[`${mapNumber}:${npc.x},${npc.y}`];
  if (fixed) return fixed.map((m) => ({ ...m }));
  const rnd = seeded(mapNumber * 100000 + npc.x * 317 + npc.y * 13 + 7);
  const [lo, hi] = bandOverride ?? AREAS[mapNumber] ?? (region ? REGION_TRAINER_BAND[region] : undefined) ?? DEFAULT_BAND;
  const cls = classOf(npc.npcType);
  const regional = region ? REGION_POOLS[region] : undefined;
  const pool = regional?.[cls] ?? regional?.[DEFAULT_POOL] ?? POOLS[cls] ?? POOLS[DEFAULT_POOL];
  const n = teamSize(hi, rnd);
  const team: TrainerMon[] = [];
  for (let i = 0; i < n; i++) {
    const ace = i === n - 1; // the last mon is the ace: top of the band
    const lv = ace ? hi : lo + Math.floor(rnd() * Math.max(1, hi - lo));
    // Stronger (more evolved) species appear at higher levels: window into the pool
    // scaled by level (level ~50 ≈ the strongest end of a pool).
    const scale = (region && REGION_POOL_SCALE[region]) || 50; // Kanto stays exactly as it was
    const depth = Math.min(pool.length, Math.max(1, Math.round((lv / scale) * pool.length)));
    const slice = pool.slice(Math.max(0, depth - 4), depth);
    const from = slice.length ? slice : pool;
    const species = from[Math.floor(rnd() * from.length)];
    team.push({ species, level: Math.max(2, Math.min(100, lv)) });
  }
  return team;
}
