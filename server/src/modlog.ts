// The moderation log: every mute, unmute, ban, unban and kick (staff or command), every automatic
// spam mute, every chat message the filter refused (links, contract addresses), and every trainer
// the bot watch (botwatch.ts) flagged for a moderator to look at. Shown in the
// Dev Panel's 🛡 Moderation tab (admins and global mods only, checked in WorldRoom). Kept on disk
// (modlog.json in the data folder) so it survives a restart, like devlog.json.
import fs from "node:fs";
import path from "node:path";

export type ModAction = "mute" | "unmute" | "ban" | "unban" | "kick" | "automute" | "blocked" | "flagged";
export interface ModLogEntry {
  at: number;
  action: ModAction;
  /** Who did it: a staff member's name, or "Auto" for the chat filter. */
  by: string;
  /** The player it was done to. */
  target: string;
  /** For how long, why, or what the refused message said. */
  detail: string;
}

const MAX = 2000;
const ACTIONS: ModAction[] = ["mute", "unmute", "ban", "unban", "kick", "automute", "blocked", "flagged"];
const log: ModLogEntry[] = [];
let file: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Read back what is on disk and keep writing there. Called once by the room; tests don't. */
export function keepModLog(f = path.join(process.env.PP_DATA_DIR || process.cwd(), "modlog.json")) {
  if (file === f) return;
  file = f;
  try {
    const raw = JSON.parse(fs.readFileSync(f, "utf8"));
    if (Array.isArray(raw)) {
      const ok = raw.filter((e) => e && typeof e.at === "number" && ACTIONS.includes(e.action) && typeof e.target === "string");
      log.unshift(...ok.slice(-MAX));
      if (log.length > MAX) log.splice(0, log.length - MAX);
    }
  } catch { /* no log yet */ }
}

function save() {
  if (!file || timer) return;
  timer = setTimeout(() => {
    timer = null;
    try { fs.writeFileSync(file + ".tmp", JSON.stringify(log)); fs.renameSync(file + ".tmp", file!); }
    catch (e: any) { console.warn("[mod] could not save the log:", e?.message); }
  }, 1000);
  (timer as any).unref?.();
}

/** Note one moderation event. Text is trimmed so one entry can never bloat the file. */
export function modLog(action: ModAction, by: string, target: string, detail = "", now = Date.now()) {
  log.push({ at: now, action, by: String(by).slice(0, 40), target: String(target).slice(0, 40), detail: String(detail).slice(0, 160) });
  if (log.length > MAX) log.splice(0, log.length - MAX);
  console.log(`[mod] ${by} ${action} ${target}${detail ? " · " + detail : ""}`);
  save();
}

/** Newest first. */
export const modLogEntries = (limit = 500): ModLogEntry[] => log.slice(-limit).reverse();
export function resetModLog() { log.length = 0; }
