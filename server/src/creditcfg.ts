// The Credit Shop as the admins set it (Dev Panel → 💳 Credit Shop, admins only): its tabs, what
// each tab sells, and for how many Credits. Kept in <PP_DATA_DIR>/creditshop.json, outside the deploy
// tree, so a deploy never resets it. With nothing saved the shop sells what shops.json says, as before.
//
// Prices are kept the way shops.json keeps them, in US dollars (`cost`), so every Credit price is
// still creditCost(cost) = cost × 100 (shared credits.ts). The editor works in Credits.
//
// The "event" tab is not one of the tabs here: it appears by itself in the shop only while an event
// runs, with the items marked for that event (`season`).
import { renameItemsInJson } from "./itemrename.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CREDITS_PER_USD, voucherCredits } from "@pn/shared";
import { itemDef } from "./gamedata.js";
import { EVENT_SEASONS } from "./eventcfg.js";

export interface CreditCat { id: string; label: string }
/** `until`: on sale only until this moment (ms). `left`: how many are still for sale; each
 *  purchase takes one, and at 0 it is sold out. Both are optional (2026-12-17). */
export interface CreditItem { name: string; cost: number; type: "item"; category: string; description?: string; season?: string; until?: number; left?: number }
export interface CreditShop { cats: CreditCat[]; items: CreditItem[] }

export const EVENT_CAT = "event";
export const ORIGINAL_CATS: CreditCat[] = [{ id: "default", label: "Main" }, { id: "deco", label: "Decorative" }, { id: "mount", label: "Mount" }, { id: "voucher", label: "Voucher" }];
export const CREDIT_MAX_ITEMS = 500;
export const CREDIT_MAX_CATS = 12;
export const CREDIT_PRICE_MAX = 1_000_000; // Credits ($10,000)
export const CREDIT_STOCK_MAX = 1_000_000;
const UNTIL_MAX_AHEAD = 5 * 365 * 86_400_000;

const DATA_DIR = () => process.env.PP_DATA_DIR || process.cwd();
const fileOf = () => path.join(DATA_DIR(), "creditshop.json");
let saved: CreditShop | null | undefined; // undefined = not read yet; null = nothing saved

function load(): CreditShop | null {
  if (saved !== undefined) return saved;
  try {
    const raw = JSON.parse(renameItemsInJson(fs.readFileSync(fileOf(), "utf8"))); // (renamed items: itemrename.ts)
    saved = Array.isArray(raw?.cats) && Array.isArray(raw?.items) ? { cats: raw.cats, items: raw.items } : null;
  } catch { saved = null; }
  return saved;
}
/** Tests: forget what was loaded. */
export function _resetCreditCfg() { saved = undefined; }

const shopsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json");
let original: CreditItem[] | null = null;
/** The game's own Credit Shop (shops.json). */
export function originalCreditItems(): CreditItem[] {
  if (original) return original;
  try {
    const raw = JSON.parse(fs.readFileSync(shopsPath, "utf8").replace(/^﻿/, ""));
    const shops: any[] = Array.isArray(raw) ? raw : Object.values(raw);
    const cs = shops.find((s) => s?.id === "creditShop");
    original = (cs?.items ?? []).map((i: any) => ({
      name: String(i.name), cost: Number(i.cost), type: "item" as const, category: String(i.category || "default"),
      ...(i.description ? { description: String(i.description) } : {}), ...(i.season ? { season: String(i.season) } : {}),
    }));
  } catch { original = []; }
  return original!;
}

/** What the shop sells now: the saved shop, or the original. */
export function creditShop(): CreditShop & { edited: boolean } {
  const s = load();
  return s ? { ...s, edited: true } : { cats: ORIGINAL_CATS, items: originalCreditItems(), edited: false };
}
/** For the players: the saved shop, or null when it is the original (they have that already). */
export function creditShopOverride(): CreditShop | null { return load(); }

/** An item's price in dollars, or null when the shop doesn't sell it. */
export function creditPriceOf(item: string): number | null {
  const hit = creditShop().items.find((i) => i.name === item);
  return hit ? hit.cost : null;
}
/** Why a limited item can't be bought right now, or null. */
export function creditStockProblem(item: string, now = Date.now()): string | null {
  const hit = creditShop().items.find((i) => i.name === item);
  if (!hit) return null;
  if (hit.until != null && now >= hit.until) return `${item} is no longer on sale.`;
  if (hit.left != null && hit.left <= 0) return `${item} is sold out.`;
  return null;
}
/** One was sold: take it off a limited item's stock. True when the shop changed (tell the players). */
export function takeCreditStock(item: string): boolean {
  const s = load();
  const hit = s?.items.find((i) => i.name === item);
  if (!s || !hit || hit.left == null) return false;
  hit.left = Math.max(0, hit.left - 1);
  setCreditShop(s);
  return true;
}
/** The event an item is sold during, or null for year-round stock. */
export function creditSeasonOf(item: string): string | null {
  return creditShop().items.find((i) => i.name === item)?.season ?? null;
}

const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
const known = (name: string) => !!itemDef(name) || originalCreditItems().some((i) => i.name === name);

/** Check what the editor sent. Prices arrive in Credits (`credits`) and are stored in dollars. */
export function cleanCreditShop(input: unknown, prev: CreditShop | null = null, now = Date.now()): CreditShop | { error: string } {
  const m = input as { cats?: unknown; items?: unknown };
  if (!Array.isArray(m?.cats) || !Array.isArray(m?.items)) return { error: "Nothing to save." };
  const cats: CreditCat[] = [];
  for (const c of m.cats as any[]) {
    const label = String(c?.label ?? "").trim().slice(0, 24);
    if (!label) return { error: "Every tab needs a name." };
    const id = typeof c?.id === "string" && /^[a-z0-9-]{1,24}$/.test(c.id) ? c.id : slug(label);
    if (!id || id === EVENT_CAT) return { error: `"${label}" can't be used as a tab name.` };
    if (cats.some((x) => x.id === id || x.label.toLowerCase() === label.toLowerCase())) return { error: `There are two tabs called "${label}".` };
    cats.push({ id, label });
  }
  if (!cats.length) return { error: "The shop needs at least one tab." };
  if (cats.length > CREDIT_MAX_CATS) return { error: `At most ${CREDIT_MAX_CATS} tabs.` };
  if ((m.items as unknown[]).length > CREDIT_MAX_ITEMS) return { error: `At most ${CREDIT_MAX_ITEMS} things in the shop.` };
  const items: CreditItem[] = [];
  for (const it of m.items as any[]) {
    const name = String(it?.name ?? "").trim();
    if (!known(name)) return { error: `"${name}" isn't an item in the game.` };
    if (items.some((x) => x.name === name)) return { error: `${name} is in the shop twice. One price per item.` };
    const credits = Math.floor(Number(it?.credits));
    if (!(credits >= 1 && credits <= CREDIT_PRICE_MAX)) return { error: `${name} needs a price from 1 to ${CREDIT_PRICE_MAX.toLocaleString("en-US")} Credits.` };
    // A Credit Voucher is Credits in a bag: priced under its worth, each one bought and used would
    // be free Credits, for ever (audit 2026-12-17). A slip of the keyboard must not do that.
    if (voucherCredits(name) > credits) return { error: `${name} gives ${voucherCredits(name).toLocaleString("en-US")} Credits when used, so it can't cost less than that.` };
    const category = String(it?.category ?? "");
    if (category !== EVENT_CAT && !cats.some((c) => c.id === category)) return { error: `${name} is in a tab that doesn't exist.` };
    let season: string | undefined;
    if (category === EVENT_CAT) {
      season = String(it?.season ?? "");
      if (!(EVENT_SEASONS as string[]).includes(season)) return { error: `${name} is an event item: pick which event sells it.` };
    }
    const description = String(it?.description ?? "").trim().slice(0, 400); // the text on its shop card (the editor's ✎)
    // Limited time: on sale until then. One that has already ended may stay as it is (it is off
    // the shelf), but a NEW end has to be ahead.
    let until: number | undefined;
    if (it?.until != null && it.until !== "") {
      until = Math.floor(Number(it.until));
      const was = prev?.items.find((x) => x.name === name)?.until;
      if (!Number.isFinite(until) || until <= 0 || until > now + UNTIL_MAX_AHEAD) return { error: `${name}: that isn't a date it can be sold until.` };
      if (until <= now && until !== was) return { error: `${name}: the end of its sale has to be in the future.` };
    }
    // Limited amount: how many are left. If the editor did not change the number it was shown
    // (`leftWas`), what is left NOW stays: a sale made while the editor was open is not undone.
    let left: number | undefined;
    if (it?.left != null && it.left !== "") {
      left = Number(it.left);
      if (!Number.isInteger(left) || left < 0 || left > CREDIT_STOCK_MAX) return { error: `${name}: the amount for sale is a whole number from 0 to ${CREDIT_STOCK_MAX.toLocaleString("en-US")}.` };
      const cur = prev?.items.find((x) => x.name === name)?.left;
      if (cur != null && Number(it?.leftWas) === left) left = cur;
    }
    items.push({ name, cost: credits / CREDITS_PER_USD, type: "item", category, ...(description ? { description } : {}), ...(season ? { season } : {}), ...(until != null ? { until } : {}), ...(left != null ? { left } : {}) });
  }
  return { cats, items };
}

/** Save the shop (or, with null, go back to the original). */
export function setCreditShop(shop: CreditShop | null) {
  saved = shop;
  try {
    fs.mkdirSync(DATA_DIR(), { recursive: true });
    if (shop) { fs.writeFileSync(fileOf() + ".tmp", JSON.stringify(shop, null, 1)); fs.renameSync(fileOf() + ".tmp", fileOf()); }
    else fs.rmSync(fileOf(), { force: true });
  } catch (e: any) { console.warn("[creditshop] could not save:", e?.message); }
}
