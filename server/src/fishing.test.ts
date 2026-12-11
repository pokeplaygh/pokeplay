// Fishing XP, server-side — run with: npx tsx src/fishing.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FISH_AREA_REQ, ROD_BY_NAME, fishAreaRequirement, fishingSpeedMs, fishingXpForCatch, trainerLevelInfo } from "@pn/shared";
import { fishRarity } from "./battlecheck.js";
import { alteringRarity } from "./altering.js";
import { FISH_TIME_SLACK, fishCatch, rodFor, type FishCatchInput } from "./fishing.js";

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
};
const xpOf = (r: ReturnType<typeof fishCatch>) => ("xp" in r ? r.xp : -1);
const plain = fishingXpForCatch({ rarity: (fish.rarity ?? "Common") as any, shiny: false, areaReqLevel: 0, perfect: false, afk: false });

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
  ok(xpOf(g) === fishingXpForCatch({ rarity: (sp.rarity ?? "Common") as any, shiny: false, areaReqLevel: need, perfect: false, afk: false }), `…and at Lv ${need} it pays the area's higher XP (${xpOf(g)})`);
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
