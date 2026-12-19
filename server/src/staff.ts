// Staff ranks below admin (the original had them too): MODERATORS and GLOBAL MODERATORS.
// Only an admin hands them out (Dev Panel → a trainer → Rank). They are kept in staff.json in the
// data folder, by wallet, and never on the save: the save is partly the client's to write.
//
//   mod        green name. /mute and /unmute, nothing else.
//   globalmod  light-blue name. /mute /unmute /kick /ban /unban, /tp, and the Staff Panel: find any
//              trainer and look at their account, Pokémon and items (read only).
//
// A staff member can only act on someone of a LOWER level (admin 3 > global mod 2 > mod 1 > player 0).
import fs from "node:fs";
import path from "node:path";

export type Staff = "mod" | "globalmod";
export const STAFF_LABEL: Record<Staff, string> = { mod: "Chat Moderator", globalmod: "Global Moderator" };
export const isStaff = (v: unknown): v is Staff => v === "mod" || v === "globalmod";

let staff: Record<string, Staff> = {};
let file: string | null = null;

/** Read staff.json from the data folder (once; tests that never call it stay in memory). */
export function keepStaff(f = path.join(process.env.PP_DATA_DIR || process.cwd(), "staff.json")) {
  if (file === f) return;
  file = f;
  try {
    const raw = JSON.parse(fs.readFileSync(f, "utf8"));
    staff = {};
    for (const [w, s] of Object.entries(raw ?? {})) if (isStaff(s)) staff[w] = s;
  } catch { /* none yet */ }
}
function save() {
  if (!file) return;
  try { fs.writeFileSync(file + ".tmp", JSON.stringify(staff, null, 1)); fs.renameSync(file + ".tmp", file); }
  catch (e: any) { console.warn("[staff] could not save:", e?.message); }
}

export const getStaff = (wallet?: string): Staff | undefined => (wallet ? staff[wallet] : undefined);
export function setStaff(wallet: string, s: Staff | null) {
  if (s) staff[wallet] = s; else delete staff[wallet];
  save();
}
export function resetStaff() { staff = {}; file = null; }

/** admin 3, global mod 2, mod 1, player 0. */
export function staffLevel(admin: boolean, s?: Staff): number {
  return admin ? 3 : s === "globalmod" ? 2 : s === "mod" ? 1 : 0;
}

const ACTIONS: Record<number, ReadonlySet<string>> = {
  1: new Set(["mute", "unmute"]),
  2: new Set(["mute", "unmute", "kick", "ban", "unban"]),
};
/** May someone of this level take this moderation action at all? (Admins may take every one.) */
export function mayModerate(level: number, action: string): boolean {
  return level >= 3 || !!ACTIONS[level]?.has(action);
}
/** Global mods and admins may look at accounts and teleport. */
export const mayView = (level: number) => level >= 2;
