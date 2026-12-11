// A thrown ball: caught or not, and how many shakes. Run with: npx tsx src/catch.test.ts
import { catchOutcome } from "./server-battle.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const is = (p: number, roll: number, caught: boolean, shakes: number) => { const o = catchOutcome(p, roll); return o.caught === caught && o.shakes === shakes; };

ok(is(0.4, 0, true, 3) && is(0.4, 0.399, true, 3), "a roll under the chance is a catch, after three shakes");
ok(is(0.4, 0.4, false, 2) && is(0.4, 0.59, false, 2), "a near miss shakes twice");
ok(is(0.4, 0.61, false, 1) && is(0.4, 0.79, false, 1), "a middling one once");
ok(is(0.4, 0.81, false, 0) && is(0.4, 0.999, false, 0), "a bad one not at all");
ok(is(255, 0.999, true, 3) && is(1, 0.999, true, 3), "a Master Ball always holds");
ok(is(0, 0, false, 2) && is(0, 0.999, false, 0), "no chance at all still shakes by the roll, and never catches");
let caught = 0; const N = 20000;
for (let i = 0; i < N; i++) if (catchOutcome(0.3, Math.random()).caught) caught++;
ok(Math.abs(caught / N - 0.3) < 0.02, `the odds are the chance itself (${(caught / N).toFixed(3)} for 0.3)`);

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
