// The Event Editor (event shops, event gym drops), untradeable drops, the admin's forced next
// encounter and the World Boss's 30 minutes — run with: npx tsx src/eventtools.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-evtools-"));
process.env.PP_DATA_DIR = dir;
const { cleanShop, setShop, shopItems, shopOverrides, eventLeaders, eventLeaderFor, cleanDrops, setDrops, rollDrops, _resetEventCfg } = await import("./eventcfg.js");
const { buyFromTokenShop } = await import("./tokenshop.js");
const { boundProblem, bindItems, freeOf } = await import("./bound.js");
const { projectInventory } = await import("./inventory.js");
const { offerItem, offerMon, emptyNetOffer } = await import("./tradenet.js");
const { setForced, forcedFor, clearForced, pickForced, describeForced } = await import("./forcedwild.js");
const wb = await import("./worldboss.js");
const { STORY_BOSSES } = await import("@pn/shared");
const { guardFlags } = await import("./flags.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const lead = { species: "pikachu", name: "Pikachu", level: 10, hp: 20, maxHp: 20, uid: "lead" };

// ── Event shops ──
ok("error" in (cleanShop([{ name: "Not An Item", cost: 5, type: "item" }]) as any), "an item that doesn't exist is refused");
ok("error" in (cleanShop([{ name: "Rare Candy", cost: 0, type: "item" }]) as any), "a price of 0 is refused");
ok("error" in (cleanShop([{ name: "Rare Candy", cost: 5, type: "item" }, { name: "Rare Candy", cost: 6, type: "item" }]) as any), "the same thing twice is refused");
ok("error" in (cleanShop([{ name: "Fakemon", cost: 5, type: "pokemon" }]) as any), "a Pokémon that doesn't exist is refused");
const shop = cleanShop([{ name: "Rare Candy", cost: 7, type: "item" }, { name: "delibird", cost: 50, type: "pokemon" }]) as any;
ok(Array.isArray(shop) && shop[1].name === "Delibird", "a Pokémon's name is tidied (delibird → Delibird)");
const base = shopItems("christmasShop").length;
ok(base > 0 && !shopOverrides().christmasShop, "an unedited shop sells shops.json's stock");
setShop("christmasShop", shop);
ok(shopItems("christmasShop").length === 2 && !!shopOverrides().christmasShop, "a saved list replaces the stock");
_resetEventCfg();
ok(shopItems("christmasShop").length === 2, "…and is still there after a restart (read back from disk)");
const blob = { bag: { "Christmas Coin": 100 }, party: [lead], storage: [] };
const buy: any = buyFromTokenShop(blob, "christmasShop", "Rare Candy", { gm: false });
ok(!buy.error && buy.balance === 93, `buying from the edited shop charges the new price (${buy.error ?? buy.balance})`);
const del: any = buyFromTokenShop({ bag: { "Christmas Coin": 100 }, party: [lead], storage: [] }, "christmasShop", "Delibird", { gm: false });
ok(!del.error && del.mon?.species === "delibird", "a Pokémon added in the editor can be bought");
const old: any = buyFromTokenShop(blob, "christmasShop", "Regice Mount", { gm: false });
ok(!!old.error, "something taken out of the shop can't be bought any more");
setShop("christmasShop", null);
ok(shopItems("christmasShop").length === base && !shopOverrides().christmasShop, "reset: back to the original stock");

// ── Event gym leaders and their drops ──
const leaders = eventLeaders();
const frosty = leaders.find((l) => l.name === "Frosty"), dracula = leaders.find((l) => l.name === "Dracula"), beauty = leaders.find((l) => l.name === "Beauty");
ok(!!frosty && frosty.season === "christmas" && frosty.boss, "Frosty is the Christmas gym boss");
ok(!!dracula && dracula.season === "halloween" && dracula.boss, "Dracula is the Halloween gym boss");
ok(leaders.filter((l) => l.map === "Fright Gym" && !l.boss).length === 4, "the Fright Gym's four other leaders are listed as gym trainers");
{ // every event gym leader has a team of his own (2026-12-26: ten of them brought the generic fallback)
  const { getGym } = await import("@pn/shared");
  const generic = (name: string, map: string) => STORY_BOSSES[map]?.npcName !== name && getGym(name, map).team.some((t: any) => t.species === "pidgeotto");
  const bare = leaders.filter((l) => generic(l.name, l.map)).map((l) => l.key);
  ok(bare.length === 0, "no event gym leader brings the generic fallback team: " + bare.join(", "));
  const d = STORY_BOSSES["Fright Gym"], e = STORY_BOSSES["Mystical Gym"];
  ok(d?.npcName === "Dracula" && d.team.length === 6 && d.team.every((t: any) => t.shiny && t.level === 80) && d.team[5].species === "giratina", "Dracula brings the guide's six shinies at Lv80");
  ok(e?.npcName === "Beauty" && e.team.length === 6 && e.team.every((t: any) => t.shiny && t.level === 80) && e.team[0].species === "serperior", "the Easter gym leader brings the guide's six shinies at Lv80");
}
ok(!!beauty && beauty.season === "easter", "Easter's Mystical Gym leader is listed");
ok(!leaders.some((l) => l.name === "Oak"), "Oak (a guide on two event maps) is not");
const fteam = STORY_BOSSES["Santas Frozen Workshop"].team.map((t: any) => ({ species: t.species, level: t.level }));
ok(eventLeaderFor("Santas Frozen Workshop", { x: 9, y: 2 }, fteam) === frosty!.key, "a fight with Frosty's real team is his");
ok(eventLeaderFor("Santas Frozen Workshop", { x: 9, y: 2 }, [{ species: "magikarp", level: 1 }]) === "", "…a made-up team is not (no drops for it)");
ok("error" in (cleanDrops({ items: [{ item: "Nope", qty: 1, chance: 100 }] }) as any), "a drop that isn't an item is refused");
ok("error" in (cleanDrops({ items: [{ item: "Rare Candy", qty: 0, chance: 100 }] }) as any), "a drop of 0 is refused");
const drops = cleanDrops({ items: [{ item: "Leftovers", qty: 1, chance: 100 }, { item: "Rare Candy", qty: 3, chance: 50 }], once: true }) as any;
setDrops(frosty!.key, drops);
const r1 = rollDrops(frosty!.key, [], () => 0.9);
ok(r1.items.length === 1 && r1.items[0].item === "Leftovers", "a 50% drop that misses isn't paid; a 100% one always is");
ok(rollDrops(frosty!.key, [], () => 0.1).items.length === 2, "…and a 50% one that hits is");
ok(rollDrops(frosty!.key, [r1.flag]).items.length === 0, "first win only: a second win pays nothing");
const kept = guardFlags(["beatFrosty"], ["beatFrosty", r1.flag], true).flags ?? [];
ok(kept.includes(r1.flag), "a client save that doesn't know the paid-drops flag can't wipe it (the second win stays unpaid)");
setDrops(frosty!.key, { ...drops, once: false });
ok(rollDrops(frosty!.key, [r1.flag], () => 0.1).items.length === 0, "an old \"every win\" setting still pays once per account only");

// ── Untradeable drops ──
const save = { bag: { Leftovers: 2, "Rare Candy": 3 }, party: [lead, { ...lead, uid: "m2", heldItem: "Leftovers" }], storage: [], bound: bindItems({}, "Leftovers", 1) };
const inv = projectInventory(save);
ok(freeOf(inv, "Leftovers") === 2, "3 Leftovers owned (2 in the bag, 1 held), 1 untradeable: 2 can be traded");
ok(boundProblem(inv, { Leftovers: 2 }, []) === null, "trading 2 of them is fine");
ok(!!boundProblem(inv, { Leftovers: 2 }, ["Leftovers"]), "2 from the bag and the holder as well is one too many");
ok(boundProblem(inv, { "Rare Candy": 3 }, []) === null, "items with no untradeable copies are not affected");
const o = emptyNetOffer();
ok(offerItem(inv, o, "Leftovers", 2) === null && !!offerMon(inv, o, "m2"), "a trade offer takes the tradeable ones and refuses the rest");
const inv2 = projectInventory({ bag: { Leftovers: 1 }, party: [lead], storage: [], bound: { Leftovers: 1 } });
ok(/untradeable/.test(offerItem(inv2, emptyNetOffer(), "Leftovers", 1) ?? ""), "the only one, untradeable: refused, and it says why");

// ── The forced next encounter ──
const w = "WALLET1";
ok("error" in (setForced(w, {}, "Admin") as any), "nothing picked: refused");
ok("error" in (setForced(w, { species: "notamon" }, "Admin") as any), "a Pokémon that doesn't exist: refused");
setForced(w, { rarity: "ExtremelyRare", shiny: true }, "Admin");
ok(forcedFor(w)?.rarity === "ExtremelyRare" && forcedFor(w)?.shiny === true, "a shiny Extremely Rare is waiting");
ok(/Shiny Extremely Rare/.test(describeForced(forcedFor(w)!)), `it reads plainly (${describeForced(forcedFor(w)!)})`);
const er = pickForced(forcedFor(w)!, { map: "Viridian Forest", method: "grass", partyLevels: [20] }, () => 0);
const tables = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../client/public/data/encounters.json"), "utf8"));
const route1er = (tables["Viridian Forest"].grass as any[]).filter((s) => s.rarity === "ExtremelyRare").map((s) => s.species);
ok(!!er && route1er.includes(er.species) && er.rarity === "ExtremelyRare", `it comes from Viridian Forest's Extremely Rare list (${er?.species})`);
const noFish = pickForced({ rarity: "ExtremelyRare", shiny: false, by: "A", at: 0 }, { map: "Route 1", method: "grass", partyLevels: [5] });
ok(noFish === null, "a map without that rarity: not used (it waits for a map that has one)");
setForced(w, { species: "Dratini" }, "Admin");
const dr = pickForced(forcedFor(w)!, { map: "Route 1", method: "grass", partyLevels: [20], rolledLevel: 4 });
ok(dr?.species === "dratini" && dr.level === 4, "a picked Pokémon comes at the level the area rolled");
clearForced(w);
ok(!forcedFor(w), "cleared");

// ── The World Boss lasts 30 minutes ──
wb._resetWorldBoss();
const t0 = 1_000_000;
wb.spawnBoss("articuno", "Route 1", t0);
wb.dealDamage("A", "Alice", 30_000);
wb.dealDamage("B", "Bob", 3_000);
ok(!wb.bossTimedOut(t0 + 29 * 60_000), "29 minutes in: still there");
ok(wb.bossTimedOut(t0 + 30 * 60_000), "30 minutes in: time is up");
const done = wb.finishBoss("", t0 + 30 * 60_000, () => 0.99);
ok(!!done && done.prizes.length === 2 && done.prizes[0].wallet === "A", "everyone who hit it is paid, by damage");
ok(JSON.stringify(done!.prizes[0].items) === JSON.stringify(wb.prizesFor({ damage: 30_000, place: 0, species: "articuno", finalHit: false, rnd: () => 0.99 })), "the top hitter gets the damage prizes but not the final-hit prize (there was no final hit)");
ok(done!.prizes[0].items.length >= done!.prizes[1].items.length && done!.prizes[0].items.length > 0, "more damage, more prizes, as for a kill");
ok(!wb.worldBoss() && wb.nextBossAt() > t0, "it's gone and the next one is scheduled");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
