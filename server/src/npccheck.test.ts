// Standing at the NPC — run with: npx tsx src/npccheck.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GIFT_NPCS, QUEST_RULES } from "@pn/shared";
import { FOSSIL_EXPERT, NPC_REACH, OAKS_LAB, byFunction, isOak, npcDistance, npcProblem, questNpc, type NpcLike } from "./npccheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
const maps: { number: number; name: string; npcs: NpcLike[] }[] = [];
for (const f of fs.readdirSync(dir)) {
  if (!/^map\d+\.json$/.test(f)) continue;
  try { const m = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); maps.push({ number: m.number, name: m.name, npcs: m.npcs ?? [] }); } catch { /* not a map */ }
}
const find = (fits: (n: NpcLike) => boolean) => { for (const m of maps) { const n = m.npcs.find(fits); if (n) return { map: m.number, name: m.name, npc: n }; } return null; };

// Every NPC these checks look for is really in the map data
for (const fn of Object.keys(GIFT_NPCS)) ok(!!find(byFunction(fn)), `a ${fn} gift NPC exists on some map`);
for (const q of QUEST_RULES) ok(!!find(questNpc(q.id)), `quest ${q.id}'s NPC exists on some map`);
const expert = find(FOSSIL_EXPERT)!;
ok(!!expert, "the Fossils Expert exists");
const lab = maps.find((m) => m.name === OAKS_LAB);
ok(!!lab && lab.npcs.some(isOak), "Professor Oak is in his lab");

// Distances
const { map, npc } = expert;
ok(npcDistance(map, { x: npc.x, y: npc.y + 1 }, FOSSIL_EXPERT) === 1, "standing in front of him is 1 tile");
ok(npcProblem(map, { x: npc.x, y: npc.y + 1 }, FOSSIL_EXPERT, "the Fossils Expert") === null, "…which is within reach");
ok(npcProblem(map, { x: npc.x + NPC_REACH, y: npc.y }, FOSSIL_EXPERT, "the Fossils Expert") === null, "the edge of the reach still counts");
const far = npcProblem(map, { x: npc.x + NPC_REACH + 1, y: npc.y }, FOSSIL_EXPERT, "the Fossils Expert");
ok(!!far && far.includes(`${NPC_REACH + 1} tiles away`), `one step further is reported (${far})`);
ok(npcDistance(map, { x: npc.x - 2, y: npc.y - 1 }, FOSSIL_EXPERT) === 3, "distance is counted along the grid");

// The wrong map, an unknown map, an unknown position
const other = maps.find((m) => !m.npcs.some(FOSSIL_EXPERT))!;
ok(npcDistance(other.number, { x: 1, y: 1 }, FOSSIL_EXPERT) === null, "a map without him has no distance");
ok(!!npcProblem(other.number, { x: 1, y: 1 }, FOSSIL_EXPERT, "the Fossils Expert")?.includes("not on map"), "…and is reported as not there");
ok(npcProblem(undefined, { x: 1, y: 1 }, FOSSIL_EXPERT, "x") !== null && npcProblem(-5, { x: 1, y: 1 }, FOSSIL_EXPERT, "x") !== null, "no map, or a map that doesn't exist, is reported");
ok(npcProblem(map, undefined, FOSSIL_EXPERT, "x") !== null, "an unknown position is reported");

// With two that fit, the nearest counts
const two = maps.find((m) => m.npcs.filter(isOak).length > 1);
if (two) {
  const [a, b] = two.npcs.filter(isOak);
  ok(npcDistance(two.number, { x: b.x, y: b.y }, isOak) === 0 && npcDistance(two.number, { x: a.x, y: a.y }, isOak) === 0, "with two that fit, the nearest one counts");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
