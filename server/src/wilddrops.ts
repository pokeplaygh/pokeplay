// What a wild Pokémon leaves behind on a win or a catch, decided on the server (Stage 3f): fossil
// shards, the seasonal token, and the drop tables in drops.ts. Every multiplier here is read from
// the server's own copy of the lead and the world, never from what the client says.
import { seasonOfMap, dexNeededFor, DEX_GATED_MAPS, EASTER_EGG_RATE, EASTER_EGG_BADGES, CHRISTMAS_PRESENT_RATE, CHRISTMAS_PRESENT } from "@pn/shared";
import { areaDropMult } from "@pn/shared";
import { rollWildDrops } from "./drops.js";
import { dexSpecies } from "./gamedata.js";

/** Map name → shards that can drop from a wild battle there (original drop locations). */
const SHARD_DROPS: Record<string, string[]> = {
  "Cerulean Cave F4": ["Helix Shard", "Dome Shard", "Amber Shard"],
  "Ancient Cave R1": ["Claw Shard"],
  "Ancient Cave R2": ["Skull Shard"],
  "Ancient Cave R3": ["Root Shard"],
  "Ancient Cave R4": ["Armor Shard"],
  "Mossy Cave": ["Sail Shard", "Cover Shard", "Plume Shard", "Jaw Shard"],
};
/** The original's: "1/60 for a shard drop in Cerulean Cave F4 … 1/300 for Amber shard, 2/300 for Dome
 *  Shard and 2/300 for Helix Shard", and "Shard rate: 1/60" in Mossy Cave. One roll per Pokémon; a hit
 *  is one shard of the map's, weighted by SHARD_WEIGHT (evenly where it gives none). */
const SHARD_DROP_RATE = 1 / 60;
const SHARD_WEIGHT: Record<string, number> = { "Amber Shard": 1, "Dome Shard": 2, "Helix Shard": 2 };

/** The bag item a season's rare wilds pay out. The original's Christmas Coin rate is not recorded, so this one is ours. */
const SEASON_TOKEN: Record<string, string> = { christmas: "Christmas Coin" };
/** Brains and Seashells, the original's way: a flat chance from ANY wild, which "cannot be changed
 *  by ability or charms"; only the Drop Rate Blessing moves it. The original's rates (the owner's
 *  call, 2026-12-08, with the Witch's and the Summer shop's prices halved to match): Seashells "1/82
 *  or 1/62 with Drop Rate blessing"; Brains "1/72 with an active Drop Rate Blessing", and without
 *  one 1/95 (no figure given: the Seashells' 82:62 step applied to 72, ours). */
const FLAT_TOKEN: Record<string, { item: string; rate: number; blessed: number }> = {
  halloween: { item: "Brains", rate: 1 / 95, blessed: 1 / 72 },
  summer: { item: "Seashell", rate: 1 / 82, blessed: 1 / 62 },
};
/** "Altering Cave, Ancient Dungeon, Cave of Origin and the 600 dex locked maps": Seashells drop
 *  there too while Summer runs, and an Anniversary Treat more. */
export const isBonusMap = (map: string): boolean =>
  map.startsWith("Altering Cave") || map.startsWith("Ancient Dungeon") || map === "Cave of Origin" || wasDex600(map);
/** The maps the original walled behind 600 caught. Their doors ask for 400 here since 2026-12-24
 *  (zones.ts DEX_GATE_MAX), so the number can no longer pick them out: the generation maps, and
 *  the three event maps that asked for 600 (the other gated event maps always asked for 400). */
const WAS_600 = new Set(["Haunted Cave B1", "Faraway Forest", "Mythical Beach"]);
const wasDex600 = (map: string): boolean => WAS_600.has(map) || (dexNeededFor(map) > 0 && !(map in DEX_GATED_MAPS));
/** Common and Uncommon pay NOTHING. ⚠ Deliberately small (user's call, 2026-07-12): a seasonal
 *  cosmetic is a season-long chase, and the shop prices in shops.json are set against this faucet.
 *  Raise these and those must rise to match, or the shop empties in a day. */
const SEASON_TOKENS: Record<string, number> = { Common: 0, Uncommon: 0, Rare: 1, VeryRare: 2, ExtremelyRare: 3 };
const SEASON_TOKENS_LEGENDARY = 5;

interface LeadMon { species?: string; hp?: number; heldItem?: string; ability?: string; }
export interface WildDropInput {
  map?: string; species: string; rarity: string; legendary: boolean;
  lead?: LeadMon;        // the party's first Pokémon
  leadAlive: boolean;    // ...and whether it finished the battle standing
  dropBlessing: boolean; // Drop Rate Blessing was active
  goldRush: boolean; swarm: boolean;
  season?: string | null; // the event an admin has running, if any
  elite?: boolean;
  badges?: number;        // how many badges the trainer holds (Easter Eggs need 8)
  rnd?: () => number;
}
export interface WildDrops { shards: string[]; season: { item: string; qty: number } | null; event: { item: string; qty: number }[]; drops: string[]; }

/** A wild Pokémon on a shard map: 1 in 60 drops one of the map's shards (SHARD_DROP_RATE). */
export function rollShards(map: string, mult: number, rnd: () => number = Math.random): string[] {
  const pool = Object.prototype.hasOwnProperty.call(SHARD_DROPS, map) ? SHARD_DROPS[map] : [];
  if (!pool.length || rnd() >= SHARD_DROP_RATE * mult) return [];
  const total = pool.reduce((n, s) => n + (SHARD_WEIGHT[s] ?? 1), 0);
  let x = rnd() * total;
  for (const s of pool) { x -= SHARD_WEIGHT[s] ?? 1; if (x < 0) return [s]; }
  return [pool[pool.length - 1]];
}

export function rollWildLoot(i: WildDropInput): WildDrops {
  const rnd = i.rnd ?? Math.random;
  const map = i.map ?? "";
  const live = i.leadAlive ? i.lead : undefined;
  const greed = live?.heldItem === "Greed Charm";
  const ability = live?.ability || (live?.species ? (dexSpecies(live.species) as any)?.abilities?.["0"] : undefined);
  const eyes = ability === "Compound Eyes";
  const general = (greed ? 2 : 1) * (i.dropBlessing ? 1.2 : 1); // Greed Charm ×2 · Drop Rate Blessing +20% (the original's: "Rare 1/100, 1/83 with Drop Rate Blessing")

  const shards = rollShards(map, general, rnd);

  const seasonName = seasonOfMap(map);
  const token = seasonName ? SEASON_TOKEN[seasonName] : undefined;
  const base = i.legendary ? SEASON_TOKENS_LEGENDARY : SEASON_TOKENS[i.rarity] ?? 0;
  const season = token && base > 0 ? { item: token, qty: Math.max(1, Math.round(base * general)) } : null;

  const drops = rollWildDrops({
    species: i.species,
    types: (dexSpecies(i.species) as any)?.types ?? [],
    map,
    leadTypes: i.lead?.species ? (dexSpecies(i.lead.species) as any)?.types ?? [] : [],
    blessing: general * (eyes ? 1.3 : 1) * areaDropMult(map), // Compound Eyes ×1.3 · the Ancient Dungeon ×3 · N Castle ×1.5
    qualityBoost: eyes ? 1.2 : 1,                         // Compound Eyes ×1.2 on signature drops
    megaBoost: (eyes ? 1.1 : 1) * (greed ? 1.2 : 1) * (i.dropBlessing ? 1.2 : 1), // Megastone table: CE +10% · Greed Charm +20% · Drop Rate Blessing +20% (the original's figures; "these can all stack")
    goldRush: i.goldRush,
    swarm: i.swarm,
    rarity: i.rarity,
    legendary: i.legendary,
  });
  const event: { item: string; qty: number }[] = [];
  const flat = FLAT_TOKEN[seasonName ?? ""] ?? (i.season === "summer" && isBonusMap(map) ? FLAT_TOKEN.summer : undefined);
  if (flat && rnd() < (i.dropBlessing ? flat.blessed : flat.rate)) event.push({ item: flat.item, qty: 1 });
  // The 10 Year Anniversary: "1 Treat" from any wild, "25 Treats instead of 1" from an Elite, "an
  // extra treat" on the bonus maps and "2 additional treats" on a route with a swarm.
  // Easter: a fixed 1 in 35 from ANY wild once the trainer has 8 badges; nothing changes that rate.
  if (i.season === "easter" && (i.badges ?? 0) >= EASTER_EGG_BADGES && rnd() < EASTER_EGG_RATE) event.push({ item: "Easter Egg", qty: 1 });
  // Christmas: this year's present, from any wild, once the trainer has 8 badges (seasonmaps.ts).
  if (i.season === "christmas" && (i.badges ?? 0) >= EASTER_EGG_BADGES && rnd() < CHRISTMAS_PRESENT_RATE) event.push({ item: CHRISTMAS_PRESENT, qty: 1 });
  if (i.season === "anniversary") event.push({ item: "Anniversary Treat", qty: (i.elite ? 25 : 1) + (isBonusMap(map) ? 1 : 0) + (i.swarm ? 2 : 0) });
  return { shards, season, event, drops };
}
