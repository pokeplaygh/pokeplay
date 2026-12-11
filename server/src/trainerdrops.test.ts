// Trainer key-item drops — run with: npx tsx src/trainerdrops.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STORY_BOSSES } from "@pn/shared";
import { trainerTeams } from "./battlecheck.js";
import { owesKeyItem, trainerKeyItem } from "./trainerdrops.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
const index: Record<string, number> = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
const load = (name: string): any => JSON.parse(fs.readFileSync(path.join(dir, `map${index[name]}.json`), "utf8"));

// Every trainer in the game, fought honestly: who drops what
const drops = new Map<string, string[]>(); // item → "name @ map"
let fights = 0;
for (const name of Object.keys(index)) {
  let m: any;
  try { m = load(name); } catch { continue; }
  for (const npc of m.npcs ?? []) {
    if (!npc.isTrainer && !npc.isGymLeader && STORY_BOSSES[name]?.npcName !== npc.name) continue;
    const at = { x: npc.x, y: npc.y };
    const got = new Set(trainerTeams(m, npc).map((t) => trainerKeyItem(name, at, npc.name, t)));
    if (!got.size) continue;
    fights++;
    for (const item of got) if (item) drops.set(item, [...(drops.get(item) ?? []), `${npc.name} @ ${name}`]);
    // …and never for a team he doesn't bring, or from somewhere he isn't standing
    if (trainerKeyItem(name, at, npc.name, [{ species: "magikarp", level: 1 }]) !== null) ok(false, `${npc.name} @ ${name} pays out for a Lv1 Magikarp`);
    if (trainerKeyItem(name, { x: -1, y: -1 }, npc.name, trainerTeams(m, npc)[0]) !== null) ok(false, `${npc.name} @ ${name} pays out from thin air`);
  }
}
ok(fights > 800, `walked the game's trainers (${fights})`);
ok([...drops.keys()].sort().join() === ["Eon Ticket", "Lift Key", "Lunar Ticket", "Power Ticket", "Secret Key", "Silph Scope"].join(),
  `the six key items, and nothing else, are dropped (${[...drops.keys()].sort().join(", ")})`);
ok(drops.get("Power Ticket")?.join() === "Rival @ Elite Four F5", `the Power Ticket comes from the Kanto Champion only (${drops.get("Power Ticket")?.join("; ")})`);
ok((drops.get("Secret Key") ?? []).every((w) => w.startsWith("Scientist Chase")), "only Scientist Chase holds the Secret Key");
ok((drops.get("Silph Scope") ?? []).some((w) => w === "Giovanni @ Rocket Hideout BF4"), "Giovanni leaves the Silph Scope in the Rocket Hideout");
ok((drops.get("Silph Scope") ?? []).every((w) => w.startsWith("Giovanni")), "nobody else has a Silph Scope");
ok((drops.get("Eon Ticket") ?? []).every((w) => w.startsWith("Wallace")) && (drops.get("Lunar Ticket") ?? []).every((w) => w.startsWith("Cynthia")), "the tickets come from Wallace and Cynthia");
ok((drops.get("Lift Key") ?? []).length >= 1, "a Rocket Grunt holds the Lift Key");
for (const [item, who] of drops) console.log(`  ${item}: ${who.join("; ")}`);

// Silph Co's Giovanni is a story boss with a flag and no item
{
  const m = load("Silph Co F1");
  const npc = (m.npcs ?? []).find((n: any) => n.name === "Giovanni");
  ok(!!npc && trainerKeyItem("Silph Co F1", { x: npc.x, y: npc.y }, "Giovanni", STORY_BOSSES["Silph Co F1"].team) === null, "Silph Co's Giovanni drops nothing");
}
// Unknown maps and missing positions are simply nothing
ok(trainerKeyItem("Nowhere At All", { x: 1, y: 1 }, "Giovanni", []) === null, "an unknown map pays nothing");
ok(trainerKeyItem("Rocket Hideout BF4", undefined, "Giovanni", STORY_BOSSES["Rocket Hideout BF4"].team) === null, "no position, no item");

// Held once
ok(owesKeyItem({}, "Silph Scope") && owesKeyItem({ "Silph Scope": 0 }, "Silph Scope"), "owed to a bag without one");
ok(!owesKeyItem({ "Silph Scope": 1 }, "Silph Scope"), "not owed twice");
ok(!owesKeyItem({}, null), "nothing owed when nothing drops");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
