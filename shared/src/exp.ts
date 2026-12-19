// Pokémon EXP: the ORIGINAL game's numbers, as far as they survive.
//
// ★ THE LEVEL TABLE IS THE ORIGINAL'S. Its server kept the curve, so the client we recovered
// never had it; but the community database for the original (PPOBuddy, "Daycare Calculator",
// which prices levelling jobs by the exact EXP between two levels) still serves it. EXP_TOTAL
// below is that table read out level by level on 2026-12-05: total EXP to REACH each level,
// 29,411,291 for Lv100. It is nothing like the mainline level³ this game used before (1,000,000
// for Lv100): the first levels come quickly and the last ones are a very long road.
//
// ⚠ THE BATTLE FORMULA IS A RECONSTRUCTION. How much one defeated Pokémon paid was also
// server-side, and nothing found so far documents it. What fits the table above is a mainline
// formula at its full rate: with it the early game moves at the pace of the mainline games and
// Lv100 takes tens of thousands of battles, which is the shape an MMO with paid "daycare"
// levelling had. We use the plain one (Gen 3/4 and 6+): base EXP × level ÷ 7, ×1.5 from a
// trainer's Pokémon. Base EXP per species is the original's own table (data/baseexp.json).
// EXP_RATE is the one knob: raise it to level faster everywhere, lower it to slow down.

/** Total EXP needed to REACH each level; index = level - 1. */
export const EXP_TOTAL: readonly number[] = [
  0, 139, 298, 477, 677, 899, 1147, 1425, 1741, 2104,
  2526, 3022, 3612, 4319, 5171, 6200, 7444, 8946, 10754, 12924,
  15518, 18604, 22259, 26567, 31620, 37519, 44373, 52301, 61432, 71905,
  83868, 97481, 112916, 130355, 149992, 172035, 196702, 224227, 254855, 288846,
  326474, 368028, 413811, 464142, 519355, 579801, 645847, 717877, 796292, 881511,
  973970, 1074124, 1182447, 1299432, 1425590, 1561454, 1707577, 1864531, 2032910, 2213329,
  2406426, 2612859, 2833310, 3068483, 3319107, 3585932, 3869734, 4171312, 4491491, 4831120,
  5191075, 5572256, 5975590, 6402032, 6852562, 7328188, 7829947, 8358902, 8916146, 9502801,
  10120018, 10768977, 11450888, 12166993, 12918563, 13706901, 14533342, 15399252, 16306029, 17255105,
  18247944, 19286044, 20370936, 21504186, 22687395, 23922197, 25210263, 26553300, 27953050, 29411291,
];
export const MAX_LEVEL = 100;

/** Total EXP a Pokémon has when it has just reached `level`. */
export function expForLevel(level: number): number {
  return EXP_TOTAL[Math.max(1, Math.min(MAX_LEVEL, Math.floor(level))) - 1];
}
/** The level a Pokémon with this much EXP is. */
export function levelForExp(exp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && exp >= EXP_TOTAL[l]) l++;
  return l;
}

export const EXP_RATE = 1;
/** EXP one defeated Pokémon pays, before boosts and before it is shared out. */
export function expYield(baseExp: number, foeLevel: number, isTrainer: boolean): number {
  // "Experience gain from NPC trainers capped at lv 100" (the original's guide)
  const level = isTrainer ? Math.min(100, foeLevel | 0) : foeLevel | 0;
  return Math.max(1, Math.floor(((baseExp * Math.max(1, level)) / 7) * (isTrainer ? 1.5 : 1) * EXP_RATE));
}

/** A Pokémon saved under the old level³ curve, moved onto the original's table: same level, same
 *  share of the way to the next one. Tells an old value by itself, so it is safe to run on every
 *  load: on the old curve a Lv L Pokémon always had less than (L+1)³ EXP, which is below what this
 *  table asks for Lv L at every level from 2 up. Returns the EXP unchanged if it is already new. */
export function rescaleOldExp(level: number, exp: number): number {
  const L = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level) || 1));
  const have = Number.isFinite(exp) ? exp : 0;
  if (L < 2 || have >= expForLevel(L)) return have;
  if (L >= MAX_LEVEL) return expForLevel(MAX_LEVEL);
  const lo = L ** 3, hi = (L + 1) ** 3;
  const part = Math.max(0, Math.min(0.999, (have - lo) / (hi - lo)));
  return expForLevel(L) + Math.floor(part * (expForLevel(L + 1) - expForLevel(L)));
}
/** rescaleOldExp over a list of Pokémon, in place. Returns how many were changed. */
export function rescaleOldExpAll(mons: ({ level?: number; exp?: number } | null | undefined)[]): number {
  let n = 0;
  for (const m of mons) {
    if (!m || typeof m.level !== "number") continue;
    const next = rescaleOldExp(m.level, m.exp ?? 0);
    if (next !== m.exp) { m.exp = next; n++; }
  }
  return n;
}
