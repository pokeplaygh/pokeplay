// Trainer prize rematch windows (rematch.ts). Run: npx tsx src/rematch.test.ts
import { prizeDue, prizePaidPatch, trainerKey, ROUTE_REMATCH_MS, ELITE_REMATCH_MS, PRIZED_FIELD } from "./rematch.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };
const t0 = 1_800_000_000_000;
const k = trainerKey("Route 3", { x: 10, y: 4 });
ok(k === "Route 3@10,4", "a trainer is keyed by map and tile");
ok(prizeDue({}, k, "route", t0), "a fresh save is paid a route trainer's prize");
let save: any = { ...prizePaidPatch({}, k, "route", t0) };
ok(!prizeDue(save, k, "route", t0 + 1000), "not again a second later");
ok(!prizeDue(save, k, "route", t0 + ROUTE_REMATCH_MS - 1), "nor just before 24 hours");
ok(prizeDue(save, k, "route", t0 + ROUTE_REMATCH_MS), "but again after 24 hours");
ok(prizeDue(save, trainerKey("Route 3", { x: 11, y: 4 }), "route", t0 + 1000), "another trainer is his own");
const e = trainerKey("Elite Four F1", { x: 5, y: 5 });
save = { ...save, ...prizePaidPatch(save, e, "elite", t0) };
ok(!prizeDue(save, e, "elite", t0 + ELITE_REMATCH_MS - 1) && prizeDue(save, e, "elite", t0 + ELITE_REMATCH_MS), "the Elite Four every 30 minutes");
ok(!prizeDue(save, k, "route", t0 + 1000), "recording one keeps the others");
const g = trainerKey("Pewter Gym", { x: 6, y: 2 });
ok(prizeDue({}, g, "leader", t0), "a leader pays the first time");
ok(!prizeDue({}, g, "leader", t0, true), "never when his badge is already held (beaten before this rule)");
save = { ...save, ...prizePaidPatch(save, g, "leader", t0) };
ok(!prizeDue(save, g, "leader", t0 + 10 * 365 * 86_400_000), "and never again once paid");
const later = prizePaidPatch(save, trainerKey("Route 4", { x: 1, y: 1 }), "route", t0 + ROUTE_REMATCH_MS + 1);
ok(!(k in (later as any)[PRIZED_FIELD]) && g in (later as any)[PRIZED_FIELD], "expired windows are dropped, a leader's stays");
ok(prizeDue({ [PRIZED_FIELD]: "junk" }, k, "route", t0) && prizeDue(null, k, "route", t0), "a junk or missing field reads as empty");
console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
