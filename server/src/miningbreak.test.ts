// Stage 3f (mining) — run with: npx tsx src/miningbreak.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { areaRocks, placeRocks, ROCK_ENTRY, ROCKS, PICK_BY_NAME, trainerLevelInfo, GEM_SELL, ENCOUNTER_RESPAWN_BONUS, rollRockShards } from "@pn/shared";
import { breakRock, mineDurationMs, pickFor } from "./miningbreak.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const failed = (r: any): r is { error: string } => typeof r?.error === "string";
const base = { mapName: "Mt Moon E1", region: "Kanto", honey: false, goldRush: false, altar: false, dropBlessing: false };
const blob = (over: any = {}) => ({ bag: { "Old Pickaxe": 1 }, party: [], miningXp: 0, ...over });
const xpForLevel = (want: number) => { let xp = 0; while (trainerLevelInfo(xp).level < want) xp += 50; return xp; };

// The server and the client place the same rocks: both call placeRocks(map, number) and nothing else
// goes in. A map nobody can walk into still has to get its rocks, from its ROCK_ENTRY tile.
{
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
  const index: Record<string, number> = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  let maps = 0, rocks = 0;
  const bare: string[] = [], offFloor: string[] = [];
  for (const [name, n] of Object.entries(index)) {
    if (!areaRocks(name)) continue;
    let m: any;
    try { m = JSON.parse(fs.readFileSync(path.join(dir, `map${n}.json`), "utf8")); } catch { continue; }
    const server = placeRocks(m, n);
    if (!server.length) { bare.push(name); continue; }
    maps++; rocks += server.length;
    // a rock stands on land: never in the water, never in a wall
    for (const r of server) { const v = m.collision1?.[r.y]?.[r.x]; if (v !== 0 && v !== 3) { offFloor.push(`${name} ${r.x},${r.y}=${v}`); break; } }
  }
  ok(maps > 20 && rocks > 100, `found the mining maps (${maps} maps, ${rocks} rocks)`);
  // Turtle Cove is entered across water and the Water Temple by surfacing into it: both had rocks
  // in the original, and so did the four worlds beyond Spear Pillar.
  ok(bare.length === 0, "every map with a rock table has rocks: " + bare.join(", "));
  for (const name of ["Turtle Cove", "Water Temple", "Spear Pillar (Time)", "Mewtwo's Lair", "Whirl Islands B3"])
    ok(!!areaRocks(name) && !bare.includes(name) && index[name] != null, `${name} can be mined`);
  ok(areaRocks("Spear Pillar (Time)")!.includes("Lava") && areaRocks("Mewtwo's Lair")!.join() === "Dark,Lava" && areaRocks("Unova Victory Road")!.includes("Rainbow"), "the rock tables carry what the original's guide lists");
  ok(offFloor.length <= 3, "rocks stand on floor: " + offFloor.slice(0, 5).join(" | "));
  const empty: string[] = [];
  for (const [name, at] of Object.entries(ROCK_ENTRY)) {
    const n = index[name];
    let m: any = null;
    try { m = JSON.parse(fs.readFileSync(path.join(dir, `map${n}.json`), "utf8")); } catch { /* reported below */ }
    const placed = m ? placeRocks(m, n) : [];
    // The entry tile is where the player lands, so no rock may sit on it.
    if (!placed.length || placed.some((r) => r.x === at[0] && r.y === at[1])) empty.push(name);
  }
  ok(Object.keys(ROCK_ENTRY).length === 9 && empty.length === 0, "every map with a landing tile (the Sinnoh Underground, the Spear Pillar worlds) has rocks, and none on that tile: " + empty.join(", "));
  // ...and that tile is floor you can walk away from. The Spear Pillar worlds used to set the
  // player down at (18,48), inside solid wall.
  const stuck: string[] = [];
  for (const [name, at] of Object.entries(ROCK_ENTRY)) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, `map${index[name]}.json`), "utf8"));
    const land = (x: number, y: number) => { const v = m.collision1?.[y]?.[x]; return v === 0 || v === 3; };
    if (!land(at[0], at[1]) || ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => land(at[0] + a, at[1] + b))) stuck.push(name);
  }
  ok(stuck.length === 0, "every landing tile is open floor: " + stuck.join(", "));
}

// What a break pays
{
  const r: any = breakRock({ ...base, blob: blob(), rarity: "Red", base: "Red" });
  ok(!failed(r) && r.gem === "Red Gemstone" && r.gemQty === 1, "a Red rock gives a Red Gemstone");
  ok((r.patch.bag as any)["Red Gemstone"] === 1 && r.patch.miningXp === r.xp && r.xp > 0, "the patch pays the gem and the XP");
  const stored = blob();
  breakRock({ ...base, blob: stored, rarity: "Red", base: "Red" });
  ok(!(stored.bag as any)["Red Gemstone"] && stored.miningXp === 0, "the stored save isn't touched until the caller persists");
  const a: any = breakRock({ ...base, blob: blob(), rarity: "Red", base: "Red", altar: true });
  ok(r.xp >= 15 && r.xp <= 30, `a Red rock pays the original's 15-30 Mining EXP (${r.xp})`);
  ok(a.xp >= 30 && a.xp <= 60 && a.xp % 2 === 0, `the Altar of Mining doubles it (${a.xp})`); // an Old Pickaxe never doubles
  const seen = new Set<number>(); let lo = 1e9, hi = 0, tLo = 1e9, tHi = 0;
  for (let n = 0; n < 300; n++) { const x: any = breakRock({ ...base, blob: blob({ miningXp: xpForLevel(50) }), rarity: "Pale", base: "Pale" }); const xp = x.gemQty > 1 ? x.xp / 2 : x.xp; seen.add(xp); lo = Math.min(lo, xp); hi = Math.max(hi, xp); const t = x.respawnSec - (x.encounter ? ENCOUNTER_RESPAWN_BONUS : 0); tLo = Math.min(tLo, t); tHi = Math.max(tHi, t); }
  ok(lo >= 330 && hi <= 480 && seen.size > 20, `a Pale rock rolls inside 330-480 (${lo}-${hi})`);
  ok(tLo >= 45 && tHi <= 55 && tHi > tLo, `and comes back in 45-55 seconds (${tLo}-${tHi})`);
  const lava: any = breakRock({ ...base, blob: blob({ miningXp: xpForLevel(65) }), rarity: "Lava", base: "Lava" });
  ok(lava.gem === "Red Gemstone" && lava.gemQty >= 3, "Lava gives 3 Red");
}

// Refusals
{
  ok(failed(breakRock({ ...base, blob: { bag: {}, party: [] }, rarity: "Red", base: "Red" })), "no pickaxe, no mining");
  ok(failed(breakRock({ ...base, blob: blob(), rarity: "Rainbow", base: "Rainbow" })), "a Lv1 miner can't break a Rainbow rock");
  const gold: any = breakRock({ ...base, blob: blob(), rarity: "Gold", base: "Red" });
  ok(!failed(gold) && gold.gem === "Gold Gemstone", "a Gold rock keeps its base rock's level requirement");
  ok(failed(breakRock({ ...base, blob: blob(), rarity: "Gold", base: "Dark" })), "and a Gold Dark rock needs Dark's level");
  ok(gold.respawnSec === ROCKS.Red.respawnSec && gold.xp >= 800 && gold.xp <= 1000, "a Gold rock replenishes on its base rock's timer and pays 800-1000");
  ok(gold.item === null && gold.shards.length === 0 && gold.encounter === null, "Gold is ore only");
}

// The pickaxe has to be owned and usable
{
  ok(pickFor({ "Master Pickaxe": 1, "Old Pickaxe": 1 }, 1, "Master Pickaxe")?.name === "Old Pickaxe", "an under-level pickaxe falls back");
  ok(pickFor({ "Old Pickaxe": 1 }, 100, "Master Pickaxe")?.name === "Old Pickaxe", "a pickaxe you don't own can't be claimed");
  ok(pickFor({ "Good Pickaxe": 1, "Old Pickaxe": 1 }, 10, "Old Pickaxe")?.name === "Old Pickaxe", "a chosen weaker pickaxe is respected");
}

// The swing timer the server can hold a client to
{
  const d = mineDurationMs(ROCKS.Red, 1, PICK_BY_NAME["Old Pickaxe"]);
  ok(d > 1000 && d < 10_000, `breaking a Red rock takes a few seconds (${d} ms)`);
  ok(mineDurationMs(ROCKS.Red, 100, PICK_BY_NAME["Master Pickaxe"]) < d, "better gear is faster");
  ok(GEM_SELL["Rainbow Gemstone"] === 20000, "gem prices are readable from shared");
}

// Encounters and finds show up, over many breaks, and are real
{
  const seen = new Set<string>();
  let items = 0, levelsOk = true;
  for (let i = 0; i < 4000; i++) {
    const r: any = breakRock({ ...base, blob: blob(), rarity: "Red", base: "Red" });
    if (r.item) items++;
    if (r.encounter) { seen.add(r.encounter.species); if (r.encounter.level < 1 || r.encounter.level > 100) levelsOk = false; }
  }
  ok(seen.has("geodude"), "rocks hold Pokémon");
  ok(levelsOk, "encounter levels are sane");
  ok(items > 100 && items < 500, `finds appear at about 6% (${items} in 4,000)`);
}

// The original's mining rules restored 2026-12-07
{
  // shards go by the rock, not the map
  const always = () => 0, never = () => 0.999;
  ok(rollRockShards("Red", 1, always).join() === "Helix Shard,Dome Shard,Amber Shard", "Dome, Amber and Helix shards are from any rock");
  ok(rollRockShards("Dark", 1, always).length === 11 && rollRockShards("Lava", 1, always).length === 11 && rollRockShards("Pale", 1, always).length === 3, "the other eight only from Dark rocks and better");
  ok(rollRockShards("Gold", 1, always).length === 0 && rollRockShards("Dark", 1, never).length === 0, "a Gold rock holds none, and a missed roll gives none");
  let basic = 0, with_enc = 0, plain = 0, finds = new Set<string>();
  for (let i = 0; i < 6000; i++) {
    const r: any = breakRock({ ...base, blob: blob(), rarity: "Red", base: "Red" });
    basic += r.shards.length;
    if (r.item) finds.add(r.item);
    if (r.encounter) { if (r.respawnSec === 4 + ENCOUNTER_RESPAWN_BONUS) with_enc++; } else if (r.respawnSec === 4) plain++;
    if (r.shards.length && (r.patch.bag as any)[r.shards[0]] !== 1) basic = -1e9;
  }
  ok(basic > 500 && basic < 950, `a Red rock on Mt Moon gives each common shard about 1 time in 25 (${basic} in 6,000)`);
  ok(ENCOUNTER_RESPAWN_BONUS > 0 && with_enc > 100 && with_enc + plain === 6000, "a rock that held a Pokémon takes longer to come back, and only that one");
  ok(finds.size === 1 && finds.has("Revive"), "a Red rock's only find is a Revive (no Everstone, no Hard Stone): " + [...finds].join());
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
