// The Altering Cave's daily roster, shared so the client that rolls its encounters and the server
// that checks them (battlecheck.ts, fishing.ts, wildroll.ts) can never disagree about what is in
// there today. The design notes live in the client's alteringcave.ts; this is only the arithmetic.
//
// The roster is the SAME for every player on a given UTC day and re-rolls at 00:00 UTC. It is drawn
// from every species that appears at each rarity anywhere in encounters.json, so both sides feed it
// the same tables (the cave itself has no entry there).
import { utcDayNumber } from "./roaming";

export const ALTERING_CAVE = "Altering Cave";
export type AlteringRarity = "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare";
export const ALTERING_RARITIES: AlteringRarity[] = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"];

/** How many of each tier the cave holds on any given day. */
const DAILY_COUNTS: Record<AlteringRarity, number> = { Common: 4, Uncommon: 3, Rare: 2, VeryRare: 2, ExtremelyRare: 2 };

/** The day's deterministic random stream, one per salt. */
function seeded(day: number, salt: number): () => number {
  let s = (day * 2654435761 + salt) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type EncounterTables = Record<string, Partial<Record<string, { species: string; rarity?: string }[]>>>;

/** Every species that appears at each rarity anywhere in the encounter tables, in the order the
 *  tables list them (the roster indexes into these, so the order is part of the contract). */
export function rarityPools(tables: EncounterTables): Partial<Record<string, string[]>> {
  const seen: Record<string, Set<string>> = {}, pools: Record<string, string[]> = {};
  for (const area of Object.values(tables)) {
    for (const slots of Object.values(area)) {
      for (const s of slots ?? []) {
        const r = String(s.rarity);
        (seen[r] ??= new Set()); (pools[r] ??= []);
        if (!seen[r].has(s.species)) { seen[r].add(s.species); pools[r].push(s.species); }
      }
    }
  }
  return pools;
}

/** The roster for a day: 4 Common, 3 Uncommon, 2 Rare, 2 Very Rare, 2 Extremely Rare, each drawn
 *  from every species at that rarity. `pool` is rarityPools()' answer for a rarity. */
export function alteringRosterFrom(pool: (rarity: AlteringRarity) => string[], day = utcDayNumber()): Partial<Record<AlteringRarity, string[]>> {
  const out: Partial<Record<AlteringRarity, string[]>> = {};
  ALTERING_RARITIES.forEach((rarity, i) => {
    const from = pool(rarity);
    const want = DAILY_COUNTS[rarity];
    const rnd = seeded(day, i * 7919 + 13);
    const picked: string[] = [];
    const used = new Set<string>();
    for (let guard = 0; picked.length < want && guard < 500 && from.length; guard++) {
      const sp = from[Math.floor(rnd() * from.length)];
      if (used.has(sp)) continue;
      used.add(sp);
      picked.push(sp);
    }
    out[rarity] = picked;
  });
  return out;
}

/** Diancie is always here, every day, on land. */
export const ALTERING_LAND_LEGEND = "diancie";
const FISH_LEGENDS = ["articuno", "suicune", "mesprit", "uxie"];
const SURF_LEGENDS = ["zapdos", "raikou", "latias", "latios"];
const LEGEND_DAY_CHANCE = 0.1;
const FISH_SALT = 0xf15;
const SURF_SALT = 0x52f;

/** The day's fishing legendary here, or null on the 90% of days there isn't one. */
export function alteringFishLegend(day = utcDayNumber()): string | null {
  const rnd = seeded(day, FISH_SALT);
  return rnd() < LEGEND_DAY_CHANCE ? FISH_LEGENDS[Math.floor(rnd() * FISH_LEGENDS.length)] : null;
}
/** The day's surfing legendary here, or null. */
export function alteringSurfLegend(day = utcDayNumber()): string | null {
  const rnd = seeded(day, SURF_SALT);
  return rnd() < LEGEND_DAY_CHANCE ? SURF_LEGENDS[Math.floor(rnd() * SURF_LEGENDS.length)] : null;
}
