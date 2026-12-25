// The server-owned caught list (dex.ts), and the key ingredients' sources. Run with: npx tsx src/dex.test.ts
import { caughtWithOwned, guardCaught, knownSpecies } from "./dex.js";
import { DROPS } from "./drops.js";
import { eliteDrops, ELITE_BALLS, ELITE_VITAMINS } from "./wildroll.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const same = (a: string[] | undefined | null, b: string[]) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...b].sort());

{
  const stored = { caught: ["pidgey", "Rattata"], party: [{ species: "squirtle" }, { species: "Pidgey" }], storage: [{ species: "abra" }], itemBox: { pokemon: [{ species: "mew" }] } };
  ok(same(caughtWithOwned(stored), ["pidgey", "rattata", "squirtle", "abra"]), "what is in the stored party and PC joins the caught list");
  ok(caughtWithOwned({ caught: ["pidgey"], party: [{ species: "pidgey" }] }) === null, "nothing to add when it is all there");
  ok(!knownSpecies(stored).has("mew"), "an unclaimed Item Box Pokémon is not caught yet");
  const g = guardCaught(["pidgey", "squirtle", "mewtwo", "arceus", "abra"], stored);
  ok(same(g.caught, ["pidgey", "rattata", "squirtle", "abra"]) && same(g.claimed, ["mewtwo", "arceus"]), "a save may name what the server can account for, and no more");
  ok(same(guardCaught([], stored).caught, ["pidgey", "rattata"]), "a save that leaves the list out can't shrink it");
  ok(guardCaught(undefined, stored).caught === undefined && guardCaught("x", stored).claimed.length === 0, "a save without a list changes nothing");
  const forged = Array.from({ length: 600 }, (_, i) => `fake${i}`);
  ok(guardCaught(forged, { caught: ["pidgey"] }).caught!.length === 1, "600 invented entries count for nothing");
  ok(same(guardCaught(["squirtle"], null).caught, []) && same(guardCaught(["squirtle"], { party: [{ species: "squirtle" }] }).caught, ["squirtle"]), "a new trainer's starter counts once the server has stored it");
}

// every key recipe's ingredient that only fell in closed Hoenn, or nowhere
{
  const rule = (item: string) => DROPS.filter((d) => d.item === item || d.oneOf?.includes(item));
  ok(rule("Red Orb").length === 1 && rule("Blue Orb").length === 1 && rule("Red Orb")[0] === rule("Blue Orb")[0] && rule("Red Orb")[0].mapsExact?.[0] === "Cave of Origin", "the Red and Blue Orb are one table in the Cave of Origin");
  for (const item of ["Legendary Bait", "Soothe Bell", "Muscle Band", "Wise Glasses", "Lagging Tail", "Rocky Helmet"])
    ok(rule(item).some((d) => d.mapsExact?.includes("Water Temple")), `${item} also falls in the Water Temple while Hoenn is closed`);
}

// the Johto and Hoenn gaps (2026-12-07)
{
  const fs = await import("node:fs");
  const data = (f: string) => JSON.parse(fs.readFileSync(new URL("../../client/public/" + f, import.meta.url), "utf8").replace(/^\uFEFF/, ""));
  const enc = data("data/encounters.json");
  ok(["Sprout Tower F2", "Sprout Tower F3", "Meteor Falls", "Deep Meteor Falls"].every((m) => enc[m]?.grass?.length > 0), "Sprout Tower's upper floors and Meteor Falls have wild tables");
  ok(enc["Meteor Falls"].fish?.length > 0 && enc["Meteor Falls"].surf?.length > 0 && !enc["Deep Meteor Falls"].fish, "Meteor Falls has its water tables; Deep Meteor Falls has no water");
  // The original closed the tower above F1: two officers stand at the stairs ("Sorry, this area is
  // off limits.") and the monk says it is under construction. No way up, as there.
  const f1 = data("maps/map203.json");
  ok(f1.name === "Sprout Tower F1" && f1.exits.every((e: any) => e.targetMap === "Violet City") && f1.npcs.filter((n: any) => /off limits/.test(n.dialogue?.[0] ?? "")).length === 2, "Sprout Tower is closed above F1, as in the original");
  const col3 = data("data/achievements.json").find((a: any) => a.requirement === 350 && /Collector/.test(a.title));
  ok(col3?.rewards?.some((r: any) => r.item === "Mossy Key"), "Collector III (350 caught) gives the Mossy Key");
}

// the original's shop file, restored (2026-12-07)
{
  const fs = await import("node:fs");
  const data = (f: string) => JSON.parse(fs.readFileSync(new URL("../../client/public/data/" + f, import.meta.url), "utf8").replace(/^\uFEFF/, ""));
  const shops: any[] = data("shops.json"), items: any[] = data("items.json"), recipes: any[] = data("recipes.json"), ach: any[] = data("achievements.json");
  const shop = (id: string) => shops.find((s) => s.id === id).items as any[];
  const cost = (id: string, n: string) => shop(id).find((i) => i.name === n)?.cost;
  const { creditCost, voucherCredits, achievementProgress } = await import("@pn/shared");
  ok(creditCost(cost("creditShop", "Mystery Box")) === 90 && creditCost(cost("creditShop", "TM Box")) === 150 && creditCost(cost("creditShop", "EV Reset")) === 50, "Mystery Box 90, TM Box 150, EV Reset 50 Credits");
  const vouchers = shop("creditShop").filter((i) => i.category === "voucher");
  ok(vouchers.length === 5 && vouchers.every((v) => creditCost(v.cost) === voucherCredits(v.name) && items.some((i) => i.name === v.name && i.tradable)), "five Credit Vouchers, each sold for what it is worth, each tradeable");
  ok(cost("casinoPrizeShop", "Focus Sash") === 500 && cost("casinoPrizeShop", "Focus Sash (Permanent)") === 50000 && items.some((i) => i.name === "Focus Sash (Permanent)" && i.held), "the Casino sells both Focus Sashes");
  ok(["Galladite", "Sablenite", "Lucarionite"].every((n) => cost("casinoPrizeShop", n) === 75000) && ["Lopunnite", "Latiasite", "Latiosite"].every((n) => cost("clanWarsShop", n) === 1000) && cost("clanWarsShop", "Cameruptite") === 400, "Mega Stone prices as in the original's shops");
  ok(shop("celadonF4").length === 4 && !shop("celadonF4").some((i) => /Return|Frustration|Captivate|Dig|Secret Power/.test(i.name)), "Celadon's fourth floor sells four TMs, all of them learnable");
  const have = new Set(items.map((i) => i.name));
  ok(recipes.every((r) => r.requiredIngredients.every((g: any) => have.has(g.itemName)) && have.has(r.craftedItem)), "every recipe is made of items that exist");
  ok(recipes.every((r) => new Set(r.requiredIngredients.map((g: any) => g.itemName)).size === r.requiredIngredients.length), "no recipe lists an ingredient twice");
  ok(recipes.some((r) => r.craftedItem === "World Blessing" && r.quantity === 5 && r.requiredIngredients[0].itemName === "World Blessing (Enhanced)"), "an Enhanced World Blessing breaks into five");
  ok(new Set(items.map((i) => i.id)).size === items.length && new Set(items.map((i) => i.name)).size === items.length, "item numbers and names are unique");
  ok(ach.length === 34 && new Set(ach.map((a) => a.id)).size === 34, "34 achievements, as in the original");
  const st = { hasStarter: true, flags: new Set<string>(), caught: new Set<string>(), fishingXp: 0, miningXp: 0, earnings: 0, topLevel: 1, ppEarned: 20000, deeds: 2 };
  ok(achievementProgress(4, st) === 20000 && achievementProgress(27, st) === 20000 && achievementProgress(11, st) === 2, "Philanthropist counts points earned in all; Generosity the kinds of deed");
  const { claimAchievements, achStats } = await import("./achievements.js");
  const r = claimAchievements({ pp: 300, ppEarned: 20500, deeds: ["blessing", "bomb", "altar", "nonsense"] }, {});
  ok([4, 9, 11].every((id) => r.done.includes(id)) && !r.done.includes(18) && r.bag["World Blessing"] === 2, "20,500 earned and all three deeds: Philanthropist I, II and Generosity are paid");
  ok(achStats({ pp: 1500 }).ppEarned === 1500 && achStats({ pp: 10, ppEarned: 900 }).ppEarned === 900 && achStats({ deeds: "altar" }).deeds === 0, "an older save starts from the points it still holds");
}

// the event shops and the round prices (2026-12-07)
{
  const fs = await import("node:fs");
  const data = (f: string) => JSON.parse(fs.readFileSync(new URL("../../client/public/" + f, import.meta.url), "utf8").replace(/^\uFEFF/, ""));
  const shops: any[] = data("data/shops.json"), shop = (id: string) => shops.find((s) => s.id === id);
  const price = (id: string, n: string) => shop(id).items.find((i: any) => i.name === n)?.cost;
  const names = new Set(data("data/items.json").map((i: any) => i.name));
  const { CURRENCY_ITEM, LOOT_BOXES, boxKind } = await import("@pn/shared");
  const { shopSpeciesKey } = await import("./tokenshop.js");
  const { dexSpecies } = await import("./gamedata.js");
  ok(shop("witchShop").currency === "brains" && price("witchShop", "Mimikyu") === 150 && price("witchShop", "Trick Or Treat Bag") === 4 && shop("witchShop").items.length === 20, "the Witch sells the original's 20 things for Brains (at half the original's prices, 2026-12-08)");
  ok(price("christmasShop", "Shiny Weavile Costume") === 400 && price("christmasShop", "TM14 - Blizzard") === 20 && shop("christmasShop").items.length === 10, "Santa sells the original's nine, and this year's present");
  ok(shop("summerShop").currency === "seashell" && price("summerShop", "Water Balloon") === 4 && price("summerShop", "Salandit") === 100 && shop("summerShop").items.length === 23, "the Summer Sailor sells for Seashells");
  ok(shop("anniversaryShop").currency === "anniversarytreat" && price("anniversaryShop", "Ability Capsule") === 4000 && price("anniversaryShop", "Rose") === 200 && shop("anniversaryShop").items.length === 46, "the Treat Exchanger sells her 46 for Anniversary Treats");
  for (const id of ["witchShop", "christmasShop", "summerShop", "anniversaryShop"]) {
    const s = shop(id);
    ok(names.has(CURRENCY_ITEM[s.currency]), `${id}'s currency is an item`);
    ok(s.items.every((i: any) => i.type === "pokemon" ? !!dexSpecies(shopSpeciesKey(i.name)) : names.has(i.name)), `everything in ${id} exists`);
  }
  ok(boxKind("Water Balloon") === "loot" && LOOT_BOXES["Water Balloon"].common!.length + LOOT_BOXES["Water Balloon"].rare!.length === 35
    && [...LOOT_BOXES["Water Balloon"].common!, ...LOOT_BOXES["Water Balloon"].rare!].every((e) => names.has(e.item)), "a Water Balloon opens into one of the guide's 35 event prizes");
  const { openBox } = await import("./boxes.js");
  const wb: any = openBox({ party: [], storage: [], bag: { "Water Balloon": 3 } }, "Water Balloon", { rnd: () => 0.5 });
  ok(!wb.error && wb.patch.bag["Water Balloon"] === 2 && Object.keys(wb.patch.bag).length === 2, "opening one takes it and gives a prize");
  ok(shop("creditShop").items.every((i: any) => Math.round(i.cost * 100) % 10 === 0) && price("creditShop", "Lucky Egg") === 20 && price("creditShop", "IV Reset") === 5, "Credit prices are round: no 99s; a Lucky Egg is 2,000 Credits");
  ok(shops.every((s) => s.currency === "credit" || s.items.every((i: any) => Number.isInteger(i.cost) && i.cost % 10 !== 9)), "no other shop has a 9-ending price");
  ok(["Ultra Ball", "Potion", "Hyper Potion"].every((n) => price("celadonF2", n) === price("pokemart", n)) && shop("celadonF2").items.length === shop("pokemart").items.length, "Celadon's second floor sells what every mart sells");
  ok(price("clanWarsShop", "Binding Band") === undefined, "the Clan Wars shop has no Binding Band");
  const { tierFor, spin, jackpotResult } = await import("./slots.js");
  ok(tierFor(100)?.mult === 0.1 && jackpotResult(100).coinsWon === jackpotResult(1000).coinsWon / 10 && Number.isInteger(spin(100).coinsWon), "the casino takes a $100 bet, paying a tenth");
  ok(jackpotResult(1000).coinsWon === 50000 && jackpotResult(10000).coinsWon === 500000 && jackpotResult(1000).grid.every((c: string[]) => c[1] === "rocket"), "the jackpot is three red R's: 50,000 tokens at $1,000, 500,000 at $10,000");
  {
    let best = 0, sevens = 0;
    for (let i = 0; i < 20000; i++) { const r = spin(1000); if (!r.jackpot) best = Math.max(best, r.coinsWon); if (r.jackpot) sevens++; }
    ok(best <= 5000 * 5 && sevens <= 3, "no ordinary spin pays the jackpot; three 7s pay 5,000");
  }
  const { buyFromTokenShop, hasFormSprite } = await import("./tokenshop.js");
  const witch = (roll: number) => { let n = 0; return buyFromTokenShop({ bag: { Brains: 150 }, party: [], storage: [] }, "witchShop", "Mimikyu", { gm: false, catcher: "Red", rnd: () => (n++ === 0 ? 0.999 : roll) }) as any; };
  ok(hasFormSprite("mimikyu", "halloween") && !hasFormSprite("mimikyu", "nosuchform"), "the Halloween sprites are on disk");
  ok(witch(0.04).mon?.form === "halloween" && witch(0.06).mon?.form === undefined && witch(0.04).patch.bag.Brains === undefined, "the Witch's Pokémon is in its Halloween form 5% of the time");
  const lance: any = buyFromTokenShop({ bag: { "Elite Token": 999 }, party: [], storage: [] }, "eliteShop", "Virizion", { gm: false, catcher: "Red", rnd: () => 0.01 });
  ok(!!lance.mon && lance.mon.form === undefined, "no other shop gives a form");
  ok(["Halloween Ball", "Halloween Candy"].every((n) => names.has(n)) && LOOT_BOXES["Trick Or Treat Bag"].common!.length + LOOT_BOXES["Trick Or Treat Bag"].rare!.length === 36
    && [...LOOT_BOXES["Trick Or Treat Bag"].common!, ...LOOT_BOXES["Trick Or Treat Bag"].rare!].every((e) => names.has(e.item)), "a Trick Or Treat Bag opens into one of its 36 prizes (the guide's list plus Halloween Balls)");
  const vm = data("maps/map137.json");
  const te = vm.npcs.find((n: any) => n.name === "Treat Exchanger");
  ok(!!te && vm.collision1[te.y][te.x] === 0 && vm.npcs.filter((n: any) => n.x === te.x && n.y === te.y).length === 1, "the Treat Exchanger stands in Vermilion City, on a free tile");
}

// a Focus Sash is used up when it works; the Permanent one is not (2026-12-07)
{
  const { applyBattleGrants } = await import("./battlegrants.js");
  const mk = (held: string) => ({ uid: "u" + held, species: "pidgey", name: "Pidgey", level: 20, exp: 0, hp: 30, maxHp: 30, moves: [], heldItem: held }) as any;
  const inv = { bag: {}, party: [mk("Focus Sash"), mk("Focus Sash (Permanent)"), mk("Leftovers")], storage: [], itemBox: { items: [], pokemon: [] } } as any;
  const g = applyBattleGrants(inv, { result: "run", partyState: [0, 1, 2].map((pid) => ({ pid, hp: 1, status: "", pp: [], sashUsed: true })) });
  ok(g.sashUsed.join() === "0" && inv.party[0].heldItem === undefined && inv.party[1].heldItem === "Focus Sash (Permanent)" && inv.party[2].heldItem === "Leftovers", "only the plain Focus Sash is used up");
  const { ServerBattle } = await import("./server-battle.js");
  const me = (item: string) => [{ species: "pidgey", name: "Pidgey", level: 5, hp: 20, maxHp: 20, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], item }] as any;
  const foe = () => [{ species: "mewtwo", name: "Mewtwo", level: 100, hp: 400, maxHp: 400, moves: [{ id: "psychic", pp: 10, maxPp: 10 }] }] as any;
  for (const item of ["Focus Sash", "Focus Sash (Permanent)"]) {
    const b: any = new ServerBattle(me(item), 0, foe(), {});
    b.doMove(1);
    const st = b.partyState()[0];
    ok(st.hp === 1 && st.sashUsed === true, item + ": the sash holds on at 1 HP against a wild Pokémon, and is marked as used");
  }
}

// Gen 7 level-up lists, the Steel tier, a costume in a match (2026-12-07)
{
  const { levelUpMoves, levelUpBy, RODS, PICKAXES, bestUsableRod, bestUsablePick } = await import("@pn/shared");
  const { levelMovesUpTo, learnableAt } = await import("./progression.js");
  const ls = { tackle: ["8L1", "7L1", "6L1"], newmove: ["8L5"], old: ["7L9", "7L20", "6L3"], tm: ["7M"] };
  ok(levelUpMoves(ls).map((m) => m.id + m.lvl).join() === "tackle1,old9,old20", "a level-up list is the Gen 7 one: no Gen 8 move, no older level");
  ok(levelUpBy(ls, 10).map((m) => m.id + m.lvl).join() === "tackle1,old9" && levelUpMoves({ a: ["8L4"], b: ["6L2"] }).map((m) => m.id).join() === "b" && levelUpMoves({ a: ["8L4"] })[0]?.id === "a", "with no Gen 7 list it is the nearest older one, else the newer one");
  ok(!levelMovesUpTo("raichu", 100).has("nuzzle") && levelMovesUpTo("pikachu", 100).has("nuzzle") && learnableAt("pikachu", 42).join() === "thunderbolt", "the server reads the same lists: Raichu learns nothing by level that Gen 7 did not give it");
  ok(RODS.map((r) => r.name).join() === "Master Rod,Steel Rod,AFK Rod,Super Rod,Good Rod,Old Rod" && RODS[1].reqLevel === 50 && RODS[1].hookRate === 0.8, "the Steel Rod is back: Fishing 50, hooking rate 80%");
  ok(PICKAXES[1].name === "Steel Pickaxe" && PICKAXES[1].reqLevel === 50 && PICKAXES[1].doubleGemChance === 0.1, "and the Steel Pickaxe: Mining 50, 10% for two gemstones");
  ok(bestUsableRod({ "Steel Rod": 1, "Super Rod": 1 }, 50)?.name === "Steel Rod" && bestUsableRod({ "Steel Rod": 1, "Super Rod": 1 }, 49)?.name === "Super Rod" && bestUsablePick({ "Steel Pickaxe": 1, "Old Pickaxe": 1 }, 50)?.name === "Steel Pickaxe", "each is used from level 50");
  const fs = await import("node:fs");
  const ach = JSON.parse(fs.readFileSync(new URL("../../client/public/data/achievements.json", import.meta.url), "utf8"));
  ok(!JSON.stringify(ach).includes("Master Rod") && !JSON.stringify(ach).includes("Master Pickaxe"), "no achievement hands out a Master tool");
  const { PvpBattle } = await import("./server-battle.js");
  const mon = (species: string, form?: string) => ({ species, name: species, level: 100, hp: 1, maxHp: 1, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], form });
  const b: any = new PvpBattle([[mon("gengar", "halloween")], [mon("pikachu")]] as any);
  ok(b.snapshot(1).foe.form === "halloween" && b.snapshot(0).me.form === "halloween" && b.snapshot(0).foe.form === undefined, "a Halloween form shows to the opponent in a match, and only on the Pokémon that has it");
}

// The original's rules put back on 2026-12-07 (second round)
{
  const { QUESTS_OPEN, questPhaseOf, questRule, firstRod, firstPick, fishAreaRequirement, LEGENDARY_SPAWNS } = await import("@pn/shared") as any;
  const { expMult } = await import("./battlegrants.js");
  const fs = await import("node:fs");
  const data = (f: string) => JSON.parse(fs.readFileSync(new URL("../../client/public/data/" + f, import.meta.url), "utf8"));
  ok(QUESTS_OPEN === true, "quests are open: the original's, as they were before it closed them");
  const don = questRule(2), H = 3600_000, t = Date.UTC(2026, 11, 7, 20);
  ok(questPhaseOf(don, { status: "done", n: 10, at: t }, t + 5 * H) === "done" && questPhaseOf(don, { status: "done", n: 10, at: t }, t + 24 * H) === "new", "a daily quest is back 24 hours after it was accepted, not at midnight");
  ok(questPhaseOf(don, { status: "done", n: 10, day: "2026-12-07" }, t) === "done" && questPhaseOf(don, { status: "done", n: 10, day: "2026-12-06" }, t) === "new", "an older record still goes by its day");
  ok(!JSON.stringify(LEGENDARY_SPAWNS ?? "quest:").includes("quest:"), "no legendary waits on a quest (Heatran)");
  const mon = { hp: 1, heldItem: "" } as any;
  ok(expMult([mon], { result: "win", partyState: [], perfectHook: true }) === 1.5 && expMult([mon], { result: "win", partyState: [] }) === 1, "a perfect hook is worth 1.5x of the battle's EXP");
  const dungeon = data("encounters.json")["Ancient Dungeon"].fish as { species: string; rarity: string }[];
  // Owner's encounter list (2026-12-10): Common(fishing) is Gyarados, Tentacruel and Kingler.
  ok(dungeon.filter((e) => e.rarity === "Common").map((e) => e.species).join() === "gyarados,tentacruel,kingler", "Kingler is Common on a line in the Ancient Dungeon, with Gyarados and Tentacruel");
  ok(["Full Moon Island", "New Moon Island", "Deep Full Moon Island", "Deep New Moon Island"].every((m) => fishAreaRequirement(m, "Sinnoh") === 70), "the Moon islands are Battle Zone water: Fishing 70");
  ok(firstRod({ Potion: 1, "Old Rod": 1, "Master Rod": 1 })?.name === "Old Rod" && firstRod({ "Master Rod": 1, "Old Rod": 1 })?.name === "Master Rod" && firstRod({ "Old Rod": 0, "Good Rod": 1 })?.name === "Good Rod" && firstRod({}) === null, "F uses the first rod in the bag");
  ok(firstPick({ "Old Pickaxe": 1, "Steel Pickaxe": 1 })?.name === "Old Pickaxe" && firstPick({ Potion: 1 }) === null, "and mining the first pickaxe");
  const ach = data("achievements.json") as { title: string; rewards: { item: string; amount: number }[] }[];
  const pays = (t: string) => ach.find((a) => a.title === t)!.rewards.map((r) => r.amount + " " + r.item).join(" + ");
  ok(pays("Champion I") === "1 1 Day GM Ticket (untradeable)" && pays("Champion V") === "3 7 Day GM Ticket (untradeable) + 1 IV Reset (untradeable)" && pays("Collector I") === "1 EV Reset (untradeable)" && pays("Maxed Out") === "1 Evolutional Stone Box + 1 Mystery Box", "achievements pay what the original's file says");
}

// TMs teach what Ultra Sun / Ultra Moon's did (2026-12-07)
{
  const { GEN7_TMS, tmTeachable } = await import("@pn/shared");
  const { canLearnByTM } = await import("./gamedata.js");
  ok(GEN7_TMS.size === 100 && GEN7_TMS.has("uturn") && GEN7_TMS.has("willowisp") && !GEN7_TMS.has("dig"), "the 100 TMs of Gen 7");
  ok(tmTeachable(["7M", "6M"], "thunderbolt") && !tmTeachable(["8M", "6M"], "thunderbolt") && !tmTeachable(["7M"], "dig") && !tmTeachable(undefined, "surf"), "a Gen 7 machine code, on a Gen 7 TM");
  ok(canLearnByTM("pikachu", "thunderbolt") && canLearnByTM("gyarados", "surf") && !canLearnByTM("magikarp", "thunderbolt"), "Pikachu learns Thunderbolt and Gyarados Surf");
  ok(!canLearnByTM("diglett", "dig") && !canLearnByTM("sandshrew", "dig"), "\"No Pokemon can learn TM Dig since we use Gen 7 USUM Learnsets\"");
  ok(!canLearnByTM("venusaur", "gigadrain") && !canLearnByTM("garchomp", "stealthrock") && !canLearnByTM("scyther", "cut"), "nor a TM or HM that Gen 7 did not have");
}

// an Elite's own drops
{
  const seq = (...v: number[]) => { let i = 0; return () => v[Math.min(i++, v.length - 1)]; };
  const balls = eliteDrops(seq(0.1, 0.99, 0.99));
  ok(balls.length === 5 && balls.every((b) => b === "Repeat Ball"), "a ball roll is a stack of up to five of one special ball");
  ok(eliteDrops(seq(0.1, 0, 0)).join() === "Dive Ball", "or as few as one");
  ok(eliteDrops(seq(0.7)).join() === "Rare Candy" && ELITE_VITAMINS.includes(eliteDrops(seq(0.9, 0.5))[0]), "otherwise a Rare Candy or a vitamin");
  let n = 0; for (let k = 0; k < 500; k++) { const d = eliteDrops(); if (d.length >= 1 && d.length <= 5 && (ELITE_BALLS.includes(d[0]) || d[0] === "Rare Candy" || ELITE_VITAMINS.includes(d[0]))) n++; }
  ok(n === 500, "every Elite drops exactly one kind of thing");
}

console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\n${pass} passed`);
process.exit(fail ? 1 : 0);
