// The Global Market: trainers list Pokémon and items for money, anyone buys.
//
// The original's (its Game Guide, "Global Market"): reached through a Shopkeeper, searched with
// its own little syntax (below), a 3 second wait before a purchase can be confirmed, and "when you
// buy something from the market it will go straight to your item box".
//
// Server-kept, like trading (tradenet.ts), and only once the server owns the inventory (PP_OWN):
//   · listing ESCROWS the good: it leaves the seller's bag, party or PC at that moment and lives
//     in the listing, so it can't be used, traded or sold twice while it is up;
//   · a purchase checks the buyer's stored money, moves the good to the buyer's Item Box and
//     tells the room what to pay whom (the seller is paid whether online or not);
//   · a cancelled listing goes back to the seller's Item Box.
// What can't be traded can't be listed (tradenet.ts cantTrade), nor a party's last Pokémon.
// Listings are written to market.json in PP_DATA_DIR, whole and atomically, on every change.
//
// Ours, because the guide gives none: the 5% fee (economy.ts), 30 listings per trainer, and that
// listings do not expire. The guide's "you cannot buy Pokémon above your max level" has nothing
// to apply to: this game has no level cap.
import { renameItemsInJson } from "./itemrename.js";
import fs from "node:fs";
import path from "node:path";
import type { SrvMon } from "./progression.js";
import { type Inventory, hasItems, takeItems, takePokemon, deliverItemToBox, deliverPokemonToBox } from "./inventory.js";
import { sellerProceeds, MARKET_FEE } from "./economy.js";
import { cantTrade } from "./tradenet.js";
import { boundProblem } from "./bound.js";

export const MARKET_MAX_LISTINGS = 30;
export const MARKET_MAX_PRICE = 999_999_999;
export const MARKET_PAGE = 100;
export { MARKET_FEE };

export interface MarketListing {
  id: number;
  seller: string;      // wallet
  sellerName: string;
  price: number;
  at: number;
  item?: { name: string; qty: number };
  mon?: SrvMon;
  /** An auction instead of a fixed price: `price` is then the starting bid. The top bidder's
   *  money is held by the market (taken when they bid, returned when they are outbid). */
  auction?: { ends: number; bid?: number; bidder?: string; bidderName?: string; playBid?: string; dep?: string };
  /** Priced in $PLAY instead of money: the price (an auction's starting bid) as a raw token amount.
   *  `price` is then 0. Paid through the referee wallet (playescrow.ts): a purchase is one payment;
   *  an auction's top bid is a deposit held there (`auction.dep`, `auction.playBid`). */
  play?: string;
}

// Auctions, the original's rules: 1 to 168 hours, a bid has to beat the current one (or meet the
// starting bid), and "You can't bid on an item that you have the current bid for."
export const AUCTION_MIN_HOURS = 1;
export const AUCTION_MAX_HOURS = 168;

let listings: MarketListing[] | null = null;
let nextId = 1;
const file = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "market.json");

function load(): MarketListing[] {
  if (listings) return listings;
  listings = [];
  try {
    const raw = JSON.parse(renameItemsInJson(fs.readFileSync(file(), "utf8"))); // (renamed items: itemrename.ts)
    if (Array.isArray(raw?.listings)) listings = raw.listings.filter((l: MarketListing) => l && Number.isInteger(l.id) && typeof l.seller === "string" && (l.item || l.mon));
    nextId = Math.max(Number(raw?.nextId) || 1, 1 + Math.max(0, ...listings!.map((l) => l.id)));
  } catch { /* no file yet */ }
  return listings!;
}
function persist(): void {
  try {
    const f = file();
    fs.writeFileSync(f + ".tmp", JSON.stringify({ nextId, listings }));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.warn("[market] could not write market.json", e); }
}
/** Tests: forget what is in memory (the next call reads the file again). */
export function resetMarketForTest(): void { listings = null; nextId = 1; }

const heldOf = (m: SrvMon): string => String((m as { heldItem?: unknown }).heldItem ?? "");
/** A $PLAY price: a raw token amount, a positive whole number that fits a u64. */
const validPlay = (p: string) => /^[1-9]\d{0,18}$/.test(p);
const validPrice = (p: number) => Number.isInteger(p) && p >= 1 && p <= MARKET_MAX_PRICE;
export const listingLabel = (l: MarketListing): string =>
  l.item ? `${l.item.qty}x ${l.item.name}` : `${(l.mon as { shiny?: boolean }).shiny ? "[S] " : ""}${l.mon!.name} Lv${l.mon!.level}`;
export const listingsOf = (wallet: string): MarketListing[] => load().filter((l) => l.seller === wallet);

type Res = { ok: true; listing: MarketListing } | { ok: false; message: string };
const no = (message: string): Res => ({ ok: false, message });
function add(l: Omit<MarketListing, "id" | "at">, now: number): MarketListing {
  const listing = { ...l, id: nextId++, at: now };
  load().push(listing);
  persist();
  return listing;
}

const validHours = (h: number) => Number.isInteger(h) && h >= AUCTION_MIN_HOURS && h <= AUCTION_MAX_HOURS;
const auctionFor = (hours: number, now: number) => (hours ? { auction: { ends: now + hours * 3_600_000 } } : {});

/** Put `qty` of an item up for sale: it leaves the bag now. `hours` > 0 makes it an auction
 *  (and `price` its starting bid). */
export function sellItem(wallet: string, sellerName: string, inv: Inventory, name: string, qty: number, price: number, now = Date.now(), hours = 0, play?: string): Res {
  if (!name || !Number.isInteger(qty) || qty <= 0) return no("Bad quantity.");
  if (play ? !validPlay(play) : !validPrice(price)) return no("Bad price.");
  if (hours && !validHours(hours)) return no(`Auction duration must be set to a value between ${AUCTION_MIN_HOURS} and ${AUCTION_MAX_HOURS} hours.`);
  if (cantTrade(name)) return no(`${name} can't be sold.`);
  if (listingsOf(wallet).length >= MARKET_MAX_LISTINGS) return no(`You can have ${MARKET_MAX_LISTINGS} listings at most.`);
  if (!hasItems(inv.bag, name, qty)) return no(`You don't have ${qty} ${name}.`);
  const bp = boundProblem(inv, { [name]: qty }, []);
  if (bp) return no(bp.replace("traded", "sold"));
  takeItems(inv.bag, name, qty);
  return { ok: true, listing: add({ seller: wallet, sellerName, price: play ? 0 : price, ...(play ? { play } : {}), item: { name, qty }, ...auctionFor(hours, now) }, now) };
}

/** Put a Pokémon (party or PC, by uid) up for sale: it leaves the inventory now. */
export function sellMon(wallet: string, sellerName: string, inv: Inventory, uid: string, price: number, now = Date.now(), hours = 0, play?: string): Res {
  if (play ? !validPlay(play) : !validPrice(price)) return no("Bad price.");
  if (hours && !validHours(hours)) return no(`Auction duration must be set to a value between ${AUCTION_MIN_HOURS} and ${AUCTION_MAX_HOURS} hours.`);
  const mon = uid ? [...inv.party, ...inv.storage].find((m) => m.uid === uid) : undefined;
  if (!mon) return no("You don't have that Pokémon.");
  const held = heldOf(mon);
  if (held && cantTrade(held)) return no(`${mon.name} is holding ${held}, which can't be sold. Take it off first.`);
  if (held && boundProblem(inv, {}, [held])) return no(`${mon.name} is holding ${held}, which is untradeable. Take it off first.`);
  if (inv.party.includes(mon) && inv.party.length <= 1) return no("You have to keep one Pokémon in your party.");
  if (listingsOf(wallet).length >= MARKET_MAX_LISTINGS) return no(`You can have ${MARKET_MAX_LISTINGS} listings at most.`);
  takePokemon(inv, mon);
  return { ok: true, listing: add({ seller: wallet, sellerName, price: play ? 0 : price, ...(play ? { play } : {}), mon, ...auctionFor(hours, now) }, now) };
}

export function deliver(l: MarketListing, to: Inventory): void {
  if (l.item) deliverItemToBox(to.itemBox, l.item.name, l.item.qty);
  else if (l.mon) deliverPokemonToBox(to.itemBox, l.mon);
}
function remove(id: number): void {
  const all = load();
  const i = all.findIndex((l) => l.id === id);
  if (i >= 0) all.splice(i, 1);
  persist();
}

/** Money the market holds for someone and has to give back. */
export interface Refund { wallet: string; amount: number }
const refundOf = (l: MarketListing): Refund | undefined =>
  l.auction?.bidder && l.auction.bid ? { wallet: l.auction.bidder, amount: l.auction.bid } : undefined;

/** Take your own listing down: the good returns to YOUR Item Box. An auction's top bid goes
 *  back to its bidder (`refund`: the caller pays it). */
export function cancelListing(id: number, wallet: string, inv: Inventory): (Res & { refund?: Refund }) {
  const l = load().find((x) => x.id === id);
  if (!l) return no("That listing is no longer there.");
  if (l.seller !== wallet) return no("That isn't your listing.");
  deliver(l, inv);
  remove(id);
  return { ok: true, listing: l, refund: refundOf(l) };
}

/** Bid on an auction. Money is NOT moved here: the caller takes `amount` from the bidder and
 *  pays `refund` back to whoever was outbid. */
export function bidListing(id: number, bidder: string, bidderName: string, amount: number, bidderMoney: number, now = Date.now()):
  { ok: true; listing: MarketListing; refund?: Refund } | { ok: false; message: string } {
  const l = load().find((x) => x.id === id);
  if (!l || (l.auction && l.auction.ends <= now)) return { ok: false, message: "That listing is no longer there." };
  if (!l.auction) return { ok: false, message: "That listing isn't an auction." };
  if (l.play) return { ok: false, message: "That auction takes bids in $PLAY." };
  if (l.seller === bidder) return { ok: false, message: "You can't bid on your own listing." };
  if (l.auction.bidder === bidder) return { ok: false, message: "You can't bid on an item that you have the current bid for." };
  if (!validPrice(amount)) return { ok: false, message: "Enter a valid bid value." };
  const min = l.auction.bid ? l.auction.bid + 1 : l.price;
  if (amount < min) return { ok: false, message: `Your bid is not high enough (₽${min.toLocaleString("en-US")} or more).` };
  if (!Number.isFinite(bidderMoney) || bidderMoney < amount) return { ok: false, message: "You do not have enough money to bid on this item." };
  const refund = refundOf(l);
  l.auction = { ends: l.auction.ends, bid: amount, bidder, bidderName };
  persist();
  return { ok: true, listing: l, refund };
}

/** The auctions whose time is up, taken off the market. The caller delivers each: to its top
 *  bidder (and pays the seller `sellerProceeds(bid)`), or back to the seller if nobody bid. */
export function endedAuctions(now = Date.now()): MarketListing[] {
  const done = load().filter((l) => l.auction && l.auction.ends <= now);
  if (!done.length) return [];
  listings = load().filter((l) => !done.includes(l));
  persist();
  return done;
}

/** Buy a listing: the good lands in the buyer's Item Box. Money is NOT moved here: the caller
 *  takes `price` from the buyer and pays `earned` to `seller`. */
export function buyListing(id: number, buyer: string, buyerInv: Inventory, buyerMoney: number):
  { ok: true; listing: MarketListing; price: number; earned: number; fee: number } | { ok: false; message: string } {
  const l = load().find((x) => x.id === id);
  if (!l) return { ok: false, message: "That listing is no longer there." };
  if (l.auction) return { ok: false, message: "That listing is an auction: place a bid instead." };
  if (l.play) return { ok: false, message: "That listing is priced in $PLAY." };
  if (l.seller === buyer) return { ok: false, message: "You can't buy your own listing." };
  if (!Number.isFinite(buyerMoney) || buyerMoney < l.price) return { ok: false, message: "You don't have enough money." };
  deliver(l, buyerInv);
  remove(id);
  const earned = sellerProceeds(l.price);
  return { ok: true, listing: l, price: l.price, earned, fee: l.price - earned };
}

// --- $PLAY listings (the owner, 2026-12-18) ----------------------------------------------------
// No tokens move here either: the caller (WorldRoom) takes the payment through the referee wallet
// and, once it has really arrived, calls these.
export const listingById = (id: number): MarketListing | undefined => load().find((x) => x.id === id);
/** Why this trainer can't buy this $PLAY listing, or null. */
export function playBuyProblem(l: MarketListing | undefined, buyer: string): string | null {
  if (!l) return "That listing is no longer there.";
  if (!l.play) return "That listing isn't priced in $PLAY.";
  if (l.auction) return "That listing is an auction: place a bid instead.";
  if (l.seller === buyer) return "You can't buy your own listing.";
  return null;
}
/** The paid-for good lands in the buyer's Item Box and the listing is gone. */
export function sellForPlay(id: number, buyer: string, buyerInv: Inventory): Res {
  const l = listingById(id);
  const bad = playBuyProblem(l, buyer);
  if (bad || !l) return no(bad ?? "");
  deliver(l, buyerInv);
  remove(id);
  return { ok: true, listing: l };
}
/** Why this trainer can't bid `raw` on this $PLAY auction, or null. */
export function playBidProblem(l: MarketListing | undefined, bidder: string, raw: bigint, now = Date.now()): string | null {
  if (!l || (l.auction && l.auction.ends <= now)) return "That listing is no longer there.";
  if (!l.auction) return "That listing isn't an auction.";
  if (!l.play) return "That auction takes bids in money.";
  if (l.seller === bidder) return "You can't bid on your own listing.";
  if (l.auction.bidder === bidder) return "You can't bid on an item that you have the current bid for.";
  if (l.auction.playBid ? raw <= BigInt(l.auction.playBid) : raw < BigInt(l.play)) return "Your bid is not high enough.";
  if (raw > 18_000_000_000_000_000_000n) return "Enter a valid bid value.";
  return null;
}
/** A paid bid becomes the top bid. `outbid`: the deposit of the bid it beat, to be given back. */
export function playBid(id: number, bidder: string, bidderName: string, raw: bigint, dep: string, now = Date.now()):
  { ok: true; listing: MarketListing; outbid?: { dep: string; wallet: string } } | { ok: false; message: string } {
  const l = listingById(id);
  const bad = playBidProblem(l, bidder, raw, now);
  if (bad || !l?.auction) return { ok: false, message: bad ?? "" };
  const outbid = l.auction.dep && l.auction.bidder ? { dep: l.auction.dep, wallet: l.auction.bidder } : undefined;
  l.auction = { ends: l.auction.ends, playBid: raw.toString(), dep, bidder, bidderName };
  persist();
  return { ok: true, listing: l, outbid };
}

// --- searching, the original's way ---------------------------------------------------------
// "30 Gyarados" (a level), "Pikachu -timid" (a nature), "Ralts -synchronize" (an ability, two
// words written as one), "-Yma88" (the catcher, case sensitive), "[S]Gyarados" (shinies),
// "30_day" (an underscore for a space). Everything given has to match.
const squash = (s: unknown) => String(s ?? "").toLowerCase().replace(/[\s_-]+/g, "");
export function matchesSearch(l: MarketListing, q: string): boolean {
  let level: number | null = null, shiny = false;
  const tags: string[] = [], words: string[] = [];
  for (let tok of String(q ?? "").trim().split(/\s+/).filter(Boolean)) {
    if (/^\[s\]/i.test(tok)) { shiny = true; tok = tok.slice(3); if (!tok) continue; }
    if (/^\d+$/.test(tok)) level = Number(tok);
    else if (tok.startsWith("-") && tok.length > 1) tags.push(tok.slice(1));
    else words.push(tok.replace(/_/g, " ").toLowerCase());
  }
  const m = l.mon as (SrvMon & { shiny?: boolean; nature?: string; ability?: string; catcher?: string }) | undefined;
  if ((level !== null || shiny || tags.length) && !m) return false;
  if (m) {
    if (level !== null && m.level !== level) return false;
    if (shiny && !m.shiny) return false;
    for (const t of tags) if (squash(m.nature) !== squash(t) && squash(m.ability) !== squash(t) && String(m.catcher ?? "") !== t) return false;
  }
  const name = (l.item ? l.item.name : `${m!.name} ${m!.species}`).toLowerCase();
  return words.every((w) => name.includes(w));
}

/** The open listings that match, newest first, a page of them: fixed-price sales, or with
 *  `auctions` the auctions (ending soonest first). */
export function searchMarket(q: string, auctions = false, now = Date.now()): MarketListing[] {
  const hits = load().filter((l) => !!l.auction === auctions && (!l.auction || l.auction.ends > now) && matchesSearch(l, q));
  return hits.sort(auctions ? (a, b) => a.auction!.ends - b.auction!.ends || a.id - b.id : (a, b) => b.at - a.at || b.id - a.id).slice(0, MARKET_PAGE);
}

/** A trainer's own record of what they sold (the save's `marketSold`, server-written). */
export interface MarketSale { at: number; label: string; price: number; earned: number; buyer: string; /** Sold for $PLAY: price and earned are $PLAY. */ play?: boolean }
export const MARKET_SOLD_MAX = 20;
export function withSale(save: unknown, sale: MarketSale): MarketSale[] {
  const old = (save as { marketSold?: unknown } | null)?.marketSold;
  return [...(Array.isArray(old) ? (old as MarketSale[]) : []), sale].slice(-MARKET_SOLD_MAX);
}
