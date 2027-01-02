// Boxes, eggs and vouchers, server-side — run with: npx tsx src/boxes.test.ts
import {
  EGG_TIER, EVENT_RARE, EVO_STONES, GRANT_BOXES, ITEM_BOXES, LOOT_BOXES, MYSTERY_COMMON, MYSTERY_JACKPOT, MYSTERY_RARE, VOUCHERS, boxKind, isLegendary,
} from "@pn/shared";
import { allItemNames, itemDef } from "./gamedata.js";
import { isRealSpecies } from "./progression.js";
import { bundleTms, decoBoxCommons, openBox, speciesAtRarity, type OpenDone } from "./boxes.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const done = (r: ReturnType<typeof openBox>): OpenDone => { if ("error" in r) throw new Error(r.error); return r; };
/** A dice that returns the given values in turn, then 0.5 forever. */
const dice = (...v: number[]) => { let i = 0; return () => (i < v.length ? v[i++] : 0.5); };
const lead = { species: "pikachu", name: "Pikachu", level: 10, hp: 20, maxHp: 20, uid: "lead" };
const save = (bag: Record<string, number>, party: unknown[] = [lead]) => ({ bag, party, storage: [] });

// The tables only name things that exist
const lootItems = [...MYSTERY_COMMON, ...MYSTERY_RARE, ...MYSTERY_JACKPOT].map((e) => e.item);
ok(lootItems.every((n) => !!itemDef(n)), `every loot entry is a real item (${lootItems.filter((n) => !itemDef(n)).join(", ") || "all found"})`);
ok(EVO_STONES.every((n) => !!itemDef(n)), "every evolution stone is a real item");
const boxMons = [...Object.values(GRANT_BOXES).flatMap((b) => [...b.pool, ...(b.rare?.pool ?? [])]), ...ITEM_BOXES["Starter Pokemon Box"].commonPokemon!];
ok(boxMons.every(isRealSpecies), `every box Pokémon is a real species (${boxMons.filter((s) => !isRealSpecies(s)).join(", ") || "all found"})`);
const boxNames = [...Object.keys(GRANT_BOXES), ...Object.keys(ITEM_BOXES), ...Object.keys(LOOT_BOXES), ...Object.keys(EGG_TIER), ...Object.keys(VOUCHERS), "TM Box", "Evolutional Stone Box", "TM Bundle - Physical", "TM Bundle - Special", "TM Bundle - Status"];
ok(boxNames.every((n) => !!itemDef(n) && boxKind(n)), `every box is a real item (${boxNames.filter((n) => !itemDef(n)).join(", ") || "all found"})`);
for (const cat of ["Physical", "Special", "Status"] as const) ok(bundleTms(cat).length > 5, `the ${cat} bundle has TMs to give (${bundleTms(cat).length})`);
for (const tier of Object.values(EGG_TIER)) ok(speciesAtRarity(tier).length > 0 && speciesAtRarity(tier).every(isRealSpecies), `${tier} eggs have real species to hatch (${speciesAtRarity(tier).length})`);
const namedEggs = allItemNames().filter((n) => n.endsWith(" Egg") && !(n in EGG_TIER) && !(n in LOOT_BOXES) && !itemDef(n)!.held);
ok(namedEggs.length > 10 && namedEggs.every((n) => "mon" in openBox(save({ [n]: 1 }), n)), `every named egg hatches (${namedEggs.filter((n) => !("mon" in openBox(save({ [n]: 1 }), n))).join(", ") || namedEggs.length})`);

// What can't be opened
ok("error" in openBox(save({}), "Mystery Box"), "a box that isn't in the stored bag can't be opened");
ok("error" in openBox(save({ "Mystery Box": 0 }), "Mystery Box"), "…nor one with a count of 0");
ok("error" in openBox(save({ Potion: 5 }), "Potion"), "a Potion isn't a box");
ok("error" in openBox(save({ "Lucky Egg": 1 }), "Lucky Egg") && "error" in openBox(save({ "Shiny Egg": 1 }), "Shiny Egg"), "a Lucky Egg or Shiny Egg isn't hatched");
ok("error" in openBox(save({ "Mewtwo Egg": 1 }), "Mewtwo Egg"), "an egg that isn't an item in the game can't be hatched");
ok("error" in openBox(null, "Mystery Box") && "error" in openBox(save({ constructor: 1 } as any), "constructor"), "junk input is refused");

// Loot boxes: tiers
let r = done(openBox(save({ "Mystery Box": 2, Potion: 1 }), "Mystery Box", { rnd: dice(0.5, 0) }));
ok(r.items.length === 1 && r.items[0].item === MYSTERY_COMMON[0].item && !r.jackpot, "a middling roll gives a common prize");
ok((r.patch.bag as any)["Mystery Box"] === 1 && (r.patch.bag as any).Potion === 1 && (r.patch.bag as any)[r.items[0].item] === r.items[0].qty, "one box is taken, the prize is added, the rest is untouched");
r = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.0005, 0.99) }));
ok(r.jackpot === true && r.items[0].item === "1 Year GM Ticket" && !("Mystery Box" in (r.patch.bag as any)), "under 1 in 1,000 is the jackpot, and the last box leaves the bag");
ok(!done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.005, 0) })).jackpot, "half a percent is no longer one");
r = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.01, 0) }));
ok(r.items[0].item === "Bike Voucher", "just past the jackpot, 2.5% is a Bike Voucher (the original's figure)");
r = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.04, 0) }));
ok(r.items[0].item === "Rare Candy", "then 3% a Rare Candy");
r = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.08, 0) }));
ok(!r.jackpot && r.items[0].item === MYSTERY_RARE[0].item, "the next 10% is a rare prize");
r = done(openBox(save({ "Trick Or Treat Bag": 1 }), "Trick Or Treat Bag", { rnd: dice(0.005, 0) }));
ok(!r.jackpot && r.items[0].item === EVENT_RARE[0].item, "a Trick Or Treat Bag has no jackpot: the same roll is a rare prize, from the event list");
for (const box of ["Water Balloon", "Easter Egg"]) {
  r = done(openBox(save({ [box]: 1 }), box, { rnd: dice(0.005, 0) }));
  ok(!!r.jackpot && r.items[0].item === "Pokemon Box" && r.items[0].qty === 10, `a ${box} can hit the guide's Epic prizes (10 Pokemon Boxes first)`);
}
{
  const names = (b: string) => (LOOT_BOXES[b].common ?? []).map((e) => e.item);
  ok(names("Water Balloon").includes("Soda Pop") && !names("Water Balloon").includes("Potion"), "the Water Balloon gives Soda Pops in place of Potions");
  ok(names("Trick Or Treat Bag").includes("Halloween Candy") && names("Trick Or Treat Bag").includes("Halloween Ball") && !names("Trick Or Treat Bag").includes("Potion"), "the bag gives Halloween Candy in place of Potions, and Halloween Balls");
  ok(names("Easter Egg").includes("Potion") && names("Easter Egg").length === 22 && EVENT_RARE.length === 13, "an Easter Egg has the plain shared list (22 common, 13 rare)");
}
r = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box", { rnd: dice(0.5, 2 / MYSTERY_COMMON.length + 0.001, 0.999) }));
ok(r.items[0].item === "Great Ball" && r.items[0].qty === 15, "a ranged quantity rolls inside its range (top end: 15 Great Balls)");
const tiers = { jackpot: 0, rare: 0, common: 0 };
for (let i = 0; i < 20000; i++) {
  const o = done(openBox(save({ "Mystery Box": 1 }), "Mystery Box"));
  if (o.jackpot) tiers.jackpot++; else if (MYSTERY_RARE.some((e) => e.item === o.items[0].item)) tiers.rare++; else tiers.common++;
}
ok(tiers.jackpot > 4 && tiers.jackpot < 45 && tiers.rare > 1750 && tiers.rare < 2250, `20,000 real opens land near 0.1% / 10% / 90% (${tiers.jackpot} / ${tiers.rare} / ${tiers.common})`);

// Stones, TMs, the voucher
r = done(openBox(save({ "Evolutional Stone Box": 1 }), "Evolutional Stone Box", { rnd: dice(0.5) }));
ok(r.items.length === 1 && EVO_STONES.includes(r.items[0].item), "the stone box gives one evolution stone");
r = done(openBox(save({ "TM Box": 1 }), "TM Box", { rnd: dice(0.5) }));
ok(/^TM\d* - /.test(r.items[0].item), `the TM Box gives a TM (${r.items[0].item})`);
r = done(openBox(save({ "TM Bundle - Status": 1 }), "TM Bundle - Status"));
ok(r.items.every((i) => bundleTms("Status").includes(i.item) && !bundleTms("Physical").includes(i.item)), `the Status bundle gives status TMs (${r.items[0].item}…)`);
r = done(openBox(save({ "Bike Voucher": 1 }), "Bike Voucher"));
ok(r.items[0].item === "Bike" && (r.patch.bag as any).Bike === 1 && !("Bike Voucher" in (r.patch.bag as any)), "the Bike Voucher becomes a Bike");

// Pokémon boxes
r = done(openBox(save({ "Pokemon Box": 1 }), "Pokemon Box", { rnd: dice(0.5, 0, 0.5), catcher: "Tester" }));
ok(r.mon?.species === "eevee" && r.mon.level === 5 && r.shiny === false && r.legendary === false && r.mon.catcher === "Tester" && !!r.mon.uid, "a Pokemon Box gives a Lv5 from its pool, built by the server");
ok((r.patch.party as any[]).length === 2 && r.toStorage === false && !("Pokemon Box" in (r.patch.bag as any)), "it joins the party and the box is gone");
r = done(openBox(save({ "Pokemon Box": 1 }), "Pokemon Box", { rnd: dice(0.005, 0, 0.5) }));
ok(r.mon?.species === "meloetta" && r.legendary === isLegendary("meloetta") && r.mon.level === (r.legendary ? 40 : 5), "under 1% it is the rare pool");
r = done(openBox(save({ "Cherish Ball": 1 }), "Cherish Ball", { rnd: dice(0, 0) }));
ok(r.mon?.species === "articuno" && r.mon.level === 40 && r.legendary === true && r.shiny === true, "a legendary arrives at Lv40, and a roll under 1/1024 is shiny");
r = done(openBox(save({ "Pokemon Box": 1 }, Array(6).fill(lead)), "Pokemon Box"));
ok(r.toStorage === true && (r.patch.party as any[]).length === 6 && (r.patch.storage as any[]).length === 1, "with a full party it goes to the PC");
let shinies = 0;
for (let i = 0; i < 3000; i++) if (done(openBox(save({ "Pokemon Box": 1 }), "Pokemon Box")).shiny) shinies++;
ok(shinies < 15, `shinies stay rare over 3,000 real opens (${shinies})`);
const sync = { ...lead, species: "abra", ability: "Synchronize", nature: "Timid" };
r = done(openBox(save({ "Pokemon Box": 1 }, [sync]), "Pokemon Box", { rnd: dice(0.5, 0, 0.5, 0.1) }));
ok(r.mon?.nature === "Timid", "a Synchronize lead can pass its nature on");
r = done(openBox(save({ "Pokemon Box": 1 }, [{ ...sync, hp: 0 }]), "Pokemon Box", { rnd: dice(0.5, 0, 0.5, 0.1) }));
ok(!!r.mon, "…a fainted one doesn't get the roll");

// The starter box and the decorative box
r = done(openBox(save({ "Starter Pokemon Box": 1 }), "Starter Pokemon Box", { rnd: dice(0.5, 0, 0.5) }));
ok(r.mon?.species === "bulbasaur" && r.items.length === 0 && !r.jackpot, "the starter box gives a starter");
r = done(openBox(save({ "Starter Pokemon Box": 1 }), "Starter Pokemon Box", { rnd: dice(0.005, 0, 0.5) }));
ok(r.mon?.species === "bulbasaur" && r.jackpot === true && r.items[0].item === "Bulbasaur Onesie", "…and on a jackpot its Onesie too");
{
  const commons = decoBoxCommons(), special = ITEM_BOXES["Decorative Box"].jackpotCosmetics!;
  ok(commons.length > 100 && !commons.includes("Decorative Box") && !commons.includes("Dye") && !commons.some((c) => special.includes(c)), `the decorative box's ordinary prizes are the Credit Shop's decorative items (${commons.length})`);
  r = done(openBox(save({ "Decorative Box": 1 }), "Decorative Box", { rnd: dice(0.5, 0.5) }));
  ok(r.items.length === 1 && commons.includes(r.items[0].item) && !r.jackpot, "the decorative box gives a Credit Shop decorative item");
  r = done(openBox(save({ "Decorative Box": 1 }), "Decorative Box", { rnd: dice(0.005, 0.5) }));
  ok(r.items.length === 1 && special.includes(r.items[0].item) && r.jackpot === true, "…and 1 time in 100 a jackpot-only one");
}

// Eggs
r = done(openBox(save({ "Rare Egg": 1 }), "Rare Egg"));
ok(!!r.mon && speciesAtRarity("Rare").includes(r.mon.species) && r.mon.level === (r.legendary ? 40 : 5), `a Rare Egg hatches a Rare species (${r.mon?.species})`);
r = done(openBox(save({ "Latias Egg": 1 }), "Latias Egg"));
ok(r.mon?.species === "latias" && r.mon.level === 40 && r.kind === "egg", "a Latias Egg hatches a Lv40 Latias");

// Nothing passed in is changed
const before = save({ "Mystery Box": 1 });
openBox(before, "Mystery Box"); openBox({ ...before, bag: { "Pokemon Box": 1 } }, "Pokemon Box");
ok(before.bag["Mystery Box"] === 1 && before.party.length === 1, "the save passed in is not changed");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
