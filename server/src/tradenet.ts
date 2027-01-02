// Trading between two online trainers: the offers, as the room keeps them (/trade <username>).
//
// trade.ts is the engine that moves the goods (both offers checked, then both moved, into each
// other's Item Box). This is what sits between it and the room: an offer names a Pokémon by its
// uid and an item by its name, never by object, because a stored save is re-read between two
// messages. Everything is checked when it is offered and AGAIN when the trade settles, against
// the inventories as they are stored at that moment, so offering something and then using,
// selling or depositing it buys nothing.
//
// The rules: untradeable items stay (and so does a Pokémon holding one); a trainer keeps at least
// one Pokémon in the party; money can be part of an offer; any change to either offer withdraws
// both confirmations. Pure functions: the room reads the saves and writes them back.
import type { SrvMon } from "./progression.js";
import { type Inventory, hasItems } from "./inventory.js";
import { executeTrade, type TradeOffer } from "./trade.js";
import { isUntradeable } from "./gamedata.js";
import { boundProblem } from "./bound.js";

/** The tools every trainer is handed again on load when they are missing (the room's load handler). */
export const STARTER_TOOLS = ["Old Rod", "Old Pickaxe"];

/** Can't change hands: the untradeable items, and the two tools every trainer is handed again
 *  on load when they are missing (the Old Rod and Old Pickaxe), which would otherwise be an
 *  endless supply. */
export const cantTrade = (name: string): boolean => isUntradeable(name) || STARTER_TOOLS.includes(name);

export const TRADE_MAX_MONS = 6;
export const TRADE_MAX_ITEM_KINDS = 12;
export const TRADE_MAX_MONEY = 999_999_999;

/** `cards`: Collector Crypt cards, by their Solana address. They live in the trainer's wallet, not
 *  in the save: a trade with cards settles through cardtrade.ts, never through settleTrade below. */
export interface NetOffer { items: Record<string, number>; mons: string[]; money: number; confirmed: boolean; cards: string[];
  /** $PLAY this trainer pays the other, as a raw token amount (paid through the referee wallet, playescrow.ts). */
  play?: string }
export const emptyNetOffer = (): NetOffer => ({ items: {}, mons: [], money: 0, confirmed: false, cards: [] });

const monByUid = (inv: Inventory, uid: string): SrvMon | undefined =>
  uid ? [...inv.party, ...inv.storage].find((m) => m.uid === uid) : undefined;
const heldOf = (m: SrvMon): string => String((m as { heldItem?: unknown }).heldItem ?? "");

/** Would this offer leave the party empty? */
const emptiesParty = (inv: Inventory, uids: string[]): boolean =>
  inv.party.length > 0 && inv.party.every((m) => !!m.uid && uids.includes(m.uid));

/** Add `qty` of an item to an offer. Returns why not, or null when it was added. */
export function offerItem(inv: Inventory, offer: NetOffer, name: string, qty: number): string | null {
  if (!name || !Number.isInteger(qty) || qty <= 0) return "Bad quantity.";
  if (cantTrade(name)) return `${name} can't be traded.`;
  const already = offer.items[name] ?? 0;
  if (!already && Object.keys(offer.items).length >= TRADE_MAX_ITEM_KINDS) return `An offer holds ${TRADE_MAX_ITEM_KINDS} kinds of item at most.`;
  if (!hasItems(inv.bag, name, already + qty)) return `You don't have that many ${name}.`;
  const bp = boundProblem(inv, { ...offer.items, [name]: already + qty }, offer.mons.map((u) => heldOf(monByUid(inv, u) ?? ({} as SrvMon))));
  if (bp) return bp;
  offer.items[name] = already + qty;
  return null;
}

/** Add a Pokémon (party or PC) to an offer by its uid. */
export function offerMon(inv: Inventory, offer: NetOffer, uid: string): string | null {
  const mon = monByUid(inv, uid);
  if (!mon) return "You don't have that Pokémon.";
  if (offer.mons.includes(uid)) return `${mon.name} is already in the offer.`;
  if (offer.mons.length >= TRADE_MAX_MONS) return `An offer holds ${TRADE_MAX_MONS} Pokémon at most.`;
  const held = heldOf(mon);
  if (held && cantTrade(held)) return `${mon.name} is holding ${held}, which can't be traded. Take it off first.`;
  if (emptiesParty(inv, [...offer.mons, uid])) return "You have to keep one Pokémon in your party.";
  const bp = boundProblem(inv, offer.items, [...offer.mons, uid].map((u) => heldOf(monByUid(inv, u) ?? ({} as SrvMon))));
  if (bp) return held ? `${mon.name} is holding ${held}, which is untradeable. Take it off first.` : bp;
  offer.mons.push(uid);
  return null;
}

/** Set the money in an offer (0 takes it out). `balance` is the stored one. */
export function offerMoney(balance: number, offer: NetOffer, amount: number): string | null {
  if (!Number.isInteger(amount) || amount < 0 || amount > TRADE_MAX_MONEY) return "Bad amount.";
  if (amount > balance) return "You don't have that much money.";
  offer.money = amount;
  return null;
}

export function removeItem(offer: NetOffer, name: string): void { delete offer.items[name]; }
export function removeMon(offer: NetOffer, uid: string): void { offer.mons = offer.mons.filter((u) => u !== uid); }

/** The offer as the engine wants it, from the inventory as it is stored NOW, or why it no longer holds. */
export function resolveOffer(inv: Inventory, balance: number, offer: NetOffer): { offer: TradeOffer } | { error: string } {
  const pokemon: SrvMon[] = [];
  if (new Set(offer.mons).size !== offer.mons.length || offer.mons.length > TRADE_MAX_MONS) return { error: "The offer is not valid." };
  for (const uid of offer.mons) {
    const mon = monByUid(inv, uid);
    if (!mon) return { error: "A Pokémon in the offer is no longer there." };
    const held = heldOf(mon);
    if (held && cantTrade(held)) return { error: `${mon.name} is holding ${held}, which can't be traded.` };
    pokemon.push(mon);
  }
  if (emptiesParty(inv, offer.mons)) return { error: "A trainer has to keep one Pokémon in the party." };
  for (const [name, qty] of Object.entries(offer.items)) {
    if (!Number.isInteger(qty) || qty <= 0 || cantTrade(name)) return { error: "The offer is not valid." };
    if (!hasItems(inv.bag, name, qty)) return { error: `There are no longer ${qty} ${name} to give.` };
  }
  const bp = boundProblem(inv, offer.items, pokemon.map(heldOf));
  if (bp) return { error: bp };
  if (!Number.isInteger(offer.money) || offer.money < 0 || offer.money > balance) return { error: "The money in the offer is no longer there." };
  return { offer: { items: { ...offer.items }, pokemon } };
}

export interface TradeSide { inv: Inventory; money: number; offer: NetOffer }
export const offerIsEmpty = (o: NetOffer): boolean => !o.mons.length && !Object.keys(o.items).length && !o.money && !(o.cards ?? []).length && !o.play;

/** Settle a trade both sides confirmed. On success the two inventories have been changed in
 *  place (goods in each other's Item Box) and the new balances are returned; on an error
 *  nothing has moved. */
export function settleTrade(a: TradeSide, b: TradeSide): { moneyA: number; moneyB: number } | { error: string } {
  if (!a.offer.confirmed || !b.offer.confirmed) return { error: "Both trainers have to confirm." };
  if ((a.offer.cards ?? []).length || (b.offer.cards ?? []).length) return { error: "A trade with cards is settled on Solana." };
  if (offerIsEmpty(a.offer) && offerIsEmpty(b.offer)) return { error: "There is nothing in the trade." };
  const ra = resolveOffer(a.inv, a.money, a.offer);
  if ("error" in ra) return ra;
  const rb = resolveOffer(b.inv, b.money, b.offer);
  if ("error" in rb) return rb;
  const moneyA = a.money - a.offer.money + b.offer.money, moneyB = b.money - b.offer.money + a.offer.money;
  if (moneyA > TRADE_MAX_MONEY || moneyB > TRADE_MAX_MONEY) return { error: "That is more money than a trainer can carry." };
  const r = executeTrade(a.inv, ra.offer, b.inv, rb.offer);
  if (!r.executed) return { error: r.message };
  return { moneyA, moneyB };
}

/** What a client is shown of an offer. The Pokémon are sent whole, so the other side can read
 *  their summary before confirming. One that has left the inventory is simply not listed. */
export function offerView(inv: Inventory, offer: NetOffer): { items: { name: string; qty: number }[]; mons: SrvMon[]; money: number; confirmed: boolean } {
  return {
    items: Object.entries(offer.items).map(([name, qty]) => ({ name, qty })),
    mons: offer.mons.map((u) => monByUid(inv, u)).filter((m): m is SrvMon => !!m),
    money: offer.money,
    confirmed: offer.confirmed,
  };
}

/** A line for the server log: who gave what. */
export function offerSummary(inv: Inventory, offer: NetOffer, withUid = true): string {
  const v = offerView(inv, offer);
  const parts = [...v.mons.map((m) => `${m.species} Lv${m.level}${(m as { shiny?: boolean }).shiny ? " (shiny)" : ""}${withUid ? ` [${m.uid}]` : ""}`), ...v.items.map((i) => `${i.qty}x ${i.name}`), ...(v.money ? [`${v.money} money`] : [])];
  return parts.length ? parts.join(", ") : "nothing";
}

/** A trainer's own record of their last trades (the save's `tradeLog`, server-written). */
export interface TradeLogEntry { at: number; with: string; gave: string; got: string }
export const TRADE_LOG_MAX = 20;
export function withTradeLog(save: unknown, entry: TradeLogEntry): TradeLogEntry[] {
  const old = (save as { tradeLog?: unknown } | null)?.tradeLog;
  return [...(Array.isArray(old) ? (old as TradeLogEntry[]) : []), entry].slice(-TRADE_LOG_MAX);
}

/** Where two trainers may trade (the owner's rule, 2026-12-16): on the same map, or both in a
 *  Pokémon Center, any two (every one is named "… Pokecenter"; the PVP, Clan and other "Centers" are
 *  not). `nameOf` gives a map number's name. */
export const isPokemonCenter = (mapName: string | null | undefined): boolean => /\bPokecenter$/i.test(String(mapName ?? "").trim());
export function tradePlaceOk(mapA: number, mapB: number, nameOf: (map: number) => string | null | undefined): boolean {
  return mapA === mapB || (isPokemonCenter(nameOf(mapA)) && isPokemonCenter(nameOf(mapB)));
}
export const TRADE_PLACE_RULE = "You can only trade with a trainer on the same map as you, or when you are both in a Pokémon Center.";
