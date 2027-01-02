// Treasure Chests — run with: npx tsx src/chests.test.ts
import fs from "node:fs";
import { CHEST_KEY, CHEST_LIFE_MS, CHEST_MAPS, CHEST_REWARDS, CHEST_TICKET, chestSpots, isWalkable, isWater, placeRocks, rollChestReward } from "@pn/shared";
import { mapNamed } from "./battlecheck.js";
import { activeChests, clearChests, openChest, spawnChest } from "./chests.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// The original's locations all exist here, and nearly all of them have somewhere to put a chest
{
  const missing = CHEST_MAPS.filter((n) => !mapNamed(n));
  ok(missing.length === 0, "every listed map exists: " + missing.join(", "));
  ok(new Set(CHEST_MAPS).size === CHEST_MAPS.length, "no map is listed twice");
  const empty = CHEST_MAPS.filter((n) => mapNamed(n) && chestSpots(mapNamed(n) as any).length === 0);
  ok(empty.length <= CHEST_MAPS.length * 0.1, `at most a tenth of them have no spot (${empty.length} of ${CHEST_MAPS.length}: ${empty.join(", ")})`);
  let bad = "";
  for (const n of CHEST_MAPS) {
    const m: any = mapNamed(n);
    for (const [x, y] of chestSpots(m)) {
      const v = m.collision1?.[y]?.[x];
      if (v == null || !isWalkable(v, { surfing: false } as any) || isWater(v)) bad ||= `${n} ${x},${y}`;
      if ((m.exits ?? []).some((e: any) => Math.abs(e.x - x) + Math.abs(e.y - y) <= 1)) bad ||= `${n} ${x},${y} is at a door`;
      if ((m.npcs ?? []).some((e: any) => Math.abs(e.x - x) + Math.abs(e.y - y) <= 1)) bad ||= `${n} ${x},${y} is beside an NPC`;
    }
  }
  ok(!bad, "every spot is dry floor, away from doors and NPCs: " + bad);
}

// The rewards: the guide's eighteen, and only items the game has
{
  const items = new Set((JSON.parse(fs.readFileSync(new URL("../../client/public/data/items.json", import.meta.url), "utf8")) as { name: string }[]).map((i) => i.name));
  ok(CHEST_REWARDS.length === 18 && CHEST_REWARDS.every((r) => items.has(r.item) && r.qty >= 1 && r.w > 0), "eighteen rewards, each a real item");
  ok(items.has(CHEST_KEY) && items.has(CHEST_TICKET), "the key and the ticket are real items");
  ok(CHEST_REWARDS.reduce((s, r) => s + r.w, 0) === 100, "the weights add up to 100");
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) seen.add(rollChestReward(() => i / 1000).item);
  ok(seen.size === 18, "every reward can come up");
  ok(rollChestReward(() => 0).item === "Repeat Ball" && rollChestReward(() => 0.9999).item === "Cherish Ball", "from the first to the last");
}

// A chest: put down on open floor, off the rocks, opened once, by someone who can
{
  clearChests();
  const now = 1_000_000;
  const c = spawnChest(now, "Mt Moon Main", () => 0.5)!;
  const m: any = mapNamed("Mt Moon Main");
  ok(!!c && c.map === m.number && c.region === "Kanto" && c.until === now + CHEST_LIFE_MS, "a chest appears on the map asked for");
  ok(!placeRocks(m, m.number).some((r) => r.x === c.x && r.y === c.y), "not on a rock");
  ok(activeChests(now).length === 1, "and is listed");
  const near = { x: c.x + 1, y: c.y };
  const full = { [CHEST_KEY]: 2, [CHEST_TICKET]: 1, "Poke Ball": 3 };
  const e1 = openChest(c.map, near, c.x, c.y, { [CHEST_TICKET]: 1 }, now);
  ok("error" in e1 && e1.error === "You need a Treasure Key to open this chest.", "no key: the original's line");
  const e2 = openChest(c.map, near, c.x, c.y, { [CHEST_KEY]: 1 }, now);
  ok("error" in e2 && e2.error.includes(CHEST_TICKET), "no Lunar Ticket: refused");
  // While Sinnoh (where the ticket is won) is closed, the Kanto Champion title stands in for it.
  const e2b = openChest(c.map, near, c.x, c.y, { [CHEST_KEY]: 1 }, now, Math.random, ["beatGiovanni"]);
  ok("error" in e2b && e2b.error.includes(CHEST_TICKET), "no ticket and not the Kanto Champion: still refused");
  const e2c = openChest(c.map, { x: c.x + 9, y: c.y }, c.x, c.y, { [CHEST_KEY]: 1 }, now, Math.random, ["beatKantoE4"]);
  ok("error" in e2c && e2c.error.includes("too far"), "the Kanto Champion without a ticket gets past the ticket check (Sinnoh is closed)");
  const e3 = openChest(c.map, { x: c.x + 9, y: c.y }, c.x, c.y, full, now);
  ok("error" in e3 && e3.error.includes("too far"), "from across the map: refused");
  const e4 = openChest(c.map + 1, near, c.x, c.y, full, now);
  ok("error" in e4 && !!e4.gone, "from another map: there is no chest there");
  ok(activeChests(now).length === 1, "none of that opened it");
  const r = openChest(c.map, near, c.x, c.y, full, now, () => 0);
  ok(!("error" in r) && r.reward.item === "Repeat Ball" && r.bag[CHEST_KEY] === 1 && r.bag["Repeat Ball"] === 5 && r.bag["Poke Ball"] === 3 && full[CHEST_KEY] === 2,
    "opened: one key gone, the reward in, the rest of the bag as it was");
  const again = openChest(c.map, near, c.x, c.y, full, now);
  ok("error" in again && !!again.gone && activeChests(now).length === 0, "only one person opens a chest");
  const last = openChest(c.map, near, c.x, c.y, full, now);
  ok("error" in last, "and asking again changes nothing");
  // the last key
  const d = spawnChest(now, "Mt Moon Main", () => 0.25)!;
  const one = openChest(d.map, { x: d.x, y: d.y }, d.x, d.y, { [CHEST_KEY]: 1, [CHEST_TICKET]: 1 }, now, () => 0.9999);
  ok(!("error" in one) && !(CHEST_KEY in one.bag) && one.bag["Cherish Ball"] === 1 && one.bag[CHEST_TICKET] === 1, "the last key leaves the bag; the ticket stays");
  // lifetime
  const old = spawnChest(now, "Mt Moon Main")!;
  ok(activeChests(now + CHEST_LIFE_MS - 1).length === 1 && activeChests(now + CHEST_LIFE_MS).length === 0, "an unopened chest goes after its time");
  ok("error" in openChest(old.map, { x: old.x, y: old.y }, old.x, old.y, full, now + CHEST_LIFE_MS), "and can't be opened after it");
  // anywhere in the world
  clearChests();
  let made = 0;
  for (let i = 0; i < 40; i++) if (spawnChest(now)) made++;
  const all = activeChests(now);
  ok(made === 40 && new Set(all.map((x) => `${x.map}:${x.x},${x.y}`)).size === 40, "forty random chests, no two on one tile");
  ok(all.every((x) => CHEST_MAPS.includes(x.mapName)), "all on the original's locations");
  ok(spawnChest(now, "No Such Map") === null, "an unknown map gets none");
  clearChests();
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
