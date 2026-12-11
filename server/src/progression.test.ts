// Stage 3b verification — run with: npx tsx src/progression.test.ts
// Confirms the server's battle-grant math matches the client (battle.ts /
// pokedata.ts / state.ts) so the flip can swap server values in with no change.
import { buildCaughtMon, isRealSpecies, xpFromBattle, battleExp, evYields, learnableAt, grantExp, gainEvs, recalcMaxHp, type SrvMon } from "./progression.js";
import { expForLevel } from "@pn/shared";
import { baseExpYield } from "./gamedata.js";
import { XP_RATE } from "./progression.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const eq = (a: any, b: any, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} — got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

// --- client formulas, copied verbatim, as the oracle ------------------
const realStat = (base: number, iv: number, ev: number, level: number, isHp: boolean) => {
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  return isHp ? core + level + 10 : core + 5;
};
// The flat formula, written out again here on purpose (shared exp.ts expYield): base × level ÷ 7, ×1.5 from a trainer.
const cXp = (sp: string, L: number, _Lp: number, trainer: boolean) => Math.max(1, Math.floor(((baseExpYield(sp) * L) / 7) * (trainer ? 1.5 : 1) * XP_RATE));


// === xpFromBattle / battleExp ===
for (const [sp, L, Lp, t] of [["pidgey", 5, 5, false], ["dragonite", 50, 45, false], ["magikarp", 10, 3, false], ["machop", 20, 20, true]] as [string, number, number, boolean][])
  eq(xpFromBattle(sp, L, Lp, t), cXp(sp, L, Lp, t), `xpFromBattle(${sp}, L${L}, Lp${Lp}, ${t ? "trainer" : "wild"})`);
ok(xpFromBattle("dragonite", 20, 20, false) > xpFromBattle("caterpie", 20, 20, false), "tougher species yields more EXP at the same level");
ok(xpFromBattle("machop", 20, 20, true) > xpFromBattle("machop", 20, 20, false), "trainer battle yields 1.5x");
ok(xpFromBattle("machop", 20, 40, false) === xpFromBattle("machop", 20, 5, false), "the winner's own level no longer changes what a foe pays");
eq(xpFromBattle("pidgey", 5, 5, false), 35, "a Lv5 Pidgey pays 50 × 5 ÷ 7 = 35");
eq(battleExp(["pidgey", "rattata", "spearow"], [10, 12, 14], 12, false),
   cXp("pidgey", 10, 12, false) + cXp("rattata", 12, 12, false) + cXp("spearow", 14, 12, false), "battleExp sums the foe team");
eq(battleExp([], [], 10, false), 0, "battleExp of an empty team is 0");

// === buildCaughtMon: real species, valid construction, parity ===
ok(isRealSpecies("Pikachu") && isRealSpecies("charizard"), "isRealSpecies true for real mons");
ok(!isRealSpecies("notamon") && !isRealSpecies(""), "isRealSpecies false for junk");
ok(buildCaughtMon("notamon", 10) === null, "buildCaughtMon rejects an illegal species");

for (const [sp, lv] of [["pikachu", 12], ["charizard", 36], ["magikarp", 5]] as [string, number][]) {
  const m = buildCaughtMon(sp, lv, false, "Ash")!;
  ok(!!m, `built ${sp}`);
  eq(m.level, lv, `${sp} level`);
  eq(m.exp, expForLevel(lv), `${sp} starts on the original's table for its level`);
  // maxHp MUST fold in the rolled HP IV (the client's recalcMaxHp), not the IV-less battle HP.
  const baseHp = (await import("@pkmn/sim")).Dex.species.get(sp).baseStats.hp;
  eq(m.maxHp, realStat(baseHp, m.ivs.hp, 0, lv, true), `${sp} maxHp includes HP IV`);
  ok(m.hp === m.maxHp, `${sp} full HP when no currentHp given`);
  ok(m.ivs && Object.values(m.ivs).every((v) => v >= 0 && v <= 31), `${sp} IVs in 0..31`);
  ok(Object.values(m.evs).every((v) => v === 0), `${sp} EVs start at 0`);
  ok(m.moves.length >= 1 && m.moves.length <= 4, `${sp} has 1..4 moves`);
  ok(m.moves.every((mv) => mv.pp === mv.maxPp && mv.pp > 0), `${sp} moves at full PP`);
  ok(m.happiness === 0, `${sp} happiness 0 when obtained`);
  ok(m.catcher === "Ash", `${sp} catcher stamped`);
}

// caught wild keeps its (low) battle HP, capped to maxHp
const wounded = buildCaughtMon("snorlax", 30, false, "Red", 7)!;
ok(wounded.hp === 7, "caught wild keeps its battle HP (7)");
const overcap = buildCaughtMon("pidgey", 5, false, "Red", 9999)!;
ok(overcap.hp === overcap.maxHp, "currentHp is capped to maxHp");
ok(buildCaughtMon("gyarados", 25, true, "Red")!.shiny === true, "shiny flag stamped");

// === evYields: the mainline yields, as the original game gave them ===
eq(evYields("pidgey"), [{ stat: "spe", amount: 1 }], "Pidgey yields 1 Speed");
eq(evYields("paras"), [{ stat: "atk", amount: 1 }], "Paras yields 1 Attack (the original's own example)");
eq(evYields("caterpie"), [{ stat: "hp", amount: 1 }], "Caterpie yields 1 HP");
eq(evYields("geodude"), [{ stat: "def", amount: 1 }], "Geodude yields 1 Defense");
eq(evYields("gyarados"), [{ stat: "atk", amount: 2 }], "Gyarados yields 2 Attack");
eq(evYields("butterfree"), [{ stat: "spa", amount: 2 }, { stat: "spd", amount: 1 }], "Butterfree yields in two stats");
ok(evYields("notamon").length === 0, "nothing for junk");

// === learnableAt: moves at exactly this level (non-empty for a known level-up) ===
ok(Array.isArray(learnableAt("bulbasaur", 7)), "learnableAt returns an array");
ok(learnableAt("bulbasaur", 7).length > 0, "Bulbasaur learns something at L7");
eq(learnableAt("notamon", 7), [], "learnableAt empty for junk");

// === grantExp: levels up on the original's table, heals, returns learns ===
{
  const m = buildCaughtMon("bulbasaur", 5, false, "Red")!;
  m.hp = 1; // hurt
  const startLevel = m.level;
  // Enough EXP to reach exactly level 8 (= 8^3 total).
  const r = grantExp(m, expForLevel(8) - m.exp);
  eq(m.level, 8, "grantExp reached level 8");
  ok(m.hp === m.maxHp, "level-up fully heals");
  ok(r.messages.length === 8 - startLevel, "one grow message per level gained");
  ok(Array.isArray(r.learns), "grantExp returns learns array");
  // never exceeds 100
  grantExp(m, expForLevel(100) * 2);
  eq(m.level, 100, "grantExp caps at level 100");
}

// === gainEvs: 252/stat + 510/total caps ===
{
  const m = buildCaughtMon("pikachu", 50, false, "Red")!;
  gainEvs(m, "atk", 300);
  eq(m.evs.atk, 252, "single-stat EV capped at 252");
  gainEvs(m, "spe", 300); // 252 + 252 would be 504 ok, but only 510-252=258 room -> capped to 252? 258>252 so 252
  eq(m.evs.spe, 252, "second stat capped at 252 (room allows)");
  gainEvs(m, "hp", 100); // total already 504 -> only 6 room
  eq(m.evs.hp, 6, "EV total capped at 510");
}

// === Lv100 is the top: EXP stops at the level-100 total ===
{
  const m = buildCaughtMon("pidgey", 99, false, "Red")!;
  grantExp(m, 50_000_000);
  eq(m.level, 100, "a huge grant stops at Lv100");
  eq(m.exp, expForLevel(100), "and the EXP total stops at the Lv100 total");
  grantExp(m, 12345);
  eq(m.exp, expForLevel(100), "a Lv100 Pokémon earns no more");
  const old = buildCaughtMon("pidgey", 100, false, "Red")!;
  old.exp = expForLevel(100) + 999_999; // one saved before the cap
  grantExp(old, 1);
  eq(old.exp, expForLevel(100), "and one that had run past it is brought back");
}

// === recalcMaxHp: HP EVs can raise maxHp ===
{
  const m = buildCaughtMon("chansey", 50, false, "Red")!;
  const before = m.maxHp;
  m.evs.hp = 252; recalcMaxHp(m);
  ok(m.maxHp > before, "HP EVs raise maxHp via recalcMaxHp");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
