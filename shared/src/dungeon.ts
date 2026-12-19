// The Ancient Dungeon, the room behind the Ancient Cave, as the ORIGINAL ran it. PPOBuddy's page
// for it says: "Pokemon here have stats boosted by 1.65x (except Speed) and grant bonus exp, have
// increased drop rates and can drop unique valuable items" and lists those items, each at 1 in
// 9,000: Wise Glasses, Legendary Bait, Soothe Bell, Muscle Band (server drops.ts). It gives no
// figure for the bonus EXP (ours, agreed with the owner 2026-12-06); the drop and money figures
// are the forum guide's.
// Walking in is the Explorer achievement ("Enter the Ancient Dungeon.").
import type { StatMults } from "./pillar";
import { isBattleZone, BATTLE_ZONE_MULT } from "./zones";

export const ANCIENT_DUNGEON = "Ancient Dungeon";
/** The only way in. */
export const ANCIENT_DUNGEON_DOOR = "Ancient Cave";
export const isAncientDungeon = (map?: string): boolean => map === ANCIENT_DUNGEON;
/** Every wild Pokémon in it. */
export const ANCIENT_DUNGEON_BUFF: StatMults = { hp: 1.65, atk: 1.65, def: 1.65, spa: 1.65, spd: 1.65 };
/** "Grant bonus exp": ours, +50%. */
export const ANCIENT_DUNGEON_EXP_MULT = 1.5;
/** The original's forum guide: "The drop rate for the Dungeon has been set to x3 (+200%)." */
export const ANCIENT_DUNGEON_DROP_MULT = 3;
/** "The money boost is 1.75x" (same place). */
export const ANCIENT_DUNGEON_MONEY_MULT = 1.75;
/** "There is a 1/8 Chance the Pokemon here are holding Rocky Helmet": held for the fight only. */
export const ANCIENT_DUNGEON_HELMET_CHANCE = 1 / 8;

/** The Sinnoh Underground (the original's guide): "available to be accessed providing your mining
 *  level is level 50 or above… Note that the wild Pokemon here have their stats boosted by 40%". */
export const SINNOH_UNDERGROUND_MINING_LEVEL = 50;
export const isSinnohUnderground = (map?: string): boolean => !!map && map.startsWith("Sinnoh Underground");
export const SINNOH_UNDERGROUND_BUFF: StatMults = { hp: 1.4, atk: 1.4, def: 1.4, spa: 1.4, spd: 1.4, spe: 1.4 };

/** N Castle. The guide: "All N Castle maps (except the Water Temple) have been given an experience
 *  and drop rate boost of 1.5x". */
export const N_CASTLE_MAPS = ["N Castle", "N Castle Entrance", "N Castle Basement", "N Castle Secret Tunnel", "N Castle Secret Tunnel 2"];
export const N_CASTLE_MULT = 1.5;
export const isNCastle = (map?: string): boolean => !!map && N_CASTLE_MAPS.includes(map);

/** What a wild battle's EXP is multiplied by for where it was fought. */
export const areaExpMult = (map?: string): number => isAncientDungeon(map) ? ANCIENT_DUNGEON_EXP_MULT : isNCastle(map) ? N_CASTLE_MULT : isBattleZone(map) ? BATTLE_ZONE_MULT : 1;
/** ...and its item drops. */
export const areaDropMult = (map?: string): number => isAncientDungeon(map) ? ANCIENT_DUNGEON_DROP_MULT : isNCastle(map) ? N_CASTLE_MULT : isBattleZone(map) ? BATTLE_ZONE_MULT : 1;
/** The flag the Explorer achievement reads. The server gives it (server flags.ts). */
export const DUNGEON_FLAG = "enteredAncientDungeon";
