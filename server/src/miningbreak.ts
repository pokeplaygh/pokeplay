// Breaking a rock, server side (Stage 3f). Gemstones sell for ₽ at the Mining Vendor, so a forged
// mine is forged money. The server now decides the gems, the XP, any find or shard, what the rock
// comes back as, and any wild Pokémon inside it. Pure: the caller persists the patch.
import {
  ROCKS, PICK_BY_NAME, bestUsablePick, ownsPick, ENCOUNTER_RESPAWN_BONUS, rollMiningXp, rollRespawnSec, mineSpeedMs, rockHits, rockReqLevel,
  rollGold, rollMineEncounter, rollMineItem, rollRockShards, trainerLevelInfo, wildLevelBand,
  type Pickaxe, type RockDef, type RockRarity, LEGEND_MIN_LEVEL, MINE_ENCOUNTERS, lleSettle,
} from "@pn/shared";
import { dexSpecies } from "./gamedata.js";
import { projectInventory } from "./inventory.js";

// Twins of the client's values (pokedata.ts legendaryLevel, altar.ts altarMiningMult).
const REGI_LEVEL = 60;
const ALTAR_MINING_MULT = 2;

/** The pickaxe in use: the chosen one when it's owned and usable, else the best usable one. */
export function pickFor(bag: Record<string, number>, level: number, chosen?: string, staff = false): Pickaxe | null {
  // Staff (admin, Global Mod) may swing a pickaxe above their Mining level. It must still be OWNED,
  // and everything it earns is worked out from the true level.
  const reach = staff ? Infinity : level;
  const sel = chosen ? PICK_BY_NAME[chosen] : undefined;
  if (sel && ownsPick(bag, sel.name) && reach >= sel.reqLevel) return sel;
  return bestUsablePick(bag, reach);
}

/** How long breaking this rock takes: the client's swing timer, in full. */
export function mineDurationMs(def: RockDef, level: number, pick: Pickaxe): number {
  const hits = Math.max(2, rockHits(def, level, pick));
  let fill = 0, swings = 0;
  while (fill < 1) { swings++; fill += (1 / hits) * (1 + swings * 0.15); }
  return swings * mineSpeedMs(level, pick);
}

export interface RockBreakInput {
  blob: unknown; rarity: RockRarity; base: RockRarity; chosenPick?: string;
  mapName: string; region: string;
  honey: boolean; goldRush: boolean; altar: boolean; dropBlessing: boolean;
  /** Admin or Global Mod, as the SERVER knows the session: tool and rock levels are waived. */
  staff?: boolean;
}
export interface RockBreakDone {
  patch: Record<string, unknown>;
  gem: string; gemQty: number; xp: number; miningXp: number;
  item: string | null; shards: string[];
  respawnSec: number; goldNext: boolean;
  encounter: { species: string; level: number; rarity: string } | null;
  items: { item: string; qty: number }[];  // everything added to the bag
  /** The miner's LLE per Regi after this rock (undefined below the Regis' mining level). */
  mineLle?: Record<string, number>;
  /** The LLE the Regi in this rock had been waited for: its Synchronize rate comes from it. */
  encounterLle?: number;
}

export function breakRock(i: RockBreakInput): RockBreakDone | { error: string } {
  const b = (i.blob ?? {}) as Record<string, unknown>;
  const inv = projectInventory(b);
  const total = Math.max(0, Number(b.miningXp) || 0);
  const level = trainerLevelInfo(total).level;
  const pick = pickFor(inv.bag, level, i.chosenPick, !!i.staff);
  if (!pick) return { error: "You don't have a pickaxe." };
  const need = rockReqLevel(i.rarity, i.base);
  if (level < need && !i.staff) return { error: `You need Mining Lv ${need} to mine a ${i.rarity} Rock.` };

  const def = ROCKS[i.rarity];
  const doubled = Math.random() < pick.doubleGemChance; // "sometimes two gemstones"
  const gemQty = def.gemCount * (doubled ? 2 : 1);
  const xp = Math.floor(rollMiningXp(i.rarity) * (doubled ? 2 : 1) * (i.altar ? ALTAR_MINING_MULT : 1));
  const items = [{ item: def.gem, qty: gemQty }];

  // A find (never on gold/rainbow, which are "ore only") and fossil shards, which go by the rock:
  // the common three from any rock, the rest from Dark rocks and better (never from Gold).
  const lead = inv.party[0];
  const live = lead && (lead.hp ?? 0) > 0 ? lead : undefined;
  const greed = live?.heldItem === "Greed Charm" ? 2 : 1;
  const bless = i.dropBlessing ? 1.2 : 1; // +20%, as on wild drops
  const ability = live?.ability || (live ? (dexSpecies(live.species) as any)?.abilities?.["0"] : undefined);
  const item = def.items ? rollMineItem(def, greed * (ability === "Compound Eyes" ? 1.3 : 1) * bless) : null;
  const shards = rollRockShards(i.rarity, greed * bless);
  if (item) items.push({ item, qty: 1 });
  for (const sh of shards) items.push({ item: sh, qty: 1 });

  const goldNext = rollGold(i.base, i.goldRush);

  // Wild encounter (never on gold/rainbow). Levels use the area's wild-level band.
  // LLE: a successful mine with no Regi in it counts towards each of them, for a miner who could
  // have found one (shared lle.ts). The counters are the server's, like the Mining XP.
  const regisPossible = level >= LEGEND_MIN_LEVEL && def.encBoost !== 0;
  const mineLle: Record<string, number> = { ...((b.mineLle as Record<string, number>) ?? {}) };
  const enc = rollMineEncounter({ def, miningLevel: level, honey: i.honey, goldRush: i.goldRush, lle: mineLle });
  const encounterLle = regisPossible ? lleSettle(mineLle, MINE_ENCOUNTERS.Legendary, enc?.tier === "Legendary" ? enc.species : null) : 0;
  let encounter: RockBreakDone["encounter"] = null;
  if (enc) {
    const [lo, hi] = wildLevelBand(i.mapName, i.region);
    const legendary = enc.tier === "Legendary";
    encounter = {
      species: enc.species,
      level: legendary ? REGI_LEVEL : lo + Math.floor(Math.random() * (Math.max(lo, hi) - lo + 1)),
      rarity: legendary ? "ExtremelyRare" : enc.tier,
    };
  }

  // A Gold rock replenishes on the BASE rock's timer (spec); others on their own. A rock that
  // held a Pokémon takes longer, "to give you the time to battle" it.
  const respawnSec = rollRespawnSec(i.rarity === "Gold" ? i.base : i.rarity) + (encounter ? ENCOUNTER_RESPAWN_BONUS : 0);

  const bag = { ...inv.bag };
  for (const { item: name, qty } of items) bag[name] = (bag[name] ?? 0) + qty;
  return {
    patch: { bag, miningXp: total + xp, ...(regisPossible ? { mineLle } : {}) },
    gem: def.gem, gemQty, xp, miningXp: total + xp, item, shards, respawnSec, goldNext, encounter, items,
    ...(regisPossible ? { mineLle, encounterLle } : {}),
  };
}
