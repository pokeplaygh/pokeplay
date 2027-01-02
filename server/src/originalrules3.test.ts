// The original's rules restored on 2026-12-08 (gap audit, user's picks) — run with: npx tsx src/originalrules3.test.ts
//   events: EXP x1.5, +25% stats (not HP) for the event's types in wild battles, Easter Eggs at 1/35 with 8 badges;
//   boxes: bad-luck prize every 30/20/10, 1% TM Bundle and Mega Stone jackpots, a bundle is its whole list;
//   Genesect needs the Paleozoic Tracker, whose nine recipes are the original's; the held flags.
import { BOX_PITY, LEGENDARY_SPAWNS, SEASON_BOOSTED_TYPES, TM_BUNDLE_MOVES, TM_BUNDLES, EASTER_EGG_RATE } from "@pn/shared";
import { expMult, type BattleOutcome } from "./battlegrants.js";
import { rollWildLoot } from "./wilddrops.js";
import { ServerBattle } from "./server-battle.js";
import { bundleTms, openBox, tradableMegaStones, type OpenDone } from "./boxes.js";
import { itemDef } from "./gamedata.js";
import { readJson } from "./battlecheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const done = (r: ReturnType<typeof openBox>): OpenDone => { if ("error" in r) throw new Error(r.error); return r; };
const dice = (...v: number[]) => { let i = 0; return () => (i < v.length ? v[i++] : 0.5); };
const lead = { species: "pikachu", name: "Pikachu", level: 10, hp: 20, maxHp: 20, uid: "lead" };
const save = (bag: Record<string, number>, opened?: Record<string, number>) => ({ bag, party: [lead], storage: [], ...(opened ? { boxesOpened: opened } : {}) });

// --- event EXP
{
  const o = { result: "win", partyState: [] } as unknown as BattleOutcome;
  const party = [{ species: "pikachu", level: 10, hp: 20 }] as any;
  ok(expMult(party, o) === 1 && expMult(party, { ...o, event: true }) === 1.5, "a running event gives x1.5 EXP");
  ok(expMult(party, { ...o, event: true, gm: true }) === 2.25, "and stacks with Gold Membership");
}

// --- Easter Eggs: 1/35 from any wild, 8 badges, Easter only, nothing moves the rate
{
  const base = { species: "pidgey", rarity: "Common", legendary: false, leadAlive: true, dropBlessing: false, goldRush: false, swarm: false, map: "Route 1" };
  const egg = (o: object) => rollWildLoot({ ...base, ...o } as any).event.some((e) => e.item === "Easter Egg");
  ok(egg({ season: "easter", badges: 8, rnd: () => EASTER_EGG_RATE - 1e-9 }), "Easter, 8 badges, a roll under 1/35: an Easter Egg");
  ok(!egg({ season: "easter", badges: 8, rnd: () => EASTER_EGG_RATE + 1e-9 }), "a roll just over 1/35: none");
  ok(!egg({ season: "easter", badges: 7, rnd: () => 0 }), "7 badges: none");
  ok(!egg({ season: "summer", badges: 8, rnd: () => 0 }), "not Easter: none");
  ok(!egg({ season: "easter", badges: 8, dropBlessing: true, rnd: () => EASTER_EGG_RATE + 1e-9 }), "the Drop Rate Blessing doesn't move the 1/35");
  let n = 0; for (let i = 0; i < 35000; i++) if (egg({ season: "easter", badges: 8 })) n++;
  ok(n > 850 && n < 1150, `35,000 Easter wilds give about 1,000 eggs (${n})`);
}

// --- the event's types: +25% to every stat but HP, for the PLAYER's Pokémon, wild battles only, added to other boosts
{
  const im = (species: string, level: number) => ({ species, name: species, level, hp: 9999, maxHp: 9999, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] });
  // The wild Pokémon's genes are rolled with Math.random: the same seed each time, so battles compare.
  const stats = (opts: object, species = "squirtle", map = "Route 1") => {
    const real = Math.random; let seed = 7;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    try {
      const b: any = new ServerBattle([im(species, 50)] as any, 0, [im("magikarp", 50)] as any, { map, ...opts });
      return { me: { ...b.side(0).pokemon[0].storedStats, hp: b.side(0).pokemon[0].maxhp }, foe: { ...b.side(1).pokemon[0].storedStats } };
    } finally { Math.random = real; }
  };
  const plain = stats({}), summer = stats({ seasonTypes: SEASON_BOOSTED_TYPES.summer });
  ok(["atk", "def", "spa", "spd", "spe"].every((k) => summer.me[k] === plain.me[k] + Math.floor(plain.me[k] * 0.25)), "Summer: a Water-type gets +25% atk/def/spa/spd/spe");
  ok(summer.me.hp === plain.me.hp, "but not HP");
  ok(JSON.stringify(summer.foe) === JSON.stringify(plain.foe), "the wild Pokémon is not boosted, even a Water-type one");
  ok(JSON.stringify(stats({ seasonTypes: SEASON_BOOSTED_TYPES.easter }).me) === JSON.stringify(plain.me), "Easter: a Water-type gets nothing");
  ok(JSON.stringify(stats({ seasonTypes: SEASON_BOOSTED_TYPES.summer, trainer: true, trainerName: "Youngster" }).me) === JSON.stringify(plain.me), "no boost against a trainer");
  const charm = stats({}, "charmander"), charmSummer = stats({ seasonTypes: SEASON_BOOSTED_TYPES.summer }, "charmander");
  ok(charmSummer.me.atk > charm.me.atk, "Summer boosts Fire too");
}

// --- boxes: the Nth box is a rare prize
{
  // Mystery Box: a common roll on box 29, a rare-tier item on box 30, the counter in the patch
  let r = done(openBox(save({ "Mystery Box": 1 }, { "Mystery Box": 28 }), "Mystery Box", { rnd: dice(0.9) }));
  ok(!r.pity && (r.patch.boxesOpened as any)["Mystery Box"] === 29, "the 29th Mystery Box is an ordinary one, and is counted");
  r = done(openBox(save({ "Mystery Box": 1 }, { "Mystery Box": 29 }), "Mystery Box", { rnd: dice(0.9) }));
  ok(r.pity === true && (r.patch.boxesOpened as any)["Mystery Box"] === 30, "the 30th is the rare prize, even on a common roll");
  ok(["7 Day GM Ticket", "30 Day GM Ticket", "TM Box", "Evolutional Stone Box", "World Blessing", "IV Reset", "EV Reset", "Effort Brace", "Ability Capsule", "Item Bomb", "Pokemon Box", "Ice Pokemon Box"].includes(r.items[0].item), `…a rare-tier item (${r.items[0].item})`);
  r = done(openBox(save({ "Mystery Box": 1 }, { "Mystery Box": 59 }), "Mystery Box", { rnd: dice(0.9) }));
  ok(r.pity === true, "and the 60th again");
  // TM Box: every 20th is a TM Bundle; 1% jackpot otherwise
  r = done(openBox(save({ "TM Box": 1 }, { "TM Box": 19 }), "TM Box", { rnd: dice(0.9) }));
  ok(r.pity === true && TM_BUNDLES.includes(r.items[0].item), `the 20th TM Box is a TM Bundle (${r.items[0].item})`);
  r = done(openBox(save({ "TM Box": 1 }), "TM Box", { rnd: dice(0.005) }));
  ok(r.jackpot === true && TM_BUNDLES.includes(r.items[0].item), "a TM Box roll under 1% is the TM Bundle jackpot");
  r = done(openBox(save({ "TM Box": 1 }), "TM Box", { rnd: dice(0.02) }));
  ok(!r.jackpot && /^TM\d* - /.test(r.items[0].item), `just over 1%: one TM (${r.items[0].item})`);
  // Evolution Stone Box: every 10th a tradable Mega Stone; 1% jackpot otherwise
  r = done(openBox(save({ "Evolutional Stone Box": 1 }, { "Evolutional Stone Box": 9 }), "Evolutional Stone Box", { rnd: dice(0.9) }));
  ok(r.pity === true && itemDef(r.items[0].item)?.type === "MegaStone" && itemDef(r.items[0].item)?.tradable === true, `the 10th Stone Box is a tradable Mega Stone (${r.items[0].item})`);
  r = done(openBox(save({ "Evolutional Stone Box": 1 }), "Evolutional Stone Box", { rnd: dice(0.005) }));
  ok(r.jackpot === true && itemDef(r.items[0].item)?.type === "MegaStone", "a Stone Box roll under 1% is the Mega Stone jackpot");
  ok(tradableMegaStones().length > 40 && !tradableMegaStones().some((n) => n.includes("untradeable")), `the jackpot pool is the tradable Mega Stones, E4 prizes left out (${tradableMegaStones().length})`);
  // Boxes without a counter don't grow one
  r = done(openBox(save({ "Bike Voucher": 1 }), "Bike Voucher"));
  ok(!("boxesOpened" in r.patch), "other boxes aren't counted");
  ok(Object.keys(BOX_PITY).every((n) => !!itemDef(n)), "every counted box is a real item");
}

// --- a TM Bundle is its whole list
for (const [cat, moves] of Object.entries(TM_BUNDLE_MOVES) as [("Physical" | "Special" | "Status"), string[]][]) {
  ok(bundleTms(cat).length === moves.length, `the ${cat} bundle finds a TM for every move on its list (${bundleTms(cat).length}/${moves.length})`);
  const r = done(openBox(save({ [`TM Bundle - ${cat}`]: 1 }), `TM Bundle - ${cat}`));
  ok(r.items.length === moves.length && r.items.every((i) => i.qty === 1), `opening it gives all ${moves.length} TMs`);
}

// --- Genesect and the Paleozoic Tracker; the held flags
{
  const g = LEGENDARY_SPAWNS.find((s) => s.species === "genesect");
  ok(g?.needItem === "Paleozoic Tracker" && !g.needE4, "Genesect needs the Paleozoic Tracker, not the Elite Four");
  const recipes = readJson<{ craftedItem: string; requiredIngredients: { itemName: string; quantity: number }[] }[]>("data/recipes.json", []);
  const tracker = recipes.filter((r) => r.craftedItem === "Paleozoic Tracker (untradeable)");
  ok(tracker.length === 9, `nine Tracker recipes, one per Mega Stone (${tracker.length})`);
  ok(tracker.every((r) => r.requiredIngredients.every((i) => !!itemDef(i.itemName))), "every ingredient is a real item");
  for (const n of ["King's Rock", "Razor Claw", "Razor Fang", "Metal Coat", "Deep Sea Scale", "Deep Sea Tooth"]) ok(itemDef(n)?.held === true, `${n} can be held`);
  ok(itemDef("Soul Shard")?.held === false, "the Soul Shard can't");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
