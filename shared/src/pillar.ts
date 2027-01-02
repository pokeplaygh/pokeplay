// The four worlds beyond Spear Pillar (Time, Space, the Distortion World, the Purified World), as
// the ORIGINAL game ran them. Source: PPOBuddy's "Spear Pillar" location page, which says:
//
//   · To reach these maps you speak to Cynthia at Spear Pillar and she teleports you.
//   · Requirement of 600+ caught Pokédex entries.
//   · Wild Pokémon are level 100, and drop +50% money.
//   · You cannot flee from wild Pokémon.
//   · Your own Pokémon that belong to an evolution line containing a Generation 4 Pokémon fight
//     with ×2.5 Attack, ×2 Defense, ×2.5 Special Attack, ×2 Special Defense and ×2 Speed.
//   · Every wild Pokémon has ×2 HP, ×1.33 Attack, ×2 Defense, ×1.33 Special Attack, ×2 Special Defense.
//   · Dialga is only met with an Adamant Fragment in the bag, Palkia with a Lustrous Fragment,
//     Giratina with a Griseous Fragment and Arceus with an Azure Flute. (The key per legendary is on
//     its entry in legendaries.ts; the recipes are the original's, in recipes.json.)
//
// These replace the Sinnoh Elite Four gate this game used for the four of them before.

export const PILLAR_WORLD_MAPS = [
  "Spear Pillar (Time)", "Spear Pillar (Space)", "Spear Pillar (Distortion World)", "Spear Pillar (Purified World)",
];
export const isPillarWorld = (map?: string): boolean => !!map && PILLAR_WORLD_MAPS.includes(map);

/** Caught Pokédex entries Cynthia asks for. */
export const PILLAR_DEX_NEEDED = 400; // the original asked for 600: lowered with every other such door (zones.ts DEX_GATE_MAX)
/** Every wild Pokémon in the worlds, the legendaries included. */
export const PILLAR_WILD_LEVEL = 100;
/** Wild Pokémon here pay half as much again. */
export const PILLAR_MONEY_MULT = 1.5;

export interface StatMults { hp?: number; atk?: number; def?: number; spa?: number; spd?: number; spe?: number }
/** Every wild Pokémon in the worlds. */
export const PILLAR_WILD_BUFF: StatMults = { hp: 2, atk: 1.33, def: 2, spa: 1.33, spd: 2 };
/** The player's Pokémon whose evolution line holds a Generation 4 Pokémon. */
export const PILLAR_GEN4_BUFF: StatMults = { atk: 2.5, def: 2, spa: 2.5, spd: 2, spe: 2 };
/** National Dex numbers of Generation 4. */
export const isGen4Num = (num: number): boolean => num >= 387 && num <= 493;

/** Does this bag hold the key item? The crafted ones are stored under their "(untradeable)" name. */
export function hasKeyItem(bag: Record<string, number> | undefined | null, item: string): boolean {
  return !!bag && ((bag[item] ?? 0) > 0 || (bag[`${item} (untradeable)`] ?? 0) > 0);
}
