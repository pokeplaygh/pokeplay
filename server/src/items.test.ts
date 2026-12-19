// Stage 3c verification — run with: npx tsx src/items.test.ts
// Confirms the server's item↔party rules (items.ts) match the client (ui.ts
// applyTeamItem/giveHeldItem/teachTM + evolution.ts) so the flip can apply them
// server-side with no behaviour change.
import { buildCaughtMon, srvMoveSlot, type SrvMon } from "./progression.js";
import { expForLevel } from "@pn/shared";
import {
  evolutionTargetSrv, applyEvolutionSrv, applyItemToMon,
  giveHeldItemSrv, takeHeldItemSrv, teachTMSrv,
} from "./items.js";
import { gameDataReady } from "./gamedata.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const mk = (sp: string, lvl: number, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);

ok(gameDataReady(), "game data (dex.json/items.json) loaded");

// === EVOLUTION =============================================================
// stone (useItem)
ok(evolutionTargetSrv(mk("eevee", 25), { kind: "item", item: "Water Stone" }) === "vaporeon", "Eevee + Water Stone → Vaporeon");
ok(evolutionTargetSrv(mk("eevee", 25), { kind: "item", item: "Fire Stone" }) === "flareon", "Eevee + Fire Stone → Flareon");
ok(evolutionTargetSrv(mk("eevee", 25), { kind: "item", item: "Leaf Stone" }) === "leafeon", "Eevee + Leaf Stone → Leafeon");
ok(evolutionTargetSrv(mk("eevee", 25), { kind: "item", item: "Sun Stone" }) === null, "Eevee + a non-Eevee stone → null");
// level
ok(evolutionTargetSrv(mk("charmeleon", 36), { kind: "level" }) === "charizard", "Charmeleon L36 → Charizard");
ok(evolutionTargetSrv(mk("charmeleon", 35), { kind: "level" }) === null, "Charmeleon L35 → null (under evoLevel)");
// item trade evo (Scyther + Metal Coat)
ok(evolutionTargetSrv(mk("scyther", 30), { kind: "item", item: "Metal Coat" }) === "scizor", "Scyther + Metal Coat → Scizor");
ok(evolutionTargetSrv(mk("scyther", 30), { kind: "level" }) === null, "Scyther never evolves by level alone");
// itemless trade evo falls back to level 30
ok(evolutionTargetSrv(mk("machoke", 30), { kind: "level" }) === "machamp", "Machoke L30 → Machamp (itemless trade)");
ok(evolutionTargetSrv(mk("machoke", 29), { kind: "level" }) === null, "Machoke L29 → null");
// friendship evos need HAPPINESS, as in the original (220; see happiness.test.ts for the rest)
ok(evolutionTargetSrv(mk("golbat", 30, { happiness: 220 }), { kind: "level" }) === "crobat", "a happy Golbat → Crobat");
ok(evolutionTargetSrv(mk("golbat", 99, { happiness: 219 }), { kind: "level" }) === null, "an unhappy Golbat → null at any level");
// move-trigger
{
  const bonsly = mk("bonsly", 20); bonsly.moves = [srvMoveSlot("mimic")];
  ok(evolutionTargetSrv(bonsly, { kind: "level" }) === "sudowoodo", "Bonsly knowing Mimic → Sudowoodo");
  const bonsly2 = mk("bonsly", 20); bonsly2.moves = [srvMoveSlot("tackle")]; // no Mimic
  ok(evolutionTargetSrv(bonsly2, { kind: "level" }) === null, "Bonsly without Mimic → null");
}
// Everstone blocks everything
ok(evolutionTargetSrv(mk("eevee", 25, { heldItem: "Everstone" }), { kind: "item", item: "Water Stone" }) === null, "Everstone blocks stone evo");

// applyEvolutionSrv transforms correctly
{
  const eevee = mk("eevee", 25); eevee.name = "Vaporeon"; // not nicknamed (= species name? no, eevee's name)
  const e2 = mk("eevee", 25); // name === "Eevee"
  const hpBefore = e2.hp;
  applyEvolutionSrv(e2, "vaporeon");
  ok(e2.species === "vaporeon", "evolved species set");
  ok(e2.name === "Vaporeon", "non-nicknamed mon takes new species name");
  ok(e2.maxHp > hpBefore, "Vaporeon has more HP than Eevee at L25");
  ok(e2.hp >= 1 && e2.hp <= e2.maxHp, "HP clamped into new range");
  // nicknamed mon keeps its nickname
  const nick = mk("eevee", 25); nick.name = "Fluffy";
  applyEvolutionSrv(nick, "vaporeon");
  ok(nick.name === "Fluffy", "nicknamed mon keeps its nickname through evolution");
}

// === USE-ON-TEAM ITEMS =====================================================
// Potion
{
  const m = mk("snorlax", 30); m.hp = 10;
  const r = applyItemToMon(m, "Potion");
  ok(r.ok && r.consumed && m.hp === Math.min(m.maxHp, 30) , "Potion heals 20 (capped)"); // 10+20=30
}
ok(!applyItemToMon(mk("pidgey", 5), "Potion").consumed, "Potion on full HP → not consumed");
{
  const fainted = mk("pidgey", 5); fainted.hp = 0;
  ok(!applyItemToMon(fainted, "Potion").ok, "Potion on a fainted mon → rejected");
}
// Revive
{
  const m = mk("snorlax", 30); m.hp = 0;
  const r = applyItemToMon(m, "Revive");
  ok(r.ok && m.hp === Math.ceil(m.maxHp / 2), "Revive restores half HP");
  ok(!applyItemToMon(mk("snorlax", 30), "Revive").ok, "Revive on a healthy mon → rejected");
  const mx = mk("snorlax", 30); mx.hp = 0; applyItemToMon(mx, "Max Revive");
  ok(mx.hp === mx.maxHp, "Max Revive restores full HP");
}
// Rare Candy
{
  const m = mk("bulbasaur", 5);
  const r = applyItemToMon(m, "Rare Candy");
  ok(r.ok && m.level === 6 && m.exp === expForLevel(6) && m.hp === m.maxHp, "Rare Candy → L6, at exactly Lv6's EXP, full heal");
  const cap = mk("bulbasaur", 100);
  ok(!applyItemToMon(cap, "Rare Candy").ok, "Rare Candy on L100 → rejected");
}
// Vitamin
{
  const m = mk("pikachu", 50);
  applyItemToMon(m, "Protein");
  ok(m.evs.atk === 10, "Protein gives +10 Atk EV");
  for (let i = 0; i < 30; i++) applyItemToMon(m, "Protein");
  ok(m.evs.atk === 252, "Protein EV gain capped at 252");
}
// EV Reset
{
  const m = mk("pikachu", 50); m.evs.atk = 200; m.evs.spe = 100;
  applyItemToMon(m, "EV Reset");
  ok(Object.values(m.evs).every((v) => v === 0), "EV Reset zeroes all EVs");
}
// Status cure. Berries were removed from the game, and they were the only status healers —
// so Full Restore now does the mainline thing: heals to full AND cures the status.
{
  const par = mk("pikachu", 20, { status: "par" });
  par.hp = par.maxHp; // full HP but paralysed — Full Restore must still be usable
  const r = applyItemToMon(par, "Full Restore");
  ok(r.ok && r.consumed && par.status === "", "Full Restore cures a status at full HP");

  const brn = mk("pikachu", 20, { status: "brn" }); brn.hp = 1;
  const r2 = applyItemToMon(brn, "Full Restore");
  ok(r2.ok && brn.status === "" && brn.hp === brn.maxHp, "Full Restore heals to full AND cures");

  ok(!applyItemToMon(Object.assign(mk("pikachu", 20), { hp: 999 }), "Full Restore").ok,
    "Full Restore on a healthy, unstatused mon → rejected");

  // A lesser heal must NOT cure a status.
  const psn = mk("pikachu", 20, { status: "psn" }); psn.hp = 1;
  applyItemToMon(psn, "Potion");
  ok(psn.status === "psn", "Potion heals HP but does not cure a status");

  // The berries are gone.
  ok(!applyItemToMon(mk("pikachu", 20, { status: "par" }), "Cheri Berry").ok, "Cheri Berry no longer exists");
}
// PP restore
{
  const m = mk("pikachu", 30); for (const mv of m.moves) mv.pp = 0;
  applyItemToMon(m, "Elixir");
  ok(m.moves.every((mv) => mv.pp === mv.maxPp), "Elixir restores all PP");
}
// junk
ok(!applyItemToMon(mk("pikachu", 5), "Bicycle").ok, "a non-team item has no effect");

// === HELD ITEMS ============================================================
{
  const m = mk("pikachu", 20);
  const r = giveHeldItemSrv(m, "Leftovers");
  ok(r.ok && m.heldItem === "Leftovers" && r.prev === undefined, "give Leftovers");
  const r2 = giveHeldItemSrv(m, "Everstone");
  ok(r2.ok && m.heldItem === "Everstone" && r2.prev === "Leftovers", "swap returns the old held item");
  ok(!giveHeldItemSrv(m, "Everstone").ok, "giving the same held item again → rejected");
  ok(!giveHeldItemSrv(m, "Potion").ok, "a non-held item can't be held");
  const t = takeHeldItemSrv(m);
  ok(t.ok && t.returned === "Everstone" && m.heldItem === undefined, "take off the held item");
  ok(!takeHeldItemSrv(m).ok, "taking from a mon holding nothing → rejected");
}

// === TM / HM TEACHING ======================================================
{
  const pik = mk("pikachu", 30); pik.moves = [srvMoveSlot("tackle")];
  const r = teachTMSrv(pik, "TM24 - Thunderbolt");
  ok(r.ok && r.consumed && pik.moves.some((m) => m.id === "thunderbolt"), "Pikachu learns Thunderbolt (TM, consumed)");
  ok(!teachTMSrv(pik, "TM24 - Thunderbolt").ok, "can't teach a move it already knows");
  const rat = mk("rattata", 20);
  ok(!teachTMSrv(rat, "TM24 - Thunderbolt").ok, "Rattata can't learn Thunderbolt");
  // full moveset needs a forget slot
  const full = mk("pikachu", 40); full.moves = ["tackle", "growl", "quickattack", "thunder"].map(srvMoveSlot);
  ok(!teachTMSrv(full, "TM24 - Thunderbolt").ok, "full moveset without a forget slot → rejected");
  const r2 = teachTMSrv(full, "TM24 - Thunderbolt", 0);
  ok(r2.ok && full.moves[0].id === "thunderbolt", "forget slot replaces the chosen move");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
