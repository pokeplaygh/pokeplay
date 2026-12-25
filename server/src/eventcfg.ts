// The Event Editor's settings (Dev Panel → 🎄 Event Editor, admins only): what each seasonal shop
// sells and for how much, and what each event gym leader drops when beaten (always untradeable,
// bound.ts). Kept in <PP_DATA_DIR>/eventcfg.json, outside the deploy tree, so a deploy never resets
// it. A shop with no saved list sells what shops.json says, as before.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { seasonOfMap, CURRENCY_ITEM } from "@pn/shared";
import { dexSpecies, itemDef } from "./gamedata.js";
import { checkTrainer, mapNamed, freshJson, type FoeMon } from "./battlecheck.js";

export type EventSeason = "christmas" | "halloween" | "easter" | "summer" | "anniversary";
export const EVENT_SEASONS: EventSeason[] = ["christmas", "halloween", "easter", "summer", "anniversary"];
/** Each event's exchanger (shops.json id). Easter has no exchanger in the game. */
export const SEASON_SHOP: Partial<Record<EventSeason, string>> = {
  christmas: "christmasShop", halloween: "witchShop", summer: "summerShop", anniversary: "anniversaryShop",
};

export interface ShopEntry { name: string; cost: number; type: "item" | "pokemon" }
export interface DropEntry { item: string; qty: number; chance: number } // chance in % (1-100)
export interface LeaderDrops { items: DropEntry[]; once: boolean }       // once: only a trainer's first win pays
export interface EventCfg { shops: Record<string, ShopEntry[]>; drops: Record<string, LeaderDrops> }

export const SHOP_MAX_ITEMS = 120;
export const DROP_MAX_ITEMS = 12;
export const PRICE_MAX = 10_000_000;

const DATA_DIR = () => process.env.PP_DATA_DIR || process.cwd();
const fileOf = () => path.join(DATA_DIR(), "eventcfg.json");
let cfg: EventCfg | null = null;

function load(): EventCfg {
  if (cfg) return cfg;
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(), "utf8"));
    cfg = { shops: raw?.shops && typeof raw.shops === "object" ? raw.shops : {}, drops: raw?.drops && typeof raw.drops === "object" ? raw.drops : {} };
  } catch { cfg = { shops: {}, drops: {} }; }
  return cfg;
}
function flush() {
  try {
    fs.mkdirSync(DATA_DIR(), { recursive: true });
    fs.writeFileSync(fileOf() + ".tmp", JSON.stringify(load(), null, 1));
    fs.renameSync(fileOf() + ".tmp", fileOf());
  } catch (e: any) { console.warn("[eventcfg] could not save:", e?.message); }
}
/** Tests: forget what was loaded (the next read goes to the file again). */
export function _resetEventCfg() { cfg = null; }

// --- shops ----------------------------------------------------------------------------------------
const shopsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data/shops.json");
function baseShop(id: string): ShopEntry[] {
  try {
    const all = JSON.parse(fs.readFileSync(shopsPath, "utf8")) as { id: string; items: ShopEntry[] }[];
    return (all.find((s) => s.id === id)?.items ?? []).map((i) => ({ name: i.name, cost: i.cost, type: i.type === "pokemon" ? "pokemon" : "item" }));
  } catch { return []; }
}
/** The bag item a shop is paid in ("Christmas Coin"). */
export function shopCoin(id: string): string {
  try {
    const all = JSON.parse(fs.readFileSync(shopsPath, "utf8")) as { id: string; currency: string }[];
    return CURRENCY_ITEM[all.find((s) => s.id === id)?.currency ?? ""] ?? "";
  } catch { return ""; }
}
/** The admin's list for a shop, or null when it sells what shops.json says. */
export function shopOverride(id: string): ShopEntry[] | null {
  const s = load().shops;
  return Object.prototype.hasOwnProperty.call(s, id) && Array.isArray(s[id]) ? s[id] : null;
}
/** Every edited shop, for the clients (they show these instead of shops.json). */
export const shopOverrides = (): Record<string, ShopEntry[]> => ({ ...load().shops });
/** What a shop sells right now. */
export const shopItems = (id: string): ShopEntry[] => shopOverride(id) ?? baseShop(id);

/** A shop Pokémon's name → dex key (twin of tokenshop.ts shopSpeciesKey). */
const speciesKey = (name: string) => {
  const l = name.toLowerCase();
  if (dexSpecies(l)) return l;
  const s = l.replace(/[^a-z]/g, "");
  return dexSpecies(s) ? s : "";
};

/** Check a whole shop list from the editor. The cleaned list, or why not. */
export function cleanShop(list: unknown): ShopEntry[] | { error: string } {
  if (!Array.isArray(list)) return { error: "That isn't a shop list." };
  if (list.length > SHOP_MAX_ITEMS) return { error: `A shop holds ${SHOP_MAX_ITEMS} things at most.` };
  const out: ShopEntry[] = [], seen = new Set<string>();
  for (const e of list as any[]) {
    const type = e?.type === "pokemon" ? "pokemon" : "item";
    let name = String(e?.name ?? "").trim();
    const cost = Math.floor(Number(e?.cost));
    if (!name) return { error: "One row has no name." };
    if (type === "pokemon") {
      const key = speciesKey(name);
      if (!key) return { error: `No Pokémon called "${name}".` };
      name = dexSpecies(key)!.name;
    } else if (!itemDef(name)) return { error: `No item called "${name}".` };
    if (!(cost >= 1 && cost <= PRICE_MAX)) return { error: `${name}: the price has to be 1 to ${PRICE_MAX.toLocaleString("en-US")}.` };
    const k = `${type}:${name}`;
    if (seen.has(k)) return { error: `${name} is in the shop twice.` };
    seen.add(k);
    out.push({ name, cost, type });
  }
  return out;
}
/** Save a shop's list (null = back to the original stock). Returns what it sells now. */
export function setShop(id: string, list: ShopEntry[] | null): ShopEntry[] {
  const c = load();
  if (list) c.shops[id] = list; else delete c.shops[id];
  flush();
  return shopItems(id);
}

// --- event gym leaders and their drops --------------------------------------------------------------
export interface EventLeader { key: string; season: EventSeason; map: string; name: string; boss: boolean }
let leaders: EventLeader[] | null = null;
/** Event gyms the season map list doesn't name (the Mystical Forest isle's gym is Easter's). */
const EXTRA_GYM_SEASON: Record<string, EventSeason> = { "Mystical Gym": "easter" };
/** Every gym leader on an event map ("Santas Frozen Workshop|Frosty"). Oak, who stands on two
 *  event maps flagged as a leader, is a guide there and not a fight. */
export function eventLeaders(): EventLeader[] {
  if (leaders) return leaders;
  const index = freshJson<Record<string, number>>("maps/index.json", {});
  const out: EventLeader[] = [];
  for (const mapName of Object.keys(index)) {
    const season = (seasonOfMap(mapName) ?? EXTRA_GYM_SEASON[mapName]) as EventSeason | undefined;
    if (!season) continue;
    const m = mapNamed(mapName);
    for (const n of m?.npcs ?? []) {
      if (!n.isGymLeader || !n.name || n.name === "Oak") continue;
      out.push({ key: `${mapName}|${n.name}`, season, map: mapName, name: n.name, boss: false });
    }
  }
  // The last fight of a gym (its only leader, or Dracula at the top of the Fright Gym) is its boss.
  for (const l of out) l.boss = out.filter((o) => o.map === l.map).length === 1 || l.name === "Dracula";
  leaders = out.sort((a, b) => EVENT_SEASONS.indexOf(a.season) - EVENT_SEASONS.indexOf(b.season) || Number(b.boss) - Number(a.boss) || a.name.localeCompare(b.name));
  return leaders;
}

/** The event gym leader this fight is against (and he has his real team), or "". */
export function eventLeaderFor(mapName: string | undefined, at: { x: number; y: number } | undefined, foe: FoeMon[]): string {
  const m = mapName ? mapNamed(mapName) : null;
  const npc = m && at ? (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y) : undefined;
  if (!m || !npc?.name) return "";
  const key = `${m.name}|${npc.name}`;
  if (!eventLeaders().some((l) => l.key === key)) return "";
  return checkTrainer(mapName, at, npc.name, foe).length ? "" : key;
}

export const dropsOf = (key: string): LeaderDrops => {
  const d = load().drops[key];
  // Once per account, always (owner, 2026-12-23): an older setting saved as "every win" reads as once.
  return d && Array.isArray(d.items) ? { items: d.items, once: true } : { items: [], once: true };
};
export const allDrops = (): Record<string, LeaderDrops> => ({ ...load().drops });

/** Check a drop list from the editor. */
export function cleanDrops(v: unknown): LeaderDrops | { error: string } {
  const items = Array.isArray((v as any)?.items) ? (v as any).items : null;
  if (!items) return { error: "That isn't a drop list." };
  if (items.length > DROP_MAX_ITEMS) return { error: `${DROP_MAX_ITEMS} drops at most.` };
  const out: DropEntry[] = [];
  for (const e of items) {
    const item = String(e?.item ?? "").trim();
    if (!itemDef(item)) return { error: `No item called "${item || "(empty)"}".` };
    const qty = Math.floor(Number(e?.qty));
    if (!(qty >= 1 && qty <= 999)) return { error: `${item}: how many has to be 1 to 999.` };
    const chance = Math.round(Number(e?.chance ?? 100) * 100) / 100;
    if (!(chance > 0 && chance <= 100)) return { error: `${item}: the chance has to be above 0 and at most 100%.` };
    out.push({ item, qty, chance });
  }
  return { items: out, once: true }; // once per account, always: the editor no longer offers "every win"
}
export function setDrops(key: string, d: LeaderDrops): LeaderDrops {
  const c = load();
  if (d.items.length) c.drops[key] = d; else delete c.drops[key];
  flush();
  return dropsOf(key);
}

/** What a win pays: the drops that rolled, or none (already paid once, or nothing set). */
export function rollDrops(key: string, flags: string[], rnd: () => number = Math.random): { items: { item: string; qty: number }[]; flag: string } {
  const d = dropsOf(key), flag = `eventdrop:${key}`;
  if (!d.items.length || flags.includes(flag)) return { items: [], flag };
  return { items: d.items.filter((e) => e.chance >= 100 || rnd() * 100 < e.chance).map(({ item, qty }) => ({ item, qty })), flag };
}
