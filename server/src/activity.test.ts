// Unit test for server/src/activity.ts (memory mode): trades both ways, seven-day cleanup.
import { logChat, logTrade, activityOf, prune, KEEP_MS } from "./activity.js";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m, d ?? ""); } };
const now = Date.now();
logChat("wA", "english", "old line", now - KEEP_MS - 1000);
logChat("wA", "english", "new line", now - 1000);
logTrade({ wallet: "wA", name: "Ann", gave: "1x Potion" }, { wallet: "wB", name: "Bob", gave: "Pikachu Lv5" }, now - 500);
const a = activityOf("wA", "trade", 100, now), b = activityOf("wB", "trade", 100, now);
ok(a[0]?.other === "Bob" && a[0]?.gave === "1x Potion" && a[0]?.got === "Pikachu Lv5", "a trade reads right from the first side", a[0]);
ok(b[0]?.other === "Ann" && b[0]?.gave === "Pikachu Lv5" && b[0]?.got === "1x Potion", "and from the other side", b[0]);
ok(activityOf("wA", "chat", 100, now).map((r) => r.text).join() === "new line", "lines older than 7 days are not shown");
prune(now);
ok(!activityOf("wA", "chat", 100, now - KEEP_MS - 5000).some((r) => r.text === "old line"), "and prune() deletes them");
console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
