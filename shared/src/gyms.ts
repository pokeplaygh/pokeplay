// Gym leader teams + badges. Teams were server-side in the original, so these
// are hand-authored (Kanto leaders). Species are lowercase @pkmn ids.
export interface Gym {
  badge: string;
  team: { species: string; level: number; shiny?: boolean }[];
  money: number;
}

export const GYMS: Record<string, Gym> = {
  // ---- Leaders the map data flags as gym leaders but who had no team, so they brought the generic
  // fallback (a Lv22 Pidgeotto and a Lv24 Raticate). The original kept its teams on its server and
  // no guide lists these, so the teams are OURS (2026-12-26). None gives a badge.
  // Halloween: the Fright Gym's four trainers on the way to Dracula (storybosses.ts), and the six
  // in the Corn Maze. Ghost, Dark, Dragon and Flying: the types the Halloween event is about.
  "Witch Cassie": { badge: "", money: 2000, team: [{ species: "mismagius", level: 72 }, { species: "honchkrow", level: 72 }, { species: "gengar", level: 72 }] },
  "Skeleton Sanz": { badge: "", money: 2000, team: [{ species: "cofagrigus", level: 74 }, { species: "dusclops", level: 74 }, { species: "banette", level: 74 }, { species: "houndoom", level: 74 }] },
  "Witch Allison": { badge: "", money: 2000, team: [{ species: "mismagius", level: 76 }, { species: "gourgeist", level: 76 }, { species: "trevenant", level: 76 }, { species: "drifblim", level: 76 }] },
  "Skeleton Tyler": { badge: "", money: 2000, team: [{ species: "golurk", level: 78 }, { species: "spiritomb", level: 78 }, { species: "sableye", level: 78 }, { species: "aegislash", level: 78 }] },
  "Witch Chrysanthemum": { badge: "", money: 2000, team: [{ species: "misdreavus", level: 65 }, { species: "pumpkaboo", level: 65 }, { species: "noctowl", level: 65 }] },
  "Skeleton Edgar": { badge: "", money: 2000, team: [{ species: "dusclops", level: 65 }, { species: "cofagrigus", level: 65 }, { species: "houndoom", level: 65 }] },
  "Witch Autumn": { badge: "", money: 2000, team: [{ species: "honchkrow", level: 65 }, { species: "trevenant", level: 65 }, { species: "drifblim", level: 65 }] },
  "Skeleton Jack": { badge: "", money: 2000, team: [{ species: "haunter", level: 65 }, { species: "golurk", level: 65 }, { species: "sableye", level: 65 }] },
  "Witch Rosemary": { badge: "", money: 2000, team: [{ species: "mismagius", level: 65 }, { species: "absol", level: 65 }, { species: "crobat", level: 65 }] },
  "Skeleton Draven": { badge: "", money: 2000, team: [{ species: "gengar", level: 65 }, { species: "weavile", level: 65 }, { species: "noivern", level: 65 }] },
  // Celestial Tower Roof (Unova): "The Unova Master is on top if you want to challenge yourself".
  "Unova Master": { badge: "", money: 2000, team: [{ species: "hydreigon", level: 100 }, { species: "volcarona", level: 100 }, { species: "haxorus", level: 100 }, { species: "excadrill", level: 100 }, { species: "chandelure", level: 100 }, { species: "zoroark", level: 100 }] },
  Brock: { badge: "Boulder", money: 1400, team: [{ species: "geodude", level: 12 }, { species: "onix", level: 14 }] },
  Misty: { badge: "Cascade", money: 2100, team: [{ species: "staryu", level: 17 }, { species: "horsea", level: 18 }, { species: "goldeen", level: 18 }, { species: "psyduck", level: 19 }, { species: "starmie", level: 19 }] },
  "Lt. Surge": { badge: "Thunder", money: 2400, team: [{ species: "voltorb", level: 21 }, { species: "magnemite", level: 21 }, { species: "pikachu", level: 22 }, { species: "magneton", level: 23 }, { species: "raichu", level: 24 }, { species: "electabuzz", level: 24 }] },
  "Lt Surge": { badge: "Thunder", money: 2400, team: [{ species: "voltorb", level: 21 }, { species: "magnemite", level: 21 }, { species: "pikachu", level: 22 }, { species: "magneton", level: 23 }, { species: "raichu", level: 24 }, { species: "electabuzz", level: 24 }] },
  Erika: { badge: "Rainbow", money: 2900, team: [{ species: "victreebel", level: 24 }, { species: "tangela", level: 24 }, { species: "exeggcute", level: 27 }, { species: "parasect", level: 29 }, { species: "vileplume", level: 29 }, { species: "exeggutor", level: 31 }] },
  Koga: { badge: "Soul", money: 4300, team: [{ species: "koffing", level: 35 }, { species: "muk", level: 35 }, { species: "koffing", level: 36 }, { species: "arbok", level: 36 }, { species: "weezing", level: 37 }, { species: "nidoqueen", level: 38 }] },
  Sabrina: { badge: "Marsh", money: 4300, team: [{ species: "kadabra", level: 33 }, { species: "mrmime", level: 33 }, { species: "venomoth", level: 34 }, { species: "hypno", level: 34 }, { species: "slowbro", level: 35 }, { species: "alakazam", level: 35 }] },
  Blaine: { badge: "Volcano", money: 4700, team: [{ species: "growlithe", level: 40 }, { species: "ponyta", level: 41 }, { species: "magmar", level: 41 }, { species: "rapidash", level: 42 }, { species: "ninetales", level: 43 }, { species: "arcanine", level: 44 }] },
  Giovanni: { badge: "Earth", money: 5000, team: [{ species: "rhyhorn", level: 42 }, { species: "rhydon", level: 42 }, { species: "dugtrio", level: 43 }, { species: "marowak", level: 43 }, { species: "nidoqueen", level: 44 }, { species: "nidoking", level: 45 }] },

  // --- Elite Four + Champion (Indigo Plateau). No badge; high prize money. ---
  Lorelei: { badge: "", money: 6000, team: [{ species: "dewgong", level: 44 }, { species: "cloyster", level: 44 }, { species: "slowbro", level: 45 }, { species: "lapras", level: 45 }, { species: "jynx", level: 46 }, { species: "walrein", level: 47 }] },
  Bruno: { badge: "", money: 6200, team: [{ species: "onix", level: 45 }, { species: "onix", level: 45 }, { species: "hitmonchan", level: 46 }, { species: "hitmonlee", level: 46 }, { species: "machamp", level: 47 }, { species: "dugtrio", level: 48 }] },
  Agatha: { badge: "", money: 6400, team: [{ species: "gengar", level: 45 }, { species: "golbat", level: 45 }, { species: "arbok", level: 46 }, { species: "haunter", level: 46 }, { species: "gengar", level: 47 }, { species: "dusclops", level: 48 }] },
  Lance: { badge: "", money: 6600, team: [{ species: "gyarados", level: 46 }, { species: "dragonair", level: 46 }, { species: "dragonair", level: 46 }, { species: "aerodactyl", level: 46 }, { species: "dragonite", level: 47 }, { species: "kingdra", level: 48 }] },
  // Champion (your rival) — strong mixed team.
  Rival: { badge: "", money: 8000, team: [{ species: "pidgeot", level: 46 }, { species: "alakazam", level: 46 }, { species: "rhydon", level: 47 }, { species: "venusaur", level: 47 }, { species: "blastoise", level: 47 }, { species: "charizard", level: 48 }] },
  Blue: { badge: "", money: 8000, team: [{ species: "pidgeot", level: 46 }, { species: "alakazam", level: 46 }, { species: "rhydon", level: 47 }, { species: "venusaur", level: 47 }, { species: "blastoise", level: 47 }, { species: "charizard", level: 48 }] },

  // --- Hoenn Elite Four + Champion Wallace (Ever Grande). Champion win → Eon Ticket. ---
  Sidney: { badge: "", money: 6000, team: [{ species: "mightyena", level: 58 }, { species: "shiftry", level: 59 }, { species: "cacturne", level: 59 }, { species: "sharpedo", level: 60 }, { species: "absol", level: 61 }] },
  Phoebe: { badge: "", money: 6200, team: [{ species: "dusclops", level: 58 }, { species: "banette", level: 59 }, { species: "sableye", level: 59 }, { species: "banette", level: 60 }, { species: "dusknoir", level: 61 }] },
  Glacia: { badge: "", money: 6400, team: [{ species: "sealeo", level: 58 }, { species: "glalie", level: 59 }, { species: "sealeo", level: 59 }, { species: "glalie", level: 60 }, { species: "walrein", level: 61 }] },
  Drake: { badge: "", money: 6600, team: [{ species: "shelgon", level: 58 }, { species: "altaria", level: 59 }, { species: "kingdra", level: 59 }, { species: "flygon", level: 60 }, { species: "salamence", level: 62 }] },
  Wallace: { badge: "", money: 8000, team: [{ species: "wailord", level: 60 }, { species: "tentacruel", level: 60 }, { species: "ludicolo", level: 61 }, { species: "whiscash", level: 61 }, { species: "gyarados", level: 62 }, { species: "milotic", level: 63 }] },

  // --- Sinnoh Elite Four + Champion Cynthia. Champion win → Lunar Ticket. ---
  Aaron: { badge: "", money: 6000, team: [{ species: "yanmega", level: 58 }, { species: "scizor", level: 59 }, { species: "vespiquen", level: 59 }, { species: "heracross", level: 60 }, { species: "drapion", level: 61 }] },
  Bertha: { badge: "", money: 6200, team: [{ species: "whiscash", level: 58 }, { species: "gliscor", level: 59 }, { species: "sudowoodo", level: 59 }, { species: "golem", level: 60 }, { species: "hippowdon", level: 61 }] },
  Flint: { badge: "", money: 6400, team: [{ species: "rapidash", level: 58 }, { species: "houndoom", level: 59 }, { species: "flareon", level: 59 }, { species: "magmortar", level: 60 }, { species: "infernape", level: 61 }] },
  Lucian: { badge: "", money: 6600, team: [{ species: "mrmime", level: 58 }, { species: "espeon", level: 59 }, { species: "bronzong", level: 59 }, { species: "alakazam", level: 60 }, { species: "gallade", level: 61 }] },
  Cynthia: { badge: "", money: 8000, team: [{ species: "spiritomb", level: 58 }, { species: "roserade", level: 60 }, { species: "gastrodon", level: 60 }, { species: "lucario", level: 61 }, { species: "milotic", level: 61 }, { species: "garchomp", level: 63 }] },
};

// --- Johto gyms ---------------------------------------------------------------
// Johto is ENDGAME here, not a second start: the Route 26 guard only lets you through once
// you've beaten the Kanto Elite Four (Lv 52-65), and the Johto Elite Four door wants all 16
// badges. So these keep each leader's canonical roster and type identity (Whitney's Miltank,
// Morty's Gengar, Jasmine's Steelix, Clair's Kingdra) but pick up the level curve where the
// Kanto Elite Four left off, with species at the evolution stage their level implies.
const JOHTO_GYMS: Record<string, Gym> = {
  Falkner: { badge: "Zephyr", money: 5200, team: [{ species: "noctowl", level: 58 }, { species: "pidgeot", level: 58 }, { species: "skarmory", level: 60 }] },
  Bugsy: { badge: "Hive", money: 5400, team: [{ species: "butterfree", level: 60 }, { species: "beedrill", level: 60 }, { species: "pinsir", level: 62 }, { species: "scizor", level: 64 }] },
  Whitney: { badge: "Plain", money: 5600, team: [{ species: "clefable", level: 62 }, { species: "girafarig", level: 63 }, { species: "miltank", level: 66 }] },
  Morty: { badge: "Fog", money: 5800, team: [{ species: "haunter", level: 64 }, { species: "haunter", level: 64 }, { species: "mismagius", level: 66 }, { species: "gengar", level: 68 }] },
  Chuck: { badge: "Storm", money: 6100, team: [{ species: "primeape", level: 68 }, { species: "machamp", level: 69 }, { species: "hitmontop", level: 69 }, { species: "poliwrath", level: 71 }] },
  Jasmine: { badge: "Mineral", money: 6300, team: [{ species: "magneton", level: 70 }, { species: "magnezone", level: 71 }, { species: "skarmory", level: 71 }, { species: "steelix", level: 73 }] },
  Pryce: { badge: "Glacier", money: 6600, team: [{ species: "dewgong", level: 73 }, { species: "cloyster", level: 74 }, { species: "lapras", level: 74 }, { species: "mamoswine", level: 76 }] },
  Clair: { badge: "Rising", money: 7000, team: [{ species: "dragonair", level: 74 }, { species: "gyarados", level: 75 }, { species: "dragonite", level: 76 }, { species: "kingdra", level: 78 }] },
};

// --- Bosses whose identity depends on the MAP, not just the name ---------------
// Koga is BOTH the Fuchsia gym leader and a Johto Elite Four member; Bruno and Lance each
// appear in two different Elite Fours. Keyed by name alone, the Johto E4 Koga would fight
// with his gym team and re-grant the Soul Badge. So these are keyed by their arena instead,
// and win over GYMS. Teams are the canonical Johto Elite Four, scaled above the Johto gyms.
const MAP_GYMS: Record<string, Gym> = {
  "Johto Elite Four F1": { badge: "", money: 8000, team: [{ species: "xatu", level: 80 }, { species: "jynx", level: 80 }, { species: "slowbro", level: 81 }, { species: "exeggutor", level: 81 }, { species: "xatu", level: 83 }] },                                  // Will
  "Johto Elite Four F2": { badge: "", money: 8200, team: [{ species: "ariados", level: 80 }, { species: "venomoth", level: 81 }, { species: "forretress", level: 82 }, { species: "muk", level: 82 }, { species: "crobat", level: 84 }] },                             // Koga (NOT the Fuchsia gym team)
  "Johto Elite Four F3": { badge: "", money: 8400, team: [{ species: "hitmontop", level: 81 }, { species: "hitmonlee", level: 82 }, { species: "hitmonchan", level: 82 }, { species: "steelix", level: 83 }, { species: "machamp", level: 85 }] },                     // Bruno
  "Johto Elite Four F4": { badge: "", money: 8600, team: [{ species: "umbreon", level: 82 }, { species: "vileplume", level: 83 }, { species: "gengar", level: 83 }, { species: "honchkrow", level: 84 }, { species: "houndoom", level: 86 }] },                        // Karen
  "Johto Elite Four F5": { badge: "", money: 10000, team: [{ species: "gyarados", level: 84 }, { species: "dragonite", level: 85 }, { species: "dragonite", level: 85 }, { species: "aerodactyl", level: 86 }, { species: "charizard", level: 86 }, { species: "dragonite", level: 88 }] }, // Lance (Johto Champion)
};

Object.assign(GYMS, JOHTO_GYMS);


// --- Hoenn / Sinnoh / Unova gyms ----------------------------------------------
// Difficulty has three levers, and each region spends the next one once the last runs out.
//  1. LEVEL — the main lever, until it hits the cap. Kanto 12-65, Johto 58-88, Hoenn 82-100.
//  2. MEGA EVOLUTION — from Hoenn on, every boss team carries exactly ONE mega (a real
//     +100 BST jump, not just a bigger number). The mega FORME is on the team directly, so
//     it doesn't depend on the AI choosing to mega-evolve mid-battle.
//  3. STAT MULTIPLIER — with level capped at 100, Sinnoh and Unova bosses instead get their
//     computed stats scaled server-side (see BOSS_STAT_MULT in server-battle.ts). Bosses ONLY;
//     route trainers are never touched, so the world doesn't get harder, only its champions.
const HOENN_GYMS: Record<string, Gym> = {
  Roxanne: { badge: "Stone", money: 7400, team: [{ species: "golem", level: 82 }, { species: "cradily", level: 82 }, { species: "armaldo", level: 83 }, { species: "aggronmega", level: 84 }] },
  Brawley: { badge: "Knuckle", money: 7600, team: [{ species: "hariyama", level: 84 }, { species: "machamp", level: 84 }, { species: "hitmonlee", level: 85 }, { species: "medichammega", level: 86 }] },
  Wattson: { badge: "Dynamo", money: 7800, team: [{ species: "magneton", level: 86 }, { species: "electrode", level: 86 }, { species: "lanturn", level: 87 }, { species: "manectricmega", level: 88 }] },
  Flannery: { badge: "Heat", money: 8000, team: [{ species: "torkoal", level: 88 }, { species: "magcargo", level: 88 }, { species: "houndoom", level: 89 }, { species: "cameruptmega", level: 90 }] },
  Norman: { badge: "Balance", money: 8200, team: [{ species: "slaking", level: 90 }, { species: "blissey", level: 90 }, { species: "staraptor", level: 91 }, { species: "kangaskhanmega", level: 92 }] },
  Winona: { badge: "Feather", money: 8400, team: [{ species: "skarmory", level: 92 }, { species: "pelipper", level: 92 }, { species: "tropius", level: 93 }, { species: "altariamega", level: 94 }] },
  // Mossdeep is a TWO-leader gym: Tate and Liza stand as separate NPCs, and BOTH have
  // to be beaten for the Mind Badge (twinsBeaten below; both are gated on Feather).
  Tate: { badge: "Mind", money: 8600, team: [{ species: "solrock", level: 93 }, { species: "xatu", level: 93 }, { species: "claydol", level: 94 }, { species: "metagrossmega", level: 95 }] },
  Liza: { badge: "Mind", money: 8600, team: [{ species: "lunatone", level: 93 }, { species: "xatu", level: 93 }, { species: "claydol", level: 94 }, { species: "gardevoirmega", level: 95 }] },
  Juan: { badge: "Rain", money: 8800, team: [{ species: "whiscash", level: 94 }, { species: "crawdaunt", level: 95 }, { species: "milotic", level: 95 }, { species: "kingdra", level: 96 }, { species: "swampertmega", level: 96 }] },
  // Hoenn Elite Four + Champion. These OVERWRITE the old Lv58-63 entries above, which were
  // authored when the Elite Four was unreachable and nobody could ever have fought them.
  Sidney: { badge: "", money: 9000, team: [{ species: "mightyena", level: 96 }, { species: "shiftry", level: 97 }, { species: "cacturne", level: 97 }, { species: "sharpedo", level: 98 }, { species: "absolmega", level: 99 }] },
  Phoebe: { badge: "", money: 9200, team: [{ species: "dusclops", level: 97 }, { species: "sableye", level: 97 }, { species: "dusknoir", level: 98 }, { species: "banette", level: 98 }, { species: "banettemega", level: 99 }] },
  Glacia: { badge: "", money: 9400, team: [{ species: "sealeo", level: 98 }, { species: "walrein", level: 99 }, { species: "froslass", level: 99 }, { species: "cloyster", level: 99 }, { species: "glaliemega", level: 100 }] },
  Drake: { badge: "", money: 9600, team: [{ species: "shelgon", level: 99 }, { species: "altaria", level: 99 }, { species: "kingdra", level: 100 }, { species: "flygon", level: 100 }, { species: "salamencemega", level: 100 }] },
  Wallace: { badge: "", money: 12000, team: [{ species: "wailord", level: 100 }, { species: "tentacruel", level: 100 }, { species: "ludicolo", level: 100 }, { species: "whiscash", level: 100 }, { species: "milotic", level: 100 }, { species: "gyaradosmega", level: 100 }] },
};

const SINNOH_GYMS: Record<string, Gym> = {
  Roark: { badge: "Coal", money: 9000, team: [{ species: "rampardos", level: 95 }, { species: "golem", level: 95 }, { species: "cradily", level: 96 }, { species: "aerodactylmega", level: 96 }] },
  Gardenia: { badge: "Forest", money: 9100, team: [{ species: "roserade", level: 95 }, { species: "torterra", level: 96 }, { species: "tangrowth", level: 96 }, { species: "venusaurmega", level: 97 }] },
  Maylene: { badge: "Cobble", money: 9200, team: [{ species: "machamp", level: 96 }, { species: "hitmontop", level: 96 }, { species: "medicham", level: 97 }, { species: "lucariomega", level: 97 }] },
  "Crasher Wake": { badge: "Fen", money: 9300, team: [{ species: "floatzel", level: 96 }, { species: "quagsire", level: 97 }, { species: "gastrodon", level: 97 }, { species: "gyaradosmega", level: 98 }] },
  Fantina: { badge: "Relic", money: 9400, team: [{ species: "mismagius", level: 97 }, { species: "drifblim", level: 97 }, { species: "dusknoir", level: 98 }, { species: "gengarmega", level: 98 }] },
  Byron: { badge: "Mine", money: 9500, team: [{ species: "bastiodon", level: 97 }, { species: "magnezone", level: 98 }, { species: "bronzong", level: 98 }, { species: "steelixmega", level: 99 }] },
  Candice: { badge: "Icicle", money: 9600, team: [{ species: "froslass", level: 98 }, { species: "mamoswine", level: 99 }, { species: "glaceon", level: 99 }, { species: "abomasnowmega", level: 99 }] },
  Volkner: { badge: "Beacon", money: 9800, team: [{ species: "luxray", level: 99 }, { species: "electivire", level: 99 }, { species: "jolteon", level: 100 }, { species: "ampharosmega", level: 100 }] },
  // Sinnoh Elite Four + Champion (overwrites the old Lv58-63 entries).
  Aaron: { badge: "", money: 10000, team: [{ species: "yanmega", level: 100 }, { species: "scizor", level: 100 }, { species: "vespiquen", level: 100 }, { species: "drapion", level: 100 }, { species: "heracrossmega", level: 100 }] },
  Bertha: { badge: "", money: 10200, team: [{ species: "golem", level: 100 }, { species: "gliscor", level: 100 }, { species: "hippowdon", level: 100 }, { species: "whiscash", level: 100 }, { species: "cameruptmega", level: 100 }] },
  Flint: { badge: "", money: 10400, team: [{ species: "rapidash", level: 100 }, { species: "flareon", level: 100 }, { species: "magmortar", level: 100 }, { species: "infernape", level: 100 }, { species: "houndoommega", level: 100 }] },
  Lucian: { badge: "", money: 10600, team: [{ species: "mrmime", level: 100 }, { species: "espeon", level: 100 }, { species: "bronzong", level: 100 }, { species: "gallade", level: 100 }, { species: "alakazammega", level: 100 }] },
  Cynthia: { badge: "", money: 14000, team: [{ species: "spiritomb", level: 100 }, { species: "roserade", level: 100 }, { species: "gastrodon", level: 100 }, { species: "lucario", level: 100 }, { species: "milotic", level: 100 }, { species: "garchompmega", level: 100 }] },
};

const UNOVA_GYMS: Record<string, Gym> = {
  Cilan: { badge: "Trio", money: 10000, team: [{ species: "simisage", level: 96 }, { species: "lilligant", level: 96 }, { species: "whimsicott", level: 97 }, { species: "sceptilemega", level: 97 }] },
  Lenora: { badge: "Basic", money: 10100, team: [{ species: "watchog", level: 96 }, { species: "stoutland", level: 97 }, { species: "bouffalant", level: 97 }, { species: "lopunnymega", level: 98 }] },
  Burgh: { badge: "Insect", money: 10200, team: [{ species: "leavanny", level: 97 }, { species: "whirlipede", level: 97 }, { species: "crustle", level: 98 }, { species: "pinsirmega", level: 98 }] },
  Elesa: { badge: "Bolt", money: 10300, team: [{ species: "zebstrika", level: 97 }, { species: "galvantula", level: 98 }, { species: "emolga", level: 98 }, { species: "manectricmega", level: 99 }] },
  Clay: { badge: "Quake", money: 10400, team: [{ species: "krookodile", level: 98 }, { species: "excadrill", level: 98 }, { species: "palpitoad", level: 99 }, { species: "steelixmega", level: 99 }] },
  Skyla: { badge: "Jet", money: 10500, team: [{ species: "swanna", level: 98 }, { species: "unfezant", level: 99 }, { species: "swoobat", level: 99 }, { species: "pidgeotmega", level: 100 }] },
  Drayden: { badge: "Legend", money: 10600, team: [{ species: "druddigon", level: 99 }, { species: "flygon", level: 99 }, { species: "haxorus", level: 100 }, { species: "salamencemega", level: 100 }] },
  Marlon: { badge: "Wave", money: 10800, team: [{ species: "jellicent", level: 100 }, { species: "carracosta", level: 100 }, { species: "wailord", level: 100 }, { species: "sharpedomega", level: 100 }] },
  // Unova Elite Four + Champion.
  Shauntal: { badge: "", money: 11000, team: [{ species: "cofagrigus", level: 100 }, { species: "jellicent", level: 100 }, { species: "golurk", level: 100 }, { species: "chandelure", level: 100 }, { species: "gengarmega", level: 100 }] },
  Marshal: { badge: "", money: 11200, team: [{ species: "throh", level: 100 }, { species: "sawk", level: 100 }, { species: "conkeldurr", level: 100 }, { species: "mienshao", level: 100 }, { species: "lucariomega", level: 100 }] },
  Grimsley: { badge: "", money: 11400, team: [{ species: "scrafty", level: 100 }, { species: "krookodile", level: 100 }, { species: "liepard", level: 100 }, { species: "bisharp", level: 100 }, { species: "absolmega", level: 100 }] },
  Caitlin: { badge: "", money: 11600, team: [{ species: "musharna", level: 100 }, { species: "reuniclus", level: 100 }, { species: "sigilyph", level: 100 }, { species: "gothitelle", level: 100 }, { species: "gardevoirmega", level: 100 }] },
  Iris: { badge: "", money: 15000, team: [{ species: "hydreigon", level: 100 }, { species: "druddigon", level: 100 }, { species: "archeops", level: 100 }, { species: "haxorus", level: 100 }, { species: "lapras", level: 100 }, { species: "salamencemega", level: 100 }] },
};

Object.assign(GYMS, HOENN_GYMS, SINNOH_GYMS, UNOVA_GYMS);
// The Dewford NPC is spelled "Brawley"; the Battle Cafe's rematch copy is "Brawly".
GYMS["Brawly"] = GYMS["Brawley"];

// --- Rematch arenas -----------------------------------------------------------
/** The Battle Cafe hosts Blaine, Giovanni, Blue, Agatha, Drake and Brawly as REMATCHES.
 *  Keyed by name alone they would re-grant the Volcano and Earth badges, and — far worse —
 *  share `beatenTrainers` with the real gym, so beating the Cafe's Blaine would have made
 *  Cinnabar's Blaine unbattleable forever. Bosses here keep their team but grant no badge,
 *  and are tracked against the arena (see leaderKey in WorldScene). */
const REMATCH_ARENAS = new Set(["Battle Cafe"]);

/** An arena where the boss must be tracked separately from the same-named boss elsewhere:
 *  the Johto Elite Four rooms, and the Battle Cafe. See leaderKey in WorldScene. */
export function isMapBoss(mapName?: string): boolean {
  return !!mapName && (mapName in MAP_GYMS || REMATCH_ARENAS.has(mapName));
}

/** Gym for a leader. A map-specific boss (the Johto Elite Four) wins over the name lookup,
 *  since some names are held by two different bosses. In a rematch arena the boss keeps their
 *  team but grants no badge. Generic fallback for unauthored ones. */
export function getGym(leaderName: string, mapName?: string): Gym {
  if (mapName && MAP_GYMS[mapName]) return MAP_GYMS[mapName];
  const gym = GYMS[leaderName] ?? { badge: "", money: 2000, team: [{ species: "pidgeotto", level: 22 }, { species: "raticate", level: 24 }] };
  return mapName && REMATCH_ARENAS.has(mapName) ? { ...gym, badge: "" } : gym;
}

// Badge positions on the Trainer Card. The grey placeholder badges are baked into
// Frontbase2.png (339x237) as a regular 8-column grid; an earned colour badge is
// overlaid centred on its placeholder. Column centres + the three defined region
// rows (Kanto / Johto / Hoenn) were measured straight off Frontbase2.png, as CSS %
// of the card. `cx`/`cy` are CENTRES — the badge img is translate(-50%,-50%)'d.
const GRID_X = [5.2, 12.4, 19.3, 26.4, 33.5, 40.6, 47.5, 54.4]; // 8 columns
// The card art (Frontbase2.png, 339x237) has SIX rows of eight grey slots — 48 in all, not the
// three the code used to know about. Rows measured off the base image; the first three match
// the values that were already here, which is what confirms the rest. Row 6 is Kalos, which
// this game never wired (it has a single Kalos map), so it stays empty.
const ROW_Y = { Kanto: 52.95, Johto: 60.55, Hoenn: 68.14, Sinnoh: 76.16, Unova: 84.60 } as const;
const ROWS: Record<keyof typeof ROW_Y, string[]> = {
  Kanto: ["Boulder", "Cascade", "Thunder", "Rainbow", "Marsh", "Soul", "Volcano", "Earth"],
  Johto: ["Zephyr", "Hive", "Plain", "Fog", "Storm", "Mineral", "Glacier", "Rising"],
  Hoenn: ["Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain"],
  Sinnoh: ["Coal", "Forest", "Cobble", "Fen", "Relic", "Mine", "Icicle", "Beacon"],
  // The 8th Unova badge ships in the original art as Freeze.png (a Black/White 1 leftover, for
  // Brycen's gym, which this game replaced with Marlon's), while every map gate asks for the
  // "Wave Badge". Copied in under the name the game actually uses.
  Unova: ["Trio", "Basic", "Insect", "Bolt", "Quake", "Jet", "Legend", "Wave"],
};
/** Each region's eight badges, in gym order. The server asks for all eight before a Champion's
 *  win earns the title (security audit 2026-12-08). */
export const REGION_BADGES: Readonly<Record<string, readonly string[]>> = ROWS;
export const BADGE_POS: Record<string, { cx: number; cy: number }> = (() => {
  const out: Record<string, { cx: number; cy: number }> = {};
  for (const region of Object.keys(ROWS) as (keyof typeof ROW_Y)[])
    ROWS[region].forEach((badge, col) => (out[badge] = { cx: GRID_X[col], cy: ROW_Y[region] }));
  return out;
})();

// The client asks before the fight (WorldScene tryLeaderBattle); the server asks again at
// battle:start (battlecheck gymGate), against the badges in the stored save.
// Kanto gym order: each leader needs the PREVIOUS gym's badge first (can't skip ahead).
/** Mossdeep's two leaders, and the flag each leaves when beaten. The Mind Badge needs both: "we
 *  have to battle both Liza and Tate, the telepathic twins, to get the badge" (the walkthrough). */
export const TWIN_LEADERS: Record<string, string> = { Tate: "beatTate", Liza: "beatLiza" };
/** After beating `name`, is the badge due? Anyone but a twin: yes. A twin: once both have fallen
 *  (`flags` may or may not already hold this fight's own flag). */
export function twinsBeaten(name: string, flags: string[]): boolean {
  if (!TWIN_LEADERS[name]) return true;
  return Object.entries(TWIN_LEADERS).every(([twin, flag]) => twin === name || flags.includes(flag));
}

export const GYM_PREREQ: Record<string, string> = {
  Misty: "Boulder", "Lt. Surge": "Cascade", "Lt Surge": "Cascade", Erika: "Thunder",
  // Saffron (Sabrina/Marsh) is the 5th gym, right after Celadon: needs Rainbow. Then
  // Fuchsia (Koga/Soul) 6th needs Marsh, Cinnabar (Blaine/Volcano) 7th needs Soul.
  Sabrina: "Rainbow", Koga: "Marsh", Blaine: "Soul", Giovanni: "Volcano",
  // Johto gym order (canonical). Falkner is the region's first, so he has no prerequisite.
  // NOTE Koga above is the FUCHSIA leader; the Johto Elite Four's Koga is a different boss,
  // keyed by his arena (see leaderKey in WorldScene / MAP_GYMS) and never goes through this table.
  Bugsy: "Zephyr", Whitney: "Hive", Morty: "Plain", Chuck: "Fog",
  Jasmine: "Storm", Pryce: "Mineral", Clair: "Glacier",
  // Hoenn. Mossdeep is a two-leader gym (Tate AND Liza), so both are gated on Feather.
  Brawley: "Stone", Wattson: "Knuckle", Flannery: "Dynamo", Norman: "Heat",
  Winona: "Balance", Tate: "Feather", Liza: "Feather", Juan: "Mind",
  // Sinnoh.
  Gardenia: "Coal", Maylene: "Forest", "Crasher Wake": "Cobble", Fantina: "Fen",
  Byron: "Relic", Candice: "Mine", Volkner: "Icicle",
  // Unova.
  Lenora: "Trio", Burgh: "Basic", Elesa: "Insect", Clay: "Bolt",
  Skyla: "Quake", Drayden: "Jet", Marlon: "Legend",
};
