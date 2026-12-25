// Trading over the network: the offers (tradenet.ts). Run with: npx tsx src/tradenet.test.ts
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { type Inventory } from "./inventory.js";
import { emptyNetOffer, offerItem, offerMon, offerMoney, removeItem, removeMon, resolveOffer, settleTrade, offerView, offerIsEmpty, TRADE_MAX_MONS, tradePlaceOk, isPokemonCenter } from "./tradenet.js";
import { claimAchievements, owedKeyItems } from "./achievements.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const mon = (sp: string, lvl = 20): SrvMon => buildCaughtMon(sp, lvl, false, "Red")!;
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] }, ...over });
const census = (...invs: Inventory[]) => {
  let mons = 0, items = 0;
  for (const v of invs) {
    mons += v.party.length + v.storage.length + v.itemBox.pokemon.length;
    for (const n of Object.values(v.bag)) items += n;
    for (const r of v.itemBox.items) items += r.qty;
  }
  return { mons, items };
};

// offering
{
  const pika = mon("pikachu"), eevee = mon("eevee"), boxed = mon("rattata");
  const A = inv({ party: [pika, eevee], storage: [boxed], bag: { "Ultra Ball": 5, "IV Reset (untradeable)": 2 } });
  const o = emptyNetOffer();
  ok(offerItem(A, o, "Ultra Ball", 3) === null && o.items["Ultra Ball"] === 3, "an owned item goes into the offer");
  ok(offerItem(A, o, "Ultra Ball", 3) !== null && o.items["Ultra Ball"] === 3, "but not more of it than the bag holds");
  ok(offerItem(A, o, "Ultra Ball", 2) === null && o.items["Ultra Ball"] === 5, "adding again adds up");
  ok(offerItem(A, o, "IV Reset (untradeable)", 1) !== null, "an untradeable item is refused");
  ok(offerItem(inv({ bag: { "Old Rod": 1, "Old Pickaxe": 1 } }), emptyNetOffer(), "Old Rod", 1) !== null && offerItem(inv({ bag: { "Old Pickaxe": 1 } }), emptyNetOffer(), "Old Pickaxe", 1) !== null, "nor the Old Rod and Old Pickaxe, which are handed out again on load");
  ok(offerItem(A, o, "Master Ball", 1) !== null && offerItem(A, o, "Ultra Ball", 0) !== null && offerItem(A, o, "Ultra Ball", 1.5) !== null, "nor one that isn't owned, nor a bad quantity");
  ok(offerMon(A, o, pika.uid!) === null && o.mons.length === 1, "a party Pokémon goes into the offer by its uid");
  ok(offerMon(A, o, pika.uid!) !== null, "not twice");
  ok(offerMon(A, o, "no-such-uid") !== null, "nor one that isn't owned");
  ok(offerMon(A, o, eevee.uid!) !== null, "the last Pokémon in the party stays");
  ok(offerMon(A, o, boxed.uid!) === null, "a boxed one can go");
  removeMon(o, pika.uid!); removeItem(o, "Ultra Ball");
  ok(o.mons.length === 1 && !("Ultra Ball" in o.items), "things come back out");
  ok(offerMoney(500, o, 400) === null && o.money === 400 && offerMoney(500, o, 501) !== null && offerMoney(500, o, -1) !== null && o.money === 400, "money up to the balance");
  const holder = mon("snorlax"); (holder as any).heldItem = "IV Reset (untradeable)";
  const B = inv({ party: [mon("abra"), holder] });
  ok(offerMon(B, emptyNetOffer(), holder.uid!) !== null, "a Pokémon holding an untradeable item is refused");
  const many = Array.from({ length: TRADE_MAX_MONS + 1 }, () => mon("pidgey"));
  const C = inv({ party: [mon("abra")], storage: many }), oc = emptyNetOffer();
  ok(many.slice(0, TRADE_MAX_MONS).every((m) => offerMon(C, oc, m.uid!) === null) && offerMon(C, oc, many[TRADE_MAX_MONS].uid!) !== null, `${TRADE_MAX_MONS} Pokémon at most`);
}

// settling
{
  const pika = mon("pikachu"), char = mon("charmander");
  const A = inv({ party: [pika, mon("eevee")], bag: { "Ultra Ball": 5 } });
  const B = inv({ party: [char, mon("abra")], bag: { "Rare Candy": 2 } });
  const before = census(A, B);
  const oa = emptyNetOffer(), ob = emptyNetOffer();
  offerMon(A, oa, pika.uid!); offerItem(A, oa, "Ultra Ball", 2); offerMoney(1000, oa, 300);
  offerMon(B, ob, char.uid!); offerItem(B, ob, "Rare Candy", 1);
  ok("error" in settleTrade({ inv: A, money: 1000, offer: oa }, { inv: B, money: 50, offer: ob }), "nothing settles before both confirm");
  oa.confirmed = ob.confirmed = true;
  const r = settleTrade({ inv: A, money: 1000, offer: oa }, { inv: B, money: 50, offer: ob });
  ok(!("error" in r) && r.moneyA === 700 && r.moneyB === 350, "money changes hands");
  ok(B.itemBox.pokemon.includes(pika) && A.itemBox.pokemon.includes(char) && !A.party.includes(pika) && !B.party.includes(char), "the Pokémon land in each other's Item Box");
  ok(A.bag["Ultra Ball"] === 3 && B.itemBox.items.some((i) => i.name === "Ultra Ball" && i.qty === 2) && A.itemBox.items.some((i) => i.name === "Rare Candy" && i.qty === 1), "and so do the items");
  const after = census(A, B);
  ok(after.mons === before.mons && after.items === before.items, "nothing was created or lost");
}

// what was offered and then spent
{
  const pika = mon("pikachu");
  const A = inv({ party: [pika, mon("eevee")], bag: { "Ultra Ball": 5 } }), B = inv({ party: [mon("abra")], bag: { Potion: 1 } });
  const oa = emptyNetOffer(), ob = emptyNetOffer();
  offerItem(A, oa, "Ultra Ball", 5); offerMon(A, oa, pika.uid!); offerItem(B, ob, "Potion", 1);
  oa.confirmed = ob.confirmed = true;
  A.bag["Ultra Ball"] = 4; // one was thrown since
  let r = settleTrade({ inv: A, money: 0, offer: oa }, { inv: B, money: 0, offer: ob });
  ok("error" in r && B.bag.Potion === 1 && A.party.includes(pika) && !B.itemBox.items.length && !A.itemBox.items.length, "an item spent since the offer stops the whole trade; nothing moves");
  A.bag["Ultra Ball"] = 5;
  A.party.splice(A.party.indexOf(pika), 1); // released since
  r = settleTrade({ inv: A, money: 0, offer: oa }, { inv: B, money: 0, offer: ob });
  ok("error" in r && A.bag["Ultra Ball"] === 5 && B.bag.Potion === 1, "so does a Pokémon that has gone");
  A.party.push(pika);
  oa.money = 10;
  r = settleTrade({ inv: A, money: 5, offer: oa }, { inv: B, money: 0, offer: ob });
  ok("error" in r, "and money that has been spent");
  oa.money = 0;
  A.party.length = 0; A.party.push(pika); // the other one was deposited: pika is the last
  r = settleTrade({ inv: A, money: 0, offer: oa }, { inv: B, money: 0, offer: ob });
  ok("error" in r && A.party.includes(pika), "nor may the trade take the last Pokémon of a party");
  // a forged offer
  const forged = { ...emptyNetOffer(), mons: [pika.uid!, pika.uid!], confirmed: true };
  ok("error" in resolveOffer(A, 0, forged), "the same Pokémon twice is not an offer");
  ok("error" in resolveOffer(A, 0, { ...emptyNetOffer(), items: { "Ultra Ball": -3 } }), "nor a negative quantity");
  const e1 = emptyNetOffer(), e2 = emptyNetOffer(); e1.confirmed = e2.confirmed = true;
  ok(offerIsEmpty(e1) && "error" in settleTrade({ inv: A, money: 0, offer: e1 }, { inv: B, money: 0, offer: e2 }), "an empty trade does not settle");
  ok(offerView(A, { ...emptyNetOffer(), mons: ["gone"] }).mons.length === 0, "a view leaves out what is gone");
}

// the Castle Key for a Collector IV paid before the key was among its rewards
{
  const rules: any[] = [{ id: 32, requirement: 500, rewards: [{ item: "Castle Key", amount: 1 }, { item: "Honey", amount: 5 }] }, { id: 1, requirement: 1, rewards: [{ item: "Potion", amount: 1 }] }];
  ok(JSON.stringify(owedKeyItems({ achievementsClaimed: [32, 1] }, { Honey: 5 }, rules)) === JSON.stringify(["Castle Key"]), "an achievement paid without its key item still owes the key (and nothing else)");
  ok(owedKeyItems({ achievementsClaimed: [32] }, { "Castle Key": 1 }, rules).length === 0 && owedKeyItems({ achievementsClaimed: [1] }, {}, rules).length === 0, "not when the key is there, nor before the achievement is paid");
  ok(claimAchievements({ achievementsClaimed: [32] }, {}, rules).done.length === 0, "and the achievement itself is not paid twice");
}

// Where trades may happen (2026-12-16): same map, or both in a Pokémon Center.
{
  const names: Record<number, string> = { 1: "Pallet Town", 2: "Route 1", 10: "Viridian City Pokecenter", 11: "Pewter City Pokecenter", 20: "PVP Center", 21: "Clan War Center" };
  const at = (a: number, b: number) => tradePlaceOk(a, b, (n) => names[n]);
  ok(at(1, 1), "two trainers on the same map can trade");
  ok(!at(1, 2), "two trainers on different maps can't");
  ok(at(10, 11), "two trainers in DIFFERENT Pokémon Centers can trade");
  ok(at(10, 10), "and in the same one");
  ok(!at(10, 1), "one in a Pokémon Center and one outside can't");
  ok(!at(20, 21) && !at(20, 10), "the PVP Center and the Clan War Center are not Pokémon Centers");
  ok(at(20, 20), "but two trainers together in the PVP Center can (same map)");
  ok(!at(1, 99) && at(99, 99), "an unknown map only matches itself");
  ok(isPokemonCenter("Route 3 Pokecenter") && !isPokemonCenter("Pokecenter Street") && !isPokemonCenter(undefined), "a Pokémon Center is a map named '… Pokecenter'");
}

console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\n${pass} passed`);
process.exit(fail ? 1 : 0);
