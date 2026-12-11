// Rules taken from the original's forum guide in one batch: the Ancient Dungeon's and N Castle's
// boosts, Elite battles, the trainer EXP cap, night hours, the Cat Mount and the Synchronize Stone.
// Run with: npx tsx src/originalrules.test.ts
import { areaDropMult, areaExpMult, ANCIENT_DUNGEON_MONEY_MULT, ANCIENT_DUNGEON_HELMET_CHANCE, expYield, isDaytime } from "@pn/shared";
import { ServerBattle } from "./server-battle.js";
import { ELITE_OFF_MOVES } from "./trainerclauses.js";
import { rollWildDrops } from "./drops.js";
import { syncNatureOf } from "./sync.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mv = (...ids: string[]) => ids.map((id) => ({ id, pp: 10, maxPp: 10 }));
const mon = (species: string, level: number, o: any = {}) => ({ species, name: species, level, hp: 200, maxHp: 200, moves: mv("tackle"), ...o });

// Places
ok(areaDropMult("Ancient Dungeon") === 3 && ANCIENT_DUNGEON_MONEY_MULT === 1.75 && ANCIENT_DUNGEON_HELMET_CHANCE === 1 / 8, "the Ancient Dungeon: drops x3, money x1.75, a Rocky Helmet on one in eight");
ok(["N Castle", "N Castle Entrance", "N Castle Basement", "N Castle Secret Tunnel", "N Castle Secret Tunnel 2"].every((m) => areaDropMult(m) === 1.5 && areaExpMult(m) === 1.5), "every N Castle map: EXP and drops x1.5");
ok(areaDropMult("Water Temple") === 1 && areaExpMult("Water Temple") === 1 && areaDropMult("Ancient Cave") === 1 && areaExpMult(undefined) === 1, "not the Water Temple, the Ancient Cave, or anywhere else");

// A trainer's Pokemon above level 100 pays as a level 100 one
ok(expYield(100, 130, true) === expYield(100, 100, true) && expYield(100, 99, true) < expYield(100, 100, true), "trainer EXP stops growing at level 100");
ok(expYield(100, 130, false) > expYield(100, 100, false), "a wild one's does not");

// Night is 22:00 to 05:59 UTC
const at = (h: number, m = 0) => Date.UTC(2026, 11, 7, h, m);
ok(isDaytime(at(6)) && isDaytime(at(21, 59)) && !isDaytime(at(22)) && !isDaytime(at(5, 59)) && !isDaytime(at(0)), "day runs 06:00 to 21:59 UTC");

// Elite battles
{
  const lead = mon("lapras", 50, { moves: mv("tackle", "sheercold", "perishsong", "surf") });
  const vs = (elite: boolean, o: any = {}) => new ServerBattle([lead] as any, 0, [mon("pidgey", 20, { elite })] as any, { map: "Route 1", ...o });
  const off = (b: ServerBattle) => b.snapshot().myMoves.map((m: any) => !!m.disabled).join();
  ok(off(vs(true)) === "false,true,true,false", `against an Elite, Sheer Cold and Perish Song are disabled (${off(vs(true))})`);
  ok(off(vs(false)) === "false,false,false,false", "against an ordinary wild nothing is");
  ok(["destinybond", "fissure", "guillotine", "horndrill", "perishsong", "sheercold"].every((m) => ELITE_OFF_MOVES.has(m)) && ELITE_OFF_MOVES.size === 6, "the six moves");
  let elite = 0, plain = 0;
  for (let i = 0; i < 100; i++) { if (vs(true, { pillar: true }).tryFlee()) elite++; if (vs(false, { pillar: true }).tryFlee()) plain++; }
  ok(elite > 80 && plain === 0, `an Elite can be run from even where nothing else can (${elite} / ${plain} of 100)`);
}

// Sturdy, Intimidate and Innards Out do nothing on a wild Pokemon; a trainer's keep them, and so does a catch
{
  const foeAbility = (o: any, opts: any = {}) => { const b = new ServerBattle([mon("lapras", 50)] as any, 0, [mon("geodude", 20, o)] as any, { map: "Route 1", ...opts }); return [String((b as any).side(1).pokemon[0].ability), b.wildGenes().ability]; };
  const [inFight, genes] = foeAbility({ ability: "Sturdy" });
  ok(inFight !== "sturdy" && genes === "Sturdy", `a wild Geodude's Sturdy is off in the fight, and still its ability if caught (${inFight} / ${genes})`);
  ok(foeAbility({ ability: "Rock Head" })[0] === "rockhead", "another ability is untouched");
  const gy = new ServerBattle([mon("lapras", 50)] as any, 0, [mon("gyarados", 20, { ability: "Intimidate" })] as any, { map: "Route 1" });
  ok(String((gy as any).side(1).pokemon[0].ability) !== "intimidate" && (gy as any).side(0).pokemon[0].boosts.atk === 0, "a wild Gyarados does not Intimidate (\"Intimidate has been disabled for wild Pokémon\")");
  ok(foeAbility({ ability: "Innards Out" })[0] !== "innardsout", "nor does a wild Pyukumuku's Innards Out work");
  const tr = new ServerBattle([mon("lapras", 50)] as any, 0, [mon("gyarados", 20, { ability: "Intimidate" })] as any, { map: "Route 1", trainer: true, fixedSets: true });
  ok((tr as any).side(0).pokemon[0].boosts.atk === -1, "a trainer's Gyarados still Intimidates");
}

// Cat Mount: the original's 1/100,000, from its twenty cat Pokémon (Raikou among them)
{
  const at = (v: number, species: string, types: string[]) => { const r = Math.random; Math.random = () => v; try { return rollWildDrops({ species, types, map: "Route 5", rarity: "Common" }).includes("Cat Mount"); } finally { Math.random = r; } };
  ok(at(0.99e-5, "meowth", ["Normal"]) && !at(1.01e-5, "meowth", ["Normal"]), "a Meowth drops a Cat Mount 1 time in 100,000");
  ok(at(0.99e-5, "zangoose", ["Normal"]) && at(0.99e-5, "raikou", ["Electric"]) && at(0.99e-5, "incineroar", ["Fire", "Dark"]), "so do Zangoose, Raikou and Incineroar");
  ok(!at(0, "pidgey", ["Normal", "Flying"]), "a Pidgey never does");
}

// The Synchronize Stone
{
  const abra = (o: any = {}) => ({ species: "abra", ability: "Synchronize", nature: "Timid", hp: 10, ...o });
  const rat = (o: any = {}) => ({ species: "rattata", ability: "Guts", nature: "Jolly", hp: 10, ...o });
  ok(syncNatureOf([abra(), rat()]) === "Timid", "a Synchronize lead passes its nature on");
  ok(syncNatureOf([rat(), abra()]) === undefined, "in the back, without the stone, it does not");
  ok(syncNatureOf([rat(), abra({ heldItem: "Synchronize Stone" })]) === "Timid" && syncNatureOf([rat(), abra({ item: "Synchronize Stone" })]) === "Timid", "holding a Synchronize Stone, it does from any slot");
  ok(syncNatureOf([rat(), abra({ heldItem: "Synchronize Stone", hp: 0 })]) === undefined, "not once it has fainted");
  ok(syncNatureOf([rat({ heldItem: "Synchronize Stone" }), rat()]) === undefined, "the stone does nothing for a Pokemon without Synchronize");
  ok(syncNatureOf([abra({ nature: "Bold" }), abra({ heldItem: "Synchronize Stone" })]) === "Bold", "a Synchronize lead comes first");
  ok(syncNatureOf(undefined) === undefined && syncNatureOf([]) === undefined, "an empty party is fine");
  const party = (stone: boolean) => [mon("rattata", 50, { nature: "Jolly" }), mon("abra", 50, { ability: "Synchronize", nature: "Timid", item: stone ? "Synchronize Stone" : undefined })];
  let withStone = 0, without = 0;
  for (let i = 0; i < 300; i++) {
    if (new ServerBattle(party(true) as any, 0, [mon("pidgey", 5)] as any, { map: "Route 1" }).wildSynced()) withStone++;
    if (new ServerBattle(party(false) as any, 0, [mon("pidgey", 5)] as any, { map: "Route 1" }).wildSynced()) without++;
  }
  ok(withStone > 45 && withStone < 115 && without === 0, `in a wild battle the stone holder syncs about 26% of the time (${withStone} of 300, ${without} without it)`);
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
