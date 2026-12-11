// Seeing an item go before applying its effect — run with: npx tsx src/itemuse.test.ts
import { itemDef } from "./gamedata.js";
import { BLESSING_ITEMS, BOOST_ITEM, PORTABLE_PC, USE_WINDOW_MS, UseCredits, bombItem, isServerUsed, takeAnyForUse, takeForUse } from "./itemuse.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const T = 1_000_000;

// The names are real items, and they are the ones watched
const names = [...Object.values(BOOST_ITEM), ...Object.values(BLESSING_ITEMS).flat(), bombItem(false), bombItem(true), PORTABLE_PC];
ok(names.every((n) => !!itemDef(n)), `every server-used item exists (${names.filter((n) => !itemDef(n)).join(", ") || "all found"})`);
ok(names.every(isServerUsed), "…and is watched");
ok(isServerUsed("30 Day GM Ticket") && isServerUsed("30 Day GM Ticket (untradeable)") && isServerUsed("1 Year GM Ticket"), "GM Tickets are watched, untradeable ones too");
ok(!isServerUsed("Potion") && !isServerUsed("GM Ticket") && !isServerUsed(""), "a Potion is not");

// Nothing held, nothing saved: refused
let c = new UseCredits();
ok(takeForUse(c, "s", {}, "Honey", T) === null, "no Honey anywhere: refused");
ok(takeForUse(c, "s", null, "Honey", T) === null && takeForUse(c, "s", { Honey: 0 }, "Honey", T) === null, "no save, or a count of 0: refused");
ok(takeForUse(c, "s", { Honey: 3 }, "", T) === null, "no item named: refused");

// The usual order: the client's save removed it, then the message came
c = new UseCredits();
c.noteSave("s", { Honey: 2, Potion: 5 }, { Honey: 1, Potion: 4 }, T, isServerUsed);
let got = takeForUse(c, "s", { Honey: 1, Potion: 4 }, "Honey", T + 50);
ok(!!got && got.bag === undefined, "a save that dropped one Honey covers one use, and the stored bag is left alone");
got = takeForUse(c, "s", { Honey: 1, Potion: 4 }, "Honey", T + 60);
ok(!!got && got.bag?.Honey === undefined && got.bag?.Potion === 4, "a second use has no credit left, so it comes out of the stored bag");
ok(takeForUse(c, "s", {}, "Honey", T + 70) === null, "and a third, with nothing stored, is refused");
ok(takeForUse(c, "s", {}, "Potion", T + 70) === null, "a Potion leaving the bag is not a credit for anything");

// Credits are per item, per session, and short-lived
c = new UseCredits();
c.noteSave("s", { Honey: 1 }, {}, T, isServerUsed);
ok(takeForUse(c, "s", {}, "Shiny Lure", T) === null, "a Honey credit doesn't pay for a Shiny Lure");
ok(takeForUse(c, "other", {}, "Honey", T) === null, "nor for someone else's Honey");
ok(takeForUse(c, "s", {}, "Honey", T + USE_WINDOW_MS + 1) === null, "and it expires");
c.noteSave("s", { Honey: 1 }, {}, T, isServerUsed);
ok(!!takeForUse(c, "s", {}, "Honey", T + USE_WINDOW_MS), "…but is good right up to the window");

// Counts
c = new UseCredits();
c.noteSave("s", { "Item Bomb": 5 }, { "Item Bomb": 2 }, T, isServerUsed);
ok([1, 2, 3].every(() => !!takeForUse(c, "s", {}, "Item Bomb", T + 1)) && takeForUse(c, "s", {}, "Item Bomb", T + 1) === null, "three left the bag: three uses, not four");
c = new UseCredits();
c.noteSave("s", { Honey: 1 }, { Honey: 4 }, T, isServerUsed);
ok(takeForUse(c, "s", {}, "Honey", T) === null, "a count that went UP is no credit");
c.noteSave("s", { Honey: "lots" as any }, {}, T, isServerUsed);
c.noteSave("s", null, { Honey: 1 }, T, isServerUsed);
c.noteSave("s", { Honey: 1 }, null, T, isServerUsed);
ok(takeForUse(c, "s", {}, "Honey", T) === null, "junk counts and missing bags are no credit");
c = new UseCredits();
c.noteSave("s", { Honey: 1 }, {}, T, isServerUsed);
c.drop("s");
ok(takeForUse(c, "s", {}, "Honey", T) === null, "leaving drops the credits");

// The stored bag is never changed in place
const stored = { Honey: 2 };
got = takeForUse(new UseCredits(), "s", stored, "Honey", T);
ok(stored.Honey === 2 && got?.bag?.Honey === 1, "taking from the stored bag returns a new one");

// Blessings: whichever of the kind's items the player used
c = new UseCredits();
c.noteSave("s", { "Christmas Blessing": 1 }, {}, T, isServerUsed);
let any = takeAnyForUse(c, "s", {}, BLESSING_ITEMS.world, T);
ok(any?.item === "Christmas Blessing", "a world blessing is paid for by the Christmas Blessing that left the bag");
any = takeAnyForUse(c, "s", { "Halloween Blessing": 1 }, BLESSING_ITEMS.world, T);
ok(any?.item === "Halloween Blessing" && !!any.bag && !("Halloween Blessing" in any.bag), "…or by one still in the stored bag");
ok(takeAnyForUse(c, "s", { "Drop Rate Blessing": 1 }, BLESSING_ITEMS.world, T) === null, "a Drop Rate Blessing doesn't pay for a world blessing");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
