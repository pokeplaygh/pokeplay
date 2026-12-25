// The RULES of the quests: what counts, how many, what it pays. Shared, because the server keeps
// the count and pays the reward, and the client shows the same numbers. What the NPCs SAY lives in
// client/src/quests.ts; nothing here is dialogue.

export interface QuestGoal {
  /** "catch" counts only catches; "beat" counts a win OR a catch (the Pokémon is out of the way either way). */
  kind: "catch" | "beat";
  count: number;
  maps: string[];        // EXACT map names where progress counts; empty = anywhere
  types?: string[];      // if set, only species with one of these types count
  rarity?: string[];     // if set, only a wild of one of these encounter tiers counts
  elite?: boolean;       // if set, only an Elite wild counts
  /** If set, the goal is several counts at once ("15 Caterpie and 15 Weedle"): each part has its
   *  own count, kept in QuestProgress.parts, and `count` is their total. */
  parts?: { species: string[]; count: number; name: string }[];
  chance?: number;       // if set, a battle that counts only moves the count this often (a "find the item" quest)
  label: string;         // what the goal is, for /quests ("Catch 5 Bug-type Pokemon in Viridian Forest")
}

export interface QuestRule {
  id: number;
  goal: QuestGoal;
  reward: { item: string; qty: number }[];
  money?: number;        // paid with the reward
  repeat?: "daily";      // repeatable once per server day (the Altering Cave's roster changes daily)
}

export interface QuestProgress {
  status: "active" | "done";
  n: number;
  parts?: number[];      // a goal in parts: how far each part is (n is their sum)
  at?: number;           // daily quests: when it was accepted (the 24 hours run from here)
  day?: string;          // daily quests: the server day it was accepted / completed on
}
export type QuestBook = Record<string, QuestProgress>;

const MT_MOON = ["Mt Moon Main", "Mt Moon Main 2", "Mt Moon E1", "Mt Moon E2", "Mt Moon E3", "Mt Moon E4"];
const STARK = ["Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Mountain Chamber"];

const RARE_UP = ["Rare", "VeryRare", "ExtremelyRare"];

// Goals and rewards are the original's, from its forum guide's Quests section (quoted on each).
export const QUEST_RULES: QuestRule[] = [
  { // Bug Catcher Milo, Viridian Forest: "Defeat 15 Caterpies and 15 Weedles"; "$1000, 10 Great
    // Balls (Untradeable)". The guide names no area, so they count wherever they are met.
    id: 0,
    goal: {
      kind: "beat", count: 30, maps: [], label: "Defeat 15 Caterpie and 15 Weedle",
      parts: [{ species: ["caterpie"], count: 15, name: "Caterpie" }, { species: ["weedle"], count: 15, name: "Weedle" }],
    },
    reward: [{ item: "Great Ball (untradeable)", qty: 10 }],
    money: 1000,
  },
  { // Explorer James, Mt Moon Main 2: "Find the Explorer's Notes. Faint Pokemon within the area
    // until you get the item as a drop. Drop rate is 1/50"; "All Pokemon in Mt Moon (must accept
    // quest first)"; "$2,000, 15 Ultra Balls (Untradeable)"
    id: 1,
    goal: { kind: "beat", count: 1, chance: 1 / 50, maps: MT_MOON, label: "Find the Explorer's Notes on a wild Pokemon in Mt Moon" },
    reward: [{ item: "Ultra Ball (untradeable)", qty: 15 }],
    money: 2000,
  },
  { // Scientist Don, Altering Cave: "Collect 10 Rare + DNA Samples (Daily)"; "Catch 10 Rare or
    // higher rarity Pokemon within the area"; "$10,000, 1 Elite Token"
    id: 2,
    goal: { kind: "catch", count: 10, maps: ["Altering Cave"], rarity: RARE_UP, label: "Catch 10 Rare or rarer Pokemon in the Altering Cave today" },
    reward: [{ item: "Elite Token", qty: 1 }],
    money: 10000,
    repeat: "daily",
  },
  { // Flannery, Stark Mountain: "Defeat 5 Elite Pokemon (Daily)"; "Faint 5 Elite Pokemon (catching
    // apparently works also)"; "$10,000, 1 Elite Token, 1 Mystery Box"
    id: 3,
    goal: { kind: "beat", count: 5, maps: STARK, elite: true, label: "Defeat or catch 5 Elite Pokemon in Stark Mountain today" },
    reward: [{ item: "Elite Token", qty: 1 }, { item: "Mystery Box", qty: 1 }],
    money: 10000,
    repeat: "daily",
  },
];

/** Are quests on offer? The original's current guide: "Quests have currently been removed/disabled
 *  pending rework", and it never brought them back. Ours are OPEN (owner, 2026-12-07): the
 *  original's quests as they were before it closed them. Off: nobody can take one, hand one in,
 *  or move a count; the rules above and everyone's records stay. */
export const QUESTS_OPEN = true;
export const QUEST_DAY_MS = 86_400_000;

export const questRule = (id: number): QuestRule | undefined => QUEST_RULES.find((q) => q.id === id);

/** The server day, yyyy-mm-dd, for a clock reading. Always fed the SERVER's time: a daily quest
 *  must not be reset by a player's own clock. */
export const questDayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Where a player stands with a quest. A daily quest finished (or left unfinished) on an earlier
 *  server day is "new" again, so its NPC offers it afresh. */
export function questPhaseOf(q: QuestRule, s: QuestProgress | undefined, now: number): "new" | "active" | "ready" | "done" {
  if (!s) return "new";
  // "Daily": on offer again 24 hours after it was ACCEPTED (the original), not at midnight.
  // A record from before that rule has only its server day.
  if (q.repeat === "daily" && (s.at !== undefined ? now - s.at >= QUEST_DAY_MS : s.day !== questDayOf(now))) return "new";
  if (s.status === "done") return "done";
  return s.n >= q.goal.count ? "ready" : "active";
}

/** What a quest needs to know about the wild Pokemon a battle was against. */
export interface QuestWild { species: string; types: string[]; rarity?: string; elite?: boolean; }

/** Does a wild battle that ended this way, here, against this Pokemon, count? */
export function questCounts(q: QuestRule, map: string, result: "win" | "caught", wild: QuestWild): boolean {
  const g = q.goal;
  if (g.maps.length && !g.maps.includes(map)) return false;
  if (g.kind === "catch" && result !== "caught") return false;
  if (g.rarity && !g.rarity.includes(wild.rarity ?? "")) return false;
  if (g.elite && !wild.elite) return false;
  if (g.parts && !g.parts.some((p) => p.species.includes(wild.species))) return false;
  return !g.types || g.types.some((t) => wild.types.includes(t));
}
