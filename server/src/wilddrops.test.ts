// Stage 3f (wild loot) — run with: npx tsx src/wilddrops.test.ts
import { dailyRoamMap, seasonOfMap, ROAMING_LEGENDARIES } from "@pn/shared";
import { rollWildLoot } from "./wilddrops.js";
import { allItemNames, moveTypeByName } from "./gamedata.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const base = { species: "pidgey", rarity: "Common", legendary: false, leadAlive: true, dropBlessing: false, goldRush: false, swarm: false };

// The data the server now reads
ok(allItemNames().length > 500, "the server sees the item list");
ok(moveTypeByName("Flamethrower") === "Fire", "the server sees move types");
ok(ROAMING_LEGENDARIES.every((r) => r.pool.includes(dailyRoamMap(r.species) ?? "")), "every roamer has a map today");

// Fossil shards: the original's 1 in 60 per Pokémon, one shard; the charm and blessing double it
{
  const m = "Cerulean Cave F4";
  ok(rollWildLoot({ ...base, map: m, rnd: () => 0.0166 }).shards.length === 1, "one shard can drop, under 1 in 60");
  ok(rollWildLoot({ ...base, map: m, rnd: () => 0.017 }).shards.length === 0, "and none at 1 in 60");
  ok(rollWildLoot({ ...base, map: m, rnd: () => 0.02, lead: { heldItem: "Greed Charm" } }).shards.length === 1, "a Greed Charm doubles the odds");
  ok(rollWildLoot({ ...base, map: m, rnd: () => 0.02, lead: { heldItem: "Greed Charm" }, leadAlive: false }).shards.length === 0, "but not on a fainted lead");
  ok(rollWildLoot({ ...base, map: m, rnd: () => 0.019, dropBlessing: true }).shards.length === 1, "the blessing raises them too (+20%)");
  const split: Record<string, number> = {};
  for (let i = 0; i < 60000; i++) for (const sh of rollWildLoot({ ...base, map: m }).shards) split[sh] = (split[sh] ?? 0) + 1;
  const n = Object.values(split).reduce((a, b) => a + b, 0);
  ok(n > 850 && n < 1150 && split["Dome Shard"] > split["Amber Shard"] * 1.5 && split["Helix Shard"] > split["Amber Shard"] * 1.5, `in Cerulean Cave F4: about 1 in 60, Amber 1 : Dome 2 : Helix 2 (${JSON.stringify(split)})`);
  ok(rollWildLoot({ ...base, map: "Route 1", rnd: () => 0 }).shards.length === 0, "no shards off the shard maps");
  ok(rollWildLoot({ ...base, map: "constructor", rnd: () => 0 }).shards.length === 0, "a prototype key isn't a map");
}

// Seasonal tokens
{
  const christmas = ["Frostbite Maze"].find((n) => seasonOfMap(n) === "christmas");
  const map = christmas ?? "";
  if (map) {
    ok(rollWildLoot({ ...base, map }).season === null, "a Common pays no token");
    ok(rollWildLoot({ ...base, map, rarity: "Rare" }).season?.qty === 1, "a Rare pays 1");
    ok(rollWildLoot({ ...base, map, rarity: "ExtremelyRare" }).season?.qty === 3, "an ExtremelyRare pays 3");
    ok(rollWildLoot({ ...base, map, rarity: "ExtremelyRare", legendary: true }).season?.qty === 5, "a Legendary pays 5");
    ok(rollWildLoot({ ...base, map, rarity: "Rare", dropBlessing: true, lead: { heldItem: "Greed Charm" } }).season?.qty === 2, "the charm doubles it, and the blessing's 20% rounds away on one token");
    ok(rollWildLoot({ ...base, map, rarity: "ExtremelyRare", legendary: true, dropBlessing: true }).season?.qty === 6, "a blessing adds 20%: 5 becomes 6");
    ok(rollWildLoot({ ...base, map, rarity: "Rare" }).season?.item === "Christmas Coin", "Christmas pays coins");
  } else ok(false, "found a Christmas map to test");
  // the original's flat event currencies (2026-12-07)
  const one = (o: any) => rollWildLoot({ ...base, ...o }).event;
  ok(seasonOfMap("Corn Maze") === "halloween" && seasonOfMap("Summer Island 1") === "summer", "the event maps are known");
  ok(one({ map: "Corn Maze", rnd: () => 0.011 }).length === 0 && one({ map: "Corn Maze", rnd: () => 0.011, rarity: "ExtremelyRare", lead: { heldItem: "Greed Charm" } }).length === 0, "no charm or rarity helps a Brains roll");
  ok(JSON.stringify(one({ map: "Corn Maze", rnd: () => 1 / 96 })) === '[{"item":"Brains","qty":1}]' && one({ map: "Corn Maze", rnd: () => 1 / 94 }).length === 0, "Brains: 1 in 95 from any wild");
  ok(one({ map: "Corn Maze", rnd: () => 1 / 73, dropBlessing: true }).length === 1 && one({ map: "Corn Maze", rnd: () => 1 / 71, dropBlessing: true }).length === 0, "1 in 72 with a Drop Rate Blessing (the original's)");
  ok(one({ map: "Summer Island 1", rnd: () => 1 / 83 })[0]?.item === "Seashell" && one({ map: "Summer Island 1", rnd: () => 1 / 81 }).length === 0, "Seashells: 1 in 82 on the summer maps (the original's)");
  ok(one({ map: "Summer Island 1", rnd: () => 1 / 63, dropBlessing: true }).length === 1 && one({ map: "Summer Island 1", rnd: () => 1 / 61, dropBlessing: true }).length === 0, "1 in 62 with the blessing");
  ok(one({ map: "Cave of Origin", rnd: () => 0 }).length === 0 && one({ map: "Cave of Origin", rnd: () => 0, season: "summer" })[0]?.item === "Seashell" && one({ map: "Route 1", rnd: () => 0, season: "summer" }).length === 0, "and in Cave of Origin only while Summer runs; never on a plain route");
  ok(one({ map: "Faraway Forest", rnd: () => 0, season: "summer" }).length === 1 && one({ map: "Altering Cave", rnd: () => 0, season: "summer" }).length === 1, "the 600 dex maps and Altering Cave too");
  const treats = (o: any) => one({ map: "Route 1", season: "anniversary", ...o })[0]?.qty;
  ok(one({ map: "Route 1" }).length === 0 && treats({}) === 1 && treats({ elite: true }) === 25, "the Anniversary: 1 Treat a wild, 25 from an Elite, nothing out of season");
  ok(treats({ map: "Cave of Origin" }) === 2 && treats({ map: "Cave of Origin", elite: true }) === 26 && treats({ swarm: true }) === 3 && treats({ swarm: true, elite: true }) === 27, "one more on the bonus maps, two more in a swarm");
  ok(rollWildLoot({ ...base, map: "Route 1", rarity: "ExtremelyRare" }).season === null, "ordinary maps pay no token");
}

// The drop tables
{
  let legend = 0;
  for (let i = 0; i < 300; i++) if (rollWildLoot({ ...base, species: "mewtwo", map: "Cerulean Cave F4", rarity: "ExtremelyRare", legendary: true }).drops.length) legend++;
  ok(legend === 300, "a Legendary always drops something");
  const items = new Set(allItemNames());
  const seen = new Set<string>();
  for (let i = 0; i < 4000; i++) for (const d of rollWildLoot({ ...base, species: "moltres", map: "Mt. Ember", rarity: "ExtremelyRare", legendary: true, dropBlessing: true }).drops) seen.add(d);
  const unknown = [...seen].filter((d) => !items.has(d));
  ok(seen.size > 3, `legendary drops vary (${seen.size} kinds)`);
  ok(unknown.length === 0, "every drop is a real item: " + unknown.join(", "));
  let n = 0;
  for (let i = 0; i < 20_000; i++) if (rollWildLoot({ ...base, species: "pidgey", map: "Route 1", lead: { species: "pikachu", hp: 10 } }).drops.length) n++;
  ok(n < 20_000 * 0.2, `an ordinary wild rarely drops anything (${n} in 20,000)`);
}

// A legendary bird's feather only falls for a lead of the bird's type
{
  const { DROPS, rollWildDrops } = await import("./drops.js");
  const f = (n: string) => DROPS.find((r) => r.item === "Feather of " + n);
  ok(f("Articuno")?.leadType === "Ice" && f("Moltres")?.leadType === "Fire" && f("Zapdos")?.leadType === "Electric", "each feather asks for a lead of its bird's type");
  const tries = (leadTypes: string[]) => { let n = 0; for (let i = 0; i < 4000; i++) if (rollWildDrops({ species: "seel", types: ["Water"], map: "Seafoam Island", leadTypes, blessing: 400 }).includes("Feather of Articuno")) n++; return n; };
  const ice = tries(["Ice", "Water"]), none = tries(["Fire"]);
  ok(ice > 0 && none === 0, `with an Ice lead it can drop (${ice}), with another it cannot (${none})`);
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
