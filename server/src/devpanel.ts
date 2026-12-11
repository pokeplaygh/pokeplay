// The in-game Dev Panel's server side (client/src/devpanel.ts draws it). Every dev:* message is
// re-checked against the sender's ADMIN rank in WorldRoom; this file holds the pure parts: what a
// player looks like to an admin, the inventory edits, and the log of what admins did.
import fs from "node:fs";
import path from "node:path";
import { projectInventory, type Inventory } from "./inventory.js";
import type { SrvMon } from "./progression.js";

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
