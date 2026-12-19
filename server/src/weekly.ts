// "This week" leaderboards.
//
// Nothing extra is recorded while people play. At the start of each week (Monday 00:00 UTC) every
// trainer's running totals are copied into a snapshot; a trainer's weekly score is simply how far
// each total has moved past that snapshot. A trainer who did not exist when the snapshot was taken
// starts from zero, which is right: everything they have, they earned this week.
//
// The snapshot lives beside the saves (PP_DATA_DIR) so a restart or a deploy cannot reset the week.
// The very first snapshot is taken the first time the server runs with this code, so the first
// week counts from then.
import fs from "node:fs";
import path from "node:path";
import { allSaves } from "./saves.js";
import { caughtByWallet } from "./leaderboard.js";
import { claimedOf } from "./achievements.js";
import { TOUR_WIN_FLAG } from "./flags.js";

export type WeeklyMetric = "caught" | "fishing" | "mining" | "achievements" | "tournaments";
export const WEEKLY_METRICS: WeeklyMetric[] = ["caught", "fishing", "mining", "achievements", "tournaments"];

type Totals = Partial<Record<WeeklyMetric, number>>;
interface Snapshot { week: number; base: Record<string, Totals> }

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const file = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "weekly.json");

/** The Monday 00:00 UTC that starts the week `now` falls in. */
export function weekStart(now: number): number {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

/** Every trainer's running totals right now, by wallet. */
export function currentTotals(): Map<string, Totals> {
  const out = new Map<string, Totals>();
  const caught = caughtByWallet();
  for (const { wallet, blob } of allSaves()) {
    out.set(wallet, {
      caught: caught.get(wallet) ?? 0,
      fishing: num(blob.fishingXp),
      mining: num(blob.miningXp),
      achievements: claimedOf(blob).length,
      tournaments: Math.max(num(blob.tourWins), Array.isArray(blob.flags) && blob.flags.includes(TOUR_WIN_FLAG) ? 1 : 0),
    });
  }
  return out;
}

let snap: Snapshot | null = null;

function load(): Snapshot | null {
  try {
    const s = JSON.parse(fs.readFileSync(file(), "utf8")) as Snapshot;
    return typeof s?.week === "number" && s.base && typeof s.base === "object" ? s : null;
  } catch { return null; }
}

function write(s: Snapshot) {
  try {
    const f = file(), tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, f); // whole or not at all
  } catch (e) { console.warn("[weekly] save failed", e); }
}

/** Make sure the snapshot belongs to this week; take a new one if the week has turned. */
export function rollWeek(now = Date.now()): Snapshot {
  snap ??= load();
  const week = weekStart(now);
  if (!snap || snap.week !== week) {
    const base: Record<string, Totals> = {};
    for (const [w, t] of currentTotals()) base[w] = t;
    snap = { week, base };
    // An empty snapshot is only written if the game truly has nobody yet; if the saves failed to
    // load, writing it would make everyone's whole history count as "this week" once they return.
    if (Object.keys(base).length) write(snap);
    console.log(`[weekly] new week ${new Date(week).toISOString().slice(0, 10)}: ${Object.keys(base).length} trainers`);
  }
  return snap;
}

/** How far each trainer has moved on one metric this week (wallet → gain), gains above 0 only. */
export function weeklyGains(metric: WeeklyMetric, now = Date.now()): Map<string, number> {
  const s = rollWeek(now);
  const out = new Map<string, number>();
  for (const [w, t] of currentTotals()) {
    const gain = (t[metric] ?? 0) - (s.base[w]?.[metric] ?? 0);
    if (gain > 0) out.set(w, gain); // a total can only go down if a save was reset: that is no gain
  }
  return out;
}

/** When the current week ends (ms), for the website's "resets in" line. */
export const weekEnds = (now = Date.now()) => weekStart(now) + 7 * 86_400_000;

let clock: NodeJS.Timeout | null = null;
/** Check once a minute, so the snapshot is taken right at the turn of the week even if nobody
 *  opens a weekly board until later (a late snapshot would swallow those hours' gains). */
export function startWeeklyClock() {
  if (clock) return;
  rollWeek();
  clock = setInterval(() => rollWeek(), 60_000);
  clock.unref();
}

/** Tests only. */
export function resetWeeklyForTests() { snap = null; if (clock) { clearInterval(clock); clock = null; } }
