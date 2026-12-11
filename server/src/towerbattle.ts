// Battle Tower, server side. The run is server-owned: the client can't pick its opponent or claim a
// streak. The server reads the floor off the stored save, builds that floor's team, and records
// the result of the battle it ran itself. The rules are the original's (shared/src/tower.ts).
import { Dex } from "@pkmn/dex";
import { BOSS_EVERY, TOWER_LEVEL, TOWER_LOOP, TOWER_TEAM_SIZE, isBossRound, towerAfter, towerDay, towerEarlyTeam, towerReward, towerStatBoost, towerTrainerName, towerTycoonIndex } from "@pn/shared";
import { buildCaughtMon } from "./progression.js";
import type { InMon } from "./server-battle.js";
import { TOWER_SETS, TOWER_TYCOONS } from "./towersets.js";

/** The floor a save is standing on. */
export function towerFloorOf(blob: unknown): number {
  return (Number((blob as any)?.towerStreak) | 0) + 1;
}

export interface TowerFoe {
  name: string;
  boss: boolean;
  team: InMon[];
  /** The team is one of the original's published sets: it keeps its own items and abilities. */
  fixed: boolean;
  /** Every stat is multiplied by this (1 up to floor 105, then +1% per six floors). */
  statMult: number;
}

const SPECIES_WITH_SETS = Object.keys(TOWER_SETS);

/** One Pokémon from a published set: [item, ability, up to four moves]. */
function fromSet(speciesId: string, item: string, ability: string, moves: string[]): InMon {
  const sp = Dex.species.get(speciesId);
  return {
    species: sp.id, name: sp.name, level: TOWER_LEVEL, hp: 0, maxHp: 0,
    moves: moves.filter(Boolean).map((id) => { const pp = Dex.moves.get(id).pp || 5; return { id, pp, maxPp: pp }; }),
    item: item || undefined, ability: ability || undefined,
  };
}

/** This floor's opponent as the sim wants it.
 *   · a Tycoon (every 10th floor): his fixed six, the numbered ten up to floor 100 and one of the
 *     64 named ones above it;
 *   · an ordinary trainer above floor 100: six different species from the published list, each on
 *     one of its sets, drawn afresh for every battle;
 *   · an ordinary trainer on floors 1-100: six from the floor's own pool (shared towerEarlyTeam). */
export function towerFoe(floor: number, day: number = towerDay(), rnd: () => number = Math.random): TowerFoe {
  const boss = isBossRound(floor);
  const base = { name: towerTrainerName(floor, day), boss, statMult: towerStatBoost(floor) };
  if (boss) {
    const t = floor <= TOWER_LOOP ? TOWER_TYCOONS[floor / BOSS_EVERY - 1] : TOWER_TYCOONS[TOWER_LOOP / BOSS_EVERY + towerTycoonIndex(floor, day)];
    return { ...base, fixed: true, team: t.team.map(([sp, item, ability, ...moves]) => fromSet(sp, item, ability, moves)) };
  }
  if (floor > TOWER_LOOP) {
    const picked = new Set<string>();
    while (picked.size < TOWER_TEAM_SIZE) picked.add(SPECIES_WITH_SETS[Math.floor(rnd() * SPECIES_WITH_SETS.length)]);
    const team = [...picked].map((sp) => {
      const sets = TOWER_SETS[sp];
      const [item, ability, ...moves] = sets[Math.floor(rnd() * sets.length)];
      return fromSet(sp, item, ability, moves);
    });
    return { ...base, fixed: true, team };
  }
  const team: InMon[] = [];
  for (const m of towerEarlyTeam(floor)) {
    const built = buildCaughtMon(m.species, m.level);
    if (!built) continue; // the shared pools only name real species (see towerbattle.test.ts)
    team.push({ species: built.species, name: built.name, level: m.level, hp: 0, maxHp: 0, moves: built.moves, item: m.item });
  }
  return { ...base, fixed: false, team };
}

/** The save fields a finished tower battle changes. A loss sends the run back to trainer 1, or to
 *  101 for anyone who has ever beaten trainer 100; beating trainer 400 sets it back to 101 too. */
export function towerResultPatch(blob: unknown, floor: number, won: boolean): Record<string, number> {
  return towerAfter(floor - 1, Number((blob as any)?.towerBest) | 0, won);
}

/** Tokens the server owes for this result. */
export const towerTokens = (floor: number, won: boolean) => (won ? towerReward(floor) : 0);
