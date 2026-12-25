// The Random queue's teams (rules and sources in shared pvp.ts).
//
// Neither player brings anything: each is handed six different Pokémon drawn from the ORIGINAL
// game's own Random Battle sets (randomsets.ts: the forum topic "Random Battle Sets", 512 species
// and 825 sets). A set gives the level its Pokémon fights at (65 to 100: the weaker the Pokémon,
// the higher), and what it may hold, which ability it may have and which moves it may know; the
// topic's speed figures show 31 IVs and 84 EVs in every stat.
//
// What the topic does not say, so these are ours: one item, one ability and four of the moves are
// drawn evenly from a set's lists; no two Pokémon of one Pokédex number; one Mega Stone a team.
import { Dex } from "@pkmn/sim";
import { PVP_LEVEL } from "@pn/shared";
import { RANDOM_SETS } from "./randomsets.js";
import type { InMon } from "./server-battle.js";

export const RANDOM_POOL: string[] = Object.keys(RANDOM_SETS).filter((sp) => Dex.species.get(sp).exists);
export const RANDOM_TEAM_SIZE = 6;
const MOVES = 4;
const EVS = 84;

const isMegaStone = (item: string) => !!(Dex.items.get(item) as any)?.megaStone;
const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });

/** Six different Pokémon, each on one of its sets. */
export function randomTeam(rnd: () => number = Math.random): InMon[] {
  const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)];
  const team: InMon[] = [];
  const taken = new Set<number>();
  let mega = false;
  for (let guard = 0; team.length < RANDOM_TEAM_SIZE && guard < 500; guard++) {
    const id = pick(RANDOM_POOL);
    const sp = Dex.species.get(id);
    if (taken.has(sp.num)) continue;
    let sets = RANDOM_SETS[id];
    if (mega) sets = sets.filter(([, items]) => !items.some(isMegaStone));
    if (!sets.length) continue;
    const [, items, abilities, moves] = pick(sets); // the set's own level is not used: "All battles are set level 100"
    const item = items.length ? pick(items) : "";
    if (isMegaStone(item)) mega = true;
    taken.add(sp.num);
    const pool = [...moves], known: string[] = [];
    while (known.length < MOVES && pool.length) known.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    team.push({
      species: sp.id, name: sp.name, level: PVP_LEVEL, hp: 1, maxHp: 1,
      moves: known.map((mv) => { const pp = Dex.moves.get(mv).pp || 5; return { id: mv, pp, maxPp: pp }; }),
      item: item || undefined, ability: abilities.length ? pick(abilities) : undefined,
      ivs: stats(31), evs: stats(EVS),
    });
  }
  return team;
}
