import { isLegendary, ROAMING_LEGENDARIES, HOENN_ROUTES, SINNOH_ROUTES, FARAWAY_ISLANDS, utcDayNumber, dailyRoamMap, LEGENDARY_SPAWNS, FISHING_LEGENDARIES, type RoamingLegendary, type LegendarySpawn } from "@pn/shared";
export { ROAMING_LEGENDARIES, HOENN_ROUTES, SINNOH_ROUTES, FARAWAY_ISLANDS, utcDayNumber, dailyRoamMap, LEGENDARY_SPAWNS, FISHING_LEGENDARIES };
export type { LegendarySpawn };
export type { RoamingLegendary };
// Pokedex data (Showdown-format `dex.json`) + wild encounter tables.
// The original encounter tables were server-side, so we define our own here,
// keyed by region and method (grass / surf / fish).

export interface Species {
  num: number;
  name: string;
  types: string[];
  baseStats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  heightm?: number;
  weightkg?: number;
  abilities?: Record<string, string>;
  evos?: string[]; // forms this can evolve INTO (display names)
  // Evolution condition — stored on the EVOLVED form (how it's reached from `prevo`):
  prevo?: string;
  evoType?: string; // level | levelHold | levelMove | levelExtra | useItem | trade | other  | levelFriendship (happiness, see shared happiness.ts)
  evoLevel?: number;
  evoItem?: string;
  evoMove?: string;
  evoCondition?: string;
}

let dex: Record<string, Species> = {};
let dexOrdered: { key: string; sp: Species }[] = [];
// Pokedex extras (loaded from the original game files).
let descriptions: Record<string, string> = {};
let dexmoves: Record<string, [number, string][]> = {};
let nameToKey: Record<string, string> = {}; // species display name (lower) -> base key
let prevoMap: Record<string, string> = {}; // key -> the key that evolves into it
let baseExpByNum: Record<number, number> = {}; // national dex # -> canonical base experience yield
let evYieldByNum: Record<string, Partial<Record<EvStat, number>>> = {}; // national dex # -> EVs given (mainline)

export async function loadDex() {
  dex = await fetch("/data/dex.json", { cache: "no-cache" }).then((r) => r.json());
  // One entry per national-dex number — prefer the base form (shortest key,
  // since alternate forms like "venusaurmega" extend the base key).
  const byNum = new Map<number, { key: string; sp: Species }>();
  for (const [key, sp] of Object.entries(dex)) {
    if (!(sp.num > 0 && sp.num < 10000)) continue;
    const cur = byNum.get(sp.num);
    if (!cur || key.length < cur.key.length) byNum.set(sp.num, { key, sp });
  }
  dexOrdered = [...byNum.values()].sort((a, b) => a.sp.num - b.sp.num);

  // Pokedex extras: descriptions + (gen-7) level-up moves.
  let enc: Record<string, AreaTable>;
  [descriptions, dexmoves, enc, baseExpByNum, evYieldByNum] = await Promise.all([
    fetch("/data/descriptions.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    fetch("/data/dexmoves.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    fetch("/data/encounters.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    fetch("/data/baseexp.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    fetch("/data/evyield.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
  ]);
  AREA_TABLES = enc;

  // name -> base key (shortest key wins), then derive prevo links from evos.
  nameToKey = {};
  for (const { key, sp } of dexOrdered) nameToKey[sp.name.toLowerCase()] = key;
  prevoMap = {};
  for (const [key, sp] of Object.entries(dex)) {
    for (const evoName of sp.evos ?? []) {
      const ek = nameToKey[String(evoName).toLowerCase()];
      if (ek && !prevoMap[ek]) prevoMap[ek] = key.toLowerCase();
    }
  }
}

/** Pokedex flavor text for a species (empty string if none). */
export function dexDescription(key: string): string {
  return descriptions[key.toLowerCase()] ?? "";
}

/** Level-up moves [[level, "Move Name"], ...] for a species (gen-7 movepool). */
export function dexMoves(key: string): [number, string][] {
  return dexmoves[key.toLowerCase()] ?? [];
}

type EvStat = "hp" | "atk" | "def" | "spa" | "spd" | "spe";

/** How many pre-evolutions a species has (0 = base/single, 1 = once-evolved, 2 = twice). */
function prevoDepth(key: string): number {
  let k = key.toLowerCase();
  const seen = new Set<string>();
  let d = 0;
  while (prevoMap[k] && !seen.has(k)) { seen.add(k); k = prevoMap[k]; d++; }
  return d;
}

/** EVs given when a WILD Pokémon of this species is defeated: the mainline yields, as in the
 *  original game. Server twin: progression.ts evYields. */
export function evYields(key: string): { stat: EvStat; amount: number }[] {
  const sp = dex[key.toLowerCase()];
  if (!sp?.baseStats) return [];
  const STATS: EvStat[] = ["hp", "atk", "def", "spa", "spd", "spe"];
  // The original game gave the mainline yields (its EV guide: "defeating Paras rewards 1 Attack
  // EV"); data/evyield.json has them by national dex number, so every form shares its species'.
  const known = evYieldByNum[String((sp as any).num)];
  if (known) return STATS.filter((s) => (known[s] ?? 0) > 0).map((stat) => ({ stat, amount: known[stat] ?? 0 }));
  // No data for this species (newer than the table): the old made-up rule, so it still gives something.
  const bs = sp.baseStats as unknown as Record<EvStat, number>;
  const stat = STATS.reduce((a, b) => (bs[b] > bs[a] ? b : a), "hp" as EvStat);
  return [{ stat, amount: prevoDepth(key) === 0 ? 1 : 2 }];
}

/** Canonical base-experience yield of a species (the mainline `b` value that drives
 *  battle EXP). Keyed by national dex #, so every form of a species shares its base
 *  value. Falls back to 64 for anything without data (e.g. CAP/fan species). */
export function baseExpYield(key: string): number {
  const sp = dex[key.toLowerCase()];
  const be = sp ? baseExpByNum[sp.num] : undefined;
  return be ?? 64;
}

/** Evolution line as base-form keys in order, e.g. ["squirtle","wartortle","blastoise"]. */
export function evoChain(key: string): string[] {
  let base = key.toLowerCase();
  const seen = new Set<string>();
  while (prevoMap[base] && !seen.has(base)) { seen.add(base); base = prevoMap[base]; }
  const chain: string[] = [];
  const walk = (k: string) => {
    if (chain.includes(k)) return;
    chain.push(k);
    const first = dex[k]?.evos?.[0];
    const ek = first ? nameToKey[first.toLowerCase()] : undefined;
    if (ek) walk(ek);
  };
  walk(base);
  return chain;
}

export function species(key: string): Species | undefined {
  return dex[key.toLowerCase()];
}

/** Resolve a species key to its overworld-follower sheet identity: national-dex
 *  number + alt-form index. The form index is the forme's position in the base
 *  species' `formeOrder` (0 = base, N = the `<num>_<N>` follow sheet). */
export function followerForm(key: string): { num: number; form: number } | null {
  const sp = dex[key.toLowerCase()] as any;
  if (!sp || !sp.num) return null;
  const baseName: string | undefined = sp.baseSpecies;
  if (!baseName) return { num: sp.num, form: 0 }; // a base species
  const base = dex[nameToKey[baseName.toLowerCase()]] as any;
  const order: string[] = base?.formeOrder ?? [];
  const idx = order.indexOf(sp.name);
  return { num: sp.num, form: idx > 0 ? idx : 0 };
}

/** National-dex-ordered list (real species only), for the Pokedex. */
export function dexList(): { key: string; sp: Species }[] {
  return dexOrdered;
}

/** Simplified max-HP from base stats + level (good enough pre-IV/EV). */
export function maxHpFor(key: string, level: number): number {
  const s = species(key);
  const base = s?.baseStats.hp ?? 40;
  if (base === 1) return 1; // Shedinja
  return Math.floor((2 * base * level) / 100) + level + 10;
}

/** Real stat value from base + IV (0-31) + EV (0-252), at a level. */
export function realStat(base: number, iv: number, ev: number, level: number, isHp: boolean): number {
  if (isHp && base === 1) return 1; // Shedinja: always 1 HP (server twin: progression.ts realStat)
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  return isHp ? core + level + 10 : core + 5;
}

export type Method = "grass" | "surf" | "fish";

// Original-game rarity tiers (recovered from the original game's client). The
// `/pokemon` command groups an area's wild Pokemon by these, and they also set
// the relative odds a slot is rolled (RARITY_WEIGHT).
export type Rarity = "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare";
export const RARITY_ORDER: Rarity[] = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"];
export const RARITY_LABEL: Record<Rarity, string> = {
  Common: "Common",
  Uncommon: "Uncommon",
  Rare: "Rare",
  VeryRare: "Very Rare",
  ExtremelyRare: "Extremely Rare",
};
const RARITY_WEIGHT: Record<Rarity, number> = { Common: 35, Uncommon: 20, Rare: 10, VeryRare: 4, ExtremelyRare: 1 };

export interface EncSlot {
  species: string; // dex key (lowercase). Unknown keys are skipped at runtime.
  min: number;
  max: number;
  rarity: Rarity;
}
type AreaTable = Partial<Record<Method, EncSlot[]>>;

// Per-AREA tables, keyed by map name. The original game's per-map encounter
// lists were SERVER-SIDE and aren't in the recovered files, so these use
// canonical Gen-1 spreads with the original's rarity tiers. Areas not listed
// here fall back to the region default below. Extend freely as more areas are
// dialed in — `/pokemon` and the actual wild rolls both read these, so they can
// never disagree.
// Loaded from /data/encounters.json (imported from the original per-map encounter
// lists). Keyed by map name. The levels in the file are by evolution stage and are only used where no level band
// is given: the server rolls wild levels from the location's band (server/src/encounter.ts).
let AREA_TABLES: Record<string, AreaTable> = {};

/** The slots that can spawn in an area, faithful to the authoritative encounter list
 *  (`encounters.json`, generated from pokemonencounters.rtf). Resolution:
 *   • the map's OWN table for this method, if listed; else
 *   • nothing, on land and in water alike. The list has no default for either.
 *     ⚠ Until 2026-12-27 water had one: the list's "Wild Pokemon Spawns(Fishing)" and
 *     "(Surfing)" lines were read as a default for every water tile. They are Dragonspiral
 *     Tower 1F's own water lists (they follow its land list), so Route 1's pond offered
 *     Dragonite and Salamence. Found by the owner.
 *  Unknown species (keys not in the dex) are filtered so a bad key never crashes a battle. */
let _alteringTable: (() => EncSlot[]) | null = null;
/** The Altering Cave builds its table fresh each day rather than reading one out of
 *  encounters.json — it is the one map whose roster CHANGES. alteringcave.ts registers it here
 *  (rather than importing it, which would be a cycle: alteringcave already imports this module). */
export function setAlteringTableProvider(fn: () => EncSlot[]) { _alteringTable = fn; }

let _contestTable: ((method: Method) => EncSlot[]) | null = null;
/** The Fishing Contest's lake: its pool changes with each contest and is the server's to say
 *  (fishcontest.ts registers it, like the Altering Cave's above). */
export function setContestTableProvider(fn: (method: Method) => EncSlot[]) { _contestTable = fn; }

function resolveTable(area: string, _region: string, method: Method): EncSlot[] {
  if (area === "Angler's Lake" && _contestTable) return _contestTable(method).filter((s) => species(s.species));
  // ⚠ THE CAVE IS NOT IN encounters.json, and never was. Without this it resolves to NOTHING and
  // rollEncounter bails — which is exactly why 90% of its rolls used to give no Pokémon at all.
  if (area === "Altering Cave" && _alteringTable) return _alteringTable().filter((s) => species(s.species));
  const areaSlots = AREA_TABLES[area]?.[method];
  return (areaSlots ?? []).filter((s) => species(s.species));
}
/** Is anything wild listed here for this method? (Water with no list holds nothing: fishing says so.) */
export function hasWild(area: string, region: string, method: Method): boolean {
  return resolveTable(area, region, method).length > 0;
}

export interface WildRoll {
  species: string;
  level: number;
  shiny: boolean;
  elite: boolean;
  rarity: Rarity;
}

// --- [E] ELITE Pokémon -----------------------------------------------------------------------
// A rare wild VARIANT, exactly parallel to a shiny — in the original's battle payload the `elite`
// flag sits right beside `shiny` (Game/Battle/ReconnectData.cs). It has nothing to do with the
// Elite Four; they merely share a word, which is how Elite Tokens ended up being paid out for
// beating the League by mistake.
//
// An Elite is NOT stronger. What it is worth is:
//   · Elite Tokens on defeat OR catch — the Elite Shop's only source
//   · caught, its IVs are rolled with a FLOOR: 10-31 instead of 0-31, on every stat
export const ELITE_RATE = 50;                // 1 in 50 encounters (was 1/200 — the Elite Shop's
                                             // prices are steep and 1/200 made them a lifetime away)
export const ELITE_IV_FLOOR = 10;            // caught: no IV below this
export function rollElite(): boolean {
  return Math.random() < 1 / ELITE_RATE;
}
/** Elite Tokens an Elite pays — by how rare the Pokémon itself was. */
export const ELITE_TOKENS_BY_RARITY: Record<Rarity, number> = {
  Common: 1, Uncommon: 2, Rare: 3, VeryRare: 5, ExtremelyRare: 10,
};
export const eliteTokens = (rarity?: string): number =>
  ELITE_TOKENS_BY_RARITY[(rarity as Rarity)] ?? 1;

// Base shiny odds = 1 / SHINY_RATE. `mult` stacks boosts (Shiny Charm/Egg ×1.25 held,
// GM ×1.2, Shiny Lure ×1.25 map, x2 event ×2) — higher mult = more likely.
export const SHINY_RATE = 1024;
export function rollShiny(mult = 1): boolean {
  return Math.random() < (1 / SHINY_RATE) * mult;
}

// Absolute per-encounter tier chances (the rarest that hits wins; Common is the
// fallback). Tuned softer than the original. `encMult` boosts every non-Common tier.
const TIER_RATE: Record<Exclude<Rarity, "Common">, number> = {
  Uncommon: 0.20, Rare: 1 / 30, VeryRare: 0.01, ExtremelyRare: 1 / 800,
};
const TIER_CASCADE: Exclude<Rarity, "Common">[] = ["ExtremelyRare", "VeryRare", "Rare", "Uncommon"];

// --- Wild LEGENDARY encounters (stored for later; currently EMPTY = none spawn). ---
// Fill this map with which legendaries spawn on which maps + their level range, and
// they'll roll at LEGENDARY_RATE (boosted) ahead of the normal tier cascade. The server
// still flags them legendary (Dex tags) for the purple global notice + 10× money.
export const LEGENDARY_RATE = 1 / 10000;
// --- CATCH LEVEL CAP ---------------------------------------------------------------------------
// A Pokémon caught above this comes to you AT this level. Catch it at Lv1-40 and it is yours at the
// level you found it; catch it at Lv41+ and it arrives at Lv40.
//
// The point is that there is always somewhere to grow. Without it, the fastest route to a strong
// team is to walk into a high-level route and throw balls — the catching does the levelling for
// you, and every Pokémon you ever raised was wasted effort.
//
// ⚠ The wild Pokémon still FIGHTS at its real level. Only what you take home is capped — so a Lv67
// Dragonite is still a Lv67 fight, and beating it still pays Lv67 EXP.
export const CATCH_LEVEL_CAP = 40;
/** The level a caught Pokémon actually joins your party at. */
export const caughtLevel = (wildLevel: number) => Math.min(CATCH_LEVEL_CAP, Math.max(1, wildLevel | 0));

export const LEGENDARY_LEVEL = 60; // wild legendaries spawn at level 60 unless overridden below
/** Legendaries that spawn at their OWN level rather than the usual 60. */
// Empty on purpose (user's call, 2026-12-08): EVERY wild legendary is Lv60, Mew, Mewtwo and the Kanto
// birds included (they were Lv50). The original had them all at Lv85; the user chose 60. The maps with
// the Spear Pillar rules (isBoostedWorld) still put their wilds at Lv100, as the original did.
const LEGENDARY_LEVEL_BY_SPECIES: Record<string, number> = {};
/** The level a wild legendary spawns at. */
export const legendaryLevel = (species: string) =>
  LEGENDARY_LEVEL_BY_SPECIES[(species || "").toLowerCase()] ?? LEGENDARY_LEVEL;
export const LEGENDARY_ENCOUNTERS: Record<string, { species: string; min: number; max: number }[]> = {
  // e.g. "Cerulean Cave F4": [{ species: "mewtwo", min: 70, max: 70 }],
};

// (The gated wild-legendary spawns, LEGENDARY_SPAWNS, live in shared/legendaries.ts: the server
// checks a wild legendary against the same list. Re-exported at the top of this file.)

// Daily ROAMING legendaries — the day's location rotates at 0:00 UTC and is computed
// deterministically, so every player worldwide agrees without a server round-trip. Requires
// the matching Ticket in the bag (granted by the region Champion; the ticket also reveals the
// location). Latias/Latios roam Hoenn routes; the lake trio Sinnoh routes; Mew the Faraway Isles.
// Egg tier → a random species that appears at that encounter rarity anywhere (for the tiered
// Eggs). Pools are aggregated once from the loaded encounter tables.
let _eggPools: Partial<Record<Rarity, string[]>> | null = null;
/** EVERY species that appears at this rarity ANYWHERE in the game. Aggregated once from the loaded
 *  encounter tables. Feeds the tiered Eggs, and the Altering Cave's daily roster — which is drawn
 *  from exactly this: "any of them from the category". */
export function speciesAtRarity(rarity: Rarity): string[] {
  if (!_eggPools) {
    const seen: Partial<Record<Rarity, Set<string>>> = {};
    _eggPools = {};
    for (const area of Object.values(AREA_TABLES)) {
      for (const slots of Object.values(area)) {
        for (const s of (slots ?? [])) {
          (seen[s.rarity] ??= new Set()); (_eggPools[s.rarity] ??= []);
          if (!seen[s.rarity]!.has(s.species)) { seen[s.rarity]!.add(s.species); _eggPools[s.rarity]!.push(s.species); }
        }
      }
    }
  }
  return _eggPools[rarity] ?? [];
}
export function randomEggSpecies(rarity: Rarity): string {
  const pool = speciesAtRarity(rarity);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : "pidgey";
}

// (FISHING_LEGENDARIES, hooked while fishing on their map, live in shared/legendaries.ts too.)
function rollTier(byTier: Partial<Record<Rarity, EncSlot[]>>, encMult: number): Rarity {
  for (const tier of TIER_CASCADE) {
    if (byTier[tier]?.length && Math.random() < TIER_RATE[tier] * encMult) return tier;
  }
  if (byTier.Common?.length) return "Common";
  // Area with no Common slot → fall back to its most-common available tier.
  for (let i = TIER_CASCADE.length - 1; i >= 0; i--) if (byTier[TIER_CASCADE[i]]?.length) return TIER_CASCADE[i];
  return "Common";
}

export { isLegendary };

export function rollEncounter(area: string, region: string, method: Method, lure?: string, encMult = 1, shinyMult = 1, band?: [number, number], swarmTiers?: Record<string, string[]>, roamMult = 0): WildRoll | null {
  // An active Swarm invasion REPLACES the area's table with its own species (by tier),
  // levelled to the area band. Falls back to the normal table when no swarm species.
  let table: EncSlot[];
  const swarmActive = swarmTiers && Object.values(swarmTiers).some((a) => a?.length);
  if (swarmActive) {
    const TIERS: [string, Rarity][] = [["common", "Common"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["veryRare", "VeryRare"], ["extremelyRare", "ExtremelyRare"]];
    table = [];
    for (const [key, rarity] of TIERS) for (const sp of (swarmTiers![key] ?? [])) table.push({ species: sp, min: band?.[0] ?? 5, max: band?.[1] ?? 15, rarity });
  } else {
    table = resolveTable(area, region, method);
  }
  if (!table.length) return null;
  // A wild level is LOCATION-based: when an area band is given, EVERY species rolls
  // its level inside it, regardless of rarity/evolution — so a rare early-game
  // encounter is never over-leveled. (Wild legendaries below keep their own range.)
  const rollLevel = (lo: number, hi: number) => {
    if (band) [lo, hi] = band;
    return lo + Math.floor(Math.random() * (Math.max(lo, hi) - lo + 1));
  };
  // Lure abilities (Static→Electric, Magnet Pull→Steel, …) pull a matching-type
  // species into the encounter when the area has one.
  if (lure) {
    const matched = table.filter((e) => species(e.species)?.types?.includes(lure));
    if (matched.length) table = matched;
  }
  // (Roaming legendaries — Latias/Latios/lake trio/Mew — are now handled in WorldScene via
  //  ROAMING_LEGENDARIES + dailyRoamMap, gated by the ticket. `roamMult` is unused/legacy.)
  // Wild legendary roll (ahead of the tiers). Inert while LEGENDARY_ENCOUNTERS is empty.
  const legends = LEGENDARY_ENCOUNTERS[area];
  if (legends?.length && Math.random() < LEGENDARY_RATE * encMult * legendX2Mult()) {
    const l = legends[Math.floor(Math.random() * legends.length)];
    const level = l.min + Math.floor(Math.random() * (l.max - l.min + 1));
    return { species: l.species, level, shiny: rollShiny(shinyMult), elite: false, rarity: "ExtremelyRare" }; // a legendary is never Elite
  }
  // Roll the rarity TIER by its absolute chance (boosted), then pick a species in it.
  const byTier: Partial<Record<Rarity, EncSlot[]>> = {};
  for (const e of table) (byTier[e.rarity] ??= []).push(e);
  const tier = rollTier(byTier, encMult);
  const pool = byTier[tier]!;
  const e = pool[Math.floor(Math.random() * pool.length)];
  const level = rollLevel(e.min, e.max);
  return { species: e.species, level, shiny: rollShiny(shinyMult), elite: rollElite(), rarity: e.rarity };
}

/** Wild Pokemon in an area grouped by rarity tier (display names), for the
 *  `/pokemon` command. Empty tiers are returned empty. */
export function areaEncounters(area: string, region: string, method: Method = "grass"): Record<Rarity, string[]> {
  const out: Record<Rarity, string[]> = { Common: [], Uncommon: [], Rare: [], VeryRare: [], ExtremelyRare: [] };
  for (const s of resolveTable(area, region, method)) {
    const name = species(s.species)!.name;
    if (!out[s.rarity].includes(name)) out[s.rarity].push(name);
  }
  return out;
}

/** ~12% chance per grass step to trigger an encounter (×mult for lead abilities
 *  like Illuminate ×2 / Keen Eye ×0.5). */
export function grassEncounterRolls(mult = 1): boolean {
  return Math.random() < 0.12 * mult;
}
import { legendX2Mult } from "./state";
