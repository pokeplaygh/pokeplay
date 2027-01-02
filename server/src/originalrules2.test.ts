// A second batch of the original's rules (its grinding guide, uber legendaries guide and
// walkthrough): no-run places, the Battle Zone and generational boosts, Smoke Ball, the charms,
// the player's Teleport, Wonder Guard against Elites, the moves no wild has, the two set-up
// potions, six more legendaries, the roaming lists, Mew's map, Surf and Waterfall, Mossdeep's twins.
// Run with: npx tsx src/originalrules2.test.ts
import { isBoostedWorld, WATER_TEMPLE_LEVELS, encounterUpAbility, ENCOUNTER_UP_MONEY, TOUR_CHARMS, isNoRunMap, isBattleZone, areaExpMult, areaDropMult, genBoostOf, isGenNum, LEGENDARY_SPAWNS, ROAMING_LEGENDARIES, HOENN_ROUTES, SINNOH_ROUTES, twinsBeaten, TWIN_LEADERS, HM_BADGE, isLegendary } from "@pn/shared";
import { ServerBattle, inGenLine, WILD_BANNED_MOVES } from "./server-battle.js";
import { applyItemToMon } from "./items.js";
import { legendGate, legendLivesHere } from "./battlecheck.js";
import { expMult } from "./battlegrants.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mv = (...ids: string[]) => ids.map((id) => ({ id, pp: 10, maxPp: 10 }));
const mon = (species: string, level: number, o: any = {}) => ({ species, name: species, level, hp: 200, maxHp: 200, moves: mv("tackle"), ...o });
const fight = (party: any[], foe: any[], opts: any = {}) => new ServerBattle(party as any, 0, foe as any, { map: "Route 1", ...opts });
const stats = (b: ServerBattle, side: number) => { const p = (b as any).side(side).pokemon[0]; return { ...p.storedStats, hp: p.maxhp }; };

// Places nobody runs from
ok(["Full Moon Island", "Deep New Moon Island", "Stark Mountain Volcano", "Route 225", "Route 230", "Ancient Cave R3", "Spear Pillar (Time)"].every((m) => isNoRunMap(m)), "the Battle Zone, the Ancient Cave and the Spear Pillar worlds are no-run places");
ok(["Mewtwo's Lair", "Tin Tower Roof", "Cave of Origin", "Dragonspiral Tower 2F"].every((m) => isNoRunMap(m) && isBoostedWorld(m)) && isBoostedWorld("Spear Pillar (Time)") && !isBoostedWorld("Route 226") && !isBoostedWorld("Water Temple"), "the generation maps share the Spear Pillar rules: no running, level 100, +50% money");
ok(!isNoRunMap("Route 224") && !isNoRunMap("Ancient Dungeon") && !isNoRunMap(undefined) && !isBattleZone("Ancient Cave R1"), "and nowhere else; the Ancient Cave has no boost");
{
  let fled = 0;
  for (let i = 0; i < 60; i++) {
    if (fight([mon("gastly", 50)], [mon("pidgey", 5)], { map: "Route 226" }).tryFlee()) fled++;
    if (fight([mon("rattata", 50, { item: "Smoke Ball" })], [mon("pidgey", 5)], { map: "Ancient Cave R1" }).tryFlee()) fled++;
  }
  ok(fled === 0, `no running there, Ghost type or Smoke Ball (${fled})`);
  const b = fight([mon("abra", 50, { moves: mv("teleport") })], [mon("pidgey", 5)], { map: "Route 226" });
  b.doMove(1);
  ok(!b.fled(), "and Teleport does not get you out of a boosted map");
}
// The Battle Zone's boost
{
  const plain = stats(fight([mon("rattata", 50)], [mon("golem", 50, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })]), 1);
  const zone = stats(fight([mon("rattata", 50)], [mon("golem", 50, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })], { map: "Route 226" }), 1);
  ok(zone.atk === Math.floor(plain.atk * 1.5) && zone.def === Math.floor(plain.def * 1.5) && zone.hp === Math.floor(plain.hp * 1.5) && zone.spe === plain.spe, "Battle Zone wilds: x1.5 stats, Speed aside");
  ok(areaExpMult("Route 226") === 1.5 && areaDropMult("Stark Mountain Entrance") === 1.5 && areaExpMult("Ancient Cave R1") === 1, "and x1.5 EXP and drops");
}
// Generationally boosted maps
{
  ok(genBoostOf("Mewtwo's Lair") === 1 && genBoostOf("Tin Tower Roof") === 2 && genBoostOf("Whirl Islands B3") === 2 && genBoostOf("Cave of Origin") === 3 && genBoostOf("Sky Pillar 1F") === 3 && genBoostOf("Dragonspiral Tower 1F") === 5 && genBoostOf("Route 1") === undefined, "each uber-legendary map has its generation");
  ok(isGenNum(1, 1) && isGenNum(151, 1) && !isGenNum(152, 1) && isGenNum(252, 3) && isGenNum(649, 5) && !isGenNum(650, 5), "generation bounds");
  ok(inGenLine("gardevoir", 4) && inGenLine("gardevoir", 3) && !inGenLine("gardevoir", 1) && inGenLine("pichu", 1) && inGenLine("magnezone", 1) && !inGenLine("lucario", 1), "a line counts for every generation one of its members is from");
  const at = (map: string, sp: string) => stats(fight([mon(sp, 50, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })], [mon("golem", 50)], { map }), 0);
  const base = at("Route 1", "alakazam"), lair = at("Mewtwo's Lair", "alakazam"), origin = at("Cave of Origin", "alakazam");
  ok(lair.spa === Math.floor(base.spa * 2.5) && lair.spe === Math.floor(base.spe * 2) && lair.hp === base.hp, "a Generation 1 line is boosted in Mewtwo's Lair");
  ok(origin.spa === base.spa, "and not in the Cave of Origin");
  const w0 = stats(fight([mon("rattata", 50)], [mon("golem", 50, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })]), 1);
  const w1 = stats(fight([mon("rattata", 50)], [mon("golem", 50, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })], { map: "Mewtwo's Lair" }), 1);
  ok(w1.hp === w0.hp * 2 && w1.def === w0.def * 2 && w1.atk === Math.floor(w0.atk * 1.33), "the wilds there are tougher whatever their generation");
}
// Smoke Ball, Hunter Charm
{
  const run = (item: string | undefined, o: any = {}) => { let n = 0; for (let i = 0; i < 400; i++) if (fight([mon("slowpoke", 5, { item })], [mon("jolteon", 60)], o).tryFlee()) n++; return n; };
  ok(run("Smoke Ball") === 400 && run("Hunter Charm") === 400 && run("Smoke Ball (untradeable)") === 400, "a Smoke Ball or a Hunter Charm always gets away");
  ok(run(undefined) < 400, "without one, running can fail");
  ok(run("Smoke Ball", { rarity: "ExtremelyRare" }) === 0, "but not from an Extremely Rare");
  const lead = (heldItem: string) => [{ hp: 10, heldItem } as any];
  ok(expMult(lead("Hunter Charm"), { result: "win" } as any) === 0 && expMult(lead("Lucky Egg"), { result: "win" } as any) === 1.25, "Hunter Charm: no EXP; Lucky Egg: +25%");
}
// The player's own Teleport
{
  const b = fight([mon("abra", 50, { moves: mv("teleport", "tackle") })], [mon("mewtwo", 70, { moves: mv("confusion") })], { rarity: "ExtremelyRare" });
  const steps = b.doMove(1);
  ok(b.fled() && steps.length === 1 && /Teleport/.test(steps[0].events[0]), "your own Teleport leaves a wild battle, a Legendary's too");
  const t = fight([mon("abra", 50, { moves: mv("teleport", "tackle") })], [mon("rattata", 5)], { trainer: true, trainerName: "Youngster" });
  t.doMove(1);
  ok(!t.fled(), "never a trainer battle");
}
// Wonder Guard against an Elite
{
  const shed = () => [mon("shedinja", 50, { ability: "Wonder Guard", hp: 1, maxHp: 1 })];
  const ab = (b: ServerBattle) => (b as any).side(0).pokemon[0].ability;
  ok(ab(fight(shed(), [mon("pidgey", 50, { elite: true })])) !== "wonderguard", "an Elite ignores Wonder Guard");
  ok(ab(fight(shed(), [mon("pidgey", 50)])) === "wonderguard", "an ordinary wild does not");
}
// Moves no wild has
{
  const ids = (b: ServerBattle) => ((b as any).side(1).pokemon[0].moveSlots as any[]).map((m) => m.id);
  const wild = ids(fight([mon("rattata", 50)], [mon("electrode", 50, { moves: mv("selfdestruct", "explosion", "spark") })]));
  ok(!wild.some((m) => WILD_BANNED_MOVES.has(m)) && wild.includes("spark") && wild.length === 3, `no wild has Self-Destruct or Explosion (${wild})`);
  const tr = ids(fight([mon("rattata", 50)], [mon("electrode", 50, { moves: mv("selfdestruct", "explosion", "spark") })], { trainer: true, trainerName: "Youngster" }));
  ok(tr.includes("explosion"), "a trainer's Pokemon keeps them");
}
// The two set-up potions
{
  const m: any = { name: "Slaking", hp: 0, maxHp: 300, level: 50, moves: [] };
  ok(!applyItemToMon(m, "Endurance Potion (untradeable)").ok, "an Endurance Potion does nothing for a fainted Pokemon");
  const r = applyItemToMon(m, "Flawed Revive (untradeable)");
  ok(r.ok && r.consumed === true && m.hp === 1, "a Flawed Revive brings it back at 1 HP");
  ok(!applyItemToMon(m, "Flawed Revive (untradeable)").ok && !applyItemToMon(m, "Endurance Potion (untradeable)").ok, "neither does anything at 1 HP");
  m.hp = 300;
  const e = applyItemToMon(m, "Endurance Potion (untradeable)");
  ok(e.ok && e.consumed === true && m.hp === 1, "an Endurance Potion brings a healthy one down to 1 HP");
}
// Legendaries
{
  const home = (sp: string) => LEGENDARY_SPAWNS.filter((l) => l.species === sp);
  for (const [sp, map] of [["shaymin", "Flower Paradise"], ["cresselia", "Deep Full Moon Island"], ["darkrai", "Deep New Moon Island"], ["regigigas", "Ancient Cave"], ["cosmog", "Ancient Dungeon"], ["kyurem", "Frostbite Forest"]] as const)
    ok(isLegendary(sp) && legendLivesHere(map, sp), `${sp} lives on ${map}`);
  ok(home("kyurem")[0].needDex === 400 && legendGate("Frostbite Forest", "kyurem", [], {}, 399).length === 1 && legendGate("Frostbite Forest", "kyurem", [], {}, 400).length === 0, "Kyurem waits for 400 caught (the original asked for 600; no door asks for more than 400 here)");
  ok(legendGate("Flower Paradise", "shaymin", []).length === 1 && legendGate("Flower Paradise", "shaymin", ["beatSinnohE4"]).length === 0, "Shaymin answers to the Sinnoh Elite Four");
  ok(legendGate("Ancient Cave", "regigigas", []).length === 0 && legendGate("Ancient Dungeon", "cosmog", []).length === 0, "Regigigas (Ancient Cave) and Cosmog (the Dungeon) answer to the key alone");
  ok(home("kyogre")[0].method === "fish" && home("groudon")[0].method === "grass", "Kyogre is hooked, Groudon walked into");
  ok(legendLivesHere("Water Temple", "articuno") && legendLivesHere("N Castle Basement", "zapdos") && legendLivesHere("N Castle", "moltres") && !legendLivesHere("N Castle", "articuno") && !legendLivesHere("N Castle", "zapdos"), "the birds' second homes");
  ok(!HOENN_ROUTES.includes("Route 108") && HOENN_ROUTES.includes("Hoenn Safari Zone") && HOENN_ROUTES.length === 28, "the Lati twins' maps");
  ok(["Route 219", "Route 220", "Route 223", "Route 231"].every((r) => !SINNOH_ROUTES.includes(r)) && ["Sinnoh Safari Zone Area 3", "Eterna Forest", "Old Chateau", "Deep Sinnoh Victory Road B2"].every((r) => SINNOH_ROUTES.includes(r)), "the Lake Trio's maps");
  const mew = ROAMING_LEGENDARIES.find((r) => r.species === "mew")!;
  ok(mew.needItem === "Old Sea Map", "Mew needs the Old Sea Map");
}
// A third batch: feathers as keys, Heatran, the Water Temple, encounter abilities
{
  const E4 = ["beatKantoE4", "beatSinnohE4", "beatUnovaE4", "quest:3"];
  ok(legendGate("Seafoam Island F1", "articuno", E4, {}, 0, null).length === 1 && legendGate("Seafoam Island F1", "articuno", E4, {}, 0, "Feather of Zapdos").length === 1, "Articuno at home shows only to its feather on the lead");
  ok(legendGate("Seafoam Island F1", "articuno", E4, {}, 0, "Feather of Articuno").length === 0 && legendGate("Seafoam Island F1", "articuno", E4).length === 0, "with it, it does (and a caller who doesn't say isn't asked)");
  ok(legendGate("Water Temple", "articuno", E4, {}, 0, null).length === 0 && legendGate("N Castle", "moltres", E4, {}, 0, null).length === 0, "in N Castle's maps no feather is needed");
  ok(["Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Mountain Chamber"].every((m) => legendLivesHere(m, "heatran") && legendGate(m, "heatran", E4).length === 0), "Heatran is on all three Stark Mountain maps");
  ok(WATER_TEMPLE_LEVELS[0] === 110 && WATER_TEMPLE_LEVELS[1] === 115, "Water Temple wilds are level 110 to 115");
  const b = fight([mon("blastoise", 100)], [mon("lombre", 115, { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })], { map: "Water Temple" });
  ok((b as any).side(1).pokemon[0].level === 115, "and a level 115 wild really is level 115 in the fight");
  ok(encounterUpAbility("Illuminate") && encounterUpAbility("arenatrap") && encounterUpAbility("No Guard") && !encounterUpAbility("Swarm") && !encounterUpAbility(undefined) && ENCOUNTER_UP_MONEY === 0.5, "Illuminate, Arena Trap and No Guard halve what a wild holds");
  ok(TOUR_CHARMS.includes("Growth Charm"), "the tournament's charm prize includes the Growth Charm");
}
// Surf, Waterfall, the twins
ok(HM_BADGE.Surf === "Soul" && HM_BADGE.Waterfall === undefined, "Surf comes with Koga's badge; Waterfall with none");
ok(TWIN_LEADERS.Tate === "beatTate" && !twinsBeaten("Tate", []) && !twinsBeaten("Tate", ["beatTate"]) && twinsBeaten("Tate", ["beatLiza"]) && twinsBeaten("Liza", ["beatTate", "beatLiza"]) && twinsBeaten("Juan", []), "the Mind Badge comes with the second twin");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
