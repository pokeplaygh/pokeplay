// Quests, server-side. The client used to keep the count and pay itself the reward, so a tampered
// one could claim an Ability Capsule a day (and a Magmarizer, and Net Balls) without catching a
// thing. The count now moves only when a wild battle THE SERVER RAN ends on a map that counts, and
// the reward is paid here. `quests` is a server-owned field of the save: the room strips it from
// what the client sends.
//
// Pure functions over the stored record, so they test without a room. Each returns the new book
// (never mutates the one it was given: getSave hands out live references).
import { QUEST_RULES, questCounts, questPhaseOf, questRule, type QuestBook } from "@pn/shared";
import { dexSpecies } from "./gamedata.js";

export const questBook = (blob: unknown): QuestBook => {
  const q = (blob as { quests?: unknown } | null)?.quests;
  return q && typeof q === "object" ? (q as QuestBook) : {};
};

/** Take a quest on. Only one that is on offer: not one in progress, and not one already done. */
export function acceptQuest(book: QuestBook, id: number, now: number): { quests: QuestBook } | { error: string } {
  const q = questRule(id);
  if (!q) return { error: "There's no such quest." };
  if (questPhaseOf(q, book[String(id)], now) !== "new") return { error: "You've already taken that quest." };
  return { quests: { ...book, [String(id)]: { status: "active", n: 0, ...(q.goal.parts ? { parts: q.goal.parts.map(() => 0) } : {}), at: q.repeat === "daily" ? now : undefined } } };
}

/** A wild battle ended. Advances every active quest it counts for; `changed` is empty if none.
 *  `wild` is what the server itself knows of the Pokemon (its tier, whether it was an Elite). */
export function progressQuests(book: QuestBook, map: string | undefined, species: string, result: "win" | "caught", now: number, rnd: () => number = Math.random, wild: { rarity?: string; elite?: boolean } = {}): { quests: QuestBook; changed: number[] } {
  const key = String(species).toLowerCase();
  const info = { species: key, types: dexSpecies(species)?.types ?? [], rarity: wild.rarity, elite: wild.elite };
  const next: QuestBook = { ...book };
  const changed: number[] = [];
  for (const q of QUEST_RULES) {
    const s = book[String(q.id)];
    if (!s || !map || questPhaseOf(q, s, now) !== "active" || !questCounts(q, map, result, info)) continue;
    if (q.goal.chance !== undefined && rnd() >= q.goal.chance) continue; // a "find it" quest: not this time
    if (q.goal.parts) {
      // each part fills on its own: a 16th Caterpie does nothing for the Weedle still owed
      const parts = q.goal.parts.map((p, i) => Math.min(p.count, Math.max(0, Number(s.parts?.[i]) || 0)));
      const i = q.goal.parts.findIndex((p) => p.species.includes(key));
      if (i < 0 || parts[i] >= q.goal.parts[i].count) continue;
      parts[i]++;
      next[String(q.id)] = { ...s, parts, n: parts.reduce((a, b) => a + b, 0) };
    } else next[String(q.id)] = { ...s, n: Math.min(q.goal.count, s.n + 1) };
    changed.push(q.id);
  }
  return { quests: next, changed };
}

/** Hand a finished quest in: pays the reward into the bag and marks it done. */
export function completeQuest(book: QuestBook, bag: Record<string, number>, id: number, now: number):
  { quests: QuestBook; bag: Record<string, number>; reward: { item: string; qty: number }[]; money: number } | { error: string } {
  const q = questRule(id);
  if (!q) return { error: "There's no such quest." };
  const s = book[String(id)];
  if (!s || questPhaseOf(q, s, now) !== "ready") return { error: "That quest isn't finished yet." };
  const nextBag = { ...bag };
  for (const r of q.reward) nextBag[r.item] = (nextBag[r.item] ?? 0) + r.qty;
  return { quests: { ...book, [String(id)]: { ...s, status: "done" } }, bag: nextBag, reward: q.reward, money: q.money ?? 0 };
}
