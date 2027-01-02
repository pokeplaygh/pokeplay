// MAINTENANCE MODE (the owner, 2026-12-27). While it is on, only admins and Global Moderators may
// be in the game: everyone else (players, Chat Moderators, spectators, guests) is refused at the
// door and sees the maintenance screen, and whoever is online when it starts is sent out to it.
//
// CLOSED (the owner, 2026-12-31) is the same lock with another face: `closed: true` shows players an
// "Opening soon" screen instead of the maintenance one. It is for the days before the $PLAY launch:
// the game is shut while the owner posts about it, and the launch watcher opens it the moment the
// token is picked up (playlaunch.ts, WorldRoom onPlayLaunched). One click in the Dev Panel either way.
//
// It is switched in the Dev Panel (Server page) by an admin, and kept in maintenance.json in the
// data folder, so it stays on across the restarts and deploys it is usually there for.
import fs from "node:fs";
import path from "node:path";
import { isAdmin } from "./ranks.js";
import { getStaff } from "./staff.js";
import { getName } from "./saves.js";

export interface Maintenance { on: boolean; closed: boolean; message: string; since: number; by: string }
const OFF: Maintenance = { on: false, closed: false, message: "", since: 0, by: "" };
export const MAINTENANCE_MESSAGE_MAX = 200;

let state: Maintenance | null = null;
let loadedFrom = "";
const fileOf = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "maintenance.json");

function load(): Maintenance {
  const f = fileOf();
  if (state && loadedFrom === f) return state;
  loadedFrom = f;
  try {
    const raw = JSON.parse(fs.readFileSync(f, "utf8"));
    state = { on: raw?.on === true, closed: raw?.on === true && raw?.closed === true, message: clean(raw?.message), since: Number(raw?.since) || 0, by: String(raw?.by ?? "").slice(0, 40) };
  } catch { state = { ...OFF }; }
  return state;
}
const clean = (text: unknown): string =>
  String(text ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAINTENANCE_MESSAGE_MAX);

/** How it stands now. */
export const maintenance = (): Maintenance => ({ ...load() });
/** What anyone may know (the screen shows it): never who switched it. */
export const maintenancePublic = (): { on: boolean; closed: boolean; message: string; since: number } => {
  const m = load();
  return { on: m.on, closed: m.on && m.closed, message: m.on ? m.message : "", since: m.on ? m.since : 0 };
};

/** Switch it. `message` is the owner's own line for the screen (optional). `closed`: the "Opening
 *  soon" face of it, not the maintenance one. */
export function setMaintenance(on: boolean, message: unknown, by: string, now = Date.now(), closed = false): Maintenance {
  load();
  state = on ? { on: true, closed, message: clean(message), since: now, by: String(by).slice(0, 40) } : { ...OFF };
  const f = fileOf();
  try { fs.writeFileSync(f + ".tmp", JSON.stringify(state, null, 1)); fs.renameSync(f + ".tmp", f); }
  catch (e: any) { console.warn("[maintenance] could not save:", e?.message); }
  return { ...state };
}

/** May this wallet be in the game right now? Always, unless maintenance is on: then admins and
 *  Global Moderators only. No wallet (a spectator, a guest) is nobody. */
export function maintenanceLets(wallet?: string): boolean {
  if (!load().on) return true;
  return !!wallet && (isAdmin(wallet, getName(wallet) ?? undefined) || getStaff(wallet) === "globalmod");
}

/** Test seam: forget what was read. */
export function _resetMaintenance() { state = null; loadedFrom = ""; }
