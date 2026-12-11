// Stage 3f slice ③ (shadow monitor) — run with: npx tsx src/shadow.test.ts
process.env.PP_SHADOW = "1"; // enable the gated shadow for the lifecycle tests
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { diffInventories, seedShadow, shadowApply, shadowCheck, shadowConsume, shadowWatch, dropShadow, SETTLE_MS } from "./shadow.js";
import { type Inventory } from "./inventory.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (sp: string, lvl = 20, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] }, ...over });
const blob = (i: Inventory) => structuredClone(i); // a save-blob-shaped copy

// === diffInventories — pure comparison ====================================
{
  const a = mon("pikachu"), b = mon("bulbasaur");
  const s = inv({ party: [a, b], bag: { Potion: 2 } });
  const c = inv({ party: [a, b], bag: { Potion: 2 } });
  ok(diffInventories(s, c).length === 0, "identical inventories → no divergence");
}
// Pokémon are matched by uid, so a reorder is not six field mismatches: it is one line about order
// (the client now sends party:move, so the two sides are expected to agree on it).
{
  const a = mon("pikachu"), b = mon("bulbasaur");
  const s = inv({ party: [a, b] });
  const c = inv({ party: [{ ...b }, { ...a }] }); // reordered, SAME uids
  const od = diffInventories(s, c);
  ok(od.length === 1 && od[0].startsWith("party order"), "reordered but same uids + contents → one order line, no field noise");
  // field-level pinpoint: one mon's HP differs → reported with the field
  const d = diffInventories(inv({ party: [a] }), inv({ party: [{ ...a, hp: a.hp - 5 }] }));
  ok(d.length === 1 && d[0].includes("hp") && d[0].includes(a.name), "a field difference names the mon + field");
}
// bag mismatch caught
{
  const d = diffInventories(inv({ bag: { Potion: 3 } }), inv({ bag: { Potion: 2 } }));
  ok(d.length === 1 && d[0].includes("Potion") && d[0].includes("3") && d[0].includes("2"), "bag count mismatch is reported");
}
// party content mismatch caught (the SAME mon, leveled — shared uid)
{
  const base = mon("charmander", 10);
  const leveled = { ...base, level: 11, exp: 11 ** 3 };
  const d = diffInventories(inv({ party: [base] }), inv({ party: [leveled] }));
  ok(d.length === 1 && d[0].includes("level"), "a party content difference is reported with the field");
}
// itemBox mismatch caught
{
  ok(diffInventories(inv({ itemBox: { items: [{ name: "Nugget", qty: 1 }], pokemon: [] } }), inv()).length === 1, "itemBox.items difference is reported");
}

// === lifecycle: seed → apply intent → check ===============================
{
  const wallet = "W1";
  const hurt = mon("snorlax", 30, { hp: 10 });
  const start = inv({ party: [hurt], bag: { Potion: 2 } });
  seedShadow(wallet, blob(start));
  // server advances its shadow by the SAME intent the client performed
  shadowApply(wallet, { kind: "item:use", uid: hurt.uid!, item: "Potion" });
  // client's resulting save = the SAME mon, healed (clone preserves IVs/nature/etc.)
  const clientAfter = inv({ party: [{ ...hurt, hp: 30 }], bag: { Potion: 1 } });
  ok(shadowCheck(wallet, blob(clientAfter)).length === 0, "shadow agrees with the client after a mirrored intent");
  dropShadow(wallet);
}
// lifecycle: an UNMIRRORED client change → divergence flagged
{
  const wallet = "W2";
  const m = mon("pikachu", 20, { hp: 5 });
  seedShadow(wallet, blob(inv({ party: [m], bag: { Potion: 1 } })));
  // client healed but the server got NO intent → shadow still shows the hurt mon
  const clientAfter = inv({ party: [{ ...m, hp: 25 }], bag: {} });
  ok(shadowCheck(wallet, blob(clientAfter)).length > 0, "an unmirrored mutation shows up as divergence");
  // shadowCheck resynced to truth → a matching follow-up save is clean
  ok(shadowCheck(wallet, blob(clientAfter)).length === 0, "shadow resyncs to the client (no echoing divergence)");
  dropShadow(wallet);
}
// box intent lifecycle (the wired vertical slice)
{
  const wallet = "W3";
  const a = mon("pikachu"), b = mon("bulbasaur");
  seedShadow(wallet, blob(inv({ party: [a, b] })));
  shadowApply(wallet, { kind: "box:deposit", partyIndex: 1 }); // deposit bulbasaur
  const clientAfter = inv({ party: [a], storage: [b] });
  ok(shadowCheck(wallet, blob(clientAfter)).length === 0, "box:deposit mirrored → shadow agrees");
  dropShadow(wallet);
}

// === shadowWatch — the settled check the live server logs ==================
// A ball thrown: the client's save arrives BEFORE the message that spends it on the server.
{
  const wallet = "W4", t = 1_000_000;
  seedShadow(wallet, blob(inv({ bag: { "Poke Ball": 10 } })));
  const after = blob(inv({ bag: { "Poke Ball": 9 } }));
  ok(shadowWatch(wallet, after, { now: t }).length === 0, "a save that is ahead of the server is not reported at once");
  shadowConsume(wallet, "Poke Ball");
  ok(shadowWatch(wallet, after, { now: t + 3000 }).length === 0, "…and not afterwards either, once the server has caught up");
  ok(shadowWatch(wallet, after, { now: t + SETTLE_MS * 3 }).length === 0, "…however long it then stays agreed");
  dropShadow(wallet);
}
// The server is ahead (a finished battle's EXP) and the client's save catches up a moment later.
{
  const wallet = "W5", t = 2_000_000;
  const before = mon("charmander", 5), grown = { ...before, exp: before.exp + 13 };
  seedShadow(wallet, blob(inv({ party: [grown] }))); // the shadow already holds the grant
  ok(shadowWatch(wallet, blob(inv({ party: [before] })), { now: t }).length === 0, "a save that is behind the server is not reported at once");
  ok(shadowWatch(wallet, blob(inv({ party: [grown] })), { now: t + 3000 }).length === 0, "no mirror-image report when it catches up");
  dropShadow(wallet);
}
// Something the server never heard about is still reported: once, after the settle time.
{
  const wallet = "W6", t = 3_000_000;
  seedShadow(wallet, blob(inv({ bag: {} })));
  const kit = blob(inv({ bag: { Potion: 5 } }));
  ok(shadowWatch(wallet, kit, { now: t }).length === 0, "an unmirrored change waits out the settle time");
  ok(shadowWatch(wallet, kit, { now: t + SETTLE_MS - 1 }).length === 0, "…right up to it");
  const d = shadowWatch(wallet, kit, { now: t + SETTLE_MS });
  ok(d.length === 1 && d[0].includes("Potion"), "…then it is reported");
  ok(shadowWatch(wallet, kit, { now: t + SETTLE_MS * 5 }).length === 0, "…and only once");
  dropShadow(wallet);
}
// A mismatch that went away and came back starts its wait again.
{
  const wallet = "W7", t = 4_000_000;
  seedShadow(wallet, blob(inv({ bag: { Potion: 1 } })));
  const off = blob(inv({ bag: { Potion: 2 } })), same = blob(inv({ bag: { Potion: 1 } }));
  shadowWatch(wallet, off, { now: t });
  shadowWatch(wallet, same, { now: t + 5000 });
  ok(shadowWatch(wallet, off, { now: t + SETTLE_MS }).length === 0, "a mismatch that resolved and returned is new again");
  dropShadow(wallet);
}
// A save sent mid-battle is not compared, and doesn't start anything's wait.
{
  const wallet = "W8", t = 5_000_000;
  const m = mon("pikachu", 20);
  seedShadow(wallet, blob(inv({ party: [m] })));
  const hurt = blob(inv({ party: [{ ...m, hp: 3 }] }));
  ok(shadowWatch(wallet, hurt, { inBattle: true, now: t }).length === 0, "mid-battle HP is not a divergence");
  ok(shadowWatch(wallet, hurt, { inBattle: true, now: t + SETTLE_MS * 2 }).length === 0, "…for as long as the battle lasts");
  ok(shadowWatch(wallet, hurt, { now: t + SETTLE_MS * 2 }).length === 0, "…and the wait only starts once it is over");
  ok(shadowWatch(wallet, hurt, { now: t + SETTLE_MS * 3 }).length === 1, "HP the server never learned of is then reported");
  dropShadow(wallet);
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
