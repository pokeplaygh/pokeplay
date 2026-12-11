// Accounting for a party heal — run with: npx tsx src/healcheck.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PC_REACH, TOWER_ARENA, WHITEOUT_WINDOW_MS, healReason, type HealContext } from "./healcheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const nowhere: HealContext = { mapName: "Route 1", npcTypes: ["Youngster", "Lass"], at: { x: 10, y: 10 }, portablePcs: [], placingPortablePc: false, admin: false };

ok(healReason(nowhere) === null, "a heal in the middle of Route 1 can't be accounted for");
ok(healReason({ ...nowhere, npcTypes: [] , at: undefined, mapName: undefined }) === null, "nor one from a player the server can't place");
ok(healReason({ ...nowhere, npcTypes: ["Shopkeeper", "Nurse"] }) === "nurse", "a map with a Nurse on it heals");
ok(healReason({ ...nowhere, mapName: TOWER_ARENA, npcTypes: [] }) === "tower", "the Battle Tower's arena heals");
ok(healReason({ ...nowhere, portablePcs: [{ x: 10, y: 10 + PC_REACH }] }) === "portable pc", "a Portable PC within reach heals");
ok(healReason({ ...nowhere, portablePcs: [{ x: 10, y: 11 + PC_REACH }] }) === null, "one across the map doesn't");
ok(healReason({ ...nowhere, placingPortablePc: true }) === "placing a portable pc", "setting one down heals");
ok(healReason({ ...nowhere, msSinceLoss: 0 }) === "whiteout" && healReason({ ...nowhere, msSinceLoss: WHITEOUT_WINDOW_MS }) === "whiteout", "the trip home after a loss heals");
ok(healReason({ ...nowhere, msSinceLoss: WHITEOUT_WINDOW_MS + 1 }) === null, "a loss a while ago doesn't");
ok(healReason({ ...nowhere, admin: true }) === "admin", "an admin's /heal is accounted for");
ok(healReason({ ...nowhere, npcTypes: [undefined as any, null as any] }) === null, "junk NPC types don't crash it");

// The real maps: the game has Pokémon Centers, and the arena is a real map with no Nurse of its own
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
let centers = 0, arena = false;
for (const f of fs.readdirSync(dir)) {
  if (!/^map\d+\.json$/.test(f)) continue;
  let m: any; try { m = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
  const types: string[] = (m.npcs ?? []).map((n: any) => n.npcType);
  if (healReason({ ...nowhere, mapName: m.name, npcTypes: types }) === "nurse") centers++;
  if (m.name === TOWER_ARENA) arena = true;
}
ok(centers > 50, `the maps have their Pokémon Centers (${centers} with a Nurse)`);
ok(arena, `"${TOWER_ARENA}" is a real map`);

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
