import { lleBoost } from "./lle";
// Mining system — the twin of fishing (see fishing.ts). Five pickaxes with level
// requirements + power + double-gem chance; per-rarity rocks with level gates, XP,
// gemstone drops, respawn timers and Pokémon-encounter odds; per-map rock sets; and
// the swing cadence + reward rolls. The server rolls the rewards (server/src/miningbreak.ts).
//
// NUMBERS: level reqs, rock→gemstone mapping, gemstone sell prices, per-map rock sets,
// and the Rare/VeryRare/ExtremelyRare encounter odds are from the user's design docs.
// Values marked (TUNE) are NOT in the recovered originals (they were server-side) and
// are sensible defaults exposed as knobs — safe to retune after playtest.
type Rarity = "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare";

// Overlay offset (px) for the pickaxe sprite below the player anchor — mirrors the
// rod overlay (pickaxe.png shares rod.png's 14×4 @64px layout).
export const MINE_PICK_OY = 14;

// ============================ PICKAXES ======================================
export interface Pickaxe {
  name: string;
  reqLevel: number;        // mining level needed to USE it
  power: number;           // 0–1: wider "good swing" window + more progress per hit
  speedBoost: number;      // fraction faster swing cadence (0.05 = +5%)
  doubleGemChance: number; // chance a break yields 2 gemstones + double XP
  source: string;
}
// Best → worst (so a "best usable" scan prefers stronger pickaxes).
export const PICKAXES: Pickaxe[] = [
  { name: "Master Pickaxe", reqLevel: 100, power: 1.0, speedBoost: 0.05, doubleGemChance: 0.15, source: "Crafted: Steel Pickaxe + Master Ball" },
  { name: "Steel Pickaxe",  reqLevel: 50,  power: 0.8, speedBoost: 0.05, doubleGemChance: 0.10, source: "Crafted: Super Pickaxe + Steel Wire + Metal Coat" },
  { name: "Super Pickaxe",  reqLevel: 20,  power: 0.7, speedBoost: 0.05, doubleGemChance: 0.05, source: "Mining Guru, Cerulean Cave F4 — ₽35,000" },
  { name: "Good Pickaxe",   reqLevel: 5,   power: 0.6, speedBoost: 0.05, doubleGemChance: 0.01, source: "Mining Guru, Turtle Cove — ₽12,000" },
  { name: "Old Pickaxe",    reqLevel: 0,   power: 0.5, speedBoost: 0.05, doubleGemChance: 0.00, source: "Starter — everyone gets one" },
];
export const PICK_BY_NAME: Record<string, Pickaxe> = Object.fromEntries(PICKAXES.map((p) => [p.name, p]));

export const ownsPick = (bag: Record<string, number>, name: string) => (bag[name] ?? 0) > 0;
export function pickUsable(name: string, bag: Record<string, number>, miningLevel: number): boolean {
  const p = PICK_BY_NAME[name];
  return !!p && ownsPick(bag, name) && miningLevel >= p.reqLevel;
}
/** The pickaxe in use: the first one in the bag, as with rods (fishing.ts firstRod). */
export function firstPick(bag: Record<string, number>): Pickaxe | null {
  for (const k of Object.keys(bag)) if (PICK_BY_NAME[k] && bag[k] > 0) return PICK_BY_NAME[k];
  return null;
}
export function bestUsablePick(bag: Record<string, number>, miningLevel: number): Pickaxe | null {
  for (const p of PICKAXES) if (pickUsable(p.name, bag, miningLevel)) return p;
  return null;
}

// ============================ ROCKS =========================================
export type RockRarity = "Red" | "Blue" | "Green" | "Prism" | "Pale" | "Dark" | "Lava" | "Rainbow" | "Gold";

export interface RockDef {
  rarity: RockRarity;
  reqLevel: number;     // mining level to mine it (Gold uses the base rock's req)
  hits: number;         // (TUNE) base good-swings to break; reduced by pickaxe+level
  xp: number;           // middle of xpRange (display)
  xpRange: [number, number]; // mining EXP per break, rolled (×2 on double-gem)
  gem: string;          // gemstone item awarded
  gemCount: number;     // gemstones per break (Lava = 3 Red)
  respawnSec: number;   // middle of respawnRange (display)
  respawnRange: [number, number]; // seconds to replenish, rolled
  encBoost: number;     // encounter category: 1.25 normal, 2 dark/lava, 0 none (gold/rainbow)
  items: boolean;       // can drop bonus items (false for gold/rainbow)
}
// ★ Level, EXP, gemstone and replenish time per rock are the ORIGINAL game's (its Mining guide in
// the community database, read 2026-12-05): e.g. "Red Rock — Mining level required: 1, Exp: 15-30,
// Respawn: ~4 seconds", "Rainbow Rock — 80, Exp: 3000-4000, Respawn: ~20-30 minutes". EXP and the
// timer are rolled inside the range each time (xp / respawnSec are the middles, for display).
// Only `hits` is still ours to tune: the original's swing counts aren't written down anywhere.
export const ROCKS: Record<RockRarity, RockDef> = {
  Red:     { rarity: "Red", reqLevel: 1, hits: 3, xp: 22, xpRange: [15, 30], gem: "Red Gemstone", gemCount: 1, respawnSec: 4, respawnRange: [4, 4], encBoost: 1.25, items: true },
  Blue:    { rarity: "Blue", reqLevel: 10, hits: 3, xp: 47, xpRange: [40, 55], gem: "Blue Gemstone", gemCount: 1, respawnSec: 5, respawnRange: [4, 7], encBoost: 1.25, items: true },
  Green:   { rarity: "Green", reqLevel: 20, hits: 4, xp: 105, xpRange: [90, 120], gem: "Green Gemstone", gemCount: 1, respawnSec: 13, respawnRange: [13, 13], encBoost: 1.25, items: true },
  Prism:   { rarity: "Prism", reqLevel: 35, hits: 4, xp: 195, xpRange: [170, 220], gem: "Prism Gemstone", gemCount: 1, respawnSec: 26, respawnRange: [25, 28], encBoost: 1.25, items: true },
  Pale:    { rarity: "Pale", reqLevel: 50, hits: 5, xp: 405, xpRange: [330, 480], gem: "Pale Gemstone", gemCount: 1, respawnSec: 50, respawnRange: [45, 55], encBoost: 1.25, items: true },
  Dark:    { rarity: "Dark", reqLevel: 65, hits: 6, xp: 175, xpRange: [150, 200], gem: "Dark Gemstone", gemCount: 1, respawnSec: 150, respawnRange: [120, 180], encBoost: 2, items: true },
  Lava:    { rarity: "Lava", reqLevel: 65, hits: 6, xp: 825, xpRange: [750, 900], gem: "Red Gemstone", gemCount: 3, respawnSec: 210, respawnRange: [180, 240], encBoost: 2, items: true },
  Rainbow: { rarity: "Rainbow", reqLevel: 80, hits: 7, xp: 3500, xpRange: [3000, 4000], gem: "Rainbow Gemstone", gemCount: 1, respawnSec: 1500, respawnRange: [1200, 1800], encBoost: 0, items: false },
  // A Gold rock appears in place of another (1 in 200) and replenishes on THAT rock's timer, so
  // its own respawn numbers are never used (see resolveMineReward / breakRock).
  Gold:    { rarity: "Gold", reqLevel: 1, hits: 4, xp: 900, xpRange: [800, 1000], gem: "Gold Gemstone", gemCount: 1, respawnSec: 4, respawnRange: [4, 4], encBoost: 0, items: false },
};
const between = ([lo, hi]: [number, number], rnd: () => number) => lo + Math.floor(rnd() * (hi - lo + 1));
/** Mining EXP for breaking one rock, before the double-gem ×2 and the Altar. */
export const rollMiningXp = (rarity: RockRarity, rnd: () => number = Math.random): number => between(ROCKS[rarity].xpRange, rnd);
/** Seconds until a broken rock is back. */
export const rollRespawnSec = (rarity: RockRarity, rnd: () => number = Math.random): number => between(ROCKS[rarity].respawnRange, rnd);
// Extra respawn (sec) when a Pokémon was in the rock. The original's: "there is a longer respawn
// time following a pokemon encounter compared to if you had a gemstone. This is designed to give
// you the time to battle the Pokemon." It gives no figure; half a minute is ours.
export const ENCOUNTER_RESPAWN_BONUS = 30;
/** "Elite Pokemon give increased mining/fishing experience": an Elite out of a rock or on the
 *  line pays that rock's or that hook's EXP twice. The original gives no figure; ×2 is ours. */
export const ELITE_SKILL_XP_MULT = 2;
/** An Elite "will give more experience/money/drops" (the original's guide, which gives no figure for
 *  the EXP or the money; these are ours). Its drops: wildroll.ts eliteDrops. */
export const ELITE_EXP_MULT = 1.5;
export const ELITE_MONEY_MULT = 1.5;

/** The typical mining EXP of a rock (the middle of its range). The player's level no longer
 *  changes it: in the original a rock paid what it paid. Rolled per break by rollMiningXp. */
export function miningXp(rarity: RockRarity, _miningLevel?: number): number {
  return ROCKS[rarity].xp;
}

// Gemstone sell prices at a Mining Vendor (from spec).
export const GEM_SELL: Record<string, number> = {
  "Red Gemstone": 50, "Blue Gemstone": 100, "Green Gemstone": 200, "Prism Gemstone": 400,
  "Pale Gemstone": 550, "Dark Gemstone": 900, "Rainbow Gemstone": 20000, "Gold Gemstone": 1500,
};

// Gold Rush: any rock except Rainbow has a small chance to replenish as GOLD. Base
// 1/200 (spec); a much higher chance while a Gold Rush is active on the map. (TUNE rush %)
export const GOLD_BASE_CHANCE = 1 / 200;
export const GOLD_RUSH_CHANCE = 0.6;
/** Should this replenishing rock come back Gold? Rainbow never converts. */
export function rollGold(base: RockRarity, goldRushActive: boolean): boolean {
  if (base === "Rainbow" || base === "Gold") return false;
  return Math.random() < (goldRushActive ? GOLD_RUSH_CHANCE : GOLD_BASE_CHANCE);
}

// The mining level a rock demands to be mined (Gold keeps the base rock's requirement).
export function rockReqLevel(rarity: RockRarity, goldBase?: RockRarity): number {
  if (rarity === "Gold" && goldBase) return ROCKS[goldBase].reqLevel;
  return ROCKS[rarity].reqLevel;
}

// ======================= SWING CADENCE / HARDNESS ===========================
// Swing cadence (ms) — lower = faster. Scales down with mining level and the
// pickaxe's speed boost, floored so it never goes non-positive. Mirrors fishingSpeedMs.
export function mineSpeedMs(miningLevel: number, pick: Pickaxe): number {
  const base = 1400 - miningLevel * 6;
  return Math.max(300, Math.round(base * (1 - pick.speedBoost)));
}
// Effective good-swings to break a rock: base hardness minus pickaxe strength and a
// small level bonus, so better gear + higher level = fewer swings. Min 1.
export function rockHits(def: RockDef, miningLevel: number, pick: Pickaxe): number {
  const gearCut = Math.round(pick.power * 3);          // Old 2 … Master 3
  const levelCut = Math.floor(miningLevel / 30);       // −1 per 30 levels
  return Math.max(1, def.hits - gearCut - levelCut + 1);
}

// ============================ ENCOUNTERS ====================================
// Species pools per tier (from spec). Levels come from the map's wild band; Regis are
// fixed. Regis (Legendary) require mining level 75+.
export const MINE_ENCOUNTERS: Record<Rarity | "Legendary", string[]> = {
  Common: ["geodude", "graveler", "golem", "diglett", "dugtrio"],
  Uncommon: ["sandshrew", "sandslash"],
  Rare: ["dwebble", "magcargo", "marowak", "aron"],
  VeryRare: ["carbink", "baltoy", "nosepass", "lunatone", "solrock", "phanpy", "drilbur", "trapinch"],
  ExtremelyRare: ["onix", "machamp", "rhydon", "bonsly", "hippopotas", "sandile"],
  Legendary: ["regirock", "regice", "registeel"],
};
export const LEGEND_MIN_LEVEL = 75; // mining level to encounter Regis

// Per-mine encounter odds by rock category (final rates from the RTF; Common/Uncommon
// are (TUNE) — not in the RTF). Honey multiplies each chance ×1.25 (matches the RTF's
// honey column, e.g. 1/48 → 1/38.4). Legendary is separate (level-gated, gold-rush ×2).
type TierRates = Record<Rarity, number>;
// Rare / Very Rare / Extremely Rare are the original's guide's figures: normal rocks "1/48, 1/480,
// 1/4000", Dark and Lava rocks "1/30, 1/300, 1/2,500" (with Honey 1/38.4 … and 1/24 …, i.e. x1.25).
// Common and Uncommon are not given anywhere (ours).
const NORMAL_RATES: TierRates = { Common: 1 / 10, Uncommon: 1 / 24, Rare: 1 / 48, VeryRare: 1 / 480, ExtremelyRare: 1 / 4000 };
const DARKLAVA_RATES: TierRates = { Common: 1 / 6.25, Uncommon: 1 / 15, Rare: 1 / 30, VeryRare: 1 / 300, ExtremelyRare: 1 / 2500 };
const LEGEND_RATE = 1 / 20000; // base per-mine Regi chance at level 75+ (the owner's figure; the original's is 1/75,000)
const TIER_ORDER: Rarity[] = ["ExtremelyRare", "VeryRare", "Rare", "Uncommon", "Common"];

export interface MineEncounter { species: string; tier: Rarity | "Legendary"; }
/** Roll whether this mine yields a wild Pokémon (rarest tier first). Returns null for
 *  no encounter, gold/rainbow rocks, or when odds miss. */
export function rollMineEncounter(opts: {
  def: RockDef; miningLevel: number; honey: boolean; goldRush: boolean;
  /** The miner's LLE per Regi (shared lle.ts): each one's odds grow with its own counter. */
  lle?: Record<string, number>;
}): MineEncounter | null {
  const { def, miningLevel, honey, goldRush } = opts;
  if (def.encBoost === 0) return null; // gold/rainbow: ore only
  const honeyMult = honey ? 1.25 : 1;
  // Legendary first — level-gated, not affected by the 1.25/2 rock boost, ×2 in a rush.
  if (miningLevel >= LEGEND_MIN_LEVEL) {
    // One roll per Regi, each at a third of the rate and boosted by its own LLE. With no LLE this
    // is the old single roll and an even pick, to within a rounding error.
    const each = (LEGEND_RATE / MINE_ENCOUNTERS.Legendary.length) * honeyMult * (goldRush ? 2 : 1);
    const from = Math.floor(Math.random() * MINE_ENCOUNTERS.Legendary.length); // no Regi always rolls first
    for (let k = 0; k < MINE_ENCOUNTERS.Legendary.length; k++) {
      const sp = MINE_ENCOUNTERS.Legendary[(from + k) % MINE_ENCOUNTERS.Legendary.length];
      if (Math.random() < each * lleBoost(opts.lle?.[sp] ?? 0)) return { species: sp, tier: "Legendary" };
    }
  }
  const rates = def.encBoost >= 2 ? DARKLAVA_RATES : NORMAL_RATES;
  for (const tier of TIER_ORDER) {
    if (Math.random() < rates[tier] * honeyMult) return { species: pick(MINE_ENCOUNTERS[tier]), tier };
  }
  return null;
}
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

// ============================ REWARDS =======================================
// Bonus items a mine can drop (besides the gemstone), for rocks with items=true. Rarer
// rocks pull from richer pools. (TUNE — original item odds were server-side.)
export const MINE_ITEM_CHANCE = 0.06; // per successful mine, scaled by rarity below
const COMMON_ITEMS = ["Revive"]; // the original's finds were Revives and evolution stones (shards are rolled apart)
const MID_ITEMS = ["Revive", "Max Revive", "Fire Stone", "Water Stone", "Leaf Stone", "Thunder Stone", "Sun Stone", "Moon Stone"];
// The original's list of mining finds: "Revive, Max Revive, … Dawn, Moon, Dusk, Shiny, Thunder, Water,
// Leaf, Fire, Sun" stones. The richer rocks can give all nine.
const RICH_ITEMS = ["Max Revive", "Dusk Stone", "Dawn Stone", "Shiny Stone", "Moon Stone", "Fire Stone", "Water Stone", "Leaf Stone", "Thunder Stone", "Sun Stone"];
// Fossil shards by rock, the original's: "Dome, Amber and Helix shards are from any rock. Claw,
// Root, Armor, Skull, Cover, Plume, Sail, Jaw shards are confirmed to come from Dark rocks+".
// A Gold rock is ore only. The odds are not written down anywhere: these are ours.
const ANY_ROCK_SHARDS = ["Helix Shard", "Dome Shard", "Amber Shard"];
const DARK_ROCK_SHARDS = ["Claw Shard", "Root Shard", "Armor Shard", "Skull Shard", "Cover Shard", "Plume Shard", "Sail Shard", "Jaw Shard"];
const DARK_PLUS = new Set<RockRarity>(["Dark", "Lava", "Rainbow"]);
export const ANY_ROCK_SHARD_RATE = 1 / 25;
export const DARK_ROCK_SHARD_RATE = 1 / 10;
/** The shards one broken rock gives: each one it can hold rolls on its own. */
export function rollRockShards(rarity: RockRarity, mult = 1, rnd: () => number = Math.random): string[] {
  if (rarity === "Gold") return [];
  const out = ANY_ROCK_SHARDS.filter(() => rnd() < ANY_ROCK_SHARD_RATE * mult);
  if (DARK_PLUS.has(rarity)) out.push(...DARK_ROCK_SHARDS.filter(() => rnd() < DARK_ROCK_SHARD_RATE * mult));
  return out;
}

/** Roll a bonus item (or null). `blessing` scales the chance (Drop Rate Blessing ×1.2 ·
 *  Greed Charm ×2, worked out by the caller, miningbreak.ts). Shards are separate (rollRockShards). */
export function rollMineItem(def: RockDef, blessing = 1): string | null {
  if (!def.items) return null;
  const chance = MINE_ITEM_CHANCE * (def.reqLevel >= 50 ? 1.6 : def.reqLevel >= 20 ? 1.2 : 1) * blessing;
  if (Math.random() >= chance) return null;
  const pool = def.reqLevel >= 50 ? RICH_ITEMS : def.reqLevel >= 20 ? MID_ITEMS : COMMON_ITEMS;
  return pick(pool);
}

// ======================= PER-MAP ROCK SETS ==================================
// Which rock rarities appear in each mining area (from the user's per-map image; the Lava at Spear
// Pillar, Mewtwo's Lair, Whirl Islands B3 and the Rainbow on Unova's Victory Road are from
// PPOBuddy's Mining guide, which lists them and the image did not).
// Keyed by AREA name; a map matches if its name starts with / contains the key (our
// maps split areas into sub-maps, e.g. "Mt Moon E1"/"Mt Moon Main"). Store all regions;
// only maps that exist in-game will actually spawn rocks. Kanto is live now.
export const MINING_AREAS: Record<string, RockRarity[]> = {
  // --- Kanto ---
  "Mt Moon": ["Red", "Blue", "Green"],
  "Diglett's Cave": ["Red", "Blue"], "Digletts Cave": ["Red", "Blue"],
  "Rock Tunnel": ["Red", "Blue", "Green"],
  "Seafoam Island": ["Red", "Blue", "Green", "Prism"], // its maps are "Seafoam Island F1"… (no s)
  "Hellfire Cavern": ["Red", "Blue", "Green", "Prism", "Pale", "Lava"],
  "Turtle Cove": ["Red", "Blue", "Green", "Prism"],
  "Victory Road": ["Red", "Blue", "Green", "Prism", "Pale", "Dark"],
  "Cerulean Cave": ["Blue", "Green", "Prism", "Pale", "Dark"],
  "Mewtwo's Lair": ["Dark", "Lava"],
  // --- Johto ---
  "Ember Cave": ["Lava"],
  "Dark Cave": ["Red", "Blue", "Green", "Prism", "Pale", "Dark"],
  "Dragon's Den": ["Blue", "Green", "Prism", "Pale"], "Dragons Den": ["Blue", "Green", "Prism", "Pale"],
  "Mossy Cave": ["Green", "Prism", "Pale", "Dark"],
  "Whirl Islands B3": ["Pale", "Dark", "Lava"],
  // --- Hoenn ---
  "Mt Silver Cave": ["Lava"], "Mt Silver": ["Lava"],
  "Ancient Cave R3": ["Lava"],
  "Ancient Dungeon": ["Prism", "Pale", "Dark", "Rainbow"],
  // --- Sinnoh ---
  "Oreburgh Cave": ["Green", "Prism"], "Oreburgh Gate": ["Green", "Prism"],
  "Deep Oreburgh Mine": ["Green", "Prism", "Pale", "Dark"],
  "Sinnoh Underground": ["Blue", "Prism", "Pale", "Dark", "Rainbow"],
  "Mt Coronet": ["Red", "Blue", "Green", "Prism", "Pale", "Dark"], "Mt. Coronet": ["Red", "Blue", "Green", "Prism", "Pale", "Dark"],
  "Celestic Ruins": ["Green", "Prism", "Pale"],
  "Spear Pillar": ["Green", "Prism", "Pale", "Dark", "Lava", "Rainbow"],
  "Sinnoh Safari Zone": ["Rainbow"],
  "Stark Mountain": ["Pale", "Dark", "Lava", "Rainbow"],
  // --- Unova ---
  "Relic Passage": ["Blue", "Green", "Prism", "Pale", "Dark"], "Relic Passages": ["Blue", "Green", "Prism", "Pale", "Dark"],
  "Clay Tunnel": ["Red", "Green", "Prism", "Pale", "Dark"],
  "Twist Mountain": ["Blue", "Prism", "Pale", "Dark", "Rainbow"],
  "Giant Chasm": ["Green", "Prism", "Pale", "Dark"],
  "Deep Giant Chasm": ["Pale", "Dark", "Rainbow"],
  "Reversal Mountain": ["Red", "Prism", "Pale", "Dark", "Rainbow"],
  "Unova Victory Road": ["Prism", "Pale", "Dark", "Rainbow"],
  "Water Temple": ["Dark", "Rainbow"],
};
// Longest key first so "Deep Oreburgh Mine" wins over "Oreburgh…", etc.
const AREA_KEYS = Object.keys(MINING_AREAS).sort((a, b) => b.length - a.length);
/** The rock set for a map (by name match), or null if it isn't a mining area. */
export function areaRocks(mapName: string): RockRarity[] | null {
  for (const key of AREA_KEYS) if (mapName === key || mapName.startsWith(key + " ") || mapName.includes(key)) return MINING_AREAS[key];
  return null;
}

// Maps where a Gold Rush event can occur (spec), in every region. Which of them it may pick NOW is
// decided by which regions are open: server goldrushareas.ts. Nothing to change here when a region opens.
export const GOLD_RUSH_MAPS = ["Mt Moon", "Rock Tunnel", "Seafoam Island", "Hellfire Cavern", "Victory Road", "Cerulean Cave", "Mossy Cave", "Dark Cave", "Mt Coronet"];

// Lava rocks require mining level 65 and appear only on these maps (spec).
export const LAVA_MAPS = ["Hellfire Cavern", "Ember Cave", "Mt Silver Cave", "Ancient Cave R3", "Stark Mountain", "Mewtwo's Lair", "Whirl Islands B3", "Spear Pillar"];
