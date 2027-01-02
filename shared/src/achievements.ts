// Achievement rules shared by client and server: how far a player is toward each one. The table
// itself (titles, requirements, rewards) is client/public/data/achievements.json; the client reads
// it to draw the window, the server reads it to decide what is owed and pay it.
import { trainerLevelInfo } from "./trainerlevel";

export interface AchReward { item: string; amount: number; }
export interface AchievementRule { id: number; requirement: number; rewards: AchReward[]; }

/** What achievement progress is derived from. */
export interface AchStats {
  hasStarter: boolean;
  flags: ReadonlySet<string>;
  caught: ReadonlySet<string>;
  fishingXp: number;
  miningXp: number;
  earnings: number; // lifetime ₽ won from battles
  topLevel: number; // highest level among owned Pokémon
  ppEarned: number; // Philanthropist Points earned in all, spent or not
  deeds: number;    // of a blessing given, an Item Bomb set off and an Altar topped off: how many kinds done
}

// The seven pseudo-legendary families (any member of a family counts toward "Pseudo").
const PSEUDO_FAMILIES: string[][] = [
  ["dratini", "dragonair", "dragonite"],
  ["larvitar", "pupitar", "tyranitar"],
  ["bagon", "shelgon", "salamence"],
  ["beldum", "metang", "metagross"],
  ["gible", "gabite", "garchomp"],
  ["deino", "zweilous", "hydreigon"],
  ["goomy", "sliggoo", "goodra"],
];

/** Current progress toward achievement `id` (uncapped; compare against its `requirement`). */
export function achievementProgress(id: number, s: AchStats): number {
  const flag = (f: string) => (s.flags.has(f) ? 1 : 0);
  switch (id) {
    case 0: return s.hasStarter ? 1 : 0;                                       // Starting Your Journey
    case 1: return flag("beatKantoE4");                                        // Champion I
    case 6: return flag("beatJohtoE4");                                        // Champion II (dormant)
    case 15: return flag("beatHoennE4");                                       // Champion III
    case 28: return flag("beatSinnohE4");                                      // Champion IV
    case 33: return flag("beatUnovaE4");                                       // Champion V (dormant)
    case 2: case 7: case 16: case 32: return s.caught.size;                    // Collector I–IV
    case 3: case 8: case 17: return trainerLevelInfo(s.fishingXp).level;       // Fisherman I–III
    case 29: case 30: case 31: return trainerLevelInfo(s.miningXp).level;      // Miner I–III
    case 5: return flag("caughtRare");                                         // Catcher I
    case 12: return flag("caughtVeryRare");                                    // Catcher II
    case 13: return flag("caughtShiny");                                       // Catcher III
    case 19: return flag("caughtExtremelyRare");                               // Catcher IV
    case 23: return flag("caughtLegendary");                                   // Catcher V
    case 10: return flag("revivedFossil");                                     // Archaeologist
    case 14: case 20: case 24: return s.earnings || 0;                         // Millionaire I–III
    case 21: return flag("enteredAncientDungeon");                             // Explorer (dormant)
    case 22: return Math.min(100, s.topLevel);                                 // Maxed Out
    case 25: return PSEUDO_FAMILIES.filter((fam) => fam.some((k) => s.caught.has(k))).length; // Pseudo
    case 4: case 9: case 18: case 27: return s.ppEarned || 0;                  // Philanthropist I–IV
    case 11: return s.deeds || 0;                                              // Generosity
    case 26: return flag("pvpWeeklyWin");                                      // PvP Master: win a tournament
    default: return 0;
  }
}
