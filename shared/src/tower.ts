// The Battle Tower, as the ORIGINAL game ran it.
//
// The original's client held the building, the arena, the currency and the prize list, and none of
// the rules: those lived on its server. They are documented by its players, though, on PPOBuddy
// (the Battle Tower guide, the token calculator and the "Battle Tower Sets" tool), and that is what
// this file follows:
//
//   · Every battle is at Lv100, yours and theirs. Between battles you may leave, heal, change team.
//   · Trainers are numbered. Every 10th is a TOWER TYCOON, a stronger trainer with a fixed team.
//   · After trainer 100, trainers gain +1% to their stats for every 6 battles (towerStatBoost).
//   · The top is trainer 400. Beat it and you are set back to trainer 101.
//   · Lose and you are sent back: to trainer 101 if you have ever beaten trainer 100, otherwise to
//     trainer 1. The Tower Tokens you won are yours to keep.
//   · Above 100 an ordinary trainer brings six Pokémon from a list of 196, each on one of that
//     species' known sets, and a Tycoon is one of 64 named Gym Leaders, Elite Four members and
//     Champions with a fixed six. (The sets are on the server: server/src/towersets.ts.)
//   · Tokens per trainer follow the original's table (TOKEN_TABLE), times TOKEN_RATE.
//
// What the sources do NOT give, and is therefore still ours:
//   · the ordinary trainers of floors 1-100 (the published sets are "only accurate above floor
//     100"), so those keep the species pools below, which climb a tier every ten floors;
//   · which of the 64 named Tycoons stands on which floor (towerTycoonIndex: a fixed spread that
//     turns over once a day, so the trainer at the door can be named before the fight);
//   · the ×4 on the token table (the owner's call: the prices are the original's, the rate is ours);
//   · a trainer stands in the middle of the room and you talk to him to fight, and you need six
//     Pokémon of your own to get in the door.
import { TOWER_TYCOON_NAMES } from "./towertycoons";

/** Every Pokémon in the tower fights at 100 — the opponent's, and yours. */
export const TOWER_LEVEL = 100;
/** The opponent always brings six, and you must bring six. */
export const TOWER_TEAM_SIZE = 6;
/** Every 10th trainer is a Tycoon. */
export const BOSS_EVERY = 10;
/** The last trainer. Beating it sets you back to TOWER_LOOP + 1. */
export const TOWER_TOP = 400;
/** Trainers beaten at which the stat growth, the published sets and the soft landing all begin. */
export const TOWER_LOOP = 100;
/** Scales every payout; the prices stay the original's. */
const TOKEN_RATE = 4;
export const isBossRound = (floor: number) => floor > 0 && floor % BOSS_EVERY === 0;

/** The day the Tycoon spread is on (UTC), for towerTycoonIndex. */
export const towerDay = (now: number = Date.now()) => Math.floor(now / 86_400_000);

/** Which named Tycoon (an index into TOWER_TYCOON_NAMES) stands on this floor today. Floors
 *  110-400 only. No two floors share one on the same day: 37 has no factor in common with 64. */
export function towerTycoonIndex(floor: number, day: number): number {
  const n = TOWER_TYCOON_NAMES.length;
  const k = Math.floor(floor / BOSS_EVERY) - (TOWER_LOOP / BOSS_EVERY + 1); // 0 at floor 110
  return (((k * 37 + day * 11 + 5) % n) + n) % n;
}

/** What the trainer in the middle of the room is called on this floor. */
export function towerTrainerName(floor: number, day: number = towerDay()): string {
  if (!isBossRound(floor)) return `Tower Trainer ${floor}`;
  if (floor <= TOWER_LOOP) return `Battle Tower Tycoon ${floor / BOSS_EVERY}`;
  return TOWER_TYCOON_NAMES[towerTycoonIndex(floor, day)];
}

/** How much stronger this floor's Pokémon are than their sets: +1% to every stat for every six
 *  trainers past the 100th. 1 up to floor 105, 1.01 from 106, 1.5 at floor 400. */
export function towerStatBoost(floor: number): number {
  return floor > TOWER_LOOP ? 1 + Math.floor((floor - TOWER_LOOP) / 6) / 100 : 1;
}

/** Where a finished battle leaves the run. `streak` is trainers beaten in a row (the next trainer
 *  is streak + 1); `best` is the highest trainer ever beaten. */
export function towerAfter(streak: number, best: number, won: boolean): { towerStreak: number; towerBest: number } {
  const floor = (streak | 0) + 1;
  if (!won) return { towerStreak: (best | 0) >= TOWER_LOOP ? TOWER_LOOP : 0, towerBest: best | 0 };
  return { towerStreak: floor >= TOWER_TOP ? TOWER_LOOP : floor, towerBest: Math.max(best | 0, floor) };
}

// [last trainer of the band, tokens for an ordinary trainer, tokens for a Tycoon] — the original's
// table, from PPOBuddy's Battle Tower Token Calculator.
const TOKEN_TABLE: [number, number, number][] = [
  [29, 1, 1], [59, 2, 2], [89, 3, 3], [119, 4, 4], [149, 5, 10], [179, 6, 12], [199, 7, 14], [209, 14, 28],
  [239, 16, 30], [269, 18, 30], [299, 20, 30], [329, 22, 30], [359, 24, 30], [389, 26, 30], [TOWER_TOP, 28, 30],
];
/** Tokens for beating trainer `floor`. */
export function towerReward(floor: number): number {
  const band = TOKEN_TABLE.find(([last]) => floor <= last) ?? TOKEN_TABLE[TOKEN_TABLE.length - 1];
  return TOKEN_RATE * (isBossRound(floor) ? band[2] : band[1]);
}

// --- what he looks like ---------------------------------------------------------------
// ⚠ EVERY NAME HERE MUST BE A REAL SHEET in client/public/npcs/. NpcManager SKIPS an NPC whose
// sprite sheet doesn't exist, so a typo doesn't render a wrong-looking trainer — it renders NO
// trainer, and the floor becomes unfightable. (WorldScene falls back to a sheet that certainly
// ships, so a Tycoon whose sheet went missing still appears.)
const TRAINER_SPRITES = ["Black Belt", "Psychic", "Karate Guy 1", "Crush Girl",
  "Super Nerd", "Green Trainer 1", "Green Trainer 2", "Rocker"];
/** The faces the ten numbered Tycoons wear. */
const NUMBERED_TYCOON_SPRITES = ["Blue", "Cynthia", "Diantha", "Lucian"];
/** Sheets whose file name isn't the Tycoon's own name. Eleven of them never had a sheet of their
 *  own: in the original's map files they stand in their Gym or Elite Four room wearing an ordinary
 *  trainer's sprite, and they wear the same one here. */
const SPRITE_ALIAS: Record<string, string> = {
  "Lt. Surge": "Lt Surge", "Shauntal": "Shauntel",
  "Red": "Hoenn Male 1",        // Mt Silver Summit
  "Falkner": "Male 3",          // Violet City Gym
  "Bugsy": "Bug Trainer 1",     // Azalea Town Gym
  "Whitney": "Female 1",        // Goldenrod City Gym
  "Morty": "Old Man 1",         // Ecruteak City Gym
  "Chuck": "Karate Guy 1",      // Cianwood City Gym
  "Jasmine": "Female 1",        // Olivine City Gym
  "Pryce": "Old Man 1",         // Mahogany Town Gym
  "Clair": "Female 3",          // Blackthorn City Gym
  "Will": "Male 3",             // Johto Elite Four F1
  "Karen": "Female 5",          // Johto Elite Four F4
};
export function towerSprite(floor: number, day: number = towerDay()): string {
  if (!isBossRound(floor)) return TRAINER_SPRITES[floor % TRAINER_SPRITES.length];
  if (floor <= TOWER_LOOP) return NUMBERED_TYCOON_SPRITES[(floor / BOSS_EVERY - 1) % NUMBERED_TYCOON_SPRITES.length];
  // "Kanto Gym Leader Misty" → "Misty"; "Sinnoh Gym Leader Crasher Wake" → "Crasher Wake".
  const who = towerTrainerName(floor, day).replace(/^\w+ (Gym Leader|Elite Four Member|Elite Four Champion) /, "");
  return SPRITE_ALIAS[who] ?? who;
}

/** Who is waiting on this floor: what the client needs to stand him in the room. His team is the
 *  server's to pick (server/src/towerbattle.ts). */
export function towerTrainer(floor: number, day: number = towerDay()): { name: string; sprite: string; boss: boolean } {
  return { name: towerTrainerName(floor, day), sprite: towerSprite(floor, day), boss: isBossRound(floor) };
}

// --- the ordinary trainers of floors 1-100 (ours: see the note at the top) -----------------
// Difficulty is the POOL, since the level never moves: early floors are honest but beatable, and
// the last tiers bring the legendaries.
const POOLS: string[][] = [
  // ★ Tier 0 — THE WAY IN. Floors 1-10 are middling and half-evolved: everything up there is still
  // Lv100 and still six-strong, and that alone is a real fight for most teams. The tower used to
  // open straight onto fully-evolved threats, which meant a run that died on floor 6 earned six
  // tokens and the reward curve looked broken when it was really the difficulty that was wrong.
  // The climb has to start somewhere you can actually stand.
  ["raticate", "fearow", "butterfree", "beedrill", "pidgeotto", "golbat", "gloom", "weepinbell",
   "kadabra", "machoke", "graveler", "ponyta", "magneton", "seel", "grimer", "shellder",
   "haunter", "drowzee", "krabby", "voltorb", "cubone", "lickitung", "koffing", "rhyhorn",
   "tangela", "horsea", "goldeen", "staryu", "porygon", "dratini", "dragonair", "wartortle",
   "ivysaur", "charmeleon", "raichu", "sandslash", "parasect", "dugtrio", "persian"],
  // Tier 1 — fully evolved, but the gentle end of it.
  ["raticate", "fearow", "arbok", "sandslash", "parasect", "dugtrio", "persian", "golduck",
   "primeape", "poliwrath", "victreebel", "tentacruel", "rapidash", "slowbro", "farfetchd",
   "dodrio", "dewgong", "muk", "cloyster", "hypno", "kingler", "electrode", "exeggutor"],
  // Tier 2 — the recognisable Kanto/Johto powers.
  ["arcanine", "machamp", "golem", "gengar", "onix", "marowak", "hitmonlee", "hitmonchan",
   "weezing", "rhydon", "kangaskhan", "seaking", "starmie", "jynx", "electabuzz", "magmar",
   "pinsir", "tauros", "gyarados", "lapras", "vaporeon", "jolteon", "flareon", "snorlax",
   "ampharos", "azumarill", "sudowoodo", "espeon", "umbreon", "forretress", "granbull"],
  // Tier 3 — the strong mid-game, plus the first-stage pseudos.
  ["steelix", "scizor", "heracross", "houndoom", "kingdra", "donphan", "porygon2", "hitmontop",
   "miltank", "swampert", "sceptile", "blaziken", "gardevoir", "breloom", "ninjask", "slaking",
   "hariyama", "aggron", "flygon", "altaria", "whiscash", "crawdaunt", "claydol", "cradily",
   "armaldo", "milotic", "banette", "absol", "glalie", "walrein", "shelgon", "metang"],
  // Tier 4 — the pseudos and the genuinely scary.
  ["dragonite", "tyranitar", "salamence", "metagross", "garchomp", "hydreigon", "goodra",
   "lucario", "togekiss", "gliscor", "mamoswine", "weavile", "rotom", "spiritomb", "electivire",
   "magmortar", "gallade", "froslass", "roserade", "honchkrow", "drapion", "toxicroak",
   "lickilicky", "rhyperior", "tangrowth", "yanmega", "dusknoir", "abomasnow", "empoleon",
   "infernape", "torterra", "staraptor", "luxray", "gastrodon"],
  // ★ Tier 5 — floors 51-60. THE LEGENDARIES START. Past the halfway mark an ordinary trainer is
  // no longer just a good team: the birds, the beasts, the Regis and the Lati twins turn up
  // alongside the pseudos. (The BOX legendaries are held back for the last tier — see below.)
  ["dragonite", "tyranitar", "salamence", "metagross", "garchomp", "hydreigon", "volcarona",
   "aegislash", "ferrothorn", "excadrill", "conkeldurr", "togekiss", "lucario", "weavile",
   "articuno", "zapdos", "moltres", "raikou", "entei", "suicune", "regirock", "regice",
   "registeel", "latias", "latios", "cobalion", "terrakion", "virizion", "heatran", "cresselia",
   "azelf", "uxie", "mesprit", "jirachi", "celebi", "manaphy", "shaymin", "victini"],
  // ★ Tier 6 — floor 61 and beyond. THE DEEP TOWER. Now even the ordinary trainers bring the BOX
  // legendaries, and the tower stops pretending to be fair. There is nothing past this — it is
  // where the climb ends up, and it never gets easier.
  ["kyogre", "groudon", "rayquaza", "dialga", "palkia", "giratina", "lugia", "hooh", "mewtwo",
   "xerneas", "yveltal", "zygarde", "reshiram", "zekrom", "kyurem", "darkrai", "genesect",
   "regigigas", "heatran", "landorus", "thundurus", "tornadus", "keldeo", "meloetta",
   "garchomp", "tyranitar", "salamence", "metagross", "dragonite", "hydreigon", "volcarona",
   "aegislash", "greninja", "lucario", "excadrill", "ferrothorn"],
];

/** Which pool this floor draws from: one tier up every ten floors, to the top tier. */
function poolFor(floor: number): string[] {
  return POOLS[Math.min(POOLS.length - 1, Math.floor((floor - 1) / 10))];
}

// --- held items ---------------------------------------------------------------------
// A held item is a bigger jump in strength than any species swap, so they arrive gradually: none
// at all on the first floors, then a couple of utility items, then a full competitive set.
// (No berry items anywhere here — berries were removed from the game.)
const ITEMS_UTILITY = ["Leftovers", "Focus Sash", "Quick Claw", "Bright Powder", "Shell Bell"];
const ITEMS_COMPETITIVE = ["Leftovers", "Life Orb", "Choice Band", "Choice Specs", "Choice Scarf",
  "Focus Sash", "Assault Vest", "Expert Belt", "Rocky Helmet", "Weakness Policy", "Muscle Band",
  "Wise Glasses", "Scope Lens", "Air Balloon", "Black Sludge"];

/** How many of the opponent's six hold an item, and from which shelf.
 *  floors 1-10: none · 11-20: 2 utility · 21-30: 4 competitive · 31+: all six, competitive. */
function itemsFor(floor: number): { count: number; shelf: string[] } {
  if (floor <= 10) return { count: 0, shelf: [] };
  if (floor <= 20) return { count: 2, shelf: ITEMS_UTILITY };
  if (floor <= 30) return { count: 4, shelf: ITEMS_COMPETITIVE };
  return { count: 6, shelf: ITEMS_COMPETITIVE };
}

// A tiny deterministic RNG, so an early floor is always the SAME trainer with the SAME six — walk
// out and come back and he has not changed his team behind your back.
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TowerMon { species: string; level: number; item?: string; }

/** The six an ORDINARY trainer brings on floors 1-100 (not a Tycoon's, and not the published sets
 *  of floor 101 and up: those are the server's, in towersets.ts). Six distinct species from the
 *  floor's pool, all Lv100. */
export function towerEarlyTeam(floor: number): TowerMon[] {
  const rnd = seeded(floor * 2654435761);
  const { count, shelf } = itemsFor(floor);
  const pool = poolFor(floor);
  const team: TowerMon[] = [];
  const used = new Set<string>();
  for (let guard = 0; team.length < TOWER_TEAM_SIZE && guard < 400; guard++) {
    const sp = pool[Math.floor(rnd() * pool.length)];
    if (used.has(sp)) continue;
    used.add(sp);
    team.push({ species: sp, level: TOWER_LEVEL });
  }
  for (let i = 0; i < Math.min(count, team.length) && shelf.length; i++) {
    team[i].item = shelf[Math.floor(rnd() * shelf.length)];
  }
  return team;
}
