// The Fishing Contest: its pools, what bites at the lake, the standings and the prizes.
// Run with: npx tsx src/fishcontest.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-fishc-"));
process.env.PP_DATA_DIR = dir;
const { FISH_CONTEST_POOLS, FISH_CONTEST_LEGENDS, FISH_CONTEST_MAP, FISH_CONTEST_LEVELS, FISH_CONTEST_ARRIVE, FISH_CONTEST_NPC, FISH_CONTEST_RETURN_NPC, contestSlots, contestRarity, contestBetter, contestOdds } = await import("@pn/shared");
const fc = await import("./fishcontest.js");
const { rollWild, methodFitsTile } = await import("./encounter.js");
const { checkWild, fishRarity } = await import("./battlecheck.js");
const { dexSpecies } = await import("./gamedata.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const entry = (name: string, species: string, o: Partial<{ shiny: boolean; at: number }> = {}) =>
  ({ name, species, label: species, rarity: contestRarity(species)!, shiny: !!o.shiny, odds: contestOdds(contestRarity(species)!, !!o.shiny), at: o.at ?? 1 });

// --- the pools ---
const all = FISH_CONTEST_POOLS.flatMap((_p, i) => contestSlots(i).map((s) => s.species));
ok(FISH_CONTEST_POOLS.length === 3, "three pools");
ok(new Set(all).size === all.length && all.length === 194, `every fishable Pokémon is in exactly one pool (${all.length})`);
ok(all.every((s) => !!dexSpecies(s)), "every pool species exists in the game");
ok(FISH_CONTEST_POOLS.every((p) => (["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"] as const).every((t) => p.fish[t].length >= 5)), "every pool has every rarity");
ok(JSON.stringify(FISH_CONTEST_LEGENDS) === JSON.stringify(["suicune", "manaphy"]), "the legendaries are Suicune and Manaphy only (the owner's rule)");
ok(!all.includes("suicune") && !all.includes("manaphy") && contestRarity("kyogre") === undefined, "no legendary is in a pool, and Kyogre is not in the contest");
ok(contestRarity("suicune") === "Legendary" && contestRarity("magikarp") === "Common" && contestRarity("pidgey") === undefined, "contestRarity");

// --- between contests: nothing bites ---
fc._resetContest();
const ctx = (over: any = {}) => ({ map: FISH_CONTEST_MAP, method: "fish", flags: [], bag: {}, caught: 0, leadItem: null, partyLevels: [50], encMult: 1, x2Legend: false, lle: {}, swarm: null, rod: "Super Rod", season: null, badges: 8, ...over });
ok(!fc.contestOn() && rollWild(ctx() as any) === null, "no contest: nothing bites at the lake");

// --- a contest ---
const t0 = Date.now();
const s1 = fc.startContest(60, undefined, t0) as any;
ok(s1.ok && s1.pool === 0 && s1.legend === "suicune" && s1.until === t0 + 3_600_000, "the first contest: pool 1, Suicune, one hour");
ok("error" in fc.startContest(60), "a second contest can't start while one runs");
const pool0 = new Set(contestSlots(0).map((s) => s.species));
let inPool = 0, levels = true, legends = 0;
for (let i = 0; i < 400; i++) {
  const r = rollWild(ctx() as any);
  if (!r) continue;
  if (r.legendary) legends++; else if (pool0.has(r.species)) inPool++;
  if (!r.legendary && !(r.level >= FISH_CONTEST_LEVELS[0] && r.level <= FISH_CONTEST_LEVELS[1] + 20)) levels = false;
}
ok(inPool + legends === 400, `every bite is from the running pool (${inPool} + ${legends} legendary of 400)`);
ok(levels, "bites are in the lake's level range (a rod may add its bonus)");
ok(rollWild(ctx({ method: "surf" }) as any) === null && rollWild(ctx({ method: "grass" }) as any) === null, "nothing on Surf or in the grass at the lake");
ok(rollWild(ctx({ rnd: () => 0 }) as any)?.species === "suicune", "the contest's legendary can bite");
ok(checkWild(FISH_CONTEST_MAP, [{ species: "suicune" } as any]).length === 0 && checkWild(FISH_CONTEST_MAP, [{ species: "magikarp" } as any]).length === 0, "pool species and the legendary pass the wild check");
ok(checkWild(FISH_CONTEST_MAP, [{ species: "mewtwo" } as any]).length === 1 && checkWild(FISH_CONTEST_MAP, [{ species: "kyogre" } as any]).length === 1, "anything else at the lake is refused");
ok(fishRarity(FISH_CONTEST_MAP, "feebas") === "ExtremelyRare", "the lake's rarities are the pools'");

// --- the standings: by ODDS, then whoever was first (one winner, always) ---
ok(contestOdds("ExtremelyRare", false) === 800 && contestOdds("Rare", true) === 30 * 1024 && contestOdds("Legendary", false) === 2500 && contestOdds("Common", true) === 1024, "the odds: rarity x 1024 for a Shiny");
ok(contestBetter(entry("a", "basculin", { shiny: true }), entry("b", "feebas")) > 0, "a Shiny Rare (1 in 30,720) beats an Extremely Rare (1 in 800)");
ok(contestBetter(entry("a", "suicune"), entry("b", "feebas")) > 0 && contestBetter(entry("a", "magikarp", { shiny: true }), entry("b", "feebas")) > 0, "a legendary beats an Extremely Rare, and so does a Shiny Common (1 in 1,024)");
ok(contestBetter(entry("a", "suicune"), entry("b", "magikarp", { shiny: true })) > 0 && contestBetter(entry("a", "goldeen", { shiny: true }), entry("b", "suicune")) > 0, "a legendary (1 in 2,500) beats a Shiny Common, a Shiny Uncommon (1 in 5,120) beats a legendary");
ok(contestBetter(entry("a", "feebas", { at: 5 }), entry("b", "dratini", { at: 9 })) > 0 && contestBetter(entry("b", "dratini", { at: 9 }), entry("a", "feebas", { at: 5 })) < 0, "the same odds: whoever caught theirs first wins");
ok(contestRarity("basculin") === "Rare" && contestRarity("dratini") === "ExtremelyRare", "(the species used above are what the test takes them for)");

let r = fc.recordCatch("W1", entry("Ann", "magikarp"), t0 + 1000)!;
ok(r.kept && r.place === 1, "a first catch is an entry");
r = fc.recordCatch("W2", entry("Bob", "feebas", { at: 2 }), t0 + 2000)!;
ok(r.kept && r.place === 1 && fc.entryOf("W1")!.place === 2, "a rarer catch takes the lead");
r = fc.recordCatch("W2", entry("Bob", "magikarp"), t0 + 3000)!;
ok(!r.kept && r.best.species === "feebas" && r.place === 1, "a worse catch never replaces a trainer's best");
fc.recordCatch("W3", entry("Cy", "suicune"), t0 + 4000);
fc.recordCatch("W4", entry("Di", "goldeen"), t0 + 5000);
ok(fc.standings().map((e) => e.name).join() === "Cy,Bob,Di,Ann", "the standings are by rarity");
const pub = fc.contestPublic(t0 + 6000);
ok(pub.until === s1.until && pub.entrants === 4 && pub.top[0].name === "Cy" && !("wallet" in pub.top[0]) && pub.legend === "suicune", "what clients are told has no wallets");

// --- it survives a restart ---
fc._reloadContest();
ok(fc.contestOn(t0 + 7000) && fc.contestUntil() === s1.until && fc.standings().map((e) => e.name).join() === "Cy,Bob,Di,Ann" && fc.contestLegend(t0 + 7000) === "suicune", "a restart keeps the contest, its end time and the standings");

// --- prizes and the end ---
const fc2 = fc;
ok(fc2.setPrizes(1, [{ item: "Rare Candy", qty: 1 }]) === null, "only the winner has a prize");
ok(JSON.stringify(fc2.setPrizes(0, [{ item: "Master Ball", qty: 3 }, { item: "", qty: 1 }, { item: "Rare Candy", qty: 0 }])) === JSON.stringify([{ item: "Master Ball", qty: 3 }]), "prizes are cleaned");
ok(fc2.recordCatch("W9", entry("Late", "suicune"), fc2.contestUntil() + 1) === null, "a catch after the hour does not count");
const end = fc2.endContest()!;
ok(end.top[0].wallet === "W3" && end.top[0].prizes[0].item === "Master Ball" && end.top[1].wallet === "W2" && end.top[1].prizes.length === 0, "the podium, with each place's prizes");
ok(fc2.endContest() === null && !fc2.contestOn() && fc2.contestPublic().last!.top[0].name === "Cy", "it ends once, and the last podium is remembered");
const s2 = fc2.startContest(30) as any;
ok(s2.ok && s2.pool === 1 && s2.legend === "manaphy" && fc2.standings().length === 0, "the next contest: the next pool, Manaphy, an empty board");
fc2.endContest();
const s3 = fc2.startContest(30, 2, Date.now(), "manaphy") as any;
ok(s3.ok && s3.pool === 2 && s3.legend === "manaphy", "an admin can pick the pool and the legendary");
fc2.endContest();
ok("error" in fc2.startContest(0) && "error" in fc2.startContest(5000), "a contest lasts 1 to 1440 minutes");

// --- once a day, at a random time ---
const daily = await import("./dailyrandom.js");
fc._resetContest(); daily._resetDaily();
const DAY = 86_400_000, HOUR = 3_600_000, d0 = Math.floor(1_000_000_000_000 / DAY) * DAY; // a UTC midnight
ok(!fc.contestDue(d0 + 2 * HOUR, () => 0.5) && fc.contestNextAt() > d0 + 2 * HOUR && fc.contestNextAt() <= d0 + 23 * HOUR, "the first check only picks a moment: later the same day, early enough to finish in it");
const at1 = fc.contestNextAt();
ok(!fc.contestDue(at1 - 1000) && fc.contestDue(at1, () => 0.25), "it is due at its moment, once");
const at2 = fc.contestNextAt();
ok(at2 === d0 + DAY + Math.floor(0.25 * 23 * HOUR) && !fc.contestDue(at1 + 5000), "then the next day's moment is picked at random (never a second one the same day)");
fc.setContestAuto(false);
ok(!fc.contestAuto() && !fc.contestDue(at2, () => 0.9) && fc.contestNextAt() >= d0 + 2 * DAY, "paused: that day's contest is skipped");
fc.setContestAuto(true);
const at3 = fc.contestNextAt();
fc.startContest(60, undefined, at3 - 60_000);
ok(!fc.contestDue(at3, () => 0.1), "none starts on top of a contest an admin started");
fc.endContest();
const at4 = fc.contestNextAt();
ok(!fc.contestDue(at4 + 4 * HOUR, () => 0.1) && fc.contestNextAt() > at4 + 4 * HOUR, "a moment missed by hours (server down) is skipped, not run late");
daily._resetDaily();
ok(!daily.dailyDue("goldrush", HOUR, d0 + 23.5 * HOUR, () => 0.5) && daily.dailyNextAt("goldrush") >= d0 + DAY && daily.dailyNextAt("goldrush") < d0 + 2 * DAY, "first check late in the day: tomorrow");
{
  let n = 0, t = d0, days = new Set<number>();
  daily._resetDaily();
  for (; t < d0 + 30 * DAY; t += 30_000 * 20) if (daily.dailyDue("x", HOUR, t)) { n++; days.add(Math.floor(t / DAY)); }
  ok(n >= 29 && n <= 30 && days.size === n, `one a day over 30 days, never two in a day (${n})`);
}
fc._resetContest(); daily._resetDaily();

// --- the map ---
const lake = JSON.parse(fs.readFileSync(path.join(process.cwd(), "../client/public/maps/map10002.json"), "utf8"));
const g: number[][] = lake.collision1;
ok(lake.name === FISH_CONTEST_MAP && lake.exits.length === 0 && lake.width === 64 && lake.height === 52, "Angler's Lake has no exits");
ok(g[FISH_CONTEST_ARRIVE[1]][FISH_CONTEST_ARRIVE[0]] === 0, "trainers arrive on open ground");
ok(lake.npcs.length === 1 && lake.npcs[0].customFunction === FISH_CONTEST_RETURN_NPC && !lake.npcs[0].isTrainer, "the Contest Judge is the only NPC there");
ok(g.flat().every((v) => v !== 3), "no tall grass to walk into");
ok([[19, 24], [35, 26], [43, 26]].every(([x, y]) => g[y][x] === 0 && methodFitsTile(FISH_CONTEST_MAP, x, y, "fish")), "all three piers can be walked and fished from");
// every walkable tile can be reached from the arrival point (nobody can get stuck), and none is on the edge
{
  const seen = new Set<string>(), q: [number, number][] = [[FISH_CONTEST_ARRIVE[0], FISH_CONTEST_ARRIVE[1]]];
  const walk = (v: number) => v === 0 || v === 4;
  while (q.length) { const [x, y] = q.pop()!; const k = `${x},${y}`; if (seen.has(k) || !walk(g[y]?.[x] ?? 1)) continue; seen.add(k); q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
  const judge = lake.npcs[0];
  ok(seen.has(`${judge.x},${judge.y}`) || seen.has(`${judge.x},${judge.y + 1}`), "the Contest Judge can be reached from the arrival point");
  ok([...seen].every((k) => { const [x, y] = k.split(",").map(Number); return x > 0 && y > 0 && x < 63 && y < 51; }), "no walkable tile touches the map's edge");
  // the island in the lake (2026-12-24): reached over the middle pier, and fished from
  ok(seen.has("35,20") && seen.has("36,23") && methodFitsTile(FISH_CONTEST_MAP, 32, 20, "fish"), "the island can be walked to and fished from");
  ok(seen.has("20,6") && seen.has("8,25") && seen.has("30,44"), "the north field, the west strip and the south field are open");
  // the pond in the north-west field: water, with ground to stand on at every side
  ok(g[8][9] === 2 && ["6,8", "13,8", "9,5", "9,11"].every((k) => seen.has(k)) && methodFitsTile(FISH_CONTEST_MAP, 13, 8, "fish"), "the pond can be walked round and fished from");
}
const idx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "../client/public/maps/index.json"), "utf8"));
ok(idx[FISH_CONTEST_MAP] === 10002, "the lake is in the map index");
let centers = 0, withMan = 0, bad = "";
const spots = new Map<string, Set<string>>(); // room size -> the tiles he stands on (the owner, 2026-12-27: one spot)
for (const [name, num] of Object.entries(idx) as [string, number][]) {
  if (!/pok[eé]mon ?cent|pok[eé] ?cent/i.test(name)) continue;
  const m = JSON.parse(fs.readFileSync(path.join(process.cwd(), `../client/public/maps/map${num}.json`), "utf8"));
  if (m.name !== name) continue;
  centers++;
  const man = m.npcs.filter((n: any) => n.customFunction === FISH_CONTEST_NPC);
  if (man.length !== 1) { bad += ` ${name}(${man.length})`; continue; }
  const { x, y } = man[0];
  const size = `${m.width}x${m.height}`;
  spots.set(size, (spots.get(size) ?? new Set()).add(`${x},${y}`));
  const clash = m.npcs.some((n: any) => n !== man[0] && Math.max(Math.abs(n.x - x), Math.abs(n.y - y)) <= 1) || m.exits.some((e: any) => Math.max(Math.abs(e.x - x), Math.abs(e.y - y)) <= 1);
  if (m.collision1[y][x] !== 0 || clash) bad += ` ${name}(spot)`; else withMan++;
}
ok(centers === 77 && withMan === 77 && !bad, `the Fisherman stands in every Pokémon Center (${withMan}/${centers}${bad})`);
ok([...spots.values()].every((s) => s.size === 1), `and on the same tile in every Pokémon Center of the same room (${[...spots].map(([k, s]) => `${k}: ${[...s].join(" ")}`).join("; ")})`);

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
