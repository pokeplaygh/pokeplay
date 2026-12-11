// Stage 3f (Battle Tower) — run with: npx tsx src/towerbattle.test.ts
import { existsSync } from "node:fs";
import { TOWER_TYCOON_NAMES, towerAfter, towerReward, towerSprite, towerStatBoost, towerTrainer, towerTycoonIndex } from "@pn/shared";
import { towerFloorOf, towerFoe, towerResultPatch, towerTokens } from "./towerbattle.js";
import { TOWER_SETS, TOWER_TYCOONS } from "./towersets.js";
import { ServerBattle } from "./server-battle.js";
import { buildCaughtMon } from "./progression.js";
import { seedShadow, shadowTower, shadowCheck, dropShadow } from "./shadow.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// The floor comes off the save
ok(towerFloorOf(undefined) === 1, "no save stands on floor 1");
ok(towerFloorOf({ towerStreak: 6 }) === 7, "streak 6 stands on floor 7");

// The published data is all there
ok(Object.keys(TOWER_SETS).length === 196, "196 species have sets");
ok(TOWER_TYCOONS.length === 74 && TOWER_TYCOON_NAMES.length === 64, "10 numbered Tycoons and 64 named ones");
ok(TOWER_TYCOONS.slice(10).every((t, i) => t.name === TOWER_TYCOON_NAMES[i]), "the client's Tycoon names are the server's, in order");

const DAY = 20000;
const myParty = () => {
  const m = buildCaughtMon("snorlax", 100)!;
  return [{ species: m.species, name: m.name, level: 100, hp: m.maxHp, maxHp: m.maxHp, moves: m.moves }];
};

// Every floor brings six, under the name the client shows, and the sim accepts them
{
  let six = true, named = true, sim = "";
  for (let f = 1; f <= 400; f++) {
    const foe = towerFoe(f, DAY), shown = towerTrainer(f, DAY);
    if (foe.team.length !== 6 || new Set(foe.team.map((m) => m.species)).size !== 6 && !foe.boss) six = false;
    if (foe.name !== shown.name || foe.boss !== shown.boss || foe.boss !== (f % 10 === 0)) named = false;
    if (foe.team.some((m) => m.level !== 100 || !m.moves.length)) six = false;
    if (f <= 12 || f % 10 === 0 || f % 7 === 0) {
      try { new ServerBattle(myParty() as any, 0, foe.team, { trainer: true, trainerName: foe.name, boss: foe.boss, fixedSets: foe.fixed, statMult: foe.statMult }); }
      catch (e) { sim ||= `floor ${f} (${foe.name}): ${(e as Error).message}`; }
    }
  }
  ok(six, "floors 1-400 all bring six Lv100 Pokémon with moves");
  ok(named, "the server's name and Tycoon flag match the client's on every floor");
  ok(!sim, "the sim accepts the teams: " + sim);
}

// Every named Tycoon's team, whichever day it comes up
{
  let bad = "";
  for (const t of TOWER_TYCOONS) {
    const team = t.team.map(([sp, item, ability, ...moves]) => ({ species: sp, name: sp, level: 100, hp: 0, maxHp: 0, item: item || undefined, ability: ability || undefined,
      moves: moves.filter(Boolean).map((id) => ({ id, pp: 5, maxPp: 5 })) }));
    try { new ServerBattle(myParty() as any, 0, team as any, { trainer: true, trainerName: t.name, boss: true, fixedSets: true }); }
    catch (e) { bad ||= `${t.name}: ${(e as Error).message}`; }
  }
  ok(!bad, "the sim accepts all 74 Tycoon teams: " + bad);
}

// Tycoons: the numbered ten in order, then the named ones, no two alike on one day
ok(towerFoe(10, DAY).name === "Battle Tower Tycoon 1" && towerFoe(100, DAY).name === "Battle Tower Tycoon 10", "floors 10-100 are Tycoons 1-10");
ok(towerFoe(10, DAY).team.map((m) => m.species).join() === TOWER_TYCOONS[0].team.map((r) => r[0]).join(), "Tycoon 1 brings his own six");
{
  const seen = new Set<number>();
  for (let f = 110; f <= 400; f += 10) seen.add(towerTycoonIndex(f, DAY));
  ok(seen.size === 30, "thirty different named Tycoons on floors 110-400");
  ok(towerTycoonIndex(110, DAY) !== towerTycoonIndex(110, DAY + 1), "and they turn over with the day");
  const f110 = towerFoe(110, DAY);
  ok(f110.name === TOWER_TYCOON_NAMES[towerTycoonIndex(110, DAY)] && f110.fixed, "floor 110 is a named Tycoon on a fixed team");
}

// A published set keeps its own item and ability through the sim
{
  const foe = towerFoe(150, DAY);
  const want = foe.team.map((m) => `${m.item ?? ""}/${m.ability ?? ""}`).join();
  new ServerBattle(myParty() as any, 0, foe.team, { trainer: true, trainerName: foe.name, boss: true, fixedSets: true, statMult: foe.statMult });
  ok(foe.team.map((m) => `${m.item ?? ""}/${m.ability ?? ""}`).join() === want, "items and abilities are the set's own");
  const ord = towerFoe(101, DAY);
  ok(ord.fixed && ord.team.every((m) => !!TOWER_SETS[m.species]), "an ordinary trainer above 100 draws from the published species");
  ok(!towerFoe(55, DAY).fixed, "below 100 an ordinary trainer is from our pools");
}

// +1% stats per six trainers past the 100th
ok(towerStatBoost(100) === 1 && towerStatBoost(105) === 1, "no boost up to floor 105");
ok(towerStatBoost(106) === 1.01 && towerStatBoost(112) === 1.02 && towerStatBoost(400) === 1.5, "1% per six floors, 50% at the top");
{
  const stat = (mult: number) => {
    const foe = towerFoe(10, DAY);
    const b = new ServerBattle(myParty() as any, 0, foe.team, { trainer: true, trainerName: foe.name, boss: true, fixedSets: true, statMult: mult });
    return b.snapshot().foe.maxHp;
  };
  const base = stat(1), up = stat(1.5);
  ok(Math.abs(up / base - 1.5) < 0.01, `the boost reaches the Pokémon (${base} → ${up})`);
}

// A win records the floor; a loss sends you back; the trophy never drops
{
  const w = towerResultPatch({ towerStreak: 6, towerBest: 20 }, 7, true);
  ok(w.towerStreak === 7 && w.towerBest === 20, "a win below the record keeps the record");
  ok(towerResultPatch({ towerBest: 20 }, 21, true).towerBest === 21, "a win past the record raises it");
  const l = towerResultPatch({ towerStreak: 6, towerBest: 20 }, 7, false);
  ok(l.towerStreak === 0 && l.towerBest === 20, "a loss below 100 sends you back to trainer 1");
  ok(towerResultPatch({ towerStreak: 99, towerBest: 99 }, 100, false).towerStreak === 0, "losing TO trainer 100 is still back to 1");
  ok(towerResultPatch({ towerStreak: 230, towerBest: 230 }, 231, false).towerStreak === 100, "a loss after trainer 100 sends you back to 101");
  ok(towerResultPatch({ towerStreak: 4, towerBest: 150 }, 5, false).towerStreak === 100, "anyone who ever beat trainer 100 lands on 101");
  const top = towerAfter(399, 399, true);
  ok(top.towerStreak === 100 && top.towerBest === 400, "beating trainer 400 sets you back to 101 and records 400");
}

// Tokens: the original's table, times four
{
  const t = (f: number) => towerReward(f) / 4;
  ok(t(1) === 1 && t(10) === 1 && t(29) === 1 && t(30) === 2 && t(59) === 2 && t(60) === 3 && t(89) === 3, "floors 1-89: 1, 2, 3");
  ok(t(90) === 4 && t(100) === 4 && t(119) === 4 && t(121) === 5 && t(130) === 10, "90-119 pay 4; from 120 a Tycoon pays double");
  ok(t(151) === 6 && t(160) === 12 && t(181) === 7 && t(190) === 14 && t(200) === 28 && t(201) === 14, "150-209");
  ok(t(211) === 16 && t(239) === 16 && t(241) === 18 && t(271) === 20 && t(301) === 22 && t(331) === 24 && t(361) === 26 && t(391) === 28, "210-400 ordinary trainers");
  ok([210, 240, 270, 300, 330, 360, 390, 400].every((f) => t(f) === 30), "Tycoons from 210 pay 30");
  ok(towerTokens(1, true) === 4 && towerTokens(400, true) === 120 && towerTokens(10, false) === 0, "×4, and a loss pays nothing");
}

// Every trainer has a face that ships (a missing sheet falls back in WorldScene, but the ordinary
// trainers and the numbered Tycoons must never need to)
{
  const npcs = new URL("../../client/public/npcs/", import.meta.url).pathname;
  let missing = "";
  for (let f = 1; f <= 100; f++) if (!existsSync(`${npcs}${towerSprite(f, DAY)}.png`)) missing ||= towerSprite(f, DAY);
  ok(!missing, "floors 1-100 all have a sprite sheet: " + missing);
  const withSheet = TOWER_TYCOON_NAMES.filter((_, i) => { for (let d = 0; d < 64; d++) if (towerTycoonIndex(110, d) === i) return existsSync(`${npcs}${towerSprite(110, d)}.png`); return false; }).length;
  ok(withSheet === 64, `every named Tycoon has a sheet (${withSheet}/64)`);
}

// The shadow matches what the client does after a tower fight: no EXP, full heal, tokens on a win,
// and no happiness either way
{
  process.env.PP_SHADOW = "1";
  const mon = () => ({ uid: "a", species: "pikachu", name: "Pikachu", level: 5, exp: 125, hp: 3, maxHp: 20, status: "psn", shiny: false,
    moves: [{ id: "tackle", pp: 1, maxPp: 35 }], ivs: {}, evs: {}, nature: "Hardy", ability: "Static", happiness: 70 });
  seedShadow("w", { bag: {}, party: [mon()] });
  shadowTower("w", { won: true, tokens: 4, boss: true });
  const healed = { ...mon(), hp: 20, status: "", moves: [{ id: "tackle", pp: 35, maxPp: 35 }] };
  const d = shadowCheck("w", { bag: { "Tower Token": 4 }, party: [healed] });
  ok(d.length === 0, "no divergence after a Tycoon win: " + d.join(" | "));
  seedShadow("w", { bag: {}, party: [mon()] });
  shadowTower("w", { won: false, tokens: 0, boss: false });
  const d2 = shadowCheck("w", { bag: {}, party: [healed] });
  ok(d2.length === 0, "no divergence after a tower loss: " + d2.join(" | "));
  dropShadow("w");
  delete process.env.PP_SHADOW;
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
