// Double and triple battles — run with: npx tsx src/multi.test.ts
import { MULTI_BATTLES_OPEN, type MultiChoice, type MultiState } from "@pn/shared";
import { MultiBattle, type InMon } from "./server-battle.js";
import { chooseMulti, dropMulti, forfeitMulti, multiOf, resetMulti, startMulti, timeUp } from "./multi.js";
import type { Seat } from "./pvp.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, moves: string[], extra: Partial<InMon> = {}): InMon => ({
  species, name: species, level: 100, hp: 1, maxHp: 1, moves: moves.map((id) => ({ id, pp: 10, maxPp: 10 })), ivs: stats(31), evs: stats(0), nature: "Hardy", ...extra,
});
const team = (): InMon[] => [
  mon("pikachu", ["thunderbolt", "protect", "helpinghand", "discharge"]),
  mon("gyarados", ["waterfall", "earthquake"]),
  mon("snorlax", ["bodyslam", "protect"]),
  mon("gengar", ["shadowball"], { shiny: true, form: "halloween" }),
];
const move = (n: number, target?: number): MultiChoice => ({ kind: "move", move: n, target });

ok(MULTI_BATTLES_OPEN === false, "doubles and triples are built but not released");

// Doubles: two a side, an answer for each, aimed moves need a target
{
  const b = new MultiBattle([team(), team()], 2);
  const s = b.snapshot(0);
  ok(s.size === 2 && s.me.map((m) => m?.species).join() === "pikachu,gyarados" && s.foe.map((m) => m?.species).join() === "pikachu,gyarados", "two Pokémon a side on the field");
  ok(s.ask.length === 2 && s.ask[0].slot === 0 && s.ask[1].slot === 1 && s.ask.every((a) => a.kind === "move"), "each one on the field is asked for a move");
  const tb = s.ask[0].moves[0], prot = s.ask[0].moves[1], hh = s.ask[0].moves[2], dis = s.ask[0].moves[3];
  ok(tb.id === "thunderbolt" && tb.aim && !prot.aim && hh.aim && !dis.aim, "Thunderbolt and Helping Hand are aimed; Protect and Discharge are not");
  ok(!b.choose(0, [move(1, 1)]).ok && !b.choose(0, [move(1), move(1, 1)]).ok && !b.choose(0, [move(1, 5), move(1, 1)]).ok && !b.choose(0, [move(9, 1), move(1, 1)]).ok, "one answer each, a target where one is needed, a real move: anything else is refused");
  ok(b.owes(0) && b.owes(1), "a refused answer changes nothing");
  const r1 = b.choose(0, [move(1, 1), move(1, 2)]); // Thunderbolt at their Pikachu, Waterfall at their Gyarados (neither can knock out)
  ok(r1.ok && !r1.events && !b.owes(0) && b.owes(1) && b.snapshot(0).ask.length === 0, "the first to answer waits for the other");
  ok(!b.choose(0, [move(1, 1), move(1, 2)]).ok, "and can't answer twice");
  const r2 = b.choose(1, [move(2), move(1, 2)]); // Protect; Waterfall at my Gyarados
  ok(r2.ok && !!r2.events && r2.events[0].some((l) => l === "Pikachu used Thunderbolt!") && r2.events[1].some((l) => l === "The foe's Pikachu used Thunderbolt!"), "when both have answered the turn plays, and each side reads it its own way");
  {
    const mine = r2.steps![0], theirs = r2.steps![1];
    const mv = mine.find((x) => x.events.includes("Pikachu used Thunderbolt!"));
    ok(!!mv && mv.side === "me" && mv.fx.some((f) => f.kind === "move" && f.who === "me") && theirs.some((x) => x.events.includes("The foe's Pikachu used Thunderbolt!") && x.side === "foe" && x.fx.some((f) => f.kind === "move" && f.who === "foe")), "the turn also comes as steps: the attacker, as each side sees it");
    const hit = mine.find((x) => x.fx.some((f) => f.kind === "hit"));
    const h = hit?.fx.find((f) => f.kind === "hit");
    ok(!!hit && !!h && (hit[h.who][h.slot]?.hp ?? 1e9) < (hit[h.who][h.slot]?.maxHp ?? 0), "a hit says who was hit, and the field after it has the HP down");
    ok(mine.length === theirs.length && mine.every((x, k) => JSON.stringify(x.me) === JSON.stringify(theirs[k].foe) && JSON.stringify(x.foe) === JSON.stringify(theirs[k].me)), "both sides get the same field, mirrored");
    ok(JSON.stringify(mine.at(-1)!.me.map((m) => m?.hp ?? null)) === JSON.stringify(b.snapshot(0).me.map((m) => m?.hp ?? null)) && JSON.stringify(mine.at(-1)!.foe.map((m) => m?.hp ?? null)) === JSON.stringify(b.snapshot(0).foe.map((m) => m?.hp ?? null)), "the last step leaves the field as the snapshot has it");
  }
  ok(b.turns() === 2 && b.snapshot(1).foe.length === 2, "and the next turn begins");
}

// A knocked-out Pokémon is replaced; with nobody left its slot stays empty; the last one down ends it
{
  const weak = (): InMon[] => [mon("magikarp", ["splash"]), mon("magikarp", ["splash"]), mon("magikarp", ["splash"])];
  const strong = (): InMon[] => [mon("pikachu", ["thunderbolt"], { evs: stats(252) }), mon("raichu", ["thunderbolt"], { evs: stats(252) })];
  const b = new MultiBattle([strong(), weak()], 2);
  b.choose(1, [move(1), move(1)]);
  const r = b.choose(0, [move(1, 1), move(1, 2)]);
  ok(!!r.events && r.events[0].filter((l) => /fainted/.test(l)).length === 2, "both Magikarp go down");
  ok(r.steps![0].filter((x) => x.fx.some((f) => f.kind === "faint")).length === 2 && r.steps![0].filter((x) => x.fx.some((f) => f.kind === "faint")).every((x) => { const f = x.fx.find((y) => y.kind === "faint")!; return x[f.who][f.slot] === null; }), "each faint is a step of its own, and leaves the place empty");
  const s = b.snapshot(1);
  ok(s.ask.length === 1 && s.ask[0].kind === "switch" && !b.owes(0) && s.me.every((m) => m === null), "two slots are empty and one Pokémon is left: one replacement is asked for");
  ok(!b.choose(1, [{ kind: "switch", to: 0 }]).ok && !b.choose(1, [move(1)]).ok, "not a fainted one, and not a move");
  ok(b.choose(1, [{ kind: "switch", to: 2 }]).ok, "the last Magikarp comes in");
  const s2 = b.snapshot(1);
  ok(s2.me.filter(Boolean).length === 1 && s2.ask.length === 1 && s2.ask[0].kind === "move", "it stands alone, and only it is asked");
  b.choose(1, [move(1)]);
  const slot = b.snapshot(0).foe.findIndex(Boolean);
  const end = b.choose(0, [move(1, slot + 1), move(1, slot + 1)]);
  ok(!!end.events && b.ended() && b.winner() === 0 && b.snapshot(0).result === "win" && b.snapshot(1).result === "lose", "the last one down ends the match");
}

// Triples: three a side
{
  const b = new MultiBattle([team(), team()], 3);
  const s = b.snapshot(1);
  ok(s.size === 3 && s.me.length === 3 && s.me.every(Boolean) && s.ask.length === 3 && s.myParty.filter((p) => p.active).length === 3, "three Pokémon a side on the field");
  ok(b.choose(0, [move(2), move(2), move(2)]).ok, "Protect, Earthquake and Protect need no target");
  const r = b.choose(1, [move(1, 2), { kind: "switch", to: 3 }, move(1, 2)]);
  // read from the step it comes in on: an Earthquake in the same turn can knock it out again
  const came = r.steps?.[0].find((x) => x.fx.some((f) => f.kind === "enter" && f.who === "foe" && f.slot === 1));
  ok(r.ok && !!r.events && came?.foe[1]?.species === "gengar" && came?.foe[1]?.form === "halloween" && came?.foe[1]?.shiny === true && r.steps![1].some((x) => x.fx.some((f) => f.kind === "enter" && f.who === "me" && f.slot === 1) && x.me[1]?.species === "gengar"), "a move, a switch and a move in one turn; the newcomer shows its shine and costume to both");
  ok(!b.choose(0, [move(1, 1), move(1, 1), { kind: "switch", to: 3 }, { kind: "switch", to: 3 }] as any).ok, "four answers for three Pokémon is refused");
}

// The matches: start, answers, forfeit, leaving, time
{
  resetMulti();
  const got: Record<string, MultiState[]> = { A: [], B: [] };
  const seat = (sid: string): Seat => ({ sid, wallet: "w" + sid, name: sid, team: team(), send: (t, m) => { if (t === "multi:state") got[sid].push(m as MultiState); } });
  const m = startMulti(2, seat("A"), seat("B"), 1000)!;
  ok(!!m && multiOf("A") === m && multiOf("B") === m && got.A.length === 1 && got.A[0].opponent === "B" && got.A[0].snapshot.ask.length === 2 && got.A[0].left > 60_000, "starting a match sends both players the field and what to choose");
  chooseMulti("A", [move(9, 1), move(1, 1)], 2000);
  ok(got.A.at(-1)!.events[0] === "You can't do that right now." && got.B.length === 1, "a bad answer is refused, to that player only");
  chooseMulti("A", [move(2), move(2)], 2000);
  ok(got.A.at(-1)!.snapshot.ask.length === 0 && got.B.length === 1, "a good one waits for the other");
  chooseMulti("B", [move(2), move(2)], 3000);
  ok(got.B.at(-1)!.events.length > 0 && got.A.at(-1)!.snapshot.turn === 2 && got.A.at(-1)!.left > 60_000 && got.A.at(-1)!.left <= 120_000, "then the turn is sent to both, with a fresh minute on top of the time the turn takes to watch");
  chooseMulti("A", [move(2), move(2)], 4000);
  timeUp(m);
  ok(m.over && m.outcome?.winner === 0 && m.outcome.why === "timeout" && got.B.at(-1)!.snapshot.result === "lose" && got.A.at(-1)!.snapshot.result === "win" && !multiOf("A") && !multiOf("B"), "the one being waited for when time runs out loses");

  const m2 = startMulti(3, seat("A"), seat("B"), 1000)!;
  forfeitMulti("B");
  ok(m2.over && m2.outcome?.winner === 0 && got.B.at(-1)!.snapshot.result === "lose" && got.B.at(-1)!.snapshot.ask.length === 0, "a forfeit ends it");
  const m3 = startMulti(2, seat("A"), seat("B"), 1000)!;
  dropMulti("A");
  ok(m3.over && m3.outcome?.winner === 1 && m3.outcome.why === "left" && got.B.at(-1)!.snapshot.result === "win", "leaving loses it");
  const m4 = startMulti(2, seat("A"), seat("B"), 1000)!;
  timeUp(m4);
  ok(m4.over && m4.outcome?.winner === null && got.A.at(-1)!.snapshot.result === "draw", "nobody answering is a draw");
  resetMulti();
}

console.log(fail ? `\n❌ FAIL — ${pass} passed, ${fail} failed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
