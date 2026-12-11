// The website's leaderboards.
//
// "Caught" has its own store (leaderboard.ts) because it tracks unique species
// over time. The three boards here are derived straight from the SAVE BLOBS,
// which already hold everything they need — badges, story flags, fishing/mining
// XP. Nothing new has to be recorded, and nothing can drift out of sync with a
// trainer's real progress.
import { allSaves } from "./saves.js";
import { hiddenFromBoards } from "./ranks.js";
import { trainerLevel } from "./profile.js";

/** The five regional Elite Fours. Beating one sets its flag on the save. */
export const E4_FLAGS = [
  "beatKantoE4",
  "beatJohtoE4",
  "beatHoennE4",
  "beatSinnohE4",
  "beatUnovaE4",
] as const;

/** 8 badges per region across 5 regions. */
export const BADGE_TOTAL = 40;
export const E4_TOTAL = E4_FLAGS.length;

/**
 * PROGRESS is measured in MILESTONES: every gym badge, plus every Elite Four
 * cleared. 40 + 5 = 45.
 *
 * Why one combined number rather than ranking on badges alone: an Elite Four is
 * the wall at the end of a region, and a trainer who has cleared one is plainly
 * further along than one who has not — but badges alone cannot see that, because
 * the E4 grants none. Counting each cleared E4 as a milestone lets the board
 * order the endgame instead of flattening it. Both parts are still shown, so
 * "32 badges · 4 E4" reads honestly.
 */
export const MILESTONE_TOTAL = BADGE_TOTAL + E4_TOTAL;

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export type BoardId = "caught" | "progress" | "fishing" | "mining" | "tower";

export interface BoardRow {
  name: string;
  /** The value the board ranks on — always the bar's numerator. */
  score: number;
  /** Progress only. */
  badges?: number;
  e4?: number;
  /** Fishing / mining only. */
  level?: number;
  xp?: number;
  /** Battle Tower only — the best streak ever reached. */
  streak?: number;
}

/** The Battle Tower tops out around a streak of 36 (Lv100 opponents); the bar is
 *  drawn against 50, which is a genuinely elite run rather than a theoretical max. */
export const TOWER_BAR = 50;

/** Named trainers only: an unnamed save has never been claimed by anyone. */
function named() {
  return allSaves()
    .map(({ wallet, blob }) => ({ wallet, blob, name: typeof blob.name === "string" ? blob.name : "" }))
    .filter((t) => t.name && !hiddenFromBoards(t.wallet, t.name)); // never the admin or a test bot (ranks.ts)
}

export function progressBoard(top = 100): BoardRow[] {
  return named()
    .map(({ blob, name }) => {
      const badges = new Set(arr(blob.badges)).size; // each badge once (a save could repeat one)
      const flags = new Set(arr(blob.flags));
      const e4 = E4_FLAGS.filter((f) => flags.has(f)).length;
      return { name, badges, e4, score: badges + e4 };
    })
    .filter((r) => r.score > 0)
    // Ties break on Elite Fours: clearing one is the harder milestone.
    .sort((a, b) => b.score - a.score || b.e4 - a.e4 || a.name.localeCompare(b.name))
    .slice(0, top);
}

function xpBoard(field: "fishingXp" | "miningXp", top: number): BoardRow[] {
  return named()
    .map(({ blob, name }) => {
      const xp = num(blob[field]);
      return { name, xp, level: trainerLevel(xp), score: xp };
    })
    .filter((r) => r.xp! > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, top);
}

export const fishingBoard = (top = 100) => xpBoard("fishingXp", top);

/** Best Battle Tower streak. `towerBest` is the trophy — the highest ever reached,
 *  not the run currently in progress (which resets to 0 on a loss). */
export function towerBoard(top = 100): BoardRow[] {
  return named()
    .map(({ blob, name }) => {
      const streak = num(blob.towerBest);
      return { name, streak, score: streak };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, top);
}
export const miningBoard = (top = 100) => xpBoard("miningXp", top);

/** The denominator each board's progress bar is drawn against. */
export const MAX_LEVEL = 100;
