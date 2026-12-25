// Achievements — faithfully restored from the original game's Resources/data/achievements.json
// (34 entries: id/order/title/difficulty/desc/requirement/rewards). Progress is derived from
// the equivalent PokePlay player stats; rewards auto-grant on completion (retroactively for
// existing progress) and are guarded by player.achievementsClaimed so nothing double-grants.
// A few achievements depend on systems not built yet (Philanthropist Points, PvP tournaments,
// the Ancient Dungeon, Johto/Unova champions) — they're shown faithfully but sit at 0 until
// their system ships and their progress source below starts returning a real value.

//
// The SERVER pays them now: this file works out progress for the window, and when something looks
// finished it sends the save and asks. The server decides from the stored save, puts the rewards in
// the stored bag and answers; `achievementsClaimed` is its list, not ours.

import { achievementProgress, type AchievementRule, type AchReward } from "@pn/shared";
import { player, addItem, saveNow } from "./state";

export type { AchReward };
export interface Achievement extends AchievementRule {
  order: number;
  title: string;
  difficulty: string; // Easy | Medium | Hard | Master
  desc: string;
}

export let ACHIEVEMENTS: Achievement[] = [];

/** Load the achievement table (sorted by the original display `order`). */
export async function loadAchievements(): Promise<void> {
  const data: Achievement[] = await fetch("/data/achievements.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => []);
  ACHIEVEMENTS = data.slice().sort((a, b) => a.order - b.order);
}

function highestOwnedLevel(): number {
  let m = 0;
  for (const p of [...player.party, ...player.storage]) if (p && p.level > m) m = p.level;
  return m;
}
/** Current progress toward an achievement (uncapped; compare against `requirement`). The rules are
 *  shared with the server, which runs the same ones over the stored save before it pays. */
export function progressOf(a: Achievement): number {
  return achievementProgress(a.id, {
    hasStarter: player.hasStarter,
    flags: player.flags,
    caught: player.caught,
    fishingXp: player.fishingXp,
    miningXp: player.miningXp,
    earnings: player.totalBattleEarnings || 0,
    ppEarned: player.ppEarned || 0,
    deeds: (player.deeds ?? []).length,
    topLevel: highestOwnedLevel(),
  });
}

export type AchStatus = "zero" | "started" | "finished";
export function statusOf(a: Achievement): AchStatus {
  const p = progressOf(a);
  if (p >= a.requirement) return "finished";
  return p > 0 ? "started" : "zero";
}

// Chat-notice hook (set by the UI layer) so any module can complete achievements and
// have the reward announced in chat, without achievements.ts depending on the chat UI.
let notifier: ((a: Achievement) => void) | null = null;
export function setAchievementNotifier(fn: (a: Achievement) => void) { notifier = fn; }

// How to reach the server (set by the world scene once it is connected).
type ClaimReply = { done?: number[]; claimed?: number[]; rewards?: { item: string; qty: number }[]; error?: string };
let claimer: (() => Promise<ClaimReply>) | null = null;
export function setAchievementClaimer(fn: () => Promise<ClaimReply>) { claimer = fn; }

/** Take the server's answer: its claimed list becomes ours, and what it paid is mirrored into the
 *  bag. Returns the achievements it just paid. */
export function applyAchievementClaim(m: ClaimReply): Achievement[] {
  if (Array.isArray(m.claimed)) player.achievementsClaimed = m.claimed.slice();
  for (const r of m.rewards ?? []) addItem(r.item, r.qty);
  return (m.done ?? []).map((id) => ACHIEVEMENTS.find((a) => a.id === id)).filter((a): a is Achievement => !!a);
}

let asking = false;
/** If anything looks finished and unpaid, ask the server to pay it, and chat-notify what it paid.
 *  Safe to call liberally (after catches, battles, XP gains, or on opening the window): it asks
 *  only when there is something to claim, and never twice at once. */
export function runAchievementCheck(): void {
  if (!ACHIEVEMENTS.length || !claimer || asking) return; // table not loaded yet / offline / already asking
  if (!ACHIEVEMENTS.some((a) => !player.achievementsClaimed.includes(a.id) && progressOf(a) >= a.requirement)) return;
  asking = true;
  saveNow(); // the server judges the stored save: it has to hold what we just did
  claimer().then((m) => { for (const a of applyAchievementClaim(m)) notifier?.(a); })
    .catch(() => {})
    .finally(() => { asking = false; });
}
