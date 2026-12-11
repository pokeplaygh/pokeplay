// Credits — run with: npx tsx src/credits.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// saves and the used-payments file go to a throwaway directory
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-credits-"));
const { CREDIT_PACKS, CREDIT_VOUCHER, VOUCHER_CREDITS, creditCost } = await import("@pn/shared");
const { buyWithCredits, creditPrice, creditsOf, processCreditPurchase, redeemVoucher } = await import("./playbuy.js");
const { getSave, updateSave } = await import("./saves.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// Prices
{
  ok(creditCost(5) === 500 && creditCost(0.9) === 90 && creditCost(15) === 1500 && creditCost(1) === 100, "100 Credits to the dollar: $5 is 500");
  ok(CREDIT_PACKS.every((p) => p > 0 && p % 100 === 0) && VOUCHER_CREDITS === 100 && CREDIT_VOUCHER === "100 Credit Voucher", "packs are whole dollars; a voucher is 100");
  ok(creditsOf(null) === 0 && creditsOf({ credits: 250 }) === 250 && creditsOf({ credits: -5 }) === 0 && creditsOf({ credits: "x" }) === 0 && creditsOf({ credits: 12.9 }) === 12, "a balance is a whole number, never below zero");
}

// A voucher
{
  const r = redeemVoucher({ credits: 40 }, { [CREDIT_VOUCHER]: 2, Potion: 3 });
  ok(!("error" in r) && r.credits === 140 && r.patch.bag[CREDIT_VOUCHER] === 1 && r.patch.bag.Potion === 3, "one voucher out of the bag, 100 Credits in");
  const last = redeemVoucher({ credits: 140 }, { [CREDIT_VOUCHER]: 1 });
  ok(!("error" in last) && last.credits === 240 && !(CREDIT_VOUCHER in last.patch.bag), "the last one leaves no empty stack");
  const none = redeemVoucher({ credits: 5 }, { Potion: 1 });
  ok("error" in none && none.error === "You have no 100 Credit Voucher.", "none to use: refused, nothing changes");
  const big = redeemVoucher({ credits: 10 }, { "5000 Credit Voucher": 1, [CREDIT_VOUCHER]: 1 }, "5000 Credit Voucher");
  ok(!("error" in big) && big.credits === 5010 && big.worth === 5000 && !("5000 Credit Voucher" in big.patch.bag) && big.patch.bag[CREDIT_VOUCHER] === 1, "a 5000 Credit Voucher is worth 5,000, and only it is taken");
  ok("error" in redeemVoucher({ credits: 10 }, { Potion: 5, constructor: 1 } as any, "Potion") && "error" in redeemVoucher({}, { constructor: 1 } as any, "constructor"), "nothing else can be used as a voucher");
}

// Spending in the PokePlay Shop
{
  const item = "Mystery Box", usd = creditPrice(item);
  ok(usd === 0.9 && creditPrice("Not A Thing") === null, "the shop's own prices are the server's");
  const W = "WalletCreditsTest1111111111111111111111111";
  updateSave(W, { credits: 50, itemBox: { items: [], pokemon: [] } });
  const poor = buyWithCredits(W, item);
  ok(poor.error === "Mystery Box costs 90 Credits. You have 50." && creditsOf(getSave(W)) === 50, "too few Credits: refused, balance untouched");
  updateSave(W, { credits: 250 });
  const b = buyWithCredits(W, item);
  ok(b.ok === true && b.credits === 160 && creditsOf(getSave(W)) === 160, "90 Credits taken");
  ok(b.delivered === item && b.itemBox?.items.find((r) => r.name === item)?.qty === 1 && (getSave(W) as any).itemBox.items[0].name === item, "and the item is in the Item Box");
  buyWithCredits(W, item);
  ok(creditsOf(getSave(W)) === 70 && (getSave(W) as any).itemBox.items[0].qty === 2 && !!buyWithCredits(W, item).error, "again, and then the Credits have run out");
  ok(buyWithCredits(W, "Not A Thing").error === "That item isn't sold in the PokePlay Shop." && !!buyWithCredits("", item).error, "only shop items, only for a signed-in wallet");

  // buying Credits: everything refused before a payment is even looked up
  ok((await processCreditPurchase(W, "", 500)).error === "Missing payment signature.", "a pack needs a payment");
  ok((await processCreditPurchase(W, "sig", 123)).error === "That is not a Credit pack." && (await processCreditPurchase(W, "sig", -100)).error === "That is not a Credit pack.", "and must be one of the packs");
  ok(!!(await processCreditPurchase("", "sig", 500)).error && creditsOf(getSave(W)) === 70, "nothing is added without a checked payment");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
