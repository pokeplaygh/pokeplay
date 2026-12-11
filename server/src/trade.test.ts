// Stage 3e verification — run with: npx tsx src/trade.test.ts
// Server-authoritative trading + marketplace. Focus = the SECURITY invariants:
// no duplication, no theft, atomicity, ownership-at-execution, escrow, fee math.
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { type Inventory, type ItemBox } from "./inventory.js";
import { TradeSession, executeTrade, emptyOffer } from "./trade.js";
import { Market } from "./market.js";
import { sellerProceeds, MARKET_FEE } from "./economy.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const mon = (sp: string, lvl = 20): SrvMon => buildCaughtMon(sp, lvl, false, "Red")!;
const box = (): ItemBox => ({ items: [], pokemon: [] });
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: box(), ...over });
// Census of every Pokémon + item across two whole accounts — to prove conservation.
const census = (...invs: Inventory[]) => {
  let mons = 0, items = 0;
  for (const v of invs) {
    mons += v.party.length + v.storage.length + v.itemBox.pokemon.length;
    for (const n of Object.values(v.bag)) items += n;
    for (const r of v.itemBox.items) items += r.qty;
  }
  return { mons, items };
};

// === TRADE: happy path (Pokémon ⇄ Pokémon + items) =========================
{
  const pika = mon("pikachu"), char = mon("charmander");
  const A = inv({ party: [pika], bag: { "Ultra Ball": 5 } });
  const B = inv({ party: [char], bag: { "Rare Candy": 2 } });
  const before = census(A, B);
  const t = new TradeSession("A", A, "B", B);
  ok(t.offerPokemon("A", pika).ok, "A offers Pikachu");
  ok(t.offerItem("A", "Ultra Ball", 2).ok, "A offers 2 Ultra Balls");
  ok(t.offerPokemon("B", char).ok, "B offers Charmander");
  ok(t.confirm("A").ok && t.state === "open", "A confirms, trade still open (B hasn't)");
  const r = t.confirm("B");
  ok(r.ok && r.executed === true && t.state === "done", "B confirms → trade executes");
  ok(B.itemBox.pokemon.includes(pika) && A.itemBox.pokemon.includes(char), "Pokémon delivered to each other's Item Box");
  ok(B.itemBox.items.find((i) => i.name === "Ultra Ball")?.qty === 2, "2 Ultra Balls delivered to B's Item Box");
  ok(A.party.length === 0 && B.party.length === 0, "offered Pokémon left both parties");
  ok((A.bag["Ultra Ball"] ?? 0) === 3, "A's remaining Ultra Balls = 3");
  const after = census(A, B);
  ok(after.mons === before.mons && after.items === before.items, "CONSERVATION: nothing created or destroyed");
}

// === TRADE: any change resets BOTH confirmations (anti-bait) ===============
{
  const a1 = mon("bulbasaur"), b1 = mon("squirtle"), bait = mon("mewtwo");
  const A = inv({ party: [a1] }), B = inv({ party: [b1, bait] });
  const t = new TradeSession("A", A, "B", B);
  t.offerPokemon("A", a1); t.offerPokemon("B", b1);
  t.confirm("A"); t.confirm("B"); // would normally execute — but check the bait flow instead
  // redo cleanly: confirm A, then B sneaks in a change, must not auto-complete on A's stale confirm
  const A2 = inv({ party: [mon("bulbasaur")] }), B2 = inv({ party: [mon("squirtle")] });
  const mA = A2.party[0], mB = B2.party[0];
  const t2 = new TradeSession("A", A2, "B", B2);
  t2.offerPokemon("A", mA); t2.offerPokemon("B", mB);
  ok(t2.confirm("A").ok, "A confirms");
  t2.unofferPokemon("B", mB); t2.offerPokemon("B", mB); // B fiddles with the offer
  const r = t2.confirm("B"); // only B is confirmed now (A was reset)
  ok(r.ok && !r.executed && t2.state === "open", "B's change reset A's confirm → no execution");
  ok(t2.confirm("A").executed === true, "after A re-confirms, it completes");
}

// === TRADE: can't offer what you don't own ================================
{
  const A = inv({ bag: { "Potion": 1 } }), B = inv();
  const t = new TradeSession("A", A, "B", B);
  ok(!t.offerItem("A", "Potion", 5).ok, "can't offer more items than you hold");
  ok(!t.offerItem("A", "Master Ball", 1).ok, "can't offer an item you don't have");
  ok(!t.offerPokemon("A", mon("mew")).ok, "can't offer a Pokémon you don't own");
}

// === TRADE: ownership re-checked at EXECUTION (offer then spend) ===========
{
  const p = mon("dratini");
  const A = inv({ party: [p], bag: { "Nugget": 1 } });
  const B = inv({ party: [mon("magikarp")] });
  const offerA = { items: { "Nugget": 1 }, pokemon: [p] };
  const offerB = { items: {}, pokemon: [B.party[0]] };
  // A "spends" the nugget after offering (simulating a stale offer)
  delete A.bag["Nugget"];
  const r = executeTrade(A, offerA, B, offerB);
  ok(!r.ok && !r.executed, "stale offer (item gone) → trade rejected");
  ok(A.party.includes(p) && B.party.length === 1, "nothing moved on a rejected trade (atomic)");
}

// === TRADE: a Pokémon can't be offered twice (dupe attempt) ===============
{
  const p = mon("eevee");
  const A = inv({ party: [p] }), B = inv({ party: [mon("ditto")] });
  const offerA = { items: {}, pokemon: [p, p] }; // same object twice
  ok(!executeTrade(A, offerA, B, { items: {}, pokemon: [B.party[0]] }).ok, "offering the same Pokémon twice → rejected");
}

// === TRADE: self-trade + closed-session guards ============================
{
  let threw = false; try { new TradeSession("X", inv(), "X", inv()); } catch { threw = true; }
  ok(threw, "can't trade with yourself");
  const t = new TradeSession("A", inv({ party: [mon("abra")] }), "B", inv({ party: [mon("gastly")] }));
  t.cancel("A");
  ok(t.state === "cancelled" && !t.offerItem("A", "x", 1).ok && !t.confirm("A").ok, "a cancelled trade rejects further actions");
}

// === MARKETPLACE: list (escrow) → buy (deliver + fee) =====================
{
  const seller = inv({ bag: { "Ultra Ball": 3 } });
  const buyer = inv();
  const before = census(seller, buyer);
  const m = new Market();
  const lr = m.listItem("S", seller, "Ultra Ball", 3, 1000);
  ok(lr.ok && (seller.bag["Ultra Ball"] ?? 0) === 0, "listing ESCROWS the item out of the seller's bag");
  ok(m.open().length === 1, "listing is browsable");
  const buyerMoney = 5000;
  const r = m.buy("B", buyer, buyerMoney, lr.listing!.id);
  ok(r.ok && buyer.itemBox.items.find((i) => i.name === "Ultra Ball")?.qty === 3, "buy delivers goods to the buyer's Item Box");
  ok(r.buyerSpent === 1000 && r.sellerEarned === sellerProceeds(1000) && r.fee === 1000 - sellerProceeds(1000), "fee math: buyer pays full, seller nets price·(1−fee)");
  ok(r.sellerEarned === Math.floor(1000 * (1 - MARKET_FEE)), "seller earns 950 at a 5% fee");
  ok(m.open().length === 0, "a sold listing is removed");
  const after = census(seller, buyer);
  ok(after.items === before.items, "CONSERVATION: the listed items moved, none created");
}

// === MARKETPLACE: guards =================================================
{
  const m = new Market();
  const seller = inv({ party: [mon("gyarados", 40)] });
  const m3 = seller.party[0];
  const l = m.listPokemon("S", seller, m3, 5000);
  ok(l.ok && seller.party.length === 0, "listing a Pokémon escrows it out of the party");
  ok(!m.buy("S", seller, 99999, l.listing!.id).ok, "can't buy your own listing");
  ok(!m.buy("B", inv(), 100, l.listing!.id).ok, "can't buy without enough credits");
  // cancel returns the escrowed mon to the SELLER's Item Box
  const c = m.cancel(l.listing!.id, "S", seller);
  ok(c.ok && seller.itemBox.pokemon.includes(m3), "cancel returns the escrowed Pokémon to the seller's Item Box");
  ok(!m.cancel(l.listing!.id, "S", seller).ok, "can't cancel a gone listing");
  // bad prices
  const seller2 = inv({ bag: { "Potion": 1 } });
  ok(!m.listItem("S", seller2, "Potion", 1, 0).ok && !m.listItem("S", seller2, "Potion", 1, -5).ok, "price must be ≥ 1");
  ok((seller2.bag["Potion"] ?? 0) === 1, "a rejected listing escrows nothing");
}

// === MARKETPLACE: a listed item can't be double-sold =====================
{
  const m = new Market();
  const seller = inv({ bag: { "Nugget": 1 } });
  const l = m.listItem("S", seller, "Nugget", 1, 500);
  const b1 = inv();
  ok(m.buy("B1", b1, 1000, l.listing!.id).ok, "first buyer succeeds");
  ok(!m.buy("B2", inv(), 1000, l.listing!.id).ok, "second buyer fails — the listing is gone (no double-sell)");
  ok(b1.itemBox.items.length === 1, "only the first buyer got the good");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
