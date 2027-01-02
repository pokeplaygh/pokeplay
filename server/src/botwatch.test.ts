// Bot watch. Run with: npx tsx src/botwatch.test.ts
import { BREAK_MS, NONSTOP_MS, REFLAG_MS, STEADY_N, noteActivity, noteBattleChoice, noteBattleOpen, pruneBotWatch, resetBotWatch } from "./botwatch.js";

let pass = 0, fail = 0;
const ok = (c: boolean, what: string) => { if (c) pass++; else { fail++; console.log("  ✗", what); } };
const MIN = 60_000;

// Nonstop: a step every minute for 6 hours is flagged once; with breaks it never is.
resetBotWatch();
let t = 0, flags = 0;
for (; t <= NONSTOP_MS + 30 * MIN; t += MIN) if (noteActivity("grinder", t)?.kind === "nonstop") flags++;
ok(flags === 1, "6 hours nonstop is flagged, once");
for (; t <= NONSTOP_MS + REFLAG_MS + 60 * MIN; t += MIN) if (noteActivity("grinder", t)?.kind === "nonstop") flags++;
ok(flags === 2, "still going hours later: flagged again after REFLAG_MS");

let human = 0;
for (let h = 0, s = 0; h < 10; h++) {
  for (let m = 0; m < 50; m++, s += MIN) if (noteActivity("human", s)) human++;
  s += BREAK_MS; // a break each hour
}
ok(human === 0, "a long session with a 10-minute break every hour is never flagged");

// Steady reactions: a script that always answers 2.40s after the battle opens.
resetBotWatch();
let steady: string | null = null;
for (let i = 0, s = 0; i < STEADY_N + 2; i++, s += 20_000) {
  noteBattleOpen("script", s);
  const f = noteBattleChoice("script", s + 2400 + (i % 3) * 20);
  if (f?.kind === "steady") steady = f.detail;
}
ok(!!steady && steady.includes("2.42s"), "near-identical reaction times are flagged, with the delay");

// A person: anything from 1.5s to 6s.
let rnd = 7; const next = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
let personFlag = false;
for (let i = 0, s = 0; i < 200; i++, s += 20_000) {
  noteBattleOpen("person", s);
  if (noteBattleChoice("person", s + 1500 + next() * 4500)?.kind === "steady") personFlag = true;
}
ok(!personFlag, "a person's varied reaction times are never flagged");

// Only the FIRST move of a battle is timed; later ones (after animations) are ignored.
let later = false;
for (let i = 0, s = 0; i < 100; i++, s += 20_000) {
  noteBattleOpen("mixed", s);
  noteBattleChoice("mixed", s + 1500 + next() * 4500);
  if (noteBattleChoice("mixed", s + 9000)?.kind === "steady") later = true;
}
ok(!later, "second and later moves of a battle are not timed");

// Answers after 30s+ (away from the keyboard) don't count towards steadiness.
let afk = false;
for (let i = 0, s = 0; i < 100; i++, s += 120_000) { noteBattleOpen("afk", s); if (noteBattleChoice("afk", s + 60_000)) afk = true; }
ok(!afk, "slow answers are not counted");

// Pruning forgets the idle.
pruneBotWatch(10 ** 9);
flags = 0;
for (let s = 10 ** 9; s < 10 ** 9 + 60 * MIN; s += MIN) if (noteActivity("grinder", s)) flags++;
ok(flags === 0, "after pruning, a returning trainer starts a fresh clock");

console.log(`botwatch: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
