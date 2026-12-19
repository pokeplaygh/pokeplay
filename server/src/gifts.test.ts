// NPC gifts, server-side — run with: npx tsx src/gifts.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GIFT_NPCS, MOM_BIKE_GIFT, TOOL_VENDORS, npcGift } from "@pn/shared";
import { giftFor } from "./gifts.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
// customFunction → the map numbers that have an NPC carrying it
const where = new Map<string, number[]>();
for (const f of fs.readdirSync(dir)) {
  const n = /^map(\d+)\.json$/.exec(f);
  if (!n) continue;
  let m: any;
  try { m = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
  for (const npc of m.npcs ?? []) if (npc.customFunction) where.set(npc.customFunction, [...(where.get(npc.customFunction) ?? []), Number(n[1])]);
}

// Every story gift can be had on every map its NPC stands on, once
const gifts = [...Object.keys(GIFT_NPCS), "oldPickaxe"];
for (const fn of gifts) {
  const maps = where.get(fn) ?? [];
  ok(maps.length > 0, `${fn} has an NPC somewhere in the game`);
  const item = npcGift(fn)!;
  ok(maps.every((n) => { const r = giftFor(fn, n, {}, 10); return "item" in r && r.item === item; }), `${fn} gives the ${item} on its own map(s)`);
  ok(maps.every((n) => "error" in giftFor(fn, n, { [item]: 1 })), `…but not to someone who already has it`);
}
ok(npcGift("npcSurf") === "HM03 - Surf" && npcGift("npcMrFugi") === "Poke Flute", "the gifts are the ones the NPCs give");

// Not from the wrong place
{
  const surfMaps = new Set(where.get("npcSurf") ?? []);
  const elsewhere = [1, 2, 3, 4, 5].find((n) => !surfMaps.has(n))!;
  ok("error" in giftFor("npcSurf", elsewhere, {}), "Surf can't be asked for on a map without its NPC");
  ok("error" in giftFor("npcSurf", undefined, {}), "…or with no map at all");
  ok("error" in giftFor("npcSurf", 999_999, {}), "…or on a map that doesn't exist");
}

// A sale is not a gift
for (const [fn, v] of Object.entries(TOOL_VENDORS)) {
  if (v.price === 0) continue;
  const n = (where.get(fn) ?? [])[0];
  ok(npcGift(fn) === undefined && "error" in giftFor(fn, n, {}), `${fn} sells the ${v.item}: it is not handed out`);
}
// Nor is anything else an NPC does
for (const fn of ["npcEliteShop", "npcQuest0", "dropLiftKey", "alteringCaveTicket", "nonsense", ""]) {
  ok("error" in giftFor(fn, (where.get(fn) ?? [1])[0], {}), `"${fn}" gives nothing`);
}

// Mom's Bike: a cutscene, so any map, once
{
  const r = giftFor(MOM_BIKE_GIFT, 1, {});
  ok("item" in r && r.item === "Bike", "Mom gives the Bike");
  ok("item" in giftFor(MOM_BIKE_GIFT, undefined, {}), "…wherever the server thinks the player is");
  ok("error" in giftFor(MOM_BIKE_GIFT, 1, { Bike: 1 }), "…but never a second one");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

// Flash: "catch ten different species of pokemon … and talk to Oak's Assistant" (the original's FAQ)
{
  const n = (where.get("npcOaksAidHM05") ?? [])[0];
  ok("error" in giftFor("npcOaksAidHM05", n, {}, 9), "Oak's aide keeps Flash from someone with 9 species caught");
  ok("item" in giftFor("npcOaksAidHM05", n, {}, 10), "…and gives it at 10");
  ok("item" in giftFor("npcSurf", (where.get("npcSurf") ?? [])[0], {}, 0), "no other gift asks for a Pokédex count");
}
