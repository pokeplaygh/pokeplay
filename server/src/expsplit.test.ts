// EXP goes to the Pokémon that fought. Run with: npx tsx src/expsplit.test.ts
import { buildCaughtMon, xpFromBattle, type SrvMon } from "./progression.js";
import { applyBattleGrants, expShares, type BattleOutcome } from "./battlegrants.js";
import { ServerBattle } from "./server-battle.js";
import { baseExpYield } from "./gamedata.js";
import { type Inventory } from "./inventory.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (sp: string, lvl = 20, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);
const inv = (party: SrvMon[]): Inventory => ({ bag: {}, party, storage: [], itemBox: { items: [], pokemon: [] } });
const state = (party: SrvMon[]) => party.map((m, pid) => ({ pid, hp: m.hp, status: "", pp: m.moves.map((x) => x.pp) }));
const win = (party: SrvMon[], over: Partial<BattleOutcome>): BattleOutcome => ({ result: "win", partyState: state(party), activePid: 0, ...over });
const xp = (sp: string, foeLv: number, myLv: number, trainer = false) => xpFromBattle(sp, foeLv, myLv, trainer);
const of = (s: { pid: number; xp: number }[], pid: number) => s.find((x) => x.pid === pid)?.xp ?? 0;

// --- who is paid, and how much -------------------------------------------------------------
{
  const a = mon("charmander", 12), b = mon("squirtle", 12), c = mon("pidgey", 12);
  const party = [a, b, c];
  const foe = { species: "geodude", level: 12 };
  let s = expShares(party, win(party, { foes: [{ ...foe, by: [0] }] }));
  ok(s.length === 1 && s[0].pid === 0 && s[0].xp === xp("geodude", 12, 12), "one fighter takes the whole of it");
  s = expShares(party, win(party, { foes: [{ ...foe, by: [0, 1] }] }));
  ok(s.length === 2 && of(s, 0) === Math.round(xp("geodude", 12, 12) / 2) && of(s, 1) === of(s, 0), "two that fought split it evenly");
  ok(of(s, 2) === 0, "one that never came out gets nothing");
  // two foes, different fighters: Charmander led and beat the first; Squirtle came in for the second
  s = expShares(party, win(party, { activePid: 1, foes: [{ ...foe, by: [0] }, { species: "onix", level: 14, by: [0, 1] }] }));
  ok(of(s, 0) === Math.round(xp("geodude", 12, 12) + xp("onix", 14, 12) / 2) && of(s, 1) === Math.round(xp("onix", 14, 12) / 2), "each foe pays the ones that faced it");
  // the old bug, exactly: lead with Charmander, switch, finish with another: the lead was paid nothing
  s = expShares(party, win(party, { activePid: 1, foes: [{ ...foe, by: [0, 1] }] }));
  ok(of(s, 0) > 0 && of(s, 1) > 0, "the Pokémon that started and the one that finished are both paid");
}
// a foe pays the same whoever beats it: a split is exactly half each
{
  const low = mon("charmander", 5), high = mon("squirtle", 40);
  const s = expShares([low, high], win([low, high], { foes: [{ species: "geodude", level: 20, by: [0, 1] }] }));
  ok(of(s, 0) === of(s, 1) && of(s, 0) === Math.round(xp("geodude", 20, 0) / 2), "two fighters of very different levels get the same half");
}
// held items, by the original's rules
{
  const full = xp("geodude", 12, 12);
  const a = mon("charmander", 12), b = mon("squirtle", 12, { heldItem: "Exp Share" }), c = mon("pidgey", 12);
  let s = expShares([a, b, c], win([a, b, c], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(of(s, 0) === Math.round(full / 2) && of(s, 1) === Math.round(full / 2) && of(s, 2) === 0, "Exp Share: the holder receives 50%, the fighter the other 50%");
  s = expShares([a, b, c], win([a, b, c], { foes: [{ species: "geodude", level: 12, by: [0, 2] }] }));
  ok(of(s, 1) === Math.round(full / 2) && of(s, 0) === Math.round(full / 4) && of(s, 2) === Math.round(full / 4), "two fighters split their half; the holder still gets a whole half");
  const b2 = mon("pidgey", 12, { heldItem: "Exp Share" });
  s = expShares([a, b, b2], win([a, b, b2], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(of(s, 0) === Math.round(full / 2) && of(s, 1) === Math.round(full / 4) && of(s, 2) === Math.round(full / 4), "several holders split the holders' half evenly");
  s = expShares([b, a], win([b, a], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(of(s, 0) === full && of(s, 1) === 0, "a holder that did the fighting itself gets both halves");
  const ever = mon("squirtle", 12, { heldItem: "Ever Share" });
  s = expShares([a, ever], win([a, ever], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(of(s, 1) === Math.round(full / 2), "an Ever Share shares the same way");
  const down = mon("squirtle", 12, { heldItem: "Exp Share", hp: 0 });
  s = expShares([a, down], win([a, down], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(of(s, 1) === 0 && of(s, 0) === full, "a holder that is down takes nothing, and the fighter keeps it all");
  const brace = mon("charmander", 12, { heldItem: "Effort Brace" });
  s = expShares([brace, c], win([brace, c], { foes: [{ species: "geodude", level: 12, by: [0, 1] }] }));
  ok(of(s, 0) === 0 && of(s, 1) === full, "Effort Brace: the holder will not gain EXP, and takes no share");
  const charm = mon("pidgey", 12, { heldItem: "Growth Charm" });
  s = expShares([a, b, charm], win([a, b, charm], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(s.length === 1 && s[0].pid === 2 && s[0].xp === Math.round(full * 1.5), "Growth Charm: the holder receives all of it +50%, over the fighter and an Exp Share");
  const charm2 = mon("squirtle", 12, { heldItem: "Growth Charm" });
  s = expShares([a, charm2, charm], win([a, charm2, charm], { foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(s.length === 1 && s[0].pid === 1, "with two Growth Charms the lowest team slot takes it");
}
// boosts, trainers, and a lost battle
{
  const a = mon("charmander", 12);
  let s = expShares([a], win([a], { isTrainer: true, gm: true, swarm: true, foes: [{ species: "geodude", level: 12, by: [0] }] }));
  ok(s[0].xp === Math.round(xp("geodude", 12, 12, true) * 1.5 * 1.25), "trainer bonus, Gold Membership and a Swarm all apply");
  s = expShares([a], { result: "lose", partyState: state([a]), foes: [{ species: "geodude", level: 12, by: [0] }] });
  ok(s.length === 0, "nothing for a battle that wasn't won");
  s = expShares([a], win([a], { foes: [{ species: "geodude", level: 12, by: [] }] }));
  ok(s.length === 0, "a foe nobody standing faced pays nobody");
  s = expShares([a], win([a], { xp: 100 }));
  ok(s.length === 1 && s[0].xp === 100, "with no per-foe record the old rule still works");
}
// applied: levels up the right ones, and a Pokémon that is down stays down
{
  const a = mon("charmander", 5), b = mon("squirtle", 5, { hp: 0 });
  const v = inv([a, b]);
  const o: BattleOutcome = { result: "win", activePid: 0, isTrainer: true, partyState: [{ pid: 0, hp: a.hp, status: "", pp: [] }, { pid: 1, hp: 0, status: "", pp: [], fainted: true }],
    foes: [{ species: "onix", level: 30, by: [0, 1] }] }; // Squirtle helped, then fainted to a later foe
  const lv = [a.level, b.level];
  const res = applyBattleGrants(v, o);
  ok(res.shares.length === 2 && a.level > lv[0] && b.level > lv[1], "both that earned it level up");
  ok(b.hp === 0 && a.hp === a.maxHp, "the fainted one keeps its levels but is not revived");
}

// --- the battle itself keeps track of who faced whom ----------------------------------------
const im = (species: string, level: number, hp = 9999) => ({ species, name: species, level, hp, maxHp: hp, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] });
const finish = (b: ServerBattle) => { for (let i = 0; i < 60 && !b.result(); i++) { if (b.needSwitch()) break; b.doMove(1); } };
{
  // lead with one, switch to the other, finish: the user's case
  const b = new ServerBattle([im("charmander", 50), im("squirtle", 50)] as any, 0, [im("caterpie", 2)] as any, {});
  b.doSwitch(1);
  finish(b);
  const c = b.foeCredits();
  ok(b.result() === "win" && c.length === 1 && c[0].by.join() === "0,1", `lead, switch, finish: both are credited (${JSON.stringify(c)})`);
  ok(b.activePid() === 1, "and the one out at the end is the second");
}
{
  const b = new ServerBattle([im("charmander", 50), im("squirtle", 50)] as any, 0, [im("caterpie", 2)] as any, {});
  finish(b);
  ok(b.foeCredits()[0]?.by.join() === "0", "no switch: only the lead");
}
{
  // a trainer with two: the lead beats the first, then the second is finished by the other
  const b = new ServerBattle([im("charmander", 50), im("squirtle", 50)] as any, 0, [im("caterpie", 2), im("weedle", 2)] as any, { trainer: true, trainerName: "Bug Catcher Test" });
  for (let i = 0; i < 20 && b.foeCredits().length === 0 && !b.result(); i++) b.doMove(1);
  const first = b.foeCredits();
  ok(first.length === 1 && first[0].by.join() === "0", `the first foe is the lead's alone (${JSON.stringify(first)})`);
  if (!b.result()) { b.doSwitch(1); finish(b); }
  const c = b.foeCredits();
  ok(b.result() === "win" && c.length === 2 && c[1].by.includes(1), `the second is credited to the one that came in (${JSON.stringify(c)})`);
  ok(c[0].by.join() === "0", "and the first foe's credit did not change afterwards");
}

// --- base EXP: the original game's own numbers ----------------------------------------------
ok(baseExpYield("charizard") === 240 && baseExpYield("dragonite") === 270 && baseExpYield("pikachu") === 105 && baseExpYield("mewtwo") === 306 && baseExpYield("blissey") === 608,
  `base EXP is the original's table (charizard ${baseExpYield("charizard")}, dragonite ${baseExpYield("dragonite")}, pikachu ${baseExpYield("pikachu")}, mewtwo ${baseExpYield("mewtwo")}, blissey ${baseExpYield("blissey")})`);
ok(baseExpYield("bulbasaur") === 64 && baseExpYield("greninja") > 0, "unchanged ones are unchanged, and species the original left blank keep a value");

// --- the original game's level table ---------------------------------------------------------
import { EXP_TOTAL, expForLevel, levelForExp, rescaleOldExp, rescaleOldExpAll, expYield } from "@pn/shared";
ok(EXP_TOTAL.length === 100 && expForLevel(1) === 0 && expForLevel(2) === 139 && expForLevel(10) === 2104 && expForLevel(50) === 881511 && expForLevel(100) === 29411291, "the table is the original's: 139 for Lv2, 2,104 for Lv10, 881,511 for Lv50, 29,411,291 for Lv100");
ok(EXP_TOTAL.every((v, i) => i === 0 || v > EXP_TOTAL[i - 1]), "and it only ever goes up");
ok(levelForExp(0) === 1 && levelForExp(138) === 1 && levelForExp(139) === 2 && levelForExp(29411291) === 100 && levelForExp(1e12) === 100, "a level is read back off it");
ok(expYield(50, 5, false) === 35 && expYield(50, 5, true) === 53 && expYield(0, 5, false) === 1, "a foe pays base × level ÷ 7, half as much again from a trainer, never nothing");
// Pokémon saved on the old level³ curve are moved over: same level, same share of the way
{
  let bad = 0;
  for (let L = 2; L <= 100; L++) for (const part of [0, 0.25, 0.5, 0.999]) {
    const old = L >= 100 ? 1_000_000 + Math.floor(part * 5000) : L ** 3 + Math.floor(part * ((L + 1) ** 3 - L ** 3));
    const now = rescaleOldExp(L, old);
    if (levelForExp(now) !== L) bad++;                       // still the level it was
    if (rescaleOldExp(L, now) !== now) bad++;                // and converting twice changes nothing
    if (L < 100) { const was = (old - L ** 3) / ((L + 1) ** 3 - L ** 3), frac = (now - expForLevel(L)) / (expForLevel(L + 1) - expForLevel(L)); if (Math.abs(frac - was) > 0.01) bad++; }
  }
  ok(bad === 0, `every old value from Lv2 to Lv100 lands on its own level, at the same share of the way, once (${bad} wrong)`);
  ok(rescaleOldExp(5, 125) === 677 && rescaleOldExp(5, 170) === 677 + Math.floor(((170 - 125) / 91) * 222), "a Lv5 Pokémon with 125 EXP becomes 677; one half way to Lv6 stays half way");
  ok(rescaleOldExp(5, 800) === 800 && rescaleOldExp(1, 3) === 3, "a value already on the table, and a Lv1 Pokémon, are left alone");
  for (let L = 2; L < 100; L++) if ((L + 1) ** 3 > expForLevel(L)) ok(false, `an old Lv${L} value could be mistaken for a new one`);
  const party = [{ level: 12, exp: 1800 }, { level: 30, exp: 80000 }, null, { level: 7 }];
  ok(rescaleOldExpAll(party as any) === 2 && levelForExp((party[0] as any).exp) === 12 && (party[1] as any).exp === 80000 && levelForExp((party[3] as any).exp) === 7, "a whole party at once: only the old values move");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
