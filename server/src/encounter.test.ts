// Server-rolled wild encounters (encounter.ts). Run: npx tsx src/encounter.test.ts
import { rollWild, legendCandidates, wildTable, wildBand, methodFitsTile, LEGENDARY_RATE, type WildContext } from "./encounter.js";
import { LEGENDARY_SPAWNS, wildLevelBand, E4_FLAG_BY_REGION } from "@pn/shared";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const ctx = (o: Partial<WildContext> = {}): WildContext => ({ map: "Route 1", method: "grass", flags: [], bag: {}, caught: 0, leadItem: null, partyLevels: [5], encMult: 1, x2Legend: false, lle: {}, ...o });

// Route 1: only its own table, inside its band, rarities from the table.
const band = wildLevelBand("Route 1", "Kanto");
const seen = new Set<string>(); let inBand = true;
for (let i = 0; i < 3000; i++) { const r = rollWild(ctx())!; seen.add(r.species); if (r.level < band[0] || r.level > band[1]) inBand = false; }
ok([...seen].every((s) => s === "pidgey" || s === "rattata") && seen.size === 2, `Route 1 rolls only Pidgey and Rattata (${[...seen]})`);
ok(inBand, `every level is inside Route 1's band ${band}`);
ok(rollWild(ctx({ method: "surf" })) !== null || wildTable(ctx({ method: "surf" })).length === 0, "surfing uses the water tables");
ok(rollWild(ctx({ map: "Pallet Town Nowhere" })) === null, "a map with no table and no legendary gives nothing");

// The tier odds are the client's: with a fixed random number the cascade picks as it should.
const fixed = (v: number) => () => v;
ok(rollWild(ctx({ rnd: fixed(0.999) }))!.rarity === "Common", "a high roll is Common");

// Legendaries: gated ones never appear without their gate, and appear at about the legendary rate with it.
const home = LEGENDARY_SPAWNS.find((s) => s.needHeld && !s.method);
if (home) {
  const map = home.maps[0];
  const c0 = ctx({ map, method: "grass" });
  ok(!legendCandidates(c0).some((l) => l.species === home.species), `${home.species} is not a candidate on ${map} without ${home.needHeld}`);
  const region = (await import("./battlecheck.js")).mapNamed(map)?.region ?? "Kanto";
  const flag = E4_FLAG_BY_REGION[region];
  const c1 = ctx({ map, method: "grass", leadItem: home.needHeld!, flags: flag ? [flag] : [], caught: 9999, bag: { [home.needItem ?? "x"]: 1 } });
  ok(legendCandidates(c1).some((l) => l.species === home.species), `but is with it (and the gates passed)`);
  const lle: Record<string, number> = {};
  let n = 0; const N = 200000;
  for (let i = 0; i < N; i++) { const r = rollWild({ ...c1, lle: {} }); if (r?.legendary) n++; }
  const expect = N * LEGENDARY_RATE * 1.2;
  ok(n < expect * 3 + 10, `legendaries come at about the legendary rate (${n} in ${N}, about ${expect.toFixed(0)} expected)`);
  rollWild({ ...c1, lle, rnd: fixed(0.5) });
  // LLE is kept per map and legendary (the owner, 2026-12-23).
  const k = `${home.species}@${map}`;
  ok((lle[k] ?? 0) === 1 && lle[home.species] === undefined, "a legendless roll adds one to its LLE counter for THIS map");
  const met = rollWild({ ...c1, lle, rnd: fixed(0) })!;
  ok(met.legendary && met.species === home.species && met.level === 60 && met.lleHad === 1 && lle[k] === 0, "meeting it is Lv60, reports its LLE and resets it", met);
  // A counter from before they were per map is where this map's starts; another map's is untouched.
  const old: Record<string, number> = { [home.species]: 500, [`${home.species}@Somewhere Else`]: 7 };
  rollWild({ ...c1, lle: old, rnd: fixed(0.5) });
  ok(old[k] === 501 && old[home.species] === undefined && old[`${home.species}@Somewhere Else`] === 7, "an old per-legendary counter MOVES to this map (it is not copied to every map); other maps' counters are left alone", old);
  const met2 = rollWild({ ...c1, lle: old, rnd: fixed(0) })!;
  ok(met2.lleHad === 501 && old[k] === 0 && old[`${home.species}@Somewhere Else`] === 7, "meeting it resets only this map's counter", old);
}

// A legendary that ROAMS keeps one counter of its own, whatever route it is on today.
{
  const { ROAMING_LEGENDARIES, dailyRoamMap } = await import("@pn/shared");
  const day = 20000;
  let done = false;
  for (const r of ROAMING_LEGENDARIES) {
    const map = dailyRoamMap(r.species, day);
    if (!map) continue;
    const region = (await import("./battlecheck.js")).mapNamed(map)?.region ?? "Kanto";
    const flag = E4_FLAG_BY_REGION[region];
    const c = ctx({ map, method: "grass", day, flags: flag ? [flag] : [], caught: 9999, bag: r.ticket ? { [r.ticket]: 1 } : {} });
    if (!legendCandidates(c).some((l) => l.species === r.species && l.roams)) continue;
    const lle: Record<string, number> = {};
    rollWild({ ...c, lle, rnd: fixed(0.5) });
    ok(lle[r.species] === 1 && lle[`${r.species}@${map}`] === undefined, `a roaming legendary (${r.species}) keeps one counter of its own, not one per route`, lle);
    done = true; break;
  }
  ok(done, "a roaming legendary could be tested");
}

// The Fishing Contest's lake keeps no pity: an old or forged counter changes nothing there.
{
  // The contest keeps its state in the data folder: a throwaway one, never the repo's.
  const fsx = await import("node:fs"), osx = await import("node:os"), pathx = await import("node:path");
  const hadDir = process.env.PP_DATA_DIR, tmpDir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), "pp-enc-"));
  process.env.PP_DATA_DIR = tmpDir;
  const fc = await import("./fishcontest.js");
  const { FISH_CONTEST_MAP, FISH_CONTEST_LEGEND_MULT } = await import("@pn/shared");
  fc._resetContest();
  const st = fc.startContest(60, 0, Date.now(), "suicune");
  ok(!("error" in st), "a contest is running for the lake checks");
  const lle: Record<string, number> = { suicune: 15000, [`suicune@${FISH_CONTEST_MAP}`]: 15000 };
  const c = ctx({ map: FISH_CONTEST_MAP, method: "fish", lle, bag: { "Old Rod": 1 }, rod: "Old Rod" });
  // just above the plain legendary rate: with a pity boost it would be met, without it is not
  const justOver = LEGENDARY_RATE * FISH_CONTEST_LEGEND_MULT * 1.05;
  const r = rollWild({ ...c, rnd: fixed(justOver) });
  ok(!!r && !r.legendary, "a maxed counter does not raise the lake's legendary odds", r);
  ok(lle.suicune === 15000 && lle[`suicune@${FISH_CONTEST_MAP}`] === 15000 && Object.keys(lle).length === 2, "and the lake neither counts nor moves counters", lle);
  const hit = rollWild({ ...c, rnd: fixed(0) })!;
  ok(hit.legendary && hit.species === "suicune" && lle.suicune === 15000, "meeting the lake's legendary resets nothing", { hit, lle });
  fc._resetContest();
  if (hadDir === undefined) delete process.env.PP_DATA_DIR; else process.env.PP_DATA_DIR = hadDir;
  fsx.rmSync(tmpDir, { recursive: true, force: true });
}

// The Altering Cave rolls from today's roster at Lv80; Water Temple fishing carries the rod's bonus, capped at 100.
const cave = rollWild(ctx({ map: "Altering Cave", rnd: fixed(0.5) }));
ok(!!cave && cave.level === 80, "the Altering Cave rolls at Lv80", cave);
ok(wildBand("Water Temple", [50])[0] >= 100, "the Water Temple's band is its own");
const fish = rollWild(ctx({ map: "Pallet Town", method: "fish", rod: "Master Rod", bag: {}, rnd: fixed(0.5) }));
const fish2 = rollWild(ctx({ map: "Pallet Town", method: "fish", rod: "Master Rod", bag: { "Master Rod": 1 }, rnd: fixed(0.5) }));
ok(!!fish && !!fish2 && fish2.level === Math.min(100, fish.level + 8), `a rod's level bonus needs the rod in the bag (${fish?.level} → ${fish2?.level})`);

// Easter with 8 badges: Audino, Buneary, Bunnelby and Minccino join every table as Rares.
const easterIn = (o: Partial<WildContext>) => new Set(wildTable(ctx(o)).filter((s) => ["audino", "buneary", "bunnelby", "minccino"].includes(s.species) && s.rarity === "Rare").map((s) => s.species)).size;
ok(easterIn({ season: "easter", badges: 8 }) === 4, "Easter, 8 badges: the four Easter Rares are on Route 1");
ok(easterIn({ season: "easter", badges: 8, method: "surf", map: "Route 24" }) === 4, "… and in the water tables too");
ok(easterIn({ season: "easter", badges: 7 }) === 0 && easterIn({ season: "summer", badges: 8 }) === 0 && easterIn({ badges: 8 }) === 0, "not with 7 badges, not in another event, not with no event");
ok(wildTable(ctx({ map: "Pallet Town Nowhere", season: "easter", badges: 8 })).length === 0, "a map with no wilds gets none");
ok(easterIn({ season: "easter", badges: 8, swarm: [["pikachu", "Common"]] }) === 0, "a swarm's table is left as the swarm has it");

// Event maps: every legendary is met walking, surfing AND fishing (the owner's call 2026-12-13).
const evCave = (method: "grass" | "surf" | "fish") => legendCandidates(ctx({ map: "Frostbite Cave", method })).map((l) => l.species).sort().join();
ok(["grass", "surf", "fish"].every((m) => evCave(m as any) === "cresselia,regice,suicune"), "Frostbite Cave: Regice, Suicune and Cresselia every way", ["grass", "surf", "fish"].map((m) => evCave(m as any)));
const eventEvery = LEGENDARY_SPAWNS.filter((s) => s.maps.length === 1 && ["Stark Crater", "Mythical Beach", "Xmas Peak", "Haunted Mansion 2F"].includes(s.maps[0]));
ok(["Stark Crater", "Mythical Beach", "Xmas Peak", "Haunted Mansion 2F"].every((map) => {
  const here = eventEvery.filter((s) => s.maps[0] === map);
  return here.length > 0 && here.every((s) => here.some((t) => t.species === s.species && !t.method) && here.some((t) => t.species === s.species && t.method === "fish"));
}), "the other event legendaries too (land or surf, plus hooked)");
ok(!legendCandidates(ctx({ map: "Cave of Origin", method: "fish", bag: { "Team Magma Totem": 1, "Team Aqua Totem": 1 }, caught: 9999 })).some((l) => l.species === "groudon"), "ordinary maps keep their way: Groudon is never hooked");
const kyu = legendCandidates(ctx({ map: "Frostbite Forest", method: "fish", caught: 399 }));
ok(!kyu.some((l) => l.species === "kyurem") && legendCandidates(ctx({ map: "Frostbite Forest", method: "fish", caught: 400 })).some((l) => l.species === "kyurem"), "Kyurem keeps its 400-caught gate on every way");

// Tiles.
ok(methodFitsTile("Route 1", 18, 24, "grass") && !methodFitsTile("Route 1", 12, 40, "grass"), "grass encounters need tall grass at (or next to) the player");
ok(!methodFitsTile("Route 1", 18, 24, "surf"), "surf encounters need water");

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
