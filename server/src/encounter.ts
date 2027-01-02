// Wild encounters, rolled by the SERVER (security follow-up, 2026-12-08).
//
// Until now the client rolled which Pokémon appeared (client pokedata.ts rollEncounter, WorldScene
// rollLegendary/rollLle/landFish) and the server only checked that the species COULD be met on
// that map. A modified client could therefore pick the rarest species on every table, and a
// legendary on every encounter, limited only by the 2-second battle pace. Now the client only
// says "an encounter happened here" (and how: grass, surf or a rod), and the server rolls the
// species, its tier and level, every legendary and the LLE counters, with the client's own rules.
//
// Twins of the client's values (pokedata.ts TIER_RATE / LEGENDARY_RATE, state.ts encounterBoost,
// alteringcave.ts ALTERING_TIER_BOOST, legendary.ts enhancedBoostFor): keep them identical.
import {
  ALTERING_CAVE, ALTERING_LAND_LEGEND, alteringFishLegend, alteringSurfLegend, dailyRoamMap, FISHING_LEGENDARIES,
  LEGENDARY_SPAWNS, ROAMING_LEGENDARIES, RODS, hasKeyItem, isBoostedWorld, PILLAR_WILD_LEVEL, seasonOfMap,
  WATER_TEMPLE, WATER_TEMPLE_LEVELS, wildLevelBand, usesLle, lleBoost, lleSettle, lleKey, X2_MULT, isGrass, isWater, utcDayNumber,
  EASTER_EVERYWHERE, EASTER_EVERYWHERE_RARITY, EASTER_EGG_BADGES,
  FISH_CONTEST_MAP, FISH_CONTEST_LEVELS, FISH_CONTEST_LEGEND_MULT,
} from "@pn/shared";
import { contestTable, contestLegend } from "./fishcontest.js";
import { freshJson, legendGate, mapNamed } from "./battlecheck.js";
import { alteringTable } from "./altering.js";
import { dexSpecies } from "./gamedata.js";
import { WILD_LEGENDARY_LEVEL } from "./wildlevel.js";

export type Method = "grass" | "surf" | "fish";
const TIERS = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"] as const;
const TIER_RATE: Record<string, number> = { Uncommon: 0.20, Rare: 1 / 30, VeryRare: 0.01, ExtremelyRare: 1 / 800 };
const TIER_CASCADE = ["ExtremelyRare", "VeryRare", "Rare", "Uncommon"];
export const LEGENDARY_RATE = 1 / 10000;
export const ALTERING_TIER_BOOST = 1.3;
export const HONEY_BOOST = 1.25;
export const GM_TIER_BOOST = 1.5;
const ALTERING_WILD_LEVEL = 80;

type Slot = { species: string; min?: number; max?: number; rarity?: string };
type Tables = Record<string, Record<string, Slot[]>>;

export interface WildContext {
  map: string;
  method: Method;
  /** The stored save's flags, bag, caught count and LIVE lead's held item (null: holding nothing). */
  flags: string[];
  bag: Record<string, number>;
  caught: number;
  leadItem: string | null;
  partyLevels: number[];
  /** Non-Common tier multiplier (charms, Honey, Gold Membership), before the cave's own boost. */
  encMult: number;
  /** An x2 Legendary event is running. */
  x2Legend: boolean;
  /** The server-kept LLE counters; settled in place. */
  lle: Record<string, number>;
  /** The running swarm's species → tier on this map (land only), if any. */
  swarm?: [string, string][] | null;
  /** The rod named for a fishing roll (its level bonus applies only if the bag holds it). */
  rod?: string;
  /** The seasonal event running right now ("easter", …), if any. */
  season?: string | null;
  /** How many gym badges the trainer holds (the Easter visitors need 8). */
  badges?: number;
  rnd?: () => number;
  day?: number;
}

export interface WildRolled {
  species: string;
  level: number;
  rarity: string;
  legendary: boolean;
  /** The LLE the met legendary had been waited for (its Synchronize rate), when it uses one. */
  lleHad?: number;
}

/** The item on the lead that makes this legendary +20% likelier (client legendary.ts enhancedItemFor). */
export function enhancedItemFor(species: string): string | undefined {
  return LEGENDARY_SPAWNS.find((s) => s.species === species && s.boostItem)?.boostItem
    ?? ROAMING_LEGENDARIES.find((r) => r.species === species)?.enhancedItem;
}

/** Every legendary this player could meet right here, this way, today, each with its own lure. */
export function legendCandidates(c: WildContext): { species: string; mult: number; roams?: boolean }[] {
  const day = c.day ?? utcDayNumber();
  const passes = (sp: string) => legendGate(c.map, sp, c.flags, c.bag, c.caught, c.leadItem).length === 0;
  if (c.map === ALTERING_CAVE) {
    const legend = c.method === "fish" ? alteringFishLegend(day) : c.method === "surf" ? alteringSurfLegend(day) : ALTERING_LAND_LEGEND;
    if (!legend) return [];
    const item = enhancedItemFor(legend);
    return [{ species: legend, mult: item && c.leadItem === item ? 1.2 : 1 }];
  }
  // The Fishing Contest's lake: its pool's legendary, on a rod, only while a contest runs.
  if (c.map === FISH_CONTEST_MAP) {
    const legend = c.method === "fish" ? contestLegend() : null;
    return legend ? [{ species: legend, mult: FISH_CONTEST_LEGEND_MULT }] : [];
  }
  if (c.method === "fish") {
    return [
      ...FISHING_LEGENDARIES.filter((f) => f.maps.includes(c.map)).map((f) => ({ species: f.species, mult: 1 })),
      ...LEGENDARY_SPAWNS.filter((s) => s.maps.includes(c.map) && s.method === "fish" && passes(s.species)).map((s) => ({ species: s.species, mult: 1 })),
    ];
  }
  return [
    ...LEGENDARY_SPAWNS.filter((s) => s.maps.includes(c.map) && (s.method ? s.method === c.method : true) && passes(s.species))
      .map((s) => ({ species: s.species, mult: s.boostItem && c.leadItem === s.boostItem ? 1.2 : 1 })),
    ...ROAMING_LEGENDARIES.filter((r) => dailyRoamMap(r.species, day) === c.map && passes(r.species))
      .map((r) => ({ species: r.species, mult: r.enhancedItem && c.leadItem === r.enhancedItem ? 1.2 : 1, roams: true })),
  ];
}

/** The table this encounter is drawn from (client pokedata.ts resolveTable, plus a land swarm). */
export function wildTable(c: WildContext): Slot[] {
  let slots: Slot[];
  if (c.swarm?.length && c.method === "grass") slots = c.swarm.map(([species, rarity]) => ({ species, rarity }));
  else if (c.map === ALTERING_CAVE) slots = alteringTable(c.day).map(([species, rarity]) => ({ species, rarity }));
  else if (c.map === FISH_CONTEST_MAP) slots = c.method === "fish" ? contestTable() : []; // nothing bites between contests
  else {
    const t = freshJson<Tables>("data/encounters.json", {});
    slots = t[c.map]?.[c.method] ?? []; // a map with no list has nothing, in water too (no default: client pokedata.ts)
  }
  // Easter with 8 badges: the four Easter Rares join every table that has wilds (not a swarm's).
  if (c.season === "easter" && (c.badges ?? 0) >= EASTER_EGG_BADGES && slots.length && !(c.swarm?.length && c.method === "grass")) {
    const have = new Set(slots.map((s) => s.species));
    slots = [...slots, ...EASTER_EVERYWHERE.filter((sp) => !have.has(sp)).map((species) => ({ species, rarity: EASTER_EVERYWHERE_RARITY }))];
  }
  return slots.filter((s) => !!dexSpecies(s.species));
}

/** The level band for this map (client WorldScene.levelBand + eventmaps.eventLevelBand). */
export function wildBand(map: string, partyLevels: number[]): [number, number] {
  if (map === ALTERING_CAVE) return [ALTERING_WILD_LEVEL, ALTERING_WILD_LEVEL];
  if (isBoostedWorld(map)) return [PILLAR_WILD_LEVEL, PILLAR_WILD_LEVEL];
  if (map === WATER_TEMPLE) return WATER_TEMPLE_LEVELS as [number, number];
  if (map === FISH_CONTEST_MAP) return FISH_CONTEST_LEVELS;
  if (seasonOfMap(map)) {
    const avg = partyLevels.length ? Math.round(partyLevels.reduce((a, b) => a + (b || 1), 0) / partyLevels.length) : 1;
    const l = Math.max(1, Math.floor(avg / 1.2) + 1);
    return [l, l];
  }
  return wildLevelBand(map, String(mapNamed(map)?.region ?? ""));
}

/** One wild encounter, rolled. Null when nothing lives here this way. Settles `c.lle`. */
export function rollWild(c: WildContext): WildRolled | null {
  const rnd = c.rnd ?? Math.random;
  // The legendaries first, one roll each at the legendary rate × its lure × its LLE boost.
  const here = legendCandidates(c);
  let met: string | null = null;
  // LLE is kept per MAP and legendary; a roamer's is its own wherever it is (shared lle.ts).
  const keyOf = (l: { species: string; roams?: boolean }) => lleKey(l.species, c.map, !!l.roams);
  // Not at the Fishing Contest's lake: its odds are the same for everyone (a pack is at stake).
  const counted = c.map === FISH_CONTEST_MAP ? [] : here.filter((l) => usesLle(l.species));
  // A counter from before they were per map is where this map's starts. It MOVES there (the first
  // map hunted on gets it), or one old counter would boost every map that legendary lives on at once.
  for (const l of counted) {
    const k = keyOf(l);
    if (l.roams || c.lle[l.species] === undefined) continue;
    if (c.lle[k] === undefined) c.lle[k] = c.lle[l.species];
    if (!ROAMING_LEGENDARIES.some((r) => r.species === l.species)) delete c.lle[l.species];
  }
  let metKey: string | null = null;
  for (const l of here) {
    const boost = counted.includes(l) ? lleBoost(c.lle[keyOf(l)] ?? 0) : 1;
    if (rnd() < LEGENDARY_RATE * l.mult * boost * (c.x2Legend ? X2_MULT : 1)) { met = l.species; metKey = counted.includes(l) ? keyOf(l) : null; break; }
  }
  const had = counted.length && (!met || metKey) ? lleSettle(c.lle, counted.map(keyOf), metKey) : 0;
  if (met) return { species: met, level: isBoostedWorld(c.map) ? PILLAR_WILD_LEVEL : WILD_LEGENDARY_LEVEL, rarity: "ExtremelyRare", legendary: true, lleHad: usesLle(met) ? had : undefined };
  const table = wildTable(c);
  if (!table.length) return null;
  const byTier: Record<string, Slot[]> = {};
  for (const s of table) (byTier[TIERS.includes(s.rarity as any) ? s.rarity! : "Common"] ??= []).push(s);
  const encMult = c.encMult * (c.map === ALTERING_CAVE ? ALTERING_TIER_BOOST : 1);
  let tier = "";
  for (const t of TIER_CASCADE) if (byTier[t]?.length && rnd() < TIER_RATE[t] * encMult) { tier = t; break; }
  if (!tier) tier = byTier.Common?.length ? "Common" : [...TIER_CASCADE].reverse().find((t) => byTier[t]?.length) ?? "Common";
  const pool = byTier[tier]!;
  const pick = pool[Math.floor(rnd() * pool.length)];
  const [lo, hi] = wildBand(c.map, c.partyLevels);
  let level = lo + Math.floor(rnd() * (Math.max(lo, hi) - lo + 1));
  if (c.method === "fish") {
    const rod = RODS.find((r) => r.name === c.rod);
    if (rod && (rod.name === "Old Rod" || hasKeyItem(c.bag, rod.name))) level = Math.min(100, level + rod.levelBonus);
  }
  return { species: pick.species, level, rarity: tier, legendary: false };
}

/** Can this encounter happen where the server has the player? Grass needs tall grass and surf
 *  needs water at the player's tile; a rod needs water next to it. One step of slack either way
 *  (a move and the encounter it caused can cross on the wire), and either collision layer counts. */
export function methodFitsTile(mapName: string, x: number, y: number, method: Method): boolean {
  const m = mapNamed(mapName) as any;
  const layers = [m?.collision1, m?.collision2].filter(Array.isArray) as (number | null)[][][];
  if (!layers.length) return true; // a map without collision data can't be judged
  const test = method === "grass" ? isGrass : isWater;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
    for (const l of layers) { const v = l[y + dy]?.[x + dx]; if (typeof v === "number" && test(v)) return true; }
  return false;
}
