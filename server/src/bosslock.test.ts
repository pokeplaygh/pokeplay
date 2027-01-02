// The 15-minute wait after a defeat, and the Elite Four as one run (bosslock.ts).
import { BOSS_RETRY_MS, E4_ROOMS, E4_OUTSIDE, e4Place } from "@pn/shared";
import { bossFightOf, bossGate, bossStartPatch, bossWonPatch, bossLostPatch, e4Stray } from "./bosslock.js";
import { mapNamed } from "./battlecheck.js";

let pass = 0, fail = 0;
const ok = (c: unknown, name: string, detail?: unknown) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`, detail ?? ""); } };
const NOW = 1_800_000_000_000;

// every room and every lobby is a real map
for (const [league, rooms] of Object.entries(E4_ROOMS)) {
  ok(rooms.length === 5 && rooms.every((r) => !!mapNamed(r)), `${league}: its five rooms exist`, rooms.filter((r) => !mapNamed(r)));
  ok(!!mapNamed(E4_OUTSIDE[league]?.map), `${league}: its lobby exists`);
}
ok(e4Place("Elite Four F3")?.need === 2 && e4Place("Elite Four F3_2")?.need === 3 && e4Place("Elite Four F3_2")?.battle === false, "a room needs the rooms before it; Kanto's after-room needs its own too");
ok(e4Place("Pallet Town") === null && e4Place("Hoenn Champion Room")?.step === 4, "other maps are no league room; the Champion's is the fifth");

// a Gym Leader
{
  const f = bossFightOf("Pewter Gym", { x: 5, y: 3 }, true)!;
  ok(!!f && !f.league && bossFightOf("Route 1", { x: 1, y: 1 }, false) === null, "a Gym Leader is covered, a route trainer is not");
  let save: any = {};
  ok(bossGate(save, f, NOW) === null, "no wait before a defeat");
  save = { ...save, ...bossLostPatch(save, f, NOW) };
  const g = bossGate(save, f, NOW + 60_000);
  ok(!!g && !g.out && /again in 14 minutes/.test(g.text) && g.until === NOW + BOSS_RETRY_MS, "after a defeat: 15 minutes, and it says how long is left", g);
  ok(bossGate(save, f, NOW + BOSS_RETRY_MS - 1) !== null && bossGate(save, f, NOW + BOSS_RETRY_MS) === null, "it ends on the minute");
  ok(bossGate(save, bossFightOf("Cerulean Gym", { x: 5, y: 3 }, true)!, NOW + 1) === null, "another Gym Leader is not affected");
}

// the Elite Four
{
  const room = (i: number) => bossFightOf(E4_ROOMS.Kanto[i], { x: 6, y: 4 }, true)!;
  let save: any = {};
  const apply = (p: Record<string, unknown> | null) => { if (p) save = { ...save, ...p }; };
  ok(bossGate(save, room(2), NOW)?.out === true && /first room/.test(bossGate(save, room(2), NOW)!.text), "the third member can't be fought without the first two");
  ok(bossGate(save, room(0), NOW) === null, "the first can");
  apply(bossStartPatch(save, room(0))); apply(bossWonPatch(save, room(0), 5));
  ok(bossGate(save, room(1), NOW) === null && bossGate(save, room(2), NOW) !== null, "one room won: the second opens, the third does not");
  ok(e4Stray(save, "Elite Four F1_2") === null && e4Stray(save, "Elite Four F2") === null && e4Stray(save, "Elite Four F3") === "Kanto", "standing where the run has reached is fine; further is not");
  apply(bossWonPatch(save, room(1), 5));
  // defeated by the third
  apply(bossLostPatch(save, room(2), NOW));
  const g = bossGate(save, room(0), NOW + 1000);
  ok(!!g && g.out && /Elite Four/.test(g.text) && /15 minutes/.test(g.text), "a defeat locks the whole league for 15 minutes", g);
  ok(bossGate(save, room(2), NOW + 1000) !== null, "also the room it happened in");
  ok(e4Stray(save, "Elite Four F3") === "Kanto" && e4Stray(save, "Elite Four F1") === null, "whoever still stands in the third room is shown out");
  const later = NOW + BOSS_RETRY_MS;
  ok(bossGate(save, room(0), later) === null, "after 15 minutes the first member can be challenged");
  const g2 = bossGate(save, room(2), later);
  ok(!!g2 && /first room/.test(g2.text), "but not the third: the whole Elite Four again", g2);
  ok(bossGate(save, bossFightOf(E4_ROOMS.Johto[0], { x: 1, y: 1 }, true)!, NOW + 1000) === null, "another region's league is not locked");
  // a full run
  for (let i = 0; i < 5; i++) { ok(bossGate(save, room(i), later) === null, `second run: room ${i + 1} opens in turn`); apply(bossStartPatch(save, room(i))); apply(bossWonPatch(save, room(i), 5)); }
  ok(save.e4Run.Kanto === undefined, "beating the Champion ends the run");
  ok(bossGate(save, room(3), later) !== null && bossGate(save, room(0), later) === null, "the next run starts at the first room again");
  // starting over wipes an older run
  apply(bossStartPatch(save, room(0))); apply(bossWonPatch(save, room(0), 5)); apply(bossWonPatch(save, room(1), 5)); apply(bossStartPatch(save, room(0)));
  ok(bossGate(save, room(2), later) !== null, "walking up to the first member again starts a new run");
}

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
if (fail) process.exit(1);
