// Stage 3f (battle-start checks) — run with: npx tsx src/battlecheck.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTrainerTeam, getGym, GYMS } from "@pn/shared";
import { checkBattleStart, checkParty, checkTrainer, checkWhere, checkWild, mapNamed, TRAINER_REACH } from "./battlecheck.js";
import { trainerTeams, roamsHere, legendLivesHere, legendGate, pillarGate, gymBadgeFor, gymGate, surfGate, surfOnly, storyFlagFor } from "./battlecheck.js";
import { CHAMPION_ARENA_FLAG, E4_FLAG_BY_REGION, GYM_PREREQ, hasFieldMove, isMapBoss, STORY_BOSSES } from "@pn/shared";
import { FISHING_LEGENDARIES, LEGENDARY_SPAWNS } from "@pn/shared";
import { noteSwarm, swarmRarity, SWARM_GRACE_MS } from "./swarms.js";
import { ALTERING_RARITIES, ROAMING_LEGENDARIES, alteringFishLegend, alteringRosterFrom, alteringSurfLegend, dailyRoamMap, rarityPools, utcDayNumber } from "@pn/shared";
import { alteringLegend, alteringRarity } from "./altering.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/maps");
const index: Record<string, number> = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));

// The Altering Cave: the day's roster is what can be met there, at the roster's rarity
{
  const enc = JSON.parse(fs.readFileSync(path.join(dir, "../data/encounters.json"), "utf8"));
  const pools = rarityPools(enc);
  const day = utcDayNumber();
  const roster = alteringRosterFrom((r) => pools[r] ?? [], day);
  const sizes = ALTERING_RARITIES.map((r) => roster[r]?.length).join();
  ok(sizes === "4,3,2,2,2", `today's roster is 4/3/2/2/2 (${sizes})`);
  ok(JSON.stringify(alteringRosterFrom((r) => pools[r] ?? [], day)) === JSON.stringify(roster), "the same day gives the same roster");
  let differ = 0;
  for (let d = 1; d <= 10; d++) if (JSON.stringify(alteringRosterFrom((r) => pools[r] ?? [], day + d)) !== JSON.stringify(roster)) differ++;
  ok(differ >= 9, "and other days give other ones");
  const all = ALTERING_RARITIES.flatMap((r) => (roster[r] ?? []).map((sp) => ({ sp, r })));
  ok(all.every(({ sp }) => checkWild("Altering Cave", [{ species: sp, level: 50 }]).length === 0), "every roster species passes in the cave");
  // a species can sit in two tiers' pools; the first (commoner) tier is the one it counts as
  ok(all.every(({ sp, r }) => alteringRarity(sp, day) === all.find((x) => x.sp === sp)!.r || alteringRarity(sp, day) === r), "with the roster's rarity");
  const tomorrow = alteringRosterFrom((r) => pools[r] ?? [], day + 1);
  const notYet = ALTERING_RARITIES.flatMap((r) => tomorrow[r] ?? []).find((sp) => !all.some((x) => x.sp === sp) && alteringRarity(sp, day) === undefined);
  ok(!notYet || checkWild("Altering Cave", [{ species: notYet, level: 50 }]).length === 1, `tomorrow's ${notYet} isn't there yet`);
  ok(checkWild("Altering Cave", [{ species: "diancie", level: 60 }]).length === 0, "Diancie is always there");
  ok(checkWild("Altering Cave", [{ species: "mewtwo", level: 70 }]).length === 1, "Mewtwo is not");
  let fishDays = 0, ok2 = true;
  for (let d = 0; d < 400; d++) {
    const f = alteringFishLegend(day + d), s = alteringSurfLegend(day + d);
    if (f) { fishDays++; ok2 &&= alteringLegend(f, day + d); }
    if (s) ok2 &&= alteringLegend(s, day + d);
  }
  ok(fishDays > 15 && fishDays < 80 && ok2, `a fishing legendary on about a tenth of days (${fishDays}/400), each known to the check`);
}

// Roaming legendaries: on their map for the day, nowhere else
{
  const day = utcDayNumber();
  const r = ROAMING_LEGENDARIES[0];
  const here = dailyRoamMap(r.species, day)!;
  const elsewhere = r.pool.find((m) => m !== here && m !== dailyRoamMap(r.species, day - 1))!;
  ok(roamsHere(here, r.species, day) && checkWild(here, [{ species: r.species, level: 50 }]).length === 0, `${r.species} roams ${here} today and passes there`);
  ok(!roamsHere(elsewhere, r.species, day) && checkWild(elsewhere, [{ species: r.species, level: 50 }]).length === 1, `and is reported on ${elsewhere}`);
  ok(!roamsHere(here, "pidgey", day), "a Pidgey doesn't roam");
}

// Fixed legendaries: at home, and only there
{
  let homes = 0, missing: string[] = [], refused = 0;
  for (const l of [...LEGENDARY_SPAWNS, ...FISHING_LEGENDARIES]) for (const m of l.maps) {
    homes++;
    if (!(m in index)) missing.push(m);
    if (checkWild(m, [{ species: l.species, level: 60 }]).length) refused++;
  }
  ok(homes > 60 && refused === 0, `every fixed legendary passes on each of its ${homes} maps (${refused} reported)`);
  // the Hidden Research Facility is the one map the game's own notes say was never imported
  ok(missing.every((m) => m === "Hidden Research Facility"), `and those maps exist (${missing.join(", ") || "all"})`);
  ok(legendLivesHere("Mewtwo's Lair", "mewtwo") && !legendLivesHere("Route 1", "mewtwo"), "Mewtwo lives in its Lair, not on Route 1");
  ok(checkWild("Mewtwo's Lair", [{ species: "arceus", level: 60 }]).length === 1, "Arceus in Mewtwo's Lair is reported");
}

// Badges: a Gym Leader's own team, where he stands
{
  const badges = new Map<string, string>(); // badge -> "leader on map"
  let brock: { map: string; at: { x: number; y: number }; team: any[] } | null = null;
  for (const name of Object.keys(index)) {
    const m = mapNamed(name) as any;
    for (const npc of m?.npcs ?? []) {
      if (!npc.isGymLeader || !npc.name) continue;
      const gym = getGym(npc.name, name);
      const got = gymBadgeFor(name, { x: npc.x, y: npc.y }, gym.team);
      if (got !== gym.badge) badges.set("MISMATCH " + npc.name, name);
      if (got) badges.set(got, `${npc.name} on ${name}`);
      if (npc.name === "Brock" && got) brock = { map: name, at: { x: npc.x, y: npc.y }, team: gym.team };
    }
  }
  ok(badges.size >= 16 && ![...badges.keys()].some((k) => k.startsWith("MISMATCH")), `every Gym Leader in the maps pays the badge the game gives him (${badges.size} badges)`);
  ok(!!brock && gymBadgeFor(brock.map, brock.at, brock.team) === "Boulder", "Brock pays the Boulder Badge");
  if (brock) {
    ok(gymBadgeFor(brock.map, brock.at, [{ species: "magikarp", level: 1 }]) === "", "not for a team that isn't his");
    ok(gymBadgeFor(brock.map, { x: brock.at.x + 1, y: brock.at.y }, brock.team) === "", "nor from a tile he isn't on");
    ok(gymBadgeFor("Route 1", brock.at, brock.team) === "", "nor on another map");
  }
}

// A legendary's gate: the Elite Four of the region its map is in
{
  ok(legendGate("Seafoam Island F4", "articuno", [], undefined, undefined, "Feather of Articuno").length === 1, "Articuno before the Kanto Elite Four is reported");
  ok(legendGate("Seafoam Island F4", "articuno", ["beatJohtoE4"], undefined, undefined, "Feather of Articuno").length === 1, "another region's title doesn't open it");
  ok(legendGate("Seafoam Island F4", "articuno", ["beatKantoE4"], undefined, undefined, "Feather of Articuno").length === 0, "the Kanto title does");
  // The uber legendaries answer to a crafted key in the bag, not to the Elite Four (the original's rule).
  ok(legendGate("Mewtwo's Lair", "mewtwo", ["beatKantoE4"], {}).length === 1 && legendGate("Mewtwo's Lair", "mewtwo", [], { "Legendary Map (untradeable)": 1 }).length === 0, "Mewtwo answers to the Legendary Map, whatever the titles");
  ok(legendGate("Dragonspiral Tower 1F", "zekrom", [], { "White Sphere (untradeable)": 1 }).length === 1 && legendGate("Dragonspiral Tower 1F", "zekrom", [], { "Black Sphere (untradeable)": 1 }).length === 0, "Zekrom wants the Black Sphere, not the White one");
  ok(pillarGate("Tin Tower Roof", 399).length === 1 && pillarGate("Tin Tower Roof", 400).length === 0 && pillarGate("Mewtwo's Lair", 399).length === 1 && pillarGate("Mewtwo's Lair", 400).length === 0 && pillarGate("Spear Pillar (Time)", 399).length === 1 && pillarGate("Spear Pillar (Time)", 400).length === 0 && pillarGate("Cave of Origin", 0).length === 0 && pillarGate("Route 1", 0).length === 0, "the generation maps want 400 caught entries (the Cave of Origin has its own door)");
  ok(pillarGate("Haunted Mansion 2F", 399).length === 1 && pillarGate("Haunted Mansion 2F", 400).length === 0 && pillarGate("Mythical Beach", 399).length === 1 && pillarGate("Mythical Beach", 400).length === 0 && pillarGate("Easter Paradise", 399).length === 1 && pillarGate("Easter Paradise", 400).length === 0, "and so do the original's other walled maps: 400 for every one");
  ok(legendGate("Mt Silver Cave", "moltres", ["beatKantoE4"]).length === 1 && legendGate("Mt Ember", "moltres", ["beatKantoE4"]).length === 0, "Moltres answers to the region of the map it is met on");
  ok(legendGate("Summer Island 1", "volcanion", []).length === 0, "a seasonal legendary has no gate");
  ok(legendGate("Water Temple", "manaphy", []).length === 0 && legendGate("Altering Cave", "diancie", []).length === 0, "nor do Manaphy and the Altering Cave's");
  ok(legendGate("Route 1", "pidgey", []).length === 0, "nor does a Pidgey");
  const r = ROAMING_LEGENDARIES[0], here = dailyRoamMap(r.species, utcDayNumber())!;
  ok(legendGate(here, r.species, []).length === 1, `a roaming ${r.species} is gated on ${here}`);
  const party: any[] = [];
  ok(checkBattleStart({ party, map: "Mewtwo's Lair", foe: [{ species: "mewtwo", level: 50 }] }, [], undefined, false, [], undefined, undefined, { bag: {}, caught: 600 }).some((p) => /Legendary Map/.test(p)), "the gate is part of the battle check");
  ok(checkBattleStart({ party, map: "Mewtwo's Lair", foe: [{ species: "mewtwo", level: 50 }] }, [], undefined, false, [], undefined, undefined, { bag: { "Legendary Map (untradeable)": 1 }, caught: 600 }).length === 0, "and passes with the key");
  ok(Object.keys(CHAMPION_ARENA_FLAG).every((m) => m in index), "every Champion's arena is a real map");
}

// Swarms: a species of the swarm on this map is the room's to vouch for
{
  const t0 = 1_000_000, end = t0 + 3_600_000;
  noteSwarm("Route 11", end, { common: ["Zigzagoon"], rare: ["absol"], extremelyRare: ["larvesta"] } as any, t0);
  ok(swarmRarity("Route 11", "zigzagoon", t0) === "Common" && swarmRarity("Route 11", "absol", t0) === "Rare" && swarmRarity("Route 11", "LARVESTA", t0) === "ExtremelyRare", "a swarm species has its tier");
  ok(swarmRarity("Route 11", "mewtwo", t0) === undefined && swarmRarity("Route 12", "absol", t0) === undefined, "nothing else does, and not on another map");
  noteSwarm("Route 11", 0, undefined, t0 + 1000);
  ok(swarmRarity("Route 11", "absol", t0 + 1000 + SWARM_GRACE_MS) === "Rare", "it still counts for a moment after the swarm ends");
  ok(swarmRarity("Route 11", "absol", t0 + 1001 + SWARM_GRACE_MS) === undefined, "and then it doesn't");
  const party: any[] = [];
  ok(checkBattleStart({ party, map: "Route 1", foe: [{ species: "absol", level: 20 }] }, [], undefined, true).length === 0, "a swarm wild the room vouches for passes");
  ok(checkBattleStart({ party, map: "Route 1", foe: [{ species: "absol", level: 20 }] }, []).length === 1, "without that it is reported");
  ok(checkBattleStart({ party, map: "Route 1", trainer: true, npcAt: { x: -1, y: -1 }, foe: [{ species: "absol", level: 20 }] }, [], undefined, true).length === 1, "and it never vouches for a trainer");
}

// The player has to be where the battle is said to happen
{
  const r1 = mapNamed("Route 1")!, lab = mapNamed("Professor Oak's Lab")!;
  const party: any[] = [];
  ok(!!r1 && !!lab && r1.number !== lab.number, "Route 1 and Oak's lab are known maps");
  ok(checkWhere({ party, map: "Route 1" }, { map: r1.number, x: 3, y: 3 }).length === 0, "where: a wild on the map you're on");
  ok(checkWhere({ party, map: "Route 1" }, { map: lab.number, x: 3, y: 3 }).length === 1, "where: a wild on another map is reported");
  ok(checkWhere({ party, map: "Route 1" }, undefined).length === 0, "where: nothing to say when the position isn't known");
  ok(checkWhere({ party, map: "Route 1", exhibition: true }, { map: lab.number, x: 3, y: 3 }).length === 0, "where: the tower isn't a place on the map");
  const npcAt = { x: 10, y: 10 };
  ok(checkWhere({ party, map: "Route 1", trainer: true, npcAt }, { map: r1.number, x: 10, y: 10 + TRAINER_REACH }).length === 0, "where: a trainer at the edge of reach");
  ok(checkWhere({ party, map: "Route 1", trainer: true, npcAt }, { map: r1.number, x: 10, y: 11 + TRAINER_REACH }).length === 1, "where: a trainer one tile past it is reported");
  ok(checkBattleStart({ party, map: "Route 1", foe: [{ species: "pidgey", level: 3 }] }, [], { map: lab.number, x: 1, y: 1 }).some((p) => /player is on/.test(p)), "where: part of the battle check");
}

// Every trainer NPC in the game passes with the team it really brings, and fails with a fake one
{
  let trainers = 0, honest = 0, fake = 0, moved = 0;
  for (const name of Object.keys(index)) {
    let m: any;
    try { m = JSON.parse(fs.readFileSync(path.join(dir, `map${index[name]}.json`), "utf8")); } catch { continue; }
    if (m.name !== name) continue;
    for (const npc of m.npcs ?? []) {
      if (!npc.isTrainer && !npc.isGymLeader) continue;
      trainers++;
      const at = { x: npc.x, y: npc.y };
      for (const t of trainerTeams(m, npc)) if (checkTrainer(name, at, npc.name, t).length === 0) honest++; else honest -= 1e6;
      if (checkTrainer(name, at, npc.name, [{ species: "magikarp", level: 1 }]).length) fake++;
      if (checkTrainer(name, { x: -1, y: -1 }, npc.name, trainerTeams(m, npc)[0] ?? []).length) moved++;
    }
  }
  ok(trainers > 800, `found the game's trainers (${trainers})`);
  ok(honest > 0, "every team a trainer can bring passes");
  ok(fake === trainers, "a Lv1 Magikarp is refused for every trainer");
  ok(moved === trainers, "a trainer who isn't standing there is refused");
}

// The check agrees with the client's own builders
{
  const n = index["Route 3"];
  const m = JSON.parse(fs.readFileSync(path.join(dir, `map${n}.json`), "utf8"));
  const npc = (m.npcs ?? []).find((x: any) => x.isTrainer && !x.isGymLeader);
  if (npc) ok(checkTrainer("Route 3", npc, npc.name, buildTrainerTeam(m.number, npc, undefined, m.region)).length === 0, "a route trainer's client-built team passes");
  ok(getGym("Brock").team.length > 0, "gym teams are readable from shared");
  // getGym's generic fallback must not be claimable on an ordinary trainer
  if (npc && !(npc.name in GYMS)) ok(checkTrainer("Route 3", npc, npc.name, getGym("nobody").team).length === 1, "a route trainer can't claim the generic fallback team");
  // A scaled event boss keeps his species at any level, and nothing else passes
  const frosty = JSON.parse(fs.readFileSync(path.join(dir, `map${index["Santas Frozen Workshop"]}.json`), "utf8")).npcs.find((x: any) => x.name === "Frosty");
  const six = ["glalie", "froslass", "weavile", "abomasnow", "avalugg", "mamoswine"];
  ok(checkTrainer("Santas Frozen Workshop", frosty, "Frosty", six.map((species) => ({ species, level: 80 }))).length === 0, "Frosty passes with his level 80 team");
  ok(checkTrainer("Santas Frozen Workshop", frosty, "Frosty", six.map((species) => ({ species, level: 99 }))).length === 1, "a level 99 Frosty is reported");
  ok(checkTrainer("Santas Frozen Workshop", frosty, "Frosty", [{ species: "magikarp", level: 1 }]).length === 1, "a fake Frosty is reported");
}

// Wild battles
ok(checkWild("Route 1", [{ species: "pidgey", level: 3 }]).length === 0 || checkWild("Route 1", [{ species: "rattata", level: 3 }]).length === 0, "a Route 1 local passes");
ok(checkWild("Route 1", [{ species: "mewtwo", level: 70 }]).length === 1, "Mewtwo on Route 1 is reported");
ok(checkWild("Route 1", [{ species: "pidgey", level: 3 }, { species: "pidgey", level: 3 }]).length === 1, "a wild battle has one foe");

// The party has to be the saved one
{
  const saved = [{ species: "pikachu", level: 5 }];
  ok(checkParty(saved, saved, false).length === 0, "the saved party passes");
  ok(checkParty([{ species: "mewtwo", level: 100 }], saved, false).length === 1, "a forged party is reported");
  ok(checkParty([{ species: "pikachu", level: 100 }], saved, false).length === 1, "a forged level is reported");
  ok(checkParty([{ species: "pikachu", level: 100 }], saved, true).length === 0, "a tower team may wear Lv100");
  ok(checkParty([{ species: "mewtwo", level: 100 }], saved, true).length === 1, "but it can't change species");
}

// Gym order: the previous gym's badge, read off the stored save
{
  const gated: { map: string; npc: any }[] = [];
  const odd: string[] = [];
  for (const name of Object.keys(index)) {
    const m = mapNamed(name) as any;
    for (const npc of m?.npcs ?? []) {
      if (!npc.name || !(npc.name in GYM_PREREQ)) continue;
      const at = { x: npc.x, y: npc.y };
      const need = GYM_PREREQ[npc.name];
      const asked = gymGate(name, at, []).length === 1;
      if (asked) {
        gated.push({ map: name, npc });
        if (gymGate(name, at, [need]).length !== 0) odd.push(`${npc.name} on ${name} still shut with ${need}`);
        if (!npc.isGymLeader || isMapBoss(name) || STORY_BOSSES[name]?.npcName === npc.name) odd.push(`${npc.name} on ${name} is gated but is no gym leader there`);
      } else if (npc.isGymLeader && !isMapBoss(name) && STORY_BOSSES[name]?.npcName !== npc.name) odd.push(`${npc.name} on ${name} is a leader but not gated`);
    }
  }
  console.log(`  gym order asked of ${gated.length} leaders: ${gated.map((g) => `${g.npc.name}@${g.map}`).join(", ")}`);
  ok(gated.length >= 30, `the gate finds the leaders on the maps (${gated.length})`);
  ok(odd.length === 0, `and only them: ${odd.join("; ")}`);
  const misty = gated.find((g) => g.npc.name === "Misty");
  ok(!!misty, "Misty is one of them");
  if (misty) {
    const at = { x: misty.npc.x, y: misty.npc.y };
    const party = [{ species: "pikachu", level: 5 }];
    const claim = { party, trainer: true, trainerName: "Misty", map: misty.map, npcAt: at, foe: getGym("Misty", misty.map).team };
    ok(gymGate(misty.map, at, ["Cascade", "Thunder"]).length === 1, "later badges don't stand in for Boulder");
    ok(checkBattleStart(claim, party, undefined, false, [], []).some((p) => /Boulder Badge/.test(p)), "the order is part of the battle check");
    ok(checkBattleStart(claim, party, undefined, false, [], ["Boulder"]).length === 0, "and passes with the badge");
    ok(checkBattleStart(claim, party).length === 0, "a caller with no badges to show isn't asked");
  }
  const brock = Object.keys(index).map((name) => ({ name, npc: ((mapNamed(name) as any)?.npcs ?? []).find((n: any) => n.isGymLeader && n.name === "Brock") })).find((b) => b.npc);
  ok(!!brock && gymGate(brock.name, { x: brock.npc.x, y: brock.npc.y }, []).length === 0, "Brock, a region's first, asks for nothing");
  for (const arena of Object.keys(index).filter((n) => isMapBoss(n))) {
    const m = mapNamed(arena) as any;
    for (const npc of m?.npcs ?? []) if (gymGate(arena, { x: npc.x, y: npc.y }, []).length) ok(false, `${npc.name} in ${arena} is gated`);
  }
}

// Surf: a wild that this map only has in its water needs a player who can surf
{
  const enc: Record<string, Record<string, { species: string }[]>> = JSON.parse(fs.readFileSync(path.join(dir, "../data/encounters.json"), "utf8"));
  const has = (slots: { species: string }[] | undefined, sp: string) => !!slots?.some((s) => s.species === sp);
  let found: { map: string; sp: string; land?: string } | null = null, maps = 0, kinds = 0;
  for (const [map, t] of Object.entries(enc)) {
    if (map === "*" || !(map in index)) continue;
    const only = (t.surf ?? []).map((s) => s.species).filter((sp) => surfOnly(map, sp));
    if (only.length) { maps++; kinds += new Set(only).size; }
    for (const sp of only) if (has(t.grass, sp) || has(t.fish, sp)) ok(false, `${sp} on ${map} is called surf-only but is in the grass or on a rod`);
    if (!found && only.length) found = { map, sp: only[0], land: (t.grass ?? [])[0]?.species };
  }
  console.log(`  surf-only wilds: ${kinds} on ${maps} maps (e.g. ${found?.sp} on ${found?.map})`);
  ok(!!found, "some map has a wild only a surfer meets");
  if (found) {
    const party = [{ species: "pikachu", level: 5 }];
    const claim = { party, map: found.map, foe: [{ species: found.sp, level: 20 }] };
    ok(surfGate(found.map, found.sp, false).length === 1 && surfGate(found.map, found.sp, true).length === 0, "it is reported without Surf and not with it");
    ok(checkBattleStart(claim, party, undefined, false, [], [], false).some((p) => /without Surf/.test(p)), "Surf is part of the battle check");
    ok(checkBattleStart(claim, party, undefined, false, [], [], true).length === 0, "and passes for a surfer");
    ok(checkBattleStart(claim, party, undefined, true, [], [], false).length === 0, "a swarm the room vouches for isn't asked");
    ok(checkBattleStart(claim, party).length === 0, "nor is a caller who doesn't say");
    if (found.land && !has(enc[found.map].surf, found.land)) ok(surfGate(found.map, found.land, false).length === 0, "a wild from the same map's grass needs no Surf");
  }
  // No default water (2026-12-27): the list's "Wild Pokemon Spawns" lines are Dragonspiral Tower 1F's
  // own water, not every map's. Route 1 lists grass only, so its pond holds nothing.
  ok(!("*" in enc), "the encounter tables have no default-water entry");
  ok(checkWild("Route 1", [{ species: "gyarados", level: 30 }]).length === 1 && checkWild("Route 1", [{ species: "pidgey", level: 3 }]).length === 0, "Route 1: Pidgey is listed, a Gyarados from another map's water is not");
  ok(checkWild("Dragonspiral Tower 1F", [{ species: "gyarados", level: 30 }]).length === 0, "Dragonspiral Tower 1F keeps its own water list");
  ok(!surfOnly("Altering Cave", "magikarp") && !surfOnly(undefined, "magikarp"), "the Altering Cave and an unknown map are not asked");
  ok(hasFieldMove({ canSurf: true }, "Surf") && hasFieldMove({ badges: ["Soul"] }, "Surf") && !hasFieldMove({ badges: ["Cascade"] }, "Surf") && hasFieldMove({ bag: { "HM03 - Surf": 1 } }, "Surf"), "Surf: the switch, Koga's Soul Badge or the HM");
  ok(!hasFieldMove({ badges: ["Soul"] }, "Waterfall") && hasFieldMove({ bag: { "HM - Waterfall": 1 } }, "Waterfall"), "Waterfall: no badge brings it, the Casino's HM does");
  ok(!hasFieldMove({ badges: ["Boulder"], bag: { "HM01 - Cut": 1, "HM03 - Surf": 0 } }, "Surf") && !hasFieldMove(null, "Surf"), "and nothing else");
  ok(hasFieldMove({ bag: { "HM01 - Cut": 1 } }, "Cut") && hasFieldMove({ bag: { "HM - Dive": 1 } }, "Dive") && !hasFieldMove({ badges: ["Volcano"] }, "Dive") && hasFieldMove({ canDive: true }, "Dive"), "Cut and Dive by their HMs; no badge brings Dive, a switch already on stays");
}

// Story flags: Giovanni and Frosty leave one, and Heatran waits on a quest's
{
  const at = (map: string, who: string) => { const n = ((mapNamed(map) as any)?.npcs ?? []).find((x: any) => x.name === who); return n ? { x: n.x, y: n.y } : undefined; };
  const silph = STORY_BOSSES["Silph Co F1"], hideout = STORY_BOSSES["Rocket Hideout BF4"];
  ok(storyFlagFor("Silph Co F1", at("Silph Co F1", "Giovanni"), silph.team) === "beatGiovanni", "Giovanni at Silph Co. leaves beatGiovanni");
  ok(storyFlagFor("Rocket Hideout BF4", at("Rocket Hideout BF4", "Giovanni"), hideout.team) === "", "in the Rocket Hideout he leaves only the Silph Scope");
  const gym = getGym("Giovanni", "Viridian City Gym").team;
  ok(storyFlagFor("Viridian City Gym", at("Viridian City Gym", "Giovanni"), gym) === "beatGiovanni", "in his gym, with his gym's team, he leaves it too");
  ok(storyFlagFor("Viridian City Gym", at("Viridian City Gym", "Giovanni"), [{ species: "magikarp", level: 1 }]) === "", "but not with another team");
  ok(storyFlagFor("Santas Frozen Workshop", at("Santas Frozen Workshop", "Frosty"), []) === "beatFrosty", "Frosty leaves beatFrosty");
  ok(storyFlagFor("Viridian City Gym", { x: -1, y: -1 }, gym) === "" && storyFlagFor(undefined, undefined, gym) === "", "nobody there, no flag");
  const chamber = "Stark Mountain Chamber";
  const title = E4_FLAG_BY_REGION[(mapNamed(chamber) as any).region];
  ok(legendGate(chamber, "heatran", [title]).length === 0 && legendGate(chamber, "heatran", []).some((p) => /Elite Four/.test(p)), "Heatran needs the title and no quest");
}

// A trainer with a written-out team: Camper Liam in the Pewter Gym
{
  const gym = mapNamed("Pewter City Gym") as any;
  const liam = (gym?.npcs ?? []).find((n: any) => n.name === "Camper Liam");
  ok(!!liam && gym.number === 161, "Camper Liam stands in the Pewter Gym (map 161)");
  if (liam) {
    const want = [{ species: "geodude", level: 10 }, { species: "sandshrew", level: 11 }];
    ok(JSON.stringify(buildTrainerTeam(gym.number, liam, undefined, gym.region)) === JSON.stringify(want), "he brings Geodude Lv10 and Sandshrew Lv11");
    ok(checkTrainer("Pewter City Gym", { x: liam.x, y: liam.y }, liam.name, want).length === 0, "which the battle check accepts");
    ok(checkTrainer("Pewter City Gym", { x: liam.x, y: liam.y }, liam.name, [{ species: "rattata", level: 9 }, { species: "pidgey", level: 10 }]).length === 1, "and his old generated team is no longer his");
  }
}

// A tower claim's foe is the server's own, so only the party is checked
{
  const party = [{ species: "pikachu", level: 100 }];
  ok(checkBattleStart({ party, exhibition: true, foe: [] }, [{ species: "pikachu", level: 5 }]).length === 0, "tower: foe not checked");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
