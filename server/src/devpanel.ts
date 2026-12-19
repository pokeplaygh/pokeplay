// The in-game Dev Panel's server side (client/src/devpanel.ts draws it). Every dev:* message is
// re-checked against the sender's ADMIN rank in WorldRoom; this file holds the pure parts: what a
// player looks like to an admin, the inventory edits, and the log of what admins did.
import fs from "node:fs";
import path from "node:path";
import { projectInventory, type Inventory } from "./inventory.js";
import { recalcMaxHp, type SrvMon } from "./progression.js";
import { Dex } from "@pkmn/sim";

// --- the action log -------------------------------------------------------------------------------
export interface DevLogEntry { at: number; admin: string; text: string }
const LOG_MAX = 1000;
const log: DevLogEntry[] = [];
let logFile: string | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;

/** Keep the log on disk (devlog.json in the data folder) and read back what is there. Called once by
 *  the room; tests don't, so theirs stays in memory. */
export function keepDevLog(file = path.join(process.env.PP_DATA_DIR || process.cwd(), "devlog.json")) {
  if (logFile === file) return;
  logFile = file;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(raw)) {
      const old = raw.filter((e) => e && typeof e.at === "number" && typeof e.admin === "string" && typeof e.text === "string");
      log.unshift(...old.slice(-LOG_MAX));
      if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
    }
  } catch { /* no log yet */ }
}
function saveLog() {
  if (!logFile || writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try { fs.writeFileSync(logFile + ".tmp", JSON.stringify(log)); fs.renameSync(logFile + ".tmp", logFile!); }
    catch (e: any) { console.warn("[dev] could not save the log:", e?.message); }
  }, 1000);
  (writeTimer as any).unref?.();
}

/** Note an admin action (kept for the panel's Log tab, newest last, and printed to the journal). */
export function devLog(admin: string, text: string, now = Date.now()) {
  log.push({ at: now, admin, text });
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  console.log(`[dev] ${admin}: ${text}`);
  saveLog();
}
export const devLogEntries = (): DevLogEntry[] => [...log].reverse();
export function resetDevLog() { log.length = 0; }

// --- what the panel shows about a player ------------------------------------------------------------
export interface DevMon { uid?: string; species: string; name: string; level: number; shiny: boolean; form?: string; nature?: string; ability?: string; heldItem?: string; ivTotal: number; moves: string[]; catcher?: string }
const monView = (m: SrvMon): DevMon => ({
  uid: m.uid, species: String(m.species ?? ""), name: String(m.name ?? m.species ?? "?"), level: Number(m.level) | 0, shiny: !!m.shiny, form: m.form,
  nature: m.nature, ability: m.ability, heldItem: m.heldItem, catcher: m.catcher,
  ivTotal: m.ivs ? Object.values(m.ivs).reduce((s: number, v) => s + (Number(v) || 0), 0) : 0,
  moves: Array.isArray(m.moves) ? m.moves.map((x: any) => String(x?.id ?? x?.name ?? "")).filter(Boolean) : [],
});

export function playerView(wallet: string, blob: unknown, extra: { online: boolean; map?: number; mapName?: string; clan?: string; isAdmin: boolean; credits: number }) {
  const b = (blob && typeof blob === "object" ? blob : {}) as Record<string, any>;
  const inv = projectInventory(b);
  const bag = Object.entries(inv.bag).filter(([, n]) => (Number(n) | 0) > 0).map(([name, qty]) => ({ name, qty: Number(qty) | 0 })).sort((a, c) => a.name.localeCompare(c.name));
  return {
    name: String(b.name ?? "?"), wallet, online: extra.online, map: extra.map, mapName: extra.mapName, clan: extra.clan, isAdmin: extra.isAdmin,
    money: Number(b.money) || 0, pp: Number(b.pp) || 0, credits: extra.credits,
    caught: Array.isArray(b.caught) ? b.caught.length : 0,
    createdAt: typeof b.createdAt === "string" ? b.createdAt : "",
    gmUntil: Number(b.gmUntil) || 0, mutedUntil: Number(b.mutedUntil) || 0, bannedUntil: Number(b.bannedUntil) || 0,
    party: inv.party.map(monView), storage: inv.storage.map(monView), bag,
    boxItems: inv.itemBox.items.map((i) => ({ name: String(i.name), qty: Number(i.qty) | 0 })), boxMons: inv.itemBox.pokemon.map(monView),
  };
}

// --- inventory edits ---------------------------------------------------------------------------------
export type DevWhere = "party" | "storage" | "boxMons" | "bag" | "boxItems";
const pick = (list: SrvMon[], index: number, uid?: string): number => {
  if (uid) return list.findIndex((m) => m.uid === uid);
  return index >= 0 && index < list.length ? index : -1;
};

/** Remove one Pokémon or set an item's count. Returns the fields to write back, or an error. Pure:
 *  works on a copy of the save's inventory. A player always keeps at least one party Pokémon. */
export function devEdit(blob: unknown, e: { where: DevWhere; index?: number; uid?: string; item?: string; qty?: number }): { patch?: Partial<Record<"party" | "storage" | "bag" | "itemBox", unknown>>; did?: string; error?: string } {
  const inv: Inventory = projectInventory(blob);
  const idx = Number.isInteger(e.index) ? (e.index as number) : -1;
  if (e.where === "party" || e.where === "storage" || e.where === "boxMons") {
    const list = e.where === "boxMons" ? [...inv.itemBox.pokemon] : [...inv[e.where]];
    const i = pick(list, idx, e.uid);
    if (i < 0) return { error: "That Pokémon isn't there any more." };
    if (e.where === "party" && list.length <= 1) return { error: "A trainer must keep at least one Pokémon in their party." };
    const [gone] = list.splice(i, 1);
    const did = `deleted ${gone.shiny ? "shiny " : ""}${gone.name ?? gone.species} Lv ${gone.level | 0} (${e.where === "party" ? "party" : e.where === "storage" ? "PC" : "Item Box"})`;
    if (e.where === "boxMons") return { patch: { itemBox: { ...inv.itemBox, pokemon: list } }, did };
    return { patch: { [e.where]: list }, did };
  }
  const item = String(e.item ?? "").trim().slice(0, 60);
  const qty = Math.max(0, Math.min(999_999, Math.floor(Number(e.qty) || 0)));
  if (!item) return { error: "No item given." };
  if (e.where === "bag") {
    const before = Number(inv.bag[item]) | 0;
    if (!(item in inv.bag)) return { error: `They have no ${item}.` };
    const bag = { ...inv.bag };
    if (qty > 0) bag[item] = qty; else delete bag[item];
    return { patch: { bag }, did: qty > 0 ? `set ${item} ${before} → ${qty} (bag)` : `deleted ${before}× ${item} (bag)` };
  }
  if (e.where === "boxItems") {
    const items = inv.itemBox.items.map((x) => ({ ...x }));
    const i = idx >= 0 && idx < items.length && items[idx].name === item ? idx : items.findIndex((x) => x.name === item);
    if (i < 0) return { error: `There is no ${item} in their Item Box.` };
    const before = items[i].qty | 0;
    if (qty > 0) items[i].qty = qty; else items.splice(i, 1);
    return { patch: { itemBox: { ...inv.itemBox, items } }, did: qty > 0 ? `set ${item} ${before} → ${qty} (Item Box)` : `deleted ${before}× ${item} (Item Box)` };
  }
  return { error: "Unknown place." };
}

// --- one Pokémon, in full, and an admin's edit of its IVs / EVs / nature / ability -------------------
export type MonPlace = "party" | "storage" | "boxMons";
const PLACE_LABEL: Record<MonPlace, string> = { party: "party", storage: "PC", boxMons: "Item Box" };
const STATS = ["hp", "atk", "def", "spa", "spd", "spe"] as const;
const STAT_LABEL: Record<string, string> = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
export const EV_MAX = 252, EV_TOTAL_MAX = 510, IV_MAX = 31;

/** Find a Pokémon by its uid anywhere the account keeps them. */
export function devFindMon(blob: unknown, uid: string): { where: MonPlace; mon: SrvMon } | null {
  if (!uid) return null;
  const inv = projectInventory(blob);
  const lists: [MonPlace, SrvMon[]][] = [["party", inv.party], ["storage", inv.storage], ["boxMons", inv.itemBox.pokemon]];
  for (const [where, list] of lists) {
    const mon = list.find((m) => m.uid === uid);
    if (mon) return { where, mon: JSON.parse(JSON.stringify(mon)) };
  }
  return null;
}

/** The abilities this species can have (its two normal ones and its hidden one). */
export function speciesAbilities(species: string): string[] {
  const sp = Dex.species.get(String(species).toLowerCase().replace(/[^a-z0-9]/g, "")) as any;
  if (!sp?.exists) return [];
  return [...new Set(Object.values(sp.abilities ?? {}).map(String).filter(Boolean))];
}
const NATURE_NAMES = new Set(Dex.natures.all().map((n) => n.name));

export interface MonChange { ivs?: Record<string, unknown>; evs?: Record<string, unknown>; nature?: unknown; ability?: unknown }

/** An admin sets one Pokémon's IVs, EVs, nature and/or ability. Pure: returns the fields to write
 *  back. Every value is checked (IVs 0-31, EVs 0-252 and 510 in all, a real nature, an ability this
 *  species can have). Max HP follows the new HP IV / EV, and current HP keeps its share of it. */
export function devMonSet(blob: unknown, uid: string, c: MonChange): { patch?: Partial<Record<"party" | "storage" | "itemBox", unknown>>; mon?: SrvMon; where?: MonPlace; did?: string; error?: string } {
  const inv: Inventory = projectInventory(blob);
  const lists: Record<MonPlace, SrvMon[]> = { party: [...inv.party], storage: [...inv.storage], boxMons: [...inv.itemBox.pokemon] };
  let where: MonPlace | undefined, i = -1;
  for (const k of ["party", "storage", "boxMons"] as MonPlace[]) { i = uid ? lists[k].findIndex((m) => m.uid === uid) : -1; if (i >= 0) { where = k; break; } }
  if (!where) return { error: "That Pokémon isn't there any more." };
  const old = lists[where][i];
  const mon: SrvMon = JSON.parse(JSON.stringify(old));
  const changes: string[] = [];
  const statsFrom = (raw: Record<string, unknown> | undefined, max: number, what: string): Record<string, number> | string | undefined => {
    if (!raw || typeof raw !== "object") return undefined;
    const out: Record<string, number> = {};
    for (const k of STATS) {
      const v = Number(raw[k]);
      if (!Number.isInteger(v) || v < 0 || v > max) return `${what} for ${STAT_LABEL[k]} must be a whole number from 0 to ${max}.`;
      out[k] = v;
    }
    return out;
  };
  const ivs = statsFrom(c.ivs, IV_MAX, "The IV");
  if (typeof ivs === "string") return { error: ivs };
  const evs = statsFrom(c.evs, EV_MAX, "The EV");
  if (typeof evs === "string") return { error: evs };
  if (evs && STATS.reduce((s, k) => s + evs[k], 0) > EV_TOTAL_MAX) return { error: `EVs can add up to ${EV_TOTAL_MAX} at most.` };
  const diff = (a: Record<string, number> | undefined, b: Record<string, number>) => STATS.filter((k) => (Number(a?.[k]) || 0) !== b[k]).map((k) => `${STAT_LABEL[k]} ${Number(a?.[k]) || 0}→${b[k]}`).join(", ");
  if (ivs) { const d = diff(mon.ivs as any, ivs); if (d) changes.push(`IVs ${d}`); mon.ivs = ivs as any; }
  if (evs) { const d = diff(mon.evs as any, evs); if (d) changes.push(`EVs ${d}`); mon.evs = evs as any; }
  if (c.nature !== undefined) {
    const n = String(c.nature);
    if (!NATURE_NAMES.has(n)) return { error: `"${n.slice(0, 20)}" isn't a nature.` };
    if (n !== mon.nature) changes.push(`nature ${mon.nature ?? "none"}→${n}`);
    mon.nature = n;
  }
  if (c.ability !== undefined) {
    const a = String(c.ability);
    const allowed = speciesAbilities(mon.species);
    if (!allowed.includes(a)) return { error: `${mon.name ?? mon.species} can't have ${a.slice(0, 30)}. It can have ${allowed.join(", ") || "nothing"}.` };
    if (a !== mon.ability) changes.push(`ability ${mon.ability ?? "default"}→${a}`);
    mon.ability = a;
  }
  if (!changes.length) return { error: "Nothing changed." };
  const share = old.maxHp > 0 ? Math.max(0, Math.min(1, old.hp / old.maxHp)) : 1;
  recalcMaxHp(mon);
  mon.hp = old.hp <= 0 ? 0 : Math.max(1, Math.min(mon.maxHp, Math.round(mon.maxHp * share)));
  lists[where][i] = mon;
  const did = `${mon.shiny ? "shiny " : ""}${mon.name ?? mon.species} Lv ${mon.level | 0} (${PLACE_LABEL[where]}): ${changes.join("; ")}`;
  if (where === "boxMons") return { patch: { itemBox: { ...inv.itemBox, pokemon: lists.boxMons } }, mon, where, did };
  return { patch: { [where]: lists[where] }, mon, where, did };
}
