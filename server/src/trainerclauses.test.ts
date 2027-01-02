// The clauses of NPC trainer battles — run with: npx tsx src/trainerclauses.test.ts
import { ServerBattle, type InMon } from "./server-battle.js";
import { TRAINER_OFF_MOVES, TRAINER_OFF_ITEMS, TRAINER_OFF_ABILITIES, TRAINER_NO_ACCURACY_DROP, trainerParty } from "./trainerclauses.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, moves: string[], o: Partial<InMon> = {}): InMon => ({
  species, name: species, level: 50, hp: 999, maxHp: 999, moves: moves.map((id) => ({ id, pp: 20, maxPp: 20 })), ivs: stats(31), evs: stats(0), nature: "Hardy", ...o,
} as InMon);
const raw = (b: ServerBattle): any => (b as any).battle;

// The lists
{
  ok(TRAINER_OFF_MOVES.size === 32 && TRAINER_OFF_ITEMS.size === 4 && TRAINER_OFF_ABILITIES.size === 7 && TRAINER_NO_ACCURACY_DROP.size === 7, "32 moves, 4 items, 7 abilities, 7 adjusted moves");
  ok(["doubleteam", "destinybond", "taunt", "trick", "sandattack", "perishsong", "teleport"].every((m) => TRAINER_OFF_MOVES.has(m)) && !TRAINER_OFF_MOVES.has("toxic"), "the moves by name");
}

// What enters the battle
{
  const t = trainerParty([
    mon("alakazam", ["psychic"], { item: "Focus Sash" }),
    mon("shedinja", ["xscissor"]),
    mon("garchomp", ["earthquake"], { item: "Bright Powder (untradeable)" }),
    mon("snorlax", ["bodyslam"], { item: "Leftovers", ability: "Thick Fat" }),
    mon("garchomp", ["earthquake"], { ability: "Rough Skin" }),
  ]);
  ok(t[0].item === undefined && t[0].ability === undefined, "a Focus Sash stays outside; the ability is left alone");
  ok(t[1].ability === "No Ability", "Wonder Guard does nothing against a trainer");
  ok(t[2].item === undefined && t[2].ability === "No Ability", "Bright Powder and Sand Veil together");
  ok(t[3].item === "Leftovers" && t[3].ability === "Thick Fat" && t[4].ability === "Rough Skin", "anything else is as it was");
}

// In a trainer battle the moves are disabled; in a wild one they are not
{
  const me = () => [mon("alakazam", ["psychic", "taunt", "trick", "doubleteam"], { item: "Focus Sash" }), mon("pidgeot", ["sandattack"])];
  const foe = () => [mon("snorlax", ["splash"]), mon("blissey", ["splash"])];
  const t = new ServerBattle(me(), 0, foe(), { trainer: true, trainerName: "Test" });
  const moves = t.snapshot().myMoves;
  ok(moves.length === 4 && !moves[0].disabled && moves[1].disabled && moves[2].disabled && moves[3].disabled, "against a trainer: Taunt, Trick and Double Team are disabled, Psychic is not");
  ok(raw(t).sides[0].pokemon[0].item === "", "and the Focus Sash was left outside");
  const w = new ServerBattle(me(), 0, [mon("snorlax", ["splash"])], {});
  ok(w.snapshot().myMoves.every((m) => !m.disabled) && raw(w).sides[0].pokemon[0].item === "focussash", "against a wild Pokémon nothing changes");
  t.doMove(1);
  ok(t.snapshot().myMoves[1].disabled && !t.snapshot().myMoves[0].disabled, "and they stay disabled on the next turn");
  const only = new ServerBattle([mon("pidgeot", ["sandattack"])], 0, foe(), { trainer: true, trainerName: "Test" });
  const before = raw(only).sides[1].active[0].hp;
  only.doMove(1);
  ok(raw(only).log.some((l: string) => l.includes("Struggle")) || raw(only).sides[1].active[0].hp < before, "a Pokémon with nothing else Struggles");
}

// Mud-Slap still hits, and no longer lowers accuracy
{
  const run = (trainer: boolean) => {
    let drops = 0;
    for (let n = 0; n < 12; n++) {
      const b = new ServerBattle([mon("sandslash", ["mudslap"])], 0, [mon("snorlax", ["splash"]), mon("blissey", ["splash"])], trainer ? { trainer: true, trainerName: "Test" } : {});
      b.doMove(1);
      const foe = raw(b).sides[1].active[0];
      if ((foe.boosts.accuracy ?? 0) < 0) drops++;
      if (n === 0) ok(foe.hp < foe.maxhp, (trainer ? "against a trainer" : "in the wild") + " Mud-Slap does its damage");
    }
    return drops;
  };
  const wild = run(false), tr = run(true);
  ok(wild >= 10, "in the wild it lowers accuracy (" + wild + " of 12)");
  ok(tr === 0, "against a trainer it never does (" + tr + " of 12)");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
