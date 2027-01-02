// Gold Rush and World Boss only in regions players can be in, and by themselves in a region once it opens.
// Run with: npx tsx src/goldrushareas.test.ts
import { CLOSED_REGIONS, GOLD_RUSH_MAPS, REACHED_THROUGH, regionShut } from "@pn/shared";
import { mapNamed } from "./battlecheck.js";
import { areaRegion, goldRushAreas } from "./goldrushareas.js";
import { bossMaps } from "./worldboss.js";
import { SWARM_MAPS_ALL, swarmAreas } from "./swarms.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const regionOf = (m: string) => String((mapNamed(m) as { region?: string } | null)?.region ?? "");
/** The same rule as shared regionShut, with another set of closed regions. */
const shutWith = (closed: string[]) => (region: string) => { for (let r = region, i = 0; r && i < 8; i++, r = REACHED_THROUGH[r] ?? "") if (closed.includes(r)) return true; return false; };

ok(GOLD_RUSH_MAPS.every((a) => !!areaRegion(a)), "every Gold Rush cave has a region", GOLD_RUSH_MAPS.map((a) => [a, areaRegion(a)]));
ok(areaRegion("Mt Moon") === "Kanto" && areaRegion("Dark Cave") === "Johto" && areaRegion("Mossy Cave") === "Johto" && areaRegion("Mt Coronet") === "Sinnoh", "Mt Moon is Kanto, Dark Cave and Mossy Cave Johto, Mt Coronet Sinnoh");

// today: whatever is closed in shared regionlock.ts decides
const now = goldRushAreas();
ok(now.length > 0 && now.every((a) => !regionShut(areaRegion(a))) && GOLD_RUSH_MAPS.filter((a) => !now.includes(a)).every((a) => regionShut(areaRegion(a))), `today a Gold Rush can start in ${now.length} caves, none in a closed region`, now);
if (CLOSED_REGIONS.has("Johto")) ok(now.every((a) => areaRegion(a) === "Kanto") && now.length === 6, "with Johto closed: the six Kanto caves only", now);

// as regions open (nothing else is changed: only which regions are closed)
const kanto = goldRushAreas(shutWith(["Johto", "Hoenn"])), johto = goldRushAreas(shutWith(["Hoenn"])), all = goldRushAreas(shutWith([]));
ok(kanto.length === 6 && kanto.every((a) => areaRegion(a) === "Kanto"), "Kanto only: 6 caves");
ok(johto.length === 8 && johto.includes("Dark Cave") && johto.includes("Mossy Cave") && !johto.includes("Mt Coronet"), "Johto opened: its two caves join by themselves; Sinnoh's (reached through Hoenn) does not yet", johto);
ok(all.length === GOLD_RUSH_MAPS.length && all.includes("Mt Coronet"), "everything open: all of them");

// the World Boss: the same rule, already in bossMaps
const wb = bossMaps(), regions = [...new Set(wb.map(regionOf))];
ok(wb.length > 50 && regions.every((r) => !regionShut(r)), `the World Boss can appear on ${wb.length} maps, none in a closed region (${regions.join(", ")})`);
if (CLOSED_REGIONS.has("Johto")) ok(regions.join() === "Kanto", "with Johto closed: Kanto maps only", regions);

// Swarms: the same rule
const KANTO_SWARMS = ["Route 11", "Route 12", "Route 13", "Route 14", "Route 15", "Route 16", "Route 17", "Route 18", "Route 23", "Power Plant", "Berry Forest", "Deep Viridian Forest", "Deep Viridian Forest 2", "Diglett's Cave", "Mt Ember"];
const sw = swarmAreas(shutWith(["Johto", "Hoenn"])), swJ = swarmAreas(shutWith(["Hoenn"])), swAll = swarmAreas(shutWith([]));
ok([...sw].sort().join() === [...KANTO_SWARMS].sort().join(), "Kanto only: exactly the fifteen swarm areas the game had by hand", sw);
ok(swarmAreas().every((m) => !regionShut(regionOf(m))) && (!CLOSED_REGIONS.has("Johto") || swarmAreas().length === 15), `today a Swarm can start on ${swarmAreas().length} maps, none in a closed region`);
ok(swJ.length > sw.length && swJ.some((m) => regionOf(m) === "Johto") && swJ.every((m) => ["Kanto", "Johto"].includes(regionOf(m))), `Johto opened: ${swJ.length - sw.length} of its areas join by themselves, and nothing from further on`, swJ.filter((m) => !sw.includes(m)));
ok(swAll.length > swJ.length && swAll.every((m) => SWARM_MAPS_ALL.includes(m)), `everything open: ${swAll.length} areas (of ${SWARM_MAPS_ALL.length} listed; the rest are not maps in the game yet)`, SWARM_MAPS_ALL.filter((m) => !swAll.includes(m)));

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
