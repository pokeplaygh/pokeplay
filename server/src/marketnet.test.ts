// The Global Market (marketnet.ts). Run with: npx tsx src/marketnet.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-market-"));
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { type Inventory } from "./inventory.js";
import { sellItem, sellMon, cancelListing, buyListing, bidListing, endedAuctions, searchMarket, matchesSearch, listingsOf, listingLabel, resetMarketForTest, withSale, MARKET_MAX_LISTINGS, MARKET_SOLD_MAX, type MarketListing } from "./marketnet.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const mon = (sp: string, lvl = 20): SrvMon => buildCaughtMon(sp, lvl, false, "Red")!;
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] }, ...over });
const census = (...invs: Inventory[]) => {
  let n = 0;
  for (const v of invs) {
    n += v.party.length + v.storage.length + v.itemBox.pokemon.length;
    for (const q of Object.values(v.bag)) n += q;
    for (const r of v.itemBox.items) n += r.qty;
  }
  return n + searchMarket("").reduce((s, l) => s + (l.item ? l.item.qty : 1), 0);
};

const pika = mon("pikachu", 22), gyara = mon("gyarados", 30);
(gyara as any).shiny = true; (gyara as any).nature = "Adamant"; (gyara as any).ability = "Intimidate"; (gyara as any).catcher = "Yma88";
const A = inv({ party: [pika, gyara], bag: { "Ultra Ball": 10, "IV Reset (untradeable)": 1, "Old Rod": 1, "30 Day GM Ticket": 1 } });
const B = inv({ party: [mon("abra")] });
const before = census(A, B);

// listing escrows
let r = sellItem("wa", "Ash", A, "Ultra Ball", 4, 100, 1000);
ok(r.ok && A.bag["Ultra Ball"] === 6 && listingsOf("wa").length === 1, "listing an item takes it out of the bag");
ok(!sellItem("wa", "Ash", A, "Ultra Ball", 7, 100).ok && A.bag["Ultra Ball"] === 6, "not more than is left");
ok(!sellItem("wa", "Ash", A, "IV Reset (untradeable)", 1, 100).ok && !sellItem("wa", "Ash", A, "Old Rod", 1, 100).ok, "nor what can't be traded");
ok(!sellItem("wa", "Ash", A, "Ultra Ball", 1, 0).ok && !sellItem("wa", "Ash", A, "Ultra Ball", 1, 1.5).ok && !sellItem("wa", "Ash", A, "Ultra Ball", 0, 5).ok, "nor at a bad price or quantity");
const rm = sellMon("wa", "Ash", A, gyara.uid!, 5000, 2000);
ok(rm.ok && !A.party.includes(gyara) && A.party.length === 1, "listing a Pokémon takes it out of the party");
ok(!sellMon("wa", "Ash", A, pika.uid!, 10).ok && A.party.includes(pika), "the last Pokémon of the party stays");
ok(!sellMon("wa", "Ash", A, "nope", 10).ok && !sellMon("wa", "Ash", A, gyara.uid!, 10).ok, "nor one that isn't there (or is already up)");
sellItem("wa", "Ash", A, "30 Day GM Ticket", 1, 900, 3000);

// searching
const all = searchMarket("");
ok(all.length === 3 && all[0].item?.name === "30 Day GM Ticket", "an empty search lists everything, newest first");
const g = all.find((l) => l.mon)!;
ok(listingLabel(g) === "[S] Gyarados Lv30", "a label says what it is");
const hit = (q: string, l: MarketListing = g) => matchesSearch(l, q);
ok(hit("gyarados") && hit("Gyara") && !hit("pikachu"), "by name");
ok(hit("30 gyarados") && !hit("31 gyarados"), "by level");
ok(hit("gyarados -adamant") && hit("gyarados -intimidate") && !hit("gyarados -timid"), "by nature or ability");
ok(hit("-Yma88") && !hit("-yma88"), "by catcher, case sensitive");
ok(hit("[S]Gyarados") && hit("30 [S]gyarados -adamant") && hit("[s] gyarados"), "shinies, and all of it at once");
ok(searchMarket("30_day").length === 1 && searchMarket("ultra").length === 1 && searchMarket("30 ultra").length === 0, "items by name, an underscore for a space; a level never matches an item");

// buying
ok(!buyListing(g.id, "wa", A, 99999).ok, "you can't buy your own listing");
ok(!buyListing(g.id, "wb", B, 4999).ok && searchMarket("gyarados").length === 1, "nor without the money");
const bought = buyListing(g.id, "wb", B, 5000);
ok(bought.ok && bought.price === 5000 && bought.earned === 4750 && bought.fee === 250, "the buyer pays the price, the seller nets it less the 5% fee");
ok(B.itemBox.pokemon.includes(gyara) && searchMarket("gyarados").length === 0, "the Pokémon lands in the buyer's Item Box and the listing is gone");
ok(!buyListing(g.id, "wb", B, 5000).ok, "and can't be bought twice");

// cancelling
const balls = searchMarket("ultra")[0];
ok(!cancelListing(balls.id, "wb", B).ok, "only the seller cancels");
ok(cancelListing(balls.id, "wa", A).ok && A.itemBox.items.some((i) => i.name === "Ultra Ball" && i.qty === 4), "a cancelled listing returns to the seller's Item Box");
ok(census(A, B) === before, "nothing was created or lost on the way");

// it is on disk
resetMarketForTest();
ok(searchMarket("").length === 1 && searchMarket("")[0].item?.name === "30 Day GM Ticket", "the listings survive a restart");
const next = sellItem("wa", "Ash", A, "Ultra Ball", 1, 5);
ok(next.ok && next.listing.id > balls.id, "and ids are never reused");

// limits
const C = inv({ bag: { Potion: 100 } });
let listed = 0;
for (let i = 0; i < MARKET_MAX_LISTINGS + 3; i++) if (sellItem("wc", "Cy", C, "Potion", 1, 5).ok) listed++;
ok(listed === MARKET_MAX_LISTINGS && C.bag.Potion === 100 - MARKET_MAX_LISTINGS, `${MARKET_MAX_LISTINGS} listings a trainer at most`);
let log: any[] = [];
for (let i = 0; i < MARKET_SOLD_MAX + 5; i++) log = withSale({ marketSold: log }, { at: i, label: "x", price: 1, earned: 0, buyer: "b" });
ok(log.length === MARKET_SOLD_MAX && log[log.length - 1].at === MARKET_SOLD_MAX + 4, "the sales record keeps the latest");

// auctions
{
  const T0 = 10_000_000;
  const S = inv({ bag: { "Rare Candy": 3 }, party: [mon("eevee"), mon("ditto")] });
  ok(!sellItem("ws", "Sel", S, "Rare Candy", 1, 100, T0, 169).ok && !sellItem("ws", "Sel", S, "Rare Candy", 1, 100, T0, 1.5).ok && S.bag["Rare Candy"] === 3, "auctions run 1 to 168 whole hours");
  const au = sellItem("ws", "Sel", S, "Rare Candy", 2, 100, T0, 2);
  ok(au.ok && S.bag["Rare Candy"] === 1 && !!au.ok && au.listing.auction!.ends === T0 + 2 * 3_600_000, "an auction escrows like a sale");
  const id = au.ok ? au.listing.id : -1;
  ok(searchMarket("candy", true, T0).some((l) => l.id === id) && !searchMarket("candy", false, T0).some((l) => l.id === id), "auctions are listed apart from sales");
  ok(!buyListing(id, "wx", inv(), 1e6).ok, "an auction can't be bought outright");
  ok(!bidListing(id, "ws", "Sel", 500, 1e6, T0).ok, "nor bid on by its seller");
  ok(!bidListing(id, "wx", "Xa", 99, 1e6, T0).ok, "a first bid meets the starting bid");
  ok(!bidListing(id, "wx", "Xa", 150, 149, T0).ok, "and needs the money");
  const b1 = bidListing(id, "wx", "Xa", 150, 1000, T0);
  ok(b1.ok && !b1.refund, "a first bid refunds nobody");
  ok(!bidListing(id, "wx", "Xa", 200, 1000, T0).ok, "you can't outbid yourself");
  ok(!bidListing(id, "wy", "Yo", 150, 1000, T0).ok, "a bid has to beat the current one");
  const b2 = bidListing(id, "wy", "Yo", 151, 1000, T0);
  ok(b2.ok && b2.refund?.wallet === "wx" && b2.refund.amount === 150, "the outbid bidder is refunded");
  ok(endedAuctions(T0 + 3_600_000).length === 0, "nothing ends early");
  ok(!bidListing(id, "wz", "Zed", 999, 1000, T0 + 2 * 3_600_000).ok, "no bids once time is up");
  const done = endedAuctions(T0 + 2 * 3_600_000);
  ok(done.length >= 1 && done.some((l) => l.id === id && l.auction!.bidder === "wy" && l.auction!.bid === 151) && !searchMarket("candy", true, 0).some((l) => l.id === id), "an ended auction leaves the market with its winner");
  const c = sellItem("ws", "Sel", S, "Rare Candy", 1, 100, T0, 5);
  const cid = c.ok ? c.listing.id : -1;
  bidListing(cid, "wx", "Xa", 300, 1000, T0);
  const cx = cancelListing(cid, "ws", S);
  ok(cx.ok && cx.refund?.wallet === "wx" && cx.refund.amount === 300 && S.itemBox.items.some((i) => i.name === "Rare Candy"), "cancelling an auction refunds its top bid");
}

// --- $PLAY listings: the goods move here, the tokens through the referee wallet (WorldRoom) ---
{
  const M = await import("./marketnet.js");
  const S = inv({ bag: { "Rare Candy": 9 } }), Bx = inv(), C = inv();
  ok(!sellItem("ps", "Sel", S, "Rare Candy", 1, 0, 1000, 0, "0").ok && !sellItem("ps", "Sel", S, "Rare Candy", 1, 0, 1000, 0, "-5").ok && !sellItem("ps", "Sel", S, "Rare Candy", 1, 0, 1000, 0, "1.5").ok && S.bag["Rare Candy"] === 9, "$PLAY: a bad price lists nothing");
  const l = sellItem("ps", "Sel", S, "Rare Candy", 2, 0, 1000, 0, "5000000");
  ok(l.ok && l.listing.play === "5000000" && l.listing.price === 0 && S.bag["Rare Candy"] === 7, "$PLAY: listed, the good leaves the bag");
  if (l.ok) {
    const id = l.listing.id;
    ok(!buyListing(id, "pb", Bx, 999_999_999).ok && Bx.itemBox.items.length === 0, "$PLAY: money can't buy it (not even for its ₽0 price)");
    ok(M.playBuyProblem(M.listingById(id), "ps") !== null, "$PLAY: not your own listing");
    ok(M.playBuyProblem(M.listingById(id), "pb") === null, "$PLAY: someone else may buy it");
    const r = M.sellForPlay(id, "pb", Bx);
    ok(r.ok && Bx.itemBox.items.some((i) => i.name === "Rare Candy" && i.qty === 2) && !M.listingById(id), "$PLAY: paid for, it lands in the buyer's Item Box and the listing is gone");
    ok(!M.sellForPlay(id, "pc", C).ok && C.itemBox.items.length === 0, "$PLAY: it can't be sold twice");
  }
  const a = sellItem("ps", "Sel", S, "Rare Candy", 1, 0, 1000, 1, "3000000");
  ok(a.ok && !!a.listing.auction, "$PLAY: an auction");
  if (a.ok) {
    const id = a.listing.id, at = 2000;
    ok(!bidListing(id, "pb", "Bee", 999, 999_999_999, at).ok, "$PLAY auction: no money bids");
    ok(M.playBidProblem(M.listingById(id), "pb", 2_999_999n, at) !== null, "$PLAY auction: below the starting bid is refused");
    ok(M.playBidProblem(M.listingById(id), "ps", 3_000_000n, at) !== null, "$PLAY auction: the seller can't bid");
    const b1 = M.playBid(id, "pb", "Bee", 3_000_000n, "dep1", at);
    ok(b1.ok && !b1.outbid && M.listingById(id)!.auction!.dep === "dep1", "$PLAY auction: the first bid is the top bid");
    ok(!M.playBid(id, "pc", "Cee", 3_000_000n, "dep2", at).ok && M.listingById(id)!.auction!.dep === "dep1", "$PLAY auction: an equal bid doesn't beat it");
    ok(!M.playBid(id, "pb", "Bee", 9_000_000n, "dep3", at).ok, "$PLAY auction: the top bidder can't bid again");
    const b2 = M.playBid(id, "pc", "Cee", 3_000_001n, "dep2", at);
    ok(b2.ok && b2.outbid?.dep === "dep1" && b2.outbid.wallet === "pb" && M.listingById(id)!.auction!.playBid === "3000001", "$PLAY auction: a higher bid wins and the old one is handed back");
    ok(!M.playBid(id, "pb", "Bee", 9_000_000n, "dep4", a.listing.auction!.ends).ok, "$PLAY auction: no bids once it has ended");
    const c = cancelListing(id, "ps", S);
    ok(c.ok && !c.refund && c.listing.auction?.dep === "dep2", "$PLAY auction: cancelling names the deposit to give back (no money refund)");
  }
  const e = sellItem("ps", "Sel", S, "Rare Candy", 1, 0, 1000, 1, "1000000");
  if (e.ok) {
    M.playBid(e.listing.id, "pb", "Bee", 1_000_000n, "dep9", 2000);
    const done = endedAuctions(e.listing.auction!.ends + 1).find((x) => x.id === e.listing.id);
    ok(!!done && done.play === "1000000" && done.auction?.dep === "dep9" && done.auction.bidder === "pb" && !done.auction.bid, "$PLAY auction: when it ends it carries its top deposit, and no money bid");
  }
}

console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\n${pass} passed`);
process.exit(fail ? 1 : 0);
