// The doors (mapgate.ts). Run: npx tsx src/mapgate.test.ts
import { mapGated, moveAllowed } from "./mapgate.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };
const now = Date.now();
const fresh = { hasStarter: true, party: [{ species: "squirtle" }], badges: [], flags: [], bag: {}, caught: [] };
const KANTO = ["Boulder", "Cascade", "Thunder", "Rainbow", "Marsh", "Soul", "Volcano", "Earth"];
const done = { ...fresh, badges: KANTO, flags: ["beatKantoE4", "beatGiovanni"], caught: Array.from({ length: 700 }, (_, i) => String(i)),
  bag: { "HM01 - Cut": 1, "HM02 - Fly": 1, "HM03 - Surf": 1, "HM05 - Flash": 1, "Poke Flute": 1, "SS Anne Ticket": 1, "Silph Scope": 1, "Secret Key": 1, "Lift Key": 1 } };

for (const m of ["Route 1", "Viridian City", "Pewter City", "Viridian Forest"]) ok(!mapGated(fresh, m), `${m} is open to a new trainer`);
for (const m of ["Viridian City Gym", "Victory Road F2", "Elite Four F1", "Cerulean Cave F1", "Mewtwo's Lair", "SS Anne F1", "Safari Zone"]) ok(mapGated(fresh, m), `${m} is behind a door a new trainer can't pass`);
for (const m of ["Viridian City Gym", "Victory Road F2", "Elite Four F1", "Indigo Plateau", "Cerulean Cave F1", "SS Anne F1"]) ok(!mapGated(done, m), `${m} is open once Kanto is done`);
{
  // No door asks for more than 400 caught entries (shared zones.ts DEX_GATE_MAX): the ones the code
  // knows, and the ones the map data still writes as 600.
  const dex = (n: number) => ({ ...done, caught: Array.from({ length: n }, (_, i) => String(i)) });
  // (Mewtwo's Lair has the Champion's door in its map data; its caught count is asked at the door
  // by the client and at every battle by the server: battlecheck.test.ts.)
  for (const m of ["Tin Tower Roof", "Haunted Cave B1"])
    ok(mapGated(dex(399), m) && !mapGated(dex(400), m), `${m} opens at 400 caught entries, not before`);
}
ok(!mapGated(done, "Power Plant Basement") && mapGated({ ...done, flags: ["beatGiovanni"] }, "Power Plant Basement"), "the Power Plant Basement (Zapdos) opens for the Kanto Champion, and for nobody else");
for (const m of ["One Island", "Kanto Battle Tower", "Seven Island"]) ok(!mapGated(fresh, m), `${m} (reached by a ferry or an NPC, not a door) is never judged`);
ok(!mapGated({ ...fresh, safariUntil: { kanto: now + 60_000 } }, "Safari Zone"), "the Safari Zone opens with a pass");
ok(!mapGated({ ...fresh, safariUntil: { kanto: now - 60_000 } }, "Safari Zone"), "and stays open for a few minutes after it runs out");
ok(mapGated({ ...fresh, safariUntil: { kanto: now - 3_600_000 } }, "Safari Zone"), "but not an hour later");
ok(moveAllowed(fresh, "Route 1", "Viridian City") && !moveAllowed(fresh, "Route 1", "Viridian City Gym"), "a move onto a gated map is refused, an open one isn't");
ok(moveAllowed(fresh, "Viridian City Gym", "Viridian City Gym"), "moving about inside the map you're on is never judged");
const expired = { ...fresh, safariUntil: { kanto: now - 3_600_000 } };
ok(moveAllowed(expired, "Safari Zone", "Safari Zone Entrance"), "a player whose pass ran out inside can still walk out");

// Christmas Town's gym door holds two exits: Frosty's Frozen Workshop before he is beaten, Santa's after.
ok(moveAllowed(fresh, "Christmas Town", "Santas Frozen Workshop") && !moveAllowed(fresh, "Christmas Town", "Santas Workshop"), "Christmas Town's door leads to Frosty until he is beaten");
const frosty = { ...fresh, flags: ["beatFrosty"] };
ok(moveAllowed(frosty, "Christmas Town", "Santas Workshop") && !moveAllowed(frosty, "Christmas Town", "Santas Frozen Workshop"), "and to Santa's Workshop after");

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
