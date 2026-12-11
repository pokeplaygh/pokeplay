export const MAX_TRAINER_LEVEL = 100;
/** XP needed to go from `level` to `level+1` (halved original curve). 0 at cap. */
export function trainerExpForNext(level: number): number {
  if (level >= MAX_TRAINER_LEVEL) return 0;
  return Math.round((level ** 3 + 40) / 2);
}
/** Resolve a total XP into {current level, XP into this level, XP needed for next}.
 *  At the cap, need = 0 (drives a "MAX" bar). Drives the Trainer Card level bars. */
export function trainerLevelInfo(xp: number): { level: number; into: number; need: number } {
  let level = 1, rem = Math.max(0, Math.floor(xp || 0));
  while (level < MAX_TRAINER_LEVEL) {
    const need = trainerExpForNext(level);
    if (rem < need) return { level, into: rem, need };
    rem -= need; level++;
  }
  return { level: MAX_TRAINER_LEVEL, into: 0, need: 0 };
}
