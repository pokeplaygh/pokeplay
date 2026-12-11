// The worlds beyond Spear Pillar, on the original's rules — run with: npx tsx src/pillar.test.ts
import { ANCIENT_DUNGEON, ANCIENT_DUNGEON_BUFF, DUNGEON_FLAG, isAncientDungeon, LEGENDARY_SPAWNS, PILLAR_DEX_NEEDED, PILLAR_WORLD_MAPS, hasKeyItem, isPillarWorld } from "@pn/shared";
import { ServerBattle, inGen4Line } from "./server-battle.js";
import { buildCaughtMon } from "./progression.js";
import { legendGate, pillarGate, checkBattleStart } from "./battlecheck.js";
import { craft, matchRecipe } from "./crafting.js";
import { isServerFlag } from "./flags.js";
import { rollWildDrops, DROPS } from "./drops.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// The maps
ok(PILLAR_WORLD_MAPS.length === 4 && isPillarWorld("Spear Pillar (Time)") && !isPillarWorld("Spear Pillar") && !isPillarWorld(undefined), "four worlds; the pillar itself is not one");

// Which evolution lines hold a Generation 4 Pokémon
for (const sp of ["garchomp", "gible", "magnemite", "magneton", "magnezone", "eevee", "vaporeon", "leafeon", "togepi", "rhyhorn", "dialga", "rotomwash", "munchlax", "snorlax"])
  ok(inGen4Line(sp), `${sp} is of a Generation 4 line`);
for (const sp of ["charizard", "mewtwo", "tyranitar", "metagross", "hydreigon", "gyarados", "pikachu", "notapokemon"])
  ok(!inGen4Line(sp), `${sp} is not`);

// The keys
ok(hasKeyItem({ "Azure Flute (untradeable)": 1 }, "Azure Flute") && hasKeyItem({ "Azure Flute": 1 }, "Azure Flute"), "a key counts under either name");
ok(!hasKeyItem({ "Azure Flute": 0 }, "Azure Flute") && !hasKeyItem(undefined, "Azure Flute") && !hasKeyItem({ "Adamant Fragment": 1 }, "Azure Flute"), "none, or another key, does not");
const KEYS: [string, string, string][] = [["dialga", "Spear Pillar (Time)", "Adamant Fragment"], ["palkia", "Spear Pillar (Space)", "Lustrous Fragment"],
  ["giratina", "Spear Pillar (Distortion World)", "Griseous Fragment"], ["arceus", "Spear Pillar (Purified World)", "Azure Flute"]];
for (const [sp, map, key] of KEYS) {
  ok(LEGENDARY_SPAWNS.some((l) => l.species === sp && l.maps.includes(map) && l.needItem === key && !l.needE4), `${sp} answers to the ${key}, not the Elite Four`);
  ok(legendGate(map, sp, [], {}).length === 1, `${sp} without the ${key} is reported`);
  ok(legendGate(map, sp, ["beatSinnohE4"], {}).length === 1, `the Sinnoh title does not stand in for the ${key}`);
  ok(legendGate(map, sp, [], { [`${key} (untradeable)`]: 1 }).length === 0, `${sp} with the ${key} is fine`);
}
ok(legendGate("Spear Pillar (Time)", "dialga", [], { "Lustrous Fragment (untradeable)": 1 }).length === 1, "Palkia's key does not call Dialga");
ok(legendGate("Mt Ember", "moltres", ["beatKantoE4"], {}, undefined, "Feather of Moltres").length === 0 && legendGate("Mt Ember", "moltres", [], {}, undefined, "Feather of Moltres").length === 1, "the lesser legendaries keep their Elite Four gate");

// 600 caught entries
ok(pillarGate("Spear Pillar (Time)", PILLAR_DEX_NEEDED - 1).length === 1 && pillarGate("Spear Pillar (Time)", PILLAR_DEX_NEEDED).length === 0, "599 entries is reported, 600 is not");
ok(pillarGate("Spear Pillar", 0).length === 0 && pillarGate("Route 1", 0).length === 0 && pillarGate("Spear Pillar (Time)", undefined).length === 0, "only in the four worlds, and only when the count is known");
{
  const claim = (sp: string) => ({ map: "Spear Pillar (Time)", foe: [{ species: sp, level: 100 }], party: [] }) as any;
  const p = checkBattleStart(claim("dialga"), [], undefined, false, [], [], true, { bag: {}, caught: 10 });
  ok(p.some((s) => s.includes("Adamant Fragment")) && p.some((s) => s.includes("caught Pokédex entries")), "a battle start reports both the missing key and the short Pokédex");
  const q = checkBattleStart(claim("dialga"), [], undefined, false, [], [], true, { bag: { "Adamant Fragment (untradeable)": 1 }, caught: 600 });
  ok(!q.some((s) => s.includes("Adamant") || s.includes("caught")), "and neither with the key and 600 entries");
}

// The battle: wild ×2 HP, ×1.33 Atk/SpA, ×2 Def/SpD; a Gen 4 line ×2.5 Atk/SpA, ×2 Def/SpD/Spe; no running
{
  const mk = (sp: string) => { const m = buildCaughtMon(sp, 100)!; return { species: m.species, name: m.name, level: 100, hp: m.maxHp, maxHp: m.maxHp, moves: m.moves, nature: "Hardy", ability: m.ability, ivs: m.ivs }; };
  const party = [mk("garchomp"), mk("charizard"), mk("magneton")];
  const wild = () => [{ species: "bronzong", name: "Bronzong", level: 100, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], nature: "Hardy", ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } }];
  const stats = (b: any, side: number) => (b.side(side).pokemon as any[]).map((p) => ({ ...p.storedStats, hp: p.maxhp, cur: p.hp }));
  const plain: any = new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: "Route 1" });
  const world: any = new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: "Spear Pillar (Time)", pillar: true });
  const [a, b] = [stats(plain, 1)[0], stats(world, 1)[0]];
  ok(b.hp === a.hp * 2 && b.cur === b.hp, `the wild has twice the HP, and all of it (${a.hp} → ${b.hp})`);
  ok(b.atk === Math.floor(a.atk * 1.33) && b.spa === Math.floor(a.spa * 1.33), "×1.33 Attack and Special Attack");
  ok(b.def === a.def * 2 && b.spd === a.spd * 2 && b.spe === a.spe, "×2 Defense and Special Defense, Speed as it was");
  const [p0, p1] = [stats(plain, 0), stats(world, 0)];
  ok(p1[0].atk === Math.floor(p0[0].atk * 2.5) && p1[0].spa === Math.floor(p0[0].spa * 2.5) && p1[0].def === p0[0].def * 2 && p1[0].spd === p0[0].spd * 2 && p1[0].spe === p0[0].spe * 2 && p1[0].hp === p0[0].hp,
    "Garchomp: ×2.5 Attack and Special Attack, ×2 Defense, Special Defense and Speed, HP as it was");
  ok(JSON.stringify(p1[1]) === JSON.stringify(p0[1]), "Charizard gets nothing");
  ok(p1[2].atk === Math.floor(p0[2].atk * 2.5) && p1[2].spe === p0[2].spe * 2, "Magneton does, on the bench, for Magnezone");
  let fled = 0;
  for (let i = 0; i < 40; i++) if (world.tryFlee()) fled++;
  ok(fled === 0, "nobody runs from a wild Pokémon there");
  let ran = 0;
  for (let i = 0; i < 40 && !ran; i++) if (new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: "Route 1" }).tryFlee()) ran++;
  ok(ran === 1, "and running still works everywhere else");
  const tr: any = new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { trainer: true, trainerName: "Someone", pillar: true });
  ok(stats(tr, 0)[0].atk === p0[0].atk, "the rules are for wild battles only");
}

// The recipes (the original's): one of each key, nine ingredients, any of the listed Mega Stones
{
  const base: Record<string, Record<string, number>> = {
    "Adamant Fragment": { "Metal Coat": 3, "Steel Wire": 10, "Dragon Scale": 5, "Muscle Band": 2, "Lagging Tail": 5, "Coronet Rock": 5, "EV Reset": 150, "Shiny Orb": 20 },
    "Lustrous Fragment": { "Dragon Scale": 5, "Prism Scale": 3, "Wise Glasses": 2, "Coronet Rock": 5, "Lagging Tail": 5, "Water Stone": 25, "EV Reset": 150, "Shiny Orb": 20 },
    "Griseous Fragment": { "Reaper Cloth": 3, "Coronet Rock": 5, "Rocky Helmet": 2, "Lagging Tail": 5, "Dusk Stone": 10, "Moon Stone": 10, "EV Reset": 150, "Shiny Orb": 20 },
  };
  const megas: Record<string, string[]> = { "Adamant Fragment": ["Charizardite X", "Metagrossite", "Salamencite"], "Lustrous Fragment": ["Blastoisinite", "Slowbronite"], "Griseous Fragment": ["Gengarite", "Sablenite"] };
  for (const [key, need] of Object.entries(base)) for (const mega of megas[key]) {
    const bag = { ...need, [mega]: 1 };
    const r = craft(bag, Object.keys(bag));
    ok(r.ok && r.crafted === `${key} (untradeable)` && bag[`${key} (untradeable)`] === 1 && !bag[mega] && !bag["EV Reset"], `${key} with ${mega}: ${r.message}`);
  }
  const short = { ...base["Adamant Fragment"], "Charizardite X": 1, "EV Reset": 149 };
  ok(!craft(short, Object.keys(short)).ok, "149 EV Resets is not enough");
  ok(!matchRecipe([...Object.keys(base["Adamant Fragment"]), "Gengarite"]), "a Mega Stone from another key's list makes nothing");
  const flute: Record<string, number> = { "Adamant Orb": 1, "Lustrous Orb": 1, "Griseous Orb": 1, "Halo": 1, "Angel Wings": 1, "Leaf Stone": 25, "Exp Share": 20, "EV Reset": 150, "Shiny Orb": 20 };
  const r = craft(flute, Object.keys(flute));
  ok(r.ok && flute["Azure Flute (untradeable)"] === 1, `the Azure Flute from the three orbs: ${r.message}`);
  ok(hasKeyItem(flute, "Azure Flute"), "and it is the key Arceus answers to");
}

// Muscle Band and Wise Glasses fall in the Ancient Dungeon (and in the Water Temple while Hoenn is closed)
{
  const rules = DROPS.filter((d) => ["Muscle Band", "Wise Glasses", "Legendary Bait", "Soothe Bell"].includes(d.item ?? ""));
  const home = rules.filter((d) => d.mapsExact?.join() === "Ancient Dungeon"), standIn = rules.filter((d) => d.mapsExact?.join() === "Water Temple");
  ok(home.length === 4 && rules.every((d) => Math.abs(d.rate - 1 / 9000) < 1e-12), "at 1 in 9,000 from the Ancient Dungeon's wild Pokémon");
  ok(standIn.length === 4 && rules.length === 8, "and, while Hoenn is closed, from the Water Temple's at the same rate");
  ok(typeof rollWildDrops === "function", "drops module loads");
  ok(DROPS.some((d) => d.item === "Steel Wire" && d.types?.join() === "Steel" && d.rate > 0), "Steel Wire (ten to an Adamant Fragment) drops from Steel types");
}

// The Ancient Dungeon: wild Pokémon ×1.65 in everything but Speed; the player's as they were
{
  const mk = (sp: string) => { const m = buildCaughtMon(sp, 100)!; return { species: m.species, name: m.name, level: 100, hp: m.maxHp, maxHp: m.maxHp, moves: m.moves, nature: "Hardy", ability: m.ability, ivs: m.ivs }; };
  const party = [mk("garchomp")];
  const wild = () => [{ species: "golem", name: "Golem", level: 40, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], nature: "Hardy", ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } }];
  const st = (b: any, side: number) => { const p = b.side(side).pokemon[0]; return { ...p.storedStats, hp: p.maxhp, cur: p.hp }; };
  const plain: any = new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: "Route 1" });
  const dun: any = new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: ANCIENT_DUNGEON, wildBuff: ANCIENT_DUNGEON_BUFF });
  const [a, b] = [st(plain, 1), st(dun, 1)];
  const up = (n: number) => Math.floor(n * 1.65);
  ok(b.hp === up(a.hp) && b.cur === b.hp && b.atk === up(a.atk) && b.def === up(a.def) && b.spa === up(a.spa) && b.spd === up(a.spd), `wild stats ×1.65 (HP ${a.hp} → ${b.hp})`);
  ok(b.spe === a.spe, "Speed as it was");
  ok(JSON.stringify(st(dun, 0)) === JSON.stringify(st(plain, 0)), "the player's Pokémon are untouched");
  let ran = 0;
  for (let i = 0; i < 60 && !ran; i++) if (new ServerBattle(JSON.parse(JSON.stringify(party)), 0, wild() as any, { map: ANCIENT_DUNGEON, wildBuff: ANCIENT_DUNGEON_BUFF }).tryFlee()) ran++;
  ok(ran === 1, "and running is allowed there");
  ok(isAncientDungeon("Ancient Dungeon") && !isAncientDungeon("Ancient Cave") && isServerFlag(DUNGEON_FLAG), "the Explorer flag is the server's to give");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
