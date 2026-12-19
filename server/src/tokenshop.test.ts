// Stage 3f (token shops) — run with: npx tsx src/tokenshop.test.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CURRENCY_ITEM } from "@pn/shared";
import { buyFromTokenShop } from "./tokenshop.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const never = () => 0.999, always = () => 0;
const ctx = { gm: false, catcher: "Red", rnd: never };
const failed = (r: any): r is { error: string } => typeof r?.error === "string";

// Tower Prizes: a Pokémon costs its listed price and is built by the server
{
  const blob = { bag: { "Tower Token": 40_500 }, party: [], storage: [] };
  const r: any = buyFromTokenShop(blob, "battleTowerPrizeShop", "Zygarde", ctx);
  ok(!failed(r) && r.cost === 40_000 && r.balance === 500, "Zygarde costs 40,000 tokens");
  ok(r.mon?.species === "zygarde" && r.mon?.level === 40 && !!r.mon?.uid && r.mon?.catcher === "Red", "a legendary arrives server-built at Lv40");
  ok((r.patch.bag as any)["Tower Token"] === 500 && (r.patch.party as any[]).length === 1, "the patch charges and delivers");
  ok(blob.bag["Tower Token"] === 40_500 && blob.party.length === 0, "the stored save isn't touched until the caller persists");
}

// Refusals
{
  ok(failed(buyFromTokenShop({ bag: { "Tower Token": 39_999 } }, "battleTowerPrizeShop", "Zygarde", ctx)), "one token short is refused");
  ok(failed(buyFromTokenShop({ bag: {} }, "battleTowerPrizeShop", "Growlithe", ctx)), "no tokens at all is refused");
  ok(failed(buyFromTokenShop({ bag: { "Tower Token": 99_999 } }, "battleTowerPrizeShop", "Mewtwo", ctx)), "an item not on the shelf is refused");
  ok(failed(buyFromTokenShop({ bag: { "Tower Token": 99_999 } }, "nosuchshop", "Zygarde", ctx)), "an unknown shop is refused");
  ok(failed(buyFromTokenShop({ bag: { "Tower Token": 99_999 } }, "constructor", "Zygarde", ctx)), "a prototype key isn't a shop");
  ok(failed(buyFromTokenShop({ money: 9e9, bag: {} }, "pokemart", "Potion", ctx)), "a ₽ mart isn't a token shop");
  ok(failed(buyFromTokenShop({ bag: { "Casino Token": 99_999_999 } }, "battleTowerPrizeShop", "Zygarde", ctx)), "the wrong currency doesn't count");
}

// The PP Shop spends the server-owned balance, which is the bug this replaces
{
  const shops = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json"), "utf8"));
  const pp = shops.find((s: any) => s.id === "ppShop");
  const it = pp.items[0];
  const r: any = buyFromTokenShop({ pp: it.cost + 7, bag: {} }, "ppShop", it.name, ctx);
  ok(!failed(r) && r.patch.pp === 7 && r.coin === null, "PP are actually deducted");
  ok(failed(buyFromTokenShop({ pp: it.cost - 1, bag: {} }, "ppShop", it.name, ctx)), "too few PP is refused");

  // Everything on every token shop's shelf can be delivered
  let items = 0, bad: string[] = [];
  for (const s of shops) {
    if (s.currency !== "pp" && !CURRENCY_ITEM[s.currency]) continue;
    for (const i of s.items) {
      items++;
      const blob = s.currency === "pp" ? { pp: i.cost, bag: {} } : { bag: { [CURRENCY_ITEM[s.currency]]: i.cost } };
      const res: any = buyFromTokenShop(blob, s.id, i.name, ctx);
      if (failed(res) || (i.type === "pokemon" ? !res.mon : !res.item)) bad.push(`${s.id}/${i.name}`);
    }
  }
  ok(items > 100, `checked the token shelves (${items} items)`);
  ok(bad.length === 0, "every token-shop item delivers: " + bad.join(", "));
}

// Levels, overflow, and rolls
{
  const r: any = buyFromTokenShop({ bag: { "Tower Token": 50 } }, "battleTowerPrizeShop", "Growlithe", ctx);
  ok(r.mon?.level === 5 && r.legendary === false, "an ordinary shop Pokémon is Lv5");
  const shops = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json"), "utf8"));
  const prize = shops.find((s: any) => s.id === "casinoPrizeShop").items.find((i: any) => i.type === "pokemon");
  const c: any = buyFromTokenShop({ bag: { "Casino Token": prize.cost } }, "casinoPrizeShop", prize.name, ctx);
  ok(c.mon?.level === 15, "a Prize Corner Pokémon is Lv15");

  const six = Array.from({ length: 6 }, () => ({ species: "pikachu", hp: 1 }));
  const full: any = buyFromTokenShop({ bag: { "Tower Token": 50 }, party: six, storage: [] }, "battleTowerPrizeShop", "Growlithe", ctx);
  ok((full.patch.party as any[]).length === 6 && (full.patch.storage as any[]).length === 1, "a full party overflows to the PC");

  ok((buyFromTokenShop({ bag: { "Tower Token": 50 } }, "battleTowerPrizeShop", "Growlithe", { ...ctx, rnd: always }) as any).shiny === true, "the server rolls the shiny");
  // Synchronize on the lead: 26% for a bought Pokemon, 63% for a bought Legendary (the original's)
  const syncer = (hp: number) => [{ species: "abra", ability: "Synchronize", nature: "Timid", hp }];
  const buy = (name: string, roll: number, hp = 1): any => buyFromTokenShop({ bag: { "Tower Token": 50_000 }, party: syncer(hp), storage: [] }, "battleTowerPrizeShop", name, { ...ctx, rnd: () => roll });
  ok(buy("Zygarde", 0.62).mon?.nature === "Timid", "a bought Legendary takes the lead's nature on a roll under 63%");
  ok(buy("Growlithe", 0.25).mon?.nature === "Timid", "an ordinary one on a roll under 26%");
  let off = 0; for (let i = 0; i < 40; i++) { if (buy("Zygarde", 0.64).mon?.nature === "Timid") off++; if (buy("Growlithe", 0.27).mon?.nature === "Timid") off++; if (buy("Zygarde", 0.1, 0).mon?.nature === "Timid") off++; }
  ok(off < 30, `over those rolls, or with the lead fainted, the nature is its own (${off} chance matches of 120)`);
  const m: any = buyFromTokenShop({ bag: { "Tower Token": 10_000 } }, "battleTowerPrizeShop", "Zygarde Mount", { ...ctx, rnd: always });
  ok(typeof m.item === "string" && m.item.includes("Zygarde Mount"), "a mount is delivered as an item");
}

// Buying several of one item at once
{
  const bag = () => ({ bag: { "Elite Token": 100 }, party: [], storage: [] });
  const r: any = buyFromTokenShop(bag(), "eliteShop", "Cleanse Tag", ctx, 7);
  ok(!failed(r) && r.cost === 70 && r.balance === 30 && r.qty === 7 && r.gave["Cleanse Tag"] === 7, "7 at once: 7 prices charged, 7 delivered");
  ok(r.patch.bag["Cleanse Tag"] === 7 && r.patch.bag["Elite Token"] === 30, "the bag holds them and the tokens that are left");
  ok(failed(buyFromTokenShop(bag(), "eliteShop", "Cleanse Tag", ctx, 11)), "more than the tokens cover is refused");
  const all: any = buyFromTokenShop(bag(), "eliteShop", "Cleanse Tag", ctx, 10);
  ok(!failed(all) && all.balance === 0 && !("Elite Token" in all.patch.bag && all.patch.bag["Elite Token"] > 0), "exactly what the tokens cover goes through");
  for (const bad of [0, -3, 100, 1.5, NaN, Infinity, "abc" as any]) {
    const b: any = buyFromTokenShop({ bag: { "Elite Token": 1e9 } }, "eliteShop", "Cleanse Tag", ctx, bad);
    ok(bad === 1.5 ? (!failed(b) && b.qty === 1) : failed(b), `an amount of ${bad} ${bad === 1.5 ? "counts as 1" : "is refused"}`);
  }
  const one: any = buyFromTokenShop(bag(), "eliteShop", "Cleanse Tag", ctx);
  ok(!failed(one) && one.cost === 10 && one.gave["Cleanse Tag"] === 1 && one.item === "Cleanse Tag", "no amount means one, as before");
  const mon: any = buyFromTokenShop({ bag: { "Tower Token": 500_000 }, party: [], storage: [] }, "battleTowerPrizeShop", "Zygarde", ctx, 5);
  ok(!failed(mon) && mon.cost === 40_000 && mon.patch.party.length === 1, "a Pokémon is always one, whatever amount is sent");
  const mounts: any = buyFromTokenShop({ bag: { "Tower Token": 500_000 } }, "battleTowerPrizeShop", "Zygarde Mount", { ...ctx, rnd: always }, 3);
  const total = Object.values(mounts.gave as Record<string, number>).reduce((x, y) => x + y, 0);
  ok(!failed(mounts) && total === 3, "3 mounts: 3 delivered, each with its own shiny roll");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
