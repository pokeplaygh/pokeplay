// $PLAY Credit Shop — server-side payment validation + item delivery.
// A purchase arrives as a transaction SIGNATURE for an on-chain $PLAY transfer the client
// already sent. The server (the ONLY authority on price) looks up the item's cost, validates
// the transfer landed in the treasury for >= that amount, guards against signature reuse, and
// delivers the item to the buyer's Item Box (the durable claim queue) — so a paid item is
// never lost even if the client disconnects.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CREDITS_PER_USD, CREDIT_PACKS, CREDIT_VOUCHER, PAY, voucherCredits, creditCost, payConfigured, LAMPORTS_PER_SOL } from "@pn/shared";
import { getSave, updateSave } from "./saves.js";
import { itemDef } from "./gamedata.js";
import { mountDelivery } from "./tokenshop.js";

// ── creditShop price catalog (item name → $PLAY cost), from the client's shops.json ──
const shopsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json");
const CREDIT_PRICES: Record<string, number> = {};
// SEASONAL STOCK: item name → the event it is sold during (the Lucky Egg was "Credit Shop only on
// Easter events" in the original). Undefined = on sale year-round.
const CREDIT_SEASON: Record<string, string> = {};
try {
  const raw = JSON.parse(fs.readFileSync(shopsPath, "utf8"));
  const shops = Array.isArray(raw) ? raw : Object.values(raw);
  const cs: any = shops.find((s: any) => s.id === "creditShop");
  for (const it of cs?.items ?? []) {
    CREDIT_PRICES[it.name] = it.cost;
    if (it.season) CREDIT_SEASON[it.name] = String(it.season);
  }
  console.log(`[playbuy] loaded ${Object.keys(CREDIT_PRICES).length} Credit Shop prices`);
} catch (e: any) {
  console.warn("[playbuy] could not load creditShop prices:", e?.message);
}
export function creditPrice(item: string): number | null {
  return Object.prototype.hasOwnProperty.call(CREDIT_PRICES, item) ? CREDIT_PRICES[item] : null;
}
/** The event this item is sold during, or null if it's year-round stock. */
export function creditSeason(item: string): string | null {
  return CREDIT_SEASON[item] ?? null;
}

// ── anti-replay: persisted map of redeemed tx signatures ──
const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
const SIG_FILE = path.join(DATA_DIR, "play-purchases.json");
let used: Record<string, { wallet: string; item: string; ts: number }> = {};
try { used = JSON.parse(fs.readFileSync(SIG_FILE, "utf8")); } catch { used = {}; }
/** Write the used-payment record to disk, atomically. Returns false when it could not be written:
 *  the caller then delivers NOTHING (security follow-up 2026-12-08), since a record that never reached
 *  disk would let the same payment be claimed again after a restart. */
function saveUsed(): boolean {
  try {
    const tmp = SIG_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(used));
    fs.renameSync(tmp, SIG_FILE);
    return true;
  } catch (e) { console.error("[playbuy] could not record a used payment", e); return false; }
}
const RECORD_FAILED = "Your payment was received but couldn't be recorded. Nothing was lost: please contact a moderator with this message.";
export function sigUsed(sig: string): boolean { return !!used[sig]; }
// A signature being checked right now. Checking takes a network round trip, and without this the
// same payment sent twice at once would pass `sigUsed` both times and be delivered twice.
const checking = new Set<string>();

// ── raw JSON-RPC (no web3 dep on the server; we only READ a transaction) ──
async function rpc(method: string, params: any[]): Promise<any> {
  const r = await fetch(PAY.rpc, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
  });
  const j: any = await r.json();
  if (j.error) throw new Error(j.error.message || "RPC error");
  return j.result;
}

// What a buyer's page needs from the chain before it can pay: a recent blockhash to build the
// transfer on, and the wallet's balance to show. The page cannot ask for these itself: the public
// RPC answers a browser on our site with "403 Access forbidden" (found 2026-12-06 by trying it), so
// the server asks for it. Cached briefly; a blockhash stays good for about a minute.
let _hash = "", _hashAt = 0;
const _bal = new Map<string, { lamports: number; at: number }>();
export async function chainInfo(wallet: string): Promise<{ blockhash?: string; lamports?: number; error?: string }> {
  if (!wallet) return { error: "You must be logged in with a wallet." };
  if (paymentsOff()) return { error: "Purchases are off on this test server." };
  if (!payConfigured()) return { error: "Purchases aren't open yet." };
  try {
    if (!_hash || Date.now() - _hashAt > 15_000) {
      const r = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
      const h = String(r?.value?.blockhash ?? "");
      if (!h) throw new Error("no blockhash");
      _hash = h; _hashAt = Date.now();
    }
  } catch { return { error: "Couldn't reach the Solana network. Try again in a moment." }; }
  let lamports: number | undefined;
  const had = _bal.get(wallet);
  if (had && Date.now() - had.at < 10_000) lamports = had.lamports;
  else {
    try {
      const v = Number((await rpc("getBalance", [wallet, { commitment: "confirmed" }]))?.value);
      if (v >= 0) { lamports = v; _bal.set(wallet, { lamports: v, at: Date.now() }); }
      if (_bal.size > 5000) _bal.clear();
    } catch { /* the balance is only for show */ }
  }
  return { blockhash: _hash, lamports };
}

// Live SOL/USD rate (CoinGecko), cached briefly. Used to convert a USD price → expected SOL.
let _rate = 0, _rateAt = 0;
async function solUsdRate(): Promise<number> {
  if (_rate && Date.now() - _rateAt < 30_000) return _rate;
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
  const j: any = await r.json();
  const p = Number(j?.solana?.usd);
  if (!(p > 0)) throw new Error("no rate");
  _rate = p; _rateAt = Date.now();
  return p;
}

/** Validate `sig` is a confirmed native-SOL payment of >= the SOL-equivalent of `usdCost`,
 *  from `buyer` into the treasury. Returns null when valid, else a human-readable error. */
export async function validatePlayPayment(sig: string, buyer: string, usdCost: number): Promise<string | null> {
  if (!payConfigured()) return "Purchases aren't open yet.";
  let rate: number;
  try { rate = await solUsdRate(); } catch { return "Couldn't fetch the SOL price to verify the payment."; }
  // Required lamports for this USD price, minus a tolerance for rate drift since the quote.
  const requiredLamports = Math.floor((usdCost / rate) * LAMPORTS_PER_SOL * (1 - PAY.tolerance));

  let tx: any;
  try { tx = await rpc("getTransaction", [sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }]); }
  catch { return "Couldn't reach the network to verify the payment."; }
  if (!tx) return "Payment not found on-chain yet — try again in a moment.";
  if (tx.meta?.err) return "The payment transaction failed on-chain.";

  // Account keys can be strings (legacy) or objects (versioned) — normalize to pubkey strings.
  const keys: string[] = (tx.transaction?.message?.accountKeys ?? []).map((k: any) => typeof k === "string" ? k : (k?.pubkey ?? String(k)));
  const pre: number[] = tx.meta?.preBalances ?? [];
  const post: number[] = tx.meta?.postBalances ?? [];
  const treIdx = keys.indexOf(PAY.treasury);
  if (treIdx < 0) return "The payment didn't reach the treasury.";
  const received = (post[treIdx] ?? 0) - (pre[treIdx] ?? 0); // lamports credited to the treasury
  if (received < requiredLamports) return "The payment amount was too low.";
  // …and it must have been funded by the buyer (their lamports dropped by at least `received`).
  const buyIdx = keys.indexOf(buyer);
  if (buyIdx < 0) return "The payment wasn't sent from your wallet.";
  if ((pre[buyIdx] ?? 0) - (post[buyIdx] ?? 0) < received) return "The payment wasn't sent from your wallet.";
  return null;
}

export interface ItemBox { items: { name: string; qty: number }[]; pokemon: any[]; }

/** Deliver `qty` of `item` into the wallet's Item Box (stacking), persist, and return the new
 *  box so the online client can adopt it (keeping client + save in sync). */
export function deliverToItemBox(wallet: string, item: string, qty = 1): ItemBox {
  const save = (getSave(wallet) as any) ?? {};
  const box: ItemBox = save.itemBox && typeof save.itemBox === "object"
    ? { items: [...(save.itemBox.items ?? [])], pokemon: [...(save.itemBox.pokemon ?? [])] }
    : { items: [], pokemon: [] };
  const row = box.items.find((r) => r.name === item);
  if (row) row.qty += qty; else box.items.push({ name: item, qty });
  updateSave(wallet, { itemBox: box }); // merge-write: never drops other fields
  return box;
}

/** Full purchase flow: validate the item + payment, guard replay, deliver. Returns a result
 *  to send back to the client. */
/** A bought mount may come as its Shiny variant: the same roll as every other shop (tokenshop.ts
 *  mountDelivery, x2 Shiny events included). Returns the name to deliver. */
function rollMountShiny(item: string): { deliver: string; shiny: boolean } {
  const got = mountDelivery(item);
  return { deliver: got.item, shiny: got.mountShiny };
}

/** The staging server takes no payments (its unit sets PP_PAYMENTS_OFF=1). The browser refuses
 *  first (client testbuild.ts), since it sends the money before asking here; this is the backstop. */
const paymentsOff = () => process.env.PP_PAYMENTS_OFF === "1";
export async function processPlayPurchase(wallet: string, sig: string, item: string): Promise<{ ok?: boolean; delivered?: string; itemBox?: ItemBox; error?: string; shinyMount?: boolean; baseName?: string }> {
  if (!wallet) return { error: "You must be logged in with a wallet." };
  if (paymentsOff()) return { error: "Purchases are off on this test server." };
  if (!payConfigured()) return { error: "Purchases aren't open yet." };
  if (!sig) return { error: "Missing payment signature." };
  const cost = creditPrice(item);
  if (cost == null) return { error: "That item isn't sold in the PokePlay Shop." };
  if (sigUsed(sig) || checking.has(sig)) return { error: "That payment has already been redeemed." };
  checking.add(sig);
  let err: string | null;
  try { err = await validatePlayPayment(sig, wallet, cost); } finally { checking.delete(sig); }
  if (err) return { error: err };
  used[sig] = { wallet, item, ts: Date.now() }; // record BEFORE delivery (replay-safe)
  if (!saveUsed()) { console.error(`[playbuy] UNDELIVERED ${wallet.slice(0, 6)} ${item} sig ${sig}`); return { error: RECORD_FAILED }; }
  const { deliver, shiny } = rollMountShiny(item); // mounts may upgrade to their Shiny variant
  const itemBox = deliverToItemBox(wallet, deliver, 1);
  return { ok: true, delivered: deliver, itemBox, shinyMount: shiny, baseName: item };
}

// ── Credits (shared credits.ts): a balance on the save, owned by the server ──
/** A save's Credits. */
export const creditsOf = (save: unknown): number => Math.max(0, Math.floor(Number((save as any)?.credits ?? 0)) || 0);

/** Credits were paid for on-chain: check the payment (once) and add them to the balance. */
export async function processCreditPurchase(wallet: string, sig: string, credits: number): Promise<{ ok?: boolean; credits?: number; error?: string }> {
  if (!wallet) return { error: "You must be logged in with a wallet." };
  if (paymentsOff()) return { error: "Purchases are off on this test server." };
  if (!payConfigured()) return { error: "Purchases aren't open yet." };
  if (PAY.playMint) return { error: "Credits are sold for $PLAY now. Update the game to buy them." }; // that path is still to be written
  if (!sig) return { error: "Missing payment signature." };
  if (!CREDIT_PACKS.includes(credits)) return { error: "That is not a Credit pack." };
  if (sigUsed(sig) || checking.has(sig)) return { error: "That payment has already been redeemed." };
  checking.add(sig);
  let err: string | null;
  try { err = await validatePlayPayment(sig, wallet, credits / CREDITS_PER_USD); } finally { checking.delete(sig); }
  if (err) return { error: err };
  used[sig] = { wallet, item: `${credits} Credits`, ts: Date.now() }; // record BEFORE crediting (replay-safe)
  if (!saveUsed()) { console.error(`[credits] UNDELIVERED ${wallet.slice(0, 6)} ${credits} Credits sig ${sig}`); return { error: RECORD_FAILED }; }
  const total = creditsOf(getSave(wallet)) + credits;
  updateSave(wallet, { credits: total });
  console.log(`[credits] ${wallet.slice(0, 6)} bought ${credits} (now ${total})`);
  return { ok: true, credits: total };
}

/** Buy a PokePlay Shop item with Credits: delivered to the Item Box, like every shop purchase. */
/** Buy a PokePlay Shop item with Credits. `to`: a gift, delivered to that trainer's Item Box
 *  instead (the buyer pays; the returned itemBox is then the RECIPIENT's, not for the buyer). */
export function buyWithCredits(wallet: string, item: string, to: string = wallet): { ok?: boolean; credits?: number; delivered?: string; itemBox?: ItemBox; error?: string; shinyMount?: boolean; baseName?: string } {
  if (!wallet) return { error: "You must be logged in with a wallet." };
  if (!to) return { error: "Who is the gift for?" };
  const usd = creditPrice(item);
  if (usd == null) return { error: "That item isn't sold in the PokePlay Shop." };
  const price = creditCost(usd), have = creditsOf(getSave(wallet));
  if (have < price) return { error: `${item} costs ${price.toLocaleString("en-US")} Credits. You have ${have.toLocaleString("en-US")}.`, credits: have };
  updateSave(wallet, { credits: have - price });
  const { deliver, shiny } = rollMountShiny(item); // mounts may upgrade to their Shiny variant
  const itemBox = deliverToItemBox(to, deliver, 1);
  console.log(`[credits] ${wallet.slice(0, 6)} spent ${price} on ${deliver}${to !== wallet ? ` as a gift for ${to.slice(0, 6)}` : ""} (now ${have - price})`);
  return { ok: true, credits: have - price, delivered: deliver, itemBox, shinyMount: shiny, baseName: item };
}

/** Use one Credit Voucher from a stored bag. Returns what to store, or why not. */
export function redeemVoucher(save: unknown, bag: Record<string, number>, item: string = CREDIT_VOUCHER): { error: string } | { patch: { bag: Record<string, number>; credits: number }; credits: number; worth: number } {
  const worth = voucherCredits(item);
  if (!worth) return { error: "That is not a Credit Voucher." };
  if (!((bag[item] ?? 0) >= 1)) return { error: `You have no ${item}.` };
  const next: Record<string, number> = { ...bag, [item]: bag[item] - 1 };
  if (next[item] <= 0) delete next[item];
  const credits = creditsOf(save) + worth;
  return { patch: { bag: next, credits }, credits, worth };
}
