// Events that happen ONCE A DAY AT A RANDOM TIME (the owner, 2026-12-23: the Fishing Contest and the
// Gold Rush). Each has one moment per UTC day, picked at random; when it comes, the next day's moment
// is picked. Kept in <PP_DATA_DIR>/daily-events.json, so a restart or a release neither loses the
// day's event nor gives a second one.
import fs from "node:fs";
import path from "node:path";

const DAY = 24 * 60 * 60_000;
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "daily-events.json");
let next: Record<string, number> | null = null;
function load(): Record<string, number> {
  if (next) return next;
  next = {};
  try {
    const r = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    if (r && typeof r === "object") for (const [k, v] of Object.entries(r)) if (Number.isFinite(v) && (v as number) > 0) next[k] = v as number;
  } catch { /* none yet */ }
  return next;
}
function save(): void {
  try {
    const f = FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(load()));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.error("[daily] could not save daily-events.json", e); }
}

/** A random moment in the UTC day that starts at `dayStart`, early enough for `lastsMs` to fit in it,
 *  and not before `notBefore`. Null when no such moment is left in that day. */
function pick(dayStart: number, lastsMs: number, notBefore: number, rnd: () => number): number | null {
  const from = Math.max(dayStart, notBefore), to = dayStart + DAY - lastsMs;
  return to > from ? Math.floor(from + rnd() * (to - from)) : null;
}

/** When `key` next happens (0: not set yet, see dailyDue). */
export const dailyNextAt = (key: string): number => load()[key] ?? 0;

/** Has `key`'s moment come? True at most once a UTC day: answering true picks tomorrow's moment.
 *  The first call ever only picks one: later today if the event still fits, or else tomorrow.
 *  A moment missed by more than `lateMs` (the server was down) is skipped, not run late. */
export function dailyDue(key: string, lastsMs: number, now = Date.now(), rnd: () => number = Math.random, lateMs = 3 * 60 * 60_000): boolean {
  const s = load();
  const today = Math.floor(now / DAY) * DAY;
  if (!s[key]) {
    s[key] = pick(today, lastsMs, now + 5 * 60_000, rnd) ?? pick(today + DAY, lastsMs, 0, rnd)!;
    save();
    return false;
  }
  if (now < s[key]) return false;
  const late = now - s[key] > lateMs;
  const dueDay = Math.floor(s[key] / DAY) * DAY;
  // The day after the one just used. A moment missed on an EARLIER day (the server was down over
  // midnight) is not today's: today still gets one if the event fits, or else tomorrow does.
  s[key] = (late && dueDay < today ? pick(today, lastsMs, now + 5 * 60_000, rnd) : null) ?? pick(Math.max(dueDay, today) + DAY, lastsMs, 0, rnd)!;
  save();
  return !late;
}

// ── When each daily event LAST happened, and who won it (/events). Its own file, daily-last.json. ──
export interface DailyLast { /** when it started */ at: number; where?: string; winner?: string; /** what they won it with */ what?: string }
const LAST_FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "daily-last.json");
let last: Record<string, DailyLast> | null = null;
function loadLast(): Record<string, DailyLast> {
  if (last) return last;
  last = {};
  try { const r = JSON.parse(fs.readFileSync(LAST_FILE(), "utf8")); if (r && typeof r === "object" && !Array.isArray(r)) last = r; } catch { /* none yet */ }
  return last!;
}
function saveLast(): void {
  try {
    const f = LAST_FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(loadLast()));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.error("[daily] could not save daily-last.json", e); }
}
/** `key` has just started (by itself or by an admin). */
export function dailyStarted(key: string, at = Date.now(), where?: string): void {
  loadLast()[key] = { at, ...(where ? { where: String(where).slice(0, 60) } : {}) };
  saveLast();
}
/** The last `key` was won. */
export function dailyWon(key: string, winner: string, what: string): void {
  const l = loadLast()[key];
  if (!l) return;
  l.winner = String(winner).slice(0, 40); l.what = String(what).slice(0, 120);
  saveLast();
}
export const dailyLast = (key: string): DailyLast | null => loadLast()[key] ?? null;

/** For tests. */
export function _resetDaily() { next = {}; last = {}; }
