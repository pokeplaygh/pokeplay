// LLE, the original's pity counter — run with: npx tsx src/lle.test.ts
import { LLE_MID, LLE_SYNC_CAP, MINE_ENCOUNTERS, lleBoost, lleSettle, lleSyncRate, rollMineEncounter, ROCKS, usesLle } from "@pn/shared";
import { breakRock } from "./miningbreak.js";
import { ServerBattle } from "./server-battle.js";
import { buildCaughtMon } from "./progression.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// The s-curve: nothing at first, half way at the average, about +80% at twice it
ok(lleBoost(0) === 1, "no LLE, no boost");
ok(lleBoost(LLE_MID * 0.3) < 1.01, "barely anything a third of the way there");
ok(near(lleBoost(LLE_MID), 1.4, 0.01), `half the boost at the average (${lleBoost(LLE_MID).toFixed(3)})`);
ok(lleBoost(LLE_MID * 1.5) > 1.75, "nearly all of it by one and a half times");
ok(near(lleBoost(LLE_MID * 2), 1.8, 0.005) && lleBoost(LLE_MID * 50) <= 1.8, "+80% at twice the average, and never more");
{
  let rising = true;
  for (let n = 0; n < LLE_MID * 2; n += 250) if (lleBoost(n + 250) < lleBoost(n)) rising = false;
  ok(rising, "it only ever goes up");
}
ok(lleBoost(-5) === 1 && lleBoost(NaN) === 1, "a bad counter is no counter");

// Synchronize: 26% at 0, 100% at the cap
ok(near(lleSyncRate(0), 0.26, 1e-9) && lleSyncRate(LLE_SYNC_CAP) === 1 && lleSyncRate(LLE_SYNC_CAP * 3) === 1, "26% to 100%");
ok(near(lleSyncRate(LLE_SYNC_CAP / 2), 0.63, 1e-9), "half way at half the cap");

// The counters
{
  const t: Record<string, number> = {};
  lleSettle(t, ["kyogre", "groudon"], null);
  lleSettle(t, ["kyogre", "groudon"], null);
  ok(t.kyogre === 2 && t.groudon === 2, "a legendless encounter counts for every legendary of the place");
  const had = lleSettle(t, ["kyogre", "groudon"], "kyogre");
  ok(had === 2 && t.kyogre === 0 && t.groudon === 2, "meeting one resets it, says what it had, and leaves the other alone");
  lleSettle(t, ["celebi"], null);
  ok(!("celebi" in t) && !usesLle("Celebi") && !usesLle("xerneas") && usesLle("mewtwo"), "event legendaries keep no LLE");
  ok(lleSettle(t, ["celebi"], "celebi") === 0 && t.groudon === 2, "and meeting one changes nothing");
  lleSettle(t, [], null);
  ok(Object.keys(t).length === 2, "a place with no legendary counts nothing");
}

// Mining: a rock with no Regi in it counts, for a miner who could have found one
{
  const XP75 = 5_000_000; // far past mining level 75
  const blob = (extra: Record<string, unknown> = {}) => ({ bag: { "Old Pickaxe": 1 }, party: [], miningXp: XP75, ...extra });
  const input = (b: unknown) => ({ blob: b, rarity: "Red" as const, base: "Red" as const, mapName: "Mt. Moon F1", region: "Kanto", honey: false, goldRush: false, altar: false, dropBlessing: false });
  const r: any = breakRock(input(blob()));
  ok(!("error" in r), "the rock breaks: " + r.error);
  if (!("error" in r) && !r.encounter) {
    ok(MINE_ENCOUNTERS.Legendary.every((sp) => r.mineLle?.[sp] === 1) && r.patch.mineLle === r.mineLle, "one LLE for each Regi, saved by the server");
  } else pass++;
  const r2: any = breakRock(input(blob({ mineLle: { regirock: 40, regice: 7, registeel: 0 } })));
  if (!("error" in r2) && r2.encounter?.rarity !== "ExtremelyRare") ok(r2.mineLle.regirock === 41 && r2.mineLle.regice === 8 && r2.mineLle.registeel === 1, "and it adds to what was there");
  else pass++;
  const low: any = breakRock(input({ bag: { "Old Pickaxe": 1 }, party: [], miningXp: 0 }));
  ok(!("error" in low) && low.mineLle === undefined && !("mineLle" in low.patch), "below the Regis' mining level nothing is counted");

  // The roll itself: a long-waited Regi shows up more than the other two
  const def = ROCKS.Red;
  const seen: Record<string, number> = { regirock: 0, regice: 0, registeel: 0 };
  const real = Math.random;
  let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 3_000_000; i++) {
    const e = rollMineEncounter({ def, miningLevel: 99, honey: false, goldRush: false, lle: { regirock: LLE_MID * 3 } });
    if (e?.tier === "Legendary") seen[e.species]++;
  }
  Math.random = real;
  const others = (seen.regice + seen.registeel) / 2;
  ok(near(seen.regirock / others, 1.8, 0.35), `a Regi at full LLE is about 1.8× as likely (${seen.regirock} vs ${others})`);
}

// The server's Synchronize roll takes the rate it is handed
{
  const lead = buildCaughtMon("abra", 50)!;
  lead.ability = "Synchronize"; lead.nature = "Timid";
  const party = () => [{ species: lead.species, name: lead.name, level: 50, hp: lead.maxHp, maxHp: lead.maxHp, moves: lead.moves, nature: "Timid", ability: "Synchronize" }];
  const wild = () => [{ species: "mewtwo", name: "Mewtwo", level: 50, hp: 0, maxHp: 0, moves: [{ id: "confusion", pp: 25, maxPp: 25 }] }];
  let always = 0, never = 0;
  for (let i = 0; i < 12; i++) {
    if (new ServerBattle(party() as any, 0, wild() as any, { legendSync: 1 }).snapshot().foe.synced) always++;
    if (new ServerBattle(party() as any, 0, wild() as any, { legendSync: 0 }).snapshot().foe.synced) never++;
  }
  ok(always === 12 && never === 0, `a full LLE always syncs, a rate of 0 never (${always}, ${never})`);
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
