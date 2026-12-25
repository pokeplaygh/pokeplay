// Fishing XP, server-side — run with: npx tsx src/fishing.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FISH_AREA_REQ, FISH_XP_SPREAD, ROD_BY_NAME, fishAreaRequirement, fishingBaseXp, fishingSpeedMs, fishingXpForCatch, trainerLevelInfo } from "@pn/shared";
import { fishRarity } from "./battlecheck.js";
import { alteringRarity } from "./altering.js";
import { FISH_TIME_SLACK, FISH_BAR_LAG_MS, fishCatch, perfectHook, rodFor, type FishCatchInput } from "./fishing.js";
import { fishBarPos, fishBarResult, fishBarZones, FISH_BAR_SWEEP_MS } from "@pn/shared";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

type Slot = { species: string; rarity?: string };
const tables: Record<string, Record<string, Slot[]>> = JSON.parse(fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/encounters.json"), "utf8"));
const xpFor = (want: number) => { let xp = 0; while (trainerLevelInfo(xp).level < want) xp += 50; return xp; };

// Every fish the game's own tables can produce is recognised, with its own rarity
let slots = 0, wrong = 0;
for (const [map, t] of Object.entries(tables)) {
  if (map === "*") continue;
  for (const s of t.fish ?? tables["*"].fish) { slots++; if (fishRarity(map, s.species) === undefined) wrong++; }
}
ok(slots > 1000 && wrong === 0, `all ${slots} fishing slots across the maps are recognised (${wrong} missed)`);
const open = Object.keys(tables).find((m) => m !== "*" && tables[m].fish?.length && fishAreaRequirement(m) === 0)!;
const fish = tables[open].fish[0];
const landOnly = Object.values(tables).flatMap((t) => t.grass ?? []).map((s) => s.species)
  .find((sp) => !(tables[open].fish ?? []).some((s) => s.species === sp))!;
ok(fishRarity(open, fish.species) === (fish.rarity ?? "Common"), `${fish.species} on ${open} has its table rarity`);
ok(fishRarity(open, landOnly) === undefined, `${landOnly} can't be fished on ${open}`);
ok(fishRarity("No Such Map", tables["*"].fish[0].species) !== undefined, "a map with no table of its own uses the default water");

const base: FishCatchInput = {
  fishingXp: 0, bag: { "Old Rod": 1 }, map: open, region: "Kanto", species: fish.species, legendary: false, shiny: false,
  perfect: false, altar: false, sinceCastMs: 60_000,
  roll: 0.5, // the area's average: a real hook lands at random around it (checked below)
};
const xpOf = (r: ReturnType<typeof fishCatch>) => ("xp" in r ? r.xp : -1);
const plain = fishingXpForCatch({ rarity: (fish.rarity ?? "Common") as any, shiny: false, areaReqLevel: 0, perfect: false, afk: false, region: "Kanto" });

// The plain case
let r = fishCatch(base);
ok(xpOf(r) === plain && "xp" in r && r.fishingXp === plain && r.rod === "Old Rod", `an honest catch pays the table XP (${xpOf(r)})`);
r = fishCatch({ ...base, fishingXp: 1000 });
ok("xp" in r && r.fishingXp === 1000 + plain, "it adds to the stored total");
ok(xpOf(fishCatch({ ...base, perfect: true })) === Math.round(plain * 1.5), "a perfect hook pays ×1.5");
ok(xpOf(fishCatch({ ...base, elite: true })) === plain * 2, "an Elite on the line pays double (\"Elite Pokemon give increased mining/fishing experience\")");
ok(xpOf(fishCatch({ ...base, shiny: true })) === plain * 2, "a shiny pays ×2");
ok(xpOf(fishCatch({ ...base, altar: true })) === plain * 2, "the Altar of Fishing doubles it");
ok(xpOf(fishCatch({ ...base, fishingXp: "lots" as any })) === plain, "a stored total that isn't a number counts as 0");

// The original's rates (players' measurements on its forum; shared/src/fishing.ts says which are estimates)
const avg = (need: number, region?: string, more: object = {}) => fishingXpForCatch({ rarity: "Common", shiny: false, areaReqLevel: need, perfect: false, afk: false, region, ...more } as any);
ok(avg(0, "Kanto") === 30 && avg(0, "Johto") === 63 && avg(0, "Hoenn") === 73, "open water pays by region: Kanto 30, Johto 63, Hoenn 73");
ok(avg(0) === 30 && avg(0, "Christmas") === 30, "a region with no rate of its own pays Kanto's");
ok(avg(30) === 123 && avg(40) === 146 && avg(45) === 183 && avg(55) === 183 && avg(75) === 300 && avg(80) === 300, "gated water: Toto Cave 123, Dragons Den 146, Altering and Ancient Cave 183, Mossy Cave and Ancient Dungeon 300");
ok(avg(100) === avg(80), "the level-100 waters pay like Water Temple");
ok(fishingBaseXp(40, "Hoenn") === 146, "gated water pays its own rate whatever the region");
ok(avg(40, "Johto", { rarity: "VeryRare" }) === 934 && avg(40, "Johto", { rarity: "VeryRare", perfect: true }) === 1402, "a very rare in Dragons Den: 934 regular, 1,402 perfect (measured: 935 and 1,400)");
ok(avg(0, "Kanto", { rarity: "Uncommon" }) === 45 && avg(0, "Kanto", { rarity: "Rare" }) === 180, "uncommon x1.5, rare x6 (a Route 15 Kingler was measured at 184)");
const lo = avg(40, "Johto", { roll: 0 }), hi = avg(40, "Johto", { roll: 1 });
ok(lo === Math.round(146 * (1 - FISH_XP_SPREAD)) && hi === Math.round(146 * (1 + FISH_XP_SPREAD)) && lo >= 127 && hi <= 165, `Dragons Den pays ${lo} to ${hi} a regular hook (measured: 130 to 163)`);
ok(avg(40, "Johto", { roll: -5 }) === lo && avg(40, "Johto", { roll: 99 }) === hi && avg(40, "Johto", { roll: NaN }) === 146, "a roll outside 0..1 can't push it past the spread");
const many = Array.from({ length: 300 }, () => xpOf(fishCatch({ ...base, roll: undefined })));
ok(many.every((x) => x >= Math.round(plain * (1 - FISH_XP_SPREAD)) && x <= Math.round(plain * (1 + FISH_XP_SPREAD))) && new Set(many).size > 1, "a real hook lands at random inside the spread");

ok(xpOf(fishCatch({ ...base, region: "Unova" })) === plain, "a region the client claims can't raise the rate: the map's own region counts");
ok(xpOf(fishCatch({ ...base, map: "No Such Map", region: "Unova", species: tables["*"].fish[0].species })) <= 30 * 6.4 && fishingBaseXp(0, "") === 30, "a map the server doesn't know pays the lowest open-water rate");

// The hook bar: the server places it and judges the press (a perfect hook was the client's word)
ok(fishBarPos(0) === 0 && fishBarPos(FISH_BAR_SWEEP_MS) === 1 && Math.abs(fishBarPos(FISH_BAR_SWEEP_MS * 1.5) - 0.5) < 1e-9 && fishBarPos(FISH_BAR_SWEEP_MS * 2) === 0, "the cursor sweeps the bar end to end and back");
const z = fishBarZones(0.5, 0.5);
ok(z.start === 0.25 && Math.abs(z.perfectStart - 0.43) < 1e-9 && z.perfectFrac === 0.14, "the hook zone is as wide as the rod's hook chance, the green slice sits at its middle");
ok(fishBarZones(1, 1).start === 0 && fishBarZones(0.3, 0.05).perfectFrac === 0.05 && fishBarZones(9, 0.5).start === 0.5 && fishBarZones(NaN, NaN).frac === 0.05, "the zones always fit in the bar");
const mid = 0.5 * FISH_BAR_SWEEP_MS; // the cursor is at 0.5: inside the green slice of (u 0.5, half-width zone)
ok(fishBarResult(0.5, 0.5, mid) === "perfect" && fishBarResult(0.5, 0.5, 0.3 * FISH_BAR_SWEEP_MS) === "hook" && fishBarResult(0.5, 0.5, 0.1 * FISH_BAR_SWEEP_MS) === "miss", "a press is perfect, a hook or a miss by where the cursor was");
const bar = { at: 1_000_000, u: 0.5, frac: 0.5 };
ok(perfectHook(bar, mid, bar.at + mid + 200), "a press in the green slice, arriving a moment later: perfect");
ok(!perfectHook(bar, 0.3 * FISH_BAR_SWEEP_MS, bar.at + 600), "a press in the hook zone outside the slice: not perfect");
ok(!perfectHook(undefined, mid, bar.at + mid), "no bar asked for (an old or modified client): never perfect");
ok(!perfectHook(bar, mid, bar.at + 100), "a press claimed for a moment that hasn't come yet: not perfect");
ok(!perfectHook(bar, mid, bar.at + mid + FISH_BAR_LAG_MS + 1) && perfectHook(bar, mid, bar.at + mid + FISH_BAR_LAG_MS), "a press claimed for long ago: not perfect");
ok(!perfectHook(bar, "575" as any, bar.at + 800) && !perfectHook(bar, NaN, bar.at + 800) && !perfectHook(bar, -1, bar.at + 800) && !perfectHook(bar, 9e9, bar.at + 9e9), "a time that isn't one: not perfect");
ok(!perfectHook(bar, true as any, bar.at + 800) && !perfectHook(bar, undefined, bar.at + 800), "the old 'perfect: true' flag alone: not perfect");

// What is refused
ok("skip" in fishCatch({ ...base, species: landOnly }), "a land Pokémon pays no Fishing XP");
ok("skip" in fishCatch({ ...base, species: landOnly, rarity: "ExtremelyRare" } as any), "…whatever rarity the client claims for it");
ok("skip" in fishCatch({ ...base, legendary: true }), "a legendary pays none");
ok("skip" in fishCatch({ ...base, sinceCastMs: undefined }), "no line in the water, no XP");
const oldMin = fishingSpeedMs(trainerLevelInfo(0).level, ROD_BY_NAME["Old Rod"]) * FISH_TIME_SLACK;
ok("skip" in fishCatch({ ...base, sinceCastMs: oldMin - 1 }), "a hook sooner than the rod can bite pays none");
ok("xp" in fishCatch({ ...base, sinceCastMs: oldMin }), "…and at the rod's cadence it pays");

// Area gates
const gated = Object.keys(FISH_AREA_REQ).find((m) => tables[m]?.fish?.length);
if (gated) {
  const need = FISH_AREA_REQ[gated], sp = tables[gated].fish[0];
  const at = (xp: number) => fishCatch({ ...base, map: gated, species: sp.species, fishingXp: xp });
  ok("skip" in at(xpFor(need - 1)), `${gated} pays nothing under Fishing Lv ${need}`);
  const g = at(xpFor(need));
  ok(xpOf(g) === fishingXpForCatch({ rarity: (sp.rarity ?? "Common") as any, shiny: false, areaReqLevel: need, perfect: false, afk: false, region: "Kanto" }), `…and at Lv ${need} it pays the area's higher XP (${xpOf(g)})`);
} else ok(false, "no gated fishing map found in the tables");
const bz = fishCatch({ ...base, map: "No Such Map", region: "Battle Zone", species: tables["*"].fish[0].species });
ok("skip" in bz, "the Battle Zone is gated by region");

// Rods
ok(rodFor({ "Old Rod": 1, "Super Rod": 1 }, 5).name === "Old Rod", "a Super Rod under Lv20 isn't used");
ok(rodFor({ "Old Rod": 1, "Super Rod": 1 }, 20).name === "Super Rod", "at Lv20 it is the best usable rod");
ok(rodFor({ "Old Rod": 1, "Super Rod": 1, "Good Rod": 1 }, 20, "Good Rod").name === "Good Rod", "the chosen rod wins when it's usable");
ok(rodFor({ "Old Rod": 1 }, 100, "Master Rod").name === "Old Rod", "a chosen rod that isn't owned is ignored");
ok(rodFor({}, 0).name === "Old Rod", "an empty bag still fishes with the Old Rod");
const afk = fishCatch({ ...base, fishingXp: xpFor(50), bag: { "AFK Rod": 1 }, chosenRod: "AFK Rod", perfect: true });
ok("xp" in afk && afk.rod === "AFK Rod" && afk.xp === Math.round(plain * 0.5) && !afk.perfect, "the AFK Rod pays half, and can't be perfect");

// The Altering Cave has no table in encounters.json: its fish are the day's roster, at the roster's rarity
{
  const every = [...new Set(Object.values(tables).flatMap((t) => Object.values(t).flat().map((x) => x.species)))];
  const inCave = every.find((sp) => alteringRarity(sp) !== undefined)!;
  const notInCave = every.find((sp) => alteringRarity(sp) === undefined)!;
  const cave = { ...base, map: "Altering Cave", fishingXp: xpFor(45) };
  ok(!!inCave && !!notInCave, `the cave's roster holds some species (${inCave}) and not others (${notInCave})`);
  ok("xp" in fishCatch({ ...cave, species: inCave }), "a fish from today's roster pays");
  ok("skip" in fishCatch({ ...cave, species: notInCave }), "one that isn't in the cave today pays nothing");
  ok("skip" in fishCatch({ ...cave, species: notInCave, rarity: "Rare" } as any), "…whatever rarity the client claims for it");
  ok("skip" in fishCatch({ ...cave, fishingXp: xpFor(44), species: inCave }), "…nor does being under its Lv45 gate");
}

// area gates: the original's Fishing guide, including an area's sub-maps
{
  const req = fishAreaRequirement;
  ok(req("Safari Zone East") === 15 && req("Safari Zone North") === 15 && req("Safari Zone") === 15, "every Kanto Safari Zone map asks for Fishing Lv15");
  ok(req("Johto Safari Zone") === 35 && req("Hoenn Safari Zone") === 50 && req("Sinnoh Safari Zone") === 60, "the other Safari Zones keep their own");
  ok(req("Whirl Islands B3") === 100 && req("Cave of Origin") === 100 && req("Whirl Islands B2") === 0, "Lugia's and Kyogre's waters ask for Lv100, the floor above for nothing");
  ok(req("Fight Area") === 70 && req("Resort Area") === 70 && req("Survival Area") === 70 && req("Route 228") === 70, "the Battle Zone asks for Lv70");
  ok(req("Route 22") === 0 && req("Route 2") === 0 && req("Route 1") === 0 && req("Pallet Town") === 0, "an ordinary route asks for nothing");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
