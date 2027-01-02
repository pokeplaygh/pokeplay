// The past winners list (eventwinners.ts). Run: npx tsx src/eventwinners.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-winners-"));
process.env.PP_DATA_DIR = dir;
const W = await import("./eventwinners.js");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) pass++; else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };

ok(W.recentWinners().length === 0, "nobody has won yet");
W.recordWinner({ event: "Fishing Contest", winner: "Ann", what: "a Shiny Magikarp (Common, 1 in 1,024)", where: "Angler's Lake", pack: 50 }, 1000);
W.recordWinner({ event: "Gold Rush", winner: "Bob", what: "12 Gold rocks", where: "Mt Moon", pack: 50 }, 2000);
W.recordWinner({ event: "Ubers Tournament", winner: "Cy\nFAKE LINE" }, 3000);
W.recordWinner({ event: "", winner: "Nobody" }, 4000);
const r = W.recentWinners();
ok(r.length === 3 && r[0].event === "Ubers Tournament" && r[2].winner === "Ann", "newest first; a win with no event name is not kept", r);
ok(r[0].winner === "Cy FAKE LINE" && r[0].pack === undefined && r[1].pack === 50, "line breaks are flattened; the pack is kept only when one was won", r);
ok(!JSON.stringify(r).includes("wallet"), "no wallet in the list");
for (let i = 0; i < 400; i++) W.recordWinner({ event: "Gold Rush", winner: `T${i}` }, 5000 + i);
ok(W.recentWinners(1000).length === 300 && W.recentWinners(1)[0].winner === "T399", "the last 300 are kept");
const onDisk = JSON.parse(fs.readFileSync(path.join(dir, "event-winners.json"), "utf8"));
ok(Array.isArray(onDisk) && onDisk.length === 300, "and they are on disk");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
