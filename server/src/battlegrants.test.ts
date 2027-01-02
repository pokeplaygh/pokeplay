// Stage 3f (battle grants) — run with: npx tsx src/battlegrants.test.ts
import { buildCaughtMon, srvMoveSlot, type SrvMon } from "./progression.js";
import { applyBattleGrants, type BattleOutcome } from "./battlegrants.js";
import { type Inventory } from "./inventory.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (sp: string, lvl = 20, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] }, ...over });
import { expForLevel } from "@pn/shared";

// === HP / status / PP carryover ==========================================
{
  const a = mon("snorlax", 30), b = mon("pikachu", 25);
  for (const mv of a.moves) mv.pp = mv.maxPp;
  const v = inv({ party: [a, b] });
  applyBattleGrants(v, {
    result: "lose",
    partyState: [
      { pid: 0, hp: 0, status: "psn", pp: a.moves.map(() => 0) },      // snorlax fainted, PP spent
      { pid: 1, hp: 12, status: "brn", pp: b.moves.map((m) => m.pp) }, // pikachu hurt + burned
    ],
  });
  ok(a.hp === 0 && a.moves.every((m) => m.pp === m.maxPp), "fainted mon: HP 0, PP restored to full at battle end");
  ok(b.hp === 12 && b.status === "brn" && b.moves.every((m) => m.pp === m.maxPp), "survivor: HP carried, its burn stays, PP restored to full");
  ok(a.status === "", "a fainted Pokémon keeps no status");
}

// === win: EXP → level up ==================================================
{
  const active = mon("bulbasaur", 5);
  const v = inv({ party: [active] });
  applyBattleGrants(v, {
    result: "win", activePid: 0, isTrainer: true,
    partyState: [{ pid: 0, hp: active.maxHp, status: "", pp: active.moves.map((m) => m.pp) }],
    xp: expForLevel(8) - active.exp, // enough to hit level 8
  });
  ok(active.level === 8, "EXP grant levels the active mon to 8");
  ok(active.hp === active.maxHp, "level-up leaves it at full HP");
}

// === win: EVs (wild) + Macho Brace doubling ==============================
{
  const active = mon("pikachu", 50);
  const v = inv({ party: [active] });
  applyBattleGrants(v, {
    result: "win", activePid: 0, isTrainer: false,
    partyState: [{ pid: 0, hp: active.maxHp, status: "", pp: active.moves.map((m) => m.pp) }],
    xp: 1, evYields: [{ stat: "spe", amount: 2 }],
  });
  ok(active.evs.spe === 2, "wild win grants the foe's EV yield");

  const holder = mon("pikachu", 50, { heldItem: "Macho Brace" });
  const v2 = inv({ party: [holder] });
  applyBattleGrants(v2, {
    result: "win", activePid: 0, isTrainer: false,
    partyState: [{ pid: 0, hp: holder.maxHp, status: "", pp: holder.moves.map((m) => m.pp) }],
    xp: 1, evYields: [{ stat: "spe", amount: 2 }],
  });
  ok(holder.evs.spe === 4, "Macho Brace doubles the EV gain");
}

// trainers grant no EVs
{
  const active = mon("pikachu", 50);
  const v = inv({ party: [active] });
  applyBattleGrants(v, {
    result: "win", activePid: 0, isTrainer: true,
    partyState: [{ pid: 0, hp: active.maxHp, status: "", pp: active.moves.map((m) => m.pp) }],
    xp: 1, evYields: [{ stat: "spe", amount: 2 }],
  });
  ok(active.evs.spe === 0, "a trainer win grants no EVs");
}

// === win: auto-learn a level-up move when there's a free slot ============
{
  const active = mon("charmander", 5); active.moves = [srvMoveSlot("scratch")]; // 1 move = room
  const v = inv({ party: [active] });
  const before = active.moves.length;
  applyBattleGrants(v, {
    result: "win", activePid: 0, isTrainer: true,
    partyState: [{ pid: 0, hp: active.maxHp, status: "", pp: active.moves.map((m) => m.pp) }],
    xp: expForLevel(15) - active.exp, // gains several levels → learns moves
  });
  ok(active.moves.length > before && active.moves.length <= 4, "level-up moves auto-learned into free slots (capped at 4)");
}

// === win: EXP ×multiplier chain (World Blessing / Swarm / GM / lead item) =
// A level-50 mon needs 7651 EXP to reach 51, so a base of 1000 never levels — the
// exp delta is exactly round(base × mult), letting us read the multiplier precisely.
{
  const base = 1000;
  const gained = (o: Partial<BattleOutcome>, held?: string) => {
    const active = mon("snorlax", 50, held ? { heldItem: held } : {});
    const start = active.exp;
    const v = inv({ party: [active] });
    applyBattleGrants(v, { result: "win", activePid: 0, isTrainer: true,
      partyState: [{ pid: 0, hp: active.maxHp, status: "", pp: active.moves.map((m) => m.pp) }], xp: base, ...o });
    return active.exp - start;
  };
  ok(gained({}) === base, "no boosts → base EXP unchanged");
  ok(gained({ worldStacks: 20 }) === Math.round(base * 2), "World Blessing 20 stacks → ×2 EXP");
  ok(gained({ worldStacks: 4 }) === Math.round(base * 1.2), "World Blessing 4 stacks → ×1.2 EXP");
  ok(gained({ worldStacks: 99 }) === Math.round(base * 2), "World Blessing clamps at 20 stacks");
  ok(gained({ swarm: true }) === Math.round(base * 1.25), "Swarm map → +25% EXP");
  ok(gained({ gm: true }) === Math.round(base * 1.5), "Gold Membership → +50% EXP");
  ok(gained({ worldStacks: 20, swarm: true, gm: true }) === Math.round(base * 2 * 1.25 * 1.5), "boosts stack multiplicatively");
  ok(gained({}, "Hunter Charm") === 0, "Hunter Charm lead → no EXP at all");
  ok(gained({}, "Lucky Egg") === Math.round(base * 1.25), "Lucky Egg lead → ×1.25 EXP");
  ok(gained({}, "Shiny Egg") === Math.round(base * 1.25), "Shiny Egg lead → ×1.25 EXP");
}

// === win: EXP recipients (Growth Charm redirect / Exp Share split / Effort Brace) =
{
  const base = 1000;
  const full = (m: SrvMon, pid: number) => ({ pid, hp: m.maxHp, status: "", pp: m.moves.map((x) => x.pp) });
  // Growth Charm: a holder takes 100% of the EXP; the active mon gets none.
  {
    const active = mon("snorlax", 50), holder = mon("pikachu", 50, { heldItem: "Growth Charm" });
    const aStart = active.exp, hStart = holder.exp;
    const v = inv({ party: [active, holder] });
    applyBattleGrants(v, { result: "win", activePid: 0, isTrainer: true, partyState: [full(active, 0), full(holder, 1)], xp: base });
    ok(active.exp === aStart, "Growth Charm: active mon gets no EXP (redirected)");
    ok(holder.exp - hStart === base * 1.5, "Growth Charm holder takes all of the EXP, and half as much again");
  }
  // Exp Share: the total splits equally between the active mon and each Share holder.
  {
    const active = mon("snorlax", 50), sharer = mon("pikachu", 50, { heldItem: "Exp Share" });
    const aStart = active.exp, sStart = sharer.exp;
    const v = inv({ party: [active, sharer] });
    applyBattleGrants(v, { result: "win", activePid: 0, isTrainer: true, partyState: [full(active, 0), full(sharer, 1)], xp: base });
    ok(active.exp - aStart === Math.round(base / 2), "Exp Share: active mon gets half");
    ok(sharer.exp - sStart === Math.round(base / 2), "Exp Share holder gets the other half");
  }
  // Effort Brace holder gets 0 EXP (it's EV-training only).
  {
    const active = mon("snorlax", 50, { heldItem: "Effort Brace" });
    const aStart = active.exp;
    const v = inv({ party: [active] });
    applyBattleGrants(v, { result: "win", activePid: 0, isTrainer: true, partyState: [full(active, 0)], xp: base });
    ok(active.exp === aStart, "Effort Brace holder gets 0 EXP (EV training)");
  }
  // Gold Effort Brace doubles EVs like Macho Brace.
  {
    const holder = mon("pikachu", 50, { heldItem: "Gold Effort Brace" });
    const v = inv({ party: [holder] });
    applyBattleGrants(v, { result: "win", activePid: 0, isTrainer: false, partyState: [full(holder, 0)], xp: 1, evYields: [{ stat: "spe", amount: 2 }] });
    ok(holder.evs.spe === 4, "Gold Effort Brace doubles the EV gain");
  }
}

// === catch: server-built mon added to the party ==========================
{
  const caught = buildCaughtMon("gyarados", 25, false, "Red")!;
  const v = inv({ party: [mon("pikachu")] });
  applyBattleGrants(v, { result: "caught", partyState: [{ pid: 0, hp: 30, status: "", pp: v.party[0].moves.map((m) => m.pp) }], caught });
  ok(v.party.length === 2 && v.party[1] === caught, "caught mon added to the party");
  // full party → caught mon overflows to the box
  const full = inv({ party: Array.from({ length: 6 }, () => mon("rattata")) });
  const c2 = buildCaughtMon("mew", 50, false, "Red")!;
  applyBattleGrants(full, { result: "caught", partyState: full.party.map((m, i) => ({ pid: i, hp: m.hp, status: "", pp: m.moves.map((x) => x.pp) })), caught: c2 });
  ok(full.storage.length === 1 && full.storage[0] === c2, "caught mon overflows to the box when the party is full");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
