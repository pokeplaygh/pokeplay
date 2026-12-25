// The region lock (shared regionlock.ts + server regionlock.ts) — run with:
//   npx tsx src/regionlock.test.ts
// The server's own map data decides a map's region; a closed region, and any region only reached
// through one, is out of bounds; chests only spawn where players can go.
import { CLOSED_REGIONS, CHEST_MAPS, regionShut } from "@pn/shared";
import { mapShut, regionOfMap } from "./regionlock.js";
import { mapNamed } from "./battlecheck.js";
import { spawnChest, activeChests } from "./chests.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

ok(CLOSED_REGIONS.has("Johto") && CLOSED_REGIONS.has("Hoenn"), "Johto and Hoenn are closed");
ok(regionShut("Johto") && regionShut("Hoenn"), "a closed region is shut");
ok(regionShut("Sinnoh") && regionShut("Unova"), "Sinnoh and Unova (reached only through Hoenn) are shut with it");
ok(!regionShut("Kanto") && !regionShut("Event") && !regionShut("Kalos") && !regionShut("") && !regionShut(undefined), "Kanto, the event worlds and the PvP arena are open");

ok(mapShut("Route 29") && mapShut("Goldenrod City") && mapShut("Littleroot Town") && mapShut("Twinleaf Town") && mapShut("Nuvema Town"), "maps in Johto, Hoenn, Sinnoh and Unova are shut, by name");
ok(!mapShut("Pallet Town") && !mapShut("Viridian Forest") && !mapShut("Faraway Island") && !mapShut("Kanto Battle Tower"), "Kanto maps (Faraway Island and the Battle Tower too) are open");
const route29 = mapNamed("Route 29")?.number, pallet = mapNamed("Pallet Town")?.number;
ok(route29 !== undefined && mapShut(route29) && pallet !== undefined && !mapShut(pallet), "and by number, as the room tracks positions");
ok(!mapShut("No Such Map") && !mapShut(undefined) && !mapShut(""), "an unknown map isn't treated as shut here (the other checks refuse it)");
ok(regionOfMap("Route 29") === "Johto" && regionOfMap("Pallet Town") === "Kanto" && regionOfMap("nowhere") === "", "a map's region is the server's map data, never the client's say-so");

// Chests: every random spawn lands in an open region (122 of the 144 spots are not).
{
  const shut = CHEST_MAPS.filter((n) => mapShut(n)).length;
  ok(shut > 0, `some of the original's chest spots are in closed regions (${shut})`);
  let bad = 0, made = 0, seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 300; i++) { const c = spawnChest(Date.now(), undefined, rnd); if (c) { made++; if (regionShut(c.region)) bad++; } }
  ok(made > 0 && bad === 0, `300 random chests: ${made} placed, ${bad} in a closed region`);
  ok(activeChests(Date.now()).every((c) => !regionShut(c.region)), "none standing in a closed region");
}

// The contest lake is filed under Johto in its map data, but every trainer must be able to reach it.
{
  const lake = mapNamed("Angler's Lake") as any;
  ok(!!lake && !mapShut("Angler's Lake") && !mapShut(lake.number), `Angler's Lake is open to every trainer (its map data says ${lake?.region})`);
}

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
if (fail) process.exit(1);
