// Outrage (and the other moves that lock their user in: Thrash, Petal Dance): the move button keeps
// its PP figures while locked in, and the confusion that follows is told to the player.
// Run with: npx tsx src/outrage.test.ts
import { ServerBattle } from "./server-battle.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mv = (...ids: string[]) => ids.map((id) => ({ id, pp: 10, maxPp: 10 }));
const mon = (species: string, level: number, o: any = {}) => ({ species, name: species, level, hp: 900, maxHp: 900, moves: mv("tackle"), ...o });

let lockedSeen = 0, badPP = 0, fatigue = 0, confusedTurns = 0, hurtSelf = 0, snapped = 0;
for (let run = 0; run < 40; run++) {
  // A foe that only Splashes and takes almost nothing, so the fight lasts.
  const b = new ServerBattle([mon("dragonite", 5, { moves: mv("outrage", "tackle") })] as any, 0, [mon("steelix", 100, { moves: mv("splash") })] as any, { map: "Route 1" });
  for (let t = 0; t < 12 && !(b as any).battle.ended; t++) {
    const moves = b.snapshot().myMoves;
    if (moves.length === 1 && moves[0].id === "outrage") lockedSeen++;
    for (const m of moves) if (!Number.isFinite(m.pp) || !Number.isFinite(m.maxPp) || (m.id === "outrage" && m.maxPp <= 0)) badPP++;
    const said = b.doMove(1).flatMap((s) => s.events);
    for (const e of said) {
      if (/became confused due to fatigue/.test(e)) fatigue++;
      if (/is confused!/.test(e)) confusedTurns++;
      if (/hurt itself in its confusion/.test(e)) hurtSelf++;
      if (/snapped out of its confusion/.test(e)) snapped++;
    }
  }
}
ok(lockedSeen > 0, `the trainer is locked into Outrage for its later turns (${lockedSeen})`);
ok(badPP === 0, `every move button has real PP figures, locked in or not (${badPP} bad)`);
ok(fatigue >= 30, `Outrage ends in confusion, and the player is told (${fatigue} of 40 fights)`);
ok(confusedTurns > 0 && hurtSelf > 0 && snapped > 0, `confused turns, self-hits and snapping out are told too (${confusedTurns}/${hurtSelf}/${snapped})`);

console.log(fail ? `\n❌ ${fail} FAILED, ${pass} passed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
