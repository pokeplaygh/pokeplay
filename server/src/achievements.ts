// Achievements, server-side. The client used to notice a finished achievement, add the rewards to
// its own bag and tick it off in its own list, so a tampered one could pay itself every reward in
// the table (30 Day GM Tickets, IV Resets, the Master Rod) or the same one over and over. The
// server pays now, and `achievementsClaimed` is a server-owned field of the save: the room strips
// it from what the client sends.
//
// What is checked: the progress, worked out here from the STORED save, and that each achievement
// pays once. What that progress rests on is only as trustworthy as the save field behind it:
// mining XP is server-owned already; the story flags, the Pokédex, fishing XP, battle earnings and
// the party's levels are still written by the client, until those move over too.
//
// Pure functions over the stored record, so they test without a room. Nothing is mutated.
import { achievementProgress, deedsOf, ppEarnedOf, type AchievementRule, type AchStats } from "@pn/shared";
import { readJson } from "./battlecheck.js";

let table: AchievementRule[] | null = null;
export function achievementTable(): AchievementRule[] {
  table ??= readJson<AchievementRule[]>("data/achievements.json", []);
  return table;
}

const strings = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The stats achievements are measured against, read from a stored save. */
export function achStats(blob: unknown): AchStats {
  const b = (blob && typeof blob === "object" ? blob : {}) as Record<string, unknown>;
  let topLevel = 0;
  for (const list of [b.party, b.storage])
    if (Array.isArray(list)) for (const m of list) topLevel = Math.max(topLevel, num((m as { level?: unknown } | null)?.level));
  return {
    hasStarter: b.hasStarter === true,
    flags: strings(b.flags),
    caught: strings(b.caught),
    fishingXp: num(b.fishingXp),
    miningXp: num(b.miningXp),
    earnings: num(b.totalBattleEarnings),
    topLevel,
    ppEarned: ppEarnedOf(b),
    deeds: deedsOf(b).length,
  };
}

export const claimedOf = (blob: unknown): number[] => {
  const c = (blob as { achievementsClaimed?: unknown } | null)?.achievementsClaimed;
  return Array.isArray(c) ? c.filter((x): x is number => Number.isInteger(x)) : [];
};

/** Pay every achievement the stored save has finished and not been paid for. `done` is empty when
 *  nothing is owed; otherwise `claimed` and `bag` are what to store. */
export function claimAchievements(blob: unknown, bag: Record<string, number>, rules: AchievementRule[] = achievementTable()):
  { done: number[]; claimed: number[]; bag: Record<string, number>; rewards: { item: string; qty: number }[] } {
  const stats = achStats(blob);
  const claimed = claimedOf(blob);
  const done: number[] = [];
  const nextBag = { ...bag };
  const rewards: { item: string; qty: number }[] = [];
  for (const a of rules) {
    if (claimed.includes(a.id) || done.includes(a.id)) continue;
    if (!(a.requirement > 0) || achievementProgress(a.id, stats) < a.requirement) continue;
    done.push(a.id);
    for (const r of a.rewards ?? []) {
      const qty = Math.floor(num(r.amount));
      if (!r.item || qty <= 0) continue;
      nextBag[r.item] = (nextBag[r.item] ?? 0) + qty;
      rewards.push({ item: r.item, qty });
    }
  }
  return { done, claimed: [...claimed, ...done], bag: nextBag, rewards };
}

/** Key items that open a door. An achievement paid before one of these was among its rewards
 *  (Collector IV and the Castle Key; Collector III and the Mossy Key, the original's "achievement
 *  prize for having 350 Pokémon caught") still owes it: the room hands it over on load. */
const KEY_REWARDS = new Set(["Castle Key", "Mossy Key"]);
export function owedKeyItems(blob: unknown, bag: Record<string, number>, rules: AchievementRule[] = achievementTable()): string[] {
  const claimed = claimedOf(blob);
  const out: string[] = [];
  for (const a of rules)
    if (claimed.includes(a.id))
      for (const r of a.rewards ?? []) if (KEY_REWARDS.has(r.item) && !((bag[r.item] ?? 0) > 0) && !out.includes(r.item)) out.push(r.item);
  return out;
}
