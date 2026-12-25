// The Credit Shop editor (creditcfg.ts): run with: npx tsx src/creditshop.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-creditshop-"));
process.env.PP_DATA_DIR = dir;
const { cleanCreditShop, setCreditShop, creditShop, creditShopOverride, originalCreditItems, _resetCreditCfg, ORIGINAL_CATS, creditStockProblem } = await import("./creditcfg.js");
const { buyWithCredits, creditPrice, creditSeason, creditsOf } = await import("./playbuy.js");
const { getSave, updateSave } = await import("./saves.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const err = (x: unknown) => (x && typeof x === "object" && "error" in x ? String((x as any).error) : "");

// ── Nothing saved: the game's own shop ──
const orig = creditShop();
ok(!orig.edited && orig.cats.length === 4 && orig.items.length === originalCreditItems().length && orig.items.length > 200, "nothing saved: the original four tabs and stock");
ok(creditShopOverride() === null && creditPrice("Mystery Box") === 0.9 && creditSeason("Lucky Egg") === "easter", "prices and event stock come from shops.json");

// ── What the editor may save ──
const cats = [...ORIGINAL_CATS, { id: "xmas", label: "Christmas Specials" }];
const good = { cats, items: [
  { name: "Rare Candy", credits: 250, category: "xmas" },
  { name: "Mystery Box", credits: 120, category: "default", description: "A box." },
  { name: "Leftovers", credits: 999, category: "event", season: "christmas" },
  { name: "Cowboy Hat", credits: 300, category: "deco" }, // sold in the original shop, though not in the item list
] };
ok(err(cleanCreditShop({ cats: [], items: [] })) === "The shop needs at least one tab.", "at least one tab");
ok(/two tabs called/.test(err(cleanCreditShop({ cats: [{ label: "A" }, { label: "a" }], items: [] }))), "no two tabs with one name");
ok(/can't be used/.test(err(cleanCreditShop({ cats: [{ label: "Event" }], items: [] }))), "the Event tab's name is taken");
ok(/isn't an item/.test(err(cleanCreditShop({ cats, items: [{ name: "Not A Thing", credits: 5, category: "default" }] }))), "only real items");
ok(/twice/.test(err(cleanCreditShop({ cats, items: [{ name: "Potion", credits: 5, category: "default" }, { name: "Potion", credits: 6, category: "deco" }] }))), "each item once (it is bought by name)");
ok(/price from 1/.test(err(cleanCreditShop({ cats, items: [{ name: "Potion", credits: 0, category: "default" }] }))), "a price of at least 1 Credit");
ok(/doesn't exist/.test(err(cleanCreditShop({ cats, items: [{ name: "Potion", credits: 5, category: "nope" }] }))), "only into a tab that exists");
ok(/pick which event/.test(err(cleanCreditShop({ cats, items: [{ name: "Potion", credits: 5, category: "event" }] }))), "an event item names its event");
const c = cleanCreditShop(good);
ok(!err(c), `a good shop is accepted ${err(c)}`);
if (!err(c)) {
  const s = c as Exclude<typeof c, { error: string }>;
  ok(s.cats[4].id === "xmas" && s.items[0].cost === 2.5 && s.items[1].description === "A box.", "prices are stored in dollars, the tab and text kept");
  ok(!("description" in s.items[0]), "an item with no text keeps none (the shop card shows just its name and price)");
  ok(s.items[2].season === "christmas" && !("season" in s.items[0]), "only event items carry an event");
  ok(!err(cleanCreditShop({ cats: [{ label: "Christmas Specials!" }], items: [] })) && (cleanCreditShop({ cats: [{ label: "Christmas Specials!" }], items: [] }) as any).cats[0].id === "christmas-specials", "a new tab without an id gets one from its name");

  // ── Saved: the shop and its prices change, for buying too ──
  setCreditShop(s);
  ok(creditShop().edited && creditShop().cats.length === 5 && creditShop().items.length === 4, "saved");
  ok(creditPrice("Rare Candy") === 2.5 && creditPrice("Mystery Box") === 1.2 && creditPrice("7 Day GM Ticket") === null, "the server charges the new prices, and no longer sells what was taken out");
  ok(creditSeason("Leftovers") === "christmas" && creditSeason("Lucky Egg") === null, "event stock follows the edit");
  const W = "WalletCreditShopTest111111111111111111111111";
  updateSave(W, { credits: 300, itemBox: { items: [], pokemon: [] } });
  const b = buyWithCredits(W, "Rare Candy");
  ok(b.ok === true && creditsOf(getSave(W)) === 50 && b.delivered === "Rare Candy", "a new item is bought for its new price (250 Credits)");
  ok(buyWithCredits(W, "7 Day GM Ticket").error === "That item isn't sold in the PokePlay Shop.", "a removed item can't be bought");
  ok(fs.existsSync(path.join(dir, "creditshop.json")), "kept on disk");
  _resetCreditCfg();
  ok(creditShop().edited && creditPrice("Rare Candy") === 2.5, "and still there after a restart");

  // ── Back to the original ──
  setCreditShop(null);
  _resetCreditCfg();
  ok(!creditShop().edited && creditPrice("Rare Candy") === null && creditPrice("7 Day GM Ticket") === 5 && !fs.existsSync(path.join(dir, "creditshop.json")), "the original stock again, file gone");
}

// Limited time and limited amount (2026-12-17).
{
  const cats = [{ id: "misc", label: "Misc" }];
  const now = Date.now();
  const mk = (extra: Record<string, unknown>, prev: any = null) => cleanCreditShop({ cats, items: [{ name: "Rare Candy", credits: 10, category: "misc", ...extra }] }, prev, now);
  ok(/future/.test(err(mk({ until: now - 1000 }))), "a sale can't be set to end in the past");
  ok(/whole number/.test(err(mk({ left: 1.5 }))) && /whole number/.test(err(mk({ left: -1 }))), "the amount is a whole number, 0 or more");
  const lim = mk({ until: now + 3600_000, left: 2 }) as any;
  ok(lim.items[0].until === now + 3600_000 && lim.items[0].left === 2 && !("until" in (mk({}) as any).items[0]) && !("left" in (mk({}) as any).items[0]), "both limits are kept; an item without them has none");
  setCreditShop(lim);
  const W = "WalletCreditLimitTest11111111111111111111111";
  updateSave(W, { credits: 100, itemBox: { items: [], pokemon: [] } });
  const b1 = buyWithCredits(W, "Rare Candy"), b2 = buyWithCredits(W, "Rare Candy"), b3 = buyWithCredits(W, "Rare Candy");
  ok(b1.ok === true && b1.limited === true && b2.ok === true && creditShop().items[0].left === 0, "each purchase takes one off the amount left");
  ok(b3.error === "Rare Candy is sold out." && creditsOf(getSave(W)) === 80 && (getSave(W) as any).itemBox.items[0].qty === 2, "sold out: refused, and nothing is charged");
  _resetCreditCfg();
  ok(creditShop().items[0].left === 0, "what is left survives a restart");
  // The editor saving with the number it was shown (2) does not put back what was sold meanwhile.
  const again = mk({ until: now + 3600_000, left: 2, leftWas: 2 }, creditShopOverride()) as any;
  ok(again.items[0].left === 0, "an amount the editor did not change keeps what is left now");
  const restock = mk({ until: now + 3600_000, left: 5, leftWas: 2 }, creditShopOverride()) as any;
  ok(restock.items[0].left === 5, "a changed amount restocks");
  setCreditShop(restock);
  ok(creditStockProblem("Rare Candy", now) === null && creditStockProblem("Rare Candy", now + 3600_000) === "Rare Candy is no longer on sale.", "after its end it is no longer sold");
  const kept = cleanCreditShop({ cats, items: [{ name: "Rare Candy", credits: 10, category: "misc", until: now + 3600_000, left: 5, leftWas: 5 }] }, creditShopOverride(), now + 7200_000);
  ok(!("error" in kept), "an item whose sale already ended can stay in a later save");
  setCreditShop(null); _resetCreditCfg();
}

// Audit 2026-12-17: a voucher can't be priced under the Credits it gives.
{
  const cats = [{ id: "misc", label: "Misc" }];
  const cheap = cleanCreditShop({ cats, items: [{ name: "500 Credit Voucher", credits: 499, category: "misc" }] });
  ok("error" in cheap && /can't cost less/.test(cheap.error), "a 500 Credit Voucher for 499 Credits is refused");
  const fair = cleanCreditShop({ cats, items: [{ name: "500 Credit Voucher", credits: 500, category: "misc" }] });
  ok(!("error" in fair), "…and for 500 it is fine");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
