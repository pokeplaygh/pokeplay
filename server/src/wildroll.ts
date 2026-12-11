// A wild Pokémon's flags and rewards, server side (Stage 3f). The client used to roll shiny and
// Elite itself and report them, and Elite Tokens, Shiny Orbs and a caught mon's shininess all hang
// off those flags, so a client could simply claim them. Twins of the client's values
// (pokedata.ts, state.ts, abilities.ts): keep them identical.
import { dexSpecies } from "./gamedata.js";
import { listedRarity } from "./battlecheck.js";
import { alteringRarity } from "./altering.js";

const SHINY_RATE = 1024;
const ELITE_RATE = 50;
const SHINY_CHARMS = new Set(["Shiny Charm", "Shiny Egg"]);
const CAVE = "Altering Cave";
const RARITIES = new Set(["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"]);
/** "Elite Pokemon have a 20% chance to drop an Elite Token when caught or defeated" (the original's
 *  guide; its drop sheet: "Elite Tokens · Any Elite Pokémon · 20%"). One token. */
export const ELITE_TOKEN_CHANCE = 0.2;
// The original paid Shiny Orbs for RELEASING a shiny: "Common = 2 Orbs / 3 if Self Caught, Uncommon =
// 6 / 9, Rare, Very Rare, Extremely Rare, Legendary = 12 / 18". Here they come from beating or
// catching one (the owner's call, 2026-12-07) at those amounts: a win pays the plain figure, a
// catch the self-caught one.
const SHINY_ORBS: Record<string, number> = { Common: 2, Uncommon: 6, Rare: 12, VeryRare: 12, ExtremelyRare: 12, Legendary: 12 };
const SHINY_ORBS_CAUGHT = 1.5;

interface LeadMon { hp?: number; heldItem?: string; }

export function rollWildFlags(i: {
  legendary: boolean; canBeElite: boolean; lead?: LeadMon; gm: boolean; lure: boolean; swarm: boolean; map?: string; x2?: boolean; rnd?: () => number;
}): { shiny: boolean; elite: boolean } {
  const rnd = i.rnd ?? Math.random;
  let odds = 1 / SHINY_RATE;
  if (i.lead && (i.lead.hp ?? 0) > 0 && SHINY_CHARMS.has(i.lead.heldItem ?? "")) odds *= 1.25;
  if (i.lure) odds *= 1.25;
  if (i.gm) odds *= 1.2;
  if (i.swarm) odds *= 1.1;
  if (i.map === CAVE) odds *= 1.1;
  if (i.x2) odds *= 2; // an x2 Shiny event (shared x2.ts)
  // Only what the encounter tables roll can be Elite, and a Legendary never is. The client saying
  // "this can be Elite" is harmless: the server is still the one rolling it.
  return { shiny: rnd() < odds, elite: i.canBeElite && !i.legendary && rnd() < 1 / ELITE_RATE };
}

/** How rare this wild is: the map's table when it's listed there, the day's roster in the Altering
 *  Cave, and otherwise what the client says, until swarms have moved to the server too. */
export function wildRarity(map: string | undefined, species: string, claimed: unknown): string {
  if (map === CAVE) return alteringRarity(species) ?? "Common";
  // The map's own table, then the default water every map shares (audit 2026-12-08: a default-water
  // species fell through to the CLIENT's claimed rarity, so any Gyarados could be "ExtremelyRare").
  const listed = listedRarity(map, species) ?? listedRarity("*", species);
  if (listed) return listed;
  return RARITIES.has(String(claimed)) ? String(claimed) : "Common";
}

export interface WildReward { item: string; qty: number; }

/** What a finished wild battle pays. An Elite and a shiny pay on a win or a catch; Pickup only on a win. */
export function wildRewards(i: {
  shiny: boolean; elite: boolean; rarity: string; legendary: boolean; won: boolean;
  party: { species: string; ability?: string }[]; rnd?: () => number;
}): { items: WildReward[]; pickup?: string } {
  const rnd = i.rnd ?? Math.random;
  const items: WildReward[] = [];
  if (i.elite && rnd() < ELITE_TOKEN_CHANCE) items.push({ item: "Elite Token", qty: 1 });
  if (i.shiny) items.push({ item: "Shiny Orb", qty: Math.round((i.legendary ? SHINY_ORBS.Legendary : SHINY_ORBS[i.rarity] ?? SHINY_ORBS.Common) * (i.won ? 1 : SHINY_ORBS_CAUGHT)) });
  // No Pickup: the original's list of abilities that work outside battle does not have it ("If the
  // ability is not listed here, it does not work out of battle currently!").
  return { items };
}

// --- an Elite's own drops ---------------------------------------------------------------
// The original's guide lists, under Elite Pokémon, the "Exclusive Drops aka nothing else in game
// drops": Elite Tokens, Rare Candy, Vitamins, and the nine special balls (Dive, Fast, Level, Lure,
// Moon, Nest, Net, Quick, Repeat). Here an Elite paid its tokens and nothing else, so those balls
// came only from Mystery Boxes, Item Bombs and Treasure Chests, while the Black and White Sphere
// (Zekrom's and Reshiram's keys) take 300 each of seven of them.
// The guide gives no odds or amounts. Ours: every Elite beaten or caught drops one thing: a
// stack of 1-5 of one special ball (6 in 10, the chests' own "1-5"), a Rare Candy (2 in 10) or a
// vitamin (2 in 10).
export const ELITE_BALLS = ["Dive Ball", "Fast Ball", "Level Ball", "Lure Ball", "Moon Ball", "Nest Ball", "Net Ball", "Quick Ball", "Repeat Ball"];
export const ELITE_VITAMINS = ["HP Up", "Protein", "Iron", "Calcium", "Zinc", "Carbos"];
/** The item names an Elite drops, one entry per item (so a stack of three balls is three entries). */
export function eliteDrops(rnd: () => number = Math.random): string[] {
  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];
  const roll = rnd();
  if (roll < 0.6) { const ball = pick(ELITE_BALLS); return Array(1 + Math.min(4, Math.floor(rnd() * 5))).fill(ball); }
  return [roll < 0.8 ? "Rare Candy" : pick(ELITE_VITAMINS)];
}
